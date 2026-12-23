import {
  BIN_PKT_PEER_POSE,
  BIN_PKT_PING,
  BIN_PKT_PONG,
  BIN_PKT_RELAY_FWD,
  decodeBinaryPeerPose,
  decodeBinaryPing,
  decodeBinaryPong,
  decodeBinaryRelayForward,
  encodeBinaryPeerPose,
  encodeBinaryPing,
  encodeBinaryPong,
  encodeBinaryRelayForward,
  type BinaryPeerPose,
} from './binaryCodec';
import type { MeshPeerInfo, RtcSignalPayload } from './protocol';
import { SHARED_ICE_SERVERS } from './Transport';

const MAX_MESH_PEERS = 8;
const MESH_PING_INTERVAL_MS = 2000;
const MESH_REPORT_INTERVAL_MS = 2500;
const MESH_FAST_BUFFERED_LIMIT = 12288;
const CLUSTER_RADIUS_WORLD = 20;
const CLUSTER_RADIUS_SQ = CLUSTER_RADIUS_WORLD * CLUSTER_RADIUS_WORLD;
const MAX_HELPER_TARGETS = 4;

interface MeshLink {
  readonly peerId: string;
  readonly pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  remoteDescSet: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  open: boolean;
  rttMs: number | null;
  lastPongAt: number;
}

export interface PeerMeshCallbacks {
  readonly sendSignal: (targetId: string, signal: RtcSignalPayload) => void;
  readonly sendLinkReport: (links: readonly (readonly [string, number])[]) => void;
  readonly onPeerPose: (pose: BinaryPeerPose) => void;
  readonly onForwardedHostPacket: (payload: Uint8Array, viaPeerId: string) => void;
  readonly onForwardToHost: (payload: Uint8Array, fromPeerId: string) => void;
  readonly onTopologyChange?: () => void;
}

/**
 * Client-side direct WebRTC Mesh connecting players directly to each other via
 * unordered, unreliable binary DataChannels (signaled through the Host):
 * 1. Direct 1-hop peer pose streaming (cuts movement latency between players in half).
 * 2. Cooperative Fan-Out Helper forwarding (pools connected players' upload bandwidth).
 * 3. Peer-Assisted NAT Bridging (routes fast binary traffic for relay-stuck peers through a P2P peer).
 */
export class PeerMeshManager {
  private readonly callbacks: PeerMeshCallbacks;
  private readonly links = new Map<string, MeshLink>();
  private localId = '';
  private pingTimer: number | null = null;
  private reportTimer: number | null = null;
  private poseSeq = 0;
  private helperForwardCount = 0;
  private destroyed = false;

  constructor(callbacks: PeerMeshCallbacks) {
    this.callbacks = callbacks;
  }

  public start(localId: string): void {
    this.reset();
    this.localId = localId;
    this.destroyed = false;

    this.pingTimer = window.setInterval(() => {
      this.pingAllOpenPeers();
    }, MESH_PING_INTERVAL_MS);

    this.reportTimer = window.setInterval(() => {
      this.emitLinkReport();
    }, MESH_REPORT_INTERVAL_MS);
  }

  public reset(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reportTimer !== null) {
      window.clearInterval(this.reportTimer);
      this.reportTimer = null;
    }
    for (const link of this.links.values()) {
      this.destroyLink(link);
    }
    this.links.clear();
    this.localId = '';
    this.poseSeq = 0;
    this.helperForwardCount = 0;
  }

  public destroy(): void {
    this.destroyed = true;
    this.reset();
  }

  public getOpenPeerCount(): number {
    let count = 0;
    for (const link of this.links.values()) {
      if (link.open && link.channel?.readyState === 'open') {
        count++;
      }
    }
    return count;
  }

  public getHelperForwardCount(): number {
    return this.helperForwardCount;
  }

  public hasOpenLink(peerId: string): boolean {
    const link = this.links.get(peerId);
    return Boolean(link && link.open && link.channel?.readyState === 'open');
  }

  /** Synchronizes desired mesh connections against the latest Host peer roster. */
  public syncRoster(peers: readonly MeshPeerInfo[]): void {
    if (this.destroyed || !this.localId || typeof RTCPeerConnection === 'undefined') {
      return;
    }

    const desiredIds = new Set<string>();
    for (let i = 0; i < peers.length && desiredIds.size < MAX_MESH_PEERS; i++) {
      const p = peers[i];
      if (!p.id || p.id === this.localId || p.id === 'host') {
        continue;
      }
      desiredIds.add(p.id);
    }

    // Close links for peers that left
    let changed = false;
    for (const [peerId, link] of this.links) {
      if (!desiredIds.has(peerId)) {
        this.destroyLink(link);
        this.links.delete(peerId);
        changed = true;
      }
    }

    // Deterministically initiate offers only when localId < peerId to prevent WebRTC glare
    for (const peerId of desiredIds) {
      if (this.links.has(peerId)) {
        continue;
      }
      if (this.localId < peerId) {
        this.createLinkAndOffer(peerId);
      }
    }

    if (changed) {
      this.callbacks.onTopologyChange?.();
    }
  }

  /** Processes an incoming WebRTC offer/answer/ICE candidate relayed via the Host. */
  public handleSignal(fromId: string, signal: RtcSignalPayload): void {
    if (
      this.destroyed ||
      !this.localId ||
      fromId === this.localId ||
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }

    if (signal.kind === 'offer' && signal.sdp) {
      // Replace any stale link for this peer
      const existing = this.links.get(fromId);
      if (existing) {
        this.destroyLink(existing);
        this.links.delete(fromId);
      }
      if (this.links.size >= MAX_MESH_PEERS) {
        return;
      }
      const link = this.createBaseLink(fromId);
      if (!link) return;
      this.links.set(fromId, link);

      void link.pc
        .setRemoteDescription({ type: 'offer', sdp: signal.sdp })
        .then(() => {
          if (this.destroyed || this.links.get(fromId) !== link) return;
          link.remoteDescSet = true;
          this.flushCandidates(link);
          return link.pc.createAnswer();
        })
        .then((answer) => {
          if (!answer || this.destroyed || this.links.get(fromId) !== link) return;
          return link.pc.setLocalDescription(answer).then(() => {
            if (this.destroyed || !answer.sdp) return;
            this.callbacks.sendSignal(fromId, { kind: 'answer', sdp: answer.sdp });
          });
        })
        .catch(() => {
          if (this.links.get(fromId) === link) {
            this.destroyLink(link);
            this.links.delete(fromId);
          }
        });
      return;
    }

    const link = this.links.get(fromId);
    if (!link) {
      return;
    }

    if (signal.kind === 'answer' && signal.sdp) {
      void link.pc
        .setRemoteDescription({ type: 'answer', sdp: signal.sdp })
        .then(() => {
          if (this.destroyed || this.links.get(fromId) !== link) return;
          link.remoteDescSet = true;
          this.flushCandidates(link);
        })
        .catch(() => {
          // Ignore answer race
        });
      return;
    }

    if (signal.kind === 'ice' && signal.candidate) {
      if (link.remoteDescSet) {
        void link.pc.addIceCandidate(signal.candidate).catch(() => {
          // Ignore stale candidate
        });
      } else if (link.pendingCandidates.length < 48) {
        link.pendingCandidates.push(signal.candidate);
      }
    }
  }

  /**
   * Broadcasts local player pose directly to all connected mesh peers (1-hop, ~26 bytes).
   * Cuts player-to-player movement latency in half!
   */
  public broadcastLocalPose(
    x: number,
    y: number,
    vx: number,
    vy: number,
    lookX: number,
    lookY: number,
    orbitAngle: number,
  ): void {
    if (this.destroyed || !this.localId || this.links.size === 0) {
      return;
    }
    let hasAnyOpen = false;
    for (const link of this.links.values()) {
      if (link.open && link.channel?.readyState === 'open') {
        hasAnyOpen = true;
        break;
      }
    }
    if (!hasAnyOpen) {
      return;
    }

    this.poseSeq = (this.poseSeq + 1) >>> 0;
    const bytes = encodeBinaryPeerPose({
      senderId: this.localId,
      seq: this.poseSeq,
      timestampMs: Math.round(performance.now()),
      x,
      y,
      vx,
      vy,
      lookX,
      lookY,
      orbitAngle,
    });

    for (const link of this.links.values()) {
      if (
        link.open &&
        link.channel &&
        link.channel.readyState === 'open' &&
        link.channel.bufferedAmount < MESH_FAST_BUFFERED_LIMIT
      ) {
        this.sendRaw(link.channel, bytes);
      }
    }
  }

  /**
   * Forwards a binary packet received from the Host (as a Relay Helper) to target mesh peers.
   * Returns how many peers successfully received the forward.
   */
  public forwardHostPayloadToPeers(
    targetIds: readonly string[],
    innerPayload: Uint8Array,
  ): number {
    if (this.destroyed || targetIds.length === 0) {
      return 0;
    }
    let forwarded = 0;
    for (let i = 0; i < targetIds.length; i++) {
      const targetId = targetIds[i];
      const link = this.links.get(targetId);
      if (
        link &&
        link.open &&
        link.channel &&
        link.channel.readyState === 'open' &&
        link.channel.bufferedAmount < MESH_FAST_BUFFERED_LIMIT * 2
      ) {
        this.sendRaw(link.channel, innerPayload);
        forwarded++;
      }
    }
    this.helperForwardCount += forwarded;
    return forwarded;
  }

  /**
   * Sends a client's binary packet (e.g. input bundle) to the Host via a peer bridge Helper
   * when this client is on slow MQTT Relay but has a fast P2P mesh link to the Helper.
   */
  public sendToHostViaPeerBridge(
    bridgePeerId: string,
    innerPayload: Uint8Array,
  ): boolean {
    const link = this.links.get(bridgePeerId);
    if (
      !link ||
      !link.open ||
      !link.channel ||
      link.channel.readyState !== 'open' ||
      link.channel.bufferedAmount >= MESH_FAST_BUFFERED_LIMIT
    ) {
      return false;
    }
    const env = encodeBinaryRelayForward({
      originId: this.localId,
      targetIds: ['host'],
      deliverLocally: false,
      hopTtl: 1,
      innerPayload,
    });
    return this.sendRaw(link.channel, env);
  }

  private createBaseLink(peerId: string): MeshLink | null {
    try {
      const pc = new RTCPeerConnection({ iceServers: SHARED_ICE_SERVERS });
      const link: MeshLink = {
        peerId,
        pc,
        channel: null,
        remoteDescSet: false,
        pendingCandidates: [],
        open: false,
        rttMs: null,
        lastPongAt: 0,
      };

      pc.onicecandidate = (ev) => {
        if (this.destroyed || !ev.candidate || this.links.get(peerId) !== link) {
          return;
        }
        this.callbacks.sendSignal(peerId, {
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      };

      pc.ondatachannel = (ev) => {
        if (this.destroyed || this.links.get(peerId) !== link) {
          return;
        }
        this.attachChannel(link, ev.channel);
      };

      pc.onconnectionstatechange = () => {
        if (this.destroyed || this.links.get(peerId) !== link) {
          return;
        }
        const st = pc.connectionState;
        if (st === 'failed' || st === 'closed') {
          this.destroyLink(link);
          this.links.delete(peerId);
          this.callbacks.onTopologyChange?.();
        }
      };

      return link;
    } catch {
      return null;
    }
  }

  private createLinkAndOffer(peerId: string): void {
    const link = this.createBaseLink(peerId);
    if (!link) return;
    this.links.set(peerId, link);

    const ch = link.pc.createDataChannel('mesh', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.attachChannel(link, ch);

    void link.pc
      .createOffer()
      .then((offer) => {
        if (this.destroyed || this.links.get(peerId) !== link) return;
        return link.pc.setLocalDescription(offer).then(() => {
          if (this.destroyed || !offer.sdp) return;
          this.callbacks.sendSignal(peerId, { kind: 'offer', sdp: offer.sdp });
        });
      })
      .catch(() => {
        if (this.links.get(peerId) === link) {
          this.destroyLink(link);
          this.links.delete(peerId);
        }
      });
  }

  private attachChannel(link: MeshLink, ch: RTCDataChannel): void {
    link.channel = ch;
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => {
      if (this.destroyed || this.links.get(link.peerId) !== link) return;
      link.open = true;
      // Measure RTT right away
      this.sendRaw(ch, encodeBinaryPing(Math.round(performance.now())));
      this.callbacks.onTopologyChange?.();
    };
    ch.onclose = () => {
      link.open = false;
      this.callbacks.onTopologyChange?.();
    };
    ch.onerror = () => {
      link.open = false;
      this.callbacks.onTopologyChange?.();
    };
    ch.onmessage = (ev: MessageEvent) => {
      if (this.destroyed) return;
      let bytes: Uint8Array | null = null;
      if (ev.data instanceof ArrayBuffer) {
        bytes = new Uint8Array(ev.data);
      } else if (ev.data instanceof Uint8Array) {
        bytes = ev.data;
      }
      if (!bytes || bytes.length === 0) {
        return;
      }
      this.handleMeshBinary(link, bytes);
    };
  }

  private handleMeshBinary(link: MeshLink, bytes: Uint8Array): void {
    const tag = bytes[0];
    try {
      if (tag === BIN_PKT_PEER_POSE) {
        const pose = decodeBinaryPeerPose(bytes);
        if (pose.senderId === link.peerId) {
          this.callbacks.onPeerPose(pose);
        }
        return;
      }

      if (tag === BIN_PKT_PING) {
        const ts = decodeBinaryPing(bytes);
        if (link.channel?.readyState === 'open') {
          this.sendRaw(
            link.channel,
            encodeBinaryPong(ts, Math.round(performance.now())),
          );
        }
        return;
      }

      if (tag === BIN_PKT_PONG) {
        const { clientTsMs } = decodeBinaryPong(bytes);
        const now32 = Math.round(performance.now()) >>> 0;
        const rtt = Math.max(0, Math.min(2000, (now32 - clientTsMs) >>> 0));
        link.rttMs =
          link.rttMs === null ? rtt : Math.round(link.rttMs * 0.6 + rtt * 0.4);
        link.lastPongAt = performance.now();
        return;
      }

      if (tag === BIN_PKT_RELAY_FWD) {
        const fwd = decodeBinaryRelayForward(bytes);
        if (fwd.hopTtl > 0 && fwd.targetIds.includes('host')) {
          this.helperForwardCount++;
          this.callbacks.onForwardToHost(fwd.innerPayload, link.peerId);
        }
        return;
      }

      // Any other binary frame (e.g. BIN_PKT_SNAPSHOT) forwarded by a Helper peer!
      this.callbacks.onForwardedHostPacket(bytes, link.peerId);
    } catch {
      // Ignore malformed UDP frame
    }
  }

  private pingAllOpenPeers(): void {
    if (this.destroyed) return;
    const ping = encodeBinaryPing(Math.round(performance.now()));
    for (const link of this.links.values()) {
      if (link.open && link.channel?.readyState === 'open') {
        this.sendRaw(link.channel, ping);
      }
    }
  }

  private emitLinkReport(): void {
    if (this.destroyed || !this.localId) return;
    const report: [string, number][] = [];
    for (const link of this.links.values()) {
      if (link.open && link.channel?.readyState === 'open') {
        report.push([link.peerId, link.rttMs ?? 45]);
      }
    }
    this.callbacks.sendLinkReport(report);
  }

  private flushCandidates(link: MeshLink): void {
    const list = link.pendingCandidates.splice(0);
    for (let i = 0; i < list.length; i++) {
      void link.pc.addIceCandidate(list[i]).catch(() => {
        // Ignore
      });
    }
  }

  private sendRaw(ch: RTCDataChannel, bytes: Uint8Array): boolean {
    try {
      const view =
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes
          : bytes.slice();
      ch.send(view as Uint8Array<ArrayBuffer>);
      return true;
    } catch {
      return false;
    }
  }

  private destroyLink(link: MeshLink): void {
    link.open = false;
    link.pendingCandidates.length = 0;
    if (link.channel) {
      link.channel.onopen = null;
      link.channel.onclose = null;
      link.channel.onerror = null;
      link.channel.onmessage = null;
      try {
        link.channel.close();
      } catch {
        // Ignore
      }
      link.channel = null;
    }
    link.pc.onicecandidate = null;
    link.pc.ondatachannel = null;
    link.pc.onconnectionstatechange = null;
    try {
      link.pc.close();
    } catch {
      // Ignore
    }
  }
}

// ============================================================================
// Host-Side Collective Bandwidth & NAT-Bridge Topology Planner
// ============================================================================

export interface HostClientLinkNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly isRelayOnly: boolean;
  readonly hasDirectFastP2P: boolean;
  readonly hostRttMs: number;
  readonly healthyBridge: boolean;
}

export interface HostClusterOffloadGroup {
  readonly helperId: string;
  readonly followerIds: readonly string[];
}

export interface HostMeshRoutingPlan {
  /** Maps a relay-stuck clientId -> fast P2P helper clientId that bridges its snapshots & inputs. */
  readonly bridgeHelperByClient: Map<string, string>;
  /** Cluster fan-out groups where one fast P2P Helper fans out shared enemy+player state to nearby peers. */
  readonly clusterGroups: HostClusterOffloadGroup[];
  /** Reverse lookup: helperId -> list of all peer IDs it is helping (bridge + cluster). */
  readonly helperTargetsByHelper: Map<string, string[]>;
}

/**
 * Computes an optimal cooperative peer routing plan from the live peer-to-peer RTT graph:
 * 1. Pairs relay-only clients with a low-latency P2P Helper that has direct mesh access to them.
 * 2. Groups nearby P2P players (>= 3 connected clients) into fan-out clusters so the Host uploads
 *    shared world state ONCE per cluster and connected players' connections fan it out!
 */
export class HostMeshTopologyPlanner {
  private readonly peerRttGraph = new Map<string, Map<string, number>>();
  private readonly bridgeCooldownUntil = new Map<string, number>();

  public updateClientLinks(
    clientId: string,
    links: readonly (readonly [string, number])[],
  ): void {
    let map = this.peerRttGraph.get(clientId);
    if (!map) {
      map = new Map<string, number>();
      this.peerRttGraph.set(clientId, map);
    } else {
      map.clear();
    }
    for (let i = 0; i < links.length; i++) {
      const [peerId, rtt] = links[i];
      if (peerId && Number.isFinite(rtt) && rtt >= 0 && rtt < 1500) {
        map.set(peerId, rtt);
      }
    }
  }

  public removeClient(clientId: string): void {
    this.peerRttGraph.delete(clientId);
    this.bridgeCooldownUntil.delete(clientId);
    for (const map of this.peerRttGraph.values()) {
      map.delete(clientId);
    }
  }

  public markBridgeFallback(clientId: string, cooldownMs = 6000): void {
    this.bridgeCooldownUntil.set(clientId, performance.now() + cooldownMs);
  }

  public clear(): void {
    this.peerRttGraph.clear();
    this.bridgeCooldownUntil.clear();
  }

  public getSymmetricMeshRtt(a: string, b: string): number | null {
    const ab = this.peerRttGraph.get(a)?.get(b);
    const ba = this.peerRttGraph.get(b)?.get(a);
    if (ab !== undefined && ba !== undefined) {
      return (ab + ba) * 0.5;
    }
    return ab ?? ba ?? null;
  }

  public computePlan(nodes: readonly HostClientLinkNode[]): HostMeshRoutingPlan {
    const bridgeHelperByClient = new Map<string, string>();
    const helperLoad = new Map<string, number>();
    const helperTargetsByHelper = new Map<string, string[]>();
    const clusterGroups: HostClusterOffloadGroup[] = [];
    const now = performance.now();

    const addHelperTarget = (helperId: string, targetId: string): void => {
      helperLoad.set(helperId, (helperLoad.get(helperId) ?? 0) + 1);
      let list = helperTargetsByHelper.get(helperId);
      if (!list) {
        list = [];
        helperTargetsByHelper.set(helperId, list);
      }
      if (!list.includes(targetId)) {
        list.push(targetId);
      }
    };

    // 1. Peer-Assisted NAT Bridging for clients stuck on MQTT Relay
    for (let i = 0; i < nodes.length; i++) {
      const target = nodes[i];
      if (!target.isRelayOnly || !target.healthyBridge) {
        continue;
      }
      const cooldown = this.bridgeCooldownUntil.get(target.id) ?? 0;
      if (now < cooldown) {
        continue;
      }

      let bestHelper: string | null = null;
      let bestCost = Infinity;

      for (let j = 0; j < nodes.length; j++) {
        const cand = nodes[j];
        if (
          cand.id === target.id ||
          cand.isRelayOnly ||
          !cand.hasDirectFastP2P ||
          (helperLoad.get(cand.id) ?? 0) >= MAX_HELPER_TARGETS
        ) {
          continue;
        }
        const meshRtt = this.getSymmetricMeshRtt(cand.id, target.id);
        if (meshRtt === null || meshRtt > 140) {
          continue;
        }
        const twoHopRtt = cand.hostRttMs + meshRtt;
        // Bridge whenever 2-hop P2P is competitive with or faster than MQTT relay
        if (twoHopRtt < Math.max(target.hostRttMs + 10, 140) && twoHopRtt < bestCost) {
          bestCost = twoHopRtt;
          bestHelper = cand.id;
        }
      }

      if (bestHelper) {
        bridgeHelperByClient.set(target.id, bestHelper);
        addHelperTarget(bestHelper, target.id);
      }
    }

    // 2. Cooperative Cluster Fan-Out Tree when >= 3 remote clients are connected
    //    Pools players' upload bandwidth when multiple players fight in the same area!
    if (nodes.length >= 3) {
      const assigned = new Set<string>();
      // Sort candidates by lowest Host RTT so the fastest P2P clients become Cluster Helpers
      const p2pNodes = nodes
        .filter((n) => !n.isRelayOnly && n.hasDirectFastP2P)
        .sort((a, b) => a.hostRttMs - b.hostRttMs);

      for (let i = 0; i < p2pNodes.length; i++) {
        const helper = p2pNodes[i];
        if (assigned.has(helper.id)) {
          continue;
        }
        const remainingCap =
          MAX_HELPER_TARGETS - (helperLoad.get(helper.id) ?? 0);
        if (remainingCap <= 0) {
          continue;
        }

        const followers: string[] = [];
        for (let j = i + 1; j < p2pNodes.length && followers.length < remainingCap; j++) {
          const peer = p2pNodes[j];
          if (assigned.has(peer.id) || !peer.healthyBridge) {
            continue;
          }
          const dx = peer.x - helper.x;
          const dy = peer.y - helper.y;
          if (dx * dx + dy * dy > CLUSTER_RADIUS_SQ) {
            continue;
          }
          const meshRtt = this.getSymmetricMeshRtt(helper.id, peer.id);
          if (meshRtt === null || meshRtt > 65) {
            continue;
          }
          followers.push(peer.id);
          assigned.add(peer.id);
          addHelperTarget(helper.id, peer.id);
        }

        if (followers.length > 0) {
          assigned.add(helper.id);
          clusterGroups.push({
            helperId: helper.id,
            followerIds: followers,
          });
        }
      }
    }

    return {
      bridgeHelperByClient,
      clusterGroups,
      helperTargetsByHelper,
    };
  }
}

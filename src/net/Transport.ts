import Peer, { type DataConnection } from 'peerjs';
import { DEFAULT_MQTT_WSS_BROKERS, MqttWssClient } from './MqttWssClient';
import { codeToPeerId, normalizeJoinCode, type NetMessage } from './protocol';

const LOCAL_NET_CHANNEL_NAME = 'flowerio-net-v1';
const RELAY_TOPIC_PREFIX = 'flowerio/v1/r/';
const RELAY_HEARTBEAT_INTERVAL_MS = 5000;
const RELAY_STALE_TIMEOUT_MS = 18000;
const RELAY_BINARY_MAGIC = 0xfd;

const SHARED_TEXT_ENCODER = new TextEncoder();
const SHARED_TEXT_DECODER = new TextDecoder();

export const SHARED_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const PEER_OPTIONS = {
  debug: 0,
  config: {
    iceServers: SHARED_ICE_SERVERS,
  },
};

function encodeRelayBinaryFrame(
  from: string,
  to: string,
  payload: Uint8Array,
): Uint8Array {
  const fromBytes = SHARED_TEXT_ENCODER.encode(from);
  const toBytes = SHARED_TEXT_ENCODER.encode(to);
  const out = new Uint8Array(3 + fromBytes.length + toBytes.length + payload.length);
  out[0] = RELAY_BINARY_MAGIC;
  out[1] = fromBytes.length & 0xff;
  out.set(fromBytes, 2);
  const toOffset = 2 + fromBytes.length;
  out[toOffset] = toBytes.length & 0xff;
  out.set(toBytes, toOffset + 1);
  out.set(payload, toOffset + 1 + toBytes.length);
  return out;
}

function decodeRelayBinaryFrame(
  raw: Uint8Array,
): { readonly from: string; readonly to: string; readonly payload: Uint8Array } | null {
  if (raw.length < 4 || raw[0] !== RELAY_BINARY_MAGIC) {
    return null;
  }
  const fromLen = raw[1];
  if (2 + fromLen + 1 > raw.length) {
    return null;
  }
  const from = SHARED_TEXT_DECODER.decode(raw.subarray(2, 2 + fromLen));
  const toLenOffset = 2 + fromLen;
  const toLen = raw[toLenOffset];
  const payloadOffset = toLenOffset + 1 + toLen;
  if (payloadOffset > raw.length) {
    return null;
  }
  const to = SHARED_TEXT_DECODER.decode(raw.subarray(toLenOffset + 1, payloadOffset));
  const payload = raw.subarray(payloadOffset);
  return { from, to, payload };
}

export interface NetConnection {
  readonly id: string;
  readonly kind: 'peerjs' | 'local' | 'relay';
  isOpen(): boolean;
  hasFastChannel(): boolean;
  getBufferedAmount(): number;
  send(msg: NetMessage): void;
  sendFastBinary(data: Uint8Array): void;
  close(): void;
  onMessage(cb: (msg: NetMessage) => void): void;
  onBinaryMessage(cb: (data: Uint8Array) => void): void;
  onClose(cb: () => void): void;
}

export interface HostTransportStatus {
  readonly localReady: boolean;
  readonly peerReady: boolean;
  readonly relayReady: boolean;
  readonly onlineReady: boolean;
  readonly onlineError: string | null;
}

type LocalEnvelope =
  | {
      readonly kind: 'LOCAL_PING';
      readonly joinCode: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_PONG';
      readonly joinCode: string;
      readonly hostToken: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_CONNECT';
      readonly joinCode: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_CONNECTED';
      readonly joinCode: string;
      readonly hostToken: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_DATA';
      readonly joinCode: string;
      readonly from: string;
      readonly to: string;
      readonly payload: NetMessage;
    }
  | {
      readonly kind: 'LOCAL_BIN';
      readonly joinCode: string;
      readonly from: string;
      readonly to: string;
      readonly payload: Uint8Array;
    }
  | {
      readonly kind: 'LOCAL_CLOSE';
      readonly joinCode: string;
      readonly from: string;
      readonly to: string;
    };

type RelayEnvelope =
  | {
      readonly kind: 'RELAY_CONNECT';
      readonly clientId: string;
      readonly joinCode: string;
    }
  | {
      readonly kind: 'RELAY_CONNECTED';
      readonly hostToken: string;
      readonly clientId: string;
      readonly joinCode: string;
    }
  | {
      readonly kind: 'RELAY_DATA';
      readonly from: string;
      readonly to: string;
      readonly payload: NetMessage;
    }
  | {
      readonly kind: 'RELAY_HEARTBEAT';
      readonly from: string;
      readonly to: string;
    }
  | {
      readonly kind: 'RELAY_CLOSE';
      readonly from: string;
      readonly to: string;
    };

function relayHostTopic(joinCode: string): string {
  return `${RELAY_TOPIC_PREFIX}${joinCode}/h`;
}

function relayClientTopic(joinCode: string, clientId: string): string {
  return `${RELAY_TOPIC_PREFIX}${joinCode}/c/${clientId}`;
}

function createUniqueToken(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

function createBroadcastChannelSafe(name: string): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

class PeerJsConnection implements NetConnection {
  public readonly id: string;
  public readonly kind = 'peerjs' as const;

  private readonly conn: DataConnection;
  private readonly messageListeners = new Set<(msg: NetMessage) => void>();
  private readonly binaryListeners = new Set<(data: Uint8Array) => void>();
  private readonly closeListeners = new Set<() => void>();
  private readonly pendingIncoming: NetMessage[] = [];
  private readonly pendingIncomingBinary: Uint8Array[] = [];
  private readonly pendingOutgoing: NetMessage[] = [];
  private open: boolean;
  private closed = false;

  constructor(id: string, conn: DataConnection) {
    this.id = id;
    this.conn = conn;
    this.open = conn.open;

    conn.on('open', () => {
      if (this.closed) {
        return;
      }
      this.open = true;
      while (this.pendingOutgoing.length > 0 && !this.closed && this.conn.open) {
        const next = this.pendingOutgoing.shift()!;
        try {
          this.conn.send(next);
        } catch {
          this.handleClosed();
          return;
        }
      }
    });

    // Attach 'data' immediately (even before 'open') so initial HELLO packets are never missed
    conn.on('data', (raw: unknown) => {
      if (this.closed || raw == null) {
        return;
      }
      if (raw instanceof Uint8Array) {
        this.dispatchBinary(raw);
        return;
      }
      if (raw instanceof ArrayBuffer) {
        this.dispatchBinary(new Uint8Array(raw));
        return;
      }
      if (ArrayBuffer.isView(raw)) {
        this.dispatchBinary(
          new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength),
        );
        return;
      }
      if (typeof raw !== 'object') {
        return;
      }
      const msg = raw as NetMessage;
      if (this.messageListeners.size === 0) {
        this.pendingIncoming.push(msg);
        return;
      }
      for (const listener of this.messageListeners) {
        listener(msg);
      }
    });

    conn.on('close', () => {
      this.handleClosed();
    });
    conn.on('error', () => {
      this.handleClosed();
    });
  }

  public isOpen(): boolean {
    return !this.closed && (this.open || this.conn.open);
  }

  public hasFastChannel(): boolean {
    return false;
  }

  public getBufferedAmount(): number {
    return this.conn.dataChannel ? this.conn.dataChannel.bufferedAmount : 0;
  }

  public send(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    if (!this.conn.open) {
      if (this.pendingOutgoing.length < 32) {
        this.pendingOutgoing.push(msg);
      }
      return;
    }
    try {
      this.conn.send(msg);
    } catch {
      this.handleClosed();
    }
  }

  public sendFastBinary(data: Uint8Array): void {
    if (this.closed || !this.conn.open) {
      return;
    }
    try {
      this.conn.send(data);
    } catch {
      this.handleClosed();
    }
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    try {
      this.conn.close();
    } catch {
      // Ignore close errors
    }
    this.handleClosed();
  }

  public onMessage(cb: (msg: NetMessage) => void): void {
    this.messageListeners.add(cb);
    while (this.pendingIncoming.length > 0 && !this.closed) {
      const msg = this.pendingIncoming.shift()!;
      cb(msg);
    }
  }

  public onBinaryMessage(cb: (data: Uint8Array) => void): void {
    this.binaryListeners.add(cb);
    while (this.pendingIncomingBinary.length > 0 && !this.closed) {
      const bin = this.pendingIncomingBinary.shift()!;
      cb(bin);
    }
  }

  public onClose(cb: () => void): void {
    this.closeListeners.add(cb);
  }

  private dispatchBinary(data: Uint8Array): void {
    if (this.binaryListeners.size === 0) {
      if (this.pendingIncomingBinary.length < 16) {
        this.pendingIncomingBinary.push(data);
      }
      return;
    }
    for (const listener of this.binaryListeners) {
      listener(data);
    }
  }

  private handleClosed(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.open = false;
    this.pendingIncoming.length = 0;
    this.pendingIncomingBinary.length = 0;
    this.pendingOutgoing.length = 0;
    for (const listener of this.closeListeners) {
      listener();
    }
    this.messageListeners.clear();
    this.binaryListeners.clear();
    this.closeListeners.clear();
  }
}

class LocalBroadcastConnection implements NetConnection {
  public readonly id: string;
  public readonly kind = 'local' as const;

  private readonly channel: BroadcastChannel;
  private readonly joinCode: string;
  private readonly localId: string;
  private readonly remoteId: string;
  private readonly messageListeners = new Set<(msg: NetMessage) => void>();
  private readonly binaryListeners = new Set<(data: Uint8Array) => void>();
  private readonly closeListeners = new Set<() => void>();
  private readonly onDestroySelf?: () => void;
  private closed = false;

  constructor(
    id: string,
    channel: BroadcastChannel,
    joinCode: string,
    localId: string,
    remoteId: string,
    onDestroySelf?: () => void,
  ) {
    this.id = id;
    this.channel = channel;
    this.joinCode = joinCode;
    this.localId = localId;
    this.remoteId = remoteId;
    this.onDestroySelf = onDestroySelf;
  }

  public isOpen(): boolean {
    return !this.closed;
  }

  public hasFastChannel(): boolean {
    return true;
  }

  public getBufferedAmount(): number {
    return 0;
  }

  public deliverIncoming(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    for (const listener of this.messageListeners) {
      listener(msg);
    }
  }

  public deliverIncomingBinary(data: Uint8Array): void {
    if (this.closed) {
      return;
    }
    for (const listener of this.binaryListeners) {
      listener(data);
    }
  }

  public deliverRemoteClose(): void {
    this.finalizeClose();
  }

  public send(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    const envelope: LocalEnvelope = {
      kind: 'LOCAL_DATA',
      joinCode: this.joinCode,
      from: this.localId,
      to: this.remoteId,
      payload: msg,
    };
    try {
      this.channel.postMessage(envelope);
    } catch {
      this.finalizeClose();
    }
  }

  public sendFastBinary(data: Uint8Array): void {
    if (this.closed) {
      return;
    }
    const envelope: LocalEnvelope = {
      kind: 'LOCAL_BIN',
      joinCode: this.joinCode,
      from: this.localId,
      to: this.remoteId,
      payload: data,
    };
    try {
      this.channel.postMessage(envelope);
    } catch {
      this.finalizeClose();
    }
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    const envelope: LocalEnvelope = {
      kind: 'LOCAL_CLOSE',
      joinCode: this.joinCode,
      from: this.localId,
      to: this.remoteId,
    };
    try {
      this.channel.postMessage(envelope);
    } catch {
      // Ignore postMessage failure on closed channel
    }
    this.finalizeClose();
  }

  public onMessage(cb: (msg: NetMessage) => void): void {
    this.messageListeners.add(cb);
  }

  public onBinaryMessage(cb: (data: Uint8Array) => void): void {
    this.binaryListeners.add(cb);
  }

  public onClose(cb: () => void): void {
    this.closeListeners.add(cb);
  }

  private finalizeClose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    for (const listener of this.closeListeners) {
      listener();
    }
    this.messageListeners.clear();
    this.binaryListeners.clear();
    this.closeListeners.clear();
    this.onDestroySelf?.();
  }
}

class MqttRelayConnection implements NetConnection {
  public readonly id: string;
  public readonly kind = 'relay' as const;

  private readonly mqtt: MqttWssClient;
  private readonly targetTopic: string;
  private readonly localId: string;
  private readonly remoteId: string;
  private readonly messageListeners = new Set<(msg: NetMessage) => void>();
  private readonly binaryListeners = new Set<(data: Uint8Array) => void>();
  private readonly closeListeners = new Set<() => void>();
  private readonly pendingIncoming: NetMessage[] = [];
  private readonly pendingIncomingBinary: Uint8Array[] = [];
  private readonly onDestroySelf?: () => void;
  private lastActivityAt = Date.now();
  private closed = false;

  constructor(
    id: string,
    mqtt: MqttWssClient,
    targetTopic: string,
    localId: string,
    remoteId: string,
    onDestroySelf?: () => void,
  ) {
    this.id = id;
    this.mqtt = mqtt;
    this.targetTopic = targetTopic;
    this.localId = localId;
    this.remoteId = remoteId;
    this.onDestroySelf = onDestroySelf;
  }

  public isOpen(): boolean {
    return !this.closed && this.mqtt.isConnected();
  }

  public hasFastChannel(): boolean {
    return false;
  }

  public getBufferedAmount(): number {
    return this.mqtt.getBufferedAmount();
  }

  public getLastActivityAt(): number {
    return this.lastActivityAt;
  }

  public markActivity(): void {
    this.lastActivityAt = Date.now();
  }

  public deliverIncoming(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    this.lastActivityAt = Date.now();
    if (this.messageListeners.size === 0) {
      this.pendingIncoming.push(msg);
      return;
    }
    for (const listener of this.messageListeners) {
      listener(msg);
    }
  }

  public deliverIncomingBinary(data: Uint8Array): void {
    if (this.closed) {
      return;
    }
    this.lastActivityAt = Date.now();
    if (this.binaryListeners.size === 0) {
      if (this.pendingIncomingBinary.length < 16) {
        this.pendingIncomingBinary.push(data);
      }
      return;
    }
    for (const listener of this.binaryListeners) {
      listener(data);
    }
  }

  public deliverRemoteClose(): void {
    this.finalizeClose();
  }

  public sendHeartbeat(): void {
    if (this.closed) {
      return;
    }
    const env: RelayEnvelope = {
      kind: 'RELAY_HEARTBEAT',
      from: this.localId,
      to: this.remoteId,
    };
    this.mqtt.publish(this.targetTopic, JSON.stringify(env));
  }

  public send(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    const env: RelayEnvelope = {
      kind: 'RELAY_DATA',
      from: this.localId,
      to: this.remoteId,
      payload: msg,
    };
    this.mqtt.publish(this.targetTopic, JSON.stringify(env));
  }

  public sendFastBinary(data: Uint8Array): void {
    if (this.closed) {
      return;
    }
    const frame = encodeRelayBinaryFrame(this.localId, this.remoteId, data);
    this.mqtt.publishBinary(this.targetTopic, frame);
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    const env: RelayEnvelope = {
      kind: 'RELAY_CLOSE',
      from: this.localId,
      to: this.remoteId,
    };
    this.mqtt.publish(this.targetTopic, JSON.stringify(env));
    this.finalizeClose();
  }

  public onMessage(cb: (msg: NetMessage) => void): void {
    this.messageListeners.add(cb);
    while (this.pendingIncoming.length > 0 && !this.closed) {
      const msg = this.pendingIncoming.shift()!;
      cb(msg);
    }
  }

  public onBinaryMessage(cb: (data: Uint8Array) => void): void {
    this.binaryListeners.add(cb);
    while (this.pendingIncomingBinary.length > 0 && !this.closed) {
      const bin = this.pendingIncomingBinary.shift()!;
      cb(bin);
    }
  }

  public onClose(cb: () => void): void {
    this.closeListeners.add(cb);
  }

  private finalizeClose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.pendingIncoming.length = 0;
    this.pendingIncomingBinary.length = 0;
    for (const listener of this.closeListeners) {
      listener();
    }
    this.messageListeners.clear();
    this.binaryListeners.clear();
    this.closeListeners.clear();
    this.onDestroySelf?.();
  }
}

export interface HostTransportOptions {
  readonly joinCode: string;
  readonly onConnection: (conn: NetConnection) => void;
  readonly onStatusChange?: (status: HostTransportStatus) => void;
}

/**
 * Accepts incoming client connections over ALL THREE transports simultaneously:
 * 1. Local BroadcastChannel (same-PC instant, offline-capable)
 * 2. Direct PeerJS WebRTC P2P (lowest latency when NAT permits)
 * 3. Universal WSS Relay via MQTT-over-WSS (works behind 100% of Symmetric NATs & firewalls)
 */
export class HostServerTransport {
  private readonly joinCode: string;
  private readonly hostToken: string;
  private readonly onConnection: (conn: NetConnection) => void;
  private readonly onStatusChange?: (status: HostTransportStatus) => void;

  private localChannel: BroadcastChannel | null = null;
  private readonly localConnections = new Map<string, LocalBroadcastConnection>();
  private peer: Peer | null = null;
  private readonly peerConnections = new Set<PeerJsConnection>();
  private relayMqtt: MqttWssClient | null = null;
  private readonly relayConnections = new Map<string, MqttRelayConnection>();
  private relayHeartbeatTimer: number | null = null;

  private localReady = false;
  private peerReady = false;
  private relayReady = false;
  private peerError: string | null = null;
  private destroyed = false;

  constructor(options: HostTransportOptions) {
    this.joinCode = normalizeJoinCode(options.joinCode);
    this.hostToken = createUniqueToken('host');
    this.onConnection = options.onConnection;
    this.onStatusChange = options.onStatusChange;

    this.initLocalChannel();
    this.initRelayTransport();
    this.initPeerJs();
  }

  public getJoinCode(): string {
    return this.joinCode;
  }

  public getStatus(): HostTransportStatus {
    const onlineReady = this.peerReady || this.relayReady;
    return {
      localReady: this.localReady,
      peerReady: this.peerReady,
      relayReady: this.relayReady,
      onlineReady,
      // Only show a blocking error if BOTH PeerJS and WSS Relay failed
      onlineError: onlineReady ? null : this.peerError,
    };
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    if (this.relayHeartbeatTimer !== null) {
      window.clearInterval(this.relayHeartbeatTimer);
      this.relayHeartbeatTimer = null;
    }

    for (const conn of [...this.localConnections.values()]) {
      conn.close();
    }
    this.localConnections.clear();

    for (const conn of [...this.relayConnections.values()]) {
      conn.close();
    }
    this.relayConnections.clear();

    for (const conn of [...this.peerConnections]) {
      conn.close();
    }
    this.peerConnections.clear();

    if (this.localChannel) {
      this.localChannel.onmessage = null;
      this.localChannel.close();
      this.localChannel = null;
    }

    if (this.relayMqtt) {
      this.relayMqtt.destroy();
      this.relayMqtt = null;
    }

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore peer destroy error
      }
      this.peer = null;
    }
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatus());
  }

  private initLocalChannel(): void {
    const channel = createBroadcastChannelSafe(LOCAL_NET_CHANNEL_NAME);
    if (!channel) {
      this.localReady = false;
      this.emitStatus();
      return;
    }

    this.localChannel = channel;
    this.localReady = true;
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (this.destroyed || !event.data || typeof event.data !== 'object') {
        return;
      }
      const env = event.data as LocalEnvelope;
      if (env.joinCode !== this.joinCode) {
        return;
      }

      if (env.kind === 'LOCAL_PING') {
        const pong: LocalEnvelope = {
          kind: 'LOCAL_PONG',
          joinCode: this.joinCode,
          hostToken: this.hostToken,
          clientId: env.clientId,
        };
        channel.postMessage(pong);
        return;
      }

      if (env.kind === 'LOCAL_CONNECT') {
        if (this.localConnections.has(env.clientId)) {
          return;
        }
        const conn = new LocalBroadcastConnection(
          env.clientId,
          channel,
          this.joinCode,
          this.hostToken,
          env.clientId,
          () => {
            this.localConnections.delete(env.clientId);
          },
        );
        this.localConnections.set(env.clientId, conn);
        const ack: LocalEnvelope = {
          kind: 'LOCAL_CONNECTED',
          joinCode: this.joinCode,
          hostToken: this.hostToken,
          clientId: env.clientId,
        };
        channel.postMessage(ack);
        this.onConnection(conn);
        return;
      }

      if (env.kind === 'LOCAL_DATA' && env.to === this.hostToken) {
        const conn = this.localConnections.get(env.from);
        conn?.deliverIncoming(env.payload);
        return;
      }

      if (env.kind === 'LOCAL_BIN' && env.to === this.hostToken) {
        const conn = this.localConnections.get(env.from);
        conn?.deliverIncomingBinary(env.payload);
        return;
      }

      if (env.kind === 'LOCAL_CLOSE' && env.to === this.hostToken) {
        const conn = this.localConnections.get(env.from);
        conn?.deliverRemoteClose();
      }
    };
    this.emitStatus();
  }

  private initRelayTransport(): void {
    const hostTopic = relayHostTopic(this.joinCode);
    const mqtt = new MqttWssClient({
      onReady: () => {
        if (this.destroyed) {
          return;
        }
        this.relayReady = true;
        this.emitStatus();
      },
      onDisconnect: () => {
        if (this.destroyed) {
          return;
        }
        this.relayReady = false;
        this.emitStatus();
      },
      onBinaryMessage: (topic, rawPayload) => {
        if (this.destroyed || topic !== hostTopic) {
          return;
        }
        const frame = decodeRelayBinaryFrame(rawPayload);
        if (!frame || frame.to !== this.hostToken) {
          return;
        }
        this.relayConnections.get(frame.from)?.deliverIncomingBinary(frame.payload);
      },
      onMessage: (topic, payload) => {
        if (this.destroyed || topic !== hostTopic || !payload) {
          return;
        }
        let env: RelayEnvelope;
        try {
          env = JSON.parse(payload) as RelayEnvelope;
        } catch {
          return;
        }
        if (!env || typeof env !== 'object') {
          return;
        }

        if (env.kind === 'RELAY_CONNECT' && env.joinCode === this.joinCode) {
          const clientTopic = relayClientTopic(this.joinCode, env.clientId);
          let conn = this.relayConnections.get(env.clientId);
          if (!conn) {
            conn = new MqttRelayConnection(
              env.clientId,
              mqtt,
              clientTopic,
              this.hostToken,
              env.clientId,
              () => {
                this.relayConnections.delete(env.clientId);
              },
            );
            this.relayConnections.set(env.clientId, conn);
            this.onConnection(conn);
          } else {
            conn.markActivity();
          }

          const ack: RelayEnvelope = {
            kind: 'RELAY_CONNECTED',
            hostToken: this.hostToken,
            clientId: env.clientId,
            joinCode: this.joinCode,
          };
          mqtt.publish(clientTopic, JSON.stringify(ack));
          return;
        }

        if (env.kind === 'RELAY_DATA' && env.to === this.hostToken) {
          this.relayConnections.get(env.from)?.deliverIncoming(env.payload);
          return;
        }

        if (env.kind === 'RELAY_HEARTBEAT' && env.to === this.hostToken) {
          const conn = this.relayConnections.get(env.from);
          if (conn) {
            conn.markActivity();
            conn.sendHeartbeat();
          }
          return;
        }

        if (env.kind === 'RELAY_CLOSE' && env.to === this.hostToken) {
          this.relayConnections.get(env.from)?.deliverRemoteClose();
        }
      },
    });
    mqtt.subscribe(hostTopic);
    this.relayMqtt = mqtt;

    this.relayHeartbeatTimer = window.setInterval(() => {
      if (this.destroyed) {
        return;
      }
      const now = Date.now();
      for (const conn of [...this.relayConnections.values()]) {
        if (now - conn.getLastActivityAt() > RELAY_STALE_TIMEOUT_MS) {
          conn.deliverRemoteClose();
        } else {
          conn.sendHeartbeat();
        }
      }
    }, RELAY_HEARTBEAT_INTERVAL_MS);
  }

  private initPeerJs(): void {
    try {
      const peerId = codeToPeerId(this.joinCode);
      const peer = new Peer(peerId, PEER_OPTIONS);
      this.peer = peer;

      peer.on('open', () => {
        if (this.destroyed) {
          return;
        }
        this.peerReady = true;
        this.peerError = null;
        this.emitStatus();
      });

      peer.on('connection', (dataConn: DataConnection) => {
        if (this.destroyed) {
          dataConn.close();
          return;
        }
        // Construct PeerJsConnection IMMEDIATELY so 'data' listeners are attached before 'open'
        const connId = createUniqueToken('peer');
        const wrapped = new PeerJsConnection(connId, dataConn);
        this.peerConnections.add(wrapped);
        wrapped.onClose(() => {
          this.peerConnections.delete(wrapped);
        });
        this.onConnection(wrapped);
      });

      peer.on('error', (err: { type?: string; message?: string }) => {
        if (this.destroyed) {
          return;
        }
        this.peerReady = false;
        if (err.type === 'unavailable-id') {
          this.peerError =
            'Direct P2P code already in use (WSS Relay still active).';
        } else {
          this.peerError =
            err.message ||
            'Direct P2P signaling unavailable (WSS Relay still active).';
        }
        this.emitStatus();
      });

      peer.on('disconnected', () => {
        if (this.destroyed || peer.destroyed) {
          return;
        }
        this.peerReady = false;
        this.emitStatus();
        window.setTimeout(() => {
          if (
            !this.destroyed &&
            this.peer === peer &&
            !peer.destroyed &&
            peer.disconnected
          ) {
            try {
              peer.reconnect();
            } catch {
              // Ignore reconnect failure
            }
          }
        }, 2500);
      });
    } catch {
      this.peerReady = false;
      this.peerError = 'WebRTC unavailable in this browser.';
      this.emitStatus();
    }
  }
}

/**
 * Connects to a host using:
 * 1. Local BroadcastChannel probe (150ms, instant for same-PC tabs)
 * 2. Direct PeerJS WebRTC P2P raced with Universal WSS Relay (starts after 900ms head-start
 *    or immediately if PeerJS fails), so friends behind Symmetric NAT or strict firewalls
 *    always connect cleanly in ~1–2s instead of timing out!
 */
export async function connectToServerTransport(
  rawJoinCode: string,
  timeoutMs = 10000,
): Promise<NetConnection> {
  const joinCode = normalizeJoinCode(rawJoinCode);
  if (!joinCode) {
    throw new Error('Please enter a valid join code.');
  }

  // 1. Instant local same-origin probe
  const localConn = await tryConnectLocal(joinCode, 160);
  if (localConn) {
    return localConn;
  }

  // 2. Race direct WebRTC P2P and Universal WSS Relay
  return connectOnlineWithRelayFallback(joinCode, timeoutMs);
}

function tryConnectLocal(
  joinCode: string,
  probeTimeoutMs: number,
): Promise<NetConnection | null> {
  const channel = createBroadcastChannelSafe(LOCAL_NET_CHANNEL_NAME);
  if (!channel) {
    return Promise.resolve(null);
  }

  const clientId = createUniqueToken('localcli');

  return new Promise<NetConnection | null>((resolve) => {
    let settled = false;
    let conn: LocalBroadcastConnection | null = null;
    let hostToken: string | null = null;

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        channel.onmessage = null;
        channel.close();
        resolve(null);
      }
    }, probeTimeoutMs);

    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (!event.data || typeof event.data !== 'object') {
        return;
      }
      const env = event.data as LocalEnvelope;
      if (env.joinCode !== joinCode) {
        return;
      }

      if (!settled && env.kind === 'LOCAL_PONG' && env.clientId === clientId) {
        hostToken = env.hostToken;
        const connectEnv: LocalEnvelope = {
          kind: 'LOCAL_CONNECT',
          joinCode,
          clientId,
        };
        channel.postMessage(connectEnv);
        return;
      }

      if (
        !settled &&
        env.kind === 'LOCAL_CONNECTED' &&
        env.clientId === clientId
      ) {
        settled = true;
        window.clearTimeout(timer);
        hostToken = env.hostToken;
        conn = new LocalBroadcastConnection(
          clientId,
          channel,
          joinCode,
          clientId,
          hostToken,
          () => {
            channel.onmessage = null;
            channel.close();
          },
        );
        resolve(conn);
        return;
      }

      if (conn && hostToken && env.kind === 'LOCAL_DATA' && env.to === clientId) {
        conn.deliverIncoming(env.payload);
        return;
      }

      if (conn && hostToken && env.kind === 'LOCAL_BIN' && env.to === clientId) {
        conn.deliverIncomingBinary(env.payload);
        return;
      }

      if (
        conn &&
        hostToken &&
        env.kind === 'LOCAL_CLOSE' &&
        env.to === clientId
      ) {
        conn.deliverRemoteClose();
      }
    };

    const ping: LocalEnvelope = {
      kind: 'LOCAL_PING',
      joinCode,
      clientId,
    };
    channel.postMessage(ping);
  });
}

function connectOnlineWithRelayFallback(
  joinCode: string,
  timeoutMs: number,
): Promise<NetConnection> {
  return new Promise<NetConnection>((resolve, reject) => {
    let settled = false;
    let relayStarted = false;
    let peerFailed = false;
    let relayFailed = false;
    let peerErrMsg = '';
    let relayErrMsg = '';
    let cancelPeer: (() => void) | null = null;
    let cancelRelay: (() => void) | null = null;

    const finishSuccess = (
      conn: NetConnection,
      winner: 'peerjs' | 'relay',
    ): void => {
      if (settled) {
        conn.close();
        return;
      }
      settled = true;
      window.clearTimeout(overallTimer);
      window.clearTimeout(relayDelayTimer);
      if (winner === 'peerjs') {
        cancelRelay?.();
      } else {
        cancelPeer?.();
      }
      resolve(conn);
    };

    const maybeFinishFailure = (): void => {
      if (settled) {
        return;
      }
      if (peerFailed && relayFailed) {
        settled = true;
        window.clearTimeout(overallTimer);
        window.clearTimeout(relayDelayTimer);
        reject(
          new Error(
            relayErrMsg ||
              peerErrMsg ||
              `Could not find server "${joinCode}". Make sure the host has started the server.`,
          ),
        );
      }
    };

    const startRelay = (): void => {
      if (settled || relayStarted) {
        return;
      }
      relayStarted = true;
      const attempt = startRelayAttempt(joinCode, Math.max(4000, timeoutMs - 900));
      cancelRelay = attempt.cancel;
      attempt.promise.then(
        (conn) => finishSuccess(conn, 'relay'),
        (err) => {
          relayFailed = true;
          relayErrMsg =
            err instanceof Error
              ? err.message
              : `No server found with code "${joinCode}".`;
          maybeFinishFailure();
        },
      );
    };

    // Start direct PeerJS WebRTC first
    const peerAttempt = startPeerJsAttempt(joinCode, timeoutMs);
    cancelPeer = peerAttempt.cancel;
    peerAttempt.promise.then(
      (conn) => finishSuccess(conn, 'peerjs'),
      (err) => {
        peerFailed = true;
        peerErrMsg =
          err instanceof Error
            ? err.message
            : `PeerJS failed for "${joinCode}".`;
        // If PeerJS failed early, start WSS Relay immediately without waiting!
        window.clearTimeout(relayDelayTimer);
        startRelay();
        maybeFinishFailure();
      },
    );

    // Give direct WebRTC a brief 900ms head-start, then also start Universal WSS Relay in parallel
    const relayDelayTimer = window.setTimeout(() => {
      startRelay();
    }, 900);

    const overallTimer = window.setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(relayDelayTimer);
      cancelPeer?.();
      cancelRelay?.();
      reject(
        new Error(
          `No server responded for code "${joinCode}". Check that the host is running the latest version and the join code matches.`,
        ),
      );
    }, timeoutMs);
  });
}

function startPeerJsAttempt(
  joinCode: string,
  timeoutMs: number,
): { promise: Promise<NetConnection>; cancel: () => void } {
  let cancelFn = (): void => {};

  const promise = new Promise<NetConnection>((resolve, reject) => {
    let settled = false;
    const targetPeerId = codeToPeerId(joinCode);
    const peer = new Peer(PEER_OPTIONS);
    let dataConn: DataConnection | null = null;

    const cleanupOnFail = (errMsg: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      try {
        dataConn?.close();
      } catch {
        // Ignore
      }
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      reject(new Error(errMsg));
    };

    cancelFn = () => cleanupOnFail('Cancelled');

    const timer = window.setTimeout(() => {
      cleanupOnFail(`Direct WebRTC timed out for "${joinCode}".`);
    }, timeoutMs);

    peer.on('open', () => {
      if (settled) {
        return;
      }
      dataConn = peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'binary',
      });

      dataConn.on('open', () => {
        if (settled || !dataConn) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        const wrapped = new PeerJsConnection(
          createUniqueToken('cli'),
          dataConn,
        );
        wrapped.onClose(() => {
          try {
            peer.destroy();
          } catch {
            // Ignore
          }
        });
        resolve(wrapped);
      });

      dataConn.on('error', (err) => {
        cleanupOnFail(
          err instanceof Error
            ? err.message
            : `Failed to connect to server "${joinCode}".`,
        );
      });

      dataConn.on('close', () => {
        cleanupOnFail(`Server "${joinCode}" closed the connection.`);
      });
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (err.type === 'peer-unavailable') {
        cleanupOnFail(`No server found with code "${joinCode}".`);
      } else {
        cleanupOnFail(
          err.message || `Could not reach signaling server for "${joinCode}".`,
        );
      }
    });
  });

  return { promise, cancel: cancelFn };
}

function startRelayAttempt(
  joinCode: string,
  timeoutMs: number,
): { promise: Promise<NetConnection>; cancel: () => void } {
  let activeCancels: (() => void)[] = [];

  const promise = new Promise<NetConnection>((resolve, reject) => {
    let settled = false;
    let remainingBrokers = DEFAULT_MQTT_WSS_BROKERS.length;
    let secondaryTimer: number | null = null;

    const cleanupAll = (winnerCancel?: () => void): void => {
      if (secondaryTimer !== null) {
        window.clearTimeout(secondaryTimer);
        secondaryTimer = null;
      }
      for (const c of activeCancels) {
        if (c !== winnerCancel) {
          c();
        }
      }
      activeCancels = [];
    };

    const overallTimer = window.setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      cleanupAll();
      reject(
        new Error(
          `No server found with code "${joinCode}". Make sure the host has started the server.`,
        ),
      );
    }, timeoutMs);

    const launchBroker = (brokerUrl: string): void => {
      if (settled) {
        return;
      }
      const single = startSingleBrokerRelay(
        joinCode,
        brokerUrl,
        Math.max(3000, timeoutMs),
      );
      activeCancels.push(single.cancel);
      single.promise.then(
        (conn) => {
          if (settled) {
            conn.close();
            return;
          }
          settled = true;
          window.clearTimeout(overallTimer);
          cleanupAll(single.cancel);
          resolve(conn);
        },
        () => {
          remainingBrokers -= 1;
          if (!settled && remainingBrokers <= 0) {
            settled = true;
            window.clearTimeout(overallTimer);
            cleanupAll();
            reject(
              new Error(
                `No server found with code "${joinCode}". Make sure the host has started the server.`,
              ),
            );
          }
        },
      );
    };

    // Launch primary fast broker immediately (HiveMQ, ~32ms RTT)
    launchBroker(DEFAULT_MQTT_WSS_BROKERS[0]);

    // If primary hasn't matched in 1.8s, also probe secondary broker (EMQX) in case host fell back to it
    if (DEFAULT_MQTT_WSS_BROKERS.length > 1) {
      secondaryTimer = window.setTimeout(() => {
        secondaryTimer = null;
        for (let i = 1; i < DEFAULT_MQTT_WSS_BROKERS.length; i++) {
          launchBroker(DEFAULT_MQTT_WSS_BROKERS[i]);
        }
      }, 1800);
    }

    activeCancels.push(() => {
      if (!settled) {
        settled = true;
        window.clearTimeout(overallTimer);
        if (secondaryTimer !== null) {
          window.clearTimeout(secondaryTimer);
          secondaryTimer = null;
        }
      }
    });
  });

  return {
    promise,
    cancel: () => {
      for (const c of [...activeCancels]) {
        c();
      }
      activeCancels = [];
    },
  };
}

function startSingleBrokerRelay(
  joinCode: string,
  brokerUrl: string,
  timeoutMs: number,
): { promise: Promise<NetConnection>; cancel: () => void } {
  let cancelFn = (): void => {};

  const promise = new Promise<NetConnection>((resolve, reject) => {
    let settled = false;
    const clientId = createUniqueToken('rcli');
    const hostTopic = relayHostTopic(joinCode);
    const clientTopic = relayClientTopic(joinCode, clientId);
    let conn: MqttRelayConnection | null = null;
    let hostToken: string | null = null;
    let retryConnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;

    const fail = (reason: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      if (retryConnectTimer !== null) {
        window.clearInterval(retryConnectTimer);
        retryConnectTimer = null;
      }
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      mqtt.destroy();
      reject(new Error(reason));
    };

    cancelFn = () => fail('Cancelled');

    const timer = window.setTimeout(() => {
      fail(`Relay timeout on ${brokerUrl}`);
    }, timeoutMs);

    const sendConnectProbe = (): void => {
      if (settled || !mqtt.isConnected()) {
        return;
      }
      const probe: RelayEnvelope = {
        kind: 'RELAY_CONNECT',
        clientId,
        joinCode,
      };
      mqtt.publish(hostTopic, JSON.stringify(probe));
    };

    const mqtt = new MqttWssClient({
      brokers: [brokerUrl],
      autoReconnect: false,
      onSubAck: () => {
        if (settled) {
          return;
        }
        sendConnectProbe();
        if (retryConnectTimer === null) {
          retryConnectTimer = window.setInterval(() => {
            sendConnectProbe();
          }, 800);
        }
      },
      onDisconnect: () => {
        if (!settled) {
          fail('Relay broker disconnected');
        } else if (conn) {
          conn.deliverRemoteClose();
        }
      },
      onBinaryMessage: (topic, rawPayload) => {
        if (topic !== clientTopic || !conn || !hostToken) {
          return;
        }
        const frame = decodeRelayBinaryFrame(rawPayload);
        if (!frame || frame.to !== clientId) {
          return;
        }
        conn.deliverIncomingBinary(frame.payload);
      },
      onMessage: (topic, payload) => {
        if (topic !== clientTopic || !payload) {
          return;
        }
        let env: RelayEnvelope;
        try {
          env = JSON.parse(payload) as RelayEnvelope;
        } catch {
          return;
        }
        if (!env || typeof env !== 'object') {
          return;
        }

        if (
          !settled &&
          env.kind === 'RELAY_CONNECTED' &&
          env.clientId === clientId &&
          env.joinCode === joinCode
        ) {
          settled = true;
          window.clearTimeout(timer);
          if (retryConnectTimer !== null) {
            window.clearInterval(retryConnectTimer);
            retryConnectTimer = null;
          }
          hostToken = env.hostToken;

          conn = new MqttRelayConnection(
            clientId,
            mqtt,
            hostTopic,
            clientId,
            hostToken,
            () => {
              if (heartbeatTimer !== null) {
                window.clearInterval(heartbeatTimer);
                heartbeatTimer = null;
              }
              mqtt.destroy();
            },
          );

          heartbeatTimer = window.setInterval(() => {
            if (!conn || !conn.isOpen()) {
              return;
            }
            if (Date.now() - conn.getLastActivityAt() > RELAY_STALE_TIMEOUT_MS) {
              conn.deliverRemoteClose();
              return;
            }
            conn.sendHeartbeat();
          }, RELAY_HEARTBEAT_INTERVAL_MS);

          resolve(conn);
          return;
        }

        if (conn && hostToken && env.kind === 'RELAY_DATA' && env.to === clientId) {
          conn.deliverIncoming(env.payload);
          return;
        }

        if (
          conn &&
          hostToken &&
          env.kind === 'RELAY_HEARTBEAT' &&
          env.to === clientId
        ) {
          conn.markActivity();
          return;
        }

        if (
          conn &&
          hostToken &&
          env.kind === 'RELAY_CLOSE' &&
          env.to === clientId
        ) {
          conn.deliverRemoteClose();
        }
      },
    });

    mqtt.subscribe(clientTopic);
  });

  return { promise, cancel: cancelFn };
}

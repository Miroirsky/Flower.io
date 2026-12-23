import { Container } from 'pixi.js';
import { resolveCircleMapCollision } from '../data/map';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import type { LootDrop } from '../entities/LootDrop';
import { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import type { CombatSystem } from '../systems/CombatSystem';
import type {
  EnemySystem,
  MultiplayerEnemyHooks,
  SimulationPlayerParticipant,
} from '../systems/EnemySystem';
import type { InventoryManager } from '../systems/InventoryManager';
import type { MovementSystem } from '../systems/MovementSystem';
import { PetalSystem, type ReviveAnimationState } from '../systems/PetalSystem';
import type { MapPlayerMarker } from '../ui/MapUI';
import { clamp } from '../utils/math';
import {
  BIN_PKT_INPUT,
  BIN_PKT_PING,
  BIN_PKT_PONG,
  BIN_PKT_RELAY_FWD,
  BIN_PKT_SNAPSHOT,
  ClientBinarySnapshotDecoder,
  decodeBinaryInputBundle,
  decodeBinaryPing,
  decodeBinaryPong,
  decodeBinaryRelayForward,
  encodeBinaryInputBundle,
  encodeBinaryPing,
  encodeBinaryPong,
  encodeBinaryRelayForward,
  encodeBinarySnapshot,
  HostClientDeltaHistory,
} from './binaryCodec';
import { NetworkClockSync } from './InterpolationBuffer';
import {
  HostMeshTopologyPlanner,
  PeerMeshManager,
  type HostClientLinkNode,
  type HostMeshRoutingPlan,
} from './PeerMesh';
import {
  generateRandomJoinCode,
  MAX_PLAYER_LIMIT,
  MIN_PLAYER_LIMIT,
  normalizeJoinCode,
  sanitizePlayerName,
  sanitizeServerName,
  type ClientInputState,
  type ClientToHostMessage,
  type EquippedPetalSpec,
  type HostServerConfig,
  type HostToClientMessage,
  type MeshPeerInfo,
  type NetEnemyState,
  type NetLootState,
  type NetMessage,
  type NetPlayerState,
  type NetworkTelemetry,
  type PartyFollowTransferPayload,
  type PartyInfo,
  type PartyInviteInfo,
  type ServerInfoSnapshot,
  type ServerListing,
  type WireInputTuple,
  type WireSnapshotMeta,
} from './protocol';
import { RemotePlayerVisual } from './RemotePlayerVisual';
import {
  getEffectiveBufferedAmount,
  RtcFastChannelOverlay,
  sendBinaryPreferred,
  sendControlPreferred,
} from './RtcUpgrade';
import { ServerDirectory } from './ServerDirectory';
import {
  connectToServerTransport,
  HostServerTransport,
  type HostTransportStatus,
  type NetConnection,
} from './Transport';
import {
  decodeWireInput,
  decodeWireSnapshot,
  encodeWireInput,
  type PlayerMetaCache,
} from './wireCodec';

const PLAYER_NAME_STORAGE_KEY = 'flowerio_player_name_v1';
const HOST_CONFIG_STORAGE_KEY = 'flowerio_host_config_v1';
const FAST_SNAPSHOT_INTERVAL_SEC = 1 / 30;
const PEERJS_SNAPSHOT_INTERVAL_SEC = 1 / 25;
const RELAY_SNAPSHOT_INTERVAL_SEC = 1 / 20;
const CLIENT_INPUT_INTERVAL_SEC = 1 / 30;
const RELAY_INPUT_INTERVAL_SEC = 1 / 20;
const CLIENT_URGENT_INPUT_MIN_SEC = 1 / 60;
const MESH_POSE_INTERVAL_SEC = 1 / 30;
const IDLE_INPUT_KEEPALIVE_SEC = 0.22;
const PING_INTERVAL_SEC = 2.0;
const TOPOLOGY_RECOMPUTE_INTERVAL_SEC = 1.5;
const UI_HUD_REFRESH_INTERVAL_SEC = 0.25;
const MAX_PREDICTION_HISTORY = 64;
const MAX_BUFFERED_P2P_BYTES = 16384;
const MAX_BUFFERED_RELAY_BYTES = 24576;
const INVITE_TTL_MS = 35000;
const TRANSFER_TOKEN_TTL_MS = 25000;

export type MultiplayerMode = 'solo' | 'host' | 'client' | 'connecting';

export interface ToastNotification {
  readonly id: number;
  readonly message: string;
  readonly tone: 'info' | 'success' | 'warn' | 'error';
  readonly petalIcon?: {
    readonly petalId: PetalTypeId;
    readonly rarity: Rarity;
  };
}

export interface LocalDownedStatus {
  readonly respawnRemaining: number;
  readonly reviveProgress: number;
  readonly isBeingRevived: boolean;
  readonly reviverName: string | null;
}

export interface ServerPlayerSummary {
  readonly id: string;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly isHost: boolean;
  readonly isLocal: boolean;
  readonly partyId: string | null;
}

export interface MultiplayerUISnapshot {
  readonly mode: MultiplayerMode;
  readonly playerName: string;
  readonly localPlayerId: string;
  readonly hostConfig: HostServerConfig;
  readonly hostTransportStatus: HostTransportStatus | null;
  readonly serverInfo: ServerInfoSnapshot | null;
  readonly players: ServerPlayerSummary[];
  readonly parties: PartyInfo[];
  readonly localParty: PartyInfo | null;
  readonly incomingInvites: PartyInviteInfo[];
  readonly serverListings: ServerListing[];
  readonly statusMessage: string | null;
  readonly lastError: string | null;
  readonly pingMs: number | null;
  readonly connectionKind: NetConnection['kind'] | null;
  readonly telemetry: NetworkTelemetry;
}

interface HostClientRecord {
  readonly id: string;
  name: string;
  readonly conn: NetConnection;
  rtcOverlay: RtcFastChannelOverlay | null;
  readonly deltaHistory: HostClientDeltaHistory;
  readonly player: Player;
  readonly petalSystem: PetalSystem;
  equipped: (EquippedPetalSpec | null)[];
  lastInput: ClientInputState;
  viewportHalfW: number;
  viewportHalfH: number;
  lastInputSeq: number;
  lastAckedSnapshotTick: number;
  lastSentSnapshotTick: number;
  lastSentMetaVersion: number;
  snapshotAccumSec: number;
  estimatedRttMs: number;
  bridgedViaHelperId: string | null;
  helperForIds: string[];
}

interface PredictionHistoryEntry {
  readonly seq: number;
  readonly input: ClientInputState;
  readonly dt: number;
  x: number;
  y: number;
}

export interface MultiplayerManagerDeps {
  readonly localPlayer: Player;
  readonly localPetalSystem: PetalSystem;
  readonly inventoryManager: InventoryManager;
  readonly movementSystem: MovementSystem;
  readonly enemySystem: EnemySystem;
  readonly combatSystem: CombatSystem;
  readonly onForceRespawnReset?: () => void;
  readonly onToast?: (toast: ToastNotification) => void;
}

function createTransferToken(): string {
  return `xfer_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

function loadSavedPlayerName(): string {
  try {
    const stored = window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY);
    if (stored && stored.trim()) {
      return sanitizePlayerName(stored);
    }
  } catch {
    // Ignore
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  const generated = `Flower${suffix}`;
  try {
    window.localStorage.setItem(PLAYER_NAME_STORAGE_KEY, generated);
  } catch {
    // Ignore
  }
  return generated;
}

function loadSavedHostConfig(): HostServerConfig {
  const defaults: HostServerConfig = {
    serverName: 'Flower Meadow',
    joinCode: generateRandomJoinCode(6),
    playerLimit: 8,
    isPublic: true,
    password: '',
    spawnRateMultiplier: 1.0,
  };
  try {
    const raw = window.localStorage.getItem(HOST_CONFIG_STORAGE_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<HostServerConfig>;
    const joinCode = normalizeJoinCode(parsed.joinCode ?? '') || defaults.joinCode;
    return {
      serverName: sanitizeServerName(parsed.serverName ?? defaults.serverName),
      joinCode,
      playerLimit: clamp(
        Math.round(parsed.playerLimit ?? defaults.playerLimit),
        MIN_PLAYER_LIMIT,
        MAX_PLAYER_LIMIT,
      ),
      isPublic: typeof parsed.isPublic === 'boolean' ? parsed.isPublic : true,
      password: typeof parsed.password === 'string' ? parsed.password.slice(0, 32) : '',
      spawnRateMultiplier: clamp(
        typeof parsed.spawnRateMultiplier === 'number'
          ? parsed.spawnRateMultiplier
          : 1.0,
        0.25,
        3.0,
      ),
    };
  } catch {
    return defaults;
  }
}

export class MultiplayerManager {
  public readonly remotePlayersLayer: Container;
  public readonly remotePetalsLayer: Container;

  private readonly deps: MultiplayerManagerDeps;
  private readonly directory: ServerDirectory;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeInventory: () => void;
  private readonly unsubscribeDirectory: () => void;

  private mode: MultiplayerMode = 'solo';
  private playerName: string;
  private localPlayerId = 'local';
  private hostConfig: HostServerConfig;
  private statusMessage: string | null = null;
  private lastError: string | null = null;
  private toastSeq = 1;

  // --- Host-mode authoritative state ---
  private hostTransport: HostServerTransport | null = null;
  private hostTransportStatus: HostTransportStatus | null = null;
  private readonly hostClients = new Map<string, HostClientRecord>();
  private readonly hostParties = new Map<string, PartyInfo>();
  private readonly hostPendingInvites = new Map<string, Set<string>>(); // targetPlayerId -> Set<partyId>
  private readonly hostTransferTokens = new Map<
    string,
    { partyId: string; expiresAt: number }
  >();
  private hostClientSeq = 1;
  private hostPartySeq = 1;
  private hostMetaVersion = 1;
  private hostSnapshotTick = 0;
  private hostTopologyTimer = 0;
  private hostHudRefreshTimer = 0;
  private readonly hostTopologyPlanner = new HostMeshTopologyPlanner();
  private hostRoutingPlan: HostMeshRoutingPlan = {
    bridgeHelperByClient: new Map(),
    clusterGroups: [],
    helperTargetsByHelper: new Map(),
  };
  private readonly reusableParticipants: SimulationPlayerParticipant[] = [];
  private readonly hostDaisyQueryScratch: import('../entities/Enemy').Enemy[] = [];
  private readonly hostDownedStates = new Map<
    string,
    {
      respawnRemaining: number;
      reviveElapsed: number;
      reviverId: string | null;
    }
  >();
  private readonly hostReviveTargetByReviver = new Map<string, string>();

  // --- Client-mode state ---
  private clientConn: NetConnection | null = null;
  private clientRtcOverlay: RtcFastChannelOverlay | null = null;
  private readonly clientBinaryDecoder = new ClientBinarySnapshotDecoder();
  private readonly clientClockSync = new NetworkClockSync();
  private readonly peerMesh: PeerMeshManager;
  private clientServerInfo: ServerInfoSnapshot | null = null;
  private clientPlayers = new Map<string, NetPlayerState>();
  private readonly clientPlayerMeta: PlayerMetaCache = new Map();
  private readonly clientRemoteVisuals = new Map<string, RemotePlayerVisual>();
  private clientParties: PartyInfo[] = [];
  private clientEnemies: NetEnemyState[] = [];
  private clientLoot: NetLootState[] = [];
  private clientLastSnapshotTick = 0;
  private clientLastSnapshotServerMs = 0;
  private clientInputSeq = 0;
  private clientInputTimer = 0;
  private clientUrgentInputCooldown = 0;
  private clientMeshPoseTimer = 0;
  private clientIdleSinceLastInputSec = 0;
  private lastSentInputTuple: WireInputTuple | null = null;
  private readonly recentClientInputs: ClientInputState[] = [];
  private readonly clientPredHistory: PredictionHistoryEntry[] = [];
  private pendingReconcileX = 0;
  private pendingReconcileY = 0;
  private clientPingTimer = 0;
  private clientPingMs: number | null = null;
  private clientHudRefreshTimer = 0;
  private clientConnectEpoch = 0;
  private hasReceivedFirstSnapshot = false;
  private clientBridgedViaPeerId: string | null = null;
  private clientHelperForIds: string[] = [];
  private readonly clientReviveProgressByDownedId = new Map<string, number>();
  private clientLocalRespawnRemaining = 0;
  private clientLocalReviveProgress = 0;
  private clientLocalReviverId: string | null = null;

  // --- Shared local UI state (Host or Client) ---
  private incomingInvites: PartyInviteInfo[] = [];
  private pendingFollowTimer: number | null = null;

  constructor(deps: MultiplayerManagerDeps) {
    this.deps = deps;
    this.remotePlayersLayer = new Container();
    this.remotePetalsLayer = new Container();

    this.playerName = loadSavedPlayerName();
    this.hostConfig = loadSavedHostConfig();
    this.directory = new ServerDirectory();
    this.peerMesh = new PeerMeshManager({
      sendSignal: (targetId, signal) => {
        if (this.mode === 'client' && this.clientConn?.isOpen()) {
          this.sendClientControl({
            type: 'MESH_SIGNAL',
            targetId,
            signal,
          });
        }
      },
      sendLinkReport: (links) => {
        if (this.mode === 'client' && this.clientConn?.isOpen()) {
          this.sendClientControl({
            type: 'MESH_LINK_REPORT',
            links,
          });
        }
      },
      onPeerPose: (pose) => {
        if (this.mode !== 'client') return;
        const visual = this.clientRemoteVisuals.get(pose.senderId);
        if (visual) {
          visual.applyDirectPeerPose(pose, performance.now());
        }
      },
      onForwardedHostPacket: (payload) => {
        if (this.mode !== 'client') return;
        this.handleClientBinary(payload);
      },
      onForwardToHost: (payload, fromPeerId) => {
        if (this.mode !== 'client' || !this.clientConn?.isOpen()) return;
        // Forward a NAT-bridged sibling's input/ping straight up our fast P2P link to Host!
        const wrapped = encodeBinaryRelayForward({
          originId: fromPeerId,
          targetIds: ['host'],
          deliverLocally: false,
          hopTtl: 0,
          innerPayload: payload,
        });
        sendBinaryPreferred(this.clientConn, this.clientRtcOverlay, wrapped);
      },
      onTopologyChange: () => {
        this.notifyListeners();
      },
    });

    this.unsubscribeDirectory = this.directory.subscribe(() => {
      this.notifyListeners();
    });

    this.unsubscribeInventory = this.deps.inventoryManager.subscribe(() => {
      if (this.mode === 'client' && this.clientConn?.isOpen()) {
        this.sendClientControl({
          type: 'LOADOUT',
          equipped: this.getLocalEquippedSpecs(),
        });
      }
    });
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getMode(): MultiplayerMode {
    return this.mode;
  }

  public isOnline(): boolean {
    return this.mode === 'host' || this.mode === 'client';
  }

  public getLocalPlayerId(): string {
    return this.localPlayerId;
  }

  public getPlayerName(): string {
    return this.playerName;
  }

  public setPlayerName(rawName: string): void {
    const next = sanitizePlayerName(rawName, this.playerName);
    if (next === this.playerName) {
      return;
    }
    this.playerName = next;
    try {
      window.localStorage.setItem(PLAYER_NAME_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
    if (this.isOnline()) {
      this.deps.localPlayer.setDisplayName(this.playerName);
    }
    if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.sendClientControl({ type: 'SET_NAME', name: this.playerName });
    } else if (this.mode === 'host') {
      this.hostMetaVersion++;
      this.broadcastServerInfo();
    }
    this.notifyListeners();
  }

  public getHostConfig(): HostServerConfig {
    return { ...this.hostConfig };
  }

  public refreshServerList(): void {
    this.directory.refresh();
  }

  public getUISnapshot(): MultiplayerUISnapshot {
    this.pruneIncomingInvites();

    const parties =
      this.mode === 'host'
        ? Array.from(this.hostParties.values()).map((p) => ({
            ...p,
            memberIds: [...p.memberIds],
          }))
        : this.mode === 'client'
          ? this.clientParties.map((p) => ({ ...p, memberIds: [...p.memberIds] }))
          : [];

    const localParty =
      parties.find((p) => p.memberIds.includes(this.localPlayerId)) ?? null;

    const players: ServerPlayerSummary[] = [];
    if (this.mode === 'host') {
      players.push({
        id: this.localPlayerId,
        name: this.playerName,
        hp: this.deps.localPlayer.getHp(),
        maxHp: this.deps.localPlayer.maxHp,
        alive: this.deps.localPlayer.isAlive(),
        isHost: true,
        isLocal: true,
        partyId: this.getHostPlayerPartyId(this.localPlayerId),
      });
      for (const c of this.hostClients.values()) {
        players.push({
          id: c.id,
          name: c.name,
          hp: c.player.getHp(),
          maxHp: c.player.maxHp,
          alive: c.player.isAlive(),
          isHost: false,
          isLocal: false,
          partyId: this.getHostPlayerPartyId(c.id),
        });
      }
    } else if (this.mode === 'client') {
      for (const p of this.clientPlayers.values()) {
        players.push({
          id: p.id,
          name: p.name,
          hp: p.hp,
          maxHp: p.maxHp,
          alive: p.alive,
          isHost: p.isHost,
          isLocal: p.id === this.localPlayerId,
          partyId: p.partyId,
        });
      }
    }

    return {
      mode: this.mode,
      playerName: this.playerName,
      localPlayerId: this.localPlayerId,
      hostConfig: { ...this.hostConfig },
      hostTransportStatus: this.hostTransportStatus,
      serverInfo:
        this.mode === 'host'
          ? this.buildHostServerInfo()
          : this.mode === 'client'
            ? this.clientServerInfo
            : null,
      players,
      parties,
      localParty,
      incomingInvites: [...this.incomingInvites],
      serverListings: this.directory.getListings(),
      statusMessage: this.statusMessage,
      lastError: this.lastError,
      pingMs: this.mode === 'client' ? this.clientPingMs : null,
      connectionKind:
        this.mode === 'client' ? (this.clientConn?.kind ?? null) : null,
      telemetry: this.buildNetworkTelemetry(),
    };
  }

  private buildNetworkTelemetry(): NetworkTelemetry {
    if (this.mode === 'host') {
      let directPeerCount = 0;
      let relayPeerCount = 0;
      for (const c of this.hostClients.values()) {
        if (c.conn.kind === 'local' || c.conn.kind === 'peerjs' || c.rtcOverlay?.isFastOpen()) {
          directPeerCount++;
        } else {
          relayPeerCount++;
        }
      }
      let helperTargetCount = 0;
      for (const targets of this.hostRoutingPlan.helperTargetsByHelper.values()) {
        helperTargetCount += targets.length;
      }
      return {
        meshPeerCount: this.hostRoutingPlan.helperTargetsByHelper.size,
        jitterMs: null,
        fastChannelActive: directPeerCount > 0,
        upgradingToP2P: false,
        bridgedViaPeerId: null,
        helperForwardCount: 0,
        helperTargetCount,
        directPeerCount,
        relayPeerCount,
        effectiveTickHz: 30,
      };
    }

    if (this.mode === 'client') {
      const fastOpen =
        Boolean(this.clientConn?.hasFastChannel()) ||
        Boolean(this.clientRtcOverlay?.isFastOpen());
      const effectiveTickHz = fastOpen
        ? 30
        : this.clientConn?.kind === 'peerjs'
          ? 25
          : 20;
      return {
        meshPeerCount: this.peerMesh.getOpenPeerCount(),
        jitterMs: this.clientClockSync.getJitterMs(),
        fastChannelActive: fastOpen,
        upgradingToP2P:
          this.clientConn?.kind === 'relay' &&
          Boolean(this.clientRtcOverlay?.isAttempting()),
        bridgedViaPeerId: this.clientBridgedViaPeerId,
        helperForwardCount: this.peerMesh.getHelperForwardCount(),
        helperTargetCount: this.clientHelperForIds.length,
        directPeerCount: 0,
        relayPeerCount: 0,
        effectiveTickHz,
      };
    }

    return {
      meshPeerCount: 0,
      jitterMs: null,
      fastChannelActive: false,
      upgradingToP2P: false,
      bridgedViaPeerId: null,
      helperForwardCount: 0,
      helperTargetCount: 0,
      directPeerCount: 0,
      relayPeerCount: 0,
      effectiveTickHz: 0,
    };
  }

  private sendClientControl(msg: ClientToHostMessage): void {
    if (!this.clientConn?.isOpen()) {
      return;
    }
    sendControlPreferred(this.clientConn, this.clientRtcOverlay, msg);
  }

  private sendHostControl(client: HostClientRecord, msg: HostToClientMessage): void {
    if (!client.conn.isOpen()) {
      return;
    }
    sendControlPreferred(client.conn, client.rtcOverlay, msg);
  }

  public getRemoteMapMarkers(): MapPlayerMarker[] {
    const markers: MapPlayerMarker[] = [];
    if (this.mode === 'host') {
      const localParty = this.getHostPlayerParty(this.localPlayerId);
      for (const c of this.hostClients.values()) {
        const isPartyMember = Boolean(
          localParty && localParty.memberIds.includes(c.id),
        );
        const isPartyLeader = Boolean(localParty && localParty.leaderId === c.id);
        markers.push({
          x: c.player.position.x,
          y: c.player.position.y,
          name: c.name,
          isPartyMember,
          isPartyLeader,
        });
      }
    } else if (this.mode === 'client') {
      const localParty =
        this.clientParties.find((p) => p.memberIds.includes(this.localPlayerId)) ??
        null;
      for (const [id, vis] of this.clientRemoteVisuals) {
        const state = this.clientPlayers.get(id);
        const isPartyMember = Boolean(
          localParty && localParty.memberIds.includes(id),
        );
        const isPartyLeader = Boolean(localParty && localParty.leaderId === id);
        markers.push({
          x: vis.player.position.x,
          y: vis.player.position.y,
          name: state?.name ?? '',
          isPartyMember,
          isPartyLeader,
        });
      }
    }
    return markers;
  }

  // ===========================================================================
  // Hosting & Server Configuration
  // ===========================================================================

  public async startHosting(rawConfig: Partial<HostServerConfig>): Promise<boolean> {
    this.cancelPendingFollow();
    const nextConfig = this.normalizeHostConfig(rawConfig);
    this.hostConfig = nextConfig;
    this.saveHostConfig();
    this.lastError = null;

    // If we are currently the Party Host in ANOTHER server, instruct our party to follow us!
    let transferToken: string | null = null;
    const spawnPos = this.getTransferSpawnPosition();
    if (this.mode === 'client' && this.isLocalPlayerPartyLeader()) {
      transferToken = createTransferToken();
      this.sendPartyTransferBeforeLeaving({
        targetJoinCode: nextConfig.joinCode,
        targetPassword: nextConfig.password,
        spawnX: spawnPos.x,
        spawnY: spawnPos.y,
        leaderName: this.playerName,
        transferToken,
      });
      await delayMs(140);
      this.teardownCurrentSession(false);
    } else if (this.mode === 'host') {
      // Already hosting: apply config updates cleanly (including join code change)
      return this.updateHostConfigLive(nextConfig);
    } else if (this.mode === 'client' || this.mode === 'connecting') {
      this.teardownCurrentSession(false);
    }

    this.deps.enemySystem.clearClientMirror();
    this.deps.localPetalSystem.clearHostCooldownOverrides();
    this.deps.localPlayer.setPosition(spawnPos.x, spawnPos.y);
    resolveCircleMapCollision(
      this.deps.localPlayer.position,
      this.deps.localPlayer.radius,
    );

    this.mode = 'host';
    this.localPlayerId = 'host';
    this.deps.localPlayer.setDisplayName(this.playerName);
    this.hostParties.clear();
    this.hostPendingInvites.clear();
    this.hostTransferTokens.clear();
    this.incomingInvites = [];
    this.statusMessage = `Hosting "${nextConfig.serverName}" (${nextConfig.joinCode})`;

    if (transferToken) {
      const partyId = `party_${this.hostPartySeq++}`;
      this.hostParties.set(partyId, {
        id: partyId,
        leaderId: this.localPlayerId,
        memberIds: [this.localPlayerId],
      });
      this.hostTransferTokens.set(transferToken, {
        partyId,
        expiresAt: Date.now() + TRANSFER_TOKEN_TTL_MS,
      });
    }

    this.startHostTransport(nextConfig.joinCode);
    this.startDirectoryAdvertising();
    this.updateLocalPartyVisuals();
    this.emitToast(`Server "${nextConfig.serverName}" started! Code: ${nextConfig.joinCode}`, 'success');
    this.notifyListeners();
    return true;
  }

  public async updateHostConfigLive(
    rawConfig: Partial<HostServerConfig>,
  ): Promise<boolean> {
    const prevCode = this.hostConfig.joinCode;
    const nextConfig = this.normalizeHostConfig(rawConfig);
    this.hostConfig = nextConfig;
    this.saveHostConfig();

    if (this.mode !== 'host') {
      this.notifyListeners();
      return true;
    }

    // If the join code changed while hosting, migrate connected clients to the new join code!
    if (nextConfig.joinCode !== prevCode) {
      const token = createTransferToken();
      const oldParties = Array.from(this.hostParties.values());

      // Tell every connected client to follow onto the new join code
      // (party members of the host follow at the host's exact position)
      const hostParty = this.getHostPlayerParty(this.localPlayerId);
      const hostSpawn = this.getTransferSpawnPosition();
      for (const client of this.hostClients.values()) {
        const clientPartyId = this.getHostPlayerPartyId(client.id);
        const isInHostParty = Boolean(
          hostParty && hostParty.memberIds.includes(client.id),
        );
        client.conn.send({
          type: 'PARTY_FOLLOW_SERVER',
          payload: {
            targetJoinCode: nextConfig.joinCode,
            targetPassword: nextConfig.password,
            spawnX: isInHostParty ? hostSpawn.x : client.player.position.x,
            spawnY: isInHostParty ? hostSpawn.y : client.player.position.y,
            leaderName: this.playerName,
            transferToken: clientPartyId ? `${token}_${clientPartyId}` : '',
          },
        });
      }

      await delayMs(140);
      this.directory.stopAdvertising();
      this.hostTransport?.destroy();
      this.hostTransport = null;
      this.clearAllHostClients();

      // Re-seed transfer tokens for any party that contained the host
      this.hostParties.clear();
      this.hostPendingInvites.clear();
      this.hostTransferTokens.clear();
      for (const oldParty of oldParties) {
        if (oldParty.memberIds.includes(this.localPlayerId)) {
          const nextPartyId = `party_${this.hostPartySeq++}`;
          this.hostParties.set(nextPartyId, {
            id: nextPartyId,
            leaderId: this.localPlayerId,
            memberIds: [this.localPlayerId],
          });
          this.hostTransferTokens.set(`${token}_${oldParty.id}`, {
            partyId: nextPartyId,
            expiresAt: Date.now() + TRANSFER_TOKEN_TTL_MS,
          });
        }
      }

      // Re-bind transport to new join code
      this.startHostTransport(nextConfig.joinCode);
      this.startDirectoryAdvertising();
      this.statusMessage = `Hosting "${nextConfig.serverName}" (${nextConfig.joinCode})`;
      this.updateLocalPartyVisuals();
      this.emitToast(`Join code changed to ${nextConfig.joinCode}`, 'info');
      this.notifyListeners();
      return true;
    }

    this.directory.updateAdvertisingVisibility(nextConfig.isPublic);
    this.hostMetaVersion++;
    this.statusMessage = `Hosting "${nextConfig.serverName}" (${nextConfig.joinCode})`;
    this.broadcastServerInfo();
    this.emitToast('Server settings updated!', 'success');
    this.notifyListeners();
    return true;
  }

  public kickPlayerFromServer(targetPlayerId: string): void {
    if (this.mode !== 'host' || targetPlayerId === this.localPlayerId) {
      return;
    }
    const client = this.hostClients.get(targetPlayerId);
    if (!client) {
      return;
    }
    client.conn.send({
      type: 'REJECT',
      reason: 'kicked',
      message: 'You were kicked from the server by the host.',
    });
    window.setTimeout(() => {
      client.conn.close();
    }, 60);
    this.emitToast(`Kicked ${client.name} from the server.`, 'warn');
  }

  // ===========================================================================
  // Joining & Leaving Servers
  // ===========================================================================

  public async joinServer(
    rawJoinCode: string,
    password = '',
    options?: {
      readonly requestedSpawn?: { readonly x: number; readonly y: number };
      readonly partyTransfer?: {
        readonly token: string;
        readonly isLeader: boolean;
        readonly leaderName: string;
      };
      readonly isAutomaticFollow?: boolean;
    },
  ): Promise<boolean> {
    if (!options?.isAutomaticFollow) {
      this.cancelPendingFollow();
    }

    const joinCode = normalizeJoinCode(rawJoinCode);
    if (!joinCode) {
      this.lastError = 'Please enter a join code.';
      this.notifyListeners();
      return false;
    }

    if (this.mode === 'host' && this.hostConfig.joinCode === joinCode) {
      this.lastError = 'You are already hosting this server.';
      this.notifyListeners();
      return false;
    }

    this.lastError = null;

    // Determine whether we are currently the Party Host leading a party to a new server!
    let partyTransfer = options?.partyTransfer;
    let requestedSpawn = options?.requestedSpawn;

    if (
      !options?.isAutomaticFollow &&
      this.isOnline() &&
      this.isLocalPlayerPartyLeader()
    ) {
      const party = this.getCurrentLocalParty();
      const hasFollowers = Boolean(party && party.memberIds.length > 1);
      if (hasFollowers) {
        const spawnPos = this.getTransferSpawnPosition();
        const token = createTransferToken();
        requestedSpawn = spawnPos;
        partyTransfer = {
          token,
          isLeader: true,
          leaderName: this.playerName,
        };
        const payload: PartyFollowTransferPayload = {
          targetJoinCode: joinCode,
          targetPassword: password,
          spawnX: spawnPos.x,
          spawnY: spawnPos.y,
          leaderName: this.playerName,
          transferToken: token,
        };

        if (this.mode === 'host') {
          this.dispatchHostPartyFollow(party!, payload);
        } else if (this.mode === 'client') {
          this.sendPartyTransferBeforeLeaving(payload);
        }
        await delayMs(150);
      }
    }

    const epoch = ++this.clientConnectEpoch;
    this.teardownCurrentSession(false);

    this.mode = 'connecting';
    this.statusMessage = `Connecting to ${joinCode}...`;
    this.notifyListeners();

    let conn: NetConnection;
    try {
      conn = await connectToServerTransport(joinCode, 10000);
    } catch (err) {
      if (epoch !== this.clientConnectEpoch) {
        return false;
      }
      this.mode = 'solo';
      this.localPlayerId = 'local';
      this.statusMessage = null;
      this.lastError =
        err instanceof Error ? err.message : `Could not connect to "${joinCode}".`;
      this.emitToast(this.lastError, 'error');
      this.notifyListeners();
      return false;
    }

    if (epoch !== this.clientConnectEpoch) {
      conn.close();
      return false;
    }

    // Complete HELLO -> WELCOME / REJECT handshake
    return new Promise<boolean>((resolve) => {
      let handshakeDone = false;

      const failHandshake = (reason: string): void => {
        if (handshakeDone) {
          return;
        }
        handshakeDone = true;
        window.clearTimeout(handshakeTimer);
        conn.close();
        if (epoch === this.clientConnectEpoch) {
          this.mode = 'solo';
          this.localPlayerId = 'local';
          this.statusMessage = null;
          this.lastError = reason;
          this.emitToast(reason, 'error');
          this.notifyListeners();
        }
        resolve(false);
      };

      const handshakeTimer = window.setTimeout(() => {
        failHandshake(`Server "${joinCode}" did not respond in time.`);
      }, 8000);

      conn.onClose(() => {
        if (!handshakeDone) {
          failHandshake(`Connection to "${joinCode}" closed.`);
          return;
        }
        if (this.clientConn === conn) {
          this.handleUnexpectedClientDisconnect();
        }
      });

      conn.onMessage((raw: NetMessage) => {
        const msg = raw as HostToClientMessage;
        if (!handshakeDone) {
          if (msg.type === 'REJECT') {
            failHandshake(msg.message);
            return;
          }
          if (msg.type === 'WELCOME') {
            handshakeDone = true;
            window.clearTimeout(handshakeTimer);
            if (epoch !== this.clientConnectEpoch) {
              conn.close();
              resolve(false);
              return;
            }
            this.enterClientSession(conn, msg);
            resolve(true);
            return;
          }
          return;
        }

        if (this.clientConn === conn) {
          this.handleClientMessage(msg);
        }
      });

      conn.send({
        type: 'HELLO',
        name: this.playerName,
        password,
        equipped: this.getLocalEquippedSpecs(),
        requestedSpawn,
        partyTransfer,
      });
    });
  }

  public disconnectToSolo(): void {
    this.cancelPendingFollow();
    this.clientConnectEpoch++;
    const wasOnline = this.isOnline();
    this.teardownCurrentSession(true);
    this.mode = 'solo';
    this.localPlayerId = 'local';
    this.statusMessage = null;
    this.lastError = null;
    this.deps.localPlayer.setDisplayName('');
    this.deps.localPlayer.setPartyHighlight(false, false);
    this.deps.localPetalSystem.clearHostCooldownOverrides();
    if (wasOnline) {
      this.emitToast('Returned to Solo play.', 'info');
    }
    this.notifyListeners();
  }

  // ===========================================================================
  // Party Actions (Works seamlessly in both Host & Client modes)
  // ===========================================================================

  public createParty(): void {
    if (this.mode === 'host') {
      this.hostCreateParty(this.localPlayerId);
    } else if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.sendClientControl({ type: 'PARTY_CREATE' });
    }
  }

  public invitePlayerToParty(targetPlayerId: string): void {
    if (this.mode === 'host') {
      this.hostInviteToParty(this.localPlayerId, targetPlayerId);
    } else if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.sendClientControl({ type: 'PARTY_INVITE', targetPlayerId });
    }
  }

  public respondToPartyInvite(partyId: string, accept: boolean): void {
    this.incomingInvites = this.incomingInvites.filter(
      (inv) => inv.partyId !== partyId,
    );
    if (this.mode === 'host') {
      this.hostRespondToInvite(this.localPlayerId, partyId, accept);
    } else if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.sendClientControl({ type: 'PARTY_RESPOND_INVITE', partyId, accept });
    }
    this.notifyListeners();
  }

  public leaveParty(): void {
    if (this.mode === 'host') {
      this.hostLeaveParty(this.localPlayerId);
    } else if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.sendClientControl({ type: 'PARTY_LEAVE' });
    }
  }

  public kickFromParty(targetPlayerId: string): void {
    if (this.mode === 'host') {
      this.hostKickFromParty(this.localPlayerId, targetPlayerId);
    } else if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.sendClientControl({ type: 'PARTY_KICK', targetPlayerId });
    }
  }

  public notifyLocalRespawn(): void {
    if (this.mode === 'host') {
      this.hostDownedStates.delete(this.localPlayerId);
      for (const [reviverId, targetId] of this.hostReviveTargetByReviver) {
        if (targetId === this.localPlayerId) {
          this.hostReviveTargetByReviver.delete(reviverId);
        }
      }
      this.deps.localPlayer.setDownedReviveVisual(false, 0, 0, false);
    } else if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.clientLocalRespawnRemaining = 0;
      this.clientLocalReviveProgress = 0;
      this.clientLocalReviverId = null;
      this.deps.localPlayer.setDownedReviveVisual(false, 0, 0, false);
      this.sendClientControl({ type: 'RESPAWN' });
    }
  }

  /**
   * Returns the local player's authoritative downed/revive status in multiplayer (Host or Client),
   * or null if solo or alive.
   */
  public getLocalDownedStatus(): LocalDownedStatus | null {
    if (this.deps.localPlayer.isAlive()) {
      return null;
    }
    if (this.mode === 'host') {
      const state = this.hostDownedStates.get(this.localPlayerId);
      if (!state) {
        return {
          respawnRemaining: GAME_CONFIG.player.respawnCooldown,
          reviveProgress: 0,
          isBeingRevived: false,
          reviverName: null,
        };
      }
      const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
      const reviverName = state.reviverId
        ? this.getHostPlayerName(state.reviverId)
        : null;
      return {
        respawnRemaining: state.respawnRemaining,
        reviveProgress: Math.min(1, state.reviveElapsed / revDur),
        isBeingRevived: state.reviverId !== null,
        reviverName,
      };
    }
    if (this.mode === 'client') {
      const reviverName = this.clientLocalReviverId
        ? (this.clientPlayers.get(this.clientLocalReviverId)?.name ??
            this.clientPlayerMeta.get(this.clientLocalReviverId)?.name ??
            'Teammate')
        : null;
      return {
        respawnRemaining: this.clientLocalRespawnRemaining,
        reviveProgress: this.clientLocalReviveProgress,
        isBeingRevived: this.clientLocalReviverId !== null,
        reviverName,
      };
    }
    return null;
  }

  // ===========================================================================
  // Per-Frame Simulation & Rendering Entry Points (Called by Game.update)
  // ===========================================================================

  /**
   * Advances Host-side multiplayer simulation (all remote players, enemies, combat, loot, snapshots).
   */
  public updateHostFrame(
    deltaTime: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
  ): void {
    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const localHalfViewW = centerX / pixelsPerWorldUnit;
    const localHalfViewH = centerY / pixelsPerWorldUnit;
    const camX = this.deps.localPlayer.position.x;
    const camY = this.deps.localPlayer.position.y;

    // 1. Advance every remote player's movement & knockback effects
    for (const client of this.hostClients.values()) {
      const inp = client.lastInput;
      if (client.player.isAlive()) {
        if (inp.menuOpen) {
          client.player.setVelocity(0, 0);
          client.player.setLookOffset(0, 0);
        } else {
          this.deps.movementSystem.update(
            client.player,
            { x: inp.cursorOffsetX, y: inp.cursorOffsetY },
            deltaTime,
            {
              keyboardMovement: inp.keyboardMovement,
              keyboardDirection: { x: inp.keyboardDirX, y: inp.keyboardDirY },
              speedMultiplier: inp.speedMultiplier,
            },
          );
        }
      }
      client.player.updateEffects(deltaTime);
      resolveCircleMapCollision(client.player.position, client.player.radius);
      if (!client.player.isAlive() && !client.player.isDefeatedVisual()) {
        client.player.setDefeatedVisual(true);
      }
    }

    // 2. Build participants list (Host + all remote clients), reusing array to avoid GC churn
    const participants = this.reusableParticipants;
    participants.length = 0;
    participants.push({
      id: this.localPlayerId,
      player: this.deps.localPlayer,
      partyId: this.getHostPlayerPartyId(this.localPlayerId),
      halfViewW: localHalfViewW,
      halfViewH: localHalfViewH,
    });
    for (const client of this.hostClients.values()) {
      participants.push({
        id: client.id,
        player: client.player,
        partyId: this.getHostPlayerPartyId(client.id),
        halfViewW: client.viewportHalfW,
        halfViewH: client.viewportHalfH,
      });
    }

    const hostHooks: MultiplayerEnemyHooks = {
      isMultiplayerHost: true,
      spawnRateMultiplier: this.hostConfig.spawnRateMultiplier,
      localViewerId: this.localPlayerId,
      localViewerPartyId: this.getHostPlayerPartyId(this.localPlayerId),
      getPartyIdForPlayer: (pid) => this.getHostPlayerPartyId(pid),
      onLootCollected: (drop, collector) =>
        this.handleHostLootCollected(drop, collector),
      onLootDespawned: (dropIds) => this.broadcastLootDespawn(dropIds),
    };

    // 3. Authoritative enemy simulation for all players
    this.deps.enemySystem.updateSimulation(
      participants,
      deltaTime,
      viewportWidth,
      viewportHeight,
      pixelsPerWorldUnit,
      hostHooks,
    );

    // 3b. Authoritative 10s respawn timer & 5s party touch-revive simulation
    this.updateHostDownedAndRevive(deltaTime);

    // 4. Local Host petals + combat (spatially queried nearby enemies for O(1) Daisy targeting)
    const hostNearbyEnemies = this.deps.enemySystem.queryEnemiesInAABB(
      camX - 12,
      camY - 12,
      camX + 12,
      camY + 12,
      this.hostDaisyQueryScratch,
    );
    const localReviveAnim = this.getHostReviveAnimForReviver(this.localPlayerId);
    this.deps.localPetalSystem.update(
      this.deps.localPlayer,
      hostNearbyEnemies,
      deltaTime,
      centerX,
      centerY,
      pixelsPerWorldUnit,
      camX,
      camY,
      localReviveAnim,
    );
    if (this.deps.localPlayer.isAlive() && !localReviveAnim) {
      this.deps.combatSystem.update(
        this.deps.localPetalSystem,
        this.deps.enemySystem,
        this.localPlayerId,
      );
    }

    // Update downed/revive progress ring on local Host player when downed
    if (!this.deps.localPlayer.isAlive()) {
      const localDowned = this.hostDownedStates.get(this.localPlayerId);
      const localInParty = this.getHostPlayerPartyId(this.localPlayerId) !== null;
      if (localDowned && (localDowned.reviverId !== null || localInParty)) {
        const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
        this.deps.localPlayer.setDownedReviveVisual(
          true,
          Math.min(1, localDowned.reviveElapsed / revDur),
          localDowned.respawnRemaining,
          localDowned.reviverId !== null,
        );
      } else {
        this.deps.localPlayer.setDownedReviveVisual(false, 0, 0, false);
      }
    } else {
      this.deps.localPlayer.setDownedReviveVisual(false, 0, 0, false);
    }

    // 5. Remote players' petals + combat + visuals
    const localParty = this.getHostPlayerParty(this.localPlayerId);
    for (const client of this.hostClients.values()) {
      const isPartyMember = Boolean(
        localParty && localParty.memberIds.includes(client.id),
      );
      const isPartyLeader = Boolean(
        localParty && localParty.leaderId === client.id,
      );
      client.player.setPartyHighlight(isPartyMember, isPartyLeader);

      const screenX =
        centerX + (client.player.position.x - camX) * pixelsPerWorldUnit;
      const screenY =
        centerY + (client.player.position.y - camY) * pixelsPerWorldUnit;
      client.player.syncVisuals(screenX, screenY, pixelsPerWorldUnit);

      if (!client.player.isAlive() && isPartyMember) {
        const downed = this.hostDownedStates.get(client.id);
        const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
        client.player.setDownedReviveVisual(
          Boolean(downed),
          downed ? Math.min(1, downed.reviveElapsed / revDur) : 0,
          downed ? downed.respawnRemaining : 0,
          Boolean(downed && downed.reviverId !== null),
        );
      } else {
        client.player.setDownedReviveVisual(false, 0, 0, false);
      }

      if (client.player.isAlive()) {
        client.petalSystem.view.visible = true;
        const clientReviveAnim = this.getHostReviveAnimForReviver(client.id);
        const cpx = client.player.position.x;
        const cpy = client.player.position.y;
        const clientNearby = this.deps.enemySystem.queryEnemiesInAABB(
          cpx - 12,
          cpy - 12,
          cpx + 12,
          cpy + 12,
          this.hostDaisyQueryScratch,
        );
        client.petalSystem.update(
          client.player,
          clientNearby,
          deltaTime,
          centerX,
          centerY,
          pixelsPerWorldUnit,
          camX,
          camY,
          clientReviveAnim,
        );
        if (!clientReviveAnim) {
          this.deps.combatSystem.update(
            client.petalSystem,
            this.deps.enemySystem,
            client.id,
          );
        }
      } else {
        client.petalSystem.view.visible = false;
      }
    }

    // 6. Sync enemies & loot drops for all participants
    this.deps.enemySystem.syncVisualsAndLoot(
      this.deps.localPlayer,
      deltaTime,
      viewportWidth,
      viewportHeight,
      pixelsPerWorldUnit,
      participants,
      hostHooks,
    );

    // 7. Periodically recompute cooperative peer-mesh fan-out & NAT-bridge topology
    if (this.hostClients.size >= 2) {
      this.hostTopologyTimer += deltaTime;
      if (this.hostTopologyTimer >= TOPOLOGY_RECOMPUTE_INTERVAL_SEC) {
        this.hostTopologyTimer = 0;
        this.recomputeHostMeshTopology();
      }
    }

    // 8. Per-client adaptive binary delta snapshots + collective peer fan-out (30 Hz P2P/local, 20 Hz relay)
    this.broadcastHostSnapshotsAdaptive(deltaTime);

    // 9. Periodically refresh party HUD HP bars on Host (~4 Hz when in a party)
    if (localParty) {
      this.hostHudRefreshTimer += deltaTime;
      if (this.hostHudRefreshTimer >= UI_HUD_REFRESH_INTERVAL_SEC) {
        this.hostHudRefreshTimer = 0;
        this.notifyListeners();
      }
    }
  }

  /**
   * Advances Client-side frame:
   * - Smoothly bleeds any reconciled position error without visual snapping
   * - Sends redundant binary input bundles (30 Hz P2P/local + immediate urgent flush on turns/stops)
   * - Broadcasts 26-byte direct 1-hop PeerMesh poses to connected players
   * - Renders enemies, remote players & petals via adaptive Hermite snapshot interpolation
   */
  public updateClientFrame(
    input: Omit<ClientInputState, 'seq'>,
    deltaTime: number,
    viewportWidth: number,
    viewportHeight: number,
    pixelsPerWorldUnit: number,
  ): void {
    const dt = Math.max(deltaTime, 0);
    const nowMs = performance.now();

    // 0. Smoothly bleed reconciled position error into localPlayer so host corrections glide seamlessly
    if (
      Math.abs(this.pendingReconcileX) > 1e-4 ||
      Math.abs(this.pendingReconcileY) > 1e-4
    ) {
      const bleed = 1 - Math.exp(-18 * dt);
      const stepX = this.pendingReconcileX * bleed;
      const stepY = this.pendingReconcileY * bleed;
      this.pendingReconcileX -= stepX;
      this.pendingReconcileY -= stepY;
      this.deps.localPlayer.setPosition(
        this.deps.localPlayer.position.x + stepX,
        this.deps.localPlayer.position.y + stepY,
      );
      resolveCircleMapCollision(
        this.deps.localPlayer.position,
        this.deps.localPlayer.radius,
      );
      if (
        this.pendingReconcileX * this.pendingReconcileX +
          this.pendingReconcileY * this.pendingReconcileY <
        1e-6
      ) {
        this.pendingReconcileX = 0;
        this.pendingReconcileY = 0;
      }
    }

    const centerX = viewportWidth * 0.5;
    const centerY = viewportHeight * 0.5;
    const camX = this.deps.localPlayer.position.x;
    const camY = this.deps.localPlayer.position.y;

    // 1. Send redundant binary input bundle to Host (30 Hz P2P/local, 20 Hz relay, instant flush on sharp changes)
    this.clientInputTimer += dt;
    this.clientUrgentInputCooldown = Math.max(0, this.clientUrgentInputCooldown - dt);
    this.clientIdleSinceLastInputSec += dt;

    const hasFastHostLink =
      Boolean(this.clientConn?.hasFastChannel()) ||
      Boolean(this.clientRtcOverlay?.isFastOpen()) ||
      (this.clientBridgedViaPeerId !== null &&
        this.peerMesh.hasOpenLink(this.clientBridgedViaPeerId));

    const inputInterval = hasFastHostLink
      ? CLIENT_INPUT_INTERVAL_SEC
      : this.clientConn?.kind === 'relay'
        ? RELAY_INPUT_INTERVAL_SEC
        : CLIENT_INPUT_INTERVAL_SEC;

    if (this.clientConn?.isOpen()) {
      const candidateTuple = encodeWireInput({ ...input, seq: this.clientInputSeq + 1 });
      const changed = !areWireInputsEqual(this.lastSentInputTuple, candidateTuple);
      const urgentChange =
        changed &&
        this.clientUrgentInputCooldown <= 0 &&
        isUrgentInputChange(this.lastSentInputTuple, candidateTuple);
      const dueRegular = this.clientInputTimer >= inputInterval;

      if (
        urgentChange ||
        (dueRegular &&
          (changed || this.clientIdleSinceLastInputSec >= IDLE_INPUT_KEEPALIVE_SEC))
      ) {
        this.clientInputTimer = 0;
        this.clientUrgentInputCooldown = CLIENT_URGENT_INPUT_MIN_SEC;
        const nextSeq = this.clientInputSeq + 1;
        const fullInput: ClientInputState = { ...input, seq: nextSeq };
        this.clientInputSeq = nextSeq;
        this.lastSentInputTuple = candidateTuple;
        this.clientIdleSinceLastInputSec = 0;

        this.recentClientInputs.push(fullInput);
        if (this.recentClientInputs.length > 3) {
          this.recentClientInputs.shift();
        }

        this.clientPredHistory.push({
          seq: nextSeq,
          input: fullInput,
          dt: Math.min(dt, 0.05),
          x: this.deps.localPlayer.position.x,
          y: this.deps.localPlayer.position.y,
        });
        if (this.clientPredHistory.length > MAX_PREDICTION_HISTORY) {
          this.clientPredHistory.shift();
        }

        const binInput = encodeBinaryInputBundle(
          this.clientLastSnapshotTick,
          this.recentClientInputs,
        );

        // If NAT-bridged through a P2P peer helper while our own Host link is MQTT Relay,
        // route our fast binary input through the P2P bridge Helper for lower latency!
        let sentViaBridge = false;
        if (
          this.clientConn.kind === 'relay' &&
          !this.clientRtcOverlay?.isFastOpen() &&
          this.clientBridgedViaPeerId !== null
        ) {
          sentViaBridge = this.peerMesh.sendToHostViaPeerBridge(
            this.clientBridgedViaPeerId,
            binInput,
          );
        }
        if (!sentViaBridge) {
          sendBinaryPreferred(this.clientConn, this.clientRtcOverlay, binInput);
        }
      }
    }

    // 2. Broadcast 26-byte direct 1-hop PeerMesh pose to nearby connected players (30 Hz)
    this.clientMeshPoseTimer += dt;
    if (this.clientMeshPoseTimer >= MESH_POSE_INTERVAL_SEC) {
      this.clientMeshPoseTimer = 0;
      if (this.deps.localPlayer.isAlive()) {
        const look = this.deps.localPlayer.getLookOffset();
        this.peerMesh.broadcastLocalPose(
          this.deps.localPlayer.position.x,
          this.deps.localPlayer.position.y,
          this.deps.localPlayer.velocity.x,
          this.deps.localPlayer.velocity.y,
          look.x,
          look.y,
          this.deps.localPetalSystem.getOrbitAngle(),
        );
      }
    }

    // 3. Periodic binary RTT & clock-sync ping (~every 2s)
    this.clientPingTimer += dt;
    if (this.clientConn?.isOpen() && this.clientPingTimer >= PING_INTERVAL_SEC) {
      this.clientPingTimer = 0;
      const pingBytes = encodeBinaryPing(Math.round(nowMs));
      sendBinaryPreferred(this.clientConn, this.clientRtcOverlay, pingBytes);
    }

    // 4. Throttled HUD refresh (~4 Hz)
    this.clientHudRefreshTimer += dt;
    if (this.clientHudRefreshTimer >= UI_HUD_REFRESH_INTERVAL_SEC) {
      this.clientHudRefreshTimer = 0;
      if (this.clientParties.length > 0) {
        this.notifyListeners();
      }
    }

    // 4b. Smoothly advance client-side downed/revive timers between snapshots & map active revives
    const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
    const clientReviveAnimByReviver = new Map<string, ReviveAnimationState>();
    if (!this.deps.localPlayer.isAlive()) {
      if (this.clientLocalReviverId !== null) {
        this.clientLocalReviveProgress = Math.min(
          1,
          this.clientLocalReviveProgress + dt / revDur,
        );
        clientReviveAnimByReviver.set(this.clientLocalReviverId, {
          targetX: this.deps.localPlayer.position.x,
          targetY: this.deps.localPlayer.position.y,
          targetRadius: this.deps.localPlayer.radius,
          progress: this.clientLocalReviveProgress,
        });
      } else if (this.clientLocalRespawnRemaining > 0) {
        this.clientLocalRespawnRemaining = Math.max(
          0,
          this.clientLocalRespawnRemaining - dt,
        );
      }
      const localInParty = this.getCurrentLocalParty() !== null;
      this.deps.localPlayer.setDownedReviveVisual(
        this.clientLocalReviverId !== null || localInParty,
        this.clientLocalReviveProgress,
        this.clientLocalRespawnRemaining,
        this.clientLocalReviverId !== null,
      );
    } else {
      this.deps.localPlayer.setDownedReviveVisual(false, 0, 0, false);
    }

    for (const [downedId, netPlayer] of this.clientPlayers) {
      if (downedId === this.localPlayerId) {
        continue;
      }
      if (!netPlayer.alive && netPlayer.reviverId) {
        const prevProg =
          this.clientReviveProgressByDownedId.get(downedId) ??
          (netPlayer.reviveProgress ?? 0);
        const nextProg = Math.min(1, prevProg + dt / revDur);
        this.clientReviveProgressByDownedId.set(downedId, nextProg);
        const targetVisual = this.clientRemoteVisuals.get(downedId);
        const targetX = targetVisual ? targetVisual.player.position.x : netPlayer.x;
        const targetY = targetVisual ? targetVisual.player.position.y : netPlayer.y;
        clientReviveAnimByReviver.set(netPlayer.reviverId, {
          targetX,
          targetY,
          targetRadius: GAME_CONFIG.player.radius,
          progress: nextProg,
        });
      } else {
        this.clientReviveProgressByDownedId.delete(downedId);
      }
    }

    // 5. Smoothly interpolate & extrapolate local petals at native 60-144 FPS around localPlayer
    const selfSnapshot = this.clientPlayers.get(this.localPlayerId);
    const localClientReviveAnim =
      clientReviveAnimByReviver.get(this.localPlayerId) ?? null;
    if (selfSnapshot && this.hasReceivedFirstSnapshot) {
      if (this.deps.localPlayer.isAlive()) {
        this.deps.localPetalSystem.syncFromHostPetals(
          selfSnapshot.petals,
          selfSnapshot.orbitAngle,
          this.deps.localPlayer.position.x,
          this.deps.localPlayer.position.y,
          selfSnapshot.x,
          selfSnapshot.y,
          camX,
          camY,
          centerX,
          centerY,
          pixelsPerWorldUnit,
          dt,
          this.clientLastSnapshotTick,
          localClientReviveAnim,
        );
      }
    } else {
      this.deps.localPetalSystem.update(
        this.deps.localPlayer,
        [],
        dt,
        centerX,
        centerY,
        pixelsPerWorldUnit,
        camX,
        camY,
        localClientReviveAnim,
      );
    }

    const renderServerTimeMs = this.clientClockSync.getRenderTimeMs(nowMs);

    // 6. Hermite-interpolate remote players (Host timeline + 1-hop PeerMesh fast path)
    for (const [remoteId, visual] of this.clientRemoteVisuals) {
      visual.updateAndRender(
        camX,
        camY,
        centerX,
        centerY,
        pixelsPerWorldUnit,
        dt,
        renderServerTimeMs,
        nowMs,
        clientReviveAnimByReviver.get(remoteId) ?? null,
      );
    }

    // 7. Hermite-interpolate host-authoritative enemies & loot drops
    this.deps.enemySystem.syncFromHostSnapshot(
      this.clientEnemies,
      this.clientLoot,
      camX,
      camY,
      viewportWidth,
      viewportHeight,
      pixelsPerWorldUnit,
      dt,
      this.clientLastSnapshotServerMs > 0 ? this.clientLastSnapshotServerMs : undefined,
      this.clientLastSnapshotServerMs > 0 ? renderServerTimeMs : undefined,
    );
  }

  public refreshVisuals(): void {
    for (const client of this.hostClients.values()) {
      client.petalSystem.refreshVisuals();
    }
    for (const visual of this.clientRemoteVisuals.values()) {
      visual.refreshPetalVisuals();
    }
  }

  public destroy(): void {
    this.cancelPendingFollow();
    this.teardownCurrentSession(true);
    this.peerMesh.destroy();
    this.unsubscribeInventory();
    this.unsubscribeDirectory();
    this.directory.destroy();
    this.remotePlayersLayer.destroy({ children: true });
    this.remotePetalsLayer.destroy({ children: true });
    this.listeners.clear();
  }

  // ===========================================================================
  // Internal Host Logic
  // ===========================================================================

  private startHostTransport(joinCode: string): void {
    this.hostTransport = new HostServerTransport({
      joinCode,
      onConnection: (conn) => this.handleIncomingHostConnection(conn),
      onStatusChange: (status) => {
        this.hostTransportStatus = status;
        if (status.onlineError) {
          this.lastError = status.onlineError;
        } else if (status.onlineReady) {
          this.lastError = null;
        }
        this.notifyListeners();
      },
    });
    this.hostTransportStatus = this.hostTransport.getStatus();
  }

  private startDirectoryAdvertising(): void {
    this.directory.startAdvertising(
      () => {
        if (this.mode !== 'host') {
          return null;
        }
        return {
          joinCode: this.hostConfig.joinCode,
          serverName: this.hostConfig.serverName,
          hostName: this.playerName,
          playerCount: 1 + this.hostClients.size,
          playerLimit: this.hostConfig.playerLimit,
          hasPassword: this.hostConfig.password.length > 0,
          updatedAt: Date.now(),
        };
      },
      this.hostConfig.isPublic,
    );
  }

  private handleIncomingHostConnection(conn: NetConnection): void {
    let registeredClientId: string | null = null;

    conn.onMessage((raw: NetMessage) => {
      const msg = raw as ClientToHostMessage;
      if (!registeredClientId) {
        if (msg.type !== 'HELLO') {
          return;
        }
        registeredClientId = this.acceptHostClientHello(conn, msg);
        return;
      }

      const client = this.hostClients.get(registeredClientId);
      if (!client) {
        return;
      }
      this.handleHostClientMessage(client, msg);
    });

    conn.onBinaryMessage((data: Uint8Array) => {
      if (!registeredClientId) {
        return;
      }
      const client = this.hostClients.get(registeredClientId);
      if (!client) {
        return;
      }
      this.handleHostClientBinary(client, data);
    });

    conn.onClose(() => {
      if (registeredClientId) {
        this.removeHostClient(registeredClientId);
      }
    });
  }

  private acceptHostClientHello(
    conn: NetConnection,
    msg: Extract<ClientToHostMessage, { type: 'HELLO' }>,
  ): string | null {
    if (this.mode !== 'host') {
      conn.send({
        type: 'REJECT',
        reason: 'closed',
        message: 'Server is no longer hosting.',
      });
      conn.close();
      return null;
    }

    if (1 + this.hostClients.size >= this.hostConfig.playerLimit) {
      conn.send({
        type: 'REJECT',
        reason: 'full',
        message: `Server "${this.hostConfig.serverName}" is full (${this.hostConfig.playerLimit}/${this.hostConfig.playerLimit}).`,
      });
      conn.close();
      return null;
    }

    if (
      this.hostConfig.password.length > 0 &&
      msg.password !== this.hostConfig.password
    ) {
      conn.send({
        type: 'REJECT',
        reason: 'wrong_password',
        message: 'Incorrect server password.',
      });
      conn.close();
      return null;
    }

    const clientId = `p_${this.hostClientSeq++}`;
    const name = sanitizePlayerName(msg.name, `Player${this.hostClientSeq}`);

    const spawnX =
      msg.requestedSpawn && Number.isFinite(msg.requestedSpawn.x)
        ? msg.requestedSpawn.x
        : 0;
    const spawnY =
      msg.requestedSpawn && Number.isFinite(msg.requestedSpawn.y)
        ? msg.requestedSpawn.y
        : 0;

    const player = new Player(spawnX, spawnY);
    resolveCircleMapCollision(player.position, player.radius);
    player.setDisplayName(name);

    const petalSystem = new PetalSystem(null, GAME_CONFIG.petals.slotCount);
    const equipped = Array.isArray(msg.equipped) ? msg.equipped : [];
    petalSystem.setEquippedSpecs(equipped);

    this.remotePlayersLayer.addChild(player.view);
    this.remotePetalsLayer.addChild(petalSystem.view);

    const record: HostClientRecord = {
      id: clientId,
      name,
      conn,
      rtcOverlay: null,
      deltaHistory: new HostClientDeltaHistory(),
      player,
      petalSystem,
      equipped,
      lastInput: {
        seq: 0,
        cursorOffsetX: 0,
        cursorOffsetY: 0,
        keyboardDirX: 0,
        keyboardDirY: 0,
        keyboardMovement: false,
        speedMultiplier: 1,
        menuOpen: false,
        viewportHalfW: 12,
        viewportHalfH: 8,
      },
      viewportHalfW: 12,
      viewportHalfH: 8,
      lastInputSeq: 0,
      lastAckedSnapshotTick: 0,
      lastSentSnapshotTick: 0,
      lastSentMetaVersion: -1,
      snapshotAccumSec: 1,
      estimatedRttMs:
        conn.kind === 'local' ? 1 : conn.kind === 'peerjs' ? 35 : 95,
      bridgedViaHelperId: null,
      helperForIds: [],
    };

    this.hostClients.set(clientId, record);
    this.hostMetaVersion++;

    // Handle seamless local party re-creation if players followed a party host here
    if (msg.partyTransfer && msg.partyTransfer.token) {
      this.pruneExpiredTransferTokens();
      const existing = this.hostTransferTokens.get(msg.partyTransfer.token);
      if (existing) {
        const party = this.hostParties.get(existing.partyId);
        if (party && !party.memberIds.includes(clientId)) {
          party.memberIds.push(clientId);
          if (msg.partyTransfer.isLeader) {
            // Leader arrived slightly after a follower: restore leader role
            this.hostParties.set(party.id, {
              ...party,
              leaderId: clientId,
            });
          }
        }
      } else {
        const partyId = `party_${this.hostPartySeq++}`;
        this.hostParties.set(partyId, {
          id: partyId,
          leaderId: clientId,
          memberIds: [clientId],
        });
        this.hostTransferTokens.set(msg.partyTransfer.token, {
          partyId,
          expiresAt: Date.now() + TRANSFER_TOKEN_TTL_MS,
        });
      }
    }

    conn.send({
      type: 'WELCOME',
      playerId: clientId,
      serverInfo: this.buildHostServerInfo(),
      spawnX: player.position.x,
      spawnY: player.position.y,
      players: this.buildAllNetPlayerStates(),
      parties: this.buildPartiesArray(),
    });

    // Automatically negotiate in-band dual-channel WebRTC (unordered UDP binary + direct P2P upgrade)
    if (conn.kind !== 'local') {
      const overlay = new RtcFastChannelOverlay({
        initiator: true,
        sendSignal: (signal) => {
          if (conn.isOpen()) {
            conn.send({ type: 'RTC_SIGNAL', signal });
          }
        },
        onFastBinary: (data) => {
          const live = this.hostClients.get(clientId);
          if (live) {
            this.handleHostClientBinary(live, data);
          }
        },
        onDirectControl: (directMsg) => {
          const live = this.hostClients.get(clientId);
          if (live) {
            this.handleHostClientMessage(live, directMsg as ClientToHostMessage);
          }
        },
        onStateChange: () => {
          const live = this.hostClients.get(clientId);
          if (live?.rtcOverlay?.isFastOpen()) {
            live.estimatedRttMs = Math.min(live.estimatedRttMs, 35);
          }
          this.recomputeHostMeshTopology();
          this.notifyListeners();
        },
      });
      record.rtcOverlay = overlay;
      overlay.startOffer();
    }

    // Broadcast updated peer mesh roster so clients form direct P2P links with each other
    this.broadcastMeshRoster();

    this.emitToast(`${name} joined the server.`, 'info');
    this.broadcastToast(`${name} joined the server.`, 'info', clientId);
    this.updateLocalPartyVisuals();
    this.notifyListeners();
    return clientId;
  }

  private handleHostClientBinary(
    client: HostClientRecord,
    data: Uint8Array,
  ): void {
    if (data.length === 0) {
      return;
    }
    const tag = data[0];
    try {
      if (tag === BIN_PKT_INPUT) {
        const bundle = decodeBinaryInputBundle(data);
        if (bundle.ackSnapshotTick === 0) {
          // Client requested a fresh full keyframe
          client.lastAckedSnapshotTick = 0;
        } else if (bundle.ackSnapshotTick > client.lastAckedSnapshotTick) {
          client.lastAckedSnapshotTick = bundle.ackSnapshotTick;
        }
        // Apply the newest input in the redundant bundle (handles UDP out-of-order / loss seamlessly)
        for (let i = 0; i < bundle.inputs.length; i++) {
          const inp = bundle.inputs[i];
          if (inp.seq > client.lastInputSeq) {
            client.lastInput = inp;
            client.lastInputSeq = inp.seq;
            client.viewportHalfW = clamp(inp.viewportHalfW || 12, 4, 40);
            client.viewportHalfH = clamp(inp.viewportHalfH || 8, 4, 40);
          }
        }
        return;
      }

      if (tag === BIN_PKT_PING) {
        const clientTsMs = decodeBinaryPing(data);
        const pong = encodeBinaryPong(clientTsMs, Math.round(performance.now()));
        sendBinaryPreferred(client.conn, client.rtcOverlay, pong);
        return;
      }

      if (tag === BIN_PKT_RELAY_FWD) {
        // Peer-bridged client input/ping forwarded by a fast P2P Helper!
        const fwd = decodeBinaryRelayForward(data);
        const originClient = this.hostClients.get(fwd.originId);
        if (
          originClient &&
          originClient.id !== client.id &&
          fwd.innerPayload.length > 0 &&
          fwd.innerPayload[0] !== BIN_PKT_RELAY_FWD
        ) {
          this.handleHostClientBinary(originClient, fwd.innerPayload);
        }
      }
    } catch {
      // Ignore malformed binary frame
    }
  }

  private handleHostClientMessage(
    client: HostClientRecord,
    msg: ClientToHostMessage,
  ): void {
    switch (msg.type) {
      case 'I': {
        const decoded = decodeWireInput(msg.d);
        client.lastInput = decoded;
        client.lastInputSeq = decoded.seq;
        client.viewportHalfW = clamp(decoded.viewportHalfW || 12, 4, 40);
        client.viewportHalfH = clamp(decoded.viewportHalfH || 8, 4, 40);
        break;
      }

      case 'INPUT':
        client.lastInput = msg.input;
        client.lastInputSeq = msg.input.seq;
        client.viewportHalfW = clamp(msg.input.viewportHalfW || 12, 4, 40);
        client.viewportHalfH = clamp(msg.input.viewportHalfH || 8, 4, 40);
        break;

      case 'PING':
        this.sendHostControl(client, { type: 'PONG', ts: msg.ts });
        break;

      case 'RTC_SIGNAL':
        client.rtcOverlay?.handleSignal(msg.signal);
        break;

      case 'MESH_SIGNAL': {
        const target = this.hostClients.get(msg.targetId);
        if (target && target.id !== client.id) {
          this.sendHostControl(target, {
            type: 'MESH_SIGNAL',
            fromId: client.id,
            signal: msg.signal,
          });
        }
        break;
      }

      case 'MESH_LINK_REPORT':
        this.hostTopologyPlanner.updateClientLinks(client.id, msg.links);
        break;

      case 'LOADOUT':
        client.equipped = Array.isArray(msg.equipped) ? msg.equipped : [];
        client.petalSystem.setEquippedSpecs(client.equipped);
        break;

      case 'SET_NAME':
        client.name = sanitizePlayerName(msg.name, client.name);
        client.player.setDisplayName(client.name);
        this.hostMetaVersion++;
        this.notifyListeners();
        break;

      case 'RESPAWN':
        client.player.respawn(0, 0);
        resolveCircleMapCollision(client.player.position, client.player.radius);
        client.petalSystem.resetTransientStates();
        this.hostDownedStates.delete(client.id);
        for (const [reviverId, targetId] of this.hostReviveTargetByReviver) {
          if (targetId === client.id) {
            this.hostReviveTargetByReviver.delete(reviverId);
          }
        }
        break;

      case 'PARTY_CREATE':
        this.hostCreateParty(client.id);
        break;

      case 'PARTY_INVITE':
        this.hostInviteToParty(client.id, msg.targetPlayerId);
        break;

      case 'PARTY_RESPOND_INVITE':
        this.hostRespondToInvite(client.id, msg.partyId, msg.accept);
        break;

      case 'PARTY_LEAVE':
        this.hostLeaveParty(client.id);
        break;

      case 'PARTY_KICK':
        this.hostKickFromParty(client.id, msg.targetPlayerId);
        break;

      case 'PARTY_TRANSFER_REQUEST': {
        const party = this.getHostPlayerParty(client.id);
        if (!party || party.leaderId !== client.id) {
          return;
        }
        this.dispatchHostPartyFollow(party, msg.payload, client.id);
        break;
      }

      case 'HELLO':
        break;
    }
  }

  private removeHostClient(clientId: string): void {
    const client = this.hostClients.get(clientId);
    if (!client) {
      return;
    }
    this.hostClients.delete(clientId);
    this.hostDownedStates.delete(clientId);
    this.hostReviveTargetByReviver.delete(clientId);
    for (const [reviverId, targetId] of this.hostReviveTargetByReviver) {
      if (targetId === clientId) {
        this.hostReviveTargetByReviver.delete(reviverId);
      }
    }
    this.hostPendingInvites.delete(clientId);
    this.hostTopologyPlanner.removeClient(clientId);
    client.rtcOverlay?.destroy();
    client.rtcOverlay = null;
    client.deltaHistory.clear();
    this.hostLeaveParty(clientId);
    this.hostMetaVersion++;

    if (client.player.view.parent) {
      client.player.view.parent.removeChild(client.player.view);
    }
    client.player.destroy();

    if (client.petalSystem.view.parent) {
      client.petalSystem.view.parent.removeChild(client.petalSystem.view);
    }
    client.petalSystem.destroy();

    this.broadcastMeshRoster();
    this.recomputeHostMeshTopology();

    this.emitToast(`${client.name} left the server.`, 'info');
    this.broadcastToast(`${client.name} left the server.`, 'info');
    this.notifyListeners();
  }

  private broadcastMeshRoster(): void {
    if (this.mode !== 'host' || this.hostClients.size === 0) {
      return;
    }
    const peers: MeshPeerInfo[] = [];
    for (const c of this.hostClients.values()) {
      peers.push({ id: c.id, name: c.name });
    }
    for (const c of this.hostClients.values()) {
      this.sendHostControl(c, { type: 'MESH_ROSTER', peers });
    }
  }

  private recomputeHostMeshTopology(): void {
    if (this.mode !== 'host') {
      return;
    }
    const nodes: HostClientLinkNode[] = [];
    for (const c of this.hostClients.values()) {
      const hasFastP2P =
        c.conn.kind === 'peerjs' || Boolean(c.rtcOverlay?.isFastOpen());
      const isRelayOnly =
        c.conn.kind === 'relay' && !c.rtcOverlay?.isFastOpen();
      const ackLag =
        c.lastSentSnapshotTick > 0
          ? c.lastSentSnapshotTick - c.lastAckedSnapshotTick
          : 0;
      nodes.push({
        id: c.id,
        x: c.player.position.x,
        y: c.player.position.y,
        isRelayOnly,
        hasDirectFastP2P: hasFastP2P,
        hostRttMs: c.estimatedRttMs,
        healthyBridge: ackLag <= 5,
      });
    }

    const plan = this.hostTopologyPlanner.computePlan(nodes);
    this.hostRoutingPlan = plan;

    // Notify clients whenever their Helper or NAT-Bridge role changes
    for (const c of this.hostClients.values()) {
      const nextBridgedVia = plan.bridgeHelperByClient.get(c.id) ?? null;
      const nextHelperFor = plan.helperTargetsByHelper.get(c.id) ?? [];
      const changed =
        c.bridgedViaHelperId !== nextBridgedVia ||
        c.helperForIds.length !== nextHelperFor.length ||
        c.helperForIds.some((id, idx) => id !== nextHelperFor[idx]);
      if (changed) {
        c.bridgedViaHelperId = nextBridgedVia;
        c.helperForIds = [...nextHelperFor];
        this.sendHostControl(c, {
          type: 'MESH_ROLE_UPDATE',
          helperFor: c.helperForIds,
          bridgedVia: c.bridgedViaHelperId,
        });
      }
    }
  }

  private handleHostLootCollected(
    drop: LootDrop,
    collector: SimulationPlayerParticipant,
  ): void {
    const collectorName = this.getHostPlayerName(collector.id);
    const party = this.getHostPlayerParty(collector.id);
    const isPartyShare = Boolean(party && party.memberIds.length > 0);
    const recipients = party ? [...party.memberIds] : [collector.id];

    const petalName = PETAL_DEFINITIONS[drop.petalId]?.name ?? drop.petalId;
    const rarityLabel = RARITY_META[drop.rarity]?.label ?? drop.rarity;

    for (const recipientId of recipients) {
      if (recipientId === this.localPlayerId) {
        this.deps.inventoryManager.addPetal(drop.petalId, 1, drop.rarity);
        if (isPartyShare && collector.id !== this.localPlayerId) {
          this.emitToast(
            `+1 ${rarityLabel} ${petalName} (Party: ${collectorName})`,
            'success',
            { petalId: drop.petalId, rarity: drop.rarity },
          );
        }
      } else {
        const target = this.hostClients.get(recipientId);
        if (target) {
          this.sendHostControl(target, {
            type: 'LOOT_GRANT',
            dropId: drop.id,
            petalId: drop.petalId,
            rarity: drop.rarity,
            collectorId: collector.id,
            collectorName,
            isPartyShare,
          });
        }
      }
    }

    // Immediately despawn this drop on all clients so no other party member sees it linger
    this.broadcastLootDespawn([drop.id]);
  }

  private broadcastLootDespawn(dropIds: number[]): void {
    if (dropIds.length === 0) {
      return;
    }
    for (const client of this.hostClients.values()) {
      this.sendHostControl(client, {
        type: 'LOOT_DESPAWN',
        dropIds,
      });
    }
  }

  private getTargetSnapshotIntervalForClient(client: HostClientRecord): number {
    if (client.conn.kind === 'local' || client.rtcOverlay?.isFastOpen()) {
      return FAST_SNAPSHOT_INTERVAL_SEC;
    }
    if (client.bridgedViaHelperId !== null) {
      return FAST_SNAPSHOT_INTERVAL_SEC;
    }
    if (client.conn.kind === 'peerjs') {
      return PEERJS_SNAPSHOT_INTERVAL_SEC;
    }
    return RELAY_SNAPSHOT_INTERVAL_SEC;
  }

  private cullPlayersForClient(
    allPlayers: readonly NetPlayerState[],
    client: HostClientRecord,
    clientPartyId: string | null,
  ): NetPlayerState[] {
    const cx = client.player.position.x;
    const cy = client.player.position.y;
    const maxDx = client.viewportHalfW + 18;
    const maxDy = client.viewportHalfH + 18;
    const out: NetPlayerState[] = new Array(allPlayers.length);

    for (let i = 0; i < allPlayers.length; i++) {
      const p = allPlayers[i];
      const keepDetail =
        p.id === client.id ||
        (clientPartyId !== null && p.partyId === clientPartyId) ||
        (Math.abs(p.x - cx) <= maxDx && Math.abs(p.y - cy) <= maxDy);
      out[i] = keepDetail ? p : { ...p, isDetailed: false, petals: [] };
    }
    return out;
  }

  /**
   * Per-client adaptive binary delta snapshot broadcaster with:
   * - Independent per-client send rates (30 Hz P2P/local/bridged, 25 Hz PeerJS, 20 Hz Relay)
   * - Per-client bufferedAmount backpressure congestion control
   * - True baseline-acknowledged binary delta compression
   * - Cooperative Cluster Fan-Out Tree (pools players' upload bandwidth!)
   * - Peer-Assisted NAT Bridging with instant automatic failover!
   */
  private broadcastHostSnapshotsAdaptive(deltaTime: number): void {
    if (this.hostClients.size === 0) {
      return;
    }

    const dueClients: HostClientRecord[] = [];
    for (const client of this.hostClients.values()) {
      if (!client.conn.isOpen()) {
        continue;
      }
      client.snapshotAccumSec += deltaTime;
      const interval = this.getTargetSnapshotIntervalForClient(client);
      if (client.snapshotAccumSec >= interval) {
        client.snapshotAccumSec = Math.min(client.snapshotAccumSec - interval, interval);
        dueClients.push(client);
      }
    }

    if (dueClients.length === 0) {
      return;
    }

    this.hostSnapshotTick += 1;
    const serverTimeMs = Math.round(performance.now());
    const allPlayers = this.buildAllNetPlayerStates();
    let cachedMeta: WireSnapshotMeta | null = null;

    const getMeta = (): WireSnapshotMeta => {
      if (!cachedMeta) {
        const pm: WireSnapshotMeta['pm'] = {};
        for (let i = 0; i < allPlayers.length; i++) {
          const p = allPlayers[i];
          pm[p.id] = [p.name, p.maxHp, p.isHost ? 1 : 0, p.partyId];
        }
        cachedMeta = {
          v: this.hostMetaVersion,
          s: this.buildHostServerInfo(),
          pa: this.buildPartiesArray(),
          pm,
        };
      }
      return cachedMeta;
    };

    const dueSet = new Set<string>(dueClients.map((c) => c.id));
    const handledByCluster = new Set<string>();

    // 1. Cooperative Cluster Fan-Out: upload shared cluster enemies ONCE to fast P2P Helper,
    //    Helper fans it out to nearby siblings over their direct WebRTC mesh!
    for (let g = 0; g < this.hostRoutingPlan.clusterGroups.length; g++) {
      const group = this.hostRoutingPlan.clusterGroups[g];
      if (!dueSet.has(group.helperId)) {
        continue;
      }
      const helper = this.hostClients.get(group.helperId);
      if (
        !helper ||
        !helper.conn.isOpen() ||
        !helper.rtcOverlay?.isFastOpen() ||
        getEffectiveBufferedAmount(helper.conn, helper.rtcOverlay) > MAX_BUFFERED_P2P_BYTES
      ) {
        continue;
      }

      const activeFollowers: HostClientRecord[] = [];
      let minX = helper.player.position.x - helper.viewportHalfW;
      let maxX = helper.player.position.x + helper.viewportHalfW;
      let minY = helper.player.position.y - helper.viewportHalfH;
      let maxY = helper.player.position.y + helper.viewportHalfH;

      for (let f = 0; f < group.followerIds.length; f++) {
        const follower = this.hostClients.get(group.followerIds[f]);
        if (!follower || !follower.conn.isOpen()) {
          continue;
        }
        const ackLag = follower.lastSentSnapshotTick - follower.lastAckedSnapshotTick;
        if (ackLag > 5) {
          continue; // Failover: send directly instead
        }
        activeFollowers.push(follower);
        minX = Math.min(minX, follower.player.position.x - follower.viewportHalfW);
        maxX = Math.max(maxX, follower.player.position.x + follower.viewportHalfW);
        minY = Math.min(minY, follower.player.position.y - follower.viewportHalfH);
        maxY = Math.max(maxY, follower.player.position.y + follower.viewportHalfH);
      }

      if (activeFollowers.length === 0) {
        continue;
      }

      const centerX = (minX + maxX) * 0.5;
      const centerY = (minY + maxY) * 0.5;
      const halfW = (maxX - minX) * 0.5;
      const halfH = (maxY - minY) * 0.5;
      const sharedEnemies = this.deps.enemySystem.getEnemiesNearViewport(
        centerX,
        centerY,
        halfW,
        halfH,
      );

      // Encode ONE shared cluster world snapshot (enemies + all players) for Helper + Followers
      const { bytes: clusterBytes } = encodeBinarySnapshot({
        tick: this.hostSnapshotTick,
        serverTimeMs,
        yourInputSeq: 0,
        players: allPlayers,
        enemies: sharedEnemies,
        loot: [],
        baseline: null,
        isClusterBroadcast: true,
      });

      const fwdPacket = encodeBinaryRelayForward({
        originId: 'host',
        targetIds: activeFollowers.map((f) => f.id),
        deliverLocally: true,
        hopTtl: 1,
        innerPayload: clusterBytes,
      });
      sendBinaryPreferred(helper.conn, helper.rtcOverlay, fwdPacket);

      // Send tiny personal micro-delta (0 enemies, only yourInputSeq + self + private loot + meta)
      const clusterParticipants = [helper, ...activeFollowers];
      for (let m = 0; m < clusterParticipants.length; m++) {
        const member = clusterParticipants[m];
        handledByCluster.add(member.id);
        const partyId = this.getHostPlayerPartyId(member.id);
        const loot = this.deps.enemySystem.getVisibleLootForPlayer(member.id, partyId);
        const selfOnly = allPlayers.filter((p) => p.id === member.id);
        const needsMeta = member.lastSentMetaVersion !== this.hostMetaVersion;
        const baseline = member.deltaHistory.get(member.lastAckedSnapshotTick);

        const { bytes: microBytes, frame } = encodeBinarySnapshot({
          tick: this.hostSnapshotTick,
          serverTimeMs,
          yourInputSeq: member.lastInputSeq,
          players: selfOnly,
          enemies: [],
          loot,
          meta: needsMeta ? getMeta() : undefined,
          baseline,
          isClusterBroadcast: false,
          isPersonalMicro: true,
        });
        member.deltaHistory.record(frame);
        member.lastSentSnapshotTick = this.hostSnapshotTick;
        if (needsMeta) {
          member.lastSentMetaVersion = this.hostMetaVersion;
        }
        sendBinaryPreferred(member.conn, member.rtcOverlay, microBytes);
      }
    }

    // 2. Direct & NAT-Bridged per-client delta snapshots
    for (let i = 0; i < dueClients.length; i++) {
      const client = dueClients[i];
      if (handledByCluster.has(client.id)) {
        continue;
      }

      const isFastLink =
        client.conn.kind === 'local' || Boolean(client.rtcOverlay?.isFastOpen());
      const bufferLimit = isFastLink
        ? MAX_BUFFERED_P2P_BYTES
        : MAX_BUFFERED_RELAY_BYTES;

      // Check whether this relay-stuck client is NAT-bridged through a fast P2P Helper
      let bridgeHelper: HostClientRecord | null = null;
      if (client.bridgedViaHelperId) {
        const ackLag = client.lastSentSnapshotTick - client.lastAckedSnapshotTick;
        if (ackLag > 4) {
          // Instant failover back to direct delivery if bridged client fell behind!
          this.hostTopologyPlanner.markBridgeFallback(client.id);
          client.bridgedViaHelperId = null;
        } else {
          const cand = this.hostClients.get(client.bridgedViaHelperId);
          if (
            cand &&
            cand.conn.isOpen() &&
            cand.rtcOverlay?.isFastOpen() &&
            getEffectiveBufferedAmount(cand.conn, cand.rtcOverlay) <
              MAX_BUFFERED_P2P_BYTES
          ) {
            bridgeHelper = cand;
          }
        }
      }

      // Congestion backpressure guard: drop volatile snapshot for congested direct client instead of queuing lag
      if (
        !bridgeHelper &&
        getEffectiveBufferedAmount(client.conn, client.rtcOverlay) > bufferLimit
      ) {
        continue;
      }

      const partyId = this.getHostPlayerPartyId(client.id);
      const enemies = this.deps.enemySystem.getEnemiesNearViewport(
        client.player.position.x,
        client.player.position.y,
        client.viewportHalfW,
        client.viewportHalfH,
      );
      const loot = this.deps.enemySystem.getVisibleLootForPlayer(
        client.id,
        partyId,
      );
      const culledPlayers = this.cullPlayersForClient(allPlayers, client, partyId);
      const needsMeta = client.lastSentMetaVersion !== this.hostMetaVersion;
      const baseline = client.deltaHistory.get(client.lastAckedSnapshotTick);

      const { bytes, frame } = encodeBinarySnapshot({
        tick: this.hostSnapshotTick,
        serverTimeMs,
        yourInputSeq: client.lastInputSeq,
        players: culledPlayers,
        enemies,
        loot,
        meta: needsMeta ? getMeta() : undefined,
        baseline,
        isClusterBroadcast: false,
      });

      client.deltaHistory.record(frame);
      client.lastSentSnapshotTick = this.hostSnapshotTick;
      if (needsMeta) {
        client.lastSentMetaVersion = this.hostMetaVersion;
      }

      if (bridgeHelper) {
        const bridgedFrame = encodeBinaryRelayForward({
          originId: 'host',
          targetIds: [client.id],
          deliverLocally: false,
          hopTtl: 1,
          innerPayload: bytes,
        });
        sendBinaryPreferred(
          bridgeHelper.conn,
          bridgeHelper.rtcOverlay,
          bridgedFrame,
        );
      } else {
        sendBinaryPreferred(client.conn, client.rtcOverlay, bytes);
      }
    }
  }

  private updateHostDownedAndRevive(deltaTime: number): void {
    const dt = Math.max(0, deltaTime);
    const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
    const respawnCd = GAME_CONFIG.player.respawnCooldown;
    const touchPad = GAME_CONFIG.player.reviveTouchPadding;

    interface HostParticipant {
      id: string;
      name: string;
      player: Player;
      petalSystem: PetalSystem;
      partyId: string | null;
    }

    const all: HostParticipant[] = [
      {
        id: this.localPlayerId,
        name: this.playerName,
        player: this.deps.localPlayer,
        petalSystem: this.deps.localPetalSystem,
        partyId: this.getHostPlayerPartyId(this.localPlayerId),
      },
    ];
    for (const c of this.hostClients.values()) {
      all.push({
        id: c.id,
        name: c.name,
        player: c.player,
        petalSystem: c.petalSystem,
        partyId: this.getHostPlayerPartyId(c.id),
      });
    }

    const byId = new Map<string, HostParticipant>();
    for (const entry of all) {
      byId.set(entry.id, entry);
      if (entry.player.isAlive()) {
        this.hostDownedStates.delete(entry.id);
      } else if (!this.hostDownedStates.has(entry.id)) {
        this.hostDownedStates.set(entry.id, {
          respawnRemaining: respawnCd,
          reviveElapsed: 0,
          reviverId: null,
        });
      }
    }

    this.hostReviveTargetByReviver.clear();

    const isTouching = (a: Player, b: Player): boolean => {
      const dx = a.position.x - b.position.x;
      const dy = a.position.y - b.position.y;
      const maxDist = a.radius + b.radius + touchPad;
      return dx * dx + dy * dy <= maxDist * maxDist;
    };

    for (const [deadId, state] of Array.from(this.hostDownedStates.entries())) {
      const deadEntry = byId.get(deadId);
      if (!deadEntry || deadEntry.player.isAlive()) {
        this.hostDownedStates.delete(deadId);
        continue;
      }

      // Find an alive party teammate touching this downed player
      let reviver: HostParticipant | null = null;
      if (deadEntry.partyId !== null) {
        if (state.reviverId) {
          const prev = byId.get(state.reviverId);
          if (
            prev &&
            prev.id !== deadId &&
            prev.player.isAlive() &&
            prev.partyId === deadEntry.partyId &&
            !this.hostReviveTargetByReviver.has(prev.id) &&
            isTouching(prev.player, deadEntry.player)
          ) {
            reviver = prev;
          }
        }
        if (!reviver) {
          for (const candidate of all) {
            if (
              candidate.id === deadId ||
              !candidate.player.isAlive() ||
              candidate.partyId !== deadEntry.partyId ||
              this.hostReviveTargetByReviver.has(candidate.id)
            ) {
              continue;
            }
            if (isTouching(candidate.player, deadEntry.player)) {
              reviver = candidate;
              break;
            }
          }
        }
      }

      if (reviver) {
        state.reviverId = reviver.id;
        this.hostReviveTargetByReviver.set(reviver.id, deadId);
        // Respawn cooldown pauses while being revived
        state.reviveElapsed += dt;
        if (state.reviveElapsed >= revDur) {
          // Revive completed in place!
          const rx = deadEntry.player.position.x;
          const ry = deadEntry.player.position.y;
          deadEntry.player.respawn(rx, ry);
          resolveCircleMapCollision(deadEntry.player.position, deadEntry.player.radius);
          deadEntry.petalSystem.resetTransientStates();
          this.hostDownedStates.delete(deadId);
          this.hostReviveTargetByReviver.delete(reviver.id);
          if (deadId === this.localPlayerId) {
            this.deps.enemySystem.clearContactCooldowns();
            this.deps.onForceRespawnReset?.();
          }
          this.sendToastToHostPlayerOrClient(
            deadId,
            `Revived by ${reviver.name}!`,
            'success',
          );
          this.sendToastToHostPlayerOrClient(
            reviver.id,
            `You revived ${deadEntry.name}!`,
            'success',
          );
        }
      } else {
        state.reviverId = null;
        state.reviveElapsed = 0;
        state.respawnRemaining = Math.max(0, state.respawnRemaining - dt);
        if (state.respawnRemaining <= 0) {
          // 10s respawn cooldown expired -> auto-respawn at spawn
          deadEntry.player.respawn(0, 0);
          resolveCircleMapCollision(deadEntry.player.position, deadEntry.player.radius);
          deadEntry.petalSystem.resetTransientStates();
          this.hostDownedStates.delete(deadId);
          if (deadId === this.localPlayerId) {
            this.deps.enemySystem.clearContactCooldowns();
            this.deps.onForceRespawnReset?.();
          }
        }
      }
    }
  }

  private getHostReviveAnimForReviver(reviverId: string): ReviveAnimationState | null {
    const targetId = this.hostReviveTargetByReviver.get(reviverId);
    if (!targetId) {
      return null;
    }
    const state = this.hostDownedStates.get(targetId);
    if (!state) {
      return null;
    }
    const targetPlayer =
      targetId === this.localPlayerId
        ? this.deps.localPlayer
        : this.hostClients.get(targetId)?.player;
    if (!targetPlayer) {
      return null;
    }
    const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
    return {
      targetX: targetPlayer.position.x,
      targetY: targetPlayer.position.y,
      targetRadius: targetPlayer.radius,
      progress: Math.min(1, state.reviveElapsed / revDur),
    };
  }

  private buildAllNetPlayerStates(): NetPlayerState[] {
    const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
    const localDowned = this.hostDownedStates.get(this.localPlayerId);
    const out: NetPlayerState[] = [
      {
        id: this.localPlayerId,
        name: this.playerName,
        x: this.deps.localPlayer.position.x,
        y: this.deps.localPlayer.position.y,
        vx: this.deps.localPlayer.velocity.x,
        vy: this.deps.localPlayer.velocity.y,
        lookX: this.deps.localPlayer.getLookOffset().x,
        lookY: this.deps.localPlayer.getLookOffset().y,
        hp: this.deps.localPlayer.getHp(),
        maxHp: this.deps.localPlayer.maxHp,
        alive: this.deps.localPlayer.isAlive(),
        defeatedVisual: this.deps.localPlayer.isDefeatedVisual(),
        hitFlash: this.deps.localPlayer.getHitFlashTimer(),
        partyId: this.getHostPlayerPartyId(this.localPlayerId),
        isHost: true,
        orbitAngle: this.deps.localPetalSystem.getOrbitAngle(),
        petals: this.deps.localPetalSystem.getPetalNetStates(),
        ...(!this.deps.localPlayer.isAlive() && localDowned
          ? {
              respawnRemaining: localDowned.respawnRemaining,
              reviveProgress: Math.min(1, localDowned.reviveElapsed / revDur),
              reviverId: localDowned.reviverId,
            }
          : {}),
      },
    ];

    for (const c of this.hostClients.values()) {
      const downed = this.hostDownedStates.get(c.id);
      out.push({
        id: c.id,
        name: c.name,
        x: c.player.position.x,
        y: c.player.position.y,
        vx: c.player.velocity.x,
        vy: c.player.velocity.y,
        lookX: c.player.getLookOffset().x,
        lookY: c.player.getLookOffset().y,
        hp: c.player.getHp(),
        maxHp: c.player.maxHp,
        alive: c.player.isAlive(),
        defeatedVisual: c.player.isDefeatedVisual(),
        hitFlash: c.player.getHitFlashTimer(),
        partyId: this.getHostPlayerPartyId(c.id),
        isHost: false,
        orbitAngle: c.petalSystem.getOrbitAngle(),
        petals: c.petalSystem.getPetalNetStates(),
        ...(!c.player.isAlive() && downed
          ? {
              respawnRemaining: downed.respawnRemaining,
              reviveProgress: Math.min(1, downed.reviveElapsed / revDur),
              reviverId: downed.reviverId,
            }
          : {}),
      });
    }

    return out;
  }

  private buildHostServerInfo(): ServerInfoSnapshot {
    return {
      serverName: this.hostConfig.serverName,
      joinCode: this.hostConfig.joinCode,
      hostId: this.localPlayerId,
      hostName: this.playerName,
      playerCount: 1 + this.hostClients.size,
      playerLimit: this.hostConfig.playerLimit,
      isPublic: this.hostConfig.isPublic,
      hasPassword: this.hostConfig.password.length > 0,
      spawnRateMultiplier: this.hostConfig.spawnRateMultiplier,
    };
  }

  private broadcastServerInfo(): void {
    const info = this.buildHostServerInfo();
    for (const c of this.hostClients.values()) {
      c.conn.send({ type: 'SERVER_INFO_UPDATED', serverInfo: info });
    }
  }

  private broadcastToast(
    message: string,
    tone: ToastNotification['tone'],
    excludeId?: string,
  ): void {
    for (const c of this.hostClients.values()) {
      if (c.id === excludeId) {
        continue;
      }
      c.conn.send({ type: 'TOAST', message, tone });
    }
  }

  private sendToastToHostPlayerOrClient(
    playerId: string,
    message: string,
    tone: ToastNotification['tone'],
  ): void {
    if (playerId === this.localPlayerId) {
      this.emitToast(message, tone);
    } else {
      this.hostClients.get(playerId)?.conn.send({ type: 'TOAST', message, tone });
    }
  }

  // --- Host-Authoritative Party Management ---

  private getHostPlayerParty(playerId: string): PartyInfo | null {
    for (const party of this.hostParties.values()) {
      if (party.memberIds.includes(playerId)) {
        return party;
      }
    }
    return null;
  }

  private getHostPlayerPartyId(playerId: string): string | null {
    return this.getHostPlayerParty(playerId)?.id ?? null;
  }

  private getHostPlayerName(playerId: string): string {
    if (playerId === this.localPlayerId) {
      return this.playerName;
    }
    return this.hostClients.get(playerId)?.name ?? 'Player';
  }

  private isHostPlayerPresent(playerId: string): boolean {
    return playerId === this.localPlayerId || this.hostClients.has(playerId);
  }

  private buildPartiesArray(): PartyInfo[] {
    return Array.from(this.hostParties.values()).map((p) => ({
      id: p.id,
      leaderId: p.leaderId,
      memberIds: [...p.memberIds],
    }));
  }

  private hostCreateParty(playerId: string): PartyInfo {
    this.hostLeaveParty(playerId);
    const id = `party_${this.hostPartySeq++}`;
    const party: PartyInfo = {
      id,
      leaderId: playerId,
      memberIds: [playerId],
    };
    this.hostParties.set(id, party);
    this.hostMetaVersion++;
    this.sendToastToHostPlayerOrClient(playerId, 'Party created!', 'success');
    this.updateLocalPartyVisuals();
    this.notifyListeners();
    return party;
  }

  private hostInviteToParty(inviterId: string, targetPlayerId: string): void {
    if (inviterId === targetPlayerId || !this.isHostPlayerPresent(targetPlayerId)) {
      return;
    }

    let party = this.getHostPlayerParty(inviterId);
    if (!party) {
      party = this.hostCreateParty(inviterId);
    }
    if (party.leaderId !== inviterId) {
      this.sendToastToHostPlayerOrClient(
        inviterId,
        'Only the party host can invite players.',
        'warn',
      );
      return;
    }
    if (party.memberIds.includes(targetPlayerId)) {
      return;
    }

    let pending = this.hostPendingInvites.get(targetPlayerId);
    if (!pending) {
      pending = new Set<string>();
      this.hostPendingInvites.set(targetPlayerId, pending);
    }
    pending.add(party.id);

    const inviterName = this.getHostPlayerName(inviterId);
    const targetName = this.getHostPlayerName(targetPlayerId);

    if (targetPlayerId === this.localPlayerId) {
      this.addIncomingInvite({
        partyId: party.id,
        inviterId,
        inviterName,
        receivedAt: Date.now(),
      });
    } else {
      this.hostClients.get(targetPlayerId)?.conn.send({
        type: 'PARTY_INVITE_RECEIVED',
        partyId: party.id,
        inviterId,
        inviterName,
      });
    }

    this.sendToastToHostPlayerOrClient(
      inviterId,
      `Invited ${targetName} to your party.`,
      'info',
    );
    this.notifyListeners();
  }

  private hostRespondToInvite(
    playerId: string,
    partyId: string,
    accept: boolean,
  ): void {
    const pending = this.hostPendingInvites.get(playerId);
    if (!pending || !pending.has(partyId)) {
      return;
    }
    pending.delete(partyId);

    const party = this.hostParties.get(partyId);
    if (!party) {
      if (accept) {
        this.sendToastToHostPlayerOrClient(
          playerId,
          'That party no longer exists.',
          'warn',
        );
      }
      return;
    }

    const playerName = this.getHostPlayerName(playerId);
    if (!accept) {
      this.sendToastToHostPlayerOrClient(
        party.leaderId,
        `${playerName} declined your party invite.`,
        'info',
      );
      return;
    }

    // Leave any previous party cleanly
    this.hostLeaveParty(playerId);

    if (!party.memberIds.includes(playerId)) {
      party.memberIds.push(playerId);
    }
    this.hostMetaVersion++;

    for (const memberId of party.memberIds) {
      this.sendToastToHostPlayerOrClient(
        memberId,
        memberId === playerId
          ? `Joined ${this.getHostPlayerName(party.leaderId)}'s party!`
          : `${playerName} joined the party!`,
        'success',
      );
    }

    this.updateLocalPartyVisuals();
    this.notifyListeners();
  }

  private hostLeaveParty(playerId: string): void {
    const party = this.getHostPlayerParty(playerId);
    if (!party) {
      return;
    }
    const leavingName = this.getHostPlayerName(playerId);
    const nextMembers = party.memberIds.filter((id) => id !== playerId);

    if (nextMembers.length === 0) {
      this.hostParties.delete(party.id);
    } else {
      const nextLeader =
        party.leaderId === playerId ? nextMembers[0] : party.leaderId;
      this.hostParties.set(party.id, {
        id: party.id,
        leaderId: nextLeader,
        memberIds: nextMembers,
      });

      for (const memberId of nextMembers) {
        this.sendToastToHostPlayerOrClient(
          memberId,
          party.leaderId === playerId
            ? `${leavingName} left. ${this.getHostPlayerName(nextLeader)} is now Party Host.`
            : `${leavingName} left the party.`,
          'info',
        );
      }
    }

    this.hostMetaVersion++;
    this.updateLocalPartyVisuals();
    this.notifyListeners();
  }

  private hostKickFromParty(leaderId: string, targetPlayerId: string): void {
    const party = this.getHostPlayerParty(leaderId);
    if (
      !party ||
      party.leaderId !== leaderId ||
      targetPlayerId === leaderId ||
      !party.memberIds.includes(targetPlayerId)
    ) {
      return;
    }

    const targetName = this.getHostPlayerName(targetPlayerId);
    const nextMembers = party.memberIds.filter((id) => id !== targetPlayerId);
    this.hostParties.set(party.id, {
      ...party,
      memberIds: nextMembers,
    });
    this.hostMetaVersion++;

    this.sendToastToHostPlayerOrClient(
      targetPlayerId,
      'You were removed from the party.',
      'warn',
    );
    for (const memberId of nextMembers) {
      this.sendToastToHostPlayerOrClient(
        memberId,
        `${targetName} was removed from the party.`,
        'info',
      );
    }

    this.updateLocalPartyVisuals();
    this.notifyListeners();
  }

  /**
   * Relays PARTY_FOLLOW_SERVER to every member of `party` except `excludeLeaderId`.
   * If the Server Host itself is a member of that party (and not the leader),
   * the Server Host ALSO follows the party leader to the new server!
   */
  private dispatchHostPartyFollow(
    party: PartyInfo,
    payload: PartyFollowTransferPayload,
    excludeLeaderId: string = this.localPlayerId,
  ): void {
    let hostShouldFollowToo = false;

    for (const memberId of party.memberIds) {
      if (memberId === excludeLeaderId) {
        continue;
      }
      if (memberId === this.localPlayerId) {
        hostShouldFollowToo = true;
      } else {
        this.hostClients.get(memberId)?.conn.send({
          type: 'PARTY_FOLLOW_SERVER',
          payload,
        });
      }
    }

    if (hostShouldFollowToo) {
      this.schedulePartyFollow(payload);
    }
  }

  // ===========================================================================
  // Internal Client Logic
  // ===========================================================================

  private enterClientSession(
    conn: NetConnection,
    welcome: Extract<HostToClientMessage, { type: 'WELCOME' }>,
  ): void {
    this.clientConn = conn;
    this.mode = 'client';
    this.localPlayerId = welcome.playerId;
    this.clientServerInfo = welcome.serverInfo;
    this.clientParties = welcome.parties;
    this.clientEnemies = [];
    this.clientLoot = [];
    this.clientLastSnapshotTick = 0;
    this.clientLastSnapshotServerMs = 0;
    this.clientBinaryDecoder.clear();
    this.clientClockSync.reset();
    this.clientPlayerMeta.clear();
    for (const p of welcome.players) {
      this.clientPlayerMeta.set(p.id, {
        name: p.name,
        maxHp: p.maxHp,
        isHost: p.isHost,
        partyId: p.partyId,
      });
    }
    this.clientPredHistory.length = 0;
    this.recentClientInputs.length = 0;
    this.pendingReconcileX = 0;
    this.pendingReconcileY = 0;
    this.lastSentInputTuple = null;
    this.clientPingMs = null;
    this.clientPingTimer = PING_INTERVAL_SEC; // measure ping right away
    this.clientBridgedViaPeerId = null;
    this.clientHelperForIds = [];
    this.incomingInvites = [];
    this.hasReceivedFirstSnapshot = false;
    this.statusMessage = `Connected to "${welcome.serverInfo.serverName}" (${welcome.serverInfo.joinCode})`;
    this.lastError = null;

    // Attach binary message listener on the base connection
    conn.onBinaryMessage((data) => {
      if (this.clientConn === conn) {
        this.handleClientBinary(data);
      }
    });

    // Attach in-band native WebRTC Dual-Channel overlay (unordered UDP binary + Relay->P2P upgrade!)
    this.clientRtcOverlay?.destroy();
    this.clientRtcOverlay = null;
    if (conn.kind !== 'local') {
      this.clientRtcOverlay = new RtcFastChannelOverlay({
        initiator: false,
        sendSignal: (signal) => {
          if (this.clientConn === conn && conn.isOpen()) {
            conn.send({ type: 'RTC_SIGNAL', signal });
          }
        },
        onFastBinary: (data) => {
          if (this.clientConn === conn) {
            this.handleClientBinary(data);
          }
        },
        onDirectControl: (directMsg) => {
          if (this.clientConn === conn) {
            this.handleClientMessage(directMsg as HostToClientMessage);
          }
        },
        onStateChange: () => {
          this.notifyListeners();
        },
      });
    }

    // Start direct client-to-client WebRTC Mesh
    this.peerMesh.start(welcome.playerId);

    // Clear any solo enemies/loot before mirroring host
    this.deps.enemySystem.clearAllEnemies();
    this.deps.enemySystem.clearAllLoot();
    this.deps.enemySystem.clearClientMirror();

    this.deps.localPlayer.respawn(welcome.spawnX, welcome.spawnY);
    resolveCircleMapCollision(
      this.deps.localPlayer.position,
      this.deps.localPlayer.radius,
    );
    this.deps.localPlayer.setDisplayName(this.playerName);
    this.deps.onForceRespawnReset?.();

    this.applyClientPlayersState(welcome.players, 0, performance.now());
    this.updateLocalPartyVisuals();

    this.directory.recordRecentServer({
      joinCode: welcome.serverInfo.joinCode,
      serverName: welcome.serverInfo.serverName,
      hostName: welcome.serverInfo.hostName,
      playerCount: welcome.serverInfo.playerCount,
      playerLimit: welcome.serverInfo.playerLimit,
      hasPassword: welcome.serverInfo.hasPassword,
    });

    this.emitToast(
      `Joined "${welcome.serverInfo.serverName}"!`,
      'success',
    );
    this.notifyListeners();
  }

  private handleClientBinary(data: Uint8Array): void {
    if (data.length === 0 || this.mode !== 'client') {
      return;
    }
    const tag = data[0];
    try {
      if (tag === BIN_PKT_RELAY_FWD) {
        // We are a Helper peer: immediately fan out innerPayload to target mesh peers!
        const fwd = decodeBinaryRelayForward(data);
        if (fwd.hopTtl > 0 && fwd.targetIds.length > 0) {
          this.peerMesh.forwardHostPayloadToPeers(fwd.targetIds, fwd.innerPayload);
        }
        if (fwd.deliverLocally) {
          this.handleClientBinary(fwd.innerPayload);
        }
        return;
      }

      if (tag === BIN_PKT_PONG) {
        const { clientTsMs, serverTimeMs } = decodeBinaryPong(data);
        const rtt = this.clientClockSync.recordPong(
          clientTsMs,
          serverTimeMs,
          performance.now(),
        );
        this.clientPingMs = rtt;
        this.notifyListeners();
        return;
      }

      if (tag === BIN_PKT_SNAPSHOT) {
        const decoded = this.clientBinaryDecoder.decode(
          data,
          this.clientPlayerMeta,
        );
        if (!decoded) {
          // Baseline missing after packet loss burst: ack 0 so Host sends a full keyframe next tick
          this.clientLastSnapshotTick = 0;
          return;
        }

        // Drop stale out-of-order UDP snapshots (allow cluster & personal ticks at the same tick number)
        if (
          !decoded.isClusterBroadcast &&
          decoded.tick < this.clientLastSnapshotTick
        ) {
          return;
        }

        this.hasReceivedFirstSnapshot = true;
        const localNow = performance.now();
        const serverMs = this.clientClockSync.recordSnapshotArrival(
          decoded.serverTimeMs,
          localNow,
        );
        this.clientLastSnapshotServerMs = serverMs;

        if (!decoded.isClusterBroadcast) {
          this.clientLastSnapshotTick = decoded.tick;
        }

        const metaUpdated = Boolean(decoded.meta);
        if (decoded.meta) {
          this.clientServerInfo = decoded.meta.s;
          this.clientParties = decoded.meta.pa;
        }

        if (decoded.isClusterBroadcast) {
          // Shared cluster broadcast from Host / Helper: update enemies & remote players only
          this.clientEnemies = decoded.enemies;
          this.applyClientPlayersState(decoded.players, 0, serverMs, 'remote-only');
        } else if (decoded.isPersonalMicro) {
          // Personal micro-delta accompanying a cluster broadcast: update self, loot & meta
          this.clientLoot = decoded.loot;
          this.applyClientPlayersState(
            decoded.players,
            decoded.yourInputSeq,
            serverMs,
            'self-only',
          );
        } else {
          // Standard full/delta snapshot
          this.clientEnemies = decoded.enemies;
          this.clientLoot = decoded.loot;
          this.applyClientPlayersState(
            decoded.players,
            decoded.yourInputSeq,
            serverMs,
            'all',
          );
        }

        if (metaUpdated) {
          this.updateLocalPartyVisuals();
          this.notifyListeners();
        }
      }
    } catch {
      // Ignore malformed UDP binary frame
    }
  }

  private handleClientMessage(msg: HostToClientMessage): void {
    switch (msg.type) {
      case 'S': {
        this.hasReceivedFirstSnapshot = true;
        const metaUpdated = Boolean(msg.d.m);
        if (msg.d.m) {
          this.clientServerInfo = msg.d.m.s;
          this.clientParties = msg.d.m.pa;
        }
        const decoded = decodeWireSnapshot(msg.d, this.clientPlayerMeta);
        this.clientEnemies = decoded.enemies;
        this.clientLoot = decoded.loot;

        this.applyClientPlayersState(decoded.players, decoded.yourInputSeq);
        if (metaUpdated) {
          this.updateLocalPartyVisuals();
          this.notifyListeners();
        }
        break;
      }

      case 'SNAPSHOT': {
        this.hasReceivedFirstSnapshot = true;
        const prevPlayersCount = this.clientPlayers.size;
        this.clientServerInfo = msg.serverInfo;
        this.clientParties = msg.parties;
        this.clientEnemies = msg.enemies;
        this.clientLoot = msg.loot;

        this.applyClientPlayersState(msg.players, msg.yourInputSeq);
        this.updateLocalPartyVisuals();

        if (this.clientPlayers.size !== prevPlayersCount || msg.tick % 6 === 0) {
          this.notifyListeners();
        }
        break;
      }

      case 'PONG': {
        const rtt = Math.max(0, Math.round(performance.now() - msg.ts));
        this.clientPingMs =
          this.clientPingMs === null
            ? rtt
            : Math.round(this.clientPingMs * 0.6 + rtt * 0.4);
        this.notifyListeners();
        break;
      }

      case 'LOOT_GRANT': {
        this.deps.inventoryManager.addPetal(msg.petalId, 1, msg.rarity);
        if (msg.isPartyShare && msg.collectorId !== this.localPlayerId) {
          const petalName = PETAL_DEFINITIONS[msg.petalId]?.name ?? msg.petalId;
          const rarityLabel = RARITY_META[msg.rarity]?.label ?? msg.rarity;
          this.emitToast(
            `+1 ${rarityLabel} ${petalName} (Party: ${msg.collectorName})`,
            'success',
            { petalId: msg.petalId, rarity: msg.rarity },
          );
        }
        break;
      }

      case 'LOOT_DESPAWN': {
        this.deps.enemySystem.removeClientLootByIds(msg.dropIds);
        if (msg.dropIds.length > 0) {
          const removedSet = new Set(msg.dropIds);
          this.clientLoot = this.clientLoot.filter((l) => !removedSet.has(l.id));
        }
        break;
      }

      case 'PARTY_INVITE_RECEIVED': {
        this.addIncomingInvite({
          partyId: msg.partyId,
          inviterId: msg.inviterId,
          inviterName: msg.inviterName,
          receivedAt: Date.now(),
        });
        this.emitToast(
          `${msg.inviterName} invited you to their party!`,
          'info',
        );
        this.notifyListeners();
        break;
      }

      case 'PARTY_FOLLOW_SERVER': {
        this.schedulePartyFollow(msg.payload);
        break;
      }

      case 'SERVER_INFO_UPDATED': {
        this.clientServerInfo = msg.serverInfo;
        this.statusMessage = `Connected to "${msg.serverInfo.serverName}" (${msg.serverInfo.joinCode})`;
        this.notifyListeners();
        break;
      }

      case 'TOAST': {
        this.emitToast(msg.message, msg.tone);
        break;
      }

      case 'REJECT': {
        this.lastError = msg.message;
        this.emitToast(msg.message, 'error');
        this.teardownCurrentSession(true);
        this.mode = 'solo';
        this.localPlayerId = 'local';
        this.statusMessage = null;
        this.notifyListeners();
        break;
      }

      case 'RTC_SIGNAL':
        this.clientRtcOverlay?.handleSignal(msg.signal);
        break;

      case 'MESH_ROSTER':
        this.peerMesh.syncRoster(msg.peers);
        break;

      case 'MESH_SIGNAL':
        this.peerMesh.handleSignal(msg.fromId, msg.signal);
        break;

      case 'MESH_ROLE_UPDATE':
        this.clientHelperForIds = [...msg.helperFor];
        this.clientBridgedViaPeerId = msg.bridgedVia;
        this.notifyListeners();
        break;

      case 'WELCOME':
        break;
    }
  }

  private applyClientPlayersState(
    players: readonly NetPlayerState[],
    ackedInputSeq = 0,
    serverTimeMs: number = performance.now(),
    scope: 'all' | 'self-only' | 'remote-only' = 'all',
  ): void {
    const nextMap =
      scope === 'all' ? new Map<string, NetPlayerState>() : new Map(this.clientPlayers);
    const seenRemoteIds = new Set<string>();
    const localParty =
      this.clientParties.find((p) => p.memberIds.includes(this.localPlayerId)) ??
      null;

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.id === this.localPlayerId) {
        if (scope === 'remote-only') {
          continue;
        }
        nextMap.set(p.id, p);

        // Input-replay prediction reconciliation with smooth visual error bleed (zero snap!)
        const lp = this.deps.localPlayer;
        let refX = lp.position.x + this.pendingReconcileX;
        let refY = lp.position.y + this.pendingReconcileY;
        if (ackedInputSeq > 0 && this.clientPredHistory.length > 0) {
          while (
            this.clientPredHistory.length > 0 &&
            this.clientPredHistory[0].seq < ackedInputSeq
          ) {
            this.clientPredHistory.shift();
          }
          if (
            this.clientPredHistory.length > 0 &&
            this.clientPredHistory[0].seq === ackedInputSeq
          ) {
            const matched = this.clientPredHistory.shift()!;
            refX = matched.x;
            refY = matched.y;
          }
        }

        const errX = p.x - refX;
        const errY = p.y - refY;
        const errSq = errX * errX + errY * errY;

        if (!p.alive || errSq > 12.25) {
          // Teleport / respawn / huge desync: snap cleanly
          lp.setPosition(p.x, p.y);
          this.pendingReconcileX = 0;
          this.pendingReconcileY = 0;
          this.clientPredHistory.length = 0;
        } else if (errSq > 0.0036) {
          // Bleed reconciliation error smoothly across frames (zero rubber-banding or snap!)
          const corrX = errX * 0.45;
          const corrY = errY * 0.45;
          this.pendingReconcileX += corrX;
          this.pendingReconcileY += corrY;
          for (let h = 0; h < this.clientPredHistory.length; h++) {
            this.clientPredHistory[h].x += corrX;
            this.clientPredHistory[h].y += corrY;
          }
        }

        const wasDead = !lp.isAlive();
        lp.applyAuthoritativeHealth(p.hp, p.alive, p.hitFlash);
        if (!p.alive) {
          this.clientLocalRespawnRemaining =
            p.respawnRemaining ?? this.clientLocalRespawnRemaining;
          this.clientLocalReviveProgress = p.reviveProgress ?? 0;
          this.clientLocalReviverId = p.reviverId ?? null;
        } else {
          this.clientLocalRespawnRemaining = 0;
          this.clientLocalReviveProgress = 0;
          this.clientLocalReviverId = null;
        }
        if (wasDead && p.alive) {
          lp.setDefeatedVisual(false);
          lp.setDownedReviveVisual(false, 0, 0, false);
          this.pendingReconcileX = 0;
          this.pendingReconcileY = 0;
          this.deps.onForceRespawnReset?.();
        }
        continue;
      }

      if (scope === 'self-only') {
        continue;
      }

      nextMap.set(p.id, p);
      seenRemoteIds.add(p.id);
      const isPartyMember = Boolean(
        localParty && localParty.memberIds.includes(p.id),
      );
      const isPartyLeader = Boolean(localParty && localParty.leaderId === p.id);

      let visual = this.clientRemoteVisuals.get(p.id);
      if (!visual) {
        visual = new RemotePlayerVisual(p, serverTimeMs);
        this.clientRemoteVisuals.set(p.id, visual);
        this.remotePlayersLayer.addChild(visual.player.view);
        this.remotePetalsLayer.addChild(visual.petalContainer);
      }
      visual.applySnapshot(p, isPartyMember, isPartyLeader, serverTimeMs);
      if (!p.alive && p.reviverId) {
        this.clientReviveProgressByDownedId.set(p.id, p.reviveProgress ?? 0);
      } else {
        this.clientReviveProgressByDownedId.delete(p.id);
      }
    }

    if (scope !== 'self-only') {
      for (const [id, visual] of this.clientRemoteVisuals) {
        if (!seenRemoteIds.has(id)) {
          visual.destroy();
          this.clientRemoteVisuals.delete(id);
          nextMap.delete(id);
        }
      }
    }

    this.clientPlayers = nextMap;
  }

  private handleUnexpectedClientDisconnect(): void {
    // If we are already following the party host to another server, don't overwrite the follow!
    if (this.pendingFollowTimer !== null) {
      this.clientConn = null;
      return;
    }
    this.teardownCurrentSession(true);
    this.mode = 'solo';
    this.localPlayerId = 'local';
    this.statusMessage = null;
    this.lastError = 'Disconnected from server.';
    this.deps.localPlayer.setDisplayName('');
    this.deps.localPlayer.setPartyHighlight(false, false);
    this.deps.localPetalSystem.clearHostCooldownOverrides();
    this.emitToast('Disconnected from server.', 'warn');
    this.notifyListeners();
  }

  private schedulePartyFollow(payload: PartyFollowTransferPayload): void {
    this.cancelPendingFollow();
    const targetCode = normalizeJoinCode(payload.targetJoinCode);
    if (!targetCode) {
      return;
    }

    this.emitToast(
      `Following ${payload.leaderName} to server ${targetCode}...`,
      'info',
    );

    const attemptFollow = async (attempt: number): Promise<void> => {
      const ok = await this.joinServer(targetCode, payload.targetPassword, {
        requestedSpawn: { x: payload.spawnX, y: payload.spawnY },
        partyTransfer: payload.transferToken
          ? {
              token: payload.transferToken,
              isLeader: false,
              leaderName: payload.leaderName,
            }
          : undefined,
        isAutomaticFollow: true,
      });

      if (!ok && attempt < 4) {
        this.pendingFollowTimer = window.setTimeout(() => {
          this.pendingFollowTimer = null;
          void attemptFollow(attempt + 1);
        }, 700);
      }
    };

    // Wait briefly so the Party Host has time to register/arrive on the target server
    this.pendingFollowTimer = window.setTimeout(() => {
      this.pendingFollowTimer = null;
      void attemptFollow(1);
    }, 450);
  }

  private cancelPendingFollow(): void {
    if (this.pendingFollowTimer !== null) {
      window.clearTimeout(this.pendingFollowTimer);
      this.pendingFollowTimer = null;
    }
  }

  private sendPartyTransferBeforeLeaving(
    payload: PartyFollowTransferPayload,
  ): void {
    if (this.mode === 'client' && this.clientConn?.isOpen()) {
      this.clientConn.send({
        type: 'PARTY_TRANSFER_REQUEST',
        payload,
      });
    }
  }

  // ===========================================================================
  // Helpers & Cleanup
  // ===========================================================================

  private getCurrentLocalParty(): PartyInfo | null {
    if (this.mode === 'host') {
      return this.getHostPlayerParty(this.localPlayerId);
    }
    if (this.mode === 'client') {
      return (
        this.clientParties.find((p) => p.memberIds.includes(this.localPlayerId)) ??
        null
      );
    }
    return null;
  }

  private isLocalPlayerPartyLeader(): boolean {
    const party = this.getCurrentLocalParty();
    return Boolean(party && party.leaderId === this.localPlayerId);
  }

  private getTransferSpawnPosition(): { x: number; y: number } {
    if (!this.deps.localPlayer.isAlive()) {
      return { x: 0, y: 0 };
    }
    return {
      x: this.deps.localPlayer.position.x,
      y: this.deps.localPlayer.position.y,
    };
  }

  private getLocalEquippedSpecs(): (EquippedPetalSpec | null)[] {
    return this.deps.inventoryManager
      .getEquippedSlots()
      .map((slot) =>
        slot ? { petalId: slot.petalId, rarity: slot.rarity } : null,
      );
  }

  private updateLocalPartyVisuals(): void {
    const party = this.getCurrentLocalParty();
    if (party) {
      this.deps.localPlayer.setPartyHighlight(
        true,
        party.leaderId === this.localPlayerId,
      );
    } else {
      this.deps.localPlayer.setPartyHighlight(false, false);
    }
  }

  private addIncomingInvite(invite: PartyInviteInfo): void {
    this.incomingInvites = [
      invite,
      ...this.incomingInvites.filter((i) => i.partyId !== invite.partyId),
    ];
  }

  private pruneIncomingInvites(): void {
    const now = Date.now();
    this.incomingInvites = this.incomingInvites.filter(
      (i) => now - i.receivedAt <= INVITE_TTL_MS,
    );
  }

  private pruneExpiredTransferTokens(): void {
    const now = Date.now();
    for (const [token, entry] of this.hostTransferTokens) {
      if (entry.expiresAt < now) {
        this.hostTransferTokens.delete(token);
      }
    }
  }

  private clearAllHostClients(): void {
    for (const client of this.hostClients.values()) {
      client.rtcOverlay?.destroy();
      client.rtcOverlay = null;
      client.deltaHistory.clear();
      client.conn.close();
      if (client.player.view.parent) {
        client.player.view.parent.removeChild(client.player.view);
      }
      client.player.destroy();
      if (client.petalSystem.view.parent) {
        client.petalSystem.view.parent.removeChild(client.petalSystem.view);
      }
      client.petalSystem.destroy();
    }
    this.hostClients.clear();
    this.hostDownedStates.clear();
    this.hostReviveTargetByReviver.clear();
    this.clientReviveProgressByDownedId.clear();
    this.clientLocalRespawnRemaining = 0;
    this.clientLocalReviveProgress = 0;
    this.clientLocalReviverId = null;
    this.hostTopologyPlanner.clear();
    this.hostRoutingPlan = {
      bridgeHelperByClient: new Map(),
      clusterGroups: [],
      helperTargetsByHelper: new Map(),
    };
  }

  private teardownCurrentSession(notifyClientsOfClose: boolean): void {
    if (this.mode === 'host') {
      if (notifyClientsOfClose) {
        for (const client of this.hostClients.values()) {
          this.sendHostControl(client, {
            type: 'REJECT',
            reason: 'closed',
            message: 'The host stopped the server.',
          });
        }
      }
      this.directory.stopAdvertising();
      this.hostTransport?.destroy();
      this.hostTransport = null;
      this.hostTransportStatus = null;
      this.clearAllHostClients();
      this.hostParties.clear();
      this.hostPendingInvites.clear();
      this.hostTransferTokens.clear();
    }

    this.clientRtcOverlay?.destroy();
    this.clientRtcOverlay = null;
    this.peerMesh.reset();

    if (this.clientConn) {
      const old = this.clientConn;
      this.clientConn = null;
      old.close();
    }

    for (const visual of this.clientRemoteVisuals.values()) {
      visual.destroy();
    }
    this.clientRemoteVisuals.clear();
    this.clientPlayers.clear();
    this.clientPlayerMeta.clear();
    this.clientReviveProgressByDownedId.clear();
    this.clientLocalRespawnRemaining = 0;
    this.clientLocalReviveProgress = 0;
    this.clientLocalReviverId = null;
    this.deps.localPlayer.setDownedReviveVisual(false, 0, 0, false);
    this.clientBinaryDecoder.clear();
    this.clientClockSync.reset();
    this.clientPredHistory.length = 0;
    this.recentClientInputs.length = 0;
    this.pendingReconcileX = 0;
    this.pendingReconcileY = 0;
    this.lastSentInputTuple = null;
    this.clientLastSnapshotTick = 0;
    this.clientLastSnapshotServerMs = 0;
    this.clientPingMs = null;
    this.clientBridgedViaPeerId = null;
    this.clientHelperForIds = [];
    this.clientParties = [];
    this.clientEnemies = [];
    this.clientLoot = [];
    this.clientServerInfo = null;
    this.hasReceivedFirstSnapshot = false;
    this.incomingInvites = [];
    this.deps.enemySystem.clearClientMirror();
  }

  private normalizeHostConfig(raw: Partial<HostServerConfig>): HostServerConfig {
    const merged: HostServerConfig = {
      ...this.hostConfig,
      ...raw,
    };
    const normalizedCode =
      normalizeJoinCode(merged.joinCode) || generateRandomJoinCode(6);
    return {
      serverName: sanitizeServerName(merged.serverName, 'Flower Meadow'),
      joinCode: normalizedCode,
      playerLimit: clamp(
        Math.round(merged.playerLimit || 8),
        MIN_PLAYER_LIMIT,
        MAX_PLAYER_LIMIT,
      ),
      isPublic: Boolean(merged.isPublic),
      password: (merged.password ?? '').slice(0, 32),
      spawnRateMultiplier: clamp(
        Number.isFinite(merged.spawnRateMultiplier)
          ? merged.spawnRateMultiplier
          : 1.0,
        0.25,
        3.0,
      ),
    };
  }

  private saveHostConfig(): void {
    try {
      window.localStorage.setItem(
        HOST_CONFIG_STORAGE_KEY,
        JSON.stringify(this.hostConfig),
      );
    } catch {
      // Ignore
    }
  }

  private emitToast(
    message: string,
    tone: ToastNotification['tone'] = 'info',
    petalIcon?: ToastNotification['petalIcon'],
  ): void {
    this.deps.onToast?.({
      id: this.toastSeq++,
      message,
      tone,
      ...(petalIcon ? { petalIcon } : {}),
    });
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function areWireInputsEqual(
  a: WireInputTuple | null,
  b: WireInputTuple,
): boolean {
  if (!a) {
    return false;
  }
  // Compare every field except index 0 (seq)
  for (let i = 1; i < b.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** Detects sharp state transitions (menu toggle, keyboard direction change, stop/start) for instant 0ms flush. */
function isUrgentInputChange(
  a: WireInputTuple | null,
  b: WireInputTuple,
): boolean {
  if (!a) {
    return true;
  }
  // flags (keyboardMovement / menuOpen) or keyboardDir or speedMultiplier changed
  if (a[5] !== b[5] || a[3] !== b[3] || a[4] !== b[4] || a[6] !== b[6]) {
    return true;
  }
  // Sharp cursor direction swing (> 0.65 world units jump)
  const dx = b[1] - a[1];
  const dy = b[2] - a[2];
  return dx * dx + dy * dy > 65 * 65;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

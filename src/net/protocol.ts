import type { EnemyTypeId } from '../data/enemies';
import type { PetalTypeId } from '../data/petals';
import type { Rarity } from '../data/rarities';

export const MAX_SERVER_NAME_LENGTH = 32;
export const MAX_PLAYER_NAME_LENGTH = 20;
export const MIN_PLAYER_LIMIT = 2;
export const MAX_PLAYER_LIMIT = 32;

const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeJoinCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

export function generateRandomJoinCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * JOIN_CODE_ALPHABET.length);
    code += JOIN_CODE_ALPHABET[idx];
  }
  return code;
}

export function codeToPeerId(joinCode: string): string {
  return `flowerio-srv-v1-${normalizeJoinCode(joinCode)}`;
}

export function sanitizePlayerName(raw: string, fallback = 'Flower'): string {
  const trimmed = raw.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeServerName(raw: string, fallback = 'Flower Meadow'): string {
  const trimmed = raw.trim().slice(0, MAX_SERVER_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

export interface EquippedPetalSpec {
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
}

export interface HostServerConfig {
  serverName: string;
  joinCode: string;
  playerLimit: number;
  isPublic: boolean;
  password: string;
  spawnRateMultiplier: number;
}

export interface ServerInfoSnapshot {
  readonly serverName: string;
  readonly joinCode: string;
  readonly hostId: string;
  readonly hostName: string;
  readonly playerCount: number;
  readonly playerLimit: number;
  readonly isPublic: boolean;
  readonly hasPassword: boolean;
  readonly spawnRateMultiplier: number;
}

export interface ServerListing {
  readonly joinCode: string;
  readonly serverName: string;
  readonly hostName: string;
  readonly playerCount: number;
  readonly playerLimit: number;
  readonly hasPassword: boolean;
  readonly source: 'local' | 'online' | 'recent';
  readonly updatedAt: number;
}

export interface PartyInfo {
  readonly id: string;
  readonly leaderId: string;
  readonly memberIds: string[];
}

export interface PartyInviteInfo {
  readonly partyId: string;
  readonly inviterId: string;
  readonly inviterName: string;
  readonly receivedAt: number;
}

export interface NetPetalState {
  readonly slotIndex: number;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly alive: boolean;
  readonly cooldownRemaining: number;
  readonly cooldownTotal: number;
  readonly spawnProgress: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly facingAngle: number;
}

export interface NetPlayerState {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly defeatedVisual: boolean;
  readonly hitFlash: number;
  readonly partyId: string | null;
  readonly isHost: boolean;
  readonly orbitAngle: number;
  readonly petals: NetPetalState[];
  /** False when spatially culled (distant off-screen player: position/hp synced for minimap/HUD only). */
  readonly isDetailed?: boolean;
  /** Seconds remaining before auto-respawn while dead (paused while being revived). */
  readonly respawnRemaining?: number;
  /** Revive completion progress [0..1] while a party teammate is reviving this player. */
  readonly reviveProgress?: number;
  /** Player ID of the party teammate currently reviving this player, if any. */
  readonly reviverId?: string | null;
}

export interface NetEnemyState {
  readonly id: number;
  readonly typeId: EnemyTypeId;
  readonly designId?: string;
  readonly rarity?: Rarity;
  readonly x: number;
  readonly y: number;
  readonly vx?: number;
  readonly vy?: number;
  readonly facingAngle: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly radius: number;
  readonly isChainSegment: boolean;
  readonly chainId: number | null;
  readonly hitFlash: number;
}

export interface NetLootState {
  readonly id: number;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly x: number;
  readonly y: number;
  readonly age: number;
  readonly isPartyLoot: boolean;
}

export interface ClientInputState {
  readonly seq: number;
  readonly cursorOffsetX: number;
  readonly cursorOffsetY: number;
  readonly keyboardDirX: number;
  readonly keyboardDirY: number;
  readonly keyboardMovement: boolean;
  readonly speedMultiplier: number;
  readonly menuOpen: boolean;
  readonly viewportHalfW: number;
  readonly viewportHalfH: number;
}

export interface PartyFollowTransferPayload {
  readonly targetJoinCode: string;
  readonly targetPassword: string;
  readonly spawnX: number;
  readonly spawnY: number;
  readonly leaderName: string;
  readonly transferToken: string;
}

export type WireInputTuple = readonly [
  seq: number,
  cursorX100: number,
  cursorY100: number,
  keyX100: number,
  keyY100: number,
  flags: number,
  speed100: number,
  vhW10: number,
  vhH10: number,
];

export type WirePetalTuple = readonly [
  slotIdx: number,
  petalIdx: number,
  rarityIdx: number,
  aliveFlag: 0 | 1,
  cdRem100: number,
  spawnProg1000: number,
  worldX100: number,
  worldY100: number,
  facing100: number,
];

export type WirePlayerTuple =
  | readonly [
      id: string,
      x100: number,
      y100: number,
      vx100: number,
      vy100: number,
      lx100: number,
      ly100: number,
      hp10: number,
      flags: number,
      hitFlash100: number,
      orbit100: number,
      petals: WirePetalTuple[],
    ]
  | readonly [
      id: string,
      x100: number,
      y100: number,
      vx100: number,
      vy100: number,
      lx100: number,
      ly100: number,
      hp10: number,
      flags: number,
      hitFlash100: number,
      orbit100: number,
      petals: WirePetalTuple[],
      respawn100: number,
      revive1000: number,
      reviverId: string,
    ];

export type WireEnemyTuple =
  | readonly [
      id: number,
      typeIdx: number,
      x100: number,
      y100: number,
      angle100: number,
      hp10: number,
      rad100: number,
    ]
  | readonly [
      id: number,
      typeIdx: number,
      x100: number,
      y100: number,
      angle100: number,
      hp10: number,
      rad100: number,
      isSegFlag: 0 | 1,
      chainIdOr0: number,
      hitFlash100: number,
    ];

export type WireLootTuple = readonly [
  id: number,
  petalIdx: number,
  rarityIdx: number,
  x100: number,
  y100: number,
  age10: number,
  isPartyFlag: 0 | 1,
];

export interface WireSnapshotMeta {
  readonly v: number;
  readonly s: ServerInfoSnapshot;
  readonly pa: PartyInfo[];
  readonly pm: Record<
    string,
    readonly [name: string, maxHp: number, isHost: 0 | 1, partyId: string | null]
  >;
}

export interface WireSnapshotPayload {
  readonly t: number;
  readonly q: number;
  readonly et: EnemyTypeId[];
  readonly pt: PetalTypeId[];
  readonly rt: Rarity[];
  readonly p: WirePlayerTuple[];
  readonly e: WireEnemyTuple[];
  readonly l: WireLootTuple[];
  readonly m?: WireSnapshotMeta;
}

export interface MeshPeerInfo {
  readonly id: string;
  readonly name: string;
}

export interface RtcSignalPayload {
  readonly kind: 'offer' | 'answer' | 'ice';
  readonly sdp?: string;
  readonly candidate?: RTCIceCandidateInit;
}

export interface NetworkTelemetry {
  readonly meshPeerCount: number;
  readonly jitterMs: number | null;
  readonly fastChannelActive: boolean;
  readonly upgradingToP2P: boolean;
  readonly bridgedViaPeerId: string | null;
  readonly helperForwardCount: number;
  readonly helperTargetCount: number;
  readonly directPeerCount: number;
  readonly relayPeerCount: number;
  readonly effectiveTickHz: number;
}

export type ClientToHostMessage =
  | {
      readonly type: 'HELLO';
      readonly name: string;
      readonly password: string;
      readonly equipped: (EquippedPetalSpec | null)[];
      readonly requestedSpawn?: { readonly x: number; readonly y: number };
      readonly partyTransfer?: {
        readonly token: string;
        readonly isLeader: boolean;
        readonly leaderName: string;
      };
    }
  | {
      readonly type: 'INPUT';
      readonly input: ClientInputState;
    }
  | {
      readonly type: 'I';
      readonly d: WireInputTuple;
    }
  | {
      readonly type: 'PING';
      readonly ts: number;
    }
  | {
      readonly type: 'LOADOUT';
      readonly equipped: (EquippedPetalSpec | null)[];
    }
  | {
      readonly type: 'SET_NAME';
      readonly name: string;
    }
  | {
      readonly type: 'RESPAWN';
    }
  | {
      readonly type: 'PARTY_CREATE';
    }
  | {
      readonly type: 'PARTY_INVITE';
      readonly targetPlayerId: string;
    }
  | {
      readonly type: 'PARTY_RESPOND_INVITE';
      readonly partyId: string;
      readonly accept: boolean;
    }
  | {
      readonly type: 'PARTY_LEAVE';
    }
  | {
      readonly type: 'PARTY_KICK';
      readonly targetPlayerId: string;
    }
  | {
      readonly type: 'PARTY_TRANSFER_REQUEST';
      readonly payload: PartyFollowTransferPayload;
    }
  | {
      readonly type: 'RTC_SIGNAL';
      readonly signal: RtcSignalPayload;
    }
  | {
      readonly type: 'MESH_SIGNAL';
      readonly targetId: string;
      readonly signal: RtcSignalPayload;
    }
  | {
      readonly type: 'MESH_LINK_REPORT';
      /** List of [peerId, rttMs] for active direct WebRTC mesh links from this client. */
      readonly links: readonly (readonly [string, number])[];
    };

export type HostToClientMessage =
  | {
      readonly type: 'WELCOME';
      readonly playerId: string;
      readonly serverInfo: ServerInfoSnapshot;
      readonly spawnX: number;
      readonly spawnY: number;
      readonly players: NetPlayerState[];
      readonly parties: PartyInfo[];
    }
  | {
      readonly type: 'REJECT';
      readonly reason: 'full' | 'wrong_password' | 'kicked' | 'closed' | 'invalid';
      readonly message: string;
    }
  | {
      readonly type: 'SNAPSHOT';
      readonly tick: number;
      readonly serverInfo: ServerInfoSnapshot;
      readonly players: NetPlayerState[];
      readonly enemies: NetEnemyState[];
      readonly loot: NetLootState[];
      readonly parties: PartyInfo[];
      readonly yourInputSeq: number;
    }
  | {
      readonly type: 'S';
      readonly d: WireSnapshotPayload;
    }
  | {
      readonly type: 'PONG';
      readonly ts: number;
    }
  | {
      readonly type: 'LOOT_GRANT';
      readonly dropId: number;
      readonly petalId: PetalTypeId;
      readonly rarity: Rarity;
      readonly collectorId: string;
      readonly collectorName: string;
      readonly isPartyShare: boolean;
    }
  | {
      readonly type: 'LOOT_DESPAWN';
      readonly dropIds: number[];
    }
  | {
      readonly type: 'PARTY_INVITE_RECEIVED';
      readonly partyId: string;
      readonly inviterId: string;
      readonly inviterName: string;
    }
  | {
      readonly type: 'PARTY_FOLLOW_SERVER';
      readonly payload: PartyFollowTransferPayload;
    }
  | {
      readonly type: 'SERVER_INFO_UPDATED';
      readonly serverInfo: ServerInfoSnapshot;
    }
  | {
      readonly type: 'TOAST';
      readonly message: string;
      readonly tone: 'info' | 'success' | 'warn' | 'error';
    }
  | {
      readonly type: 'RTC_SIGNAL';
      readonly signal: RtcSignalPayload;
    }
  | {
      readonly type: 'MESH_ROSTER';
      readonly peers: readonly MeshPeerInfo[];
    }
  | {
      readonly type: 'MESH_SIGNAL';
      readonly fromId: string;
      readonly signal: RtcSignalPayload;
    }
  | {
      readonly type: 'MESH_ROLE_UPDATE';
      /** Peer IDs this client is currently helping fan-out / bridge for. */
      readonly helperFor: readonly string[];
      /** If non-null, this client is currently receiving peer-bridged fast packets via this peer ID. */
      readonly bridgedVia: string | null;
    };

export type NetMessage = ClientToHostMessage | HostToClientMessage;

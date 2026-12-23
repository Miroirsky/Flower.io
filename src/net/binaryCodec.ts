import { ENEMY_DEFINITIONS, type EnemyTypeId } from '../data/enemies';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import {
  DEFAULT_PETAL_RARITY,
  getEnemyRarityHpMultiplier,
  type Rarity,
} from '../data/rarities';
import type {
  ClientInputState,
  NetEnemyState,
  NetLootState,
  NetPetalState,
  NetPlayerState,
  WireSnapshotMeta,
} from './protocol';
import type { PlayerMetaCache } from './wireCodec';

export const BIN_PKT_INPUT = 0x01;
export const BIN_PKT_SNAPSHOT = 0x02;
export const BIN_PKT_PEER_POSE = 0x03;
export const BIN_PKT_RELAY_FWD = 0x04;
export const BIN_PKT_PING = 0x05;
export const BIN_PKT_PONG = 0x06;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

function q10(n: number): number {
  return Math.round(n * 10);
}

function q100(n: number): number {
  return Math.round(n * 100);
}

function q1000(n: number): number {
  return Math.round(n * 1000);
}

/**
 * Reusable zero-GC growable binary writer for compact network packets.
 */
class BinaryWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(initialCapacity = 4096) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  public reset(): void {
    this.pos = 0;
  }

  private ensure(extra: number): void {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) {
      return;
    }
    let nextCap = this.buf.length * 2;
    while (nextCap < needed) {
      nextCap *= 2;
    }
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  public writeU8(v: number): void {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
  }

  public writeU32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
  }

  public writeVarUint(v: number): void {
    let x = v >>> 0;
    this.ensure(5);
    while (x >= 0x80) {
      this.buf[this.pos++] = (x & 0x7f) | 0x80;
      x >>>= 7;
    }
    this.buf[this.pos++] = x;
  }

  public writeVarInt(v: number): void {
    const clamped = v | 0;
    const zigzag = ((clamped << 1) ^ (clamped >> 31)) >>> 0;
    this.writeVarUint(zigzag);
  }

  public writeString(str: string): void {
    const bytes = TEXT_ENCODER.encode(str);
    this.writeVarUint(bytes.length);
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
  }

  public writeBytes(bytes: Uint8Array): void {
    this.writeVarUint(bytes.length);
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
  }

  public toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

class BinaryReader {
  private readonly buf: Uint8Array;
  private readonly view: DataView;
  private pos = 0;

  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  public remaining(): number {
    return this.buf.length - this.pos;
  }

  public readU8(): number {
    if (this.pos >= this.buf.length) {
      throw new RangeError('BinaryReader EOF (u8)');
    }
    return this.buf[this.pos++];
  }

  public readU32(): number {
    if (this.pos + 4 > this.buf.length) {
      throw new RangeError('BinaryReader EOF (u32)');
    }
    const val = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return val;
  }

  public readVarUint(): number {
    let result = 0;
    let shift = 0;
    while (this.pos < this.buf.length) {
      const b = this.buf[this.pos++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) {
        return result >>> 0;
      }
      shift += 7;
      if (shift > 35) {
        throw new RangeError('BinaryReader varUint overflow');
      }
    }
    throw new RangeError('BinaryReader EOF (varUint)');
  }

  public readVarInt(): number {
    const zigzag = this.readVarUint();
    return (zigzag >>> 1) ^ -(zigzag & 1);
  }

  public readString(): string {
    const len = this.readVarUint();
    if (this.pos + len > this.buf.length) {
      throw new RangeError('BinaryReader EOF (string)');
    }
    const slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return TEXT_DECODER.decode(slice);
  }

  public readBytes(): Uint8Array {
    const len = this.readVarUint();
    if (this.pos + len > this.buf.length) {
      throw new RangeError('BinaryReader EOF (bytes)');
    }
    const slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }
}

const SHARED_WRITER = new BinaryWriter(8192);

// ============================================================================
// 1. Binary Input Bundle (with redundancy + snapshot ack)
// ============================================================================

export interface BinaryInputPacket {
  readonly ackSnapshotTick: number;
  readonly inputs: readonly ClientInputState[];
}

export function encodeBinaryInputBundle(
  ackSnapshotTick: number,
  inputs: readonly ClientInputState[],
): Uint8Array {
  const w = SHARED_WRITER;
  w.reset();
  w.writeU8(BIN_PKT_INPUT);
  w.writeVarUint(ackSnapshotTick);
  const count = Math.min(4, inputs.length);
  w.writeU8(count);
  for (let i = inputs.length - count; i < inputs.length; i++) {
    const inp = inputs[i];
    const flags = (inp.keyboardMovement ? 1 : 0) | (inp.menuOpen ? 2 : 0);
    w.writeVarUint(inp.seq);
    w.writeVarInt(q100(inp.cursorOffsetX));
    w.writeVarInt(q100(inp.cursorOffsetY));
    w.writeVarInt(q100(inp.keyboardDirX));
    w.writeVarInt(q100(inp.keyboardDirY));
    w.writeU8(flags);
    w.writeVarUint(q100(Math.max(0, inp.speedMultiplier)));
    w.writeVarUint(q10(Math.max(0, inp.viewportHalfW)));
    w.writeVarUint(q10(Math.max(0, inp.viewportHalfH)));
  }
  return w.toUint8Array();
}

export function decodeBinaryInputBundle(buf: Uint8Array): BinaryInputPacket {
  const r = new BinaryReader(buf);
  const tag = r.readU8();
  if (tag !== BIN_PKT_INPUT) {
    throw new Error('Unexpected binary input tag');
  }
  const ackSnapshotTick = r.readVarUint();
  const count = r.readU8();
  const inputs: ClientInputState[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const seq = r.readVarUint();
    const cursorOffsetX = r.readVarInt() / 100;
    const cursorOffsetY = r.readVarInt() / 100;
    const keyboardDirX = r.readVarInt() / 100;
    const keyboardDirY = r.readVarInt() / 100;
    const flags = r.readU8();
    const speedMultiplier = r.readVarUint() / 100;
    const viewportHalfW = r.readVarUint() / 10;
    const viewportHalfH = r.readVarUint() / 10;
    inputs[i] = {
      seq,
      cursorOffsetX,
      cursorOffsetY,
      keyboardDirX,
      keyboardDirY,
      keyboardMovement: (flags & 1) !== 0,
      menuOpen: (flags & 2) !== 0,
      speedMultiplier,
      viewportHalfW,
      viewportHalfH,
    };
  }
  return { ackSnapshotTick, inputs };
}

// ============================================================================
// 2. Binary Ping / Pong (with Host server clock for NTP-style offset sync)
// ============================================================================

export function encodeBinaryPing(clientTsMs: number): Uint8Array {
  const w = SHARED_WRITER;
  w.reset();
  w.writeU8(BIN_PKT_PING);
  w.writeU32(clientTsMs >>> 0);
  return w.toUint8Array();
}

export function decodeBinaryPing(buf: Uint8Array): number {
  const r = new BinaryReader(buf);
  r.readU8();
  return r.readU32();
}

export function encodeBinaryPong(
  clientTsMs: number,
  serverTimeMs: number,
): Uint8Array {
  const w = SHARED_WRITER;
  w.reset();
  w.writeU8(BIN_PKT_PONG);
  w.writeU32(clientTsMs >>> 0);
  w.writeU32(serverTimeMs >>> 0);
  return w.toUint8Array();
}

export function decodeBinaryPong(buf: Uint8Array): {
  readonly clientTsMs: number;
  readonly serverTimeMs: number;
} {
  const r = new BinaryReader(buf);
  r.readU8();
  return {
    clientTsMs: r.readU32(),
    serverTimeMs: r.readU32(),
  };
}

// ============================================================================
// 3. Direct Client-to-Client Mesh Pose Packet (~26 bytes!)
// ============================================================================

export interface BinaryPeerPose {
  readonly senderId: string;
  readonly seq: number;
  readonly timestampMs: number;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly orbitAngle: number;
}

export function encodeBinaryPeerPose(pose: BinaryPeerPose): Uint8Array {
  const w = SHARED_WRITER;
  w.reset();
  w.writeU8(BIN_PKT_PEER_POSE);
  w.writeString(pose.senderId);
  w.writeVarUint(pose.seq);
  w.writeU32(pose.timestampMs >>> 0);
  w.writeVarInt(q100(pose.x));
  w.writeVarInt(q100(pose.y));
  w.writeVarInt(q100(pose.vx));
  w.writeVarInt(q100(pose.vy));
  w.writeVarInt(q100(pose.lookX));
  w.writeVarInt(q100(pose.lookY));
  w.writeVarInt(q1000(pose.orbitAngle));
  return w.toUint8Array();
}

export function decodeBinaryPeerPose(buf: Uint8Array): BinaryPeerPose {
  const r = new BinaryReader(buf);
  r.readU8();
  return {
    senderId: r.readString(),
    seq: r.readVarUint(),
    timestampMs: r.readU32(),
    x: r.readVarInt() / 100,
    y: r.readVarInt() / 100,
    vx: r.readVarInt() / 100,
    vy: r.readVarInt() / 100,
    lookX: r.readVarInt() / 100,
    lookY: r.readVarInt() / 100,
    orbitAngle: r.readVarInt() / 1000,
  };
}

// ============================================================================
// 4. Distributed Peer Relay / Fan-Out Forwarding Envelope
// ============================================================================

export interface BinaryRelayForward {
  readonly originId: string;
  /** Target peer IDs that the receiving Helper should forward `innerPayload` to. */
  readonly targetIds: readonly string[];
  /** True if the receiving Helper itself should also consume `innerPayload` (cluster broadcast). */
  readonly deliverLocally: boolean;
  readonly hopTtl: number;
  readonly innerPayload: Uint8Array;
}

export function encodeBinaryRelayForward(fwd: BinaryRelayForward): Uint8Array {
  const w = SHARED_WRITER;
  w.reset();
  w.writeU8(BIN_PKT_RELAY_FWD);
  w.writeString(fwd.originId);
  w.writeU8((fwd.deliverLocally ? 1 : 0) | ((fwd.hopTtl & 0x0f) << 1));
  const count = Math.min(32, fwd.targetIds.length);
  w.writeU8(count);
  for (let i = 0; i < count; i++) {
    w.writeString(fwd.targetIds[i]);
  }
  w.writeBytes(fwd.innerPayload);
  return w.toUint8Array();
}

export function decodeBinaryRelayForward(buf: Uint8Array): BinaryRelayForward {
  const r = new BinaryReader(buf);
  r.readU8();
  const originId = r.readString();
  const flags = r.readU8();
  const deliverLocally = (flags & 1) !== 0;
  const hopTtl = (flags >> 1) & 0x0f;
  const count = r.readU8();
  const targetIds: string[] = new Array(count);
  for (let i = 0; i < count; i++) {
    targetIds[i] = r.readString();
  }
  const innerPayload = r.readBytes();
  return {
    originId,
    targetIds,
    deliverLocally,
    hopTtl,
    innerPayload,
  };
}

// ============================================================================
// 5. Delta-Compressed Binary World Snapshot (Host -> Client)
// ============================================================================

export interface QuantizedEnemyBaseline {
  readonly id: number;
  readonly typeId: EnemyTypeId;
  readonly rarity: Rarity;
  readonly x100: number;
  readonly y100: number;
  readonly vx100: number;
  readonly vy100: number;
  readonly angle100: number;
  readonly hp10: number;
  readonly rad100: number;
  readonly hitFlash100: number;
  readonly isChainSegment: boolean;
  readonly chainId: number | null;
}

export interface QuantizedLootBaseline {
  readonly id: number;
  readonly petalId: PetalTypeId;
  readonly rarity: Rarity;
  readonly x100: number;
  readonly y100: number;
  readonly age10: number;
  readonly isPartyLoot: boolean;
}

export interface SnapshotBaselineFrame {
  readonly tick: number;
  readonly enemies: Map<number, QuantizedEnemyBaseline>;
  readonly loot: Map<number, QuantizedLootBaseline>;
  readonly playerPetalsHash: Map<string, string>;
}

export interface BinarySnapshotEncodeInput {
  readonly tick: number;
  readonly serverTimeMs: number;
  readonly yourInputSeq: number;
  readonly players: readonly NetPlayerState[];
  readonly enemies: readonly NetEnemyState[];
  readonly loot: readonly NetLootState[];
  readonly meta?: WireSnapshotMeta;
  readonly baseline?: SnapshotBaselineFrame | null;
  readonly isClusterBroadcast?: boolean;
  readonly isPersonalMicro?: boolean;
}

export interface DecodedBinarySnapshot {
  readonly tick: number;
  readonly baselineTick: number;
  readonly serverTimeMs: number;
  readonly yourInputSeq: number;
  readonly isClusterBroadcast: boolean;
  readonly isPersonalMicro: boolean;
  readonly meta?: WireSnapshotMeta;
  readonly players: NetPlayerState[];
  readonly enemies: NetEnemyState[];
  readonly loot: NetLootState[];
}

function hashPetals(petals: readonly NetPetalState[]): string {
  if (petals.length === 0) {
    return '';
  }
  let s = '';
  for (let i = 0; i < petals.length; i++) {
    const p = petals[i];
    s += `${p.slotIndex}:${p.petalId}:${p.rarity}:${p.alive ? 1 : 0}:${q100(p.cooldownRemaining)}:${q1000(p.spawnProgress)}:${q100(p.worldX)}:${q100(p.worldY)}:${q100(p.facingAngle)}|`;
  }
  return s;
}

/**
 * Encodes a host world snapshot into a tight binary frame, delta-compressed against
 * `src.baseline` when available, and returns both the encoded bytes and the new baseline frame.
 */
export function encodeBinarySnapshot(src: BinarySnapshotEncodeInput): {
  readonly bytes: Uint8Array;
  readonly frame: SnapshotBaselineFrame;
} {
  const baseline = src.baseline ?? null;
  const isDelta = baseline !== null;

  const et: EnemyTypeId[] = [];
  const etMap = new Map<EnemyTypeId, number>();
  const pt: PetalTypeId[] = [];
  const ptMap = new Map<PetalTypeId, number>();
  const rt: Rarity[] = [];
  const rtMap = new Map<Rarity, number>();

  const getEt = (id: EnemyTypeId): number => {
    let idx = etMap.get(id);
    if (idx === undefined) {
      idx = et.length;
      et.push(id);
      etMap.set(id, idx);
    }
    return idx;
  };
  const getPt = (id: PetalTypeId): number => {
    let idx = ptMap.get(id);
    if (idx === undefined) {
      idx = pt.length;
      pt.push(id);
      ptMap.set(id, idx);
    }
    return idx;
  };
  const getRt = (r: Rarity): number => {
    let idx = rtMap.get(r);
    if (idx === undefined) {
      idx = rt.length;
      rt.push(r);
      rtMap.set(r, idx);
    }
    return idx;
  };

  // Pre-build new baseline frame & compute deltas so string tables contain only used entries
  const nextEnemiesMap = new Map<number, QuantizedEnemyBaseline>();
  const enemyUpserts: {
    cur: QuantizedEnemyBaseline;
    base: QuantizedEnemyBaseline | undefined;
    mask: number;
  }[] = [];

  for (let i = 0; i < src.enemies.length; i++) {
    const e = src.enemies[i];
    const q: QuantizedEnemyBaseline = {
      id: e.id,
      typeId: e.typeId,
      rarity: e.rarity ?? DEFAULT_PETAL_RARITY,
      x100: q100(e.x),
      y100: q100(e.y),
      vx100: q100(e.vx ?? 0),
      vy100: q100(e.vy ?? 0),
      angle100: q100(e.facingAngle),
      hp10: q10(e.hp),
      rad100: q100(e.radius),
      hitFlash100: q100(e.hitFlash),
      isChainSegment: e.isChainSegment,
      chainId: e.chainId,
    };
    nextEnemiesMap.set(e.id, q);

    const base = baseline?.enemies.get(e.id);
    if (!base) {
      getEt(q.typeId);
      getRt(q.rarity);
      let mask = 1 | 2 | 4 | 8; // isNew + pos + angle + hp
      if (q.hitFlash100 > 0) mask |= 16;
      if (q.vx100 !== 0 || q.vy100 !== 0) mask |= 32;
      if (q.isChainSegment) mask |= 64;
      if (q.chainId !== null && q.chainId !== 0) mask |= 128;
      enemyUpserts.push({ cur: q, base: undefined, mask });
    } else {
      let mask = 0;
      if (q.x100 !== base.x100 || q.y100 !== base.y100) mask |= 2;
      if (q.angle100 !== base.angle100) mask |= 4;
      if (q.hp10 !== base.hp10) mask |= 8;
      if (q.hitFlash100 !== base.hitFlash100) mask |= 16;
      if (q.vx100 !== base.vx100 || q.vy100 !== base.vy100) mask |= 32;
      if (q.rad100 !== base.rad100 || q.rarity !== base.rarity) {
        // Rare live-editor resize: resend as full
        getEt(q.typeId);
        getRt(q.rarity);
        mask |= 1 | 2 | 4 | 8;
        if (q.isChainSegment) mask |= 64;
        if (q.chainId !== null && q.chainId !== 0) mask |= 128;
      }
      if (mask !== 0) {
        enemyUpserts.push({ cur: q, base, mask });
      }
    }
  }

  const removedEnemyIds: number[] = [];
  if (baseline) {
    for (const oldId of baseline.enemies.keys()) {
      if (!nextEnemiesMap.has(oldId)) {
        removedEnemyIds.push(oldId);
      }
    }
    removedEnemyIds.sort((a, b) => a - b);
  }

  const nextLootMap = new Map<number, QuantizedLootBaseline>();
  const lootUpserts: {
    cur: QuantizedLootBaseline;
    base: QuantizedLootBaseline | undefined;
    mask: number;
  }[] = [];

  for (let i = 0; i < src.loot.length; i++) {
    const l = src.loot[i];
    const q: QuantizedLootBaseline = {
      id: l.id,
      petalId: l.petalId,
      rarity: l.rarity,
      x100: q100(l.x),
      y100: q100(l.y),
      age10: q10(l.age),
      isPartyLoot: l.isPartyLoot,
    };
    nextLootMap.set(l.id, q);

    const base = baseline?.loot.get(l.id);
    if (!base) {
      getPt(q.petalId);
      getRt(q.rarity);
      const mask = 1 | (q.isPartyLoot ? 4 : 0);
      lootUpserts.push({ cur: q, base: undefined, mask });
    } else if (q.x100 !== base.x100 || q.y100 !== base.y100) {
      // Only send updates for loot while it is still scattering
      lootUpserts.push({ cur: q, base, mask: 2 });
    }
  }

  const removedLootIds: number[] = [];
  if (baseline) {
    for (const oldId of baseline.loot.keys()) {
      if (!nextLootMap.has(oldId)) {
        removedLootIds.push(oldId);
      }
    }
    removedLootIds.sort((a, b) => a - b);
  }

  const nextPlayerPetalsHash = new Map<string, string>();
  const playerPetalsChanged: boolean[] = new Array(src.players.length);
  for (let i = 0; i < src.players.length; i++) {
    const p = src.players[i];
    const isDetailed = p.isDetailed !== false;
    if (!isDetailed) {
      nextPlayerPetalsHash.set(p.id, 'culled');
      playerPetalsChanged[i] = false;
      continue;
    }
    const h = hashPetals(p.petals);
    nextPlayerPetalsHash.set(p.id, h);
    const prevHash = baseline?.playerPetalsHash.get(p.id);
    const changed = !isDelta || prevHash !== h;
    playerPetalsChanged[i] = changed;
    if (changed) {
      for (let j = 0; j < p.petals.length; j++) {
        getPt(p.petals[j].petalId);
        getRt(p.petals[j].rarity);
      }
    }
  }

  // Write binary stream
  const w = SHARED_WRITER;
  w.reset();
  w.writeU8(BIN_PKT_SNAPSHOT);
  const headerFlags =
    (isDelta ? 1 : 0) |
    (src.meta ? 2 : 0) |
    (src.isClusterBroadcast ? 4 : 0) |
    (src.isPersonalMicro ? 8 : 0);
  w.writeU8(headerFlags);
  w.writeVarUint(src.tick);
  if (isDelta) {
    w.writeVarUint(baseline.tick);
  }
  w.writeU32(src.serverTimeMs >>> 0);
  w.writeVarUint(src.yourInputSeq);

  if (src.meta) {
    w.writeString(JSON.stringify(src.meta));
  }

  // String tables
  w.writeU8(et.length);
  for (let i = 0; i < et.length; i++) w.writeString(et[i]);
  w.writeU8(pt.length);
  for (let i = 0; i < pt.length; i++) w.writeString(pt[i]);
  w.writeU8(rt.length);
  for (let i = 0; i < rt.length; i++) w.writeString(rt[i]);

  // Players
  w.writeU8(src.players.length);
  for (let i = 0; i < src.players.length; i++) {
    const p = src.players[i];
    const isDetailed = p.isDetailed !== false;
    const hitFlash100 = q100(p.hitFlash);
    const petalsChanged = playerPetalsChanged[i];
    const hasDownedState = !p.alive;
    const pFlags =
      (p.alive ? 1 : 0) |
      (p.defeatedVisual ? 2 : 0) |
      (isDetailed ? 4 : 0) |
      (hitFlash100 > 0 ? 8 : 0) |
      (petalsChanged ? 16 : 0) |
      (hasDownedState ? 32 : 0);

    const px100 = q100(p.x);
    const py100 = q100(p.y);
    w.writeString(p.id);
    w.writeU8(pFlags);
    w.writeVarInt(px100);
    w.writeVarInt(py100);
    w.writeVarUint(Math.max(0, q10(p.hp)));
    if (hasDownedState) {
      w.writeVarUint(Math.max(0, q100(p.respawnRemaining ?? 0)));
      w.writeVarUint(Math.max(0, Math.min(1000, q1000(p.reviveProgress ?? 0))));
      w.writeString(p.reviverId ?? '');
    }

    if (isDetailed) {
      w.writeVarInt(q100(p.vx));
      w.writeVarInt(q100(p.vy));
      w.writeVarInt(q100(p.lookX));
      w.writeVarInt(q100(p.lookY));
      w.writeVarInt(q1000(p.orbitAngle));
      if (hitFlash100 > 0) {
        w.writeVarUint(hitFlash100);
      }
      if (petalsChanged) {
        w.writeU8(p.petals.length);
        for (let j = 0; j < p.petals.length; j++) {
          const pet = p.petals[j];
          const cd100 = Math.max(0, q100(pet.cooldownRemaining));
          const sp1000 = Math.max(0, Math.min(1000, q1000(pet.spawnProgress)));
          const petFlags =
            (pet.alive ? 1 : 0) |
            (cd100 > 0 ? 2 : 0) |
            (sp1000 === 1000 ? 4 : 0);
          w.writeU8(pet.slotIndex);
          w.writeU8(ptMap.get(pet.petalId)!);
          w.writeU8(rtMap.get(pet.rarity)!);
          w.writeU8(petFlags);
          if (cd100 > 0) w.writeVarUint(cd100);
          if (sp1000 !== 1000) w.writeVarUint(sp1000);
          // Encode petal position relative to player position (1-2 bytes instead of 3!)
          w.writeVarInt(q100(pet.worldX) - px100);
          w.writeVarInt(q100(pet.worldY) - py100);
          w.writeVarInt(q100(pet.facingAngle));
        }
      }
    }
  }

  // Enemies
  if (isDelta) {
    w.writeVarUint(removedEnemyIds.length);
    let prevId = 0;
    for (let i = 0; i < removedEnemyIds.length; i++) {
      const id = removedEnemyIds[i];
      w.writeVarUint(id - prevId);
      prevId = id;
    }
  }

  w.writeVarUint(enemyUpserts.length);
  for (let i = 0; i < enemyUpserts.length; i++) {
    const { cur, base, mask } = enemyUpserts[i];
    w.writeVarUint(cur.id);
    w.writeU8(mask);
    const isNew = (mask & 1) !== 0;
    if (isNew) {
      w.writeU8(etMap.get(cur.typeId)!);
      w.writeU8(rtMap.get(cur.rarity)!);
      w.writeVarUint(cur.rad100);
      if ((mask & 128) !== 0) {
        w.writeVarUint(cur.chainId ?? 0);
      }
    }
    if ((mask & 2) !== 0) {
      if (isNew || !base) {
        w.writeVarInt(cur.x100);
        w.writeVarInt(cur.y100);
      } else {
        w.writeVarInt(cur.x100 - base.x100);
        w.writeVarInt(cur.y100 - base.y100);
      }
    }
    if ((mask & 4) !== 0) {
      w.writeVarInt(cur.angle100);
    }
    if ((mask & 8) !== 0) {
      w.writeVarUint(Math.max(0, cur.hp10));
    }
    if ((mask & 16) !== 0) {
      w.writeVarUint(Math.max(0, cur.hitFlash100));
    }
    if ((mask & 32) !== 0) {
      w.writeVarInt(cur.vx100);
      w.writeVarInt(cur.vy100);
    }
  }

  // Loot
  if (isDelta) {
    w.writeVarUint(removedLootIds.length);
    let prevId = 0;
    for (let i = 0; i < removedLootIds.length; i++) {
      const id = removedLootIds[i];
      w.writeVarUint(id - prevId);
      prevId = id;
    }
  }

  w.writeVarUint(lootUpserts.length);
  for (let i = 0; i < lootUpserts.length; i++) {
    const { cur, base, mask } = lootUpserts[i];
    w.writeVarUint(cur.id);
    w.writeU8(mask);
    if ((mask & 1) !== 0) {
      w.writeU8(ptMap.get(cur.petalId)!);
      w.writeU8(rtMap.get(cur.rarity)!);
      w.writeVarInt(cur.x100);
      w.writeVarInt(cur.y100);
      w.writeVarUint(Math.max(0, cur.age10));
    } else if ((mask & 2) !== 0 && base) {
      w.writeVarInt(cur.x100 - base.x100);
      w.writeVarInt(cur.y100 - base.y100);
    }
  }

  return {
    bytes: w.toUint8Array(),
    frame: {
      tick: src.tick,
      enemies: nextEnemiesMap,
      loot: nextLootMap,
      playerPetalsHash: nextPlayerPetalsHash,
    },
  };
}

/**
 * Per-client history store used on the Client to reconstruct delta binary snapshots
 * cleanly even over an unreliable/unordered UDP DataChannel.
 */
export class ClientBinarySnapshotDecoder {
  private readonly history = new Map<
    number,
    {
      readonly playersById: Map<string, NetPlayerState>;
      readonly enemiesById: Map<number, NetEnemyState>;
      readonly lootById: Map<number, NetLootState>;
    }
  >();
  private readonly tickOrder: number[] = [];
  private readonly maxHistory = 24;

  public clear(): void {
    this.history.clear();
    this.tickOrder.length = 0;
  }

  public decode(
    buf: Uint8Array,
    playerMeta: PlayerMetaCache,
  ): DecodedBinarySnapshot | null {
    const r = new BinaryReader(buf);
    const tag = r.readU8();
    if (tag !== BIN_PKT_SNAPSHOT) {
      return null;
    }

    const headerFlags = r.readU8();
    const isDelta = (headerFlags & 1) !== 0;
    const hasMeta = (headerFlags & 2) !== 0;
    const isClusterBroadcast = (headerFlags & 4) !== 0;
    const isPersonalMicro = (headerFlags & 8) !== 0;

    const tick = r.readVarUint();
    const baselineTick = isDelta ? r.readVarUint() : 0;
    const serverTimeMs = r.readU32();
    const yourInputSeq = r.readVarUint();

    let meta: WireSnapshotMeta | undefined;
    if (hasMeta) {
      meta = JSON.parse(r.readString()) as WireSnapshotMeta;
      playerMeta.clear();
      for (const [id, tuple] of Object.entries(meta.pm)) {
        playerMeta.set(id, {
          name: tuple[0],
          maxHp: tuple[1],
          isHost: tuple[2] === 1,
          partyId: tuple[3],
        });
      }
    }

    const baseline = isDelta ? this.history.get(baselineTick) : undefined;
    if (isDelta && !baseline) {
      // Missing baseline (e.g. packet burst lost) — caller should request a keyframe by acking 0
      return null;
    }

    // String tables
    const etCount = r.readU8();
    const et: EnemyTypeId[] = new Array(etCount);
    for (let i = 0; i < etCount; i++) et[i] = r.readString() as EnemyTypeId;

    const ptCount = r.readU8();
    const pt: PetalTypeId[] = new Array(ptCount);
    for (let i = 0; i < ptCount; i++) pt[i] = r.readString() as PetalTypeId;

    const rtCount = r.readU8();
    const rt: Rarity[] = new Array(rtCount);
    for (let i = 0; i < rtCount; i++) rt[i] = r.readString() as Rarity;

    // Players
    const playerCount = r.readU8();
    const players: NetPlayerState[] = new Array(playerCount);
    const playersById = new Map<string, NetPlayerState>();

    for (let i = 0; i < playerCount; i++) {
      const id = r.readString();
      const pFlags = r.readU8();
      const alive = (pFlags & 1) !== 0;
      const defeatedVisual = (pFlags & 2) !== 0;
      const isDetailed = (pFlags & 4) !== 0;
      const hasHitFlash = (pFlags & 8) !== 0;
      const petalsChanged = (pFlags & 16) !== 0;
      const hasDownedState = (pFlags & 32) !== 0;

      const px100 = r.readVarInt();
      const py100 = r.readVarInt();
      const x = px100 / 100;
      const y = py100 / 100;
      const hp = r.readVarUint() / 10;
      let respawnRemaining = 0;
      let reviveProgress = 0;
      let reviverId: string | null = null;
      if (hasDownedState) {
        respawnRemaining = r.readVarUint() / 100;
        reviveProgress = r.readVarUint() / 1000;
        const rawReviver = r.readString();
        reviverId = rawReviver.length > 0 ? rawReviver : null;
      }

      const metaEntry = playerMeta.get(id);
      const prevPlayer = baseline?.playersById.get(id);

      let vx = 0;
      let vy = 0;
      let lookX = 0;
      let lookY = 0;
      let orbitAngle = 0;
      let hitFlash = 0;
      let petals: NetPetalState[] = [];

      if (isDetailed) {
        vx = r.readVarInt() / 100;
        vy = r.readVarInt() / 100;
        lookX = r.readVarInt() / 100;
        lookY = r.readVarInt() / 100;
        orbitAngle = r.readVarInt() / 1000;
        if (hasHitFlash) {
          hitFlash = r.readVarUint() / 100;
        }
        if (petalsChanged) {
          const petCount = r.readU8();
          petals = new Array(petCount);
          for (let j = 0; j < petCount; j++) {
            const slotIndex = r.readU8();
            const petalId = pt[r.readU8()];
            const rarity = rt[r.readU8()];
            const petFlags = r.readU8();
            const petAlive = (petFlags & 1) !== 0;
            const hasCd = (petFlags & 2) !== 0;
            const isFullSpawn = (petFlags & 4) !== 0;
            const cooldownRemaining = hasCd ? r.readVarUint() / 100 : 0;
            const spawnProgress = isFullSpawn ? 1 : r.readVarUint() / 1000;
            const worldX = (px100 + r.readVarInt()) / 100;
            const worldY = (py100 + r.readVarInt()) / 100;
            const facingAngle = r.readVarInt() / 100;
            const cooldownTotal = PETAL_DEFINITIONS[petalId]?.cooldown ?? 0;
            petals[j] = {
              slotIndex,
              petalId,
              rarity,
              alive: petAlive,
              cooldownRemaining,
              cooldownTotal,
              spawnProgress,
              worldX,
              worldY,
              facingAngle,
            };
          }
        } else if (prevPlayer) {
          petals = prevPlayer.petals;
        }
      }

      const nextPlayer: NetPlayerState = {
        id,
        name: metaEntry?.name ?? prevPlayer?.name ?? 'Player',
        x,
        y,
        vx,
        vy,
        lookX,
        lookY,
        hp,
        maxHp: metaEntry?.maxHp ?? prevPlayer?.maxHp ?? 100,
        alive,
        defeatedVisual,
        hitFlash,
        partyId: metaEntry?.partyId ?? prevPlayer?.partyId ?? null,
        isHost: metaEntry?.isHost ?? prevPlayer?.isHost ?? false,
        orbitAngle,
        petals,
        isDetailed,
        ...(hasDownedState
          ? { respawnRemaining, reviveProgress, reviverId }
          : {}),
      };
      players[i] = nextPlayer;
      playersById.set(id, nextPlayer);
    }

    // Enemies
    const enemiesById = new Map<number, NetEnemyState>();
    if (baseline) {
      for (const [id, e] of baseline.enemiesById) {
        enemiesById.set(id, e);
      }
      const removedCount = r.readVarUint();
      let prevId = 0;
      for (let i = 0; i < removedCount; i++) {
        prevId += r.readVarUint();
        enemiesById.delete(prevId);
      }
    }

    const enemyUpsertCount = r.readVarUint();
    for (let i = 0; i < enemyUpsertCount; i++) {
      const id = r.readVarUint();
      const mask = r.readU8();
      const isNew = (mask & 1) !== 0;
      const prev = enemiesById.get(id);

      let typeId: EnemyTypeId;
      let rarity: Rarity;
      let radius: number;
      let isChainSegment: boolean;
      let chainId: number | null;
      let x: number;
      let y: number;
      let facingAngle: number;
      let hp: number;
      let hitFlash: number;
      let vx: number;
      let vy: number;

      if (isNew) {
        typeId = et[r.readU8()];
        rarity = rt[r.readU8()] ?? DEFAULT_PETAL_RARITY;
        radius = r.readVarUint() / 100;
        isChainSegment = (mask & 64) !== 0;
        chainId = (mask & 128) !== 0 ? r.readVarUint() : null;
        x = (mask & 2) !== 0 ? r.readVarInt() / 100 : 0;
        y = (mask & 2) !== 0 ? r.readVarInt() / 100 : 0;
        facingAngle = (mask & 4) !== 0 ? r.readVarInt() / 100 : 0;
        hp = (mask & 8) !== 0 ? r.readVarUint() / 10 : 0;
        hitFlash = (mask & 16) !== 0 ? r.readVarUint() / 100 : 0;
        vx = (mask & 32) !== 0 ? r.readVarInt() / 100 : 0;
        vy = (mask & 32) !== 0 ? r.readVarInt() / 100 : 0;
      } else {
        if (!prev) {
          return null;
        }
        typeId = prev.typeId;
        rarity = prev.rarity ?? DEFAULT_PETAL_RARITY;
        radius = prev.radius;
        isChainSegment = prev.isChainSegment;
        chainId = prev.chainId;
        x = (mask & 2) !== 0 ? (q100(prev.x) + r.readVarInt()) / 100 : prev.x;
        y = (mask & 2) !== 0 ? (q100(prev.y) + r.readVarInt()) / 100 : prev.y;
        facingAngle =
          (mask & 4) !== 0 ? r.readVarInt() / 100 : prev.facingAngle;
        hp = (mask & 8) !== 0 ? r.readVarUint() / 10 : prev.hp;
        hitFlash = (mask & 16) !== 0 ? r.readVarUint() / 100 : prev.hitFlash;
        vx = (mask & 32) !== 0 ? r.readVarInt() / 100 : (prev.vx ?? 0);
        vy = (mask & 32) !== 0 ? r.readVarInt() / 100 : (prev.vy ?? 0);
      }

      const maxHp =
        (ENEMY_DEFINITIONS[typeId]?.maxHp ?? 100) *
        getEnemyRarityHpMultiplier(rarity);
      enemiesById.set(id, {
        id,
        typeId,
        rarity,
        x,
        y,
        vx,
        vy,
        facingAngle,
        hp,
        maxHp,
        radius,
        isChainSegment,
        chainId,
        hitFlash,
      });
    }

    // Loot
    const lootById = new Map<number, NetLootState>();
    if (baseline) {
      for (const [id, l] of baseline.lootById) {
        lootById.set(id, l);
      }
      const removedLootCount = r.readVarUint();
      let prevId = 0;
      for (let i = 0; i < removedLootCount; i++) {
        prevId += r.readVarUint();
        lootById.delete(prevId);
      }
    }

    const lootUpsertCount = r.readVarUint();
    for (let i = 0; i < lootUpsertCount; i++) {
      const id = r.readVarUint();
      const mask = r.readU8();
      if ((mask & 1) !== 0) {
        const petalId = pt[r.readU8()];
        const rarity = rt[r.readU8()];
        const x = r.readVarInt() / 100;
        const y = r.readVarInt() / 100;
        const age = r.readVarUint() / 10;
        const isPartyLoot = (mask & 4) !== 0;
        lootById.set(id, { id, petalId, rarity, x, y, age, isPartyLoot });
      } else if ((mask & 2) !== 0) {
        const prev = lootById.get(id);
        const dx = r.readVarInt();
        const dy = r.readVarInt();
        if (prev) {
          lootById.set(id, {
            ...prev,
            x: (q100(prev.x) + dx) / 100,
            y: (q100(prev.y) + dy) / 100,
          });
        }
      }
    }

    // Store snapshot in ring buffer (only for non-cluster authoritative snapshots)
    if (!isClusterBroadcast) {
      this.history.set(tick, { playersById, enemiesById, lootById });
      this.tickOrder.push(tick);
      while (this.tickOrder.length > this.maxHistory) {
        const oldest = this.tickOrder.shift()!;
        this.history.delete(oldest);
      }
    }

    return {
      tick,
      baselineTick,
      serverTimeMs,
      yourInputSeq,
      isClusterBroadcast,
      isPersonalMicro,
      meta,
      players,
      enemies: Array.from(enemiesById.values()),
      loot: Array.from(lootById.values()),
    };
  }
}

/**
 * Per-client ring buffer of sent baselines on the Host so delta encoding always
 * diffs against the exact snapshot tick the client last acknowledged.
 */
export class HostClientDeltaHistory {
  private readonly frames = new Map<number, SnapshotBaselineFrame>();
  private readonly order: number[] = [];
  private readonly maxFrames = 24;

  public get(tick: number): SnapshotBaselineFrame | null {
    if (tick <= 0) {
      return null;
    }
    return this.frames.get(tick) ?? null;
  }

  public record(frame: SnapshotBaselineFrame): void {
    this.frames.set(frame.tick, frame);
    this.order.push(frame.tick);
    while (this.order.length > this.maxFrames) {
      const oldest = this.order.shift()!;
      this.frames.delete(oldest);
    }
  }

  public clear(): void {
    this.frames.clear();
    this.order.length = 0;
  }
}

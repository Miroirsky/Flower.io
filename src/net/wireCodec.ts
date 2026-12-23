import { ENEMY_DEFINITIONS, type EnemyTypeId } from '../data/enemies';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import type { Rarity } from '../data/rarities';
import type {
  ClientInputState,
  NetEnemyState,
  NetLootState,
  NetPetalState,
  NetPlayerState,
  WireEnemyTuple,
  WireInputTuple,
  WireLootTuple,
  WirePetalTuple,
  WirePlayerTuple,
  WireSnapshotMeta,
  WireSnapshotPayload,
} from './protocol';

function q10(n: number): number {
  return Math.round(n * 10);
}

function q100(n: number): number {
  return Math.round(n * 100);
}

function q1000(n: number): number {
  return Math.round(n * 1000);
}

export function encodeWireInput(input: ClientInputState): WireInputTuple {
  const flags =
    (input.keyboardMovement ? 1 : 0) | (input.menuOpen ? 2 : 0);
  return [
    input.seq,
    q100(input.cursorOffsetX),
    q100(input.cursorOffsetY),
    q100(input.keyboardDirX),
    q100(input.keyboardDirY),
    flags,
    q100(input.speedMultiplier),
    q10(input.viewportHalfW),
    q10(input.viewportHalfH),
  ];
}

export function decodeWireInput(t: WireInputTuple): ClientInputState {
  const flags = t[5] | 0;
  return {
    seq: t[0],
    cursorOffsetX: t[1] / 100,
    cursorOffsetY: t[2] / 100,
    keyboardDirX: t[3] / 100,
    keyboardDirY: t[4] / 100,
    keyboardMovement: (flags & 1) !== 0,
    menuOpen: (flags & 2) !== 0,
    speedMultiplier: t[6] / 100,
    viewportHalfW: t[7] / 10,
    viewportHalfH: t[8] / 10,
  };
}

export interface CompactSnapshotInput {
  readonly tick: number;
  readonly yourInputSeq: number;
  readonly players: readonly NetPlayerState[];
  readonly enemies: readonly NetEnemyState[];
  readonly loot: readonly NetLootState[];
  readonly meta?: WireSnapshotMeta;
}

/**
 * Encodes a host world snapshot into a compact positional-tuple payload (~75-85% smaller JSON).
 */
export function encodeWireSnapshot(
  src: CompactSnapshotInput,
): WireSnapshotPayload {
  const et: EnemyTypeId[] = [];
  const etMap = new Map<EnemyTypeId, number>();
  const pt: PetalTypeId[] = [];
  const ptMap = new Map<PetalTypeId, number>();
  const rt: Rarity[] = [];
  const rtMap = new Map<Rarity, number>();

  const getEnemyTypeIdx = (id: EnemyTypeId): number => {
    let idx = etMap.get(id);
    if (idx === undefined) {
      idx = et.length;
      et.push(id);
      etMap.set(id, idx);
    }
    return idx;
  };

  const getPetalIdx = (id: PetalTypeId): number => {
    let idx = ptMap.get(id);
    if (idx === undefined) {
      idx = pt.length;
      pt.push(id);
      ptMap.set(id, idx);
    }
    return idx;
  };

  const getRarityIdx = (r: Rarity): number => {
    let idx = rtMap.get(r);
    if (idx === undefined) {
      idx = rt.length;
      rt.push(r);
      rtMap.set(r, idx);
    }
    return idx;
  };

  const players: WirePlayerTuple[] = new Array(src.players.length);
  for (let i = 0; i < src.players.length; i++) {
    const p = src.players[i];
    const petals: WirePetalTuple[] = new Array(p.petals.length);
    for (let j = 0; j < p.petals.length; j++) {
      const pet = p.petals[j];
      petals[j] = [
        pet.slotIndex,
        getPetalIdx(pet.petalId),
        getRarityIdx(pet.rarity),
        pet.alive ? 1 : 0,
        q100(pet.cooldownRemaining),
        q1000(pet.spawnProgress),
        q100(pet.worldX),
        q100(pet.worldY),
        q100(pet.facingAngle),
      ];
    }
    const flags = (p.alive ? 1 : 0) | (p.defeatedVisual ? 2 : 0);
    if (!p.alive) {
      players[i] = [
        p.id,
        q100(p.x),
        q100(p.y),
        q100(p.vx),
        q100(p.vy),
        q100(p.lookX),
        q100(p.lookY),
        q10(p.hp),
        flags,
        q100(p.hitFlash),
        q100(p.orbitAngle),
        petals,
        Math.max(0, q100(p.respawnRemaining ?? 0)),
        Math.max(0, Math.min(1000, q1000(p.reviveProgress ?? 0))),
        p.reviverId ?? '',
      ];
    } else {
      players[i] = [
        p.id,
        q100(p.x),
        q100(p.y),
        q100(p.vx),
        q100(p.vy),
        q100(p.lookX),
        q100(p.lookY),
        q10(p.hp),
        flags,
        q100(p.hitFlash),
        q100(p.orbitAngle),
        petals,
      ];
    }
  }

  const enemies: WireEnemyTuple[] = new Array(src.enemies.length);
  for (let i = 0; i < src.enemies.length; i++) {
    const e = src.enemies[i];
    const typeIdx = getEnemyTypeIdx(e.typeId);
    const hitFlash100 = q100(e.hitFlash);
    const chainIdOr0 = e.chainId ?? 0;
    if (!e.isChainSegment && chainIdOr0 === 0 && hitFlash100 === 0) {
      enemies[i] = [
        e.id,
        typeIdx,
        q100(e.x),
        q100(e.y),
        q100(e.facingAngle),
        q10(e.hp),
        q100(e.radius),
      ];
    } else {
      enemies[i] = [
        e.id,
        typeIdx,
        q100(e.x),
        q100(e.y),
        q100(e.facingAngle),
        q10(e.hp),
        q100(e.radius),
        e.isChainSegment ? 1 : 0,
        chainIdOr0,
        hitFlash100,
      ];
    }
  }

  const loot: WireLootTuple[] = new Array(src.loot.length);
  for (let i = 0; i < src.loot.length; i++) {
    const l = src.loot[i];
    loot[i] = [
      l.id,
      getPetalIdx(l.petalId),
      getRarityIdx(l.rarity),
      q100(l.x),
      q100(l.y),
      q10(l.age),
      l.isPartyLoot ? 1 : 0,
    ];
  }

  return src.meta
    ? { t: src.tick, q: src.yourInputSeq, et, pt, rt, p: players, e: enemies, l: loot, m: src.meta }
    : { t: src.tick, q: src.yourInputSeq, et, pt, rt, p: players, e: enemies, l: loot };
}

export type PlayerMetaCache = Map<
  string,
  { name: string; maxHp: number; isHost: boolean; partyId: string | null }
>;

export function decodeWireSnapshot(
  wire: WireSnapshotPayload,
  playerMeta: PlayerMetaCache,
): {
  readonly tick: number;
  readonly yourInputSeq: number;
  readonly players: NetPlayerState[];
  readonly enemies: NetEnemyState[];
  readonly loot: NetLootState[];
} {
  if (wire.m) {
    playerMeta.clear();
    for (const [id, tuple] of Object.entries(wire.m.pm)) {
      playerMeta.set(id, {
        name: tuple[0],
        maxHp: tuple[1],
        isHost: tuple[2] === 1,
        partyId: tuple[3],
      });
    }
  }

  const players: NetPlayerState[] = new Array(wire.p.length);
  for (let i = 0; i < wire.p.length; i++) {
    const tp = wire.p[i];
    const id = tp[0];
    const meta = playerMeta.get(id);
    const flags = tp[8] | 0;
    const rawPetals = tp[11];
    const petals: NetPetalState[] = new Array(rawPetals.length);
    for (let j = 0; j < rawPetals.length; j++) {
      const rp = rawPetals[j];
      const petalId = wire.pt[rp[1]];
      const rarity = wire.rt[rp[2]];
      const cdTotal = PETAL_DEFINITIONS[petalId]?.cooldown ?? 0;
      petals[j] = {
        slotIndex: rp[0],
        petalId,
        rarity,
        alive: rp[3] === 1,
        cooldownRemaining: rp[4] / 100,
        cooldownTotal: cdTotal,
        spawnProgress: rp[5] / 1000,
        worldX: rp[6] / 100,
        worldY: rp[7] / 100,
        facingAngle: rp[8] / 100,
      };
    }

    const alive = (flags & 1) !== 0;
    const downedExtra =
      !alive && tp.length === 15
        ? {
            respawnRemaining: tp[12] / 100,
            reviveProgress: tp[13] / 1000,
            reviverId: tp[14].length > 0 ? tp[14] : null,
          }
        : undefined;
    players[i] = {
      id,
      name: meta?.name ?? 'Player',
      x: tp[1] / 100,
      y: tp[2] / 100,
      vx: tp[3] / 100,
      vy: tp[4] / 100,
      lookX: tp[5] / 100,
      lookY: tp[6] / 100,
      hp: tp[7] / 10,
      maxHp: meta?.maxHp ?? 100,
      alive,
      defeatedVisual: (flags & 2) !== 0,
      hitFlash: tp[9] / 100,
      partyId: meta?.partyId ?? null,
      isHost: meta?.isHost ?? false,
      orbitAngle: tp[10] / 100,
      petals,
      ...(downedExtra ?? {}),
    };
  }

  const enemies: NetEnemyState[] = new Array(wire.e.length);
  for (let i = 0; i < wire.e.length; i++) {
    const te = wire.e[i];
    const typeId = wire.et[te[1]];
    const maxHp = ENEMY_DEFINITIONS[typeId]?.maxHp ?? 100;
    const isSeg = te.length > 7 ? te[7] === 1 : false;
    const rawChain = te.length > 8 ? te[8] : 0;
    const chainId = rawChain && rawChain !== 0 ? rawChain : null;
    const rawFlash = te.length > 9 ? te[9] : 0;
    const hitFlash = rawFlash ? rawFlash / 100 : 0;
    enemies[i] = {
      id: te[0],
      typeId,
      x: te[2] / 100,
      y: te[3] / 100,
      facingAngle: te[4] / 100,
      hp: te[5] / 10,
      maxHp,
      radius: te[6] / 100,
      isChainSegment: isSeg,
      chainId,
      hitFlash,
    };
  }

  const loot: NetLootState[] = new Array(wire.l.length);
  for (let i = 0; i < wire.l.length; i++) {
    const tl = wire.l[i];
    loot[i] = {
      id: tl[0],
      petalId: wire.pt[tl[1]],
      rarity: wire.rt[tl[2]],
      x: tl[3] / 100,
      y: tl[4] / 100,
      age: tl[5] / 10,
      isPartyLoot: tl[6] === 1,
    };
  }

  return {
    tick: wire.t,
    yourInputSeq: wire.q,
    players,
    enemies,
    loot,
  };
}

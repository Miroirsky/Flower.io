import { Container } from 'pixi.js';
import type { Enemy } from '../entities/Enemy';
import { Petal } from '../entities/Petal';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import type { EquippedPetalSpec, NetPetalState } from '../net/protocol';
import type { InventoryItem, InventoryManager } from './InventoryManager';

const DAISY_PETAL_ID = 'daisy';
/** Default max distance (world units) from the player within which Daisy detects enemies. */
const DAISY_DEFAULT_DETECTION_RADIUS = 6;
/** Default max distance (world units) a Daisy can travel away from the player while chasing. */
const DAISY_DEFAULT_MAX_RANGE = 8;
/** Default homing speed (world units/sec) when a Daisy is following a targeted enemy. */
const DAISY_DEFAULT_CHASE_SPEED = 12.0;
/** Default pull-back wind-up duration (seconds) before Daisy launches toward a target. */
const DAISY_DEFAULT_LAUNCH_TIME = 0.18;
/** Default pull-back retreat distance (world units) before Daisy launches toward a target. */
const DAISY_DEFAULT_LAUNCH_SIZE = 0.45;
/** Exponential smoothing rate when returning to the normal orbit slot. */
const DAISY_RETURN_SMOOTHING = 6.0;
/** Exponential smoothing rate when turning Daisy toward a target or back to orbit. */
const DAISY_ROTATION_SMOOTHING = 18.0;

type DaisyLaunchPhase = 'idle' | 'windup' | 'chasing';

interface DaisyLaunchState {
  phase: DaisyLaunchPhase;
  windupElapsed: number;
  windupStartOffsetX: number;
  windupStartOffsetY: number;
  dirX: number;
  dirY: number;
}

function normalizeAngleRad(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) {
    a += Math.PI * 2;
  }
  return a - Math.PI;
}

function isDaisyPetal(petal: Petal): boolean {
  const id = petal.definition.id.toLowerCase();
  const name = petal.definition.name.trim().toLowerCase();
  return id === DAISY_PETAL_ID || name === 'daisy';
}

export interface PetalSlotCooldownState {
  readonly slotIndex: number;
  readonly alive: boolean;
  readonly cooldownRemaining: number;
  readonly cooldownTotal: number;
}

export interface ReviveAnimationState {
  readonly targetX: number;
  readonly targetY: number;
  readonly targetRadius: number;
  /** Revive completion progress in [0..1] over the revive duration. */
  readonly progress: number;
}

export interface RevivePetalPose {
  readonly worldX: number;
  readonly worldY: number;
  readonly facingAngle: number;
}

/**
 * Computes the deterministic world pose of petal `index` out of `count` during a party revive:
 * petals orbit rapidly around the downed player, then one by one pull back briefly and stab
 * inward into the downed player, remaining fixed until the revive completes.
 */
export function computeRevivePetalPose(
  index: number,
  count: number,
  anim: ReviveAnimationState,
): RevivePetalPose {
  const safeCount = Math.max(1, count);
  const progress = Math.max(0, Math.min(1, anim.progress));
  const angleStep = (Math.PI * 2) / safeCount;
  const stabWindowStart = 0.12;
  const stabWindowSpan = 0.78;
  const stabStart = stabWindowStart + (index / safeCount) * stabWindowSpan;
  const stabDuration = Math.min(0.11, 0.72 / safeCount);

  // Pick spin speed so that over stabWindowSpan, the ring completes an exact multiple of
  // `safeCount` full turns: each petal's stab angle is continuous with the spin AND evenly spaced!
  const turnsPerStep = Math.max(1, Math.round(7 / safeCount));
  const totalSpinRad = (turnsPerStep * safeCount * Math.PI * 2) / stabWindowSpan;

  const orbitR = anim.targetRadius + 1.05;
  const windupR = orbitR + 0.3;
  const stabbedR = anim.targetRadius + 0.08;

  if (progress < stabStart) {
    const angle = progress * totalSpinRad + index * angleStep;
    return {
      worldX: anim.targetX + Math.cos(angle) * orbitR,
      worldY: anim.targetY + Math.sin(angle) * orbitR,
      facingAngle: angle + Math.PI,
    };
  }

  const fixedAngle = stabStart * totalSpinRad + index * angleStep;
  const localT = stabDuration > 0
    ? Math.max(0, Math.min(1, (progress - stabStart) / stabDuration))
    : 1;

  let r: number;
  if (localT < 0.28) {
    const u = localT / 0.28;
    r = orbitR + (windupR - orbitR) * Math.sin(u * Math.PI * 0.5);
  } else {
    const u = (localT - 0.28) / 0.72;
    const inv = 1 - u;
    const eased = 1 - inv * inv * inv;
    r = windupR + (stabbedR - windupR) * eased;
  }

  return {
    worldX: anim.targetX + Math.cos(fixedAngle) * r,
    worldY: anim.targetY + Math.sin(fixedAngle) * r,
    facingAngle: fixedAngle + Math.PI,
  };
}

export class PetalSystem {
  public readonly view: Container;

  private readonly inventory: InventoryManager | null;
  private readonly slots: (Petal | null)[];
  private readonly daisyFacingAngles = new WeakMap<Petal, number>();
  private readonly daisyLaunchStates = new WeakMap<Petal, DaisyLaunchState>();
  private readonly unsubscribeInventory: (() => void) | null;
  private orbitAngle = 0;
  private remoteInstanceSeq = 1;
  private hostCooldownOverrides: PetalSlotCooldownState[] | null = null;
  private readonly clientSlotSpawnProgress = new Map<number, number>();
  private readonly clientSlotCooldownRem = new Map<number, number>();
  private lastHostPetalSnapshotId = -1;

  constructor(
    inventory: InventoryManager | null,
    slotCount: number = GAME_CONFIG.petals.slotCount,
  ) {
    this.inventory = inventory;
    this.view = new Container();
    const resolvedSlotCount = inventory ? inventory.getSlotCount() : slotCount;
    this.slots = new Array<Petal | null>(resolvedSlotCount).fill(null);

    if (inventory) {
      this.syncSlotsFromInventory();
      this.unsubscribeInventory = inventory.subscribe(() => {
        this.syncSlotsFromInventory();
      });
    } else {
      this.unsubscribeInventory = null;
    }
  }

  public getOrbitAngle(): number {
    return this.orbitAngle;
  }

  /**
   * Synchronizes equipped petals from an external loadout list (used for remote players on the Host).
   */
  public setEquippedSpecs(specs: readonly (EquippedPetalSpec | null)[]): void {
    for (let i = 0; i < this.slots.length; i++) {
      const desired = specs[i] ?? null;
      const current = this.slots[i];

      if (
        current &&
        desired &&
        current.item.petalId === desired.petalId &&
        current.item.rarity === desired.rarity
      ) {
        continue;
      }

      if (current) {
        this.view.removeChild(current.view);
        current.destroy();
        this.slots[i] = null;
      }

      if (desired) {
        const syntheticItem: InventoryItem = {
          instanceId: `remote_${this.remoteInstanceSeq++}`,
          petalId: desired.petalId,
          rarity: desired.rarity,
        };
        const nextPetal = new Petal(syntheticItem);
        this.slots[i] = nextPetal;
        this.view.addChild(nextPetal.view);
      }
    }
  }

  /** Exports current slot petal state for Host -> Client network snapshots. */
  public getPetalNetStates(): NetPetalState[] {
    const out: NetPetalState[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const petal = this.slots[i];
      if (!petal) {
        continue;
      }
      out.push({
        slotIndex: i,
        petalId: petal.item.petalId,
        rarity: petal.item.rarity,
        alive: petal.isAlive(),
        cooldownRemaining: petal.getCooldownRemaining(),
        cooldownTotal: petal.getCooldownTotal(),
        spawnProgress: petal.getSpawnProgress(),
        worldX: petal.worldPosition.x,
        worldY: petal.worldPosition.y,
        facingAngle: petal.getOrbitAngle(),
      });
    }
    return out;
  }

  /**
   * Client-mode rendering helper: smoothly advances local petal orbit & regrowth at native
   * 60-144 FPS around the predicted local player while keeping alive/cooldown state and
   * Daisy launch offsets synchronized with the authoritative Host snapshot.
   */
  public syncFromHostPetals(
    hostPetals: readonly NetPetalState[],
    hostOrbitAngle: number,
    localPlayerX: number,
    localPlayerY: number,
    hostPlayerX: number,
    hostPlayerY: number,
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
    deltaTime: number,
    snapshotTick = 0,
    reviveAnim: ReviveAnimationState | null = null,
  ): void {
    const dt = Math.max(deltaTime, 0);
    const { orbitRadius, rotationSpeedRadPerSec, respawnPopDuration } = GAME_CONFIG.petals;
    const isFreshSnapshot = snapshotTick !== this.lastHostPetalSnapshotId;
    if (isFreshSnapshot) {
      this.lastHostPetalSnapshotId = snapshotTick;
    }

    // Smoothly advance orbit angle locally at native FPS, reconciling gently toward host orbit
    this.orbitAngle =
      (this.orbitAngle + rotationSpeedRadPerSec * dt) % (Math.PI * 2);
    const orbitDiff = normalizeAngleRad(hostOrbitAngle - this.orbitAngle);
    if (Math.abs(orbitDiff) > 0.6) {
      this.orbitAngle = hostOrbitAngle;
    } else {
      const orbitBlend = 1 - Math.exp(-10 * dt);
      this.orbitAngle =
        (this.orbitAngle + orbitDiff * orbitBlend + Math.PI * 2) %
        (Math.PI * 2);
    }

    const bySlot = new Map<number, NetPetalState>();
    for (let i = 0; i < hostPetals.length; i++) {
      bySlot.set(hostPetals[i].slotIndex, hostPetals[i]);
    }

    // Count equipped slots in same order as Host for smooth angle spacing
    const equippedSlots: { slotIdx: number; petal: Petal; net: NetPetalState }[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const petal = this.slots[i];
      const net = bySlot.get(i);
      if (petal && net) {
        equippedSlots.push({ slotIdx: i, petal, net });
      }
    }

    const count = equippedSlots.length;
    const angleStep = count > 0 ? (Math.PI * 2) / count : 0;
    const smooth = 1 - Math.exp(-22 * dt);
    const invSpawnDur = respawnPopDuration > 0 ? 1 / respawnPopDuration : 10;
    const cooldownStates: PetalSlotCooldownState[] = new Array(this.slots.length);

    for (let i = 0; i < this.slots.length; i++) {
      const petal = this.slots[i];
      const net = bySlot.get(i);
      if (!petal || !net) {
        if (petal) {
          petal.view.visible = false;
        }
        this.clientSlotSpawnProgress.delete(i);
        this.clientSlotCooldownRem.delete(i);
        cooldownStates[i] = {
          slotIndex: i,
          alive: true,
          cooldownRemaining: 0,
          cooldownTotal: 0,
        };
      }
    }

    for (let eqIdx = 0; eqIdx < count; eqIdx++) {
      const { slotIdx, petal, net } = equippedSlots[eqIdx];
      const slotAngle = this.orbitAngle + eqIdx * angleStep;
      const petalOrbitRadius = Number.isFinite(petal.definition.offset)
        ? petal.definition.offset
        : orbitRadius;

      // Smoothly extrapolate spawnProgress & cooldownRemaining at 60-144 FPS between snapshots!
      let progress = this.clientSlotSpawnProgress.get(slotIdx);
      let cdRem = this.clientSlotCooldownRem.get(slotIdx);
      if (isFreshSnapshot || progress === undefined || cdRem === undefined) {
        progress = Math.max(0, Math.min(1, net.spawnProgress));
        cdRem = Math.max(0, net.cooldownRemaining);
      } else {
        if (net.alive && progress < 1) {
          progress = Math.min(1, progress + dt * invSpawnDur);
        }
        if (!net.alive && cdRem > 0) {
          cdRem = Math.max(0, cdRem - dt);
        }
      }
      this.clientSlotSpawnProgress.set(slotIdx, progress);
      this.clientSlotCooldownRem.set(slotIdx, cdRem);

      const orbitWorldX =
        localPlayerX + Math.cos(slotAngle) * petalOrbitRadius * progress;
      const orbitWorldY =
        localPlayerY + Math.sin(slotAngle) * petalOrbitRadius * progress;

      // Check if host petal has an active launch/homing offset (e.g. Daisy chasing an enemy)
      const hostSlotAngle = hostOrbitAngle + eqIdx * angleStep;
      const hostOrbitX =
        hostPlayerX + Math.cos(hostSlotAngle) * petalOrbitRadius * net.spawnProgress;
      const hostOrbitY =
        hostPlayerY + Math.sin(hostSlotAngle) * petalOrbitRadius * net.spawnProgress;
      const extraOffsetX = net.worldX - hostOrbitX;
      const extraOffsetY = net.worldY - hostOrbitY;
      const isLaunched =
        extraOffsetX * extraOffsetX + extraOffsetY * extraOffsetY > 0.04;

      let renderWorldX = orbitWorldX;
      let renderWorldY = orbitWorldY;
      let renderAngle = slotAngle;
      let renderProgress = progress;

      if (reviveAnim) {
        const pose = computeRevivePetalPose(eqIdx, count, reviveAnim);
        renderWorldX = pose.worldX;
        renderWorldY = pose.worldY;
        renderAngle = pose.facingAngle;
        renderProgress = 1;
      } else if (isLaunched) {
        const targetX = net.worldX;
        const targetY = net.worldY;
        const curX = petal.worldPosition.x;
        const curY = petal.worldPosition.y;
        const distSq = (targetX - curX) ** 2 + (targetY - curY) ** 2;
        if (distSq > 16 || (curX === 0 && curY === 0)) {
          renderWorldX = targetX;
          renderWorldY = targetY;
        } else {
          renderWorldX = curX + (targetX - curX) * smooth;
          renderWorldY = curY + (targetY - curY) * smooth;
        }
        const prevAngle = petal.getOrbitAngle();
        renderAngle =
          prevAngle + normalizeAngleRad(net.facingAngle - prevAngle) * smooth;
      }

      petal.setWorldPosition(renderWorldX, renderWorldY);
      petal.syncVisuals(
        cameraX,
        cameraY,
        centerX,
        centerY,
        pixelsPerWorldUnit,
        renderAngle,
      );
      const scale = (pixelsPerWorldUnit / 100) * renderProgress;
      petal.view.scale.set(scale);
      petal.view.visible = Boolean(reviveAnim) || net.alive || progress > 0.001;

      cooldownStates[slotIdx] = {
        slotIndex: slotIdx,
        alive: net.alive,
        cooldownRemaining: cdRem,
        cooldownTotal: net.cooldownTotal,
      };
    }

    this.hostCooldownOverrides = cooldownStates;
  }

  public clearHostCooldownOverrides(): void {
    this.hostCooldownOverrides = null;
    this.clientSlotSpawnProgress.clear();
    this.clientSlotCooldownRem.clear();
    this.lastHostPetalSnapshotId = -1;
  }

  public update(
    player: Player,
    enemies: readonly Enemy[],
    deltaTime: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
    cameraX: number = player.position.x,
    cameraY: number = player.position.y,
    reviveAnim: ReviveAnimationState | null = null,
  ): void {
    this.hostCooldownOverrides = null;
    const { orbitRadius, rotationSpeedRadPerSec } = GAME_CONFIG.petals;

    this.orbitAngle = (this.orbitAngle + rotationSpeedRadPerSec * deltaTime) % (Math.PI * 2);

    const equippedPetals: Petal[] = [];
    for (const petal of this.slots) {
      if (petal) {
        equippedPetals.push(petal);
      }
    }

    const count = equippedPetals.length;
    if (count === 0) {
      return;
    }

    if (reviveAnim) {
      for (let i = 0; i < count; i++) {
        const petal = equippedPetals[i];
        petal.update(deltaTime);
        const pose = computeRevivePetalPose(i, count, reviveAnim);
        petal.setWorldPosition(pose.worldX, pose.worldY);
        petal.syncVisuals(
          cameraX,
          cameraY,
          centerX,
          centerY,
          pixelsPerWorldUnit,
          pose.facingAngle,
        );
        petal.view.scale.set(pixelsPerWorldUnit / 100);
        petal.view.visible = true;
      }
      return;
    }

    const angleStep = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const petal = equippedPetals[i];
      petal.update(deltaTime);

      const angle = this.orbitAngle + i * angleStep;
      const spawnProgress = petal.getSpawnProgress();
      const petalOrbitRadius = Number.isFinite(petal.definition.offset)
        ? petal.definition.offset
        : orbitRadius;
      const currentRadius = petalOrbitRadius * spawnProgress;
      const orbitX = player.position.x + Math.cos(angle) * currentRadius;
      const orbitY = player.position.y + Math.sin(angle) * currentRadius;

      let worldX = orbitX;
      let worldY = orbitY;
      let facingAngle = angle;

      if (isDaisyPetal(petal)) {
        if (petal.isAlive()) {
          const targeting = this.updateDaisyTargeting(
            petal,
            player.position.x,
            player.position.y,
            orbitX,
            orbitY,
            angle,
            spawnProgress,
            enemies,
            deltaTime,
          );
          worldX += targeting.offsetX;
          worldY += targeting.offsetY;

          const desiredAngle = targeting.targetAngle ?? angle;
          const prevAngle = this.daisyFacingAngles.get(petal);
          if (prevAngle === undefined) {
            facingAngle = desiredAngle;
          } else {
            const diff = normalizeAngleRad(desiredAngle - prevAngle);
            if (Math.abs(diff) < 1e-4) {
              facingAngle = desiredAngle;
            } else {
              const turnAlpha =
                1 - Math.exp(-DAISY_ROTATION_SMOOTHING * Math.max(deltaTime, 0));
              facingAngle = prevAngle + diff * turnAlpha;
            }
          }
          this.daisyFacingAngles.set(petal, facingAngle);
        } else {
          this.daisyFacingAngles.delete(petal);
          this.daisyLaunchStates.delete(petal);
        }
      }

      petal.setWorldPosition(worldX, worldY);
      petal.syncVisuals(
        cameraX,
        cameraY,
        centerX,
        centerY,
        pixelsPerWorldUnit,
        facingAngle,
      );
    }
  }

  /**
   * Displays all equipped petals slightly farther away from the player as if dropped
   * on the death screen, without consuming or removing anything from inventory.
   */
  public syncDefeatedPose(
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const equippedPetals: Petal[] = [];
    for (const petal of this.slots) {
      if (petal) {
        equippedPetals.push(petal);
      }
    }

    const count = equippedPetals.length;
    if (count === 0) {
      return;
    }

    const defaultOrbit = GAME_CONFIG.petals.orbitRadius;
    const angleStep = (Math.PI * 2) / count;

    for (let i = 0; i < count; i++) {
      const petal = equippedPetals[i];
      const baseAngle = this.orbitAngle + i * angleStep;
      // Slight deterministic angular scatter so petals look naturally dropped around the player
      const angleJitter = (((i * 37) % 11) - 5) * 0.045;
      const droppedAngle = baseAngle + angleJitter;
      const baseRadius = Number.isFinite(petal.definition.offset)
        ? petal.definition.offset
        : defaultOrbit;
      const droppedRadius = baseRadius + 0.95 + ((i % 3) * 0.14);

      const screenX =
        centerX + Math.cos(droppedAngle) * droppedRadius * pixelsPerWorldUnit;
      const screenY =
        centerY + Math.sin(droppedAngle) * droppedRadius * pixelsPerWorldUnit;
      const restingAngle = droppedAngle + (((i % 2 === 0 ? 1 : -1) * 0.35));

      petal.syncDefeatedVisual(
        screenX,
        screenY,
        pixelsPerWorldUnit,
        restingAngle,
      );
    }
  }

  /** Resets transient petal chase offsets and angles (e.g. on player respawn). */
  public resetTransientStates(): void {
    for (const petal of this.slots) {
      if (petal) {
        petal.setTargetOffset(0, 0);
        this.daisyFacingAngles.delete(petal);
        this.daisyLaunchStates.delete(petal);
      }
    }
  }

  /** Returns all currently active (alive) orbiting petals for collision checks. */
  public getActivePetals(): Petal[] {
    const active: Petal[] = [];
    for (const petal of this.slots) {
      if (petal && petal.isAlive()) {
        active.push(petal);
      }
    }
    return active;
  }

  /** Returns cooldown state for every petal bar slot for HUD rendering. */
  public getSlotCooldownStates(): PetalSlotCooldownState[] {
    if (this.hostCooldownOverrides) {
      return this.hostCooldownOverrides;
    }
    return this.slots.map((petal, slotIndex) => {
      if (!petal) {
        return {
          slotIndex,
          alive: true,
          cooldownRemaining: 0,
          cooldownTotal: 0,
        };
      }
      return {
        slotIndex,
        alive: petal.isAlive(),
        cooldownRemaining: petal.getCooldownRemaining(),
        cooldownTotal: petal.getCooldownTotal(),
      };
    });
  }

  public destroy(): void {
    this.unsubscribeInventory?.();
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i]?.destroy();
      this.slots[i] = null;
    }
    this.view.destroy({ children: true });
  }

  /** Rebuilds orbiting petal meshes/stats from live PETAL_DEFINITIONS (used when Creative Mode edits petals). */
  public refreshVisuals(): void {
    const previousSpecs: (EquippedPetalSpec | null)[] = this.slots.map((p) =>
      p ? { petalId: p.item.petalId, rarity: p.item.rarity } : null,
    );
    for (let i = 0; i < this.slots.length; i++) {
      const existing = this.slots[i];
      if (!existing) {
        continue;
      }
      this.view.removeChild(existing.view);
      existing.destroy();
      this.slots[i] = null;
    }
    if (this.inventory) {
      this.syncSlotsFromInventory();
    } else {
      this.setEquippedSpecs(previousSpecs);
    }
  }

  private updateDaisyTargeting(
    petal: Petal,
    playerX: number,
    playerY: number,
    orbitX: number,
    orbitY: number,
    orbitAngle: number,
    spawnProgress: number,
    enemies: readonly Enemy[],
    deltaTime: number,
  ): { offsetX: number; offsetY: number; targetAngle: number | null } {
    const special = petal.definition.special;
    const detectionRadius = special?.detectionRange ?? DAISY_DEFAULT_DETECTION_RADIUS;
    const maxRange = special?.maxRange ?? DAISY_DEFAULT_MAX_RANGE;
    const chaseSpeed = special?.chaseSpeed ?? DAISY_DEFAULT_CHASE_SPEED;
    const launchTime = Math.max(0, special?.launchTime ?? DAISY_DEFAULT_LAUNCH_TIME);
    const launchSize = Math.max(0, special?.launchSize ?? DAISY_DEFAULT_LAUNCH_SIZE);

    const prevOffset = petal.getTargetOffset();
    const currentX = orbitX + prevOffset.x;
    const currentY = orbitY + prevOffset.y;

    const detectionRadiusSq = detectionRadius * detectionRadius;
    let closestEnemy: Enemy | null = null;
    let closestDistSq = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy.isAlive()) {
        continue;
      }

      // Only follow enemies within Daisy's detection range around the player
      const playerDx = enemy.position.x - playerX;
      const playerDy = enemy.position.y - playerY;
      if (playerDx * playerDx + playerDy * playerDy > detectionRadiusSq) {
        continue;
      }

      // Target the closest eligible enemy to this Daisy
      const pdx = enemy.position.x - currentX;
      const pdy = enemy.position.y - currentY;
      const distSq = pdx * pdx + pdy * pdy;
      if (distSq < closestDistSq) {
        closestDistSq = distSq;
        closestEnemy = enemy;
      }
    }

    let state = this.daisyLaunchStates.get(petal);
    if (!state) {
      state = {
        phase: 'idle',
        windupElapsed: 0,
        windupStartOffsetX: 0,
        windupStartOffsetY: 0,
        dirX: Math.cos(orbitAngle),
        dirY: Math.sin(orbitAngle),
      };
      this.daisyLaunchStates.set(petal, state);
    }

    const dt = Math.max(deltaTime, 0);
    let nextOffsetX: number;
    let nextOffsetY: number;
    let targetAngle: number | null = null;

    if (closestEnemy) {
      // Transition from idle into wind-up (or directly to chasing if launchTime/launchSize is 0)
      if (state.phase === 'idle') {
        const dx = closestEnemy.position.x - currentX;
        const dy = closestEnemy.position.y - currentY;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-4) {
          state.dirX = dx / dist;
          state.dirY = dy / dist;
        } else {
          state.dirX = Math.cos(orbitAngle);
          state.dirY = Math.sin(orbitAngle);
        }

        if (launchTime > 0 && launchSize > 0) {
          state.phase = 'windup';
          state.windupElapsed = 0;
          state.windupStartOffsetX = prevOffset.x;
          state.windupStartOffsetY = prevOffset.y;
        } else {
          state.phase = 'chasing';
        }
      }

      if (state.phase === 'windup') {
        // Keep aiming at the target while pulling back from the wind-up origin
        const anchorX = orbitX + state.windupStartOffsetX;
        const anchorY = orbitY + state.windupStartOffsetY;
        const aimDx = closestEnemy.position.x - anchorX;
        const aimDy = closestEnemy.position.y - anchorY;
        const aimDist = Math.hypot(aimDx, aimDy);
        if (aimDist > 1e-4) {
          state.dirX = aimDx / aimDist;
          state.dirY = aimDy / aimDist;
        }

        state.windupElapsed += dt;
        const t = launchTime > 0 ? Math.min(1, state.windupElapsed / launchTime) : 1;
        const inv = 1 - t;
        const eased = 1 - inv * inv * inv;
        const retreat = launchSize * eased;

        nextOffsetX = state.windupStartOffsetX - state.dirX * retreat;
        nextOffsetY = state.windupStartOffsetY - state.dirY * retreat;
        targetAngle = Math.atan2(state.dirY, state.dirX);

        if (state.windupElapsed >= launchTime) {
          state.phase = 'chasing';
        }
      } else {
        // Chasing phase: launch/home toward the targeted enemy
        const dx = closestEnemy.position.x - currentX;
        const dy = closestEnemy.position.y - currentY;
        const dist = Math.hypot(dx, dy);
        const speed = chaseSpeed * (0.35 + 0.65 * spawnProgress);
        const step = Math.min(dist, speed * dt);

        let nextWorldX = currentX;
        let nextWorldY = currentY;
        if (dist > 1e-4) {
          nextWorldX += (dx / dist) * step;
          nextWorldY += (dy / dist) * step;
          targetAngle = Math.atan2(dy, dx);
        }

        // Keep Daisy tethered within max range of the player
        const fromPlayerX = nextWorldX - playerX;
        const fromPlayerY = nextWorldY - playerY;
        const distFromPlayer = Math.hypot(fromPlayerX, fromPlayerY);
        if (distFromPlayer > maxRange && maxRange > 0) {
          const clampScale = maxRange / distFromPlayer;
          nextWorldX = playerX + fromPlayerX * clampScale;
          nextWorldY = playerY + fromPlayerY * clampScale;
        }

        nextOffsetX = nextWorldX - orbitX;
        nextOffsetY = nextWorldY - orbitY;
      }
    } else {
      state.phase = 'idle';
      state.windupElapsed = 0;

      const alpha = 1 - Math.exp(-DAISY_RETURN_SMOOTHING * dt);
      nextOffsetX = prevOffset.x * (1 - alpha);
      nextOffsetY = prevOffset.y * (1 - alpha);

      if (nextOffsetX * nextOffsetX + nextOffsetY * nextOffsetY < 1e-6) {
        nextOffsetX = 0;
        nextOffsetY = 0;
      }
    }

    petal.setTargetOffset(nextOffsetX, nextOffsetY);
    return { offsetX: nextOffsetX, offsetY: nextOffsetY, targetAngle };
  }

  private syncSlotsFromInventory(): void {
    if (!this.inventory) {
      return;
    }
    const equipped = this.inventory.getEquippedSlots();

    for (let i = 0; i < this.slots.length; i++) {
      const desiredItem = equipped[i] ?? null;
      const currentPetal = this.slots[i];

      if (currentPetal && desiredItem && currentPetal.item.instanceId === desiredItem.instanceId) {
        continue;
      }

      if (currentPetal) {
        this.view.removeChild(currentPetal.view);
        currentPetal.destroy();
        this.slots[i] = null;
      }

      if (desiredItem) {
        const nextPetal = new Petal(desiredItem);
        this.slots[i] = nextPetal;
        this.view.addChild(nextPetal.view);
      }
    }
  }
}

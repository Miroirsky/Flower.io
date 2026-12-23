import { Container } from 'pixi.js';
import { Petal } from '../entities/Petal';
import { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import type { InventoryItem } from '../systems/InventoryManager';
import {
  computeRevivePetalPose,
  type ReviveAnimationState,
} from '../systems/PetalSystem';
import type { BinaryPeerPose } from './binaryCodec';
import { TimedEntityInterpolator } from './InterpolationBuffer';
import type { NetPetalState, NetPlayerState } from './protocol';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;
const DIRECT_MESH_FRESH_MS = 220;
const DIRECT_MESH_INTERP_DELAY_MS = 24;

function normalizeAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) {
    d += Math.PI * 2;
  }
  return d - Math.PI;
}

/**
 * Client-side visual representation of a remote player with:
 * - Adaptive Hermite snapshot interpolation timeline (Host path)
 * - Direct 1-hop WebRTC Mesh fast pose stream (cuts player-to-player latency in half!)
 * - Spatial interest culling support (`isDetailed === false` for distant minimap-only peers)
 * - Smooth 60-144 FPS petal orbit & regrowth extrapolation
 */
export class RemotePlayerVisual {
  public readonly player: Player;
  public readonly petalContainer: Container;

  private readonly petalsBySlot = new Map<number, Petal>();
  private readonly petalAnglesBySlot = new Map<number, number>();
  private readonly petalSpawnProgBySlot = new Map<number, number>();
  private readonly hostTimeline = new TimedEntityInterpolator();
  private readonly meshTimeline = new TimedEntityInterpolator();

  private hostTargetX: number;
  private hostTargetY: number;
  private targetLookX = 0;
  private targetLookY = 0;
  private lastMeshPoseLocalMs = 0;
  private lastMeshSeq = 0;
  private latestPetals: readonly NetPetalState[] = [];
  private isDetailed = true;
  private isPartyMember = false;
  private localOrbitAngle = 0;
  private localRespawnRemaining = 0;
  private localReviveProgress = 0;
  private isBeingRevived = false;
  private instanceSeq = 1;

  constructor(initial: NetPlayerState, serverTimeMs = performance.now()) {
    this.player = new Player(initial.x, initial.y);
    this.player.setDisplayName(initial.name);
    this.petalContainer = new Container();
    this.hostTargetX = initial.x;
    this.hostTargetY = initial.y;
    this.targetLookX = initial.lookX;
    this.targetLookY = initial.lookY;
    this.localOrbitAngle = initial.orbitAngle;
    this.hostTimeline.reset(
      serverTimeMs,
      initial.x,
      initial.y,
      initial.vx,
      initial.vy,
      initial.orbitAngle,
    );
    this.applySnapshot(initial, false, false, serverTimeMs);
  }

  /**
   * Feeds a direct 1-hop WebRTC Mesh pose packet straight from the remote player.
   * Bypasses the Host tick hop for ultra-low-latency fluid motion while Host remains authoritative.
   */
  public applyDirectPeerPose(pose: BinaryPeerPose, localNowMs: number): void {
    if (pose.seq <= this.lastMeshSeq && this.lastMeshSeq - pose.seq < 1000) {
      return;
    }
    this.lastMeshSeq = pose.seq;
    this.lastMeshPoseLocalMs = localNowMs;
    this.targetLookX = pose.lookX;
    this.targetLookY = pose.lookY;
    this.meshTimeline.push(
      localNowMs,
      pose.x,
      pose.y,
      pose.vx,
      pose.vy,
      pose.orbitAngle,
    );
  }

  public applySnapshot(
    state: NetPlayerState,
    isPartyMember: boolean,
    isPartyLeader: boolean,
    serverTimeMs: number,
  ): void {
    this.hostTargetX = state.x;
    this.hostTargetY = state.y;
    this.isDetailed = state.isDetailed !== false;

    this.hostTimeline.push(
      serverTimeMs,
      state.x,
      state.y,
      state.vx,
      state.vy,
      state.orbitAngle,
    );

    const meshFresh =
      performance.now() - this.lastMeshPoseLocalMs <= DIRECT_MESH_FRESH_MS;
    if (!meshFresh && this.isDetailed) {
      this.targetLookX = state.lookX;
      this.targetLookY = state.lookY;
    }

    this.player.setDisplayName(state.name);
    this.isPartyMember = isPartyMember;
    this.player.setPartyHighlight(isPartyMember, isPartyLeader);
    this.player.applyAuthoritativeHealth(state.hp, state.alive, state.hitFlash);
    this.player.setDefeatedVisual(state.defeatedVisual || !state.alive);
    if (!state.alive) {
      this.localRespawnRemaining = state.respawnRemaining ?? 0;
      this.localReviveProgress = state.reviveProgress ?? 0;
      this.isBeingRevived = Boolean(state.reviverId);
    } else {
      this.localRespawnRemaining = 0;
      this.localReviveProgress = 0;
      this.isBeingRevived = false;
    }

    if (!this.isDetailed) {
      this.latestPetals = [];
      return;
    }

    this.latestPetals = state.petals;

    // Reconcile petal sprite instances only when equipped loadout changes
    const seenSlots = new Set<number>();
    for (let i = 0; i < state.petals.length; i++) {
      const pState = state.petals[i];
      seenSlots.add(pState.slotIndex);
      const existing = this.petalsBySlot.get(pState.slotIndex);
      if (
        existing &&
        existing.item.petalId === pState.petalId &&
        existing.item.rarity === pState.rarity
      ) {
        this.petalSpawnProgBySlot.set(pState.slotIndex, pState.spawnProgress);
        continue;
      }
      if (existing) {
        this.petalContainer.removeChild(existing.view);
        existing.destroy();
      }
      const syntheticItem: InventoryItem = {
        instanceId: `vis_${this.instanceSeq++}`,
        petalId: pState.petalId,
        rarity: pState.rarity,
      };
      const nextPetal = new Petal(syntheticItem, true);
      this.petalsBySlot.set(pState.slotIndex, nextPetal);
      this.petalAnglesBySlot.set(pState.slotIndex, pState.facingAngle);
      this.petalSpawnProgBySlot.set(pState.slotIndex, pState.spawnProgress);
      this.petalContainer.addChild(nextPetal.view);
    }

    for (const [slotIdx, petal] of this.petalsBySlot) {
      if (!seenSlots.has(slotIdx)) {
        this.petalContainer.removeChild(petal.view);
        petal.destroy();
        this.petalsBySlot.delete(slotIdx);
        this.petalAnglesBySlot.delete(slotIdx);
        this.petalSpawnProgBySlot.delete(slotIdx);
      }
    }
  }

  public updateAndRender(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
    deltaTime: number,
    renderServerTimeMs: number,
    localNowMs: number,
    reviveAnim: ReviveAnimationState | null = null,
  ): void {
    const dt = Math.max(deltaTime, 0);
    const smooth = 1 - Math.exp(-20 * dt);

    const meshFresh =
      this.lastMeshPoseLocalMs > 0 &&
      localNowMs - this.lastMeshPoseLocalMs <= DIRECT_MESH_FRESH_MS;

    const hostSample = this.hostTimeline.sample(renderServerTimeMs);
    const meshSample = meshFresh
      ? this.meshTimeline.sample(localNowMs - DIRECT_MESH_INTERP_DELAY_MS)
      : null;

    let desiredX = this.hostTargetX;
    let desiredY = this.hostTargetY;

    if (meshSample && hostSample) {
      // Guard against mesh/host divergence (e.g. knockback/death): trust Host if diverged > 2.5 units
      const divergeSq =
        (meshSample.x - hostSample.x) ** 2 + (meshSample.y - hostSample.y) ** 2;
      if (divergeSq <= 6.25 && this.player.isAlive()) {
        desiredX = meshSample.x;
        desiredY = meshSample.y;
      } else {
        desiredX = hostSample.x;
        desiredY = hostSample.y;
      }
    } else if (hostSample) {
      desiredX = hostSample.x;
      desiredY = hostSample.y;
    }

    const distSq =
      (desiredX - this.player.position.x) ** 2 +
      (desiredY - this.player.position.y) ** 2;
    if (distSq > 25) {
      this.player.position.x = desiredX;
      this.player.position.y = desiredY;
    } else {
      const posAlpha = 1 - Math.exp(-28 * dt);
      this.player.position.x += (desiredX - this.player.position.x) * posAlpha;
      this.player.position.y += (desiredY - this.player.position.y) * posAlpha;
    }

    const curLook = this.player.getLookOffset();
    this.player.setLookOffset(
      curLook.x + (this.targetLookX - curLook.x) * smooth,
      curLook.y + (this.targetLookY - curLook.y) * smooth,
    );

    const screenX =
      centerX + (this.player.position.x - cameraX) * pixelsPerWorldUnit;
    const screenY =
      centerY + (this.player.position.y - cameraY) * pixelsPerWorldUnit;

    this.player.syncVisuals(screenX, screenY, pixelsPerWorldUnit);

    if (!this.player.isAlive() && this.isPartyMember) {
      if (this.isBeingRevived) {
        const revDur = Math.max(0.1, GAME_CONFIG.player.reviveDuration);
        this.localReviveProgress = Math.min(1, this.localReviveProgress + dt / revDur);
      } else if (this.localRespawnRemaining > 0) {
        this.localRespawnRemaining = Math.max(0, this.localRespawnRemaining - dt);
      }
      this.player.setDownedReviveVisual(
        true,
        this.localReviveProgress,
        this.localRespawnRemaining,
        this.isBeingRevived,
      );
    } else {
      this.player.setDownedReviveVisual(false, 0, 0, false);
    }

    const showPetals =
      this.isDetailed &&
      !this.player.isDefeatedVisual() &&
      this.player.isAlive();
    this.petalContainer.visible = showPetals;

    if (showPetals) {
      if (reviveAnim && this.latestPetals.length > 0) {
        const count = this.latestPetals.length;
        for (let i = 0; i < count; i++) {
          const net = this.latestPetals[i];
          const petal = this.petalsBySlot.get(net.slotIndex);
          if (!petal) {
            continue;
          }
          const pose = computeRevivePetalPose(i, count, reviveAnim);
          petal.setWorldPosition(pose.worldX, pose.worldY);
          this.petalAnglesBySlot.set(net.slotIndex, pose.facingAngle);
          petal.syncVisuals(
            cameraX,
            cameraY,
            centerX,
            centerY,
            pixelsPerWorldUnit,
            pose.facingAngle,
          );
          petal.view.scale.set(pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT);
          petal.view.visible = true;
        }
        return;
      }
      this.localOrbitAngle =
        (this.localOrbitAngle + GAME_CONFIG.petals.rotationSpeedRadPerSec * dt) %
        (Math.PI * 2);

      const playerShiftX = this.player.position.x - this.hostTargetX;
      const playerShiftY = this.player.position.y - this.hostTargetY;
      const spawnDuration = Math.max(0.05, GAME_CONFIG.petals.respawnPopDuration);

      for (let i = 0; i < this.latestPetals.length; i++) {
        const net = this.latestPetals[i];
        const petal = this.petalsBySlot.get(net.slotIndex);
        if (!petal) {
          continue;
        }

        // Smoothly advance regrowth progress between Host snapshots
        let prog = this.petalSpawnProgBySlot.get(net.slotIndex) ?? net.spawnProgress;
        if (net.alive && prog < 1) {
          prog = Math.min(1, prog + dt / spawnDuration);
          this.petalSpawnProgBySlot.set(net.slotIndex, prog);
        }

        const desiredPetalX = net.worldX + playerShiftX;
        const desiredPetalY = net.worldY + playerShiftY;
        const curX = petal.worldPosition.x;
        const curY = petal.worldPosition.y;
        const pDistSq = (desiredPetalX - curX) ** 2 + (desiredPetalY - curY) ** 2;
        if (pDistSq > 16 || (curX === 0 && curY === 0)) {
          petal.setWorldPosition(desiredPetalX, desiredPetalY);
        } else {
          petal.setWorldPosition(
            curX + (desiredPetalX - curX) * smooth,
            curY + (desiredPetalY - curY) * smooth,
          );
        }

        const prevAngle =
          this.petalAnglesBySlot.get(net.slotIndex) ?? net.facingAngle;
        const nextAngle =
          prevAngle + normalizeAngleDelta(net.facingAngle - prevAngle) * smooth;
        this.petalAnglesBySlot.set(net.slotIndex, nextAngle);

        petal.syncVisuals(
          cameraX,
          cameraY,
          centerX,
          centerY,
          pixelsPerWorldUnit,
          nextAngle,
        );
        const scale =
          (pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT) *
          Math.max(0, Math.min(1, prog));
        petal.view.scale.set(scale);
        petal.view.visible = net.alive || prog > 0.001;
      }
    }
  }

  public refreshPetalVisuals(): void {
    for (const [slotIdx, oldPetal] of this.petalsBySlot) {
      this.petalContainer.removeChild(oldPetal.view);
      const item = oldPetal.item;
      oldPetal.destroy();
      const rebuilt = new Petal(item, true);
      this.petalsBySlot.set(slotIdx, rebuilt);
      this.petalContainer.addChild(rebuilt.view);
    }
  }

  public destroy(): void {
    for (const petal of this.petalsBySlot.values()) {
      petal.destroy();
    }
    this.petalsBySlot.clear();
    this.petalAnglesBySlot.clear();
    this.petalSpawnProgBySlot.clear();
    if (this.petalContainer.parent) {
      this.petalContainer.parent.removeChild(this.petalContainer);
    }
    this.petalContainer.destroy({ children: true });
    if (this.player.view.parent) {
      this.player.view.parent.removeChild(this.player.view);
    }
    this.player.destroy();
  }
}

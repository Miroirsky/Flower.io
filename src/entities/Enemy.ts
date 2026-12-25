import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import {
  ENEMY_DEFINITIONS,
  getEnemyDesign,
  getPrimaryDesignForEnemy,
  pickDesignIdForEnemy,
  type EnemyDefinition,
  type EnemyTypeId,
} from '../data/enemies';
import type { EditableEnemyDesign, EnemyDesignId } from '../data/enemyDesign';
import {
  getElementDescriptor,
  type ElementAnimationContext,
} from '../data/enemyDesignRegistry';
import {
  MAP_GRID_SIZE,
  resolveCircleMapCollision,
  tileToWorldCenterX,
  tileToWorldCenterY,
  worldToTileX,
  worldToTileY,
} from '../data/map';
import {
  DEFAULT_PETAL_RARITY,
  getEnemyRarityHpMultiplier,
  getEnemyRaritySizeMultiplier,
  RARITY_META,
  type Rarity,
} from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import { TimedEntityInterpolator } from '../net/InterpolationBuffer';
import {
  EnemyDesignInstanceState,
  type LiveBallPose,
} from '../systems/EnemyDesignPhysics';
import { lerpColorNumber } from '../utils/color';
import { clamp, type Vec2 } from '../utils/math';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;
const KNOCKBACK_DAMPING = 12.0;
const HP_BAR_MID_COLOR = 0xf0d83c;
const HP_BAR_LOW_COLOR = 0xe8453c;

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export interface EnemyCollisionBall {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

export class Enemy {
  public readonly id: number;
  public definition: EnemyDefinition;
  public readonly position: Vec2;
  public readonly homeTileX: number;
  public readonly homeTileY: number;
  public readonly homeTileIndex: number;
  public readonly homeWorldX: number;
  public readonly homeWorldY: number;
  /** Randomly rolled rarity of this enemy instance (scales size by 1.15^rank & maxHp by 2^rank). */
  public rarity: Rarity;
  /** Effective max HP of this instance (definition.maxHp * 2^rarityRank). */
  public maxHp: number;
  /** Effective head collision radius of this instance. */
  public radius: number;
  /** Overall bounding radius from head position covering all balls of the design. */
  public boundingRadius: number;
  /** Selected reusable design ID used by this enemy instance. */
  public designId: EnemyDesignId | null;
  /** Live kinematic pose of all balls in this enemy's design. */
  public readonly pose: EnemyDesignInstanceState;

  /** Player IDs who have dealt damage to this enemy (used for multiplayer loot eligibility). */
  public readonly damagerIds = new Set<string>();
  public readonly velocity: Vec2 = { x: 0, y: 0 };

  private readonly typeId: EnemyTypeId;
  private activeDesign: EditableEnemyDesign;
  private viewInstance: Container | null = null;
  private bodyContainer: Container | null = null;
  private bodyGraphics: Graphics | null = null;
  private hitOverlay: Graphics | null = null;
  private hudContainer: Container | null = null;
  private hpBarFill: Graphics | null = null;

  private hp: number;
  private alive = true;
  private facingAngle: number;
  private targetAngle: number;
  private moveSpeed = 0;
  private isWandering = false;
  private stateTimer = 0;
  private hitFlashTimer = 0;
  private readonly knockbackVelocity: Vec2 = { x: 0, y: 0 };
  private netTimeline: TimedEntityInterpolator | null = null;
  private lastNetSampleTime = -1;
  private readonly fallbackCollisionBall: [EnemyCollisionBall];

  constructor(
    id: number,
    typeId: EnemyTypeId,
    startX: number,
    startY: number,
    homeTileX?: number,
    homeTileY?: number,
    rarity: Rarity = DEFAULT_PETAL_RARITY,
    designIdOverride?: EnemyDesignId | null,
  ) {
    this.id = id;
    this.typeId = typeId;
    this.definition = ENEMY_DEFINITIONS[typeId];
    this.rarity = rarity;
    this.position = { x: startX, y: startY };
    this.homeTileX = clamp(
      homeTileX ?? worldToTileX(startX),
      0,
      MAP_GRID_SIZE - 1,
    );
    this.homeTileY = clamp(
      homeTileY ?? worldToTileY(startY),
      0,
      MAP_GRID_SIZE - 1,
    );
    this.homeTileIndex = this.homeTileY * MAP_GRID_SIZE + this.homeTileX;
    this.homeWorldX = tileToWorldCenterX(this.homeTileX);
    this.homeWorldY = tileToWorldCenterY(this.homeTileY);

    const sizeScale = getEnemyRaritySizeMultiplier(this.rarity);
    this.designId =
      designIdOverride !== undefined
        ? designIdOverride
        : pickDesignIdForEnemy(this.definition);
    this.activeDesign =
      getEnemyDesign(this.designId) ?? getPrimaryDesignForEnemy(this.definition);

    this.pose = new EnemyDesignInstanceState(this.activeDesign, sizeScale);

    this.facingAngle = Math.random() * Math.PI * 2;
    this.targetAngle = this.facingAngle;
    this.pose.resetAt(startX, startY, this.facingAngle);

    this.radius = this.computeHeadRadius(sizeScale);
    this.boundingRadius = this.pose.computeLiveBoundingRadius(startX, startY);
    this.maxHp = this.definition.maxHp * getEnemyRarityHpMultiplier(this.rarity);
    this.hp = this.maxHp;
    this.fallbackCollisionBall = [{ x: startX, y: startY, radius: this.radius }];

    this.enterNextWanderState();
  }

  /** Lazily creates and returns the PixiJS view container for this enemy. */
  public get view(): Container {
    if (!this.viewInstance) {
      this.createView();
    }
    return this.viewInstance!;
  }

  public hasView(): boolean {
    return this.viewInstance !== null;
  }

  /** Detaches and destroys PixiJS graphics/text while keeping the enemy simulation alive off-screen. */
  public releaseView(): void {
    if (!this.viewInstance) {
      return;
    }
    if (this.viewInstance.parent) {
      this.viewInstance.parent.removeChild(this.viewInstance);
    }
    this.viewInstance.destroy({ children: true });
    this.viewInstance = null;
    this.bodyContainer = null;
    this.bodyGraphics = null;
    this.hitOverlay = null;
    this.hudContainer = null;
    this.hpBarFill = null;
  }

  private createView(): void {
    const view = new Container();
    this.viewInstance = view;
    this.bodyContainer = new Container();
    this.bodyGraphics = new Graphics();
    this.hitOverlay = new Graphics();
    this.hudContainer = new Container();
    this.hpBarFill = new Graphics();

    this.bodyContainer.addChild(this.bodyGraphics, this.hitOverlay);
    this.redrawDesignBody();
    this.buildHudVisuals();

    view.addChild(this.bodyContainer, this.hudContainer);
    view.visible = false;
  }

  public isAlive(): boolean {
    return this.alive;
  }

  public getTypeId(): EnemyTypeId {
    return this.typeId;
  }

  public getHp(): number {
    return this.hp;
  }

  public getHitFlashTimer(): number {
    return this.hitFlashTimer;
  }

  public getDesign(): EditableEnemyDesign {
    return this.activeDesign;
  }

  /** Returns all active collision circles for this mob (every ball in its live pose). */
  public getCollisionBalls(): readonly EnemyCollisionBall[] {
    if (this.pose.ballPoses.length > 0) {
      return this.pose.ballPoses;
    }
    this.fallbackCollisionBall[0] = {
      x: this.position.x,
      y: this.position.y,
      radius: this.radius,
    };
    return this.fallbackCollisionBall;
  }

  /** Translates the head and all body balls together (used by collision resolution). */
  public applyTranslation(dx: number, dy: number): void {
    this.position.x += dx;
    this.position.y += dy;
    this.pose.translateAll(dx, dy);
  }

  public recordDamager(playerId: string): void {
    if (playerId) {
      this.damagerIds.add(playerId);
    }
  }

  public copyDamagersFrom(other: Enemy): void {
    for (const id of other.damagerIds) {
      this.damagerIds.add(id);
    }
  }

  /** Pushes a timestamped authoritative snapshot sample for Hermite timeline interpolation. */
  public pushNetworkSample(
    serverTimeMs: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    facingAngle: number,
    hp: number,
    radius: number,
    hitFlash: number,
  ): void {
    if (!this.netTimeline) {
      this.netTimeline = new TimedEntityInterpolator();
      this.netTimeline.reset(serverTimeMs, x, y, vx, vy, facingAngle);
      this.position.x = x;
      this.position.y = y;
      this.facingAngle = facingAngle;
      this.pose.resetAt(x, y, facingAngle);
    } else if (serverTimeMs !== this.lastNetSampleTime) {
      this.netTimeline.push(serverTimeMs, x, y, vx, vy, facingAngle);
    }
    this.lastNetSampleTime = serverTimeMs;
    this.radius = radius;

    const clampedHp = Math.max(0, Math.min(this.maxHp, hp));
    const hpChanged = Math.abs(clampedHp - this.hp) > 1e-4;
    this.hp = clampedHp;
    this.alive = clampedHp > 0;
    if (hpChanged) {
      this.redrawHealthFill();
    }

    if (hitFlash > this.hitFlashTimer) {
      this.hitFlashTimer = hitFlash;
    }
  }

  /** Evaluates the enemy's Hermite interpolation timeline at `renderTimeMs`. */
  public stepNetworkInterpolation(renderTimeMs: number, deltaTime: number): void {
    const dt = Math.max(deltaTime, 0);
    if (this.netTimeline) {
      const poseSample = this.netTimeline.sample(renderTimeMs);
      if (poseSample) {
        const distSq =
          (poseSample.x - this.position.x) ** 2 + (poseSample.y - this.position.y) ** 2;
        if (distSq > 25) {
          this.position.x = poseSample.x;
          this.position.y = poseSample.y;
          this.facingAngle = poseSample.angle;
          this.pose.resetAt(this.position.x, this.position.y, this.facingAngle);
        } else {
          const alpha = 1 - Math.exp(-32 * dt);
          this.position.x += (poseSample.x - this.position.x) * alpha;
          this.position.y += (poseSample.y - this.position.y) * alpha;
          this.facingAngle +=
            normalizeAngleDelta(poseSample.angle - this.facingAngle) * alpha;
          this.pose.step(this.position.x, this.position.y, this.facingAngle, dt);
        }
        this.boundingRadius = this.pose.computeLiveBoundingRadius(
          this.position.x,
          this.position.y,
        );
      }
    }

    this.stepHitFlash(dt);
  }

  /** Applies authoritative state from a multiplayer host snapshot (fallback non-timed path). */
  public applyNetworkState(
    x: number,
    y: number,
    facingAngle: number,
    hp: number,
    radius: number,
    hitFlash: number,
    deltaTime: number,
  ): void {
    const dt = Math.max(deltaTime, 0);
    const smooth = 1 - Math.exp(-18 * dt);
    const distSq = (x - this.position.x) ** 2 + (y - this.position.y) ** 2;
    if (distSq > 16) {
      this.position.x = x;
      this.position.y = y;
      this.facingAngle = facingAngle;
      this.pose.resetAt(x, y, facingAngle);
    } else {
      this.position.x += (x - this.position.x) * smooth;
      this.position.y += (y - this.position.y) * smooth;
      this.facingAngle += normalizeAngleDelta(facingAngle - this.facingAngle) * smooth;
      this.pose.step(this.position.x, this.position.y, this.facingAngle, dt);
    }

    this.radius = radius;
    this.boundingRadius = this.pose.computeLiveBoundingRadius(
      this.position.x,
      this.position.y,
    );

    const clampedHp = Math.max(0, Math.min(this.maxHp, hp));
    const hpChanged = Math.abs(clampedHp - this.hp) > 1e-4;
    this.hp = clampedHp;
    this.alive = clampedHp > 0;
    if (hpChanged) {
      this.redrawHealthFill();
    }

    if (hitFlash > this.hitFlashTimer) {
      this.hitFlashTimer = hitFlash;
    } else {
      this.stepHitFlash(dt);
    }
  }

  public getFacingAngle(): number {
    return this.facingAngle;
  }

  public setFacingAngle(angle: number, resetPose = false): void {
    this.facingAngle = angle;
    this.targetAngle = angle;
    if (resetPose) {
      this.pose.resetAt(this.position.x, this.position.y, this.facingAngle);
    }
  }

  public forceKill(): void {
    this.hp = 0;
    this.alive = false;
  }

  /** Adds a smooth knockback impulse whose integrated travel distance equals (dx, dy) in world units. */
  public applyKnockback(dx: number, dy: number): void {
    this.knockbackVelocity.x += dx * KNOCKBACK_DAMPING;
    this.knockbackVelocity.y += dy * KNOCKBACK_DAMPING;
  }

  /** Applies damage to this enemy. Returns true if this hit killed the enemy. */
  public takeDamage(amount: number): boolean {
    if (!this.alive || amount <= 0) {
      return false;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = GAME_CONFIG.enemies.hitFlashDuration;
    this.redrawHealthFill();

    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  /**
   * Passive slight random wandering.
   * The head ball steers and moves, pulling rigid clusters and flexible trailing chains.
   */
  public update(deltaTime: number): void {
    if (!this.alive) {
      this.velocity.x = 0;
      this.velocity.y = 0;
      return;
    }

    const dt = Math.max(deltaTime, 0);
    const prevX = this.position.x;
    const prevY = this.position.y;

    this.stateTimer -= dt;
    if (this.stateTimer <= 0) {
      this.enterNextWanderState();
    }

    if (this.isWandering) {
      const angleDiff = normalizeAngleDelta(this.targetAngle - this.facingAngle);
      this.facingAngle +=
        angleDiff * Math.min(1, dt * GAME_CONFIG.enemies.turnSmoothing);
      this.position.x += Math.cos(this.facingAngle) * this.moveSpeed * dt;
      this.position.y += Math.sin(this.facingAngle) * this.moveSpeed * dt;
    }

    if (
      Math.abs(this.knockbackVelocity.x) > 1e-4 ||
      Math.abs(this.knockbackVelocity.y) > 1e-4
    ) {
      const decay = Math.exp(-KNOCKBACK_DAMPING * dt);
      const factor = (1 - decay) / KNOCKBACK_DAMPING;
      this.position.x += this.knockbackVelocity.x * factor;
      this.position.y += this.knockbackVelocity.y * factor;
      this.knockbackVelocity.x *= decay;
      this.knockbackVelocity.y *= decay;

      if (Math.hypot(this.knockbackVelocity.x, this.knockbackVelocity.y) < 0.02) {
        this.knockbackVelocity.x = 0;
        this.knockbackVelocity.y = 0;
      }
    }

    if (dt > 1e-4) {
      const invDt = 1 / dt;
      const instVx = (this.position.x - prevX) * invDt;
      const instVy = (this.position.y - prevY) * invDt;
      this.velocity.x = this.velocity.x * 0.5 + instVx * 0.5;
      this.velocity.y = this.velocity.y * 0.5 + instVy * 0.5;
    }

    // Advance rigid + flexible body rig from the updated head pose
    this.pose.step(
      this.position.x,
      this.position.y,
      this.facingAngle,
      dt,
      this.isWandering ? this.moveSpeed : 0,
    );

    // Keep trailing flexible balls out of solid rock tiles
    if (this.pose.hasFlexibleLinks) {
      const headId = this.pose.headBallId;
      for (let i = 0; i < this.pose.ballPoses.length; i++) {
        const bp = this.pose.ballPoses[i];
        if (bp.ballId === headId) continue;
        resolveCircleMapCollision(bp, bp.radius);
      }
    }

    this.boundingRadius = this.pose.computeLiveBoundingRadius(
      this.position.x,
      this.position.y,
    );

    this.stepHitFlash(dt);
  }

  /**
   * Ensures this enemy cannot move farther than `maxDistanceWorldUnits` from its home tile center.
   */
  public clampToHomeTile(maxDistanceWorldUnits: number): boolean {
    const dx = this.position.x - this.homeWorldX;
    const dy = this.position.y - this.homeWorldY;
    const distSq = dx * dx + dy * dy;
    if (distSq <= maxDistanceWorldUnits * maxDistanceWorldUnits) {
      return false;
    }

    const dist = Math.sqrt(distSq);
    const scale = maxDistanceWorldUnits / dist;
    const nextX = this.homeWorldX + dx * scale;
    const nextY = this.homeWorldY + dy * scale;
    this.applyTranslation(nextX - this.position.x, nextY - this.position.y);

    const angleToHome = Math.atan2(-dy, -dx);
    this.targetAngle = angleToHome + randomRange(-0.6, 0.6);
    return true;
  }

  public syncVisuals(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const screenX = centerX + (this.position.x - cameraX) * pixelsPerWorldUnit;
    const screenY = centerY + (this.position.y - cameraY) * pixelsPerWorldUnit;

    const view = this.view;
    view.visible = this.alive;
    view.position.set(screenX, screenY);
    view.scale.set(pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT);

    if (this.alive) {
      this.redrawDesignBody();
    }
  }

  /** Gently reverses/deflects wander heading after bumping into a rock wall or map border. */
  public bounceHeading(): void {
    this.targetAngle = this.facingAngle + Math.PI + randomRange(-0.9, 0.9);
  }

  public destroy(): void {
    this.releaseView();
  }

  /** Rebuilds enemy visuals, HUD, design rig, radius, and HP ratio from live registries. */
  public refreshFromDefinition(): boolean {
    const nextDef = ENEMY_DEFINITIONS[this.typeId];
    if (!nextDef) {
      return false;
    }

    const hpRatio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.definition = nextDef;

    if (!this.designId || !nextDef.designIds.includes(this.designId) || !getEnemyDesign(this.designId)) {
      this.designId = pickDesignIdForEnemy(nextDef);
    }
    this.activeDesign =
      getEnemyDesign(this.designId) ?? getPrimaryDesignForEnemy(nextDef);

    const sizeScale = getEnemyRaritySizeMultiplier(this.rarity);
    this.pose.setDesign(this.activeDesign, sizeScale);
    this.pose.resetAt(this.position.x, this.position.y, this.facingAngle);

    this.radius = this.computeHeadRadius(sizeScale);
    this.boundingRadius = this.pose.computeLiveBoundingRadius(
      this.position.x,
      this.position.y,
    );
    this.maxHp = nextDef.maxHp * getEnemyRarityHpMultiplier(this.rarity);
    this.hp = Math.max(0.01, Math.min(this.maxHp, hpRatio * this.maxHp));

    if (this.bodyGraphics && this.hitOverlay && this.hudContainer) {
      this.redrawDesignBody();

      for (const child of [...this.hudContainer.children]) {
        this.hudContainer.removeChild(child);
        if (child !== this.hpBarFill) {
          child.destroy({ children: true });
        }
      }
      this.buildHudVisuals();
    }
    return true;
  }

  private computeHeadRadius(sizeScale: number): number {
    const headId = this.pose.headBallId;
    const headPose = headId ? this.pose.ballPoseMap.get(headId) : null;
    if (headPose) {
      return headPose.radius;
    }
    return Math.max(0.1, this.definition.radius * sizeScale);
  }

  private stepHitFlash(dt: number): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }
    if (this.hitOverlay) {
      const flashDuration = GAME_CONFIG.enemies.hitFlashDuration;
      this.hitOverlay.alpha =
        flashDuration > 0 && this.hitFlashTimer > 0
          ? Math.min(1, this.hitFlashTimer / flashDuration) * 0.55
          : 0;
      this.hitOverlay.visible = this.hitFlashTimer > 0;
    }
  }

  private enterNextWanderState(): void {
    const def = this.definition;
    this.isWandering = !this.isWandering;

    if (this.isWandering) {
      this.targetAngle = this.facingAngle + randomRange(-Math.PI * 0.85, Math.PI * 0.85);
      this.moveSpeed = randomRange(def.wanderSpeedMin, def.wanderSpeedMax);
      this.stateTimer = randomRange(def.wanderDurationMin, def.wanderDurationMax);
    } else {
      this.moveSpeed = 0;
      this.stateTimer = randomRange(def.idleDurationMin, def.idleDurationMax);
    }
  }

  /** Renders every layer of the active EnemyDesign in exact bottom-to-top order. */
  private redrawDesignBody(): void {
    if (!this.bodyGraphics || !this.hitOverlay) {
      return;
    }

    const g = this.bodyGraphics;
    const hit = this.hitOverlay;
    g.clear();
    hit.clear();

    const design = this.activeDesign;
    const sizeScale = this.pose.sizeScale;
    const geomScale = GEOMETRY_UNITS_PER_WORLD_UNIT * sizeScale;
    const headX = this.position.x;
    const headY = this.position.y;
    const invSizeScale = sizeScale > 1e-4 ? 1 / sizeScale : 1;

    const animBase = {
      walkPhase: this.pose.walkPhase,
      moveIntensity: this.pose.moveIntensity,
    };

    for (let i = 0; i < design.elements.length; i++) {
      const el = design.elements[i];
      if (el.visible === false) {
        continue;
      }

      const attachBallId = this.pose.getAttachBallIdForElement(i);
      const ballPose: LiveBallPose | undefined = attachBallId
        ? this.pose.ballPoseMap.get(attachBallId)
        : undefined;

      // Convert live ball position from world space into unscaled design-relative offset around head
      const localBallX = ballPose ? (ballPose.x - headX) * invSizeScale : 0;
      const localBallY = ballPose ? (ballPose.y - headY) * invSizeScale : 0;
      const ballAngle = ballPose ? ballPose.angle : this.facingAngle;
      const restX = ballPose ? ballPose.restX : this.pose.headRestX;
      const restY = ballPose ? ballPose.restY : this.pose.headRestY;

      const anim: ElementAnimationContext = {
        walkPhase: animBase.walkPhase,
        moveIntensity: animBase.moveIntensity,
        elementIndex: i,
      };

      const desc = getElementDescriptor(el.kind);
      desc.drawPixi(
        g,
        el,
        restX,
        restY,
        ballAngle,
        localBallX,
        localBallY,
        geomScale,
        anim,
      );

      if (el.kind === 'ball') {
        hit
          .circle(
            localBallX * geomScale,
            localBallY * geomScale,
            Math.max(0.02, el.diameter * 0.5) * geomScale,
          )
          .fill({ color: 0xffffff });
      }
    }

    if (this.pose.ballPoses.length === 0) {
      hit
        .circle(0, 0, this.radius * GEOMETRY_UNITS_PER_WORLD_UNIT)
        .fill({ color: 0xffffff });
    }
  }

  private buildHudVisuals(): void {
    if (!this.hudContainer || !this.hpBarFill) {
      return;
    }
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const def = this.definition;
    const rarityMeta = RARITY_META[this.rarity] ?? {
      label: this.rarity,
      textColor: '#ffffff',
    };

    const barWidth = GAME_CONFIG.enemies.hpBarWidth * s;
    const barHeight = GAME_CONFIG.enemies.hpBarHeight * s;
    const barRadius = barHeight * 0.5;
    const barTopY = (this.radius + 0.55) * s;
    const barLeftX = -barWidth * 0.5;

    const nameText = new Text({
      text: def.name,
      style: new TextStyle({
        fontFamily: 'Ubuntu, "Segoe UI", system-ui, sans-serif',
        fontWeight: '700',
        fontSize: 30,
        fill: '#ffffff',
        stroke: { color: '#1e1e1e', width: 6.5, join: 'round' },
      }),
      resolution: 2,
    });
    nameText.anchor.set(0, 1);
    nameText.position.set(barLeftX + 3, barTopY - 4);

    const barBg = new Graphics();
    barBg
      .roundRect(barLeftX, barTopY, barWidth, barHeight, barRadius)
      .fill({ color: GAME_CONFIG.enemies.hpBarBgColor });

    this.hpBarFill.position.set(barLeftX, barTopY);
    this.redrawHealthFill();

    const rarityText = new Text({
      text: rarityMeta.label,
      style: new TextStyle({
        fontFamily: 'Ubuntu, "Segoe UI", system-ui, sans-serif',
        fontWeight: '700',
        fontSize: 25,
        fill: rarityMeta.textColor,
        stroke: { color: '#1e1e1e', width: 5.5, join: 'round' },
      }),
      resolution: 2,
    });
    rarityText.anchor.set(1, 0);
    rarityText.position.set(barLeftX + barWidth - 3, barTopY + barHeight + 3);

    this.hudContainer.addChild(nameText, barBg, this.hpBarFill, rarityText);
  }

  private redrawHealthFill(): void {
    if (!this.hpBarFill) {
      return;
    }
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const cfg = GAME_CONFIG.enemies;
    const border = cfg.hpBarBorder * s;
    const maxFillWidth = cfg.hpBarWidth * s - border * 2;
    const fillHeight = cfg.hpBarHeight * s - border * 2;
    const ratio = this.maxHp > 0 ? clamp(this.hp / this.maxHp, 0, 1) : 0;

    this.hpBarFill.clear();
    if (ratio <= 0) {
      return;
    }

    const fillColor =
      ratio >= 0.5
        ? lerpColorNumber(HP_BAR_MID_COLOR, cfg.hpBarFillColor, (ratio - 0.5) * 2)
        : lerpColorNumber(HP_BAR_LOW_COLOR, HP_BAR_MID_COLOR, ratio * 2);

    const fillWidth = Math.max(fillHeight * 0.6, maxFillWidth * ratio);
    this.hpBarFill
      .roundRect(border, border, fillWidth, fillHeight, fillHeight * 0.5)
      .fill({ color: fillColor });
  }
}

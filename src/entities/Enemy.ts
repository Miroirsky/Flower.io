import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { ENEMY_DEFINITIONS, type EnemyDefinition, type EnemyTypeId } from '../data/enemies';
import {
  MAP_GRID_SIZE,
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
  /** Effective collision & visual radius of this instance (definition.radius * 1.15^rarityRank). */
  public radius: number;

  /** Shared chain ID for multi-segment enemies (e.g. Caterpillar head + segments). */
  public chainId: number | null = null;
  /** Segment or head directly ahead of this segment in a chain. */
  public chainPrev: Enemy | null = null;
  /** Segment directly behind this enemy in a chain. */
  public chainNext: Enemy | null = null;
  /** Follow distance (world units) behind chainPrev. */
  public chainOffset = 0;
  /** True for trailing body segments spawned by a head enemy. */
  public isChainSegment = false;
  /** Countdown (seconds) until cascade death after being disconnected from the head. */
  public pendingChainDeathTimer: number | null = null;
  /** Player IDs who have dealt damage to this enemy (used for multiplayer loot eligibility). */
  public readonly damagerIds = new Set<string>();

  private readonly typeId: EnemyTypeId;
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
  public readonly velocity: Vec2 = { x: 0, y: 0 };
  private netTimeline: TimedEntityInterpolator | null = null;
  private lastNetSampleTime = -1;

  constructor(
    id: number,
    typeId: EnemyTypeId,
    startX: number,
    startY: number,
    homeTileX?: number,
    homeTileY?: number,
    rarity: Rarity = DEFAULT_PETAL_RARITY,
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
    this.radius = this.definition.radius * getEnemyRaritySizeMultiplier(this.rarity);
    this.maxHp = this.definition.maxHp * getEnemyRarityHpMultiplier(this.rarity);
    this.hp = this.maxHp;

    this.facingAngle = Math.random() * Math.PI * 2;
    this.targetAngle = this.facingAngle;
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

    this.buildBodyVisuals();
    this.buildHudVisuals();

    this.bodyContainer.rotation = this.facingAngle;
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
      if (this.isChainSegment && this.hudContainer && this.hp < this.maxHp) {
        this.hudContainer.visible = true;
      }
      this.redrawHealthFill();
    }

    if (hitFlash > this.hitFlashTimer) {
      this.hitFlashTimer = hitFlash;
    }
  }

  /** Evaluates the enemy's Hermite interpolation timeline at `renderTimeMs` for 60-144 FPS fluidity. */
  public stepNetworkInterpolation(renderTimeMs: number, deltaTime: number): void {
    const dt = Math.max(deltaTime, 0);
    if (this.netTimeline) {
      const pose = this.netTimeline.sample(renderTimeMs);
      if (pose) {
        const distSq =
          (pose.x - this.position.x) ** 2 + (pose.y - this.position.y) ** 2;
        if (distSq > 25) {
          this.position.x = pose.x;
          this.position.y = pose.y;
          this.facingAngle = pose.angle;
        } else {
          const alpha = 1 - Math.exp(-32 * dt);
          this.position.x += (pose.x - this.position.x) * alpha;
          this.position.y += (pose.y - this.position.y) * alpha;
          this.facingAngle +=
            normalizeAngleDelta(pose.angle - this.facingAngle) * alpha;
        }
      }
    }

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
    if (this.bodyContainer) {
      this.bodyContainer.rotation = this.facingAngle;
    }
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
    } else {
      this.position.x += (x - this.position.x) * smooth;
      this.position.y += (y - this.position.y) * smooth;
    }

    const angleDiff = normalizeAngleDelta(facingAngle - this.facingAngle);
    this.facingAngle += angleDiff * smooth;
    this.radius = radius;

    const clampedHp = Math.max(0, Math.min(this.maxHp, hp));
    const hpChanged = Math.abs(clampedHp - this.hp) > 1e-4;
    this.hp = clampedHp;
    this.alive = clampedHp > 0;
    if (hpChanged) {
      if (this.isChainSegment && this.hudContainer && this.hp < this.maxHp) {
        this.hudContainer.visible = true;
      }
      this.redrawHealthFill();
    }

    if (hitFlash > this.hitFlashTimer) {
      this.hitFlashTimer = hitFlash;
    } else if (this.hitFlashTimer > 0) {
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

    if (this.bodyContainer) {
      this.bodyContainer.rotation = this.facingAngle;
    }
  }

  public getFacingAngle(): number {
    return this.facingAngle;
  }

  public setFacingAngle(angle: number): void {
    this.facingAngle = angle;
    this.targetAngle = angle;
  }

  /** Immediately marks this enemy dead (used for disconnected chain cascade death). */
  public forceKill(): void {
    this.hp = 0;
    this.alive = false;
  }

  /** Moves this trailing segment to stay at `chainOffset` behind `chainPrev`. */
  public followChainLeader(): void {
    const prev = this.chainPrev;
    if (!prev || !prev.isAlive() || this.chainOffset <= 0) {
      return;
    }
    const dx = this.position.x - prev.position.x;
    const dy = this.position.y - prev.position.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-5) {
      this.position.x = prev.position.x + (dx / dist) * this.chainOffset;
      this.position.y = prev.position.y + (dy / dist) * this.chainOffset;
      this.facingAngle = Math.atan2(-dy, -dx);
    } else {
      this.position.x = prev.position.x - Math.cos(prev.facingAngle) * this.chainOffset;
      this.position.y = prev.position.y - Math.sin(prev.facingAngle) * this.chainOffset;
      this.facingAngle = prev.facingAngle;
    }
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
    if (this.isChainSegment && this.hudContainer) {
      this.hudContainer.visible = true;
    }
    this.redrawHealthFill();

    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  /**
   * Passive slight random wandering.
   * Does not flee, chase, or react to the player.
   */
  public update(deltaTime: number): void {
    if (!this.alive) {
      this.velocity.x = 0;
      this.velocity.y = 0;
      return;
    }

    const prevX = this.position.x;
    const prevY = this.position.y;

    if (!this.isChainSegment) {
      this.stateTimer -= deltaTime;
      if (this.stateTimer <= 0) {
        this.enterNextWanderState();
      }

      if (this.isWandering) {
        const angleDiff = normalizeAngleDelta(this.targetAngle - this.facingAngle);
        this.facingAngle +=
          angleDiff * Math.min(1, deltaTime * GAME_CONFIG.enemies.turnSmoothing);
        this.position.x += Math.cos(this.facingAngle) * this.moveSpeed * deltaTime;
        this.position.y += Math.sin(this.facingAngle) * this.moveSpeed * deltaTime;
      }
    }

    if (
      Math.abs(this.knockbackVelocity.x) > 1e-4 ||
      Math.abs(this.knockbackVelocity.y) > 1e-4
    ) {
      const dt = Math.max(deltaTime, 0);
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

    if (this.isChainSegment && this.chainPrev && this.chainPrev.isAlive()) {
      this.followChainLeader();
    }

    if (deltaTime > 1e-4) {
      const invDt = 1 / deltaTime;
      const instVx = (this.position.x - prevX) * invDt;
      const instVy = (this.position.y - prevY) * invDt;
      this.velocity.x = this.velocity.x * 0.5 + instVx * 0.5;
      this.velocity.y = this.velocity.y * 0.5 + instVy * 0.5;
    }

    if (this.bodyContainer) {
      this.bodyContainer.rotation = this.facingAngle;
    }

    if (this.hitFlashTimer > 0) {
      const flashDuration = GAME_CONFIG.enemies.hitFlashDuration;
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - deltaTime);
      const flashAlpha =
        flashDuration > 0 ? (this.hitFlashTimer / flashDuration) * 0.55 : 0;
      const flashVisible = this.hitFlashTimer > 0;
      if (this.hitOverlay) {
        this.hitOverlay.alpha = flashAlpha;
        this.hitOverlay.visible = flashVisible;
      }
    }
  }

  /**
   * Ensures this enemy cannot move farther than `maxDistanceWorldUnits` from its home tile center.
   * When clamped, steers its wander heading back toward its home tile.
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
    this.position.x = this.homeWorldX + dx * scale;
    this.position.y = this.homeWorldY + dy * scale;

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
    if (this.bodyContainer) {
      this.bodyContainer.rotation = this.facingAngle;
    }
  }

  /** Gently reverses/deflects wander heading after bumping into a rock wall or map border. */
  public bounceHeading(): void {
    this.targetAngle = this.facingAngle + Math.PI + randomRange(-0.9, 0.9);
  }

  public destroy(): void {
    this.releaseView();
  }

  /** Rebuilds enemy visuals, HUD, radius, and HP ratio from live ENEMY_DEFINITIONS. */
  public refreshFromDefinition(): boolean {
    const nextDef = ENEMY_DEFINITIONS[this.typeId];
    if (!nextDef) {
      return false;
    }

    const hpRatio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.definition = nextDef;
    this.radius = nextDef.radius * getEnemyRaritySizeMultiplier(this.rarity);
    this.maxHp = nextDef.maxHp * getEnemyRarityHpMultiplier(this.rarity);
    this.hp = Math.max(0.01, Math.min(this.maxHp, hpRatio * this.maxHp));

    if (
      this.bodyGraphics &&
      this.hitOverlay &&
      this.bodyContainer &&
      this.hudContainer
    ) {
      this.bodyGraphics.clear();
      this.hitOverlay.clear();
      this.bodyContainer.removeChildren();
      this.buildBodyVisuals();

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

  private enterNextWanderState(): void {
    const def = this.definition;
    this.isWandering = !this.isWandering;

    if (this.isWandering) {
      // Gently pick a nearby or random direction for slight organic wandering
      this.targetAngle = this.facingAngle + randomRange(-Math.PI * 0.85, Math.PI * 0.85);
      this.moveSpeed = randomRange(def.wanderSpeedMin, def.wanderSpeedMax);
      this.stateTimer = randomRange(def.wanderDurationMin, def.wanderDurationMax);
    } else {
      this.moveSpeed = 0;
      this.stateTimer = randomRange(def.idleDurationMin, def.idleDurationMax);
    }
  }

  private buildBodyVisuals(): void {
    if (!this.bodyGraphics || !this.hitOverlay || !this.bodyContainer) {
      return;
    }
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const def = this.definition;
    const r = this.radius * s;
    const sizeScale = def.radius > 1e-4 ? this.radius / def.radius : 1;
    const outlinePx = def.outlineWidth * sizeScale * s;
    const innerR = Math.max(r - outlinePx, 1);

    if (def.isSegmentBody || this.isChainSegment) {
      // Plain round segment ball (same colors, darker outline, no mandibles or eyes)
      this.bodyGraphics
        .circle(0, 0, r)
        .fill({ color: def.outlineColor })
        .circle(0, 0, innerR)
        .fill({ color: def.bodyColor });

      this.hitOverlay.circle(0, 0, r).fill({ color: 0xffffff });
      this.hitOverlay.visible = false;
      this.hitOverlay.alpha = 0;

      this.bodyContainer.addChild(this.bodyGraphics, this.hitOverlay);
      return;
    }

    if (def.segments) {
      // Caterpillar / Worm head: round body with darker outline and two black round eyes facing +X
      this.bodyGraphics
        .circle(0, 0, r)
        .fill({ color: def.outlineColor })
        .circle(0, 0, innerR)
        .fill({ color: def.bodyColor });

      const eyeR = Math.max(1.5, def.segments.eyeSize * sizeScale * s);
      const eyeX = r * 0.34;
      const eyeY = r * 0.34;
      this.bodyGraphics
        .circle(eyeX, -eyeY, eyeR)
        .fill({ color: 0x1e1e1e })
        .circle(eyeX, eyeY, eyeR)
        .fill({ color: 0x1e1e1e });

      this.hitOverlay.circle(0, 0, r).fill({ color: 0xffffff });
      this.hitOverlay.visible = false;
      this.hitOverlay.alpha = 0;

      this.bodyContainer.addChild(this.bodyGraphics, this.hitOverlay);
      return;
    }

    // Shift main circle slightly forward when an abdomen segment is present so the silhouette balances around (0, 0)
    const frontX = def.abdomen ? r * 0.14 : 0;

    // Two darker rounded mandible strokes protruding forward (+X in local space)
    const mandibleWidth = this.radius * 0.32 * s;
    const mandibleStart = frontX + r * 0.45;
    const mandibleEnd = frontX + r * 1.24;
    const spreadStart = r * 0.34;
    const spreadEnd = r * 0.25;

    this.bodyGraphics
      .moveTo(mandibleStart, -spreadStart)
      .lineTo(mandibleEnd, -spreadEnd)
      .stroke({
        color: def.mandibleColor,
        width: mandibleWidth,
        cap: 'round',
      })
      .moveTo(mandibleStart, spreadStart)
      .lineTo(mandibleEnd, spreadEnd)
      .stroke({
        color: def.mandibleColor,
        width: mandibleWidth,
        cap: 'round',
      });

    // Optional rear abdomen segment drawn behind the main round body
    if (def.abdomen) {
      const abdomenR = r * def.abdomen.radiusFactor;
      const abdomenInnerR = Math.max(abdomenR - outlinePx * 0.85, 1);
      const abdomenX = frontX - r * def.abdomen.offsetFactor;

      this.bodyGraphics
        .circle(abdomenX, 0, abdomenR)
        .fill({ color: def.outlineColor })
        .circle(abdomenX, 0, abdomenInnerR)
        .fill({ color: def.bodyColor });

      this.hitOverlay.circle(abdomenX, 0, abdomenR).fill({ color: 0xffffff });
    }

    // Main circular body: thick dark outline + grey fill
    this.bodyGraphics
      .circle(frontX, 0, r)
      .fill({ color: def.outlineColor })
      .circle(frontX, 0, innerR)
      .fill({ color: def.bodyColor });

    // Brief white flash overlay when hit
    this.hitOverlay.circle(frontX, 0, r).fill({ color: 0xffffff });
    this.hitOverlay.visible = false;
    this.hitOverlay.alpha = 0;

    this.bodyContainer.addChild(this.bodyGraphics, this.hitOverlay);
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
    const barTopY = (this.radius + (def.abdomen ? 0.6 : 0.5)) * s;
    const barLeftX = -barWidth * 0.5;

    // Name label above health bar (left-aligned to bar, matching reference)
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

    // Health bar track & dark outline
    const barBg = new Graphics();
    barBg
      .roundRect(barLeftX, barTopY, barWidth, barHeight, barRadius)
      .fill({ color: GAME_CONFIG.enemies.hpBarBgColor });

    // Health bar fill (redrawn on damage)
    this.hpBarFill.position.set(barLeftX, barTopY);
    this.redrawHealthFill();

    // Rarity label below health bar (right-aligned, matching reference)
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
    if (this.isChainSegment) {
      nameText.visible = false;
      rarityText.visible = false;
      this.hudContainer.visible = this.hp < this.maxHp;
    }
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

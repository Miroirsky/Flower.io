import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { GAME_CONFIG } from '../game/config';
import { lerpColorNumber } from '../utils/color';
import { clamp, type Vec2 } from '../utils/math';

/** Local drawing units per world unit to keep circle/ellipse tessellation smooth. */
const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;
/** Exponential damping rate for knockback velocity so integral(v dt) = knockbackDistance. */
const KNOCKBACK_DAMPING = 12.0;
const HP_BAR_MID_COLOR = 0xf0d83c;
const HP_BAR_LOW_COLOR = 0xe8453c;

export class Player {
  public readonly view: Container;
  /** Player radius in world units (0.5 -> diameter = 1.0 world unit). */
  public readonly radius: number;
  /** Maximum player HP. */
  public readonly maxHp: number;
  /** Player position in world units. */
  public readonly position: Vec2;
  /** Player velocity in world units per second. */
  public readonly velocity: Vec2;

  private readonly eyesContainer: Container;
  private readonly deadEyesContainer: Container;
  private readonly hitOverlay: Graphics;
  private readonly partyRing: Graphics;
  private readonly reviveRing: Graphics;
  private readonly reviveText: Text;
  private readonly nameText: Text;
  private readonly hpBarContainer: Container;
  private readonly hpBarFill: Graphics;
  /** Cursor offset from the player in world units. */
  private readonly lookOffset: Vec2;
  private readonly knockbackVelocity: Vec2 = { x: 0, y: 0 };

  private hp: number;
  private alive = true;
  private defeatedVisual = false;
  private hitFlashTimer = 0;
  private timeSinceLastDamage = 0;
  private displayName = '';
  private isPartyHighlighted = false;
  private isPartyLeader = false;

  constructor(startWorldX = 0, startWorldY = 0) {
    const cfg = GAME_CONFIG.player;
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;

    this.radius = cfg.radius;
    this.maxHp = cfg.maxHp;
    this.hp = cfg.maxHp;
    this.position = { x: startWorldX, y: startWorldY };
    this.velocity = { x: 0, y: 0 };
    this.lookOffset = { x: 0, y: 0 };

    this.view = new Container();

    // Subtle glowing ring shown around party teammates in multiplayer
    this.partyRing = new Graphics();
    this.partyRing.visible = false;

    // Circular progress ring shown around a downed player when revivable / being revived
    this.reviveRing = new Graphics();
    this.reviveRing.visible = false;

    this.reviveText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'Ubuntu, "Segoe UI", system-ui, sans-serif',
        fontWeight: '700',
        fontSize: 24,
        fill: '#80ffaa',
        stroke: { color: '#1e1e1e', width: 6, join: 'round' },
      }),
      resolution: 2,
    });
    this.reviveText.anchor.set(0.5, 0);
    this.reviveText.position.set(0, (cfg.radius + 0.32) * s);
    this.reviveText.visible = false;

    const body = new Graphics();
    body
      .circle(0, 0, cfg.radius * s)
      .fill({ color: cfg.bodyColor })
      .stroke({ color: cfg.outlineColor, width: cfg.outlineWidth * s });

    this.hitOverlay = new Graphics();
    this.hitOverlay.circle(0, 0, cfg.radius * s).fill({ color: 0xffffff });
    this.hitOverlay.visible = false;
    this.hitOverlay.alpha = 0;

    this.eyesContainer = new Container();
    const halfSpacing = cfg.eyeSpacing * 0.5 * s;

    const eyes = new Graphics();
    eyes
      .ellipse(-halfSpacing, 0, cfg.eyeRadiusX * s, cfg.eyeRadiusY * s)
      .fill({ color: cfg.eyeColor })
      .ellipse(halfSpacing, 0, cfg.eyeRadiusX * s, cfg.eyeRadiusY * s)
      .fill({ color: cfg.eyeColor });

    this.eyesContainer.addChild(eyes);
    this.eyesContainer.position.set(0, cfg.eyeRestOffsetY * s);

    // Cross eyes shown when the player is defeated
    this.deadEyesContainer = new Container();
    const crossHalf = Math.max(cfg.eyeRadiusX, cfg.eyeRadiusY) * 0.92 * s;
    const crossStroke = Math.max(3, cfg.eyeRadiusX * 0.45 * s);
    const deadEyes = new Graphics();
    deadEyes
      // Left X
      .moveTo(-halfSpacing - crossHalf, -crossHalf)
      .lineTo(-halfSpacing + crossHalf, crossHalf)
      .moveTo(-halfSpacing + crossHalf, -crossHalf)
      .lineTo(-halfSpacing - crossHalf, crossHalf)
      // Right X
      .moveTo(halfSpacing - crossHalf, -crossHalf)
      .lineTo(halfSpacing + crossHalf, crossHalf)
      .moveTo(halfSpacing + crossHalf, -crossHalf)
      .lineTo(halfSpacing - crossHalf, crossHalf)
      .stroke({ color: cfg.eyeColor, width: crossStroke, cap: 'round' });

    this.deadEyesContainer.addChild(deadEyes);
    this.deadEyesContainer.position.set(0, cfg.eyeRestOffsetY * s);
    this.deadEyesContainer.visible = false;

    // Compact health bar underneath the player
    this.hpBarContainer = new Container();
    const barWidth = 1.25 * s;
    const barHeight = 0.16 * s;
    const barRadius = barHeight * 0.5;
    const barTopY = (cfg.radius + 0.24) * s;
    const barLeftX = -barWidth * 0.5;

    const barBg = new Graphics();
    barBg
      .roundRect(barLeftX, barTopY, barWidth, barHeight, barRadius)
      .fill({ color: GAME_CONFIG.enemies.hpBarBgColor });

    this.hpBarFill = new Graphics();
    this.hpBarFill.position.set(barLeftX, barTopY);
    this.hpBarContainer.addChild(barBg, this.hpBarFill);
    this.redrawHealthFill();

    // Player name tag rendered above the flower in multiplayer
    this.nameText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'Ubuntu, "Segoe UI", system-ui, sans-serif',
        fontWeight: '700',
        fontSize: 28,
        fill: '#ffffff',
        stroke: { color: '#1e1e1e', width: 6, join: 'round' },
      }),
      resolution: 2,
    });
    this.nameText.anchor.set(0.5, 1);
    this.nameText.position.set(0, -(cfg.radius + 0.24) * s);
    this.nameText.visible = false;

    this.view.addChild(
      this.partyRing,
      this.reviveRing,
      body,
      this.hitOverlay,
      this.eyesContainer,
      this.deadEyesContainer,
      this.hpBarContainer,
      this.nameText,
      this.reviveText,
    );
  }

  public isAlive(): boolean {
    return this.alive;
  }

  public getHp(): number {
    return this.hp;
  }

  public getHitFlashTimer(): number {
    return this.hitFlashTimer;
  }

  public isDefeatedVisual(): boolean {
    return this.defeatedVisual;
  }

  public setDisplayName(name: string): void {
    if (this.displayName === name) {
      return;
    }
    this.displayName = name;
    const prefix = this.isPartyLeader ? '★ ' : '';
    this.nameText.text = name ? `${prefix}${name}` : '';
    this.nameText.visible = name.length > 0 && !this.defeatedVisual;
  }

  public setPartyHighlight(isPartyMember: boolean, isLeader = false): void {
    if (
      this.isPartyHighlighted === isPartyMember &&
      this.isPartyLeader === isLeader
    ) {
      return;
    }
    this.isPartyHighlighted = isPartyMember;
    this.isPartyLeader = isLeader;

    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    this.partyRing.clear();
    if (isPartyMember) {
      const ringColor = isLeader ? 0xffd54f : 0x5ce1e6;
      this.partyRing
        .circle(0, 0, (this.radius + 0.14) * s)
        .stroke({ color: ringColor, width: 0.08 * s, alpha: 0.85 });
      this.partyRing.visible = !this.defeatedVisual;
    } else {
      this.partyRing.visible = false;
    }

    const prefix = isLeader && this.displayName ? '★ ' : '';
    this.nameText.text = this.displayName ? `${prefix}${this.displayName}` : '';
    this.nameText.style.fill = isPartyMember
      ? isLeader
        ? '#ffe57f'
        : '#9ef4ff'
      : '#ffffff';
  }

  /** Applies authoritative HP, alive, and hit-flash state from a multiplayer host snapshot. */
  public applyAuthoritativeHealth(
    hp: number,
    alive: boolean,
    hitFlash: number,
  ): void {
    const clampedHp = clamp(hp, 0, this.maxHp);
    const hpChanged = Math.abs(clampedHp - this.hp) > 1e-4;
    this.hp = clampedHp;
    this.alive = alive;
    if (hpChanged) {
      this.redrawHealthFill();
    }
    if (hitFlash > this.hitFlashTimer) {
      this.hitFlashTimer = hitFlash;
    }
    const flashDuration = GAME_CONFIG.player.hitFlashDuration;
    this.hitOverlay.alpha =
      flashDuration > 0 && this.hitFlashTimer > 0
        ? Math.min(1, this.hitFlashTimer / flashDuration) * 0.55
        : 0;
    this.hitOverlay.visible = this.hitFlashTimer > 0 && !this.defeatedVisual;
  }

  public getSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.y);
  }

  public getLookOffset(): Readonly<Vec2> {
    return this.lookOffset;
  }

  public setPosition(x: number, y: number): void {
    this.position.x = x;
    this.position.y = y;
  }

  public setVelocity(vx: number, vy: number): void {
    this.velocity.x = vx;
    this.velocity.y = vy;
  }

  public setLookOffset(dx: number, dy: number): void {
    this.lookOffset.x = dx;
    this.lookOffset.y = dy;
  }

  /** Adds a smooth knockback impulse whose integrated travel distance equals (dx, dy) in world units. */
  public applyKnockback(dx: number, dy: number): void {
    this.knockbackVelocity.x += dx * KNOCKBACK_DAMPING;
    this.knockbackVelocity.y += dy * KNOCKBACK_DAMPING;
  }

  /** Applies damage to the player. Returns true if this hit reduced HP to 0. */
  public takeDamage(amount: number): boolean {
    if (!this.alive || amount <= 0) {
      return false;
    }

    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = GAME_CONFIG.player.hitFlashDuration;
    this.timeSinceLastDamage = 0;
    this.redrawHealthFill();

    if (this.hp <= 0) {
      this.alive = false;
      this.velocity.x = 0;
      this.velocity.y = 0;
      return true;
    }
    return false;
  }

  /** Switches between normal eyes + HP bar and defeated cross eyes. */
  public setDefeatedVisual(defeated: boolean): void {
    this.defeatedVisual = defeated;
    this.eyesContainer.visible = !defeated;
    this.deadEyesContainer.visible = defeated;
    this.hpBarContainer.visible = !defeated;
    this.partyRing.visible = this.isPartyHighlighted && !defeated;
    this.nameText.visible = this.displayName.length > 0 && !defeated;
    if (defeated) {
      this.hitFlashTimer = 0;
      this.hitOverlay.visible = false;
      this.hitOverlay.alpha = 0;
    } else {
      this.reviveRing.visible = false;
      this.reviveText.visible = false;
    }
  }

  /**
   * Renders the downed/revive circular progress indicator around a defeated player.
   */
  public setDownedReviveVisual(
    visible: boolean,
    reviveProgress: number,
    respawnRemaining: number,
    isBeingRevived: boolean,
  ): void {
    if (!visible) {
      this.reviveRing.visible = false;
      this.reviveText.visible = false;
      return;
    }

    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const ringRadius = (this.radius + 0.24) * s;
    const progress = clamp(reviveProgress, 0, 1);

    this.reviveRing.clear();
    // Background ring track
    this.reviveRing
      .circle(0, 0, ringRadius)
      .stroke({
        color: isBeingRevived ? 0x1e1e1e : 0x5ce1e6,
        width: 0.1 * s,
        alpha: isBeingRevived ? 0.55 : 0.65,
      });

    if (isBeingRevived && progress > 0.001) {
      const startAngle = -Math.PI * 0.5;
      const endAngle = startAngle + progress * Math.PI * 2;
      this.reviveRing
        .arc(0, 0, ringRadius, startAngle, endAngle)
        .stroke({ color: 0x4ef080, width: 0.11 * s, cap: 'round', alpha: 0.98 });
    }
    this.reviveRing.visible = true;

    if (isBeingRevived) {
      const rem = Math.max(0, (1 - progress) * GAME_CONFIG.player.reviveDuration);
      this.reviveText.text = `Reviving ${rem.toFixed(1)}s`;
      this.reviveText.style.fill = '#80ffaa';
    } else {
      const rem = Math.max(0, Math.ceil(respawnRemaining));
      this.reviveText.text = `Revive (${rem}s)`;
      this.reviveText.style.fill = '#9ef4ff';
    }
    this.reviveText.visible = true;
  }

  /** Restores full HP and returns the player to the given world coordinates (default: map center). */
  public respawn(worldX = 0, worldY = 0): void {
    this.hp = this.maxHp;
    this.alive = true;
    this.hitFlashTimer = 0;
    this.timeSinceLastDamage = 0;
    this.knockbackVelocity.x = 0;
    this.knockbackVelocity.y = 0;
    this.velocity.x = 0;
    this.velocity.y = 0;
    this.lookOffset.x = 0;
    this.lookOffset.y = 0;
    this.position.x = worldX;
    this.position.y = worldY;
    this.setDefeatedVisual(false);
    this.redrawHealthFill();
  }

  /** Advances knockback displacement and hit flash timer. */
  public updateEffects(deltaTime: number): void {
    const dt = Math.max(deltaTime, 0);

    if (
      Math.abs(this.knockbackVelocity.x) > 1e-4 ||
      Math.abs(this.knockbackVelocity.y) > 1e-4
    ) {
      const decay = Math.exp(-KNOCKBACK_DAMPING * dt);
      // Exact integral over [0, dt] of v0 * exp(-k * t) dt = v0 * (1 - exp(-k * dt)) / k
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

    if (this.hitFlashTimer > 0) {
      const flashDuration = GAME_CONFIG.player.hitFlashDuration;
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      this.hitOverlay.alpha =
        flashDuration > 0 ? (this.hitFlashTimer / flashDuration) * 0.55 : 0;
      this.hitOverlay.visible = this.hitFlashTimer > 0;
    }

    if (this.alive && this.hp < this.maxHp) {
      this.timeSinceLastDamage += dt;
      if (this.timeSinceLastDamage >= GAME_CONFIG.player.regenDelay) {
        this.hp = Math.min(this.maxHp, this.hp + GAME_CONFIG.player.regenRate * dt);
        this.redrawHealthFill();
      }
    }
  }

  public syncVisuals(
    screenX: number,
    screenY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const cfg = GAME_CONFIG.player;
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;

    this.view.position.set(screenX, screenY);
    this.view.scale.set(pixelsPerWorldUnit / s);

    if (this.defeatedVisual) {
      return;
    }

    const dx = this.lookOffset.x;
    const dy = this.lookOffset.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.0001) {
      const shiftRatio = Math.min(dist / cfg.eyeFullShiftDistance, 1);
      const shiftAmount = shiftRatio * cfg.eyeMaxShift * s;
      const offsetX = (dx / dist) * shiftAmount;
      const offsetY = (dy / dist) * shiftAmount;
      this.eyesContainer.position.set(offsetX, cfg.eyeRestOffsetY * s + offsetY);
    } else {
      this.eyesContainer.position.set(0, cfg.eyeRestOffsetY * s);
    }
  }

  public destroy(): void {
    this.view.destroy({ children: true });
  }

  private redrawHealthFill(): void {
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const barWidth = 1.25 * s;
    const barHeight = 0.16 * s;
    const border = 0.03 * s;
    const maxFillWidth = barWidth - border * 2;
    const fillHeight = barHeight - border * 2;
    const ratio = clamp(this.hp / this.maxHp, 0, 1);

    this.hpBarFill.clear();
    if (ratio <= 0) {
      return;
    }

    const fillColor =
      ratio >= 0.5
        ? lerpColorNumber(HP_BAR_MID_COLOR, GAME_CONFIG.enemies.hpBarFillColor, (ratio - 0.5) * 2)
        : lerpColorNumber(HP_BAR_LOW_COLOR, HP_BAR_MID_COLOR, ratio * 2);

    const fillWidth = Math.max(fillHeight * 0.6, maxFillWidth * ratio);
    this.hpBarFill
      .roundRect(border, border, fillWidth, fillHeight, fillHeight * 0.5)
      .fill({ color: fillColor });
  }
}

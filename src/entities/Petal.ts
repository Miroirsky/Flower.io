import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import {
  computePetalDamage,
  PETAL_DEFINITIONS,
  type PetalDefinition,
} from '../data/petals';
import { RARITY_META } from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import {
  computeRarityStarAnimation,
  getRarityStarTexture,
  preloadRarityStarTexture,
} from '../rendering/rarityStar';
import type { InventoryItem } from '../systems/InventoryManager';
import type { Vec2 } from '../utils/math';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

export class Petal {
  public readonly view: Container;
  public readonly item: InventoryItem;
  public readonly definition: PetalDefinition;
  public readonly worldPosition: Vec2 = { x: 0, y: 0 };

  private readonly targetOffset: Vec2 = { x: 0, y: 0 };
  private alive = true;
  private destroyed = false;
  private cooldownRemaining = 0;
  private respawnAnimElapsed = 0;
  private rarityStarSprite: Sprite | null = null;
  private rarityStarBaseScale = 1;

  constructor(item: InventoryItem) {
    this.item = item;
    this.definition =
      PETAL_DEFINITIONS[item.petalId] ??
      Object.values(PETAL_DEFINITIONS)[0];
    this.view = new Container();

    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const body = new Graphics();
    const outerRadius = this.definition.radius * s;
    const innerRadius = Math.max(
      (this.definition.radius - this.definition.outlineWidth) * s,
      1,
    );

    // Draw dark outline ring and colored ball interior for crisp, exact hitbox alignment
    body
      .circle(0, 0, outerRadius)
      .fill({ color: this.definition.outlineColor })
      .circle(0, 0, innerRadius)
      .fill({ color: this.definition.fillColor });

    this.view.addChild(body);
    this.attachRarityStar(outerRadius);
    this.view.visible = false;
  }

  private attachRarityStar(outerRadius: number): void {
    const tex = getRarityStarTexture();
    if (tex) {
      this.createRarityStarSprite(tex, outerRadius);
      return;
    }

    void preloadRarityStarTexture().then((loaded) => {
      if (!loaded || this.destroyed || this.rarityStarSprite) {
        return;
      }
      this.createRarityStarSprite(loaded, outerRadius);
    });
  }

  private createRarityStarSprite(texture: Texture, outerRadius: number): void {
    const rarityMeta = RARITY_META[this.item.rarity];
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.tint = rarityMeta?.cardFillHex ?? 0xffffff;
    sprite.alpha = GAME_CONFIG.rarityStar.worldOpacity;

    const texMaxDim = Math.max(texture.width || 1, texture.height || 1);
    const targetDiameter =
      outerRadius * 2 * GAME_CONFIG.rarityStar.worldSizeMultiplier;
    this.rarityStarBaseScale = targetDiameter / texMaxDim;
    sprite.scale.set(this.rarityStarBaseScale);

    this.rarityStarSprite = sprite;
    this.view.addChildAt(sprite, 0);
  }

  public isAlive(): boolean {
    return this.alive;
  }

  public getCooldownRemaining(): number {
    return this.cooldownRemaining;
  }

  public getCooldownTotal(): number {
    return this.definition.cooldown;
  }

  /** Eased [0..1] progress of the spawn animation from player center to orbit position. */
  public getSpawnProgress(): number {
    const duration = GAME_CONFIG.petals.respawnPopDuration;
    if (duration <= 0) {
      return 1;
    }
    const t = Math.max(0, Math.min(1, this.respawnAnimElapsed / duration));
    const inv = 1 - t;
    return 1 - inv * inv * inv;
  }

  /** Final damage = base petal damage * instance rarity multiplier. */
  public getDamage(): number {
    return computePetalDamage(this.definition.id, this.item.rarity);
  }

  /** Destroys the petal on impact and starts its respawn cooldown. */
  public triggerDestroy(): void {
    if (!this.alive) {
      return;
    }
    this.alive = false;
    this.cooldownRemaining = this.definition.cooldown;
    this.targetOffset.x = 0;
    this.targetOffset.y = 0;
    this.view.visible = false;
  }

  public update(deltaTime: number): void {
    const popDuration = GAME_CONFIG.petals.respawnPopDuration;
    if (!this.alive) {
      this.cooldownRemaining -= deltaTime;
      if (this.cooldownRemaining <= 0) {
        this.cooldownRemaining = 0;
        this.alive = true;
        this.respawnAnimElapsed = 0;
        this.targetOffset.x = 0;
        this.targetOffset.y = 0;
        this.view.visible = true;
      }
    } else if (this.respawnAnimElapsed < popDuration) {
      this.respawnAnimElapsed = Math.min(
        this.respawnAnimElapsed + deltaTime,
        popDuration,
      );
    }
  }

  public getTargetOffset(): Readonly<Vec2> {
    return this.targetOffset;
  }

  public setTargetOffset(x: number, y: number): void {
    this.targetOffset.x = x;
    this.targetOffset.y = y;
  }

  public setWorldPosition(x: number, y: number): void {
    this.worldPosition.x = x;
    this.worldPosition.y = y;
  }

  public syncVisuals(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const screenX = centerX + (this.worldPosition.x - cameraX) * pixelsPerWorldUnit;
    const screenY = centerY + (this.worldPosition.y - cameraY) * pixelsPerWorldUnit;

    const spawnProgress = this.getSpawnProgress();
    const popScale = 0.4 + 0.6 * spawnProgress;
    const scale = (pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT) * popScale;

    this.view.visible = this.alive;
    this.view.position.set(screenX, screenY);
    this.view.scale.set(scale);

    if (this.rarityStarSprite) {
      const { rotation, pulseScale } = computeRarityStarAnimation(
        performance.now() * 0.001,
      );
      this.rarityStarSprite.rotation = rotation;
      this.rarityStarSprite.scale.set(this.rarityStarBaseScale * pulseScale);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.rarityStarSprite = null;
    this.view.destroy({ children: true });
  }
}

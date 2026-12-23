import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import {
  computePetalDamage,
  PETAL_DEFINITIONS,
  type PetalDefinition,
} from '../data/petals';
import { RARITY_META } from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import {
  getPetalBackSpriteTexture,
  getPetalSpriteTexture,
  hasPetalSpriteAsset,
  preloadPetalSpriteTextures,
} from '../rendering/petalSprites';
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
  private petalBackSprite: Sprite | null = null;
  private petalSprite: Sprite | null = null;
  private fallbackBody: Graphics | null = null;
  private collisionBoxDebug: Graphics | null = null;
  private lastOrbitAngle = 0;

  constructor(item: InventoryItem) {
    this.item = item;
    this.definition =
      PETAL_DEFINITIONS[item.petalId] ??
      Object.values(PETAL_DEFINITIONS)[0];
    this.view = new Container();

    if (hasPetalSpriteAsset(this.definition.id)) {
      this.attachPetalSprite();
    } else {
      this.createFallbackCircleBody();
    }

    this.view.visible = false;
  }

  private createFallbackCircleBody(): void {
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const body = new Graphics();
    const visualRadius = (this.definition.size * 0.5) * s;
    const innerRadius = Math.max(
      visualRadius - this.definition.outlineWidth * s,
      1,
    );

    // Draw dark outline ring and colored ball interior for non-sprite petals
    body
      .circle(0, 0, visualRadius)
      .fill({ color: this.definition.outlineColor })
      .circle(0, 0, innerRadius)
      .fill({ color: this.definition.fillColor });

    this.fallbackBody = body;
    this.view.addChild(body);
  }

  private attachPetalSprite(): void {
    const tex = getPetalSpriteTexture(this.definition.id);
    if (tex) {
      this.createPetalSprite(tex, getPetalBackSpriteTexture(this.definition.id));
      return;
    }

    // Fallback while texture loads asynchronously (e.g. outside Game.init)
    this.createFallbackCircleBody();
    void preloadPetalSpriteTextures().then(() => {
      if (this.destroyed || this.petalSprite) {
        return;
      }
      const loaded = getPetalSpriteTexture(this.definition.id);
      if (!loaded) {
        return;
      }
      if (this.fallbackBody) {
        this.view.removeChild(this.fallbackBody);
        this.fallbackBody.destroy();
        this.fallbackBody = null;
      }
      this.createPetalSprite(loaded, getPetalBackSpriteTexture(this.definition.id));
    });
  }

  private createPetalSprite(texture: Texture, backTexture: Texture | null): void {
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const initialRotation =
      this.lastOrbitAngle +
      Math.PI * 0.5 +
      (this.definition.rotation * Math.PI) / 180;

    if (backTexture) {
      const rarityMeta = RARITY_META[this.item.rarity];
      const backSprite = new Sprite(backTexture);
      backSprite.anchor.set(0.5);
      backSprite.tint = rarityMeta?.cardFillHex ?? 0xffffff;

      const backMaxDim = Math.max(backTexture.width || 1, backTexture.height || 1);
      const backScale = (this.definition.size * s) / backMaxDim;
      backSprite.scale.set(backScale);
      backSprite.rotation = initialRotation;

      this.petalBackSprite = backSprite;
      this.view.addChildAt(backSprite, 0);
    }

    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);

    const texMaxDim = Math.max(texture.width || 1, texture.height || 1);
    const spriteScale = (this.definition.size * s) / texMaxDim;
    sprite.scale.set(spriteScale);
    sprite.rotation = initialRotation;

    this.petalSprite = sprite;
    this.view.addChild(sprite);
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

  /** Returns the petal's current orbit angle (radians) around the player. */
  public getOrbitAngle(): number {
    return this.lastOrbitAngle;
  }

  /** Returns the world-space rotation (radians) of the petal's collision box. */
  public getCollisionBoxRotation(): number {
    return this.lastOrbitAngle + Math.PI * 0.5;
  }

  /** Toggles a visual preview of the petal's rectangular collision box (used in Creative Mode preview). */
  public setShowCollisionBox(show: boolean): void {
    if (!show) {
      if (this.collisionBoxDebug) {
        this.view.removeChild(this.collisionBoxDebug);
        this.collisionBoxDebug.destroy();
        this.collisionBoxDebug = null;
      }
      return;
    }

    if (!this.collisionBoxDebug) {
      this.collisionBoxDebug = new Graphics();
      this.view.addChild(this.collisionBoxDebug);
    }

    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const box = this.definition.collisionBox;
    const x = (box.offsetX - box.width * 0.5) * s;
    const y = (box.offsetY - box.height * 0.5) * s;
    const w = box.width * s;
    const h = box.height * s;

    this.collisionBoxDebug.clear();
    this.collisionBoxDebug
      .rect(x, y, w, h)
      .fill({ color: 0x38f2ff, alpha: 0.2 })
      .stroke({ color: 0x38f2ff, width: 3.5, alpha: 0.95 });
    this.collisionBoxDebug.rotation = this.getCollisionBoxRotation();
  }

  public syncVisuals(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
    orbitAngle = 0,
  ): void {
    this.lastOrbitAngle = orbitAngle;
    const screenX = centerX + (this.worldPosition.x - cameraX) * pixelsPerWorldUnit;
    const screenY = centerY + (this.worldPosition.y - cameraY) * pixelsPerWorldUnit;

    const spawnProgress = this.getSpawnProgress();
    const popScale = 0.4 + 0.6 * spawnProgress;
    const scale = (pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT) * popScale;

    this.view.visible = this.alive;
    this.view.position.set(screenX, screenY);
    this.view.scale.set(scale);

    const spriteRotation =
      orbitAngle +
      Math.PI * 0.5 +
      (this.definition.rotation * Math.PI) / 180;

    if (this.petalBackSprite) {
      this.petalBackSprite.rotation = spriteRotation;
    }

    if (this.petalSprite) {
      this.petalSprite.rotation = spriteRotation;
    }

    if (this.collisionBoxDebug) {
      this.collisionBoxDebug.rotation = orbitAngle + Math.PI * 0.5;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.petalBackSprite = null;
    this.petalSprite = null;
    this.fallbackBody = null;
    this.collisionBoxDebug = null;
    this.view.destroy({ children: true, texture: false });
  }
}

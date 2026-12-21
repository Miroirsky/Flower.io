import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import {
  computeRarityStarAnimation,
  getRarityStarTexture,
  preloadRarityStarTexture,
} from '../rendering/rarityStar';
import type { Vec2 } from '../utils/math';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

export class LootDrop {
  public readonly petalId: PetalTypeId;
  public readonly rarity: Rarity;
  public readonly view: Container;
  public readonly position: Vec2;

  private velocity: Vec2;
  private age = 0;
  private destroyed = false;
  private rarityStarSprite: Sprite | null = null;
  private rarityStarBaseScale = 1;

  constructor(
    petalId: PetalTypeId,
    rarity: Rarity,
    x: number,
    y: number,
    scatterAngle: number,
  ) {
    this.petalId = petalId;
    this.rarity = rarity;
    this.position = { x, y };

    const { scatterSpeedMin, scatterSpeedMax } = GAME_CONFIG.loot;
    const scatterSpeed =
      scatterSpeedMin + Math.random() * (scatterSpeedMax - scatterSpeedMin);
    this.velocity = {
      x: Math.cos(scatterAngle) * scatterSpeed,
      y: Math.sin(scatterAngle) * scatterSpeed,
    };

    this.view = new Container();
    this.view.visible = false;
    this.buildVisuals();
  }

  public update(deltaTime: number): void {
    this.age += deltaTime;

    // Quickly damp scatter impulse so the dropped tile settles neatly on the grass
    const damping = Math.exp(-GAME_CONFIG.loot.scatterDamping * deltaTime);
    this.position.x += this.velocity.x * deltaTime;
    this.position.y += this.velocity.y * deltaTime;
    this.velocity.x *= damping;
    this.velocity.y *= damping;
  }

  public syncVisuals(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const { bobAmplitude, bobSpeed, popDuration } = GAME_CONFIG.loot;
    const bobOffsetWorld = Math.sin(this.age * bobSpeed) * bobAmplitude;
    const screenX = centerX + (this.position.x - cameraX) * pixelsPerWorldUnit;
    const screenY =
      centerY + (this.position.y - cameraY + bobOffsetWorld) * pixelsPerWorldUnit;

    const popScale = popDuration > 0 ? Math.min(1, this.age / popDuration) : 1;
    this.view.visible = true;
    this.view.position.set(screenX, screenY);
    this.view.scale.set((pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT) * popScale);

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

  /** Rebuilds loot tile graphics from live PETAL_DEFINITIONS and RARITY_META. */
  public refreshVisuals(): boolean {
    if (!PETAL_DEFINITIONS[this.petalId] || !RARITY_META[this.rarity]) {
      return false;
    }
    this.rarityStarSprite = null;
    for (const child of this.view.removeChildren()) {
      child.destroy({ children: true });
    }
    this.buildVisuals();
    return true;
  }

  private buildVisuals(): void {
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const petalDef = PETAL_DEFINITIONS[this.petalId];
    const rarityMeta = RARITY_META[this.rarity];

    const half = GAME_CONFIG.loot.tileHalfSize * s;
    const size = half * 2;
    const border = half * 0.24;
    const cornerRadius = half * 0.28;

    const tileBg = new Graphics();

    // Mini rarity-colored square tile (matching florr.io dropped petal tiles)
    tileBg
      .roundRect(-half, -half, size, size, cornerRadius)
      .fill({ color: rarityMeta.cardBorderHex })
      .roundRect(
        -half + border,
        -half + border,
        size - border * 2,
        size - border * 2,
        cornerRadius * 0.6,
      )
      .fill({ color: rarityMeta.cardFillHex });

    // Petal ball icon centered inside tile
    const orbOuter = half * 0.48;
    const orbInner = half * 0.34;
    const orb = new Graphics();
    orb
      .circle(0, 0, orbOuter)
      .fill({ color: petalDef.outlineColor })
      .circle(0, 0, orbInner)
      .fill({ color: petalDef.fillColor });

    this.view.addChild(tileBg, orb);
    this.attachRarityStar(orbOuter, rarityMeta.cardBorderHex);
  }

  private attachRarityStar(orbOuter: number, tintHex: number): void {
    const tex = getRarityStarTexture();
    if (tex) {
      this.createRarityStarSprite(tex, orbOuter, tintHex);
      return;
    }

    void preloadRarityStarTexture().then((loaded) => {
      if (!loaded || this.destroyed || this.rarityStarSprite) {
        return;
      }
      this.createRarityStarSprite(loaded, orbOuter, tintHex);
    });
  }

  private createRarityStarSprite(
    texture: Texture,
    orbOuter: number,
    tintHex: number,
  ): void {
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.tint = tintHex;
    sprite.alpha = GAME_CONFIG.rarityStar.lootOpacity;

    const texMaxDim = Math.max(texture.width || 1, texture.height || 1);
    const targetDiameter =
      orbOuter * 2 * GAME_CONFIG.rarityStar.lootSizeMultiplier;
    this.rarityStarBaseScale = targetDiameter / texMaxDim;
    sprite.scale.set(this.rarityStarBaseScale);

    this.rarityStarSprite = sprite;
    // Place between tileBg (index 0) and petal orb (index 1)
    this.view.addChildAt(sprite, 1);
  }
}

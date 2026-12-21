import { Container, Graphics } from 'pixi.js';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import type { Vec2 } from '../utils/math';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

export class LootDrop {
  public readonly petalId: PetalTypeId;
  public readonly rarity: Rarity;
  public readonly view: Container;
  public readonly position: Vec2;

  private velocity: Vec2;
  private age = 0;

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
  }

  public destroy(): void {
    this.view.destroy({ children: true });
  }

  /** Rebuilds loot tile graphics from live PETAL_DEFINITIONS and RARITY_META. */
  public refreshVisuals(): boolean {
    if (!PETAL_DEFINITIONS[this.petalId] || !RARITY_META[this.rarity]) {
      return false;
    }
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

    const tile = new Graphics();

    // Mini rarity-colored square tile (matching florr.io dropped petal tiles)
    tile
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
    tile
      .circle(0, 0, orbOuter)
      .fill({ color: petalDef.outlineColor })
      .circle(0, 0, orbInner)
      .fill({ color: petalDef.fillColor });

    this.view.addChild(tile);
  }
}

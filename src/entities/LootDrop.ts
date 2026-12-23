import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { RARITY_META, type Rarity } from '../data/rarities';
import { GAME_CONFIG } from '../game/config';
import {
  getPetalBackSpriteTexture,
  getPetalSpriteTexture,
  preloadPetalSpriteTextures,
} from '../rendering/petalSprites';
import type { Vec2 } from '../utils/math';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

export type LootOwnerType = 'all' | 'player' | 'party';

export interface LootDropMetadata {
  readonly id?: number;
  readonly ownerType?: LootOwnerType;
  readonly ownerPlayerId?: string | null;
  readonly ownerPartyId?: string | null;
  readonly initialAge?: number;
  readonly scatterVelocityZero?: boolean;
}

let nextAutoLootId = 1;

export class LootDrop {
  public readonly id: number;
  public readonly petalId: PetalTypeId;
  public readonly rarity: Rarity;
  public readonly ownerType: LootOwnerType;
  public readonly ownerPlayerId: string | null;
  public readonly ownerPartyId: string | null;
  public readonly view: Container;
  public readonly position: Vec2;

  private velocity: Vec2;
  private age = 0;
  private destroyed = false;
  private iconAttached = false;

  constructor(
    petalId: PetalTypeId,
    rarity: Rarity,
    x: number,
    y: number,
    scatterAngle: number,
    meta: LootDropMetadata = {},
  ) {
    this.id = meta.id ?? nextAutoLootId++;
    this.petalId = petalId;
    this.rarity = rarity;
    this.ownerType = meta.ownerType ?? 'all';
    this.ownerPlayerId = meta.ownerPlayerId ?? null;
    this.ownerPartyId = meta.ownerPartyId ?? null;
    this.position = { x, y };
    this.age = meta.initialAge ?? 0;

    if (meta.scatterVelocityZero) {
      this.velocity = { x: 0, y: 0 };
    } else {
      const { scatterSpeedMin, scatterSpeedMax } = GAME_CONFIG.loot;
      const scatterSpeed =
        scatterSpeedMin + Math.random() * (scatterSpeedMax - scatterSpeedMin);
      this.velocity = {
        x: Math.cos(scatterAngle) * scatterSpeed,
        y: Math.sin(scatterAngle) * scatterSpeed,
      };
    }

    this.view = new Container();
    this.view.visible = false;
    this.buildVisuals();
  }

  public getAge(): number {
    return this.age;
  }

  public setAge(age: number): void {
    this.age = age;
  }

  /** Smoothly interpolates client-side loot drop position from host snapshots. */
  public applyNetworkPosition(x: number, y: number, age: number, deltaTime: number): void {
    const dt = Math.max(deltaTime, 0);
    const smooth = 1 - Math.exp(-18 * dt);
    const distSq = (x - this.position.x) ** 2 + (y - this.position.y) ** 2;
    if (distSq > 9) {
      this.position.x = x;
      this.position.y = y;
    } else {
      this.position.x += (x - this.position.x) * smooth;
      this.position.y += (y - this.position.y) * smooth;
    }
    this.age = Math.max(this.age + dt, age);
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
    this.destroyed = true;
    this.iconAttached = false;
    this.view.destroy({ children: true, texture: false });
  }

  /** Rebuilds loot tile graphics from live PETAL_DEFINITIONS and RARITY_META. */
  public refreshVisuals(): boolean {
    if (!PETAL_DEFINITIONS[this.petalId] || !RARITY_META[this.rarity]) {
      return false;
    }
    this.iconAttached = false;
    for (const child of this.view.removeChildren()) {
      child.destroy({ children: true, texture: false });
    }
    this.buildVisuals();
    return true;
  }

  private buildVisuals(): void {
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const rarityMeta = RARITY_META[this.rarity];

    const half = GAME_CONFIG.loot.tileHalfSize * s;
    const size = half * 2;
    const border = half * 0.24;
    const cornerRadius = half * 0.28;

    const tileBg = new Graphics();

    // Subtle cyan glow halo for shared party loot drops
    if (this.ownerType === 'party') {
      const glowPad = half * 0.18;
      tileBg
        .roundRect(
          -half - glowPad,
          -half - glowPad,
          size + glowPad * 2,
          size + glowPad * 2,
          cornerRadius * 1.2,
        )
        .fill({ color: 0x5ce1e6, alpha: 0.42 });
    }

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

    this.view.addChild(tileBg);

    const innerSize = size - border * 2;
    this.attachPetalIconSprites(innerSize, rarityMeta.cardBorderHex);
  }

  private attachPetalIconSprites(innerSize: number, backTintHex: number): void {
    const frontTex =
      getPetalSpriteTexture(this.petalId) ?? getPetalSpriteTexture('daisy');
    const backTex =
      getPetalBackSpriteTexture(this.petalId) ?? getPetalBackSpriteTexture('daisy');

    if (frontTex) {
      this.createPetalIconSprites(frontTex, backTex, innerSize, backTintHex);
      return;
    }

    void preloadPetalSpriteTextures().then(() => {
      if (this.destroyed || this.iconAttached) {
        return;
      }
      const loadedFront =
        getPetalSpriteTexture(this.petalId) ?? getPetalSpriteTexture('daisy');
      if (!loadedFront) {
        return;
      }
      const loadedBack =
        getPetalBackSpriteTexture(this.petalId) ?? getPetalBackSpriteTexture('daisy');
      this.createPetalIconSprites(loadedFront, loadedBack, innerSize, backTintHex);
    });
  }

  private createPetalIconSprites(
    frontTex: Texture,
    backTex: Texture | null,
    innerSize: number,
    backTintHex: number,
  ): void {
    const petalDef = PETAL_DEFINITIONS[this.petalId];
    if (!petalDef) {
      return;
    }

    this.iconAttached = true;
    const icon = petalDef.icon;
    const targetDim = innerSize * icon.size;
    const posX = icon.offsetX * innerSize;
    const posY = icon.offsetY * innerSize;
    const rotRad = (icon.rotation * Math.PI) / 180;

    if (backTex) {
      const backSprite = new Sprite(backTex);
      backSprite.anchor.set(0.5);
      backSprite.tint = backTintHex;
      const backMaxDim = Math.max(backTex.width || 1, backTex.height || 1);
      backSprite.scale.set(targetDim / backMaxDim);
      backSprite.position.set(posX, posY);
      backSprite.rotation = rotRad;
      this.view.addChild(backSprite);
    }

    const frontSprite = new Sprite(frontTex);
    frontSprite.anchor.set(0.5);
    const frontMaxDim = Math.max(frontTex.width || 1, frontTex.height || 1);
    frontSprite.scale.set(targetDim / frontMaxDim);
    frontSprite.position.set(posX, posY);
    frontSprite.rotation = rotRad;
    this.view.addChild(frontSprite);
  }
}

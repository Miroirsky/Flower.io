import type { Rarity } from './rarities';

export type PetalTypeId = 'sunflower' | 'rose';

export interface PetalDefinition {
  readonly id: PetalTypeId;
  readonly name: string;
  readonly rarity: Rarity;
  readonly damage: number;
  /** Respawn cooldown in seconds after being destroyed. */
  readonly cooldown: number;
  /** Collision and visual radius in world units. */
  readonly radius: number;
  /** Fill color of the petal orb (PixiJS hex). */
  readonly fillColor: number;
  /** Outline color of the petal orb (PixiJS hex). */
  readonly outlineColor: number;
  /** Fill color of the petal orb (CSS hex). */
  readonly fillCss: string;
  /** Outline color of the petal orb (CSS hex). */
  readonly outlineCss: string;
  /** Outline stroke width in world units. */
  readonly outlineWidth: number;
}

export const PETAL_DEFINITIONS: Record<PetalTypeId, PetalDefinition> = {
  sunflower: {
    id: 'sunflower',
    name: 'Sunflower',
    rarity: 'common',
    damage: 1,
    cooldown: 1,
    radius: 0.19,
    fillColor: 0xffdf3b,
    outlineColor: 0x2b2b2b,
    fillCss: '#ffdf3b',
    outlineCss: '#2b2b2b',
    outlineWidth: 0.055,
  },
  rose: {
    id: 'rose',
    name: 'Rose',
    rarity: 'unusual',
    damage: 0.5,
    cooldown: 0.33,
    radius: 0.19,
    fillColor: 0xe64545,
    outlineColor: 0x2b2b2b,
    fillCss: '#e64545',
    outlineCss: '#2b2b2b',
    outlineWidth: 0.055,
  },
};

import { Texture } from 'pixi.js';
import rarityStarUrl from '../../assets/Rarity-Star.png';
import { GAME_CONFIG } from '../game/config';

/** Bundled URL (or inlined data URI) for assets/Rarity-Star.png. */
export const RARITY_STAR_IMAGE_URL: string = rarityStarUrl;

let cachedTexture: Texture | null = null;
let loadPromise: Promise<Texture | null> | null = null;

/**
 * Preloads assets/Rarity-Star.png into a shared PixiJS Texture.
 * Uses HTMLImageElement so it works identically on dev server, GitHub Pages, and standalone file:// HTML.
 */
export function preloadRarityStarTexture(): Promise<Texture | null> {
  if (cachedTexture) {
    return Promise.resolve(cachedTexture);
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = new Promise<Texture | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        cachedTexture = Texture.from(img);
        resolve(cachedTexture);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = RARITY_STAR_IMAGE_URL;
  });

  return loadPromise;
}

/** Returns the cached PixiJS Texture if already loaded, or null while still loading. */
export function getRarityStarTexture(): Texture | null {
  return cachedTexture;
}

/**
 * Computes the current rotation (radians) and pulse scale multiplier for the rarity star
 * at the given timestamp in seconds.
 */
export function computeRarityStarAnimation(timeSec: number): {
  rotation: number;
  pulseScale: number;
} {
  const cfg = GAME_CONFIG.rarityStar;
  const rotation = (timeSec * cfg.rotationSpeedRadPerSec) % (Math.PI * 2);

  const pulseDuration = cfg.pulseDurationSec;
  const wave =
    pulseDuration > 0
      ? 0.5 + 0.5 * Math.sin((timeSec / pulseDuration) * Math.PI * 2)
      : 0.5;
  const pulseScale =
    cfg.pulseMinScale + (cfg.pulseMaxScale - cfg.pulseMinScale) * wave;

  return { rotation, pulseScale };
}

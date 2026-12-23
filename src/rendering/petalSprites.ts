import { Texture } from 'pixi.js';
import daisyUrl from '../../assets/Petals/Daisy.png';
import roseUrl from '../../assets/Petals/Rose.png';
import sunflowerUrl from '../../assets/Petals/Sunflower.png';

const PETAL_SPRITE_URLS: Readonly<Record<string, string>> = {
  sunflower: sunflowerUrl,
  rose: roseUrl,
  daisy: daisyUrl,
  custom_petal: daisyUrl,
};

const cachedTextures = new Map<string, Texture>();
let loadPromise: Promise<void> | null = null;

function normalizePetalKey(petalId: string): string {
  return petalId.trim().toLowerCase();
}

function loadImageTexture(url: string): Promise<Texture | null> {
  return new Promise<Texture | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(Texture.from(img));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = url;
  });
}

/** Returns true if the given petal type has a dedicated image asset. */
export function hasPetalSpriteAsset(petalId: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    PETAL_SPRITE_URLS,
    normalizePetalKey(petalId),
  );
}

/** Returns the bundled URL (or inlined data URI) for a petal sprite asset, or null if none. */
export function getPetalSpriteUrl(petalId: string): string | null {
  return PETAL_SPRITE_URLS[normalizePetalKey(petalId)] ?? null;
}

/**
 * Preloads all petal sprite image assets into shared PixiJS Textures.
 * Uses HTMLImageElement so it works identically on dev server, GitHub Pages, and standalone file:// HTML.
 */
export function preloadPetalSpriteTextures(): Promise<void> {
  if (loadPromise) {
    return loadPromise;
  }

  const entries = Object.entries(PETAL_SPRITE_URLS);
  const urlPromises = new Map<string, Promise<Texture | null>>();
  loadPromise = Promise.all(
    entries.map(async ([key, url]) => {
      let texPromise = urlPromises.get(url);
      if (!texPromise) {
        texPromise = loadImageTexture(url);
        urlPromises.set(url, texPromise);
      }
      const tex = await texPromise;
      if (tex) {
        cachedTextures.set(key, tex);
      }
    }),
  ).then(() => undefined);

  return loadPromise;
}

/** Returns the cached PixiJS Texture for a petal type, or null if unavailable/still loading. */
export function getPetalSpriteTexture(petalId: string): Texture | null {
  return cachedTextures.get(normalizePetalKey(petalId)) ?? null;
}

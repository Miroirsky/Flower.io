import { Texture } from 'pixi.js';
import daisyUrl from '../../assets/Petals/Daisy.png';
import daisyBackUrl from '../../assets/Petals/DaisyBack.png';
import roseUrl from '../../assets/Petals/Rose.png';
import roseBackUrl from '../../assets/Petals/RoseBack.png';
import sunflowerUrl from '../../assets/Petals/Sunflower.png';
import sunflowerBackUrl from '../../assets/Petals/SunflowerBack.png';

const PETAL_SPRITE_URLS: Readonly<Record<string, string>> = {
  sunflower: sunflowerUrl,
  rose: roseUrl,
  daisy: daisyUrl,
  custom_petal: daisyUrl,
};

const PETAL_BACK_SPRITE_URLS: Readonly<Record<string, string>> = {
  sunflower: sunflowerBackUrl,
  rose: roseBackUrl,
  daisy: daisyBackUrl,
  custom_petal: daisyBackUrl,
};

const cachedTextures = new Map<string, Texture>();
const cachedBackTextures = new Map<string, Texture>();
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

/** Returns the bundled URL (or inlined data URI) for a petal back sprite asset, or null if none. */
export function getPetalBackSpriteUrl(petalId: string): string | null {
  return PETAL_BACK_SPRITE_URLS[normalizePetalKey(petalId)] ?? null;
}

/**
 * Preloads all petal front and back sprite image assets into shared PixiJS Textures.
 * Uses HTMLImageElement so it works identically on dev server, GitHub Pages, and standalone file:// HTML.
 */
export function preloadPetalSpriteTextures(): Promise<void> {
  if (loadPromise) {
    return loadPromise;
  }

  const urlPromises = new Map<string, Promise<Texture | null>>();
  const getOrLoad = (url: string): Promise<Texture | null> => {
    let p = urlPromises.get(url);
    if (!p) {
      p = loadImageTexture(url);
      urlPromises.set(url, p);
    }
    return p;
  };

  const frontLoads = Object.entries(PETAL_SPRITE_URLS).map(async ([key, url]) => {
    const tex = await getOrLoad(url);
    if (tex) {
      cachedTextures.set(key, tex);
    }
  });

  const backLoads = Object.entries(PETAL_BACK_SPRITE_URLS).map(async ([key, url]) => {
    const tex = await getOrLoad(url);
    if (tex) {
      cachedBackTextures.set(key, tex);
    }
  });

  loadPromise = Promise.all([...frontLoads, ...backLoads]).then(() => undefined);
  return loadPromise;
}

/** Returns the cached PixiJS Texture for a petal type, or null if unavailable/still loading. */
export function getPetalSpriteTexture(petalId: string): Texture | null {
  return cachedTextures.get(normalizePetalKey(petalId)) ?? null;
}

/** Returns the cached PixiJS Texture for a petal's rarity back silhouette, or null if unavailable/still loading. */
export function getPetalBackSpriteTexture(petalId: string): Texture | null {
  return cachedBackTextures.get(normalizePetalKey(petalId)) ?? null;
}

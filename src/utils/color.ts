/**
 * Converts a CSS hex color string (e.g. "#1ea761" or "#fff") into a 24-bit integer
 * suitable for PixiJS fill/stroke colors (e.g. 0x1ea761).
 */
export function hexToNumber(hex: string): number {
  const cleaned = hex.trim().replace(/^#/, '');
  const expanded =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned.slice(0, 6);
  const parsed = Number.parseInt(expanded, 16);
  return Number.isNaN(parsed) ? 0x000000 : parsed;
}

/**
 * Converts a CSS hex color string into a normalized [r, g, b] tuple in [0, 1]
 * suitable for WebGL shader uniforms.
 */
export function hexToNormalizedRgb(hex: string): readonly [number, number, number] {
  const num = hexToNumber(hex);
  const r = ((num >> 16) & 0xff) / 255;
  const g = ((num >> 8) & 0xff) / 255;
  const b = (num & 0xff) / 255;
  return [r, g, b] as const;
}

precision highp float;

varying vec2 vUV;

uniform sampler2D uMapTexture;
uniform vec2 uViewportSize;
uniform vec2 uCameraOffset;
uniform float uPixelsPerWorldUnit;
uniform float uMapGridSize;
uniform float uMapTileSize;
uniform float uMapHalfSize;
uniform vec3 uBaseColor;
uniform vec3 uDarkTone;
uniform vec3 uLightTone;

// Deterministic 2D -> 1D hash without sine precision artifacts
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Deterministic 2D -> 2D hash
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Classic 2D Gradient Perlin Noise with quintic fade (returns roughly [-1, 1])
vec2 perlinGrad(vec2 cell) {
  float angle = hash12(cell) * 6.2831853;
  return vec2(cos(angle), sin(angle));
}

float perlin2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  // Quintic interpolation curve for C2-continuous smooth borders
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float n00 = dot(perlinGrad(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
  float n10 = dot(perlinGrad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float n01 = dot(perlinGrad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float n11 = dot(perlinGrad(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));

  return mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y) * 1.41421356;
}

// Multi-octave Perlin FBM for natural procedural tile borders
float fbmPerlin(vec2 p) {
  float v = 0.0;
  v += 0.60 * perlin2D(p);
  v += 0.28 * perlin2D(p * 2.07 + vec2(13.7, 29.4));
  v += 0.12 * perlin2D(p * 4.13 + vec2(41.2, 7.8));
  return v;
}

// Smooth 2D value noise for subtle meadow/dirt atmospheric variation
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash12(i + vec2(0.0, 0.0));
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec2 organicLayer(
  vec2 worldPos,
  float cellSize,
  float layerSeed,
  float spawnChance,
  float minRadius,
  float maxRadius,
  float maxOpacity
) {
  vec2 p = rot2(layerSeed * 1.6180339) * worldPos + vec2(layerSeed * 137.5, layerSeed * 293.1);
  vec2 gridPos = p / cellSize;
  vec2 cellId = floor(gridPos);

  float darkAccum = 0.0;
  float lightAccum = 0.0;

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 neighbor = cellId + vec2(float(x), float(y));
      vec2 seedVec = neighbor + vec2(layerSeed * 19.31, layerSeed * 47.17);

      float presence = hash12(seedVec + vec2(1.7, 9.2));
      if (presence > spawnChance) {
        continue;
      }

      vec2 jitter = hash22(seedVec + vec2(5.3, 2.8));
      vec2 center = neighbor + 0.12 + 0.76 * jitter;
      vec2 diff = gridPos - center;

      float angle = hash12(seedVec + vec2(11.4, 3.1)) * 6.2831853;
      vec2 local = rot2(angle) * diff;
      float stretch = mix(0.72, 1.32, hash12(seedVec + vec2(7.9, 14.6)));
      local.x *= stretch;
      local.y /= stretch;

      float dist = length(local);
      float theta = atan(local.y, local.x);

      float phase1 = hash12(seedVec + vec2(21.1, 6.4)) * 6.2831853;
      float phase2 = hash12(seedVec + vec2(3.8, 18.9)) * 6.2831853;
      float wobble =
        0.09 * sin(theta * 2.0 + phase1) +
        0.06 * sin(theta * 3.0 + phase2);

      float radius = mix(minRadius, maxRadius, hash12(seedVec + vec2(13.2, 8.7)));
      float organicRadius = radius * (1.0 + wobble);

      float feather = organicRadius * mix(0.28, 0.52, hash12(seedVec + vec2(4.1, 27.3)));
      float mask = smoothstep(organicRadius + feather, organicRadius - feather * 0.45, dist);

      float opacity = mix(0.35, 1.0, hash12(seedVec + vec2(16.5, 12.1))) * maxOpacity;
      float isLight = step(0.48, hash12(seedVec + vec2(29.4, 5.2)));

      float contribution = mask * opacity;
      lightAccum += contribution * isLight;
      darkAccum += contribution * (1.0 - isLight);
    }
  }

  return vec2(darkAccum, lightAccum);
}

// Returns 0.0 = grass, 1.0 = rock, 2.0 = bush (out-of-bounds = 3.0 boundary wall)
float sampleMapTile(vec2 cell) {
  if (
    cell.x < 0.0 ||
    cell.x >= uMapGridSize ||
    cell.y < 0.0 ||
    cell.y >= uMapGridSize
  ) {
    return 3.0;
  }
  vec2 uv = (cell + 0.5) / uMapGridSize;
  float r = texture2D(uMapTexture, uv).r;
  if (r > 0.75) {
    return 2.0;
  }
  if (r > 0.25) {
    return 1.0;
  }
  return 0.0;
}

/**
 * Exact signed distance (in world units) to tiles matching targetType (1.0 = rock, 2.0 = bush).
 * Positive inside the tile region, negative outside.
 */
float computeTileTypeSdf(vec2 worldPos, float targetType) {
  vec2 tileCoord = (worldPos + uMapHalfSize) / uMapTileSize;
  vec2 cell = floor(tileCoord);
  vec2 f = fract(tileCoord);

  bool isTarget = abs(sampleMapTile(cell) - targetType) < 0.25;
  float minDist = 2.0;

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      vec2 nCell = cell + vec2(float(dx), float(dy));
      bool nIsTarget = abs(sampleMapTile(nCell) - targetType) < 0.25;
      if (nIsTarget != isTarget) {
        vec2 boxMin = vec2(float(dx), float(dy));
        vec2 boxMax = boxMin + 1.0;
        vec2 d = max(max(boxMin - f, f - boxMax), 0.0);
        minDist = min(minDist, length(d));
      }
    }
  }

  return (isTarget ? minDist : -minDist) * uMapTileSize;
}

vec3 evalMeadow(vec2 worldPos) {
  float broadNoise = valueNoise(worldPos * 0.145 + vec2(17.3, 41.9));
  float midNoise = valueNoise(worldPos * 0.39 + vec2(83.1, 12.4));
  float ambientShift = (broadNoise * 0.65 + midNoise * 0.35 - 0.5) * 0.14;

  vec3 color = uBaseColor;
  color = mix(color, uLightTone, max(ambientShift, 0.0));
  color = mix(color, uDarkTone, max(-ambientShift, 0.0));

  vec2 layer1 = organicLayer(worldPos, 4.04, 1.0, 0.62, 0.18, 0.36, 0.22);
  vec2 layer2 = organicLayer(worldPos, 2.54, 2.0, 0.58, 0.15, 0.32, 0.20);
  vec2 layer3 = organicLayer(worldPos, 1.62, 3.0, 0.52, 0.14, 0.29, 0.17);
  vec2 layer4 = organicLayer(worldPos, 1.04, 4.0, 0.44, 0.12, 0.24, 0.13);

  float totalDark = clamp(layer1.x + layer2.x + layer3.x + layer4.x, 0.0, 0.45);
  float totalLight = clamp(layer1.y + layer2.y + layer3.y + layer4.y, 0.0, 0.45);

  color = mix(color, uDarkTone, totalDark);
  color = mix(color, uLightTone, totalLight);
  return color;
}

vec3 evalDirt(vec2 worldPos) {
  vec3 dirtBase = vec3(0.47, 0.33, 0.21);
  vec3 dirtDark = vec3(0.35, 0.23, 0.14);
  vec3 dirtLight = vec3(0.58, 0.42, 0.28);

  float broadNoise = valueNoise(worldPos * 0.22 + vec2(31.7, 19.2));
  float midNoise = valueNoise(worldPos * 0.65 + vec2(11.4, 72.8));
  float ambientShift = (broadNoise * 0.6 + midNoise * 0.4 - 0.5) * 0.18;

  vec3 color = dirtBase;
  color = mix(color, dirtLight, max(ambientShift, 0.0));
  color = mix(color, dirtDark, max(-ambientShift, 0.0));

  vec2 pebbles1 = organicLayer(worldPos, 2.2, 11.0, 0.56, 0.12, 0.28, 0.24);
  vec2 pebbles2 = organicLayer(worldPos, 1.15, 17.0, 0.48, 0.10, 0.22, 0.20);

  float totalDark = clamp(pebbles1.x + pebbles2.x, 0.0, 0.42);
  float totalLight = clamp(pebbles1.y + pebbles2.y, 0.0, 0.36);

  color = mix(color, dirtDark, totalDark);
  color = mix(color, dirtLight, totalLight);
  return color;
}

vec3 evalRockSurface(vec2 worldPos, float rockWallSdf, float rockTopSdf) {
  vec3 wallOutline = vec3(0.24, 0.15, 0.09);
  vec3 wallColor = vec3(0.38, 0.25, 0.15);
  vec3 topBorder = vec3(0.46, 0.32, 0.20);
  vec3 topColor = vec3(0.58, 0.42, 0.28);
  vec3 topLight = vec3(0.67, 0.51, 0.35);

  float grain = perlin2D(worldPos * 0.85 + vec2(5.1, 29.7)) * 0.5;
  vec2 speckles = organicLayer(worldPos, 1.85, 23.0, 0.46, 0.11, 0.24, 0.16);

  // Dark brown rock walls
  vec3 wall = wallColor + grain * 0.045;
  wall = mix(wall, wallOutline, speckles.x * 0.65);
  wall = mix(wall, wallOutline, 1.0 - smoothstep(0.18, 0.46, rockWallSdf));

  // Lighter brown rock top (inset from outer wall with organic Perlin edge)
  float topMask = smoothstep(-0.10, 0.12, rockTopSdf);
  vec3 top = topColor + grain * 0.05;
  top = mix(top, topBorder, speckles.x * 0.45);
  top = mix(top, topLight, speckles.y * 0.55);
  // Subtle rim along the edge of the lighter top
  top = mix(top, topBorder, (1.0 - smoothstep(0.10, 0.38, rockTopSdf)) * 0.75);

  return mix(wall, top, topMask);
}

vec3 evalBoundaryWall(vec2 worldPos, float boundaryDist) {
  vec3 outerBase = vec3(0.28, 0.19, 0.12);
  vec3 outerDark = vec3(0.21, 0.14, 0.09);
  vec3 outerLight = vec3(0.35, 0.24, 0.16);

  float grain = perlin2D(worldPos * 0.45 + vec2(41.2, 9.8)) * 0.5;
  vec2 speckles = organicLayer(worldPos, 2.4, 31.0, 0.5, 0.14, 0.3, 0.2);

  vec3 color = outerBase + grain * 0.04;
  color = mix(color, outerDark, speckles.x * 0.7);
  color = mix(color, outerLight, speckles.y * 0.5);

  float borderRim = 1.0 - smoothstep(0.0, 0.55, boundaryDist);
  return mix(color, outerDark * 0.75, borderRim * 0.8);
}

void main() {
  // Center-anchored world coordinates in world units (1 unit = 1 player diameter)
  vec2 worldPos =
    ((vUV - 0.5) * uViewportSize) / max(uPixelsPerWorldUnit, 0.0001) + uCameraOffset;

  // Procedural Perlin-warped outer 640x640 arena boundary
  float rawOutside = max(
    max(-worldPos.x - uMapHalfSize, worldPos.x - uMapHalfSize),
    max(-worldPos.y - uMapHalfSize, worldPos.y - uMapHalfSize)
  );
  float boundaryNoise = fbmPerlin(worldPos * 0.28 + vec2(51.2, 17.8)) * 0.75;
  float boundaryDist = rawOutside + boundaryNoise;
  float outsideMask = smoothstep(-0.10, 0.12, boundaryDist);

  // Base meadow grass
  vec3 color = evalMeadow(worldPos);

  // Procedural Perlin-bordered dirt underneath Bush tiles (matches mapOverlay.frag exactly)
  float bushBaseSdf = computeTileTypeSdf(worldPos, 2.0);
  float bushPerlin = fbmPerlin(worldPos * 0.32 + vec2(17.4, 63.1)) * 1.35;
  float bushSdf = bushBaseSdf + bushPerlin;
  if (bushSdf > -0.45) {
    float dirtMask = smoothstep(-0.35, 0.28, bushSdf);
    color = mix(color, evalDirt(worldPos), dirtMask);
  }

  // Procedural Perlin-bordered Rock tiles (dark brown walls + lighter brown inset top)
  float rockBaseSdf = computeTileTypeSdf(worldPos, 1.0);
  float rockPerlin = fbmPerlin(worldPos * 0.36 + vec2(71.3, 23.9)) * 0.72;
  float rockWallSdf = rockBaseSdf + rockPerlin;
  if (rockWallSdf > -0.25) {
    // Shift top slightly upward (-Y) so the bottom rock wall appears thicker (2.5D look)
    float rockTopBaseSdf = computeTileTypeSdf(worldPos + vec2(0.0, 0.45), 1.0);
    float topPerlin = fbmPerlin(worldPos * 0.42 + vec2(19.6, 87.2)) * 0.48;
    float rockTopSdf = rockTopBaseSdf - 1.35 + topPerlin;

    float rockMask = smoothstep(-0.10, 0.12, rockWallSdf);
    color = mix(color, evalRockSurface(worldPos, rockWallSdf, rockTopSdf), rockMask);
  }

  // Blend in procedural outer boundary wall at the edge of the 640x640 map
  if (outsideMask > 0.001) {
    color = mix(color, evalBoundaryWall(worldPos, max(boundaryDist, 0.0)), outsideMask);
  }

  gl_FragColor = vec4(color, 1.0);
}

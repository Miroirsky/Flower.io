precision highp float;

varying vec2 vUV;

uniform sampler2D uMapTexture;
uniform vec2 uViewportSize;
uniform vec2 uCameraOffset;
uniform float uPixelsPerWorldUnit;
uniform float uMapGridSize;
uniform float uMapTileSize;
uniform float uMapHalfSize;
uniform vec2 uPlayerWorldPos;
uniform float uRevealStrength;
uniform float uRevealRadius;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Classic 2D Gradient Perlin Noise with quintic fade (matches background.frag)
vec2 perlinGrad(vec2 cell) {
  float angle = hash12(cell) * 6.2831853;
  return vec2(cos(angle), sin(angle));
}

float perlin2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float n00 = dot(perlinGrad(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
  float n10 = dot(perlinGrad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float n01 = dot(perlinGrad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float n11 = dot(perlinGrad(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));

  return mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y) * 1.41421356;
}

float fbmPerlin(vec2 p) {
  float v = 0.0;
  v += 0.60 * perlin2D(p);
  v += 0.28 * perlin2D(p * 2.07 + vec2(13.7, 29.4));
  v += 0.12 * perlin2D(p * 4.13 + vec2(41.2, 7.8));
  return v;
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec2 leafClusterLayer(
  vec2 worldPos,
  float cellSize,
  float layerSeed,
  float spawnChance,
  float minRadius,
  float maxRadius,
  float maxOpacity
) {
  vec2 p = rot2(layerSeed * 1.6180339) * worldPos + vec2(layerSeed * 121.3, layerSeed * 257.7);
  vec2 gridPos = p / cellSize;
  vec2 cellId = floor(gridPos);

  float darkAccum = 0.0;
  float lightAccum = 0.0;

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 neighbor = cellId + vec2(float(x), float(y));
      vec2 seedVec = neighbor + vec2(layerSeed * 23.17, layerSeed * 41.83);

      if (hash12(seedVec + vec2(2.3, 8.1)) > spawnChance) {
        continue;
      }

      vec2 jitter = hash22(seedVec + vec2(4.9, 3.1));
      vec2 center = neighbor + 0.14 + 0.72 * jitter;
      vec2 diff = gridPos - center;

      float dist = length(diff);
      float theta = atan(diff.y, diff.x);
      float phase = hash12(seedVec + vec2(14.2, 7.6)) * 6.2831853;
      float wobble = 0.14 * sin(theta * 3.0 + phase) + 0.08 * sin(theta * 5.0 - phase);

      float radius = mix(minRadius, maxRadius, hash12(seedVec + vec2(9.1, 16.4)));
      float leafRadius = radius * (1.0 + wobble);
      float feather = leafRadius * 0.32;
      float mask = smoothstep(leafRadius + feather, leafRadius - feather * 0.4, dist);

      float opacity = mix(0.45, 1.0, hash12(seedVec + vec2(19.4, 11.2))) * maxOpacity;
      float isLight = step(0.46, hash12(seedVec + vec2(27.1, 4.3)));

      float contrib = mask * opacity;
      lightAccum += contrib * isLight;
      darkAccum += contrib * (1.0 - isLight);
    }
  }

  return vec2(darkAccum, lightAccum);
}

float sampleTileType(vec2 cell) {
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
  if (r > 0.75) return 2.0;
  if (r > 0.25) return 1.0;
  return 0.0;
}

float computeTileTypeSdf(vec2 worldPos, float targetType) {
  vec2 tileCoord = (worldPos + uMapHalfSize) / uMapTileSize;
  vec2 cell = floor(tileCoord);
  vec2 f = fract(tileCoord);

  bool isTarget = abs(sampleTileType(cell) - targetType) < 0.25;
  float minDist = 2.0;

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      vec2 nCell = cell + vec2(float(dx), float(dy));
      bool nIsTarget = abs(sampleTileType(nCell) - targetType) < 0.25;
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

void main() {
  vec2 worldPos =
    ((vUV - 0.5) * uViewportSize) / max(uPixelsPerWorldUnit, 0.0001) + uCameraOffset;

  // Exact same Perlin-perturbed SDF as background.frag so canopy & dirt borders match seamlessly
  float bushBaseSdf = computeTileTypeSdf(worldPos, 2.0);
  float bushPerlin = fbmPerlin(worldPos * 0.32 + vec2(17.4, 63.1)) * 1.35;
  float bushSdf = bushBaseSdf + bushPerlin;

  float edgeAlpha = smoothstep(-0.14, 0.14, bushSdf);
  if (edgeAlpha <= 0.002) {
    discard;
  }

  // Keep bush canopy cleanly tucked against neighboring Perlin-curved rock walls
  float rockBaseSdf = computeTileTypeSdf(worldPos, 1.0);
  float rockPerlin = fbmPerlin(worldPos * 0.36 + vec2(71.3, 23.9)) * 0.72;
  float rockWallSdf = rockBaseSdf + rockPerlin;
  edgeAlpha *= 1.0 - smoothstep(-0.10, 0.12, rockWallSdf);
  if (edgeAlpha <= 0.002) {
    discard;
  }

  // Rich dark-green bush foliage colors
  vec3 bushBase = vec3(0.075, 0.425, 0.225);
  vec3 bushDark = vec3(0.043, 0.285, 0.148);
  vec3 bushLight = vec3(0.125, 0.545, 0.305);
  vec3 bushRim = vec3(0.032, 0.220, 0.115);

  float canopyNoise = perlin2D(worldPos * 0.55 + vec2(7.3, 19.8)) * 0.5;
  vec3 color = bushBase + canopyNoise * 0.05;

  vec2 leaves1 = leafClusterLayer(worldPos, 2.35, 5.0, 0.68, 0.24, 0.42, 0.34);
  vec2 leaves2 = leafClusterLayer(worldPos, 1.35, 9.0, 0.62, 0.20, 0.36, 0.28);

  color = mix(color, bushDark, clamp(leaves1.x + leaves2.x, 0.0, 0.55));
  color = mix(color, bushLight, clamp(leaves1.y + leaves2.y, 0.0, 0.45));

  // Darker organic leafy outline along the Perlin-curved bush border
  float rimMask = 1.0 - smoothstep(0.20, 0.95, bushSdf);
  color = mix(color, bushRim, rimMask * 0.68);

  float alpha = edgeAlpha;

  // Player proximity reveal shader: when the player enters a bush, part the foliage
  // in an organic Perlin-modulated circle around the player
  if (uRevealStrength > 0.001) {
    vec2 diff = worldPos - uPlayerWorldPos;
    float dist = length(diff);
    float edgeNoise = fbmPerlin(worldPos * 0.62 + vec2(3.1, 14.7)) * 0.72;
    float noisyDist = dist + edgeNoise;

    float cutout = 1.0 - smoothstep(uRevealRadius - 1.15, uRevealRadius + 0.35, noisyDist);
    alpha *= 1.0 - cutout * uRevealStrength;
  }

  if (alpha <= 0.002) {
    discard;
  }

  // Output premultiplied alpha for PixiJS default WebGL blending
  gl_FragColor = vec4(color * alpha, alpha);
}

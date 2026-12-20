precision highp float;

varying vec2 vUV;

uniform vec2 uViewportSize;
uniform vec2 uCameraOffset;
uniform float uWorldScale;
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

// Smooth 2D value noise for very subtle large-scale meadow variation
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

/**
 * Evaluates one procedural layer of scattered organic shapes.
 * Returns vec2(darkAccum, lightAccum) representing soft alpha weights.
 */
vec2 organicLayer(
  vec2 worldPos,
  float cellSize,
  float layerSeed,
  float spawnChance,
  float minRadius,
  float maxRadius,
  float maxOpacity
) {
  // Rotate and offset each layer by non-harmonic values to eliminate grid repetition
  vec2 p = rot2(layerSeed * 1.6180339) * worldPos + vec2(layerSeed * 137.5, layerSeed * 293.1);
  vec2 gridPos = p / cellSize;
  vec2 cellId = floor(gridPos);

  float darkAccum = 0.0;
  float lightAccum = 0.0;

  // Check 3x3 neighboring cells so organic shapes cross cell borders seamlessly
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 neighbor = cellId + vec2(float(x), float(y));
      vec2 seedVec = neighbor + vec2(layerSeed * 19.31, layerSeed * 47.17);

      float presence = hash12(seedVec + vec2(1.7, 9.2));
      if (presence > spawnChance) {
        continue;
      }

      // Jittered center inside the cell
      vec2 jitter = hash22(seedVec + vec2(5.3, 2.8));
      vec2 center = neighbor + 0.12 + 0.76 * jitter;
      vec2 diff = gridPos - center;

      // Random rotation and mild elongation for natural pebble/leaf-like silhouettes
      float angle = hash12(seedVec + vec2(11.4, 3.1)) * 6.2831853;
      vec2 local = rot2(angle) * diff;
      float stretch = mix(0.72, 1.32, hash12(seedVec + vec2(7.9, 14.6)));
      local.x *= stretch;
      local.y /= stretch;

      float dist = length(local);
      float theta = atan(local.y, local.x);

      // Subtle organic irregularity on the boundary
      float phase1 = hash12(seedVec + vec2(21.1, 6.4)) * 6.2831853;
      float phase2 = hash12(seedVec + vec2(3.8, 18.9)) * 6.2831853;
      float wobble =
        0.09 * sin(theta * 2.0 + phase1) +
        0.06 * sin(theta * 3.0 + phase2);

      float radius = mix(minRadius, maxRadius, hash12(seedVec + vec2(13.2, 8.7)));
      float organicRadius = radius * (1.0 + wobble);

      // Soft, feathered edge falloff
      float feather = organicRadius * mix(0.28, 0.52, hash12(seedVec + vec2(4.1, 27.3)));
      float mask = smoothstep(organicRadius + feather, organicRadius - feather * 0.45, dist);

      // Random opacity and light/dark tone selection
      float opacity = mix(0.35, 1.0, hash12(seedVec + vec2(16.5, 12.1))) * maxOpacity;
      float isLight = step(0.48, hash12(seedVec + vec2(29.4, 5.2)));

      float contribution = mask * opacity;
      lightAccum += contribution * isLight;
      darkAccum += contribution * (1.0 - isLight);
    }
  }

  return vec2(darkAccum, lightAccum);
}

void main() {
  // Center-anchored world coordinates scaled dynamically to the viewport
  vec2 worldPos = ((vUV - 0.5) * uViewportSize) / max(uWorldScale, 0.0001) + uCameraOffset;

  // Very subtle broad atmospheric variation across the meadow
  float broadNoise = valueNoise(worldPos * 0.0028 + vec2(17.3, 41.9));
  float midNoise = valueNoise(worldPos * 0.0075 + vec2(83.1, 12.4));
  float ambientShift = (broadNoise * 0.65 + midNoise * 0.35 - 0.5) * 0.14;

  vec3 color = uBaseColor;
  color = mix(color, uLightTone, max(ambientShift, 0.0));
  color = mix(color, uDarkTone, max(-ambientShift, 0.0));

  // Four non-harmonic layers of organic shapes varying in scale, density and opacity
  vec2 layer1 = organicLayer(worldPos, 210.0, 1.0, 0.62, 0.18, 0.36, 0.22);
  vec2 layer2 = organicLayer(worldPos, 132.0, 2.0, 0.58, 0.15, 0.32, 0.20);
  vec2 layer3 = organicLayer(worldPos, 84.0,  3.0, 0.52, 0.14, 0.29, 0.17);
  vec2 layer4 = organicLayer(worldPos, 54.0,  4.0, 0.44, 0.12, 0.24, 0.13);

  float totalDark = clamp(layer1.x + layer2.x + layer3.x + layer4.x, 0.0, 0.45);
  float totalLight = clamp(layer1.y + layer2.y + layer3.y + layer4.y, 0.0, 0.45);

  color = mix(color, uDarkTone, totalDark);
  color = mix(color, uLightTone, totalLight);

  gl_FragColor = vec4(color, 1.0);
}

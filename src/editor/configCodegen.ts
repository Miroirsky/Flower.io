import {
  ENEMY_HIT_FLASH_DURATION,
  ENEMY_HP_BAR_BG_COLOR,
  ENEMY_HP_BAR_BORDER,
  ENEMY_HP_BAR_FILL_COLOR,
  ENEMY_HP_BAR_HEIGHT,
  ENEMY_HP_BAR_WIDTH,
  ENEMY_TURN_SMOOTHING,
} from '../../values/enemies';
import {
  PETAL_BAR_SLOT_COUNT,
  PETAL_ORBIT_RADIUS,
  PETAL_RESPAWN_POP_DURATION,
  PETAL_ROTATION_SPEED_DEG_PER_SEC,
  STARTING_EQUIPPED_PETALS,
  STARTING_INVENTORY_PETALS,
} from '../../values/petals';
import {
  ENEMY_RARITY_DROP_WEIGHT_DIVISOR,
  ENEMY_RARITY_HP_MULTIPLIER,
  ENEMY_RARITY_SIZE_MULTIPLIER,
} from '../../values/rarities';
import { MAP_GRID_SIZE, MAP_TILE_SIZE } from '../../values/map';
import type { GameConfigSnapshot } from '../data/configStore';

export type ValueConfigFileName =
  | 'rarities.ts'
  | 'petals.ts'
  | 'enemies.ts'
  | 'map.ts';

export interface GeneratedValueFile {
  readonly fileName: ValueConfigFileName;
  readonly repoPath: string;
  readonly content: string;
}

function escapeSingleQuotes(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
}

function formatKey(key: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)
    ? key
    : `'${escapeSingleQuotes(key)}'`;
}

function formatNum(value: number): string {
  const rounded = Math.round(value * 100000) / 100000;
  return String(rounded);
}

export function generateRaritiesTs(snapshot: GameConfigSnapshot): string {
  const progression = snapshot.rarities.progression;
  const displayOrder = [...progression].reverse();

  const lines: string[] = [
    '// Rarity system: order, spawn/drop odds weights (1 in W), damage multipliers, crafting progression/chances, and colors shared across the entire game.',
    '',
    `export const DEFAULT_PETAL_RARITY = '${escapeSingleQuotes(snapshot.rarities.defaultRarity)}' as const;`,
    '',
    `export const ENEMY_RARITY_DROP_WEIGHT_DIVISOR = ${formatNum(ENEMY_RARITY_DROP_WEIGHT_DIVISOR)};`,
    `export const ENEMY_RARITY_SIZE_MULTIPLIER = ${formatNum(ENEMY_RARITY_SIZE_MULTIPLIER)};`,
    `export const ENEMY_RARITY_HP_MULTIPLIER = ${formatNum(ENEMY_RARITY_HP_MULTIPLIER)};`,
    '',
    '/** Ascending rarity progression used when crafting petals into the next tier. */',
    'export const RARITY_PROGRESSION = [',
    ...progression.map((id) => `  '${escapeSingleQuotes(id)}',`),
    '] as const;',
    '',
    'export const RARITY_DISPLAY_ORDER = [',
    ...displayOrder.map((id) => `  '${escapeSingleQuotes(id)}',`),
    '] as const;',
    '',
    'export const RARITIES = {',
  ];

  for (const id of progression) {
    const r = snapshot.rarities.items[id];
    if (!r) continue;
    lines.push(`  ${formatKey(id)}: {`);
    lines.push(`    label: '${escapeSingleQuotes(r.label)}',`);
    lines.push(`    weight: ${formatNum(r.weight)},`);
    lines.push(`    damageMultiplier: ${formatNum(r.damageMultiplier)},`);
    lines.push(`    craftSuccessChance: ${formatNum(r.craftSuccessChance)},`);
    lines.push(`    cardFill: '${escapeSingleQuotes(r.cardFill)}',`);
    lines.push(`    cardBorder: '${escapeSingleQuotes(r.cardBorder)}',`);
    lines.push(`    textColor: '${escapeSingleQuotes(r.textColor)}',`);
    lines.push('  },');
  }

  lines.push('} as const;', '');
  return lines.join('\n');
}

export function generatePetalsTs(snapshot: GameConfigSnapshot): string {
  const validPetalIds = new Set(Object.keys(snapshot.petals));
  const fallbackId = Object.keys(snapshot.petals)[0] ?? null;

  const equippedLines = STARTING_EQUIPPED_PETALS.map((id) => {
    if (id === null) return '  null,';
    const resolved = validPetalIds.has(id) ? id : fallbackId;
    return resolved ? `  '${escapeSingleQuotes(resolved)}',` : '  null,';
  });

  const startingInvLines = STARTING_INVENTORY_PETALS.filter((e) =>
    validPetalIds.has(e.petalId),
  ).map(
    (e) =>
      `  { petalId: '${escapeSingleQuotes(e.petalId)}', count: ${e.count} },`,
  );

  const lines: string[] = [
    '// Petal orbit settings, HUD slot count, starting loadout, and individual petal base stats.',
    '',
    '/** Number of slots in the bottom HUD petal bar. */',
    `export const PETAL_BAR_SLOT_COUNT = ${PETAL_BAR_SLOT_COUNT};`,
    '',
    '/** Distance from player center to orbiting petals (world units). */',
    `export const PETAL_ORBIT_RADIUS = ${formatNum(PETAL_ORBIT_RADIUS)};`,
    '',
    '/** Orbit rotation speed in degrees per second. */',
    `export const PETAL_ROTATION_SPEED_DEG_PER_SEC = ${formatNum(PETAL_ROTATION_SPEED_DEG_PER_SEC)};`,
    '',
    '/** Duration (seconds) of the pop-in scale animation when a petal respawns. */',
    `export const PETAL_RESPAWN_POP_DURATION = ${formatNum(PETAL_RESPAWN_POP_DURATION)};`,
    '',
    '/** Starting equipped petals used only when no saved inventory exists (null = empty slot). */',
    'export const STARTING_EQUIPPED_PETALS = [',
    ...equippedLines,
    '] as const;',
    '',
    '/** Starting unequipped petals in the inventory used only when no saved inventory exists. */',
    'export const STARTING_INVENTORY_PETALS = [',
    ...startingInvLines,
    '] as const;',
    '',
    '/** Base petal definitions. Final damage = base damage * rarity damageMultiplier. */',
    'export const PETALS = {',
  ];

  for (const [id, p] of Object.entries(snapshot.petals)) {
    lines.push(`  ${formatKey(id)}: {`);
    lines.push(`    name: '${escapeSingleQuotes(p.name)}',`);
    lines.push(`    damage: ${formatNum(p.damage)},`);
    lines.push(`    cooldown: ${formatNum(p.cooldown)},`);
    lines.push(`    radius: ${formatNum(p.radius)},`);
    lines.push(`    rotation: ${formatNum(p.rotation)},`);
    lines.push(`    offset: ${formatNum(p.offset)},`);
    lines.push(`    size: ${formatNum(p.size)},`);
    lines.push('    collisionBox: {');
    lines.push(`      offsetX: ${formatNum(p.collisionBox.offsetX)},`);
    lines.push(`      offsetY: ${formatNum(p.collisionBox.offsetY)},`);
    lines.push(`      width: ${formatNum(p.collisionBox.width)},`);
    lines.push(`      height: ${formatNum(p.collisionBox.height)},`);
    lines.push('    },');
    lines.push('    icon: {');
    lines.push(`      size: ${formatNum(p.icon.size)},`);
    lines.push(`      offsetX: ${formatNum(p.icon.offsetX)},`);
    lines.push(`      offsetY: ${formatNum(p.icon.offsetY)},`);
    lines.push(`      rotation: ${formatNum(p.icon.rotation)},`);
    lines.push('    },');
    if (p.special && Object.keys(p.special).length > 0) {
      lines.push('    special: {');
      if (p.special.detectionRange !== undefined) {
        lines.push(`      detectionRange: ${formatNum(p.special.detectionRange)},`);
      }
      if (p.special.maxRange !== undefined) {
        lines.push(`      maxRange: ${formatNum(p.special.maxRange)},`);
      }
      if (p.special.chaseSpeed !== undefined) {
        lines.push(`      chaseSpeed: ${formatNum(p.special.chaseSpeed)},`);
      }
      if (p.special.launchTime !== undefined) {
        lines.push(`      launchTime: ${formatNum(p.special.launchTime)},`);
      }
      if (p.special.launchSize !== undefined) {
        lines.push(`      launchSize: ${formatNum(p.special.launchSize)},`);
      }
      lines.push('    },');
    }
    lines.push(`    fillColor: '${escapeSingleQuotes(p.fillColor)}',`);
    lines.push(`    outlineColor: '${escapeSingleQuotes(p.outlineColor)}',`);
    lines.push(`    outlineWidth: ${formatNum(p.outlineWidth)},`);
    lines.push(`    tip: '${escapeSingleQuotes(p.tip)}',`);
    lines.push(`    description: '${escapeSingleQuotes(p.description)}',`);
    lines.push('  },');
  }

  lines.push('} as const;', '');
  return lines.join('\n');
}

export function generateEnemiesTs(snapshot: GameConfigSnapshot): string {
  const sp = snapshot.spawning;
  const lines: string[] = [
    '// Enemy spawning, despawning, health bar styling, and enemy definitions.',
    '',
    '/** Seconds between each spawn attempt. */',
    `export const ENEMY_SPAWN_ATTEMPT_INTERVAL = ${formatNum(sp.spawnAttemptInterval)};`,
    '',
    '/** Probability (0 to 1) of spawning an enemy on each attempt. */',
    `export const ENEMY_SPAWN_CHANCE = ${formatNum(sp.spawnChance)};`,
    '',
    '/** Min/max distance (world units) outside the visible screen edge for spawns. */',
    `export const ENEMY_SPAWN_MARGIN_MIN = ${formatNum(sp.spawnMarginMin)};`,
    `export const ENEMY_SPAWN_MARGIN_MAX = ${formatNum(sp.spawnMarginMax)};`,
    '',
    '/** Extra distance (world units) beyond the visible screen radius before despawning. */',
    `export const ENEMY_DESPAWN_BUFFER_BEYOND_SCREEN = ${formatNum(sp.despawnBufferBeyondScreen)};`,
    '',
    '/** Hit flash duration in seconds when an enemy takes damage. */',
    `export const ENEMY_HIT_FLASH_DURATION = ${formatNum(ENEMY_HIT_FLASH_DURATION)};`,
    '',
    '/** Turn smoothing factor when wandering toward a new heading. */',
    `export const ENEMY_TURN_SMOOTHING = ${formatNum(ENEMY_TURN_SMOOTHING)};`,
    '',
    '/** Enemy health bar dimensions (world units) and colors. */',
    `export const ENEMY_HP_BAR_WIDTH = ${formatNum(ENEMY_HP_BAR_WIDTH)};`,
    `export const ENEMY_HP_BAR_HEIGHT = ${formatNum(ENEMY_HP_BAR_HEIGHT)};`,
    `export const ENEMY_HP_BAR_BORDER = ${formatNum(ENEMY_HP_BAR_BORDER)};`,
    `export const ENEMY_HP_BAR_FILL_COLOR = '${ENEMY_HP_BAR_FILL_COLOR}';`,
    `export const ENEMY_HP_BAR_BG_COLOR = '${ENEMY_HP_BAR_BG_COLOR}';`,
    '',
    '/** All enemy definitions (base stats at Basic rarity; actual rarity is rolled randomly on spawn). */',
    'export const ENEMIES = {',
  ];

  for (const [id, e] of Object.entries(snapshot.enemies)) {
    lines.push(`  ${formatKey(id)}: {`);
    lines.push(`    name: '${escapeSingleQuotes(e.name)}',`);
    lines.push(`    maxHp: ${formatNum(e.maxHp)},`);
    lines.push(`    radius: ${formatNum(e.radius)},`);
    lines.push(`    bodyColor: '${escapeSingleQuotes(e.bodyColor)}',`);
    lines.push(`    outlineColor: '${escapeSingleQuotes(e.outlineColor)}',`);
    lines.push(`    outlineWidth: ${formatNum(e.outlineWidth)},`);
    lines.push(`    mandibleColor: '${escapeSingleQuotes(e.mandibleColor)}',`);
    if (e.abdomen) {
      lines.push('    abdomen: {');
      lines.push(`      offsetFactor: ${formatNum(e.abdomen.offsetFactor)},`);
      lines.push(`      radiusFactor: ${formatNum(e.abdomen.radiusFactor)},`);
      lines.push('    },');
    }
    if (e.segments) {
      lines.push('    segments: {');
      lines.push(`      count: ${Math.round(e.segments.count)},`);
      lines.push(`      offset: ${formatNum(e.segments.offset)},`);
      lines.push(`      size: ${formatNum(e.segments.size)},`);
      lines.push(`      eyeSize: ${formatNum(e.segments.eyeSize)},`);
      if (e.segments.segmentTypeId) {
        lines.push(`      segmentTypeId: '${escapeSingleQuotes(e.segments.segmentTypeId)}',`);
      }
      if (e.segments.firstSegmentTypeId) {
        lines.push(
          `      firstSegmentTypeId: '${escapeSingleQuotes(e.segments.firstSegmentTypeId)}',`,
        );
      }
      lines.push('    },');
    }
    if (e.isSegmentBody) {
      lines.push('    isSegmentBody: true,');
    }
    lines.push(`    wanderSpeedMin: ${formatNum(e.wanderSpeedMin)},`);
    lines.push(`    wanderSpeedMax: ${formatNum(e.wanderSpeedMax)},`);
    lines.push(`    wanderDurationMin: ${formatNum(e.wanderDurationMin)},`);
    lines.push(`    wanderDurationMax: ${formatNum(e.wanderDurationMax)},`);
    lines.push(`    idleDurationMin: ${formatNum(e.idleDurationMin)},`);
    lines.push(`    idleDurationMax: ${formatNum(e.idleDurationMax)},`);
    lines.push('    drops: [');
    for (const drop of e.drops) {
      lines.push(
        `      { petalId: '${escapeSingleQuotes(drop.petalId)}', chance: ${formatNum(drop.chance)}, minRarity: '${escapeSingleQuotes(drop.minRarity)}' },`,
      );
    }
    lines.push('    ],');
    lines.push('  },');
  }

  lines.push('} as const;', '');
  return lines.join('\n');
}

export function generateMapTs(snapshot: GameConfigSnapshot): string {
  const lines: string[] = [
    '// Map dimensions, terrain layout (64x64 tiles, each 10x10 world units = 640x640 world units),',
    '// and enemy spawn weights for weighted random enemy selection.',
    '// Spawn probability for each enemy = weight / (sum of all positive weights).',
    '// Set a weight to 0 to keep an enemy defined without spawning it.',
    '',
    `export const MAP_GRID_SIZE = ${MAP_GRID_SIZE};`,
    `export const MAP_TILE_SIZE = ${MAP_TILE_SIZE};`,
    '',
    'export const MAP_ENEMY_SPAWN_WEIGHTS = {',
  ];

  for (const id of Object.keys(snapshot.enemies)) {
    const w = snapshot.spawning.weights[id] ?? 0;
    lines.push(`  ${formatKey(id)}: ${formatNum(w)},`);
  }

  lines.push('} as const;', '');
  lines.push(
    '/**',
    ' * 64x64 map layout encoded as 64 rows of 64 characters:',
    " *   '.' = Normal grass (walkable, mobs spawn here)",
    " *   'R' = Rock (solid obstacle with collisions)",
    " *   'B' = Bush (walkable by player with dirt underneath; mobs do not spawn here)",
    ' */',
    'export const MAP_TILES_DATA: readonly string[] = [',
  );

  for (const row of snapshot.map.tiles) {
    lines.push(`  '${escapeSingleQuotes(row)}',`);
  }

  lines.push('];', '');
  return lines.join('\n');
}

export function generateAllValueFiles(
  snapshot: GameConfigSnapshot,
): GeneratedValueFile[] {
  return [
    {
      fileName: 'rarities.ts',
      repoPath: 'values/rarities.ts',
      content: generateRaritiesTs(snapshot),
    },
    {
      fileName: 'petals.ts',
      repoPath: 'values/petals.ts',
      content: generatePetalsTs(snapshot),
    },
    {
      fileName: 'enemies.ts',
      repoPath: 'values/enemies.ts',
      content: generateEnemiesTs(snapshot),
    },
    {
      fileName: 'map.ts',
      repoPath: 'values/map.ts',
      content: generateMapTs(snapshot),
    },
  ];
}

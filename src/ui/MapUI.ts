import { UI_MAP_TITLE, UI_MAP_TOGGLE_KEY } from '../../values/ui';
import {
  getMapTilesVersion,
  MAP_GRID_SIZE,
  MAP_HALF_WORLD_SIZE,
  MAP_TILES,
  MAP_WORLD_SIZE,
  TILE_BUSH,
  TILE_GRASS,
  TILE_ROCK,
  type MapTileType,
} from '../data/map';
import {
  computeMapSpawnAndDropStats,
  formatChancePercent,
  type MapMobSpawnStat,
} from '../data/mapStats';
import { PETAL_DEFINITIONS } from '../data/petals';
import { RARITY_META } from '../data/rarities';
import { clamp } from '../utils/math';
import { createEnemyIconSvg, createPetalIconSvg } from './petalIcon';

const TILE_COLORS: Record<MapTileType, readonly [number, number, number]> = {
  [TILE_GRASS]: [0x1e, 0xa7, 0x61], // #1ea761 normal meadow green
  [TILE_ROCK]: [0x8c, 0x64, 0x43], // #8c6443 rock brown
  [TILE_BUSH]: [0x11, 0x6c, 0x3a], // #116c3a dark bush green
};

const MARKER_CANVAS_SIZE = 512;
const TOOLTIP_OFFSET_X = 16;
const TOOLTIP_OFFSET_Y = 16;
const TOOLTIP_MARGIN = 10;

function formatStat(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return String(Math.round(value * 100) / 100);
}

export interface MapPlayerMarker {
  readonly x: number;
  readonly y: number;
  readonly name: string;
  readonly isPartyMember: boolean;
  readonly isPartyLeader: boolean;
}

export class MapUI {
  private readonly mount: HTMLElement;
  private readonly container: HTMLElement;
  private readonly mobsList: HTMLDivElement;
  private readonly dropsList: HTMLDivElement;
  private readonly tileCanvas: HTMLCanvasElement;
  private readonly tileCtx: CanvasRenderingContext2D;
  private readonly tileImageData: ImageData;
  private readonly markerCanvas: HTMLCanvasElement;
  private readonly markerCtx: CanvasRenderingContext2D;
  private readonly mobTooltip: HTMLDivElement;

  private isOpen = false;
  private renderedMapVersion = -1;
  private lastPlayerX = 0;
  private lastPlayerY = 0;
  private lastRemoteMarkers: readonly MapPlayerMarker[] = [];
  private tooltipEnemyId: string | null = null;

  constructor(mount: HTMLElement) {
    this.mount = mount;

    this.container = document.createElement('section');
    this.container.className = 'map-overlay';
    this.container.setAttribute('aria-label', UI_MAP_TITLE);
    this.container.hidden = true;

    // 1. Left Panel — Mob Spawn Chances
    const mobsPanel = document.createElement('aside');
    mobsPanel.className = 'map-side-panel map-mobs-panel';

    const mobsHeader = document.createElement('div');
    mobsHeader.className = 'map-panel-header';

    const mobsTitle = document.createElement('h3');
    mobsTitle.className = 'map-panel-title outlined-text';
    mobsTitle.textContent = 'Mob Spawns';

    mobsHeader.appendChild(mobsTitle);

    this.mobsList = document.createElement('div');
    this.mobsList.className = 'map-panel-list';

    mobsPanel.append(mobsHeader, this.mobsList);

    // 2. Center — Big Square Map
    const frame = document.createElement('div');
    frame.className = 'map-overlay-frame';

    this.tileCanvas = document.createElement('canvas');
    this.tileCanvas.width = MAP_GRID_SIZE;
    this.tileCanvas.height = MAP_GRID_SIZE;
    this.tileCanvas.className = 'map-overlay-tile-canvas';

    const tileCtx = this.tileCanvas.getContext('2d');
    if (!tileCtx) {
      throw new Error('Could not acquire 2D context for map overlay tile canvas.');
    }
    this.tileCtx = tileCtx;
    this.tileCtx.imageSmoothingEnabled = false;
    this.tileImageData = this.tileCtx.createImageData(
      MAP_GRID_SIZE,
      MAP_GRID_SIZE,
    );

    this.markerCanvas = document.createElement('canvas');
    this.markerCanvas.width = MARKER_CANVAS_SIZE;
    this.markerCanvas.height = MARKER_CANVAS_SIZE;
    this.markerCanvas.className = 'map-overlay-marker-canvas';

    const markerCtx = this.markerCanvas.getContext('2d');
    if (!markerCtx) {
      throw new Error('Could not acquire 2D context for map overlay marker canvas.');
    }
    this.markerCtx = markerCtx;

    frame.append(this.tileCanvas, this.markerCanvas);

    // 3. Right Panel — Map Drops & Overall Drop Luck
    const dropsPanel = document.createElement('aside');
    dropsPanel.className = 'map-side-panel map-drops-panel';

    const dropsHeader = document.createElement('div');
    dropsHeader.className = 'map-panel-header';

    const dropsTitle = document.createElement('h3');
    dropsTitle.className = 'map-panel-title outlined-text';
    dropsTitle.textContent = 'Map Drops';

    dropsHeader.appendChild(dropsTitle);

    this.dropsList = document.createElement('div');
    this.dropsList.className = 'map-panel-list';

    dropsPanel.append(dropsHeader, this.dropsList);

    // Floating tooltip for hovering mobs in the Left Panel
    this.mobTooltip = document.createElement('div');
    this.mobTooltip.className = 'map-mob-tooltip';
    this.mobTooltip.setAttribute('role', 'tooltip');
    this.mobTooltip.hidden = true;

    this.container.append(mobsPanel, frame, dropsPanel);
    this.mount.append(this.container, this.mobTooltip);

    window.addEventListener('keydown', this.handleKeyDown);
  }

  public isMapOpen(): boolean {
    return this.isOpen;
  }

  public open(): void {
    if (this.isOpen) {
      return;
    }
    this.isOpen = true;
    this.container.hidden = false;
    this.syncTilesIfNeeded();
    this.renderMarker(this.lastPlayerX, this.lastPlayerY);
    this.renderSidePanels();
  }

  public close(): void {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.container.hidden = true;
    this.hideMobTooltip();
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public update(
    playerX: number,
    playerY: number,
    remoteMarkers: readonly MapPlayerMarker[] = [],
  ): void {
    this.lastPlayerX = playerX;
    this.lastPlayerY = playerY;
    this.lastRemoteMarkers = remoteMarkers;

    if (!this.isOpen) {
      return;
    }

    this.syncTilesIfNeeded();
    this.renderMarker(playerX, playerY);
  }

  public refresh(): void {
    if (!this.isOpen) {
      return;
    }
    this.syncTilesIfNeeded();
    this.renderMarker(this.lastPlayerX, this.lastPlayerY);
    this.hideMobTooltip();
    this.renderSidePanels();
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.mobTooltip.remove();
    this.container.remove();
  }

  private renderSidePanels(): void {
    const stats = computeMapSpawnAndDropStats();

    // --- Left Panel: Mob Spawn Chances ---
    this.mobsList.replaceChildren();
    if (stats.mobs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'map-panel-empty outlined-text';
      empty.textContent = 'No mobs spawn on this map.';
      this.mobsList.appendChild(empty);
    } else {
      for (const mobStat of stats.mobs) {
        const row = document.createElement('div');
        row.className = 'map-mob-row';

        const iconWrap = document.createElement('div');
        iconWrap.className = 'map-mob-icon';
        iconWrap.appendChild(createEnemyIconSvg(mobStat.enemy, 32));

        const info = document.createElement('div');
        info.className = 'map-mob-info';

        const nameEl = document.createElement('span');
        nameEl.className = 'map-mob-name outlined-text';
        nameEl.textContent = mobStat.enemy.name;

        const rarityMeta = RARITY_META[mobStat.enemy.rarity];
        const rarityEl = document.createElement('span');
        rarityEl.className = 'map-mob-rarity outlined-text';
        rarityEl.textContent = rarityMeta?.label ?? mobStat.enemy.rarity;
        if (rarityMeta) {
          rarityEl.style.color = rarityMeta.textColor;
        }

        info.append(nameEl, rarityEl);

        const chanceEl = document.createElement('span');
        chanceEl.className = 'map-chance-badge outlined-text';
        chanceEl.textContent = formatChancePercent(mobStat.spawnChance);

        row.append(iconWrap, info, chanceEl);

        row.addEventListener('pointerenter', (event) => {
          this.showMobTooltip(mobStat, event.clientX, event.clientY);
        });
        row.addEventListener('pointermove', (event) => {
          this.moveMobTooltip(event.clientX, event.clientY);
        });
        row.addEventListener('pointerleave', () => {
          this.hideMobTooltip();
        });

        this.mobsList.appendChild(row);
      }
    }

    // --- Right Panel: Map Drops & Overall Drop Luck ---
    this.dropsList.replaceChildren();
    if (stats.drops.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'map-panel-empty outlined-text';
      empty.textContent = 'No drops available.';
      this.dropsList.appendChild(empty);
    } else {
      for (const drop of stats.drops) {
        const petalDef = PETAL_DEFINITIONS[drop.petalId];
        const rarityMeta = RARITY_META[drop.rarity];
        if (!petalDef) {
          continue;
        }

        const row = document.createElement('div');
        row.className = 'map-drop-row';

        const iconBadge = document.createElement('div');
        iconBadge.className = 'map-drop-icon';
        if (rarityMeta) {
          iconBadge.style.backgroundColor = rarityMeta.cardFill;
          iconBadge.style.borderColor = rarityMeta.cardBorder;
        }
        iconBadge.appendChild(createPetalIconSvg(drop.petalId, 24, drop.rarity));

        const info = document.createElement('div');
        info.className = 'map-drop-info';

        const nameEl = document.createElement('span');
        nameEl.className = 'map-drop-name outlined-text';
        nameEl.textContent = petalDef.name;

        const rarityEl = document.createElement('span');
        rarityEl.className = 'map-drop-rarity outlined-text';
        rarityEl.textContent = rarityMeta?.label ?? drop.rarity;
        if (rarityMeta) {
          rarityEl.style.color = rarityMeta.textColor;
        }

        info.append(nameEl, rarityEl);

        const chanceEl = document.createElement('span');
        chanceEl.className = 'map-chance-badge outlined-text';
        chanceEl.textContent = formatChancePercent(drop.overallChance);

        row.append(iconBadge, info, chanceEl);
        this.dropsList.appendChild(row);
      }
    }
  }

  private showMobTooltip(
    mobStat: MapMobSpawnStat,
    clientX: number,
    clientY: number,
  ): void {
    if (this.tooltipEnemyId !== mobStat.enemyId) {
      this.tooltipEnemyId = mobStat.enemyId;
      this.buildMobTooltipContent(mobStat);
    }
    this.mobTooltip.hidden = false;
    this.positionMobTooltip(clientX, clientY);
  }

  private moveMobTooltip(clientX: number, clientY: number): void {
    if (this.mobTooltip.hidden) {
      return;
    }
    this.positionMobTooltip(clientX, clientY);
  }

  private hideMobTooltip(): void {
    this.mobTooltip.hidden = true;
    this.tooltipEnemyId = null;
  }

  private buildMobTooltipContent(mobStat: MapMobSpawnStat): void {
    const { enemy, spawnChance, drops } = mobStat;
    const rarityMeta = RARITY_META[enemy.rarity];

    this.mobTooltip.replaceChildren();

    // Header
    const header = document.createElement('div');
    header.className = 'map-mob-tooltip-header';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'map-mob-tooltip-icon';
    iconWrap.appendChild(createEnemyIconSvg(enemy, 36));

    const titles = document.createElement('div');
    titles.className = 'map-mob-tooltip-titles';

    const nameEl = document.createElement('div');
    nameEl.className = 'map-mob-tooltip-name outlined-text';
    nameEl.textContent = enemy.name;

    const rarityEl = document.createElement('div');
    rarityEl.className = 'map-mob-tooltip-rarity outlined-text';
    rarityEl.textContent = rarityMeta?.label ?? enemy.rarity;
    if (rarityMeta) {
      rarityEl.style.color = rarityMeta.textColor;
    }

    titles.append(nameEl, rarityEl);
    header.append(iconWrap, titles);

    // Stats block
    const statsBox = document.createElement('div');
    statsBox.className = 'map-mob-tooltip-stats';

    const speedText =
      Math.abs(enemy.wanderSpeedMin - enemy.wanderSpeedMax) < 1e-4
        ? formatStat(enemy.wanderSpeedMin)
        : `${formatStat(enemy.wanderSpeedMin)}–${formatStat(enemy.wanderSpeedMax)}`;

    statsBox.append(
      this.createTooltipStatRow('Spawn Chance', formatChancePercent(spawnChance)),
      this.createTooltipStatRow('HP', formatStat(enemy.maxHp)),
      this.createTooltipStatRow('Size', formatStat(enemy.radius)),
      this.createTooltipStatRow('Speed', speedText),
    );

    // Drops block
    const dropsSection = document.createElement('div');
    dropsSection.className = 'map-mob-tooltip-drops';

    const dropsHeading = document.createElement('div');
    dropsHeading.className = 'map-mob-tooltip-section-title outlined-text';
    dropsHeading.textContent = 'Drops';
    dropsSection.appendChild(dropsHeading);

    if (drops.length === 0) {
      const noDrops = document.createElement('div');
      noDrops.className = 'map-mob-tooltip-empty outlined-text';
      noDrops.textContent = 'No drops';
      dropsSection.appendChild(noDrops);
    } else {
      for (const drop of drops) {
        const petalDef = PETAL_DEFINITIONS[drop.petalId];
        const dropRarity = RARITY_META[drop.rarity];
        if (!petalDef) {
          continue;
        }

        const dropRow = document.createElement('div');
        dropRow.className = 'map-mob-tooltip-drop-row';

        const left = document.createElement('div');
        left.className = 'map-mob-tooltip-drop-left';

        const miniCard = document.createElement('span');
        miniCard.className = 'map-mob-tooltip-drop-icon';
        if (dropRarity) {
          miniCard.style.backgroundColor = dropRarity.cardFill;
          miniCard.style.borderColor = dropRarity.cardBorder;
        }
        miniCard.appendChild(createPetalIconSvg(drop.petalId, 16, drop.rarity));

        const label = document.createElement('span');
        label.className = 'map-mob-tooltip-drop-label outlined-text';
        label.textContent = `${dropRarity?.label ?? drop.rarity} ${petalDef.name}`;
        if (dropRarity) {
          label.style.color = dropRarity.textColor;
        }

        left.append(miniCard, label);

        const pct = document.createElement('span');
        pct.className = 'map-mob-tooltip-drop-pct outlined-text';
        pct.textContent = formatChancePercent(drop.chance);

        dropRow.append(left, pct);
        dropsSection.appendChild(dropRow);
      }
    }

    this.mobTooltip.append(header, statsBox, dropsSection);
  }

  private createTooltipStatRow(label: string, value: string): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'map-mob-tooltip-stat-row';

    const labelEl = document.createElement('span');
    labelEl.className = 'map-mob-tooltip-stat-label outlined-text';
    labelEl.textContent = label;

    const valueEl = document.createElement('span');
    valueEl.className = 'map-mob-tooltip-stat-value outlined-text';
    valueEl.textContent = value;

    row.append(labelEl, valueEl);
    return row;
  }

  private positionMobTooltip(clientX: number, clientY: number): void {
    const rect = this.mobTooltip.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = clientX + TOOLTIP_OFFSET_X;
    let top = clientY + TOOLTIP_OFFSET_Y;

    if (left + width + TOOLTIP_MARGIN > vw) {
      left = clientX - width - TOOLTIP_OFFSET_X;
    }
    if (top + height + TOOLTIP_MARGIN > vh) {
      top = clientY - height - TOOLTIP_OFFSET_Y;
    }

    left = Math.max(TOOLTIP_MARGIN, Math.min(left, vw - width - TOOLTIP_MARGIN));
    top = Math.max(TOOLTIP_MARGIN, Math.min(top, vh - height - TOOLTIP_MARGIN));

    this.mobTooltip.style.left = `${Math.round(left)}px`;
    this.mobTooltip.style.top = `${Math.round(top)}px`;
  }

  private syncTilesIfNeeded(): void {
    const version = getMapTilesVersion();
    if (version === this.renderedMapVersion) {
      return;
    }

    const data = this.tileImageData.data;
    const total = MAP_GRID_SIZE * MAP_GRID_SIZE;
    for (let i = 0; i < total; i++) {
      const tile = MAP_TILES[i] as MapTileType;
      const rgb = TILE_COLORS[tile] ?? TILE_COLORS[TILE_GRASS];
      const offset = i * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }

    this.tileCtx.putImageData(this.tileImageData, 0, 0);
    this.renderedMapVersion = version;
  }

  private renderMarker(playerX: number, playerY: number): void {
    const ctx = this.markerCtx;
    const size = MARKER_CANVAS_SIZE;
    ctx.clearRect(0, 0, size, size);

    // Remote server players (cyan for party teammates, white for other players)
    for (const remote of this.lastRemoteMarkers) {
      const rx =
        clamp((remote.x + MAP_HALF_WORLD_SIZE) / MAP_WORLD_SIZE, 0, 1) * size;
      const ry =
        clamp((remote.y + MAP_HALF_WORLD_SIZE) / MAP_WORLD_SIZE, 0, 1) * size;

      if (remote.isPartyMember) {
        ctx.beginPath();
        ctx.arc(rx, ry, 10, 0, Math.PI * 2);
        ctx.fillStyle = remote.isPartyLeader
          ? 'rgba(255, 213, 79, 0.34)'
          : 'rgba(92, 225, 230, 0.32)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(rx, ry, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = remote.isPartyMember
        ? remote.isPartyLeader
          ? '#ffd54f'
          : '#5ce1e6'
        : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#1e1e1e';
      ctx.stroke();

      if (remote.name) {
        ctx.font = '700 12px Ubuntu, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#1e1e1e';
        ctx.strokeText(remote.name, rx, ry - 9);
        ctx.fillStyle = remote.isPartyMember ? '#b8f7ff' : '#ffffff';
        ctx.fillText(remote.name, rx, ry - 9);
      }
    }

    const nx = clamp((playerX + MAP_HALF_WORLD_SIZE) / MAP_WORLD_SIZE, 0, 1);
    const ny = clamp((playerY + MAP_HALF_WORLD_SIZE) / MAP_WORLD_SIZE, 0, 1);
    const px = nx * size;
    const py = ny * size;

    // Subtle outer halo for readability over any terrain
    ctx.beginPath();
    ctx.arc(px, py, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 231, 99, 0.28)';
    ctx.fill();

    // Player dot (matches the yellow flower player)
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe763';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#1e1e1e';
    ctx.stroke();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    if (event.key.toLowerCase() === UI_MAP_TOGGLE_KEY.toLowerCase()) {
      event.preventDefault();
      if (!event.repeat) {
        this.toggle();
      }
    } else if (event.key === 'Escape' && this.isOpen) {
      this.close();
    }
  };
}

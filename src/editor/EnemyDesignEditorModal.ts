import {
  cloneEditableEnemyDesign,
  findNearestBallId,
  generateElementId,
  getDesignBalls,
  resolveHeadBall,
  type AntennaDesignElement,
  type BallDesignElement,
  type EditableEnemyDesign,
  type EnemyDesignElement,
  type EnemyDesignLink,
  type EnemyDesignLinkType,
  type EyeDesignElement,
  type LegDesignElement,
  type MandibleDesignElement,
  type SpikeDesignElement,
  type StrokeDesignElement,
} from '../data/enemyDesign';
import {
  getElementDescriptor,
  STATIC_ANIM_CONTEXT,
  type ElementAnimationContext,
} from '../data/enemyDesignRegistry';
import { EnemyDesignInstanceState } from '../systems/EnemyDesignPhysics';

type EditorToolId =
  | 'select'
  | 'ball'
  | 'link_rigid'
  | 'link_flexible'
  | 'stroke'
  | 'eye'
  | 'mandible'
  | 'leg'
  | 'antenna'
  | 'spike';

type PreviewMotionMode = 'wander' | 'mouse' | 'figure8';

interface ToolDefaults {
  ballFill: string;
  ballOutline: string;
  ballOutlineWidth: number;
  strokeColor: string;
  strokeThickness: number;
  strokeCap: 'round' | 'butt';
  eyeColor: string;
  eyePupilColor: string;
  eyePupilRatio: number;
  eyeHighlight: boolean;
  mandibleColor: string;
  mandibleThickness: number;
  mandibleCurve: number;
  legColor: string;
  legThickness: number;
  legBend: number;
  legAnimateWalk: boolean;
  antennaColor: string;
  antennaThickness: number;
  antennaCurve: number;
  antennaTipDiameter: number;
  spikeFill: string;
  spikeOutline: string;
  spikeOutlineWidth: number;
  spikeBaseWidth: number;
}

type DragOperation =
  | { kind: 'pan'; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
  | { kind: 'move_element'; elementId: string; startWorldX: number; startWorldY: number; origSnapshot: EnemyDesignElement; moved: boolean }
  | { kind: 'resize_ball'; elementId: string }
  | { kind: 'resize_eye'; elementId: string }
  | { kind: 'move_stroke_p1'; elementId: string }
  | { kind: 'move_stroke_p2'; elementId: string }
  | { kind: 'move_dir_tip'; elementId: string }
  | { kind: 'create_ball'; centerX: number; centerY: number; currentRadius: number; startedAt: number; clickMode: boolean }
  | { kind: 'create_eye'; centerX: number; centerY: number; currentRadius: number; startedAt: number; clickMode: boolean }
  | { kind: 'create_stroke'; x1: number; y1: number; x2: number; y2: number; startedAt: number; clickMode: boolean }
  | { kind: 'create_dir'; tool: 'mandible' | 'leg' | 'antenna' | 'spike'; x: number; y: number; tipX: number; tipY: number; startedAt: number; clickMode: boolean }
  | { kind: 'create_link'; linkType: EnemyDesignLinkType; fromBallId: string };

const COLOR_SWATCHES: readonly string[] = [
  '#575757',
  '#dd8c69',
  '#d98a7c',
  '#5ec94d',
  '#f0c846',
  '#5fa8e8',
  '#a56be8',
  '#e05a5a',
  '#e8e8e8',
  '#242424',
];

const TOOL_BUTTONS: readonly {
  readonly id: EditorToolId;
  readonly label: string;
  readonly shortcut: string;
  readonly group: 'nav' | 'base' | 'links' | 'parts';
  readonly hint: string;
  readonly svg: string;
}[] = [
  {
    id: 'select',
    label: 'Sélection',
    shortcut: 'V',
    group: 'nav',
    hint: 'Cliquer pour sélectionner, glisser pour déplacer ou redimensionner',
    svg: '<path d="M5 3l12 9-5.5 1.2L14 19l-2.3 1-2.5-5.8L5 17.5z" fill="currentColor"/>',
  },
  {
    id: 'ball',
    label: 'Boule',
    shortcut: 'B',
    group: 'base',
    hint: 'Clic pour le centre, déplacer la souris pour le diamètre (en units)',
    svg: '<circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="2.6"/>',
  },
  {
    id: 'stroke',
    label: 'Trait',
    shortcut: 'T',
    group: 'base',
    hint: 'Clic début → glisser ou cliquer fin pour tracer un trait',
    svg: '<line x1="4" y1="19" x2="20" y2="5" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  },
  {
    id: 'link_rigid',
    label: 'Lien solide',
    shortcut: 'S',
    group: 'links',
    hint: 'Cliquer sur 2 boules pour les lier rigidement (mouvement commun)',
    svg: '<circle cx="6" cy="12" r="3.5" fill="currentColor"/><circle cx="18" cy="12" r="3.5" fill="currentColor"/><line x1="9" y1="10.2" x2="15" y2="10.2" stroke="currentColor" stroke-width="2.2"/><line x1="9" y1="13.8" x2="15" y2="13.8" stroke="currentColor" stroke-width="2.2"/>',
  },
  {
    id: 'link_flexible',
    label: 'Lien souple',
    shortcut: 'F',
    group: 'links',
    hint: 'Cliquer sur 2 boules pour un lien souple (les boules se suivent)',
    svg: '<circle cx="5.5" cy="12" r="3.2" fill="currentColor"/><circle cx="18.5" cy="12" r="3.2" fill="currentColor"/><path d="M8.5 12 Q10.5 7 12 12 T15.5 12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>',
  },
  {
    id: 'eye',
    label: 'Œil',
    shortcut: 'E',
    group: 'parts',
    hint: 'Clic centre → déplacer pour le diamètre de l’œil (units)',
    svg: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="13.2" cy="12" r="3.2" fill="currentColor"/>',
  },
  {
    id: 'mandible',
    label: 'Mandibule',
    shortcut: 'M',
    group: 'parts',
    hint: 'Clic base → glisser pointe pour créer une mandibule',
    svg: '<path d="M5 7 Q15 6 19 11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M5 17 Q15 18 19 13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  },
  {
    id: 'leg',
    label: 'Patte',
    shortcut: 'P',
    group: 'parts',
    hint: 'Clic racine → glisser extrémité pour ajouter une patte animée',
    svg: '<polyline points="4,8 12,11 19,19" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    id: 'antenna',
    label: 'Antenne',
    shortcut: 'A',
    group: 'parts',
    hint: 'Clic racine → glisser pointe pour une antenne courbée',
    svg: '<path d="M5 19 Q9 9 18 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="18.5" cy="6" r="2.5" fill="currentColor"/>',
  },
  {
    id: 'spike',
    label: 'Pique',
    shortcut: 'K',
    group: 'parts',
    hint: 'Clic base → glisser pointe pour un dard ou une corne',
    svg: '<polygon points="5,8 20,12 5,16" fill="currentColor" fill-opacity="0.4" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  },
];

function roundUnits(v: number, digits = 3): number {
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
}

function fmtUnits(v: number): string {
  return `${Number(v.toFixed(2))} u`;
}

function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function darkenHex(hex: string, factor = 0.72): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#333333';
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export interface EnemyDesignEditorOpenOptions {
  readonly designId: string;
  readonly design: EditableEnemyDesign;
  readonly onCommit: (designId: string, updated: EditableEnemyDesign) => void;
  readonly onLiveChange?: (designId: string, updated: EditableEnemyDesign) => void;
}

/**
 * Dedicated visual & fullscreen-capable Enemy Design Editor modal.
 * Supports unit-scaled balls, rigid/flexible links, head designation, strokes,
 * classic enemy parts (eyes, mandibles, legs, antennae, spikes), layer management,
 * undo/redo, and real-time movement preview inside the editor.
 */
export class EnemyDesignEditorModal {
  private readonly backdrop: HTMLDivElement;
  private readonly shell: HTMLDivElement;
  private readonly nameInput: HTMLInputElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly snapBtn: HTMLButtonElement;
  private readonly zoomLabel: HTMLSpanElement;
  private readonly previewToggleBtn: HTMLButtonElement;
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly toolButtons = new Map<EditorToolId, HTMLButtonElement>();
  private readonly canvasWrap: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly previewControlsBar: HTMLDivElement;
  private readonly statusBar: HTMLDivElement;
  private readonly inspectorContainer: HTMLDivElement;
  private readonly layersContainer: HTMLDivElement;

  private resizeObserver: ResizeObserver | null = null;
  private isOpen = false;
  private isFullscreen = false;
  private designId = '';
  private design: EditableEnemyDesign = { name: '', headBallId: null, elements: [], links: [] };
  private originalDesign: EditableEnemyDesign | null = null;
  private onCommitCallback: ((id: string, d: EditableEnemyDesign) => void) | null = null;
  private onLiveChangeCallback: ((id: string, d: EditableEnemyDesign) => void) | null = null;

  // Undo / redo history
  private history: EditableEnemyDesign[] = [];
  private historyIndex = -1;

  // Tool & selection state
  private activeTool: EditorToolId = 'ball';
  private selectedElementId: string | null = null;
  private selectedLinkId: string | null = null;
  private hoveredBallId: string | null = null;
  private snapEnabled = true;
  private snapStep = 0.1;

  // Viewport (pan in world units, ppu = pixels per world unit)
  private panX = 0;
  private panY = 0;
  private ppu = 110;
  private cursorWorldX = 0;
  private cursorWorldY = 0;
  private cursorInside = false;
  private spacePressed = false;
  private dragOp: DragOperation | null = null;

  // Default tool parameters (customizable before drawing)
  private readonly defaults: ToolDefaults = {
    ballFill: '#6d7b8d',
    ballOutline: '#414b57',
    ballOutlineWidth: 0.1,
    strokeColor: '#242424',
    strokeThickness: 0.12,
    strokeCap: 'round',
    eyeColor: '#1e1e1e',
    eyePupilColor: '#111111',
    eyePupilRatio: 0,
    eyeHighlight: false,
    mandibleColor: '#242424',
    mandibleThickness: 0.14,
    mandibleCurve: 0.14,
    legColor: '#2a2a2a',
    legThickness: 0.09,
    legBend: 0.34,
    legAnimateWalk: true,
    antennaColor: '#2a2a2a',
    antennaThickness: 0.06,
    antennaCurve: -0.25,
    antennaTipDiameter: 0.11,
    spikeFill: '#e8d8a2',
    spikeOutline: '#6b5c34',
    spikeOutlineWidth: 0.06,
    spikeBaseWidth: 0.24,
  };

  // Live movement preview simulation state
  private isPreviewMode = false;
  private previewMotionMode: PreviewMotionMode = 'wander';
  private previewSpeedScale = 1.0;
  private previewShowRig = false;
  private previewPaused = false;
  private previewPose: EnemyDesignInstanceState | null = null;
  private previewHeadX = 0;
  private previewHeadY = 0;
  private previewHeading = 0;
  private previewTargetAngle = 0;
  private previewWanderSpeed = 1.4;
  private previewStateTimer = 1.5;
  private previewWandering = true;
  private previewElapsed = 0;
  private previewRafId: number | null = null;
  private previewLastTime = 0;

  constructor(mount: HTMLElement) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'design-editor-backdrop';
    this.backdrop.hidden = true;

    this.shell = document.createElement('div');
    this.shell.className = 'design-editor-shell';
    this.shell.setAttribute('role', 'dialog');
    this.shell.setAttribute('aria-modal', 'true');
    this.shell.setAttribute('aria-label', 'Éditeur de design ennemi');

    // ---------------- TOP HEADER BAR ----------------
    const topBar = document.createElement('header');
    topBar.className = 'design-editor-topbar';

    const leftTitleGroup = document.createElement('div');
    leftTitleGroup.className = 'design-editor-top-group';

    const badge = document.createElement('span');
    badge.className = 'design-editor-badge outlined-text';
    badge.textContent = 'DESIGN';

    this.nameInput = document.createElement('input');
    this.nameInput.type = 'text';
    this.nameInput.className = 'editor-input design-editor-name-input';
    this.nameInput.placeholder = 'Nom du design...';
    this.nameInput.addEventListener('input', () => {
      this.design.name = this.nameInput.value.trim() || 'Design';
      this.emitLiveChange();
    });

    leftTitleGroup.append(badge, this.nameInput);

    const centerActions = document.createElement('div');
    centerActions.className = 'design-editor-top-group';

    this.undoBtn = this.makeTopBtn('↶', 'Annuler (Ctrl+Z)', () => this.undo());
    this.redoBtn = this.makeTopBtn('↷', 'Rétablir (Ctrl+Y)', () => this.redo());

    this.snapBtn = this.makeTopBtn('⊞ Snap 0.1u', 'Activer/désactiver l’aimantation grille (0.1 u)', () => {
      this.snapEnabled = !this.snapEnabled;
      this.syncTopControls();
    });

    const zoomOutBtn = this.makeTopBtn('−', 'Dézoomer', () => this.adjustZoom(1 / 1.2));
    this.zoomLabel = document.createElement('span');
    this.zoomLabel.className = 'design-editor-zoom-label outlined-text';
    this.zoomLabel.textContent = '100%';
    this.zoomLabel.title = 'Cliquer pour réinitialiser la vue';
    this.zoomLabel.addEventListener('click', () => this.resetView());
    const zoomInBtn = this.makeTopBtn('+', 'Zoomer', () => this.adjustZoom(1.2));

    this.previewToggleBtn = document.createElement('button');
    this.previewToggleBtn.type = 'button';
    this.previewToggleBtn.className = 'editor-btn editor-btn-sm design-preview-toggle-btn outlined-text';
    this.previewToggleBtn.textContent = '▶ Prévisualiser';
    this.previewToggleBtn.title = 'Prévisualiser le mob en mouvement directement dans l’éditeur';
    this.previewToggleBtn.addEventListener('click', () => this.togglePreviewMode());

    centerActions.append(
      this.undoBtn,
      this.redoBtn,
      this.snapBtn,
      zoomOutBtn,
      this.zoomLabel,
      zoomInBtn,
      this.previewToggleBtn,
    );

    const rightActions = document.createElement('div');
    rightActions.className = 'design-editor-top-group';

    this.fullscreenBtn = this.makeTopBtn('⛶ Plein écran', 'Basculer en plein écran', () =>
      this.toggleFullscreen(),
    );

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'editor-btn editor-btn-sm editor-btn-danger outlined-text';
    cancelBtn.textContent = 'Annuler';
    cancelBtn.addEventListener('click', () => this.cancelAndClose());

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'editor-btn editor-btn-sm editor-btn-save outlined-text';
    doneBtn.textContent = '✓ Valider';
    doneBtn.addEventListener('click', () => this.commitAndClose());

    rightActions.append(this.fullscreenBtn, cancelBtn, doneBtn);
    topBar.append(leftTitleGroup, centerActions, rightActions);

    // ---------------- MAIN WORKSPACE (LEFT TOOLS | CENTER CANVAS | RIGHT INSPECTOR+LAYERS) ----------------
    const workspace = document.createElement('div');
    workspace.className = 'design-editor-workspace';

    // Left Toolbar
    const toolRail = document.createElement('aside');
    toolRail.className = 'design-editor-toolrail';

    const groups: readonly { key: 'nav' | 'base' | 'links' | 'parts'; label: string }[] = [
      { key: 'nav', label: 'Outil' },
      { key: 'base', label: 'Formes' },
      { key: 'links', label: 'Liaisons' },
      { key: 'parts', label: 'Éléments' },
    ];

    for (const grp of groups) {
      const grpLabel = document.createElement('div');
      grpLabel.className = 'design-tool-group-label outlined-text';
      grpLabel.textContent = grp.label;
      toolRail.appendChild(grpLabel);

      for (const tool of TOOL_BUTTONS.filter((t) => t.group === grp.key)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'design-tool-btn outlined-text';
        btn.title = `${tool.label} (${tool.shortcut}) — ${tool.hint}`;
        btn.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${tool.svg}</svg><span class="design-tool-label">${tool.label}</span><span class="design-tool-key">${tool.shortcut}</span>`;
        btn.addEventListener('click', () => this.selectTool(tool.id));
        this.toolButtons.set(tool.id, btn);
        toolRail.appendChild(btn);
      }
    }

    // Center Canvas Column
    const centerCol = document.createElement('div');
    centerCol.className = 'design-editor-center';

    this.canvasWrap = document.createElement('div');
    this.canvasWrap.className = 'design-editor-canvas-wrap';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'design-editor-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context for EnemyDesignEditorModal.');
    }
    this.ctx = ctx;

    // Floating preview controls bar (only visible in preview mode)
    this.previewControlsBar = document.createElement('div');
    this.previewControlsBar.className = 'design-preview-controls';
    this.previewControlsBar.hidden = true;
    this.buildPreviewControlsBar();

    this.canvasWrap.append(this.canvas, this.previewControlsBar);

    this.statusBar = document.createElement('div');
    this.statusBar.className = 'design-editor-statusbar outlined-text';

    centerCol.append(this.canvasWrap, this.statusBar);

    // Right Sidebar (Inspector + Layers)
    const rightSidebar = document.createElement('aside');
    rightSidebar.className = 'design-editor-sidebar';

    this.inspectorContainer = document.createElement('div');
    this.inspectorContainer.className = 'design-editor-inspector';

    this.layersContainer = document.createElement('div');
    this.layersContainer.className = 'design-editor-layers';

    rightSidebar.append(this.inspectorContainer, this.layersContainer);

    workspace.append(toolRail, centerCol, rightSidebar);
    this.shell.append(topBar, workspace);
    this.backdrop.appendChild(this.shell);
    mount.appendChild(this.backdrop);

    // Canvas events
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('fullscreenchange', this.handleFullscreenChange);

    this.resizeObserver = new ResizeObserver(() => this.resizeCanvas());
    this.resizeObserver.observe(this.canvasWrap);
  }

  public open(options: EnemyDesignEditorOpenOptions): void {
    this.designId = options.designId;
    this.originalDesign = cloneEditableEnemyDesign(options.design);
    this.design = cloneEditableEnemyDesign(options.design);
    this.onCommitCallback = options.onCommit;
    this.onLiveChangeCallback = options.onLiveChange ?? null;

    this.history = [cloneEditableEnemyDesign(this.design)];
    this.historyIndex = 0;
    this.selectedElementId = this.design.elements[this.design.elements.length - 1]?.id ?? null;
    this.selectedLinkId = null;
    this.dragOp = null;
    this.isPreviewMode = false;
    this.stopPreviewLoop();
    this.previewControlsBar.hidden = true;

    this.nameInput.value = this.design.name;
    this.backdrop.hidden = false;
    this.isOpen = true;

    this.selectTool(this.design.elements.length <= 1 ? 'ball' : 'select');
    this.resizeCanvas();
    this.fitDesignInView();
    this.syncTopControls();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.stopPreviewLoop();
    this.isPreviewMode = false;
    if (document.fullscreenElement === this.shell) {
      void document.exitFullscreen?.().catch(() => {});
    }
    this.setFullscreenVisual(false);
    this.backdrop.hidden = true;
    this.dragOp = null;
  }

  public destroy(): void {
    this.close();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    this.backdrop.remove();
  }

  // =========================================================================
  // Top Controls, Fullscreen, Undo/Redo, Tools
  // =========================================================================

  private makeTopBtn(text: string, title: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'editor-btn editor-btn-sm outlined-text';
    btn.textContent = text;
    btn.title = title;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private toggleFullscreen(): void {
    if (this.isFullscreen) {
      if (document.fullscreenElement === this.shell) {
        void document.exitFullscreen?.().catch(() => {});
      }
      this.setFullscreenVisual(false);
    } else {
      this.setFullscreenVisual(true);
      if (typeof this.shell.requestFullscreen === 'function') {
        void this.shell.requestFullscreen().catch(() => {
          // CSS fullscreen fallback is already active
        });
      }
    }
  }

  private setFullscreenVisual(active: boolean): void {
    this.isFullscreen = active;
    this.shell.classList.toggle('is-fullscreen', active);
    this.fullscreenBtn.textContent = active ? '🗗 Réduire' : '⛶ Plein écran';
    window.requestAnimationFrame(() => {
      this.resizeCanvas();
      this.renderCanvas();
    });
  }

  private readonly handleFullscreenChange = (): void => {
    if (!this.isOpen) return;
    if (document.fullscreenElement !== this.shell && this.isFullscreen) {
      // Only collapse if browser exited native fullscreen while we were in it
      this.setFullscreenVisual(false);
    }
  };

  private selectTool(tool: EditorToolId): void {
    this.activeTool = tool;
    this.dragOp = null;
    if (this.isPreviewMode) {
      this.togglePreviewMode(false);
    }
    for (const [id, btn] of this.toolButtons.entries()) {
      btn.classList.toggle('is-active', id === tool);
    }
    this.canvas.style.cursor =
      tool === 'select' ? 'default' : 'crosshair';
    this.renderInspector();
    this.updateStatusBar();
    this.renderCanvas();
  }

  private pushHistory(): void {
    const snapshot = cloneEditableEnemyDesign(this.design);
    this.history = this.history.slice(0, this.historyIndex + 1);
    this.history.push(snapshot);
    if (this.history.length > 60) {
      this.history.shift();
    }
    this.historyIndex = this.history.length - 1;
    this.syncTopControls();
    this.emitLiveChange();
  }

  private undo(): void {
    if (this.historyIndex <= 0) return;
    this.historyIndex--;
    this.design = cloneEditableEnemyDesign(this.history[this.historyIndex]);
    this.nameInput.value = this.design.name;
    this.validateSelection();
    this.syncTopControls();
    this.renderInspector();
    this.renderLayers();
    this.refreshPreviewPoseIfActive();
    this.renderCanvas();
    this.emitLiveChange();
  }

  private redo(): void {
    if (this.historyIndex >= this.history.length - 1) return;
    this.historyIndex++;
    this.design = cloneEditableEnemyDesign(this.history[this.historyIndex]);
    this.nameInput.value = this.design.name;
    this.validateSelection();
    this.syncTopControls();
    this.renderInspector();
    this.renderLayers();
    this.refreshPreviewPoseIfActive();
    this.renderCanvas();
    this.emitLiveChange();
  }

  private syncTopControls(): void {
    this.undoBtn.disabled = this.historyIndex <= 0;
    this.redoBtn.disabled = this.historyIndex >= this.history.length - 1;
    this.snapBtn.classList.toggle('is-active', this.snapEnabled);
    this.snapBtn.textContent = this.snapEnabled ? '⊞ Snap 0.1u' : '⊞ Snap OFF';
    this.zoomLabel.textContent = `${Math.round((this.ppu / 110) * 100)}%`;
    this.previewToggleBtn.classList.toggle('is-active', this.isPreviewMode);
    this.previewToggleBtn.textContent = this.isPreviewMode
      ? '✎ Retour Édition'
      : '▶ Prévisualiser';
  }

  private emitLiveChange(): void {
    if (this.onLiveChangeCallback && this.designId) {
      this.onLiveChangeCallback(this.designId, cloneEditableEnemyDesign(this.design));
    }
  }

  private commitAndClose(): void {
    this.design.name = this.nameInput.value.trim() || 'Design';
    const finalDesign = cloneEditableEnemyDesign(this.design);
    const id = this.designId;
    const cb = this.onCommitCallback;
    this.close();
    if (cb && id) {
      cb(id, finalDesign);
    }
  }

  private cancelAndClose(): void {
    const orig = this.originalDesign;
    const id = this.designId;
    const liveCb = this.onLiveChangeCallback;
    this.close();
    if (orig && liveCb && id) {
      liveCb(id, cloneEditableEnemyDesign(orig));
    }
  }

  // =========================================================================
  // Preview Mode (Live Movement Simulation inside the Editor!)
  // =========================================================================

  private buildPreviewControlsBar(): void {
    this.previewControlsBar.replaceChildren();

    const modes: readonly { id: PreviewMotionMode; label: string }[] = [
      { id: 'wander', label: 'Errance IA' },
      { id: 'mouse', label: 'Suivre souris' },
      { id: 'figure8', label: 'Trajectoire ∞' },
    ];

    for (const m of modes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        m.id === this.previewMotionMode
          ? 'editor-chip-btn design-preview-chip is-active outlined-text'
          : 'editor-chip-btn design-preview-chip outlined-text';
      btn.textContent = m.label;
      btn.addEventListener('click', () => {
        this.previewMotionMode = m.id;
        this.buildPreviewControlsBar();
      });
      this.previewControlsBar.appendChild(btn);
    }

    const speedWrap = document.createElement('label');
    speedWrap.className = 'design-preview-speed outlined-text';
    speedWrap.textContent = `Vitesse ${this.previewSpeedScale.toFixed(1)}×`;
    const speedSlider = document.createElement('input');
    speedSlider.type = 'range';
    speedSlider.min = '0.3';
    speedSlider.max = '3.0';
    speedSlider.step = '0.1';
    speedSlider.value = String(this.previewSpeedScale);
    speedSlider.addEventListener('input', () => {
      this.previewSpeedScale = Number(speedSlider.value) || 1;
      speedWrap.childNodes[0].textContent = `Vitesse ${this.previewSpeedScale.toFixed(1)}×`;
    });
    speedWrap.appendChild(speedSlider);
    this.previewControlsBar.appendChild(speedWrap);

    const rigBtn = document.createElement('button');
    rigBtn.type = 'button';
    rigBtn.className = this.previewShowRig
      ? 'editor-chip-btn design-preview-chip is-active outlined-text'
      : 'editor-chip-btn design-preview-chip outlined-text';
    rigBtn.textContent = 'Liaisons';
    rigBtn.addEventListener('click', () => {
      this.previewShowRig = !this.previewShowRig;
      this.buildPreviewControlsBar();
    });

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = 'editor-chip-btn design-preview-chip outlined-text';
    pauseBtn.textContent = this.previewPaused ? '▶ Play' : '⏸ Pause';
    pauseBtn.addEventListener('click', () => {
      this.previewPaused = !this.previewPaused;
      this.buildPreviewControlsBar();
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'editor-chip-btn design-preview-chip outlined-text';
    resetBtn.textContent = '↺ Recentrer';
    resetBtn.addEventListener('click', () => this.resetPreviewSimulation());

    this.previewControlsBar.append(rigBtn, pauseBtn, resetBtn);
  }

  private togglePreviewMode(force?: boolean): void {
    const next = force !== undefined ? force : !this.isPreviewMode;
    this.isPreviewMode = next;
    this.dragOp = null;
    this.previewControlsBar.hidden = !next;
    this.syncTopControls();

    if (next) {
      this.previewPaused = false;
      this.resetPreviewSimulation();
      this.buildPreviewControlsBar();
      this.startPreviewLoop();
    } else {
      this.stopPreviewLoop();
      this.renderCanvas();
    }
    this.updateStatusBar();
  }

  private resetPreviewSimulation(): void {
    this.previewHeadX = 0;
    this.previewHeadY = 0;
    this.previewHeading = 0;
    this.previewTargetAngle = 0.2;
    this.previewElapsed = 0;
    this.previewWandering = true;
    this.previewStateTimer = 2.0;
    this.previewPose = new EnemyDesignInstanceState(this.design, 1);
    this.previewPose.resetAt(0, 0, 0);
  }

  private refreshPreviewPoseIfActive(): void {
    if (this.isPreviewMode && this.previewPose) {
      this.previewPose.setDesign(this.design, 1);
    }
  }

  private startPreviewLoop(): void {
    this.stopPreviewLoop();
    this.previewLastTime = performance.now();
    const tick = (now: number): void => {
      if (!this.isOpen || !this.isPreviewMode) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.previewLastTime) / 1000));
      this.previewLastTime = now;
      if (!this.previewPaused) {
        this.stepPreviewSimulation(dt);
      }
      this.renderCanvas();
      this.previewRafId = window.requestAnimationFrame(tick);
    };
    this.previewRafId = window.requestAnimationFrame(tick);
  }

  private stopPreviewLoop(): void {
    if (this.previewRafId !== null) {
      window.cancelAnimationFrame(this.previewRafId);
      this.previewRafId = null;
    }
  }

  private stepPreviewSimulation(dt: number): void {
    if (!this.previewPose) {
      this.resetPreviewSimulation();
    }
    const pose = this.previewPose!;
    const scaledDt = dt * this.previewSpeedScale;
    this.previewElapsed += scaledDt;

    const halfW = (this.canvas.clientWidth * 0.42) / this.ppu;
    const halfH = (this.canvas.clientHeight * 0.38) / this.ppu;
    const maxBoundX = Math.max(2.5, halfW);
    const maxBoundY = Math.max(2.0, halfH);

    let speed = 0;

    if (this.previewMotionMode === 'mouse') {
      const targetX = this.cursorInside ? this.cursorWorldX : 0;
      const targetY = this.cursorInside ? this.cursorWorldY : 0;
      const dx = targetX - this.previewHeadX;
      const dy = targetY - this.previewHeadY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.12) {
        const desiredAngle = Math.atan2(dy, dx);
        this.previewHeading +=
          normalizeAngleDelta(desiredAngle - this.previewHeading) *
          Math.min(1, scaledDt * 7.5);
        speed = Math.min(2.6, dist * 2.2) * this.previewSpeedScale;
        this.previewHeadX += Math.cos(this.previewHeading) * speed * dt;
        this.previewHeadY += Math.sin(this.previewHeading) * speed * dt;
      }
    } else if (this.previewMotionMode === 'figure8') {
      const rx = Math.min(3.4, maxBoundX * 0.78);
      const ry = Math.min(1.9, maxBoundY * 0.72);
      const t = this.previewElapsed * 0.95;
      const nextX = Math.sin(t) * rx;
      const nextY = Math.sin(t * 2) * ry * 0.65;
      const dx = nextX - this.previewHeadX;
      const dy = nextY - this.previewHeadY;
      if (Math.hypot(dx, dy) > 1e-4) {
        this.previewHeading = Math.atan2(dy, dx);
        speed = Math.hypot(dx, dy) / Math.max(1e-4, dt);
      }
      this.previewHeadX = nextX;
      this.previewHeadY = nextY;
    } else {
      // Autonomous game-like wandering inside the visible arena
      this.previewStateTimer -= scaledDt;
      if (this.previewStateTimer <= 0) {
        this.previewWandering = !this.previewWandering;
        if (this.previewWandering) {
          this.previewTargetAngle =
            this.previewHeading + (Math.random() - 0.5) * Math.PI * 1.4;
          this.previewWanderSpeed = 1.0 + Math.random() * 1.1;
          this.previewStateTimer = 1.4 + Math.random() * 2.0;
        } else {
          this.previewStateTimer = 0.5 + Math.random() * 0.8;
        }
      }

      if (this.previewWandering) {
        // Gently steer back toward center if approaching canvas edges
        if (
          Math.abs(this.previewHeadX) > maxBoundX * 0.82 ||
          Math.abs(this.previewHeadY) > maxBoundY * 0.82
        ) {
          this.previewTargetAngle = Math.atan2(-this.previewHeadY, -this.previewHeadX);
        }
        this.previewHeading +=
          normalizeAngleDelta(this.previewTargetAngle - this.previewHeading) *
          Math.min(1, scaledDt * 4.5);
        speed = this.previewWanderSpeed * this.previewSpeedScale;
        this.previewHeadX += Math.cos(this.previewHeading) * speed * dt;
        this.previewHeadY += Math.sin(this.previewHeading) * speed * dt;
      }
    }

    pose.step(this.previewHeadX, this.previewHeadY, this.previewHeading, dt, speed);
  }

  // =========================================================================
  // Coordinate Transforms & Canvas Sizing
  // =========================================================================

  private resizeCanvas(): void {
    const w = Math.max(200, this.canvasWrap.clientWidth);
    const h = Math.max(200, this.canvasWrap.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.renderCanvas();
  }

  private worldToScreen(wx: number, wy: number): { x: number; y: number } {
    const cx = this.canvas.clientWidth * 0.5;
    const cy = this.canvas.clientHeight * 0.5;
    return {
      x: cx + (wx - this.panX) * this.ppu,
      y: cy + (wy - this.panY) * this.ppu,
    };
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const cx = this.canvas.clientWidth * 0.5;
    const cy = this.canvas.clientHeight * 0.5;
    return {
      x: this.panX + (sx - cx) / this.ppu,
      y: this.panY + (sy - cy) / this.ppu,
    };
  }

  private snapValue(v: number, shiftInvert = false): number {
    const doSnap = shiftInvert ? !this.snapEnabled : this.snapEnabled;
    if (!doSnap) return roundUnits(v, 3);
    return roundUnits(Math.round(v / this.snapStep) * this.snapStep, 3);
  }

  private adjustZoom(factor: number, focusClientX?: number, focusClientY?: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const sx = focusClientX !== undefined ? focusClientX - rect.left : rect.width * 0.5;
    const sy = focusClientY !== undefined ? focusClientY - rect.top : rect.height * 0.5;
    const before = this.screenToWorld(sx, sy);

    this.ppu = Math.max(28, Math.min(420, this.ppu * factor));
    const after = this.screenToWorld(sx, sy);
    this.panX += before.x - after.x;
    this.panY += before.y - after.y;

    this.syncTopControls();
    this.renderCanvas();
  }

  private resetView(): void {
    this.panX = 0;
    this.panY = 0;
    this.ppu = 110;
    this.syncTopControls();
    this.renderCanvas();
  }

  private fitDesignInView(): void {
    if (this.design.elements.length === 0) {
      this.resetView();
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of this.design.elements) {
      const b = getElementDescriptor(el.kind).getBounds(el);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (!Number.isFinite(minX)) {
      this.resetView();
      return;
    }
    this.panX = (minX + maxX) * 0.5;
    this.panY = (minY + maxY) * 0.5;
    const spanX = Math.max(2.2, maxX - minX + 1.4);
    const spanY = Math.max(2.2, maxY - minY + 1.4);
    const w = Math.max(260, this.canvas.clientWidth);
    const h = Math.max(260, this.canvas.clientHeight);
    this.ppu = Math.max(40, Math.min(165, Math.min(w / spanX, h / spanY)));
    this.syncTopControls();
  }

  // =========================================================================
  // Hit Testing & Selection Helpers
  // =========================================================================

  private getSelectedElement(): EnemyDesignElement | null {
    if (!this.selectedElementId) return null;
    return this.design.elements.find((e) => e.id === this.selectedElementId) ?? null;
  }

  private getSelectedLink(): EnemyDesignLink | null {
    if (!this.selectedLinkId) return null;
    return this.design.links.find((l) => l.id === this.selectedLinkId) ?? null;
  }

  private validateSelection(): void {
    if (
      this.selectedElementId &&
      !this.design.elements.some((e) => e.id === this.selectedElementId)
    ) {
      this.selectedElementId = null;
    }
    if (
      this.selectedLinkId &&
      !this.design.links.some((l) => l.id === this.selectedLinkId)
    ) {
      this.selectedLinkId = null;
    }
  }

  private findBallAt(wx: number, wy: number): BallDesignElement | null {
    const tol = 8 / this.ppu;
    for (let i = this.design.elements.length - 1; i >= 0; i--) {
      const el = this.design.elements[i];
      if (el.kind !== 'ball' || el.visible === false) continue;
      if (Math.hypot(wx - el.x, wy - el.y) <= el.diameter * 0.5 + tol) {
        return el;
      }
    }
    return null;
  }

  private findElementAt(wx: number, wy: number): EnemyDesignElement | null {
    const tol = 8 / this.ppu;
    for (let i = this.design.elements.length - 1; i >= 0; i--) {
      const el = this.design.elements[i];
      if (el.visible === false) continue;
      if (getElementDescriptor(el.kind).hitTest(el, wx, wy, tol)) {
        return el;
      }
    }
    return null;
  }

  private findLinkAt(wx: number, wy: number): EnemyDesignLink | null {
    const tol = 10 / this.ppu;
    const ballsById = new Map(getDesignBalls(this.design).map((b) => [b.id, b]));
    for (let i = this.design.links.length - 1; i >= 0; i--) {
      const link = this.design.links[i];
      const a = ballsById.get(link.fromBallId);
      const b = ballsById.get(link.toBallId);
      if (!a || !b) continue;
      if (pointToSegmentDist(wx, wy, a.x, a.y, b.x, b.y) <= tol) {
        return link;
      }
    }
    return null;
  }

  private hitTestSelectionHandle(
    sx: number,
    sy: number,
  ): DragOperation | null {
    const el = this.getSelectedElement();
    if (!el || el.locked) return null;
    const hitR = 11;

    if (el.kind === 'ball') {
      const handle = this.worldToScreen(el.x + el.diameter * 0.5, el.y);
      if (Math.hypot(sx - handle.x, sy - handle.y) <= hitR) {
        return { kind: 'resize_ball', elementId: el.id };
      }
    } else if (el.kind === 'eye') {
      const handle = this.worldToScreen(el.x + el.diameter * 0.5, el.y);
      if (Math.hypot(sx - handle.x, sy - handle.y) <= hitR) {
        return { kind: 'resize_eye', elementId: el.id };
      }
    } else if (el.kind === 'stroke') {
      const p1 = this.worldToScreen(el.x1, el.y1);
      const p2 = this.worldToScreen(el.x2, el.y2);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= hitR) {
        return { kind: 'move_stroke_p1', elementId: el.id };
      }
      if (Math.hypot(sx - p2.x, sy - p2.y) <= hitR) {
        return { kind: 'move_stroke_p2', elementId: el.id };
      }
    } else {
      const rad = (el.angle * Math.PI) / 180;
      const tip = this.worldToScreen(
        el.x + Math.cos(rad) * el.length,
        el.y + Math.sin(rad) * el.length,
      );
      if (Math.hypot(sx - tip.x, sy - tip.y) <= hitR) {
        return { kind: 'move_dir_tip', elementId: el.id };
      }
    }

    return null;
  }

  // =========================================================================
  // Pointer & Keyboard Handlers
  // =========================================================================

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.isOpen) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const world = this.screenToWorld(sx, sy);
    this.cursorWorldX = world.x;
    this.cursorWorldY = world.y;
    this.cursorInside = true;

    // Middle-click, Right-click, or Space+Left-click pans the canvas
    if (event.button === 1 || event.button === 2 || (this.spacePressed && event.button === 0)) {
      this.dragOp = {
        kind: 'pan',
        startClientX: event.clientX,
        startClientY: event.clientY,
        startPanX: this.panX,
        startPanY: this.panY,
      };
      this.canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (event.button !== 0 || this.isPreviewMode) return;

    // If currently in two-click placement mode (click center -> move -> 2nd click confirm!)
    if (this.dragOp) {
      if (this.dragOp.kind === 'create_ball' && this.dragOp.clickMode) {
        this.finalizeCreateBall(this.dragOp.centerX, this.dragOp.centerY, this.dragOp.currentRadius);
        this.dragOp = null;
        return;
      }
      if (this.dragOp.kind === 'create_eye' && this.dragOp.clickMode) {
        this.finalizeCreateEye(this.dragOp.centerX, this.dragOp.centerY, this.dragOp.currentRadius);
        this.dragOp = null;
        return;
      }
      if (this.dragOp.kind === 'create_stroke' && this.dragOp.clickMode) {
        this.finalizeCreateStroke(this.dragOp.x1, this.dragOp.y1, this.dragOp.x2, this.dragOp.y2);
        this.dragOp = null;
        return;
      }
      if (this.dragOp.kind === 'create_dir' && this.dragOp.clickMode) {
        this.finalizeCreateDirectional(
          this.dragOp.tool,
          this.dragOp.x,
          this.dragOp.y,
          this.dragOp.tipX,
          this.dragOp.tipY,
        );
        this.dragOp = null;
        return;
      }
      if (this.dragOp.kind === 'create_link') {
        const targetBall = this.findBallAt(world.x, world.y);
        if (targetBall && targetBall.id !== this.dragOp.fromBallId) {
          this.addOrUpdateLink(this.dragOp.fromBallId, targetBall.id, this.dragOp.linkType);
        }
        this.dragOp = null;
        this.renderCanvas();
        return;
      }
    }

    const wx = this.snapValue(world.x, event.shiftKey);
    const wy = this.snapValue(world.y, event.shiftKey);

    // 1. SELECT TOOL
    if (this.activeTool === 'select') {
      const handleOp = this.hitTestSelectionHandle(sx, sy);
      if (handleOp) {
        this.dragOp = handleOp;
        this.canvas.setPointerCapture(event.pointerId);
        return;
      }

      const hitEl = this.findElementAt(world.x, world.y);
      if (hitEl) {
        this.selectedElementId = hitEl.id;
        this.selectedLinkId = null;
        if (!hitEl.locked) {
          this.dragOp = {
            kind: 'move_element',
            elementId: hitEl.id,
            startWorldX: world.x,
            startWorldY: world.y,
            origSnapshot: JSON.parse(JSON.stringify(hitEl)) as EnemyDesignElement,
            moved: false,
          };
          this.canvas.setPointerCapture(event.pointerId);
        }
        this.renderInspector();
        this.renderLayers();
        this.renderCanvas();
        return;
      }

      const hitLink = this.findLinkAt(world.x, world.y);
      if (hitLink) {
        this.selectedElementId = null;
        this.selectedLinkId = hitLink.id;
        this.renderInspector();
        this.renderLayers();
        this.renderCanvas();
        return;
      }

      this.selectedElementId = null;
      this.selectedLinkId = null;
      this.renderInspector();
      this.renderLayers();
      this.renderCanvas();
      return;
    }

    // 2. BALL CREATION (Click center -> drag or move mouse for diameter!)
    if (this.activeTool === 'ball') {
      this.dragOp = {
        kind: 'create_ball',
        centerX: wx,
        centerY: wy,
        currentRadius: 0.45,
        startedAt: performance.now(),
        clickMode: false,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.renderCanvas();
      return;
    }

    // 3. EYE CREATION (Click center -> drag or move mouse for diameter)
    if (this.activeTool === 'eye') {
      this.dragOp = {
        kind: 'create_eye',
        centerX: wx,
        centerY: wy,
        currentRadius: 0.12,
        startedAt: performance.now(),
        clickMode: false,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.renderCanvas();
      return;
    }

    // 4. STROKE CREATION
    if (this.activeTool === 'stroke') {
      this.dragOp = {
        kind: 'create_stroke',
        x1: wx,
        y1: wy,
        x2: wx,
        y2: wy,
        startedAt: performance.now(),
        clickMode: false,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.renderCanvas();
      return;
    }

    // 5. LINKS CREATION (Solid / Flexible)
    if (this.activeTool === 'link_rigid' || this.activeTool === 'link_flexible') {
      const ball = this.findBallAt(world.x, world.y);
      if (ball) {
        this.dragOp = {
          kind: 'create_link',
          linkType: this.activeTool === 'link_rigid' ? 'rigid' : 'flexible',
          fromBallId: ball.id,
        };
        this.renderCanvas();
      }
      return;
    }

    // 6. DIRECTIONAL ANATOMY PARTS (Mandible, Leg, Antenna, Spike)
    if (
      this.activeTool === 'mandible' ||
      this.activeTool === 'leg' ||
      this.activeTool === 'antenna' ||
      this.activeTool === 'spike'
    ) {
      this.dragOp = {
        kind: 'create_dir',
        tool: this.activeTool,
        x: wx,
        y: wy,
        tipX: wx + 0.45,
        tipY: wy,
        startedAt: performance.now(),
        clickMode: false,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.renderCanvas();
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.isOpen) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const world = this.screenToWorld(sx, sy);
    this.cursorWorldX = world.x;
    this.cursorWorldY = world.y;
    this.cursorInside = true;

    if (this.isPreviewMode) {
      this.updateStatusBar();
      return;
    }

    // Hover ball highlight for linking tools
    if (this.activeTool === 'link_rigid' || this.activeTool === 'link_flexible') {
      const hovered = this.findBallAt(world.x, world.y);
      this.hoveredBallId = hovered ? hovered.id : null;
    } else {
      this.hoveredBallId = null;
    }

    if (!this.dragOp) {
      this.updateStatusBar();
      this.renderCanvas();
      return;
    }

    const op = this.dragOp;
    const snappedX = this.snapValue(world.x, event.shiftKey);
    const snappedY = this.snapValue(world.y, event.shiftKey);

    switch (op.kind) {
      case 'pan': {
        const dx = (event.clientX - op.startClientX) / this.ppu;
        const dy = (event.clientY - op.startClientY) / this.ppu;
        this.panX = op.startPanX - dx;
        this.panY = op.startPanY - dy;
        break;
      }

      case 'move_element': {
        const el = this.design.elements.find((e) => e.id === op.elementId);
        if (!el) break;
        const rawDx = world.x - op.startWorldX;
        const rawDy = world.y - op.startWorldY;
        const dx = this.snapValue(rawDx, event.shiftKey);
        const dy = this.snapValue(rawDy, event.shiftKey);
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
          op.moved = true;
        }
        // Restore from original snapshot + delta cleanly
        Object.assign(el, JSON.parse(JSON.stringify(op.origSnapshot)));
        getElementDescriptor(el.kind).translate(el, dx, dy);
        break;
      }

      case 'resize_ball': {
        const el = this.design.elements.find((e) => e.id === op.elementId);
        if (el && el.kind === 'ball') {
          const dist = Math.hypot(world.x - el.x, world.y - el.y);
          el.diameter = Math.max(0.1, roundUnits(this.snapValue(dist * 2, event.shiftKey), 2));
        }
        break;
      }

      case 'resize_eye': {
        const el = this.design.elements.find((e) => e.id === op.elementId);
        if (el && el.kind === 'eye') {
          const dist = Math.hypot(world.x - el.x, world.y - el.y);
          el.diameter = Math.max(0.04, roundUnits(this.snapValue(dist * 2, event.shiftKey), 2));
        }
        break;
      }

      case 'move_stroke_p1': {
        const el = this.design.elements.find((e) => e.id === op.elementId);
        if (el && el.kind === 'stroke') {
          el.x1 = snappedX;
          el.y1 = snappedY;
        }
        break;
      }

      case 'move_stroke_p2': {
        const el = this.design.elements.find((e) => e.id === op.elementId);
        if (el && el.kind === 'stroke') {
          el.x2 = snappedX;
          el.y2 = snappedY;
        }
        break;
      }

      case 'move_dir_tip': {
        const el = this.design.elements.find((e) => e.id === op.elementId);
        if (
          el &&
          (el.kind === 'mandible' ||
            el.kind === 'leg' ||
            el.kind === 'antenna' ||
            el.kind === 'spike')
        ) {
          const dx = snappedX - el.x;
          const dy = snappedY - el.y;
          el.length = Math.max(0.06, roundUnits(Math.hypot(dx, dy), 2));
          el.angle = roundUnits((Math.atan2(dy, dx) * 180) / Math.PI, 1);
        }
        break;
      }

      case 'create_ball': {
        const dist = Math.hypot(world.x - op.centerX, world.y - op.centerY);
        const snappedDiam = Math.max(0.12, this.snapValue(dist * 2, event.shiftKey));
        op.currentRadius = snappedDiam * 0.5;
        break;
      }

      case 'create_eye': {
        const dist = Math.hypot(world.x - op.centerX, world.y - op.centerY);
        const snappedDiam = Math.max(0.06, this.snapValue(dist * 2, event.shiftKey));
        op.currentRadius = snappedDiam * 0.5;
        break;
      }

      case 'create_stroke': {
        op.x2 = snappedX;
        op.y2 = snappedY;
        break;
      }

      case 'create_dir': {
        op.tipX = snappedX;
        op.tipY = snappedY;
        break;
      }

      case 'create_link':
        break;
    }

    this.updateStatusBar();
    this.renderCanvas();
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (!this.isOpen || !this.dragOp) return;
    const op = this.dragOp;
    const rect = this.canvas.getBoundingClientRect();
    const world = this.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);

    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }

    if (op.kind === 'pan') {
      this.dragOp = null;
      return;
    }

    if (op.kind === 'move_element') {
      this.dragOp = null;
      if (op.moved) {
        this.pushHistory();
        this.renderInspector();
      }
      this.renderCanvas();
      return;
    }

    if (
      op.kind === 'resize_ball' ||
      op.kind === 'resize_eye' ||
      op.kind === 'move_stroke_p1' ||
      op.kind === 'move_stroke_p2' ||
      op.kind === 'move_dir_tip'
    ) {
      this.dragOp = null;
      this.pushHistory();
      this.renderInspector();
      this.renderCanvas();
      return;
    }

    // Two-mode placement:
    // - If user dragged appreciably, finish immediately on release!
    // - If user did a quick click without dragging, stay in click-move-click mode so moving the mouse defines the diameter/endpoint and the 2nd click confirms!
    if (op.kind === 'create_ball') {
      const dragDist = Math.hypot(world.x - op.centerX, world.y - op.centerY);
      if (!op.clickMode && dragDist < 0.08 && performance.now() - op.startedAt < 280) {
        op.clickMode = true;
        this.updateStatusBar();
        this.renderCanvas();
        return;
      }
      this.finalizeCreateBall(op.centerX, op.centerY, Math.max(0.08, op.currentRadius));
      this.dragOp = null;
      return;
    }

    if (op.kind === 'create_eye') {
      const dragDist = Math.hypot(world.x - op.centerX, world.y - op.centerY);
      if (!op.clickMode && dragDist < 0.05 && performance.now() - op.startedAt < 280) {
        op.clickMode = true;
        this.updateStatusBar();
        this.renderCanvas();
        return;
      }
      this.finalizeCreateEye(op.centerX, op.centerY, Math.max(0.03, op.currentRadius));
      this.dragOp = null;
      return;
    }

    if (op.kind === 'create_stroke') {
      const dragDist = Math.hypot(op.x2 - op.x1, op.y2 - op.y1);
      if (!op.clickMode && dragDist < 0.08 && performance.now() - op.startedAt < 280) {
        op.clickMode = true;
        this.updateStatusBar();
        this.renderCanvas();
        return;
      }
      if (dragDist >= 0.04) {
        this.finalizeCreateStroke(op.x1, op.y1, op.x2, op.y2);
      }
      this.dragOp = null;
      this.renderCanvas();
      return;
    }

    if (op.kind === 'create_dir') {
      const dragDist = Math.hypot(op.tipX - op.x, op.tipY - op.y);
      if (!op.clickMode && dragDist < 0.08 && performance.now() - op.startedAt < 280) {
        op.clickMode = true;
        this.updateStatusBar();
        this.renderCanvas();
        return;
      }
      this.finalizeCreateDirectional(op.tool, op.x, op.y, op.tipX, op.tipY);
      this.dragOp = null;
      return;
    }

    if (op.kind === 'create_link') {
      const targetBall = this.findBallAt(world.x, world.y);
      if (targetBall && targetBall.id !== op.fromBallId) {
        this.addOrUpdateLink(op.fromBallId, targetBall.id, op.linkType);
        this.dragOp = null;
        this.renderCanvas();
      }
    }
  };

  private readonly handlePointerLeave = (): void => {
    this.cursorInside = false;
    this.hoveredBallId = null;
    if (!this.isPreviewMode) {
      this.renderCanvas();
    }
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!this.isOpen) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.adjustZoom(factor, event.clientX, event.clientY);
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isOpen) return;
    const target = event.target as HTMLElement | null;
    const isTyping =
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT');

    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.dragOp) {
        this.dragOp = null;
        this.renderCanvas();
      } else if (this.isPreviewMode) {
        this.togglePreviewMode(false);
      } else if (this.selectedElementId || this.selectedLinkId) {
        this.selectedElementId = null;
        this.selectedLinkId = null;
        this.renderInspector();
        this.renderLayers();
        this.renderCanvas();
      }
      return;
    }

    if (isTyping) return;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      this.redo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      this.duplicateSelectedElement();
      return;
    }

    if (event.code === 'Space') {
      event.preventDefault();
      this.spacePressed = true;
      this.canvas.style.cursor = 'grab';
      return;
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.deleteSelected();
      return;
    }

    const keyUpper = event.key.toUpperCase();
    const matchingTool = TOOL_BUTTONS.find((t) => t.shortcut === keyUpper);
    if (matchingTool && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.selectTool(matchingTool.id);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      this.spacePressed = false;
      this.canvas.style.cursor = this.activeTool === 'select' ? 'default' : 'crosshair';
    }
  };

  // =========================================================================
  // Element & Link Mutations
  // =========================================================================

  private finalizeCreateBall(cx: number, cy: number, radius: number): void {
    const ballCount = getDesignBalls(this.design).length;
    const diameter = Math.max(0.12, roundUnits(radius * 2, 2));
    const id = generateElementId('ball');
    const ball: BallDesignElement = {
      id,
      kind: 'ball',
      name: ballCount === 0 ? 'Tête' : `Boule ${ballCount + 1}`,
      x: roundUnits(cx, 3),
      y: roundUnits(cy, 3),
      diameter,
      fillColor: this.defaults.ballFill,
      outlineColor: this.defaults.ballOutline,
      outlineWidth: Math.min(diameter * 0.45, this.defaults.ballOutlineWidth),
    };
    this.design.elements.push(ball);
    if (!this.design.headBallId) {
      this.design.headBallId = id;
    }
    this.selectedElementId = id;
    this.selectedLinkId = null;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private finalizeCreateEye(cx: number, cy: number, radius: number): void {
    const count = this.design.elements.filter((e) => e.kind === 'eye').length;
    const id = generateElementId('eye');
    const attach = findNearestBallId(this.design, cx, cy) ?? undefined;
    const eye: EyeDesignElement = {
      id,
      kind: 'eye',
      name: `Œil ${count + 1}`,
      x: roundUnits(cx, 3),
      y: roundUnits(cy, 3),
      diameter: Math.max(0.05, roundUnits(radius * 2, 2)),
      color: this.defaults.eyeColor,
      pupilColor: this.defaults.eyePupilColor,
      pupilRatio: this.defaults.eyePupilRatio,
      hasHighlight: this.defaults.eyeHighlight,
      ...(attach ? { attachBallId: attach } : {}),
    };
    this.design.elements.push(eye);
    this.selectedElementId = id;
    this.selectedLinkId = null;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private finalizeCreateStroke(x1: number, y1: number, x2: number, y2: number): void {
    const count = this.design.elements.filter((e) => e.kind === 'stroke').length;
    const id = generateElementId('stroke');
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const attach = findNearestBallId(this.design, mx, my) ?? undefined;
    const stroke: StrokeDesignElement = {
      id,
      kind: 'stroke',
      name: `Trait ${count + 1}`,
      x1: roundUnits(x1, 3),
      y1: roundUnits(y1, 3),
      x2: roundUnits(x2, 3),
      y2: roundUnits(y2, 3),
      thickness: this.defaults.strokeThickness,
      color: this.defaults.strokeColor,
      cap: this.defaults.strokeCap,
      ...(attach ? { attachBallId: attach } : {}),
    };
    this.design.elements.push(stroke);
    this.selectedElementId = id;
    this.selectedLinkId = null;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private finalizeCreateDirectional(
    tool: 'mandible' | 'leg' | 'antenna' | 'spike',
    x: number,
    y: number,
    tipX: number,
    tipY: number,
  ): void {
    const dx = tipX - x;
    const dy = tipY - y;
    const rawLen = Math.hypot(dx, dy);
    const length = Math.max(0.12, roundUnits(rawLen > 0.05 ? rawLen : 0.45, 2));
    const angle = rawLen > 0.05 ? roundUnits((Math.atan2(dy, dx) * 180) / Math.PI, 1) : 0;
    const attach = findNearestBallId(this.design, x, y) ?? undefined;
    const count = this.design.elements.filter((e) => e.kind === tool).length;
    const id = generateElementId(tool);

    let created: EnemyDesignElement;
    if (tool === 'mandible') {
      const m: MandibleDesignElement = {
        id,
        kind: 'mandible',
        name: `Mandibule ${count + 1}`,
        x: roundUnits(x, 3),
        y: roundUnits(y, 3),
        length,
        thickness: this.defaults.mandibleThickness,
        angle,
        curve: this.defaults.mandibleCurve,
        color: this.defaults.mandibleColor,
        ...(attach ? { attachBallId: attach } : {}),
      };
      created = m;
    } else if (tool === 'leg') {
      const l: LegDesignElement = {
        id,
        kind: 'leg',
        name: `Patte ${count + 1}`,
        x: roundUnits(x, 3),
        y: roundUnits(y, 3),
        length,
        thickness: this.defaults.legThickness,
        angle,
        bend: this.defaults.legBend,
        color: this.defaults.legColor,
        animateWalk: this.defaults.legAnimateWalk,
        ...(attach ? { attachBallId: attach } : {}),
      };
      created = l;
    } else if (tool === 'antenna') {
      const a: AntennaDesignElement = {
        id,
        kind: 'antenna',
        name: `Antenne ${count + 1}`,
        x: roundUnits(x, 3),
        y: roundUnits(y, 3),
        length,
        thickness: this.defaults.antennaThickness,
        angle,
        curve: this.defaults.antennaCurve,
        tipDiameter: this.defaults.antennaTipDiameter,
        color: this.defaults.antennaColor,
        ...(attach ? { attachBallId: attach } : {}),
      };
      created = a;
    } else {
      const sp: SpikeDesignElement = {
        id,
        kind: 'spike',
        name: `Pique ${count + 1}`,
        x: roundUnits(x, 3),
        y: roundUnits(y, 3),
        length,
        baseWidth: this.defaults.spikeBaseWidth,
        angle,
        fillColor: this.defaults.spikeFill,
        outlineColor: this.defaults.spikeOutline,
        outlineWidth: this.defaults.spikeOutlineWidth,
        ...(attach ? { attachBallId: attach } : {}),
      };
      created = sp;
    }

    // Place legs/mandibles/spikes behind balls by default if balls exist, eyes/antennae on top!
    if (tool === 'leg' || tool === 'mandible' || tool === 'spike') {
      this.design.elements.unshift(created);
    } else {
      this.design.elements.push(created);
    }
    this.selectedElementId = id;
    this.selectedLinkId = null;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private addOrUpdateLink(
    fromBallId: string,
    toBallId: string,
    type: EnemyDesignLinkType,
  ): void {
    const existing = this.design.links.find(
      (l) =>
        (l.fromBallId === fromBallId && l.toBallId === toBallId) ||
        (l.fromBallId === toBallId && l.toBallId === fromBallId),
    );
    if (existing) {
      existing.type = type;
      this.selectedLinkId = existing.id;
      this.selectedElementId = null;
    } else {
      const id = generateElementId('link');
      this.design.links.push({ id, fromBallId, toBallId, type });
      this.selectedLinkId = id;
      this.selectedElementId = null;
    }
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private setHeadBall(ballId: string): void {
    this.design.headBallId = ballId;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private duplicateSelectedElement(idOverride?: string): void {
    const targetId = idOverride ?? this.selectedElementId;
    if (!targetId) return;
    const idx = this.design.elements.findIndex((e) => e.id === targetId);
    if (idx === -1) return;

    const copy = JSON.parse(JSON.stringify(this.design.elements[idx])) as EnemyDesignElement;
    copy.id = generateElementId(copy.kind);
    copy.name = `${copy.name} (copie)`;
    getElementDescriptor(copy.kind).translate(copy, 0.25, 0.25);

    this.design.elements.splice(idx + 1, 0, copy);
    this.selectedElementId = copy.id;
    this.selectedLinkId = null;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private mirrorDuplicateSelectedY(idOverride?: string): void {
    const targetId = idOverride ?? this.selectedElementId;
    if (!targetId) return;
    const idx = this.design.elements.findIndex((e) => e.id === targetId);
    if (idx === -1) return;

    const copy = JSON.parse(JSON.stringify(this.design.elements[idx])) as EnemyDesignElement;
    copy.id = generateElementId(copy.kind);
    copy.name = `${copy.name} (sym.)`;
    getElementDescriptor(copy.kind).mirrorY(copy);

    this.design.elements.splice(idx + 1, 0, copy);
    this.selectedElementId = copy.id;
    this.selectedLinkId = null;
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private deleteElementById(id: string): void {
    const idx = this.design.elements.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const removed = this.design.elements[idx];
    this.design.elements.splice(idx, 1);

    if (removed.kind === 'ball') {
      this.design.links = this.design.links.filter(
        (l) => l.fromBallId !== id && l.toBallId !== id,
      );
      for (const el of this.design.elements) {
        if ('attachBallId' in el && el.attachBallId === id) {
          delete el.attachBallId;
        }
      }
      if (this.design.headBallId === id) {
        this.design.headBallId = getDesignBalls(this.design)[0]?.id ?? null;
      }
    }

    if (this.selectedElementId === id) {
      this.selectedElementId = null;
    }
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private deleteLinkById(id: string): void {
    const idx = this.design.links.findIndex((l) => l.id === id);
    if (idx === -1) return;
    this.design.links.splice(idx, 1);
    if (this.selectedLinkId === id) {
      this.selectedLinkId = null;
    }
    this.pushHistory();
    this.renderInspector();
    this.renderLayers();
    this.renderCanvas();
  }

  private deleteSelected(): void {
    if (this.selectedElementId) {
      this.deleteElementById(this.selectedElementId);
    } else if (this.selectedLinkId) {
      this.deleteLinkById(this.selectedLinkId);
    }
  }

  private moveLayer(id: string, delta: number): void {
    const idx = this.design.elements.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const nextIdx = Math.max(0, Math.min(this.design.elements.length - 1, idx + delta));
    if (nextIdx === idx) return;
    const [item] = this.design.elements.splice(idx, 1);
    this.design.elements.splice(nextIdx, 0, item);
    this.pushHistory();
    this.renderLayers();
    this.renderCanvas();
  }

  // =========================================================================
  // Canvas Rendering (Edit Mode + Live Movement Preview Mode)
  // =========================================================================

  private renderCanvas(): void {
    const ctx = this.ctx;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w <= 0 || h <= 0) return;

    ctx.clearRect(0, 0, w, h);

    // 1. Meadow background matching Flower.io aesthetic
    ctx.fillStyle = this.isPreviewMode ? '#1ea761' : '#1b8f54';
    ctx.fillRect(0, 0, w, h);

    this.drawGrid(ctx, w, h);

    if (this.isPreviewMode) {
      this.drawPreviewMob(ctx);
      return;
    }

    // 2. Forward heading indicator (+X = Avant)
    this.drawForwardAxisIndicator(ctx, w, h);

    // 3. Draw design elements in layer order (bottom -> top)
    ctx.save();
    const origin = this.worldToScreen(0, 0);
    ctx.translate(origin.x, origin.y);
    for (let i = 0; i < this.design.elements.length; i++) {
      const el = this.design.elements[i];
      if (el.visible === false) continue;
      getElementDescriptor(el.kind).drawCanvas2D(ctx, el, this.ppu, {
        ...STATIC_ANIM_CONTEXT,
        elementIndex: i,
      });
    }
    ctx.restore();

    // 4. Draw structural links overlay (Solid vs Flexible)
    this.drawLinksOverlay(ctx);

    // 5. Draw head ball crown / direction badge
    this.drawHeadIndicator(ctx);

    // 6. Draw hovered ball ring (for link tools)
    if (this.hoveredBallId) {
      const hb = getDesignBalls(this.design).find((b) => b.id === this.hoveredBallId);
      if (hb) {
        const sc = this.worldToScreen(hb.x, hb.y);
        ctx.save();
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, hb.diameter * 0.5 * this.ppu + 5, 0, Math.PI * 2);
        ctx.strokeStyle = this.activeTool === 'link_rigid' ? '#ffd54f' : '#5ce1e6';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. Draw selection outline & manipulation handles
    this.drawSelectionOverlay(ctx);

    // 8. Draw live creation ghost & unit dimensions HUD
    this.drawCreationPreview(ctx);
  }

  private drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const topLeft = this.screenToWorld(0, 0);
    const botRight = this.screenToWorld(w, h);

    const minorStep = this.ppu >= 75 ? 0.5 : 1;
    const majorStep = 1;

    // Minor grid
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (
      let x = Math.floor(topLeft.x / minorStep) * minorStep;
      x <= botRight.x;
      x += minorStep
    ) {
      const sx = this.worldToScreen(x, 0).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (
      let y = Math.floor(topLeft.y / minorStep) * minorStep;
      y <= botRight.y;
      y += minorStep
    ) {
      const sy = this.worldToScreen(0, y).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // Major 1-unit grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (
      let x = Math.floor(topLeft.x / majorStep) * majorStep;
      x <= botRight.x;
      x += majorStep
    ) {
      const sx = this.worldToScreen(x, 0).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (
      let y = Math.floor(topLeft.y / majorStep) * majorStep;
      y <= botRight.y;
      y += majorStep
    ) {
      const sy = this.worldToScreen(0, y).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // Origin axes & unit tick labels (edit mode)
    if (!this.isPreviewMode) {
      const origin = this.worldToScreen(0, 0);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, origin.y);
      ctx.lineTo(w, origin.y);
      ctx.moveTo(origin.x, 0);
      ctx.lineTo(origin.x, h);
      ctx.stroke();

      ctx.font = '700 11px Ubuntu, "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.textAlign = 'center';
      for (
        let x = Math.ceil(topLeft.x);
        x <= Math.floor(botRight.x);
        x++
      ) {
        if (x === 0) continue;
        const sx = this.worldToScreen(x, 0).x;
        ctx.fillText(`${x}u`, sx, 14);
      }
      ctx.textAlign = 'left';
      for (
        let y = Math.ceil(topLeft.y);
        y <= Math.floor(botRight.y);
        y++
      ) {
        if (y === 0) continue;
        const sy = this.worldToScreen(0, y).y;
        ctx.fillText(`${y}u`, 6, sy + 4);
      }
    }

    // Scale bar bottom-left (1 unit reference!)
    const barPx = this.ppu;
    const bx = 14;
    const by = h - 14;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(bx, by - 5);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.lineTo(bx + barPx, by - 5);
    ctx.stroke();
    ctx.font = '700 12px Ubuntu, "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText('1.0 u', bx + barPx * 0.5, by - 6);
    ctx.restore();
  }

  private drawForwardAxisIndicator(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
  ): void {
    const arrowY = 22;
    const arrowX = w - 88;

    ctx.save();
    ctx.fillStyle = 'rgba(30, 16, 48, 0.72)';
    ctx.strokeStyle = 'rgba(245, 220, 82, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(arrowX - 6, arrowY - 12, 82, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 11.5px Ubuntu, "Segoe UI", sans-serif';
    ctx.fillStyle = '#f5dc52';
    ctx.textAlign = 'center';
    ctx.fillText('AVANT →', arrowX + 35, arrowY + 4);
    ctx.restore();
  }

  private drawLinksOverlay(ctx: CanvasRenderingContext2D): void {
    const ballsById = new Map(getDesignBalls(this.design).map((b) => [b.id, b]));
    for (const link of this.design.links) {
      const a = ballsById.get(link.fromBallId);
      const b = ballsById.get(link.toBallId);
      if (!a || !b) continue;
      const p1 = this.worldToScreen(a.x, a.y);
      const p2 = this.worldToScreen(b.x, b.y);
      const isSelected = link.id === this.selectedLinkId;
      this.drawSingleLinkVisual(ctx, p1.x, p1.y, p2.x, p2.y, link.type, isSelected);
    }
  }

  private drawSingleLinkVisual(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    type: EnemyDesignLinkType,
    isSelected: boolean,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const nx = -dy / len;
    const ny = dx / len;
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;

    ctx.save();
    if (type === 'rigid') {
      // Bold double-rail amber/gold bar for Solid (mouvement commun)
      ctx.strokeStyle = isSelected ? '#ffffff' : '#1e1e1e';
      ctx.lineWidth = isSelected ? 10 : 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffca3a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x1 + nx * 2.4, y1 + ny * 2.4);
      ctx.lineTo(x2 + nx * 2.4, y2 + ny * 2.4);
      ctx.moveTo(x1 - nx * 2.4, y1 - ny * 2.4);
      ctx.lineTo(x2 - nx * 2.4, y2 - ny * 2.4);
      ctx.stroke();

      // Rigid diamond node at midpoint
      ctx.fillStyle = '#ffca3a';
      ctx.strokeStyle = '#1e1e1e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx, my - 6);
      ctx.lineTo(mx + 6, my);
      ctx.lineTo(mx, my + 6);
      ctx.lineTo(mx - 6, my);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Dashed cyan spring line for Flexible (suivi)
      ctx.strokeStyle = isSelected ? '#ffffff' : '#1e1e1e';
      ctx.lineWidth = isSelected ? 8 : 6.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#5ce1e6';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Flexible circle node at midpoint
      ctx.fillStyle = '#5ce1e6';
      ctx.strokeStyle = '#1e1e1e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Anchor dots at both centers
    for (const [px, py] of [
      [x1, y1],
      [x2, y2],
    ]) {
      ctx.fillStyle = type === 'rigid' ? '#ffca3a' : '#5ce1e6';
      ctx.strokeStyle = '#1e1e1e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHeadIndicator(ctx: CanvasRenderingContext2D): void {
    const head = resolveHeadBall(this.design);
    if (!head || head.visible === false) return;
    const sc = this.worldToScreen(head.x, head.y);
    const rPx = head.diameter * 0.5 * this.ppu;

    ctx.save();
    // Forward direction arrow protruding from head center
    const arrowLen = Math.max(18, rPx * 0.72);
    ctx.strokeStyle = '#1e1e1e';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sc.x, sc.y);
    ctx.lineTo(sc.x + arrowLen, sc.y);
    ctx.stroke();

    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(sc.x, sc.y);
    ctx.lineTo(sc.x + arrowLen, sc.y);
    ctx.moveTo(sc.x + arrowLen - 7, sc.y - 5);
    ctx.lineTo(sc.x + arrowLen, sc.y);
    ctx.lineTo(sc.x + arrowLen - 7, sc.y + 5);
    ctx.stroke();

    // Small golden crown pill above head ball
    const tagY = sc.y - rPx - 14;
    ctx.fillStyle = '#3b2161';
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(sc.x - 28, tagY - 10, 56, 20, 5);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 11px Ubuntu, "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffd54f';
    ctx.textAlign = 'center';
    ctx.fillText('👑 TÊTE', sc.x, tagY + 4);
    ctx.restore();
  }

  private drawSelectionOverlay(ctx: CanvasRenderingContext2D): void {
    const el = this.getSelectedElement();
    if (!el) return;

    const bounds = getElementDescriptor(el.kind).getBounds(el);
    const tl = this.worldToScreen(bounds.minX, bounds.minY);
    const br = this.worldToScreen(bounds.maxX, bounds.maxY);

    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(tl.x - 4, tl.y - 4, br.x - tl.x + 8, br.y - tl.y + 8);
    ctx.setLineDash([]);

    const drawHandle = (hx: number, hy: number, color = '#ffd54f'): void => {
      ctx.beginPath();
      ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#1e1e1e';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    };

    if (el.kind === 'ball' || el.kind === 'eye') {
      const h = this.worldToScreen(el.x + el.diameter * 0.5, el.y);
      drawHandle(h.x, h.y, '#ffd54f');
      // Diameter badge
      this.drawFloatingBadge(ctx, h.x + 34, h.y, `Ø ${fmtUnits(el.diameter)}`);
    } else if (el.kind === 'stroke') {
      const p1 = this.worldToScreen(el.x1, el.y1);
      const p2 = this.worldToScreen(el.x2, el.y2);
      drawHandle(p1.x, p1.y, '#5ce1e6');
      drawHandle(p2.x, p2.y, '#ffd54f');
    } else {
      const rad = (el.angle * Math.PI) / 180;
      const tip = this.worldToScreen(
        el.x + Math.cos(rad) * el.length,
        el.y + Math.sin(rad) * el.length,
      );
      drawHandle(tip.x, tip.y, '#ffd54f');
    }
    ctx.restore();
  }

  private drawCreationPreview(ctx: CanvasRenderingContext2D): void {
    if (!this.dragOp) return;
    const op = this.dragOp;

    ctx.save();
    if (op.kind === 'create_ball') {
      const c = this.worldToScreen(op.centerX, op.centerY);
      const rPx = Math.max(4, op.currentRadius * this.ppu);
      const outPx = Math.min(rPx * 0.85, this.defaults.ballOutlineWidth * this.ppu);

      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
      ctx.fillStyle = this.defaults.ballOutline;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(1, rPx - outPx), 0, Math.PI * 2);
      ctx.fillStyle = this.defaults.ballFill;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Center dot + Diameter measurement line
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(c.x - rPx, c.y);
      ctx.lineTo(c.x + rPx, c.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffd54f';
      ctx.beginPath();
      ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
      ctx.fill();

      this.drawFloatingBadge(
        ctx,
        c.x,
        c.y - rPx - 16,
        `Ø ${fmtUnits(op.currentRadius * 2)}`,
      );
    } else if (op.kind === 'create_eye') {
      const c = this.worldToScreen(op.centerX, op.centerY);
      const rPx = Math.max(3, op.currentRadius * this.ppu);
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
      ctx.fillStyle = this.defaults.eyeColor;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      this.drawFloatingBadge(ctx, c.x, c.y - rPx - 14, `Ø ${fmtUnits(op.currentRadius * 2)}`);
    } else if (op.kind === 'create_stroke') {
      const p1 = this.worldToScreen(op.x1, op.y1);
      const p2 = this.worldToScreen(op.x2, op.y2);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = this.defaults.strokeColor;
      ctx.lineWidth = Math.max(2, this.defaults.strokeThickness * this.ppu);
      ctx.lineCap = this.defaults.strokeCap;
      ctx.stroke();

      const len = Math.hypot(op.x2 - op.x1, op.y2 - op.y1);
      this.drawFloatingBadge(ctx, (p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5 - 16, fmtUnits(len));
    } else if (op.kind === 'create_dir') {
      const p1 = this.worldToScreen(op.x, op.y);
      const p2 = this.worldToScreen(op.tipX, op.tipY);
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const len = Math.hypot(op.tipX - op.x, op.tipY - op.y);
      this.drawFloatingBadge(ctx, p2.x, p2.y - 16, fmtUnits(len));
    } else if (op.kind === 'create_link') {
      const fromBall = getDesignBalls(this.design).find((b) => b.id === op.fromBallId);
      if (fromBall) {
        const p1 = this.worldToScreen(fromBall.x, fromBall.y);
        const p2 = this.worldToScreen(this.cursorWorldX, this.cursorWorldY);
        this.drawSingleLinkVisual(ctx, p1.x, p1.y, p2.x, p2.y, op.linkType, true);
      }
    }
    ctx.restore();
  }

  private drawFloatingBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
  ): void {
    ctx.save();
    ctx.font = '700 12px Ubuntu, "Segoe UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const bw = tw + 14;
    const bh = 22;
    ctx.fillStyle = 'rgba(34, 18, 56, 0.92)';
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - bw * 0.5, y - bh * 0.5, bw, bh, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 4);
    ctx.restore();
  }

  private drawPreviewMob(ctx: CanvasRenderingContext2D): void {
    if (!this.previewPose) return;
    const pose = this.previewPose;

    // Subtle target cursor ring in "Suivre souris" mode
    if (this.previewMotionMode === 'mouse' && this.cursorInside) {
      const cp = this.worldToScreen(this.cursorWorldX, this.cursorWorldY);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 10, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 213, 79, 0.7)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Draw every layer transformed by its attached ball's live animated pose
    for (let i = 0; i < this.design.elements.length; i++) {
      const el = this.design.elements[i];
      if (el.visible === false) continue;
      const attachId = pose.getAttachBallIdForElement(i);
      const bp = attachId ? pose.ballPoseMap.get(attachId) : undefined;

      const worldOriginX = bp ? bp.x : this.previewHeadX;
      const worldOriginY = bp ? bp.y : this.previewHeadY;
      const angle = bp ? bp.angle : this.previewHeading;
      const restX = bp ? bp.restX : pose.headRestX;
      const restY = bp ? bp.restY : pose.headRestY;
      const sc = this.worldToScreen(worldOriginX, worldOriginY);

      const anim: ElementAnimationContext = {
        walkPhase: pose.walkPhase,
        moveIntensity: pose.moveIntensity,
        elementIndex: i,
      };

      ctx.save();
      ctx.translate(sc.x, sc.y);
      ctx.rotate(angle);
      ctx.translate(-restX * this.ppu, -restY * this.ppu);
      getElementDescriptor(el.kind).drawCanvas2D(ctx, el, this.ppu, anim);
      ctx.restore();
    }

    // Optional live rig skeleton overlay
    if (this.previewShowRig) {
      for (const link of this.design.links) {
        const a = pose.ballPoseMap.get(link.fromBallId);
        const b = pose.ballPoseMap.get(link.toBallId);
        if (!a || !b) continue;
        const p1 = this.worldToScreen(a.x, a.y);
        const p2 = this.worldToScreen(b.x, b.y);
        this.drawSingleLinkVisual(ctx, p1.x, p1.y, p2.x, p2.y, link.type, false);
      }
      const headScreen = this.worldToScreen(this.previewHeadX, this.previewHeadY);
      ctx.save();
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(headScreen.x, headScreen.y);
      ctx.lineTo(
        headScreen.x + Math.cos(this.previewHeading) * 32,
        headScreen.y + Math.sin(this.previewHeading) * 32,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  private updateStatusBar(): void {
    const ballsCount = getDesignBalls(this.design).length;
    const linksCount = this.design.links.length;
    const coords = `X: ${this.cursorWorldX.toFixed(2)} u  •  Y: ${this.cursorWorldY.toFixed(2)} u`;

    if (this.isPreviewMode) {
      this.statusBar.textContent = `PRÉVISUALISATION EN MOUVEMENT  |  ${ballsCount} boules • ${linksCount} liaisons  |  ${coords}`;
      return;
    }

    const activeToolMeta = TOOL_BUTTONS.find((t) => t.id === this.activeTool);
    let hint = activeToolMeta?.hint ?? '';
    if (this.dragOp?.kind === 'create_ball' && this.dragOp.clickMode) {
      hint = 'Déplacez la souris pour ajuster le diamètre, puis cliquez pour valider (Échap pour annuler)';
    } else if (this.dragOp?.kind === 'create_link') {
      hint = 'Cliquez sur une seconde boule pour terminer la liaison (Échap pour annuler)';
    }

    this.statusBar.textContent = `${hint}  |  ${coords}  |  Molette: Zoom • Clic droit/Espace: Déplacer vue`;
  }

  // =========================================================================
  // Right Sidebar: Inspector (Selected Element / Link / Tool Defaults)
  // =========================================================================

  private renderInspector(): void {
    this.inspectorContainer.replaceChildren();

    const header = document.createElement('div');
    header.className = 'design-sidebar-title outlined-text';

    const selectedEl = this.getSelectedElement();
    const selectedLink = this.getSelectedLink();

    if (selectedEl) {
      const desc = getElementDescriptor(selectedEl.kind);
      header.textContent = `Propriétés • ${desc.label}`;
      this.inspectorContainer.appendChild(header);
      this.renderElementInspector(selectedEl);
      return;
    }

    if (selectedLink) {
      header.textContent = 'Propriétés • Liaison';
      this.inspectorContainer.appendChild(header);
      this.renderLinkInspector(selectedLink);
      return;
    }

    const toolMeta = TOOL_BUTTONS.find((t) => t.id === this.activeTool);
    header.textContent = `Outil • ${toolMeta?.label ?? 'Paramètres'}`;
    this.inspectorContainer.appendChild(header);
    this.renderToolDefaultsInspector();
  }

  private renderElementInspector(el: EnemyDesignElement): void {
    const body = document.createElement('div');
    body.className = 'design-inspector-body';

    // Quick Action Row: Duplicate / Mirror Y / Delete
    const actionRow = document.createElement('div');
    actionRow.className = 'design-quick-actions';

    const dupBtn = this.makeMiniBtn('⧉ Dupliquer', () => this.duplicateSelectedElement());
    const mirrorBtn = this.makeMiniBtn('⇅ Symétrie Y', () => this.mirrorDuplicateSelectedY());
    mirrorBtn.title = 'Créer une copie symétrique de l’autre côté de l’axe horizontal';
    const delBtn = this.makeMiniBtn('🗑 Suppr.', () => this.deleteElementById(el.id));
    delBtn.classList.add('editor-btn-danger');
    actionRow.append(dupBtn, mirrorBtn, delBtn);
    body.appendChild(actionRow);

    // Name input
    body.appendChild(
      this.makeTextRow('Nom', el.name, (val) => {
        el.name = val;
        this.pushHistory();
        this.renderLayers();
      }),
    );

    // Head designation button for Balls!
    if (el.kind === 'ball') {
      const isHead = resolveHeadBall(this.design)?.id === el.id;
      const headBtn = document.createElement('button');
      headBtn.type = 'button';
      headBtn.className = isHead
        ? 'editor-btn editor-btn-sm design-head-btn is-head outlined-text'
        : 'editor-btn editor-btn-sm design-head-btn outlined-text';
      headBtn.textContent = isHead
        ? '👑 Boule tête (Tractrice active)'
        : '👑 Définir comme tête (Tractrice)';
      headBtn.disabled = isHead;
      headBtn.addEventListener('click', () => this.setHeadBall(el.id));
      body.appendChild(headBtn);
    }

    const grid = document.createElement('div');
    grid.className = 'design-prop-grid';

    if (el.kind === 'ball') {
      grid.append(
        this.makeNumRow('Centre X (u)', el.x, -30, 30, 0.05, (v) => {
          el.x = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Centre Y (u)', el.y, -30, 30, 0.05, (v) => {
          el.y = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Diamètre (u)', el.diameter, 0.08, 16, 0.05, (v) => {
          el.diameter = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Ép. contour (u)', el.outlineWidth, 0, 3, 0.01, (v) => {
          el.outlineWidth = v;
          this.defaults.ballOutlineWidth = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeColorRow('Remplissage', el.fillColor, (hex) => {
          el.fillColor = hex;
          this.defaults.ballFill = hex;
          this.commitPropChange(false);
        }),
      );
      body.appendChild(
        this.makeColorRow('Contour', el.outlineColor, (hex) => {
          el.outlineColor = hex;
          this.defaults.ballOutline = hex;
          this.commitPropChange(false);
        }),
      );
      const autoOutBtn = this.makeMiniBtn('Auto-assombrir contour', () => {
        el.outlineColor = darkenHex(el.fillColor, 0.72);
        this.defaults.ballOutline = el.outlineColor;
        this.pushHistory();
        this.renderInspector();
        this.renderCanvas();
      });
      body.appendChild(autoOutBtn);
    } else if (el.kind === 'stroke') {
      grid.append(
        this.makeNumRow('X1 (u)', el.x1, -30, 30, 0.05, (v) => {
          el.x1 = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y1 (u)', el.y1, -30, 30, 0.05, (v) => {
          el.y1 = v;
          this.commitPropChange();
        }),
        this.makeNumRow('X2 (u)', el.x2, -30, 30, 0.05, (v) => {
          el.x2 = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y2 (u)', el.y2, -30, 30, 0.05, (v) => {
          el.y2 = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Épaisseur (u)', el.thickness, 0.01, 4, 0.01, (v) => {
          el.thickness = v;
          this.defaults.strokeThickness = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeSelectRow(
          'Extrémités',
          el.cap,
          [
            { value: 'round', label: 'Arrondies' },
            { value: 'butt', label: 'Droites' },
          ],
          (v) => {
            el.cap = v === 'butt' ? 'butt' : 'round';
            this.defaults.strokeCap = el.cap;
            this.commitPropChange();
          },
        ),
      );
      body.appendChild(
        this.makeColorRow('Couleur', el.color, (hex) => {
          el.color = hex;
          this.defaults.strokeColor = hex;
          this.commitPropChange(false);
        }),
      );
    } else if (el.kind === 'eye') {
      grid.append(
        this.makeNumRow('X (u)', el.x, -30, 30, 0.05, (v) => {
          el.x = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y (u)', el.y, -30, 30, 0.05, (v) => {
          el.y = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Diamètre (u)', el.diameter, 0.03, 6, 0.02, (v) => {
          el.diameter = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Ratio pupille', el.pupilRatio, 0, 0.9, 0.05, (v) => {
          el.pupilRatio = v;
          this.defaults.eyePupilRatio = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeColorRow('Couleur œil', el.color, (hex) => {
          el.color = hex;
          this.defaults.eyeColor = hex;
          this.commitPropChange(false);
        }),
      );
      body.appendChild(
        this.makeColorRow('Couleur pupille', el.pupilColor, (hex) => {
          el.pupilColor = hex;
          this.defaults.eyePupilColor = hex;
          this.commitPropChange(false);
        }),
      );
      body.appendChild(
        this.makeToggleRow('Reflet blanc', el.hasHighlight, (checked) => {
          el.hasHighlight = checked;
          this.defaults.eyeHighlight = checked;
          this.commitPropChange();
        }),
      );
    } else if (el.kind === 'mandible') {
      grid.append(
        this.makeNumRow('X (u)', el.x, -30, 30, 0.05, (v) => {
          el.x = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y (u)', el.y, -30, 30, 0.05, (v) => {
          el.y = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Longueur (u)', el.length, 0.05, 10, 0.05, (v) => {
          el.length = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Épaisseur (u)', el.thickness, 0.01, 3, 0.01, (v) => {
          el.thickness = v;
          this.defaults.mandibleThickness = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Angle (°)', el.angle, -360, 360, 2, (v) => {
          el.angle = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Courbure', el.curve, -1, 1, 0.05, (v) => {
          el.curve = v;
          this.defaults.mandibleCurve = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeColorRow('Couleur', el.color, (hex) => {
          el.color = hex;
          this.defaults.mandibleColor = hex;
          this.commitPropChange(false);
        }),
      );
    } else if (el.kind === 'leg') {
      grid.append(
        this.makeNumRow('X (u)', el.x, -30, 30, 0.05, (v) => {
          el.x = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y (u)', el.y, -30, 30, 0.05, (v) => {
          el.y = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Longueur (u)', el.length, 0.05, 10, 0.05, (v) => {
          el.length = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Épaisseur (u)', el.thickness, 0.01, 2, 0.01, (v) => {
          el.thickness = v;
          this.defaults.legThickness = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Angle (°)', el.angle, -360, 360, 2, (v) => {
          el.angle = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Coude (bend)', el.bend, -1, 1, 0.05, (v) => {
          el.bend = v;
          this.defaults.legBend = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeColorRow('Couleur', el.color, (hex) => {
          el.color = hex;
          this.defaults.legColor = hex;
          this.commitPropChange(false);
        }),
      );
      body.appendChild(
        this.makeToggleRow('Animer la marche', el.animateWalk, (checked) => {
          el.animateWalk = checked;
          this.defaults.legAnimateWalk = checked;
          this.commitPropChange();
        }),
      );
    } else if (el.kind === 'antenna') {
      grid.append(
        this.makeNumRow('X (u)', el.x, -30, 30, 0.05, (v) => {
          el.x = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y (u)', el.y, -30, 30, 0.05, (v) => {
          el.y = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Longueur (u)', el.length, 0.05, 10, 0.05, (v) => {
          el.length = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Épaisseur (u)', el.thickness, 0.01, 1.5, 0.01, (v) => {
          el.thickness = v;
          this.defaults.antennaThickness = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Angle (°)', el.angle, -360, 360, 2, (v) => {
          el.angle = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Courbure', el.curve, -1, 1, 0.05, (v) => {
          el.curve = v;
          this.defaults.antennaCurve = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Ø Embout (u)', el.tipDiameter, 0, 2, 0.02, (v) => {
          el.tipDiameter = v;
          this.defaults.antennaTipDiameter = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeColorRow('Couleur', el.color, (hex) => {
          el.color = hex;
          this.defaults.antennaColor = hex;
          this.commitPropChange(false);
        }),
      );
    } else if (el.kind === 'spike') {
      grid.append(
        this.makeNumRow('X (u)', el.x, -30, 30, 0.05, (v) => {
          el.x = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Y (u)', el.y, -30, 30, 0.05, (v) => {
          el.y = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Longueur (u)', el.length, 0.05, 10, 0.05, (v) => {
          el.length = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Largeur base (u)', el.baseWidth, 0.03, 6, 0.02, (v) => {
          el.baseWidth = v;
          this.defaults.spikeBaseWidth = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Angle (°)', el.angle, -360, 360, 2, (v) => {
          el.angle = v;
          this.commitPropChange();
        }),
        this.makeNumRow('Ép. contour (u)', el.outlineWidth, 0, 1.5, 0.01, (v) => {
          el.outlineWidth = v;
          this.defaults.spikeOutlineWidth = v;
          this.commitPropChange();
        }),
      );
      body.appendChild(grid);
      body.appendChild(
        this.makeColorRow('Remplissage', el.fillColor, (hex) => {
          el.fillColor = hex;
          this.defaults.spikeFill = hex;
          this.commitPropChange(false);
        }),
      );
      body.appendChild(
        this.makeColorRow('Contour', el.outlineColor, (hex) => {
          el.outlineColor = hex;
          this.defaults.spikeOutline = hex;
          this.commitPropChange(false);
        }),
      );
    }

    // Attachment ball selector for all non-ball elements
    if (el.kind !== 'ball') {
      const balls = getDesignBalls(this.design);
      if (balls.length > 0) {
        body.appendChild(
          this.makeSelectRow(
            'Attaché à la boule',
            el.attachBallId ?? '',
            [
              { value: '', label: 'Auto (la plus proche)' },
              ...balls.map((b) => ({
                value: b.id,
                label: `${b.name}${this.design.headBallId === b.id ? ' 👑' : ''}`,
              })),
            ],
            (val) => {
              if (val) {
                el.attachBallId = val;
              } else {
                delete el.attachBallId;
              }
              this.commitPropChange();
            },
          ),
        );
      }
    }

    this.inspectorContainer.appendChild(body);
  }

  private renderLinkInspector(link: EnemyDesignLink): void {
    const body = document.createElement('div');
    body.className = 'design-inspector-body';

    const balls = getDesignBalls(this.design);
    const a = balls.find((b) => b.id === link.fromBallId);
    const b = balls.find((b) => b.id === link.toBallId);
    const dist = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;

    const info = document.createElement('div');
    info.className = 'design-inspector-note outlined-text';
    info.textContent = `${a?.name ?? '?'} ↔ ${b?.name ?? '?'} • Distance : ${fmtUnits(dist)}`;
    body.appendChild(info);

    const typeRow = document.createElement('div');
    typeRow.className = 'design-quick-actions';

    const rigidBtn = this.makeMiniBtn('Solide (commun)', () => {
      link.type = 'rigid';
      this.commitPropChange();
      this.renderInspector();
    });
    if (link.type === 'rigid') rigidBtn.classList.add('is-active');

    const flexBtn = this.makeMiniBtn('Souple (suivi)', () => {
      link.type = 'flexible';
      this.commitPropChange();
      this.renderInspector();
    });
    if (link.type === 'flexible') flexBtn.classList.add('is-active');

    typeRow.append(rigidBtn, flexBtn);
    body.appendChild(typeRow);

    const explain = document.createElement('div');
    explain.className = 'design-inspector-hint outlined-text';
    explain.textContent =
      link.type === 'rigid'
        ? 'Solide : les deux boules gardent leur position relative et tournent ensemble.'
        : 'Souple : la boule reliée suit souplement la précédente (comme une chenille ou un ver).';
    body.appendChild(explain);

    const delBtn = this.makeMiniBtn('🗑 Supprimer la liaison', () =>
      this.deleteLinkById(link.id),
    );
    delBtn.classList.add('editor-btn-danger');
    body.appendChild(delBtn);

    this.inspectorContainer.appendChild(body);
  }

  private renderToolDefaultsInspector(): void {
    const body = document.createElement('div');
    body.className = 'design-inspector-body';

    const toolMeta = TOOL_BUTTONS.find((t) => t.id === this.activeTool);
    const hint = document.createElement('div');
    hint.className = 'design-inspector-hint outlined-text';
    hint.textContent = toolMeta?.hint ?? '';
    body.appendChild(hint);

    if (this.activeTool === 'ball') {
      body.appendChild(
        this.makeColorRow('Remplissage', this.defaults.ballFill, (hex) => {
          this.defaults.ballFill = hex;
          this.defaults.ballOutline = darkenHex(hex, 0.72);
          this.renderInspector();
        }),
      );
      body.appendChild(
        this.makeColorRow('Contour', this.defaults.ballOutline, (hex) => {
          this.defaults.ballOutline = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Ép. contour (u)', this.defaults.ballOutlineWidth, 0, 2, 0.01, (v) => {
          this.defaults.ballOutlineWidth = v;
        }),
      );
    } else if (this.activeTool === 'stroke') {
      body.appendChild(
        this.makeColorRow('Couleur du trait', this.defaults.strokeColor, (hex) => {
          this.defaults.strokeColor = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Épaisseur (u)', this.defaults.strokeThickness, 0.01, 3, 0.01, (v) => {
          this.defaults.strokeThickness = v;
        }),
      );
    } else if (this.activeTool === 'eye') {
      body.appendChild(
        this.makeColorRow('Couleur œil', this.defaults.eyeColor, (hex) => {
          this.defaults.eyeColor = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Ratio pupille', this.defaults.eyePupilRatio, 0, 0.9, 0.05, (v) => {
          this.defaults.eyePupilRatio = v;
        }),
      );
      body.appendChild(
        this.makeToggleRow('Reflet blanc', this.defaults.eyeHighlight, (c) => {
          this.defaults.eyeHighlight = c;
        }),
      );
    } else if (this.activeTool === 'mandible') {
      body.appendChild(
        this.makeColorRow('Couleur', this.defaults.mandibleColor, (hex) => {
          this.defaults.mandibleColor = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Épaisseur (u)', this.defaults.mandibleThickness, 0.01, 2, 0.01, (v) => {
          this.defaults.mandibleThickness = v;
        }),
      );
      body.appendChild(
        this.makeNumRow('Courbure', this.defaults.mandibleCurve, -1, 1, 0.05, (v) => {
          this.defaults.mandibleCurve = v;
        }),
      );
    } else if (this.activeTool === 'leg') {
      body.appendChild(
        this.makeColorRow('Couleur', this.defaults.legColor, (hex) => {
          this.defaults.legColor = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Épaisseur (u)', this.defaults.legThickness, 0.01, 1.5, 0.01, (v) => {
          this.defaults.legThickness = v;
        }),
      );
      body.appendChild(
        this.makeNumRow('Coude (bend)', this.defaults.legBend, -1, 1, 0.05, (v) => {
          this.defaults.legBend = v;
        }),
      );
    } else if (this.activeTool === 'antenna') {
      body.appendChild(
        this.makeColorRow('Couleur', this.defaults.antennaColor, (hex) => {
          this.defaults.antennaColor = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Épaisseur (u)', this.defaults.antennaThickness, 0.01, 1, 0.01, (v) => {
          this.defaults.antennaThickness = v;
        }),
      );
      body.appendChild(
        this.makeNumRow('Ø Embout (u)', this.defaults.antennaTipDiameter, 0, 1.5, 0.02, (v) => {
          this.defaults.antennaTipDiameter = v;
        }),
      );
    } else if (this.activeTool === 'spike') {
      body.appendChild(
        this.makeColorRow('Remplissage', this.defaults.spikeFill, (hex) => {
          this.defaults.spikeFill = hex;
        }),
      );
      body.appendChild(
        this.makeColorRow('Contour', this.defaults.spikeOutline, (hex) => {
          this.defaults.spikeOutline = hex;
        }),
      );
      body.appendChild(
        this.makeNumRow('Largeur base (u)', this.defaults.spikeBaseWidth, 0.04, 4, 0.02, (v) => {
          this.defaults.spikeBaseWidth = v;
        }),
      );
    }

    this.inspectorContainer.appendChild(body);
  }

  private commitPropChange(recordHistory = true): void {
    if (recordHistory) {
      this.pushHistory();
    } else {
      this.emitLiveChange();
    }
    this.renderLayers();
    this.refreshPreviewPoseIfActive();
    this.renderCanvas();
  }

  // =========================================================================
  // Right Sidebar: Layers & Links List
  // =========================================================================

  private renderLayers(): void {
    this.layersContainer.replaceChildren();

    const titleRow = document.createElement('div');
    titleRow.className = 'design-sidebar-title outlined-text';
    titleRow.textContent = `Calques (${this.design.elements.length})`;
    this.layersContainer.appendChild(titleRow);

    const list = document.createElement('div');
    list.className = 'design-layers-list';

    if (this.design.elements.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'design-inspector-hint outlined-text';
      empty.textContent = 'Aucun élément. Utilisez l’outil Boule (B) pour commencer.';
      list.appendChild(empty);
    } else {
      const headId = resolveHeadBall(this.design)?.id ?? null;
      // Display top-most layer first!
      for (let i = this.design.elements.length - 1; i >= 0; i--) {
        const el = this.design.elements[i];
        const desc = getElementDescriptor(el.kind);
        const row = document.createElement('div');
        row.className =
          el.id === this.selectedElementId
            ? 'design-layer-row is-selected'
            : 'design-layer-row';
        if (el.visible === false) {
          row.classList.add('is-hidden-layer');
        }

        const swatch = document.createElement('span');
        swatch.className = 'design-layer-swatch';
        swatch.style.backgroundColor = desc.getPrimaryColor(el);

        const label = document.createElement('span');
        label.className = 'design-layer-name outlined-text';
        label.textContent = `${el.id === headId ? '👑 ' : ''}${el.name}`;
        label.title = `${desc.label} — ${el.name}`;

        const btns = document.createElement('div');
        btns.className = 'design-layer-btns';

        const upBtn = this.makeLayerIconBtn('↑', 'Monter le calque', () =>
          this.moveLayer(el.id, +1),
        );
        upBtn.disabled = i === this.design.elements.length - 1;

        const downBtn = this.makeLayerIconBtn('↓', 'Descendre le calque', () =>
          this.moveLayer(el.id, -1),
        );
        downBtn.disabled = i === 0;

        const visBtn = this.makeLayerIconBtn(
          el.visible === false ? '◌' : '👁',
          el.visible === false ? 'Afficher' : 'Masquer',
          () => {
            el.visible = el.visible === false ? undefined : false;
            this.pushHistory();
            this.renderLayers();
            this.renderCanvas();
          },
        );

        const dupBtn = this.makeLayerIconBtn('⧉', 'Dupliquer', () =>
          this.duplicateSelectedElement(el.id),
        );

        const delBtn = this.makeLayerIconBtn('✕', 'Supprimer', () =>
          this.deleteElementById(el.id),
        );
        delBtn.classList.add('is-danger');

        btns.append(upBtn, downBtn, visBtn, dupBtn, delBtn);
        row.append(swatch, label, btns);

        row.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          this.selectedElementId = el.id;
          this.selectedLinkId = null;
          this.renderInspector();
          this.renderLayers();
          this.renderCanvas();
        });

        list.appendChild(row);
      }
    }

    this.layersContainer.appendChild(list);

    // Links sub-section
    const linksTitle = document.createElement('div');
    linksTitle.className = 'design-sidebar-title design-links-subtitle outlined-text';
    linksTitle.textContent = `Liaisons (${this.design.links.length})`;
    this.layersContainer.appendChild(linksTitle);

    const linksList = document.createElement('div');
    linksList.className = 'design-links-list';
    if (this.design.links.length === 0) {
      const emptyLinks = document.createElement('div');
      emptyLinks.className = 'design-inspector-hint outlined-text';
      emptyLinks.textContent = 'Aucune liaison. Liez des boules avec Solide (S) ou Souple (F).';
      linksList.appendChild(emptyLinks);
    } else {
      const ballsById = new Map(getDesignBalls(this.design).map((b) => [b.id, b]));
      for (const link of this.design.links) {
        const a = ballsById.get(link.fromBallId);
        const b = ballsById.get(link.toBallId);
        const row = document.createElement('div');
        row.className =
          link.id === this.selectedLinkId
            ? 'design-layer-row is-selected'
            : 'design-layer-row';

        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className =
          link.type === 'rigid'
            ? 'design-link-pill is-rigid outlined-text'
            : 'design-link-pill is-flex outlined-text';
        pill.textContent = link.type === 'rigid' ? 'Solide' : 'Souple';
        pill.title = 'Cliquer pour basculer Solide ↔ Souple';
        pill.addEventListener('click', () => {
          link.type = link.type === 'rigid' ? 'flexible' : 'rigid';
          this.pushHistory();
          this.renderInspector();
          this.renderLayers();
          this.refreshPreviewPoseIfActive();
          this.renderCanvas();
        });

        const name = document.createElement('span');
        name.className = 'design-layer-name outlined-text';
        name.textContent = `${a?.name ?? '?'} ↔ ${b?.name ?? '?'}`;

        const delBtn = this.makeLayerIconBtn('✕', 'Supprimer la liaison', () =>
          this.deleteLinkById(link.id),
        );
        delBtn.classList.add('is-danger');

        row.append(pill, name, delBtn);
        row.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          this.selectedElementId = null;
          this.selectedLinkId = link.id;
          this.renderInspector();
          this.renderLayers();
          this.renderCanvas();
        });
        linksList.appendChild(row);
      }
    }

    this.layersContainer.appendChild(linksList);
  }

  // =========================================================================
  // Small Inspector Form Builders
  // =========================================================================

  private makeMiniBtn(label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'editor-chip-btn outlined-text';
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private makeLayerIconBtn(
    symbol: string,
    title: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'design-layer-icon-btn';
    btn.textContent = symbol;
    btn.title = title;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private makeTextRow(
    label: string,
    value: string,
    onChange: (val: string) => void,
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'editor-field';
    const lbl = document.createElement('label');
    lbl.className = 'editor-field-label outlined-text';
    lbl.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'editor-input';
    inp.value = value;
    inp.addEventListener('change', () => onChange(inp.value.trim() || value));
    wrap.append(lbl, inp);
    return wrap;
  }

  private makeNumRow(
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (val: number) => void,
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'editor-field';
    const lbl = document.createElement('label');
    lbl.className = 'editor-field-label outlined-text';
    lbl.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.className = 'editor-input editor-number-input';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(roundUnits(value, 3));
    inp.addEventListener('change', () => {
      const parsed = Number(inp.value);
      if (!Number.isFinite(parsed)) return;
      const clamped = Math.max(min, Math.min(max, parsed));
      inp.value = String(roundUnits(clamped, 3));
      onChange(clamped);
    });
    wrap.append(lbl, inp);
    return wrap;
  }

  private makeColorRow(
    label: string,
    value: string,
    onChange: (hex: string) => void,
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'editor-field';

    const lbl = document.createElement('label');
    lbl.className = 'editor-field-label outlined-text';
    lbl.textContent = label;

    const row = document.createElement('div');
    row.className = 'editor-color-wrap';

    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'editor-color-picker';
    picker.value = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#ffffff';

    const hexInput = document.createElement('input');
    hexInput.type = 'text';
    hexInput.className = 'editor-input editor-hex-input';
    hexInput.value = picker.value;

    picker.addEventListener('input', () => {
      hexInput.value = picker.value;
      onChange(picker.value);
    });
    picker.addEventListener('change', () => {
      this.pushHistory();
    });
    hexInput.addEventListener('change', () => {
      const v = hexInput.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) {
        picker.value = v.toLowerCase();
        onChange(v.toLowerCase());
        this.pushHistory();
      } else {
        hexInput.value = picker.value;
      }
    });

    row.append(picker, hexInput);

    // Quick color swatches
    const swatches = document.createElement('div');
    swatches.className = 'design-color-swatches';
    for (const sw of COLOR_SWATCHES) {
      const swBtn = document.createElement('button');
      swBtn.type = 'button';
      swBtn.className = 'design-color-swatch-btn';
      swBtn.style.backgroundColor = sw;
      swBtn.title = sw;
      swBtn.addEventListener('click', () => {
        picker.value = sw;
        hexInput.value = sw;
        onChange(sw);
        this.pushHistory();
      });
      swatches.appendChild(swBtn);
    }

    wrap.append(lbl, row, swatches);
    return wrap;
  }

  private makeSelectRow(
    label: string,
    value: string,
    choices: readonly { value: string; label: string }[],
    onChange: (val: string) => void,
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'editor-field';
    const lbl = document.createElement('label');
    lbl.className = 'editor-field-label outlined-text';
    lbl.textContent = label;
    const sel = document.createElement('select');
    sel.className = 'editor-select';
    for (const ch of choices) {
      const opt = document.createElement('option');
      opt.value = ch.value;
      opt.textContent = ch.label;
      if (ch.value === value) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    wrap.append(lbl, sel);
    return wrap;
  }

  private makeToggleRow(
    label: string,
    checked: boolean,
    onChange: (val: boolean) => void,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'editor-checkbox-field';

    const box = document.createElement('button');
    box.type = 'button';
    box.className = checked ? 'editor-checkbox is-checked' : 'editor-checkbox';

    const lbl = document.createElement('span');
    lbl.className = 'editor-field-label outlined-text';
    lbl.textContent = label;

    row.addEventListener('click', () => {
      onChange(!checked);
      this.renderInspector();
    });

    row.append(box, lbl);
    return row;
  }
}

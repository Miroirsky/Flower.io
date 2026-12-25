import {
  configStore,
  type GameConfigSnapshot,
} from '../data/configStore';
import {
  cloneEditableEnemyDesign,
  createStarterEnemyDesign,
  getDesignBalls,
} from '../data/enemyDesign';
import { computePetalDamage, computePetalDps } from '../data/petals';
import {
  formatCraftSuccessChance,
  formatRarityWeight,
} from '../data/rarities';
import type { GameEditorContext } from '../game/Game';
import { createEnemyDesignSvg } from '../ui/petalIcon';
import {
  commitDraftConfiguration,
  detectSaveCapabilities,
  type SaveCapabilities,
} from './configPersistence';
import {
  createAdminIconSvg,
  createCheckboxField,
  createColorField,
  createNumberField,
  createPetalCardPreview,
  createSectionTitle,
  createSelectField,
  createTextField,
  generateUniqueId,
} from './editorHelpers';
import { EnemyDesignEditorModal } from './EnemyDesignEditorModal';
import { ExportModal } from './ExportModal';
import { LivePreviewCanvas } from './LivePreviewCanvas';
import { MapEditorWidget } from './MapEditorWidget';
import { PetalCollisionEditorWidget } from './PetalCollisionEditorWidget';
import { RewardTablePreview } from './RewardTablePreview';

type EditorTabId =
  | 'admin'
  | 'map'
  | 'spawning'
  | 'enemies'
  | 'petals'
  | 'rarities'
  | 'drops';

const EDITOR_TABS: readonly { id: EditorTabId; label: string }[] = [
  { id: 'admin', label: 'Admin' },
  { id: 'map', label: 'Map' },
  { id: 'spawning', label: 'Spawning' },
  { id: 'enemies', label: 'Enemies' },
  { id: 'petals', label: 'Petals' },
  { id: 'rarities', label: 'Rarities' },
  { id: 'drops', label: 'Drops' },
];

export class CreativeModeUI {
  private readonly ctx: GameEditorContext;
  private readonly unsubscribeConfig: () => void;

  private readonly modeBadge: HTMLDivElement;
  private readonly toggleButton: HTMLButtonElement;
  private readonly dirtyDot: HTMLSpanElement;
  private readonly panel: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly draftPill: HTMLSpanElement;
  private readonly tabButtons = new Map<EditorTabId, HTMLButtonElement>();
  private readonly previewStrip: HTMLDivElement;
  private readonly previewHost: HTMLDivElement;
  private readonly previewCaption: HTMLDivElement;
  private readonly previewExtra: HTMLDivElement;
  private readonly contentArea: HTMLDivElement;
  private readonly hostingNote: HTMLDivElement;
  private readonly feedbackEl: HTMLDivElement;
  private readonly saveButton: HTMLButtonElement;
  private readonly discardButton: HTMLButtonElement;
  private readonly exportButton: HTMLButtonElement;
  private readonly defaultsButton: HTMLButtonElement;

  private readonly livePreview: LivePreviewCanvas;
  private readonly exportModal: ExportModal;
  private readonly designEditorModal: EnemyDesignEditorModal;
  private mapEditorWidget: MapEditorWidget | null = null;
  private petalCollisionEditor: PetalCollisionEditorWidget | null = null;
  private readonly overviewDropPreviews: RewardTablePreview[] = [];
  private readonly tableDropPreviews: RewardTablePreview[] = [];

  private isOpen = false;
  private activeTab: EditorTabId = 'admin';
  private capabilities: SaveCapabilities = { canWriteRepoFiles: false };
  private feedbackTimer: number | null = null;

  // Persistent editor selections across re-renders
  private adminPetalId = '';
  private adminRarity = '';
  private adminQuantity = 5;
  private adminSpawnEnemyId = '';
  private selectedEnemyId = '';
  private selectedPetalId = '';
  private petalPreviewRarity = '';
  private selectedRarityId = '';
  private selectedDropsEnemyId = '';
  private dropsPreviewEnemyRarity = '';

  constructor(ctx: GameEditorContext) {
    this.ctx = ctx;

    // 1. Subtle Creative Mode indicator badge (top-left)
    this.modeBadge = document.createElement('div');
    this.modeBadge.className = 'editor-mode-badge outlined-text';
    this.modeBadge.textContent = 'CREATIVE MODE';

    // 2. Dark-purple Admin Panel toggle button directly below Settings gear (top-right)
    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'editor-toggle-btn';
    this.toggleButton.setAttribute('aria-label', 'Toggle Admin Panel & Editor');
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.title = 'Admin Panel & Values Editor';

    this.dirtyDot = document.createElement('span');
    this.dirtyDot.className = 'editor-dirty-dot';
    this.dirtyDot.hidden = true;
    this.toggleButton.append(createAdminIconSvg(), this.dirtyDot);
    this.toggleButton.addEventListener('click', this.handleToggleClick);

    // 3. Docked dark-purple Creative Mode panel (non-blocking so game stays playable!)
    this.panel = document.createElement('section');
    this.panel.className = 'editor-panel';
    this.panel.setAttribute('aria-label', 'Creative Mode Editor');
    this.panel.hidden = true;

    // Header
    const header = document.createElement('div');
    header.className = 'editor-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'editor-title-wrap';

    const title = document.createElement('h2');
    title.className = 'editor-title outlined-text';
    title.textContent = 'Creative Mode';

    this.draftPill = document.createElement('span');
    this.draftPill.className = 'editor-draft-pill outlined-text';

    titleWrap.append(title, this.draftPill);

    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'inventory-close-btn';
    this.closeButton.setAttribute('aria-label', 'Close Creative Mode');
    this.closeButton.textContent = '✕';
    this.closeButton.addEventListener('click', this.handleCloseClick);

    header.append(titleWrap, this.closeButton);

    // Category tabs
    const tabBar = document.createElement('div');
    tabBar.className = 'editor-tabs';
    tabBar.setAttribute('role', 'tablist');

    for (const tab of EDITOR_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'editor-tab-btn outlined-text';
      btn.setAttribute('role', 'tab');
      btn.textContent = tab.label;
      btn.addEventListener('click', () => this.selectTab(tab.id));
      this.tabButtons.set(tab.id, btn);
      tabBar.appendChild(btn);
    }

    // Compact live preview banner shared across non-map tabs (actual PixiJS in-game rendering!)
    this.previewStrip = document.createElement('div');
    this.previewStrip.className = 'editor-preview-strip';

    this.livePreview = new LivePreviewCanvas(216, 134);
    this.previewHost = document.createElement('div');
    this.previewHost.className = 'editor-preview-canvas-wrap';
    this.previewHost.appendChild(this.livePreview.element);

    const previewMeta = document.createElement('div');
    previewMeta.className = 'editor-preview-meta';

    this.previewCaption = document.createElement('div');
    this.previewCaption.className = 'editor-preview-caption outlined-text';

    this.previewExtra = document.createElement('div');
    this.previewExtra.className = 'editor-preview-extra';

    previewMeta.append(this.previewCaption, this.previewExtra);
    this.previewStrip.append(this.previewHost, previewMeta);

    // Main scrollable body for active category controls
    this.contentArea = document.createElement('div');
    this.contentArea.className = 'editor-body';

    // Persistent Draft / Save Footer
    const footer = document.createElement('div');
    footer.className = 'editor-footer';

    this.hostingNote = document.createElement('div');
    this.hostingNote.className = 'editor-hosting-note outlined-text';
    this.hostingNote.textContent = 'Detecting save environment...';

    this.feedbackEl = document.createElement('div');
    this.feedbackEl.className = 'editor-feedback outlined-text';
    this.feedbackEl.hidden = true;

    const footerActions = document.createElement('div');
    footerActions.className = 'editor-footer-actions';

    this.saveButton = document.createElement('button');
    this.saveButton.type = 'button';
    this.saveButton.className = 'editor-btn editor-btn-save outlined-text';
    this.saveButton.textContent = 'Save';
    this.saveButton.addEventListener('click', this.handleSaveClick);

    this.discardButton = document.createElement('button');
    this.discardButton.type = 'button';
    this.discardButton.className = 'editor-btn editor-btn-danger outlined-text';
    this.discardButton.textContent = 'Discard Draft';
    this.discardButton.addEventListener('click', this.handleDiscardClick);

    this.exportButton = document.createElement('button');
    this.exportButton.type = 'button';
    this.exportButton.className = 'editor-btn outlined-text';
    this.exportButton.textContent = 'Export / Import';
    this.exportButton.addEventListener('click', this.handleExportClick);

    this.defaultsButton = document.createElement('button');
    this.defaultsButton.type = 'button';
    this.defaultsButton.className = 'editor-btn outlined-text';
    this.defaultsButton.textContent = 'Repo Defaults';
    this.defaultsButton.addEventListener('click', this.handleResetDefaultsClick);

    footerActions.append(
      this.saveButton,
      this.discardButton,
      this.exportButton,
      this.defaultsButton,
    );
    footer.append(this.hostingNote, this.feedbackEl, footerActions);

    this.panel.append(header, tabBar, this.previewStrip, this.contentArea, footer);
    this.ctx.hudLayer.append(this.modeBadge, this.toggleButton, this.panel);

    this.exportModal = new ExportModal(this.ctx.hudLayer, () => {
      this.ensureSelectionsValid();
      this.renderActiveTab();
      this.syncDraftStatus();
      this.showFeedback('Imported JSON into Draft (not saved yet).');
    });

    this.designEditorModal = new EnemyDesignEditorModal(this.ctx.hudLayer);

    this.ensureSelectionsValid();
    this.selectTab('admin');
    this.syncDraftStatus();

    this.unsubscribeConfig = configStore.subscribe(() => {
      this.ensureSelectionsValid();
      this.syncDraftStatus();
      this.updateLivePreview();
      this.syncActiveDropPreviews();
      this.mapEditorWidget?.syncFromLiveMap();
      if (this.petalCollisionEditor && this.selectedPetalId) {
        const updatedPetal = configStore.getDraftSnapshot().petals[this.selectedPetalId];
        if (updatedPetal) {
          this.petalCollisionEditor.updatePetal(updatedPetal);
        }
      }
    });

    void detectSaveCapabilities().then((caps) => {
      this.capabilities = caps;
      this.updateHostingNote();
    });
  }

  public open(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.panel.hidden = false;
    this.toggleButton.setAttribute('aria-expanded', 'true');
    this.toggleButton.classList.add('is-active');
    this.ensureSelectionsValid();
    this.renderActiveTab();
    this.syncDraftStatus();
    this.updateLivePreview();
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panel.hidden = true;
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.classList.remove('is-active');
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public destroy(): void {
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
    this.unsubscribeConfig();
    this.mapEditorWidget?.destroy();
    this.mapEditorWidget = null;
    this.petalCollisionEditor?.destroy();
    this.petalCollisionEditor = null;
    this.clearOverviewDropPreviews();
    this.clearTableDropPreviews();
    this.livePreview.destroy();
    this.exportModal.destroy();
    this.designEditorModal.destroy();
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.closeButton.removeEventListener('click', this.handleCloseClick);
    this.saveButton.removeEventListener('click', this.handleSaveClick);
    this.discardButton.removeEventListener('click', this.handleDiscardClick);
    this.exportButton.removeEventListener('click', this.handleExportClick);
    this.defaultsButton.removeEventListener('click', this.handleResetDefaultsClick);
    this.modeBadge.remove();
    this.toggleButton.remove();
    this.panel.remove();
  }

  private ensureSelectionsValid(): void {
    const draft = configStore.getDraftSnapshot();
    const petalIds = Object.keys(draft.petals);
    const enemyIds = Object.keys(draft.enemies);
    const rarityIds = draft.rarities.progression;

    if (!petalIds.includes(this.adminPetalId)) {
      this.adminPetalId = petalIds[0] ?? '';
    }
    if (!rarityIds.includes(this.adminRarity)) {
      this.adminRarity = draft.rarities.defaultRarity ?? rarityIds[0] ?? '';
    }
    if (!enemyIds.includes(this.adminSpawnEnemyId)) {
      this.adminSpawnEnemyId = enemyIds[0] ?? '';
    }
    if (!enemyIds.includes(this.selectedEnemyId)) {
      this.selectedEnemyId = enemyIds[0] ?? '';
    }
    if (!petalIds.includes(this.selectedPetalId)) {
      this.selectedPetalId = petalIds[0] ?? '';
    }
    if (!rarityIds.includes(this.petalPreviewRarity)) {
      this.petalPreviewRarity = draft.rarities.defaultRarity ?? rarityIds[0] ?? '';
    }
    if (!rarityIds.includes(this.selectedRarityId)) {
      this.selectedRarityId = rarityIds[0] ?? '';
    }
    if (!enemyIds.includes(this.selectedDropsEnemyId)) {
      this.selectedDropsEnemyId = enemyIds[0] ?? '';
    }
  }

  private selectTab(tabId: EditorTabId): void {
    this.activeTab = tabId;
    for (const [id, btn] of this.tabButtons.entries()) {
      const selected = id === tabId;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-selected', String(selected));
    }
    this.previewStrip.hidden = tabId === 'map';
    this.renderActiveTab();
    this.updateLivePreview();
  }

  private syncDraftStatus(): void {
    const dirty = configStore.hasUnsavedChanges();
    this.dirtyDot.hidden = !dirty;
    this.draftPill.textContent = dirty ? 'Draft (Unsaved)' : 'Saved';
    this.draftPill.classList.toggle('is-dirty', dirty);
    this.saveButton.classList.toggle('has-changes', dirty);
    this.discardButton.disabled = !dirty;
    this.modeBadge.textContent = dirty
      ? 'CREATIVE MODE • UNSAVED DRAFT'
      : 'CREATIVE MODE';
  }

  private updateHostingNote(): void {
    if (this.capabilities.canWriteRepoFiles) {
      this.hostingNote.textContent =
        'Local Dev Server: Save updates normal game & writes values/*.ts on disk.';
    } else {
      this.hostingNote.textContent =
        'Static Hosting: Save updates normal game in this browser; Export values/*.ts to commit to GitHub.';
    }
  }

  private showFeedback(message: string): void {
    this.feedbackEl.textContent = message;
    this.feedbackEl.hidden = false;
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
    }
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackEl.hidden = true;
      this.feedbackTimer = null;
    }, 4000);
  }

  private updateLivePreview(): void {
    const draft = configStore.getDraftSnapshot();
    this.clearOverviewDropPreviews();
    this.previewExtra.replaceChildren();

    switch (this.activeTab) {
      case 'admin': {
        this.livePreview.setScene({
          kind: 'admin',
          petalId: this.adminPetalId,
          rarity: this.adminRarity,
        });
        const petal = draft.petals[this.adminPetalId];
        const rarity = draft.rarities.items[this.adminRarity];
        this.previewCaption.textContent = petal && rarity
          ? `${rarity.label} ${petal.name} (x${this.adminQuantity})`
          : 'Admin Preview';
        if (this.adminPetalId && this.adminRarity) {
          this.previewExtra.appendChild(
            createPetalCardPreview(
              this.adminPetalId,
              this.adminRarity,
              this.adminQuantity,
            ),
          );
        }
        break;
      }

      case 'spawning': {
        this.livePreview.setScene({ kind: 'spawning' });
        const total = Object.values(draft.spawning.weights).reduce(
          (sum, w) => sum + Math.max(0, w),
          0,
        );
        this.previewCaption.textContent = `Active Spawn Pool (Total Weight: ${Math.round(total * 100) / 100})`;
        const note = document.createElement('div');
        note.className = 'editor-preview-stat outlined-text';
        note.textContent = `Every ${draft.spawning.spawnAttemptInterval}s • ${Math.round(draft.spawning.spawnChance * 100)}% chance`;
        this.previewExtra.appendChild(note);
        break;
      }

      case 'enemies': {
        this.livePreview.setScene({
          kind: 'enemy',
          enemyId: this.selectedEnemyId,
        });
        const enemy = draft.enemies[this.selectedEnemyId];
        this.previewCaption.textContent = enemy
          ? `${enemy.name} • ${enemy.maxHp} HP`
          : 'Aucun ennemi sélectionné';
        if (enemy) {
          const stats = document.createElement('div');
          stats.className = 'editor-preview-stat outlined-text';
          stats.textContent = `${enemy.designIds.length} design(s) • ${enemy.drops.length} drop(s) • Rareté aléatoire`;
          const spawnTestBtn = document.createElement('button');
          spawnTestBtn.type = 'button';
          spawnTestBtn.className = 'editor-btn editor-btn-sm outlined-text';
          spawnTestBtn.textContent = 'Faire apparaître près du joueur';
          spawnTestBtn.addEventListener('click', () =>
            this.spawnEnemyNearPlayer(this.selectedEnemyId),
          );
          this.previewExtra.append(stats, spawnTestBtn);
        } else {
          const emptyNote = document.createElement('div');
          emptyNote.className = 'editor-preview-stat outlined-text';
          emptyNote.textContent = 'Créez un ennemi puis ajoutez-lui un ou plusieurs designs.';
          this.previewExtra.appendChild(emptyNote);
        }
        break;
      }

      case 'petals': {
        this.livePreview.setScene({
          kind: 'petal',
          petalId: this.selectedPetalId,
          rarity: this.petalPreviewRarity,
        });
        const petal = draft.petals[this.selectedPetalId];
        const dmg = computePetalDamage(this.selectedPetalId, this.petalPreviewRarity);
        const dps = computePetalDps(this.selectedPetalId, this.petalPreviewRarity);
        this.previewCaption.textContent = petal
          ? `${petal.name} • ${Math.round(dmg * 100) / 100} DMG / ${Math.round(dps * 100) / 100} DPS`
          : 'Petal Preview';

        if (this.selectedPetalId && this.petalPreviewRarity) {
          const row = document.createElement('div');
          row.className = 'editor-preview-inline';
          row.appendChild(
            createPetalCardPreview(this.selectedPetalId, this.petalPreviewRarity),
          );

          const raritySelect = document.createElement('select');
          raritySelect.className = 'editor-select editor-select-compact';
          for (const rid of draft.rarities.progression) {
            const opt = document.createElement('option');
            opt.value = rid;
            opt.textContent = draft.rarities.items[rid]?.label ?? rid;
            if (rid === this.petalPreviewRarity) opt.selected = true;
            raritySelect.appendChild(opt);
          }
          raritySelect.addEventListener('change', () => {
            this.petalPreviewRarity = raritySelect.value;
            this.updateLivePreview();
          });
          row.appendChild(raritySelect);
          this.previewExtra.appendChild(row);
        }
        break;
      }

      case 'rarities': {
        const samplePetalId = Object.keys(draft.petals)[0] ?? '';
        this.livePreview.setScene({
          kind: 'rarity',
          rarity: this.selectedRarityId,
          petalId: samplePetalId,
        });
        const r = draft.rarities.items[this.selectedRarityId];
        this.previewCaption.textContent = r
          ? `${r.label} • 1:${formatRarityWeight(r.weight)} • ${r.damageMultiplier}x DMG • ${formatCraftSuccessChance(r.craftSuccessChance)} Craft`
          : 'Rarity Preview';
        if (samplePetalId && this.selectedRarityId) {
          this.previewExtra.appendChild(
            createPetalCardPreview(samplePetalId, this.selectedRarityId),
          );
        }
        break;
      }

      case 'drops': {
        this.livePreview.setScene({
          kind: 'drops',
          enemyId: this.selectedDropsEnemyId,
        });
        const enemy = draft.enemies[this.selectedDropsEnemyId];
        const previewEnemyRarity =
          this.dropsPreviewEnemyRarity &&
          draft.rarities.items[this.dropsPreviewEnemyRarity]
            ? this.dropsPreviewEnemyRarity
            : draft.rarities.defaultRarity;
        this.previewCaption.textContent = enemy
          ? `${enemy.name} Drops (${enemy.drops.length} petals)`
          : 'Drops Preview';
        if (enemy) {
          const overviewList = document.createElement('div');
          overviewList.className = 'editor-drop-overview-list';

          if (enemy.drops.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'editor-preview-stat outlined-text';
            empty.textContent = 'No drops configured.';
            overviewList.appendChild(empty);
          } else {
            for (const drop of enemy.drops) {
              const preview = new RewardTablePreview({
                drop,
                enemyRarity: previewEnemyRarity,
                variant: 'overview',
              });
              this.overviewDropPreviews.push(preview);
              overviewList.appendChild(preview.element);
            }
          }

          const spawnTestBtn = document.createElement('button');
          spawnTestBtn.type = 'button';
          spawnTestBtn.className = 'editor-btn editor-btn-sm outlined-text';
          spawnTestBtn.textContent = 'Spawn Enemy to Test';
          spawnTestBtn.addEventListener('click', () =>
            this.spawnEnemyNearPlayer(this.selectedDropsEnemyId),
          );
          this.previewExtra.append(overviewList, spawnTestBtn);
        }
        break;
      }
    }
  }

  private renderActiveTab(): void {
    const scrollTop = this.contentArea.scrollTop;
    this.clearTableDropPreviews();
    this.mapEditorWidget?.destroy();
    this.mapEditorWidget = null;
    this.petalCollisionEditor?.destroy();
    this.petalCollisionEditor = null;
    this.contentArea.replaceChildren();
    const draft = configStore.getDraftSnapshot();

    switch (this.activeTab) {
      case 'admin':
        this.renderAdminTab(draft);
        break;
      case 'map':
        this.renderMapTab();
        break;
      case 'spawning':
        this.renderSpawningTab(draft);
        break;
      case 'enemies':
        this.renderEnemiesTab(draft);
        break;
      case 'petals':
        this.renderPetalsTab(draft);
        break;
      case 'rarities':
        this.renderRaritiesTab(draft);
        break;
      case 'drops':
        this.renderDropsTab(draft);
        break;
    }

    this.contentArea.scrollTop = scrollTop;
  }

  // =========================================================================
  // MAP PAINTER TAB (64x64 pixel canvas -> 640x640 world units)
  // =========================================================================
  private renderMapTab(): void {
    const card = document.createElement('div');
    card.className = 'editor-card';
    card.appendChild(createSectionTitle('Map Painter (64×64)'));
    this.mapEditorWidget = new MapEditorWidget(this.ctx.player);
    card.appendChild(this.mapEditorWidget.element);
    this.contentArea.appendChild(card);
  }

  // =========================================================================
  // TAB 1: ADMIN PANEL (Give Petals & Quick Sandbox Testing)
  // =========================================================================
  private renderAdminTab(draft: GameConfigSnapshot): void {
    const card = document.createElement('div');
    card.className = 'editor-card';
    card.appendChild(createSectionTitle('Give Petals'));

    const grid = document.createElement('div');
    grid.className = 'editor-form-grid';

    grid.appendChild(
      createSelectField({
        label: 'Petal Type',
        value: this.adminPetalId,
        choices: Object.entries(draft.petals).map(([id, p]) => ({
          value: id,
          label: `${p.name} (${id})`,
        })),
        onChange: (val) => {
          this.adminPetalId = val;
          this.updateLivePreview();
        },
      }),
    );

    grid.appendChild(
      createSelectField({
        label: 'Rarity',
        value: this.adminRarity,
        choices: draft.rarities.progression.map((id) => ({
          value: id,
          label: draft.rarities.items[id]?.label ?? id,
        })),
        onChange: (val) => {
          this.adminRarity = val;
          this.updateLivePreview();
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Quantity',
        value: this.adminQuantity,
        min: 1,
        max: 999,
        step: 1,
        onChange: (val) => {
          this.adminQuantity = Math.max(1, Math.round(val));
          this.updateLivePreview();
        },
      }),
    );

    card.appendChild(grid);

    const presets = document.createElement('div');
    presets.className = 'editor-preset-row';
    for (const preset of [1, 5, 25, 100]) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'editor-chip-btn outlined-text';
      pBtn.textContent = `x${preset}`;
      pBtn.addEventListener('click', () => {
        this.adminQuantity = preset;
        this.renderActiveTab();
        this.updateLivePreview();
      });
      presets.appendChild(pBtn);
    }
    card.appendChild(presets);

    const giveActions = document.createElement('div');
    giveActions.className = 'editor-btn-row';

    const giveBtn = document.createElement('button');
    giveBtn.type = 'button';
    giveBtn.className = 'editor-btn editor-btn-accent outlined-text';
    giveBtn.textContent = 'Give Petals';
    giveBtn.addEventListener('click', () => {
      if (!this.adminPetalId || !this.adminRarity) return;
      this.ctx.inventoryManager.addPetal(
        this.adminPetalId,
        this.adminQuantity,
        this.adminRarity,
      );
      const pName = draft.petals[this.adminPetalId]?.name ?? this.adminPetalId;
      const rName = draft.rarities.items[this.adminRarity]?.label ?? this.adminRarity;
      this.showFeedback(`Added ${this.adminQuantity}x ${rName} ${pName} to inventory.`);
    });

    const equipBtn = document.createElement('button');
    equipBtn.type = 'button';
    equipBtn.className = 'editor-btn outlined-text';
    equipBtn.textContent = 'Give & Equip 1';
    equipBtn.addEventListener('click', () => {
      if (!this.adminPetalId || !this.adminRarity) return;
      const equipped = this.ctx.inventoryManager.giveAndEquipPetal(
        this.adminPetalId,
        this.adminRarity,
      );
      this.showFeedback(
        equipped
          ? 'Equipped petal into first empty slot.'
          : 'All petal bar slots full — added to inventory instead.',
      );
    });

    giveActions.append(giveBtn, equipBtn);
    card.appendChild(giveActions);

    // Sandbox Enemy Testing Card
    const testCard = document.createElement('div');
    testCard.className = 'editor-card';
    testCard.appendChild(createSectionTitle('Sandbox Testing'));

    const enemyEntries = Object.entries(draft.enemies);
    if (enemyEntries.length === 0) {
      const noEnemiesMsg = document.createElement('div');
      noEnemiesMsg.className = 'editor-empty-msg outlined-text';
      noEnemiesMsg.textContent = 'Aucun ennemi créé — allez dans l’onglet Enemies pour en créer un.';
      testCard.appendChild(noEnemiesMsg);
    } else {
      testCard.appendChild(
        createSelectField({
          label: 'Enemy to Spawn',
          value: this.adminSpawnEnemyId,
          choices: enemyEntries.map(([id, e]) => ({
            value: id,
            label: `${e.name} (${e.maxHp} HP)`,
          })),
          onChange: (val) => {
            this.adminSpawnEnemyId = val;
          },
        }),
      );
    }

    const testBtns = document.createElement('div');
    testBtns.className = 'editor-btn-row';

    const spawnBtn = document.createElement('button');
    spawnBtn.type = 'button';
    spawnBtn.className = 'editor-btn editor-btn-accent outlined-text';
    spawnBtn.textContent = 'Spawn Nearby';
    spawnBtn.disabled = enemyEntries.length === 0;
    spawnBtn.addEventListener('click', () =>
      this.spawnEnemyNearPlayer(this.adminSpawnEnemyId),
    );

    const clearEnemiesBtn = document.createElement('button');
    clearEnemiesBtn.type = 'button';
    clearEnemiesBtn.className = 'editor-btn outlined-text';
    clearEnemiesBtn.textContent = 'Clear Enemies';
    clearEnemiesBtn.addEventListener('click', () => {
      this.ctx.enemySystem.clearAllEnemies();
      this.showFeedback('Cleared all enemies.');
    });

    const clearLootBtn = document.createElement('button');
    clearLootBtn.type = 'button';
    clearLootBtn.className = 'editor-btn outlined-text';
    clearLootBtn.textContent = 'Clear Drops';
    clearLootBtn.addEventListener('click', () => {
      this.ctx.enemySystem.clearAllLoot();
      this.showFeedback('Cleared all ground loot drops.');
    });

    testBtns.append(spawnBtn, clearEnemiesBtn, clearLootBtn);
    testCard.appendChild(testBtns);

    this.contentArea.append(card, testCard);
  }

  // =========================================================================
  // TAB 2: ENEMY SPAWNING (Spawn Rates, Chances & map.ts Weights)
  // =========================================================================
  private renderSpawningTab(draft: GameConfigSnapshot): void {
    const rateCard = document.createElement('div');
    rateCard.className = 'editor-card';
    rateCard.appendChild(createSectionTitle('Global Spawn Settings'));

    const grid = document.createElement('div');
    grid.className = 'editor-form-grid';

    grid.appendChild(
      createNumberField({
        label: 'Attempt Interval',
        suffix: 's',
        value: draft.spawning.spawnAttemptInterval,
        min: 0.05,
        max: 30,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            d.spawning.spawnAttemptInterval = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Spawn Chance',
        suffix: '0-1',
        value: draft.spawning.spawnChance,
        min: 0,
        max: 1,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            d.spawning.spawnChance = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Spawn Margin Min',
        value: draft.spawning.spawnMarginMin,
        min: 0,
        max: 30,
        step: 0.1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            d.spawning.spawnMarginMin = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Spawn Margin Max',
        value: draft.spawning.spawnMarginMax,
        min: 0,
        max: 50,
        step: 0.1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            d.spawning.spawnMarginMax = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Despawn Buffer',
        value: draft.spawning.despawnBufferBeyondScreen,
        min: 2,
        max: 100,
        step: 1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            d.spawning.despawnBufferBeyondScreen = val;
          });
        },
      }),
    );

    rateCard.appendChild(grid);

    // Weighted Spawn Table (values/map.ts)
    const weightsCard = document.createElement('div');
    weightsCard.className = 'editor-card';
    weightsCard.appendChild(createSectionTitle('Enemy Spawn Weights (map.ts)'));

    const enemyIds = Object.keys(draft.enemies);
    const totalWeight = enemyIds.reduce(
      (sum, id) => sum + Math.max(0, draft.spawning.weights[id] ?? 0),
      0,
    );

    const list = document.createElement('div');
    list.className = 'editor-weight-list';

    if (enemyIds.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'editor-empty-msg outlined-text';
      empty.textContent = 'Aucun ennemi créé. Créez des ennemis dans l’onglet Enemies.';
      list.appendChild(empty);
    }

    for (const enemyId of enemyIds) {
      const enemy = draft.enemies[enemyId];
      const weight = draft.spawning.weights[enemyId] ?? 0;
      const pct = totalWeight > 0 ? (weight / totalWeight) * 100 : 0;

      const row = document.createElement('div');
      row.className = 'editor-weight-row';

      const info = document.createElement('div');
      info.className = 'editor-weight-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'editor-weight-name outlined-text';
      nameEl.textContent = `${enemy.name} (${enemyId})`;

      const pctEl = document.createElement('span');
      pctEl.className = 'editor-weight-pct outlined-text';
      pctEl.textContent = `${Math.round(pct * 10) / 10}%`;

      info.append(nameEl, pctEl);

      const barTrack = document.createElement('div');
      barTrack.className = 'editor-weight-bar';
      const barFill = document.createElement('div');
      barFill.className = 'editor-weight-fill';
      barFill.style.width = `${Math.min(100, pct)}%`;
      barTrack.appendChild(barFill);

      const weightInput = document.createElement('input');
      weightInput.type = 'number';
      weightInput.className = 'editor-input editor-weight-input';
      weightInput.min = '0';
      weightInput.step = '1';
      weightInput.value = String(weight);
      weightInput.addEventListener('change', () => {
        const nextVal = Math.max(0, Number(weightInput.value) || 0);
        configStore.updateDraft((d) => {
          d.spawning.weights[enemyId] = nextVal;
        });
        this.renderActiveTab();
      });

      row.append(info, barTrack, weightInput);
      list.appendChild(row);
    }

    weightsCard.appendChild(list);
    this.contentArea.append(rateCard, weightsCard);
  }

  // =========================================================================
  // TAB 3: ENEMIES (Name, Drops, Reusable Multi-Design System + Design Editor)
  // =========================================================================
  private renderEnemiesTab(draft: GameConfigSnapshot): void {
    const enemyIds = Object.keys(draft.enemies);

    const selectorBar = this.buildEntitySelectorBar({
      ids: enemyIds,
      selectedId: this.selectedEnemyId,
      getLabel: (id) => draft.enemies[id]?.name ?? id,
      addLabel: '+ Nouvel ennemi',
      canDelete: enemyIds.length > 0 && Boolean(this.selectedEnemyId),
      onSelect: (id) => {
        this.selectedEnemyId = id;
        this.renderActiveTab();
        this.updateLivePreview();
      },
      onAdd: () => {
        const newId = generateUniqueId(`ennemi_${enemyIds.length + 1}`, enemyIds);
        configStore.updateDraft((d) => {
          const firstPetalId = Object.keys(d.petals)[0];
          d.enemies[newId] = {
            name: `Ennemi ${enemyIds.length + 1}`,
            maxHp: 15,
            designIds: [],
            wanderSpeedMin: 0.5,
            wanderSpeedMax: 1.0,
            wanderDurationMin: 1.4,
            wanderDurationMax: 3.0,
            idleDurationMin: 0.9,
            idleDurationMax: 2.2,
            drops: firstPetalId
              ? [
                  {
                    petalId: firstPetalId,
                    chance: 0.35,
                    minRarity: d.rarities.defaultRarity,
                  },
                ]
              : [],
          };
          d.spawning.weights[newId] = 10;
        });
        this.selectedEnemyId = newId;
        this.renderActiveTab();
        this.updateLivePreview();
        this.showFeedback(`Ennemi « ${newId} » créé. Cliquez sur « Nouveau design » pour le dessiner !`);
      },
      onDelete: () => {
        const targetId = this.selectedEnemyId;
        if (!targetId) return;
        configStore.updateDraft((d) => {
          delete d.enemies[targetId];
          delete d.spawning.weights[targetId];
        });
        this.ensureSelectionsValid();
        this.renderActiveTab();
        this.updateLivePreview();
        this.showFeedback(`Ennemi « ${targetId} » supprimé.`);
      },
    });

    const enemy = draft.enemies[this.selectedEnemyId];
    if (!enemy) {
      const emptyCard = document.createElement('div');
      emptyCard.className = 'editor-card';
      const emptyMsg = document.createElement('p');
      emptyMsg.className = 'editor-empty-msg outlined-text';
      emptyMsg.textContent =
        'Aucun ennemi existant. Cliquez sur « + Nouvel ennemi » pour créer un mob, configurer ses drops et lui créer un ou plusieurs designs.';
      emptyCard.appendChild(emptyMsg);
      this.contentArea.append(selectorBar, emptyCard);
      return;
    }

    const eid = this.selectedEnemyId;

    // 1. Enemy Core Properties Card
    const card = document.createElement('div');
    card.className = 'editor-card';
    card.appendChild(createSectionTitle(`Ennemi : ${enemy.name} (${eid})`));

    const grid = document.createElement('div');
    grid.className = 'editor-form-grid';

    grid.appendChild(
      createTextField({
        label: 'Nom de l’ennemi',
        value: enemy.name,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].name = val.trim() || enemy.name;
          });
          this.renderActiveTab();
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'PV de base (HP)',
        value: enemy.maxHp,
        min: 1,
        max: 1000000,
        step: 1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].maxHp = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Poids d’apparition',
        value: draft.spawning.weights[eid] ?? 0,
        min: 0,
        max: 100000,
        step: 1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            d.spawning.weights[eid] = Math.max(0, val);
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Vitesse min',
        suffix: 'u/s',
        value: enemy.wanderSpeedMin,
        min: 0,
        max: 20,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) {
              d.enemies[eid].wanderSpeedMin = val;
              if (d.enemies[eid].wanderSpeedMax < val) {
                d.enemies[eid].wanderSpeedMax = val;
              }
            }
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Vitesse max',
        suffix: 'u/s',
        value: enemy.wanderSpeedMax,
        min: 0,
        max: 20,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) {
              d.enemies[eid].wanderSpeedMax = Math.max(d.enemies[eid].wanderSpeedMin, val);
            }
          });
        },
      }),
    );

    card.appendChild(grid);

    // 2. Reusable Multi-Design Section ("Nouveau design" + Library)
    const designsCard = document.createElement('div');
    designsCard.className = 'editor-card';

    const designsHeader = document.createElement('div');
    designsHeader.className = 'editor-drops-header';
    designsHeader.appendChild(
      createSectionTitle(`Designs du mob (${enemy.designIds.length})`),
    );

    const newDesignBtn = document.createElement('button');
    newDesignBtn.type = 'button';
    newDesignBtn.className = 'editor-btn editor-btn-accent editor-btn-sm outlined-text';
    newDesignBtn.textContent = '+ Nouveau design';
    newDesignBtn.addEventListener('click', () => this.createAndOpenNewDesign(eid));
    designsHeader.appendChild(newDesignBtn);
    designsCard.appendChild(designsHeader);

    const designHint = document.createElement('div');
    designHint.className = 'editor-preview-stat outlined-text';
    designHint.textContent =
      'Un ennemi peut recevoir plusieurs designs (choisi aléatoirement à l’apparition). Tous les designs sont réutilisables.';
    designsCard.appendChild(designHint);

    // Assigned designs grid
    if (enemy.designIds.length === 0) {
      const noDesign = document.createElement('div');
      noDesign.className = 'editor-empty-msg outlined-text';
      noDesign.textContent =
        'Aucun design assigné. Cliquez sur « + Nouveau design » pour ouvrir l’éditeur de design !';
      designsCard.appendChild(noDesign);
    } else {
      const designGrid = document.createElement('div');
      designGrid.className = 'enemy-designs-grid';

      for (const did of enemy.designIds) {
        const design = draft.enemyDesigns[did];
        if (!design) continue;

        const dCard = document.createElement('div');
        dCard.className = 'enemy-design-card';

        const thumb = document.createElement('div');
        thumb.className = 'enemy-design-thumb';
        thumb.appendChild(createEnemyDesignSvg(design, 52));

        const info = document.createElement('div');
        info.className = 'enemy-design-info';

        const dName = document.createElement('div');
        dName.className = 'enemy-design-name outlined-text';
        dName.textContent = design.name;

        const ballCount = getDesignBalls(design).length;
        const dMeta = document.createElement('div');
        dMeta.className = 'enemy-design-meta outlined-text';
        dMeta.textContent = `${ballCount} boule(s) • ${design.links.length} lien(s) • ${design.elements.length} calque(s)`;

        const dBtns = document.createElement('div');
        dBtns.className = 'enemy-design-actions';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'editor-chip-btn outlined-text';
        editBtn.textContent = '✎ Éditer';
        editBtn.addEventListener('click', () => this.openDesignEditor(did));

        const cloneBtn = document.createElement('button');
        cloneBtn.type = 'button';
        cloneBtn.className = 'editor-chip-btn outlined-text';
        cloneBtn.textContent = '⧉ Dupliquer';
        cloneBtn.addEventListener('click', () => this.duplicateDesignForEnemy(eid, did));

        const unlinkBtn = document.createElement('button');
        unlinkBtn.type = 'button';
        unlinkBtn.className = 'editor-chip-btn editor-btn-danger outlined-text';
        unlinkBtn.textContent = '✕ Retirer';
        unlinkBtn.addEventListener('click', () => {
          configStore.updateDraft((d) => {
            const target = d.enemies[eid];
            if (target) {
              target.designIds = target.designIds.filter((id) => id !== did);
            }
          });
          this.renderActiveTab();
          this.updateLivePreview();
        });

        dBtns.append(editBtn, cloneBtn, unlinkBtn);
        info.append(dName, dMeta, dBtns);
        dCard.append(thumb, info);
        designGrid.appendChild(dCard);
      }

      designsCard.appendChild(designGrid);
    }

    // Reuse existing design from global library
    const availableToReuse = Object.entries(draft.enemyDesigns).filter(
      ([did]) => !enemy.designIds.includes(did),
    );
    if (availableToReuse.length > 0) {
      const reuseRow = document.createElement('div');
      reuseRow.className = 'enemy-design-reuse-row';

      const reuseSelect = document.createElement('select');
      reuseSelect.className = 'editor-select';
      for (const [did, des] of availableToReuse) {
        const opt = document.createElement('option');
        opt.value = did;
        opt.textContent = `${des.name} (${did})`;
        reuseSelect.appendChild(opt);
      }

      const attachBtn = document.createElement('button');
      attachBtn.type = 'button';
      attachBtn.className = 'editor-btn editor-btn-sm outlined-text';
      attachBtn.textContent = '+ Réutiliser ce design';
      attachBtn.addEventListener('click', () => {
        const chosenId = reuseSelect.value;
        if (!chosenId) return;
        configStore.updateDraft((d) => {
          const target = d.enemies[eid];
          if (target && !target.designIds.includes(chosenId)) {
            target.designIds.push(chosenId);
          }
        });
        this.renderActiveTab();
        this.updateLivePreview();
      });

      reuseRow.append(reuseSelect, attachBtn);
      designsCard.appendChild(reuseRow);
    }

    // 3. Inline Drops Configuration Card (right inside Enemies tab!)
    const dropsCard = document.createElement('div');
    dropsCard.className = 'editor-card';

    const dropsHeader = document.createElement('div');
    dropsHeader.className = 'editor-drops-header';
    dropsHeader.appendChild(createSectionTitle(`Drops (${enemy.drops.length})`));

    const addDropBtn = document.createElement('button');
    addDropBtn.type = 'button';
    addDropBtn.className = 'editor-btn editor-btn-accent editor-btn-sm outlined-text';
    addDropBtn.textContent = '+ Ajouter un drop';
    addDropBtn.addEventListener('click', () => {
      configStore.updateDraft((d) => {
        const target = d.enemies[eid];
        if (!target) return;
        const petalIds = Object.keys(d.petals);
        const nextPetal =
          petalIds[target.drops.length % petalIds.length] ?? petalIds[0] ?? 'sunflower';
        target.drops.push({
          petalId: nextPetal,
          chance: 0.25,
          minRarity: d.rarities.defaultRarity,
        });
      });
      this.renderActiveTab();
    });
    dropsHeader.appendChild(addDropBtn);
    dropsCard.appendChild(dropsHeader);

    const dropsList = document.createElement('div');
    dropsList.className = 'editor-drops-list';

    if (enemy.drops.length === 0) {
      const emptyDrop = document.createElement('p');
      emptyDrop.className = 'editor-empty-msg outlined-text';
      emptyDrop.textContent = 'Aucun drop configuré pour cet ennemi.';
      dropsList.appendChild(emptyDrop);
    } else {
      enemy.drops.forEach((drop, dropIndex) => {
        const row = document.createElement('div');
        row.className = 'editor-drop-row';

        const petalSelect = document.createElement('select');
        petalSelect.className = 'editor-select editor-drop-select';
        for (const [pid, p] of Object.entries(draft.petals)) {
          const opt = document.createElement('option');
          opt.value = pid;
          opt.textContent = p.name;
          if (pid === drop.petalId) opt.selected = true;
          petalSelect.appendChild(opt);
        }
        petalSelect.addEventListener('change', () => {
          configStore.updateDraft((d) => {
            const targetDrop = d.enemies[eid]?.drops[dropIndex];
            if (targetDrop) targetDrop.petalId = petalSelect.value;
          });
        });

        const chanceWrap = document.createElement('label');
        chanceWrap.className = 'editor-drop-mini-field';
        const chanceInput = document.createElement('input');
        chanceInput.type = 'number';
        chanceInput.className = 'editor-input editor-drop-num';
        chanceInput.min = '0';
        chanceInput.max = '100';
        chanceInput.step = '0.5';
        chanceInput.value = String(Math.round(drop.chance * 100 * 100) / 100);
        chanceInput.addEventListener('change', () => {
          const pct = Math.max(0, Math.min(100, Number(chanceInput.value) || 0));
          configStore.updateDraft((d) => {
            const targetDrop = d.enemies[eid]?.drops[dropIndex];
            if (targetDrop) targetDrop.chance = pct / 100;
          });
        });
        const chanceLbl = document.createElement('span');
        chanceLbl.className = 'outlined-text';
        chanceLbl.textContent = '%';
        chanceWrap.append(chanceInput, chanceLbl);

        const minRaritySelect = document.createElement('select');
        minRaritySelect.className = 'editor-select editor-drop-select';
        for (const rid of draft.rarities.progression) {
          const opt = document.createElement('option');
          opt.value = rid;
          opt.textContent = `Min: ${draft.rarities.items[rid]?.label ?? rid}`;
          if (rid === drop.minRarity) opt.selected = true;
          minRaritySelect.appendChild(opt);
        }
        minRaritySelect.addEventListener('change', () => {
          configStore.updateDraft((d) => {
            const targetDrop = d.enemies[eid]?.drops[dropIndex];
            if (targetDrop) targetDrop.minRarity = minRaritySelect.value;
          });
        });

        const delDropBtn = document.createElement('button');
        delDropBtn.type = 'button';
        delDropBtn.className = 'editor-icon-danger-btn';
        delDropBtn.title = 'Supprimer ce drop';
        delDropBtn.textContent = '✕';
        delDropBtn.addEventListener('click', () => {
          configStore.updateDraft((d) => {
            d.enemies[eid]?.drops.splice(dropIndex, 1);
          });
          this.renderActiveTab();
        });

        row.append(petalSelect, chanceWrap, minRaritySelect, delDropBtn);
        dropsList.appendChild(row);
      });
    }

    dropsCard.appendChild(dropsList);

    this.contentArea.append(selectorBar, card, designsCard, dropsCard);
  }

  private createAndOpenNewDesign(enemyId: string): void {
    const draft = configStore.getDraftSnapshot();
    const enemy = draft.enemies[enemyId];
    if (!enemy) return;

    const existingIds = Object.keys(draft.enemyDesigns);
    const designIndex = enemy.designIds.length + 1;
    const baseName = `${enemy.name} Design ${designIndex}`;
    const newDesignId = generateUniqueId(baseName, existingIds);
    const starter = createStarterEnemyDesign(baseName);

    configStore.updateDraft((d) => {
      d.enemyDesigns[newDesignId] = starter;
      if (d.enemies[enemyId] && !d.enemies[enemyId].designIds.includes(newDesignId)) {
        d.enemies[enemyId].designIds.push(newDesignId);
      }
    });

    this.renderActiveTab();
    this.updateLivePreview();
    this.openDesignEditor(newDesignId);
  }

  private duplicateDesignForEnemy(enemyId: string, sourceDesignId: string): void {
    const draft = configStore.getDraftSnapshot();
    const source = draft.enemyDesigns[sourceDesignId];
    if (!source) return;

    const existingIds = Object.keys(draft.enemyDesigns);
    const nextName = `${source.name} (copie)`;
    const nextId = generateUniqueId(nextName, existingIds);
    const cloned = cloneEditableEnemyDesign(source, nextName, true);

    configStore.updateDraft((d) => {
      d.enemyDesigns[nextId] = cloned;
      if (d.enemies[enemyId] && !d.enemies[enemyId].designIds.includes(nextId)) {
        d.enemies[enemyId].designIds.push(nextId);
      }
    });

    this.renderActiveTab();
    this.updateLivePreview();
    this.showFeedback(`Design dupliqué : « ${nextName} ».`);
  }

  private openDesignEditor(designId: string): void {
    const draft = configStore.getDraftSnapshot();
    const design = draft.enemyDesigns[designId];
    if (!design) return;

    this.designEditorModal.open({
      designId,
      design,
      onLiveChange: (id, updated) => {
        configStore.updateDraft((d) => {
          d.enemyDesigns[id] = updated;
        });
      },
      onCommit: (id, updated) => {
        configStore.updateDraft((d) => {
          d.enemyDesigns[id] = updated;
        });
        this.renderActiveTab();
        this.updateLivePreview();
        this.showFeedback(`Design « ${updated.name} » enregistré dans le brouillon.`);
      },
    });
  }

  // =========================================================================
  // TAB 4: PETALS (Add New Petals + Edit Size, Colors, Damage, Cooldown, Text)
  // =========================================================================
  private renderPetalsTab(draft: GameConfigSnapshot): void {
    const petalIds = Object.keys(draft.petals);

    const selectorBar = this.buildEntitySelectorBar({
      ids: petalIds,
      selectedId: this.selectedPetalId,
      getLabel: (id) => draft.petals[id]?.name ?? id,
      addLabel: '+ New Petal',
      canDelete: petalIds.length > 1,
      onSelect: (id) => {
        this.selectedPetalId = id;
        this.renderActiveTab();
        this.updateLivePreview();
      },
      onAdd: () => {
        const newId = generateUniqueId('custom_petal', petalIds);
        configStore.updateDraft((d) => {
          d.petals[newId] = {
            name: `Petal ${petalIds.length + 1}`,
            damage: 1.5,
            cooldown: 0.8,
            radius: 0.22,
            rotation: 0,
            offset: 1.15,
            size: 0.44,
            collisionBox: {
              offsetX: 0,
              offsetY: 0,
              width: 0.44,
              height: 0.44,
            },
            icon: {
              size: 1.55,
              offsetX: 0,
              offsetY: 0,
              rotation: 0,
            },
            fillColor: '#66d9ff',
            outlineColor: '#2c8cb0',
            outlineWidth: 0.055,
            tip: 'A custom crafted petal.',
            description: 'Created inside Creative Mode.',
          };
        });
        this.selectedPetalId = newId;
        this.renderActiveTab();
        this.updateLivePreview();
        this.showFeedback(`Created new petal "${newId}" in draft.`);
      },
      onDelete: () => {
        const targetId = this.selectedPetalId;
        configStore.updateDraft((d) => {
          delete d.petals[targetId];
        });
        this.ensureSelectionsValid();
        this.renderActiveTab();
        this.updateLivePreview();
      },
    });

    const petal = draft.petals[this.selectedPetalId];
    if (!petal) {
      this.contentArea.appendChild(selectorBar);
      return;
    }

    const pid = this.selectedPetalId;
    const card = document.createElement('div');
    card.className = 'editor-card';
    card.appendChild(createSectionTitle(`Petal Properties (${pid})`));

    const grid = document.createElement('div');
    grid.className = 'editor-form-grid';

    grid.appendChild(
      createTextField({
        label: 'Name',
        value: petal.name,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].name = val;
          });
          this.renderActiveTab();
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Base Damage',
        value: petal.damage,
        min: 0,
        max: 10000,
        step: 0.1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].damage = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Cooldown',
        suffix: 's',
        value: petal.cooldown,
        min: 0.05,
        max: 60,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].cooldown = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Hitbox Radius',
        suffix: 'wu',
        value: petal.radius,
        min: 0.06,
        max: 1.5,
        step: 0.01,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].radius = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Rotation',
        suffix: '°',
        value: petal.rotation,
        min: -360,
        max: 360,
        step: 1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].rotation = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Orbit Offset',
        suffix: 'wu',
        value: petal.offset,
        min: 0,
        max: 10,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].offset = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Visual Size',
        suffix: 'wu',
        value: petal.size,
        min: 0.05,
        max: 6,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].size = val;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Fill Color',
        value: petal.fillColor,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].fillColor = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Outline Color',
        value: petal.outlineColor,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].outlineColor = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Outline Width',
        suffix: 'wu',
        value: petal.outlineWidth,
        min: 0.005,
        max: 0.5,
        step: 0.005,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].outlineWidth = val;
          });
        },
      }),
    );

    card.appendChild(grid);

    card.appendChild(
      createTextField({
        label: 'Tip',
        value: petal.tip,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].tip = val;
          });
        },
      }),
    );

    card.appendChild(
      createTextField({
        label: 'Description',
        value: petal.description,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].description = val;
          });
        },
      }),
    );

    const iconCard = document.createElement('div');
    iconCard.className = 'editor-card';
    iconCard.appendChild(createSectionTitle(`Icon Appearance (${petal.name})`));

    const previewRarity =
      draft.rarities.items[this.selectedRarityId]
        ? this.selectedRarityId
        : draft.rarities.defaultRarity;

    const iconPreviewRow = document.createElement('div');
    iconPreviewRow.style.display = 'flex';
    iconPreviewRow.style.alignItems = 'center';
    iconPreviewRow.style.gap = '14px';
    iconPreviewRow.style.marginBottom = '10px';

    const iconPreviewSlot = document.createElement('div');
    const renderIconPreview = () => {
      iconPreviewSlot.replaceChildren(createPetalCardPreview(pid, previewRarity));
    };
    renderIconPreview();

    const iconPreviewHint = document.createElement('div');
    iconPreviewHint.className = 'editor-field-label outlined-text';
    iconPreviewHint.style.opacity = '0.85';
    iconPreviewHint.textContent =
      'Applies to inventory cards, hotbar, crafting, tooltips, and world drops (including PetalBack).';

    iconPreviewRow.append(iconPreviewSlot, iconPreviewHint);
    iconCard.appendChild(iconPreviewRow);

    const iconGrid = document.createElement('div');
    iconGrid.className = 'editor-form-grid';

    iconGrid.appendChild(
      createNumberField({
        label: 'Icon Size',
        suffix: 'x',
        value: petal.icon.size,
        min: 0.1,
        max: 5,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].icon.size = val;
          });
          renderIconPreview();
        },
      }),
    );

    iconGrid.appendChild(
      createNumberField({
        label: 'Icon Rotation',
        suffix: '°',
        value: petal.icon.rotation,
        min: -360,
        max: 360,
        step: 1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].icon.rotation = val;
          });
          renderIconPreview();
        },
      }),
    );

    iconGrid.appendChild(
      createNumberField({
        label: 'Icon Offset X',
        value: petal.icon.offsetX,
        min: -1,
        max: 1,
        step: 0.02,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].icon.offsetX = val;
          });
          renderIconPreview();
        },
      }),
    );

    iconGrid.appendChild(
      createNumberField({
        label: 'Icon Offset Y',
        value: petal.icon.offsetY,
        min: -1,
        max: 1,
        step: 0.02,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.petals[pid]) d.petals[pid].icon.offsetY = val;
          });
          renderIconPreview();
        },
      }),
    );

    iconCard.appendChild(iconGrid);

    const hitboxCard = document.createElement('div');
    hitboxCard.className = 'editor-card';
    hitboxCard.appendChild(createSectionTitle(`Collision Box Editor (${petal.name})`));
    this.petalCollisionEditor = new PetalCollisionEditorWidget({
      petalId: pid,
      petal,
      onChange: (nextBox) => {
        configStore.updateDraft((d) => {
          if (d.petals[pid]) {
            d.petals[pid].collisionBox = { ...nextBox };
          }
        });
      },
    });
    hitboxCard.appendChild(this.petalCollisionEditor.element);

    const isDaisy =
      pid.toLowerCase() === 'daisy' ||
      petal.name.trim().toLowerCase() === 'daisy' ||
      Boolean(petal.special);

    const sections: HTMLElement[] = [selectorBar];

    if (isDaisy) {
      const specialCard = document.createElement('div');
      specialCard.className = 'editor-card';
      specialCard.appendChild(createSectionTitle(`Special Properties (${petal.name})`));

      const specialGrid = document.createElement('div');
      specialGrid.className = 'editor-form-grid';

      const ensureSpecial = (d: GameConfigSnapshot) => {
        if (!d.petals[pid]) return null;
        if (!d.petals[pid].special) {
          d.petals[pid].special = {
            detectionRange: 6,
            maxRange: 8,
            chaseSpeed: 12,
            launchTime: 0.18,
            launchSize: 0.45,
          };
        }
        return d.petals[pid].special;
      };

      specialGrid.appendChild(
        createNumberField({
          label: 'Detection Range',
          suffix: 'wu',
          value: petal.special?.detectionRange ?? 6,
          min: 0,
          max: 50,
          step: 0.25,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              const s = ensureSpecial(d);
              if (s) s.detectionRange = val;
            });
          },
        }),
      );

      specialGrid.appendChild(
        createNumberField({
          label: 'Max Range',
          suffix: 'wu',
          value: petal.special?.maxRange ?? 8,
          min: 0,
          max: 60,
          step: 0.25,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              const s = ensureSpecial(d);
              if (s) s.maxRange = val;
            });
          },
        }),
      );

      specialGrid.appendChild(
        createNumberField({
          label: 'Chase Speed',
          suffix: 'wu/s',
          value: petal.special?.chaseSpeed ?? 12,
          min: 0.1,
          max: 100,
          step: 0.5,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              const s = ensureSpecial(d);
              if (s) s.chaseSpeed = val;
            });
          },
        }),
      );

      specialGrid.appendChild(
        createNumberField({
          label: 'Launch Time',
          suffix: 's',
          value: petal.special?.launchTime ?? 0.18,
          min: 0,
          max: 5,
          step: 0.02,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              const s = ensureSpecial(d);
              if (s) s.launchTime = val;
            });
          },
        }),
      );

      specialGrid.appendChild(
        createNumberField({
          label: 'Launch Size',
          suffix: 'wu',
          value: petal.special?.launchSize ?? 0.45,
          min: 0,
          max: 5,
          step: 0.05,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              const s = ensureSpecial(d);
              if (s) s.launchSize = val;
            });
          },
        }),
      );

      specialCard.appendChild(specialGrid);
      sections.push(specialCard);
    }

    sections.push(iconCard, hitboxCard, card);
    this.contentArea.append(...sections);
  }

  // =========================================================================
  // TAB 5: RARITIES (Multipliers, Craft Chance, Colors, Progression Order)
  // =========================================================================
  private renderRaritiesTab(draft: GameConfigSnapshot): void {
    const rarityIds = draft.rarities.progression;

    const selectorBar = this.buildEntitySelectorBar({
      ids: rarityIds,
      selectedId: this.selectedRarityId,
      getLabel: (id) => draft.rarities.items[id]?.label ?? id,
      addLabel: '+ New Rarity',
      canDelete: rarityIds.length > 1,
      onSelect: (id) => {
        this.selectedRarityId = id;
        this.renderActiveTab();
        this.updateLivePreview();
      },
      onAdd: () => {
        const newId = generateUniqueId('cosmic', rarityIds);
        configStore.updateDraft((d) => {
          d.rarities.items[newId] = {
            label: `Tier ${rarityIds.length + 1}`,
            weight: 1000000000,
            damageMultiplier: 15,
            craftSuccessChance: 0.001,
            cardFill: '#3ee8d8',
            cardBorder: '#1f9e92',
            textColor: '#5ff5e7',
          };
          d.rarities.progression.push(newId);
        });
        this.selectedRarityId = newId;
        this.renderActiveTab();
        this.updateLivePreview();
        this.showFeedback(`Created new rarity "${newId}" in draft.`);
      },
      onDelete: () => {
        const targetId = this.selectedRarityId;
        configStore.updateDraft((d) => {
          delete d.rarities.items[targetId];
          d.rarities.progression = d.rarities.progression.filter(
            (id) => id !== targetId,
          );
          if (d.rarities.defaultRarity === targetId) {
            d.rarities.defaultRarity = d.rarities.progression[0] ?? 'basic';
          }
        });
        this.ensureSelectionsValid();
        this.renderActiveTab();
        this.updateLivePreview();
      },
    });

    const rid = this.selectedRarityId;
    const rarity = draft.rarities.items[rid];
    if (!rarity) {
      this.contentArea.appendChild(selectorBar);
      return;
    }

    const card = document.createElement('div');
    card.className = 'editor-card';
    card.appendChild(createSectionTitle(`Rarity Properties (${rid})`));

    // Progression ordering controls
    const idx = rarityIds.indexOf(rid);
    const orderRow = document.createElement('div');
    orderRow.className = 'editor-btn-row';

    const tierLabel = document.createElement('span');
    tierLabel.className = 'editor-field-label outlined-text';
    tierLabel.textContent = `Progression Tier: ${idx + 1} / ${rarityIds.length}`;

    const moveDownBtn = document.createElement('button');
    moveDownBtn.type = 'button';
    moveDownBtn.className = 'editor-chip-btn outlined-text';
    moveDownBtn.textContent = 'Lower Tier';
    moveDownBtn.disabled = idx <= 0;
    moveDownBtn.addEventListener('click', () => {
      configStore.updateDraft((d) => {
        const i = d.rarities.progression.indexOf(rid);
        if (i > 0) {
          const [item] = d.rarities.progression.splice(i, 1);
          d.rarities.progression.splice(i - 1, 0, item);
        }
      });
      this.renderActiveTab();
    });

    const moveUpBtn = document.createElement('button');
    moveUpBtn.type = 'button';
    moveUpBtn.className = 'editor-chip-btn outlined-text';
    moveUpBtn.textContent = 'Higher Tier';
    moveUpBtn.disabled = idx === -1 || idx >= rarityIds.length - 1;
    moveUpBtn.addEventListener('click', () => {
      configStore.updateDraft((d) => {
        const i = d.rarities.progression.indexOf(rid);
        if (i !== -1 && i < d.rarities.progression.length - 1) {
          const [item] = d.rarities.progression.splice(i, 1);
          d.rarities.progression.splice(i + 1, 0, item);
        }
      });
      this.renderActiveTab();
    });

    orderRow.append(tierLabel, moveDownBtn, moveUpBtn);
    card.appendChild(orderRow);

    const grid = document.createElement('div');
    grid.className = 'editor-form-grid';

    grid.appendChild(
      createTextField({
        label: 'Display Label',
        value: rarity.label,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) d.rarities.items[rid].label = val;
          });
          this.renderActiveTab();
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Spawn / Drop Weight (1 in N)',
        value: rarity.weight,
        min: 1,
        max: 1_000_000_000_000,
        step: 1,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) {
              d.rarities.items[rid].weight = Math.max(1, val);
            }
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Damage Multiplier',
        suffix: 'x',
        value: rarity.damageMultiplier,
        min: 0.1,
        max: 1000,
        step: 0.25,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) d.rarities.items[rid].damageMultiplier = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Craft Success',
        suffix: '%',
        value: Math.round(rarity.craftSuccessChance * 100 * 1000) / 1000,
        min: 0,
        max: 100,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) {
              d.rarities.items[rid].craftSuccessChance = Math.max(
                0,
                Math.min(1, val / 100),
              );
            }
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Card Fill Color',
        value: rarity.cardFill,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) d.rarities.items[rid].cardFill = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Card Border Color',
        value: rarity.cardBorder,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) d.rarities.items[rid].cardBorder = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Text Color',
        value: rarity.textColor,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.rarities.items[rid]) d.rarities.items[rid].textColor = hex;
          });
        },
      }),
    );

    card.appendChild(grid);

    card.appendChild(
      createCheckboxField({
        label: 'Default Petal Rarity',
        checked: draft.rarities.defaultRarity === rid,
        onChange: (checked) => {
          if (!checked) return;
          configStore.updateDraft((d) => {
            d.rarities.defaultRarity = rid;
          });
          this.renderActiveTab();
        },
      }),
    );

    this.contentArea.append(selectorBar, card);
  }

  // =========================================================================
  // TAB 6: ENEMY DROPS (Independent Per-Petal Drops + Min Rarity Pool)
  // =========================================================================
  private renderDropsTab(draft: GameConfigSnapshot): void {
    const enemyIds = Object.keys(draft.enemies);
    const topCard = document.createElement('div');
    topCard.className = 'editor-card';

    if (
      !this.dropsPreviewEnemyRarity ||
      !draft.rarities.items[this.dropsPreviewEnemyRarity]
    ) {
      this.dropsPreviewEnemyRarity = draft.rarities.defaultRarity;
    }

    const topGrid = document.createElement('div');
    topGrid.className = 'editor-form-grid';

    topGrid.appendChild(
      createSelectField({
        label: 'Select Enemy',
        value: this.selectedDropsEnemyId,
        choices: enemyIds.map((id) => ({
          value: id,
          label: `${draft.enemies[id].name} (${draft.enemies[id].drops.length} drops)`,
        })),
        onChange: (val) => {
          this.selectedDropsEnemyId = val;
          this.renderActiveTab();
          this.updateLivePreview();
        },
      }),
    );

    topGrid.appendChild(
      createSelectField({
        label: 'Preview Enemy Rarity (÷1.5^rank)',
        value: this.dropsPreviewEnemyRarity,
        choices: draft.rarities.progression.map((rid, idx) => ({
          value: rid,
          label: `${draft.rarities.items[rid]?.label ?? rid}${idx > 0 ? ` (÷${Number(Math.pow(1.5, idx).toFixed(2))})` : ''}`,
        })),
        onChange: (val) => {
          this.dropsPreviewEnemyRarity = val;
          this.syncActiveDropPreviews();
          this.updateLivePreview();
        },
      }),
    );

    topCard.appendChild(topGrid);

    const eid = this.selectedDropsEnemyId;
    const enemy = draft.enemies[eid];
    if (!enemy) {
      const empty = document.createElement('p');
      empty.className = 'editor-empty-msg outlined-text';
      empty.textContent = 'Aucun ennemi créé. Allez dans l’onglet Enemies pour en créer un.';
      topCard.appendChild(empty);
      this.contentArea.appendChild(topCard);
      return;
    }

    const headerRow = document.createElement('div');
    headerRow.className = 'editor-drops-header';

    const title = createSectionTitle(`${enemy.name} Independent Drops`);
    const addDropBtn = document.createElement('button');
    addDropBtn.type = 'button';
    addDropBtn.className = 'editor-btn editor-btn-accent editor-btn-sm outlined-text';
    addDropBtn.textContent = '+ Add Petal Drop';
    addDropBtn.addEventListener('click', () => {
      configStore.updateDraft((d) => {
        const target = d.enemies[eid];
        if (!target) return;
        const petalIds = Object.keys(d.petals);
        const nextPetal =
          petalIds[target.drops.length % petalIds.length] ??
          petalIds[0] ??
          'sunflower';
        target.drops.push({
          petalId: nextPetal,
          chance: 0.25,
          minRarity: d.rarities.defaultRarity,
        });
      });
      this.renderActiveTab();
    });
    headerRow.append(title, addDropBtn);

    const dropsList = document.createElement('div');
    dropsList.className = 'editor-loot-tables-list';

    if (enemy.drops.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'editor-empty-msg outlined-text';
      empty.textContent = 'No petal drops configured for this enemy.';
      dropsList.appendChild(empty);
    } else {
      enemy.drops.forEach((drop, dropIndex) => {
        const dropCard = document.createElement('div');
        dropCard.className = 'editor-loot-table-card';

        const dropBody = document.createElement('div');
        dropBody.className = 'editor-loot-table-body';

        const preview = new RewardTablePreview({
          drop,
          enemyRarity: this.dropsPreviewEnemyRarity,
          variant: 'compact',
        });
        this.tableDropPreviews.push(preview);

        const row = document.createElement('div');
        row.className = 'editor-drop-row';

        const petalSelect = document.createElement('select');
        petalSelect.className = 'editor-select editor-drop-select';
        for (const [pid, p] of Object.entries(draft.petals)) {
          const opt = document.createElement('option');
          opt.value = pid;
          opt.textContent = p.name;
          if (pid === drop.petalId) opt.selected = true;
          petalSelect.appendChild(opt);
        }
        petalSelect.addEventListener('change', () => {
          configStore.updateDraft((d) => {
            const targetDrop = d.enemies[eid]?.drops[dropIndex];
            if (targetDrop) targetDrop.petalId = petalSelect.value;
          });
        });

        const chanceWrap = document.createElement('label');
        chanceWrap.className = 'editor-drop-mini-field';
        const chanceInput = document.createElement('input');
        chanceInput.type = 'number';
        chanceInput.className = 'editor-input editor-drop-num';
        chanceInput.min = '0';
        chanceInput.max = '100';
        chanceInput.step = '0.5';
        chanceInput.title = 'Independent petal drop chance (%)';
        chanceInput.value = String(Math.round(drop.chance * 100 * 100) / 100);
        chanceInput.addEventListener('change', () => {
          const pct = Math.max(0, Math.min(100, Number(chanceInput.value) || 0));
          configStore.updateDraft((d) => {
            const targetDrop = d.enemies[eid]?.drops[dropIndex];
            if (targetDrop) targetDrop.chance = pct / 100;
          });
        });
        const chanceLbl = document.createElement('span');
        chanceLbl.className = 'outlined-text';
        chanceLbl.textContent = '%';
        chanceWrap.append(chanceInput, chanceLbl);

        const minRaritySelect = document.createElement('select');
        minRaritySelect.className = 'editor-select editor-drop-select';
        minRaritySelect.title = 'Minimum Rarity';
        for (const rid of draft.rarities.progression) {
          const opt = document.createElement('option');
          opt.value = rid;
          opt.textContent = `Min: ${draft.rarities.items[rid]?.label ?? rid}`;
          if (rid === drop.minRarity) opt.selected = true;
          minRaritySelect.appendChild(opt);
        }
        minRaritySelect.addEventListener('change', () => {
          configStore.updateDraft((d) => {
            const targetDrop = d.enemies[eid]?.drops[dropIndex];
            if (targetDrop) targetDrop.minRarity = minRaritySelect.value;
          });
        });

        const delDropBtn = document.createElement('button');
        delDropBtn.type = 'button';
        delDropBtn.className = 'editor-icon-danger-btn';
        delDropBtn.title = 'Remove Petal Drop';
        delDropBtn.textContent = '✕';
        delDropBtn.addEventListener('click', () => {
          configStore.updateDraft((d) => {
            d.enemies[eid]?.drops.splice(dropIndex, 1);
          });
          this.renderActiveTab();
        });

        row.append(petalSelect, chanceWrap, minRaritySelect, delDropBtn);
        dropBody.append(preview.element, row);
        dropCard.appendChild(dropBody);
        dropsList.appendChild(dropCard);
      });
    }

    const listCard = document.createElement('div');
    listCard.className = 'editor-card';
    listCard.append(headerRow, dropsList);
    this.contentArea.append(topCard, listCard);
  }

  private buildEntitySelectorBar(options: {
    ids: readonly string[];
    selectedId: string;
    getLabel: (id: string) => string;
    addLabel: string;
    canDelete: boolean;
    onSelect: (id: string) => void;
    onAdd: () => void;
    onDelete: () => void;
  }): HTMLDivElement {
    const bar = document.createElement('div');
    bar.className = 'editor-selector-bar';

    const pills = document.createElement('div');
    pills.className = 'editor-selector-pills';

    for (const id of options.ids) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        id === options.selectedId
          ? 'editor-pill-btn is-active outlined-text'
          : 'editor-pill-btn outlined-text';
      btn.textContent = options.getLabel(id);
      btn.addEventListener('click', () => options.onSelect(id));
      pills.appendChild(btn);
    }

    const actions = document.createElement('div');
    actions.className = 'editor-selector-actions';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'editor-btn editor-btn-accent editor-btn-sm outlined-text';
    addBtn.textContent = options.addLabel;
    addBtn.addEventListener('click', options.onAdd);
    actions.appendChild(addBtn);

    if (options.canDelete) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'editor-btn editor-btn-danger editor-btn-sm outlined-text';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', options.onDelete);
      actions.appendChild(delBtn);
    }

    bar.append(pills, actions);
    return bar;
  }

  private clearOverviewDropPreviews(): void {
    for (const preview of this.overviewDropPreviews) {
      preview.destroy();
    }
    this.overviewDropPreviews.length = 0;
  }

  private clearTableDropPreviews(): void {
    for (const preview of this.tableDropPreviews) {
      preview.destroy();
    }
    this.tableDropPreviews.length = 0;
  }

  /** Keeps individual drop previews synced immediately on draft edits without remounting. */
  private syncActiveDropPreviews(): void {
    if (this.activeTab !== 'drops') {
      return;
    }
    const draft = configStore.getDraftSnapshot();
    const enemy = draft.enemies[this.selectedDropsEnemyId];
    if (!enemy) {
      return;
    }
    const previewRarity =
      this.dropsPreviewEnemyRarity &&
      draft.rarities.items[this.dropsPreviewEnemyRarity]
        ? this.dropsPreviewEnemyRarity
        : draft.rarities.defaultRarity;
    if (this.tableDropPreviews.length === enemy.drops.length) {
      for (let i = 0; i < enemy.drops.length; i++) {
        this.tableDropPreviews[i].update(enemy.drops[i], previewRarity);
      }
    }
  }

  private spawnEnemyNearPlayer(enemyId: string): void {
    if (!enemyId) return;
    const angle = Math.random() * Math.PI * 2;
    const dist = 3.2;
    const wx = this.ctx.player.position.x + Math.cos(angle) * dist;
    const wy = this.ctx.player.position.y + Math.sin(angle) * dist;
    const spawned = this.ctx.enemySystem.spawnEnemyAt(enemyId, wx, wy);
    if (spawned) {
      this.showFeedback(`Spawned ${spawned.definition.name} nearby.`);
    }
  }

  private readonly handleToggleClick = (): void => {
    this.toggle();
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handleSaveClick = (): void => {
    this.saveButton.disabled = true;
    void commitDraftConfiguration(this.capabilities).then((result) => {
      this.saveButton.disabled = false;
      this.syncDraftStatus();
      this.showFeedback(result.message);
    });
  };

  private readonly handleDiscardClick = (): void => {
    configStore.discardDraft();
    this.ensureSelectionsValid();
    this.renderActiveTab();
    this.updateLivePreview();
    this.showFeedback('Discarded unsaved draft changes.');
  };

  private readonly handleExportClick = (): void => {
    this.exportModal.open(configStore.getDraftSnapshot());
  };

  private readonly handleResetDefaultsClick = (): void => {
    configStore.resetDraftToRepoDefaults();
    this.ensureSelectionsValid();
    this.renderActiveTab();
    this.updateLivePreview();
    this.showFeedback('Loaded repo defaults into Draft (click Save to commit).');
  };
}

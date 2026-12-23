import {
  configStore,
  type GameConfigSnapshot,
} from '../data/configStore';
import { computePetalDamage, computePetalDps } from '../data/petals';
import { formatCraftSuccessChance } from '../data/rarities';
import type { GameEditorContext } from '../game/Game';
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
          : 'Enemy Preview';
        if (enemy) {
          const stats = document.createElement('div');
          stats.className = 'editor-preview-stat outlined-text';
          stats.textContent = `Radius ${enemy.radius} • ${enemy.lootTables.length} reward tables`;
          const spawnTestBtn = document.createElement('button');
          spawnTestBtn.type = 'button';
          spawnTestBtn.className = 'editor-btn editor-btn-sm outlined-text';
          spawnTestBtn.textContent = 'Spawn Nearby';
          spawnTestBtn.addEventListener('click', () =>
            this.spawnEnemyNearPlayer(this.selectedEnemyId),
          );
          this.previewExtra.append(stats, spawnTestBtn);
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
          ? `${r.label} • ${r.damageMultiplier}x DMG • ${formatCraftSuccessChance(r.craftSuccessChance)} Craft`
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
        this.previewCaption.textContent = enemy
          ? `${enemy.name} Drop Overview (${enemy.lootTables.length} tables)`
          : 'Drops Preview';
        if (enemy) {
          const overviewList = document.createElement('div');
          overviewList.className = 'editor-drop-overview-list';

          if (enemy.lootTables.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'editor-preview-stat outlined-text';
            empty.textContent = 'No reward tables configured.';
            overviewList.appendChild(empty);
          } else {
            for (const table of enemy.lootTables) {
              const preview = new RewardTablePreview({
                table,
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

    testCard.appendChild(
      createSelectField({
        label: 'Enemy to Spawn',
        value: this.adminSpawnEnemyId,
        choices: Object.entries(draft.enemies).map(([id, e]) => ({
          value: id,
          label: `${e.name} (${e.maxHp} HP)`,
        })),
        onChange: (val) => {
          this.adminSpawnEnemyId = val;
        },
      }),
    );

    const testBtns = document.createElement('div');
    testBtns.className = 'editor-btn-row';

    const spawnBtn = document.createElement('button');
    spawnBtn.type = 'button';
    spawnBtn.className = 'editor-btn editor-btn-accent outlined-text';
    spawnBtn.textContent = 'Spawn Nearby';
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
  // TAB 3: ENEMIES (Health, Appearance, Abdomen, Movement + Add New)
  // =========================================================================
  private renderEnemiesTab(draft: GameConfigSnapshot): void {
    const enemyIds = Object.keys(draft.enemies);

    const selectorBar = this.buildEntitySelectorBar({
      ids: enemyIds,
      selectedId: this.selectedEnemyId,
      getLabel: (id) => draft.enemies[id]?.name ?? id,
      addLabel: '+ New Enemy',
      canDelete: enemyIds.length > 1,
      onSelect: (id) => {
        this.selectedEnemyId = id;
        this.renderActiveTab();
        this.updateLivePreview();
      },
      onAdd: () => {
        const newId = generateUniqueId('custom_ant', enemyIds);
        configStore.updateDraft((d) => {
          d.enemies[newId] = {
            name: `New Ant ${enemyIds.length + 1}`,
            rarity: d.rarities.defaultRarity,
            maxHp: 15,
            radius: 0.48,
            bodyColor: '#665278',
            outlineColor: '#3d2e4c',
            outlineWidth: 0.14,
            mandibleColor: '#241b2e',
            wanderSpeedMin: 0.45,
            wanderSpeedMax: 0.85,
            wanderDurationMin: 1.4,
            wanderDurationMax: 3.0,
            idleDurationMin: 1.0,
            idleDurationMax: 2.6,
            lootTables: [
              {
                chance: 0.5,
                rewards: [
                  {
                    petalId: Object.keys(d.petals)[0] ?? 'sunflower',
                    rarity: d.rarities.defaultRarity,
                    quantity: 1,
                  },
                ],
              },
            ],
          };
          d.spawning.weights[newId] = 2;
        });
        this.selectedEnemyId = newId;
        this.renderActiveTab();
        this.updateLivePreview();
        this.showFeedback(`Created new enemy "${newId}" in draft.`);
      },
      onDelete: () => {
        const targetId = this.selectedEnemyId;
        configStore.updateDraft((d) => {
          delete d.enemies[targetId];
          delete d.spawning.weights[targetId];
        });
        this.ensureSelectionsValid();
        this.renderActiveTab();
        this.updateLivePreview();
      },
    });

    const enemy = draft.enemies[this.selectedEnemyId];
    if (!enemy) {
      this.contentArea.appendChild(selectorBar);
      return;
    }

    const eid = this.selectedEnemyId;
    const card = document.createElement('div');
    card.className = 'editor-card';
    card.appendChild(createSectionTitle(`Enemy Properties (${eid})`));

    const grid = document.createElement('div');
    grid.className = 'editor-form-grid';

    grid.appendChild(
      createTextField({
        label: 'Name',
        value: enemy.name,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].name = val;
          });
          this.renderActiveTab();
        },
      }),
    );

    grid.appendChild(
      createSelectField({
        label: 'Rarity',
        value: enemy.rarity,
        choices: draft.rarities.progression.map((rid) => ({
          value: rid,
          label: draft.rarities.items[rid]?.label ?? rid,
        })),
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].rarity = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Max HP',
        value: enemy.maxHp,
        min: 1,
        max: 100000,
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
        label: 'Radius',
        suffix: 'wu',
        value: enemy.radius,
        min: 0.15,
        max: 3,
        step: 0.02,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].radius = val;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Body Color',
        value: enemy.bodyColor,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].bodyColor = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Outline Color',
        value: enemy.outlineColor,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].outlineColor = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Outline Width',
        suffix: 'wu',
        value: enemy.outlineWidth,
        min: 0.01,
        max: 0.8,
        step: 0.01,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].outlineWidth = val;
          });
        },
      }),
    );

    grid.appendChild(
      createColorField({
        label: 'Mandible Color',
        value: enemy.mandibleColor,
        onChange: (hex) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].mandibleColor = hex;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Wander Speed Min',
        value: enemy.wanderSpeedMin,
        min: 0,
        max: 15,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].wanderSpeedMin = val;
          });
        },
      }),
    );

    grid.appendChild(
      createNumberField({
        label: 'Wander Speed Max',
        value: enemy.wanderSpeedMax,
        min: 0,
        max: 15,
        step: 0.05,
        onChange: (val) => {
          configStore.updateDraft((d) => {
            if (d.enemies[eid]) d.enemies[eid].wanderSpeedMax = val;
          });
        },
      }),
    );

    card.appendChild(grid);

    // Optional Two-Segment Abdomen toggle & sizing
    const abdomenToggle = createCheckboxField({
      label: 'Rear Abdomen Segment (Two-Segment Body)',
      checked: Boolean(enemy.abdomen),
      onChange: (checked) => {
        configStore.updateDraft((d) => {
          if (!d.enemies[eid]) return;
          if (checked) {
            d.enemies[eid].abdomen = { offsetFactor: 0.66, radiusFactor: 0.76 };
          } else {
            delete d.enemies[eid].abdomen;
          }
        });
        this.renderActiveTab();
      },
    });
    card.appendChild(abdomenToggle);

    if (enemy.abdomen) {
      const abGrid = document.createElement('div');
      abGrid.className = 'editor-form-grid';
      abGrid.appendChild(
        createNumberField({
          label: 'Abdomen Offset',
          value: enemy.abdomen.offsetFactor,
          min: 0.2,
          max: 1.8,
          step: 0.02,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              if (d.enemies[eid]?.abdomen) {
                d.enemies[eid].abdomen.offsetFactor = val;
              }
            });
          },
        }),
      );
      abGrid.appendChild(
        createNumberField({
          label: 'Abdomen Size Ratio',
          value: enemy.abdomen.radiusFactor,
          min: 0.3,
          max: 1.4,
          step: 0.02,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              if (d.enemies[eid]?.abdomen) {
                d.enemies[eid].abdomen.radiusFactor = val;
              }
            });
          },
        }),
      );
      card.appendChild(abGrid);
    }

    // Optional Multi-Segment Chain Body (e.g. Caterpillar)
    const segmentsToggle = createCheckboxField({
      label: 'Segmented Chain Body (Caterpillar)',
      checked: Boolean(enemy.segments),
      onChange: (checked) => {
        configStore.updateDraft((d) => {
          if (!d.enemies[eid]) return;
          if (checked) {
            d.enemies[eid].segments = {
              count: 10,
              offset: 0.62,
              size: 0.46,
              eyeSize: 0.09,
            };
          } else {
            delete d.enemies[eid].segments;
          }
        });
        this.renderActiveTab();
      },
    });
    card.appendChild(segmentsToggle);

    if (enemy.segments) {
      const segGrid = document.createElement('div');
      segGrid.className = 'editor-form-grid';

      segGrid.appendChild(
        createNumberField({
          label: 'Segment Count',
          value: enemy.segments.count,
          min: 1,
          max: 40,
          step: 1,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              if (d.enemies[eid]?.segments) {
                d.enemies[eid].segments.count = Math.max(1, Math.round(val));
              }
            });
          },
        }),
      );

      segGrid.appendChild(
        createNumberField({
          label: 'Segment Offset',
          suffix: 'wu',
          value: enemy.segments.offset,
          min: 0.05,
          max: 5,
          step: 0.02,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              if (d.enemies[eid]?.segments) {
                d.enemies[eid].segments.offset = val;
              }
            });
          },
        }),
      );

      segGrid.appendChild(
        createNumberField({
          label: 'Segment Size',
          suffix: 'wu',
          value: enemy.segments.size,
          min: 0.05,
          max: 4,
          step: 0.02,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              if (d.enemies[eid]?.segments) {
                d.enemies[eid].segments.size = val;
              }
            });
          },
        }),
      );

      segGrid.appendChild(
        createNumberField({
          label: 'Eye Size',
          suffix: 'wu',
          value: enemy.segments.eyeSize,
          min: 0.01,
          max: 1,
          step: 0.01,
          onChange: (val) => {
            configStore.updateDraft((d) => {
              if (d.enemies[eid]?.segments) {
                d.enemies[eid].segments.eyeSize = val;
              }
            });
          },
        }),
      );

      card.appendChild(segGrid);
    }

    this.contentArea.append(selectorBar, card);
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
  // TAB 6: ENEMY DROPS (Multiple Independent Reward Tables)
  // =========================================================================
  private renderDropsTab(draft: GameConfigSnapshot): void {
    const enemyIds = Object.keys(draft.enemies);
    const topCard = document.createElement('div');
    topCard.className = 'editor-card';

    topCard.appendChild(
      createSelectField({
        label: 'Select Enemy Drop Pool',
        value: this.selectedDropsEnemyId,
        choices: enemyIds.map((id) => ({
          value: id,
          label: `${draft.enemies[id].name} (${draft.enemies[id].lootTables.length} tables)`,
        })),
        onChange: (val) => {
          this.selectedDropsEnemyId = val;
          this.renderActiveTab();
          this.updateLivePreview();
        },
      }),
    );

    const eid = this.selectedDropsEnemyId;
    const enemy = draft.enemies[eid];
    if (!enemy) {
      this.contentArea.appendChild(topCard);
      return;
    }

    const headerRow = document.createElement('div');
    headerRow.className = 'editor-drops-header';

    const title = createSectionTitle(`${enemy.name} Reward Tables`);
    const addTableBtn = document.createElement('button');
    addTableBtn.type = 'button';
    addTableBtn.className = 'editor-btn editor-btn-accent editor-btn-sm outlined-text';
    addTableBtn.textContent = '+ Add Table';
    addTableBtn.addEventListener('click', () => {
      configStore.updateDraft((d) => {
        const target = d.enemies[eid];
        if (!target) return;
        target.lootTables.push({
          chance: 0.25,
          rewards: [
            {
              petalId: Object.keys(d.petals)[0] ?? 'sunflower',
              rarity: d.rarities.defaultRarity,
              quantity: 1,
            },
          ],
        });
      });
      this.renderActiveTab();
    });
    headerRow.append(title, addTableBtn);

    const tablesList = document.createElement('div');
    tablesList.className = 'editor-loot-tables-list';

    if (enemy.lootTables.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'editor-empty-msg outlined-text';
      empty.textContent = 'No reward tables configured for this enemy.';
      tablesList.appendChild(empty);
    } else {
      enemy.lootTables.forEach((table, tableIndex) => {
        const tableCard = document.createElement('div');
        tableCard.className = 'editor-loot-table-card';

        // Table Header: Title + Independent Chance % + Add Reward + Delete Table
        const tableHeader = document.createElement('div');
        tableHeader.className = 'editor-loot-table-header';

        const tableTitle = document.createElement('span');
        tableTitle.className = 'editor-loot-table-title outlined-text';
        tableTitle.textContent = `Table #${tableIndex + 1}`;

        const chanceWrap = document.createElement('label');
        chanceWrap.className = 'editor-drop-mini-field';
        const chanceInput = document.createElement('input');
        chanceInput.type = 'number';
        chanceInput.className = 'editor-input editor-drop-num';
        chanceInput.min = '0';
        chanceInput.max = '100';
        chanceInput.step = '0.5';
        chanceInput.title = 'Independent table roll chance (%)';
        chanceInput.value = String(Math.round(table.chance * 100 * 100) / 100);
        chanceInput.addEventListener('change', () => {
          const pct = Math.max(0, Math.min(100, Number(chanceInput.value) || 0));
          configStore.updateDraft((d) => {
            if (d.enemies[eid]?.lootTables[tableIndex]) {
              d.enemies[eid].lootTables[tableIndex].chance = pct / 100;
            }
          });
        });
        const chanceLbl = document.createElement('span');
        chanceLbl.className = 'outlined-text';
        chanceLbl.textContent = '% chance';
        chanceWrap.append(chanceInput, chanceLbl);

        const addRewardBtn = document.createElement('button');
        addRewardBtn.type = 'button';
        addRewardBtn.className = 'editor-chip-btn outlined-text';
        addRewardBtn.textContent = '+ OR Reward';
        addRewardBtn.addEventListener('click', () => {
          configStore.updateDraft((d) => {
            const t = d.enemies[eid]?.lootTables[tableIndex];
            if (!t) return;
            const petalIds = Object.keys(d.petals);
            const nextPetal = petalIds[t.rewards.length % petalIds.length] ?? petalIds[0] ?? 'sunflower';
            t.rewards.push({
              petalId: nextPetal,
              rarity: d.rarities.defaultRarity,
              quantity: 1,
            });
          });
          this.renderActiveTab();
        });

        const delTableBtn = document.createElement('button');
        delTableBtn.type = 'button';
        delTableBtn.className = 'editor-icon-danger-btn';
        delTableBtn.title = 'Remove Reward Table';
        delTableBtn.textContent = '✕';
        delTableBtn.addEventListener('click', () => {
          configStore.updateDraft((d) => {
            d.enemies[eid]?.lootTables.splice(tableIndex, 1);
          });
          this.renderActiveTab();
        });

        tableHeader.append(tableTitle, chanceWrap, addRewardBtn, delTableBtn);
        tableCard.appendChild(tableHeader);

        // Two-column body: animated single-petal preview on the left, editable OR rewards on the right
        const tableBody = document.createElement('div');
        tableBody.className = 'editor-loot-table-body';

        const tablePreview = new RewardTablePreview({
          table,
          variant: 'compact',
        });
        this.tableDropPreviews.push(tablePreview);

        // Reward options inside this table (mutually exclusive OR choices when table succeeds)
        const rewardsList = document.createElement('div');
        rewardsList.className = 'editor-drops-list';

        if (table.rewards.length === 0) {
          const emptyOpt = document.createElement('p');
          emptyOpt.className = 'editor-empty-msg outlined-text';
          emptyOpt.textContent = 'Empty table (drops nothing). Click "+ OR Reward".';
          rewardsList.appendChild(emptyOpt);
        } else {
          table.rewards.forEach((reward, rewardIndex) => {
            if (rewardIndex > 0) {
              const orDivider = document.createElement('div');
              orDivider.className = 'editor-or-divider outlined-text';
              orDivider.textContent = 'OR';
              rewardsList.appendChild(orDivider);
            }

            const row = document.createElement('div');
            row.className = 'editor-drop-row';

            const petalSelect = document.createElement('select');
            petalSelect.className = 'editor-select editor-drop-select';
            for (const [pid, p] of Object.entries(draft.petals)) {
              const opt = document.createElement('option');
              opt.value = pid;
              opt.textContent = p.name;
              if (pid === reward.petalId) opt.selected = true;
              petalSelect.appendChild(opt);
            }
            petalSelect.addEventListener('change', () => {
              configStore.updateDraft((d) => {
                const opt = d.enemies[eid]?.lootTables[tableIndex]?.rewards[rewardIndex];
                if (opt) opt.petalId = petalSelect.value;
              });
            });

            const raritySelect = document.createElement('select');
            raritySelect.className = 'editor-select editor-drop-select';
            for (const rid of draft.rarities.progression) {
              const opt = document.createElement('option');
              opt.value = rid;
              opt.textContent = draft.rarities.items[rid]?.label ?? rid;
              if (rid === reward.rarity) opt.selected = true;
              raritySelect.appendChild(opt);
            }
            raritySelect.addEventListener('change', () => {
              configStore.updateDraft((d) => {
                const opt = d.enemies[eid]?.lootTables[tableIndex]?.rewards[rewardIndex];
                if (opt) opt.rarity = raritySelect.value;
              });
            });

            const qtyWrap = document.createElement('label');
            qtyWrap.className = 'editor-drop-mini-field';
            const qtyLbl = document.createElement('span');
            qtyLbl.className = 'outlined-text';
            qtyLbl.textContent = 'x';
            const qtyInput = document.createElement('input');
            qtyInput.type = 'number';
            qtyInput.className = 'editor-input editor-drop-qty';
            qtyInput.min = '1';
            qtyInput.max = '999';
            qtyInput.step = '1';
            qtyInput.title = 'Reward Quantity';
            qtyInput.value = String(Math.max(1, Math.floor(reward.quantity ?? 1)));
            qtyInput.addEventListener('change', () => {
              const qty = Math.max(1, Math.round(Number(qtyInput.value) || 1));
              configStore.updateDraft((d) => {
                const opt = d.enemies[eid]?.lootTables[tableIndex]?.rewards[rewardIndex];
                if (opt) opt.quantity = qty;
              });
            });
            qtyWrap.append(qtyLbl, qtyInput);

            const delRewardBtn = document.createElement('button');
            delRewardBtn.type = 'button';
            delRewardBtn.className = 'editor-icon-danger-btn';
            delRewardBtn.title = 'Remove Reward Option';
            delRewardBtn.textContent = '✕';
            delRewardBtn.addEventListener('click', () => {
              configStore.updateDraft((d) => {
                d.enemies[eid]?.lootTables[tableIndex]?.rewards.splice(rewardIndex, 1);
              });
              this.renderActiveTab();
            });

            row.append(petalSelect, raritySelect, qtyWrap, delRewardBtn);
            rewardsList.appendChild(row);
          });
        }

        tableBody.append(tablePreview.element, rewardsList);
        tableCard.appendChild(tableBody);
        tablesList.appendChild(tableCard);
      });
    }

    const listCard = document.createElement('div');
    listCard.className = 'editor-card';
    listCard.append(headerRow, tablesList);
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

  /** Keeps individual reward table previews synced immediately on draft edits without remounting. */
  private syncActiveDropPreviews(): void {
    if (this.activeTab !== 'drops') {
      return;
    }
    const enemy = configStore.getDraftSnapshot().enemies[this.selectedDropsEnemyId];
    if (!enemy) {
      return;
    }
    if (this.tableDropPreviews.length === enemy.lootTables.length) {
      for (let i = 0; i < enemy.lootTables.length; i++) {
        this.tableDropPreviews[i].update(enemy.lootTables[i]);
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

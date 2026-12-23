import { Application, Graphics } from 'pixi.js';
import { configStore } from '../data/configStore';
import {
  isCircleOverlappingBush,
  resolveCircleMapCollision,
} from '../data/map';
import { Player } from '../entities/Player';
import { MultiplayerManager } from '../net/MultiplayerManager';
import { Background } from '../rendering/Background';
import { DirectionArrow } from '../rendering/DirectionArrow';
import { GrassLayer, preloadGrassTextures } from '../rendering/GrassLayer';
import { MapOverlay } from '../rendering/MapOverlay';
import { MapTileTexture } from '../rendering/MapTileTexture';
import { preloadPetalSpriteTextures } from '../rendering/petalSprites';
import { CombatSystem } from '../systems/CombatSystem';
import { CraftingSystem } from '../systems/CraftingSystem';
import { EnemySystem } from '../systems/EnemySystem';
import { InputManager } from '../systems/InputManager';
import { InventoryManager } from '../systems/InventoryManager';
import { MovementSystem } from '../systems/MovementSystem';
import { MusicSystem } from '../systems/MusicSystem';
import { PetalSystem } from '../systems/PetalSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { SettingsManager } from '../systems/SettingsManager';
import { applyUiTheme } from '../ui/applyUiTheme';
import { CraftUI } from '../ui/CraftUI';
import { DeathScreenUI } from '../ui/DeathScreenUI';
import { DragDropController } from '../ui/DragDropController';
import { InventoryUI } from '../ui/InventoryUI';
import { MapUI } from '../ui/MapUI';
import { MultiplayerUI } from '../ui/MultiplayerUI';
import { MusicUI } from '../ui/MusicUI';
import { PetalBarUI } from '../ui/PetalBarUI';
import { PetalTooltipUI } from '../ui/PetalTooltipUI';
import { SettingsUI } from '../ui/SettingsUI';
import { clamp } from '../utils/math';
import { GAME_CONFIG } from './config';
import { GameLoop } from './GameLoop';

export interface GameEditorContext {
  readonly hudLayer: HTMLElement;
  readonly inventoryManager: InventoryManager;
  readonly enemySystem: EnemySystem;
  readonly player: Player;
  readonly closeStandardMenus: () => void;
  readonly refreshFromConfig: () => void;
}

export interface GameOptions {
  /** Optional override for the localStorage save key (used by Creative Mode to isolate saves). */
  readonly saveStorageKey?: string;
}

const DEATH_TRANSITION_DURATION = 0.45;
const DEATH_BACKDROP_ALPHA = 0.45;

export class Game {
  private readonly container: HTMLElement;
  private readonly app: Application;
  private readonly options: GameOptions;

  private mapTileTexture: MapTileTexture | null = null;
  private background: Background | null = null;
  private grassLayer: GrassLayer | null = null;
  private mapOverlay: MapOverlay | null = null;
  private directionArrow: DirectionArrow | null = null;
  private player: Player | null = null;
  private inputManager: InputManager | null = null;
  private movementSystem: MovementSystem | null = null;
  private saveSystem: SaveSystem | null = null;
  private settingsManager: SettingsManager | null = null;
  private musicSystem: MusicSystem | null = null;
  private inventoryManager: InventoryManager | null = null;
  private craftingSystem: CraftingSystem | null = null;
  private petalSystem: PetalSystem | null = null;
  private enemySystem: EnemySystem | null = null;
  private combatSystem: CombatSystem | null = null;
  private multiplayerManager: MultiplayerManager | null = null;
  private hudLayer: HTMLDivElement | null = null;
  private inventoryUI: InventoryUI | null = null;
  private craftUI: CraftUI | null = null;
  private settingsUI: SettingsUI | null = null;
  private musicUI: MusicUI | null = null;
  private multiplayerUI: MultiplayerUI | null = null;
  private mapUI: MapUI | null = null;
  private petalBarUI: PetalBarUI | null = null;
  private petalTooltipUI: PetalTooltipUI | null = null;
  private dragDropController: DragDropController | null = null;
  private deathScreenUI: DeathScreenUI | null = null;
  private deathBackdrop: Graphics | null = null;
  private deathPhase: 'alive' | 'dying' | 'dead' = 'alive';
  private deathTransitionElapsed = 0;
  private soloRespawnRemaining = 0;
  private gameLoop: GameLoop | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private unsubscribeConfig: (() => void) | null = null;

  private viewportWidth = 0;
  private viewportHeight = 0;
  private viewportResolution = 1;
  private pixelsPerWorldUnit: number =
    GAME_CONFIG.viewport.basePixelsPerWorldUnit;

  constructor(container: HTMLElement, options: GameOptions = {}) {
    this.container = container;
    this.options = options;
    this.app = new Application();
  }

  public async init(): Promise<void> {
    applyUiTheme();
    await Promise.all([
      preloadGrassTextures(),
      preloadPetalSpriteTextures(),
    ]);

    await this.app.init({
      preference: 'webgl',
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      resizeTo: this.container,
      backgroundColor: GAME_CONFIG.background.baseColorNumber,
    });

    this.container.appendChild(this.app.canvas);

    this.viewportWidth = this.app.screen.width;
    this.viewportHeight = this.app.screen.height;
    this.viewportResolution = window.devicePixelRatio || 1;
    this.pixelsPerWorldUnit = this.computePixelsPerWorldUnit(
      this.viewportWidth,
      this.viewportHeight,
    );

    const centerX = this.viewportWidth * 0.5;
    const centerY = this.viewportHeight * 0.5;

    this.mapTileTexture = new MapTileTexture();
    this.background = new Background(
      this.viewportWidth,
      this.viewportHeight,
      this.pixelsPerWorldUnit,
      this.mapTileTexture,
    );
    this.grassLayer = new GrassLayer();
    this.mapOverlay = new MapOverlay(
      this.viewportWidth,
      this.viewportHeight,
      this.pixelsPerWorldUnit,
      this.mapTileTexture,
    );
    this.directionArrow = new DirectionArrow();
    this.player = new Player(0, 0);
    resolveCircleMapCollision(this.player.position, this.player.radius);
    this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);

    this.inputManager = new InputManager(this.app.canvas, {
      x: centerX,
      y: centerY,
    });
    this.movementSystem = new MovementSystem();
    this.saveSystem = new SaveSystem(this.options.saveStorageKey);
    this.inventoryManager = new InventoryManager(this.saveSystem);
    this.craftingSystem = new CraftingSystem(this.inventoryManager);
    this.settingsManager = new SettingsManager(this.saveSystem);
    this.musicSystem = new MusicSystem();
    this.petalSystem = new PetalSystem(this.inventoryManager);
    this.enemySystem = new EnemySystem(this.inventoryManager);
    this.combatSystem = new CombatSystem();
    this.multiplayerManager = new MultiplayerManager({
      localPlayer: this.player,
      localPetalSystem: this.petalSystem,
      inventoryManager: this.inventoryManager,
      movementSystem: this.movementSystem,
      enemySystem: this.enemySystem,
      combatSystem: this.combatSystem,
      onForceRespawnReset: () => this.resetDeathStateToAlive(),
      onToast: (toast) => this.multiplayerUI?.showToast(toast),
    });

    this.deathBackdrop = new Graphics();
    this.deathBackdrop
      .rect(0, 0, this.viewportWidth, this.viewportHeight)
      .fill({ color: 0x000000, alpha: DEATH_BACKDROP_ALPHA });
    this.deathBackdrop.visible = false;

    // Scene depth order: background -> grass -> loot -> enemies -> deathBackdrop -> remote petals -> remote players -> arrow -> petals -> player -> bush canopy overlay
    this.app.stage.addChild(this.background.view);
    this.app.stage.addChild(this.grassLayer.view);
    this.app.stage.addChild(this.enemySystem.lootLayer);
    this.app.stage.addChild(this.enemySystem.enemyLayer);
    this.app.stage.addChild(this.deathBackdrop);
    this.app.stage.addChild(this.multiplayerManager.remotePetalsLayer);
    this.app.stage.addChild(this.multiplayerManager.remotePlayersLayer);
    this.app.stage.addChild(this.directionArrow.view);
    this.app.stage.addChild(this.petalSystem.view);
    this.app.stage.addChild(this.player.view);
    this.app.stage.addChild(this.mapOverlay.view);

    // Mount HUD & Inventory UI layer
    this.hudLayer = document.createElement('div');
    this.hudLayer.className = 'hud-layer';
    this.container.appendChild(this.hudLayer);

    this.deathScreenUI = new DeathScreenUI(this.hudLayer, {
      onRespawn: () => this.handleRespawn(),
    });

    this.petalTooltipUI = new PetalTooltipUI(this.hudLayer);

    this.inventoryUI = new InventoryUI(this.hudLayer, this.inventoryManager, {
      onOpen: () => {
        this.settingsUI?.close();
        this.craftUI?.close();
        this.musicUI?.close();
        this.multiplayerUI?.close();
      },
      onCardHover: ({ petalId, rarity, clientX, clientY }) => {
        this.petalTooltipUI?.show(petalId, rarity, clientX, clientY);
      },
      onCardHoverMove: (clientX, clientY) => {
        this.petalTooltipUI?.move(clientX, clientY);
      },
      onCardHoverEnd: () => {
        this.petalTooltipUI?.hide();
      },
      onCardPointerDown: ({ instanceId, petalId, rarity, event }) => {
        this.dragDropController?.startFromInventory(
          instanceId,
          petalId,
          rarity,
          event,
        );
      },
    });

    this.craftUI = new CraftUI(this.hudLayer, this.craftingSystem, {
      onOpen: () => {
        this.inventoryUI?.close();
        this.settingsUI?.close();
        this.musicUI?.close();
        this.multiplayerUI?.close();
      },
      onCardHover: ({ petalId, rarity, clientX, clientY }) => {
        this.petalTooltipUI?.show(petalId, rarity, clientX, clientY);
      },
      onCardHoverMove: (clientX, clientY) => {
        this.petalTooltipUI?.move(clientX, clientY);
      },
      onCardHoverEnd: () => {
        this.petalTooltipUI?.hide();
      },
      onCollectionPointerDown: ({ petalId, rarity, event }) => {
        this.dragDropController?.startFromCraftCollection(
          petalId,
          rarity,
          event,
        );
      },
      onCraftSlotPointerDown: ({ slotIndex, petalId, rarity, event }) => {
        this.dragDropController?.startFromCraftSlot(
          slotIndex,
          petalId,
          rarity,
          event,
        );
      },
    });

    this.settingsUI = new SettingsUI(this.hudLayer, this.settingsManager, {
      onOpen: () => {
        this.inventoryUI?.close();
        this.craftUI?.close();
        this.musicUI?.close();
        this.multiplayerUI?.close();
      },
      onSave: () => this.saveGameData(),
      onResetData: () => this.resetGameData(),
    });

    this.musicUI = new MusicUI(this.hudLayer, this.musicSystem, {
      onOpen: () => {
        this.inventoryUI?.close();
        this.craftUI?.close();
        this.settingsUI?.close();
        this.multiplayerUI?.close();
      },
    });

    this.multiplayerUI = new MultiplayerUI(
      this.hudLayer,
      this.multiplayerManager,
      {
        onOpen: () => {
          this.inventoryUI?.close();
          this.craftUI?.close();
          this.settingsUI?.close();
          this.musicUI?.close();
        },
      },
    );

    this.mapUI = new MapUI(this.hudLayer);

    this.petalBarUI = new PetalBarUI(this.hudLayer, this.inventoryManager, {
      onSlotHover: ({ petalId, rarity, clientX, clientY }) => {
        this.petalTooltipUI?.show(petalId, rarity, clientX, clientY);
      },
      onSlotHoverMove: (clientX, clientY) => {
        this.petalTooltipUI?.move(clientX, clientY);
      },
      onSlotHoverEnd: () => {
        this.petalTooltipUI?.hide();
      },
      onSlotPointerDown: ({ slotIndex, petalId, rarity, event }) => {
        this.dragDropController?.startFromPetalSlot(
          slotIndex,
          petalId,
          rarity,
          event,
        );
      },
    });

    this.dragDropController = new DragDropController(
      this.hudLayer,
      this.inventoryManager,
      this.inventoryUI,
      this.petalBarUI,
      this.craftUI,
    );

    this.gameLoop = new GameLoop(this.app.ticker, this.update);
    this.gameLoop.start();

    this.unsubscribeConfig = configStore.subscribe(() => {
      this.refreshFromConfig();
    });

    window.addEventListener('resize', this.handleResize);
    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.container);
  }

  /**
   * Returns a clean host context for Creative Mode tools without coupling editor code into Game.
   */
  public getEditorContext(): GameEditorContext {
    if (
      !this.hudLayer ||
      !this.inventoryManager ||
      !this.enemySystem ||
      !this.player
    ) {
      throw new Error('Game must be initialized before accessing editor context.');
    }

    return {
      hudLayer: this.hudLayer,
      inventoryManager: this.inventoryManager,
      enemySystem: this.enemySystem,
      player: this.player,
      closeStandardMenus: () => {
        this.inventoryUI?.close();
        this.craftUI?.close();
        this.settingsUI?.close();
        this.musicUI?.close();
        this.multiplayerUI?.close();
      },
      refreshFromConfig: () => this.refreshFromConfig(),
    };
  }

  /** Refreshes all live entities and UI views after configStore updates. */
  public refreshFromConfig(): void {
    this.mapTileTexture?.syncIfNeeded();
    if (this.player) {
      resolveCircleMapCollision(this.player.position, this.player.radius);
    }
    this.inventoryManager?.sanitizeAgainstLiveDefinitions();
    this.petalSystem?.refreshVisuals();
    this.enemySystem?.refreshVisuals();
    this.multiplayerManager?.refreshVisuals();
    this.petalBarUI?.refresh();
    this.inventoryUI?.refresh();
    this.craftUI?.refresh();
    this.mapUI?.refresh();
    this.petalTooltipUI?.invalidateCache();
  }

  public destroy(): void {
    this.unsubscribeConfig?.();
    this.unsubscribeConfig = null;
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.gameLoop?.destroy();
    this.dragDropController?.destroy();
    this.deathScreenUI?.destroy();
    this.deathBackdrop?.destroy();
    this.petalTooltipUI?.destroy();
    this.petalBarUI?.destroy();
    this.mapUI?.destroy();
    this.multiplayerUI?.destroy();
    this.musicUI?.destroy();
    this.settingsUI?.destroy();
    this.craftUI?.destroy();
    this.inventoryUI?.destroy();
    this.multiplayerManager?.destroy();
    this.musicSystem?.destroy();
    this.craftingSystem?.destroy();
    this.hudLayer?.remove();
    this.hudLayer = null;
    this.inputManager?.destroy();
    this.enemySystem?.destroy();
    this.petalSystem?.destroy();
    this.player?.destroy();
    this.directionArrow?.destroy();
    this.mapOverlay?.destroy();
    this.grassLayer?.destroy();
    this.background?.destroy();
    this.mapTileTexture?.destroy();
    this.app.destroy(true, { children: true });
  }

  private computePixelsPerWorldUnit(width: number, height: number): number {
    const {
      referenceWidth,
      referenceHeight,
      basePixelsPerWorldUnit,
      minScale,
      maxScale,
    } = GAME_CONFIG.viewport;
    const viewportScale = clamp(
      Math.min(width / referenceWidth, height / referenceHeight),
      minScale,
      maxScale,
    );
    return basePixelsPerWorldUnit * viewportScale;
  }

  private syncViewportIfNeeded(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const resolution = window.devicePixelRatio || 1;

    if (
      width === this.viewportWidth &&
      height === this.viewportHeight &&
      resolution === this.viewportResolution
    ) {
      return;
    }

    this.app.renderer.resize(width, height, resolution);

    this.viewportWidth = this.app.screen.width;
    this.viewportHeight = this.app.screen.height;
    this.viewportResolution = resolution;
    this.pixelsPerWorldUnit = this.computePixelsPerWorldUnit(
      this.viewportWidth,
      this.viewportHeight,
    );

    const centerX = this.viewportWidth * 0.5;
    const centerY = this.viewportHeight * 0.5;

    this.background?.resize(
      this.viewportWidth,
      this.viewportHeight,
      this.pixelsPerWorldUnit,
    );
    this.mapOverlay?.resize(
      this.viewportWidth,
      this.viewportHeight,
      this.pixelsPerWorldUnit,
    );
    if (this.deathBackdrop) {
      this.deathBackdrop
        .clear()
        .rect(0, 0, this.viewportWidth, this.viewportHeight)
        .fill({ color: 0x000000, alpha: DEATH_BACKDROP_ALPHA });
    }

    if (this.player && this.inputManager) {
      if (!this.inputManager.hasPointerMoved()) {
        this.inputManager.setPointerPosition(centerX, centerY);
      }
      this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);
      this.directionArrow?.syncVisuals(
        centerX,
        centerY,
        this.pixelsPerWorldUnit,
        this.player.getLookOffset(),
        this.player.getSpeed(),
      );
    }
  }

  private readonly update = (deltaTime: number): void => {
    if (
      !this.player ||
      !this.directionArrow ||
      !this.inputManager ||
      !this.movementSystem ||
      !this.background ||
      !this.mapOverlay ||
      !this.petalSystem ||
      !this.enemySystem ||
      !this.combatSystem ||
      !this.petalBarUI
    ) {
      return;
    }

    this.syncViewportIfNeeded();
    this.mapTileTexture?.syncIfNeeded();

    const centerX = this.viewportWidth * 0.5;
    const centerY = this.viewportHeight * 0.5;
    const mpMode = this.multiplayerManager?.getMode() ?? 'solo';

    // Defeated state: keep defeated player (cross eyes) and dropped petals centered over dimmed world
    if (this.deathPhase === 'dead') {
      if (mpMode === 'host' && this.multiplayerManager) {
        this.multiplayerManager.updateHostFrame(
          deltaTime,
          this.viewportWidth,
          this.viewportHeight,
          this.pixelsPerWorldUnit,
        );
      } else if (mpMode === 'client' && this.multiplayerManager) {
        this.multiplayerManager.updateClientFrame(
          {
            cursorOffsetX: 0,
            cursorOffsetY: 0,
            keyboardDirX: 0,
            keyboardDirY: 0,
            keyboardMovement: false,
            speedMultiplier: 0,
            menuOpen: true,
            viewportHalfW: centerX / this.pixelsPerWorldUnit,
            viewportHalfH: centerY / this.pixelsPerWorldUnit,
          },
          deltaTime,
          this.viewportWidth,
          this.viewportHeight,
          this.pixelsPerWorldUnit,
        );
      } else {
        this.soloRespawnRemaining = Math.max(
          0,
          this.soloRespawnRemaining - Math.max(deltaTime, 0),
        );
        if (this.soloRespawnRemaining <= 0) {
          this.handleRespawn();
          return;
        }
      }

      // If Host auto-respawn or party revive brought us back to life during this frame, stop here
      if (this.deathPhase !== 'dead') {
        return;
      }

      this.syncDeathScreenStatus(mpMode);
      this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);
      this.petalSystem.syncDefeatedPose(centerX, centerY, this.pixelsPerWorldUnit);
      return;
    }

    // Brief death transition: smoothly dim background into the downed state
    if (this.deathPhase === 'dying') {
      this.deathTransitionElapsed += Math.max(deltaTime, 0);
      const t = Math.min(1, this.deathTransitionElapsed / DEATH_TRANSITION_DURATION);
      this.deathScreenUI?.setTransitionProgress(t);

      this.player.updateEffects(deltaTime);
      resolveCircleMapCollision(this.player.position, this.player.radius);

      if (mpMode === 'host' && this.multiplayerManager) {
        this.multiplayerManager.updateHostFrame(
          deltaTime,
          this.viewportWidth,
          this.viewportHeight,
          this.pixelsPerWorldUnit,
        );
      } else if (mpMode === 'client' && this.multiplayerManager) {
        this.multiplayerManager.updateClientFrame(
          {
            cursorOffsetX: 0,
            cursorOffsetY: 0,
            keyboardDirX: 0,
            keyboardDirY: 0,
            keyboardMovement: false,
            speedMultiplier: 0,
            menuOpen: true,
            viewportHalfW: centerX / this.pixelsPerWorldUnit,
            viewportHalfH: centerY / this.pixelsPerWorldUnit,
          },
          deltaTime,
          this.viewportWidth,
          this.viewportHeight,
          this.pixelsPerWorldUnit,
        );
      } else {
        this.soloRespawnRemaining = Math.max(
          0,
          this.soloRespawnRemaining - Math.max(deltaTime, 0),
        );
      }

      if (this.deathPhase !== 'dying') {
        return;
      }

      this.syncDeathScreenStatus(mpMode);
      this.background.setCameraOffset(this.player.position.x, this.player.position.y);
      this.grassLayer?.update(
        this.player.position.x,
        this.player.position.y,
        this.viewportWidth,
        this.viewportHeight,
        this.pixelsPerWorldUnit,
      );
      this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);

      if (t >= 1) {
        this.deathPhase = 'dead';
        if (this.deathBackdrop) {
          this.deathBackdrop.visible = true;
        }
        this.mapOverlay.view.visible = false;
        this.directionArrow.view.visible = false;
        this.player.setDefeatedVisual(true);
        this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);
        this.petalSystem.syncDefeatedPose(centerX, centerY, this.pixelsPerWorldUnit);
        this.deathScreenUI?.showDefeatedScreen();
      }
      return;
    }

    const pointer = this.inputManager.getPointerPosition();

    // Convert cursor screen offset into world units (1 world unit = 1 player diameter)
    const cursorWorldOffset = {
      x: (pointer.x - centerX) / this.pixelsPerWorldUnit,
      y: (pointer.y - centerY) / this.pixelsPerWorldUnit,
    };

    const keyboardMovement =
      this.settingsManager?.isKeyboardMovementEnabled() ?? false;
    const speedMultiplier = this.settingsManager?.getSpeedMultiplier() ?? 1;
    const effectiveMaxSpeed = GAME_CONFIG.movement.maxSpeed * speedMultiplier;
    const keyboardDirection = this.inputManager.getKeyboardMovementVector();

    // Stop player movement and hide the direction arrow while any menu is open
    const menuOpen = this.isMenuOpen();
    if (menuOpen) {
      this.player.setVelocity(0, 0);
      this.player.setLookOffset(0, 0);
      this.inputManager.clearKeys();
    } else {
      this.movementSystem.update(this.player, cursorWorldOffset, deltaTime, {
        keyboardMovement,
        keyboardDirection,
        speedMultiplier,
      });
    }

    // Apply player knockback & hit flash effects and enforce map collision
    this.player.updateEffects(deltaTime);
    resolveCircleMapCollision(this.player.position, this.player.radius);

    if (mpMode === 'host' && this.multiplayerManager) {
      // Host-authoritative multiplayer simulation (all players, enemies, combat, loot, snapshots)
      this.multiplayerManager.updateHostFrame(
        deltaTime,
        this.viewportWidth,
        this.viewportHeight,
        this.pixelsPerWorldUnit,
      );
    } else if (mpMode === 'client' && this.multiplayerManager) {
      // Client mode: send input to host and render host-authoritative world state
      this.multiplayerManager.updateClientFrame(
        {
          cursorOffsetX: cursorWorldOffset.x,
          cursorOffsetY: cursorWorldOffset.y,
          keyboardDirX: menuOpen ? 0 : keyboardDirection.x,
          keyboardDirY: menuOpen ? 0 : keyboardDirection.y,
          keyboardMovement,
          speedMultiplier,
          menuOpen,
          viewportHalfW: centerX / this.pixelsPerWorldUnit,
          viewportHalfH: centerY / this.pixelsPerWorldUnit,
        },
        deltaTime,
        this.viewportWidth,
        this.viewportHeight,
        this.pixelsPerWorldUnit,
      );
    } else {
      // Solo offline simulation
      this.enemySystem.updateSimulation(
        this.player,
        deltaTime,
        this.viewportWidth,
        this.viewportHeight,
        this.pixelsPerWorldUnit,
      );
    }

    if (!this.player.isAlive()) {
      this.beginDeathTransition();
    }

    // Keep player centered on screen while moving the world underneath
    this.background.setCameraOffset(this.player.position.x, this.player.position.y);
    this.grassLayer?.update(
      this.player.position.x,
      this.player.position.y,
      this.viewportWidth,
      this.viewportHeight,
      this.pixelsPerWorldUnit,
    );
    const playerInBush = isCircleOverlappingBush(
      this.player.position.x,
      this.player.position.y,
      this.player.radius,
    );
    this.mapOverlay.update(
      this.player.position.x,
      this.player.position.y,
      this.player.position.x,
      this.player.position.y,
      playerInBush,
      deltaTime,
    );
    this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);
    this.directionArrow.syncVisuals(
      centerX,
      centerY,
      this.pixelsPerWorldUnit,
      menuOpen || keyboardMovement || !this.player.isAlive()
        ? { x: 0, y: 0 }
        : cursorWorldOffset,
      this.player.getSpeed(),
      effectiveMaxSpeed,
    );

    // Solo mode petals, combat, and visuals/loot (Host & Client already ran above)
    if (mpMode === 'solo' || mpMode === 'connecting') {
      this.petalSystem.update(
        this.player,
        this.enemySystem.getEnemies(),
        deltaTime,
        centerX,
        centerY,
        this.pixelsPerWorldUnit,
      );
      if (this.player.isAlive()) {
        this.combatSystem.update(this.petalSystem, this.enemySystem, 'local');
      }
      this.enemySystem.syncVisualsAndLoot(
        this.player,
        deltaTime,
        this.viewportWidth,
        this.viewportHeight,
        this.pixelsPerWorldUnit,
      );
    }

    this.petalBarUI.updateCooldowns(this.petalSystem.getSlotCooldownStates());
    this.mapUI?.update(
      this.player.position.x,
      this.player.position.y,
      this.multiplayerManager?.getRemoteMapMarkers() ?? [],
    );
  };

  private syncDeathScreenStatus(mpMode: string): void {
    if (!this.deathScreenUI) {
      return;
    }
    if (
      (mpMode === 'host' || mpMode === 'client') &&
      this.multiplayerManager
    ) {
      const status = this.multiplayerManager.getLocalDownedStatus();
      if (status) {
        this.deathScreenUI.updateStatus(status);
        return;
      }
    }
    this.deathScreenUI.updateStatus({
      respawnRemaining: this.soloRespawnRemaining,
      reviveProgress: 0,
      isBeingRevived: false,
      reviverName: null,
    });
  }

  private beginDeathTransition(): void {
    if (this.deathPhase !== 'alive') {
      return;
    }
    this.deathPhase = 'dying';
    this.deathTransitionElapsed = 0;
    this.soloRespawnRemaining = GAME_CONFIG.player.respawnCooldown;
    this.inventoryUI?.close();
    this.craftUI?.close();
    this.settingsUI?.close();
    this.musicUI?.close();
    this.multiplayerUI?.close();
    this.petalTooltipUI?.hide();
    this.inputManager?.clearKeys();
    this.deathScreenUI?.setTransitionProgress(0);
    this.syncDeathScreenStatus(this.multiplayerManager?.getMode() ?? 'solo');
  }

  private resetDeathStateToAlive(): void {
    this.deathPhase = 'alive';
    this.deathTransitionElapsed = 0;
    this.soloRespawnRemaining = 0;
    this.deathScreenUI?.hide();
    if (this.deathBackdrop) {
      this.deathBackdrop.visible = false;
    }
    if (this.mapOverlay) {
      this.mapOverlay.view.visible = true;
    }
    if (this.directionArrow) {
      this.directionArrow.view.visible = true;
    }
    this.player?.setDefeatedVisual(false);
    this.player?.setDownedReviveVisual(false, 0, 0, false);
  }

  private handleRespawn(): void {
    if (!this.player) {
      return;
    }
    this.resetDeathStateToAlive();
    this.player.respawn(0, 0);
    resolveCircleMapCollision(this.player.position, this.player.radius);
    this.petalSystem?.resetTransientStates();
    this.enemySystem?.clearContactCooldowns();
    this.multiplayerManager?.notifyLocalRespawn();
  }

  private isMenuOpen(): boolean {
    return (
      (this.inventoryUI?.isInventoryOpen() ?? false) ||
      (this.craftUI?.isCraftOpen() ?? false) ||
      (this.settingsUI?.isSettingsOpen() ?? false) ||
      (this.musicUI?.isMusicOpen() ?? false) ||
      (this.multiplayerUI?.isMultiplayerOpen() ?? false)
    );
  }

  private saveGameData(): boolean {
    const savedInventory = this.inventoryManager?.saveNow() ?? false;
    const savedSettings = this.settingsManager?.saveNow() ?? false;
    const savedMusic = this.musicSystem?.saveNow() ?? false;
    return savedInventory || savedSettings || savedMusic;
  }

  private resetGameData(): void {
    this.saveSystem?.clear();
    this.craftingSystem?.clearAllSlots();
    this.inventoryManager?.resetToDefaults();
    this.settingsManager?.resetToDefaults();
    this.player?.setPosition(0, 0);
    this.player?.setVelocity(0, 0);
    this.player?.setLookOffset(0, 0);
  }

  private readonly handleResize = (): void => {
    this.syncViewportIfNeeded();
  };
}

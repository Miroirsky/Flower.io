import { Application } from 'pixi.js';
import { Player } from '../entities/Player';
import { Background } from '../rendering/Background';
import { DirectionArrow } from '../rendering/DirectionArrow';
import { InputManager } from '../systems/InputManager';
import { MovementSystem } from '../systems/MovementSystem';
import { clamp } from '../utils/math';
import { GAME_CONFIG } from './config';
import { GameLoop } from './GameLoop';

export class Game {
  private readonly container: HTMLElement;
  private readonly app: Application;

  private background: Background | null = null;
  private directionArrow: DirectionArrow | null = null;
  private player: Player | null = null;
  private inputManager: InputManager | null = null;
  private movementSystem: MovementSystem | null = null;
  private gameLoop: GameLoop | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private viewportWidth = 0;
  private viewportHeight = 0;
  private viewportResolution = 1;
  private pixelsPerWorldUnit: number =
    GAME_CONFIG.viewport.basePixelsPerWorldUnit;

  constructor(container: HTMLElement) {
    this.container = container;
    this.app = new Application();
  }

  public async init(): Promise<void> {
    await this.app.init({
      preference: 'webgl',
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      resizeTo: this.container,
      backgroundColor: 0x1ea761,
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

    this.background = new Background(
      this.viewportWidth,
      this.viewportHeight,
      this.pixelsPerWorldUnit,
    );
    this.directionArrow = new DirectionArrow();
    this.player = new Player(0, 0);
    this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);

    this.inputManager = new InputManager(this.app.canvas, {
      x: centerX,
      y: centerY,
    });
    this.movementSystem = new MovementSystem();

    this.app.stage.addChild(this.background.view);
    this.app.stage.addChild(this.directionArrow.view);
    this.app.stage.addChild(this.player.view);

    this.gameLoop = new GameLoop(this.app.ticker, this.update);
    this.gameLoop.start();

    window.addEventListener('resize', this.handleResize);
    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.container);
  }

  public destroy(): void {
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.gameLoop?.destroy();
    this.inputManager?.destroy();
    this.player?.destroy();
    this.directionArrow?.destroy();
    this.background?.destroy();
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
      !this.background
    ) {
      return;
    }

    this.syncViewportIfNeeded();

    const centerX = this.viewportWidth * 0.5;
    const centerY = this.viewportHeight * 0.5;
    const pointer = this.inputManager.getPointerPosition();

    // Convert cursor screen offset into world units (1 world unit = 1 player diameter)
    const cursorWorldOffset = {
      x: (pointer.x - centerX) / this.pixelsPerWorldUnit,
      y: (pointer.y - centerY) / this.pixelsPerWorldUnit,
    };

    this.movementSystem.update(this.player, cursorWorldOffset, deltaTime);

    // Keep player centered on screen while moving the world underneath
    this.background.setCameraOffset(this.player.position.x, this.player.position.y);
    this.player.syncVisuals(centerX, centerY, this.pixelsPerWorldUnit);
    this.directionArrow.syncVisuals(
      centerX,
      centerY,
      this.pixelsPerWorldUnit,
      cursorWorldOffset,
      this.player.getSpeed(),
    );
  };

  private readonly handleResize = (): void => {
    this.syncViewportIfNeeded();
  };
}

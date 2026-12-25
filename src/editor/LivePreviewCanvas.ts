import { Application, Container, Graphics } from 'pixi.js';
import { ENEMY_DEFINITIONS, type EnemyTypeId } from '../data/enemies';
import { ENEMY_SPAWN_WEIGHTS } from '../data/map';
import { PETAL_DEFINITIONS, type PetalTypeId } from '../data/petals';
import { DEFAULT_PETAL_RARITY, RARITY_META, type Rarity } from '../data/rarities';
import { Enemy } from '../entities/Enemy';
import { LootDrop } from '../entities/LootDrop';
import { Petal } from '../entities/Petal';
import { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import { preloadPetalSpriteTextures } from '../rendering/petalSprites';

export type PreviewSceneSpec =
  | { kind: 'enemy'; enemyId: EnemyTypeId }
  | { kind: 'petal'; petalId: PetalTypeId; rarity: Rarity }
  | { kind: 'rarity'; rarity: Rarity; petalId: PetalTypeId }
  | { kind: 'drops'; enemyId: EnemyTypeId }
  | { kind: 'spawning' }
  | { kind: 'admin'; petalId: PetalTypeId; rarity: Rarity };

interface SceneDisposable {
  destroy(): void;
}

/**
 * Renders real in-game PixiJS entities (Enemy, Petal, Player, LootDrop) inside
 * a compact animated preview canvas for the Creative Mode Values Editor.
 */
export class LivePreviewCanvas {
  public readonly element: HTMLDivElement;

  private readonly app: Application;
  private readonly sceneRoot: Container;
  private readonly width: number;
  private readonly height: number;

  private initialized = false;
  private destroyed = false;
  private currentScene: PreviewSceneSpec | null = null;
  private elapsed = 0;

  private disposables: SceneDisposable[] = [];
  private activeEnemy: Enemy | null = null;
  private activePlayer: Player | null = null;
  private activePetal: Petal | null = null;
  private activeDrops: LootDrop[] = [];
  private spawnPreviewEnemies: { enemy: Enemy; screenX: number; screenY: number }[] = [];
  private activePpu = 52;

  constructor(width = 250, height = 172) {
    this.width = width;
    this.height = height;
    this.element = document.createElement('div');
    this.element.className = 'editor-preview-stage';
    this.element.style.width = `${width}px`;
    this.element.style.height = `${height}px`;

    this.app = new Application();
    this.sceneRoot = new Container();

    void this.boot();
  }

  public setScene(scene: PreviewSceneSpec): void {
    this.currentScene = scene;
    if (this.initialized && !this.destroyed) {
      this.rebuildScene();
    }
  }

  public refresh(): void {
    if (this.initialized && !this.destroyed && this.currentScene) {
      this.rebuildScene();
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearSceneObjects();
    if (this.initialized) {
      this.app.ticker.remove(this.handleTick);
      this.app.destroy(true, { children: true });
    }
    this.element.remove();
  }

  private async boot(): Promise<void> {
    try {
      await preloadPetalSpriteTextures();
      await this.app.init({
        width: this.width,
        height: this.height,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        backgroundColor: GAME_CONFIG.background.baseColorNumber,
      });
    } catch {
      return;
    }

    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      return;
    }

    this.element.replaceChildren(this.app.canvas);
    this.app.stage.addChild(this.drawBackgroundGrid());
    this.app.stage.addChild(this.sceneRoot);
    this.initialized = true;

    if (this.currentScene) {
      this.rebuildScene();
    }
    this.app.ticker.add(this.handleTick);
  }

  private drawBackgroundGrid(): Graphics {
    const g = new Graphics();
    const step = 28;
    g.setStrokeStyle({ width: 1, color: 0x158b4e, alpha: 0.45 });
    for (let x = 0; x <= this.width; x += step) {
      g.moveTo(x, 0).lineTo(x, this.height);
    }
    for (let y = 0; y <= this.height; y += step) {
      g.moveTo(0, y).lineTo(this.width, y);
    }
    g.stroke();
    return g;
  }

  private clearSceneObjects(): void {
    for (const item of this.disposables) {
      item.destroy();
    }
    this.disposables = [];
    this.activeEnemy = null;
    this.activePlayer = null;
    this.activePetal = null;
    this.activeDrops = [];
    this.spawnPreviewEnemies = [];
    this.sceneRoot.removeChildren();
  }

  private rebuildScene(): void {
    this.clearSceneObjects();
    const scene = this.currentScene;
    if (!scene) {
      return;
    }

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    if (scene.kind === 'enemy') {
      const def = ENEMY_DEFINITIONS[scene.enemyId];
      if (!def) return;

      const enemy = new Enemy(1, scene.enemyId, 0, 0);
      enemy.setFacingAngle(-0.25, true);
      this.activeEnemy = enemy;
      this.disposables.push(enemy);
      this.sceneRoot.addChild(enemy.view);

      const spanWorld = Math.max(def.boundingRadius, def.radius) * 2 + 1.9;
      this.activePpu = Math.max(14, Math.min(62, (Math.min(this.width, this.height) * 0.82) / spanWorld));
      enemy.syncVisuals(0, 0.28, cx, cy, this.activePpu);
      return;
    }

    if (scene.kind === 'petal' || scene.kind === 'admin') {
      const petalDef = PETAL_DEFINITIONS[scene.petalId];
      const rarity = RARITY_META[scene.rarity] ? scene.rarity : DEFAULT_PETAL_RARITY;
      if (!petalDef) return;

      const player = new Player(0, 0);
      const petal = new Petal(
        {
          instanceId: 'preview_petal',
          petalId: scene.petalId,
          rarity,
        },
        true,
      );
      const drop = new LootDrop(scene.petalId, rarity, 0, 0, 0);
      drop.update(1);

      this.activePlayer = player;
      this.activePetal = petal;
      this.activeDrops = [drop];
      this.disposables.push(player, petal, drop);

      // Subtle orbit guide ring
      const orbitRing = new Graphics();
      const orbitR = petalDef.offset ?? GAME_CONFIG.petals.orbitRadius;
      const ppu = Math.max(28, Math.min(44, 38 / Math.max(1, petalDef.radius / 0.35)));
      this.activePpu = ppu;

      orbitRing
        .circle(cx - 34, cy, orbitR * ppu)
        .stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 });
      this.sceneRoot.addChild(orbitRing, drop.view, petal.view, player.view);
      this.disposables.push({ destroy: () => orbitRing.destroy() });

      player.syncVisuals(cx - 34, cy, ppu);
      petal.setWorldPosition(orbitR, 0);
      petal.setShowCollisionBox(scene.kind === 'petal');
      petal.syncVisuals(0, 0, cx - 34, cy, ppu, 0);
      drop.position.x = 0;
      drop.position.y = 0;
      drop.syncVisuals(0, 0, cx + 68, cy, ppu * 1.35);
      return;
    }

    if (scene.kind === 'rarity') {
      const petalId = PETAL_DEFINITIONS[scene.petalId]
        ? scene.petalId
        : Object.keys(PETAL_DEFINITIONS)[0];
      if (!petalId || !RARITY_META[scene.rarity]) return;

      const drop = new LootDrop(petalId, scene.rarity, 0, 0, 0);
      drop.update(1);
      this.activeDrops = [drop];
      this.disposables.push(drop);
      this.sceneRoot.addChild(drop.view);
      this.activePpu = 92;
      drop.position.x = 0;
      drop.position.y = 0;
      drop.syncVisuals(0, 0, cx, cy, this.activePpu);
      return;
    }

    if (scene.kind === 'drops') {
      const def = ENEMY_DEFINITIONS[scene.enemyId];
      if (!def) return;

      const enemy = new Enemy(1, scene.enemyId, 0, 0);
      enemy.setFacingAngle(-0.25, true);
      this.activeEnemy = enemy;
      this.disposables.push(enemy);
      this.sceneRoot.addChild(enemy.view);

      const spanWorld = Math.max(def.boundingRadius, def.radius) * 2 + 1.9;
      this.activePpu = Math.max(14, Math.min(60, (Math.min(this.width, this.height) * 0.82) / spanWorld));
      enemy.syncVisuals(0, 0.28, cx, cy, this.activePpu);
      return;
    }

    if (scene.kind === 'spawning') {
      const activeIds = Object.keys(ENEMY_DEFINITIONS).filter(
        (id) => (ENEMY_SPAWN_WEIGHTS[id] ?? 0) > 0,
      );
      const shownIds = (activeIds.length > 0 ? activeIds : Object.keys(ENEMY_DEFINITIONS)).slice(
        0,
        4,
      );
      const count = shownIds.length;
      if (count === 0) return;

      const spacing = this.width / (count + 1);
      const ppu = count <= 2 ? 42 : 32;
      this.activePpu = ppu;

      shownIds.forEach((enemyId, index) => {
        const enemy = new Enemy(index + 1, enemyId, 0, 0);
        const screenX = spacing * (index + 1);
        const screenY = cy;
        this.spawnPreviewEnemies.push({ enemy, screenX, screenY });
        this.disposables.push(enemy);
        this.sceneRoot.addChild(enemy.view);
        enemy.syncVisuals(0, 0.25, screenX, screenY, ppu);
      });
    }
  }

  private readonly handleTick = (ticker: { deltaMS: number }): void => {
    if (this.destroyed || !this.currentScene) {
      return;
    }

    const dt = Math.min(0.05, ticker.deltaMS / 1000);
    this.elapsed += dt;

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    if (this.currentScene.kind === 'enemy' && this.activeEnemy) {
      const angle = Math.sin(this.elapsed * 0.9) * 0.55 - 0.35;
      const swayX = this.activeEnemy.pose.hasFlexibleLinks
        ? Math.cos(this.elapsed * 1.1) * 0.45
        : 0;
      const swayY = this.activeEnemy.pose.hasFlexibleLinks
        ? Math.sin(this.elapsed * 2.2) * 0.25
        : 0;
      this.activeEnemy.position.x = swayX;
      this.activeEnemy.position.y = swayY;
      this.activeEnemy.setFacingAngle(angle);
      this.activeEnemy.pose.step(swayX, swayY, angle, dt, 0.8);
      this.activeEnemy.syncVisuals(swayX * 0.35, 0.25, cx, cy, this.activePpu);
      return;
    }

    if (
      (this.currentScene.kind === 'petal' || this.currentScene.kind === 'admin') &&
      this.activePetal &&
      this.activePlayer
    ) {
      const angle = this.elapsed * 1.4;
      const orbitR =
        this.activePetal.definition.offset ?? GAME_CONFIG.petals.orbitRadius;
      this.activePetal.setWorldPosition(
        Math.cos(angle) * orbitR,
        Math.sin(angle) * orbitR,
      );
      this.activePetal.syncVisuals(0, 0, cx - 34, cy, this.activePpu, angle);

      const drop = this.activeDrops[0];
      if (drop) {
        drop.position.x = 0;
        drop.position.y = Math.sin(this.elapsed * 4.2) * 0.04;
        drop.syncVisuals(0, 0, cx + 68, cy, this.activePpu * 1.35);
      }
      return;
    }

    if (this.currentScene.kind === 'rarity' && this.activeDrops[0]) {
      const drop = this.activeDrops[0];
      drop.position.x = 0;
      drop.position.y = Math.sin(this.elapsed * 4.2) * 0.04;
      drop.syncVisuals(0, 0, cx, cy, this.activePpu);
      return;
    }

    if (this.currentScene.kind === 'drops' && this.activeEnemy) {
      const angle = Math.sin(this.elapsed * 0.85) * 0.5 - 0.35;
      this.activeEnemy.setFacingAngle(angle);
      this.activeEnemy.pose.step(0, 0, angle, dt, 0.4);
      this.activeEnemy.syncVisuals(0, 0.28, cx, cy, this.activePpu);
      return;
    }

    if (this.currentScene.kind === 'spawning') {
      this.spawnPreviewEnemies.forEach((item, idx) => {
        const angle = Math.sin(this.elapsed * 0.9 + idx * 1.1) * 0.55 - 0.35;
        item.enemy.setFacingAngle(angle);
        item.enemy.pose.step(0, 0, angle, dt, 0.5);
        item.enemy.syncVisuals(0, 0.25, item.screenX, item.screenY, this.activePpu);
      });
    }
  };
}

import { Container, Graphics } from 'pixi.js';
import { PETAL_DEFINITIONS, type PetalDefinition } from '../data/petals';
import type { InventoryItem } from '../systems/InventoryManager';
import type { Vec2 } from '../utils/math';

const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;
const RESPAWN_POP_DURATION = 0.12;

export class Petal {
  public readonly view: Container;
  public readonly item: InventoryItem;
  public readonly definition: PetalDefinition;
  public readonly worldPosition: Vec2 = { x: 0, y: 0 };

  private alive = true;
  private cooldownRemaining = 0;
  private respawnAnimElapsed = RESPAWN_POP_DURATION;

  constructor(item: InventoryItem) {
    this.item = item;
    this.definition = PETAL_DEFINITIONS[item.petalId];
    this.view = new Container();

    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;
    const body = new Graphics();
    const outerRadius = this.definition.radius * s;
    const innerRadius = Math.max(
      (this.definition.radius - this.definition.outlineWidth) * s,
      1,
    );

    // Draw dark outline ring and colored ball interior for crisp, exact hitbox alignment
    body
      .circle(0, 0, outerRadius)
      .fill({ color: this.definition.outlineColor })
      .circle(0, 0, innerRadius)
      .fill({ color: this.definition.fillColor });

    this.view.addChild(body);
    this.view.visible = false;
  }

  public isAlive(): boolean {
    return this.alive;
  }

  public getCooldownRemaining(): number {
    return this.cooldownRemaining;
  }

  public getCooldownTotal(): number {
    return this.definition.cooldown;
  }

  /** Destroys the petal on impact and starts its respawn cooldown. */
  public triggerDestroy(): void {
    if (!this.alive) {
      return;
    }
    this.alive = false;
    this.cooldownRemaining = this.definition.cooldown;
    this.view.visible = false;
  }

  public update(deltaTime: number): void {
    if (!this.alive) {
      this.cooldownRemaining -= deltaTime;
      if (this.cooldownRemaining <= 0) {
        this.cooldownRemaining = 0;
        this.alive = true;
        this.respawnAnimElapsed = 0;
        this.view.visible = true;
      }
    } else if (this.respawnAnimElapsed < RESPAWN_POP_DURATION) {
      this.respawnAnimElapsed = Math.min(
        this.respawnAnimElapsed + deltaTime,
        RESPAWN_POP_DURATION,
      );
    }
  }

  public setWorldPosition(x: number, y: number): void {
    this.worldPosition.x = x;
    this.worldPosition.y = y;
  }

  public syncVisuals(
    cameraX: number,
    cameraY: number,
    centerX: number,
    centerY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const screenX = centerX + (this.worldPosition.x - cameraX) * pixelsPerWorldUnit;
    const screenY = centerY + (this.worldPosition.y - cameraY) * pixelsPerWorldUnit;

    const popProgress = this.respawnAnimElapsed / RESPAWN_POP_DURATION;
    const popScale = 0.35 + 0.65 * popProgress;
    const scale = (pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT) * popScale;

    this.view.visible = this.alive;
    this.view.position.set(screenX, screenY);
    this.view.scale.set(scale);
  }

  public destroy(): void {
    this.view.destroy({ children: true });
  }
}

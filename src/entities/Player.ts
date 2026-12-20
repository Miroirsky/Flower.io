import { Container, Graphics } from 'pixi.js';
import { GAME_CONFIG } from '../game/config';
import type { Vec2 } from '../utils/math';

/** Local drawing units per world unit to keep circle/ellipse tessellation smooth. */
const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

export class Player {
  public readonly view: Container;
  /** Player radius in world units (0.5 -> diameter = 1.0 world unit). */
  public readonly radius: number;
  /** Player position in world units. */
  public readonly position: Vec2;
  /** Player velocity in world units per second. */
  public readonly velocity: Vec2;

  private readonly eyesContainer: Container;
  /** Cursor offset from the player in world units. */
  private readonly lookOffset: Vec2;

  constructor(startWorldX = 0, startWorldY = 0) {
    const cfg = GAME_CONFIG.player;
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;

    this.radius = cfg.radius;
    this.position = { x: startWorldX, y: startWorldY };
    this.velocity = { x: 0, y: 0 };
    this.lookOffset = { x: 0, y: 0 };

    this.view = new Container();

    const body = new Graphics();
    body
      .circle(0, 0, cfg.radius * s)
      .fill({ color: cfg.bodyColor })
      .stroke({ color: cfg.outlineColor, width: cfg.outlineWidth * s });

    this.eyesContainer = new Container();
    const halfSpacing = cfg.eyeSpacing * 0.5 * s;

    const eyes = new Graphics();
    eyes
      .ellipse(-halfSpacing, 0, cfg.eyeRadiusX * s, cfg.eyeRadiusY * s)
      .fill({ color: cfg.eyeColor })
      .ellipse(halfSpacing, 0, cfg.eyeRadiusX * s, cfg.eyeRadiusY * s)
      .fill({ color: cfg.eyeColor });

    this.eyesContainer.addChild(eyes);
    this.eyesContainer.position.set(0, cfg.eyeRestOffsetY * s);

    this.view.addChild(body, this.eyesContainer);
  }

  public getSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.y);
  }

  public getLookOffset(): Readonly<Vec2> {
    return this.lookOffset;
  }

  public setPosition(x: number, y: number): void {
    this.position.x = x;
    this.position.y = y;
  }

  public setVelocity(vx: number, vy: number): void {
    this.velocity.x = vx;
    this.velocity.y = vy;
  }

  public setLookOffset(dx: number, dy: number): void {
    this.lookOffset.x = dx;
    this.lookOffset.y = dy;
  }

  public syncVisuals(
    screenX: number,
    screenY: number,
    pixelsPerWorldUnit: number,
  ): void {
    const cfg = GAME_CONFIG.player;
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;

    this.view.position.set(screenX, screenY);
    this.view.scale.set(pixelsPerWorldUnit / s);

    const dx = this.lookOffset.x;
    const dy = this.lookOffset.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.0001) {
      const shiftRatio = Math.min(dist / cfg.eyeFullShiftDistance, 1);
      const shiftAmount = shiftRatio * cfg.eyeMaxShift * s;
      const offsetX = (dx / dist) * shiftAmount;
      const offsetY = (dy / dist) * shiftAmount;
      this.eyesContainer.position.set(offsetX, cfg.eyeRestOffsetY * s + offsetY);
    } else {
      this.eyesContainer.position.set(0, cfg.eyeRestOffsetY * s);
    }
  }

  public destroy(): void {
    this.view.destroy({ children: true });
  }
}

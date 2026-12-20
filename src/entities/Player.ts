import { Container, Graphics } from 'pixi.js';
import { GAME_CONFIG } from '../game/config';
import type { Vec2 } from '../utils/math';

export class Player {
  public readonly view: Container;
  public readonly radius: number;
  public readonly position: Vec2;
  public readonly velocity: Vec2;

  private readonly eyesContainer: Container;
  private readonly lookOffset: Vec2;

  constructor(startWorldX = 0, startWorldY = 0) {
    const cfg = GAME_CONFIG.player;

    this.radius = cfg.radius;
    this.position = { x: startWorldX, y: startWorldY };
    this.velocity = { x: 0, y: 0 };
    this.lookOffset = { x: 0, y: 0 };

    this.view = new Container();

    const body = new Graphics();
    body
      .circle(0, 0, cfg.radius)
      .fill({ color: cfg.bodyColor })
      .stroke({ color: cfg.outlineColor, width: cfg.outlineWidth });

    this.eyesContainer = new Container();
    const halfSpacing = cfg.eyeSpacing * 0.5;

    const eyes = new Graphics();
    eyes
      .ellipse(-halfSpacing, 0, cfg.eyeRadiusX, cfg.eyeRadiusY)
      .fill({ color: cfg.eyeColor })
      .ellipse(halfSpacing, 0, cfg.eyeRadiusX, cfg.eyeRadiusY)
      .fill({ color: cfg.eyeColor });

    this.eyesContainer.addChild(eyes);
    this.eyesContainer.position.set(0, cfg.eyeRestOffsetY);

    this.view.addChild(body, this.eyesContainer);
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

  public syncVisuals(screenX: number, screenY: number, worldScale: number): void {
    const cfg = GAME_CONFIG.player;

    this.view.position.set(screenX, screenY);
    this.view.scale.set(worldScale);

    const dx = this.lookOffset.x;
    const dy = this.lookOffset.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.001) {
      const shiftRatio = Math.min(dist / cfg.eyeFullShiftDistance, 1);
      const shiftAmount = shiftRatio * cfg.eyeMaxShift;
      const offsetX = (dx / dist) * shiftAmount;
      const offsetY = (dy / dist) * shiftAmount;
      this.eyesContainer.position.set(offsetX, cfg.eyeRestOffsetY + offsetY);
    } else {
      this.eyesContainer.position.set(0, cfg.eyeRestOffsetY);
    }
  }

  public destroy(): void {
    this.view.destroy({ children: true });
  }
}

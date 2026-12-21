import { AlphaFilter, Container, Graphics } from 'pixi.js';
import { GAME_CONFIG } from '../game/config';
import { clamp, type Vec2 } from '../utils/math';

/** Local drawing units per world unit to keep rounded caps and joins crisp at any scale. */
const GEOMETRY_UNITS_PER_WORLD_UNIT = 100;

export class DirectionArrow {
  public readonly view: Container;
  private readonly graphics: Graphics;
  private readonly alphaFilter: AlphaFilter;
  private lastLengthUnits = -1;

  constructor() {
    this.view = new Container();
    this.graphics = new Graphics();

    // Render opaque strokes through an AlphaFilter so overlapping shaft/head joins
    // composite at a uniform opacity without double-darkening at the tip.
    this.alphaFilter = new AlphaFilter({ alpha: 0 });
    this.graphics.filters = [this.alphaFilter];

    this.view.addChild(this.graphics);
    this.view.visible = false;
  }

  public syncVisuals(
    screenX: number,
    screenY: number,
    pixelsPerWorldUnit: number,
    cursorWorldOffset: Readonly<Vec2>,
    currentSpeed: number,
    effectiveMaxSpeed: number = GAME_CONFIG.movement.maxSpeed,
  ): void {
    const dist = Math.hypot(cursorWorldOffset.x, cursorWorldOffset.y);
    const stopRadius = GAME_CONFIG.movement.stopRadius;
    const opacity =
      effectiveMaxSpeed > 0.0001
        ? clamp(currentSpeed / effectiveMaxSpeed, 0, 1) *
          GAME_CONFIG.arrow.maxAlpha
        : 0;

    this.view.position.set(screenX, screenY);
    this.view.scale.set(pixelsPerWorldUnit / GEOMETRY_UNITS_PER_WORLD_UNIT);

    if (dist <= stopRadius || opacity <= 0.001) {
      this.alphaFilter.alpha = 0;
      this.view.visible = false;
      return;
    }

    this.alphaFilter.alpha = opacity;
    this.view.visible = true;
    this.view.rotation = Math.atan2(cursorWorldOffset.y, cursorWorldOffset.x);

    if (Math.abs(dist - this.lastLengthUnits) > 0.002) {
      this.redraw(dist);
      this.lastLengthUnits = dist;
    }
  }

  private redraw(distanceWorldUnits: number): void {
    const cfg = GAME_CONFIG.arrow;
    const s = GEOMETRY_UNITS_PER_WORLD_UNIT;

    const tipX = distanceWorldUnits * s;
    const startX = Math.min(cfg.startOffset, distanceWorldUnits) * s;

    // Smoothly scale the arrowhead wings when the cursor is very close to the player edge
    const wingScale = clamp(
      (distanceWorldUnits - GAME_CONFIG.movement.stopRadius) / cfg.wingScaleRange,
      cfg.wingMinScale,
      1,
    );
    const wingLen = cfg.headWingLength * wingScale * s;
    const wingDx = Math.cos(cfg.headWingAngle) * wingLen;
    const wingDy = Math.sin(cfg.headWingAngle) * wingLen;

    const strokeStyle = {
      color: cfg.color,
      width: cfg.bodyWidth * s,
      cap: 'round' as const,
      join: 'round' as const,
    };

    this.graphics.clear();

    // Shaft from player edge to cursor tip
    if (tipX > startX) {
      this.graphics.moveTo(startX, 0).lineTo(tipX, 0).stroke(strokeStyle);
    }

    // Bold rounded chevron arrowhead pointing directly at the cursor
    this.graphics
      .moveTo(tipX - wingDx, -wingDy)
      .lineTo(tipX, 0)
      .lineTo(tipX - wingDx, wingDy)
      .stroke(strokeStyle);
  }

  public destroy(): void {
    this.graphics.filters = [];
    this.alphaFilter.destroy();
    this.view.destroy({ children: true });
  }
}

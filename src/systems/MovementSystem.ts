import { resolveCircleMapCollision } from '../data/map';
import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import { clamp, type Vec2 } from '../utils/math';

export interface MovementUpdateOptions {
  readonly keyboardMovement: boolean;
  readonly keyboardDirection: Readonly<Vec2>;
  readonly speedMultiplier: number;
}

export class MovementSystem {
  /**
   * Updates player world position and velocity from either mouse cursor offset
   * or keyboard/arrow direction, scaled by `speedMultiplier` (0..1).
   */
  public update(
    player: Player,
    cursorWorldOffset: Readonly<Vec2>,
    deltaTime: number,
    options: MovementUpdateOptions,
  ): void {
    const { stopRadius, maxSpeedDistance, maxSpeed } = GAME_CONFIG.movement;
    const effectiveMaxSpeed = maxSpeed * clamp(options.speedMultiplier, 0, 1);

    if (options.keyboardMovement) {
      const dirX = options.keyboardDirection.x;
      const dirY = options.keyboardDirection.y;
      const mag = Math.hypot(dirX, dirY);

      if (mag <= 0.0001) {
        player.setVelocity(0, 0);
        player.setLookOffset(0, 0);
        resolveCircleMapCollision(player.position, player.radius);
        return;
      }

      const normX = dirX / mag;
      const normY = dirY / mag;
      const lookDist = GAME_CONFIG.player.eyeFullShiftDistance;
      player.setLookOffset(normX * lookDist, normY * lookDist);

      if (effectiveMaxSpeed <= 0) {
        player.setVelocity(0, 0);
        resolveCircleMapCollision(player.position, player.radius);
        return;
      }

      const stepDistance = effectiveMaxSpeed * deltaTime;
      player.setPosition(
        player.position.x + normX * stepDistance,
        player.position.y + normY * stepDistance,
      );
      resolveCircleMapCollision(player.position, player.radius);
      player.setVelocity(normX * effectiveMaxSpeed, normY * effectiveMaxSpeed);
      return;
    }

    // Mouse movement mode: eyes always track the cursor independently of movement speed
    player.setLookOffset(cursorWorldOffset.x, cursorWorldOffset.y);

    const dx = cursorWorldOffset.x;
    const dy = cursorWorldOffset.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= stopRadius || effectiveMaxSpeed <= 0) {
      player.setVelocity(0, 0);
      resolveCircleMapCollision(player.position, player.radius);
      return;
    }

    const dirX = dx / dist;
    const dirY = dy / dist;

    const t = clamp((dist - stopRadius) / (maxSpeedDistance - stopRadius), 0, 1);
    const speed = t * effectiveMaxSpeed;

    // Prevent overshooting the cursor (or crossing past the stop radius in a single frame)
    const stepDistance = Math.min(speed * deltaTime, dist - stopRadius);

    player.setPosition(
      player.position.x + dirX * stepDistance,
      player.position.y + dirY * stepDistance,
    );
    resolveCircleMapCollision(player.position, player.radius);
    player.setVelocity(dirX * speed, dirY * speed);
  }
}

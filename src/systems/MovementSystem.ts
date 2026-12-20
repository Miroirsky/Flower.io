import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import { clamp, type Vec2 } from '../utils/math';

export class MovementSystem {
  /**
   * Updates player world position and velocity from the cursor offset in world units.
   *
   * Linear speed interpolation:
   *   speed = clamp((distance - 0.5) / (10 - 0.5), 0, 1) * 5
   *
   * - Cursor <= 0.5 world units (touching player): 0 units/s
   * - Cursor >= 10 world units: 5 units/s
   * - Step distance is clamped to prevent overshooting the cursor.
   */
  public update(
    player: Player,
    cursorWorldOffset: Readonly<Vec2>,
    deltaTime: number,
  ): void {
    const { stopRadius, maxSpeedDistance, maxSpeed } = GAME_CONFIG.movement;

    // Eyes always track the cursor independently of movement speed
    player.setLookOffset(cursorWorldOffset.x, cursorWorldOffset.y);

    const dx = cursorWorldOffset.x;
    const dy = cursorWorldOffset.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= stopRadius) {
      player.setVelocity(0, 0);
      return;
    }

    const dirX = dx / dist;
    const dirY = dy / dist;

    const t = clamp((dist - stopRadius) / (maxSpeedDistance - stopRadius), 0, 1);
    const speed = t * maxSpeed;

    // Prevent overshooting the cursor (or crossing past the stop radius in a single frame)
    const stepDistance = Math.min(speed * deltaTime, dist - stopRadius);

    player.setPosition(
      player.position.x + dirX * stepDistance,
      player.position.y + dirY * stepDistance,
    );
    player.setVelocity(dirX * speed, dirY * speed);
  }
}

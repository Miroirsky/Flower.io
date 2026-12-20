import type { Player } from '../entities/Player';
import { GAME_CONFIG } from '../game/config';
import { clamp, type Vec2 } from '../utils/math';

export class MovementSystem {
  public update(
    player: Player,
    cursorOffset: Readonly<Vec2>,
    deltaTime: number,
  ): void {
    const { stopThreshold, speedPerPixel, maxSpeed } = GAME_CONFIG.movement;

    // Eyes always track the cursor independently of movement speed
    player.setLookOffset(cursorOffset.x, cursorOffset.y);

    const dx = cursorOffset.x;
    const dy = cursorOffset.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= stopThreshold) {
      player.setVelocity(0, 0);
      return;
    }

    const dirX = dx / dist;
    const dirY = dy / dist;

    // Speed scales proportionally with distance and is clamped to maxSpeed
    const speed = clamp(dist * speedPerPixel, 0, maxSpeed);
    const stepDistance = Math.min(speed * deltaTime, dist);

    player.setPosition(
      player.position.x + dirX * stepDistance,
      player.position.y + dirY * stepDistance,
    );
    player.setVelocity(dirX * speed, dirY * speed);
  }
}

import type { PetalCollisionBox } from '../data/petals';
import type { Enemy } from '../entities/Enemy';
import type { EnemySystem } from './EnemySystem';
import type { PetalSystem } from './PetalSystem';

/**
 * Tests intersection between a petal's oriented rectangular collision box and a circular enemy.
 * The box is defined in petal-local space (offsetX, offsetY, width, height) and rotated by boxAngleRad.
 */
function intersectsOrientedBoxCircle(
  petalX: number,
  petalY: number,
  box: Readonly<PetalCollisionBox>,
  boxAngleRad: number,
  circleX: number,
  circleY: number,
  circleRadius: number,
): boolean {
  const dx = circleX - petalX;
  const dy = circleY - petalY;

  // Transform enemy center into petal-local space (un-rotate by -boxAngleRad)
  const cos = Math.cos(-boxAngleRad);
  const sin = Math.sin(-boxAngleRad);
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  const halfW = box.width * 0.5;
  const halfH = box.height * 0.5;
  const minX = box.offsetX - halfW;
  const maxX = box.offsetX + halfW;
  const minY = box.offsetY - halfH;
  const maxY = box.offsetY + halfH;

  const closestX = Math.max(minX, Math.min(localX, maxX));
  const closestY = Math.max(minY, Math.min(localY, maxY));

  const distX = localX - closestX;
  const distY = localY - closestY;
  return distX * distX + distY * distY <= circleRadius * circleRadius;
}

export class CombatSystem {
  private readonly queryScratch: Enemy[] = [];

  /**
   * Resolves automatic contact damage between equipped orbiting petals and enemies.
   * Uses the EnemySystem spatial hash grid (O(nearby) instead of O(all map enemies))
   * and each petal's configured oriented rectangular collision box.
   */
  public update(
    petalSystem: PetalSystem,
    enemySystem: EnemySystem,
    attackerPlayerId = 'local',
  ): void {
    const activePetals = petalSystem.getActivePetals();
    if (activePetals.length === 0) {
      return;
    }

    if (enemySystem.getEnemies().length === 0) {
      return;
    }

    for (const petal of activePetals) {
      if (!petal.isAlive()) {
        continue;
      }

      const px = petal.worldPosition.x;
      const py = petal.worldPosition.y;
      const box = petal.definition.collisionBox;
      const boxAngle = petal.getCollisionBoxRotation();
      const boxReach =
        Math.hypot(Math.abs(box.offsetX) + box.width * 0.5, Math.abs(box.offsetY) + box.height * 0.5) +
        0.5;

      const candidates = enemySystem.queryEnemiesInAABB(
        px - boxReach,
        py - boxReach,
        px + boxReach,
        py + boxReach,
        this.queryScratch,
      );

      for (let i = candidates.length - 1; i >= 0; i--) {
        const enemy = candidates[i];
        if (!enemy.isAlive()) {
          continue;
        }

        const balls = enemy.getCollisionBalls();
        let hit = false;
        for (let b = 0; b < balls.length; b++) {
          const ball = balls[b];
          if (
            intersectsOrientedBoxCircle(
              px,
              py,
              box,
              boxAngle,
              ball.x,
              ball.y,
              ball.radius,
            )
          ) {
            hit = true;
            break;
          }
        }

        if (hit) {
          enemy.recordDamager(attackerPlayerId);
          const killed = enemy.takeDamage(petal.getDamage());
          petal.triggerDestroy();

          if (killed) {
            enemySystem.handleEnemyDeath(enemy);
          }

          // Petal is destroyed on first contact
          break;
        }
      }
    }
  }
}

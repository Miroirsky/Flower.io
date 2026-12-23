import type { PetalCollisionBox } from '../data/petals';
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
  /**
   * Resolves automatic contact damage between equipped orbiting petals and enemies.
   * Uses each petal's configured oriented rectangular collision box.
   * On contact, deals the petal's configured damage, destroys the petal (starting cooldown),
   * and triggers enemy death + loot rolls if enemy HP reaches 0.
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

    const enemies = enemySystem.getEnemies();
    if (enemies.length === 0) {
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

      // Iterate backward safely in case enemy death removes from the enemies array
      for (let i = enemies.length - 1; i >= 0; i--) {
        const enemy = enemies[i];
        if (!enemy.isAlive()) {
          continue;
        }

        if (
          intersectsOrientedBoxCircle(
            px,
            py,
            box,
            boxAngle,
            enemy.position.x,
            enemy.position.y,
            enemy.radius,
          )
        ) {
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

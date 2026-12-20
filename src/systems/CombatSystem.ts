import { distance } from '../utils/math';
import type { EnemySystem } from './EnemySystem';
import type { PetalSystem } from './PetalSystem';

export class CombatSystem {
  /**
   * Resolves automatic contact damage between equipped orbiting petals and enemies.
   * On contact, deals the petal's configured damage, destroys the petal (starting cooldown),
   * and triggers enemy death + loot rolls if enemy HP reaches 0.
   */
  public update(petalSystem: PetalSystem, enemySystem: EnemySystem): void {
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
      const petalRadius = petal.definition.radius;

      // Iterate backward safely in case enemy death removes from the enemies array
      for (let i = enemies.length - 1; i >= 0; i--) {
        const enemy = enemies[i];
        if (!enemy.isAlive()) {
          continue;
        }

        const hitDist = petalRadius + enemy.radius;
        if (distance(px, py, enemy.position.x, enemy.position.y) <= hitDist) {
          const killed = enemy.takeDamage(petal.definition.damage);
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

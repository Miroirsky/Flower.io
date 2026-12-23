import { GAME_CONFIG } from '../game/config';

export interface DeathScreenUIOptions {
  onRespawn: () => void;
}

export interface DeathScreenStatus {
  readonly respawnRemaining: number;
  readonly reviveProgress: number;
  readonly isBeingRevived: boolean;
  readonly reviverName: string | null;
}

/**
 * Downed / Death overlay showing the 10-second respawn countdown,
 * Spacebar instant-respawn shortcut, and active party revive progress.
 */
export class DeathScreenUI {
  private readonly hudLayer: HTMLElement;
  private readonly overlayEl: HTMLDivElement;
  private readonly actionsEl: HTMLDivElement;
  private readonly statusTextEl: HTMLDivElement;
  private readonly subStatusTextEl: HTMLDivElement;
  private readonly reviveBarTrack: HTMLDivElement;
  private readonly reviveBarFill: HTMLDivElement;
  private readonly respawnButton: HTMLButtonElement;
  private readonly onRespawn: () => void;
  private isActive = false;

  constructor(hudLayer: HTMLElement, options: DeathScreenUIOptions) {
    this.hudLayer = hudLayer;
    this.onRespawn = options.onRespawn;

    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'death-screen-overlay';

    this.actionsEl = document.createElement('div');
    this.actionsEl.className = 'death-screen-actions';

    this.statusTextEl = document.createElement('div');
    this.statusTextEl.className = 'death-status-text outlined-text';
    this.statusTextEl.textContent = `Respawning in ${GAME_CONFIG.player.respawnCooldown.toFixed(1)}s`;

    this.reviveBarTrack = document.createElement('div');
    this.reviveBarTrack.className = 'death-revive-bar-track';
    this.reviveBarTrack.hidden = true;

    this.reviveBarFill = document.createElement('div');
    this.reviveBarFill.className = 'death-revive-bar-fill';
    this.reviveBarTrack.appendChild(this.reviveBarFill);

    this.subStatusTextEl = document.createElement('div');
    this.subStatusTextEl.className = 'death-substatus-text outlined-text';
    this.subStatusTextEl.hidden = true;

    this.respawnButton = document.createElement('button');
    this.respawnButton.type = 'button';
    this.respawnButton.className = 'death-respawn-btn outlined-text';
    this.respawnButton.textContent = 'Respawn Now [Space]';
    this.respawnButton.addEventListener('click', () => {
      this.onRespawn();
    });

    this.actionsEl.append(
      this.statusTextEl,
      this.reviveBarTrack,
      this.subStatusTextEl,
      this.respawnButton,
    );
    this.overlayEl.appendChild(this.actionsEl);
    this.hudLayer.appendChild(this.overlayEl);

    window.addEventListener('keydown', this.handleKeyDown);
  }

  /** Updates the brief darken transition (progress in [0..1]) while keeping teammates visible. */
  public setTransitionProgress(progress: number): void {
    const t = Math.max(0, Math.min(1, progress));
    this.isActive = true;
    this.overlayEl.classList.add('is-active');
    this.overlayEl.classList.remove('is-defeated');
    this.actionsEl.classList.add('is-visible');

    const alpha = t * 0.45;
    this.overlayEl.style.backgroundColor = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
    this.overlayEl.style.backdropFilter = 'none';
    this.overlayEl.style.setProperty('-webkit-backdrop-filter', 'none');
  }

  /**
   * Switches to the final downed state: hides standard HUD controls and shows the
   * countdown / revive status & Respawn button over the dimmed world.
   */
  public showDefeatedScreen(): void {
    this.isActive = true;
    this.hudLayer.classList.add('is-player-dead');
    this.overlayEl.classList.add('is-active', 'is-defeated');
    this.overlayEl.style.backgroundColor = 'transparent';
    this.overlayEl.style.backdropFilter = 'none';
    this.overlayEl.style.setProperty('-webkit-backdrop-filter', 'none');
    this.actionsEl.classList.add('is-visible');
  }

  /** Updates the live 10s respawn timer and party revive progress UI. */
  public updateStatus(status: DeathScreenStatus): void {
    const clampedRespawn = Math.max(0, status.respawnRemaining);
    const clampedRevive = Math.max(0, Math.min(1, status.reviveProgress));

    if (status.isBeingRevived) {
      const remRevive = Math.max(
        0,
        (1 - clampedRevive) * GAME_CONFIG.player.reviveDuration,
      );
      const who = status.reviverName || 'Teammate';
      this.statusTextEl.textContent = `Being revived by ${who}... ${remRevive.toFixed(1)}s`;
      this.statusTextEl.classList.add('is-reviving');
      this.reviveBarTrack.hidden = false;
      this.reviveBarFill.style.width = `${(clampedRevive * 100).toFixed(1)}%`;
      this.subStatusTextEl.textContent = `Respawn timer paused (${clampedRespawn.toFixed(1)}s)`;
      this.subStatusTextEl.hidden = false;
    } else {
      this.statusTextEl.textContent = `Respawning in ${clampedRespawn.toFixed(1)}s`;
      this.statusTextEl.classList.remove('is-reviving');
      this.reviveBarTrack.hidden = true;
      this.subStatusTextEl.hidden = true;
    }
  }

  /** Hides the death screen and restores standard HUD visibility. */
  public hide(): void {
    this.isActive = false;
    this.hudLayer.classList.remove('is-player-dead');
    this.overlayEl.classList.remove('is-active', 'is-defeated');
    this.actionsEl.classList.remove('is-visible');
    this.statusTextEl.classList.remove('is-reviving');
    this.reviveBarTrack.hidden = true;
    this.subStatusTextEl.hidden = true;
    this.overlayEl.style.backgroundColor = '';
    this.overlayEl.style.backdropFilter = '';
    this.overlayEl.style.removeProperty('-webkit-backdrop-filter');
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.hudLayer.classList.remove('is-player-dead');
    this.overlayEl.remove();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.isActive) {
      return;
    }
    if (event.code !== 'Space' && event.key !== ' ') {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    this.onRespawn();
  };
}

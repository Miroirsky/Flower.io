export interface DeathScreenUIOptions {
  onRespawn: () => void;
}

/**
 * Full-screen death transition (progressive blur + darken over 1s) and Respawn button UI.
 */
export class DeathScreenUI {
  private readonly hudLayer: HTMLElement;
  private readonly overlayEl: HTMLDivElement;
  private readonly actionsEl: HTMLDivElement;
  private readonly respawnButton: HTMLButtonElement;

  constructor(hudLayer: HTMLElement, options: DeathScreenUIOptions) {
    this.hudLayer = hudLayer;

    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'death-screen-overlay';

    this.actionsEl = document.createElement('div');
    this.actionsEl.className = 'death-screen-actions';

    this.respawnButton = document.createElement('button');
    this.respawnButton.type = 'button';
    this.respawnButton.className = 'death-respawn-btn outlined-text';
    this.respawnButton.textContent = 'Respawn';
    this.respawnButton.addEventListener('click', () => {
      options.onRespawn();
    });

    this.actionsEl.appendChild(this.respawnButton);
    this.overlayEl.appendChild(this.actionsEl);
    this.hudLayer.appendChild(this.overlayEl);
  }

  /** Updates the 1-second progressive blur & darken transition (progress in [0..1]). */
  public setTransitionProgress(progress: number): void {
    const t = Math.max(0, Math.min(1, progress));
    this.overlayEl.classList.add('is-active');
    this.overlayEl.classList.remove('is-defeated');
    this.actionsEl.classList.remove('is-visible');

    const blurPx = (t * 16).toFixed(2);
    this.overlayEl.style.backgroundColor = `rgba(0, 0, 0, ${t.toFixed(3)})`;
    this.overlayEl.style.backdropFilter = `blur(${blurPx}px)`;
    this.overlayEl.style.setProperty('-webkit-backdrop-filter', `blur(${blurPx}px)`);
  }

  /**
   * Switches to the final defeated state: hides standard HUD controls and shows the
   * Respawn button over the black canvas where the defeated player and dropped petals render.
   */
  public showDefeatedScreen(): void {
    this.hudLayer.classList.add('is-player-dead');
    this.overlayEl.classList.add('is-active', 'is-defeated');
    this.overlayEl.style.backgroundColor = 'transparent';
    this.overlayEl.style.backdropFilter = 'none';
    this.overlayEl.style.setProperty('-webkit-backdrop-filter', 'none');
    this.actionsEl.classList.add('is-visible');
  }

  /** Hides the death screen and restores standard HUD visibility. */
  public hide(): void {
    this.hudLayer.classList.remove('is-player-dead');
    this.overlayEl.classList.remove('is-active', 'is-defeated');
    this.actionsEl.classList.remove('is-visible');
    this.overlayEl.style.backgroundColor = '';
    this.overlayEl.style.backdropFilter = '';
    this.overlayEl.style.removeProperty('-webkit-backdrop-filter');
  }

  public destroy(): void {
    this.hudLayer.classList.remove('is-player-dead');
    this.overlayEl.remove();
  }
}

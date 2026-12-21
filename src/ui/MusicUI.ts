import type { MusicSystem } from '../systems/MusicSystem';
import { createMusicIconSvg } from './petalIcon';

export interface MusicUIOptions {
  readonly onOpen?: () => void;
}

interface TrackRowRefs {
  readonly row: HTMLDivElement;
  readonly checkbox: HTMLButtonElement;
  readonly selectButton: HTMLButtonElement;
  readonly statusIcon: HTMLSpanElement;
}

export class MusicUI {
  private readonly mount: HTMLElement;
  private readonly music: MusicSystem;
  private readonly options: MusicUIOptions;
  private readonly unsubscribeMusic: () => void;

  private readonly toggleButton: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly nowPlayingLabel: HTMLSpanElement;
  private readonly prevButton: HTMLButtonElement;
  private readonly playPauseButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;
  private readonly volumeSlider: HTMLInputElement;
  private readonly volumeValueLabel: HTMLSpanElement;
  private readonly trackRows = new Map<string, TrackRowRefs>();

  private isOpen = false;

  constructor(
    mount: HTMLElement,
    music: MusicSystem,
    options: MusicUIOptions = {},
  ) {
    this.mount = mount;
    this.music = music;
    this.options = options;

    // 1. Toggle button placed directly under the top-right Settings (parameter) button
    this.toggleButton = document.createElement('button');
    this.toggleButton.type = 'button';
    this.toggleButton.className = 'music-toggle-btn';
    this.toggleButton.setAttribute('aria-label', 'Toggle Music Player');
    this.toggleButton.setAttribute('aria-expanded', 'false');
    this.toggleButton.title = 'Music';
    this.toggleButton.appendChild(createMusicIconSvg());
    this.toggleButton.addEventListener('click', this.handleToggleClick);

    // 2. Music Player popup panel
    this.panel = document.createElement('section');
    this.panel.className = 'music-panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'Music Player');
    this.panel.hidden = true;

    // Header
    const header = document.createElement('div');
    header.className = 'music-header';

    const title = document.createElement('h2');
    title.className = 'music-title outlined-text';
    title.textContent = 'Music';

    this.closeButton = document.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'music-close-btn';
    this.closeButton.setAttribute('aria-label', 'Close Music Player');
    this.closeButton.textContent = '✕';
    this.closeButton.addEventListener('click', this.handleCloseClick);

    header.append(title, this.closeButton);

    // Body
    const body = document.createElement('div');
    body.className = 'music-body';

    // Now playing + transport controls
    const playerSection = document.createElement('div');
    playerSection.className = 'music-player-card';

    this.nowPlayingLabel = document.createElement('span');
    this.nowPlayingLabel.className = 'music-now-playing outlined-text';

    const controlsRow = document.createElement('div');
    controlsRow.className = 'music-controls-row';

    this.prevButton = document.createElement('button');
    this.prevButton.type = 'button';
    this.prevButton.className = 'music-ctrl-btn outlined-text';
    this.prevButton.setAttribute('aria-label', 'Previous Track');
    this.prevButton.textContent = '⏮';
    this.prevButton.addEventListener('click', this.handlePrevClick);

    this.playPauseButton = document.createElement('button');
    this.playPauseButton.type = 'button';
    this.playPauseButton.className = 'music-ctrl-btn music-ctrl-btn-primary outlined-text';
    this.playPauseButton.setAttribute('aria-label', 'Play or Pause');
    this.playPauseButton.addEventListener('click', this.handlePlayPauseClick);

    this.nextButton = document.createElement('button');
    this.nextButton.type = 'button';
    this.nextButton.className = 'music-ctrl-btn outlined-text';
    this.nextButton.setAttribute('aria-label', 'Next Track');
    this.nextButton.textContent = '⏭';
    this.nextButton.addEventListener('click', this.handleNextClick);

    controlsRow.append(this.prevButton, this.playPauseButton, this.nextButton);
    playerSection.append(this.nowPlayingLabel, controlsRow);

    // Volume slider
    const volumeGroup = document.createElement('div');
    volumeGroup.className = 'music-volume-group';

    const volumeHeader = document.createElement('div');
    volumeHeader.className = 'music-volume-header';

    const volumeLabel = document.createElement('span');
    volumeLabel.className = 'music-section-label outlined-text';
    volumeLabel.textContent = 'Volume';

    this.volumeValueLabel = document.createElement('span');
    this.volumeValueLabel.className = 'music-volume-value outlined-text';

    volumeHeader.append(volumeLabel, this.volumeValueLabel);

    this.volumeSlider = document.createElement('input');
    this.volumeSlider.type = 'range';
    this.volumeSlider.className = 'music-volume-slider';
    this.volumeSlider.min = '0';
    this.volumeSlider.max = '100';
    this.volumeSlider.step = '1';
    this.volumeSlider.setAttribute('aria-label', 'Music Volume');
    this.volumeSlider.addEventListener('input', this.handleVolumeInput);

    volumeGroup.append(volumeHeader, this.volumeSlider);

    // Track list with select/unselect checkboxes for auto-play
    const listSection = document.createElement('div');
    listSection.className = 'music-list-section';

    const listLabel = document.createElement('span');
    listLabel.className = 'music-section-label outlined-text';
    listLabel.textContent = 'Auto-play tracks';

    const listContainer = document.createElement('div');
    listContainer.className = 'music-track-list';

    for (const track of this.music.getTracks()) {
      const row = document.createElement('div');
      row.className = 'music-track-row';

      const checkbox = document.createElement('button');
      checkbox.type = 'button';
      checkbox.className = 'music-track-checkbox';
      checkbox.setAttribute('role', 'checkbox');
      checkbox.setAttribute('aria-label', `Auto-play ${track.label}`);
      checkbox.title = `Include ${track.label} in auto-play`;
      checkbox.addEventListener('click', () => {
        this.music.toggleTrackEnabled(track.id);
      });

      const selectButton = document.createElement('button');
      selectButton.type = 'button';
      selectButton.className = 'music-track-btn outlined-text';
      selectButton.title = `Play ${track.label}`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'music-track-name';
      nameSpan.textContent = track.label;

      const statusIcon = document.createElement('span');
      statusIcon.className = 'music-track-status';
      statusIcon.setAttribute('aria-hidden', 'true');

      selectButton.append(nameSpan, statusIcon);
      selectButton.addEventListener('click', () => {
        this.music.playTrack(track.id);
      });

      row.append(checkbox, selectButton);
      listContainer.appendChild(row);

      this.trackRows.set(track.id, {
        row,
        checkbox,
        selectButton,
        statusIcon,
      });
    }

    listSection.append(listLabel, listContainer);

    body.append(playerSection, volumeGroup, listSection);
    this.panel.append(header, body);
    this.mount.append(this.toggleButton, this.panel);

    this.unsubscribeMusic = this.music.subscribe(() => {
      this.syncUI();
    });
    window.addEventListener('keydown', this.handleKeyDown);

    this.syncUI();
  }

  public isMusicOpen(): boolean {
    return this.isOpen;
  }

  public open(): void {
    if (this.isOpen) {
      return;
    }
    this.options.onOpen?.();
    this.isOpen = true;
    this.panel.hidden = false;
    this.toggleButton.classList.add('is-active');
    this.toggleButton.setAttribute('aria-expanded', 'true');
    this.syncUI();
  }

  public close(): void {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.panel.hidden = true;
    this.toggleButton.classList.remove('is-active');
    this.toggleButton.setAttribute('aria-expanded', 'false');
  }

  public toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  public destroy(): void {
    this.unsubscribeMusic();
    window.removeEventListener('keydown', this.handleKeyDown);
    this.toggleButton.removeEventListener('click', this.handleToggleClick);
    this.closeButton.removeEventListener('click', this.handleCloseClick);
    this.prevButton.removeEventListener('click', this.handlePrevClick);
    this.playPauseButton.removeEventListener('click', this.handlePlayPauseClick);
    this.nextButton.removeEventListener('click', this.handleNextClick);
    this.volumeSlider.removeEventListener('input', this.handleVolumeInput);
    this.toggleButton.remove();
    this.panel.remove();
  }

  private syncUI(): void {
    const currentTrack = this.music.getCurrentTrack();
    const isPlaying = this.music.isMusicPlaying();
    const volume = this.music.getVolumePercent();

    this.nowPlayingLabel.textContent = currentTrack
      ? isPlaying
        ? `♪ ${currentTrack.label}`
        : `${currentTrack.label} (Paused)`
      : 'No track selected';

    this.playPauseButton.textContent = isPlaying ? '⏸' : '▶';
    this.playPauseButton.setAttribute(
      'aria-label',
      isPlaying ? 'Pause Music' : 'Play Music',
    );

    this.volumeSlider.value = String(volume);
    this.volumeValueLabel.textContent = `${volume}%`;

    this.toggleButton.classList.toggle('is-playing', isPlaying);

    for (const track of this.music.getTracks()) {
      const refs = this.trackRows.get(track.id);
      if (!refs) {
        continue;
      }
      const enabled = this.music.isTrackEnabled(track.id);
      const isCurrent = currentTrack?.id === track.id;

      refs.checkbox.classList.toggle('is-checked', enabled);
      refs.checkbox.setAttribute('aria-checked', String(enabled));
      refs.row.classList.toggle('is-current', isCurrent);
      refs.row.classList.toggle('is-disabled', !enabled);
      refs.statusIcon.textContent = isCurrent ? (isPlaying ? '♪' : '❚❚') : '';
    }
  }

  private readonly handleToggleClick = (): void => {
    this.toggle();
  };

  private readonly handleCloseClick = (): void => {
    this.close();
  };

  private readonly handlePrevClick = (): void => {
    this.music.playPrevious();
  };

  private readonly handlePlayPauseClick = (): void => {
    this.music.togglePlayPause();
  };

  private readonly handleNextClick = (): void => {
    this.music.playNext();
  };

  private readonly handleVolumeInput = (): void => {
    this.music.setVolumePercent(Number(this.volumeSlider.value));
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.isOpen) {
      this.close();
    }
  };
}

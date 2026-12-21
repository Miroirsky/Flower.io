import { clamp } from '../utils/math';

export interface MusicTrack {
  readonly id: string;
  readonly label: string;
  readonly src: string;
}

export const MUSIC_TRACKS: readonly MusicTrack[] = [
  { id: 'music0', label: 'Music 0', src: './Music0.mp3' },
  { id: 'music1', label: 'Music 1', src: './Music1.mp3' },
  { id: 'music2', label: 'Music 2', src: './Music2.mp3' },
  { id: 'music3', label: 'Music 3', src: './Music3.mp3' },
] as const;

export type MusicChangeListener = () => void;

interface StoredMusicPrefs {
  readonly volumePercent?: unknown;
  readonly enabledIds?: unknown;
  readonly currentTrackId?: unknown;
  readonly paused?: unknown;
}

const MUSIC_STORAGE_KEY = 'fower_io_music_prefs_v1';
const DEFAULT_VOLUME_PERCENT = 50;

export class MusicSystem {
  private readonly audio: HTMLAudioElement;
  private readonly listeners = new Set<MusicChangeListener>();
  private readonly enabledTrackIds = new Set<string>();

  private volumePercent = DEFAULT_VOLUME_PERCENT;
  private currentTrackId: string | null = null;
  private isPlaying = false;
  private pausedByUser = false;
  private waitingForGesture = false;
  private destroyed = false;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'metadata';

    for (const track of MUSIC_TRACKS) {
      this.enabledTrackIds.add(track.id);
    }
    this.currentTrackId = MUSIC_TRACKS[0]?.id ?? null;

    this.loadPreferences();
    this.audio.volume = this.volumePercent / 100;

    this.audio.addEventListener('ended', this.handleTrackEnded);
    this.audio.addEventListener('play', this.handleAudioPlay);
    this.audio.addEventListener('pause', this.handleAudioPause);

    // Restore saved playback state: auto-play the last music unless the user paused it
    if (!this.pausedByUser) {
      this.startAutoPlay();
    }
  }

  public subscribe(listener: MusicChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getTracks(): readonly MusicTrack[] {
    return MUSIC_TRACKS;
  }

  public getVolumePercent(): number {
    return this.volumePercent;
  }

  public setVolumePercent(percent: number): void {
    const normalized = clamp(Math.round(percent), 0, 100);
    if (this.volumePercent === normalized) {
      return;
    }
    this.volumePercent = normalized;
    this.audio.volume = normalized / 100;
    this.savePreferences();
    this.notify();
  }

  public isTrackEnabled(trackId: string): boolean {
    return this.enabledTrackIds.has(trackId);
  }

  public getEnabledTrackCount(): number {
    return this.enabledTrackIds.size;
  }

  public getCurrentTrack(): MusicTrack | null {
    if (!this.currentTrackId) {
      return null;
    }
    return MUSIC_TRACKS.find((t) => t.id === this.currentTrackId) ?? null;
  }

  public isMusicPlaying(): boolean {
    return this.isPlaying;
  }

  /** Toggles whether a track is included in automatic playback. */
  public setTrackEnabled(trackId: string, enabled: boolean): void {
    if (!MUSIC_TRACKS.some((t) => t.id === trackId)) {
      return;
    }
    const wasEnabled = this.enabledTrackIds.has(trackId);
    if (wasEnabled === enabled) {
      return;
    }

    if (enabled) {
      const hadNoneEnabled = this.enabledTrackIds.size === 0;
      this.enabledTrackIds.add(trackId);
      if (hadNoneEnabled && !this.pausedByUser) {
        this.playTrack(trackId);
      }
    } else {
      this.enabledTrackIds.delete(trackId);
      if (this.currentTrackId === trackId) {
        const nextEnabled = this.findNextEnabledTrack(trackId, 1);
        if (nextEnabled) {
          if (this.isPlaying || !this.pausedByUser) {
            this.playTrack(nextEnabled.id);
          } else {
            this.currentTrackId = nextEnabled.id;
          }
        } else {
          this.stopPlaybackInternal();
        }
      }
    }

    this.savePreferences();
    this.notify();
  }

  public toggleTrackEnabled(trackId: string): void {
    this.setTrackEnabled(trackId, !this.isTrackEnabled(trackId));
  }

  /** Immediately switches to and plays the specified track. */
  public playTrack(trackId: string): void {
    const track = MUSIC_TRACKS.find((t) => t.id === trackId);
    if (!track) {
      return;
    }

    this.pausedByUser = false;
    this.currentTrackId = track.id;
    this.loadAndPlay(track);
    this.savePreferences();
    this.notify();
  }

  public togglePlayPause(): void {
    if (this.isPlaying) {
      this.pausedByUser = true;
      this.clearGestureListeners();
      this.audio.pause();
      this.isPlaying = false;
      this.savePreferences();
      this.notify();
      return;
    }

    this.pausedByUser = false;
    const target =
      this.getCurrentTrack() ??
      this.getFirstEnabledTrack() ??
      MUSIC_TRACKS[0] ??
      null;
    if (!target) {
      return;
    }

    this.currentTrackId = target.id;
    if (this.audio.src && this.isSameTrackLoaded(target.src)) {
      this.attemptPlay();
    } else {
      this.loadAndPlay(target);
    }
    this.savePreferences();
    this.notify();
  }

  public playNext(): void {
    const next = this.findNextTrack(1);
    if (next) {
      this.playTrack(next.id);
    }
  }

  public playPrevious(): void {
    const prev = this.findNextTrack(-1);
    if (prev) {
      this.playTrack(prev.id);
    }
  }

  public saveNow(): boolean {
    return this.savePreferences();
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearGestureListeners();
    this.audio.removeEventListener('ended', this.handleTrackEnded);
    this.audio.removeEventListener('play', this.handleAudioPlay);
    this.audio.removeEventListener('pause', this.handleAudioPause);
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.listeners.clear();
  }

  private startAutoPlay(): void {
    if (this.pausedByUser) {
      return;
    }
    const preferred =
      this.getCurrentTrack() ?? this.getFirstEnabledTrack();

    if (!preferred) {
      return;
    }

    this.currentTrackId = preferred.id;
    this.loadAndPlay(preferred);
  }

  private loadAndPlay(track: MusicTrack): void {
    if (!this.isSameTrackLoaded(track.src)) {
      this.audio.src = track.src;
      this.audio.currentTime = 0;
    } else if (this.audio.ended) {
      this.audio.currentTime = 0;
    }
    this.attemptPlay();
  }

  private attemptPlay(): void {
    if (this.destroyed) {
      return;
    }
    const playPromise = this.audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise
        .then(() => {
          if (this.destroyed) {
            return;
          }
          this.clearGestureListeners();
          this.isPlaying = true;
          this.notify();
        })
        .catch(() => {
          if (this.destroyed || this.pausedByUser) {
            return;
          }
          // Autoplay was blocked until the first user interaction
          this.isPlaying = false;
          this.installGestureListeners();
          this.notify();
        });
    }
  }

  private stopPlaybackInternal(): void {
    this.clearGestureListeners();
    this.audio.pause();
    this.isPlaying = false;
  }

  private getFirstEnabledTrack(): MusicTrack | null {
    for (const track of MUSIC_TRACKS) {
      if (this.enabledTrackIds.has(track.id)) {
        return track;
      }
    }
    return null;
  }

  private findNextEnabledTrack(
    fromTrackId: string | null,
    direction: 1 | -1,
  ): MusicTrack | null {
    if (this.enabledTrackIds.size === 0 || MUSIC_TRACKS.length === 0) {
      return null;
    }
    const currentIndex = fromTrackId
      ? MUSIC_TRACKS.findIndex((t) => t.id === fromTrackId)
      : -1;
    const len = MUSIC_TRACKS.length;

    for (let step = 1; step <= len; step++) {
      const idx =
        currentIndex === -1
          ? direction === 1
            ? step - 1
            : len - step
          : (currentIndex + direction * step + len * 2) % len;
      const candidate = MUSIC_TRACKS[idx];
      if (this.enabledTrackIds.has(candidate.id)) {
        return candidate;
      }
    }
    return null;
  }

  private findNextTrack(direction: 1 | -1): MusicTrack | null {
    // Prefer cycling through enabled tracks; if none are enabled, cycle through all tracks
    const enabledNext = this.findNextEnabledTrack(this.currentTrackId, direction);
    if (enabledNext) {
      return enabledNext;
    }
    if (MUSIC_TRACKS.length === 0) {
      return null;
    }
    const currentIndex = this.currentTrackId
      ? MUSIC_TRACKS.findIndex((t) => t.id === this.currentTrackId)
      : 0;
    const len = MUSIC_TRACKS.length;
    const nextIdx =
      (Math.max(0, currentIndex) + direction + len) % len;
    return MUSIC_TRACKS[nextIdx] ?? null;
  }

  private isSameTrackLoaded(src: string): boolean {
    if (!this.audio.src) {
      return false;
    }
    try {
      const resolved = new URL(src, window.location.href).href;
      return this.audio.src === resolved;
    } catch {
      return this.audio.src.endsWith(src.replace(/^\.\//, ''));
    }
  }

  private readonly handleTrackEnded = (): void => {
    if (this.destroyed || this.pausedByUser) {
      return;
    }
    const next = this.findNextEnabledTrack(this.currentTrackId, 1);
    if (!next) {
      this.isPlaying = false;
      this.notify();
      return;
    }

    this.currentTrackId = next.id;
    this.audio.currentTime = 0;
    this.loadAndPlay(next);
    this.savePreferences();
    this.notify();
  };

  private readonly handleAudioPlay = (): void => {
    if (!this.isPlaying) {
      this.isPlaying = true;
      this.notify();
    }
  };

  private readonly handleAudioPause = (): void => {
    if (this.isPlaying && !this.audio.ended) {
      this.isPlaying = false;
      this.notify();
    }
  };

  private installGestureListeners(): void {
    if (this.waitingForGesture) {
      return;
    }
    this.waitingForGesture = true;
    window.addEventListener('pointerdown', this.handleFirstGesture, {
      capture: true,
    });
    window.addEventListener('keydown', this.handleFirstGesture, {
      capture: true,
    });
  }

  private clearGestureListeners(): void {
    if (!this.waitingForGesture) {
      return;
    }
    this.waitingForGesture = false;
    window.removeEventListener('pointerdown', this.handleFirstGesture, {
      capture: true,
    });
    window.removeEventListener('keydown', this.handleFirstGesture, {
      capture: true,
    });
  }

  private readonly handleFirstGesture = (): void => {
    this.clearGestureListeners();
    if (this.destroyed || this.pausedByUser) {
      return;
    }
    this.startAutoPlay();
  };

  private loadPreferences(): void {
    try {
      const raw = window.localStorage.getItem(MUSIC_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as StoredMusicPrefs;
      if (!parsed || typeof parsed !== 'object') {
        return;
      }

      if (
        typeof parsed.volumePercent === 'number' &&
        Number.isFinite(parsed.volumePercent)
      ) {
        this.volumePercent = clamp(Math.round(parsed.volumePercent), 0, 100);
      }

      if (Array.isArray(parsed.enabledIds)) {
        this.enabledTrackIds.clear();
        for (const id of parsed.enabledIds) {
          if (typeof id === 'string' && MUSIC_TRACKS.some((t) => t.id === id)) {
            this.enabledTrackIds.add(id);
          }
        }
      }

      if (
        typeof parsed.currentTrackId === 'string' &&
        MUSIC_TRACKS.some((t) => t.id === parsed.currentTrackId)
      ) {
        this.currentTrackId = parsed.currentTrackId;
      }

      if (typeof parsed.paused === 'boolean') {
        this.pausedByUser = parsed.paused;
      }
    } catch {
      // Ignore storage errors gracefully
    }
  }

  private savePreferences(): boolean {
    try {
      const payload = {
        volumePercent: this.volumePercent,
        enabledIds: Array.from(this.enabledTrackIds),
        currentTrackId: this.currentTrackId,
        paused: this.pausedByUser,
      };
      window.localStorage.setItem(MUSIC_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      // Ignore storage errors gracefully
      return false;
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

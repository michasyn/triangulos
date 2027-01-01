import type { Language } from '../i18n';

export type AudioGuideStatus = 'idle' | 'loading' | 'playing' | 'paused';
export type AudioGuideToggleResult = 'ok' | 'unavailable' | 'error';

/**
 * Strictly lazy dynamic imports so neither audioguide MP3 is requested
 * during initial page load — audio is fetched only when the user taps "Guide".
 */
const GUIDE_LOADERS: Partial<Record<Language, () => Promise<{ default: string }>>> = {
  de: () => import('../audio/guides/guide-de.mp3'),
  es: () => import('../audio/guides/guide-es.mp3'),
};

export class AudioGuidePlayer {
  private audio: HTMLAudioElement | null = null;
  private activeLanguage: Language | null = null;
  private status: AudioGuideStatus = 'idle';
  private requestSeq = 0;
  private resolvedUrls: Partial<Record<Language, string>> = {};
  private onStatusChange: (status: AudioGuideStatus) => void;

  constructor(onStatusChange: (status: AudioGuideStatus) => void) {
    this.onStatusChange = onStatusChange;
  }

  public hasGuide(language: Language): boolean {
    return typeof GUIDE_LOADERS[language] === 'function';
  }

  public getStatus(): AudioGuideStatus {
    return this.status;
  }

  public async toggle(language: Language): Promise<AudioGuideToggleResult> {
    const loader = GUIDE_LOADERS[language];
    if (!loader) {
      return 'unavailable';
    }

    // If currently loading the same language, cancel and return to idle
    if (this.status === 'loading' && this.activeLanguage === language) {
      this.reset();
      return 'ok';
    }

    // Pause if currently playing this language
    if (this.status === 'playing' && this.activeLanguage === language && this.audio) {
      this.audio.pause();
      this.setStatus('paused');
      return 'ok';
    }

    // Resume from paused position for the same language
    if (this.status === 'paused' && this.activeLanguage === language && this.audio) {
      try {
        await this.audio.play();
        this.setStatus('playing');
        return 'ok';
      } catch {
        this.reset();
        return 'error';
      }
    }

    // Fresh start (or switched language): load strictly on demand
    this.teardownAudio();
    const seq = ++this.requestSeq;
    this.activeLanguage = language;
    this.setStatus('loading');

    try {
      let url = this.resolvedUrls[language];
      if (!url) {
        const mod = await loader();
        url = mod.default;
        this.resolvedUrls[language] = url;
      }

      if (seq !== this.requestSeq) {
        return 'ok';
      }

      const audio = new Audio(url);
      audio.preload = 'auto';
      this.audio = audio;

      audio.addEventListener('playing', () => {
        if (seq !== this.requestSeq) return;
        this.setStatus('playing');
      });

      audio.addEventListener('waiting', () => {
        if (seq !== this.requestSeq) return;
        if (!audio.paused) {
          this.setStatus('loading');
        }
      });

      audio.addEventListener('pause', () => {
        if (seq !== this.requestSeq) return;
        if (!audio.ended && this.status !== 'idle') {
          this.setStatus('paused');
        }
      });

      audio.addEventListener('ended', () => {
        if (seq !== this.requestSeq) return;
        audio.currentTime = 0;
        this.setStatus('idle');
      });

      audio.addEventListener('error', () => {
        if (seq !== this.requestSeq) return;
        this.reset();
      });

      await audio.play();

      if (seq !== this.requestSeq) {
        audio.pause();
        return 'ok';
      }

      this.setStatus('playing');
      return 'ok';
    } catch {
      if (seq === this.requestSeq) {
        this.reset();
      }
      return 'error';
    }
  }

  public reset(): void {
    this.requestSeq += 1;
    this.teardownAudio();
    this.activeLanguage = null;
    this.setStatus('idle');
  }

  public dispose(): void {
    this.requestSeq += 1;
    this.teardownAudio();
    this.activeLanguage = null;
    this.status = 'idle';
  }

  private teardownAudio(): void {
    if (!this.audio) return;
    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // Ignore cleanup errors
    }
    this.audio = null;
  }

  private setStatus(next: AudioGuideStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange(next);
  }
}

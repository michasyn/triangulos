/**
 * Web Audio API soundscape engine for Triangulos.
 *
 * Five musical layers:
 * 1. Background pad (`ta-timepad`): 42.0s overlapping loop where each voice rings out its
 *    full ~47s duration (5s reverb tail overlaps seamlessly with the next cycle).
 * 2. Zoom bass (`ta-bass`): 42.0s overlapping loop phase-locked to the pad cycle, smoothly
 *    fading in and out whenever manual zoom or Autopilot zoom starts/stops.
 * 3. Panning ambience (`ta-ambient-01`–`04`): Polyphonic, softly overlapping atmospheric
 *    swells triggered on drag/pan gestures.
 * 4. Triangle touch/tap notes (`ta01`–`ta16`): Polyphonic, stereo-panned chimes triggered
 *    immediately on tap/click and musically paced during pointer/finger movement.
 * 5. Remix flash (`ta-flash`): Played when creating a new composition ("Neu" / R).
 */

const AUDIO_LOADERS = import.meta.glob('../audio/*.mp3', {
  import: 'default',
}) as Record<string, () => Promise<string>>;

type AudioLoader = () => Promise<string>;

const LOOP_INTERVAL_SEC = 42.0;
const SCHEDULER_INTERVAL_MS = 450;
const SCHEDULE_LOOKAHEAD_SEC = 2.0;

/**
 * Centralized volume multipliers per sound group (1.0 = 100%, 0.7 = 70%).
 * Edit these values anytime to rebalance the mix without changing engine logic.
 */
export const SOUND_VOLUME_CONFIG = {
  /** Background pad (`ta-timepad`): 70% */
  timepad: 0.7,
  /** Zoom bass (`ta-bass`): 70% */
  bass: 0.7,
  /** Panning ambience (`ta-ambient-01`–`ta-ambient-04`): 70% */
  ambient: 0.7,
  /** Triangle chimes (`ta01`–`ta16`): 100% */
  chimes: 1.0,
  /** Remix flash (`ta-flash`): 100% */
  flash: 1.0,
} as const;

const TIMEPAD_GAIN = 0.62 * SOUND_VOLUME_CONFIG.timepad;
const BASS_ACTIVE_GAIN = 0.68 * SOUND_VOLUME_CONFIG.bass;
const AMBIENT_BUS_GAIN = 0.88 * SOUND_VOLUME_CONFIG.ambient;
const AMBIENT_VOICE_GAIN = 0.44;
const CHIME_BUS_GAIN = 0.86 * SOUND_VOLUME_CONFIG.chimes;
const FLASH_GAIN = 0.78 * SOUND_VOLUME_CONFIG.flash;
const MAX_AMBIENT_VOICES = 4;
const MAX_CHIME_VOICES = 14;

interface ActiveAmbientVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface OverlappingLoopState {
  buffer: AudioBuffer | null;
  nextStartTime: number;
  activeSources: Set<AudioBufferSourceNode>;
  started: boolean;
}

function resolveAudioCatalog(): {
  timepadLoader: AudioLoader | null;
  bassLoader: AudioLoader | null;
  flashLoader: AudioLoader | null;
  ambientLoaders: AudioLoader[];
  chimeLoaders: AudioLoader[];
} {
  let timepadLoader: AudioLoader | null = null;
  let bassLoader: AudioLoader | null = null;
  let flashLoader: AudioLoader | null = null;
  const ambientEntries: Array<[string, AudioLoader]> = [];
  const chimeEntries: Array<[string, AudioLoader]> = [];

  for (const [path, loader] of Object.entries(AUDIO_LOADERS)) {
    const filename = path.split('/').pop() ?? '';
    if (filename === 'ta-timepad.mp3') {
      timepadLoader = loader;
    } else if (filename === 'ta-bass.mp3') {
      bassLoader = loader;
    } else if (filename === 'ta-flash.mp3') {
      flashLoader = loader;
    } else if (/^ta-ambient-\d+\.mp3$/i.test(filename)) {
      ambientEntries.push([filename, loader]);
    } else if (/^ta\d+\.mp3$/i.test(filename)) {
      chimeEntries.push([filename, loader]);
    }
  }

  ambientEntries.sort((a, b) => a[0].localeCompare(b[0]));
  chimeEntries.sort((a, b) => a[0].localeCompare(b[0]));

  return {
    timepadLoader,
    bassLoader,
    flashLoader,
    ambientLoaders: ambientEntries.map(([, l]) => l),
    chimeLoaders: chimeEntries.map(([, l]) => l),
  };
}

export class TriangulosSoundEngine {
  private readonly catalog = resolveAudioCatalog();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timepadBus: GainNode | null = null;
  private bassGateGain: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private chimeBus: GainNode | null = null;

  private enabled = false;
  private pageHidden = false;

  // Loading & decoded buffer caches
  private loadPromise: Promise<void> | null = null;
  private flashBuffer: AudioBuffer | null = null;
  private ambientBuffers: AudioBuffer[] = [];
  private chimeBuffers: AudioBuffer[] = [];

  // Phase-locked 42s overlapping loops (ta-timepad & ta-bass)
  private loopAnchorTime = 0;
  private timepadLoop: OverlappingLoopState = {
    buffer: null,
    nextStartTime: 0,
    activeSources: new Set(),
    started: false,
  };
  private bassLoop: OverlappingLoopState = {
    buffer: null,
    nextStartTime: 0,
    activeSources: new Set(),
    started: false,
  };
  private schedulerTimer: number | null = null;
  private suspendTimer: number | null = null;

  // Zoom bass gate state (ta-bass smoothly fades in/out on manual zoom & Autopilot)
  private autopilotZoomActive = false;
  private engineZoomActive = false;
  private manualZoomHoldUntil = 0;
  private bassCurrentlyAudible = false;
  private bassReleaseTimer: number | null = null;

  // Musical pacing for triangle chimes (ta01–ta16)
  private recentChimeIndices: number[] = [];
  private lastChimeTimeMs = 0;
  private lastTapChimeTimeMs = 0;
  private hoverDistAccum = 0;
  private activeChimeSources = new Set<AudioBufferSourceNode>();

  // Polyphonic overlapping ambient swells on panning (ta-ambient-01..04)
  private lastAmbientIndex = -1;
  private lastAmbientTriggerMs = 0;
  private panDistAccum = 0;
  private panTriggeredInGesture = false;
  private activeAmbientVoices: ActiveAmbientVoice[] = [];

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Must be invoked directly from a user gesture (click / keydown) to satisfy
   * browser autoplay policies.
   */
  public setEnabled(nextEnabled: boolean): void {
    if (this.enabled === nextEnabled) return;
    this.enabled = nextEnabled;

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (nextEnabled) {
      this.ensureAudioGraph();
      if (!this.ctx || !this.masterGain) return;

      void this.ctx.resume().then(() => {
        if (!this.enabled || this.pageHidden) return;
        this.fadeMasterTo(0.92, 0.36);
        this.startScheduler();
        this.syncBassGate(true);
      });

      this.beginAssetLoad();
    } else {
      this.stopScheduler();
      if (this.ctx && this.masterGain) {
        this.fadeMasterTo(0.0001, 0.14);
        this.suspendTimer = window.setTimeout(() => {
          this.suspendTimer = null;
          if (!this.enabled && this.ctx && this.ctx.state === 'running') {
            void this.ctx.suspend();
          }
        }, 560);
      }
    }
  }

  public setPageHidden(hidden: boolean): void {
    if (this.pageHidden === hidden) return;
    this.pageHidden = hidden;

    if (!this.enabled || !this.ctx || !this.masterGain) return;

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (hidden) {
      this.stopScheduler();
      this.fadeMasterTo(0.0001, 0.1);
      this.suspendTimer = window.setTimeout(() => {
        this.suspendTimer = null;
        if (this.pageHidden && this.ctx && this.ctx.state === 'running') {
          void this.ctx.suspend();
        }
      }, 360);
    } else {
      void this.ctx.resume().then(() => {
        if (!this.enabled || this.pageHidden) return;
        this.fadeMasterTo(0.92, 0.3);
        this.startScheduler();
        this.syncBassGate(true);
      });
    }
  }

  /**
   * Sync Autopilot zoom state — ta-bass softly fades in during Autopilot zoom as well.
   */
  public setAutopilotActive(active: boolean): void {
    if (this.autopilotZoomActive === active) return;
    this.autopilotZoomActive = active;
    this.syncBassGate(false);
  }

  /**
   * Called from the render loop to keep ta-bass alive while queued zoom inertia is still gliding.
   */
  public setEngineZoomMoving(moving: boolean): void {
    if (this.engineZoomActive === moving) return;
    this.engineZoomActive = moving;
    this.syncBassGate(false);
  }

  /**
   * Called on discrete manual zoom actions (wheel, pinch, double-click, +/- buttons & keys).
   */
  public notifyManualZoom(holdMs = 460): void {
    const until = performance.now() + holdMs;
    if (until > this.manualZoomHoldUntil) {
      this.manualZoomHoldUntil = until;
    }
    this.syncBassGate(false);

    if (this.bassReleaseTimer !== null) {
      window.clearTimeout(this.bassReleaseTimer);
    }
    const waitMs = Math.max(40, this.manualZoomHoldUntil - performance.now() + 20);
    this.bassReleaseTimer = window.setTimeout(() => {
      this.bassReleaseTimer = null;
      this.syncBassGate(false);
    }, waitMs);
  }

  /**
   * Call when a drag/pan gesture starts or ends so each fresh pan can trigger cleanly.
   */
  public resetPanGesture(): void {
    this.panDistAccum = 0;
    this.panTriggeredInGesture = false;
  }

  /**
   * Called while dragging/panning the canvas.
   * Triggers a random ta-ambient-01..04 once meaningful drag motion occurs,
   * allowing multiple ambient swells to overlap softly across repeated pans.
   */
  public notifyPanMove(stepDistPx: number): void {
    if (!this.isAudibleNow() || this.ambientBuffers.length === 0) return;
    if (stepDistPx <= 0) return;

    this.panDistAccum += stepDistPx;
    const nowMs = performance.now();

    if (!this.panTriggeredInGesture) {
      if (this.panDistAccum >= 24 && nowMs - this.lastAmbientTriggerMs >= 1600) {
        this.panTriggeredInGesture = true;
        this.panDistAccum = 0;
        this.lastAmbientTriggerMs = nowMs;
        this.triggerAmbientVoice();
      }
    } else if (
      this.panDistAccum >= 260 &&
      nowMs - this.lastAmbientTriggerMs >= 4200
    ) {
      this.panDistAccum = 0;
      this.lastAmbientTriggerMs = nowMs;
      this.triggerAmbientVoice();
    }
  }

  /**
   * Immediate triangle distortion chime on click / tap pulse.
   */
  public playTriangleTap(normalizedX: number): void {
    if (!this.isAudibleNow() || this.chimeBuffers.length === 0) return;

    const nowMs = performance.now();
    if (nowMs - this.lastTapChimeTimeMs < 95) return;
    this.lastTapChimeTimeMs = nowMs;
    this.lastChimeTimeMs = nowMs;
    this.hoverDistAccum = 0;

    this.triggerChimeVoice(normalizedX, 0.56);
  }

  /**
   * Shimmering harmonic double-chime played when tapping an illuminated light triangle.
   */
  public playGlowingTriangleChime(normalizedX: number): void {
    if (!this.isAudibleNow() || this.chimeBuffers.length === 0) return;

    const nowMs = performance.now();
    this.lastTapChimeTimeMs = nowMs;
    this.lastChimeTimeMs = nowMs;
    this.hoverDistAccum = 0;

    const leftSpread = Math.max(0, Math.min(1, normalizedX - 0.14));
    const rightSpread = Math.max(0, Math.min(1, normalizedX + 0.14));
    this.triggerChimeVoice(leftSpread, 0.64);
    window.setTimeout(() => {
      if (this.isAudibleNow() && this.chimeBuffers.length > 0) {
        this.triggerChimeVoice(rightSpread, 0.48);
      }
    }, 95);
  }

  /**
   * Musically paced chimes as pointer or finger glides over and distorts triangles.
   */
  public notifyTriangleTouchMove(
    normalizedX: number,
    speedPxPerSec: number,
    stepDistPx: number
  ): void {
    if (!this.isAudibleNow() || this.chimeBuffers.length === 0) return;
    if (stepDistPx <= 0 || speedPxPerSec < 48) return;

    this.hoverDistAccum += stepDistPx;

    const nowMs = performance.now();
    const speedFactor = Math.min(1, Math.max(0, (speedPxPerSec - 60) / 720));
    const minCooldownMs = 420 - speedFactor * 180;
    const minTravelPx = 56 - speedFactor * 18;

    if (
      nowMs - this.lastChimeTimeMs >= minCooldownMs &&
      this.hoverDistAccum >= minTravelPx
    ) {
      this.lastChimeTimeMs = nowMs;
      this.hoverDistAccum = 0;
      const gain = 0.27 + speedFactor * 0.19;
      this.triggerChimeVoice(normalizedX, gain);
    }
  }

  /**
   * Plays `ta-flash` when the user creates a fresh composition via the "Neu" button.
   */
  public playRemixFlash(): void {
    if (!this.isAudibleNow() || !this.ctx || !this.masterGain || !this.flashBuffer) {
      return;
    }

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.flashBuffer;

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(FLASH_GAIN, now + 0.015);

    src.connect(voiceGain);
    voiceGain.connect(this.masterGain);
    this.activeChimeSources.add(src);
    src.onended = () => {
      this.activeChimeSources.delete(src);
      src.disconnect();
      voiceGain.disconnect();
    };
    src.start(now);
  }

  public dispose(): void {
    this.enabled = false;
    this.stopScheduler();

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.bassReleaseTimer !== null) {
      window.clearTimeout(this.bassReleaseTimer);
      this.bassReleaseTimer = null;
    }

    for (const s of this.timepadLoop.activeSources) {
      try {
        s.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    for (const s of this.bassLoop.activeSources) {
      try {
        s.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    for (const s of this.activeChimeSources) {
      try {
        s.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    for (const v of this.activeAmbientVoices) {
      try {
        v.source.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }

    this.timepadLoop.activeSources.clear();
    this.timepadLoop.buffer = null;
    this.timepadLoop.started = false;
    this.timepadLoop.nextStartTime = 0;

    this.bassLoop.activeSources.clear();
    this.bassLoop.buffer = null;
    this.bassLoop.started = false;
    this.bassLoop.nextStartTime = 0;

    this.activeChimeSources.clear();
    this.activeAmbientVoices = [];
    this.flashBuffer = null;
    this.ambientBuffers = [];
    this.chimeBuffers = [];
    this.loadPromise = null;
    this.loopAnchorTime = 0;
    this.manualZoomHoldUntil = 0;
    this.bassCurrentlyAudible = false;

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.timepadBus = null;
      this.bassGateGain = null;
      this.ambientBus = null;
      this.chimeBus = null;
    }
  }

  private isAudibleNow(): boolean {
    return (
      this.enabled &&
      !this.pageHidden &&
      this.ctx !== null &&
      this.ctx.state === 'running'
    );
  }

  private ensureAudioGraph(): void {
    if (this.ctx) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.24, ctx.currentTime);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    const timepadBus = ctx.createGain();
    timepadBus.gain.setValueAtTime(TIMEPAD_GAIN, ctx.currentTime);

    const bassGateGain = ctx.createGain();
    bassGateGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    const ambientBus = ctx.createGain();
    ambientBus.gain.setValueAtTime(AMBIENT_BUS_GAIN, ctx.currentTime);

    const chimeBus = ctx.createGain();
    chimeBus.gain.setValueAtTime(CHIME_BUS_GAIN, ctx.currentTime);

    timepadBus.connect(masterGain);
    bassGateGain.connect(masterGain);
    ambientBus.connect(masterGain);
    chimeBus.connect(masterGain);

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.timepadBus = timepadBus;
    this.bassGateGain = bassGateGain;
    this.ambientBus = ambientBus;
    this.chimeBus = chimeBus;
  }

  private fadeMasterTo(target: number, timeConstantSec: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const g = this.masterGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, g.value), now);
    g.setTargetAtTime(Math.max(0.0001, target), now, timeConstantSec);
  }

  private async loadAndDecode(loader: AudioLoader, attempt = 0): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const url = await loader();
      if (!this.ctx) return null;
      const res = await fetch(url);
      if (res.status === 429 && attempt < 2) {
        await new Promise((r) => window.setTimeout(r, 1400 * (attempt + 1)));
        return this.loadAndDecode(loader, attempt + 1);
      }
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (!this.ctx) return null;
      return await this.ctx.decodeAudioData(arr);
    } catch {
      if (attempt < 1 && this.ctx) {
        await new Promise((r) => window.setTimeout(r, 1400));
        return this.loadAndDecode(loader, attempt + 1);
      }
      return null;
    }
  }

  private async runStaggeredQueue<T>(
    items: T[],
    worker: (item: T) => Promise<void>,
    concurrency = 2,
    spacingMs = 110
  ): Promise<void> {
    let cursor = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (cursor < items.length) {
        if (!this.ctx) return;
        const idx = cursor++;
        await worker(items[idx]);
        if (spacingMs > 0 && cursor < items.length) {
          await new Promise((r) => window.setTimeout(r, spacingMs));
        }
      }
    });
    await Promise.all(runners);
  }

  private beginAssetLoad(): void {
    if (this.loadPromise || !this.ctx) return;

    this.loadPromise = (async () => {
      // Priority 1: Decode background timepad & zoom bass first (2 requests max -> zero burst!)
      const [padBuf, bassBuf] = await Promise.all([
        this.catalog.timepadLoader
          ? this.loadAndDecode(this.catalog.timepadLoader)
          : Promise.resolve(null),
        this.catalog.bassLoader
          ? this.loadAndDecode(this.catalog.bassLoader)
          : Promise.resolve(null),
      ]);

      if (!this.ctx) return;

      if (padBuf) {
        this.timepadLoop.buffer = padBuf;
      }
      if (bassBuf) {
        this.bassLoop.buffer = bassBuf;
      }
      if (this.enabled && !this.pageHidden) {
        this.scheduleLoops();
        this.syncBassGate(true);
      }

      // Priority 2: Lazily stream remaining audio assets (max 2 concurrent) so rate limits
      // are never triggered, making each chime/ambient usable as soon as it finishes decoding.
      const tasks: Array<{ kind: 'flash' | 'ambient' | 'chime'; loader: AudioLoader }> = [];
      if (this.catalog.flashLoader) {
        tasks.push({ kind: 'flash', loader: this.catalog.flashLoader });
      }
      const maxLen = Math.max(
        this.catalog.ambientLoaders.length,
        this.catalog.chimeLoaders.length
      );
      for (let i = 0; i < maxLen; i++) {
        if (i < this.catalog.chimeLoaders.length) {
          tasks.push({ kind: 'chime', loader: this.catalog.chimeLoaders[i] });
        }
        if (i < this.catalog.ambientLoaders.length) {
          tasks.push({ kind: 'ambient', loader: this.catalog.ambientLoaders[i] });
        }
      }

      await this.runStaggeredQueue(
        tasks,
        async (task) => {
          const buf = await this.loadAndDecode(task.loader);
          if (!buf || !this.ctx) return;
          if (task.kind === 'flash') {
            this.flashBuffer = buf;
          } else if (task.kind === 'ambient') {
            this.ambientBuffers.push(buf);
          } else {
            this.chimeBuffers.push(buf);
          }
        },
        2,
        110
      );
    })();
  }

  private startScheduler(): void {
    if (this.schedulerTimer !== null) return;
    this.scheduleLoops();
    this.schedulerTimer = window.setInterval(() => {
      this.scheduleLoops();
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  /**
   * Sample-accurate 42.0-second overlapping loop scheduler.
   * Each triggered source plays its complete buffer (including ta-timepad's 5s tail
   * from second 42 to 47) while the next instance starts cleanly at exact +42.000s.
   */
  private scheduleLoops(): void {
    if (!this.ctx || !this.enabled || this.pageHidden) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;

    if (this.loopAnchorTime === 0 && (this.timepadLoop.buffer || this.bassLoop.buffer)) {
      this.loopAnchorTime = now + 0.06;
    }

    if (this.timepadLoop.buffer && this.timepadBus) {
      this.stepOverlappingLoop(this.timepadLoop, this.timepadBus, now);
    }
    if (this.bassLoop.buffer && this.bassGateGain) {
      this.stepOverlappingLoop(this.bassLoop, this.bassGateGain, now);
    }
  }

  private stepOverlappingLoop(
    loop: OverlappingLoopState,
    dest: AudioNode,
    now: number
  ): void {
    if (!this.ctx || !loop.buffer) return;

    if (!loop.started) {
      loop.started = true;
      const elapsedSinceAnchor = now - this.loopAnchorTime;

      if (elapsedSinceAnchor <= 0.15) {
        loop.nextStartTime = Math.max(now + 0.03, this.loopAnchorTime);
      } else {
        const cycleOffset = elapsedSinceAnchor % LOOP_INTERVAL_SEC;
        const remainingInCycle = LOOP_INTERVAL_SEC - cycleOffset;
        if (cycleOffset < loop.buffer.duration - 0.5) {
          this.spawnLoopSource(loop, dest, now + 0.03, cycleOffset);
        }
        loop.nextStartTime = now + 0.03 + remainingInCycle;
      }
    }

    if (loop.nextStartTime < now - 0.25) {
      const missedCycles = Math.ceil((now - loop.nextStartTime) / LOOP_INTERVAL_SEC);
      loop.nextStartTime += missedCycles * LOOP_INTERVAL_SEC;
    }

    while (loop.nextStartTime < now + SCHEDULE_LOOKAHEAD_SEC) {
      this.spawnLoopSource(loop, dest, loop.nextStartTime, 0);
      loop.nextStartTime += LOOP_INTERVAL_SEC;
    }
  }

  private spawnLoopSource(
    loop: OverlappingLoopState,
    dest: AudioNode,
    startTime: number,
    offsetSec: number
  ): void {
    if (!this.ctx || !loop.buffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = loop.buffer;
    src.connect(dest);
    loop.activeSources.add(src);
    src.onended = () => {
      loop.activeSources.delete(src);
      src.disconnect();
    };
    src.start(startTime, offsetSec);
  }

  private syncBassGate(forceApply: boolean): void {
    const shouldPlayBass =
      this.autopilotZoomActive ||
      this.engineZoomActive ||
      performance.now() < this.manualZoomHoldUntil;

    if (!forceApply && shouldPlayBass === this.bassCurrentlyAudible) {
      return;
    }
    this.bassCurrentlyAudible = shouldPlayBass;

    if (!this.ctx || !this.bassGateGain) return;

    const now = this.ctx.currentTime;
    const g = this.bassGateGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, g.value), now);

    if (shouldPlayBass) {
      // Smooth warm swell in (~0.85s perceived ramp)
      g.setTargetAtTime(BASS_ACTIVE_GAIN, now, 0.28);
    } else {
      // Gentle, natural fade-out when zoom stops (~1.5s perceived tail)
      g.setTargetAtTime(0.0001, now, 0.48);
    }
  }

  private pickChimeIndex(): number {
    const count = this.chimeBuffers.length;
    if (count <= 1) return 0;

    const historyLimit = Math.min(3, count - 1);
    let idx = Math.floor(Math.random() * count);
    let attempts = 0;
    while (this.recentChimeIndices.includes(idx) && attempts < 10) {
      idx = Math.floor(Math.random() * count);
      attempts += 1;
    }

    this.recentChimeIndices.push(idx);
    if (this.recentChimeIndices.length > historyLimit) {
      this.recentChimeIndices.shift();
    }
    return idx;
  }

  private triggerChimeVoice(normalizedX: number, targetGain: number): void {
    if (!this.ctx || !this.chimeBus) return;
    if (this.activeChimeSources.size >= MAX_CHIME_VOICES) return;

    const buf = this.chimeBuffers[this.pickChimeIndex()];
    if (!buf) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(targetGain, now + 0.014);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      const pan = Math.max(-0.62, Math.min(0.62, (normalizedX - 0.5) * 1.1));
      panner.pan.setValueAtTime(pan, now);
      src.connect(voiceGain);
      voiceGain.connect(panner);
      panner.connect(this.chimeBus);
      src.onended = () => {
        this.activeChimeSources.delete(src);
        src.disconnect();
        voiceGain.disconnect();
        panner.disconnect();
      };
    } else {
      src.connect(voiceGain);
      voiceGain.connect(this.chimeBus);
      src.onended = () => {
        this.activeChimeSources.delete(src);
        src.disconnect();
        voiceGain.disconnect();
      };
    }

    this.activeChimeSources.add(src);
    src.start(now);
  }

  private pickAmbientIndex(): number {
    const count = this.ambientBuffers.length;
    if (count <= 1) return 0;

    let idx = Math.floor(Math.random() * count);
    if (idx === this.lastAmbientIndex) {
      idx = (idx + 1 + Math.floor(Math.random() * (count - 1))) % count;
    }
    this.lastAmbientIndex = idx;
    return idx;
  }

  private triggerAmbientVoice(): void {
    if (!this.ctx || !this.ambientBus) return;
    const buf = this.ambientBuffers[this.pickAmbientIndex()];
    if (!buf) return;

    const now = this.ctx.currentTime;

    while (this.activeAmbientVoices.length >= MAX_AMBIENT_VOICES) {
      const oldest = this.activeAmbientVoices.shift();
      if (oldest) {
        const og = oldest.gain.gain;
        og.cancelScheduledValues(now);
        og.setValueAtTime(Math.max(0.0001, og.value), now);
        og.setTargetAtTime(0.0001, now, 0.45);
        try {
          oldest.source.stop(now + 1.8);
        } catch {
          // Ignore if already ended
        }
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const overlapScale = this.activeAmbientVoices.length >= 2 ? 0.82 : 1.0;
    const targetGain = AMBIENT_VOICE_GAIN * overlapScale;

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.setTargetAtTime(targetGain, now, 0.22);

    src.connect(voiceGain);
    voiceGain.connect(this.ambientBus);

    const entry: ActiveAmbientVoice = { source: src, gain: voiceGain };
    this.activeAmbientVoices.push(entry);

    src.onended = () => {
      const idx = this.activeAmbientVoices.indexOf(entry);
      if (idx !== -1) {
        this.activeAmbientVoices.splice(idx, 1);
      }
      src.disconnect();
      voiceGain.disconnect();
    };

    src.start(now);
  }
}

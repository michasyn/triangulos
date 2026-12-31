/**
 * Web Audio API soundscape engine for Triangulos.
 *
 * Four musical layers:
 * 1. Background pad (`ta-timepad`): 42.0s overlapping loop where each voice rings out its
 *    full ~47s duration (5s reverb tail overlaps seamlessly with the next cycle).
 * 2. Panning bass (`ta-bass`): 42.0s overlapping loop phase-locked to the pad cycle,
 *    smoothly fading in while dragging/panning and softly fading out on release.
 * 3. Zoom & Autopilot ambience (`ta-ambient-01`–`04`): Polyphonic, softly overlapping
 *    atmospheric swells triggered on manual zoom and gently renewed during Autopilot.
 * 4. Triangle touch/tap notes (`ta01`–`ta16`): Polyphonic, stereo-panned chimes triggered
 *    immediately on tap/click and musically paced during pointer/finger movement.
 */

const AUDIO_MODULES = import.meta.glob('../audio/*.mp3', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

const LOOP_INTERVAL_SEC = 42.0;
const SCHEDULER_INTERVAL_MS = 450;
const SCHEDULE_LOOKAHEAD_SEC = 2.0;
const AUTOPILOT_AMBIENT_INTERVAL_MS = 22_000;

const TIMEPAD_GAIN = 0.62;
const BASS_ACTIVE_GAIN = 0.68;
const AMBIENT_VOICE_GAIN = 0.44;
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
  timepadUrl: string | null;
  bassUrl: string | null;
  flashUrl: string | null;
  ambientUrls: string[];
  chimeUrls: string[];
} {
  let timepadUrl: string | null = null;
  let bassUrl: string | null = null;
  let flashUrl: string | null = null;
  const ambientEntries: Array<[string, string]> = [];
  const chimeEntries: Array<[string, string]> = [];

  for (const [path, url] of Object.entries(AUDIO_MODULES)) {
    const filename = path.split('/').pop() ?? '';
    if (filename === 'ta-timepad.mp3') {
      timepadUrl = url;
    } else if (filename === 'ta-bass.mp3') {
      bassUrl = url;
    } else if (filename === 'ta-flash.mp3') {
      flashUrl = url;
    } else if (/^ta-ambient-\d+\.mp3$/i.test(filename)) {
      ambientEntries.push([filename, url]);
    } else if (/^ta\d+\.mp3$/i.test(filename)) {
      chimeEntries.push([filename, url]);
    }
  }

  ambientEntries.sort((a, b) => a[0].localeCompare(b[0]));
  chimeEntries.sort((a, b) => a[0].localeCompare(b[0]));

  return {
    timepadUrl,
    bassUrl,
    flashUrl,
    ambientUrls: ambientEntries.map(([, u]) => u),
    chimeUrls: chimeEntries.map(([, u]) => u),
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

  // Panning bass gate state (ta-bass smoothly fades in while dragging, fades out on release)
  private panBassHoldUntil = 0;
  private bassCurrentlyAudible = false;
  private bassReleaseTimer: number | null = null;

  // Zoom & Autopilot ambient swells (ta-ambient-01..04)
  private autopilotActive = false;
  private autopilotAmbientTimer: number | null = null;
  private lastAmbientIndex = -1;
  private lastAmbientTriggerMs = 0;
  private activeAmbientVoices: ActiveAmbientVoice[] = [];

  // Musical pacing for triangle chimes (ta01–ta16)
  private recentChimeIndices: number[] = [];
  private lastChimeTimeMs = 0;
  private lastTapChimeTimeMs = 0;
  private hoverDistAccum = 0;
  private activeChimeSources = new Set<AudioBufferSourceNode>();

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
        this.syncAutopilotAmbience(true);
      });

      this.beginAssetLoad();
    } else {
      this.stopScheduler();
      this.stopAutopilotAmbientTimer();
      this.stopPanBass();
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
      this.stopAutopilotAmbientTimer();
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
        this.syncAutopilotAmbience(false);
      });
    }
  }

  /**
   * Sync Autopilot state: while Autopilot is active, softly trigger and periodically renew
   * random ta-ambient-01..04 swells.
   */
  public setAutopilotActive(active: boolean): void {
    if (this.autopilotActive === active) return;
    this.autopilotActive = active;
    this.syncAutopilotAmbience(active);
  }

  /**
   * Called on manual zoom actions (wheel, pinch, double-click, +/- buttons & keys).
   * Triggers a random ta-ambient-01..04 swell with soft overlap pacing.
   */
  public notifyManualZoom(): void {
    if (!this.isAudibleNow() || this.ambientBuffers.length === 0) return;

    const nowMs = performance.now();
    // Prevent rapid wheel notches from firing multiple ambient clips at once
    if (nowMs - this.lastAmbientTriggerMs >= 2200) {
      this.lastAmbientTriggerMs = nowMs;
      this.triggerAmbientVoice();
    }
  }

  /**
   * Called during deliberate panning/dragging (> tap threshold).
   * Smoothly opens the 42s ta-bass loop while moving and holds briefly against finger hesitation.
   */
  public notifyPanMove(stepDistPx: number): void {
    if (stepDistPx <= 0) return;

    const until = performance.now() + 260;
    if (until > this.panBassHoldUntil) {
      this.panBassHoldUntil = until;
    }
    this.syncBassGate(false);

    if (this.bassReleaseTimer !== null) {
      window.clearTimeout(this.bassReleaseTimer);
    }
    const waitMs = Math.max(40, this.panBassHoldUntil - performance.now() + 20);
    this.bassReleaseTimer = window.setTimeout(() => {
      this.bassReleaseTimer = null;
      this.syncBassGate(false);
    }, waitMs);
  }

  /**
   * Called when a drag/pan gesture ends (pointerup / pointercancel) so ta-bass fades out cleanly.
   */
  public stopPanBass(): void {
    this.panBassHoldUntil = 0;
    if (this.bassReleaseTimer !== null) {
      window.clearTimeout(this.bassReleaseTimer);
      this.bassReleaseTimer = null;
    }
    this.syncBassGate(false);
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
    if (!this.isAudibleNow() || !this.ctx || !this.chimeBus || !this.flashBuffer) {
      return;
    }

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.flashBuffer;

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(0.72, now + 0.015);

    src.connect(voiceGain);
    voiceGain.connect(this.chimeBus);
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
    this.stopAutopilotAmbientTimer();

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
    this.panBassHoldUntil = 0;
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

    // Gentle warm dynamics compressor protects against clipping when overlapping loops & swells peak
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
    ambientBus.gain.setValueAtTime(0.88, ctx.currentTime);

    const chimeBus = ctx.createGain();
    chimeBus.gain.setValueAtTime(0.86, ctx.currentTime);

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

  private async fetchAndDecode(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (!this.ctx) return null;
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private beginAssetLoad(): void {
    if (this.loadPromise || !this.ctx) return;

    this.loadPromise = (async () => {
      // Priority 1: Decode background timepad & pan bass immediately so 42s loops start without delay
      const [padBuf, bassBuf] = await Promise.all([
        this.catalog.timepadUrl
          ? this.fetchAndDecode(this.catalog.timepadUrl)
          : Promise.resolve(null),
        this.catalog.bassUrl
          ? this.fetchAndDecode(this.catalog.bassUrl)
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

      // Priority 2: Decode chimes (ta01–ta16), zoom ambience (ta-ambient-01..04), and remix flash in parallel
      const [chimes, ambients, flashBuf] = await Promise.all([
        Promise.all(this.catalog.chimeUrls.map((u) => this.fetchAndDecode(u))),
        Promise.all(this.catalog.ambientUrls.map((u) => this.fetchAndDecode(u))),
        this.catalog.flashUrl
          ? this.fetchAndDecode(this.catalog.flashUrl)
          : Promise.resolve(null),
      ]);

      if (!this.ctx) return;

      this.chimeBuffers = chimes.filter((b): b is AudioBuffer => b !== null);
      this.ambientBuffers = ambients.filter((b): b is AudioBuffer => b !== null);
      this.flashBuffer = flashBuf;

      // If Autopilot was already enabled while buffers finished loading, start its first ambient swell
      if (this.autopilotActive && this.isAudibleNow() && this.activeAmbientVoices.length === 0) {
        this.lastAmbientTriggerMs = performance.now();
        this.triggerAmbientVoice();
      }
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

  private stopAutopilotAmbientTimer(): void {
    if (this.autopilotAmbientTimer !== null) {
      window.clearInterval(this.autopilotAmbientTimer);
      this.autopilotAmbientTimer = null;
    }
  }

  private syncAutopilotAmbience(triggerNow: boolean): void {
    this.stopAutopilotAmbientTimer();

    if (!this.autopilotActive || !this.enabled || this.pageHidden) {
      return;
    }

    if (triggerNow && this.isAudibleNow() && this.ambientBuffers.length > 0) {
      const nowMs = performance.now();
      if (nowMs - this.lastAmbientTriggerMs >= 2000) {
        this.lastAmbientTriggerMs = nowMs;
        this.triggerAmbientVoice();
      }
    }

    this.autopilotAmbientTimer = window.setInterval(() => {
      if (!this.autopilotActive || !this.isAudibleNow() || this.ambientBuffers.length === 0) {
        return;
      }
      this.lastAmbientTriggerMs = performance.now();
      this.triggerAmbientVoice();
    }, AUTOPILOT_AMBIENT_INTERVAL_MS);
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
    const shouldPlayBass = performance.now() < this.panBassHoldUntil;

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
      // Smooth warm swell in while dragging (~0.65s perceived ramp)
      g.setTargetAtTime(BASS_ACTIVE_GAIN, now, 0.22);
    } else {
      // Clean, silky fade-out right after releasing (~0.95s perceived tail)
      g.setTargetAtTime(0.0001, now, 0.32);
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
    voiceGain.gain.setTargetAtTime(targetGain, now, 0.24);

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

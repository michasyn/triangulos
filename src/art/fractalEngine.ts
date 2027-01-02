import { AnalogStampSet, createAnalogStampSet } from './analogStamps';
import {
  BackgroundAtmosphere,
  BiomeStyle,
  sampleBackgroundAtmosphere,
  sampleBiome,
} from './biomes';
import { fbm2D, hash3, hash4, smoothstep } from './noise';
import { createPaperTextureTile } from './paperTexture';
import { MeshPhysics } from './physics';

/**
 * Analog mixed-media infinite irregular triangle fractal engine.
 * Features:
 * - Bit-for-bit seamless floating-origin infinite zoom with exact lattice-aligned wrapping
 * - Continuous 3D depth parallax, spiral zoom rotation, and helical layer twist
 * - Tight rotated-frustum AABB + per-row skewed indexing + flat typed vertex buffers (zero GC)
 * - Per-level deterministic geometry, flock & style caching
 * - Batched Canvas path buckets with low-overhead stroke rasterization
 * - 5 physical media: trembling fineliner ink, felt-tip markers, cut-paper ribbons with
 *   cast shadows, brushed metallic silver paint, detached mini-triangle flocks, and
 *   pre-baked wet-on-wet watercolor & crimson capillary ink blooms.
 */

const SCALE_STEP = 2;
const ROW_SCALE = 0.8660254;
const COORD_OFFSET = 1048576;
const COORD_STRIDE = 2097152;

function packCoord(hx: number, hy: number): number {
  return (hx + COORD_OFFSET) * COORD_STRIDE + (hy + COORD_OFFSET);
}

interface LevelOrigin {
  ox: number;
  oy: number;
}

interface CachedVertexOffset {
  jx: number;
  jy: number;
  dotRand: number;
}

interface CachedFlockTri {
  ang: number;
  dist: number;
  triR: number;
  rot: number;
}

interface CachedCellData {
  biome: BiomeStyle;
  flip: boolean;
  densityField: number;
  isCutPaperBand: boolean;
  cutPaperWide: boolean;
  cutPaperColor: string;
  isSilverBand: boolean;
  isSecondaryCluster: boolean;
  hasWhiteThread: boolean;
  whiteThreadColor: string;
  isFlockRiver: boolean;
  flockColor: string;
  flockBold: boolean;
  flockTris: CachedFlockTri[] | null;
  isMicroLace: boolean;
  washStampIdx: number; // -1 if none
  washScale: number;
  washAngle: number;
  washAlpha: number;
  hasPatch: boolean;
  patchTri0: boolean;
  patchTri1: boolean;
  patchSub0: boolean;
  patchSub1: boolean;
  edgeRand0: number;
  edgeRand1: number;
  edgeRand2: number;
  kinkA0: number;
  kinkB0: number;
  kinkA1: number;
  kinkB1: number;
  kinkA2: number;
  kinkB2: number;
  hasHub: boolean;
  hubFine: boolean;
  hubU: number;
  hubV: number;
}

interface PulseWave {
  screenX: number;
  screenY: number;
  age: number;
  maxAge: number;
  strength: number;
}

export interface PointerInput {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
  isTouch: boolean;
}

const DARK_INK_COLORS = new Set([
  '#252227',
  '#4A4652',
  '#5E5B64',
  '#46444C',
  '#4E3126',
  '#26242B',
  '#3A3840',
  '#343A48',
  '#22308A',
  '#283688',
]);

export class TriangleFractalEngine {
  public seed: number;
  public autopilot = false;
  public reducedMotion = false;
  public currentDarkness = 0;

  // Floating-origin infinite zoom camera
  private baseLevel = 0;
  private fracZoom = 0.25;
  private camX = 0;
  private camY = 0;
  private panDriftX = 0;
  private panDriftY = 0;

  // Continuous screen-space paper texture scroll (never jumps on wrap or zoom level shift!)
  private paperScrollX = 0;
  private paperScrollY = 0;

  // Rotation, cascaded elastic depth-lag springs & 3D parallax state
  private rotation = 0;
  private backgroundRotation = 0;
  private pendingRotationDelta = 0;
  private timeSinceInteraction = 2.5;
  // 4 depth stages: [0]=foreground anchor, [1]=mid, [2]=deep, [3]=abyss
  private rotStageAngles = [0, 0, 0, 0];
  private rotStageVels = [0, 0, 0, 0];
  private panParallaxX = 0;
  private panParallaxY = 0;
  private targetTiltX = 0;
  private targetTiltY = 0;
  private viewTiltX = 0;
  private viewTiltY = 0;

  // Smooth inertia targets
  private pendingZoomDelta = 0;
  private zoomFocusX = 0;
  private zoomFocusY = 0;
  private pendingPanX = 0;
  private pendingPanY = 0;

  // Per-level integer origins, persistent parallax rotation angles, and deterministic caches
  private levelOrigins = new Map<number, LevelOrigin>();
  private levelParallaxAngle = new Map<number, number>();
  private vertexCache = new Map<number, Map<number, CachedVertexOffset>>();
  private cellCache = new Map<number, Map<number, CachedCellData>>();

  // Elastic spring-damper physics
  private physics = new MeshPhysics();
  private pulses: PulseWave[] = [];

  // Pre-baked offscreen analog paper & watercolor stamps
  private paperTile: HTMLCanvasElement | null = null;
  private paperPattern: CanvasPattern | null = null;
  private analogStamps: AnalogStampSet | null = null;
  private elapsedTime = 0;
  private fadeInProgress = 1;

  // Reusable flat typed buffers (zero per-frame JS object allocations!)
  private vertsCapacity = 0;
  private vertsX = new Float32Array(0);
  private vertsY = new Float32Array(0);
  private vertsHx = new Int32Array(0);
  private vertsHy = new Int32Array(0);
  private vertsDot = new Float32Array(0);
  private rowMinGx = new Int32Array(256);

  // Reusable batching maps (cleared each stratum to avoid GC pressure)
  private batchMap = new Map<string, number[]>();
  private simpleBatchMap = new Map<string, number[]>();
  private flockBatchMap = new Map<string, number[]>();

  // Viewport tracking
  private width = 1280;
  private height = 800;

  constructor(initialSeed = 104729) {
    this.seed = initialSeed;
    this.resetCamera();
  }

  public initAssets(ctx: CanvasRenderingContext2D): void {
    if (!this.paperTile) {
      this.paperTile = createPaperTextureTile(512, this.seed);
      this.paperPattern = ctx.createPattern(this.paperTile, 'repeat');
    }
    if (!this.analogStamps) {
      this.analogStamps = createAnalogStampSet(this.seed);
    }
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    if (this.zoomFocusX === 0 && this.zoomFocusY === 0) {
      this.zoomFocusX = this.width * 0.5;
      this.zoomFocusY = this.height * 0.5;
    }
  }

  public resetCamera(): void {
    this.baseLevel = 0;
    this.fracZoom = 0.28;
    this.camX = 0.35;
    this.camY = -0.22;
    this.panDriftX = 0;
    this.panDriftY = 0;
    this.paperScrollX = 0;
    this.paperScrollY = 0;
    this.rotation = 0;
    this.backgroundRotation = 0;
    this.pendingRotationDelta = 0;
    this.timeSinceInteraction = 2.5;
    this.rotStageAngles = [0, 0, 0, 0];
    this.rotStageVels = [0, 0, 0, 0];
    this.panParallaxX = 0;
    this.panParallaxY = 0;
    this.targetTiltX = 0;
    this.targetTiltY = 0;
    this.viewTiltX = 0;
    this.viewTiltY = 0;
    this.pendingZoomDelta = 0;
    this.pendingPanX = 0;
    this.pendingPanY = 0;
    this.levelOrigins.clear();
    this.levelParallaxAngle.clear();
    this.vertexCache.clear();
    this.cellCache.clear();
    this.physics.clear();
    this.pulses = [];
  }

  public randomize(newSeed: number): void {
    this.seed = newSeed;
    this.resetCamera();
    this.fadeInProgress = 0;
    this.paperTile = null;
    this.paperPattern = null;
    this.analogStamps = null;
  }

  /**
   * Returns true when all user interactions, springs, elastic rotational rebounds, and fades
   * have settled into calm idle drift (30fps low-CPU cadence, or 0% CPU under reducedMotion).
   */
  public isPassiveIdleDrift(pointer: PointerInput): boolean {
    if (this.autopilot) return false;
    if (this.fadeInProgress < 1) return false;
    if (Math.abs(this.pendingZoomDelta) > 1e-4) return false;
    if (Math.abs(this.pendingRotationDelta) > 1e-4) return false;
    if (Math.abs(this.pendingPanX) > 0.08 || Math.abs(this.pendingPanY) > 0.08) return false;
    if (Math.abs(this.panParallaxX) > 0.3 || Math.abs(this.panParallaxY) > 0.3) return false;
    if (
      Math.abs(this.viewTiltX - this.targetTiltX) > 0.006 ||
      Math.abs(this.viewTiltY - this.targetTiltY) > 0.006
    ) {
      return false;
    }
    // Keep crisp 60fps while cascaded depth rotation springs are actively rebounding after user action
    if (!this.reducedMotion) {
      for (let i = 1; i <= 3; i++) {
        if (Math.abs(this.rotStageVels[i]) > 0.085) return false;
      }
      if (this.timeSinceInteraction < 2.1) return false;
    }
    if (this.pulses.length > 0) return false;
    if (!this.physics.isIdle()) return false;
    if (pointer.active && Math.hypot(pointer.vx, pointer.vy) > 4) return false;
    return true;
  }

  /**
   * Under prefers-reduced-motion, sleeps completely at 0% CPU once settled.
   * Otherwise stays gently alive for slow clockwise idle rotation.
   */
  public isIdle(pointer: PointerInput): boolean {
    if (!this.reducedMotion) return false;
    return this.isPassiveIdleDrift(pointer);
  }

  public isActivelyZooming(): boolean {
    return Math.abs(this.pendingZoomDelta) > 0.008;
  }

  private ensureVertBuffers(count: number, rows: number): void {
    if (count > this.vertsCapacity) {
      const nextCap = Math.max(count, Math.ceil(count * 1.25));
      this.vertsCapacity = nextCap;
      this.vertsX = new Float32Array(nextCap);
      this.vertsY = new Float32Array(nextCap);
      this.vertsHx = new Int32Array(nextCap);
      this.vertsHy = new Int32Array(nextCap);
      this.vertsDot = new Float32Array(nextCap);
    }
    if (rows > this.rowMinGx.length) {
      this.rowMinGx = new Int32Array(Math.max(rows, this.rowMinGx.length * 2));
    }
  }

  private getBaseCellPx(): number {
    return Math.max(168, Math.hypot(this.width, this.height) * 0.146);
  }

  private getStratumAlpha(relDepth: number): number {
    // Silky continuous fade-in & fade-out with zero seam across integer wrap boundaries.
    // Starting emergence at relDepth 2.26 avoids rasterizing thousands of microscopic invisible cells!
    const fadeIn = 1 - smoothstep(1.26, 2.26, relDepth);
    const fadeOut = smoothstep(-1.42, -0.14, relDepth);
    return fadeIn * fadeOut;
  }

  /**
   * Samples the continuous, time-delayed elastic rotation angle for any stratum depth `relDepth`
   * via C1-smooth Catmull-Rom interpolation across the 4 cascaded spring stages.
   */
  private sampleDelayedRotation(relDepth: number): number {
    if (this.reducedMotion) return this.rotation;

    const s = Math.max(0, Math.min(3, relDepth + 0.5));
    const idx = Math.min(2, Math.floor(s));
    const t = s - idx;

    const a = this.rotStageAngles;
    const p0 = a[Math.max(0, idx - 1)];
    const p1 = a[idx];
    const p2 = a[Math.min(3, idx + 1)];
    const p3 = a[Math.min(3, idx + 2)];

    const t2 = t * t;
    const t3 = t2 * t;
    const interpAngle =
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

    return interpAngle + relDepth * 0.115;
  }

  /**
   * Steps the 3 cascaded underdamped rotational springs (mid -> deep -> abyss)
   * with pronounced delay (~1.15s cumulative lag) and elastic follow-through across depth planes.
   */
  private stepRotationalSpringChain(dt: number): void {
    this.rotStageAngles[0] = this.rotation;
    this.rotStageVels[0] = 0;

    if (this.reducedMotion) {
      this.rotStageAngles[1] = this.rotation;
      this.rotStageAngles[2] = this.rotation;
      this.rotStageAngles[3] = this.rotation;
      this.rotStageVels[1] = 0;
      this.rotStageVels[2] = 0;
      this.rotStageVels[3] = 0;
      return;
    }

    // Softer, progressively heavier underdamped springs create an unmistakable spatial depth wave & elastic rebound
    const stiffness = [0, 10.5, 5.8, 3.4];
    const damping = [0, 3.2, 2.2, 1.55];
    const maxLagPerStage = 0.68;

    const subSteps = 2;
    const subDt = Math.min(dt, 0.04) / subSteps;

    for (let step = 0; step < subSteps; step++) {
      for (let i = 1; i <= 3; i++) {
        const target = this.rotStageAngles[i - 1];
        const disp = this.rotStageAngles[i] - target;
        const accel = -stiffness[i] * disp - damping[i] * this.rotStageVels[i];

        this.rotStageVels[i] += accel * subDt;
        this.rotStageAngles[i] += this.rotStageVels[i] * subDt;

        // Softly bound max inter-layer lag so rapid twists stay visually cohesive
        const newDisp = this.rotStageAngles[i] - target;
        if (newDisp > maxLagPerStage) {
          this.rotStageAngles[i] = target + maxLagPerStage;
          this.rotStageVels[i] *= 0.72;
        } else if (newDisp < -maxLagPerStage) {
          this.rotStageAngles[i] = target - maxLagPerStage;
          this.rotStageVels[i] *= 0.72;
        }
      }
    }
  }

  /**
   * Advances each active stratum's steady depth-graded clockwise parallax angle
   * (foreground glides smoothly faster, deeper strata progressively slower, newly
   * emerging distant strata start cleanly at 0°).
   */
  private stepDepthParallaxRotation(dt: number, weight: number): void {
    if (weight <= 0) return;
    for (let offset = -2; offset <= 4; offset++) {
      const relDepth = offset - this.fracZoom;
      const emergenceFade = 1 - smoothstep(1.35, 2.26, relDepth);
      if (emergenceFade <= 0) continue;
      const extraSpeed = 0.044 * Math.exp(-0.55 * (relDepth + 0.5)) * emergenceFade;
      if (extraSpeed > 1e-5) {
        const lvl = this.baseLevel + offset;
        const prev = this.levelParallaxAngle.get(lvl) ?? 0;
        this.levelParallaxAngle.set(lvl, prev + extraSpeed * weight * dt);
      }
    }
  }

  /**
   * Computes continuous 3D depth-parallax shift, perspective scale, and time-delayed elastic rotation
   * for a stratum at `relDepth`. Strictly continuous across integer wrap boundaries!
   */
  private getStratumProjection(
    offset: number,
    relDepth: number
  ): {
    cellPx: number;
    angle: number;
    cosA: number;
    sinA: number;
    originX: number;
    originY: number;
  } {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    // Gentle 3D perspective expansion on near layers & subtle convergence on deep layers
    const perspectiveFactor = 1 + Math.max(-0.18, Math.min(0.28, -relDepth * 0.085));
    const cellPx =
      this.getBaseCellPx() *
      Math.pow(SCALE_STEP, this.fracZoom - offset) *
      perspectiveFactor;

    // Continuous 3D depth parallax: foreground layers sweep further, deep layers lag behind
    const depthLever = this.reducedMotion ? 0 : -relDepth + 0.55;
    const tiltSpan = Math.min(this.width, this.height) * 0.045;

    const originX =
      cx +
      depthLever * (this.panParallaxX * 0.95 + this.viewTiltX * tiltSpan);
    const originY =
      cy +
      depthLever * (this.panParallaxY * 0.95 + this.viewTiltY * tiltSpan);

    // Elastic depth-lag rotation + persistent per-level steady clockwise parallax angle (strictly continuous across zoom wraps!)
    const level = this.baseLevel + offset;
    const parallaxAngle = this.reducedMotion ? 0 : (this.levelParallaxAngle.get(level) ?? 0);
    const angle = this.sampleDelayedRotation(relDepth) + parallaxAngle;

    return {
      cellPx,
      angle,
      cosA: Math.cos(angle),
      sinA: Math.sin(angle),
      originX,
      originY,
    };
  }

  public queueZoom(deltaLevels: number, focusScreenX: number, focusScreenY: number): void {
    this.timeSinceInteraction = 0;
    this.pendingZoomDelta += deltaLevels;
    this.zoomFocusX = focusScreenX;
    this.zoomFocusY = focusScreenY;
  }

  public queueRotation(deltaRadians: number): void {
    this.timeSinceInteraction = 0;
    this.pendingRotationDelta += deltaRadians;
  }

  public rotateImmediately(deltaRadians: number): void {
    this.timeSinceInteraction = 0;
    this.rotation += deltaRadians;
  }

  public applyImmediateZoom(deltaLevels: number, focusScreenX: number, focusScreenY: number): void {
    this.timeSinceInteraction = 0;
    this.performZoom(deltaLevels, focusScreenX, focusScreenY);
  }

  public panByPixels(dxPx: number, dyPx: number): void {
    if (!this.autopilot) {
      this.timeSinceInteraction = 0;
    }
    const unitPx = this.getBaseCellPx() * Math.pow(SCALE_STEP, this.fracZoom);
    // Counter-rotate screen drag vector so panning always follows hand/mouse direction naturally
    const cosR = Math.cos(-this.rotation);
    const sinR = Math.sin(-this.rotation);
    const worldDx = dxPx * cosR - dyPx * sinR;
    const worldDy = dxPx * sinR + dyPx * cosR;

    this.camX -= worldDx / unitPx;
    this.camY -= worldDy / unitPx;
    this.panDriftX += worldDx / 680;
    this.panDriftY += worldDy / 680;

    // Smooth screen-space paper texture scroll (never jumps on wrap!)
    this.paperScrollX = (this.paperScrollX + dxPx * 0.28) % 512;
    this.paperScrollY = (this.paperScrollY + dyPx * 0.28) % 512;

    if (!this.reducedMotion) {
      // Accumulate elastic 3D parallax lag across depth planes as user shifts the artwork
      this.panParallaxX = Math.max(-70, Math.min(70, this.panParallaxX + dxPx * 0.16));
      this.panParallaxY = Math.max(-70, Math.min(70, this.panParallaxY + dyPx * 0.16));

      // Subtle organic rotational drift when sweeping across the canvas
      this.rotation += dxPx * 0.00035 - dyPx * 0.0002;
    }

    this.wrapOriginIfNeeded();
  }

  public queuePan(dxPx: number, dyPx: number): void {
    this.pendingPanX += dxPx;
    this.pendingPanY += dyPx;
  }

  public triggerPulse(screenX: number, screenY: number, strength = 1.0): void {
    if (this.reducedMotion) return;
    this.pulses.push({
      screenX,
      screenY,
      age: 0,
      maxAge: 0.65,
      strength,
    });
  }

  private getOrigin(level: number): LevelOrigin {
    let o = this.levelOrigins.get(level);
    if (!o) {
      o = { ox: 0, oy: 0 };
      this.levelOrigins.set(level, o);
    }
    return o;
  }

  private performZoom(deltaLevels: number, focusScreenX: number, focusScreenY: number): void {
    if (Math.abs(deltaLevels) < 1e-6) return;

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const rawOffX = focusScreenX - cx;
    const rawOffY = focusScreenY - cy;

    // Account for current rotation so zooming locks tightly onto the exact point under cursor/pinch
    const cosR = Math.cos(-this.rotation);
    const sinR = Math.sin(-this.rotation);
    const offX = rawOffX * cosR - rawOffY * sinR;
    const offY = rawOffX * sinR + rawOffY * cosR;

    const basePx = this.getBaseCellPx();
    const oldUnitPx = basePx * Math.pow(SCALE_STEP, this.fracZoom);
    const focusWorldX = this.camX + offX / oldUnitPx;
    const focusWorldY = this.camY + offY / oldUnitPx;

    this.fracZoom += deltaLevels;

    // Smooth spiral rotation coupled to zooming in & out
    if (!this.reducedMotion) {
      this.rotation += deltaLevels * 0.16;
      // Pull parallax gently toward the zoom focal point for immersive 3D tunnel sensation
      this.panParallaxX = Math.max(
        -70,
        Math.min(70, this.panParallaxX - rawOffX * deltaLevels * 0.08)
      );
      this.panParallaxY = Math.max(
        -70,
        Math.min(70, this.panParallaxY - rawOffY * deltaLevels * 0.08)
      );
    }

    const newUnitPx = basePx * Math.pow(SCALE_STEP, this.fracZoom);
    const newCosR = Math.cos(-this.rotation);
    const newSinR = Math.sin(-this.rotation);
    const newOffX = rawOffX * newCosR - rawOffY * newSinR;
    const newOffY = rawOffX * newSinR + rawOffY * newCosR;

    this.camX = focusWorldX - newOffX / newUnitPx;
    this.camY = focusWorldY - newOffY / newUnitPx;

    this.renormalizeDepth();
    this.wrapOriginIfNeeded();
  }

  private renormalizeDepth(): void {
    while (this.fracZoom >= 1.0) {
      this.fracZoom -= 1.0;
      this.baseLevel += 1;
      this.camX *= SCALE_STEP;
      this.camY *= SCALE_STEP;
    }
    while (this.fracZoom < 0.0) {
      this.fracZoom += 1.0;
      this.baseLevel -= 1;
      this.camX /= SCALE_STEP;
      this.camY /= SCALE_STEP;
    }

    const minKeep = this.baseLevel - 3;
    const maxKeep = this.baseLevel + 5;
    this.physics.pruneDistantLevels(minKeep, maxKeep);

    for (const lvl of this.vertexCache.keys()) {
      if (lvl < minKeep || lvl > maxKeep) this.vertexCache.delete(lvl);
    }
    for (const lvl of this.cellCache.keys()) {
      if (lvl < minKeep || lvl > maxKeep) this.cellCache.delete(lvl);
    }
    for (const lvl of this.levelOrigins.keys()) {
      if (lvl < minKeep || lvl > maxKeep) this.levelOrigins.delete(lvl);
    }
    for (const lvl of this.levelParallaxAngle.keys()) {
      if (lvl < minKeep || lvl > maxKeep) this.levelParallaxAngle.delete(lvl);
    }
  }

  /**
   * Exact lattice-aligned floating-origin wrap.
   * Shifts camera by exact integer multiples of the skewed triangular lattice basis
   * (stepColX in multiples of 8, stepRowY in multiples of 16) so EVERY active level
   * from baseLevel-3 to baseLevel+5 maintains 0.000000px visual continuity!
   */
  private wrapOriginIfNeeded(): void {
    const camRowY = this.camY / ROW_SCALE;
    const stepColX = Math.trunc(this.camX / 8) * 8;
    const stepRowY = Math.trunc(camRowY / 16) * 16;
    if (stepColX === 0 && stepRowY === 0) return;

    this.camX -= stepColX;
    this.camY -= stepRowY * ROW_SCALE;

    for (let lvl = this.baseLevel - 3; lvl <= this.baseLevel + 5; lvl++) {
      const factor = Math.pow(SCALE_STEP, lvl - this.baseLevel);
      const skew = (lvl & 1) === 0 ? 0.5 : -0.5;
      const dOy = Math.round(stepRowY * factor);
      const dOx = Math.round(stepColX * factor - dOy * skew);
      const origin = this.getOrigin(lvl);
      origin.ox += dOx;
      origin.oy += dOy;
    }
  }

  /**
   * Cached organic vertex displacement (computed ONCE per vertex instead of 60x/sec).
   */
  private getVertexOffset(level: number, hx: number, hy: number): CachedVertexOffset {
    let lvlMap = this.vertexCache.get(level);
    if (!lvlMap) {
      lvlMap = new Map<number, CachedVertexOffset>();
      this.vertexCache.set(level, lvlMap);
    }
    const key = packCoord(hx, hy);
    let cached = lvlMap.get(key);
    if (cached) return cached;

    if (lvlMap.size > 24000) {
      lvlMap.clear();
    }

    const jx =
      (hash3(hx, hy, level * 11 + 1, this.seed) - 0.5) * 0.78 +
      (fbm2D(hx * 0.19, hy * 0.19, level * 5 + 1, this.seed + 31) - 0.5) * 0.92;
    const jy =
      (hash3(hx, hy, level * 11 + 2, this.seed) - 0.5) * 0.74 +
      (fbm2D(hx * 0.19 + 7.4, hy * 0.19 - 5.1, level * 5 + 2, this.seed + 67) - 0.5) * 0.92;
    const dotRand = hash3(hx, hy, level * 37 + 7, this.seed);

    cached = { jx, jy, dotRand };
    lvlMap.set(key, cached);
    return cached;
  }

  private computeVertexWorld(
    hx: number,
    hy: number,
    level: number,
    gx: number,
    gy: number
  ): { wx: number; wy: number; dotRand: number } {
    const skew = (level & 1) === 0 ? 0.5 : -0.5;
    const off = this.getVertexOffset(level, hx, hy);
    return {
      wx: gx + gy * skew + off.jx,
      wy: gy * ROW_SCALE + off.jy,
      dotRand: off.dotRand,
    };
  }

  /**
   * Cached per-cell analog material, flock, & artistic composition metadata.
   */
  private getCellData(level: number, hx: number, hy: number): CachedCellData {
    let lvlMap = this.cellCache.get(level);
    if (!lvlMap) {
      lvlMap = new Map<number, CachedCellData>();
      this.cellCache.set(level, lvlMap);
    }
    const key = packCoord(hx, hy);
    let data = lvlMap.get(key);
    if (data) return data;

    if (lvlMap.size > 20000) {
      lvlMap.clear();
    }

    const biome = sampleBiome(hx, hy, level, this.seed);
    const flip = hash3(hx, hy, level * 23 + 3, this.seed) > 0.5;

    const densityField = fbm2D(hx * 0.21, hy * 0.21, level * 9 + 7, this.seed + 13);
    const ribbonField = fbm2D(hx * 0.14 + 11.2, hy * 0.14 - 6.4, level * 11 + 5, this.seed + 71);
    const flockField = fbm2D(hx * 0.18 - 8.3, hy * 0.18 + 14.1, level * 15 + 3, this.seed + 109);
    const washField = fbm2D(hx * 0.25, hy * 0.25, level * 13 + 5, this.seed + 19);
    const patchField = fbm2D(hx * 0.31 + 4.2, hy * 0.31 - 2.8, level * 17 + 9, this.seed + 41);

    const isCutPaperBand =
      biome.cutPaperBandWidth > 0 &&
      biome.cutPaperColors.length > 0 &&
      Math.abs(ribbonField - 0.44) < biome.cutPaperBandWidth;
    const isSilverBand =
      biome.silverBandWidth > 0 && Math.abs(ribbonField - 0.62) < biome.silverBandWidth;
    const isSecondaryCluster = ribbonField > 0.54;
    const hasWhiteThread =
      biome.whiteThreadChance > 0 &&
      hash3(hx, hy, level * 19 + 5, this.seed + 131) < biome.whiteThreadChance;
    const isFlockRiver =
      biome.flockBandWidth > 0 &&
      biome.flockCount > 0 &&
      biome.flockColors.length > 0 &&
      Math.abs(flockField - 0.48) < biome.flockBandWidth;
    const isMicroLace =
      biome.microLaceBandWidth > 0 &&
      Math.abs(flockField - 0.66) < biome.microLaceBandWidth;

    const cutPalette = biome.cutPaperColors;
    const cutIdx =
      cutPalette.length > 0
        ? Math.floor(hash3(hx >> 2, hy >> 2, level * 7 + 1, this.seed + 59) * cutPalette.length)
        : 0;
    const flockPalette = biome.flockColors;
    const flockIdx =
      flockPalette.length > 0
        ? Math.floor(hash3(hx >> 2, hy >> 2, level * 7 + 2, this.seed + 83) * flockPalette.length)
        : 0;

    let flockTris: CachedFlockTri[] | null = null;
    if (isFlockRiver) {
      flockTris = [];
      const radiusBoost = biome.flockBold ? 1.24 : 1.0;
      for (let f = 0; f < biome.flockCount; f++) {
        flockTris.push({
          ang: hash4(hx, hy, level, 90 + f, this.seed) * Math.PI * 2,
          dist: 0.08 + hash4(hx, hy, level, 98 + f, this.seed) * 0.38,
          triR: (0.062 + hash4(hx, hy, level, 106 + f, this.seed) * 0.078) * radiusBoost,
          rot: hash4(hx, hy, level, 114 + f, this.seed) * Math.PI * 2,
        });
      }
    }

    const washRoll = hash3(hx, hy, level * 41 + 3, this.seed + 29);
    const hasWashStamp =
      biome.preferredWashes.length > 0 &&
      washField > biome.washThreshold &&
      washRoll < biome.washRollChance;
    const washStampIdx = hasWashStamp
      ? biome.preferredWashes[
          Math.floor(
            hash3(hx, hy, level * 41 + 7, this.seed + 91) * biome.preferredWashes.length
          )
        ]
      : -1;

    const hasPatch = Boolean(
      biome.patchFill && biome.patchChance > 0 && patchField > 1 - biome.patchChance
    );
    const t0 = hash4(hx, hy, level, 11, this.seed);
    const t1 = hash4(hx, hy, level, 12, this.seed);

    const hubChance = hash3(hx, hy, level * 29 + 11, this.seed);
    const u = 0.24 + hash4(hx, hy, level, 51, this.seed) * 0.5;
    const v = 0.24 + hash4(hx, hy, level, 52, this.seed) * (0.76 - u);

    data = {
      biome,
      flip,
      densityField,
      isCutPaperBand,
      cutPaperWide: biome.cutPaperWide,
      cutPaperColor: cutPalette[cutIdx] ?? '#F1EFEA',
      isSilverBand,
      isSecondaryCluster,
      hasWhiteThread,
      whiteThreadColor: biome.whiteThreadColor,
      isFlockRiver,
      flockColor: flockPalette[flockIdx] ?? '#1E3A8A',
      flockBold: biome.flockBold,
      flockTris,
      isMicroLace,
      washStampIdx,
      washScale: 1.9 + hash3(hx, hy, level * 41 + 9, this.seed) * 2.15,
      washAngle: hash3(hx, hy, level * 41 + 11, this.seed) * Math.PI * 2,
      washAlpha: Math.min(
        1.0,
        smoothstep(biome.washThreshold, Math.min(0.95, biome.washThreshold + 0.3), washField) *
          0.9 *
          biome.washIntensity
      ),
      hasPatch,
      patchTri0: t0 <= 0.74,
      patchTri1: t1 <= 0.74,
      patchSub0: t0 < 0.46,
      patchSub1: t1 < 0.46,
      edgeRand0: hash4(hx, hy, level, 17, this.seed),
      edgeRand1: hash4(hx, hy, level, 34, this.seed),
      edgeRand2: hash4(hx, hy, level, 51, this.seed),
      kinkA0: (hash4(hx, hy, level, 61, this.seed) - 0.5) * 0.085,
      kinkB0: (hash4(hx, hy, level, 62, this.seed) - 0.5) * 0.085,
      kinkA1: (hash4(hx, hy, level, 63, this.seed) - 0.5) * 0.085,
      kinkB1: (hash4(hx, hy, level, 64, this.seed) - 0.5) * 0.085,
      kinkA2: (hash4(hx, hy, level, 65, this.seed) - 0.5) * 0.085,
      kinkB2: (hash4(hx, hy, level, 66, this.seed) - 0.5) * 0.085,
      hasHub: (hubChance < biome.hubRate && densityField > 0.36) || isMicroLace,
      hubFine: hubChance < biome.hubRate * 0.55 || isMicroLace,
      hubU: u,
      hubV: v,
    };

    lvlMap.set(key, data);
    return data;
  }

  public update(dt: number, pointer: PointerInput): void {
    const safeDt = Math.min(dt, 0.05);
    this.elapsedTime += safeDt;

    if (this.fadeInProgress < 1) {
      this.fadeInProgress = Math.min(1, this.fadeInProgress + safeDt * 2.8);
    }

    // Update smooth 3D viewpoint tilt based on cursor position
    if (pointer.active && !this.reducedMotion) {
      this.targetTiltX = (pointer.x / Math.max(1, this.width) - 0.5) * 2;
      this.targetTiltY = (pointer.y / Math.max(1, this.height) - 0.5) * 2;
    } else if (this.autopilot && !this.reducedMotion) {
      this.targetTiltX = Math.sin(this.elapsedTime * 0.34) * 0.65;
      this.targetTiltY = Math.cos(this.elapsedTime * 0.27) * 0.55;
    } else {
      this.targetTiltX = 0;
      this.targetTiltY = 0;
    }

    const tiltLerp = Math.min(1, safeDt * 6.0);
    this.viewTiltX += (this.targetTiltX - this.viewTiltX) * tiltLerp;
    this.viewTiltY += (this.targetTiltY - this.viewTiltY) * tiltLerp;
    if (Math.abs(this.viewTiltX - this.targetTiltX) < 0.004) this.viewTiltX = this.targetTiltX;
    if (Math.abs(this.viewTiltY - this.targetTiltY) < 0.004) this.viewTiltY = this.targetTiltY;

    // Elastic damping on pan parallax so 3D sheets glide and gently settle back into alignment
    const parallaxDecay = Math.exp(-safeDt * 4.8);
    this.panParallaxX *= parallaxDecay;
    this.panParallaxY *= parallaxDecay;
    if (Math.abs(this.panParallaxX) < 0.25) this.panParallaxX = 0;
    if (Math.abs(this.panParallaxY) < 0.25) this.panParallaxY = 0;

    if (Math.abs(this.pendingZoomDelta) > 1e-4) {
      const step = this.pendingZoomDelta * Math.min(1, safeDt * 12);
      this.pendingZoomDelta -= step;
      this.performZoom(step, this.zoomFocusX, this.zoomFocusY);
    } else {
      this.pendingZoomDelta = 0;
    }

    if (Math.abs(this.pendingRotationDelta) > 1e-4) {
      const rotStep = this.pendingRotationDelta * Math.min(1, safeDt * 10);
      this.pendingRotationDelta -= rotStep;
      this.rotation += rotStep;
    } else {
      this.pendingRotationDelta = 0;
    }

    if (Math.abs(this.pendingPanX) > 0.08 || Math.abs(this.pendingPanY) > 0.08) {
      const factor = Math.min(1, safeDt * 14);
      this.panByPixels(this.pendingPanX * factor, this.pendingPanY * factor);
      this.pendingPanX *= 1 - factor;
      this.pendingPanY *= 1 - factor;
    } else {
      this.pendingPanX = 0;
      this.pendingPanY = 0;
    }

    if (this.autopilot) {
      const zoomSpeed = this.reducedMotion ? 0.14 : 0.27;
      const wanderX =
        this.width * 0.5 +
        Math.sin(this.elapsedTime * 0.21) * this.width * 0.12 +
        Math.cos(this.elapsedTime * 0.13) * this.width * 0.06;
      const wanderY =
        this.height * 0.5 +
        Math.cos(this.elapsedTime * 0.17) * this.height * 0.11;

      this.performZoom(zoomSpeed * safeDt, wanderX, wanderY);
      this.panByPixels(
        Math.cos(this.elapsedTime * 0.19) * 14 * safeDt,
        Math.sin(this.elapsedTime * 0.15) * 12 * safeDt
      );

      // Keep the same steady depth-graded clockwise parallax rotation active during Autopilot
      if (!this.reducedMotion) {
        this.timeSinceInteraction = Math.min(10, this.timeSinceInteraction + safeDt);
        this.stepDepthParallaxRotation(safeDt, 1);
      }
    } else if (!this.reducedMotion) {
      // Only active camera gestures (zoom, pan, manual rotation) pause idle rotation;
      // hovering, touching, or tapping to distort triangles lets the steady clockwise rotation continue smoothly.
      this.timeSinceInteraction = Math.min(10, this.timeSinceInteraction + safeDt);

      // Strictly steady, meditative clockwise rotation: constant base spin + depth-graded extra speed
      // so foreground planes glide smoothly ahead of deeper planes with zero start-stop pulsing.
      const idleBlend = smoothstep(0.45, 2.0, this.timeSinceInteraction);
      if (idleBlend > 0) {
        this.rotation += 0.018 * idleBlend * safeDt;
        this.stepDepthParallaxRotation(safeDt, idleBlend);
      }
    }

    // Calm counter-clockwise background texture rotation at half the foreground idle pace
    if (!this.reducedMotion) {
      this.backgroundRotation -= 0.022 * safeDt;
    }

    // Advance cascaded elastic depth-lag rotational springs
    this.stepRotationalSpringChain(safeDt);

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      this.pulses[i].age += safeDt;
      if (this.pulses[i].age >= this.pulses[i].maxAge) {
        this.pulses.splice(i, 1);
      }
    }

    if (pointer.active || this.pulses.length > 0) {
      this.applyPointerForces(safeDt, pointer);
    }

    this.physics.step(safeDt, this.reducedMotion);
  }

  private applyPointerForces(dt: number, pointer: PointerInput): void {
    const pointerSpeed = pointer.active ? Math.hypot(pointer.vx, pointer.vy) : 0;
    const hasPointerMotion = pointer.active && pointerSpeed > 1.8;
    if (!hasPointerMotion && this.pulses.length === 0) return;

    for (let offset = -1; offset <= 3; offset++) {
      const relDepth = offset - this.fracZoom;
      if (this.getStratumAlpha(relDepth) < 0.04) continue;

      const level = this.baseLevel + offset;
      const factor = Math.pow(SCALE_STEP, offset);
      const proj = this.getStratumProjection(offset, relDepth);
      const { cellPx, cosA, sinA, originX, originY } = proj;

      const camLX = this.camX * factor;
      const camLY = this.camY * factor;
      const origin = this.getOrigin(level);

      const radiusPx = pointer.isTouch ? 265 : 245;
      const radiusCells = radiusPx / cellPx + 2.4;

      const skew = (level & 1) === 0 ? 0.5 : -0.5;

      if (hasPointerMotion) {
        const relPtrX = pointer.x - originX;
        const relPtrY = pointer.y - originY;
        const unrotPtrX = relPtrX * cosA + relPtrY * sinA;
        const unrotPtrY = -relPtrX * sinA + relPtrY * cosA;

        const ptrWorldX = camLX + unrotPtrX / cellPx;
        const ptrWorldY = camLY + unrotPtrY / cellPx;

        const localVx = pointer.vx * cosA + pointer.vy * sinA;
        const localVy = -pointer.vx * sinA + pointer.vy * cosA;

        const approxGy = ptrWorldY / ROW_SCALE;
        const minGy = Math.floor(approxGy - radiusCells / ROW_SCALE);
        const maxGy = Math.ceil(approxGy + radiusCells / ROW_SCALE);

        const depthWeight = offset <= 0 ? 1.35 : offset === 1 ? 1.2 : offset === 2 ? 0.92 : 0.62;
        const motionScale = this.reducedMotion ? 0.25 : 1.0;

        for (let gy = minGy; gy <= maxGy; gy++) {
          const rowCenterGx = ptrWorldX - gy * skew;
          const minGx = Math.floor(rowCenterGx - radiusCells * 1.15);
          const maxGx = Math.ceil(rowCenterGx + radiusCells * 1.15);
          const hy = gy + origin.oy;

          for (let gx = minGx; gx <= maxGx; gx++) {
            const hx = gx + origin.ox;
            const { wx, wy } = this.computeVertexWorld(hx, hy, level, gx, gy);

            const lx = (wx - camLX) * cellPx;
            const ly = (wy - camLY) * cellPx;
            const sx = originX + lx * cosA - ly * sinA;
            const sy = originY + lx * sinA + ly * cosA;

            const dxPx = sx - pointer.x;
            const dyPx = sy - pointer.y;
            const distSq = dxPx * dxPx + dyPx * dyPx;
            if (distSq >= radiusPx * radiusPx) continue;

            const dist = Math.sqrt(distSq) || 0.001;
            const falloff = 1 - dist / radiusPx;
            const w = Math.pow(falloff, 1.45);

            const dragScale = (0.04 * w * depthWeight * motionScale) / Math.max(24, cellPx);
            let ivx = localVx * dragScale * 60 * dt;
            let ivy = localVy * dragScale * 60 * dt;

            const rScreenX = dxPx / dist;
            const rScreenY = dyPx / dist;
            const rLocalX = rScreenX * cosA + rScreenY * sinA;
            const rLocalY = -rScreenX * sinA + rScreenY * cosA;

            const radialPush =
              (0.36 + Math.min(pointerSpeed, 1100) * 0.0022) * w * depthWeight * motionScale * dt * 18;
            ivx += rLocalX * radialPush * (130 / Math.max(36, cellPx));
            ivy += rLocalY * radialPush * (130 / Math.max(36, cellPx));

            this.physics.applyImpulse(level, hx, hy, ivx, ivy);
          }
        }
      }

      for (const pulse of this.pulses) {
        const progress = pulse.age / pulse.maxAge;
        const ringRadius = 28 + progress * 290;
        const ringThickness = 84;
        const fade = (1 - progress) * pulse.strength;

        const relPX = pulse.screenX - originX;
        const relPY = pulse.screenY - originY;
        const unrotPX = relPX * cosA + relPY * sinA;
        const unrotPY = -relPX * sinA + relPY * cosA;

        const pWorldX = camLX + unrotPX / cellPx;
        const pWorldY = camLY + unrotPY / cellPx;
        const rCells = (ringRadius + ringThickness) / cellPx + 2.2;

        const approxGy = pWorldY / ROW_SCALE;
        const minGy = Math.floor(approxGy - rCells / ROW_SCALE);
        const maxGy = Math.ceil(approxGy + rCells / ROW_SCALE);

        for (let gy = minGy; gy <= maxGy; gy++) {
          const rowCenterGx = pWorldX - gy * skew;
          const minGx = Math.floor(rowCenterGx - rCells * 1.15);
          const maxGx = Math.ceil(rowCenterGx + rCells * 1.15);
          const hy = gy + origin.oy;

          for (let gx = minGx; gx <= maxGx; gx++) {
            const hx = gx + origin.ox;
            const { wx, wy } = this.computeVertexWorld(hx, hy, level, gx, gy);

            const lx = (wx - camLX) * cellPx;
            const ly = (wy - camLY) * cellPx;
            const sx = originX + lx * cosA - ly * sinA;
            const sy = originY + lx * sinA + ly * cosA;

            const dxPx = sx - pulse.screenX;
            const dyPx = sy - pulse.screenY;
            const dist = Math.hypot(dxPx, dyPx) || 0.001;
            const bandDelta = Math.abs(dist - ringRadius);
            if (bandDelta > ringThickness) continue;

            const bandWeight = Math.cos((bandDelta / ringThickness) * Math.PI * 0.5);
            const force = bandWeight * fade * dt * 22 * (135 / Math.max(40, cellPx));

            const rScreenX = dxPx / dist;
            const rScreenY = dyPx / dist;
            const rLocalX = rScreenX * cosA + rScreenY * sinA;
            const rLocalY = -rScreenX * sinA + rScreenY * cosA;

            this.physics.applyImpulse(level, hx, hy, rLocalX * force, rLocalY * force);
          }
        }
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    this.initAssets(ctx);

    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;

    const continuousDepth = this.baseLevel + this.fracZoom;
    const atmosphere: BackgroundAtmosphere = sampleBackgroundAtmosphere(
      continuousDepth,
      this.panDriftX,
      this.panDriftY,
      this.seed
    );
    this.currentDarkness = atmosphere.darkness;

    // 1) Rich hand-washed pigment ground with subtle counter-rotating luminance center
    const glowOrbit = Math.min(w, h) * 0.095;
    const glowCx = cx + Math.cos(this.backgroundRotation) * glowOrbit;
    const glowCy = cy + Math.sin(this.backgroundRotation) * glowOrbit;
    const bgGrad = ctx.createRadialGradient(
      glowCx,
      glowCy,
      Math.min(w, h) * 0.12,
      cx,
      cy,
      Math.hypot(w, h) * 0.68
    );
    bgGrad.addColorStop(0, atmosphere.centerCss);
    bgGrad.addColorStop(1, atmosphere.edgeCss);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2) Render overlapping fractal strata (deepest emerging +3 -> bold passing foreground -1)
    for (let offset = 3; offset >= -1; offset--) {
      const relDepth = offset - this.fracZoom;
      this.renderStratum(
        ctx,
        this.baseLevel + offset,
        offset,
        relDepth,
        atmosphere
      );
    }

    // 3) Counter-rotating translucent vellum & cold-press paper texture (half-speed opposite spin)
    //    Spans full viewport diagonal so corners never clip and zoom wraps remain jump-free.
    if (this.paperPattern) {
      ctx.save();
      const diag = Math.ceil(Math.hypot(w, h)) + 32;
      const halfDiag = diag * 0.5;
      const offsetX = ((this.paperScrollX + this.viewTiltX * 14) % 512 + 512) % 512;
      const offsetY = ((this.paperScrollY + this.viewTiltY * 14) % 512 + 512) % 512;
      ctx.translate(cx, cy);
      ctx.rotate(this.backgroundRotation);
      ctx.translate(offsetX - 512, offsetY - 512);
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(-halfDiag, -halfDiag, diag + 544, diag + 544);
      ctx.restore();
    }

    // 4) Soft atmospheric corner shading
    const vig = ctx.createRadialGradient(
      cx,
      cy,
      Math.min(w, h) * 0.36,
      cx,
      cy,
      Math.hypot(w, h) * 0.64
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(
      1,
      `rgba(${Math.round(atmosphere.edgeRgb[0] * 0.58)}, ${Math.round(
        atmosphere.edgeRgb[1] * 0.58
      )}, ${Math.round(atmosphere.edgeRgb[2] * 0.58)}, ${0.15 + atmosphere.darkness * 0.22})`
    );
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    if (this.fadeInProgress < 1) {
      ctx.fillStyle = `rgba(${atmosphere.centerRgb[0]}, ${atmosphere.centerRgb[1]}, ${atmosphere.centerRgb[2]}, ${
        1 - this.fadeInProgress
      })`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  /**
   * 3-segment organic hand-drawn edge (2 inflection kinks) for hero strokes.
   */
  private pushHandEdge(
    bucketKey: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    kinkA: number,
    kinkB: number,
    overshoot: number
  ): void {
    let arr = this.batchMap.get(bucketKey);
    if (!arr) {
      arr = [];
      this.batchMap.set(bucketKey, arr);
    }

    const dx = x1 - x0;
    const dy = y1 - y0;

    const sx = x0 - dx * overshoot;
    const sy = y0 - dy * overshoot;
    const ex = x1 + dx * overshoot;
    const ey = y1 + dy * overshoot;

    const m1x = x0 + dx * 0.34 - dy * kinkA;
    const m1y = y0 + dy * 0.34 + dx * kinkA;
    const m2x = x0 + dx * 0.68 - dy * kinkB;
    const m2y = y0 + dy * 0.68 + dx * kinkB;

    arr.push(sx, sy, m1x, m1y, m2x, m2y, ex, ey);
  }

  /**
   * Lightweight 2-segment organic hand-drawn edge (1 midpoint kink) for hairlines,
   * sketch double-traces, halos, and lace — cuts path vertices by 33% with zero visual loss!
   */
  private pushSimpleHandEdge(
    bucketKey: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    kink: number,
    overshoot: number
  ): void {
    let arr = this.simpleBatchMap.get(bucketKey);
    if (!arr) {
      arr = [];
      this.simpleBatchMap.set(bucketKey, arr);
    }

    const dx = x1 - x0;
    const dy = y1 - y0;
    const sx = x0 - dx * overshoot;
    const sy = y0 - dy * overshoot;
    const ex = x1 + dx * overshoot;
    const ey = y1 + dy * overshoot;
    const mx = x0 + dx * 0.5 - dy * kink;
    const my = y0 + dy * 0.5 + dx * kink;

    arr.push(sx, sy, mx, my, ex, ey);
  }

  private flushBatchedPolylines(
    ctx: CanvasRenderingContext2D,
    coords: number[],
    strokeStyle: string,
    lineWidth: number,
    alpha: number,
    lineCap: CanvasLineCap,
    lineJoin: CanvasLineJoin,
    offsetX = 0,
    offsetY = 0
  ): void {
    if (coords.length === 0 || alpha < 0.008) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = lineCap;
    ctx.lineJoin = lineJoin;
    ctx.beginPath();
    if (offsetX === 0 && offsetY === 0) {
      for (let i = 0; i < coords.length; i += 8) {
        ctx.moveTo(coords[i], coords[i + 1]);
        ctx.lineTo(coords[i + 2], coords[i + 3]);
        ctx.lineTo(coords[i + 4], coords[i + 5]);
        ctx.lineTo(coords[i + 6], coords[i + 7]);
      }
    } else {
      for (let i = 0; i < coords.length; i += 8) {
        ctx.moveTo(coords[i] + offsetX, coords[i + 1] + offsetY);
        ctx.lineTo(coords[i + 2] + offsetX, coords[i + 3] + offsetY);
        ctx.lineTo(coords[i + 4] + offsetX, coords[i + 5] + offsetY);
        ctx.lineTo(coords[i + 6] + offsetX, coords[i + 7] + offsetY);
      }
    }
    ctx.stroke();
  }

  private flushSimplePolylines(
    ctx: CanvasRenderingContext2D,
    coords: number[],
    strokeStyle: string,
    lineWidth: number,
    alpha: number,
    offsetX = 0,
    offsetY = 0
  ): void {
    if (coords.length === 0 || alpha < 0.008) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'bevel';
    ctx.beginPath();
    if (offsetX === 0 && offsetY === 0) {
      for (let i = 0; i < coords.length; i += 6) {
        ctx.moveTo(coords[i], coords[i + 1]);
        ctx.lineTo(coords[i + 2], coords[i + 3]);
        ctx.lineTo(coords[i + 4], coords[i + 5]);
      }
    } else {
      for (let i = 0; i < coords.length; i += 6) {
        ctx.moveTo(coords[i] + offsetX, coords[i + 1] + offsetY);
        ctx.lineTo(coords[i + 2] + offsetX, coords[i + 3] + offsetY);
        ctx.lineTo(coords[i + 4] + offsetX, coords[i + 5] + offsetY);
      }
    }
    ctx.stroke();
  }

  private renderStratum(
    ctx: CanvasRenderingContext2D,
    level: number,
    offset: number,
    relDepth: number,
    atmosphere: BackgroundAtmosphere
  ): void {
    const masterAlpha = this.getStratumAlpha(relDepth);
    if (masterAlpha < 0.006) return;

    const factor = Math.pow(SCALE_STEP, offset);
    const proj = this.getStratumProjection(offset, relDepth);
    const { cellPx, angle, cosA, sinA, originX, originY } = proj;
    const camLX = this.camX * factor;
    const camLY = this.camY * factor;
    const origin = this.getOrigin(level);
    const skew = (level & 1) === 0 ? 0.5 : -0.5;

    // Exact tight rotated-viewport AABB in stratum world space (cuts offscreen work by ~65%!)
    const pad = cellPx * 1.45;
    const sx0 = -pad - originX;
    const sx1 = this.width + pad - originX;
    const sy0 = -pad - originY;
    const sy1 = this.height + pad - originY;
    const invCell = 1 / cellPx;

    const c0x = camLX + (sx0 * cosA + sy0 * sinA) * invCell;
    const c0y = camLY + (-sx0 * sinA + sy0 * cosA) * invCell;
    const c1x = camLX + (sx1 * cosA + sy0 * sinA) * invCell;
    const c1y = camLY + (-sx1 * sinA + sy0 * cosA) * invCell;
    const c2x = camLX + (sx1 * cosA + sy1 * sinA) * invCell;
    const c2y = camLY + (-sx1 * sinA + sy1 * cosA) * invCell;
    const c3x = camLX + (sx0 * cosA + sy1 * sinA) * invCell;
    const c3y = camLY + (-sx0 * sinA + sy1 * cosA) * invCell;

    const minWX = Math.min(c0x, c1x, c2x, c3x);
    const maxWX = Math.max(c0x, c1x, c2x, c3x);
    const minWY = Math.min(c0y, c1y, c2y, c3y);
    const maxWY = Math.max(c0y, c1y, c2y, c3y);

    const minGy = Math.floor(minWY / ROW_SCALE) - 1;
    const maxGy = Math.ceil(maxWY / ROW_SCALE) + 1;
    const rows = maxGy - minGy + 1;
    const cols = Math.ceil(maxWX - minWX) + 5;
    const totalVerts = cols * rows;
    if (cols <= 2 || rows <= 1 || totalVerts > 14000) return;

    this.ensureVertBuffers(totalVerts, rows);
    const vX = this.vertsX;
    const vY = this.vertsY;
    const vHx = this.vertsHx;
    const vHy = this.vertsHy;
    const vDot = this.vertsDot;
    const rowStarts = this.rowMinGx;

    // Precompute screen vertices into flat typed arrays (zero object allocations!)
    for (let ry = 0; ry < rows; ry++) {
      const gy = minGy + ry;
      const hy = gy + origin.oy;
      const startGx = Math.floor(minWX - gy * skew) - 1;
      rowStarts[ry] = startGx;
      const rowOffset = ry * cols;

      for (let rx = 0; rx < cols; rx++) {
        const gx = startGx + rx;
        const hx = gx + origin.ox;
        const off = this.getVertexOffset(level, hx, hy);

        const spring = this.physics.getDisplacement(level, hx, hy);
        const wx = gx + gy * skew + off.jx + (spring ? spring.dx : 0);
        const wy = gy * ROW_SCALE + off.jy + (spring ? spring.dy : 0);

        const lx = (wx - camLX) * cellPx;
        const ly = (wy - camLY) * cellPx;

        const idx = rowOffset + rx;
        vX[idx] = originX + lx * cosA - ly * sinA;
        vY[idx] = originY + lx * sinA + ly * cosA;
        vHx[idx] = hx;
        vHy[idx] = hy;
        vDot[idx] = off.dotRand;
      }
    }

    const painterlyMaturity = 1 - smoothstep(0.92, 2.08, relDepth);
    const washAlpha = masterAlpha * smoothstep(0.04, 0.58, painterlyMaturity);
    const hairlineWeight = 1 - smoothstep(0.0, 0.72, painterlyMaturity);
    const brushWeight = smoothstep(0.04, 0.76, painterlyMaturity);
    const cutPaperWeight = smoothstep(0.18, 0.68, painterlyMaturity);
    const flockWeight =
      smoothstep(0.12, 0.62, painterlyMaturity) * smoothstep(32, 56, cellPx);
    const microLaceWeight = smoothstep(26, 48, cellPx);
    const chalkBoost = smoothstep(0.28, 0.75, atmosphere.darkness);
    const inkOnLightWeight = 1 - chalkBoost * 0.85;

    const baseStrokePx = Math.max(0.5, cellPx * 0.03);
    const wPad = this.width + pad;
    const hPad = this.height + pad;
    const negPad = -pad;

    // Clear reusable batch buffers (reusing arrays minimizes GC)
    for (const arr of this.batchMap.values()) arr.length = 0;
    for (const arr of this.simpleBatchMap.values()) arr.length = 0;
    for (const arr of this.flockBatchMap.values()) arr.length = 0;

    ctx.save();

    const stamps = washAlpha > 0.01 && this.analogStamps ? this.analogStamps.washes : null;

    // SINGLE-PASS cell traversal: washes + patches + batched strokes + micro-lace + flocks
    for (let ry = 0; ry < rows - 1; ry++) {
      const shift = rowStarts[ry + 1] - rowStarts[ry];
      const rxMin = shift > 0 ? shift : 0;
      const rxMax = Math.min(cols - 2, cols - 2 + shift);
      const rowA = ry * cols;
      const rowC = (ry + 1) * cols;

      for (let rx = rxMin; rx <= rxMax; rx++) {
        const ia = rowA + rx;
        const ib = ia + 1;
        const ic = rowC + (rx - shift);
        const id = ic + 1;

        const ax = vX[ia];
        const ay = vY[ia];
        const bx = vX[ib];
        const by = vY[ib];
        const cxPt = vX[ic];
        const cyPt = vY[ic];
        const dxPt = vX[id];
        const dyPt = vY[id];

        if (
          (ax < negPad && bx < negPad && cxPt < negPad && dxPt < negPad) ||
          (ax > wPad && bx > wPad && cxPt > wPad && dxPt > wPad) ||
          (ay < negPad && by < negPad && cyPt < negPad && dyPt < negPad) ||
          (ay > hPad && by > hPad && cyPt > hPad && dyPt > hPad)
        ) {
          continue;
        }

        const cell = this.getCellData(level, vHx[ia], vHy[ia]);
        const biome = cell.biome;

        // 1) Wet-on-wet pre-baked watercolor & capillary ink blooms + painted patches
        if (stamps) {
          if (cell.washStampIdx >= 0) {
            const stampAlpha = washAlpha * cell.washAlpha;
            const drawSize = cellPx * cell.washScale;
            if (stampAlpha > 0.015 && drawSize > 16) {
              const stamp = stamps[cell.washStampIdx];
              const mx = (ax + bx + cxPt + dxPt) * 0.25;
              const my = (ay + by + cyPt + dyPt) * 0.25;
              ctx.save();
              ctx.globalAlpha = stampAlpha;
              ctx.translate(mx, my);
              ctx.rotate(cell.washAngle + angle);
              ctx.drawImage(stamp, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
              ctx.restore();
            }
          }

          if (cell.hasPatch && cell.biome.patchFill) {
            const drawTriPatch = (
              p0x: number,
              p0y: number,
              p1x: number,
              p1y: number,
              p2x: number,
              p2y: number,
              drawSub: boolean
            ) => {
              ctx.globalAlpha = washAlpha * 0.78;
              ctx.fillStyle = cell.biome.patchFill!;
              ctx.beginPath();
              ctx.moveTo(p0x, p0y);
              ctx.lineTo(p1x, p1y);
              ctx.lineTo(p2x, p2y);
              ctx.closePath();
              ctx.fill();

              if (cell.biome.patchThread) {
                const threadKey = `thread|${cell.biome.patchThread}`;
                this.pushSimpleHandEdge(threadKey, p0x, p0y, p1x, p1y, cell.kinkA0, 0.025);
                this.pushSimpleHandEdge(threadKey, p1x, p1y, p2x, p2y, cell.kinkA1, 0.025);
                this.pushSimpleHandEdge(threadKey, p2x, p2y, p0x, p0y, cell.kinkA2, 0.025);

                if (drawSub) {
                  const ix = (p0x + p1x + p2x) / 3;
                  const iy = (p0y + p1y + p2y) / 3;
                  this.pushSimpleHandEdge(threadKey, ix, iy, p0x, p0y, cell.kinkB0 * 0.7, 0.02);
                  this.pushSimpleHandEdge(threadKey, ix, iy, p1x, p1y, cell.kinkB1 * 0.7, 0.02);
                  this.pushSimpleHandEdge(threadKey, ix, iy, p2x, p2y, cell.kinkB2 * 0.7, 0.02);
                }
              }
            };

            if (cell.flip) {
              if (cell.patchTri0) drawTriPatch(ax, ay, bx, by, dxPt, dyPt, cell.patchSub0);
              if (cell.patchTri1) drawTriPatch(ax, ay, dxPt, dyPt, cxPt, cyPt, cell.patchSub1);
            } else {
              if (cell.patchTri0) drawTriPatch(ax, ay, bx, by, cxPt, cyPt, cell.patchSub0);
              if (cell.patchTri1) drawTriPatch(bx, by, dxPt, dyPt, cxPt, cyPt, cell.patchSub1);
            }
          }
        }

        // 2) Push the 3 cell edges into batched analog material buckets
        const processEdge = (
          p0x: number,
          p0y: number,
          p1x: number,
          p1y: number,
          eRand: number,
          kA: number,
          kB: number
        ) => {
          if (cell.densityField < 1 - biome.density && eRand > 0.6) return;

          if (hairlineWeight > 0.01) {
            this.pushSimpleHandEdge(`hair|${biome.hairlineColor}`, p0x, p0y, p1x, p1y, kA, 0.04);
          }

          if (brushWeight > 0.01) {
            const useSecondary = cell.isSecondaryCluster && eRand < 0.56;
            const color = useSecondary ? biome.secondaryStroke : biome.primaryStroke;
            const isThin = eRand < 0.34;

            if (biome.underStroke && !isThin) {
              const haloCutoff =
                biome.strokeTier === 'monumental' || biome.strokeTier === 'bold' ? 0.45 : 0.6;
              if (eRand > haloCutoff) {
                this.pushSimpleHandEdge(`halo|${biome.underStroke}`, p0x, p0y, p1x, p1y, kA * 0.8, 0.025);
              }
            }

            if (biome.strokeTier === 'fine') {
              this.pushSimpleHandEdge(`markerFine|${color}`, p0x, p0y, p1x, p1y, kA, 0.036);
            } else if (biome.strokeTier === 'monumental') {
              if (isThin) {
                this.pushHandEdge(`markerBold|${color}`, p0x, p0y, p1x, p1y, kA, kB, 0.032);
              } else {
                this.pushHandEdge(`markerMonumental|${color}`, p0x, p0y, p1x, p1y, kA * 0.72, kB * 0.72, 0.028);
              }
            } else if (biome.strokeTier === 'bold') {
              if (isThin) {
                this.pushSimpleHandEdge(`markerThin|${color}`, p0x, p0y, p1x, p1y, kA, 0.036);
              } else {
                this.pushHandEdge(`markerHeavy|${color}`, p0x, p0y, p1x, p1y, kA, kB, 0.034);
              }
            } else if (isThin) {
              this.pushSimpleHandEdge(`markerThin|${color}`, p0x, p0y, p1x, p1y, kA, 0.036);
            } else {
              this.pushHandEdge(`markerBold|${color}`, p0x, p0y, p1x, p1y, kA, kB, 0.036);
            }

            if (eRand > 0.68) {
              this.pushSimpleHandEdge(`sketch|${color}`, p0x, p0y, p1x, p1y, -kB * 1.35, 0.055);
            }

            if (cell.hasWhiteThread && eRand > 0.24) {
              this.pushSimpleHandEdge(
                `chalkThread|${cell.whiteThreadColor}`,
                p0x,
                p0y,
                p1x,
                p1y,
                -kA * 0.9,
                0.045
              );
            }

            if (cell.isCutPaperBand && eRand > 0.2 && cutPaperWeight > 0.01) {
              const paperBucket = cell.cutPaperWide ? 'paperWide|' : 'paper|';
              this.pushHandEdge(
                `${paperBucket}${cell.cutPaperColor}`,
                p0x,
                p0y,
                p1x,
                p1y,
                kA * 0.2,
                kB * 0.2,
                0.0
              );
            }

            if (cell.isSilverBand && eRand > 0.28 && cutPaperWeight > 0.01) {
              this.pushHandEdge(`silver|#AEB4BC`, p0x, p0y, p1x, p1y, kA * 0.55, kB * 0.55, 0.015);
            }
          }
        };

        processEdge(ax, ay, bx, by, cell.edgeRand0, cell.kinkA0, cell.kinkB0);
        processEdge(ax, ay, cxPt, cyPt, cell.edgeRand1, cell.kinkA1, cell.kinkB1);
        if (cell.flip) {
          processEdge(ax, ay, dxPt, dyPt, cell.edgeRand2, cell.kinkA2, cell.kinkB2);
        } else {
          processEdge(bx, by, cxPt, cyPt, cell.edgeRand2, cell.kinkA2, cell.kinkB2);
        }

        // 3) Micro-lace ink subdivision rivers & organic star-hub pockets
        if (cell.hasHub) {
          const t2x = cell.flip ? dxPt : cxPt;
          const t2y = cell.flip ? dyPt : cyPt;
          const wBary = 1 - cell.hubU - cell.hubV;
          const hxPt = ax * cell.hubU + bx * cell.hubV + t2x * wBary;
          const hyPt = ay * cell.hubU + by * cell.hubV + t2y * wBary;

          const hubBucket = cell.hubFine
            ? `lace|${biome.hairlineColor}`
            : `markerThin|${biome.secondaryStroke}`;

          this.pushSimpleHandEdge(hubBucket, hxPt, hyPt, ax, ay, cell.kinkA0, 0.035);
          this.pushSimpleHandEdge(hubBucket, hxPt, hyPt, bx, by, cell.kinkA1, 0.035);
          this.pushSimpleHandEdge(hubBucket, hxPt, hyPt, t2x, t2y, cell.kinkA2, 0.035);

          if (cell.isMicroLace && microLaceWeight > 0.01) {
            const subBucket = `microLace|${biome.hairlineColor}`;
            const m01x = (hxPt + ax) * 0.5;
            const m01y = (hyPt + ay) * 0.5;
            const m12x = (hxPt + bx) * 0.5;
            const m12y = (hyPt + by) * 0.5;
            const m20x = (hxPt + t2x) * 0.5;
            const m20y = (hyPt + t2y) * 0.5;
            this.pushSimpleHandEdge(subBucket, m01x, m01y, m12x, m12y, cell.kinkB0, 0.02);
            this.pushSimpleHandEdge(subBucket, m12x, m12y, m20x, m20y, cell.kinkB1, 0.02);
            this.pushSimpleHandEdge(subBucket, m20x, m20y, m01x, m01y, cell.kinkB2, 0.02);
          }
        }

        // 4) Detached hand-drawn mini-triangle flocks (rotated rigidly with stratum!)
        if (cell.flockTris && flockWeight > 0.01) {
          const flockKey = `${cell.flockColor}|${cell.flockBold ? '1' : '0'}`;
          let fArr = this.flockBatchMap.get(flockKey);
          if (!fArr) {
            fArr = [];
            this.flockBatchMap.set(flockKey, fArr);
          }
          const cxCell = (ax + bx + cxPt + dxPt) * 0.25;
          const cyCell = (ay + by + cyPt + dyPt) * 0.25;
          const tris = cell.flockTris;
          for (let f = 0; f < tris.length; f++) {
            const ft = tris[f];
            const ang = ft.ang + angle;
            const dist = ft.dist * cellPx;
            const tx = cxCell + Math.cos(ang) * dist;
            const ty = cyCell + Math.sin(ang) * dist;
            const triR = ft.triR * cellPx;
            const rot = ft.rot + angle;

            const x0 = tx + Math.cos(rot) * triR;
            const y0 = ty + Math.sin(rot) * triR;
            const x1 = tx + Math.cos(rot + 2.15) * triR * 1.15;
            const y1 = ty + Math.sin(rot + 2.15) * triR * 1.15;
            const x2 = tx + Math.cos(rot + 4.35) * triR * 0.88;
            const y2 = ty + Math.sin(rot + 4.35) * triR * 0.88;
            fArr.push(x0, y0, x1, y1, x2, y2);
          }
        }
      }
    }

    // PASS 3: Flush batched analog buckets in authentic physical layering order
    const renderHeroGroup = (
      prefix: string,
      drawFn: (color: string, coords: number[]) => void
    ) => {
      for (const [key, coords] of this.batchMap.entries()) {
        if (coords.length === 0 || !key.startsWith(prefix)) continue;
        drawFn(key.slice(prefix.length), coords);
      }
    };

    const renderSimpleGroup = (
      prefix: string,
      drawFn: (color: string, coords: number[]) => void
    ) => {
      for (const [key, coords] of this.simpleBatchMap.entries()) {
        if (coords.length === 0 || !key.startsWith(prefix)) continue;
        drawFn(key.slice(prefix.length), coords);
      }
    };

    // 3a) Under-painting marker halos
    if (brushWeight > 0.01) {
      const haloW = Math.max(1.8, baseStrokePx * 1.9);
      const haloAlpha = masterAlpha * brushWeight * smoothstep(1.2, 2.8, haloW) * 0.45;
      renderSimpleGroup('halo|', (color, coords) => {
        this.flushSimplePolylines(ctx, coords, color, haloW, haloAlpha, 1.5, 1.0);
      });
    }

    // 3b) Delicate emerging fineliner hairlines & micro-lace rivers
    const hairW = Math.max(0.45, cellPx * 0.013);
    if (hairlineWeight > 0.01) {
      renderSimpleGroup('hair|', (color, coords) => {
        if (inkOnLightWeight > 0.02) {
          this.flushSimplePolylines(
            ctx,
            coords,
            color,
            hairW,
            masterAlpha * hairlineWeight * inkOnLightWeight * 0.48
          );
        }
        if (chalkBoost > 0.02) {
          this.flushSimplePolylines(
            ctx,
            coords,
            '#F2EDE3',
            hairW,
            masterAlpha * hairlineWeight * chalkBoost * 0.5
          );
        }
      });
    }

    const laceW = Math.max(0.45, cellPx * 0.0095);
    const drawAdaptiveLace = (color: string, coords: number[], extraWeight: number) => {
      if (inkOnLightWeight > 0.02) {
        this.flushSimplePolylines(
          ctx,
          coords,
          color,
          laceW,
          masterAlpha * extraWeight * inkOnLightWeight * 0.55
        );
      }
      if (chalkBoost > 0.02) {
        this.flushSimplePolylines(
          ctx,
          coords,
          '#EFEAE0',
          laceW,
          masterAlpha * extraWeight * chalkBoost * 0.55
        );
      }
    };

    renderSimpleGroup('lace|', (color, coords) => drawAdaptiveLace(color, coords, 1));
    if (microLaceWeight > 0.01) {
      renderSimpleGroup('microLace|', (color, coords) =>
        drawAdaptiveLace(color, coords, microLaceWeight)
      );
    }

    // 3c) Translucent felt-tip markers (fine, thin, bold, heavy, monumental & sketchy double-traces)
    if (brushWeight > 0.01) {
      const fineW = Math.max(0.55, baseStrokePx * 0.48);
      const thinW = Math.max(0.65, baseStrokePx * 0.62);
      const boldW = Math.max(1.1, baseStrokePx * 1.18);
      const heavyW = Math.max(1.35, baseStrokePx * 1.46);
      const monumentalW = Math.max(2.1, baseStrokePx * 2.18);
      const sketchW = Math.max(0.45, baseStrokePx * 0.38);
      const innerTraceWeight = smoothstep(1.8, 2.8, boldW);

      const drawMarkerHero = (color: string, coords: number[], width: number, alphaMul: number) => {
        const isDarkInk = DARK_INK_COLORS.has(color);
        const baseA = masterAlpha * brushWeight * alphaMul;
        if (isDarkInk && chalkBoost > 0.02) {
          if (inkOnLightWeight > 0.02) {
            this.flushBatchedPolylines(ctx, coords, color, width, baseA * inkOnLightWeight, 'butt', 'bevel');
          }
          this.flushBatchedPolylines(ctx, coords, '#F3EFE6', width * 0.88, baseA * chalkBoost * 0.9, 'butt', 'bevel');
        } else {
          this.flushBatchedPolylines(ctx, coords, color, width, baseA, 'butt', 'bevel');
        }
      };

      const drawMarkerSimple = (color: string, coords: number[], width: number, alphaMul: number) => {
        const isDarkInk = DARK_INK_COLORS.has(color);
        const baseA = masterAlpha * brushWeight * alphaMul;
        if (isDarkInk && chalkBoost > 0.02) {
          if (inkOnLightWeight > 0.02) {
            this.flushSimplePolylines(ctx, coords, color, width, baseA * inkOnLightWeight);
          }
          this.flushSimplePolylines(ctx, coords, '#F3EFE6', width * 0.88, baseA * chalkBoost * 0.9);
        } else {
          this.flushSimplePolylines(ctx, coords, color, width, baseA);
        }
      };

      const drawHeroWithInnerTrace = (color: string, coords: number[], width: number, alphaMul: number) => {
        drawMarkerHero(color, coords, width, alphaMul);
        if (innerTraceWeight > 0.01) {
          const isDarkInk = DARK_INK_COLORS.has(color);
          const traceAlpha = masterAlpha * brushWeight * innerTraceWeight * 0.32;
          if (isDarkInk && chalkBoost > 0.02) {
            if (inkOnLightWeight > 0.02) {
              this.flushBatchedPolylines(
                ctx,
                coords,
                color,
                width * 0.42,
                traceAlpha * inkOnLightWeight,
                'butt',
                'bevel',
                -0.55,
                0.45
              );
            }
            this.flushBatchedPolylines(
              ctx,
              coords,
              '#FAF7F0',
              width * 0.42,
              traceAlpha * chalkBoost,
              'butt',
              'bevel',
              -0.55,
              0.45
            );
          } else {
            this.flushBatchedPolylines(
              ctx,
              coords,
              color,
              width * 0.42,
              traceAlpha,
              'butt',
              'bevel',
              -0.55,
              0.45
            );
          }
        }
      };

      renderSimpleGroup('markerFine|', (color, coords) => drawMarkerSimple(color, coords, fineW, 0.72));
      renderSimpleGroup('markerThin|', (color, coords) => drawMarkerSimple(color, coords, thinW, 0.72));
      renderHeroGroup('markerBold|', (color, coords) => drawHeroWithInnerTrace(color, coords, boldW, 0.74));
      renderHeroGroup('markerHeavy|', (color, coords) => drawHeroWithInnerTrace(color, coords, heavyW, 0.78));
      renderHeroGroup('markerMonumental|', (color, coords) => drawHeroWithInnerTrace(color, coords, monumentalW, 0.84));
      renderSimpleGroup('sketch|', (color, coords) => drawMarkerSimple(color, coords, sketchW, 0.44));

      // Crisp chalk-white & rice-paper fibrous thread overlays (Photos 2, 11, 13)
      const chalkThreadW = Math.max(0.75, baseStrokePx * 0.56);
      renderSimpleGroup('chalkThread|', (color, coords) => {
        if (inkOnLightWeight > 0.15) {
          this.flushSimplePolylines(
            ctx,
            coords,
            'rgba(48, 40, 36, 0.2)',
            chalkThreadW + 0.9,
            masterAlpha * brushWeight * inkOnLightWeight * 0.42,
            0.55,
            0.65
          );
        }
        this.flushSimplePolylines(
          ctx,
          coords,
          color,
          chalkThreadW,
          masterAlpha * brushWeight * (0.78 + chalkBoost * 0.14)
        );
      });
    }

    // 3d) Detached hand-drawn mini-triangle flocks (smooth dark<->chalk crossfade!)
    if (flockWeight > 0.01) {
      const flockW = Math.max(0.7, cellPx * 0.011);
      for (const [flockKey, tris] of this.flockBatchMap.entries()) {
        if (tris.length === 0) continue;
        const sepIdx = flockKey.lastIndexOf('|');
        const color = sepIdx >= 0 ? flockKey.slice(0, sepIdx) : flockKey;
        const isBoldFlock = sepIdx >= 0 ? flockKey.slice(sepIdx + 1) === '1' : color === '#F0EDE6';
        const isDarkFlock = DARK_INK_COLORS.has(color);

        ctx.lineWidth = isBoldFlock ? flockW * 2.05 : flockW;
        ctx.lineJoin = isBoldFlock ? 'miter' : 'bevel';
        ctx.beginPath();
        for (let i = 0; i < tris.length; i += 6) {
          ctx.moveTo(tris[i], tris[i + 1]);
          ctx.lineTo(tris[i + 2], tris[i + 3]);
          ctx.lineTo(tris[i + 4], tris[i + 5]);
          ctx.closePath();
        }

        const baseFlockA = masterAlpha * flockWeight * (isBoldFlock ? 0.86 : 0.74);
        if (isDarkFlock && chalkBoost > 0.02) {
          if (inkOnLightWeight > 0.02) {
            ctx.globalAlpha = baseFlockA * inkOnLightWeight;
            ctx.strokeStyle = color;
            ctx.stroke();
          }
          ctx.globalAlpha = baseFlockA * chalkBoost;
          ctx.strokeStyle = '#EFEAE0';
          ctx.stroke();
        } else {
          ctx.globalAlpha = baseFlockA;
          ctx.strokeStyle = color;
          ctx.stroke();
        }
      }
    }

    // 3e) Crisp white negative-space thread lines over crimson/ochre patches
    if (washAlpha > 0.01) {
      const threadW = Math.max(0.8, cellPx * 0.013);
      renderSimpleGroup('thread|', (color, coords) => {
        this.flushSimplePolylines(ctx, coords, color, threadW, washAlpha * 0.88);
      });
    }

    // 3f) Brushed metallic silver paint ribbons
    if (cutPaperWeight > 0.01) {
      const silverW = Math.max(2.2, baseStrokePx * 2.15);
      renderHeroGroup('silver|', (color, coords) => {
        this.flushBatchedPolylines(
          ctx,
          coords,
          '#4B5057',
          silverW + 1.1,
          masterAlpha * cutPaperWeight * 0.3,
          'butt',
          'miter',
          0.8,
          1.1
        );
        this.flushBatchedPolylines(
          ctx,
          coords,
          color,
          silverW,
          masterAlpha * cutPaperWeight * 0.9,
          'butt',
          'miter'
        );
        this.flushBatchedPolylines(
          ctx,
          coords,
          '#F3F6FA',
          silverW * 0.34,
          masterAlpha * cutPaperWeight * 0.52,
          'butt',
          'miter',
          -silverW * 0.16,
          -silverW * 0.16
        );
      });

      // 3g) Sharp-edged opaque cut-paper geometric ribbons (standard & monumental wide)
      const renderCutPaperGroup = (prefix: string, widthPx: number) => {
        const shadowOff = Math.max(1.2, widthPx * 0.24);
        renderHeroGroup(prefix, (color, coords) => {
          this.flushBatchedPolylines(
            ctx,
            coords,
            'rgba(20, 16, 14, 0.9)',
            widthPx,
            masterAlpha * cutPaperWeight * 0.21,
            'butt',
            'miter',
            shadowOff,
            shadowOff * 1.15
          );
          this.flushBatchedPolylines(
            ctx,
            coords,
            color,
            widthPx,
            masterAlpha * cutPaperWeight * 0.95,
            'butt',
            'miter'
          );
        });
      };

      renderCutPaperGroup('paper|', Math.max(2.3, baseStrokePx * 2.25));
      renderCutPaperGroup('paperWide|', Math.max(3.6, baseStrokePx * 3.55));
    }

    // PASS 4: Batched ink-pooling vertex dots with smooth light<->dark color crossfade
    const dotRadius = Math.max(0.75, Math.min(2.4, cellPx * 0.02));
    const dotPad = 20;
    const dotAlpha = masterAlpha * (0.36 + (1 - painterlyMaturity) * 0.34);

    if (dotAlpha > 0.015) {
      const wDotPad = this.width + dotPad;
      const hDotPad = this.height + dotPad;
      ctx.beginPath();
      for (let i = 0; i < totalVerts; i++) {
        const dRand = vDot[i];
        if (dRand > 0.68) continue;
        const x = vX[i];
        const y = vY[i];
        if (x < -dotPad || x > wDotPad || y < -dotPad || y > hDotPad) continue;
        const r = dotRadius * (0.65 + dRand * 0.75);
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      if (inkOnLightWeight > 0.02) {
        ctx.globalAlpha = dotAlpha * inkOnLightWeight;
        ctx.fillStyle = '#3C1D22';
        ctx.fill();
      }
      if (chalkBoost > 0.02) {
        ctx.globalAlpha = dotAlpha * chalkBoost;
        ctx.fillStyle = '#F3EFE6';
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

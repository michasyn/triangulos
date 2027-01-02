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
  streamWashColor: string | null;
  streamCoreTris: Float32Array | null;
  streamGhostTris: Float32Array | null;
  streamDots: Float32Array | null;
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

export interface GlowingTriangleEvent {
  id: number;
  level: number;
  hx: number;
  hy: number;
  halfIdx: 0 | 1;
  biomeId: string;
  screenX: number;
  screenY: number;
  normX: number;
  normY: number;
  timestamp: number;
}

interface LightRaySpec {
  angle: number;
  lengthMul: number;
  widthMul: number;
  speed: number;
  phase: number;
}

interface ActiveGlowingTriangle {
  id: number;
  level: number;
  hx: number;
  hy: number;
  halfIdx: 0 | 1;
  biomeId: string;
  state: 'active' | 'burst';
  age: number;
  duration: number;
  burstAge: number;
  burstDuration: number;
  rays: LightRaySpec[];
  visible: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  radiusPx: number;
  stratumAlpha: number;
}

interface StratumLayerCache {
  level: number;
  seed: number;
  dpr: number;
  bufSize: number;
  bufHalf: number;
  cellPx: number;
  relDepth: number;
  darkness: number;
  anchorX: number;
  anchorY: number;
  isMultiplySplit: boolean;
  hasUnder: boolean;
  hasMul: boolean;
  hasOver: boolean;
  underCanvas: HTMLCanvasElement | null;
  underCtx: CanvasRenderingContext2D | null;
  mulCanvas: HTMLCanvasElement | null;
  mulCtx: CanvasRenderingContext2D | null;
  overCanvas: HTMLCanvasElement;
  overCtx: CanvasRenderingContext2D;
}

interface StratumStability {
  cellPx: number;
  relDepth: number;
  count: number;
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
  '#3B4252',
  '#22308A',
  '#283688',
  '#1F2B86',
  '#263496',
  '#2F3F9E',
  '#1F2D8A',
  '#263B9E',
  '#1E3A8A',
  '#27439A',
  '#263486',
  '#2A3682',
  '#243086',
  '#233B92',
  '#243892',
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

  // Smooth inertia targets & kinetic coasting velocities
  private pendingZoomDelta = 0;
  private zoomFocusX = 0;
  private zoomFocusY = 0;
  private pendingPanX = 0;
  private pendingPanY = 0;
  private panVelX = 0;
  private panVelY = 0;
  private zoomVelocity = 0;

  // Per-level integer origins, persistent parallax rotation angles, and deterministic caches
  private levelOrigins = new Map<number, LevelOrigin>();
  private levelParallaxAngle = new Map<number, number>();
  private vertexCache = new Map<number, Map<number, CachedVertexOffset>>();
  private cellCache = new Map<number, Map<number, CachedCellData>>();

  // Elastic spring-damper physics
  private physics = new MeshPhysics();
  private pulses: PulseWave[] = [];

  // Poetic luminous triangles emerging with crisp white rays
  private activeLight: ActiveGlowingTriangle | null = null;
  private nextLightCooldown = 5.5 + Math.random() * 2.5;
  private lightIdCounter = 1;

  // Pre-baked offscreen analog paper, watercolor stamps, glowing light sprites & gradient buffers
  private paperTile: HTMLCanvasElement | null = null;
  private paperPattern: CanvasPattern | null = null;
  private analogStamps: AnalogStampSet | null = null;
  private lightRayWedgeSprite: HTMLCanvasElement | null = null;
  private lightRayCoreSprite: HTMLCanvasElement | null = null;
  private lightBloomSprite: HTMLCanvasElement | null = null;
  private lightContrastSprite: HTMLCanvasElement | null = null;
  private bgGradCanvas: HTMLCanvasElement | null = null;
  private bgGradCtx: CanvasRenderingContext2D | null = null;
  private bgGradKey = '';
  private vigCanvas: HTMLCanvasElement | null = null;
  private vigCtx: CanvasRenderingContext2D | null = null;
  private vigKey = '';
  private elapsedTime = 0;
  private fadeInProgress = 1;

  // Offscreen stratum layer caches (massive CPU savings during rotation & panning!)
  private stratumCaches = new Map<number, StratumLayerCache>();
  private stratumStability = new Map<number, StratumStability>();

  // Reusable flat typed buffers (zero per-frame JS object allocations!)
  private vertsCapacity = 0;
  private vertsX = new Float32Array(0);
  private vertsY = new Float32Array(0);
  private vertsHx = new Int32Array(0);
  private vertsHy = new Int32Array(0);
  private vertsDot = new Float32Array(0);
  private rowMinGx = new Int32Array(256);

  // Categorized reusable bucket maps keyed directly by interned color strings (zero string concatenation!)
  private heroBoldSoft = new Map<string, number[]>();
  private heroBoldRich = new Map<string, number[]>();
  private heroHeavySoft = new Map<string, number[]>();
  private heroHeavyRich = new Map<string, number[]>();
  private heroMonuSoft = new Map<string, number[]>();
  private heroMonuRich = new Map<string, number[]>();
  private heroSilver = new Map<string, number[]>();
  private heroPaper = new Map<string, number[]>();
  private heroPaperWide = new Map<string, number[]>();

  private simpleHalo = new Map<string, number[]>();
  private simpleHair = new Map<string, number[]>();
  private simpleLace = new Map<string, number[]>();
  private simpleMicroLace = new Map<string, number[]>();
  private simpleFineSoft = new Map<string, number[]>();
  private simpleFineRich = new Map<string, number[]>();
  private simpleThinSoft = new Map<string, number[]>();
  private simpleThinRich = new Map<string, number[]>();
  private simpleSketch = new Map<string, number[]>();
  private simpleChalkThread = new Map<string, number[]>();
  private simplePatchThread = new Map<string, number[]>();

  private flockNormalBatchMap = new Map<string, number[]>();
  private flockBoldBatchMap = new Map<string, number[]>();
  private streamWashBatchMap = new Map<string, number[]>();
  private streamGhostBatchMap = new Map<string, number[]>();
  private streamCoreBatchMap = new Map<string, number[]>();
  private streamDotBatchMap = new Map<string, number[]>();
  private patchBatchMap = new Map<string, number[]>();

  // Flat queue of watercolor wash stamps per stratum: [stampIdx, mx, my, drawSize, rotAngle, stampAlpha]
  private washQueue: number[] = [];

  private readonly allBucketMaps: Map<string, number[]>[] = [
    this.heroBoldSoft,
    this.heroBoldRich,
    this.heroHeavySoft,
    this.heroHeavyRich,
    this.heroMonuSoft,
    this.heroMonuRich,
    this.heroSilver,
    this.heroPaper,
    this.heroPaperWide,
    this.simpleHalo,
    this.simpleHair,
    this.simpleLace,
    this.simpleMicroLace,
    this.simpleFineSoft,
    this.simpleFineRich,
    this.simpleThinSoft,
    this.simpleThinRich,
    this.simpleSketch,
    this.simpleChalkThread,
    this.simplePatchThread,
    this.flockNormalBatchMap,
    this.flockBoldBatchMap,
    this.streamWashBatchMap,
    this.streamGhostBatchMap,
    this.streamCoreBatchMap,
    this.streamDotBatchMap,
    this.patchBatchMap,
  ];

  // Viewport & DPR tracking
  private width = 1280;
  private height = 800;
  private liveDpr = 1;

  constructor(initialSeed = 104729) {
    this.seed = initialSeed;
    this.resetCamera();
  }

  private disposeStratumCache(cache: StratumLayerCache): void {
    if (cache.underCanvas) {
      cache.underCanvas.width = 0;
      cache.underCanvas.height = 0;
      cache.underCanvas = null;
      cache.underCtx = null;
    }
    if (cache.mulCanvas) {
      cache.mulCanvas.width = 0;
      cache.mulCanvas.height = 0;
      cache.mulCanvas = null;
      cache.mulCtx = null;
    }
    cache.overCanvas.width = 0;
    cache.overCanvas.height = 0;
  }

  private clearAllStratumCaches(): void {
    for (const cache of this.stratumCaches.values()) {
      this.disposeStratumCache(cache);
    }
    this.stratumCaches.clear();
    this.stratumStability.clear();
  }

  private initLightSprites(): void {
    if (!this.lightRayWedgeSprite) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createLinearGradient(0, 0, 256, 0);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        grad.addColorStop(0.36, 'rgba(255, 255, 255, 0.46)');
        grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.12)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, 28.5);
        g.lineTo(256, 0);
        g.lineTo(256, 64);
        g.lineTo(0, 35.5);
        g.closePath();
        g.fill();
      }
      this.lightRayWedgeSprite = c;
    }

    if (!this.lightRayCoreSprite) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 16;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createLinearGradient(0, 0, 256, 0);
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.42)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        g.strokeStyle = grad;
        g.lineWidth = 8;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(4, 8);
        g.lineTo(254, 8);
        g.stroke();
      }
      this.lightRayCoreSprite = c;
    }

    if (!this.lightBloomSprite) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createRadialGradient(128, 128, 7, 128, 128, 128);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        grad.addColorStop(0.38, 'rgba(255, 255, 255, 0.56)');
        grad.addColorStop(0.74, 'rgba(255, 255, 255, 0.16)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 256);
      }
      this.lightBloomSprite = c;
    }

    if (!this.lightContrastSprite) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createRadialGradient(128, 128, 21, 128, 128, 128);
        grad.addColorStop(0, 'rgba(38, 46, 66, 1)');
        grad.addColorStop(0.45, 'rgba(48, 56, 76, 0.42)');
        grad.addColorStop(1, 'rgba(48, 56, 76, 0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 256);
      }
      this.lightContrastSprite = c;
    }
  }

  public initAssets(ctx: CanvasRenderingContext2D): void {
    if (!this.paperTile) {
      this.paperTile = createPaperTextureTile(512, this.seed);
      this.paperPattern = ctx.createPattern(this.paperTile, 'repeat');
    }
    if (!this.analogStamps) {
      this.analogStamps = createAnalogStampSet(this.seed);
    }
    if (!this.lightRayWedgeSprite) {
      this.initLightSprites();
    }
  }

  public resize(width: number, height: number, dpr = this.liveDpr): void {
    const nextW = Math.max(1, width);
    const nextH = Math.max(1, height);
    const nextDpr = Math.max(0.5, dpr);
    if (nextW !== this.width || nextH !== this.height || Math.abs(nextDpr - this.liveDpr) > 0.01) {
      this.clearAllStratumCaches();
      this.bgGradKey = '';
      this.vigKey = '';
    }
    this.width = nextW;
    this.height = nextH;
    this.liveDpr = nextDpr;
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
    this.panVelX = 0;
    this.panVelY = 0;
    this.zoomVelocity = 0;
    this.levelOrigins.clear();
    this.levelParallaxAngle.clear();
    this.vertexCache.clear();
    this.cellCache.clear();
    this.clearAllStratumCaches();
    this.bgGradKey = '';
    this.vigKey = '';
    this.physics.clear();
    this.pulses = [];
    this.activeLight = null;
    this.nextLightCooldown = 5.5 + Math.random() * 2.5;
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
    if (Math.abs(this.pendingZoomDelta) > 2.5e-4) return false;
    if (Math.abs(this.zoomVelocity) > 0.002) return false;
    if (Math.abs(this.pendingRotationDelta) > 1e-4) return false;
    if (Math.abs(this.pendingPanX) > 0.08 || Math.abs(this.pendingPanY) > 0.08) return false;
    if (Math.abs(this.panVelX) > 0.8 || Math.abs(this.panVelY) > 0.8) return false;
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
    if (this.activeLight !== null) return false;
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
    return Math.abs(this.pendingZoomDelta) > 0.008 || Math.abs(this.zoomVelocity) > 0.025;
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
    this.zoomVelocity = 0;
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
    this.zoomVelocity = 0;
    this.pendingZoomDelta = 0;
    this.performZoom(deltaLevels, focusScreenX, focusScreenY);
  }

  public setPanInertia(vxPxPerSec: number, vyPxPerSec: number): void {
    if (this.reducedMotion) {
      this.panVelX = 0;
      this.panVelY = 0;
      return;
    }
    const maxSpeed = 2400;
    const speed = Math.hypot(vxPxPerSec, vyPxPerSec);
    if (speed < 18) return;
    const scale = speed > maxSpeed ? maxSpeed / speed : 1;
    this.panVelX = vxPxPerSec * scale;
    this.panVelY = vyPxPerSec * scale;
  }

  public setZoomInertia(levelsPerSec: number, focusScreenX: number, focusScreenY: number): void {
    if (this.reducedMotion) {
      this.zoomVelocity = 0;
      return;
    }
    if (Math.abs(levelsPerSec) < 0.03) return;
    this.zoomVelocity = Math.max(-3.0, Math.min(3.0, levelsPerSec));
    this.zoomFocusX = focusScreenX;
    this.zoomFocusY = focusScreenY;
  }

  public cancelInertia(): void {
    this.panVelX = 0;
    this.panVelY = 0;
    this.zoomVelocity = 0;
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
    const minCache = this.baseLevel - 1;
    const maxCache = this.baseLevel + 3;
    for (const [lvl, cache] of this.stratumCaches.entries()) {
      if (lvl < minCache || lvl > maxCache) {
        this.disposeStratumCache(cache);
        this.stratumCaches.delete(lvl);
      }
    }
    for (const lvl of this.stratumStability.keys()) {
      if (lvl < minCache || lvl > maxCache) this.stratumStability.delete(lvl);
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

  private getOrCreateVertexLevelMap(level: number): Map<number, CachedVertexOffset> {
    let lvlMap = this.vertexCache.get(level);
    if (!lvlMap) {
      lvlMap = new Map<number, CachedVertexOffset>();
      this.vertexCache.set(level, lvlMap);
    }
    return lvlMap;
  }

  private getOrCreateCellLevelMap(level: number): Map<number, CachedCellData> {
    let lvlMap = this.cellCache.get(level);
    if (!lvlMap) {
      lvlMap = new Map<number, CachedCellData>();
      this.cellCache.set(level, lvlMap);
    }
    return lvlMap;
  }

  /**
   * Cached organic vertex displacement (computed ONCE per vertex instead of 60x/sec).
   */
  private getVertexOffset(
    level: number,
    hx: number,
    hy: number,
    lvlMap: Map<number, CachedVertexOffset> = this.getOrCreateVertexLevelMap(level)
  ): CachedVertexOffset {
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
  private getCellData(
    level: number,
    hx: number,
    hy: number,
    lvlMap: Map<number, CachedCellData> = this.getOrCreateCellLevelMap(level)
  ): CachedCellData {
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

    let useStream = false;
    if (biome.flockBandWidth > 0 && flockPalette.length > 0) {
      if (biome.flockStyle === 'stream') {
        useStream = true;
      } else if (biome.flockStyle === 'mixed') {
        const mixField = fbm2D(hx * 0.09 + 5.2, hy * 0.09 - 9.1, level * 11 + 13, this.seed + 307);
        useStream = mixField >= 0.42;
      }
    }

    // Broader color coherence for flowing mosaic rivers so streams hold a unified hue across bends
    const colorShift = useStream ? 3 : 2;
    const flockIdx =
      flockPalette.length > 0
        ? Math.floor(
            hash3(hx >> colorShift, hy >> colorShift, level * 7 + 2, this.seed + 83) *
              flockPalette.length
          )
        : 0;

    let flockTris: CachedFlockTri[] | null = null;
    let streamCoreTris: Float32Array | null = null;
    let streamGhostTris: Float32Array | null = null;
    let streamDots: Float32Array | null = null;

    if (useStream) {
      const streamData = this.buildStreamMosaic(level, hx, hy, biome);
      if (streamData) {
        streamCoreTris = streamData.coreTris;
        streamGhostTris = streamData.ghostTris;
        streamDots = streamData.dots;
      }
    } else if (isFlockRiver) {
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
      isFlockRiver: isFlockRiver || streamCoreTris !== null,
      flockColor: flockPalette[flockIdx] ?? '#1F2B86',
      flockBold: biome.flockBold,
      flockTris,
      streamWashColor: streamCoreTris !== null ? biome.streamWashColor : null,
      streamCoreTris,
      streamGhostTris,
      streamDots,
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

  /**
   * Generates a flowing mosaic stream of tightly packed alternating hand-drawn triangles
   * inside cell (hx, hy) on an edge-consistent 3x3 sub-lattice.
   * Seamlessly transitions along the meandering S-curve between:
   * - Narrow rapids (finer subdivided mosaic triangles)
   * - Wide stepping-stone mosaic curves (alternating triangles with crisp paper gaps)
   * - Connected fineliner ink nets with vertex pooling dots (fuseT -> 1)
   * - Faint drifting ghost-echo triangles along the outer bank of the stream
   */
  private buildStreamMosaic(
    level: number,
    hx: number,
    hy: number,
    biome: BiomeStyle
  ): {
    coreTris: Float32Array | null;
    ghostTris: Float32Array | null;
    dots: Float32Array | null;
  } | null {
    const skew = (level & 1) === 0 ? 0.5 : -0.5;

    const sampleStreamVal = (twx: number, twy: number): number => {
      const warpX =
        (fbm2D(twx * 0.14 + 3.1, twy * 0.14 - 5.4, level * 15 + 1, this.seed + 211) - 0.5) * 2.4;
      const warpY =
        (fbm2D(twx * 0.14 - 6.7, twy * 0.14 + 2.3, level * 15 + 2, this.seed + 223) - 0.5) * 2.4;
      return fbm2D(
        (twx + warpX) * 0.17 - 8.3,
        (twy + warpY) * 0.17 + 14.1,
        level * 15 + 3,
        this.seed + 109
      );
    };

    // Fast cell-center early-out skips ~70% of cells outside stream proximity
    const cellWx = hx + 0.5 + (hy + 0.5) * skew;
    const cellWy = (hy + 0.5) * ROW_SCALE;
    const centerVal = sampleStreamVal(cellWx, cellWy);
    const maxReach = Math.max(0.14, biome.flockBandWidth * 2.5) + 0.15;
    if (Math.abs(centerVal - 0.5) > maxReach) return null;

    // 4x4 sub-lattice vertices with bit-for-bit identical tangential jitter on shared cell edges
    const gs = new Float32Array(16);
    const gt = new Float32Array(16);
    for (let it = 0; it <= 3; it++) {
      for (let is = 0; is <= 3; is++) {
        const subX = hx * 3 + is;
        const subY = hy * 3 + it;
        let s = is / 3;
        let t = it / 3;
        const innerS = is > 0 && is < 3;
        const innerT = it > 0 && it < 3;

        if (innerS && innerT) {
          s += (hash3(subX, subY, level * 31 + 1, this.seed + 401) - 0.5) * 0.15;
          t += (hash3(subX, subY, level * 31 + 2, this.seed + 409) - 0.5) * 0.15;
        } else if (innerS) {
          s += (hash3(subX, subY, level * 31 + 1, this.seed + 401) - 0.5) * 0.11;
        } else if (innerT) {
          t += (hash3(subX, subY, level * 31 + 2, this.seed + 409) - 0.5) * 0.11;
        }

        const idx = it * 4 + is;
        gs[idx] = s;
        gt[idx] = t;
      }
    }

    const coreOut: number[] = [];
    const ghostOut: number[] = [];
    const dotsOut: number[] = [];
    const dotEmitted = new Uint8Array(16);

    const pushShrunkTri = (
      target: number[],
      s0: number,
      t0: number,
      s1: number,
      t1: number,
      s2: number,
      t2: number,
      scale: number,
      rotNudge: number,
      driftS: number,
      driftT: number
    ) => {
      const sc = (s0 + s1 + s2) / 3;
      const tc = (t0 + t1 + t2) / 3;
      const ns0 = sc + (s0 - sc) * scale + (s1 - s0) * rotNudge + driftS;
      const nt0 = tc + (t0 - tc) * scale + (t1 - t0) * rotNudge + driftT;
      const ns1 = sc + (s1 - sc) * scale + (s2 - s1) * rotNudge + driftS;
      const nt1 = tc + (t1 - tc) * scale + (t2 - t1) * rotNudge + driftT;
      const ns2 = sc + (s2 - sc) * scale + (s0 - s2) * rotNudge + driftS;
      const nt2 = tc + (t2 - tc) * scale + (t0 - t2) * rotNudge + driftT;
      target.push(ns0, nt0, ns1, nt1, ns2, nt2);
    };

    const emitSubTri = (i0: number, i1: number, i2: number, triIdx: number) => {
      const s0 = gs[i0];
      const t0 = gt[i0];
      const s1 = gs[i1];
      const t1 = gt[i1];
      const s2 = gs[i2];
      const t2 = gt[i2];

      const sc = (s0 + s1 + s2) / 3;
      const tc = (t0 + t1 + t2) / 3;
      const twx = hx + sc + (hy + tc) * skew;
      const twy = (hy + tc) * ROW_SCALE;

      const sv = sampleStreamVal(twx, twy);
      const widthMod =
        0.62 +
        0.78 * fbm2D(twx * 0.12 + 12.1, twy * 0.12 + 4.7, level * 15 + 5, this.seed + 239);
      const bandDist = Math.abs(sv - 0.5);
      const coreHalfW = Math.max(0.048, biome.flockBandWidth * 0.88) * widthMod;
      const ghostHalfW = coreHalfW * 1.95;

      if (bandDist >= ghostHalfW) return;

      const triRand = hash4(hx, hy, level, 120 + triIdx, this.seed);
      const triRand2 = hash4(hx, hy, level, 150 + triIdx, this.seed);

      // Outer bank: faint hand-drawn ghost-echo triangles drifting beside the main current
      if (bandDist >= coreHalfW) {
        const outerT = (bandDist - coreHalfW) / Math.max(0.001, ghostHalfW - coreHalfW);
        if (triRand < 0.46 * (1 - outerT * 0.82)) {
          const ghostScale = 0.64 + triRand2 * 0.18;
          const rotNudge = (triRand - 0.23) * 0.07;
          pushShrunkTri(ghostOut, s0, t0, s1, t1, s2, t2, ghostScale, rotNudge, 0, 0);
        }
        return;
      }

      // Smooth mosaic <-> connected ink-net fusion along the stream
      const fuseField = fbm2D(
        twx * 0.14 + 19.4,
        twy * 0.14 - 11.2,
        level * 15 + 7,
        this.seed + 257
      );
      const fuseT = smoothstep(0.45, 0.72, fuseField);

      // Narrow rapids (tight low-width bends while detached): split into 4 crisp finer mosaic tris
      if (widthMod < 0.9 && fuseT < 0.28) {
        const m01s = (s0 + s1) * 0.5;
        const m01t = (t0 + t1) * 0.5;
        const m12s = (s1 + s2) * 0.5;
        const m12t = (t1 + t2) * 0.5;
        const m20s = (s2 + s0) * 0.5;
        const m20t = (t2 + t0) * 0.5;

        const quads: [number, number, number, number, number, number][] = [
          [s0, t0, m01s, m01t, m20s, m20t],
          [m01s, m01t, s1, t1, m12s, m12t],
          [m20s, m20t, m12s, m12t, s2, t2],
          [m01s, m01t, m12s, m12t, m20s, m20t],
        ];
        const edgeRatio = bandDist / Math.max(0.001, coreHalfW);
        for (let q = 0; q < 4; q++) {
          const qr = hash4(hx, hy, level, 180 + triIdx * 4 + q, this.seed);
          if (edgeRatio > 0.74 && qr < 0.34) continue;
          const [a0, b0, a1, b1, a2, b2] = quads[q];
          const miniScale = 0.73 + qr * 0.11;
          const miniRot = (qr - 0.5) * 0.055;
          pushShrunkTri(coreOut, a0, b0, a1, b1, a2, b2, miniScale, miniRot, 0, 0);
        }
        return;
      }

      // Standard stepping-stone mosaic seamlessly expanding to 1.00 in fused net segments
      const mosaicScale = 0.74 + triRand * 0.1;
      const scale = mosaicScale + (1.0 - mosaicScale) * fuseT;
      const looseAmt = 1.0 - fuseT;
      const rotNudge = (triRand2 - 0.5) * 0.055 * looseAmt;
      const driftS = (triRand - 0.5) * 0.016 * looseAmt;
      const driftT = (triRand2 - 0.5) * 0.016 * looseAmt;

      pushShrunkTri(coreOut, s0, t0, s1, t1, s2, t2, scale, rotNudge, driftS, driftT);

      // Tiny fineliner ink pooling dots at fused net junctions (owned uniquely by is<3 && it<3)
      if (fuseT > 0.56) {
        const dotStrength = smoothstep(0.56, 0.84, fuseT);
        const verts = [i0, i1, i2];
        for (let v = 0; v < 3; v++) {
          const vi = verts[v];
          const vis = vi & 3;
          const vit = vi >> 2;
          if (vis < 3 && vit < 3 && dotEmitted[vi] === 0) {
            dotEmitted[vi] = 1;
            dotsOut.push(gs[vi], gt[vi], dotStrength);
          }
        }
      }
    };

    // Cut every sub-quad along the short equilateral diagonal so mosaic triangles stay balanced
    let triIdx = 0;
    for (let it = 0; it < 3; it++) {
      for (let is = 0; is < 3; is++) {
        const p00 = it * 4 + is;
        const p10 = p00 + 1;
        const p01 = p00 + 4;
        const p11 = p01 + 1;
        if (skew > 0) {
          emitSubTri(p00, p10, p01, triIdx++);
          emitSubTri(p10, p11, p01, triIdx++);
        } else {
          emitSubTri(p00, p10, p11, triIdx++);
          emitSubTri(p00, p11, p01, triIdx++);
        }
      }
    }

    if (coreOut.length === 0 && ghostOut.length === 0) return null;
    return {
      coreTris: coreOut.length > 0 ? new Float32Array(coreOut) : null,
      ghostTris: ghostOut.length > 0 ? new Float32Array(ghostOut) : null,
      dots: dotsOut.length > 0 ? new Float32Array(dotsOut) : null,
    };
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

    // Smooth exponential glide-out for wheel, double-click, and keyboard zoom
    if (Math.abs(this.pendingZoomDelta) > 2.5e-4) {
      const zoomEase = 1 - Math.exp(-safeDt * (this.reducedMotion ? 9.5 : 1.95));
      const step = this.pendingZoomDelta * zoomEase;
      this.pendingZoomDelta -= step;
      this.performZoom(step, this.zoomFocusX, this.zoomFocusY);
    } else {
      this.pendingZoomDelta = 0;
    }

    // Smooth kinetic coasting after pinch-zoom gestures
    if (Math.abs(this.zoomVelocity) > 0.002) {
      this.performZoom(this.zoomVelocity * safeDt, this.zoomFocusX, this.zoomFocusY);
      this.zoomVelocity *= Math.exp(-safeDt * (this.reducedMotion ? 10 : 1.6));
    } else {
      this.zoomVelocity = 0;
    }

    if (Math.abs(this.pendingRotationDelta) > 1e-4) {
      const rotEase = 1 - Math.exp(-safeDt * (this.reducedMotion ? 10 : 2.4));
      const rotStep = this.pendingRotationDelta * rotEase;
      this.pendingRotationDelta -= rotStep;
      this.rotation += rotStep;
    } else {
      this.pendingRotationDelta = 0;
    }

    if (Math.abs(this.pendingPanX) > 0.08 || Math.abs(this.pendingPanY) > 0.08) {
      const panEase = 1 - Math.exp(-safeDt * (this.reducedMotion ? 10 : 2.3));
      this.panByPixels(this.pendingPanX * panEase, this.pendingPanY * panEase);
      this.pendingPanX *= 1 - panEase;
      this.pendingPanY *= 1 - panEase;
    } else {
      this.pendingPanX = 0;
      this.pendingPanY = 0;
    }

    // Smooth kinetic glide-out after mouse drag, touch pan, or pinch-pan
    if (Math.abs(this.panVelX) > 0.8 || Math.abs(this.panVelY) > 0.8) {
      this.panByPixels(this.panVelX * safeDt, this.panVelY * safeDt);
      const panDecay = Math.exp(-safeDt * (this.reducedMotion ? 10 : 1.55));
      this.panVelX *= panDecay;
      this.panVelY *= panDecay;
    } else {
      this.panVelX = 0;
      this.panVelY = 0;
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
    this.updateGlowingTriangle(safeDt);
  }

  /**
   * Returns true if the given screen coordinate lies over (or within a forgiving touch margin of)
   * the currently glowing interactive triangle.
   */
  public isPointOverGlowingTriangle(screenX: number, screenY: number): boolean {
    const light = this.activeLight;
    if (!light || light.state !== 'active' || !light.visible) return false;
    if (light.age < 0.14 || light.age > light.duration - 0.12) return false;

    const { x0, y0, x1, y1, x2, y2 } = light;
    // Exact barycentric point-in-triangle test
    const d1 = (screenX - x1) * (y0 - y1) - (x0 - x1) * (screenY - y1);
    const d2 = (screenX - x2) * (y1 - y2) - (x1 - x2) * (screenY - y2);
    const d3 = (screenX - x0) * (y2 - y0) - (x2 - x0) * (screenY - y0);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    if (!(hasNeg && hasPos)) return true;

    // Forgiving edge margin (18px) so rotating or slender triangles tap effortlessly on touch & desktop
    const marginSq = 18 * 18;
    const distToSegSq = (ax: number, ay: number, bx: number, by: number): number => {
      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      if (lenSq < 1e-4) {
        const dx = screenX - ax;
        const dy = screenY - ay;
        return dx * dx + dy * dy;
      }
      const t = Math.max(0, Math.min(1, ((screenX - ax) * abx + (screenY - ay) * aby) / lenSq));
      const px = ax + abx * t;
      const py = ay + aby * t;
      const dx = screenX - px;
      const dy = screenY - py;
      return dx * dx + dy * dy;
    };

    return (
      distToSegSq(x0, y0, x1, y1) <= marginSq ||
      distToSegSq(x1, y1, x2, y2) <= marginSq ||
      distToSegSq(x2, y2, x0, y0) <= marginSq
    );
  }

  /**
   * Checks if a tap/click hits the currently glowing triangle.
   * If hit, triggers the radiant light burst + elastic mesh pulse and returns the structured
   * event payload for the prepared action hook.
   */
  public tryActivateGlowingTriangle(screenX: number, screenY: number): GlowingTriangleEvent | null {
    if (!this.isPointOverGlowingTriangle(screenX, screenY)) return null;
    const light = this.activeLight!;
    light.state = 'burst';
    light.burstAge = 0;

    this.triggerPulse(light.cx, light.cy, 1.45);

    return {
      id: light.id,
      level: light.level,
      hx: light.hx,
      hy: light.hy,
      halfIdx: light.halfIdx,
      biomeId: light.biomeId,
      screenX: light.cx,
      screenY: light.cy,
      normX: Math.max(0, Math.min(1, light.cx / Math.max(1, this.width))),
      normY: Math.max(0, Math.min(1, light.cy / Math.max(1, this.height))),
      timestamp: Date.now(),
    };
  }

  private updateGlowingTriangle(dt: number): void {
    if (this.activeLight) {
      const light = this.activeLight;
      if (light.state === 'active') {
        light.age += dt;
        this.projectGlowingTriangle(light);
        if (light.age >= light.duration || (!light.visible && light.age > 0.65)) {
          this.activeLight = null;
          this.nextLightCooldown = 5 + Math.random() * 15;
        }
      } else {
        light.burstAge += dt;
        this.projectGlowingTriangle(light);
        if (light.burstAge >= light.burstDuration) {
          this.activeLight = null;
          this.nextLightCooldown = 5 + Math.random() * 15;
        }
      }
      return;
    }

    this.nextLightCooldown -= dt;
    if (this.nextLightCooldown <= 0) {
      const spawned = this.spawnGlowingTriangle();
      if (!spawned) {
        this.nextLightCooldown = 1.0;
      }
    }
  }

  private projectCellTriangle(
    level: number,
    hx: number,
    hy: number,
    halfIdx: 0 | 1
  ): {
    visible: boolean;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    cx: number;
    cy: number;
    radiusPx: number;
    areaPx: number;
    stratumAlpha: number;
    biomeId: string;
  } | null {
    const offset = level - this.baseLevel;
    if (offset < -1 || offset > 3) return null;

    const relDepth = offset - this.fracZoom;
    const stratumAlpha = this.getStratumAlpha(relDepth);
    if (stratumAlpha < 0.04) return null;

    const factor = Math.pow(SCALE_STEP, offset);
    const proj = this.getStratumProjection(offset, relDepth);
    const { cellPx, cosA, sinA, originX, originY } = proj;
    const camLX = this.camX * factor;
    const camLY = this.camY * factor;
    const origin = this.getOrigin(level);
    const gx = hx - origin.ox;
    const gy = hy - origin.oy;

    const projectCorner = (cgx: number, cgy: number): [number, number] => {
      const chx = cgx + origin.ox;
      const chy = cgy + origin.oy;
      const base = this.computeVertexWorld(chx, chy, level, cgx, cgy);
      const spring = this.physics.getDisplacement(level, chx, chy);
      const wx = base.wx + (spring ? spring.dx : 0);
      const wy = base.wy + (spring ? spring.dy : 0);
      const lx = (wx - camLX) * cellPx;
      const ly = (wy - camLY) * cellPx;
      return [originX + lx * cosA - ly * sinA, originY + lx * sinA + ly * cosA];
    };

    const [ax, ay] = projectCorner(gx, gy);
    const [bx, by] = projectCorner(gx + 1, gy);
    const [cxPt, cyPt] = projectCorner(gx, gy + 1);
    const [dxPt, dyPt] = projectCorner(gx + 1, gy + 1);

    const cell = this.getCellData(level, hx, hy);
    let x0: number, y0: number, x1: number, y1: number, x2: number, y2: number;
    if (cell.flip) {
      if (halfIdx === 0) {
        x0 = ax; y0 = ay; x1 = bx; y1 = by; x2 = dxPt; y2 = dyPt;
      } else {
        x0 = ax; y0 = ay; x1 = dxPt; y1 = dyPt; x2 = cxPt; y2 = cyPt;
      }
    } else if (halfIdx === 0) {
      x0 = ax; y0 = ay; x1 = bx; y1 = by; x2 = cxPt; y2 = cyPt;
    } else {
      x0 = bx; y0 = by; x1 = dxPt; y1 = dyPt; x2 = cxPt; y2 = cyPt;
    }

    const cx = (x0 + x1 + x2) / 3;
    const cy = (y0 + y1 + y2) / 3;
    const r0 = Math.hypot(x0 - cx, y0 - cy);
    const r1 = Math.hypot(x1 - cx, y1 - cy);
    const r2 = Math.hypot(x2 - cx, y2 - cy);
    const radiusPx = (r0 + r1 + r2) / 3;
    const areaPx = Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)) * 0.5;

    const margin = Math.max(90, radiusPx * 3.2);
    const visible =
      cx > -margin &&
      cx < this.width + margin &&
      cy > -margin &&
      cy < this.height + margin;

    return {
      visible,
      x0,
      y0,
      x1,
      y1,
      x2,
      y2,
      cx,
      cy,
      radiusPx,
      areaPx,
      stratumAlpha,
      biomeId: cell.biome.id,
    };
  }

  private projectGlowingTriangle(light: ActiveGlowingTriangle): void {
    const projected = this.projectCellTriangle(light.level, light.hx, light.hy, light.halfIdx);
    if (!projected) {
      light.visible = false;
      return;
    }
    light.visible = projected.visible;
    light.x0 = projected.x0;
    light.y0 = projected.y0;
    light.x1 = projected.x1;
    light.y1 = projected.y1;
    light.x2 = projected.x2;
    light.y2 = projected.y2;
    light.cx = projected.cx;
    light.cy = projected.cy;
    light.radiusPx = projected.radiusPx;
    light.stratumAlpha = projected.stratumAlpha;
    light.biomeId = projected.biomeId;
  }

  private spawnGlowingTriangle(): boolean {
    // Collect visible strata spanning smaller (deep) to larger (foreground) triangles
    const availableOffsets: Array<{ offset: number; cellPx: number }> = [];
    for (let offset = -1; offset <= 2; offset++) {
      const relDepth = offset - this.fracZoom;
      if (this.getStratumAlpha(relDepth) < 0.36) continue;
      const { cellPx } = this.getStratumProjection(offset, relDepth);
      if (cellPx >= 30 && cellPx <= 460) {
        availableOffsets.push({ offset, cellPx });
      }
    }
    if (availableOffsets.length === 0) return false;

    // Sort smallest -> largest so we can pick organically across small, medium, and large triangles
    availableOffsets.sort((a, b) => a.cellPx - b.cellPx);
    const tierRoll = Math.random();
    let pickIdx: number;
    let targetRadius: number;
    if (tierRoll < 0.35) {
      // Smaller jewel-like triangles
      pickIdx = 0;
      targetRadius = 28;
    } else if (tierRoll < 0.7) {
      // Medium triangles
      pickIdx = Math.floor(availableOffsets.length * 0.5);
      targetRadius = 78;
    } else {
      // Larger sunlit triangles
      pickIdx = availableOffsets.length - 1;
      targetRadius = 155;
    }

    // Try chosen stratum first, then fall back to remaining strata if needed
    const tryOrder = [
      availableOffsets[pickIdx],
      ...availableOffsets.filter((_, idx) => idx !== pickIdx),
    ];

    const minX = this.width * 0.14;
    const maxX = this.width * 0.86;
    const minY = this.height * 0.14;
    const maxY = this.height * 0.74; // Keep clear of bottom gallery controls

    type LightCandidate = {
      level: number;
      hx: number;
      hy: number;
      halfIdx: 0 | 1;
      score: number;
      proj: NonNullable<ReturnType<TriangleFractalEngine['projectCellTriangle']>>;
    };

    const pickFromStratum = (offset: number): LightCandidate | null => {
      const relDepth = offset - this.fracZoom;
      const level = this.baseLevel + offset;
      const factor = Math.pow(SCALE_STEP, offset);
      const proj = this.getStratumProjection(offset, relDepth);
      const { cellPx, cosA, sinA, originX, originY } = proj;

      const camLX = this.camX * factor;
      const camLY = this.camY * factor;
      const origin = this.getOrigin(level);
      const skew = (level & 1) === 0 ? 0.5 : -0.5;
      const invCell = 1 / cellPx;

      let stratumBest: LightCandidate | null = null;

      for (let attempt = 0; attempt < 18; attempt++) {
        const targetSx = minX + Math.random() * (maxX - minX);
        const targetSy = minY + Math.random() * (maxY - minY);
        const relX = targetSx - originX;
        const relY = targetSy - originY;
        const wx = camLX + (relX * cosA + relY * sinA) * invCell;
        const wy = camLY + (-relX * sinA + relY * cosA) * invCell;

        const gy = Math.floor(wy / ROW_SCALE);
        const gx = Math.floor(wx - gy * skew);
        const hx = gx + origin.ox;
        const hy = gy + origin.oy;

        for (const halfIdx of [0, 1] as const) {
          const candidate = this.projectCellTriangle(level, hx, hy, halfIdx);
          if (!candidate || !candidate.visible) continue;
          if (
            candidate.cx < minX ||
            candidate.cx > maxX ||
            candidate.cy < minY ||
            candidate.cy > maxY
          ) {
            continue;
          }
          if (candidate.radiusPx < 15 || candidate.radiusPx > 270) continue;

          // Quality score prefers well-proportioned triangles matching the rolled size class
          const equilateralArea = 1.299 * candidate.radiusPx * candidate.radiusPx;
          const proportion = Math.min(1, candidate.areaPx / Math.max(1, equilateralArea));
          if (proportion < 0.34) continue;

          const sizeScore = 1 - Math.min(1, Math.abs(candidate.radiusPx - targetRadius) / 140);
          const score = proportion * 0.5 + sizeScore * 0.35 + Math.random() * 0.35;
          if (!stratumBest || score > stratumBest.score) {
            stratumBest = { level, hx, hy, halfIdx, score, proj: candidate };
          }
        }
      }

      return stratumBest;
    };

    let best: LightCandidate | null = null;
    for (const candidateStratum of tryOrder) {
      const found = pickFromStratum(candidateStratum.offset);
      if (found) {
        best = found;
        break;
      }
    }

    if (!best) return false;
    const chosenLevel = best.level;

    const rayCount = 9;
    const baseAngle = Math.random() * Math.PI * 2;
    const rays: LightRaySpec[] = [];
    for (let i = 0; i < rayCount; i++) {
      const jitter = (Math.random() - 0.5) * ((Math.PI * 2) / rayCount) * 0.55;
      rays.push({
        angle: baseAngle + (i / rayCount) * Math.PI * 2 + jitter,
        lengthMul: 2.3 + Math.random() * 1.75,
        widthMul: 0.045 + Math.random() * 0.042,
        speed: 0.45 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
      });
    }

    this.activeLight = {
      id: this.lightIdCounter++,
      level: chosenLevel,
      hx: best.hx,
      hy: best.hy,
      halfIdx: best.halfIdx,
      biomeId: best.proj.biomeId,
      state: 'active',
      age: 0,
      duration: 3 + Math.random() * 5, // Varies organically between 3 and 8 seconds
      burstAge: 0,
      burstDuration: 1.05,
      rays,
      visible: best.proj.visible,
      x0: best.proj.x0,
      y0: best.proj.y0,
      x1: best.proj.x1,
      y1: best.proj.y1,
      x2: best.proj.x2,
      y2: best.proj.y2,
      cx: best.proj.cx,
      cy: best.proj.cy,
      radiusPx: best.proj.radiusPx,
      stratumAlpha: best.proj.stratumAlpha,
    };

    return true;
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

  private renderBackgroundBuffer(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    glowCx: number,
    glowCy: number,
    atmosphere: BackgroundAtmosphere,
    useCache: boolean
  ): void {
    const cx = w * 0.5;
    const cy = h * 0.5;
    if (!useCache) {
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
      return;
    }

    const maxDim = Math.max(w, h);
    const scale = 256 / maxDim;
    const bw = Math.max(64, Math.round(w * scale));
    const bh = Math.max(64, Math.round(h * scale));

    if (!this.bgGradCanvas) {
      this.bgGradCanvas = document.createElement('canvas');
      this.bgGradCtx = this.bgGradCanvas.getContext('2d', { alpha: false });
    }
    if (this.bgGradCanvas.width !== bw || this.bgGradCanvas.height !== bh) {
      this.bgGradCanvas.width = bw;
      this.bgGradCanvas.height = bh;
      this.bgGradKey = '';
    }

    const qx = Math.round(glowCx * scale * 2);
    const qy = Math.round(glowCy * scale * 2);
    const key = `${bw}|${bh}|${qx}|${qy}|${atmosphere.centerCss}|${atmosphere.edgeCss}`;
    if (key !== this.bgGradKey && this.bgGradCtx) {
      const g = this.bgGradCtx;
      const bgGrad = g.createRadialGradient(
        glowCx * scale,
        glowCy * scale,
        Math.min(bw, bh) * 0.12,
        bw * 0.5,
        bh * 0.5,
        Math.hypot(bw, bh) * 0.68
      );
      bgGrad.addColorStop(0, atmosphere.centerCss);
      bgGrad.addColorStop(1, atmosphere.edgeCss);
      g.fillStyle = bgGrad;
      g.fillRect(0, 0, bw, bh);
      this.bgGradKey = key;
    }

    ctx.drawImage(this.bgGradCanvas, 0, 0, w, h);
  }

  private renderVignetteBuffer(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    atmosphere: BackgroundAtmosphere,
    useCache: boolean
  ): void {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const vr = Math.round(atmosphere.edgeRgb[0] * 0.58);
    const vg = Math.round(atmosphere.edgeRgb[1] * 0.58);
    const vb = Math.round(atmosphere.edgeRgb[2] * 0.58);
    const va = 0.15 + atmosphere.darkness * 0.22;

    if (!useCache) {
      const vig = ctx.createRadialGradient(
        cx,
        cy,
        Math.min(w, h) * 0.36,
        cx,
        cy,
        Math.hypot(w, h) * 0.64
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, `rgba(${vr}, ${vg}, ${vb}, ${va})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const maxDim = Math.max(w, h);
    const scale = 256 / maxDim;
    const bw = Math.max(64, Math.round(w * scale));
    const bh = Math.max(64, Math.round(h * scale));

    if (!this.vigCanvas) {
      this.vigCanvas = document.createElement('canvas');
      this.vigCtx = this.vigCanvas.getContext('2d');
    }
    if (this.vigCanvas.width !== bw || this.vigCanvas.height !== bh) {
      this.vigCanvas.width = bw;
      this.vigCanvas.height = bh;
      this.vigKey = '';
    }

    const qa = Math.round(va * 255);
    const key = `${bw}|${bh}|${vr}|${vg}|${vb}|${qa}`;
    if (key !== this.vigKey && this.vigCtx) {
      const g = this.vigCtx;
      g.clearRect(0, 0, bw, bh);
      const vig = g.createRadialGradient(
        bw * 0.5,
        bh * 0.5,
        Math.min(bw, bh) * 0.36,
        bw * 0.5,
        bh * 0.5,
        Math.hypot(bw, bh) * 0.64
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, `rgba(${vr}, ${vg}, ${vb}, ${va})`);
      g.fillStyle = vig;
      g.fillRect(0, 0, bw, bh);
      this.vigKey = key;
    }

    ctx.drawImage(this.vigCanvas, 0, 0, w, h);
  }

  public render(ctx: CanvasRenderingContext2D, allowLayerCache = true): void {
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
    this.renderBackgroundBuffer(ctx, w, h, glowCx, glowCy, atmosphere, allowLayerCache);

    // 2) Render overlapping fractal strata (deepest emerging +3 -> bold passing foreground -1)
    for (let offset = 3; offset >= -1; offset--) {
      const relDepth = offset - this.fracZoom;
      this.renderStratum(
        ctx,
        this.baseLevel + offset,
        offset,
        relDepth,
        atmosphere,
        allowLayerCache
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

    // 3b) Poetic pure-white glowing triangle with crisp emerging light rays
    if (this.activeLight && this.activeLight.visible) {
      this.renderGlowingTriangle(ctx, this.activeLight, atmosphere);
    }

    // 4) Soft atmospheric corner shading
    this.renderVignetteBuffer(ctx, w, h, atmosphere, allowLayerCache);

    if (this.fadeInProgress < 1) {
      ctx.fillStyle = `rgba(${atmosphere.centerRgb[0]}, ${atmosphere.centerRgb[1]}, ${atmosphere.centerRgb[2]}, ${
        1 - this.fadeInProgress
      })`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  /**
   * Renders a pure radiant white luminous triangle with crisp emerging volumetric light rays
   * using pre-baked gradient sprites (zero per-frame gradient allocations).
   */
  private renderGlowingTriangle(
    ctx: CanvasRenderingContext2D,
    light: ActiveGlowingTriangle,
    atmosphere: BackgroundAtmosphere
  ): void {
    const isBurst = light.state === 'burst';
    const burstT = isBurst ? Math.min(1, light.burstAge / light.burstDuration) : 0;

    let intensity = 0;
    if (isBurst) {
      const flashCurve =
        burstT < 0.14
          ? 1 + (burstT / 0.14) * 0.85
          : (1 - smoothstep(0.14, 1.0, burstT)) * 1.85;
      intensity = Math.max(0, flashCurve * light.stratumAlpha);
    } else {
      const fadeInSpan = Math.min(1.25, light.duration * 0.24);
      const fadeOutSpan = Math.min(1.5, light.duration * 0.28);
      const fadeIn = smoothstep(0, fadeInSpan, light.age);
      const fadeOut = 1 - smoothstep(light.duration - fadeOutSpan, light.duration, light.age);
      const breath = this.reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(light.age * 2.5);
      intensity = fadeIn * fadeOut * breath * light.stratumAlpha;
    }

    if (intensity < 0.01) return;

    const { x0, y0, x1, y1, x2, y2, cx, cy, radiusPx } = light;
    const r = Math.max(15, radiusPx);
    const clampedInt = Math.min(1, intensity);
    const lightGroundWeight = 1 - smoothstep(0.2, 0.56, atmosphere.darkness);

    ctx.save();

    // 1) Whisper-subtle optical aperture contrast on bright paper (pre-baked sprite)
    if (lightGroundWeight > 0.02 && this.lightContrastSprite) {
      const contrastR = r * (isBurst ? 3.1 : 2.55);
      const contrastStrength = lightGroundWeight * clampedInt * (isBurst ? 0.2 : 0.16);
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = contrastStrength;
      ctx.drawImage(
        this.lightContrastSprite,
        cx - contrastR,
        cy - contrastR,
        contrastR * 2,
        contrastR * 2
      );
    }

    // 2) Crisp pure-white volumetric light rays using pre-baked wedge + core sprites
    ctx.globalCompositeOperation = 'screen';
    const animTime = light.age + (isBurst ? light.burstAge * 2.2 : 0);
    const burstReach = isBurst ? 1 + smoothstep(0, 0.65, burstT) * 1.25 : 1;
    const rayAlphaScale = Math.min(1, intensity * (isBurst ? 0.98 : 0.92));
    const coreH = Math.max(1.25, r * 0.032) * (isBurst ? 1.35 : 1) * 2.0;

    if (this.lightRayWedgeSprite && this.lightRayCoreSprite) {
      const baseTransform = ctx.getTransform();
      const wedgeSprite = this.lightRayWedgeSprite;
      const coreSprite = this.lightRayCoreSprite;
      const coreAlpha = Math.min(1, rayAlphaScale * 1.05);

      for (let i = 0; i < light.rays.length; i++) {
        const ray = light.rays[i];
        const sway = this.reducedMotion ? 0 : Math.sin(animTime * ray.speed + ray.phase) * 0.032;
        const shimmer = this.reducedMotion
          ? 1
          : 0.88 + 0.12 * Math.sin(animTime * (1.7 + ray.speed * 3.1) + ray.phase);
        const ang = ray.angle + sway;
        const len = Math.max(48, r * ray.lengthMul * shimmer * burstReach);
        const halfSpread = ray.widthMul * (isBurst ? 1.18 : 1);
        const tipHalfW = Math.max(4, len * Math.tan(halfSpread));

        ctx.setTransform(baseTransform);
        ctx.translate(cx, cy);
        ctx.rotate(ang);

        ctx.globalAlpha = rayAlphaScale;
        ctx.drawImage(wedgeSprite, 0, -tipHalfW, len, tipHalfW * 2);

        ctx.globalAlpha = coreAlpha;
        ctx.drawImage(coreSprite, 0, -coreH * 0.5, len, coreH);
      }
      ctx.setTransform(baseTransform);
    }

    // 3) Luminous central white bloom brightening surrounding painted lines (pre-baked sprite)
    if (this.lightBloomSprite) {
      const bloomR = r * (isBurst ? 2.4 + burstT * 1.3 : 1.78);
      ctx.globalAlpha = clampedInt;
      ctx.drawImage(
        this.lightBloomSprite,
        cx - bloomR,
        cy - bloomR,
        bloomR * 2,
        bloomR * 2
      );
    }

    // 4) Exact pure-white radiant fill & crisp illuminated border of the triangle itself
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.min(1, intensity * (isBurst ? 1.0 : 0.94));
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2.0, r * 0.052) * (isBurst ? 1.4 : 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Crisp 4-point white star glints at the triangle's 3 vertices
    const glintLen = Math.max(8, r * 0.24) * (isBurst ? 1.55 : 1);
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(1.1, r * 0.024);
    ctx.globalAlpha = Math.min(1, intensity * 0.92);
    ctx.beginPath();
    ctx.moveTo(x0 - glintLen, y0);
    ctx.lineTo(x0 + glintLen, y0);
    ctx.moveTo(x0, y0 - glintLen);
    ctx.lineTo(x0, y0 + glintLen);
    ctx.moveTo(x1 - glintLen, y1);
    ctx.lineTo(x1 + glintLen, y1);
    ctx.moveTo(x1, y1 - glintLen);
    ctx.lineTo(x1, y1 + glintLen);
    ctx.moveTo(x2 - glintLen, y2);
    ctx.lineTo(x2 + glintLen, y2);
    ctx.moveTo(x2, y2 - glintLen);
    ctx.lineTo(x2, y2 + glintLen);
    ctx.stroke();

    // 5) Tap burst: crisp expanding pure-white light ring
    if (isBurst) {
      const ringR = r * (0.75 + smoothstep(0, 1, burstT) * 3.5);
      const ringAlpha = (1 - burstT) * (1 - burstT) * light.stratumAlpha;
      if (ringAlpha > 0.01) {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(1, ringAlpha * 0.95);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.6, (1 - burstT) * 4.2);
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /**
   * 3-segment organic hand-drawn edge (2 inflection kinks) pushed directly into a categorized bucket.
   * Zero string concatenation or prefix allocation!
   */
  private pushHeroEdge(
    bucket: Map<string, number[]>,
    color: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    kinkA: number,
    kinkB: number,
    overshoot: number
  ): void {
    let arr = bucket.get(color);
    if (!arr) {
      arr = [];
      bucket.set(color, arr);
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
   * Lightweight 2-segment organic hand-drawn edge (1 midpoint kink) pushed directly into a categorized bucket.
   */
  private pushSimpleEdge(
    bucket: Map<string, number[]>,
    color: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    kink: number,
    overshoot: number
  ): void {
    let arr = bucket.get(color);
    if (!arr) {
      arr = [];
      bucket.set(color, arr);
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

  /**
   * Builds a reusable Path2D once for multi-pass hero strokes (soft bleed + main + inner trace / shadows).
   */
  private buildHeroPath(coords: number[]): Path2D {
    const p = new Path2D();
    for (let i = 0; i < coords.length; i += 8) {
      p.moveTo(coords[i], coords[i + 1]);
      p.lineTo(coords[i + 2], coords[i + 3]);
      p.lineTo(coords[i + 4], coords[i + 5]);
      p.lineTo(coords[i + 6], coords[i + 7]);
    }
    return p;
  }

  /**
   * Builds a reusable Path2D once for multi-pass simple strokes (shadow + main / dual blend).
   */
  private buildSimplePath(coords: number[]): Path2D {
    const p = new Path2D();
    for (let i = 0; i < coords.length; i += 6) {
      p.moveTo(coords[i], coords[i + 1]);
      p.lineTo(coords[i + 2], coords[i + 3]);
      p.lineTo(coords[i + 4], coords[i + 5]);
    }
    return p;
  }

  private traceSimpleDirect(ctx: CanvasRenderingContext2D, coords: number[]): void {
    ctx.beginPath();
    for (let i = 0; i < coords.length; i += 6) {
      ctx.moveTo(coords[i], coords[i + 1]);
      ctx.lineTo(coords[i + 2], coords[i + 3]);
      ctx.lineTo(coords[i + 4], coords[i + 5]);
    }
  }

  private strokePath2D(
    ctx: CanvasRenderingContext2D,
    path: Path2D,
    strokeStyle: string,
    lineWidth: number,
    alpha: number,
    offsetX = 0,
    offsetY = 0
  ): void {
    if (alpha < 0.008) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    if (offsetX !== 0 || offsetY !== 0) {
      ctx.translate(offsetX, offsetY);
      ctx.stroke(path);
      ctx.translate(-offsetX, -offsetY);
    } else {
      ctx.stroke(path);
    }
  }

  private ensureCacheCanvas(
    existing: HTMLCanvasElement | null,
    existingCtx: CanvasRenderingContext2D | null,
    physSize: number,
    bufSize: number,
    dpr: number
  ): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
    const canvas = existing ?? document.createElement('canvas');
    if (canvas.width !== physSize || canvas.height !== physSize) {
      canvas.width = physSize;
      canvas.height = physSize;
    }
    const c = existingCtx ?? canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, bufSize, bufSize);
    return { canvas, ctx: c };
  }

  private renderStratum(
    ctx: CanvasRenderingContext2D,
    level: number,
    offset: number,
    relDepth: number,
    atmosphere: BackgroundAtmosphere,
    allowLayerCache: boolean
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

    // Wrap-invariant absolute stratum camera coordinates
    const anchorX = camLX + origin.ox + origin.oy * skew;
    const anchorY = camLY + origin.oy * ROW_SCALE;

    const multiplyWeight = 1 - smoothstep(0.26, 0.54, atmosphere.darkness);
    const isCleanBlendMode = multiplyWeight >= 0.99 || multiplyWeight <= 0.01;
    const hasActiveSprings = this.physics.hasLevel(level);

    // Track per-level zoom/depth stability so we only bake offscreen buffers once scale stabilizes
    let stab = this.stratumStability.get(level);
    if (!stab) {
      stab = { cellPx, relDepth, count: 0 };
      this.stratumStability.set(level, stab);
    }
    if (Math.abs(cellPx - stab.cellPx) < 0.02 && Math.abs(relDepth - stab.relDepth) < 0.0005) {
      stab.count = Math.min(10, stab.count + 1);
    } else {
      stab.cellPx = cellPx;
      stab.relDepth = relDepth;
      stab.count = 0;
    }

    const diag = Math.ceil(Math.hypot(this.width, this.height));
    const panMargin = Math.min(136, Math.max(64, Math.round(Math.min(this.width, this.height) * 0.13)));
    const bufSize = diag + panMargin * 2;
    const bufHalf = bufSize * 0.5;
    const dpr = this.liveDpr;
    const physSize = Math.round(bufSize * dpr);

    const canUseCache =
      allowLayerCache &&
      isCleanBlendMode &&
      !hasActiveSprings &&
      !this.autopilot &&
      !this.isActivelyZooming() &&
      stab.count >= 2 &&
      physSize <= 3072;

    if (canUseCache) {
      const rView = diag * 0.5;
      let cache = this.stratumCaches.get(level);
      let cacheValid = false;

      if (
        cache &&
        cache.seed === this.seed &&
        cache.dpr === dpr &&
        cache.bufSize === bufSize &&
        cache.isMultiplySplit === (multiplyWeight >= 0.99) &&
        Math.abs(cache.cellPx - cellPx) < 0.02 &&
        Math.abs(cache.relDepth - relDepth) < 0.0005 &&
        Math.abs(cache.darkness - atmosphere.darkness) < 0.006
      ) {
        const dWorldX = cache.anchorX - anchorX;
        const dWorldY = cache.anchorY - anchorY;
        const shiftX =
          originX - this.width * 0.5 + (dWorldX * cosA - dWorldY * sinA) * cellPx;
        const shiftY =
          originY - this.height * 0.5 + (dWorldX * sinA + dWorldY * cosA) * cellPx;
        if (Math.hypot(shiftX, shiftY) + rView <= cache.bufHalf - 6) {
          cacheValid = true;
        }
      }

      if (!cacheValid) {
        const isMultiplySplit = multiplyWeight >= 0.99;
        const overTarget = this.ensureCacheCanvas(
          cache?.overCanvas ?? null,
          cache?.overCtx ?? null,
          physSize,
          bufSize,
          dpr
        );

        let mulCanvas: HTMLCanvasElement | null = cache?.mulCanvas ?? null;
        let mulCtx: CanvasRenderingContext2D | null = cache?.mulCtx ?? null;
        if (isMultiplySplit) {
          const mulTarget = this.ensureCacheCanvas(mulCanvas, mulCtx, physSize, bufSize, dpr);
          mulCanvas = mulTarget.canvas;
          mulCtx = mulTarget.ctx;
        } else if (mulCanvas) {
          mulCanvas.width = 0;
          mulCanvas.height = 0;
          mulCanvas = null;
          mulCtx = null;
        }

        const underExistingCanvas = cache?.underCanvas ?? null;
        const underExistingCtx = cache?.underCtx ?? null;
        let underCanvas: HTMLCanvasElement | null = null;
        let underCtx: CanvasRenderingContext2D | null = null;

        const getUnderCtx = (): CanvasRenderingContext2D => {
          if (!isMultiplySplit) return overTarget.ctx;
          if (!underCtx) {
            const uTarget = this.ensureCacheCanvas(
              underExistingCanvas,
              underExistingCtx,
              physSize,
              bufSize,
              dpr
            );
            underCanvas = uTarget.canvas;
            underCtx = uTarget.ctx;
          }
          return underCtx;
        };

        const baked = this.renderStratumContent(
          isMultiplySplit ? mulCtx! : overTarget.ctx,
          overTarget.ctx,
          getUnderCtx,
          isMultiplySplit,
          level,
          relDepth,
          masterAlpha,
          cellPx,
          0, // Bake world-aligned (angle = 0) so ANY rotation only rotates the cached image!
          1,
          0,
          bufHalf,
          bufHalf,
          bufSize,
          bufSize,
          camLX,
          camLY,
          origin,
          skew,
          atmosphere,
          multiplyWeight
        );

        // Release lazy underCanvas if unused on this bake
        if (!baked.hasUnder && underExistingCanvas && underExistingCanvas !== underCanvas) {
          underExistingCanvas.width = 0;
          underExistingCanvas.height = 0;
        }

        cache = {
          level,
          seed: this.seed,
          dpr,
          bufSize,
          bufHalf,
          cellPx,
          relDepth,
          darkness: atmosphere.darkness,
          anchorX,
          anchorY,
          isMultiplySplit,
          hasUnder: baked.hasUnder,
          hasMul: baked.hasMul,
          hasOver: baked.hasOver,
          underCanvas: baked.hasUnder ? underCanvas : null,
          underCtx: baked.hasUnder ? underCtx : null,
          mulCanvas,
          mulCtx,
          overCanvas: overTarget.canvas,
          overCtx: overTarget.ctx,
        };
        this.stratumCaches.set(level, cache);
      }

      if (cache) {
        const dWorldX = cache.anchorX - anchorX;
        const dWorldY = cache.anchorY - anchorY;
        ctx.save();
        ctx.translate(originX, originY);
        ctx.rotate(angle);
        ctx.translate(dWorldX * cellPx, dWorldY * cellPx);
        ctx.globalAlpha = 1;

        if (cache.isMultiplySplit) {
          if (cache.hasUnder && cache.underCanvas) {
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cache.underCanvas, -cache.bufHalf, -cache.bufHalf, cache.bufSize, cache.bufSize);
          }
          if (cache.hasMul && cache.mulCanvas) {
            ctx.globalCompositeOperation = 'multiply';
            ctx.drawImage(cache.mulCanvas, -cache.bufHalf, -cache.bufHalf, cache.bufSize, cache.bufSize);
          }
          if (cache.hasOver) {
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cache.overCanvas, -cache.bufHalf, -cache.bufHalf, cache.bufSize, cache.bufSize);
          }
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(cache.overCanvas, -cache.bufHalf, -cache.bufHalf, cache.bufSize, cache.bufSize);
        }

        ctx.restore();
        return;
      }
    }

    // Direct live rendering (used during active zoom, spring deformation, blend transition, or 2x snapshot export)
    this.renderStratumContent(
      ctx,
      ctx,
      () => ctx,
      false,
      level,
      relDepth,
      masterAlpha,
      cellPx,
      angle,
      cosA,
      sinA,
      originX,
      originY,
      this.width,
      this.height,
      camLX,
      camLY,
      origin,
      skew,
      atmosphere,
      multiplyWeight
    );
  }

  private renderStratumContent(
    mulCtx: CanvasRenderingContext2D,
    overCtx: CanvasRenderingContext2D,
    getUnderCtx: () => CanvasRenderingContext2D,
    isSplitTarget: boolean,
    level: number,
    relDepth: number,
    masterAlpha: number,
    cellPx: number,
    angle: number,
    cosA: number,
    sinA: number,
    originX: number,
    originY: number,
    viewW: number,
    viewH: number,
    camLX: number,
    camLY: number,
    origin: LevelOrigin,
    skew: number,
    atmosphere: BackgroundAtmosphere,
    multiplyWeight: number
  ): { hasUnder: boolean; hasMul: boolean; hasOver: boolean } {
    // Exact tight rotated-viewport AABB in stratum world space
    const pad = cellPx * 1.45;
    const sx0 = -pad - originX;
    const sx1 = viewW + pad - originX;
    const sy0 = -pad - originY;
    const sy1 = viewH + pad - originY;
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
    if (cols <= 2 || rows <= 1 || totalVerts > 18000) {
      return { hasUnder: false, hasMul: false, hasOver: false };
    }

    this.ensureVertBuffers(totalVerts, rows);
    const vX = this.vertsX;
    const vY = this.vertsY;
    const vHx = this.vertsHx;
    const vHy = this.vertsHy;
    const vDot = this.vertsDot;
    const rowStarts = this.rowMinGx;

    // Hoist per-level caches & spring map ONCE per stratum (eliminates thousands of Map.get calls!)
    const vertLvlMap = this.getOrCreateVertexLevelMap(level);
    const cellLvlMap = this.getOrCreateCellLevelMap(level);
    const springMap = this.physics.getLevelMap(level);

    // Precompute screen vertices into flat typed arrays (zero object allocations!)
    if (!springMap) {
      for (let ry = 0; ry < rows; ry++) {
        const gy = minGy + ry;
        const hy = gy + origin.oy;
        const startGx = Math.floor(minWX - gy * skew) - 1;
        rowStarts[ry] = startGx;
        const rowOffset = ry * cols;
        const gySkew = gy * skew;
        const gyRow = gy * ROW_SCALE;

        for (let rx = 0; rx < cols; rx++) {
          const gx = startGx + rx;
          const hx = gx + origin.ox;
          const off = this.getVertexOffset(level, hx, hy, vertLvlMap);

          const lx = (gx + gySkew + off.jx - camLX) * cellPx;
          const ly = (gyRow + off.jy - camLY) * cellPx;

          const idx = rowOffset + rx;
          vX[idx] = originX + lx * cosA - ly * sinA;
          vY[idx] = originY + lx * sinA + ly * cosA;
          vHx[idx] = hx;
          vHy[idx] = hy;
          vDot[idx] = off.dotRand;
        }
      }
    } else {
      for (let ry = 0; ry < rows; ry++) {
        const gy = minGy + ry;
        const hy = gy + origin.oy;
        const startGx = Math.floor(minWX - gy * skew) - 1;
        rowStarts[ry] = startGx;
        const rowOffset = ry * cols;
        const gySkew = gy * skew;
        const gyRow = gy * ROW_SCALE;

        for (let rx = 0; rx < cols; rx++) {
          const gx = startGx + rx;
          const hx = gx + origin.ox;
          const off = this.getVertexOffset(level, hx, hy, vertLvlMap);
          const spring = springMap.get(packCoord(hx, hy));

          const lx = (gx + gySkew + off.jx + (spring ? spring.dx : 0) - camLX) * cellPx;
          const ly = (gyRow + off.jy + (spring ? spring.dy : 0) - camLY) * cellPx;

          const idx = rowOffset + rx;
          vX[idx] = originX + lx * cosA - ly * sinA;
          vY[idx] = originY + lx * sinA + ly * cosA;
          vHx[idx] = hx;
          vHy[idx] = hy;
          vDot[idx] = off.dotRand;
        }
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
    const wPad = viewW + pad;
    const hPad = viewH + pad;
    const negPad = -pad;

    // Clear reusable bucket arrays without allocating
    for (let b = 0; b < this.allBucketMaps.length; b++) {
      for (const arr of this.allBucketMaps[b].values()) {
        arr.length = 0;
      }
    }
    this.washQueue.length = 0;

    const stamps = washAlpha > 0.01 && this.analogStamps ? this.analogStamps.washes : null;

    // SINGLE-PASS cell traversal: queue washes & patches + fill categorized stroke/stream/flock buckets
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

        const cell = this.getCellData(level, vHx[ia], vHy[ia], cellLvlMap);
        const biome = cell.biome;

        // 1) Queue wet-on-wet watercolor blooms & painted patches (batched later with zero save/restore!)
        if (stamps) {
          if (cell.washStampIdx >= 0) {
            const stampAlpha = washAlpha * cell.washAlpha;
            const drawSize = cellPx * cell.washScale;
            if (stampAlpha > 0.015 && drawSize > 16) {
              const mx = (ax + bx + cxPt + dxPt) * 0.25;
              const my = (ay + by + cyPt + dyPt) * 0.25;
              this.washQueue.push(
                cell.washStampIdx,
                mx,
                my,
                drawSize,
                cell.washAngle + angle,
                stampAlpha
              );
            }
          }

          if (cell.hasPatch && biome.patchFill) {
            let pArr = this.patchBatchMap.get(biome.patchFill);
            if (!pArr) {
              pArr = [];
              this.patchBatchMap.set(biome.patchFill, pArr);
            }
            const patchThread = biome.patchThread;
            const queueTriPatch = (
              p0x: number,
              p0y: number,
              p1x: number,
              p1y: number,
              p2x: number,
              p2y: number,
              drawSub: boolean
            ) => {
              pArr!.push(p0x, p0y, p1x, p1y, p2x, p2y);
              if (patchThread) {
                this.pushSimpleEdge(this.simplePatchThread, patchThread, p0x, p0y, p1x, p1y, cell.kinkA0, 0.025);
                this.pushSimpleEdge(this.simplePatchThread, patchThread, p1x, p1y, p2x, p2y, cell.kinkA1, 0.025);
                this.pushSimpleEdge(this.simplePatchThread, patchThread, p2x, p2y, p0x, p0y, cell.kinkA2, 0.025);
                if (drawSub) {
                  const ix = (p0x + p1x + p2x) / 3;
                  const iy = (p0y + p1y + p2y) / 3;
                  this.pushSimpleEdge(this.simplePatchThread, patchThread, ix, iy, p0x, p0y, cell.kinkB0 * 0.7, 0.02);
                  this.pushSimpleEdge(this.simplePatchThread, patchThread, ix, iy, p1x, p1y, cell.kinkB1 * 0.7, 0.02);
                  this.pushSimpleEdge(this.simplePatchThread, patchThread, ix, iy, p2x, p2y, cell.kinkB2 * 0.7, 0.02);
                }
              }
            };

            if (cell.flip) {
              if (cell.patchTri0) queueTriPatch(ax, ay, bx, by, dxPt, dyPt, cell.patchSub0);
              if (cell.patchTri1) queueTriPatch(ax, ay, dxPt, dyPt, cxPt, cyPt, cell.patchSub1);
            } else {
              if (cell.patchTri0) queueTriPatch(ax, ay, bx, by, cxPt, cyPt, cell.patchSub0);
              if (cell.patchTri1) queueTriPatch(bx, by, dxPt, dyPt, cxPt, cyPt, cell.patchSub1);
            }
          }
        }

        // 2) Push the 3 cell edges directly into categorized analog buckets (zero string keys!)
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
            this.pushSimpleEdge(this.simpleHair, biome.hairlineColor, p0x, p0y, p1x, p1y, kA, 0.04);
          }

          if (brushWeight > 0.01) {
            const useSecondary = cell.isSecondaryCluster && eRand < 0.56;
            const color = useSecondary ? biome.secondaryStroke : biome.primaryStroke;
            const isThin = eRand < 0.34;

            if (biome.underStroke && !isThin) {
              const haloCutoff =
                biome.strokeTier === 'monumental' || biome.strokeTier === 'bold' ? 0.45 : 0.6;
              if (eRand > haloCutoff) {
                this.pushSimpleEdge(this.simpleHalo, biome.underStroke, p0x, p0y, p1x, p1y, kA * 0.8, 0.025);
              }
            }

            const isRich = eRand >= 0.62;

            if (biome.strokeTier === 'fine') {
              this.pushSimpleEdge(
                eRand >= 0.5 ? this.simpleFineRich : this.simpleFineSoft,
                color,
                p0x,
                p0y,
                p1x,
                p1y,
                kA,
                0.036
              );
            } else if (biome.strokeTier === 'monumental') {
              if (isThin) {
                this.pushHeroEdge(this.heroBoldSoft, color, p0x, p0y, p1x, p1y, kA, kB, 0.032);
              } else {
                this.pushHeroEdge(
                  isRich ? this.heroMonuRich : this.heroMonuSoft,
                  color,
                  p0x,
                  p0y,
                  p1x,
                  p1y,
                  kA * 0.72,
                  kB * 0.72,
                  0.028
                );
              }
            } else if (biome.strokeTier === 'bold') {
              if (isThin) {
                this.pushSimpleEdge(
                  eRand >= 0.17 ? this.simpleThinRich : this.simpleThinSoft,
                  color,
                  p0x,
                  p0y,
                  p1x,
                  p1y,
                  kA,
                  0.036
                );
              } else {
                this.pushHeroEdge(
                  isRich ? this.heroHeavyRich : this.heroHeavySoft,
                  color,
                  p0x,
                  p0y,
                  p1x,
                  p1y,
                  kA,
                  kB,
                  0.034
                );
              }
            } else if (isThin) {
              this.pushSimpleEdge(
                eRand >= 0.17 ? this.simpleThinRich : this.simpleThinSoft,
                color,
                p0x,
                p0y,
                p1x,
                p1y,
                kA,
                0.036
              );
            } else {
              this.pushHeroEdge(
                isRich ? this.heroBoldRich : this.heroBoldSoft,
                color,
                p0x,
                p0y,
                p1x,
                p1y,
                kA,
                kB,
                0.036
              );
            }

            if (eRand > 0.68) {
              this.pushSimpleEdge(this.simpleSketch, color, p0x, p0y, p1x, p1y, -kB * 1.35, 0.055);
            }

            if (cell.hasWhiteThread && eRand > 0.24) {
              this.pushSimpleEdge(
                this.simpleChalkThread,
                cell.whiteThreadColor,
                p0x,
                p0y,
                p1x,
                p1y,
                -kA * 0.9,
                0.045
              );
            }

            if (cell.isCutPaperBand && eRand > 0.2 && cutPaperWeight > 0.01) {
              this.pushHeroEdge(
                cell.cutPaperWide ? this.heroPaperWide : this.heroPaper,
                cell.cutPaperColor,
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
              this.pushHeroEdge(this.heroSilver, '#AEB4BC', p0x, p0y, p1x, p1y, kA * 0.55, kB * 0.55, 0.015);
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

          const hubMap = cell.hubFine ? this.simpleLace : this.simpleThinSoft;
          const hubColor = cell.hubFine ? biome.hairlineColor : biome.secondaryStroke;

          this.pushSimpleEdge(hubMap, hubColor, hxPt, hyPt, ax, ay, cell.kinkA0, 0.035);
          this.pushSimpleEdge(hubMap, hubColor, hxPt, hyPt, bx, by, cell.kinkA1, 0.035);
          this.pushSimpleEdge(hubMap, hubColor, hxPt, hyPt, t2x, t2y, cell.kinkA2, 0.035);

          if (cell.isMicroLace && microLaceWeight > 0.01) {
            const m01x = (hxPt + ax) * 0.5;
            const m01y = (hyPt + ay) * 0.5;
            const m12x = (hxPt + bx) * 0.5;
            const m12y = (hyPt + by) * 0.5;
            const m20x = (hxPt + t2x) * 0.5;
            const m20y = (hyPt + t2y) * 0.5;
            this.pushSimpleEdge(this.simpleMicroLace, biome.hairlineColor, m01x, m01y, m12x, m12y, cell.kinkB0, 0.02);
            this.pushSimpleEdge(this.simpleMicroLace, biome.hairlineColor, m12x, m12y, m20x, m20y, cell.kinkB1, 0.02);
            this.pushSimpleEdge(this.simpleMicroLace, biome.hairlineColor, m20x, m20y, m01x, m01y, cell.kinkB2, 0.02);
          }
        }

        // 4) Detached mini-triangle flocks & flowing mosaic triangle streams
        if (flockWeight > 0.01) {
          if (cell.streamCoreTris || cell.streamGhostTris) {
            const abx = bx - ax;
            const aby = by - ay;
            const cdx = dxPt - cxPt;
            const cdy = dyPt - cyPt;

            const projectTrisInto = (src: Float32Array, dest: number[], washDest?: number[]) => {
              for (let i = 0; i < src.length; i += 6) {
                const s0 = src[i];
                const t0 = src[i + 1];
                const s1 = src[i + 2];
                const t1 = src[i + 3];
                const s2 = src[i + 4];
                const t2 = src[i + 5];

                const top0x = ax + abx * s0;
                const top0y = ay + aby * s0;
                const x0 = top0x + (cxPt + cdx * s0 - top0x) * t0;
                const y0 = top0y + (cyPt + cdy * s0 - top0y) * t0;

                const top1x = ax + abx * s1;
                const top1y = ay + aby * s1;
                const x1 = top1x + (cxPt + cdx * s1 - top1x) * t1;
                const y1 = top1y + (cyPt + cdy * s1 - top1y) * t1;

                const top2x = ax + abx * s2;
                const top2y = ay + aby * s2;
                const x2 = top2x + (cxPt + cdx * s2 - top2x) * t2;
                const y2 = top2y + (cyPt + cdy * s2 - top2y) * t2;

                dest.push(x0, y0, x1, y1, x2, y2);
                if (washDest) {
                  washDest.push(x0, y0, x1, y1, x2, y2);
                }
              }
            };

            if (cell.streamCoreTris) {
              let cArr = this.streamCoreBatchMap.get(cell.flockColor);
              if (!cArr) {
                cArr = [];
                this.streamCoreBatchMap.set(cell.flockColor, cArr);
              }
              let wArr: number[] | undefined;
              if (cell.streamWashColor) {
                wArr = this.streamWashBatchMap.get(cell.streamWashColor);
                if (!wArr) {
                  wArr = [];
                  this.streamWashBatchMap.set(cell.streamWashColor, wArr);
                }
              }
              projectTrisInto(cell.streamCoreTris, cArr, wArr);
            }

            if (cell.streamGhostTris) {
              let gArr = this.streamGhostBatchMap.get(cell.flockColor);
              if (!gArr) {
                gArr = [];
                this.streamGhostBatchMap.set(cell.flockColor, gArr);
              }
              projectTrisInto(cell.streamGhostTris, gArr);
            }

            if (cell.streamDots) {
              let dArr = this.streamDotBatchMap.get(cell.flockColor);
              if (!dArr) {
                dArr = [];
                this.streamDotBatchMap.set(cell.flockColor, dArr);
              }
              const dots = cell.streamDots;
              for (let i = 0; i < dots.length; i += 3) {
                const s = dots[i];
                const t = dots[i + 1];
                const topX = ax + abx * s;
                const topY = ay + aby * s;
                const px = topX + (cxPt + cdx * s - topX) * t;
                const py = topY + (cyPt + cdy * s - topY) * t;
                dArr.push(px, py, dots[i + 2]);
              }
            }
          } else if (cell.flockTris) {
            const targetFlockMap = cell.flockBold
              ? this.flockBoldBatchMap
              : this.flockNormalBatchMap;
            let fArr = targetFlockMap.get(cell.flockColor);
            if (!fArr) {
              fArr = [];
              targetFlockMap.set(cell.flockColor, fArr);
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
    }

    let hasUnder = false;
    let hasMul = false;
    let hasOver = false;

    const isPureMultiply = multiplyWeight >= 0.99;
    const isPureSourceOver = multiplyWeight <= 0.01;

    mulCtx.save();
    if (overCtx !== mulCtx) overCtx.save();

    // PASS 1a: Batched watercolor wash stamps (zero save/restore inside loop, single composite mode!)
    if (stamps && this.washQueue.length > 0) {
      hasMul = true;
      const wq = this.washQueue;
      const drawWashPass = (c: CanvasRenderingContext2D, alphaMul: number) => {
        const baseT = c.getTransform();
        for (let i = 0; i < wq.length; i += 6) {
          const stamp = stamps[wq[i]];
          const mx = wq[i + 1];
          const my = wq[i + 2];
          const drawSize = wq[i + 3];
          const rot = wq[i + 4];
          const a = wq[i + 5] * alphaMul;
          if (a < 0.008) continue;
          c.setTransform(baseT);
          c.translate(mx, my);
          c.rotate(rot);
          c.globalAlpha = a;
          c.drawImage(stamp, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
        }
        c.setTransform(baseT);
      };

      if (isPureMultiply) {
        mulCtx.globalCompositeOperation = 'multiply';
        drawWashPass(mulCtx, 1);
      } else if (isPureSourceOver) {
        mulCtx.globalCompositeOperation = 'source-over';
        drawWashPass(mulCtx, 1);
      } else {
        mulCtx.globalCompositeOperation = 'multiply';
        drawWashPass(mulCtx, multiplyWeight);
        mulCtx.globalCompositeOperation = 'source-over';
        drawWashPass(mulCtx, 1 - multiplyWeight);
      }
    }

    // PASS 1b: Batched filled triangle patches (1 fill() per patch color)
    if (stamps) {
      let underTarget: CanvasRenderingContext2D | null = null;
      for (const [patchColor, coords] of this.patchBatchMap.entries()) {
        if (coords.length === 0) continue;
        if (!underTarget) {
          underTarget = getUnderCtx();
          underTarget.globalCompositeOperation = 'source-over';
          underTarget.globalAlpha = washAlpha * 0.78;
        }
        hasUnder = true;
        underTarget.fillStyle = patchColor;
        underTarget.beginPath();
        for (let i = 0; i < coords.length; i += 6) {
          underTarget.moveTo(coords[i], coords[i + 1]);
          underTarget.lineTo(coords[i + 2], coords[i + 3]);
          underTarget.lineTo(coords[i + 4], coords[i + 5]);
          underTarget.closePath();
        }
        underTarget.fill();
      }
    }

    // PASS 2: Delicate fineliner hairlines & micro-lace rivers (single path build per bucket)
    overCtx.globalCompositeOperation = 'source-over';
    overCtx.lineCap = 'round';
    overCtx.lineJoin = 'round';

    const drawAdaptiveSimpleMap = (
      bucket: Map<string, number[]>,
      lineWidth: number,
      lightAlpha: number,
      chalkColor: string,
      chalkAlpha: number
    ) => {
      overCtx.lineWidth = lineWidth;
      for (const [color, coords] of bucket.entries()) {
        if (coords.length === 0) continue;
        hasOver = true;
        this.traceSimpleDirect(overCtx, coords);
        if (inkOnLightWeight > 0.02 && lightAlpha >= 0.008) {
          overCtx.globalAlpha = lightAlpha;
          overCtx.strokeStyle = color;
          overCtx.stroke();
        }
        if (chalkBoost > 0.02 && chalkAlpha >= 0.008) {
          overCtx.globalAlpha = chalkAlpha;
          overCtx.strokeStyle = chalkColor;
          overCtx.stroke();
        }
      }
    };

    if (hairlineWeight > 0.01) {
      const hairW = Math.max(0.45, cellPx * 0.013);
      drawAdaptiveSimpleMap(
        this.simpleHair,
        hairW,
        masterAlpha * hairlineWeight * inkOnLightWeight * 0.48,
        '#F2EDE3',
        masterAlpha * hairlineWeight * chalkBoost * 0.5
      );
    }

    const laceW = Math.max(0.45, cellPx * 0.0095);
    drawAdaptiveSimpleMap(
      this.simpleLace,
      laceW,
      masterAlpha * inkOnLightWeight * 0.55,
      '#EFEAE0',
      masterAlpha * chalkBoost * 0.55
    );
    if (microLaceWeight > 0.01) {
      drawAdaptiveSimpleMap(
        this.simpleMicroLace,
        laceW,
        masterAlpha * microLaceWeight * inkOnLightWeight * 0.55,
        '#EFEAE0',
        masterAlpha * microLaceWeight * chalkBoost * 0.55
      );
    }

    // PASS 3: Batched watercolor/multiply block (halos, felt-tip markers, sketch, flowing streams)
    // Keeps globalCompositeOperation = 'multiply' active continuously without per-bucket mode switches!
    const traceTriangleBatch = (c: CanvasRenderingContext2D, tris: number[]) => {
      c.beginPath();
      for (let i = 0; i < tris.length; i += 6) {
        c.moveTo(tris[i], tris[i + 1]);
        c.lineTo(tris[i + 2], tris[i + 3]);
        c.lineTo(tris[i + 4], tris[i + 5]);
        c.closePath();
      }
    };

    const runBatchedWatercolorPass = (
      mode: GlobalCompositeOperation,
      blendScale: number,
      allowChalk: boolean
    ) => {
      mulCtx.globalCompositeOperation = mode;
      mulCtx.lineCap = 'round';
      mulCtx.lineJoin = 'round';

      // 3a) Under-painting marker halos
      if (brushWeight > 0.01) {
        const haloW = Math.max(1.8, baseStrokePx * 1.95);
        const haloAlpha = masterAlpha * brushWeight * smoothstep(1.2, 2.8, haloW) * 0.44 * blendScale;
        if (haloAlpha >= 0.008) {
          let translated = false;
          for (const [color, coords] of this.simpleHalo.entries()) {
            if (coords.length === 0) continue;
            if (!translated) {
              mulCtx.translate(1.5, 1.0);
              mulCtx.lineWidth = haloW;
              mulCtx.globalAlpha = haloAlpha;
              translated = true;
            }
            hasMul = true;
            mulCtx.strokeStyle = color;
            this.traceSimpleDirect(mulCtx, coords);
            mulCtx.stroke();
          }
          if (translated) mulCtx.translate(-1.5, -1.0);
        }

        // 3b) Felt-tip & watercolor markers (single Path2D per bucket, reused across bleed + main + inner trace + chalk!)
        const fineW = Math.max(0.55, baseStrokePx * 0.48);
        const thinW = Math.max(0.65, baseStrokePx * 0.62);
        const boldW = Math.max(1.1, baseStrokePx * 1.18);
        const heavyW = Math.max(1.35, baseStrokePx * 1.46);
        const monumentalW = Math.max(2.1, baseStrokePx * 2.18);
        const sketchW = Math.max(0.45, baseStrokePx * 0.38);
        const innerTraceWeight = smoothstep(1.8, 2.8, boldW);

        const drawSimpleMarkerBucket = (
          bucket: Map<string, number[]>,
          width: number,
          alphaMul: number
        ) => {
          const baseA = masterAlpha * brushWeight * alphaMul;
          if (baseA < 0.008) return;
          for (const [color, coords] of bucket.entries()) {
            if (coords.length === 0) continue;
            const isDarkInk = DARK_INK_COLORS.has(color);
            const drawInk = !isDarkInk || inkOnLightWeight > 0.02;
            const drawChalk = allowChalk && isDarkInk && chalkBoost > 0.02;
            if (!drawInk && !drawChalk) continue;

            if (drawInk) {
              hasMul = true;
              const effA = baseA * (isDarkInk && chalkBoost > 0.02 ? inkOnLightWeight : 1) * blendScale;
              if (effA >= 0.008) {
                mulCtx.globalAlpha = effA;
                mulCtx.strokeStyle = color;
                mulCtx.lineWidth = width;
                this.traceSimpleDirect(mulCtx, coords);
                mulCtx.stroke();
              }
            }
            if (drawChalk) {
              hasOver = true;
              const chalkA = baseA * chalkBoost * 0.9;
              if (chalkA >= 0.008) {
                if (overCtx === mulCtx) overCtx.globalCompositeOperation = 'source-over';
                overCtx.globalAlpha = chalkA;
                overCtx.strokeStyle = '#F3EFE6';
                overCtx.lineWidth = width * 0.88;
                if (!drawInk || overCtx !== mulCtx) {
                  this.traceSimpleDirect(overCtx, coords);
                }
                overCtx.stroke();
                if (overCtx === mulCtx) mulCtx.globalCompositeOperation = mode;
              }
            }
          }
        };

        const drawHeroMarkerBucket = (
          bucket: Map<string, number[]>,
          width: number,
          alphaMul: number
        ) => {
          const baseA = masterAlpha * brushWeight * alphaMul;
          if (baseA < 0.008) return;
          const softBleed = width >= 1.5;
          const hasInner = innerTraceWeight > 0.01;
          const traceAlpha = masterAlpha * brushWeight * innerTraceWeight * 0.28;

          for (const [color, coords] of bucket.entries()) {
            if (coords.length === 0) continue;
            const isDarkInk = DARK_INK_COLORS.has(color);
            const drawInk = !isDarkInk || inkOnLightWeight > 0.02;
            const drawChalk = allowChalk && isDarkInk && chalkBoost > 0.02;
            if (!drawInk && !drawChalk) continue;

            // Build Path2D ONCE and reuse across soft bleed, main body, inner trace & chalk!
            const path = this.buildHeroPath(coords);

            if (drawInk) {
              hasMul = true;
              const inkMul = isDarkInk && chalkBoost > 0.02 ? inkOnLightWeight : 1;
              const effA = baseA * inkMul * blendScale;
              if (softBleed) {
                this.strokePath2D(mulCtx, path, color, width * 1.42, effA * 0.24);
              }
              this.strokePath2D(mulCtx, path, color, width, effA * (softBleed ? 0.84 : 1));
              if (hasInner) {
                this.strokePath2D(
                  mulCtx,
                  path,
                  color,
                  width * 0.44,
                  traceAlpha * inkMul * blendScale,
                  -0.55,
                  0.45
                );
              }
            }

            if (drawChalk) {
              hasOver = true;
              if (overCtx === mulCtx) overCtx.globalCompositeOperation = 'source-over';
              overCtx.lineCap = 'round';
              overCtx.lineJoin = 'round';
              const chalkA = baseA * chalkBoost * 0.9;
              if (softBleed) {
                this.strokePath2D(overCtx, path, '#F3EFE6', width * 1.28, chalkA * 0.2);
              }
              this.strokePath2D(overCtx, path, '#F3EFE6', width * 0.88, chalkA * (softBleed ? 0.86 : 1));
              if (hasInner) {
                this.strokePath2D(
                  overCtx,
                  path,
                  '#FAF7F0',
                  width * 0.44,
                  traceAlpha * chalkBoost,
                  -0.55,
                  0.45
                );
              }
              if (overCtx === mulCtx) mulCtx.globalCompositeOperation = mode;
            }
          }
        };

        drawSimpleMarkerBucket(this.simpleFineSoft, fineW * 0.9, 0.58);
        drawSimpleMarkerBucket(this.simpleFineRich, fineW * 1.08, 0.78);
        drawSimpleMarkerBucket(this.simpleThinSoft, thinW * 0.9, 0.58);
        drawSimpleMarkerBucket(this.simpleThinRich, thinW * 1.08, 0.78);
        drawHeroMarkerBucket(this.heroBoldSoft, boldW * 0.88, 0.62);
        drawHeroMarkerBucket(this.heroBoldRich, boldW * 1.08, 0.82);
        drawHeroMarkerBucket(this.heroHeavySoft, heavyW * 0.88, 0.65);
        drawHeroMarkerBucket(this.heroHeavyRich, heavyW * 1.08, 0.85);
        drawHeroMarkerBucket(this.heroMonuSoft, monumentalW * 0.9, 0.7);
        drawHeroMarkerBucket(this.heroMonuRich, monumentalW * 1.08, 0.88);
        drawSimpleMarkerBucket(this.simpleSketch, sketchW, 0.44);
      }

      // 3c) Flowing mosaic triangle streams (undertone wash -> ghost echoes -> core mosaic -> fused dots)
      if (flockWeight > 0.01) {
        const washAtten = 1 - atmosphere.darkness * 0.45;
        if (washAtten > 0.08) {
          const outerWashW = Math.max(8, cellPx * 0.34);
          const innerWashW = Math.max(4, cellPx * 0.16);
          for (const [washColor, tris] of this.streamWashBatchMap.entries()) {
            if (tris.length === 0) continue;
            hasMul = true;
            mulCtx.strokeStyle = washColor;
            traceTriangleBatch(mulCtx, tris);
            mulCtx.lineWidth = outerWashW;
            mulCtx.globalAlpha = masterAlpha * flockWeight * washAtten * 0.44 * blendScale;
            mulCtx.stroke();
            mulCtx.lineWidth = innerWashW;
            mulCtx.globalAlpha = masterAlpha * flockWeight * washAtten * 0.62 * blendScale;
            mulCtx.stroke();
          }
        }

        const drawStreamTriangleMap = (
          bucket: Map<string, number[]>,
          lineWidth: number,
          alphaMul: number
        ) => {
          const baseA = masterAlpha * flockWeight * alphaMul;
          if (baseA < 0.008) return;
          for (const [color, tris] of bucket.entries()) {
            if (tris.length === 0) continue;
            const isDark = DARK_INK_COLORS.has(color);
            const drawInk = !isDark || inkOnLightWeight > 0.02;
            const drawChalk = allowChalk && isDark && chalkBoost > 0.02;
            if (!drawInk && !drawChalk) continue;

            if (drawInk) {
              hasMul = true;
              const effMul = isDark && chalkBoost > 0.02 ? inkOnLightWeight : 1;
              mulCtx.lineWidth = lineWidth;
              mulCtx.globalAlpha = baseA * effMul * blendScale;
              mulCtx.strokeStyle = color;
              traceTriangleBatch(mulCtx, tris);
              mulCtx.stroke();
            }
            if (drawChalk) {
              hasOver = true;
              if (overCtx === mulCtx) overCtx.globalCompositeOperation = 'source-over';
              overCtx.lineWidth = lineWidth;
              overCtx.globalAlpha = baseA * chalkBoost * 0.92;
              overCtx.strokeStyle = '#EFEAE0';
              if (!drawInk || overCtx !== mulCtx) {
                traceTriangleBatch(overCtx, tris);
              }
              overCtx.stroke();
              if (overCtx === mulCtx) mulCtx.globalCompositeOperation = mode;
            }
          }
        };

        drawStreamTriangleMap(this.streamGhostBatchMap, Math.max(0.55, cellPx * 0.0082), 0.3);
        drawStreamTriangleMap(this.streamCoreBatchMap, Math.max(0.75, cellPx * 0.0112), 0.84);

        const baseDotR = Math.max(1.05, cellPx * 0.0135);
        const baseDotA = masterAlpha * flockWeight * 0.88;
        for (const [color, dots] of this.streamDotBatchMap.entries()) {
          if (dots.length === 0) continue;
          const isDark = DARK_INK_COLORS.has(color);
          const drawInk = !isDark || inkOnLightWeight > 0.02;
          const drawChalk = allowChalk && isDark && chalkBoost > 0.02;
          if (!drawInk && !drawChalk) continue;

          const traceDots = (c: CanvasRenderingContext2D) => {
            c.beginPath();
            for (let i = 0; i < dots.length; i += 3) {
              const x = dots[i];
              const y = dots[i + 1];
              const r = baseDotR * (0.72 + dots[i + 2] * 0.38);
              c.moveTo(x + r, y);
              c.arc(x, y, r, 0, Math.PI * 2);
            }
          };

          if (drawInk) {
            hasMul = true;
            const effMul = isDark && chalkBoost > 0.02 ? inkOnLightWeight : 1;
            mulCtx.globalAlpha = baseDotA * effMul * blendScale;
            mulCtx.fillStyle = color;
            traceDots(mulCtx);
            mulCtx.fill();
          }
          if (drawChalk) {
            hasOver = true;
            if (overCtx === mulCtx) overCtx.globalCompositeOperation = 'source-over';
            overCtx.globalAlpha = baseDotA * chalkBoost * 0.92;
            overCtx.fillStyle = '#EFEAE0';
            if (!drawInk || overCtx !== mulCtx) {
              traceDots(overCtx);
            }
            overCtx.fill();
            if (overCtx === mulCtx) mulCtx.globalCompositeOperation = mode;
          }
        }
      }
    };

    if (isPureMultiply) {
      runBatchedWatercolorPass('multiply', 1, false);
    } else if (isPureSourceOver) {
      runBatchedWatercolorPass('source-over', 1, true);
    } else {
      runBatchedWatercolorPass('multiply', multiplyWeight, false);
      runBatchedWatercolorPass('source-over', 1 - multiplyWeight, true);
    }

    // PASS 4: Opaque / source-over layer (chalk threads, loose flocks, patch threads, silver, cut-paper, vertex dots)
    overCtx.globalCompositeOperation = 'source-over';
    overCtx.lineCap = 'round';
    overCtx.lineJoin = 'round';

    // 4a) Crisp chalk-white & rice-paper fibrous thread overlays (single Path2D reused for shadow + thread)
    if (brushWeight > 0.01) {
      const chalkThreadW = Math.max(0.75, baseStrokePx * 0.56);
      const shadowA = masterAlpha * brushWeight * inkOnLightWeight * 0.42;
      const threadA = masterAlpha * brushWeight * (0.78 + chalkBoost * 0.14);
      for (const [color, coords] of this.simpleChalkThread.entries()) {
        if (coords.length === 0) continue;
        hasOver = true;
        if (inkOnLightWeight > 0.15) {
          const path = this.buildSimplePath(coords);
          this.strokePath2D(overCtx, path, 'rgba(48, 40, 36, 0.2)', chalkThreadW + 0.9, shadowA, 0.55, 0.65);
          this.strokePath2D(overCtx, path, color, chalkThreadW, threadA);
        } else {
          overCtx.globalAlpha = threadA;
          overCtx.strokeStyle = color;
          overCtx.lineWidth = chalkThreadW;
          this.traceSimpleDirect(overCtx, coords);
          overCtx.stroke();
        }
      }
    }

    // 4b) Loose detached hand-drawn mini-triangle flocks (zero key-slicing!)
    if (flockWeight > 0.01) {
      const flockW = Math.max(0.7, cellPx * 0.011);
      const drawLooseFlocks = (bucket: Map<string, number[]>, isBoldFlock: boolean) => {
        overCtx.lineWidth = isBoldFlock ? flockW * 2.05 : flockW;
        overCtx.lineCap = 'round';
        overCtx.lineJoin = isBoldFlock ? 'miter' : 'round';
        const baseFlockA = masterAlpha * flockWeight * (isBoldFlock ? 0.86 : 0.74);

        for (const [color, tris] of bucket.entries()) {
          if (tris.length === 0) continue;
          hasOver = true;
          traceTriangleBatch(overCtx, tris);
          const isDarkFlock = DARK_INK_COLORS.has(color);
          if (isDarkFlock && chalkBoost > 0.02) {
            if (inkOnLightWeight > 0.02) {
              overCtx.globalAlpha = baseFlockA * inkOnLightWeight;
              overCtx.strokeStyle = color;
              overCtx.stroke();
            }
            overCtx.globalAlpha = baseFlockA * chalkBoost;
            overCtx.strokeStyle = '#EFEAE0';
            overCtx.stroke();
          } else {
            overCtx.globalAlpha = baseFlockA;
            overCtx.strokeStyle = color;
            overCtx.stroke();
          }
        }
      };

      drawLooseFlocks(this.flockNormalBatchMap, false);
      drawLooseFlocks(this.flockBoldBatchMap, true);
      overCtx.lineJoin = 'round';
    }

    // 4c) Crisp white negative-space thread lines over crimson/ochre patches
    if (washAlpha > 0.01) {
      const threadW = Math.max(0.8, cellPx * 0.013);
      overCtx.lineWidth = threadW;
      overCtx.globalAlpha = washAlpha * 0.88;
      for (const [color, coords] of this.simplePatchThread.entries()) {
        if (coords.length === 0) continue;
        hasOver = true;
        overCtx.strokeStyle = color;
        this.traceSimpleDirect(overCtx, coords);
        overCtx.stroke();
      }
    }

    // 4d) Brushed metallic silver paint ribbons (1 Path2D reused for shadow + base + highlight!)
    if (cutPaperWeight > 0.01) {
      const silverW = Math.max(2.2, baseStrokePx * 2.15);
      for (const [color, coords] of this.heroSilver.entries()) {
        if (coords.length === 0) continue;
        hasOver = true;
        const path = this.buildHeroPath(coords);
        overCtx.lineCap = 'round';
        overCtx.lineJoin = 'round';
        this.strokePath2D(overCtx, path, '#4B5057', silverW + 1.1, masterAlpha * cutPaperWeight * 0.3, 0.8, 1.1);
        this.strokePath2D(overCtx, path, color, silverW, masterAlpha * cutPaperWeight * 0.9);
        this.strokePath2D(
          overCtx,
          path,
          '#F3F6FA',
          silverW * 0.34,
          masterAlpha * cutPaperWeight * 0.52,
          -silverW * 0.16,
          -silverW * 0.16
        );
      }

      // 4e) Sharp-edged opaque cut-paper geometric ribbons (1 Path2D reused for shadow + ribbon!)
      const renderCutPaperBucket = (bucket: Map<string, number[]>, widthPx: number) => {
        const shadowOff = Math.max(1.2, widthPx * 0.24);
        overCtx.lineCap = 'butt';
        overCtx.lineJoin = 'miter';
        for (const [color, coords] of bucket.entries()) {
          if (coords.length === 0) continue;
          hasOver = true;
          const path = this.buildHeroPath(coords);
          this.strokePath2D(
            overCtx,
            path,
            'rgba(20, 16, 14, 0.9)',
            widthPx,
            masterAlpha * cutPaperWeight * 0.21,
            shadowOff,
            shadowOff * 1.15
          );
          this.strokePath2D(overCtx, path, color, widthPx, masterAlpha * cutPaperWeight * 0.95);
        }
      };

      renderCutPaperBucket(this.heroPaper, Math.max(2.3, baseStrokePx * 2.25));
      renderCutPaperBucket(this.heroPaperWide, Math.max(3.6, baseStrokePx * 3.55));
    }

    // 4f) Batched ink-pooling vertex dots with smooth light<->dark color crossfade
    const dotRadius = Math.max(0.75, Math.min(2.4, cellPx * 0.02));
    const dotPad = 20;
    const dotAlpha = masterAlpha * (0.36 + (1 - painterlyMaturity) * 0.34);

    if (dotAlpha > 0.015) {
      const wDotPad = viewW + dotPad;
      const hDotPad = viewH + dotPad;
      let dotCount = 0;
      overCtx.beginPath();
      for (let i = 0; i < totalVerts; i++) {
        const dRand = vDot[i];
        if (dRand > 0.68) continue;
        const x = vX[i];
        const y = vY[i];
        if (x < -dotPad || x > wDotPad || y < -dotPad || y > hDotPad) continue;
        const r = dotRadius * (0.65 + dRand * 0.75);
        overCtx.moveTo(x + r, y);
        overCtx.arc(x, y, r, 0, Math.PI * 2);
        dotCount++;
      }
      if (dotCount > 0) {
        hasOver = true;
        if (inkOnLightWeight > 0.02) {
          overCtx.globalAlpha = dotAlpha * inkOnLightWeight;
          overCtx.fillStyle = '#3C1D22';
          overCtx.fill();
        }
        if (chalkBoost > 0.02) {
          overCtx.globalAlpha = dotAlpha * chalkBoost;
          overCtx.fillStyle = '#F3EFE6';
          overCtx.fill();
        }
      }
    }

    if (overCtx !== mulCtx) overCtx.restore();
    mulCtx.restore();

    return {
      hasUnder: isSplitTarget ? hasUnder : false,
      hasMul,
      hasOver,
    };
  }
}

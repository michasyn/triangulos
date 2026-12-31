import {
  BackgroundAtmosphere,
  sampleBackgroundAtmosphere,
  sampleBiome,
} from './biomes';
import { fbm2D, hash3, hash4, smoothstep } from './noise';
import { createPaperTextureTile } from './paperTexture';
import { MeshPhysics } from './physics';

/**
 * Core infinite irregular triangle fractal engine with floating-origin
 * logarithmic zoom renormalization, authentic hand-painted mixed-media
 * brush rendering, dynamic light-to-dark painted grounds, and live elastic physics.
 */

const SCALE_STEP = 2; // Exact power-of-2 allows lossless integer origin wrapping forever

interface LevelOrigin {
  ox: number;
  oy: number;
}

interface ScreenVertex {
  x: number;
  y: number;
  hx: number;
  hy: number;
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

export class TriangleFractalEngine {
  public seed: number;
  public autopilot = false;
  public reducedMotion = false;
  public currentDarkness = 0;

  // Floating-origin infinite zoom camera
  private baseLevel = 0;
  private fracZoom = 0.25; // Always normalized in [0, 1)
  private camX = 0;
  private camY = 0;
  // Cumulative smooth pan phase (unaffected by integer origin wrapping) for seamless background color drift
  private panPhase = 0;

  // Smooth inertia targets
  private pendingZoomDelta = 0;
  private zoomFocusX = 0;
  private zoomFocusY = 0;
  private pendingPanX = 0;
  private pendingPanY = 0;

  // Per-level integer world origin offsets so zooming 1,000,000 levels never overflows floats
  private levelOrigins = new Map<number, LevelOrigin>();

  // Elastic spring-damper physics
  private physics = new MeshPhysics();
  private pulses: PulseWave[] = [];

  // Cached archival paper tile
  private paperTile: HTMLCanvasElement | null = null;
  private paperPattern: CanvasPattern | null = null;
  private elapsedTime = 0;
  private fadeInProgress = 1;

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
    this.panPhase = 0;
    this.pendingZoomDelta = 0;
    this.pendingPanX = 0;
    this.pendingPanY = 0;
    this.levelOrigins.clear();
    this.physics.clear();
    this.pulses = [];
  }

  public randomize(newSeed: number): void {
    this.seed = newSeed;
    this.resetCamera();
    this.fadeInProgress = 0;
    // Regenerate subtle paper variation on fresh artwork
    this.paperTile = null;
    this.paperPattern = null;
  }

  private getBaseCellPx(): number {
    // Scales smoothly with viewport size so deep emerging strata never hit sudden cell-count cutoffs
    return Math.max(158, Math.hypot(this.width, this.height) * 0.138);
  }

  public queueZoom(deltaLevels: number, focusScreenX: number, focusScreenY: number): void {
    this.pendingZoomDelta += deltaLevels;
    this.zoomFocusX = focusScreenX;
    this.zoomFocusY = focusScreenY;
  }

  public applyImmediateZoom(deltaLevels: number, focusScreenX: number, focusScreenY: number): void {
    this.performZoom(deltaLevels, focusScreenX, focusScreenY);
  }

  public panByPixels(dxPx: number, dyPx: number): void {
    const unitPx = this.getBaseCellPx() * Math.pow(SCALE_STEP, this.fracZoom);
    this.camX -= dxPx / unitPx;
    this.camY -= dyPx / unitPx;
    this.panPhase += (dxPx * 0.7 + dyPx * 0.5) / 1100;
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
    const offX = focusScreenX - cx;
    const offY = focusScreenY - cy;

    const basePx = this.getBaseCellPx();
    const oldUnitPx = basePx * Math.pow(SCALE_STEP, this.fracZoom);
    const focusWorldX = this.camX + offX / oldUnitPx;
    const focusWorldY = this.camY + offY / oldUnitPx;

    this.fracZoom += deltaLevels;
    const newUnitPx = basePx * Math.pow(SCALE_STEP, this.fracZoom);

    // Keep the exact world point beneath the pointer/pinch locked in place
    this.camX = focusWorldX - offX / newUnitPx;
    this.camY = focusWorldY - offY / newUnitPx;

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
    this.physics.pruneDistantLevels(this.baseLevel - 3, this.baseLevel + 6);
  }

  private wrapOriginIfNeeded(): void {
    // Wrap in multiples of 4 so even baseLevel - 2 shifts by an exact integer (4 * 2^-2 = 1)
    const threshold = 10;
    if (Math.abs(this.camX) < threshold && Math.abs(this.camY) < threshold) {
      return;
    }

    const stepX = Math.trunc(this.camX / 4) * 4;
    const stepY = Math.trunc(this.camY / 4) * 4;
    if (stepX === 0 && stepY === 0) return;

    this.camX -= stepX;
    this.camY -= stepY;

    // Shift integer grid origins identically across all active strata
    for (let lvl = this.baseLevel - 2; lvl <= this.baseLevel + 6; lvl++) {
      const factor = Math.pow(SCALE_STEP, lvl - this.baseLevel);
      const origin = this.getOrigin(lvl);
      origin.ox += Math.round(stepX * factor);
      origin.oy += Math.round(stepY * factor);
    }
  }

  /**
   * Computes the organic, non-regular vertex position in stratum cell space
   * (including low-frequency domain warp + strong per-vertex irregular jitter).
   */
  private computeVertexWorld(
    hx: number,
    hy: number,
    level: number,
    gx: number,
    gy: number
  ): { wx: number; wy: number } {
    // Skewed triangular lattice basis (non-axis-aligned)
    const skew = (level & 1) === 0 ? 0.5 : -0.5;
    const rowScale = 0.8660254; // sqrt(3)/2

    const baseX = gx + gy * skew;
    const baseY = gy * rowScale;

    // Per-vertex irregular jitter (creates organic scalene, acute & obtuse triangles)
    const jx = (hash3(hx, hy, level * 11 + 1, this.seed) - 0.5) * 0.72;
    const jy = (hash3(hx, hy, level * 11 + 2, this.seed) - 0.5) * 0.68;

    // Smooth organic domain warping dissolves any lingering lattice rows
    const warpX = (fbm2D(hx * 0.19, hy * 0.19, level * 5 + 1, this.seed + 31) - 0.5) * 0.85;
    const warpY = (fbm2D(hx * 0.19 + 7.4, hy * 0.19 - 5.1, level * 5 + 2, this.seed + 67) - 0.5) * 0.85;

    return {
      wx: baseX + jx + warpX,
      wy: baseY + jy + warpY,
    };
  }

  public update(dt: number, pointer: PointerInput): void {
    const safeDt = Math.min(dt, 0.05);
    this.elapsedTime += safeDt;

    if (this.fadeInProgress < 1) {
      this.fadeInProgress = Math.min(1, this.fadeInProgress + safeDt * 2.8);
    }

    // Smooth zoom inertia
    if (Math.abs(this.pendingZoomDelta) > 1e-4) {
      const step = this.pendingZoomDelta * Math.min(1, safeDt * 12);
      this.pendingZoomDelta -= step;
      this.performZoom(step, this.zoomFocusX, this.zoomFocusY);
    } else {
      this.pendingZoomDelta = 0;
    }

    // Smooth pan inertia
    if (Math.abs(this.pendingPanX) > 0.05 || Math.abs(this.pendingPanY) > 0.05) {
      const factor = Math.min(1, safeDt * 14);
      this.panByPixels(this.pendingPanX * factor, this.pendingPanY * factor);
      this.pendingPanX *= 1 - factor;
      this.pendingPanY *= 1 - factor;
    }

    // Gentle meditative Autopilot infinite zoom-in
    if (this.autopilot) {
      const zoomSpeed = this.reducedMotion ? 0.14 : 0.28;
      // Gently steer focal point on a slow organic figure-eight wander
      const wanderX =
        this.width * 0.5 +
        Math.sin(this.elapsedTime * 0.21) * this.width * 0.12 +
        Math.cos(this.elapsedTime * 0.13) * this.width * 0.06;
      const wanderY =
        this.height * 0.5 +
        Math.cos(this.elapsedTime * 0.17) * this.height * 0.11;

      this.performZoom(zoomSpeed * safeDt, wanderX, wanderY);

      // Subtle lateral drift so compositions continually sweep across biomes
      this.panByPixels(
        Math.cos(this.elapsedTime * 0.19) * 14 * safeDt,
        Math.sin(this.elapsedTime * 0.15) * 12 * safeDt
      );
    }

    // Advance expanding tap/click ripple pulses
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      this.pulses[i].age += safeDt;
      if (this.pulses[i].age >= this.pulses[i].maxAge) {
        this.pulses.splice(i, 1);
      }
    }

    // Apply elastic pointer / touch / ripple impulses to visible strata
    if (pointer.active || this.pulses.length > 0) {
      this.applyPointerForces(safeDt, pointer);
    }

    // Integrate Hooke's law spring-damper physics
    this.physics.step(safeDt, this.reducedMotion);
  }

  private applyPointerForces(dt: number, pointer: PointerInput): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    const basePx = this.getBaseCellPx();

    // Influence foreground through fine emerging strata
    for (let offset = -1; offset <= 3; offset++) {
      const level = this.baseLevel + offset;
      const factor = Math.pow(SCALE_STEP, offset);
      const cellPx = basePx * Math.pow(SCALE_STEP, this.fracZoom - offset);
      const camLX = this.camX * factor;
      const camLY = this.camY * factor;
      const origin = this.getOrigin(level);

      // Wide, tactile influence radius so surrounding triangle webs warp together organically
      const radiusPx = pointer.isTouch ? 265 : 245;
      const radiusCells = radiusPx / cellPx + 2.6;

      const skew = (level & 1) === 0 ? 0.5 : -0.5;
      const rowScale = 0.8660254;

      // 1) Continuous hover/finger drag elastic interaction
      if (pointer.active) {
        const ptrWorldX = camLX + (pointer.x - cx) / cellPx;
        const ptrWorldY = camLY + (pointer.y - cy) / cellPx;

        const approxGy = ptrWorldY / rowScale;
        const approxGx = ptrWorldX - approxGy * skew;

        const minGy = Math.floor(approxGy - radiusCells / rowScale);
        const maxGy = Math.ceil(approxGy + radiusCells / rowScale);
        const minGx = Math.floor(approxGx - radiusCells * 1.4);
        const maxGx = Math.ceil(approxGx + radiusCells * 1.4);

        const speedPx = Math.hypot(pointer.vx, pointer.vy);
        // Stronger multi-layer shear so overlapping colored webs visibly slide and warp against each other
        const depthWeight = offset <= 0 ? 1.35 : offset === 1 ? 1.2 : offset === 2 ? 0.92 : 0.62;
        const motionScale = this.reducedMotion ? 0.25 : 1.0;

        for (let gy = minGy; gy <= maxGy; gy++) {
          for (let gx = minGx; gx <= maxGx; gx++) {
            const hx = gx + origin.ox;
            const hy = gy + origin.oy;
            const { wx, wy } = this.computeVertexWorld(hx, hy, level, gx, gy);

            const sx = cx + (wx - camLX) * cellPx;
            const sy = cy + (wy - camLY) * cellPx;

            const dxPx = sx - pointer.x;
            const dyPx = sy - pointer.y;
            const distSq = dxPx * dxPx + dyPx * dyPx;
            if (distSq >= radiusPx * radiusPx) continue;

            const dist = Math.sqrt(distSq) || 0.001;
            const falloff = 1 - dist / radiusPx;
            const w = Math.pow(falloff, 1.45);

            // Strong directional elastic pull following cursor/finger sweep
            const dragScale = (0.04 * w * depthWeight * motionScale) / Math.max(24, cellPx);
            let ivx = pointer.vx * dragScale * 60 * dt;
            let ivy = pointer.vy * dragScale * 60 * dt;

            // Expressive radial elastic parting so even gentle hovering visibly stretches nearby triangles
            const radialPush =
              (0.36 + Math.min(speedPx, 1100) * 0.0022) * w * depthWeight * motionScale * dt * 18;
            ivx += (dxPx / dist) * radialPush * (130 / Math.max(36, cellPx));
            ivy += (dyPx / dist) * radialPush * (130 / Math.max(36, cellPx));

            this.physics.applyImpulse(level, hx, hy, ivx, ivy);
          }
        }
      }

      // 2) Expanding tap/click elastic ripple pulses
      for (const pulse of this.pulses) {
        const progress = pulse.age / pulse.maxAge;
        const ringRadius = 28 + progress * 290;
        const ringThickness = 84;
        const fade = (1 - progress) * pulse.strength;

        const pWorldX = camLX + (pulse.screenX - cx) / cellPx;
        const pWorldY = camLY + (pulse.screenY - cy) / cellPx;
        const rCells = (ringRadius + ringThickness) / cellPx + 2.4;

        const approxGy = pWorldY / rowScale;
        const approxGx = pWorldX - approxGy * skew;
        const minGy = Math.floor(approxGy - rCells / rowScale);
        const maxGy = Math.ceil(approxGy + rCells / rowScale);
        const minGx = Math.floor(approxGx - rCells * 1.4);
        const maxGx = Math.ceil(approxGx + rCells * 1.4);

        for (let gy = minGy; gy <= maxGy; gy++) {
          for (let gx = minGx; gx <= maxGx; gx++) {
            const hx = gx + origin.ox;
            const hy = gy + origin.oy;
            const { wx, wy } = this.computeVertexWorld(hx, hy, level, gx, gy);

            const sx = cx + (wx - camLX) * cellPx;
            const sy = cy + (wy - camLY) * cellPx;

            const dxPx = sx - pulse.screenX;
            const dyPx = sy - pulse.screenY;
            const dist = Math.hypot(dxPx, dyPx) || 0.001;
            const bandDelta = Math.abs(dist - ringRadius);
            if (bandDelta > ringThickness) continue;

            const bandWeight = Math.cos((bandDelta / ringThickness) * Math.PI * 0.5);
            const force = bandWeight * fade * dt * 22 * (135 / Math.max(40, cellPx));
            this.physics.applyImpulse(
              level,
              hx,
              hy,
              (dxPx / dist) * force,
              (dyPx / dist) * force
            );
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

    // Sample smoothly blending light-to-dark atmospheric painted ground
    const continuousDepth = this.baseLevel + this.fracZoom;
    const atmosphere: BackgroundAtmosphere = sampleBackgroundAtmosphere(
      continuousDepth,
      this.panPhase,
      this.seed
    );
    this.currentDarkness = atmosphere.darkness;

    // 1) Rich hand-washed pigment ground with subtle radial depth
    const bgGrad = ctx.createRadialGradient(
      cx,
      cy,
      Math.min(w, h) * 0.12,
      cx,
      cy,
      Math.hypot(w, h) * 0.68
    );
    bgGrad.addColorStop(0, atmosphere.centerCss);
    bgGrad.addColorStop(1, atmosphere.edgeCss);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Tactile cold-press paper tooth & vellum crease overlay (adapts seamlessly to any light or dark ground)
    if (this.paperPattern) {
      ctx.save();
      const tileScale = 1 + this.fracZoom * 0.14;
      const offsetX = ((-this.camX * 64) % 512 + 512) % 512;
      const offsetY = ((-this.camY * 64) % 512 + 512) % 512;
      ctx.translate(offsetX - 512, offsetY - 512);
      ctx.scale(tileScale, tileScale);
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(0, 0, (w + 1024) / tileScale, (h + 1024) / tileScale);
      ctx.restore();
    }

    // 2) Render 5 overlapping fractal strata from deepest emerging (+3) up to bold passing foreground (-1)
    for (let offset = 3; offset >= -1; offset--) {
      const relDepth = offset - this.fracZoom;
      this.renderStratum(
        ctx,
        this.baseLevel + offset,
        offset,
        relDepth,
        cx,
        cy,
        atmosphere
      );
    }

    // 3) Gentle adaptive vignette framing extreme corners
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
      `rgba(${Math.round(atmosphere.edgeRgb[0] * 0.6)}, ${Math.round(
        atmosphere.edgeRgb[1] * 0.6
      )}, ${Math.round(atmosphere.edgeRgb[2] * 0.6)}, ${0.14 + atmosphere.darkness * 0.22})`
    );
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 4) Gentle atmospheric curtain fade-in when remixing a fresh composition
    if (this.fadeInProgress < 1) {
      ctx.fillStyle = `rgba(${atmosphere.centerRgb[0]}, ${atmosphere.centerRgb[1]}, ${atmosphere.centerRgb[2]}, ${
        1 - this.fadeInProgress
      })`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private renderStratum(
    ctx: CanvasRenderingContext2D,
    level: number,
    offset: number,
    relDepth: number,
    cx: number,
    cy: number,
    atmosphere: BackgroundAtmosphere
  ): void {
    // Ultra-smooth continuous fade-in and fade-out envelopes with zero pop at wrap boundaries:
    //  relDepth = 3.0 -> fadeIn = 0.0 (invisible on entry at offset +3)
    //  relDepth = 1.75 -> fadeIn = 1.0 (full presence across mid-ground)
    //  relDepth = -0.15 -> fadeOut = 1.0 (starts softly glazing out as you approach foreground)
    //  relDepth = -1.78 -> fadeOut = 0.0 (completely gone well before exiting at -2.0)
    const fadeIn = 1 - smoothstep(1.75, 2.98, relDepth);
    const fadeOut = smoothstep(-1.78, -0.15, relDepth);
    const masterAlpha = fadeIn * fadeOut;
    if (masterAlpha < 0.006) return;

    const factor = Math.pow(SCALE_STEP, offset);
    const cellPx = this.getBaseCellPx() * Math.pow(SCALE_STEP, this.fracZoom - offset);
    const camLX = this.camX * factor;
    const camLY = this.camY * factor;
    const origin = this.getOrigin(level);

    const skew = (level & 1) === 0 ? 0.5 : -0.5;
    const rowScale = 0.8660254;

    // Determine visible cell bounds with generous margin for organic warp & elastic stretch
    const halfWCells = (this.width * 0.5) / cellPx + 2.8;
    const halfHCells = (this.height * 0.5) / cellPx + 2.8;

    const minGy = Math.floor((camLY - halfHCells) / rowScale) - 1;
    const maxGy = Math.ceil((camLY + halfHCells) / rowScale) + 1;

    const skewPad = Math.abs(skew) * (maxGy - minGy) * 0.5 + 3;
    const centerGx = camLX - (camLY / rowScale) * skew;
    const minGx = Math.floor(centerGx - halfWCells - skewPad);
    const maxGx = Math.ceil(centerGx + halfWCells + skewPad);

    const cols = maxGx - minGx + 1;
    const rows = maxGy - minGy + 1;
    if (cols <= 1 || rows <= 1 || cols * rows > 6800) return;

    // Precompute screen vertices (with organic warp + subtle ambient breath + live elastic spring offset)
    const verts: ScreenVertex[] = new Array(cols * rows);
    const breathAmp = this.reducedMotion ? 0 : Math.min(2.2, cellPx * 0.012);

    for (let ry = 0; ry < rows; ry++) {
      const gy = minGy + ry;
      const hy = gy + origin.oy;
      for (let rx = 0; rx < cols; rx++) {
        const gx = minGx + rx;
        const hx = gx + origin.ox;
        const { wx, wy } = this.computeVertexWorld(hx, hy, level, gx, gy);

        const spring = this.physics.getDisplacement(level, hx, hy);
        const sdx = spring ? spring.dx : 0;
        const sdy = spring ? spring.dy : 0;

        const phase = hash3(hx, hy, level * 19, this.seed) * 6.283;
        const bx = breathAmp * Math.sin(this.elapsedTime * 0.65 + phase);
        const by = breathAmp * Math.cos(this.elapsedTime * 0.52 + phase * 1.3);

        verts[ry * cols + rx] = {
          x: cx + (wx + sdx - camLX) * cellPx + bx,
          y: cy + (wy + sdy - camLY) * cellPx + by,
          hx,
          hy,
        };
      }
    }

    // Smooth continuous maturity across depth (no abrupt binary threshold switching)
    const painterlyMaturity = 1 - smoothstep(1.05, 2.55, relDepth);
    const washAlpha = masterAlpha * smoothstep(0.02, 0.58, painterlyMaturity);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // PASS 1: Translucent watercolor washes & rich filled irregular triangular patches
    if (washAlpha > 0.008) {
      this.renderWashesAndPatches(
        ctx,
        verts,
        cols,
        rows,
        level,
        washAlpha,
        cellPx
      );
    }

    // PASS 2: Smoothly crossfading hand-painted triangle webs (hairlines -> bold brushstrokes -> ribbons)
    this.renderPaintedWebs(
      ctx,
      verts,
      cols,
      rows,
      level,
      masterAlpha,
      painterlyMaturity,
      cellPx,
      atmosphere.darkness
    );

    // PASS 3: Tiny ink-bleed / chalk pigment dots at vertices
    this.renderVertexDots(
      ctx,
      verts,
      cols,
      rows,
      level,
      masterAlpha,
      painterlyMaturity,
      cellPx,
      atmosphere.darkness
    );

    ctx.restore();
  }

  private renderWashesAndPatches(
    ctx: CanvasRenderingContext2D,
    verts: ScreenVertex[],
    cols: number,
    rows: number,
    level: number,
    alpha: number,
    cellPx: number
  ): void {
    const pad = cellPx * 1.5;

    for (let ry = 0; ry < rows - 1; ry++) {
      for (let rx = 0; rx < cols - 1; rx++) {
        const a = verts[ry * cols + rx];
        const b = verts[ry * cols + rx + 1];
        const c = verts[(ry + 1) * cols + rx];
        const d = verts[(ry + 1) * cols + rx + 1];

        if (
          Math.max(a.x, b.x, c.x, d.x) < -pad ||
          Math.min(a.x, b.x, c.x, d.x) > this.width + pad ||
          Math.max(a.y, b.y, c.y, d.y) < -pad ||
          Math.min(a.y, b.y, c.y, d.y) > this.height + pad
        ) {
          continue;
        }

        const biome = sampleBiome(a.hx, a.hy, level, this.seed);
        const washNoise = fbm2D(a.hx * 0.27, a.hy * 0.27, level * 13 + 5, this.seed + 19);

        if (washNoise > 0.56) {
          const washAlpha = alpha * smoothstep(0.56, 0.84, washNoise) * 0.85;
          ctx.globalAlpha = washAlpha;
          ctx.fillStyle = washNoise > 0.72 ? biome.washColor : biome.washAltColor;

          const mx = (a.x + b.x + c.x + d.x) * 0.25;
          const my = (a.y + b.y + c.y + d.y) * 0.25;
          const expand = 1.18;
          ctx.beginPath();
          ctx.moveTo(mx + (a.x - mx) * expand, my + (a.y - my) * expand);
          ctx.lineTo(mx + (b.x - mx) * expand, my + (b.y - my) * expand);
          ctx.lineTo(mx + (d.x - mx) * expand, my + (d.y - my) * expand);
          ctx.lineTo(mx + (c.x - mx) * expand, my + (c.y - my) * expand);
          ctx.closePath();
          ctx.fill();
        }

        if (biome.patchFill && biome.patchChance > 0) {
          const patchField = fbm2D(a.hx * 0.31 + 4.2, a.hy * 0.31 - 2.8, level * 17 + 9, this.seed + 41);
          if (patchField > 1 - biome.patchChance) {
            const flip = hash3(a.hx, a.hy, level * 23 + 3, this.seed) > 0.5;
            const tris: [ScreenVertex, ScreenVertex, ScreenVertex][] = flip
              ? [
                  [a, b, d],
                  [a, d, c],
                ]
              : [
                  [a, b, c],
                  [b, d, c],
                ];

            for (let t = 0; t < 2; t++) {
              const triChance = hash4(a.hx, a.hy, level, t + 11, this.seed);
              if (triChance > 0.76) continue;

              const [p0, p1, p2] = tris[t];
              ctx.globalAlpha = alpha * (0.68 + triChance * 0.32);
              ctx.fillStyle = biome.patchFill;
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.closePath();
              ctx.fill();

              if (biome.patchThread) {
                ctx.globalAlpha = alpha * 0.88;
                ctx.strokeStyle = biome.patchThread;
                ctx.lineWidth = Math.max(0.85, cellPx * 0.014);
                this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx + t, a.hy, level);
                this.strokeOrganicEdge(ctx, p1.x, p1.y, p2.x, p2.y, a.hx + t + 3, a.hy, level);
                this.strokeOrganicEdge(ctx, p2.x, p2.y, p0.x, p0.y, a.hx + t + 7, a.hy, level);

                if (triChance < 0.48) {
                  const ix = (p0.x + p1.x + p2.x) / 3 + (triChance - 0.24) * cellPx * 0.14;
                  const iy = (p0.y + p1.y + p2.y) / 3 + (hash4(a.hx, a.hy, level, t + 41, this.seed) - 0.5) * cellPx * 0.14;
                  ctx.lineWidth = Math.max(0.65, cellPx * 0.01);
                  this.strokeOrganicEdge(ctx, ix, iy, p0.x, p0.y, a.hx, a.hy + 11, level);
                  this.strokeOrganicEdge(ctx, ix, iy, p1.x, p1.y, a.hx + 1, a.hy + 13, level);
                  this.strokeOrganicEdge(ctx, ix, iy, p2.x, p2.y, a.hx + 2, a.hy + 17, level);
                }
              }
            }
          }
        }
      }
    }
  }

  private renderPaintedWebs(
    ctx: CanvasRenderingContext2D,
    verts: ScreenVertex[],
    cols: number,
    rows: number,
    level: number,
    masterAlpha: number,
    painterlyMaturity: number,
    cellPx: number,
    darkness: number
  ): void {
    const pad = cellPx * 1.4;
    const baseStrokePx = Math.max(0.45, cellPx * 0.032);

    // Smooth continuous crossfade weights (zero binary popping!)
    const hairlineWeight = 1 - smoothstep(0.0, 0.72, painterlyMaturity);
    const brushWeight = smoothstep(0.04, 0.76, painterlyMaturity);
    const ribbonWeight = smoothstep(0.18, 0.68, painterlyMaturity);
    const haloWeight = smoothstep(0.15, 0.6, painterlyMaturity);

    // Smooth light/dark chalk-thread adaptation when background transitions into deep dark grounds
    const chalkBoost = smoothstep(0.28, 0.75, darkness);
    const inkOnLightWeight = 1 - chalkBoost * 0.85;

    for (let ry = 0; ry < rows - 1; ry++) {
      for (let rx = 0; rx < cols - 1; rx++) {
        const a = verts[ry * cols + rx];
        const b = verts[ry * cols + rx + 1];
        const c = verts[(ry + 1) * cols + rx];
        const d = verts[(ry + 1) * cols + rx + 1];

        if (
          Math.max(a.x, b.x, c.x, d.x) < -pad ||
          Math.min(a.x, b.x, c.x, d.x) > this.width + pad ||
          Math.max(a.y, b.y, c.y, d.y) < -pad ||
          Math.min(a.y, b.y, c.y, d.y) > this.height + pad
        ) {
          continue;
        }

        const biome = sampleBiome(a.hx, a.hy, level, this.seed);
        const flip = hash3(a.hx, a.hy, level * 23 + 3, this.seed) > 0.5;

        const edges: [ScreenVertex, ScreenVertex, number][] = [
          [a, b, 1],
          [a, c, 2],
          flip ? [a, d, 3] : [b, c, 4],
        ];

        const densityField = fbm2D(a.hx * 0.22, a.hy * 0.22, level * 9 + 7, this.seed + 13);
        const bandField = fbm2D(a.hx * 0.16 + 11.2, a.hy * 0.16 - 6.4, level * 11 + 5, this.seed + 71);
        const isRibbonBand = Math.abs(bandField - 0.5) < 0.088;
        const isSecondaryCluster = bandField > 0.57;

        for (let e = 0; e < edges.length; e++) {
          const [p0, p1, edgeTag] = edges[e];
          const edgeRand = hash4(a.hx, a.hy, level, edgeTag * 17, this.seed);

          if (densityField < 1 - biome.density && edgeRand > 0.62) {
            continue;
          }

          // Smoothly fading gossamer hairline pass (dominates emerging strata, crossfades seamlessly into brushes)
          if (hairlineWeight > 0.01) {
            const hairWidth = Math.max(0.45, cellPx * 0.015);
            if (inkOnLightWeight > 0.02) {
              ctx.globalAlpha = masterAlpha * hairlineWeight * inkOnLightWeight * (0.34 + edgeRand * 0.28);
              ctx.strokeStyle = biome.hairlineColor;
              ctx.lineWidth = hairWidth;
              this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx, a.hy + edgeTag, level);
            }
            if (chalkBoost > 0.02) {
              ctx.globalAlpha = masterAlpha * hairlineWeight * chalkBoost * (0.36 + edgeRand * 0.26);
              ctx.strokeStyle = '#F2EDE3';
              ctx.lineWidth = hairWidth;
              this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx, a.hy + edgeTag, level);
            }
          }

          // Smoothly emerging painterly brush passes
          if (brushWeight > 0.01) {
            const weightJitter = 0.7 + edgeRand * 0.65;
            const strokeWidth =
              (0.55 * (1 - painterlyMaturity) + baseStrokePx * biome.weightScale * painterlyMaturity) *
              weightJitter;

            // Optional pale turquoise/rose under-painting halo (fades smoothly by maturity & width)
            if (biome.underStroke && edgeRand < 0.52 && haloWeight > 0.01) {
              const haloFactor = haloWeight * smoothstep(1.1, 2.5, strokeWidth);
              if (haloFactor > 0.01) {
                ctx.globalAlpha = masterAlpha * haloFactor * 0.56;
                ctx.strokeStyle = biome.underStroke;
                ctx.lineWidth = strokeWidth * 1.65;
                const haloOff = strokeWidth * 0.35;
                this.strokeOrganicEdge(
                  ctx,
                  p0.x + haloOff,
                  p0.y + haloOff * 0.6,
                  p1.x + haloOff,
                  p1.y + haloOff * 0.6,
                  a.hx + 19,
                  a.hy + edgeTag,
                  level
                );
              }
            }

            const useSecondary = isSecondaryCluster && edgeRand < 0.58;
            const rawColor = useSecondary ? biome.secondaryStroke : biome.primaryStroke;
            const isVeryDarkInk = rawColor === '#252227';

            const baseStrokeAlpha = masterAlpha * brushWeight * (0.68 + painterlyMaturity * 0.22);

            if (isVeryDarkInk && chalkBoost > 0.02) {
              // Dark charcoal ink gracefully crossfades into luminous chalk-white threads on dark backgrounds
              if (inkOnLightWeight > 0.02) {
                ctx.globalAlpha = baseStrokeAlpha * inkOnLightWeight;
                ctx.strokeStyle = rawColor;
                ctx.lineWidth = strokeWidth;
                this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx, a.hy + edgeTag, level);
              }
              ctx.globalAlpha = baseStrokeAlpha * chalkBoost * 0.92;
              ctx.strokeStyle = '#F2EEE5';
              ctx.lineWidth = strokeWidth * 0.88;
              this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx, a.hy + edgeTag, level);
            } else {
              ctx.globalAlpha = baseStrokeAlpha;
              ctx.strokeStyle = rawColor;
              ctx.lineWidth = strokeWidth;
              this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx, a.hy + edgeTag, level);
            }

            // Smoothly emerging dry-brush pigment core on thick foreground lines
            const dryFactor = smoothstep(1.9, 3.6, strokeWidth);
            if (dryFactor > 0.01) {
              ctx.globalAlpha = masterAlpha * brushWeight * dryFactor * (0.28 + chalkBoost * 0.14);
              ctx.strokeStyle = chalkBoost > 0.45 && isVeryDarkInk ? '#FAF7F0' : rawColor;
              ctx.lineWidth = strokeWidth * 0.44;
              this.strokeOrganicEdge(
                ctx,
                p0.x - 0.5,
                p0.y + 0.4,
                p1.x - 0.5,
                p1.y + 0.4,
                a.hx + 7,
                a.hy + edgeTag,
                level
              );
            }

            // Sweeping opaque metallic silver / lavender / white accent ribbons (smooth fade-in)
            if (isRibbonBand && edgeRand > 0.24 && ribbonWeight > 0.01) {
              const ribbonW = strokeWidth * (biome.accentHighlight ? 1.55 : 1.15);
              ctx.globalAlpha = masterAlpha * ribbonWeight * 0.88;
              ctx.strokeStyle = biome.accentRibbon;
              ctx.lineWidth = ribbonW;
              this.strokeOrganicEdge(ctx, p0.x, p0.y, p1.x, p1.y, a.hx + 31, a.hy + edgeTag, level);

              if (biome.accentHighlight) {
                const hiFactor = smoothstep(1.6, 3.0, ribbonW);
                if (hiFactor > 0.01) {
                  ctx.globalAlpha = masterAlpha * ribbonWeight * hiFactor * 0.48;
                  ctx.strokeStyle = biome.accentHighlight;
                  ctx.lineWidth = ribbonW * 0.32;
                  this.strokeOrganicEdge(
                    ctx,
                    p0.x - ribbonW * 0.18,
                    p0.y - ribbonW * 0.18,
                    p1.x - ribbonW * 0.18,
                    p1.y - ribbonW * 0.18,
                    a.hx + 31,
                    a.hy + edgeTag,
                    level
                  );
                }
              }
            }
          }
        }

        // Organic star-hub internal subdivision (spatially stable color, smooth alpha fade)
        const hubChance = hash3(a.hx, a.hy, level * 29 + 11, this.seed);
        if (hubChance < 0.34 && densityField > 0.42) {
          const [t0, t1, t2] = flip ? [a, b, d] : [a, b, c];
          const u = 0.25 + hash4(a.hx, a.hy, level, 51, this.seed) * 0.5;
          const v = 0.25 + hash4(a.hx, a.hy, level, 52, this.seed) * (0.75 - u);
          const wBary = 1 - u - v;

          const hxPt = t0.x * u + t1.x * v + t2.x * wBary;
          const hyPt = t0.y * u + t1.y * v + t2.y * wBary;

          const isFineThread = hubChance < 0.16;
          const hubAlpha = masterAlpha * (isFineThread ? 0.52 : 0.68 * brushWeight);
          if (hubAlpha > 0.01) {
            const hubColor = isFineThread
              ? chalkBoost > 0.5
                ? '#EFEAE0'
                : biome.hairlineColor
              : biome.secondaryStroke === '#252227' && chalkBoost > 0.5
              ? '#EFEAE0'
              : biome.secondaryStroke;

            ctx.globalAlpha = hubAlpha;
            ctx.strokeStyle = hubColor;
            ctx.lineWidth = isFineThread
              ? Math.max(0.5, cellPx * 0.011)
              : Math.max(0.85, baseStrokePx * biome.weightScale * 0.54);

            this.strokeOrganicEdge(ctx, hxPt, hyPt, t0.x, t0.y, a.hx + 5, a.hy + 1, level);
            this.strokeOrganicEdge(ctx, hxPt, hyPt, t1.x, t1.y, a.hx + 6, a.hy + 2, level);
            this.strokeOrganicEdge(ctx, hxPt, hyPt, t2.x, t2.y, a.hx + 7, a.hy + 3, level);
          }
        }
      }
    }
  }

  private renderVertexDots(
    ctx: CanvasRenderingContext2D,
    verts: ScreenVertex[],
    cols: number,
    rows: number,
    level: number,
    masterAlpha: number,
    painterlyMaturity: number,
    cellPx: number,
    darkness: number
  ): void {
    const dotRadius = Math.max(0.75, Math.min(2.6, cellPx * 0.022));
    const pad = 20;
    const chalkBoost = smoothstep(0.32, 0.78, darkness);

    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const v = verts[ry * cols + rx];
        if (v.x < -pad || v.x > this.width + pad || v.y < -pad || v.y > this.height + pad) {
          continue;
        }
        const r = hash3(v.hx, v.hy, level * 37 + 7, this.seed);
        if (r > 0.74) continue;

        const biome = sampleBiome(v.hx, v.hy, level, this.seed);
        const radius = dotRadius * (0.7 + r * 0.7);
        const baseAlpha = masterAlpha * (0.34 + (1 - painterlyMaturity) * 0.34);

        if (chalkBoost < 0.85) {
          ctx.globalAlpha = baseAlpha * (1 - chalkBoost * 0.75);
          ctx.fillStyle = biome.dotColor;
          ctx.beginPath();
          ctx.arc(v.x, v.y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        if (chalkBoost > 0.05) {
          ctx.globalAlpha = baseAlpha * chalkBoost * 0.85;
          ctx.fillStyle = '#F3EFE6';
          ctx.beginPath();
          ctx.arc(v.x, v.y, radius * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  /**
   * Draws a single hand-painted edge with subtle seeded organic bow
   * so no line ever looks stiff or mechanically ruler-straight.
   */
  private strokeOrganicEdge(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    hx: number,
    hy: number,
    level: number
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const bow = (hash3(hx, hy, level * 43 + 9, this.seed) - 0.5) * 0.11;
    const mx = (x0 + x1) * 0.5 - dy * bow;
    const my = (y0 + y1) * 0.5 + dx * bow;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.stroke();
  }
}

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { PointerInput, TriangleFractalEngine } from '../art/fractalEngine';

export interface ArtworkCanvasHandle {
  zoomStep: (deltaLevels: number) => void;
  remix: () => void;
  captureSnapshot: () => string | null;
}

interface ArtworkCanvasProps {
  autopilot: boolean;
  onFirstInteraction: () => void;
  onDarkBackgroundChange: (isDark: boolean) => void;
}

interface ActiveTouch {
  x: number;
  y: number;
}

export const ArtworkCanvas = forwardRef<ArtworkCanvasHandle, ArtworkCanvasProps>(
  function ArtworkCanvas(
    { autopilot, onFirstInteraction, onDarkBackgroundChange },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const engineRef = useRef<TriangleFractalEngine | null>(null);
    const interactedRef = useRef(false);

    // Pointer & multi-touch state stored in refs for zero-re-render 60 FPS loop
    const pointerRef = useRef<PointerInput>({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      active: false,
      isTouch: false,
    });

    const markInteracted = () => {
      if (!interactedRef.current) {
        interactedRef.current = true;
        onFirstInteraction();
      }
    };

    useImperativeHandle(ref, () => ({
      zoomStep(deltaLevels: number) {
        markInteracted();
        const canvas = canvasRef.current;
        const engine = engineRef.current;
        if (!canvas || !engine) return;
        const rect = canvas.getBoundingClientRect();
        engine.queueZoom(deltaLevels, rect.width * 0.5, rect.height * 0.5);
      },
      remix() {
        markInteracted();
        const engine = engineRef.current;
        if (!engine) return;
        const nextSeed = Math.floor(Math.random() * 900000) + 100000;
        engine.randomize(nextSeed);
      },
      captureSnapshot(): string | null {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        try {
          return canvas.toDataURL('image/png');
        } catch {
          return null;
        }
      },
    }));

    // Sync autopilot flag directly to live engine without restarting animation loop
    useEffect(() => {
      if (engineRef.current) {
        engineRef.current.autopilot = autopilot;
      }
    }, [autopilot]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const engine = new TriangleFractalEngine(104729);
      engine.autopilot = autopilot;
      engineRef.current = engine;

      // Respect OS reduced-motion preference
      const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      engine.reducedMotion = motionMedia.matches;
      const handleMotionChange = (ev: MediaQueryListEvent) => {
        engine.reducedMotion = ev.matches;
      };
      motionMedia.addEventListener('change', handleMotionChange);

      // Crisp DPR-scaled viewport resize
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      const syncSize = () => {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = window.innerWidth;
        const h = window.innerHeight;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        engine.resize(w, h);
      };
      syncSize();
      window.addEventListener('resize', syncSize);

      // Interaction tracking (mouse drag, multi-touch pinch, velocity smoothing)
      const activePointers = new Map<number, ActiveTouch>();
      let isMouseDragging = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let dragMovedDist = 0;
      let lastMouseX = 0;
      let lastMouseY = 0;
      let lastPointerTime = performance.now();

      let lastPinchDist = 0;
      let lastPinchMidX = 0;
      let lastPinchMidY = 0;

      const updatePointerVelocity = (x: number, y: number, isTouch: boolean) => {
        const now = performance.now();
        const dtSec = Math.max(0.008, (now - lastPointerTime) / 1000);
        lastPointerTime = now;

        const p = pointerRef.current;
        if (!p.active) {
          p.x = x;
          p.y = y;
          p.vx = 0;
          p.vy = 0;
        } else {
          const rawVx = (x - p.x) / dtSec;
          const rawVy = (y - p.y) / dtSec;
          p.vx = p.vx * 0.35 + rawVx * 0.65;
          p.vy = p.vy * 0.35 + rawVy * 0.65;
          p.x = x;
          p.y = y;
        }
        p.active = true;
        p.isTouch = isTouch;
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        markInteracted();
        canvas.setPointerCapture(e.pointerId);

        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (e.pointerType === 'mouse') {
          isMouseDragging = true;
          dragStartX = x;
          dragStartY = y;
          lastMouseX = x;
          lastMouseY = y;
          dragMovedDist = 0;
          updatePointerVelocity(x, y, false);
        } else {
          activePointers.set(e.pointerId, { x, y });
          dragStartX = x;
          dragStartY = y;
          dragMovedDist = 0;

          if (activePointers.size === 1) {
            updatePointerVelocity(x, y, true);
          } else if (activePointers.size === 2) {
            const pts = Array.from(activePointers.values());
            lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            lastPinchMidX = (pts[0].x + pts[1].x) * 0.5;
            lastPinchMidY = (pts[0].y + pts[1].y) * 0.5;
            pointerRef.current.active = false;
          }
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (e.pointerType === 'mouse') {
          // Hovering alone always moves the irregular triangles elastically
          updatePointerVelocity(x, y, false);

          if (isMouseDragging) {
            const dx = x - lastMouseX;
            const dy = y - lastMouseY;
            lastMouseX = x;
            lastMouseY = y;
            dragMovedDist += Math.hypot(dx, dy);
            engine.panByPixels(dx, dy);
          }
        } else if (activePointers.has(e.pointerId)) {
          const prev = activePointers.get(e.pointerId)!;
          const dx = x - prev.x;
          const dy = y - prev.y;
          activePointers.set(e.pointerId, { x, y });
          dragMovedDist += Math.hypot(dx, dy);

          if (activePointers.size === 1) {
            // Single-finger touch simultaneously creates rich elastic ripples and gently pans
            updatePointerVelocity(x, y, true);
            engine.panByPixels(dx * 0.68, dy * 0.68);
          } else if (activePointers.size >= 2) {
            const pts = Array.from(activePointers.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const midX = (pts[0].x + pts[1].x) * 0.5;
            const midY = (pts[0].y + pts[1].y) * 0.5;

            if (lastPinchDist > 8 && dist > 8) {
              const zoomDelta = Math.log2(dist / lastPinchDist);
              engine.applyImmediateZoom(zoomDelta, midX, midY);
              engine.panByPixels(midX - lastPinchMidX, midY - lastPinchMidY);
            }
            lastPinchDist = dist;
            lastPinchMidX = midX;
            lastPinchMidY = midY;
          }
        }
      };

      const onPointerUpOrCancel = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (e.pointerType === 'mouse') {
          if (isMouseDragging && dragMovedDist < 8) {
            engine.triggerPulse(dragStartX, dragStartY, 1.0);
          }
          isMouseDragging = false;
        } else {
          const wasSingleTap = activePointers.size === 1 && dragMovedDist < 12;
          activePointers.delete(e.pointerId);

          if (wasSingleTap && e.type === 'pointerup') {
            engine.triggerPulse(x, y, 1.15);
          }
          if (activePointers.size === 0) {
            pointerRef.current.active = false;
            lastPinchDist = 0;
          } else if (activePointers.size === 1) {
            const remaining = Array.from(activePointers.values())[0];
            pointerRef.current.x = remaining.x;
            pointerRef.current.y = remaining.y;
            pointerRef.current.vx = 0;
            pointerRef.current.vy = 0;
            lastPinchDist = 0;
          }
        }
      };

      const onPointerLeave = (e: PointerEvent) => {
        if (e.pointerType === 'mouse' && !isMouseDragging) {
          pointerRef.current.active = false;
        }
      };

      const onDoubleClick = (e: MouseEvent) => {
        markInteracted();
        const rect = canvas.getBoundingClientRect();
        engine.queueZoom(0.82, e.clientX - rect.left, e.clientY - rect.top);
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        markInteracted();
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        // Normalize across pixel, line, and trackpad pinch gestures
        let delta = -e.deltaY;
        if (e.deltaMode === 1) delta *= 24;
        if (e.deltaMode === 2) delta *= 300;
        const sensitivity = e.ctrlKey ? 0.0085 : 0.0018;
        const zoomStep = Math.max(-0.55, Math.min(0.55, delta * sensitivity));

        engine.queueZoom(zoomStep, x, y);
      };

      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUpOrCancel);
      canvas.addEventListener('pointercancel', onPointerUpOrCancel);
      canvas.addEventListener('pointerleave', onPointerLeave);
      canvas.addEventListener('dblclick', onDoubleClick);
      canvas.addEventListener('wheel', onWheel, { passive: false });

      // Main 60 FPS animation loop
      let rafId = 0;
      let prevTime = performance.now();
      let reportedDark = false;

      const frame = (now: number) => {
        const dt = (now - prevTime) / 1000;
        prevTime = now;

        // Decay stale pointer velocity cleanly when mouse stops moving
        pointerRef.current.vx *= 0.84;
        pointerRef.current.vy *= 0.84;

        engine.update(dt, pointerRef.current);

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        engine.render(ctx);
        ctx.restore();

        // Notify UI only when crossing light/dark threshold (with smooth hysteresis)
        if (!reportedDark && engine.currentDarkness > 0.56) {
          reportedDark = true;
          onDarkBackgroundChange(true);
        } else if (reportedDark && engine.currentDarkness < 0.44) {
          reportedDark = false;
          onDarkBackgroundChange(false);
        }

        rafId = window.requestAnimationFrame(frame);
      };

      rafId = window.requestAnimationFrame(frame);

      return () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener('resize', syncSize);
        motionMedia.removeEventListener('change', handleMotionChange);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUpOrCancel);
        canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        canvas.removeEventListener('dblclick', onDoubleClick);
        canvas.removeEventListener('wheel', onWheel);
      };
    }, []);

    return (
      <canvas
        ref={canvasRef}
        aria-label="Interaktives endloses Dreiecks-Kunstwerk"
        className="fixed inset-0 block h-full w-full cursor-grab active:cursor-grabbing touch-none"
      />
    );
  }
);

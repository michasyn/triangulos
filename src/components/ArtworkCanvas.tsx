import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  GlowingTriangleEvent,
  PointerInput,
  TriangleFractalEngine,
} from '../art/fractalEngine';
import { TriangulosSoundEngine } from '../art/soundEngine';

export interface ArtworkCanvasHandle {
  zoomStep: (deltaLevels: number) => void;
  rotateStep: (deltaRadians: number) => void;
  remix: () => void;
  captureSnapshot: () => string | null;
}

interface ArtworkCanvasProps {
  autopilot: boolean;
  soundEngine: TriangulosSoundEngine;
  onFirstInteraction: () => void;
  onDarkBackgroundChange: (isDark: boolean) => void;
  onGlowingTriangleActivate?: (event: GlowingTriangleEvent) => void;
}

interface ActiveTouch {
  x: number;
  y: number;
}

export const ArtworkCanvas = forwardRef<ArtworkCanvasHandle, ArtworkCanvasProps>(
  function ArtworkCanvas(
    {
      autopilot,
      soundEngine,
      onFirstInteraction,
      onDarkBackgroundChange,
      onGlowingTriangleActivate,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const engineRef = useRef<TriangleFractalEngine | null>(null);
    const soundRef = useRef<TriangulosSoundEngine>(soundEngine);
    soundRef.current = soundEngine;
    const onGlowingTriangleActivateRef = useRef(onGlowingTriangleActivate);
    onGlowingTriangleActivateRef.current = onGlowingTriangleActivate;
    const wakeLoopRef = useRef<(() => void) | null>(null);
    const interactedRef = useRef(false);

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
        soundRef.current.notifyManualZoom(520);
        wakeLoopRef.current?.();
      },
      rotateStep(deltaRadians: number) {
        markInteracted();
        const engine = engineRef.current;
        if (!engine) return;
        engine.queueRotation(deltaRadians);
        wakeLoopRef.current?.();
      },
      remix() {
        markInteracted();
        const engine = engineRef.current;
        if (!engine) return;
        const nextSeed = Math.floor(Math.random() * 900000) + 100000;
        engine.randomize(nextSeed);
        wakeLoopRef.current?.();
      },
      captureSnapshot(): string | null {
        const canvas = canvasRef.current;
        const engine = engineRef.current;
        if (!canvas || !engine) return null;
        try {
          // Render an extra-crisp 2x high-resolution snapshot offscreen for gallery-grade PNG export
          const exportDpr = 2;
          const w = window.innerWidth;
          const h = window.innerHeight;
          const exportCanvas = document.createElement('canvas');
          exportCanvas.width = Math.round(w * exportDpr);
          exportCanvas.height = Math.round(h * exportDpr);
          const exportCtx = exportCanvas.getContext('2d', { alpha: false });
          if (exportCtx) {
            exportCtx.setTransform(exportDpr, 0, 0, exportDpr, 0, 0);
            engine.render(exportCtx, false);
            return exportCanvas.toDataURL('image/png');
          }
          return canvas.toDataURL('image/png');
        } catch {
          return null;
        }
      },
    }));

    // Sync autopilot toggle (visual engine + zoom bass) and wake the render loop immediately
    useEffect(() => {
      if (engineRef.current) {
        engineRef.current.autopilot = autopilot;
        wakeLoopRef.current?.();
      }
      soundRef.current.setAutopilotActive(autopilot);
    }, [autopilot]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const engine = new TriangleFractalEngine(104729);
      engine.autopilot = autopilot;
      engineRef.current = engine;

      const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      engine.reducedMotion = motionMedia.matches;
      const handleMotionChange = (ev: MediaQueryListEvent) => {
        engine.reducedMotion = ev.matches;
        wakeLoop();
      };
      motionMedia.addEventListener('change', handleMotionChange);

      const computeLiveDpr = (w: number, h: number) => {
        const area = w * h;
        const maxLive = area > 1_400_000 ? 1.05 : 1.25;
        return Math.min(window.devicePixelRatio || 1, maxLive);
      };

      let dpr = computeLiveDpr(window.innerWidth, window.innerHeight);
      let rafId = 0;
      let isLoopRunning = false;
      let prevTime = performance.now();
      let reportedDark = false;
      let idleFrames = 0;

      const renderFrame = (now: number) => {
        rafId = 0;
        if (document.hidden) {
          isLoopRunning = false;
          return;
        }

        // During calm idle rotation with no active interaction/springs, 30fps stays silky at half the CPU
        if (engine.isPassiveIdleDrift(pointerRef.current) && now - prevTime < 31) {
          rafId = window.requestAnimationFrame(renderFrame);
          return;
        }

        const dt = Math.min(0.06, Math.max(0.001, (now - prevTime) / 1000));
        prevTime = now;

        pointerRef.current.vx *= 0.84;
        pointerRef.current.vy *= 0.84;

        engine.update(dt, pointerRef.current);
        soundRef.current.setEngineZoomMoving(engine.isActivelyZooming());

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        engine.render(ctx);
        ctx.restore();

        if (!reportedDark && engine.currentDarkness > 0.56) {
          reportedDark = true;
          onDarkBackgroundChange(true);
        } else if (reportedDark && engine.currentDarkness < 0.44) {
          reportedDark = false;
          onDarkBackgroundChange(false);
        }

        // Sleep at 0% CPU under prefers-reduced-motion once settled
        if (engine.isIdle(pointerRef.current)) {
          idleFrames += 1;
          if (idleFrames >= 6) {
            isLoopRunning = false;
            return;
          }
        } else {
          idleFrames = 0;
        }

        rafId = window.requestAnimationFrame(renderFrame);
      };

      const wakeLoop = () => {
        idleFrames = 0;
        if (!isLoopRunning && !document.hidden) {
          isLoopRunning = true;
          prevTime = performance.now();
          rafId = window.requestAnimationFrame(renderFrame);
        }
      };
      wakeLoopRef.current = wakeLoop;

      const syncSize = () => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        dpr = computeLiveDpr(w, h);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        engine.resize(w, h, dpr);
        wakeLoop();
      };
      syncSize();
      window.addEventListener('resize', syncSize);

      const onVisibilityChange = () => {
        soundRef.current.setPageHidden(document.hidden);
        if (!document.hidden) {
          wakeLoop();
        } else if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
          isLoopRunning = false;
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);

      // Interaction tracking
      const activePointers = new Map<number, ActiveTouch>();
      let isMouseDragging = false;
      let isMouseRotating = false;
      let dragStartX = 0;
      let dragStartY = 0;
      let dragMovedDist = 0;
      let lastMouseX = 0;
      let lastMouseY = 0;
      let lastHoverX = 0;
      let lastHoverY = 0;
      let hasHoverPos = false;
      let lastMouseAngle = 0;
      let lastPointerTime = performance.now();

      let lastPinchDist = 0;
      let lastPinchMidX = 0;
      let lastPinchMidY = 0;
      let lastPinchAngle = 0;
      let hasPinchAngle = false;

      // Smoothed gesture velocities for graceful kinetic deceleration on release
      let panVelX = 0;
      let panVelY = 0;
      let lastPanMoveTime = 0;
      let pinchZoomVel = 0;
      let lastPinchMoveTime = 0;
      let wasPinching = false;

      const normalizeAngleDelta = (delta: number): number => {
        let d = delta;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return d;
      };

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
        if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
        markInteracted();
        canvas.setPointerCapture(e.pointerId);
        // Catch any ongoing glide cleanly when the user grabs the artwork again
        engine.cancelInertia();
        panVelX = 0;
        panVelY = 0;
        lastPanMoveTime = 0;
        pinchZoomVel = 0;
        lastPinchMoveTime = 0;

        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (e.pointerType === 'mouse') {
          dragStartX = x;
          dragStartY = y;
          lastMouseX = x;
          lastMouseY = y;
          dragMovedDist = 0;
          soundRef.current.resetPanGesture();

          if (e.button === 2 || e.shiftKey) {
            isMouseRotating = true;
            isMouseDragging = false;
            lastMouseAngle = Math.atan2(y - rect.height * 0.5, x - rect.width * 0.5);
          } else {
            isMouseDragging = true;
            isMouseRotating = false;
          }
          updatePointerVelocity(x, y, false);
        } else {
          activePointers.set(e.pointerId, { x, y });
          dragStartX = x;
          dragStartY = y;
          dragMovedDist = 0;
          soundRef.current.resetPanGesture();

          if (activePointers.size === 1) {
            wasPinching = false;
            updatePointerVelocity(x, y, true);
          } else if (activePointers.size === 2) {
            wasPinching = true;
            const pts = Array.from(activePointers.values());
            lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            lastPinchMidX = (pts[0].x + pts[1].x) * 0.5;
            lastPinchMidY = (pts[0].y + pts[1].y) * 0.5;
            lastPinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
            hasPinchAngle = true;
            pointerRef.current.active = false;
          }
        }
        wakeLoop();
      };

      const onPointerMove = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        if (e.pointerType === 'mouse') {
          if (isMouseRotating) {
            updatePointerVelocity(x, y, false);
            const cx = rect.width * 0.5;
            const cy = rect.height * 0.5;
            const angle = Math.atan2(y - cy, x - cx);
            const distFromCenter = Math.hypot(x - cx, y - cy);
            if (distFromCenter > 10) {
              const angleDelta = normalizeAngleDelta(angle - lastMouseAngle);
              engine.rotateImmediately(angleDelta);
            }
            lastMouseAngle = angle;
            dragMovedDist += Math.hypot(x - lastMouseX, y - lastMouseY);
            lastMouseX = x;
            lastMouseY = y;
            hasHoverPos = false;
          } else if (isMouseDragging) {
            const dx = x - lastMouseX;
            const dy = y - lastMouseY;
            lastMouseX = x;
            lastMouseY = y;
            const stepDist = Math.hypot(dx, dy);
            dragMovedDist += stepDist;
            // Ignore tiny click micro-jitter (strictly matched to <8px tap threshold) so tapping never pans or pauses rotation
            if (dragMovedDist >= 8) {
              const now = performance.now();
              const dtSec = Math.max(0.006, Math.min(0.08, (now - (lastPanMoveTime || now - 16)) / 1000));
              panVelX = panVelX * 0.45 + (dx / dtSec) * 0.55;
              panVelY = panVelY * 0.45 + (dy / dtSec) * 0.55;
              lastPanMoveTime = now;

              updatePointerVelocity(x, y, false);
              engine.panByPixels(dx, dy);
              soundRef.current.notifyPanMove(stepDist);
            }
            hasHoverPos = false;
          } else {
            updatePointerVelocity(x, y, false);
            canvas.style.cursor = engine.isPointOverGlowingTriangle(x, y) ? 'pointer' : '';
            // Cursor gliding over triangles: distort mesh & trigger musically paced chimes (ta01–ta16)
            const stepDist = hasHoverPos ? Math.hypot(x - lastHoverX, y - lastHoverY) : 0;
            lastHoverX = x;
            lastHoverY = y;
            hasHoverPos = true;
            const speed = Math.hypot(pointerRef.current.vx, pointerRef.current.vy);
            const normX = x / Math.max(1, rect.width);
            soundRef.current.notifyTriangleTouchMove(normX, speed, stepDist);
          }
          wakeLoop();
        } else if (activePointers.has(e.pointerId)) {
          const prev = activePointers.get(e.pointerId)!;
          const dx = x - prev.x;
          const dy = y - prev.y;
          activePointers.set(e.pointerId, { x, y });
          const stepDist = Math.hypot(dx, dy);
          dragMovedDist += stepDist;

          if (activePointers.size === 1) {
            // Ignore sub-threshold thumb wobble (strictly matched to <12px tap threshold) so tapping never pauses rotation
            if (dragMovedDist >= 12) {
              const panDx = dx * 0.68;
              const panDy = dy * 0.68;
              const now = performance.now();
              const dtSec = Math.max(0.006, Math.min(0.08, (now - (lastPanMoveTime || now - 16)) / 1000));
              panVelX = panVelX * 0.45 + (panDx / dtSec) * 0.55;
              panVelY = panVelY * 0.45 + (panDy / dtSec) * 0.55;
              lastPanMoveTime = now;

              updatePointerVelocity(x, y, true);
              engine.panByPixels(panDx, panDy);
              soundRef.current.notifyPanMove(stepDist);
            }
          } else if (activePointers.size >= 2) {
            wasPinching = true;
            const pts = Array.from(activePointers.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const midX = (pts[0].x + pts[1].x) * 0.5;
            const midY = (pts[0].y + pts[1].y) * 0.5;
            const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);

            if (lastPinchDist > 8 && dist > 8) {
              const now = performance.now();
              const dtSec = Math.max(0.006, Math.min(0.08, (now - (lastPinchMoveTime || now - 16)) / 1000));
              const zoomDelta = Math.log2(dist / lastPinchDist);
              const midDx = midX - lastPinchMidX;
              const midDy = midY - lastPinchMidY;

              pinchZoomVel = pinchZoomVel * 0.45 + (zoomDelta / dtSec) * 0.55;
              panVelX = panVelX * 0.45 + (midDx / dtSec) * 0.55;
              panVelY = panVelY * 0.45 + (midDy / dtSec) * 0.55;
              lastPinchMoveTime = now;
              lastPanMoveTime = now;

              engine.applyImmediateZoom(zoomDelta, midX, midY);
              if (Math.abs(zoomDelta) > 0.0018) {
                soundRef.current.notifyManualZoom(360);
              }
              const panStep = Math.hypot(midDx, midDy);
              engine.panByPixels(midDx, midDy);
              if (panStep > 0.5) {
                soundRef.current.notifyPanMove(panStep * 0.6);
              }
              if (hasPinchAngle && lastPinchDist > 14 && dist > 14) {
                const angleDelta = normalizeAngleDelta(angle - lastPinchAngle);
                engine.rotateImmediately(angleDelta);
              }
            }
            lastPinchDist = dist;
            lastPinchMidX = midX;
            lastPinchMidY = midY;
            lastPinchAngle = angle;
            hasPinchAngle = true;
          }
          wakeLoop();
        }
      };

      const onPointerUpOrCancel = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const now = performance.now();

        if (e.pointerType === 'mouse') {
          if (isMouseDragging && !isMouseRotating) {
            if (dragMovedDist < 8) {
              const lightEvent = engine.tryActivateGlowingTriangle(dragStartX, dragStartY);
              if (lightEvent) {
                canvas.style.cursor = '';
                soundRef.current.playGlowingTriangleChime(lightEvent.normX);
                onGlowingTriangleActivateRef.current?.(lightEvent);
              } else {
                engine.triggerPulse(dragStartX, dragStartY, 1.0);
                soundRef.current.playTriangleTap(dragStartX / Math.max(1, rect.width));
              }
            } else if (lastPanMoveTime > 0 && now - lastPanMoveTime < 90) {
              const freshness = Math.max(0, 1 - (now - lastPanMoveTime) / 90);
              engine.setPanInertia(panVelX * freshness, panVelY * freshness);
            }
          }
          isMouseDragging = false;
          isMouseRotating = false;
          panVelX = 0;
          panVelY = 0;
          lastPanMoveTime = 0;
          soundRef.current.resetPanGesture();
          wakeLoop();
        } else {
          const wasSingleTap = !wasPinching && activePointers.size === 1 && dragMovedDist < 12;
          const prevCount = activePointers.size;
          activePointers.delete(e.pointerId);

          if (wasSingleTap && e.type === 'pointerup') {
            const lightEvent = engine.tryActivateGlowingTriangle(x, y);
            if (lightEvent) {
              soundRef.current.playGlowingTriangleChime(lightEvent.normX);
              onGlowingTriangleActivateRef.current?.(lightEvent);
            } else {
              engine.triggerPulse(x, y, 1.15);
              soundRef.current.playTriangleTap(x / Math.max(1, rect.width));
            }
          }

          // Smoothly release pinch-zoom & pan momentum when fingers lift
          if (wasPinching && prevCount >= 2 && activePointers.size < 2) {
            if (lastPinchMoveTime > 0 && now - lastPinchMoveTime < 95) {
              const freshness = Math.max(0, 1 - (now - lastPinchMoveTime) / 95);
              engine.setZoomInertia(pinchZoomVel * freshness, lastPinchMidX, lastPinchMidY);
              engine.setPanInertia(panVelX * freshness, panVelY * freshness);
            }
            pinchZoomVel = 0;
            panVelX = 0;
            panVelY = 0;
            lastPinchMoveTime = 0;
            lastPanMoveTime = 0;
          } else if (activePointers.size === 0 && !wasSingleTap) {
            if (lastPanMoveTime > 0 && now - lastPanMoveTime < 95) {
              const freshness = Math.max(0, 1 - (now - lastPanMoveTime) / 95);
              engine.setPanInertia(panVelX * freshness, panVelY * freshness);
            }
          }

          if (activePointers.size === 0) {
            pointerRef.current.active = false;
            lastPinchDist = 0;
            hasPinchAngle = false;
            wasPinching = false;
            panVelX = 0;
            panVelY = 0;
            pinchZoomVel = 0;
            lastPanMoveTime = 0;
            lastPinchMoveTime = 0;
            soundRef.current.resetPanGesture();
          } else if (activePointers.size === 1) {
            const remaining = Array.from(activePointers.values())[0];
            pointerRef.current.x = remaining.x;
            pointerRef.current.y = remaining.y;
            pointerRef.current.vx = 0;
            pointerRef.current.vy = 0;
            lastPinchDist = 0;
            hasPinchAngle = false;
            wasPinching = false;
          }
          wakeLoop();
        }
      };

      const onPointerLeave = (e: PointerEvent) => {
        if (e.pointerType === 'mouse' && !isMouseDragging && !isMouseRotating) {
          pointerRef.current.active = false;
          hasHoverPos = false;
          canvas.style.cursor = '';
          wakeLoop();
        }
      };

      const onContextMenu = (e: MouseEvent) => {
        e.preventDefault();
      };

      const onDoubleClick = (e: MouseEvent) => {
        markInteracted();
        const rect = canvas.getBoundingClientRect();
        engine.queueZoom(0.82, e.clientX - rect.left, e.clientY - rect.top);
        soundRef.current.notifyManualZoom(640);
        wakeLoop();
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        markInteracted();
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        let delta = -e.deltaY;
        if (e.deltaMode === 1) delta *= 24;
        if (e.deltaMode === 2) delta *= 300;
        const sensitivity = e.ctrlKey ? 0.0085 : 0.0018;
        const zoomStep = Math.max(-0.55, Math.min(0.55, delta * sensitivity));

        engine.queueZoom(zoomStep, x, y);
        if (Math.abs(zoomStep) > 0.001) {
          soundRef.current.notifyManualZoom(420);
        }
        wakeLoop();
      };

      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUpOrCancel);
      canvas.addEventListener('pointercancel', onPointerUpOrCancel);
      canvas.addEventListener('pointerleave', onPointerLeave);
      canvas.addEventListener('contextmenu', onContextMenu);
      canvas.addEventListener('dblclick', onDoubleClick);
      canvas.addEventListener('wheel', onWheel, { passive: false });

      // Render initial frame
      wakeLoop();

      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
        wakeLoopRef.current = null;
        window.removeEventListener('resize', syncSize);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        motionMedia.removeEventListener('change', handleMotionChange);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUpOrCancel);
        canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
        canvas.removeEventListener('pointerleave', onPointerLeave);
        canvas.removeEventListener('contextmenu', onContextMenu);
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

import { useCallback, useEffect, useRef, useState } from 'react';
import { TriangulosSoundEngine } from './art/soundEngine';
import { ArtworkCanvas, ArtworkCanvasHandle } from './components/ArtworkCanvas';
import { GalleryControls } from './components/GalleryControls';

export default function App() {
  const canvasHandleRef = useRef<ArtworkCanvasHandle | null>(null);
  const soundEngineRef = useRef<TriangulosSoundEngine | null>(null);
  if (!soundEngineRef.current) {
    soundEngineRef.current = new TriangulosSoundEngine();
  }
  const toastTimerRef = useRef<number | null>(null);

  const [autopilot, setAutopilot] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const soundEnabledRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showHint, setShowHint] = useState(true);
  const [isDarkBackground, setIsDarkBackground] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
      soundEngineRef.current?.dispose();
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const handleFirstInteraction = useCallback(() => {
    setShowHint(false);
  }, []);

  const handleZoomIn = useCallback(() => {
    canvasHandleRef.current?.zoomStep(0.65);
  }, []);

  const handleZoomOut = useCallback(() => {
    canvasHandleRef.current?.zoomStep(-0.65);
  }, []);

  const handleRotateLeft = useCallback(() => {
    canvasHandleRef.current?.rotateStep(-Math.PI / 6);
  }, []);

  const handleRotateRight = useCallback(() => {
    canvasHandleRef.current?.rotateStep(Math.PI / 6);
  }, []);

  const handleToggleAutopilot = useCallback(() => {
    setShowHint(false);
    setAutopilot((prev) => !prev);
  }, []);

  const handleToggleSound = useCallback(() => {
    setShowHint(false);
    const next = !soundEnabledRef.current;
    soundEnabledRef.current = next;
    soundEngineRef.current?.setEnabled(next);
    setSoundEnabled(next);
  }, []);

  const handleRemix = useCallback(() => {
    canvasHandleRef.current?.remix();
    soundEngineRef.current?.playRemixFlash();
    showToast('Neue Komposition erstellt');
  }, [showToast]);

  const handleSaveImage = useCallback(() => {
    const dataUrl = canvasHandleRef.current?.captureSnapshot();
    if (!dataUrl) {
      showToast('Bild konnte nicht gespeichert werden');
      return;
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
      now.getHours()
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `triangulos-ausschnitt-${stamp}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast('Ausschnitt als PNG gespeichert');
  }, [showToast]);

  const handleToggleControls = useCallback(() => {
    setControlsVisible((prev) => !prev);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    setShowHint(false);
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else {
        showToast('Vollbild wird in diesem Browser nicht unterstützt');
      }
    } catch {
      showToast('Vollbild in dieser Ansicht nicht verfügbar');
    }
  }, [showToast]);

  // Keyboard shortcuts for effortless gallery control
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === 'h') {
        e.preventDefault();
        handleToggleControls();
      } else if (key === ' ') {
        e.preventDefault();
        handleToggleAutopilot();
      } else if (key === '+' || key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (key === '-' || key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (key === 'q' || key === 'arrowleft') {
        e.preventDefault();
        handleRotateLeft();
      } else if (key === 'e' || key === 'arrowright') {
        e.preventDefault();
        handleRotateRight();
      } else if (key === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (key === 'm') {
        e.preventDefault();
        handleToggleSound();
      } else if (key === 'r') {
        e.preventDefault();
        handleRemix();
      } else if (key === 's') {
        e.preventDefault();
        handleSaveImage();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [
    handleToggleControls,
    handleToggleFullscreen,
    handleToggleAutopilot,
    handleToggleSound,
    handleZoomIn,
    handleZoomOut,
    handleRotateLeft,
    handleRotateRight,
    handleRemix,
    handleSaveImage,
  ]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#F6F3EC]">
      <ArtworkCanvas
        ref={canvasHandleRef}
        autopilot={autopilot}
        soundEngine={soundEngineRef.current}
        onFirstInteraction={handleFirstInteraction}
        onDarkBackgroundChange={setIsDarkBackground}
      />
      <GalleryControls
        autopilot={autopilot}
        soundEnabled={soundEnabled}
        isFullscreen={isFullscreen}
        controlsVisible={controlsVisible}
        showHint={showHint}
        isDarkBackground={isDarkBackground}
        toastMessage={toastMessage}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onToggleAutopilot={handleToggleAutopilot}
        onToggleSound={handleToggleSound}
        onToggleFullscreen={handleToggleFullscreen}
        onRemix={handleRemix}
        onSaveImage={handleSaveImage}
        onToggleControls={handleToggleControls}
      />
    </main>
  );
}

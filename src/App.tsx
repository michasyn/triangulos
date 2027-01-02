import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioGuidePlayer,
  type AudioGuideStatus,
} from './art/audioGuidePlayer';
import type { GlowingTriangleEvent } from './art/fractalEngine';
import { TriangulosSoundEngine } from './art/soundEngine';
import { ArtworkCanvas, ArtworkCanvasHandle } from './components/ArtworkCanvas';
import { GalleryControls } from './components/GalleryControls';
import {
  TRANSLATIONS,
  detectInitialLanguage,
  persistLanguage,
  type Language,
} from './i18n';

export default function App() {
  const canvasHandleRef = useRef<ArtworkCanvasHandle | null>(null);
  const soundEngineRef = useRef<TriangulosSoundEngine | null>(null);
  if (!soundEngineRef.current) {
    soundEngineRef.current = new TriangulosSoundEngine();
  }
  const toastTimerRef = useRef<number | null>(null);

  const [language, setLanguage] = useState<Language>(() => detectInitialLanguage());
  const languageRef = useRef<Language>(language);
  languageRef.current = language;
  const t = TRANSLATIONS[language];

  const [autopilot, setAutopilot] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const soundEnabledRef = useRef(false);
  const [guideStatus, setGuideStatus] = useState<AudioGuideStatus>('idle');
  const audioGuideRef = useRef<AudioGuidePlayer | null>(null);
  if (!audioGuideRef.current) {
    audioGuideRef.current = new AudioGuidePlayer((nextStatus) => {
      setGuideStatus(nextStatus);
    });
  }

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showHint, setShowHint] = useState(true);
  const [isDarkBackground, setIsDarkBackground] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = TRANSLATIONS[language].pageTitle;
  }, [language]);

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
      audioGuideRef.current?.dispose();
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
    }, 2600);
  }, []);

  const handleFirstInteraction = useCallback(() => {
    setShowHint(false);
  }, []);

  // Prepared action hook invoked whenever the visitor taps an illuminated light triangle.
  // Ready to host the custom action once specified.
  const handleGlowingTriangleActivate = useCallback((_event: GlowingTriangleEvent) => {
    setShowHint(false);
  }, []);

  const handleSelectLanguage = useCallback((nextLanguage: Language) => {
    if (nextLanguage === languageRef.current) return;
    languageRef.current = nextLanguage;
    setLanguage(nextLanguage);
    persistLanguage(nextLanguage);
    audioGuideRef.current?.reset();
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

  const handleToggleGuide = useCallback(() => {
    setShowHint(false);
    const activeLang = languageRef.current;
    const player = audioGuideRef.current;
    if (!player) return;

    void player.toggle(activeLang).then((result) => {
      const currentTexts = TRANSLATIONS[languageRef.current];
      if (result === 'unavailable') {
        showToast(currentTexts.guideComingSoon);
      } else if (result === 'error') {
        showToast(currentTexts.guideLoadError);
      }
    });
  }, [showToast]);

  const handleRemix = useCallback(() => {
    canvasHandleRef.current?.remix();
    soundEngineRef.current?.playRemixFlash();
    showToast(TRANSLATIONS[languageRef.current].toastRemix);
  }, [showToast]);

  const handleSaveImage = useCallback(() => {
    const currentTexts = TRANSLATIONS[languageRef.current];
    const dataUrl = canvasHandleRef.current?.captureSnapshot();
    if (!dataUrl) {
      showToast(currentTexts.toastSaveError);
      return;
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
      now.getHours()
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${currentTexts.saveFilenamePrefix}-${stamp}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast(currentTexts.toastSaveSuccess);
  }, [showToast]);

  const handleToggleControls = useCallback(() => {
    setControlsVisible((prev) => !prev);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    setShowHint(false);
    const currentTexts = TRANSLATIONS[languageRef.current];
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
        showToast(currentTexts.toastFullscreenUnsupported);
      }
    } catch {
      showToast(currentTexts.toastFullscreenUnavailable);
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
      } else if (key === 'g') {
        e.preventDefault();
        handleToggleGuide();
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
    handleToggleGuide,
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
        onGlowingTriangleActivate={handleGlowingTriangleActivate}
      />
      <GalleryControls
        language={language}
        t={t}
        autopilot={autopilot}
        soundEnabled={soundEnabled}
        guideStatus={guideStatus}
        isFullscreen={isFullscreen}
        controlsVisible={controlsVisible}
        showHint={showHint}
        isDarkBackground={isDarkBackground}
        toastMessage={toastMessage}
        onSelectLanguage={handleSelectLanguage}
        onToggleAutopilot={handleToggleAutopilot}
        onToggleSound={handleToggleSound}
        onToggleGuide={handleToggleGuide}
        onToggleFullscreen={handleToggleFullscreen}
        onRemix={handleRemix}
        onSaveImage={handleSaveImage}
        onToggleControls={handleToggleControls}
      />
    </main>
  );
}

import {
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface GalleryControlsProps {
  autopilot: boolean;
  soundEnabled: boolean;
  isFullscreen: boolean;
  controlsVisible: boolean;
  showHint: boolean;
  isDarkBackground: boolean;
  toastMessage: string | null;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onToggleAutopilot: () => void;
  onToggleSound: () => void;
  onToggleFullscreen: () => void;
  onRemix: () => void;
  onSaveImage: () => void;
  onToggleControls: () => void;
}

export function GalleryControls({
  autopilot,
  soundEnabled,
  isFullscreen,
  controlsVisible,
  showHint,
  isDarkBackground,
  toastMessage,
  onZoomIn,
  onZoomOut,
  onToggleAutopilot,
  onToggleSound,
  onToggleFullscreen,
  onRemix,
  onSaveImage,
  onToggleControls,
}: GalleryControlsProps) {
  return (
    <>
      {/* Discreet Archival Gallery Title (top-left) */}
      <header
        className={`pointer-events-none fixed top-5 left-6 z-20 gallery-transition ${
          controlsVisible
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 -translate-y-2'
        }`}
      >
        <h1
          className={`font-[family-name:var(--font-helvetica)] text-2xl sm:text-3xl font-black tracking-[-0.055em] leading-none whitespace-nowrap transition-colors duration-500 ${
            isDarkBackground
              ? 'text-[#F6F3EC]/95 drop-shadow-[0_1px_12px_rgba(12,10,14,0.75)]'
              : 'text-[#1C1917]/92 drop-shadow-[0_1px_12px_rgba(246,243,236,0.95)]'
          }`}
        >
          Triangulos
        </h1>
      </header>

      {/* Brief Save Confirmation Toast */}
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none fixed bottom-24 left-1/2 z-30 -translate-x-1/2 gallery-transition ${
          toastMessage
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-2'
        }`}
      >
        {toastMessage && (
          <div className="gallery-surface rounded-lg px-4 py-2 text-xs font-medium text-[#FBF9F5] whitespace-nowrap">
            {toastMessage}
          </div>
        )}
      </div>

      {/* Subtle First-Visit Interaction Hint (fades away automatically on first gesture) */}
      <div
        className={`pointer-events-none fixed bottom-[5.25rem] left-1/2 z-20 w-full max-w-[92vw] -translate-x-1/2 px-3 text-center gallery-transition ${
          showHint && controlsVisible && !toastMessage
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-1'
        }`}
      >
        <p className="inline-block rounded-md border border-white/10 bg-[#181614]/84 px-3 py-1 text-xs font-normal tracking-wide text-[#F6F3EC]/88 backdrop-blur-sm text-balance">
          Zoomen, Ziehen &amp; Drehen · Darüberfahren bewegt das Netz
        </p>
      </div>

      {/* Floating Dark Archival Gallery Control Bar (bottom-center) */}
      <nav
        aria-label="Steuerung des Kunstwerks"
        className={`fixed bottom-5 left-1/2 z-20 max-w-[calc(100vw-20px)] -translate-x-1/2 gallery-transition ${
          controlsVisible
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        <div className="gallery-surface flex max-w-full items-center gap-0.5 sm:gap-1 overflow-x-auto rounded-xl p-1 sm:p-1.5">
          {/* Zoom Out */}
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Herauszoomen"
            title="Herauszoomen (−)"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
          >
            <Minus className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {/* Zoom In */}
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Hineinzoomen"
            title="Hineinzoomen (+)"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
          </button>

          <div className="mx-0.5 h-5 w-px shrink-0 bg-white/15" aria-hidden="true" />

          {/* Smooth Autopilot Zoom Toggle */}
          <button
            type="button"
            onClick={onToggleAutopilot}
            aria-pressed={autopilot}
            title="Autopilot umschalten (Leertaste)"
            className={`flex h-10 shrink-0 items-center gap-1.5 sm:gap-2 rounded-lg px-3 sm:px-3.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer ${
              autopilot
                ? 'bg-[#FBF9F5] text-[#181614] hover:bg-white'
                : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]'
            }`}
          >
            {autopilot ? (
              <Pause className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            ) : (
              <Play className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            )}
            <span>{autopilot ? 'Pause' : 'Autopilot'}</span>
          </button>

          {/* Sound Toggle (starts explicitly on user click) */}
          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? 'Ton ausschalten' : 'Ton einschalten'}
            title={soundEnabled ? 'Ton ausschalten (M)' : 'Ton einschalten (M)'}
            className={`flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:px-3.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer ${
              soundEnabled
                ? 'bg-[#FBF9F5] text-[#181614] hover:bg-white'
                : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            ) : (
              <VolumeX className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            )}
            <span className="hidden sm:inline">Ton</span>
          </button>

          {/* Remix / Fresh Composition */}
          <button
            type="button"
            onClick={onRemix}
            aria-label="Neue Komposition"
            title="Neue Komposition (R)"
            className="flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-2 rounded-lg sm:px-3 text-xs font-medium text-[#FBF9F5] whitespace-nowrap hover:bg-white/[0.11] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="hidden sm:inline">Neu</span>
          </button>

          {/* Save Current Frame as PNG */}
          <button
            type="button"
            onClick={onSaveImage}
            aria-label="Aktuellen Ausschnitt als Bild speichern"
            title="Als PNG speichern (S)"
            className="flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-2 rounded-lg sm:px-3 text-xs font-medium text-[#FBF9F5] whitespace-nowrap hover:bg-white/[0.11] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="hidden sm:inline">Speichern</span>
          </button>

          <div className="mx-0.5 h-5 w-px shrink-0 bg-white/15" aria-hidden="true" />

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbild aktivieren'}
            title={isFullscreen ? 'Vollbild beenden (F)' : 'Vollbild (F)'}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer ${
              isFullscreen
                ? 'bg-[#FBF9F5] text-[#181614] hover:bg-white'
                : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" strokeWidth={2} />
            ) : (
              <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>

          {/* Hide Controls */}
          <button
            type="button"
            onClick={onToggleControls}
            aria-label="Steuerung ausblenden"
            title="Steuerung ausblenden (H)"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/[0.11] hover:text-[#FBF9F5] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
          >
            <EyeOff className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </nav>

      {/* Discreet Restore Button when UI is hidden */}
      <button
        type="button"
        onClick={onToggleControls}
        aria-label="Steuerung einblenden"
        title="Steuerung einblenden (H)"
        className={`gallery-surface fixed right-5 bottom-5 z-20 flex h-11 w-11 items-center justify-center rounded-xl text-white/75 hover:text-[#FBF9F5] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] gallery-transition cursor-pointer ${
          controlsVisible
            ? 'opacity-0 scale-95 pointer-events-none'
            : 'opacity-80 hover:opacity-100 scale-100 pointer-events-auto'
        }`}
      >
        <Eye className="h-4 w-4" strokeWidth={1.75} />
      </button>
    </>
  );
}

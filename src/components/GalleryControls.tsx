import {
  Camera,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';

function SettingsOffIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <mask id="triangulos-settings-off-mask">
          <rect width="24" height="24" fill="white" />
          <line x1="2" y1="2" x2="22" y2="22" stroke="black" strokeWidth={4.2} />
        </mask>
      </defs>
      <g mask="url(#triangulos-settings-off-mask)">
        <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
        <circle cx="12" cy="12" r="3" />
      </g>
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  );
}

interface GalleryControlsProps {
  autopilot: boolean;
  soundEnabled: boolean;
  isFullscreen: boolean;
  controlsVisible: boolean;
  showHint: boolean;
  isDarkBackground: boolean;
  toastMessage: string | null;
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
        className={`pointer-events-none fixed inset-x-0 bottom-24 z-30 flex justify-center px-3 gallery-transition ${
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
        className={`pointer-events-none fixed inset-x-0 bottom-[5.25rem] z-20 flex justify-center px-3 text-center gallery-transition ${
          showHint && controlsVisible && !toastMessage
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-1'
        }`}
      >
        <p className="inline-block max-w-[92vw] rounded-md border border-white/10 bg-[#181614]/84 px-3 py-1 text-xs font-normal tracking-wide text-[#F6F3EC]/88 backdrop-blur-sm text-balance">
          Zoomen, Ziehen &amp; Drehen · Darüberfahren bewegt das Netz
        </p>
      </div>

      {/* Floating Dark Archival Gallery Control Bar (bottom-center) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center px-2.5">
        <nav
          aria-label="Steuerung des Kunstwerks"
          className={`max-w-full gallery-transition ${
            controlsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 translate-y-4 pointer-events-none'
          }`}
        >
          <div className="gallery-surface flex max-w-full items-center gap-0.5 sm:gap-1 overflow-x-auto rounded-xl p-1 sm:p-1.5">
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
              <span>Autopilot</span>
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
            <Wand2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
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
            <Camera className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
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

          {/* Hide Controls (crossed-out gear while controls are visible) */}
          <button
            type="button"
            onClick={onToggleControls}
            aria-label="Steuerung ausblenden"
            title="Steuerung ausblenden (H)"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/[0.11] hover:text-[#FBF9F5] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
          >
            <SettingsOffIcon className="h-4 w-4" />
          </button>
          </div>
        </nav>
      </div>

      {/* Discreet Restore Button when UI is hidden (normal gear) */}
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
        <Settings className="h-4 w-4" strokeWidth={1.75} />
      </button>
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Camera,
  Check,
  Globe,
  Headphones,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Settings,
  Wand2,
} from 'lucide-react';
import type { AudioGuideStatus } from '../art/audioGuidePlayer';
import {
  LANGUAGE_OPTIONS,
  type Language,
  type Translations,
} from '../i18n';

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

function AudioLinesOffIcon({ className }: { className?: string }) {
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
        <mask id="triangulos-audiolines-off-mask">
          <rect width="24" height="24" fill="white" />
          <line x1="2" y1="2" x2="22" y2="22" stroke="black" strokeWidth={4.2} />
        </mask>
      </defs>
      <g mask="url(#triangulos-audiolines-off-mask)">
        <path d="M2 10v3" />
        <path d="M6 6v11" />
        <path d="M10 3v18" />
        <path d="M14 8v7" />
        <path d="M18 5v13" />
        <path d="M22 10v3" />
      </g>
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  );
}

interface GalleryControlsProps {
  language: Language;
  t: Translations;
  autopilot: boolean;
  soundEnabled: boolean;
  guideStatus: AudioGuideStatus;
  isFullscreen: boolean;
  controlsVisible: boolean;
  showHint: boolean;
  isDarkBackground: boolean;
  toastMessage: string | null;
  onSelectLanguage: (language: Language) => void;
  onToggleAutopilot: () => void;
  onToggleSound: () => void;
  onToggleGuide: () => void;
  onToggleFullscreen: () => void;
  onRemix: () => void;
  onSaveImage: () => void;
  onToggleControls: () => void;
}

export function GalleryControls({
  language,
  t,
  autopilot,
  soundEnabled,
  guideStatus,
  isFullscreen,
  controlsVisible,
  showHint,
  isDarkBackground,
  toastMessage,
  onSelectLanguage,
  onToggleAutopilot,
  onToggleSound,
  onToggleGuide,
  onToggleFullscreen,
  onRemix,
  onSaveImage,
  onToggleControls,
}: GalleryControlsProps) {
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langButtonRef = useRef<HTMLButtonElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  const currentLangOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === language) ?? LANGUAGE_OPTIONS[0];

  useEffect(() => {
    if (!controlsVisible && langMenuOpen) {
      setLangMenuOpen(false);
    }
  }, [controlsVisible, langMenuOpen]);

  useEffect(() => {
    if (!langMenuOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !langButtonRef.current?.contains(target) &&
        !langMenuRef.current?.contains(target)
      ) {
        setLangMenuOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLangMenuOpen(false);
      }
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [langMenuOpen]);

  const handleToggleLangMenu = () => {
    setLangMenuOpen((prev) => !prev);
  };

  const guideAriaLabel =
    guideStatus === 'loading'
      ? t.guideLoadingAria
      : guideStatus === 'playing'
        ? t.guidePauseAria
        : guideStatus === 'paused'
          ? t.guideResumeAria
          : t.guideStartAria;

  const guideTitle =
    guideStatus === 'loading'
      ? t.guideLoadingTitle
      : guideStatus === 'playing'
        ? t.guidePauseTitle
        : guideStatus === 'paused'
          ? t.guideResumeTitle
          : t.guideStartTitle;

  const guideButtonStyle =
    guideStatus === 'playing'
      ? 'bg-[#FBF9F5] text-[#181614] hover:bg-white'
      : guideStatus === 'paused' || guideStatus === 'loading'
        ? 'bg-white/[0.16] text-[#FBF9F5] hover:bg-white/[0.24]'
        : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]';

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

      {/* Brief Confirmation / Notice Toast */}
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
          showHint && controlsVisible && !toastMessage && !langMenuOpen
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-1'
        }`}
      >
        <p className="inline-block max-w-[92vw] rounded-md border border-white/10 bg-[#181614]/84 px-3 py-1 text-xs font-normal tracking-wide text-[#F6F3EC]/88 backdrop-blur-sm text-balance">
          {t.interactionHint}
        </p>
      </div>

      {/* Floating Dark Archival Gallery Control Bar (bottom-center) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center px-2.5">
        <nav
          aria-label={t.controlsNavLabel}
          className={`relative max-w-full gallery-transition ${
            controlsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 translate-y-4 pointer-events-none'
          }`}
        >
          {/* Upward Language Popover (outside overflow-x-auto so it never clips) */}
          {langMenuOpen && (
            <div
              ref={langMenuRef}
              role="menu"
              aria-label={t.languageMenuLabel}
              className="gallery-surface absolute right-1 bottom-full z-30 mb-2 min-w-[140px] rounded-xl p-1 sm:right-[5.875rem]"
            >
              {LANGUAGE_OPTIONS.map((opt) => {
                const selected = opt.code === language;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onSelectLanguage(opt.code);
                      setLangMenuOpen(false);
                    }}
                    className={`flex h-9 w-full items-center justify-between gap-3 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] ${
                      selected
                        ? 'bg-[#FBF9F5] text-[#181614]'
                        : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]'
                    }`}
                  >
                    <span>{opt.nativeName}</span>
                    {selected ? (
                      <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
                    ) : (
                      <span className="text-[10px] tracking-wider text-white/45">
                        {opt.shortLabel}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="gallery-surface flex max-w-full items-center gap-0.5 sm:gap-1 overflow-x-auto rounded-xl p-1 sm:p-1.5">
            {/* Smooth Autopilot Zoom Toggle */}
            <button
              type="button"
              onClick={onToggleAutopilot}
              aria-pressed={autopilot}
              title={t.autopilotTitle}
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
              <span>{t.autopilot}</span>
            </button>

            {/* Sound ("Klang") Toggle with Soundwave Icon */}
            <button
              type="button"
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? t.soundDisableAria : t.soundEnableAria}
              title={soundEnabled ? t.soundDisableTitle : t.soundEnableTitle}
              className={`flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:px-3.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer ${
                soundEnabled
                  ? 'bg-[#FBF9F5] text-[#181614] hover:bg-white'
                  : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]'
              }`}
            >
              {soundEnabled ? (
                <AudioLines className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <AudioLinesOffIcon className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">{t.sound}</span>
            </button>

            {/* On-Demand Spoken Audio Guide Toggle */}
            <button
              type="button"
              onClick={onToggleGuide}
              aria-pressed={guideStatus === 'playing'}
              aria-busy={guideStatus === 'loading'}
              aria-label={guideAriaLabel}
              title={guideTitle}
              className={`flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-1.5 sm:gap-2 rounded-lg sm:px-3.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer ${guideButtonStyle}`}
            >
              {guideStatus === 'loading' ? (
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                  strokeWidth={2}
                />
              ) : guideStatus === 'playing' ? (
                <Pause className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <Headphones
                  className="h-3.5 w-3.5 shrink-0"
                  strokeWidth={guideStatus === 'paused' ? 2 : 1.75}
                />
              )}
              <span className="hidden sm:inline">{t.guide}</span>
            </button>

            {/* Remix / Fresh Composition */}
            <button
              type="button"
              onClick={onRemix}
              aria-label={t.remixAria}
              title={t.remixTitle}
              className="flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-2 rounded-lg sm:px-3 text-xs font-medium text-[#FBF9F5] whitespace-nowrap hover:bg-white/[0.11] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="hidden sm:inline">{t.remix}</span>
            </button>

            {/* Save Current Frame as PNG */}
            <button
              type="button"
              onClick={onSaveImage}
              aria-label={t.saveAria}
              title={t.saveTitle}
              className="flex h-10 w-10 sm:w-auto shrink-0 items-center justify-center gap-2 rounded-lg sm:px-3 text-xs font-medium text-[#FBF9F5] whitespace-nowrap hover:bg-white/[0.11] active:bg-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="hidden sm:inline">{t.save}</span>
            </button>

            <div className="mx-0.5 h-5 w-px shrink-0 bg-white/15" aria-hidden="true" />

            {/* Language Selector */}
            <button
              ref={langButtonRef}
              type="button"
              onClick={handleToggleLangMenu}
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              aria-label={t.languageAria}
              title={t.languageTitle}
              className={`flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#FBF9F5] transition-colors cursor-pointer ${
                langMenuOpen
                  ? 'bg-[#FBF9F5] text-[#181614] hover:bg-white'
                  : 'text-[#FBF9F5] hover:bg-white/[0.11] active:bg-white/[0.18]'
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="text-[11px] font-semibold tracking-wide">
                {currentLangOption.shortLabel}
              </span>
            </button>

            {/* Fullscreen Toggle */}
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? t.fullscreenExitAria : t.fullscreenEnterAria}
              title={isFullscreen ? t.fullscreenExitTitle : t.fullscreenEnterTitle}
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
              aria-label={t.hideControlsAria}
              title={t.hideControlsTitle}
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
        aria-label={t.showControlsAria}
        title={t.showControlsTitle}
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

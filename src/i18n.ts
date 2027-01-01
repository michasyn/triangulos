export type Language = 'de' | 'es' | 'en';

export interface LanguageOption {
  code: Language;
  shortLabel: string;
  nativeName: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: 'de', shortLabel: 'DE', nativeName: 'Deutsch' },
  { code: 'es', shortLabel: 'ES', nativeName: 'Español' },
  { code: 'en', shortLabel: 'EN', nativeName: 'English' },
] as const;

const STORAGE_KEY = 'triangulos-language';

export interface Translations {
  pageTitle: string;
  interactionHint: string;
  controlsNavLabel: string;
  autopilot: string;
  autopilotTitle: string;
  sound: string;
  soundEnableAria: string;
  soundDisableAria: string;
  soundEnableTitle: string;
  soundDisableTitle: string;
  guide: string;
  guideStartAria: string;
  guidePauseAria: string;
  guideResumeAria: string;
  guideLoadingAria: string;
  guideStartTitle: string;
  guidePauseTitle: string;
  guideResumeTitle: string;
  guideLoadingTitle: string;
  guideComingSoon: string;
  guideLoadError: string;
  remix: string;
  remixAria: string;
  remixTitle: string;
  save: string;
  saveAria: string;
  saveTitle: string;
  saveFilenamePrefix: string;
  languageAria: string;
  languageTitle: string;
  languageMenuLabel: string;
  fullscreenEnterAria: string;
  fullscreenExitAria: string;
  fullscreenEnterTitle: string;
  fullscreenExitTitle: string;
  hideControlsAria: string;
  hideControlsTitle: string;
  showControlsAria: string;
  showControlsTitle: string;
  toastRemix: string;
  toastSaveSuccess: string;
  toastSaveError: string;
  toastFullscreenUnsupported: string;
  toastFullscreenUnavailable: string;
}

export const TRANSLATIONS: Record<Language, Translations> = {
  de: {
    pageTitle: 'Triangulos — Endloses Dreiecks-Kunstwerk',
    interactionHint: 'Zoomen, Ziehen & Drehen · Darüberfahren bewegt das Netz',
    controlsNavLabel: 'Steuerung des Kunstwerks',
    autopilot: 'Autopilot',
    autopilotTitle: 'Autopilot umschalten (Leertaste)',
    sound: 'Klang',
    soundEnableAria: 'Klang einschalten',
    soundDisableAria: 'Klang ausschalten',
    soundEnableTitle: 'Klang einschalten (M)',
    soundDisableTitle: 'Klang ausschalten (M)',
    guide: 'Guide',
    guideStartAria: 'Audioguide starten',
    guidePauseAria: 'Audioguide pausieren',
    guideResumeAria: 'Audioguide fortsetzen',
    guideLoadingAria: 'Audioguide wird geladen',
    guideStartTitle: 'Audioguide starten (G)',
    guidePauseTitle: 'Audioguide pausieren (G)',
    guideResumeTitle: 'Audioguide fortsetzen (G)',
    guideLoadingTitle: 'Audioguide wird geladen …',
    guideComingSoon: 'Audioguide für diese Sprache folgt bald',
    guideLoadError: 'Audioguide konnte nicht geladen werden',
    remix: 'Neu',
    remixAria: 'Neue Komposition',
    remixTitle: 'Neue Komposition (R)',
    save: 'Speichern',
    saveAria: 'Aktuellen Ausschnitt als Bild speichern',
    saveTitle: 'Als PNG speichern (S)',
    saveFilenamePrefix: 'triangulos-ausschnitt',
    languageAria: 'Sprache auswählen',
    languageTitle: 'Sprache wechseln',
    languageMenuLabel: 'Sprachauswahl',
    fullscreenEnterAria: 'Vollbild aktivieren',
    fullscreenExitAria: 'Vollbild beenden',
    fullscreenEnterTitle: 'Vollbild (F)',
    fullscreenExitTitle: 'Vollbild beenden (F)',
    hideControlsAria: 'Steuerung ausblenden',
    hideControlsTitle: 'Steuerung ausblenden (H)',
    showControlsAria: 'Steuerung einblenden',
    showControlsTitle: 'Steuerung einblenden (H)',
    toastRemix: 'Neue Komposition erstellt',
    toastSaveSuccess: 'Ausschnitt als PNG gespeichert',
    toastSaveError: 'Bild konnte nicht gespeichert werden',
    toastFullscreenUnsupported: 'Vollbild wird in diesem Browser nicht unterstützt',
    toastFullscreenUnavailable: 'Vollbild in dieser Ansicht nicht verfügbar',
  },
  es: {
    pageTitle: 'Triangulos — Obra fractal infinita de triángulos',
    interactionHint: 'Zoom, arrastrar y girar · Pasar por encima mueve la red',
    controlsNavLabel: 'Controles de la obra',
    autopilot: 'Autopiloto',
    autopilotTitle: 'Alternar autopiloto (Espacio)',
    sound: 'Sonido',
    soundEnableAria: 'Activar sonido',
    soundDisableAria: 'Desactivar sonido',
    soundEnableTitle: 'Activar sonido (M)',
    soundDisableTitle: 'Desactivar sonido (M)',
    guide: 'Guía',
    guideStartAria: 'Iniciar audioguía',
    guidePauseAria: 'Pausar audioguía',
    guideResumeAria: 'Reanudar audioguía',
    guideLoadingAria: 'Cargando audioguía',
    guideStartTitle: 'Iniciar audioguía (G)',
    guidePauseTitle: 'Pausar audioguía (G)',
    guideResumeTitle: 'Reanudar audioguía (G)',
    guideLoadingTitle: 'Cargando audioguía…',
    guideComingSoon: 'La audioguía en este idioma estará disponible pronto',
    guideLoadError: 'No se pudo cargar la audioguía',
    remix: 'Nuevo',
    remixAria: 'Nueva composición',
    remixTitle: 'Nueva composición (R)',
    save: 'Guardar',
    saveAria: 'Guardar vista actual como imagen',
    saveTitle: 'Guardar como PNG (S)',
    saveFilenamePrefix: 'triangulos-captura',
    languageAria: 'Seleccionar idioma',
    languageTitle: 'Cambiar idioma',
    languageMenuLabel: 'Idiomas',
    fullscreenEnterAria: 'Activar pantalla completa',
    fullscreenExitAria: 'Salir de pantalla completa',
    fullscreenEnterTitle: 'Pantalla completa (F)',
    fullscreenExitTitle: 'Salir de pantalla completa (F)',
    hideControlsAria: 'Ocultar controles',
    hideControlsTitle: 'Ocultar controles (H)',
    showControlsAria: 'Mostrar controles',
    showControlsTitle: 'Mostrar controles (H)',
    toastRemix: 'Nueva composición creada',
    toastSaveSuccess: 'Vista guardada como PNG',
    toastSaveError: 'No se pudo guardar la imagen',
    toastFullscreenUnsupported: 'Este navegador no admite pantalla completa',
    toastFullscreenUnavailable: 'Pantalla completa no disponible en esta vista',
  },
  en: {
    pageTitle: 'Triangulos — Endless Triangle Artwork',
    interactionHint: 'Zoom, drag & rotate · Hover moves the mesh',
    controlsNavLabel: 'Artwork controls',
    autopilot: 'Autopilot',
    autopilotTitle: 'Toggle autopilot (Space)',
    sound: 'Sound',
    soundEnableAria: 'Turn sound on',
    soundDisableAria: 'Turn sound off',
    soundEnableTitle: 'Turn sound on (M)',
    soundDisableTitle: 'Turn sound off (M)',
    guide: 'Guide',
    guideStartAria: 'Start audio guide',
    guidePauseAria: 'Pause audio guide',
    guideResumeAria: 'Resume audio guide',
    guideLoadingAria: 'Loading audio guide',
    guideStartTitle: 'Start audio guide (G)',
    guidePauseTitle: 'Pause audio guide (G)',
    guideResumeTitle: 'Resume audio guide (G)',
    guideLoadingTitle: 'Loading audio guide…',
    guideComingSoon: 'English audio guide coming soon',
    guideLoadError: 'Could not load audio guide',
    remix: 'New',
    remixAria: 'New composition',
    remixTitle: 'New composition (R)',
    save: 'Save',
    saveAria: 'Save current view as image',
    saveTitle: 'Save as PNG (S)',
    saveFilenamePrefix: 'triangulos-frame',
    languageAria: 'Select language',
    languageTitle: 'Change language',
    languageMenuLabel: 'Languages',
    fullscreenEnterAria: 'Enter fullscreen',
    fullscreenExitAria: 'Exit fullscreen',
    fullscreenEnterTitle: 'Fullscreen (F)',
    fullscreenExitTitle: 'Exit fullscreen (F)',
    hideControlsAria: 'Hide controls',
    hideControlsTitle: 'Hide controls (H)',
    showControlsAria: 'Show controls',
    showControlsTitle: 'Show controls (H)',
    toastRemix: 'New composition created',
    toastSaveSuccess: 'Frame saved as PNG',
    toastSaveError: 'Could not save image',
    toastFullscreenUnsupported: 'Fullscreen is not supported in this browser',
    toastFullscreenUnavailable: 'Fullscreen is not available in this view',
  },
};

function isSupportedLanguage(value: string | null | undefined): value is Language {
  return value === 'de' || value === 'es' || value === 'en';
}

function matchLocaleToLanguage(locale: string): Language | null {
  const base = locale.trim().toLowerCase().split(/[-_]/)[0];
  if (isSupportedLanguage(base)) {
    return base;
  }
  return null;
}

export function detectInitialLanguage(): Language {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isSupportedLanguage(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors (e.g. private mode / sandboxed iframe)
  }

  if (typeof navigator !== 'undefined') {
    const candidates =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : [];

    for (const locale of candidates) {
      const matched = matchLocaleToLanguage(locale);
      if (matched) {
        return matched;
      }
    }
  }

  return 'en';
}

export function persistLanguage(language: Language): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Ignore storage access errors
  }
}

export const LEGACY_HOME_THEME_STORAGE_KEY = 'interview-practice-home-theme';

export type HomeTheme = 'linen' | 'dusk' | 'night';

export const isHomeTheme = (value: string | null): value is HomeTheme =>
  value === 'linen' || value === 'dusk' || value === 'night';

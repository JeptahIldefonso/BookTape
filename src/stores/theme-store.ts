import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'books-on-port-theme';
export const THEME_CANONICAL_KEY = 'theme';

const THEME_META_COLOR: Record<ThemeMode, string> = {
  dark: '#0E0E0D',
  light: '#F4F2EC',
};

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'dark' || value === 'light';
}

export function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const raw =
      window.localStorage.getItem(THEME_CANONICAL_KEY) ??
      window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', THEME_META_COLOR[theme]);
  }

  try {
    const win = window as Window & {
      BookTapeNative?: { setLightTheme?: (isLight: boolean) => void };
    };
    win.BookTapeNative?.setLightTheme?.(theme === 'light');
  } catch {
    // Ignore when running outside native Android shell
  }
}

function persistTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_CANONICAL_KEY, theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota/private-mode errors
  }
}

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

const initialTheme = readStoredTheme();
applyThemeToDom(initialTheme);

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyThemeToDom(theme);
    persistTheme(theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },
}));

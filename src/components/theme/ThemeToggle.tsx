import { Moon, Sun } from 'lucide-react';
import { useThemeStore } from '../../stores/theme-store';

interface ThemeToggleProps {
  compact?: boolean;
  circular?: boolean;
}

export function ThemeToggle({ compact = false, circular = false }: ThemeToggleProps) {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  if (circular) {
    const nextLabel = theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={nextLabel}
        title={nextLabel}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line-interactive bg-surface text-text-primary transition-colors duration-150 hover:bg-surface-hover"
      >
        {theme === 'light' ? (
          <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Sun className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Color theme"
      className="inline-flex h-11 items-center rounded-full border border-line-interactive bg-surface p-0.5 md:h-9"
    >
      <button
        type="button"
        onClick={() => setTheme('light')}
        aria-label="Switch to light mode"
        aria-pressed={theme === 'light'}
        className={`flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150 md:h-7 ${
          theme === 'light'
            ? 'bg-contrast text-on-contrast'
            : 'text-text-secondary hover:bg-tint hover:text-text-primary'
        }`}
      >
        <Sun className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {!compact && <span className="hidden sm:inline">Light</span>}
      </button>

      <button
        type="button"
        onClick={() => setTheme('dark')}
        aria-label="Switch to dark mode"
        aria-pressed={theme === 'dark'}
        className={`flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150 md:h-7 ${
          theme === 'dark'
            ? 'bg-contrast text-on-contrast'
            : 'text-text-secondary hover:bg-tint hover:text-text-primary'
        }`}
      >
        <Moon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {!compact && <span className="hidden sm:inline">Dark</span>}
      </button>
    </div>
  );
}

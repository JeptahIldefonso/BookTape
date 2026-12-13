import { Moon, Sun } from 'lucide-react';
import { useThemeStore } from '../../stores/theme-store';

interface ThemeToggleProps {
  compact?: boolean;
}

export function ThemeToggle({ compact = false }: ThemeToggleProps) {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <div
      role="group"
      aria-label="Color theme"
      className={`inline-flex items-center rounded-full border border-line bg-surface p-1 shadow-xs ${
        compact ? 'min-h-11' : 'min-h-11'
      }`}
    >
      <button
        type="button"
        onClick={() => setTheme('light')}
        aria-label="Switch to light mode"
        aria-pressed={theme === 'light'}
        className={`flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors ${
          theme === 'light'
            ? 'bg-contrast text-on-contrast shadow-xs'
            : 'text-text-secondary hover:bg-tint hover:text-text-primary'
        }`}
      >
        <Sun className="h-4 w-4 shrink-0" />
        {!compact && <span className="hidden sm:inline">Light</span>}
      </button>

      <button
        type="button"
        onClick={() => setTheme('dark')}
        aria-label="Switch to dark mode"
        aria-pressed={theme === 'dark'}
        className={`flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors ${
          theme === 'dark'
            ? 'bg-contrast text-on-contrast shadow-xs'
            : 'text-text-secondary hover:bg-tint hover:text-text-primary'
        }`}
      >
        <Moon className="h-4 w-4 shrink-0" />
        {!compact && <span className="hidden sm:inline">Dark</span>}
      </button>
    </div>
  );
}

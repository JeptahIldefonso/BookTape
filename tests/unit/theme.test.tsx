import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeToggle } from '../../src/components/theme/ThemeToggle';
import { THEME_STORAGE_KEY, useThemeStore } from '../../src/stores/theme-store';

describe('Theme store and ThemeToggle', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useThemeStore.getState().setTheme('dark');
  });

  it('toggles between dark and light mode, updates document attributes, and persists to localStorage', () => {
    render(<ThemeToggle />);

    const lightBtn = screen.getByRole('button', { name: 'Switch to light mode' });
    const darkBtn = screen.getByRole('button', { name: 'Switch to dark mode' });

    expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
    expect(lightBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(lightBtn);

    expect(useThemeStore.getState().theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(lightBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(darkBtn);

    expect(useThemeStore.getState().theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});

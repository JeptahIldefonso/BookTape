import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { usePwaStore } from '../../src/stores/pwa-store';

describe('Books on Port AppShell & PWA Update Toast', () => {
  afterEach(() => {
    cleanup();
    usePwaStore.setState({
      needRefresh: false,
      offlineReady: false,
      applyUpdate: null,
    });
  });

  it('renders Spotify-familiar navigation tabs and switches sections cleanly', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Books on Port' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Import/i }).length).toBeGreaterThan(0);

    const searchBtns = screen.getAllByRole('button', { name: /^Search$/i });
    const firstSearch = searchBtns[0];
    expect(firstSearch).toBeDefined();
    if (firstSearch) fireEvent.click(firstSearch);
    expect(screen.getByRole('heading', { name: /Search/i })).toBeInTheDocument();

    const libraryBtns = screen.getAllByRole('button', { name: /^Library$/i });
    const firstLibrary = libraryBtns[0];
    expect(firstLibrary).toBeDefined();
    if (firstLibrary) fireEvent.click(firstLibrary);
    expect(screen.getByRole('heading', { name: /Your Library/i })).toBeInTheDocument();
  });

  it('shows non-disruptive PWA update toast and triggers update only when confirmed', () => {
    const applyUpdate = vi.fn().mockResolvedValue(undefined);
    usePwaStore.setState({
      needRefresh: true,
      offlineReady: false,
      applyUpdate,
    });

    render(<App />);

    expect(screen.getByRole('status')).toHaveTextContent(/Update available/i);
    fireEvent.click(screen.getByRole('button', { name: /Reload/i }));
    expect(applyUpdate).toHaveBeenCalledTimes(1);
  });
});

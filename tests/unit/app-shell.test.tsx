import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { usePwaStore } from '../../src/stores/pwa-store';

describe('BookTape AppShell & PWA Update Toast', () => {
  afterEach(() => {
    cleanup();
    usePwaStore.setState({
      needRefresh: false,
      offlineReady: false,
      swCached: false,
      isInstalled: false,
      installPrompt: null,
      applyUpdate: null,
    });
  });

  it('renders global All/Audiobooks/Video Knowledge bar without Music, Podcasts, or top title and switches tabs cleanly', () => {
    render(<App />);

    // Global top filter bar has All, Audiobooks, Video Knowledge and NO Music / NO Podcasts / NO top "BookTape" heading
    expect(screen.getByRole('tab', { name: 'All' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Music' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Podcasts' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Audiobooks' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Video Knowledge' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'BookTape' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Playlists$/i })).not.toBeInTheDocument();

    // Theme toggle lives as a minimal circular button in the desktop top header (not in the mobile filter bar)
    const desktopHeader = screen.getByLabelText('Desktop top header');
    expect(desktopHeader.querySelector('button[aria-label="Switch to light mode"]')).toBeTruthy();

    expect(screen.getAllByRole('button', { name: /Import/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Discover/i }).length).toBeGreaterThan(0);

    const searchBtns = screen.getAllByRole('button', { name: /^Search$/i });
    const firstSearch = searchBtns[0];
    expect(firstSearch).toBeDefined();
    if (firstSearch) fireEvent.click(firstSearch);
    expect(screen.getByRole('heading', { name: /Search/i })).toBeInTheDocument();

    // Library tab/route has been completely removed
    expect(screen.queryByRole('button', { name: /^Library$/i })).not.toBeInTheDocument();
  });

  it('keeps sidebar desktop-only without mobile drawer triggers, and opens Settings with ThemeToggle', () => {
    render(<App />);

    const primarySidebar = screen.getByLabelText('Primary sidebar');
    expect(primarySidebar.querySelector('input')).toBeNull();
    expect(primarySidebar.textContent).not.toMatch(/Create new profile|administrator/i);
    expect(primarySidebar.textContent).not.toMatch(/All Media|Video Podcasts/i);

    // No mobile sidebar trigger or manual collapse toggle button in hover rail
    expect(screen.queryByRole('button', { name: /Open sidepanel/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Collapse sidebar/i })).not.toBeInTheDocument();

    // Desktop global top header search exists outside sidebar
    expect(screen.getByLabelText('Global desktop search')).toBeInTheDocument();

    // Desktop sidebar includes Discover tab and switches to Discover view cleanly
    const discoverNav = primarySidebar.querySelector('button[aria-label="Discover"]');
    expect(discoverNav).toBeTruthy();
    if (discoverNav) fireEvent.click(discoverNav);
    expect(screen.getByLabelText('Search Discover catalog')).toBeInTheDocument();

    const settingsBtns = screen.getAllByRole('button', { name: /^Settings$/i });
    const firstSettings = settingsBtns[0];
    expect(firstSettings).toBeDefined();
    if (firstSettings) fireEvent.click(firstSettings);

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Switch to light mode' }).length).toBeGreaterThan(0);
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

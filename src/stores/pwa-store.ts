import { create } from 'zustand';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  needRefresh: boolean;
  offlineReady: boolean;
  swCached: boolean;
  isInstalled: boolean;
  installPrompt: BeforeInstallPromptEvent | null;
  applyUpdate: (() => Promise<void>) | null;
  setNeedRefresh: (needRefresh: boolean, applyUpdate: () => Promise<void>) => void;
  setOfflineReady: (offlineReady: boolean) => void;
  setSwCached: (swCached: boolean) => void;
  setInstallPrompt: (event: BeforeInstallPromptEvent | null) => void;
  setIsInstalled: (isInstalled: boolean) => void;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  dismiss: () => void;
}

export const usePwaStore = create<PwaState>((set, get) => ({
  needRefresh: false,
  offlineReady: false,
  swCached: false,
  isInstalled: false,
  installPrompt: null,
  applyUpdate: null,
  setNeedRefresh: (needRefresh, applyUpdate) => set({ needRefresh, applyUpdate }),
  setOfflineReady: (offlineReady) => set({ offlineReady, swCached: offlineReady || get().swCached }),
  setSwCached: (swCached) => set({ swCached }),
  setInstallPrompt: (installPrompt) => set({ installPrompt }),
  setIsInstalled: (isInstalled) =>
    set({ isInstalled, installPrompt: isInstalled ? null : get().installPrompt }),
  promptInstall: async () => {
    const promptEvent = get().installPrompt;
    if (!promptEvent) return 'unavailable';
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      set({ installPrompt: null, isInstalled: true });
    }
    return choice.outcome;
  },
  dismiss: () => set({ needRefresh: false, offlineReady: false }),
}));

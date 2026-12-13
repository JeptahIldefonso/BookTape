import { create } from 'zustand';

interface PwaState {
  needRefresh: boolean;
  offlineReady: boolean;
  applyUpdate: (() => Promise<void>) | null;
  setNeedRefresh: (needRefresh: boolean, applyUpdate: () => Promise<void>) => void;
  setOfflineReady: (offlineReady: boolean) => void;
  dismiss: () => void;
}

export const usePwaStore = create<PwaState>((set) => ({
  needRefresh: false,
  offlineReady: false,
  applyUpdate: null,
  setNeedRefresh: (needRefresh, applyUpdate) => set({ needRefresh, applyUpdate }),
  setOfflineReady: (offlineReady) => set({ offlineReady }),
  dismiss: () => set({ needRefresh: false, offlineReady: false }),
}));

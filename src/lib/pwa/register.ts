import { registerSW } from 'virtual:pwa-register';
import { usePwaStore } from '../../stores/pwa-store';

export function initPwaRegistration(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  const updateSW = registerSW({
    onNeedRefresh() {
      usePwaStore.getState().setNeedRefresh(true, async () => {
        await updateSW(true);
      });
    },
    onOfflineReady() {
      usePwaStore.getState().setOfflineReady(true);
    },
  });
}

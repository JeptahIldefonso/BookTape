import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import { usePwaStore, type BeforeInstallPromptEvent } from '../../stores/pwa-store';

export function initPwaRegistration(): void {
  if (typeof window === 'undefined') {
    return;
  }

  if (Capacitor.isNativePlatform()) {
    usePwaStore.getState().setIsInstalled(true);
    usePwaStore.getState().setSwCached(true);
    return;
  }

  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  if (standalone) {
    usePwaStore.getState().setIsInstalled(true);
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    usePwaStore.getState().setInstallPrompt(event as BeforeInstallPromptEvent);
  });

  window.addEventListener('appinstalled', () => {
    usePwaStore.getState().setIsInstalled(true);
  });

  if (!('serviceWorker' in navigator)) {
    return;
  }

  if (navigator.serviceWorker.controller) {
    usePwaStore.getState().setSwCached(true);
  }
  void navigator.serviceWorker.ready
    .then(() => {
      usePwaStore.getState().setSwCached(true);
    })
    .catch(() => {});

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

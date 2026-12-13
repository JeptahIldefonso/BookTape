import { Capacitor } from '@capacitor/core';

export interface StorageCapabilities {
  opfsAvailable: boolean;
  workerAvailable: boolean;
  offscreenCanvasAvailable: boolean;
  isEmbeddedWebView: boolean;
  isIosDevice: boolean;
  isIosSafariTab: boolean;
  isStandalonePwa: boolean;
  persistentGranted: boolean | null;
}

export interface StorageEstimateInfo {
  usageBytes: number | null;
  quotaBytes: number | null;
}

export interface CapabilityProbeInput {
  userAgent?: string;
  hasWorker?: boolean;
  hasOffscreenCanvas?: boolean;
  standalone?: boolean;
  isNativeApp?: boolean;
  getDirectory?: () => Promise<FileSystemDirectoryHandle>;
  persisted?: () => Promise<boolean>;
}

const EMBEDDED_WEBVIEW_RE = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|wv\)/i;
const IOS_DEVICE_RE = /iPhone|iPad|iPod/i;

function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(nav.standalone) || matchStandalone;
}

export async function detectStorageCapabilities(
  input: CapabilityProbeInput = {},
): Promise<StorageCapabilities> {
  const ua =
    input.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const workerAvailable = input.hasWorker ?? typeof Worker !== 'undefined';
  const offscreenCanvasAvailable =
    input.hasOffscreenCanvas ?? typeof OffscreenCanvas !== 'undefined';
  const isNativeApp = input.isNativeApp ?? Capacitor.isNativePlatform();
  const isStandalonePwa = isNativeApp || (input.standalone ?? isStandaloneDisplayMode());
  const isEmbeddedWebView = !isNativeApp && EMBEDDED_WEBVIEW_RE.test(ua);
  const isIosDevice = IOS_DEVICE_RE.test(ua);
  const isIosSafariTab = isIosDevice && !isStandalonePwa && !isEmbeddedWebView;

  let opfsAvailable = false;
  const getDirectory =
    input.getDirectory ??
    (typeof navigator !== 'undefined' && navigator.storage?.getDirectory
      ? () => navigator.storage.getDirectory()
      : null);

  if (getDirectory && workerAvailable) {
    try {
      await getDirectory();
      opfsAvailable = true;
    } catch {
      opfsAvailable = false;
    }
  }

  let persistentGranted: boolean | null = null;
  const checkPersisted =
    input.persisted ??
    (typeof navigator !== 'undefined' && navigator.storage?.persisted
      ? () => navigator.storage.persisted()
      : null);

  if (checkPersisted) {
    try {
      persistentGranted = await checkPersisted();
    } catch {
      persistentGranted = null;
    }
  }

  return {
    opfsAvailable,
    workerAvailable,
    offscreenCanvasAvailable,
    isEmbeddedWebView,
    isIosDevice,
    isIosSafariTab,
    isStandalonePwa,
    persistentGranted,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageEstimate(): Promise<StorageEstimateInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usageBytes: null, quotaBytes: null };
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      usageBytes: estimate.usage ?? null,
      quotaBytes: estimate.quota ?? null,
    };
  } catch {
    return { usageBytes: null, quotaBytes: null };
  }
}

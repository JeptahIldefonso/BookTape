import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StorageWarningBanner } from '../../src/components/storage/StorageWarningBanner';
import { detectStorageCapabilities } from '../../src/lib/storage/capabilities';

describe('storage capability detection & warnings', () => {
  afterEach(() => {
    cleanup();
  });

  it('flags missing OPFS (Safari Private Browsing) and embedded WebViews', async () => {
    const caps = await detectStorageCapabilities({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Instagram 350.0',
      hasWorker: true,
      hasOffscreenCanvas: true,
      standalone: false,
      getDirectory: () => Promise.reject(new DOMException('OPFS disabled', 'SecurityError')),
    });

    expect(caps.opfsAvailable).toBe(false);
    expect(caps.isEmbeddedWebView).toBe(true);
    expect(caps.isIosDevice).toBe(true);
  });

  it('detects iOS Safari tab (non-standalone) cleanly when OPFS succeeds', async () => {
    const caps = await detectStorageCapabilities({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
      hasWorker: true,
      hasOffscreenCanvas: true,
      standalone: false,
      getDirectory: () => Promise.resolve({} as FileSystemDirectoryHandle),
    });

    expect(caps.opfsAvailable).toBe(true);
    expect(caps.isIosSafariTab).toBe(true);
    expect(caps.isEmbeddedWebView).toBe(false);
  });

  it('renders clear fallback banner when OPFS is unavailable', () => {
    render(
      <StorageWarningBanner
        capabilities={{
          opfsAvailable: false,
          workerAvailable: true,
          offscreenCanvasAvailable: true,
          isEmbeddedWebView: true,
          isIosDevice: true,
          isIosSafariTab: false,
          isStandalonePwa: false,
          persistentGranted: null,
        }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/Private Browsing|in-app browser/i);
  });

  it('does not misclassify Capacitor native Android APK shell as an embedded WebView', async () => {
    const caps = await detectStorageCapabilities({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; POVA 4 Build/UP1A; wv) AppleWebKit/537.36 Version/4.0 Chrome/128.0 Mobile Safari/537.36',
      hasWorker: true,
      hasOffscreenCanvas: true,
      standalone: false,
      isNativeApp: true,
      getDirectory: () => Promise.resolve({} as FileSystemDirectoryHandle),
    });

    expect(caps.opfsAvailable).toBe(true);
    expect(caps.isEmbeddedWebView).toBe(false);
    expect(caps.isStandalonePwa).toBe(true);
  });
});

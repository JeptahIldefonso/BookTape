import { Capacitor } from '@capacitor/core';

export type RemoteFetchErrorCode =
  | 'INVALID_URL'
  | 'OFFLINE'
  | 'CORS_BLOCKED'
  | 'HTTP_ERROR'
  | 'ABORTED';

export class RemoteFetchError extends Error {
  readonly code: RemoteFetchErrorCode;
  readonly status?: number;

  constructor(code: RemoteFetchErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'RemoteFetchError';
    this.code = code;
    this.status = status;
  }
}

interface HttpBridgeResultPayload {
  requestId: string;
  ok: boolean;
  status: number;
  finalUrl?: string;
  contentType?: string;
  text: string;
  error?: string;
}

interface DownloadProgressPayload {
  downloadId: string;
  bytesLoaded: number;
  totalBytes: number;
}

interface DownloadDonePayload {
  downloadId: string;
  ok: boolean;
  filePath?: string;
  sizeBytes?: number;
  mimeType?: string;
  error?: string;
}

interface BookTapeHttpBridge {
  hasNativeHttpBridge?: () => boolean;
  nativeHttpGet?: (requestId: string, url: string) => void;
  nativeDownloadToCache?: (downloadId: string, url: string, fileName: string) => void;
  cancelNativeDownload?: (downloadId: string) => void;
  deleteNativeCacheFile?: (filePath: string) => void;
}

type NativeHttpWindow = Window & {
  BookTapeNative?: BookTapeHttpBridge;
  __onBookTapeHttpResult?: (json: string) => void;
  __onBookTapeDownloadProgress?: (json: string) => void;
  __onBookTapeDownloadDone?: (json: string) => void;
};

const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const SESSION_CACHE_PREFIX = 'booktape:discover:v1:';
const PROXY_ALLOWED_HOSTS = new Set([
  'librivox.org',
  'archive.org',
  'itunes.apple.com',
  'api.podcastindex.org',
  'youtube.com',
  'www.youtube.com',
  'www.googleapis.com',
]);

const memoryTextCache = new Map<string, { expiresAt: number; value: string }>();
const inFlightRequests = new Map<string, Promise<string>>();

const pendingHttp = new Map<
  string,
  { resolve: (res: HttpBridgeResultPayload) => void; reject: (err: Error) => void }
>();
const pendingDownloads = new Map<
  string,
  {
    onProgress?: (loaded: number, total: number) => void;
    resolve: (res: DownloadDonePayload) => void;
    reject: (err: Error) => void;
  }
>();

let nextBridgeSeq = 1;

function getNativeHttpWindow(): NativeHttpWindow | null {
  if (typeof window === 'undefined') return null;
  return window;
}

function ensureHttpCallbacksRegistered(win: NativeHttpWindow): void {
  if (!win.__onBookTapeHttpResult) {
    win.__onBookTapeHttpResult = (payloadJson: string) => {
      try {
        const parsed = JSON.parse(payloadJson) as HttpBridgeResultPayload;
        const entry = pendingHttp.get(parsed.requestId);
        if (!entry) return;
        pendingHttp.delete(parsed.requestId);
        entry.resolve(parsed);
      } catch {
        // Ignore malformed bridge response
      }
    };
  }

  if (!win.__onBookTapeDownloadProgress) {
    win.__onBookTapeDownloadProgress = (payloadJson: string) => {
      try {
        const parsed = JSON.parse(payloadJson) as DownloadProgressPayload;
        pendingDownloads.get(parsed.downloadId)?.onProgress?.(
          parsed.bytesLoaded,
          parsed.totalBytes,
        );
      } catch {
        // Ignore malformed progress packet
      }
    };
  }

  if (!win.__onBookTapeDownloadDone) {
    win.__onBookTapeDownloadDone = (payloadJson: string) => {
      try {
        const parsed = JSON.parse(payloadJson) as DownloadDonePayload;
        const entry = pendingDownloads.get(parsed.downloadId);
        if (!entry) return;
        pendingDownloads.delete(parsed.downloadId);
        entry.resolve(parsed);
      } catch {
        // Ignore malformed completion packet
      }
    };
  }
}

export function hasNativeHttpBridge(): boolean {
  const win = getNativeHttpWindow();
  if (!win?.BookTapeNative?.hasNativeHttpBridge) return false;
  try {
    return Boolean(win.BookTapeNative.hasNativeHttpBridge());
  } catch {
    return false;
  }
}

export function getDiscoverProxyBaseUrl(): string | null {
  const env = import.meta.env as Record<string, string | boolean | undefined>;
  const raw = env['VITE_DISCOVER_PROXY_URL'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed.startsWith('https://')) return null;
  return trimmed;
}

export function assertHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RemoteFetchError('INVALID_URL', 'Invalid remote URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new RemoteFetchError('INVALID_URL', 'Only HTTPS URLs are permitted.');
  }
  if (
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname.endsWith('.local')
  ) {
    throw new RemoteFetchError('INVALID_URL', 'Private network hosts are not allowed.');
  }
  return parsed.toString();
}

export function sanitizePlainText(input: string | null | undefined): string {
  if (!input) return '';
  const stripped = input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return stripped;
}

export function clearDiscoverCacheForTests(): void {
  memoryTextCache.clear();
  inFlightRequests.clear();
  pendingHttp.clear();
  pendingDownloads.clear();
  if (typeof sessionStorage !== 'undefined') {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key?.startsWith(SESSION_CACHE_PREFIX)) {
          sessionStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

function readCachedText(url: string): string | null {
  const now = Date.now();
  const mem = memoryTextCache.get(url);
  if (mem) {
    if (mem.expiresAt > now) return mem.value;
    memoryTextCache.delete(url);
  }

  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(SESSION_CACHE_PREFIX + url);
      if (raw) {
        const parsed = JSON.parse(raw) as { expiresAt: number; value: string };
        if (parsed.expiresAt > now && typeof parsed.value === 'string') {
          memoryTextCache.set(url, parsed);
          return parsed.value;
        }
        sessionStorage.removeItem(SESSION_CACHE_PREFIX + url);
      }
    } catch {
      // Ignore storage parse failure
    }
  }
  return null;
}

function writeCachedText(url: string, value: string, ttlMs: number): void {
  const entry = { expiresAt: Date.now() + ttlMs, value };
  memoryTextCache.set(url, entry);
  if (memoryTextCache.size > 80) {
    const oldestKey = memoryTextCache.keys().next().value;
    if (oldestKey) memoryTextCache.delete(oldestKey);
  }

  if (typeof sessionStorage !== 'undefined' && value.length <= 200_000) {
    try {
      sessionStorage.setItem(SESSION_CACHE_PREFIX + url, JSON.stringify(entry));
    } catch {
      // Ignore quota exceeded
    }
  }
}

function isProxySafeTarget(parsedUrl: URL): boolean {
  const host = parsedUrl.hostname.toLowerCase();
  if (PROXY_ALLOWED_HOSTS.has(host)) return true;
  for (const allowed of PROXY_ALLOWED_HOSTS) {
    if (host.endsWith(`.${allowed}`)) return true;
  }
  // Allow HTTPS podcast/enclosure hosts unless private/internal IP literal
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function resolveBrowserUrl(safeUrl: string): string {
  const proxyBase = getDiscoverProxyBaseUrl();
  if (!proxyBase) return safeUrl;
  const parsed = new URL(safeUrl);
  if (!isProxySafeTarget(parsed)) {
    throw new RemoteFetchError('INVALID_URL', 'Host blocked by Discover proxy allowlist.');
  }
  return `${proxyBase}?url=${encodeURIComponent(safeUrl)}`;
}

async function fetchTextViaNativeBridge(safeUrl: string, signal?: AbortSignal): Promise<string> {
  const win = getNativeHttpWindow();
  const bridge = win?.BookTapeNative;
  if (!win || !bridge?.nativeHttpGet) {
    throw new RemoteFetchError('HTTP_ERROR', 'Native Android HTTP bridge unavailable.');
  }
  ensureHttpCallbacksRegistered(win);

  const requestId = `req_${nextBridgeSeq++}`;
  const res = await new Promise<HttpBridgeResultPayload>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RemoteFetchError('ABORTED', 'Request aborted.'));
      return;
    }

    const onAbort = () => {
      pendingHttp.delete(requestId);
      reject(new RemoteFetchError('ABORTED', 'Request aborted.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    pendingHttp.set(requestId, {
      resolve: (payload) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(payload);
      },
      reject: (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
    });

    try {
      bridge.nativeHttpGet?.(requestId, safeUrl);
    } catch (err) {
      pendingHttp.delete(requestId);
      signal?.removeEventListener('abort', onAbort);
      reject(
        new RemoteFetchError(
          'HTTP_ERROR',
          err instanceof Error ? err.message : 'Native HTTP call failed.',
        ),
      );
    }
  });

  if (!res.ok) {
    throw new RemoteFetchError('HTTP_ERROR', res.error || `HTTP ${res.status}`, res.status);
  }
  return res.text;
}

export async function remoteFetchText(
  rawUrl: string,
  options: {
    ttlMs?: number;
    skipCache?: boolean;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
  } = {},
): Promise<string> {
  const safeUrl = assertHttpsUrl(rawUrl);
  const ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;

  if (!options.skipCache && ttlMs > 0) {
    const cached = readCachedText(safeUrl);
    if (cached !== null) return cached;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new RemoteFetchError('OFFLINE', 'Device is offline.');
  }

  if (!options.signal) {
    const existing = inFlightRequests.get(safeUrl);
    if (existing) return existing;
  }

  const run = async (): Promise<string> => {
    if (options.signal?.aborted) {
      throw new RemoteFetchError('ABORTED', 'Request aborted.');
    }

    let text: string;
    if (hasNativeHttpBridge() && !options.fetchFn) {
      text = await fetchTextViaNativeBridge(safeUrl, options.signal);
    } else {
      const fetchFn = options.fetchFn ?? fetch;
      const targetUrl = resolveBrowserUrl(safeUrl);
      try {
        const response = await fetchFn(targetUrl, { signal: options.signal });
        if (!response.ok) {
          throw new RemoteFetchError(
            'HTTP_ERROR',
            `Request failed (${response.status}).`,
            response.status,
          );
        }
        text = await response.text();
      } catch (err) {
        if (err instanceof RemoteFetchError) throw err;
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new RemoteFetchError('ABORTED', 'Request aborted.');
        }
        throw new RemoteFetchError(
          'CORS_BLOCKED',
          err instanceof Error
            ? `Browser blocked or failed cross-origin fetch (${err.message}).`
            : 'Unable to reach remote catalog.',
        );
      }
    }

    if (ttlMs > 0) {
      writeCachedText(safeUrl, text, ttlMs);
    }
    return text;
  };

  if (options.signal) {
    return run();
  }

  const promise = run().finally(() => {
    inFlightRequests.delete(safeUrl);
  });
  inFlightRequests.set(safeUrl, promise);
  return promise;
}

export async function remoteFetchJson<T>(
  rawUrl: string,
  options?: Parameters<typeof remoteFetchText>[1],
): Promise<T> {
  const text = await remoteFetchText(rawUrl, options);
  return JSON.parse(text) as T;
}

export async function remoteDownloadBlob(
  rawUrl: string,
  fileName: string,
  options: {
    onProgress?: (loadedBytes: number, totalBytes: number) => void;
    signal?: AbortSignal;
    fetchFn?: typeof fetch;
    convertFileSrcFn?: (path: string) => string;
  } = {},
): Promise<{ blob: Blob; mimeType: string }> {
  const safeUrl = assertHttpsUrl(rawUrl);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new RemoteFetchError('OFFLINE', 'Cannot download while offline.');
  }

  if (hasNativeHttpBridge() && !options.fetchFn) {
    const win = getNativeHttpWindow();
    const bridge = win?.BookTapeNative;
    if (!win || !bridge?.nativeDownloadToCache) {
      throw new RemoteFetchError('HTTP_ERROR', 'Native download bridge unavailable.');
    }
    ensureHttpCallbacksRegistered(win);

    const downloadId = `dl_${nextBridgeSeq++}`;
    const convertSrc = options.convertFileSrcFn ?? ((p: string) => Capacitor.convertFileSrc(p));

    const result = await new Promise<DownloadDonePayload>((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new RemoteFetchError('ABORTED', 'Download aborted.'));
        return;
      }

      const onAbort = () => {
        bridge.cancelNativeDownload?.(downloadId);
        pendingDownloads.delete(downloadId);
        reject(new RemoteFetchError('ABORTED', 'Download aborted.'));
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });

      pendingDownloads.set(downloadId, {
        onProgress: options.onProgress,
        resolve: (payload) => {
          options.signal?.removeEventListener('abort', onAbort);
          resolve(payload);
        },
        reject: (err) => {
          options.signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });

      try {
        bridge.nativeDownloadToCache?.(downloadId, safeUrl, fileName);
      } catch (err) {
        pendingDownloads.delete(downloadId);
        options.signal?.removeEventListener('abort', onAbort);
        reject(
          new RemoteFetchError(
            'HTTP_ERROR',
            err instanceof Error ? err.message : 'Native download failed.',
          ),
        );
      }
    });

    if (!result.ok || !result.filePath) {
      const msg = result.error || 'Native download failed.';
      const statusMatch = /\bHTTP\s+(\d{3})\b/i.exec(msg);
      const status = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : undefined;
      throw new RemoteFetchError('HTTP_ERROR', msg, status);
    }

    const filePath = result.filePath;
    try {
      const localRes = await fetch(convertSrc(filePath), { signal: options.signal });
      if (!localRes.ok) {
        throw new RemoteFetchError('HTTP_ERROR', `Failed reading cached file (${localRes.status}).`);
      }
      const blob = await localRes.blob();
      return {
        blob,
        mimeType: result.mimeType || blob.type || 'audio/mpeg',
      };
    } finally {
      bridge.deleteNativeCacheFile?.(filePath);
    }
  }

  const fetchFn = options.fetchFn ?? fetch;
  const targetUrl = resolveBrowserUrl(safeUrl);
  const response = await fetchFn(targetUrl, { signal: options.signal });
  if (!response.ok) {
    throw new RemoteFetchError(
      'HTTP_ERROR',
      `Download failed (${response.status}).`,
      response.status,
    );
  }

  const totalBytes = Number.parseInt(response.headers.get('content-length') ?? '0', 10) || 0;
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'audio/mpeg';

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          options.onProgress?.(loaded, totalBytes);
        }
      }
      const blobParts = chunks.map((c) => {
        const copy = new Uint8Array(c.byteLength);
        copy.set(c);
        return copy;
      });
      return {
        blob: new Blob(blobParts, { type: contentType }),
        mimeType: contentType,
      };
    } catch (err) {
      await reader.cancel().catch(() => {});
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new RemoteFetchError('ABORTED', 'Download aborted.');
      }
      throw err;
    }
  }

  const blob = await response.blob();
  options.onProgress?.(blob.size, totalBytes || blob.size);
  return {
    blob,
    mimeType: contentType || blob.type || 'audio/mpeg',
  };
}

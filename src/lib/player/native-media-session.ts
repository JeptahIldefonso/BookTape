export type NativeMediaAction = 'play' | 'pause' | 'next' | 'prev' | 'seekto' | 'stop';

export interface NativePlaybackPayload {
  isPlaying: boolean;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  positionMs: number;
  playbackRate: number;
  coverUri: string | null;
}

interface BookTapeMediaBridge {
  updateMediaPlaybackState?: (payloadJson: string) => void;
  clearMediaNotification?: () => void;
}

type WindowWithMediaBridge = Window & {
  BookTapeNative?: BookTapeMediaBridge;
  __onBookTapeNativeMediaAction?: (payloadJson: string) => void;
};

function getMediaWindow(): WindowWithMediaBridge | null {
  if (typeof window === 'undefined') return null;
  return window;
}

export function hasNativePlaybackNotificationBridge(): boolean {
  const win = getMediaWindow();
  return Boolean(win?.BookTapeNative?.updateMediaPlaybackState);
}

export function syncNativePlaybackNotification(payload: NativePlaybackPayload): void {
  const win = getMediaWindow();
  if (!win?.BookTapeNative?.updateMediaPlaybackState) return;
  try {
    win.BookTapeNative.updateMediaPlaybackState(JSON.stringify(payload));
  } catch {
    // Ignore WebView bridge errors cleanly
  }
}

export function clearNativePlaybackNotification(): void {
  const win = getMediaWindow();
  if (!win?.BookTapeNative?.clearMediaNotification) return;
  try {
    win.BookTapeNative.clearMediaNotification();
  } catch {
    // Ignore cleanup failure
  }
}

const VALID_ACTIONS: ReadonlySet<NativeMediaAction> = new Set([
  'play',
  'pause',
  'next',
  'prev',
  'seekto',
  'stop',
]);

export function subscribeNativeMediaActions(
  handler: (action: NativeMediaAction, seekPositionMs: number) => void,
): () => void {
  const win = getMediaWindow();
  if (!win) return () => {};

  const listener = (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson) as {
        action?: unknown;
        seekPositionMs?: unknown;
      };
      if (typeof parsed.action !== 'string') return;
      if (!VALID_ACTIONS.has(parsed.action as NativeMediaAction)) return;
      const seekMs =
        typeof parsed.seekPositionMs === 'number' && Number.isFinite(parsed.seekPositionMs)
          ? Math.max(0, parsed.seekPositionMs)
          : 0;
      handler(parsed.action as NativeMediaAction, seekMs);
    } catch {
      // Ignore malformed native action payloads
    }
  };

  win.__onBookTapeNativeMediaAction = listener;
  return () => {
    if (win.__onBookTapeNativeMediaAction === listener) {
      delete win.__onBookTapeNativeMediaAction;
    }
  };
}

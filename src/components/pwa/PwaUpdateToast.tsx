import { RefreshCw, X } from 'lucide-react';
import { useEffect } from 'react';
import { usePwaStore } from '../../stores/pwa-store';

export function PwaUpdateToast() {
  const needRefresh = usePwaStore((state) => state.needRefresh);
  const offlineReady = usePwaStore((state) => state.offlineReady);
  const applyUpdate = usePwaStore((state) => state.applyUpdate);
  const dismiss = usePwaStore((state) => state.dismiss);

  useEffect(() => {
    if (!offlineReady || needRefresh) return;
    const timer = window.setTimeout(() => {
      dismiss();
    }, 4000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [offlineReady, needRefresh, dismiss]);

  if (!needRefresh && !offlineReady) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-50 flex max-w-sm items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-text-primary shadow-2xl md:inset-x-auto md:bottom-24 md:right-6"
    >
      <RefreshCw className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
      <p className="flex-1">
        {needRefresh ? 'Update available — reload when ready.' : 'App ready for offline use.'}
      </p>
      {needRefresh && applyUpdate ? (
        <button
          type="button"
          onClick={() => {
            void applyUpdate();
          }}
          className="min-h-11 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
        >
          Reload
        </button>
      ) : null}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss notification"
        className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary transition hover:bg-tint-strong hover:text-text-primary"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

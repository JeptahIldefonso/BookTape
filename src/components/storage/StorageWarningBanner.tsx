import { AlertTriangle, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import type { StorageCapabilities } from '../../lib/storage/capabilities';

interface StorageWarningBannerProps {
  capabilities: StorageCapabilities;
}

export function StorageWarningBanner({ capabilities }: StorageWarningBannerProps) {
  const [dismissedIosHint, setDismissedIosHint] = useState(false);

  if (!capabilities.opfsAvailable || capabilities.isEmbeddedWebView) {
    return (
      <div
        role="alert"
        className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">Offline storage is limited or unavailable here</p>
          <p className="text-amber-200/90">
            Safari Private Browsing disables offline audio storage, and an in-app browser restricts
            disk quota. Open this site directly in Safari or Chrome and add it to your Home Screen
            for reliable offline books.
          </p>
        </div>
      </div>
    );
  }

  if (capabilities.isIosSafariTab && !dismissedIosHint) {
    return (
      <div
        role="note"
        className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-white/15 bg-surface p-4 text-sm text-text-primary"
      >
        <div className="flex items-start gap-3">
          <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <p className="text-text-secondary">
            <span className="font-semibold text-text-primary">iPhone tip:</span> Tap Share →{' '}
            <span className="font-medium text-text-primary">Add to Home Screen</span> before
            importing large audiobooks. Safari browser tabs do not share offline files with the
            installed app.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissedIosHint(true)}
          aria-label="Dismiss iPhone tip"
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-white/10 hover:text-text-primary"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return null;
}

import { Globe, MonitorPlay, X } from 'lucide-react';
import { useEffect } from 'react';
import type { VideoEssayItem } from '../../lib/discover/types';

interface YouTubeEmbedModalProps {
  item: VideoEssayItem | null;
  onClose: () => void;
}

export function YouTubeEmbedModal({ item, onClose }: YouTubeEmbedModalProps) {
  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[11px] font-semibold text-accent">
              <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Official YouTube Player</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
              <Globe className="h-3 w-3" aria-hidden="true" />
              <span>Online Only</span>
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-black">
            <iframe
              src={item.embedUrl}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
            />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-text-primary sm:text-lg">{item.title}</h2>
            <p className="text-xs text-text-secondary">
              <span className="font-medium text-text-primary">{item.channelTitle}</span>
              {item.publishedAt ? ` · ${item.publishedAt}` : ''} · Streams online only inside
              YouTube embed
            </p>
            {item.description ? (
              <p className="line-clamp-4 text-xs leading-relaxed text-text-secondary">
                {item.description}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

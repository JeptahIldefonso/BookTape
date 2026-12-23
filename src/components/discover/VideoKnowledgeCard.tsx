import {
  Download,
  Headphones,
  Play,
} from 'lucide-react';
import type { VideoKnowledgeItem } from '../../lib/discover/types';
import { formatTimestamp } from '../../lib/library/filters';

interface VideoKnowledgeCardProps {
  item: VideoKnowledgeItem;
  viewLayout?: 'grid' | 'list';
  onPlayOnline: (item: VideoKnowledgeItem) => void;
  onFindOfficialAudio: (item: VideoKnowledgeItem) => void;
  onToggleWatchLater?: (item: VideoKnowledgeItem) => void;
}

export function VideoKnowledgeCard({
  item,
  viewLayout = 'grid',
  onPlayOnline,
  onFindOfficialAudio,
}: VideoKnowledgeCardProps) {
  const hasMatch = Boolean(item.officialAudioMatch?.matched);
  const durationLabel =
    typeof item.durationSec === 'number' && item.durationSec > 0
      ? formatTimestamp(item.durationSec)
      : null;
  const kindLabel = item.contentKind ?? 'Explainer';

  if (viewLayout === 'list') {
    return (
      <article className="editorial-card flex flex-col gap-3 p-3 transition-colors duration-150 hover:bg-surface-hover sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => (hasMatch ? onFindOfficialAudio(item) : onPlayOnline(item))}
          className="editorial-media-frame group relative aspect-video w-full shrink-0 overflow-hidden rounded-[8px] bg-surface-hover sm:w-44"
        >
          <img
            src={item.thumbnailUrl}
            alt={`${item.title} thumbnail`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
          <span
            className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
              hasMatch
                ? 'bg-success-bg text-success-text'
                : 'bg-badge text-on-badge'
            }`}
          >
            {hasMatch ? 'Offline Ready' : 'Online Only'}
          </span>
          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-badge px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-on-badge">
            {durationLabel ? `${durationLabel} · ${kindLabel}` : kindLabel}
          </span>
        </button>

        <div className="min-w-0 flex-1 space-y-1.5">
          <button
            type="button"
            onClick={() => onPlayOnline(item)}
            className="text-left"
          >
            <h4 className="line-clamp-2 text-sm font-medium text-text-primary hover:underline">
              {item.title}
            </h4>
          </button>
          <p className="truncate font-mono text-[11px] text-text-muted">
            {item.channelTitle}
            {item.publishedAt ? ` · ${item.publishedAt}` : ''}
          </p>
          {item.officialAudioMatch?.matched && item.officialAudioMatch.showTitle ? (
            <p className="truncate text-[11px] font-medium text-success-text">
              {item.officialAudioMatch.showTitle}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onFindOfficialAudio(item)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-150 md:min-h-8 ${
                hasMatch
                  ? 'border-line bg-success-bg text-success-text hover:opacity-90'
                  : 'border-line-interactive bg-surface text-text-primary hover:bg-surface-hover'
              }`}
            >
              <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{hasMatch ? 'Download' : 'Find MP3'}</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayOnline(item)}
              aria-label={`Play ${item.title} online`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line-interactive bg-surface px-3.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary md:min-h-8"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Play</span>
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="editorial-card group flex min-w-0 flex-col overflow-hidden text-left transition-colors duration-150 hover:bg-surface-hover">
      <button
        type="button"
        onClick={() => (hasMatch ? onFindOfficialAudio(item) : onPlayOnline(item))}
        className="relative aspect-video w-full overflow-hidden border-b border-line bg-surface-hover text-left"
      >
        <img
          src={item.thumbnailUrl}
          alt={`${item.title} thumbnail`}
          loading="lazy"
          className="h-full w-full object-cover"
        />
        <span
          className={`absolute top-1.5 left-1.5 inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-medium ${
            hasMatch
              ? 'bg-success-bg text-success-text'
              : 'bg-badge text-on-badge'
          }`}
        >
          {hasMatch ? 'Offline Ready' : 'Online Only'}
        </span>
        <span className="absolute bottom-1.5 left-1.5 rounded-full bg-badge px-1.5 py-0.5 font-mono text-[9px] font-medium tabular-nums text-on-badge">
          {durationLabel ? `${durationLabel} · ${kindLabel}` : kindLabel}
        </span>
      </button>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-2.5">
        <div className="min-w-0 space-y-1">
          <button
            type="button"
            onClick={() => onPlayOnline(item)}
            className="w-full text-left"
          >
            <h4 className="line-clamp-2 text-xs font-medium leading-snug text-text-primary hover:underline">
              {item.title}
            </h4>
          </button>
          <p className="truncate font-mono text-[10px] text-text-muted">
            {item.channelTitle}
            {item.publishedAt ? ` · ${item.publishedAt}` : ''}
          </p>
        </div>

        <div className="flex min-w-0 items-center gap-1.5 overflow-hidden pt-0.5">
          <button
            type="button"
            onClick={() => onFindOfficialAudio(item)}
            aria-label={hasMatch ? `Download ${item.title} audio` : `Find MP3 for ${item.title}`}
            className={`inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors duration-150 md:h-8 ${
              hasMatch
                ? 'border-line bg-success-bg text-success-text hover:opacity-90'
                : 'border-line-interactive bg-surface text-text-primary hover:bg-surface-hover'
            }`}
          >
            {hasMatch ? (
              <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <Headphones className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{hasMatch ? 'Download' : 'Find MP3'}</span>
          </button>

          <button
            type="button"
            onClick={() => onPlayOnline(item)}
            aria-label={`Play ${item.title} online`}
            title="Play Online"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-interactive bg-surface text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary md:h-8 md:w-8"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}

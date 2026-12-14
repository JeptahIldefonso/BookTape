import {
  BookmarkCheck,
  BookmarkPlus,
  Headphones,
  Play,
  Radio,
} from 'lucide-react';
import type { VideoKnowledgeItem } from '../../lib/discover/types';
import { formatTimestamp } from '../../lib/library/filters';

interface VideoKnowledgeCardProps {
  item: VideoKnowledgeItem;
  viewLayout?: 'grid' | 'list';
  onPlayOnline: (item: VideoKnowledgeItem) => void;
  onFindOfficialAudio: (item: VideoKnowledgeItem) => void;
  onToggleWatchLater: (item: VideoKnowledgeItem) => void;
}

export function VideoKnowledgeCard({
  item,
  viewLayout = 'grid',
  onPlayOnline,
  onFindOfficialAudio,
  onToggleWatchLater,
}: VideoKnowledgeCardProps) {
  const hasMatch = Boolean(item.officialAudioMatch?.matched);
  const durationLabel =
    typeof item.durationSec === 'number' && item.durationSec > 0
      ? formatTimestamp(item.durationSec)
      : null;
  const kindLabel = item.contentKind ?? 'Explainer';

  if (viewLayout === 'list') {
    return (
      <article className="flex flex-col gap-3 rounded-xl border border-line/70 bg-surface p-3 transition-colors hover:bg-surface-hover sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => (hasMatch ? onFindOfficialAudio(item) : onPlayOnline(item))}
          className="group relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-black sm:w-44"
        >
          <img
            src={item.thumbnailUrl}
            alt={`${item.title} thumbnail`}
            loading="lazy"
            className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
          />
          <span
            className={`absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              hasMatch
                ? 'bg-emerald-600/95 text-white'
                : 'bg-black/80 text-amber-200'
            }`}
          >
            {hasMatch ? '🎧 Offline Audio Ready' : '▶ Online Only'}
          </span>
          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-medium tabular-nums text-white">
            {durationLabel ? `${durationLabel} · ${kindLabel}` : kindLabel}
          </span>
        </button>

        <div className="min-w-0 flex-1 space-y-1.5">
          <button
            type="button"
            onClick={() => onPlayOnline(item)}
            className="text-left"
          >
            <h4 className="line-clamp-2 text-sm font-semibold text-text-primary hover:text-accent">
              {item.title}
            </h4>
          </button>
          <p className="truncate text-xs text-text-secondary">
            {item.channelTitle}
            {item.publishedAt ? ` • ${item.publishedAt}` : ''} • Audio-Friendly{' '}
            {item.audioFriendlyScore}%
          </p>
          {item.officialAudioMatch?.matched && item.officialAudioMatch.showTitle ? (
            <p className="truncate text-[11px] font-medium text-emerald-500">
              Matched feed: {item.officialAudioMatch.showTitle}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => onFindOfficialAudio(item)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-text-primary transition hover:bg-tint-strong md:min-h-8"
            >
              <Headphones className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>{hasMatch ? 'Open Offline Match' : 'Find Official Audio'}</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayOnline(item)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 text-xs font-medium text-text-secondary transition hover:bg-tint-strong hover:text-text-primary md:min-h-8"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Play Online</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleWatchLater(item)}
              aria-label={item.watchLater ? `Remove ${item.title} from Watch Later` : `Save ${item.title} to Watch Later`}
              aria-pressed={Boolean(item.watchLater)}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-full border transition md:min-h-8 md:min-w-8 ${
                item.watchLater
                  ? 'border-accent/50 bg-tint text-accent'
                  : 'border-line bg-canvas text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              {item.watchLater ? (
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-line/70 bg-surface text-left transition-colors hover:bg-surface-hover">
      <button
        type="button"
        onClick={() => (hasMatch ? onFindOfficialAudio(item) : onPlayOnline(item))}
        className="relative aspect-video w-full overflow-hidden bg-black text-left"
      >
        <img
          src={item.thumbnailUrl}
          alt={`${item.title} thumbnail`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
        />
        <span
          className={`absolute top-2 left-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            hasMatch
              ? 'bg-emerald-600/95 text-white'
              : 'bg-black/80 text-amber-200'
          }`}
        >
          {hasMatch ? '🎧 Offline Audio Ready' : '▶ Online Only'}
        </span>
        <span className="absolute bottom-2 left-2 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-medium tabular-nums text-white">
          {durationLabel ? `${durationLabel} · ${kindLabel}` : kindLabel}
        </span>
      </button>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => onPlayOnline(item)}
            className="text-left"
          >
            <h4 className="line-clamp-2 text-xs font-semibold leading-snug text-text-primary hover:text-accent">
              {item.title}
            </h4>
          </button>
          <p className="truncate text-[11px] text-text-secondary">
            {item.channelTitle}
            {item.publishedAt ? ` • ${item.publishedAt}` : ''} • Audio-Friendly{' '}
            {item.audioFriendlyScore}%
          </p>
        </div>

        <div className="flex items-center justify-between gap-1 pt-1">
          <button
            type="button"
            onClick={() => onFindOfficialAudio(item)}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition md:min-h-8 ${
              hasMatch
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20'
                : 'border-line bg-canvas text-text-primary hover:bg-tint-strong'
            }`}
          >
            {hasMatch ? (
              <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Headphones className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            )}
            <span className="truncate">
              {hasMatch ? 'Download Audio' : 'Find Official Audio'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onPlayOnline(item)}
            aria-label={`Play ${item.title} online`}
            title="Play Online on YouTube"
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-text-secondary transition hover:bg-tint-strong hover:text-text-primary md:min-h-8 md:min-w-8"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onToggleWatchLater(item)}
            aria-label={
              item.watchLater
                ? `Remove ${item.title} from Watch Later`
                : `Save ${item.title} to Watch Later`
            }
            aria-pressed={Boolean(item.watchLater)}
            title={item.watchLater ? 'Saved in Watch Later' : 'Save to Watch Later'}
            className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border transition md:min-h-8 md:min-w-8 ${
              item.watchLater
                ? 'border-accent/50 bg-tint text-accent'
                : 'border-line bg-canvas text-text-secondary hover:bg-tint-strong hover:text-text-primary'
            }`}
          >
            {item.watchLater ? (
              <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </article>
  );
}

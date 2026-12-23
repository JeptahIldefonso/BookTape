import { BookOpen, Film, Lightbulb, Mic } from 'lucide-react';
import { useEffect, useState } from 'react';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import { isLocalMediaSource, type MediaCategory, type MediaSourceRef } from '../../types/media';

const CATEGORY_META: Record<MediaCategory, { label: string; Icon: typeof BookOpen }> = {
  audiobook: { label: 'Audiobook', Icon: BookOpen },
  podcast_audio: { label: 'Podcast', Icon: Mic },
  podcast_video: { label: 'Video', Icon: Film },
  video_knowledge: { label: 'Knowledge', Icon: Lightbulb },
};

export function CategoryCoverFallback({
  mediaCategory,
}: {
  mediaCategory: MediaCategory;
  title?: string;
}) {
  const { label, Icon } = CATEGORY_META[mediaCategory];

  return (
    <div
      data-category={mediaCategory}
      aria-label={`${label} default thumbnail`}
      className="@container relative flex h-full w-full items-center justify-center overflow-hidden bg-surface-hover text-text-secondary"
    >
      <Icon
        className="h-[34%] w-[34%] min-h-4 min-w-4 max-h-11 max-w-11 shrink-0"
        strokeWidth={1.35}
        aria-hidden="true"
      />
      <span className="absolute bottom-2 left-2 hidden items-center rounded-full border border-line bg-surface px-2 py-0.5 font-display text-[11px] italic leading-none text-text-secondary @[108px]:inline-flex">
        {label}
      </span>
    </div>
  );
}

interface BookCoverProps {
  coverSource: MediaSourceRef | null;
  coverMimeType: string | null;
  mediaCategory: MediaCategory;
  title: string;
  className?: string;
}

export function BookCover({
  coverSource,
  coverMimeType,
  mediaCategory,
  title,
  className = 'aspect-square w-full',
}: BookCoverProps) {
  const isLocalCover = Boolean(coverSource && isLocalMediaSource(coverSource));
  const localMime =
    (coverSource && isLocalMediaSource(coverSource) ? coverSource.mimeType : undefined) ??
    coverMimeType ??
    'image/jpeg';
  const sourceKey =
    coverSource && isLocalMediaSource(coverSource) ? `${coverSource.path}:${localMime}` : null;
  const [resolved, setResolved] = useState<{ key: string; url: string } | null>(null);
  const [failedRemoteUrl, setFailedRemoteUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!coverSource || !isLocalMediaSource(coverSource) || typeof Worker === 'undefined' || !sourceKey) {
      return;
    }

    void readOpfsFile(coverSource.path, localMime)
      .then((file) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(file);
        setResolved({ key: sourceKey, url: createdUrl });
      })
      .catch(() => {});

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [coverSource, isLocalCover, localMime, sourceKey]);

  const remoteUrl =
    coverSource?.kind === 'remote' && coverSource.url !== failedRemoteUrl
      ? coverSource.url
      : null;
  const url = remoteUrl ?? (sourceKey && resolved?.key === sourceKey ? resolved.url : null);

  return (
    <div
      className={`editorial-media-frame flex items-center justify-center overflow-hidden rounded-[8px] ${className}`}
    >
      {url ? (
        <img
          src={url}
          alt={`${title} cover`}
          className="h-full w-full object-cover"
          onError={() => {
            if (coverSource?.kind === 'remote') {
              setFailedRemoteUrl(coverSource.url);
            }
          }}
        />
      ) : (
        <CategoryCoverFallback mediaCategory={mediaCategory} title={title} />
      )}
    </div>
  );
}

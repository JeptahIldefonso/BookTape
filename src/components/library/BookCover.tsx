import { BookOpen, Film, Mic, Music } from 'lucide-react';
import { useEffect, useState } from 'react';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import type { MediaCategory, MediaSourceRef } from '../../types/media';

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
  const sourceKey =
    coverSource?.kind === 'opfs' ? `${coverSource.path}:${coverMimeType ?? 'image/jpeg'}` : null;
  const [resolved, setResolved] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!coverSource || coverSource.kind !== 'opfs' || typeof Worker === 'undefined' || !sourceKey) {
      return;
    }

    void readOpfsFile(coverSource.path, coverMimeType ?? 'image/jpeg')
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
  }, [coverSource, coverMimeType, sourceKey]);

  const url = sourceKey && resolved?.key === sourceKey ? resolved.url : null;

  const FallbackIcon =
    mediaCategory === 'podcast_video'
      ? Film
      : mediaCategory === 'podcast_audio'
        ? Mic
        : mediaCategory === 'music'
          ? Music
          : BookOpen;

  return (
    <div
      className={`flex items-center justify-center overflow-hidden rounded-lg bg-surface-hover ${className}`}
    >
      {url ? (
        <img src={url} alt={`${title} cover`} className="h-full w-full object-cover" />
      ) : (
        <FallbackIcon className="h-8 w-8 text-text-secondary" aria-hidden="true" />
      )}
    </div>
  );
}

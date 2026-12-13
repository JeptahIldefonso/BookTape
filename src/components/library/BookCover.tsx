import { BookOpen, Film, Mic, Music } from 'lucide-react';
import { useEffect, useState } from 'react';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import type { MediaCategory, MediaSourceRef } from '../../types/media';

interface GenreVisual {
  label: string;
  surfaceClass: string;
  inkClass: string;
  pillClass: string;
  Icon: typeof BookOpen;
}

const GENRE_VISUALS: Record<MediaCategory, GenreVisual> = {
  audiobook: {
    label: 'Audiobook',
    surfaceClass: 'bg-gradient-to-br from-[#F7E5D0] to-[#EAD0B3]',
    inkClass: 'text-[#693D19]',
    pillClass: 'bg-[#E3C19D] text-[#542E10]',
    Icon: BookOpen,
  },
  music: {
    label: 'Music',
    surfaceClass: 'bg-gradient-to-br from-[#E7E0FA] to-[#D4C7F3]',
    inkClass: 'text-[#3F287B]',
    pillClass: 'bg-[#C6B6EE] text-[#2F1B63]',
    Icon: Music,
  },
  podcast_audio: {
    label: 'Podcast',
    surfaceClass: 'bg-gradient-to-br from-[#DCEEFB] to-[#C2DDF4]',
    inkClass: 'text-[#164A6D]',
    pillClass: 'bg-[#AED2EE] text-[#0E3854]',
    Icon: Mic,
  },
  podcast_video: {
    label: 'Video',
    surfaceClass: 'bg-gradient-to-br from-[#FADEE8] to-[#EEC2D2]',
    inkClass: 'text-[#72213F]',
    pillClass: 'bg-[#E5AFC2] text-[#5A1530]',
    Icon: Film,
  },
};

export function GenreCoverFallback({ mediaCategory }: { mediaCategory: MediaCategory }) {
  const { label, surfaceClass, inkClass, pillClass, Icon } = GENRE_VISUALS[mediaCategory];

  return (
    <div
      data-genre={mediaCategory}
      aria-label={`${label} default thumbnail`}
      className={`@container relative flex h-full w-full items-center justify-center overflow-hidden ${surfaceClass} ${inkClass}`}
    >
      <Icon
        className="h-[38%] w-[38%] min-h-4 min-w-4 max-h-12 max-w-12 shrink-0"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span
        className={`absolute bottom-2 left-2 hidden items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide @[108px]:inline-flex ${pillClass}`}
      >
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

  return (
    <div
      className={`flex items-center justify-center overflow-hidden rounded-lg ${className}`}
    >
      {url ? (
        <img src={url} alt={`${title} cover`} className="h-full w-full object-cover" />
      ) : (
        <GenreCoverFallback mediaCategory={mediaCategory} />
      )}
    </div>
  );
}

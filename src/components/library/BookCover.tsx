import { BookOpen, Film, Lightbulb, Mic, Music } from 'lucide-react';
import { useEffect, useState } from 'react';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import { isLocalMediaSource, type MediaCategory, type MediaSourceRef } from '../../types/media';

interface PastelPalette {
  surfaceClass: string;
  inkClass: string;
  pillClass: string;
}

const PASTEL_PALETTES: ReadonlyArray<PastelPalette> = [
  // Pastel Hot Pink
  {
    surfaceClass: 'bg-gradient-to-br from-[#FFCEE6] to-[#F9A8D4]',
    inkClass: 'text-[#831843]',
    pillClass: 'bg-[#F472B6]/45 text-[#6D1036]',
  },
  // Pastel Lavender
  {
    surfaceClass: 'bg-gradient-to-br from-[#E7E0FA] to-[#D4C7F3]',
    inkClass: 'text-[#3F287B]',
    pillClass: 'bg-[#C6B6EE] text-[#2F1B63]',
  },
  // Pastel Peach
  {
    surfaceClass: 'bg-gradient-to-br from-[#FDE4CF] to-[#F7C59F]',
    inkClass: 'text-[#693D19]',
    pillClass: 'bg-[#F0B78D] text-[#542E10]',
  },
  // Pastel Sky
  {
    surfaceClass: 'bg-gradient-to-br from-[#DCEEFB] to-[#C2DDF4]',
    inkClass: 'text-[#164A6D]',
    pillClass: 'bg-[#AED2EE] text-[#0E3854]',
  },
  // Pastel Mint
  {
    surfaceClass: 'bg-gradient-to-br from-[#D7F7EB] to-[#B0EBD5]',
    inkClass: 'text-[#115E49]',
    pillClass: 'bg-[#99DFC4] text-[#0B4535]',
  },
  // Pastel Rose Coral
  {
    surfaceClass: 'bg-gradient-to-br from-[#FFE0E6] to-[#FBB6C6]',
    inkClass: 'text-[#7F1D3A]',
    pillClass: 'bg-[#F59BB1] text-[#611129]',
  },
];

const GENRE_META: Record<MediaCategory, { label: string; Icon: typeof BookOpen; defaultIndex: number }> = {
  audiobook: { label: 'Audiobook', Icon: BookOpen, defaultIndex: 0 },
  music: { label: 'Music', Icon: Music, defaultIndex: 1 },
  podcast_audio: { label: 'Podcast', Icon: Mic, defaultIndex: 3 },
  podcast_video: { label: 'Video', Icon: Film, defaultIndex: 5 },
  video_knowledge: { label: 'Knowledge', Icon: Lightbulb, defaultIndex: 4 },
};

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function GenreCoverFallback({
  mediaCategory,
  title = '',
}: {
  mediaCategory: MediaCategory;
  title?: string;
}) {
  const { label, Icon, defaultIndex } = GENRE_META[mediaCategory];
  const paletteIndex = title.trim()
    ? hashSeed(`${mediaCategory}:${title.trim().toLowerCase()}`) % PASTEL_PALETTES.length
    : defaultIndex;
  const palette = PASTEL_PALETTES[paletteIndex] ?? {
    surfaceClass: 'bg-gradient-to-br from-[#FFCEE6] to-[#F9A8D4]',
    inkClass: 'text-[#831843]',
    pillClass: 'bg-[#F472B6]/45 text-[#6D1036]',
  };
  const { surfaceClass, inkClass, pillClass } = palette;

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
      className={`flex items-center justify-center overflow-hidden rounded-lg ${className}`}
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
        <GenreCoverFallback mediaCategory={mediaCategory} title={title} />
      )}
    </div>
  );
}

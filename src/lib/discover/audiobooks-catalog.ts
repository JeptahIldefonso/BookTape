import { sortCatalogItems } from './podcasts-catalog';
import {
  assertHttpsUrl,
  getDiscoverProxyBaseUrl,
  hasNativeHttpBridge,
  remoteFetchJson,
  sanitizePlainText,
} from './remote-fetch';
import type {
  CatalogProvider,
  DiscoverCatalogItem,
  DiscoverChapter,
  DiscoverSortOrder,
} from './types';

interface LibriVoxAuthor {
  first_name?: string;
  last_name?: string;
}

interface LibriVoxReader {
  display_name?: string;
}

interface LibriVoxSection {
  section_number?: string | number;
  title?: string;
  listen_url?: string;
  playtime?: string;
  readers?: LibriVoxReader[];
}

interface LibriVoxBookRaw {
  id?: string | number;
  title?: string;
  description?: string;
  authors?: LibriVoxAuthor[];
  copyright_year?: string;
  totaltimesecs?: number | string;
  num_sections?: string | number;
  url_iarchive?: string;
  url_rss?: string;
  sections?: LibriVoxSection[];
}

interface LibriVoxFeedResponse {
  books?: LibriVoxBookRaw[];
}

interface ArchiveSearchDoc {
  identifier?: string;
  title?: string;
  creator?: string | string[];
  description?: string | string[];
  date?: string;
  publicdate?: string;
}

interface ArchiveSearchResponse {
  response?: {
    docs?: ArchiveSearchDoc[];
  };
}

interface ArchiveMetadataFile {
  name?: string;
  format?: string;
  title?: string;
  track?: string;
  length?: string;
  size?: string;
}

interface ArchiveMetadataResponse {
  metadata?: {
    identifier?: string;
    title?: string;
    creator?: string | string[];
    description?: string | string[];
    date?: string;
  };
  files?: ArchiveMetadataFile[];
}

export function parsePlaytimeSeconds(raw: string | number | undefined | null): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.max(0, Math.round(Number.parseFloat(trimmed)));
  }
  const parts = trimmed.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0);
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return (m ?? 0) * 60 + (s ?? 0);
  }
  return 0;
}

function parseYear(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/\b(1\d{3}|20\d{2})\b/);
  if (!match?.[1]) return null;
  const year = Number.parseInt(match[1], 10);
  return Number.isFinite(year) && year >= 1000 && year <= 2100 ? year : null;
}

function extractArchiveIdentifier(urlIarchive: string | undefined): string | null {
  if (!urlIarchive) return null;
  const match = urlIarchive.match(/archive\.org\/details\/([^/?#]+)/i);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function safeHttpsOrNull(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return assertHttpsUrl(raw);
  } catch {
    return null;
  }
}

function stripHtmlPreservingBreaks(raw: string): string {
  return raw
    .replace(/<(?:br\s*\/?|\/p|\/div|\/li|\/h\d)>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function extractNarratorFromText(description: string): string | null {
  if (!description) return null;
  const withBreaks = stripHtmlPreservingBreaks(description);
  const match = withBreaks.match(
    /(?:read(?:\s+in\s+[a-z]+)?\s+by|narrated\s+by|volunteer\s+readers?\s*:\s*)[ \t]*([^\r\n.<;|]{2,70})/i,
  );
  const candidate = match?.[1]?.trim();
  if (!candidate) return null;
  return candidate.replace(/\s+\(?(?:Summary|For\s+more).*$/i, '').trim() || null;
}

function summarizeReaders(sections: LibriVoxSection[] | undefined, cleanDesc: string): string | null {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const sec of sections ?? []) {
    for (const reader of sec.readers ?? []) {
      const name = reader.display_name?.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        names.push(name);
      }
    }
  }
  if (names.length === 1) return names[0] ?? null;
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  if (names.length > 2) return `${names[0]} & LibriVox Volunteers`;
  return extractNarratorFromText(cleanDesc);
}

function formatLibriVoxAuthor(authors: LibriVoxAuthor[] | undefined): string {
  const formatted = (authors ?? [])
    .map((a) => `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim())
    .filter(Boolean);
  return formatted.length > 0 ? formatted.join(', ') : 'LibriVox Contributor';
}

export function mapLibriVoxBook(raw: LibriVoxBookRaw): DiscoverCatalogItem | null {
  const id = raw.id !== undefined ? String(raw.id) : '';
  const title = sanitizePlainText(raw.title);
  if (!id || !title) return null;

  const cleanDesc = sanitizePlainText(raw.description);
  const archiveId = extractArchiveIdentifier(raw.url_iarchive);
  const narrator = summarizeReaders(raw.sections, raw.description ?? cleanDesc);
  const coverUrl = archiveId ? `https://archive.org/services/img/${encodeURIComponent(archiveId)}` : null;

  const chapters: DiscoverChapter[] = [];
  (raw.sections ?? []).forEach((sec, idx) => {
    const streamUrl = safeHttpsOrNull(sec.listen_url);
    if (!streamUrl) return;
    const chNum =
      sec.section_number !== undefined
        ? Number.parseInt(String(sec.section_number), 10) || idx + 1
        : idx + 1;
    const readerName =
      sec.readers?.map((r) => r.display_name?.trim()).filter(Boolean).join(', ') || narrator;
    chapters.push({
      chapterNumber: chNum,
      title: sanitizePlainText(sec.title) || `Chapter ${chNum}`,
      durationSec: parsePlaytimeSeconds(sec.playtime),
      streamUrl,
      mimeType: 'audio/mpeg',
      fileSizeBytes: 0,
      hasVideo: false,
      narrator: readerName || null,
    });
  });

  chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);

  const rawTotalSec = parsePlaytimeSeconds(raw.totaltimesecs);
  const computedTotal = chapters.reduce((sum, ch) => sum + ch.durationSec, 0);
  const numSections =
    raw.num_sections !== undefined ? Number.parseInt(String(raw.num_sections), 10) || 0 : 0;

  return {
    id: `librivox-${id}`,
    provider: 'librivox',
    mode: 'audiobooks',
    title,
    author: formatLibriVoxAuthor(raw.authors),
    narrator: narrator || 'LibriVox Volunteer',
    year: parseYear(raw.copyright_year),
    description: cleanDesc,
    coverUrl,
    totalDurationSec: rawTotalSec || computedTotal,
    chapterCount: chapters.length || numSections,
    feedUrl: safeHttpsOrNull(raw.url_rss),
    archiveIdentifier: archiveId,
    fingerprintHint: `discover:librivox:${id}`,
    chapters,
  };
}

export function mapArchiveSearchDoc(doc: ArchiveSearchDoc): DiscoverCatalogItem | null {
  const identifier = doc.identifier?.trim();
  const title = sanitizePlainText(doc.title);
  if (!identifier || !title) return null;

  const rawCreator = Array.isArray(doc.creator) ? doc.creator.join(', ') : (doc.creator ?? '');
  const rawDesc = Array.isArray(doc.description)
    ? doc.description.join('\n')
    : (doc.description ?? '');
  const cleanDesc = sanitizePlainText(rawDesc);
  const author = sanitizePlainText(rawCreator) || 'LibriVox Contributor';
  const narrator = extractNarratorFromText(rawDesc) ?? 'LibriVox Volunteer';

  return {
    id: `archive-${identifier}`,
    provider: 'librivox',
    mode: 'audiobooks',
    title,
    author,
    narrator,
    year: parseYear(doc.date ?? doc.publicdate),
    description: cleanDesc,
    coverUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
    totalDurationSec: 0,
    chapterCount: 0,
    feedUrl: null,
    archiveIdentifier: identifier,
    fingerprintHint: `discover:archive:${identifier}`,
    chapters: [],
  };
}

function formatPriority(format: string | undefined): number {
  const fmt = (format ?? '').toLowerCase();
  if (fmt.includes('128kbps mp3')) return 4;
  if (fmt.includes('vbr mp3')) return 3;
  if (fmt.includes('mp3')) return 2;
  if (fmt.includes('64kbps mp3')) return 1;
  return 0;
}

function normalizeChapterKey(name: string): string {
  return name
    .replace(/_(?:64kb|128kb|vbr)\.mp3$/i, '')
    .replace(/\.mp3$/i, '')
    .toLowerCase();
}

function coverPriority(file: ArchiveMetadataFile): number {
  const name = (file.name ?? '').toLowerCase();
  const fmt = (file.format ?? '').toLowerCase();
  if (!name || name.includes('spectrogram') || name.endsWith('__ia_thumb.jpg')) {
    return 0;
  }
  if (fmt === 'jpeg' || fmt === 'png') return 4;
  if (fmt === 'jpeg thumb') return 3;
  if (name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.png')) return 2;
  return 0;
}

function extractArchiveCoverUrl(
  identifier: string,
  files: ArchiveMetadataFile[] | undefined,
): string | null {
  let bestFile: ArchiveMetadataFile | null = null;
  let bestScore = 0;

  for (const file of files ?? []) {
    const score = coverPriority(file);
    if (score > bestScore) {
      bestScore = score;
      bestFile = file;
    }
  }

  if (!bestFile?.name) return null;
  const encodedId = encodeURIComponent(identifier);
  const encodedFile = bestFile.name
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `https://archive.org/download/${encodedId}/${encodedFile}`;
}

export function extractArchiveChaptersFromMetadata(
  identifier: string,
  meta: ArchiveMetadataResponse,
  fallbackNarrator: string | null,
): {
  chapters: DiscoverChapter[];
  narrator: string | null;
  coverUrl: string | null;
  totalDurationSec: number;
  description: string;
} {
  const rawDesc = Array.isArray(meta.metadata?.description)
    ? meta.metadata.description.join('\n')
    : (meta.metadata?.description ?? '');
  const cleanDesc = sanitizePlainText(rawDesc);
  const narrator = extractNarratorFromText(rawDesc) ?? fallbackNarrator ?? 'LibriVox Volunteer';
  const coverUrl = extractArchiveCoverUrl(identifier, meta.files);

  // Pick one best MP3 quality per chapter stem so 64kb & 128kb variants don't duplicate
  const bestByStem = new Map<string, ArchiveMetadataFile>();
  for (const file of meta.files ?? []) {
    if (!file.name || !file.name.toLowerCase().endsWith('.mp3')) continue;
    const score = formatPriority(file.format);
    if (score === 0) continue;
    const stem = normalizeChapterKey(file.name);
    const prev = bestByStem.get(stem);
    if (!prev || score > formatPriority(prev.format)) {
      bestByStem.set(stem, file);
    }
  }

  const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const sortedFiles = Array.from(bestByStem.values()).sort((a, b) => {
    const trackA = Number.parseInt(a.track ?? '', 10);
    const trackB = Number.parseInt(b.track ?? '', 10);
    if (Number.isFinite(trackA) && Number.isFinite(trackB) && trackA !== trackB) {
      return trackA - trackB;
    }
    return naturalCollator.compare(a.name ?? '', b.name ?? '');
  });

  const chapters: DiscoverChapter[] = sortedFiles.map((file, idx) => {
    const encodedId = encodeURIComponent(identifier);
    const encodedFile = (file.name ?? '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const durationSec = parsePlaytimeSeconds(file.length);
    const sizeBytes = Number.parseInt(file.size ?? '0', 10) || 0;
    const fallbackTitle = (file.name ?? `Chapter ${idx + 1}`)
      .replace(/^.*\//, '')
      .replace(/\.mp3$/i, '')
      .replace(/_/g, ' ');

    return {
      chapterNumber: idx + 1,
      title: sanitizePlainText(file.title) || fallbackTitle,
      durationSec,
      streamUrl: `https://archive.org/download/${encodedId}/${encodedFile}`,
      mimeType: 'audio/mpeg',
      fileSizeBytes: sizeBytes,
      hasVideo: false,
      narrator,
    };
  });

  const totalDurationSec = chapters.reduce((sum, ch) => sum + ch.durationSec, 0);
  return { chapters, narrator, coverUrl, totalDurationSec, description: cleanDesc };
}

export class LibriVoxCatalogProvider implements CatalogProvider {
  readonly id = 'librivox' as const;
  private readonly fetchJsonFn: typeof remoteFetchJson;

  constructor(deps: { fetchJsonFn?: typeof remoteFetchJson } = {}) {
    this.fetchJsonFn = deps.fetchJsonFn ?? remoteFetchJson;
  }

  async search(params: {
    query: string;
    sort: DiscoverSortOrder;
    page?: number;
    signal?: AbortSignal;
  }): Promise<DiscoverCatalogItem[]> {
    const trimmed = params.query.trim();
    const page = Math.max(1, params.page ?? 1);
    const canCallLibriVoxDirect = hasNativeHttpBridge() || Boolean(getDiscoverProxyBaseUrl());

    // Fetch unfiltered catalog across all LibriVox genres natively on Android / Proxy for default browse
    if (canCallLibriVoxDirect && !trimmed && params.sort === 'popular') {
      const url = new URL('https://librivox.org/api/feed/audiobooks/');
      url.searchParams.set('format', 'json');
      url.searchParams.set('extended', '1');
      url.searchParams.set('limit', '40');
      url.searchParams.set('offset', String((page - 1) * 40));

      try {
        const res = await this.fetchJsonFn<LibriVoxFeedResponse>(url.toString(), {
          signal: params.signal,
        });
        const mapped = (res.books ?? [])
          .map(mapLibriVoxBook)
          .filter((b): b is DiscoverCatalogItem => Boolean(b));
        if (mapped.length > 0) return mapped;
      } catch (err) {
        if (params.signal?.aborted) throw err;
      }
    }

    const baseQuery = trimmed
      ? `collection:librivoxaudio AND (${trimmed.replace(/["()]/g, ' ').trim()})`
      : 'collection:librivoxaudio';

    const sortExpr =
      params.sort === 'title_asc'
        ? 'titleSorter asc'
        : params.sort === 'year_asc'
          ? 'publicdate asc'
          : params.sort === 'year_desc'
            ? 'publicdate desc'
            : 'downloads desc';

    const archiveUrl = new URL('https://archive.org/advancedsearch.php');
    archiveUrl.searchParams.set('q', `${baseQuery} AND mediatype:audio`);
    archiveUrl.searchParams.append('fl[]', 'identifier');
    archiveUrl.searchParams.append('fl[]', 'title');
    archiveUrl.searchParams.append('fl[]', 'creator');
    archiveUrl.searchParams.append('fl[]', 'description');
    archiveUrl.searchParams.append('fl[]', 'date');
    archiveUrl.searchParams.append('fl[]', 'publicdate');
    archiveUrl.searchParams.append('sort[]', sortExpr);
    archiveUrl.searchParams.set('rows', '40');
    archiveUrl.searchParams.set('page', String(page));
    archiveUrl.searchParams.set('output', 'json');

    const res = await this.fetchJsonFn<ArchiveSearchResponse>(archiveUrl.toString(), {
      signal: params.signal,
    });
    const mapped = (res.response?.docs ?? [])
      .map(mapArchiveSearchDoc)
      .filter((b): b is DiscoverCatalogItem => Boolean(b));

    return sortCatalogItems(mapped, params.sort);
  }

  async loadChapters(item: DiscoverCatalogItem, signal?: AbortSignal): Promise<DiscoverCatalogItem> {
    if (!item.archiveIdentifier) {
      return item;
    }

    if (item.chapters.length > 0 && !item.coverUrl?.includes('/services/img/')) {
      return item;
    }

    const metaUrl = `https://archive.org/metadata/${encodeURIComponent(item.archiveIdentifier)}`;
    const meta = await this.fetchJsonFn<ArchiveMetadataResponse>(metaUrl, { signal });
    const extracted = extractArchiveChaptersFromMetadata(
      item.archiveIdentifier,
      meta,
      item.narrator,
    );

    return {
      ...item,
      coverUrl: extracted.coverUrl ?? item.coverUrl,
      narrator: extracted.narrator ?? item.narrator,
      description: extracted.description || item.description,
      totalDurationSec:
        item.chapters.length > 0
          ? item.totalDurationSec
          : extracted.totalDurationSec || item.totalDurationSec,
      chapterCount:
        item.chapters.length > 0
          ? item.chapterCount
          : extracted.chapters.length || item.chapterCount,
      chapters: item.chapters.length > 0 ? item.chapters : extracted.chapters,
    };
  }
}

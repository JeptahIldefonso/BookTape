# VIDEO_KNOWLEDGE_AND_OFFICIAL_AUDIO_LOOKUP.md

> **Feature Spec for Antigravity / BookTape**
> **Target stack:** Vite + React + IndexedDB (`idb`) + OPFS + Capacitor APK (100% client-side, no backend server).
> **Scope:**
> 1. Rename **Video Essays → Video Knowledge** and overhaul UI/UX.
> 2. Replace manual-only URL pasting with a client-side **Auto-Updating Audio-Friendly Feed** (100+ bundled seed + Atom RSS / optional YouTube Data API v3, cached in `idb`).
> 3. Implement **Official Audio Lookup** (YouTube URL/ID → metadata only → Apple iTunes Search + Archive.org default, optional Podcast Index → official RSS audio download via existing offline pipeline; otherwise `youtube-nocookie.com` Online-Only embed).

---

## 1. Compliance Guardrails (HARD CONSTRAINTS)

| # | Rule |
|---|---|
| C1 | **NEVER** fetch, scrape, proxy, cache, or transcode YouTube media streams. YouTube Data API v3 / Atom RSS is for **metadata only**. |
| C2 | **NEVER** call `yt-dlp`, `ffmpeg` on YouTube URLs, `ytdlp-react-native`, Apify, Tubidy, or any YT→MP3 API. |
| C3 | Downloadable audio must ONLY come from **Apple iTunes Search API / Archive.org / publisher RSS `<enclosure>` URLs** (or optional Podcast Index if configured) or Internet Archive / LibriVox over `https://`. |
| C4 | YouTube playback uses ONLY the official **YouTube IFrame Player** (`https://www.youtube-nocookie.com/embed/{id}`). |
| C5 | Cards without an official audio match display **`Online Only`**. Never silently fall back to extraction. |
| C6 | Cards WITH a confirmed official audio match display **`Offline Audio Ready`** and route to the existing podcast download manifest + OPFS/MediaStore flow. |
| C7 | Preserve and display creator/channel name, video/episode title, and matched feed source attribution everywhere. |
| C8 | No hardcoded API secrets. iTunes Search API and Archive.org are keyless defaults. Optional YouTube Data API key and optional Podcast Index credentials live only in app Settings (never committed to bundle). |
| C9 | Do **NOT** create a backend server, Express routes, or cron jobs. All requests go through existing `remoteFetch` / `BookTapeNative` adapter. |

---

## 2. Rename Map: "Video Essays" → "Video Knowledge"

Update all UI strings, state keys, tests, and analytics events:

| Old | New |
|---|---|
| Tab label: `Video Essays` | `Video Knowledge` |
| Search placeholder: `Filter video essays...` | `Filter video knowledge...` |
| Empty state title | `No Video Knowledge found` |
| Analytics category | `video_knowledge` |
| Route / query key | `tab=video-knowledge` |

Icon suggestion: `Lightbulb` / `BrainCircuit` / `BookOpenCheck`.

---

## 3. UI/UX Diagnosis & Redesign (Fixes Current Screenshot)

### Current Issues
1. Developer jargon exposed: `Atom RSS · Keyless Mode (add optional API key in Settings for unlimited search)`.
2. Duplicate Follow Channel UI: `+ Follow Channel` banner button **and** input box below.
3. Manual-first UX: requires pasting handle/URL to see anything.
4. Flat card wall: identical `Online Only` badges, no duration, no offline/online differentiation, no shelves.
5. Stacked redundant filters: top `All / Music / Podcasts / Audiobooks` + Discover sub-tabs + topic chips + follow input + filter input.

### Target UI/UX
- **Replace jargon banner with status pill:**
  - `Knowledge Feed · Updated 12m ago · 180 videos`
  - If no API key: `Limited Feed · Add API Key in Settings` (subtle tooltip only).
- **Collapse manual controls into modal:**
  - Header button: `+ Add Channel or URL`
  - Bottom sheet tabs: `Follow @Handle / Channel` and `Paste YouTube URL (Official Audio Lookup)`.
  - Remove duplicate `+ Follow Channel` button from banner and inline input from main screen.
- **YouTube-style shelves + paginated grid:**
  1. `🎧 Available Offline (Official Audio Match)`
  2. `🔥 Trending Knowledge`
  3. `🧠 Deep Dives (20m+)`
  4. `📚 Book Companion Videos`
  5. `📡 From Channels You Follow`
  6. `✨ Because You Listened To...`
  7. `🕒 Watch Later / Continue Learning`
- **Smarter Cards (`VideoKnowledgeCard.tsx`):**
  - Top-left badge:
    - Emerald `🎧 Offline Audio Ready` if `officialAudioMatch?.matched`
    - Neutral/Amber `▶ Online Only` otherwise
  - Bottom-left thumbnail pill: duration if available (`18:42`) + type (`Lecture` / `Essay` / `Explainer`).
  - Meta line: Channel • Published date • `Audio-Friendly 94%` (if score available).
  - Quick actions: Watch Later bookmark, `Find Official Audio`, Play Online.
- **Single filter toolbar:**
  - Chips: `All`, `🎧 Offline Ready`, `Long-form 20m+`, `Philosophy & Mindset`, `Science & Tech`, `History & Literature`, `Followed Channels`, `Watch Later`.
  - Sort: `Recommended (Algorithm)`, `Newest`, `Longest`, `Most Audio-Friendly`.
- **Pagination:** 30 per batch from cached pool; `Showing 30 of 180`; auto-append on scroll / Load More.
- **Responsive:** 2 cols mobile, 3 tablet, 4 desktop; compact list toggle.

---

## 4. Client-Side Auto-Updating Audio-Friendly Feed (100+ Videos)

### 4.1 Source Pool & Refresh Strategy (No Backend)
- **Bundled Seed Catalog:** `public/video-knowledge-seed.json` with **100+ curated audio-friendly YouTube videos** across seed channels (CrashCourse, Pursuit of Wonder, Academy of Ideas, TED-Ed, Kurzgesagt, OverSimplified, Veritasium, Wendover Productions, Philosophy Tube, Wisecrack, Extra Credits, History Matters, etc.).
- **Client Refresh:**
  - On startup and every 6 hours (checked via `idb` TTL): hydrate from seed + fetch latest videos for followed channels via:
    - **Keyless:** YouTube Atom RSS (`https://www.youtube.com/feeds/videos.xml?channel_id=...`) through `remoteFetch` / `BookTapeNative`.
    - **Optional:** YouTube Data API v3 `search.list` / `videos.list` if key exists in Settings.
  - Deduplicate by `videoId`, normalize fields, persist to `idb` store `video_knowledge_cache` with `fetchedAt`.
- **Pool targets:** minimum 100 items (target 180–300). Filter out Shorts (`durationSec && durationSec < 120`) and non-knowledge/music/gaming when duration is known.

### 4.2 Audio-Friendly Scoring with Keyless Fallback

```ts
// If full metadata (durationSec & likeCount) exists:
score =
  0.30 * normalizedLogViews(v.viewCount)
+ 0.20 * likeRatio(v.likeCount, v.viewCount)
+ 0.20 * durationFitScore(v.durationSec)      // peak 10–75 min; penalize < 4m
+ 0.15 * speechCentricKeywordScore(v.title + " " + v.descriptionSnippet)
+ 0.10 * recencyDecay(v.publishedAt)          // 180-day half-life + evergreen boost
+ 0.05 * channelAuthorityScore(v.channelId)
+ 0.25 * officialAudioMatchBonus(v)
+ 0.20 * userAffinityScore(v, localUserProfile)

// Graceful fallback when durationSec and/or likeCount are undefined (Atom RSS/oEmbed):
// 1. DO NOT filter out the video.
// 2. Skip durationFitScore and likeRatio.
// 3. Re-normalize remaining weights to sum to 1.0:
fallbackScore =
  0.35 * speechCentricKeywordScore(v.title + " " + v.descriptionSnippet)
+ 0.25 * recencyDecay(v.publishedAt)
+ 0.20 * channelAuthorityScore(v.channelId)
+ 0.20 * userAffinityScore(v, localUserProfile)
+ 0.30 * officialAudioMatchBonus(v) // clamp final score 0..100
Speech-centric keywords: lecture, philosophy, history, science, essay, explained, documentary, literature, psychology, book, summary, analysis, podcast, theory, economics, physics, biology, stoicism, ethics, politics, art.

Penalty keywords: shorts, trailer, teaser, music video, gameplay, reaction, unboxing, highlights, meme.

Duration filter: Only apply durationSec >= 240 && durationSec <= 7200 when durationSec is defined.

4.3 Client-Side Recommendation Flow (YouTube-Like)
Cold start: Balanced shelves from scored seed + RSS pool.

Warm user (idb store user_affinity):

Track topic clicks, channel opens, Watch Later saves, offline audio downloads, followed channels.

Re-rank cached pool locally on every feed load.

MMR diversity: Max 2 consecutive items from the same channel; mix topics across shelves.

Freshness: Cache TTL 6h in idb. If cache older than 12h, show subtle Updating feed... and refresh in background.

Never block UI on network: render cached pool immediately, then hydrate.

4.4 Data Schema
ts
export interface VideoKnowledgeItem {
  videoId: string;                 // 11-char YouTube ID
  title: string;
  channelId: string;
  channelTitle: string;
  descriptionSnippet: string;      // sanitized plain text
  publishedAt: string;             // ISO8601
  durationSec?: number;            // optional for RSS/oEmbed
  thumbnailUrl: string;            // https://i.ytimg.com/vi/{id}/hqdefault.jpg
  viewCount?: number;
  likeCount?: number;
  embeddable: boolean;
  topics: string[];
  audioFriendlyScore: number;      // 0..100
  shelves: string[];
  source: 'seed' | 'rss' | 'youtube_api';
  officialAudioMatch?: {
    matched: boolean;
    confidence: number;
    source: 'itunes' | 'archive' | 'rss' | 'podcast_index';
    feedUrl: string;
    episodeTitle?: string;
    enclosureUrl?: string;
    showTitle?: string;
    matchedAt: string;
  };
  onlineOnly: boolean;
  watchLater?: boolean;
}
4.5 IndexedDB (idb) Stores
Add/use existing idb database stores:

video_knowledge_cache — key videoId, value { item, fetchedAt }, TTL 6h.

official_audio_lookups — key videoId, value OfficialAudioLookupResult, TTL 30d.

user_affinity — key 'profile', value { topicWeights, channelWeights, offlinePreference, updatedAt }.

video_knowledge_meta — key 'feed', value { updatedAt, totalPoolSize, seedVersion }.

5. Official Audio Lookup Pipeline (Client-Side)
5.1 Default Providers (Keyless)
Apple iTunes Search API (https://itunes.apple.com/search?term=...&entity=podcastEpisode and entity=podcast) — keyless.

Archive.org Advanced Search (https://archive.org/advancedsearch.php) — keyless, already used by BookTape.

Optional Podcast Index — only if user configured key/secret or proxy in Settings; otherwise skip.

Direct publisher RSS — if matched podcast feedUrl is returned, parse <enclosure url="..." type="audio/..."> via remoteFetch.

5.2 Flow
text
User pastes YouTube URL/ID OR taps "Find Official Audio" on card
        │
        ▼
1. Validate 11-char video ID: /^[a-zA-Z0-9_-]{11}$/
        │
        ▼
2. Get metadata (ONLY metadata):
   - Use cached VideoKnowledgeItem if present
   - Else fetch via YouTube oEmbed (https://www.youtube.com/oembed?url=...&format=json) or YouTube Data API v3 if key set
        │
        ▼
3. Build queries:
   - "{videoTitle} {channelTitle}"
   - channelTitle
   - cleaned videoTitle (strip "Official Video", "Part 1", "Full Episode", "HD", "4K")
        │
        ▼
4. Search iTunes Search API + Archive.org (and Podcast Index if configured)
        │
        ▼
5. Score match:
   - If both durations exist: confidence = 0.55*titleSim + 0.25*creatorSim + 0.20*durationCloseness
   - If duration missing: confidence = 0.70*titleSim + 0.30*creatorSim
   - Accept only if confidence >= 0.72 AND enclosureUrl starts with https:// and audio MIME
        │
        ├── MATCH FOUND:
        │     Show Match Sheet: "Official audio found: {showTitle} ({source})"
        │     Buttons: [Download for Offline] [Play Online on YouTube] [Not a match]
        │     Download → existing podcast offline download manifest + OPFS/MediaStore commit
        │
        └── NO MATCH:
              Show `Online Only — no official audio feed found`
              + youtube-nocookie.com IFrame embed (16:9)
              + deep links: YouTube Premium, YouTube Music, Apple Podcasts, Spotify
5.3 Matching & Caching Rules
Normalize strings: lowercase, strip punctuation, remove (Official Video), (Part 1), Full Episode, HD, 4K, channel suffixes.

Require enclosureUrl https:// and MIME audio/mpeg, audio/mp4, audio/x-m4a, or RSS enclosure parsed to valid audio URL.

If durations both exist and differ > 35%, reject unless normalized titles match exactly.

Cache result in idb official_audio_lookups for 30 days.

Never auto-download without explicit tap (Download for Offline).

Attribution on downloaded item: Matched from official feed: {showTitle} · {feedDomain}.

5.4 Client Service Types
ts
export interface OfficialAudioLookupResult {
  video: {
    videoId: string;
    title: string;
    channelTitle: string;
    durationSec?: number;
    embedUrl: string; // https://www.youtube-nocookie.com/embed/{id}
  };
  match: null | {
    confidence: number;
    source: 'itunes' | 'archive' | 'rss' | 'podcast_index';
    showTitle: string;
    episodeTitle: string;
    feedUrl: string;
    enclosureUrl: string;
    durationSec?: number;
    attribution: string;
  };
  onlineOnly: boolean;
  deepLinks: {
    youtubePremium: string;
    youtubeMusic: string;
    applePodcasts?: string;
    spotify?: string;
  };
}

export interface VideoKnowledgeFeedResponse {
  items: VideoKnowledgeItem[];
  shelves: Record<string, VideoKnowledgeItem[]>;
  page: number;
  hasMore: boolean;
  totalPoolSize: number;
  updatedAt: string;
}
6. Frontend Implementation Plan (2 Passes)
Pass A — Rename + UI Redesign + Seed/RSS Feed + idb Ranker
Rename all Video Essays strings/state/tests to Video Knowledge.

Update HomePage.tsx / Discover tab:

Remove Atom RSS jargon banner and duplicate Follow Channel button/input.

Add status pill, shelves, single filter toolbar, sort dropdown.

Add + Add Channel or URL button opening modal sheet.

Add public/video-knowledge-seed.json (100+ curated items, valid 11-char video IDs, channel metadata, topics).

Implement videoKnowledgeFeedService.ts:

Load seed + idb cache.

Fetch followed-channel Atom RSS via remoteFetch/BookTapeNative.

Optional YouTube Data API v3 if key in Settings.

Implement videoKnowledgeRanker.ts with fallback scoring + MMR diversity + user_affinity updates.

Build VideoKnowledgeCard.tsx with Offline Audio Ready / Online Only badges and actions.

Verify: npm run typecheck && npm run lint && npm test.

Pass B — Official Audio Lookup + Offline Download Hook
Build OfficialAudioLookupModal.tsx triggered by + Add Channel or URL → Paste URL, or card Find Official Audio.

Implement officialAudioLookupService.ts using iTunes Search API + Archive.org (keyless default); optional Podcast Index only if configured.

Implement fuzzy matcher with duration-optional confidence formula and idb cache (30d TTL).

Wire Download for Offline to existing podcast offline download manifest + OPFS/MediaStore export.

Online-only state: render youtube-nocookie.com/embed/{videoId} + deep links.

Verify: npm run typecheck && npm run lint && npm test.

7. Acceptance Criteria
□ Tab renamed to Video Knowledge everywhere; no leftover Video Essays strings.
□ Default screen loads >= 100 videos from bundled seed + cached/RSS refresh with no user input.
□ Feed shows status pill (Knowledge Feed · Updated ...) and paginates 30 per batch.
□ Duplicate Follow Channel UI and Atom RSS jargon banner removed; manual entry lives in + Add Channel or URL modal.
□ Keyless RSS/oEmbed items without durationSec/likeCount are not dropped and rank via fallback score.
□ Find Official Audio / URL paste runs lookup via iTunes + Archive.org by default; match confidence >= 0.72 shows match sheet; Download for Offline adds audio to offline library via existing podcast pipeline.
□ No match shows Online Only, plays via youtube-nocookie.com, and offers deep links.
□ All caches/persistence use existing idb + OPFS; no SQLite, MMKV, or backend server introduced.
□ No yt-dlp / scraper / stream extraction anywhere.
□ Matched audio plays offline in airplane mode and survives restart.

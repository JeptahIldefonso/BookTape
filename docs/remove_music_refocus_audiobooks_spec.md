# REMOVE_MUSIC_AND_REFOCUS_AUDIOBOOKS.md

> **Goal:** Fully and cleanly remove the Music feature (zero dead code, zero orphaned types/files/tests) and refocus BookTape strictly on **Audiobooks** + **Audio-Friendly YouTube Video Knowledge**.

---

## Pass 1: Complete & Clean Removal of Music Feature (Zero Dead Code)

### 1.1 Types & Data Contracts (`src/types/media.ts` + IndexedDB)
- Remove `'music'` from all category/mediaType unions (`MediaCategory`, `LibraryFilter`, `DiscoverCategory`, etc.).
- Keep only spoken-word / knowledge types: `'audiobook' | 'podcast' | 'video_knowledge'`.
- Add a clean one-time IndexedDB migration/normalizer on load: if any legacy saved `LibraryItem` in IndexedDB has `category === 'music'`, transparently map it to `'audiobook'` so existing local user data never breaks.

### 1.2 Pure Utilities & Logic (`src/lib/`)
- **Delete `src/lib/shuffle.ts`** (and any song-shuffle / repeat-one-song logic that contradicts linear chapter-based audiobook playback).
- **Refactor `src/lib/classifier.ts` → `src/lib/audiobook-classifier.ts`:** Remove all heuristics that try to guess "is this a song vs. audiobook?". Treat all imported audio files/ZIPs as Audiobooks (grouped by folder/ZIP/album into ordered chapters via natural numeric sorting).
- **Clean `src/lib/filters.ts`:** Remove all `music` filter branches, `Music` category pills, and music-only sort options.

### 1.3 Stores & Player (`src/stores/player.ts`, `src/stores/library.ts`)
- Remove `shuffleEnabled`, `toggleShuffle`, `repeatMode: 'one' | 'all'` (music-player controls) from `player.ts`.
- Keep strictly audiobook-native playback controls:
  - Sequential chapter auto-advance
  - `-15s` / `+30s` skip
  - Playback speed (`0.75x` – `2.5x`, persisted per book or globally)
  - Sleep Timer (`Off`, `15m`, `30m`, `45m`, `60m`, `End of Chapter`) evaluated inside `timeupdate`

### 1.4 UI & Pages (`src/pages/`, `src/components/`)
- **`HomePage.tsx` & `Discover`:** Remove the `Music` top filter chip and any music-specific empty states or copy.
- **`LibraryPage.tsx` & `SearchPage.tsx`:** Remove `Music` tabs/filters; default strictly to **Audiobooks**, **Podcasts**, and **Video Knowledge**.
- **`PlayerBar` / `NowPlayingSheet`:** Remove Shuffle and Repeat-Track buttons; replace that space with **Chapter List**, **Add Bookmark**, **Speed**, and **Sleep Timer**.
- **Dead-Code Sweep:** Search the entire repo (`src/`, `tests/`, `e2e/`, `docs/`) for `music`, `shuffle`, `song`, `tracklist` (excluding the `music-metadata` npm package import). Delete every unused component, helper, CSS token, and test.

### 1.5 Pass 1 Verification Gate
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.
- Confirm zero TypeScript errors, zero unused-export warnings, and zero leftover `Music` UI strings. Commit before starting Pass 2.

---

## Pass 2: Audiobook + Audio-Friendly Video Knowledge Upgrades

### 2.1 Audiobook-First Upgrades
- **Chapter Bookmarks & Quick Notes (IndexedDB):**
  - Allow tapping **"Bookmark"** in the Now Playing sheet to save `{ id, bookId, chapterId, positionSec, note, createdAt }`.
  - Display saved bookmarks inside `BookDetailPage.tsx` so tapping any bookmark jumps straight to that exact chapter and timestamp.
- **Per-Book Speed & Smart Resume Rewind:**
  - Remember playback speed per audiobook (falling back to global default).
  - Add an optional **Smart Resume** setting (default ON): when resuming an audiobook after >10 minutes paused, automatically rewind `5 seconds` so the listener catches the context of the sentence.
- **Book Progress & Remaining Time:**
  - Display **total time remaining** (adjusted for current playback speed, e.g., `2h 14m left at 1.5x`) and chapter completion checkmarks on `BookDetailPage.tsx` and `HomePage.tsx` Continue Listening cards.

### 2.2 Audio-Friendly YouTube Video Knowledge Upgrades
- **Unified Discovery:** Keep **Video Knowledge** focused strictly on audio-friendly long-form content (philosophy, lectures, documentaries, science explainers, book summaries) using the client-side scoring + MMR diversity ranker (`max 2 consecutive per channel`, excluding Shorts `< 120s` when duration is known, and graceful keyless Atom RSS scoring fallback when duration/likes are absent).
- **Book Companion Link:** On any Audiobook detail page (`BookDetailPage.tsx`), add a compact **"Find Video Summaries & Discussions"** button that jumps to `Video Knowledge` pre-filtered with `{book.title} {book.author} summary analysis` (cached in `idb`).
- **Official Audio Lookup:** Keep the 1-tap **"Find Official Audio"** lookup (Apple iTunes Search + Archive.org default) so matched creators can be downloaded offline into the Audiobook/Podcast library, while unmatched videos stay clearly badged **`Online Only`** via `youtube-nocookie.com`.

### 2.3 Pass 2 Verification Gate
- Add/update unit tests for:
  - Legacy `category: 'music'` → `'audiobook'` migration.
  - Bookmark save/jump/delete and Smart Resume 5-second rewind logic.
  - Speed-adjusted remaining time calculation.
  - Video Knowledge keyless scoring fallback and MMR channel diversity.
- Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`.
- Rebuild `BookTape.apk` (`npx cap sync android` + Gradle debug build) and report the final `git status` and test summary.
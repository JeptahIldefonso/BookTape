# 01 — Product Requirements & Scope (Books on Port)

## 1. Vision & Core Goal

**Books on Port** is a fast, installable, Spotify-familiar **audiobook and video podcast player PWA** that runs completely on the user's phone or computer. Users bring their own files (for example, free LibriVox `.zip` archives, chapter `.mp3`/`.m4a`/`.m4b` files, or `.mp4`/`.webm` video podcasts) downloaded from anywhere, import them with **zero lost or silently skipped chapters**, enjoy real audio-player ergonomics and Spotify-style filtering, and export books or chapters back out anytime.

## 2. Core User Loops (v1 — Local-First)

1. **Phone-Friendly Import & Zero-Drop Verification:**
   `Tap Import -> Pick .zip or Multi-Select Audio/Video in iOS/Android Files (or Drag-Drop on Desktop) -> Preview Detected Chapters, Cover, Author & Year (See Skipped/Unsupported Warnings) -> Confirm Transfer -> Atomic Write to OPFS`
2. **Spotify-Like Listening & Device Control:**
   `Continue Listening or Filter (Author / Year / Completed / Unfinished / Playlist) -> Play Audio or Video Podcast -> Lock Phone or Switch Tabs -> Auto-Next Chapter & Exact Resume Memory`
3. **Clean Export & Backup:**
   `Select Book or Chapter -> Export Single Audio File (iOS Share Sheet / Download) or Export Full Book as .zip (with cover + book.json progress backup)`

## 3. Supported Media Formats (v1 Locked Matrix)

| Category | Formats Supported in v1 | Behavior & Notes |
| :--- | :--- | :--- |
| **Archives** | `.zip` | Stream-unpacked in Web Worker; filters `__MACOSX/` & `._*`, extracts cover `.jpg`/`.png`, sorts chapters by ID3 track/disc → natural filename order |
| **Audiobook Audio** | `.mp3` (CBR recommended), `.m4a`, `.aac`, `.m4b` | One file per chapter supported out of the box; single-file `.m4b` files also extract embedded QuickTime/Nero chapter markers via `music-metadata` (`{ includeChapters: true }`) when present |
| **Video Podcasts** | `.mp4`, `.m4v`, `.webm` | Played in persistent `<video playsInline>` inside Now Playing (with optional Picture-in-Picture and continuous playback when collapsed to mini-player) |
| **Flagged Unsupported** | `.ogg`, `.aax`/`.aa` (DRM), corrupted files | Explicitly surfaced in **Import Preview** with a clear reason (`.ogg` lacks reliable pre-18.4 iOS & Files support; DRM `.aax` cannot be decoded in browsers)—never silently dropped |

## 4. Library Organization & Filtering (v1)

- **Smart Progress Statuses:**
  - **Continue Listening ("Where to continue"):** Shows current chapter, timestamp, remaining time, and 1-tap resume.
  - **Unfinished / Left Off:** Started books/episodes not yet marked finished.
  - **Completed:** Auto-marked at final chapter end (e.g., `>= 98%` of final chapter) or manually toggled ("Mark Complete / Reset").
  - **Not Started:** Imported books with `0` seconds played.
- **Browse & Filter Dimensions:**
  - **By Media Type:** `All` · `Audiobooks` · `Podcasts / Video`
  - **By Author / Creator:** Grouped author directory + filter chips
  - **By Year:** Extracted from ID3/MP4 release tag or editable during Import Preview
  - **Custom Playlists:** User-created playlists mixing chapters, books, or podcast episodes with custom order and auto-next queue

## 5. Explicit Non-Goals for v1 (Zero Contradictions)

> [!IMPORTANT]
> Do NOT implement these in v1:
> - **No `/admin` portal, admin login, or server-hosted ready-to-use audiobook library** (removed from v1 so everything stays strictly client-first and contradiction-free).
> - **No backend API server, SQLite DB, or cloud object storage (R2/S3).**
> - **No user accounts or cross-device cloud sync** (users move libraries via `.zip` export/import).
> - **No server-side or WASM `ffmpeg` audio transcoding** in v1.
> - **No Audible DRM (`.aax`) stripping or decryption.**

## 6. Reserved Future Extension Slot (v2+: Ready-to-Use Library)

To allow adding a curated or public-domain ready-to-use catalog (e.g., hosted LibriVox feeds or personal cloud library) in **v2** without rewriting the player or OPFS store:
- Every `LibraryItem` carries `sourceType: 'local_import' | 'remote_catalog'` (v1 only creates `'local_import'`).
- Playback resolves media through an abstract `MediaSourceResolver` (`src/lib/player/source-resolver.ts`). In v1 it reads local OPFS files; in v2 a remote source adapter can stream URLs and cache chapters into the same OPFS path transparently.

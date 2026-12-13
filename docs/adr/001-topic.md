# ADR 001: Client-First Import/Export PWA with Worker OPFS & Reserved v2 Catalog Slot

- **Status:** Accepted (Updated from initial server draft)
- **Date:** 2026-12-13

## Context

In v1, **Books on Port** needs a fast, reliable, Spotify-familiar experience for audiobooks and video podcasts where users import their own files (`.zip` archives, `.mp3`, `.m4a`, `.m4b`, `.aac`, `.mp4`, `.webm`), organize and filter them effortlessly, play offline reliably on phones, and export books/chapters cleanly. Hosting an `/admin` upload server, database, and third-party/user audio files introduced unnecessary security, egress, and copyright exposure for v1.

## Decisions

1. **100% Client-First Static PWA (No `/admin` or Backend Server in v1):** Built with `Vite + React 19 + TypeScript + Tailwind CSS v4 + Zustand` and `vite-plugin-pwa` (`registerType: 'prompt'`).
2. **Dedicated Web Worker + OPFS `SyncAccessHandle`:** All `.zip` streaming (`@zip.js/zip.js` `BlobReader` / `ZipWriter`) and OPFS writes/reads run in a Dedicated Web Worker using `createSyncAccessHandle()` (avoiding main-thread OOM crashes and iOS 17–18 `createWritable()` failures).
3. **Structured Client State in IndexedDB (`idb`):** Stores `LibraryItem`, `TrackChapter`, `Playlist`, and `PlaybackProgress`, leaving OPFS strictly for binary files (with real file extensions + stored `mimeType`).
4. **Reserved Extension Slot for v2:** `LibraryItem.sourceType` (`BookSourceType`), `TrackChapter.source` (`MediaSourceRef`: `'opfs' | 'remote'`), and `MediaSourceResolver` preserve an additive seam for a future hosted catalog (e.g., Hono + Cloudflare R2 `$0`-egress + D1/SQLite) without rewriting the player or offline storage.

## Consequences & Tradeoffs

- **Pros:**
  - Zero server costs, zero SQLite/WAL concurrency bugs, zero upload/auth/CSRF/DMCA attack surface in v1.
  - Full zero-drop import validation and portable `.zip` (`book.json`) export across devices.
- **Tradeoffs / Mitigations:**
  - Browser storage is device-local (no automatic cloud sync) and iOS WebKit requires specific workarounds (loop-and-swap lock-screen auto-next, `timeupdate` sleep timer, Share Sheet file export, Screen Wake Lock + Private Browsing fallback banner), all documented in [02 — Architecture & Risks](../02-Architecture-and-Risks.md) and verified in [06 — Verification & QA](../06-Verification-and-QA.md).

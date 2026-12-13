 t# 05 — Vertical-Slice Execution Plan

> Execute **one slice at a time**. Every slice must compile, pass automated tests, and be committed before starting the next. Reference [03 — Data Contracts](../03-Data-Contracts.md) and [CLAUDE.md](../../CLAUDE.md).

---

## Slice 0: Workspace, Strict Tooling & PWA Shell
- [x] Initialize `Vite + React + TypeScript` project with `tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`).
- [x] Configure Tailwind CSS v4 (`@tailwindcss/vite` CSS-first `@import "tailwindcss"` + `@theme` dark Spotify-familiar tokens `#121212`, `#181818`, `#282828`, `#1DB954`), `zustand`, and `lucide-react`.
- [x] Configure `vite-plugin-pwa` with `registerType: 'prompt'`, `navigateFallbackDenylist: [/^\/api\//]`, manifest, and non-disruptive update toast UI.
- [x] Configure ESLint, Vitest, and Playwright; create `src/types/media.ts` from [03 — Data Contracts](../03-Data-Contracts.md).
- [x] **Exit Gate:** `npm run typecheck && npm run lint && npm test` pass cleanly; empty shell loads on mobile (`390x844`) and desktop (`1280x800`).

## Slice 1: IndexedDB Repositories & Dedicated Web Worker OPFS
- [x] Implement IndexedDB schema (`items`, `chapters`, `playlists`, `progress`) via `idb` in `src/lib/storage/db.ts`.
- [x] Implement Dedicated Web Worker (`src/workers/media-worker.ts`) using **`createSyncAccessHandle()`** for OPFS writes/reads (preserving file extensions, writing via `.part`, cleaning up on abort/error).
- [x] Implement storage capability detector (`detectStorageCapabilities()`) catching Safari Private Browsing / embedded WebView limitations + calling `navigator.storage.persist()` + `navigator.storage.estimate()`.
- [x] **Exit Gate:** Vitest suites verify IndexedDB CRUD/indexes, capability detection fallback, and `.part` atomic commit/cleanup logic.

## Slice 2: Zero-Drop Format Detection, ZIP Streaming & Atomic Import
- [x] Implement `src/lib/import/classifier.ts` (junk filter for `__MACOSX/`, `._*`, `.DS_Store`; audio/video vs cover image vs explicit `.ogg`/`.aax` unsupported reporting; natural numeric sorting).
- [x] Integrate `@zip.js/zip.js` (`BlobReader` with `uncompressedSize` zip-bomb ceiling), `music-metadata` `parseBlob()` (`duration: false` first, fallback `duration: true` when missing; `includeChapters: true`), and `OffscreenCanvas` `512x512` `image/jpeg` (`0.82`) cover resizing inside `media-worker.ts`.
- [x] Build phone-adapted **Import Modal** (`<input type="file" multiple>` for iOS/Android Files + desktop drag-drop), **Import Preview** (editable Title/Author/Year/MediaCategory, chapter reorder, skipped-file disclosure), duplicate-merge check, Screen Wake Lock (`navigator.wakeLock`), and partial-failure chapter retry.
- [x] **Exit Gate:** Vitest tests on real `.zip` and `.mp3`/`.mp4` fixtures prove zero dropped chapters, accurate natural ordering, explicit unsupported disclosures, and atomic IndexedDB commit.

## Slice 3: Spotify-Familiar Library, Smart Filters & Custom Playlists
- [x] Build responsive `AppShell` (Mobile 3-tab bottom bar + Desktop sidebar) matching [04 — UX & Design Spec](../04-UX-and-Design-Spec.md).
- [x] Build `Home` (`Continue Listening`, Recently Imported, Unfinished, Completed), `Search` (instant title/author/year/chapter filtering), and `Library` (`Audiobooks` / `Podcasts & Video`, `Continue` / `Unfinished` / `Completed` / `Not Started`, `Author` & `Year` selectors, storage meter).
- [x] Build `Playlists` (`/playlists`) and `Book/Show Detail` (`/book/:id`) with chapter list, completion toggle, and add-to-playlist actions.
- [x] **Exit Gate:** Playwright desktop & mobile viewport tests confirm filtering (`author`, `year`, `completed`, `unfinished`), playlist creation, and zero horizontal overflow.

## Slice 4: Unified Audio/Video Player, Lock-Screen Auto-Next & Device Sync
- [x] Implement `MediaSourceResolver` (`source.kind === 'opfs'` reading typed Blob URLs via `file.slice(0, file.size, mimeType)` without `#t=` fragments; `source.kind === 'remote'` reserved for v2).
- [x] Build `PlayerProvider` + Zustand transient `store.subscribe()` scrubber refs holding one persistent `<video playsInline>`/`<audio>` element (no `AudioContext`) with native `play`/`pause`/`ended`/`error` event binding as UI truth, PiP toggle for video podcasts, and seamless mini-player collapse.
- [x] Implement iOS lock-screen **loop-and-swap** auto-next progression, `timeupdate`-evaluated `sleepEndsAt` sleep timer, throttled progress saves + auto-mark complete (`>= 98%` of final chapter), and `navigator.mediaSession` (`setPositionState()` + skip handlers inside `playing`).
- [x] **Exit Gate:** Vitest verifies sleep-timer math, completion transitions, and source resolver; Playwright verifies progress survives navigation and reload, and video collapses cleanly to mini-player.

## Slice 5: Clean Device Export & Airplane-Mode E2E Verification
- [x] Implement single-chapter export (`navigator.canShare?.({ files })` → `navigator.share({ files })` on iOS PWAs, `<a download>` on Desktop/Android).
- [x] Implement streaming `.zip` book export via Worker `@zip.js/zip.js` `ZipWriter` (verifying `level: 0` store-mode `.d.ts` options) bundling chapters, cover art, and a portable `book.json` manifest (and test re-importing exported `.zip` cleanly!).
- [x] Add Playwright end-to-end offline test (`import fixture ZIP -> switch context.setOffline(true) -> reload PWA -> verify playback & filtering`).
- [ ] Complete physical iPhone & Android QA checklist in [06 — Verification & QA](../06-Verification-and-QA.md).

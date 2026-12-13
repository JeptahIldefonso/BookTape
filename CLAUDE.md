# CLAUDE.md — BookTape Agent Rulebook

> Read [docs/00-Dashboard.md](docs/00-Dashboard.md) and [docs/03-Data-Contracts.md](docs/03-Data-Contracts.md) before writing feature code. Execute [docs/plans/05-Execution-Plan.md](docs/plans/05-Execution-Plan.md) one slice at a time.

## 1. Tech Stack & Commands

- **Architecture:** 100% client-first static PWA in v1 (no `/admin`, no backend server, no database server). Future remote library support is isolated behind `BookSourceType` (`'local_import' | 'remote_catalog'`) and `MediaSourceResolver`.
- **Frontend:** Vite + React 19 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) + Zustand + Lucide icons
- **Storage & Workers:** Dedicated Web Worker + OPFS (`FileSystemSyncAccessHandle`) + IndexedDB (`idb`) + `@zip.js/zip.js` + `music-metadata` + `OffscreenCanvas` (`image/jpeg`)
- **PWA:** `vite-plugin-pwa` (`registerType: 'prompt'`)
- **Testing:** Vitest + Playwright

```bash
npm run dev          # Start Vite dev server
npm run build        # Build production static PWA bundle
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint across src and tests
npm test             # Vitest unit + Worker/storage tests
npm run test:e2e     # Playwright browser + offline E2E tests
```

## 2. Folder Structure

```text
BookTape/
├── .github/                      # GitHub Actions CI & PR template
├── docs/                         # Specs, contracts, UX, ADRs, plans
├── e2e/                          # Playwright browser & offline PWA E2E tests
├── public/                       # Static PWA icons (PNG + SVG)
├── src/
│   ├── components/               # Domain-grouped UI (import, layout, library, player, pwa, storage, theme)
│   ├── lib/                      # Pure utilities (classifier, filters, shuffle, sleep-timer, storage)
│   ├── pages/                    # Page views (Home, Search, BookDetail, Library, Playlists, Settings)
│   ├── stores/                   # Zustand state (library, player, pwa, theme)
│   ├── types/                    # Canonical TS domain contracts (single source of truth)
│   └── workers/                  # Dedicated Web Worker for ZIP streaming + OPFS SyncAccessHandle
├── tests/                        # Vitest unit, Worker, storage, and UI regression tests
├── .env.example                  # Optional Vite build flags template
├── .gitignore                    # Repo hygiene & local media/editor ignores
├── CLAUDE.md                     # This rulebook
└── README.md                     # Project overview & setup
```

## 3. Non-Negotiable Rules (Guardrails)

1. **Single Contract Source:** Define `LibraryItem`, `TrackChapter`, `Playlist`, `ImportReport`, and `PlaybackProgress` only in `src/types/media.ts`. Never duplicate domain interfaces across components or workers.
2. **OPFS Writes in Worker Only:** Never use `FileSystemFileHandle.createWritable()` (unsupported on iOS 17–18). All OPFS binary writes and reads for imports/exports must go through the Dedicated Web Worker using `createSyncAccessHandle()` (with graceful banner fallback when OPFS is unavailable in Safari Private Browsing or embedded WebViews).
3. **Never Buffer Whole ZIPs or Unbounded Entries in RAM:** Large `.zip` imports and exports must stream entry-by-entry via `@zip.js/zip.js` `BlobReader` / `ZipWriter` inside the Worker (never `Uint8ArrayWriter` on large/untrusted ZIPs, enforce an `uncompressedSize` zip-bomb ceiling, and verify `level: 0` store options against installed `.d.ts` types). Keep `music-metadata` `parseBlob()` lazy (`duration: false` first, fallback `duration: true` only when header duration is missing) and downscale covers to `image/jpeg` (`0.82` quality)—never `image/webp`, which Safari silently falls back to uncompressed PNG.
4. **Keep Extensions & Typed Blob URLs:** Every OPFS `source.path` must retain its real extension (e.g., `books/{itemId}/{chapterId}.mp3`) and store `mimeType`. Always re-tag `file.slice(0, file.size, chapter.mimeType)` before `URL.createObjectURL()`, revoke stale URLs on chapter change, and never append `#t=` media fragments to Blob URLs on Safari.
5. **Atomic Import Verification:** Never mark a book/chapter `ready` in IndexedDB until the Worker confirms `bytesWritten === expectedSize` and non-corrupt metadata. Surface skipped/junk/unsupported files explicitly in `ImportReport`—never silently drop user files.
6. **WebKit-Safe Media Playback & 60 FPS Scrubbing:** Keep one persistent `<video playsInline>`/`<audio>` playback element mounted across route changes (never route through `AudioContext`); drive continuous scrubber/timer DOM updates via **Zustand transient `store.subscribe()` refs** (never top-level React Context state on `timeupdate`); never use `setTimeout` for the sleep timer (evaluate `sleepEndsAt` inside `timeupdate`); bind native `play`/`pause`/`ended`/`error` events as UI truth; re-register `navigator.mediaSession` inside `playing`.
7. **PWA Update Safety:** Configure `vite-plugin-pwa` with `registerType: 'prompt'` (and `navigateFallbackDenylist: [/^\/api\//]`) so updates wait for user confirmation instead of reloading mid-chapter.
8. **Tailwind v4 CSS-First Only (No v3 Drift):** Use `@import "tailwindcss"` and CSS `@theme` tokens via `@tailwindcss/vite`. Never create `tailwind.config.*` or use deprecated v3 syntax (`bg-opacity-*`, `bg-[--var]`, `@screen`).
9. **Zero Scope Creep:** Do not build `/admin`, server APIs, user accounts, or DRM decoders in v1 (see [docs/01-Prd-and-Scope.md](docs/01-Prd-and-Scope.md)).

## 4. Coding Style

- **TypeScript Strict:** `strict: true`, `noUncheckedIndexedAccess: true`. Zero `any`, zero `@ts-ignore`.
- **Lean & Direct:** Keep functions small and single-purpose with shallow nesting. Avoid boilerplate wrappers or unnecessary prose.
- **Non-Obvious Comments Only:** Comment *why* a WebKit/PWA workaround exists (e.g., iOS lock-screen loop-and-swap), never *what* obvious code does.
- **Touch & Device Ergonomics:** Mobile touch targets `>= 44x44px`; keep mini-player and video/audio state unbroken across navigation.

## 5. Verification Gate (Definition of Done)

- Write tests for import junk-filtering, natural sorting, duplicate detection, metadata/chapter parsing, OPFS Worker transfers, progress persistence, and library filters.
- Never claim a task or slice complete without running `npm run typecheck`, `npm run lint`, and relevant `npm test` / `npm run test:e2e` commands after your final edit and observing zero errors.

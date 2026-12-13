# Books on Port

An installable, Spotify-familiar **audiobook & video podcast PWA** built for reliable phone and desktop playback. In v1, **Books on Port** runs 100% locally on your device: import your own `.zip` archives, audiobook files (`.mp3`, `.m4a`, `.m4b`, `.aac`), or podcast videos (`.mp4`, `.webm`), organize chapters cleanly with zero dropped files, listen offline anywhere, and export books or chapters back out anytime.

> **No Backend Required in v1:** There is no `/admin` portal or pre-loaded server catalog in v1—users import their own public-domain (e.g., LibriVox) or personal files directly on their device. A clean `BookSourceType` + `MediaSourceResolver` extension slot is reserved for a future ready-to-use remote library in v2.

## Core Capabilities

- **Zero-Drop Import & Format Detection:** Import `.zip` archives or multi-selected audio/video files on phone or desktop. A Dedicated Web Worker scans every entry, filters macOS/junk files (`__MACOSX/`, `._*`), surfaces unsupported/DRM files explicitly so nothing is silently skipped, sorts chapters naturally, extracts cover art & metadata (`title`, `author`, `year`, `duration`), and transfers bytes atomically into **OPFS**.
- **Spotify-Familiar Player + Video Podcasts:** Dark, mobile-first layout with a persistent mini-player, expandable Now Playing sheet (including inline video playback & Picture-in-Picture for video podcasts), `-15s / +30s` jump, speed (`0.75x–2.5x`), sleep timer, auto-next chapter/queue progression, and `navigator.mediaSession` lock-screen & Bluetooth controls.
- **Smart Library & Filtering:** Filter and organize by **Continue Listening**, **Completed**, **Unfinished / Left Off**, **Author**, **Release Year**, **Media Type** (Audiobooks vs. Podcasts/Video), and **Custom Playlists**.
- **Clean Device Export:** Export single chapters/episodes (iOS Share Sheet → Save to Files, or direct download on Desktop/Android) or re-pack an entire book + metadata (`book.json`) into a `.zip` backup.

## Tech Stack (v1 Client-First Static PWA)

- **App Framework:** Vite + React 19 + TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) + Tailwind CSS v4 + Zustand
- **Offline Storage:** OPFS via Dedicated Web Worker (`createSyncAccessHandle()`) for media bytes + IndexedDB (`idb`) for library metadata, playlists, and progress
- **Media & Archive Processing:** `@zip.js/zip.js` (streaming Worker ZIP read/write) + `music-metadata` (lazy browser tag/duration/cover parsing) + `OffscreenCanvas` (JPEG cover thumbnails)
- **PWA:** `vite-plugin-pwa` (Workbox `registerType: 'prompt'` so updates never kill active playback)
- **Testing:** Vitest (unit/Worker/storage logic) + Playwright (real browser, mobile viewport, and offline E2E)

## Prerequisites

- **Node.js:** v24+ (verified `v24.15.0`)
- **npm:** v11+ (verified `11.12.1`)
- **Git:** v2.5+

## Quickstart *(Planned Commands — Available After Slice 0 Scaffold)*

```bash
# 1. Install dependencies
npm install

# 2. Run local PWA dev server (static HTTPS/localhost)
npm run dev

# 3. Run full quality gates
npm run typecheck && npm run lint && npm test
```

## Environment Variables

**None required for v1.** Books on Port v1 is a static client-first PWA with zero backend secrets or database connections. Optional build flags (e.g., `VITE_APP_BASE_PATH`) are documented in [docs/02-Architecture-and-Risks.md](docs/02-Architecture-and-Risks.md).

## Documentation & Agent Guide

- **Obsidian Project Hub:** [docs/00-Dashboard.md](docs/00-Dashboard.md)
- **AI Coding-Agent Rulebook:** [CLAUDE.md](CLAUDE.md)
- **Product Spec & Non-Goals:** [docs/01-Prd-and-Scope.md](docs/01-Prd-and-Scope.md)
- **Architecture & WebKit Risks:** [docs/02-Architecture-and-Risks.md](docs/02-Architecture-and-Risks.md)
- **Data Contracts & Pipelines:** [docs/03-Data-Contracts.md](docs/03-Data-Contracts.md)
- **UX, Filtering & Player Spec:** [docs/04-UX-and-Design-Spec.md](docs/04-UX-and-Design-Spec.md)
- **Vertical-Slice Plan:** [docs/plans/05-Execution-Plan.md](docs/plans/05-Execution-Plan.md)
- **QA & Real-Phone Checklist:** [docs/06-Verification-and-QA.md](docs/06-Verification-and-QA.md)

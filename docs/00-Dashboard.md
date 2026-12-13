# Books on Port — Project Dashboard

> **Current Phase:** Pre-Code Planning Locked (Local-First Import/Export Pivot) — Ready for Slice 0  
> **Architecture (v1):** 100% Client-Side Static PWA → Dedicated Web Worker (`@zip.js/zip.js` + `music-metadata`) → **OPFS (`SyncAccessHandle`)** + **IndexedDB** → Spotify-Style Audio & Video Podcast Player  
> **Future Slot (v2):** Pluggable `BookSourceType` + `MediaSourceResolver` adapter reserved for ready-to-use remote audiobooks (no `/admin` or server in v1)

## Document Map

1. [01 — PRD & Scope](01-Prd-and-Scope.md) — Local import/export loops, supported formats, smart filters, v1 non-goals & v2 extension slot
2. [02 — Architecture & Risks](02-Architecture-and-Risks.md) — Worker/OPFS architecture, phone file-picker adaptation, and verified iOS/Android WebKit realities
3. [03 — Data Contracts](03-Data-Contracts.md) — Canonical `src/types/media.ts` contracts, zero-drop import pipeline, export pipeline, and state machines
4. [04 — UX & Design Spec](04-UX-and-Design-Spec.md) — Spotify-familiar shell, video podcast playback, author/year/progress filters, playlists & device controls
5. [05 — Execution Plan](plans/05-Execution-Plan.md) — Vertical-slice build sequence (`Slice 0` → `Slice 5`)
6. [06 — Verification & QA](06-Verification-and-QA.md) — Vitest, Playwright offline E2E, and mandatory physical-iPhone QA pass/fail checks
7. [07 — PC Desktop UI/UX Reference](07-PC-Desktop-UI-UX-Reference.md) — 3-panel desktop layout (`Library | Feed/Detail | Now Playing`), top search bar, right queue drawer, and Spotify-inspired desktop views
8. [08 — Mobile App UI/UX Reference](08-Mobile-App-UI-UX-Reference.md) — Zero-sidebar `< 768px` layout, transparent bottom bar, Quick Picks, Spotlight cards, and codebase mapping
9. [09 — Minimal Retro Aurora UI & Ambient Motion Reference](09-Aurora-Ambient-Motion-Spec.md) — GPU-safe Animated Mesh / Dynamic Ambient Blur & retro calm motion spec for desktop and mobile
10. [ADR 001 — Client-First PWA & OPFS](adr/001-topic.md) — Decision record removing backend/admin in v1 and locking Worker OPFS + static PWA

**Repo Root Guides:** [README](../README.md) · [CLAUDE.md](../CLAUDE.md)

---

## Pre-Code & Build Milestone Tracker

- [x] Pivoted v1 cleanly to Import/Export-only PWA (removed `/admin` & server contradictions)
- [x] Locked zero-drop `.zip`/audio/video-podcast pipeline, mobile WebKit fixes, and v2 remote-library extension slot
- [x] **Slice 0:** Vite + React 19 + TS strict + Tailwind v4 `@theme` tokens + Zustand + Vitest + Playwright + PWA `registerType: 'prompt'`
- [x] **Slice 1:** IndexedDB schema (`idb`) + Dedicated Web Worker OPFS (`createSyncAccessHandle()`) + capability detection
- [x] **Slice 2:** Zero-drop Import Inspector (`@zip.js/zip.js` + lazy `music-metadata` + JPEG cover resize), natural chapter sorting, duplicate checks & atomic transfer
- [x] **Slice 3:** Spotify-style Library UI, Author/Year/Completion/Type filters, Custom Playlists & Continue Listening
- [x] **Slice 4:** Persistent Audio + Video Podcast Player, Zustand transient scrubbers, iOS lock-screen loop-and-swap auto-next, `mediaSession`, `timeupdate` sleep timer
- [x] **Slice 5:** Single-file Share Sheet / Download & streaming `.zip` Book Export, Wake Lock, and Playwright offline E2E *(physical iPhone/Android QA pending user test)*

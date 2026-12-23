# 06 — Verification & QA Checklist

## 1. Automated Quality Gates (Required Before Any Slice Is Done)

Run from the repository root (`C:\Development\PROJECTS\BookOnTape`):

```bash
npm run typecheck   # Zero TypeScript errors (strict + noUncheckedIndexedAccess)
npm run lint        # Zero ESLint errors/warnings
npm test            # Vitest unit, import-classifier, Worker & storage tests
npm run test:e2e    # Playwright browser, mobile viewport & offline E2E suite
```

## 2. Automated Test Coverage Matrix

| Area | What Must Be Tested |
| :--- | :--- |
| **Zero-Drop Import Classifier** | Filters `__MACOSX/` and `._*`, sorts `ch1, ch2, ch10` naturally, flags `.ogg`/`.aax`/0-byte files explicitly in `ignoredOrUnsupported` without crashing |
| **Duplicate, Zip-Bomb & Cover Parser** | Rejects over-limit `uncompressedSize` ZIP entries; extracts ID3/MP4 `title`, `author`, `year`, `durationSec > 0` (`duration: false` fast-path + fallback), `.m4b` chapters, `image/jpeg` cover resize; detects `fingerprint` |
| **Atomic OPFS Transfer** | Writes via `.part` inside Worker `SyncAccessHandle`; aborts/quota errors clean `.part` without leaving partial chapters marked `ready` |
| **Typed Blob Playback & Scrubber** | `source.path` includes file extension; `READ_OPFS_FILE` re-tags `mimeType` without `#t=` fragments and revokes prior `ObjectURL`; Zustand transient scrubber avoids shell re-renders |
| **Smart Library Filters** | Filtering by `author`, `year`, `completed`, `in_progress`, `not_started`, and `mediaCategory` (`audiobook`, `podcast_audio`, `podcast_video`, `video_knowledge`) returns exact subsets |
| **Player & Sleep Timer** | `timeupdate` evaluates `sleepEndsAt` without `setTimeout`; native `pause`/`ended` events sync UI state; reload restores exact timestamp |
| **Round-Trip Export & Offline E2E** | Import fixture `.zip` -> `context.setOffline(true)` -> reload PWA -> play chapter -> export `.zip` & verify re-import |

## 3. Mandatory Physical-Device QA (Playwright WebKit Cannot Emulate Real iPhone)

### Physical iPhone (Safari + Installed Home-Screen PWA)
1. **Lock-Screen Chapter Auto-Advance:** Start Chapter 1, seek to `20s` before end, **lock the iPhone screen**, and verify Chapter 2 starts playing automatically with screen locked.
2. **Lock-Screen Sleep Timer:** Set a `1-minute` sleep timer, **lock the iPhone screen**, and verify playback actually pauses on schedule.
3. **Share Sheet Export:** Export a chapter inside the installed Home-Screen PWA and verify **iOS Share Sheet → Save to Files** saves a playable `.mp3`/`.m4a`/`.mp4` file cleanly.
4. **Mid-Import Screen Lock Recovery:** Start importing a large `.zip`, lock the iPhone halfway through, unlock, and verify clean recovery/retry rather than a frozen progress bar or corrupt book.
5. **Private Browsing & Phone File Picker:** Verify Safari Private Browsing shows the OPFS fallback warning banner, and normal Safari / Home-Screen PWA file picker opens **iOS Files** cleanly for `.zip`, `.mp3`, `.m4a`, `.m4b`, `.mp4`.
6. **AirPods & Video Podcast Check:** Play a video podcast, collapse to Mini-Player, remove AirPods / trigger audio interruption, and verify Play/Pause state stays synced.

### Physical Android (Chrome + Installed PWA)
- [ ] Install PWA to Home Screen, import a `.zip` audiobook + `.mp4` video podcast via Android Files picker.
- [ ] Enable **Airplane Mode**, force-close & reopen PWA, and confirm offline playback, library filters, lock-screen `mediaSession` skip buttons (`-15s/+30s`), and `.zip` export download all succeed.

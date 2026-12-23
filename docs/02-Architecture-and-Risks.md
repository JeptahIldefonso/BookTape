# 02 — System Architecture & Verified Technical Risks

## 1. Client-First Static PWA Architecture (v1)

```mermaid
flowchart TB
    User["Phone or Desktop Browser (Installable Static PWA)"]
    UI["React UI: Import Preview, Library Filters, Spotify Player"]
    Player["Persistent Media Element (audio/video playsInline + MediaSession)"]
    IDB["IndexedDB via idb (LibraryItems, Chapters, Progress)"]
    Worker["Dedicated Web Worker (zip.js + music-metadata + OffscreenCanvas)"]
    OPFS["OPFS via SyncAccessHandle (books/itemId/chapterId.ext)"]
    SW["Workbox Service Worker (App Shell Offline Cache, prompt updates)"]
    Future["v2 Reserved Slot: Remote Catalog BookSourceType (Not Built in v1)"]

    User --> UI
    UI <--> Player
    UI <--> IDB
    UI <--> Worker
    Worker <--> OPFS
    Player -->|Typed Blob URL via OPFS File| OPFS
    User <--> SW
    Future -.->|Reserved Interface Only| IDB
```

## 2. Build & Environment Variables

**v1 requires zero backend secrets or `.env` configuration to run.** Optional static build-time variables only:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `VITE_APP_NAME` | `Books on Port` | Display title in manifest/UI |
| `VITE_BASE_PATH` | `/` | Base URL path if hosted on a subpath (e.g., GitHub Pages) |

## 3. Phone Environment Adaptation (Why Importing Differs on Phones)

Phones do not expose a Windows-style file explorer or reliable drag-and-drop:
- **No Folder Picker on iOS:** iOS Safari does not support `<input webkitdirectory>`. Import triggers **`<input type="file" multiple>`**, which opens the native **iOS Files** app (iCloud Drive, On My iPhone, Chrome/Safari Downloads) and **Android File Picker**, allowing users to select a `.zip` archive OR multi-select audio/video files in one batch.
- **Broad iOS UTI-Safe `accept` String:** iOS Safari sometimes grays out `.m4b` or `.zip` files if `accept` is overly narrow; combine extensions and MIME types carefully (`accept=".zip,.mp3,.m4a,.m4b,.aac,.mp4,.m4v,.webm,audio/*,video/mp4,video/webm,application/zip,application/x-zip-compressed"`) and verify on real iPhone Safari.
- **Desktop Convenience:** Support drag-and-drop onto the Import dropzone alongside the same file picker button, plus a "Show Import Help for iPhone/Android" tip card explaining where Safari Downloads save `.zip` files.

## 4. Verified Browser, ZIP & Mobile WebKit Risks (Mitigations Mandatory)

| Risk Area | Verified Constraint | Mandatory Mitigation in Code |
| :--- | :--- | :--- |
| **Large `.zip` RAM & Zip-Bombs** | Reading a 400 MB `.zip` via `file.arrayBuffer()` or `Uint8ArrayWriter` crashes mobile tabs (OOM); untrusted deflate payloads can expand 1,000x. | Use `@zip.js/zip.js` `BlobReader` inside a **Dedicated Web Worker** with a per-entry `uncompressedSize` ceiling, streaming entries sequentially into OPFS. |
| **Slow VBR MP3 Header Scans** | `music-metadata` (audiobook ID3/M4B parsing only) `duration: true` scans entire large VBR MP3s and stalls imports. | Pass `parseBlob()` with `duration: false` first; fall back to `duration: true` only when header duration is missing. |
| **Safari Cover WebP → PNG Trap** | `OffscreenCanvas.convertToBlob({ type: 'image/webp' })` silently outputs giant uncompressed PNGs on Safari/iOS. | Resize covers to `512x512` **`image/jpeg`** (`0.82` quality), verify returned `blob.type`, and guard with `typeof OffscreenCanvas !== 'undefined'`. |
| **60 FPS Scrubber Re-Renders** | Storing `currentTime` in top-level React Context re-renders the UI shell 4–60x/sec during playback. | Keep player state in **Zustand** and update scrubber bar & timer text imperatively via `store.subscribe()` DOM refs. |
| **OPFS Compatibility Cliff** | `FileSystemFileHandle.createWritable()` fails on iOS 17–18 (only added in Safari 26). | Write & read OPFS strictly inside a Dedicated Web Worker using `createSyncAccessHandle()` (supported across Chrome 102+, Firefox 111+, and Safari 15.2+). |
| **Private Browsing & WebViews** | Safari Private Browsing disables OPFS; embedded in-app browsers (Messenger/IG) cap storage to ~15% disk. | Detect OPFS availability on startup; show a clear fallback banner instructing users to open in Safari/Chrome and **Add to Home Screen**. |
| **Typeless OPFS Blob & `#t=` Bug** | Extensionless OPFS files produce `file.type === ""` and `#t=` fragments fail Safari `<audio>` playback. | Always keep real extensions in `source.path` (`books/{itemId}/{chapterId}.mp3`), re-tag `file.slice(0, file.size, chapter.mimeType)` before `URL.createObjectURL()`, revoke old URLs, and never append `#t=`. |
| **iOS Lock-Screen Audio Cut** | Natural `ended` while iPhone is locked closes WebKit's audio session before Chapter 2 starts; `AudioContext` stops on lock. | Never route playback through `AudioContext`. Use a plain `<audio>`/`<video playsInline>` element and apply the **loop-and-swap** trick (`loop = true`, detect wrap / pre-resolved next chapter source, seek to `0`, `pause()`, swap `src`, `play()` inside one synchronous handler). |
| **Background Timer Throttling** | `setTimeout` / `setInterval` sleep timers drift or freeze when the phone screen locks. | Store an absolute `sleepEndsAt` timestamp (or `"end_of_chapter"` mode) and evaluate `Date.now() >= sleepEndsAt` inside the media element's `timeupdate` event. |
| **Mid-Import Screen Lock** | Locking an iPhone pauses JS and interrupts long `.zip` extraction. | Acquire `navigator.wakeLock?.request('screen')` during active import/export, display `"Keep screen open during transfer"`, and write via `.part` temp files so retries recover cleanly. |
| **iOS File Export Failure** | `<a download>` and `Content-Disposition` fail reliably inside standalone iOS Home-Screen PWAs. | Check `navigator.canShare?.({ files })` first on iOS PWA and export via `navigator.share({ files })` (Share Sheet → **Save to Files**); use `<a download>` on Desktop/Android. |
| **SW Auto-Reload Mid-Chapter** | Workbox `autoUpdate` / `skipWaiting()` can reload the page while someone is listening. | Configure `vite-plugin-pwa` with **`registerType: 'prompt'`** and show a quiet `"Update ready — Reload"` toast only when safe. |
| **iOS Storage Isolation & ITP** | Safari tab storage is isolated from Home-Screen PWA storage; ITP evicts Safari tab storage after 7 days of non-use. | Prompt iOS users to **Add to Home Screen** before importing large libraries, call `navigator.storage.persist()`, and display a live `navigator.storage.estimate()` meter. |

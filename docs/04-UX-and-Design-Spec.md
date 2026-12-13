# 04 — UX & Design Spec (Spotify-Familiar Audio & Video Player)

## 1. Layout Shell (Phone-First + Desktop)

### Mobile (`< 768px`)
- Full code-ready layout & screenshot reference: see [08 — Mobile App UI/UX Reference](08-Mobile-App-UI-UX-Reference.md).
- Scrollable main canvas respecting `env(safe-area-inset-bottom)` with global sticky `All | Music | Podcasts | Audiobooks` top bar (zero mobile sidebar).
- **Sticky Mini-Player** docked directly above the Bottom Navigation Bar whenever media is loaded (displays cover/video frame, title, chapter name, Play/Pause, `-15s` quick button, and progress hairline).
- **3-Tab Bottom Navigation:** `Home` · `Search` · `Library` (every interactive button `>= 44x44px`).
- **Expandable Full-Screen Now Playing Sheet:** Tapping the Mini-Player expands the full player (showing artwork or the inline `<video playsInline>` player for video podcasts); collapsing never interrupts playback because the underlying media element stays mounted in `PlayerProvider`.

### Desktop (`>= 768px`)
- Full 3-panel + top header + bottom transport spec: see [07 — PC Desktop UI/UX Reference](07-PC-Desktop-UI-UX-Reference.md).
- Fixed Left Sidebar (`Home`, `Search`, `Library`, `Playlists`, `Settings`, plus primary `+ Import` button).
- Scrollable Main Canvas with responsive grid & filter bar.
- Persistent Bottom Playback Bar (Cover/Thumbnail + Title/Chapter left, Scrubber + `Prev / -15s / Play-Pause / +30s / Next` center, Speed + Sleep Timer + Auto-Next + PiP + Volume right).

## 2. Screen Map & Smart Filtering

| Screen / Drawer | Purpose | Required Controls & Filters |
| :--- | :--- | :--- |
| **`/` (Home)** | Instant resume & shelves | **Continue Listening** ("Where to continue" cards showing chapter, time left, and progress bar), Recently Imported, Unfinished Shelf, Completed Shelf |
| **`/search`** | Fast local search | Instant filter across titles, authors, narrators, chapter names, and years |
| **`/library`** | Full catalog & filters | **Type pills:** `All`, `Audiobooks`, `Podcasts / Video` · **Progress pills:** `Continue`, `Unfinished`, `Completed`, `Not Started` · **Facet dropdowns:** `Author`, `Year` · **Storage meter** + Quick `Import` CTA |
| **`/playlists`** | Custom playlists | Create/rename/delete Spotify-style playlists; add chapters or podcast episodes; reorder tracks; Play Playlist with auto-next |
| **`/book/:id`** | Book / Show detail | Cover, author, year, total duration, completion badge (`Mark Complete / Reset`), primary **Play / Resume** button, **Export** menu (`Export .zip` or per-chapter export), and numbered chapter list with completion checkmarks & per-chapter durations |
| **Import Modal / Sheet** | Phone-friendly zero-drop import | Works via iOS/Android `<input type="file" multiple>` (`.zip`, `.mp3`, `.m4a`, `.m4b`, `.aac`, `.mp4`, `.m4v`, `.webm`) + Desktop drag-drop; shows **Import Preview** (`X Ready`, `Y Junk Ignored`, `Z Unsupported`), editable Title/Author/Year/Category, chapter reorder, duplicate-merge prompt, Screen Wake Lock notice, and per-chapter transfer progress |

## 3. Real Device Player Ergonomics

- **Unified Audio & Video Surface (60 FPS):** Single persistent media element inside `PlayerProvider` (no `AudioContext`). Drive continuous scrubber bar & elapsed-time DOM updates via **Zustand transient `store.subscribe()` refs** so `timeupdate` never re-renders library lists. Video podcasts render cleanly inside Now Playing + support **Picture-in-Picture (PiP)** where available while keeping audio playing smoothly when collapsed to Mini-Player.
- **Native Event Truth:** Bind `<audio>`/`<video>` `play`, `pause`, `ended`, and `error` events directly to player state so AirPods removal, Bluetooth disconnect, and incoming phone calls never desync the Play/Pause button.
- **Auto-Next Control:** Toggleable `Auto-Next Chapter / Queue` enabled by default, using the WebKit loop-and-swap strategy so Chapter 2 starts reliably when the phone screen is locked.
- **Jump & Speed Controls:** `-15s` / `+30s`, speed presets (`0.75x`, `1.0x`, `1.25x`, `1.5x`, `1.75x`, `2.0x`, `2.5x`) saved per item/globally.
- **Timestamp Sleep Timer:** `Off`, `15m`, `30m`, `45m`, `End of Chapter` evaluated inside `timeupdate` against `sleepEndsAt`.
- **Hardware Lock-Screen Controls:** `navigator.mediaSession` publishes cover artwork, title, chapter/episode title, `setPositionState()`, and binds `play`, `pause`, `seekbackward`, `seekforward`, `previoustrack`, `nexttrack`, and `seekto`.

## 4. Mandatory Edge-State Banners & Visual Tokens

- **Unsupported Environment Banner:** Detect Safari Private Browsing (OPFS disabled) or in-app WebViews and display a clear actionable notice (*"Open in Safari / Chrome and Add to Home Screen for offline storage"*).
- **iOS Home-Screen Prompt:** Gentle prompt for iOS Safari tab users before big imports explaining Home-Screen storage persistence.
- **Active Transfer Wake-Lock Notice:** While importing/exporting `.zip` files, display `"Keep screen open while transferring chapters"` alongside real-time `Chapter X of Y` progress.
- **Service Worker Update Toast (`registerType: 'prompt'`):** Non-blocking `"New app update available — Reload"` toast (never interrupts playback).
- **Palette:** `#121212` base, `#181818` elevated cards, `#282828` pills/hover, `#000000` bars, `#1DB954` primary accent, `#FFFFFF` / `#B3B3B3` text, `tabular-nums` on all timers.

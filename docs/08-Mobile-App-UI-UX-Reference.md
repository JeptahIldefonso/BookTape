# 08 — Mobile App UI/UX Frontend Reference (`< 768px`)

> **Scope:** Concrete, code-ready UI/UX reference for the **Mobile PWA (`< 768px`, Android/iOS portrait touch screens)** in **BookTape**, adapted strictly to our **Audiobook-first + Video Knowledge** domain (**Zero Music**). Historical layout screenshots in `docs/assets/mobile-app-reference/` are retained solely as visual spacing/proportion references.
>
> **Companion Specs:** [04 — UX & Design Spec](04-UX-and-Design-Spec.md) · [07 — PC Desktop UI/UX Reference](07-PC-Desktop-UI-UX-Reference.md) · [00 — Project Dashboard](00-Dashboard.md)

---

## 1. Core Mobile Shell Blueprint (`AppShell.tsx` & `PlayerChrome.tsx`)

On phones (`< 768px`), **zero sidebar or slide-out drawer exists**. The vertical frame consists of three clean transparent/sticky layers over an edge-to-edge scrolling canvas:

```text
+------------------------------------------+
|  (All)  (Audiobooks)  (Video Knowledge)  |  <- Global Top Filter Bar ONLY (sticky top-0, no app title)
+------------------------------------------+
|  +-----------------+  +---------------+  |
|  | [Art] Quick 1   |  | [Art] Quick 2 |  |
|  +-----------------+  +---------------+  |
|  +-----------------+  +---------------+  |
|  | [Art] Quick 3   |  | [Art] Quick 4 |  |
|  +-----------------+  +---------------+  |
|                                          |
|  Section Title                           |
|  [Square Card]  [Square Card]  [Card..]  |  <- Horizontal scroll carousels & tinted spotlight cards
|                                          |
|  +------------------------------------+  |
|  | [36x36] Title - Ch    (-15s) ( > ) |  |  <- Floating Mini-Player (rounded-xl, 4px progress hairline)
|  +------------------------------------+  |
|   Home    Search   Library   +Imp   Set  |  <- Transparent Gradient Bottom Bar (from-base via-base/80 to-transparent)
+------------------------------------------+
```

### Mandatory Frontend Rules (`CLAUDE.md` + Mobile WebKit)

1. **No Mobile Sidebar (`hidden md:flex` only):** Left sidebar renders exclusively on `md+`. Mobile puts all navigation in the 5-icon transparent bottom bar (`Home`, `Search`, `Library`, `Import`, `Settings`).
2. **Global Top Bar Only:** `All | Audiobooks | Video Knowledge` sits at the very top (`sticky top-0 z-20 bg-base/80 backdrop-blur-xl py-2.5 px-4`). No `"BookTape"` header label and no Light/Dark toggle on the top bar (Dark/Light lives inside `Settings`).
3. **Transparent Gradient Bottom Bar:** Edge-to-edge `fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-base via-base/80 to-transparent pt-5 pb-[max(0.5rem,env(safe-area-inset-bottom))]` so scrolling cards visibly fade softly beneath the icons.
4. **Compact Non-Intrusive Touch Controls:**
   - Filter pills & inline chips use crisp single-line `h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap` inside `-mx-1 overflow-x-auto px-1` horizontal rails (prevents clunky stacked multi-line button blobs).
   - Main nav icons and critical transport controls keep comfortable touch hit areas (`min-h-11` / `h-11 w-11` where standalone).
5. **Bottom Scroll Clearance:** `<main>` uses `pb-36` so bottom-most list rows scroll cleanly above both the mini-player and transparent nav bar.

---

## 2. Screen-by-Screen Frontend Implementation Specs

### 2.1 Home Feed — Global `All` Mode (`src/pages/HomePage.tsx`)
**Reference:**
![Mobile Home All Feed](assets/mobile-app-reference/01-mobile-home-all.jpg)

- **Top Grid (`Quick Picks`):** `grid grid-cols-2 gap-2` displaying up to 6–8 recent/active items (`h-14 rounded-lg bg-surface/85 overflow-hidden` with `h-14 w-14` flush left square artwork + `line-clamp-2 text-xs font-semibold` title + subtle active indicator dot).
- **Horizontal Shelf Carousels (`Continue Listening`, `Recently Imported`, `Unfinished`):**
  - Prefer `flex gap-3 overflow-x-auto pb-1 snap-x` (card width `w-36 shrink-0`) OR compact `grid-cols-2 gap-2.5` for compact libraries so artwork never wraps awkwardly.
  - Cover art uses `aspect-square rounded-lg shadow-md` with **zero overlaid "Done" pills blocking artwork**. Completion checkmark renders cleanly inline next to metadata (`1 ch · 4m · ✓ Done`).

---

### 2.2 Filtered Home Modes (`Music`, `Podcasts`, `Audiobooks`)

#### A. Music Feed + Cover-Tinted Showcase Cards
**References:**
![Mobile Home Music Filter](assets/mobile-app-reference/02-mobile-home-music.jpg)
![Mobile Cover-Tinted Releases Showcase](assets/mobile-app-reference/03-mobile-home-releases.jpg)

- When **`Music`** chip is selected (`bg-accent text-on-accent`):
  - **2x4 Quick Mixes / Albums Grid** at top.
  - **Horizontal Mixes / Albums Shelf** (`More like [Author]` / `[Artist]` groups automatically derived from `getAvailableAuthors()`).
  - **Featured Cover-Tinted Release Cards (`Recently Imported` Spotlight):** Rounded container (`rounded-2xl p-4 border border-line`) with `[64x64 Cover]` + Title/Author top-left, concise track summary line, and clean bottom bar (`Preview / Resume` compact pill + `+` Playlist button + circular Play button `h-10 w-10 bg-contrast text-on-contrast`).

#### B. Podcasts Feed (Audio & Video Episodes)
**Reference:**
![Mobile Home Podcasts Filter](assets/mobile-app-reference/04-mobile-home-podcasts.jpg)

- **4x2 Compact Show Grid (`grid-cols-4 gap-2`):** Pure square artwork thumbnails (`aspect-square rounded-lg relative`) with a tiny `h-2 w-2 rounded-full bg-accent` top-right dot on unstarted/in-progress shows.
- **Featured Episode Cards (`rounded-2xl bg-surface overflow-hidden`):**
  - Prominent episode artwork/video frame with dark duration badge (`top-2 left-2 rounded-md bg-badge text-on-badge px-1.5 py-0.5 text-[10px] tabular-nums`) and crisp circular Play trigger (`bottom-3 right-3 h-10 w-10 rounded-full bg-contrast text-on-contrast shadow-lg`).
  - Clean 2-line footer below artwork: Episode Title + `Show Name · Duration`.

#### C. Audiobooks Feed (Spotlight Cards + Horizontal Shelf)
**Reference:**
![Mobile Home Audiobooks Filter](assets/mobile-app-reference/05-mobile-home-audiobooks.jpg)

- Stacked editorial spotlight cards (`space-y-3` rounded `rounded-2xl p-4 bg-surface/90 border border-line`):
  - Header row: `[72x72 Book Cover (rounded-md shadow)]` + Book Title (`font-bold text-sm line-clamp-2`) + `Author · Year · Total Duration`.
  - Concise 2-line `description` excerpt (`text-xs text-text-secondary line-clamp-2`) when metadata exists.
  - Footer row: Sleek pill CTA (`h-8 px-3 rounded-full bg-tint-strong text-xs font-medium` → *"Continue Chapter 2"* / *"Start Audiobook"*) + right circular **`+`** button (Quick add to playlist/queue).

---

### 2.3 Mobile Search (`src/pages/SearchPage.tsx`)
**Reference:**
![Mobile Search Screen](assets/mobile-app-reference/06-mobile-search.jpg)

- **Header + Full-Width Input:** `Search` heading (`h1` concise) + crisp high-contrast search pill (`h-11 w-full rounded-lg bg-surface border border-line pl-10 text-sm`, placeholder `"Search books, authors, years, or chapters…"`).
- **2-Column Colored Category Tiles (`!query` Empty Search State, `grid-cols-2 gap-2.5`):**
  - Instant one-tap shortcuts synced to global categories (`Music`, `Podcasts`, `Audiobooks`) plus smart local facets (`Unfinished`, `Video Podcasts`) styled as sleek rounded cards (`h-20 rounded-xl p-3 font-bold text-sm overflow-hidden relative`) paired with author/year quick-filter pills right underneath.
- **Instant Results Grid (`query.trim().length > 0`):** Live `filterLibraryItems()` output matching title, author, narrator, year, and chapter names.

---

### 2.4 Mobile `Your Library` (`src/pages/LibraryPage.tsx`)
**Reference:**
![Mobile Library Screen](assets/mobile-app-reference/07-mobile-library.jpg)

- **Compact Top Bar:** `Your Library` title left; compact `Playlists` + `+ Import` pills right (`h-8 rounded-full text-xs`), keeping storage summary (`Offline: 4.00 GB / 14.00 GB`) as a subtle single-line caption.
- **Single Horizontal Status/Facet Strip (`-mx-1 flex items-center gap-1.5 overflow-x-auto`):** `All Status`, `Continue`, `Unfinished`, `Completed`, `Not Started`, `Author ⌄`, `Year ⌄` — zero wrapping multi-line stacks.
- **List ↔ Grid View Toggle + Sort Row:**
  - Compact row (`Recents` / sort label left; **List / Grid toggle icon button** right).
  - **Mobile List Mode (Default or Toggled):** Dense, scannable rows (`flex items-center gap-3 py-1.5`) with `[56x56 square artwork]` + Title (`text-sm font-semibold`) + single subtitle (`Audiobook · Author · 8h 2m` or `Podcast · 1 ch`).

---

### 2.5 Mobile Album / Book / Playlist Detail (`src/pages/BookDetailPage.tsx` & `PlaylistsPage.tsx`)
**Reference:**
![Mobile Collection Detail View](assets/mobile-app-reference/08-mobile-detail-collection.jpg)

- **Immersive Gradient Hero:**
  - Floating translucent circular `Back (<-)` button top-left (`h-9 w-9 rounded-full bg-base/40 backdrop-blur-md`) — zero bulky full-width navbar inside detail!
  - Centered square cover artwork (`h-48 w-48 rounded-lg shadow-2xl mx-auto`).
  - Left-aligned stacked header below artwork:
    - Large concise Title (`font-display text-2xl font-bold`).
    - Author / Creator line (`text-xs font-medium`) + single metadata line (`3h 23min · 12 ch` or `2016 · 17 tracks`).
- **Compact Action Bar (`flex items-center justify-between`):**
  - Left group: Miniature cover badge / bookmark toggle + **`Download / Export .zip`** (`Download` icon) + **Share / Options**.
  - Right group: Completion toggle / **`+ Add`** + prominent circular **Play/Pause (`h-12 w-12 rounded-full bg-accent text-on-accent shadow-lg`)**.
- **Playlists Utility Chips (when viewing Playlist):** Single horizontal row of compact chips (`h-8 px-3 rounded-full bg-surface text-xs`: `+ Add`, `Reorder`, `Rename`).
- **Borderless Stacked Chapter / Track Rows:**
  - `[44x44 Thumb or Track #]` + Track Title (`text-sm font-medium`, highlighted in `text-accent` when currently playing!) + concise subtitle (`Author · 04:38 · Video`) + compact `+` playlist / `↓` chapter download button.

---

### 2.6 Mobile Full-Screen Now Playing Sheet (`src/components/player/PlayerChrome.tsx`)
**Reference:**
![Mobile Full-Screen Now Playing](assets/mobile-app-reference/09-mobile-now-playing.jpg)

- **Ambient Full-Height Sheet (`fixed inset-0 z-40 bg-gradient-to-b from-surface-hover via-base to-base px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3`):**
  - **Top Header Row:** `ChevronDown` collapse button left · `"PLAYING FROM · BOOK/PLAYLIST"` centered (`text-[11px] uppercase tracking-wider text-text-secondary truncate`) · `ListMusic` chapter/queue drawer toggle right.
  - **Primary Visual Stage:** Large centered square cover (`w-full max-w-[320px] aspect-square rounded-xl shadow-2xl`) — or seamless `<video playsInline>` player frame when `chapter.hasVideo === true`.
  - **Title + Bookmark Row (`mt-5 flex items-center justify-between gap-3`):**
    - Left: Chapter/Track Title (`text-xl font-bold truncate`) + Book Title & Author (`text-sm text-text-secondary truncate`).
    - Right: Instant Complete / Bookmark toggle icon (`CheckCircle2`).
  - **60fps Transient Scrubber:** Full-width interactive range bar (`usePlayerStore.subscribe` ref-driven, zero React re-renders during playback) with crisp `tabular-nums` timestamps (`0:02` left, `5:29` right).
  - **Centered 5-Button Transport Bar (`flex items-center justify-between max-w-sm mx-auto`):**
    1. **Speed Pill (`1x`–`2.5x`)** or Auto-Next
    2. **Rewind (`-15s` / Prev)** (`h-11 w-11`)
    3. **Centered Play/Pause Circle (`h-16 w-16 rounded-full bg-contrast text-on-contrast shadow-xl`)**
    4. **Forward (`+30s` / Next)** (`h-11 w-11`)
    5. **Sleep Timer (`Moon`: Off / 15m / 30m / 45m / End Ch.)**
  - **Bottom Utility Row + Expandable Notes Card:**
    - Utility icons row (`PiP` when video · `Queue / Chapters` drawer · `Share / Export chapter`).
    - Optional rounded card peeking at bottom (`bg-surface rounded-2xl p-4`) displaying **Chapters Queue** or **Transcript / Chapter Notes**.

---

## 3. Codebase Mapping Cheat-Sheet (`docs/08` → `src/`)

| Mobile Feature | Target File(s) | Exact CSS / Pattern to Apply |
| :--- | :--- | :--- |
| Global `All\|Music\|Podcasts\|Audiobooks` Top Bar & No Mobile Sidebar | `src/components/layout/AppShell.tsx` | Desktop sidebar `hidden md:flex`; sticky `<header>` w/ `role="tablist"` only; `<nav>` bottom `bg-gradient-to-t from-base via-base/80 to-transparent` |
| 2x4 Quick Picks + Filtered `Music`/`Podcasts`/`Audiobooks` Feeds | `src/pages/HomePage.tsx` | Top `grid grid-cols-2 gap-2` compact tiles (`h-14`); Spotlight cards; clean carousels without badge clutter on artwork |
| Browse Category Cards + Instant Results | `src/pages/SearchPage.tsx` | Full-width pill search + 2-col colored category shortcuts above author/year suggestion chips |
| Single-Row Filters + Compact Mobile List View | `src/pages/LibraryPage.tsx` | `-mx-1 overflow-x-auto` single-line `h-8` filter chips + List/Grid toggle + dense `h-14` mobile rows |
| Borderless Tracklist + Ambient Detail Hero | `src/pages/BookDetailPage.tsx` | Gradient top hero w/ floating back arrow, centered/compact art, crisp Play circle + inline icon actions, borderless rows |
| Floating Mini-Player + Expanded Touch Sheet | `src/components/player/PlayerChrome.tsx` | Compact mini-player docked `bottom-[calc(4.1rem+env(safe-area-inset-bottom))]`, expanded ambient sheet w/ ref-driven scrubber |
| Theme Switch (Light Navy / Dark Cosmic Latte) | `src/pages/SettingsPage.tsx` | Lives inside Settings tab (`nav` bottom-right icon), never crowding top chrome |

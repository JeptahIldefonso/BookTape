# 07 — PC Desktop UI/UX Frontend Reference (Spotify Architecture)

> **Scope:** Authoritative **Desktop / PC (`>= 768px`, `>= 1024px`, `>= 1280px`)** UI/UX layout reference for **BookTape** (`v1` Local-First Offline PWA), adapted strictly to our **Audiobook-first + Video Knowledge** domain (**Zero Music** — no music tabs, playlists, server login, social friends feed, or lyrics API). Historical layout screenshots in `docs/assets/pc-desktop-reference/` are retained solely as visual spacing/proportion references.
>
> **Companion Specs:** [04 — UX & Design Spec](04-UX-and-Design-Spec.md) (baseline v1 + mobile rules) · [00 — Project Dashboard](00-Dashboard.md)

---

## 1. Desktop 3-Panel + Top Header + Bottom Bar Architecture

Unlike mobile (which hides the sidebar and uses a transparent bottom bar), the **PC Desktop workspace** divides the viewport into **5 coordinated regions** locked to `100dvh` (`overflow-hidden`) with independent panel scrolling:

```text
+---------------------------------------------------------------------------------------------------+
| [Logo]         [Home] [ Q  Search or filter library...        | Import ]       [Settings] [Export] |  <- Top Global Header (56px)
+--------------------+-----------------------------------------------------+------------------------+
| [Library] [+][<->] | [All] [Audiobooks] [Video Knowledge]        | Now Playing Title  [X] |
| [Chips] [Recents]  |                                                     |                        |
|                    |  +------------+ +------------+ +------------+ +---+ |  +------------------+  |
| * Saved Books      |  | Quick Pick | | Quick Pick | | Quick Pick | |   | |  |   Large Cover    |  |
| * Audiobook A      |  +------------+ +------------+ +------------+ +---+ |  |  (or Video Stage)|  |
| * Lecture B        |                                                     |  +------------------+  |
| * Podcast C        |  Recents / Spotlight / Chapter Table / Shelves      |  Title & Author   [+]  |
| * Video Essay #1   |  (Independent vertical scroll inside rounded panel) |  Next chapter:         |
|                    |                                                     |  [Thumb] Ep / Ch Next  |
| (68px rail OR      |                                                     |                        |
|  272px expanded)   |                                                     |  (300px, collapsible)  |
+--------------------+-----------------------------------------------------+------------------------+
| [Thumb] Title - Ch   (1x) (-15s) (|<) ( Play/Pause ) (>|) (+30s)          [Sleep] [Q] [Vol ===] [ ] |  <- Bottom Player Bar (80px)
+---------------------------------------------------------------------------------------------------+
```

### Column Sizing & Collapse Rules

| Region | Viewport Visibility | Width / Height | Scroll Behavior |
| :--- | :--- | :--- | :--- |
| **Top Desktop Header** | `md:flex` (`>= 768px`) | `h-14` (`56px`), full width | Fixed at top |
| **Left Library Panel** | `md:flex` (`>= 768px`) | Collapsed `68px` rail (cover tiles only) ↔ Expanded `272px` (`min 240px / max 320px`) via toggle or hover | Independent `overflow-y-auto` |
| **Center Main Workspace** | Always (`flex-1 min-w-0`) | Fills remaining width inside rounded surface (`rounded-xl`, `8px` panel gap) | Independent `overflow-y-auto` |
| **Right Now-Playing Drawer** | `xl:flex` (`>= 1280px`) toggleable drawer | `300px–340px` (`hidden` when closed via `>` collapse button or bottom Queue/Panel toggle) | Independent `overflow-y-auto` |
| **Bottom Player Bar** | `md:flex` when active item exists (or persistent idle state) | `h-20` (`80px`), full width below the 3 columns | Fixed at bottom |

> **Spacing Philosophy:** Dark outer canvas (`gap-2 p-2` = `8px` gutters) separates floating rounded workspace panels (`rounded-xl`), creating visual hierarchy without heavy white outlines.

### Shell Panel State Visuals (3-Column Variations)

**1. Expanded Left Library + Center Home (`>= 768px`, Right Drawer Collapsed)**
![Expanded Left Library and Center Home](assets/pc-desktop-reference/01-home-all-expanded-library.jpg)

**2. Collapsed `68px` Left Thumbnail Rail + Open Right Now-Playing Drawer**
![Collapsed Left Rail and Open Right Drawer](assets/pc-desktop-reference/02-home-all-collapsed-rail-and-drawer.jpg)

**3. Full 3-Panel Mode (`Expanded Library | Center Feed | Right Now-Playing Drawer`, `>= 1280px`)**
![Full Three-Panel Desktop Mode](assets/pc-desktop-reference/03-home-all-three-panel-full.jpg)

---

## 2. Theme Tokens & Typography Reference (Dark + Light)

All desktop panels consume semantic Tailwind CSS v4 tokens from `src/index.css` so every layout works cleanly in both themes:

| Token | Dark Mode (Default) | Light Mode (`html[data-theme='light']`) | Role on Desktop |
| :--- | :--- | :--- | :--- |
| `--color-base` | `#121212` | `#F4F3EF` (Warm Paper) | Outer frame / center card backdrop |
| `--color-dock` / `--color-surface` | `#141416` / `#181818` | `#FFFFFF` (Crisp Card) | Left Library panel, Right Drawer, Track/Shelf cards |
| `--color-surface-hover` | `#282828` | `#EAE8E1` (Warm Stone) | Hover row, active nav item, chip hover |
| `--color-bar` | `#000000` | `#FFFFFF` | Bottom playback bar & top frame |
| `--color-line` | `rgba(255,255,255,0.12)` | `rgba(15,23,42,0.11)` | Subtle hairline dividers (`1px`) |
| `--color-accent` | `#FFF8E7` (Cosmic Latte) | `#1E3A8A` (Navy Blue) | Active category pills, primary Play circle, active track number/progress bar |
| `--color-on-accent` | `#111827` | `#FFFFFF` | Icon/text color inside `bg-accent` buttons |
| `--color-contrast` / `--color-on-contrast` | `#FFFFFF` / `#000000` | `#0F172A` / `#FFFFFF` | High-contrast bottom-bar Play/Pause circle & active status pills |
| `--font-display` | `Newsreader`, Georgia serif | `Newsreader`, Georgia serif | Hero album/book `<h1>` and section `<h2>` headings |
| `--font-sans` | `Plus Jakarta Sans`, sans | `Plus Jakarta Sans`, sans | Navigation, track tables, chips, metadata, `tabular-nums` timers |

---

## 3. Desktop Region Breakdown (Mapped from Reference Screens)

### 3.1 Top Global Header (`56px`)
- **Left Slot:** Brand icon (`BookOpen`, subtle `h-8 w-8`) — no loud oversized wordmark banner inside main feed.
- **Center Navigation + Search Cluster (`max-w-xl flex-1`):**
  - Circular **Home** icon button (`h-10 w-10 rounded-full bg-surface`).
  - Integrated Pill Search Input (`h-10 rounded-full bg-surface`, placeholder `"Search books, authors, tracks, or episodes…"`). Focusing or typing navigates directly to `/search` while keeping results instant.
  - Trailing **Import Files** icon button inside/beside the search pill (`FolderPlus` / `Upload` tooltip: *"Import .zip / Audio / Video"*).
- **Right Slot:**
  - Sleek compact action cluster (replacing Spotify's `Explore Premium` / `Install App` / Profile): **PWA Install / Update** badge (shown only when `beforeinstallprompt` or SW update is available) + **Settings** gear button (opens Theme Light/Dark + Storage usage).

### 3.2 Left Panel: `Your Library` (Collapsed Rail vs Expanded Sidebar)
Two visual states (toggled via panel icon or hover):
1. **Collapsed Icon Rail (`68px`)** *(Reference: Home collapsed-left screen)*:
   - Vertical stack of **`+` (Create / Import)** button followed by `44x44` square/rounded cover thumbnails of pinned playlists, current audiobooks, music albums, and podcasts. Active playing item shows a subtle border/glow highlight.
2. **Expanded Library Panel (`272px`)** *(Reference: All main desktop screens)*:
   - **Panel Header:** `Library` icon + `"Your Library"` label + `+ Import / New Playlist` pill + Expand/Collapse toggle.
   - **Quick Filter Chips:** `Playlists`, `Audiobooks`, `Music`, `Podcasts` (`h-7 px-3 rounded-full text-xs`).
   - **Mini Filter / Sort Row:** Search icon filter + `Recents` sort selector.
   - **Dense Media List (`px-2 py-1.5 rounded-lg`):** Each row contains `[44x44 Thumb] + Title (1 line) + Meta ("Playlist · 12 tracks" / "Audiobook · Author")`, pinned indicator (`Pin`), and active speaker icon (`Volume2 text-accent`) when playing.
   - **Zero User Switcher / Zero Social Clutter:** Keeps sidebar strictly local-first.

### 3.3 Right Panel: `Now Playing View` (`300px–340px`, Collapsible)
Rendered inside a rounded panel on wide desktops (`>= 1280px`) whenever active media is loaded and panel is open:
1. **Drawer Header:** Active Book/Album title (truncated, `text-xs font-semibold`) + `Close` / `Collapse >` button.
2. **Visual Stage:**
   - Audio track/book: Large square cover (`aspect-square w-full rounded-xl shadow-lg`).
   - Video podcast (`hasVideo: true`): Live `<video>` portal or clean frame synced with `PlayerProvider`.
3. **Current Track Info:** Track/Chapter title (`text-base font-bold`) + Author/Artist (`text-xs text-text-secondary`) + quick **Mark Complete** / **Add to Playlist (`+`)** button.
4. **Contextual Info Card (Only when metadata exists):**
   - For Audiobooks/Podcasts: **Author / Chapter Notes** (`bg-surface-hover/50 rounded-xl p-3 text-xs`).
   - Optional local `.lrc`/embedded description snippet ("Description / Notes Preview") if present in metadata — omitted cleanly if empty.
5. **Next in Queue Card (`bg-surface-hover/40 rounded-xl p-3`):**
   - Header: `"Next in queue"` + `"View all"` / queue toggle.
   - Row: `[40x40 Cover]` + Next Chapter / Episode Title + Book/Show Title.

### 3.4 Bottom Playback Bar (`80px`)
3-column balanced desktop bar (`grid grid-cols-[minmax(180px,30%)_1fr_minmax(180px,30%)] items-center px-4`):
- **Left (`30%`):** `[52x52 Cover]` + Clickable Title (opens Detail view) + Active Chapter/Track + quick Completion/Bookmark icon.
- **Center (`40%`):**
  - Controls row: **Speed (`1x`..`2.5x`)** | **`-15s`** | **Previous** | **Centered Play/Pause Circle (`h-9 w-9 bg-contrast text-on-contrast`)** | **Next** | **`+30s`**.
  - Scrubber row: `elapsed (tabular-nums)` — **Full-width 60fps transient progress bar** — `total`.
- **Right (`30%`):**
  - **Sleep Timer** (`Moon` icon showing `15m` / `End` when active)
  - **Chapter / Notes Sheet** button
  - **Queue / Right Drawer** toggle
  - **PiP** button (shown when `hasVideo === true`)
  - **Volume** icon + compact range slider
  - **Expand Fullscreen / Now Playing** button

---

## 4. Center Workspace View Catalog (Matched to Reference Screens)

### 4.1 Global Sticky Filter Strip (Top of Center Panel)
Anchored cleanly at the top of the center feed (`sticky top-0 z-10 py-3 bg-base/80 backdrop-blur-xl`):
- **Global Filter Pills:** **`All`** | **`Audiobooks`** | **`Video Knowledge`** *(Zero Music scope)*.
- Active pill uses `bg-accent text-on-accent`; inactive uses `bg-surface text-text-primary hover:bg-surface-hover border border-line`.

### 4.2 Home Feed (`All`)
- **4x2 Quick Resume Grid (`grid-cols-2 lg:grid-cols-4 gap-2`):** Up to 8 recent/active books, albums, playlists, or podcasts as compact `h-12`–`h-14` horizontal tiles (`[48x48 art] + Title + hover Play circle`). Tints subtle hero ambient hue on hover.
- **Continue Listening (`grid-cols-1 md:grid-cols-2 gap-3`):** Compact resume cards displaying exact chapter (`Ch. 2`), timestamp (`12:40`), percentage, and total remaining time.
- **Horizontal Card Shelves (`grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-3`):**
  - *Recently Imported* · *Unfinished* · *Completed* · *Your Playlists* (with `Show all` shortcut jumping to `/library` or `/playlists`).
  - Clean artwork tiles (no clutter badges pasted on top of cover art) with subtle hover-only Play button (`bottom-2 right-2`).

### 4.3 Filtered Home Modes (`Audiobooks`, `Podcasts`, `Music`)
- **`Audiobooks` Mode:**
  - **2-Column Featured Audiobook Spotlight (`grid-cols-1 lg:grid-cols-2 gap-4`):** Large ambient cover-tinted cards highlighting top audiobooks with cover art, narrator/author, duration, short description preview (`Show more`), circular Play button, `+` queue/playlist, and bookmark.
  - **Quick Listens / Shelf Grid** below with crisp book covers, author, and total hours.

![Audiobooks Filter Hub](assets/pc-desktop-reference/06-filter-audiobooks-hub.jpg)
![Audiobooks Active Playing State](assets/pc-desktop-reference/07-filter-audiobooks-playing-state.jpg)

- **`Podcasts` Mode:**
  - **Quick Show 4x2 Compact Grid** at top for podcast series.
  - **2-Column Rich Episode Cards (`grid-cols-1 lg:grid-cols-2 gap-4`):** Displays show/episode title, date & duration (`Dec 10 · 16m`), centered `160x160` episode artwork inside cover-tinted frame, description snippet, and inline Play / Queue actions.

![Podcasts Filter Hub](assets/pc-desktop-reference/05-filter-podcasts-hub.jpg)

- **`Music` Mode:**
  - **4x2 Quick Albums / Mixes Grid** at top.
  - **Albums & Singles Shelf** + **Your Playlists Shelf** (2x2 cover mosaic tiles when playlist combines multiple albums).

![Music Filter Hub](assets/pc-desktop-reference/04-filter-music-hub.jpg)

### 4.4 Collection Detail Layouts (Album / Playlist / Audiobook / Track)
1. **Hero Banner (`rounded-t-xl p-6 bg-gradient-to-b from-tint-strong/80 to-transparent`):**
   - Subtle ambient tint top fade behind `[168x168–192x192 Square Cover (rounded-lg shadow-2xl)]`.
   - Right metadata stack: Eyebrow (`Album` / `Playlist` / `Audiobook` / `Video Podcast`) → Giant Display Title (`font-display text-4xl xl:text-6xl font-bold tracking-tight`) → Single clean metadata line (`Author / Creator · Year · X tracks/chapters · Duration`).
2. **Minimal Action Strip (`px-6 py-4 flex items-center gap-3`):**
   - Primary circular Play/Resume (`h-12 w-12 rounded-full bg-accent text-on-accent shadow-lg`).
   - Subtle ghost icons beside Play (zero bulky text pill walls):
     - **Mark Complete** (`CheckCircle2`)
     - **Export `.zip`** (`Download`)
     - **Playlist Tools** (for Playlists: `+ Add tracks` & `Edit details` compact chips; right-aligned `List / Compact` density toggle)
     - **More / Delete** (`...` / `Trash2`)
3. **Detail Content Body (`px-6 pb-8`):**
   - **Multi-Track Album / Playlist / Chaptered Book:**
     - Clean borderless table: `# | Title | (Artist/Album optional at >= 1280px) | [Clock]` separated by thin `1px` header hairline (`border-b border-line`).
     - Row height `h-12` (Comfortable) or `h-9` (Compact): Track index `#` turns into Play icon on hover; active track title highlights in `text-accent`; completed checkmark (`CheckCircle2`) right next to duration (`tabular-nums`).
   - **Audiobook Editorial Overview (when description/chapters exist):**
     - Concise `"About this audiobook"` narrative block (`Narrated by … · Show more`) above the numbered Chapter list.
   - **Single Track / Chapter Notes View:**
     - Centered clean reading block (`Lyrics / Transcript / Chapter Notes` if present in ID3 tags or chapter text), readable `max-w-prose text-base leading-7`.

**Audiobook Detail View**
![Audiobook Detail View](assets/pc-desktop-reference/08-detail-audiobook.jpg)

**Album Detail View (Table Layout & Completion Badges)**
![Album Detail View](assets/pc-desktop-reference/09-detail-album-tracks.jpg)

**Playlist Detail View (`+ Add`, Details, Collapsible Right Drawer vs Active Drawer)**
![Playlist Editable Detail View](assets/pc-desktop-reference/10-detail-playlist-editable.jpg)
![Playlist Detail With Right Drawer Open](assets/pc-desktop-reference/11-detail-playlist-with-drawer.jpg)

**Single Track / Chapter Notes Reading View**
![Single Track and Notes Detail View](assets/pc-desktop-reference/12-detail-single-track-notes.jpg)

---

## 5. Responsive Transitions (`Mobile < 768px` ↔ `PC >= 768px`)

| Element | Mobile (`< 768px`) | PC Desktop (`>= 768px`) |
| :--- | :--- | :--- |
- **Top Bar:** Mobile sticky `All | Audiobooks | Video Knowledge` pills ONLY; Desktop 56px Global Search/Home/Import/Settings bar above 3 panels + sticky filter pills inside Center panel.
| **Sidebar** | **None (removed)** | Left `Your Library` rail (`68px` collapsed ↔ `272px` expanded) |
| **Now Playing Drawer** | Full-screen modal sheet tapped from mini-player | Collapsible Right Drawer (`>= 1280px`) |
| **Bottom Navigation** | Transparent edge-to-edge gradient (`Home \| Search \| Library \| Import \| Settings`) + floating mini-player above | Integrated `80px` 3-zone Transport Bar (`Left Info \| Center Scrub+Jumps \| Right Queue+Vol+PiP`) |
| **Detail Track Table** | Compact 2-column (`# + Title + Duration`) | Multi-column (`# | Title | Author/Album | Duration` + hover inline `+` & export icons) |

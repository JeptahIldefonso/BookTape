---
colors:
  defaultTheme: dark
  dark:
    bgCanvas: "#0E0E0D"
    bgSurface: "#171715"
    bgSubtle: "#22221F"
    inkPrimary: "#F0EDE6"
    inkSecondary: "#ABA79E"
    inkMuted: "#8E8A80"
    borderHairline: "rgba(240,237,230,0.14)"
    borderInteractive: "#726F67"
    focusRing: "#F0EDE6"
    ctaBg: "#F0EDE6"
    ctaInk: "#0E0E0D"
    statusError: "#E57A73"
    statusErrorBg: "#2C1918"
    statusSuccess: "#74B589"
    statusSuccessBg: "#17271D"
    statusWarning: "#D9A754"
    statusWarningBg: "#2A2213"
    statusInfo: "#7FA6CC"
    statusInfoBg: "#16222E"
  light:
    bgCanvas: "#F4F2EC"
    bgSurface: "#FAF9F5"
    bgSubtle: "#ECE9E0"
    inkPrimary: "#171716"
    inkSecondary: "#53514B"
    inkMuted: "#6A675F"
    borderHairline: "rgba(23,23,22,0.12)"
    borderInteractive: "#7E7B73"
    focusRing: "#171716"
    ctaBg: "#171716"
    ctaInk: "#F4F2EC"
    statusError: "#9E2A2B"
    statusErrorBg: "#F4E6E5"
    statusSuccess: "#2D5A3D"
    statusSuccessBg: "#E6EFE9"
    statusWarning: "#7A4F0F"
    statusWarningBg: "#F5EDE0"
    statusInfo: "#2B4C6F"
    statusInfoBg: "#E6EEF5"
typography:
  display: "Instrument Serif, \"Times New Roman\", serif"
  body: "Instrument Sans, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif"
  mono: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
  bodySize: "1rem"
  bodyLineHeight: 1.6
  measure: "65-75ch"
rounded:
  card: "12px"
  overlay: "14px"
  input: "6px"
  pill: "9999px"
spacing:
  touchTargetMin: "44px"
  gridGap: "12px"
  cardPadding: "16px"
components:
  card:
    lightElevation: "0 12px 32px -12px rgba(23,23,22,0.08)"
    lightBorder: "none"
    darkElevation: "none"
    darkBorder: "1px solid var(--border-hairline)"
  overlay:
    darkShadow: "0 16px 36px -12px rgba(0,0,0,0.55)"
    border: "none"
  focusRing:
    outline: "2px solid var(--focus-ring)"
    offset: "2px"
  compassArc:
    countPerCanvas: 1
    stroke: "var(--border-hairline)"
    strokeWidth: 1
---

# BookTape — Editorial Compass & Cotton Paper Design System

- **Default Theme:** Dark (`#0E0E0D` matte lamp-black archival stock)
- **Alternate Theme:** Light (`#F4F2EC` warm cotton rag paper)
- **Mode:** `operate` (audiobook-first offline PWA + Capacitor Android APK, plus Video Knowledge discovery; **Zero Music**)
- **Platform:** `adaptive` (desktop `>= 768px` rail + top header + right Now Playing drawer; mobile `< 768px` flat single-column bottom nav with safe-area insets)

## Key Rules

1. **Zero Neon / Zero Gradients / Zero Glassmorphism:** Strictly flat matte paper and lamp-black surfaces.
2. **Single-Declaration Elevation:**
   - Light base cards: `box-shadow: 0 12px 32px -12px rgba(23,23,22,0.08)`, no outer border.
   - Dark base cards: `1px solid var(--border-hairline)`, `box-shadow: none`.
   - Floating overlays/popovers: `.editorial-overlay` with `0 16px 36px -12px rgba(0,0,0,0.55)` in dark mode, no hairline.
3. **Zero FOUC:** Pre-paint inline `<script>` in `index.html` checks `localStorage.getItem('theme') ?? localStorage.getItem('books-on-port-theme')` and defaults to `'dark'`.
4. **Locked Typography:** `Instrument Serif` (display & italic brand mark), `Instrument Sans` (upright on buttons, nav, inputs, and controls `<= 16px`), `JetBrains Mono` (`tabular-nums` for durations, timestamps, dates, counts).
5. **Signature Compass Arc:** One `<svg aria-hidden="true">` `1px` hairline arc fixed behind workspace content inside an `overflow-x-clip` container (`pointer-events: none`, `vector-effect="non-scaling-stroke"`).
6. **Unfiltered Media:** Cover art and video thumbnails are never dimmed or tinted in dark mode; framed with `1px solid var(--border-hairline)`.
7. **Theme Controls:** Minimal circular `44px` hairline toggle in the desktop top header (`ThemeToggle circular`), plus full segmented `Light | Dark` toggle inside Settings.

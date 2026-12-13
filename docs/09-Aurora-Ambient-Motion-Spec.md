# 09 — Minimal Retro Aurora UI & Ambient Motion Reference

> **Visual Style:** **Animated Mesh Gradient / Dynamic Ambient Blur (Aurora UI)** tuned to a **minimal, calm, retro analog aesthetic** for **BookTape** (`>= 768px` PC Desktop & `< 768px` Mobile Web / Android APK).
>
> **Core Rule:** Look warm, editorial, and softly alive *without* flashy neon effects, `filter: blur()` GPU thrashing, JavaScript animation loops, or extra RAM overhead during 24/7 audiobook and music sessions.

---

## 1. Visual Direction: "Minimal Retro Tape Aurora"

Standard SaaS "Aurora UI" often looks overly glossy, bright neon, and distracting for long-form reading/listening. **BookTape's variant** takes cues from vintage cassette liner notes, warm paper sleeves, and low-glare studio gear:

- **Ultra-Low Opacity (`4% – 10%` max):** Ambient glow sits cleanly behind workspace surfaces (`z-0`, `pointer-events: none`), preserving high WCAG readability for chapter titles and controls.
- **No Neon / Cyberpunk Hues:**
  - **Dark Mode (`#121212` Canvas):** Warm Cosmic Latte mist (`rgba(255, 248, 231, 0.065)`), muted dusty rose (`rgba(219, 138, 168, 0.065)`), and soft amber sepia (`rgba(212, 163, 115, 0.05)`).
  - **Light Mode (`#F4F3EF` Warm Cream Canvas):** Deep Navy mist (`rgba(11, 29, 72, 0.05)`), muted terracotta blush (`rgba(190, 118, 134, 0.045)`), and subtle parchment warmth (`rgba(255, 255, 255, 0.35)`).
- **Ultra-Slow Analog Drift (`30s – 44s` cycles):** Movement should feel nearly imperceptible—like warmth shifting across vinyl/paper—never bouncing, pulsing, or competing with content.
- **Optional Static Micro-Grain (Zero Cost):** If texture is desired, use a static `opacity: 0.025` repeated pattern only. Never animate SVG `<feTurbulence>` noise filters (high CPU cost).

---

## 2. Zero-Bloat Performance & Memory Architecture

### Anti-Patterns (Strictly Forbidden)

| Technique | Why It Breaks Phones & 24/7 Audio |
| :--- | :--- |
| Large animated `filter: blur(80px)` / `backdrop-filter` blobs | Forces multi-pass offscreen GPU texture allocations every frame; causes frame drops and battery drain in Android WebView & iOS Safari. |
| Animating `background-position` or CSS gradients directly | Triggers continuous CPU/GPU gradient re-rasterization rather than pure compositor movement. |
| Canvas / WebGL / Three.js / JS `requestAnimationFrame` loops | Consumes extra JS heap memory, blocks Web Worker audio/ZIP budgets, and keeps wake/CPU threads active. |
| 5–7 overlapping full-viewport blobs | Multiplies pixel overdraw across low/mid-range phone screens (`320px–430px`). |

### Sanctioned Compositor-Only Method (0 GPU Blur Shaders, 0 JS Loops)

1. **Pre-Softened Radial Gradients (`radial-gradient(closest-side, ...)`):**
   A smooth radial gradient fading from `0.07` alpha at `0%` to `transparent` at `100%` visually produces the exact same atmospheric diffusion as a `120px` Gaussian blur—with **zero `filter: blur()` calls**.
2. **`transform: translate3d(...)` Only:**
   Each gradient blob is rasterized once onto a static GPU layer (`contain: strict`, `backface-visibility: hidden`) and drifted gently via `translate3d(x, y, 0)` only.
3. **2-Blob Maximum Budget:**
   - **Desktop (`>= 768px`):** Maximum **2** radial ambient blobs inside the center workspace (`overflow: hidden`).
   - **Mobile (`< 768px` & Android APK):** Maximum **1** slow-drifting blob (`blob-a`) + **1** static corner glow (`blob-b` animation disabled below `md` to cut mobile layer animation in half).
4. **Automatic Pause Hooks (0% Background Drain):**
   - **Locked Screen / Hidden Tab (`visibilitychange`):** Pause all CSS aurora animations (`animation-play-state: paused`) whenever `document.visibilityState === 'hidden'` so 8-hour screen-off audiobook playback uses zero animation resources.
   - **Active File Import (`ImportModal` scanning/transferring):** Pause drift while the Web Worker writes ZIP/MP3 bytes into OPFS.
   - **Reduced Motion & Low-RAM Safeguard:** `@media (prefers-reduced-motion: reduce)` or `navigator.deviceMemory <= 2` renders the Aurora strictly **static** (`animation: none`)—keeping the exact retro ambient color palette with zero motion frames.

---

## 3. Desktop vs. Mobile Layout Application

### A. Website / PC Desktop (`>= 768px`)

| Surface | Treatment | Goal |
| :--- | :--- | :--- |
| **Center Main Panel** ([AppShell.tsx](../src/components/layout/AppShell.tsx)) | Host 2 slow radial ambient layers inside `<div class="aurora-stage">` behind `<main>` (`overflow-hidden`, `pointer-events-none`). | Frames Library, Home, and Book Detail inside warm retro atmosphere while keeping left rail (`bg-dock`) and bottom bar (`bg-bar`) solid & legible. |
| **Category Mood Shift** *(Optional CSS color transition)* | Smooth `transition: opacity 600ms ease` between category tints (*All:* Warm Latte/Rose, *Music:* Soft Vinyl Blush, *Podcasts:* Muted Sage, *Audiobooks:* Amber Cream). | Subtle contextual cue when tapping `All / Music / Podcasts / Audiobooks` without repaint spikes. |
| **Album / Book Hero Card** | Static soft top radial wash (`from-tint-strong/70 to-transparent`). No competing animated layers inside cards or track rows. | Keeps chapter rows (`48+` items) scrolling smoothly at 60 FPS. |

### B. Mobile App / Android APK & Phone PWA (`< 768px`)

| Surface | Treatment | Goal |
| :--- | :--- | :--- |
| **Main Scroll Viewport** | Top ambient wash using **1 static** + **1 ultra-slow** (`36s`) radial gradient clipped cleanly inside `inset-0 overflow-hidden`. | Preserves visual continuity from top status bar edge downward without heavy overdraw on `320px–430px` screens. |
| **Mobile Bottom Nav & Mini-Player** | **Zero** `backdrop-filter: blur()`. Keep clean alpha gradient fade (`from-canvas via-canvas/95 to-transparent`) so fast touch scrolling never stutters. | Matches [08 — Mobile App UI/UX Reference](08-Mobile-App-UI-UX-Reference.md). |
| **Expanded Now Playing Sheet** ([PlayerChrome.tsx](../src/components/player/PlayerChrome.tsx)) | Single subtle radial halo behind cover art (`aria-hidden`), tinted gently by category pastel palette (`--color-accent` or genre pastel at `8%` alpha). | Gives the fullscreen player warm cassette/record-sleeve ambiance while keeping scrubbers transient (`store.subscribe`). |

---

## 4. Subtle Retro Micro-Interactions (Calm & Tactile)

Keep UI transitions crisp, predictable, and short (`120ms–220ms`):

- **Press & Tap Feedback:** `transition-transform duration-150 ease-out active:scale-[0.98]` on primary pills (`Play`, `Continue Ch. X`, category chips) — tactile mechanical click feel without rubbery bounce springs.
- **Hover Surface Lift (Desktop):** `transition-colors duration-150` across sidebar items, quick picks, and chapter rows.
- **Progress Bars (`BookDetailPage`, `BookCard`):** `transition-[width] duration-300 ease-out` for chapter/overall completion changes (player scrubber updates bypass React state via transient DOM refs per `CLAUDE.md`).
- **Avoid:** Page-flip animations, zoom-in route transitions, parallax scroll listeners, or animated text gradients.

---

## 5. Reference CSS Blueprint (Tailwind v4 CSS-First)

Drop-in GPU-safe stylesheet blueprint extending `src/index.css` `.bg-atmosphere`:

```css
/* Ultra-slow compositor-only drift (0 filter:blur, 0 JS timers) */
@keyframes aurora-drift-a {
  0% {
    transform: translate3d(-4%, -3%, 0);
  }
  100% {
    transform: translate3d(5%, 4%, 0);
  }
}

@keyframes aurora-drift-b {
  0% {
    transform: translate3d(4%, 2%, 0);
  }
  100% {
    transform: translate3d(-5%, -4%, 0);
  }
}

.aurora-stage {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.aurora-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: -1;
  overflow: hidden;
  contain: strict;
}

.aurora-blob {
  position: absolute;
  border-radius: 9999px;
  pointer-events: none;
  backface-visibility: hidden;
  will-change: transform;
}

/* Dark theme defaults; override RGB vars smoothly in [data-theme='light'] */
.aurora-blob-a {
  top: -18%;
  left: -12%;
  width: 58vw;
  max-width: 680px;
  aspect-ratio: 1;
  background: radial-gradient(
    closest-side,
    var(--aurora-tint-a, rgba(219, 138, 168, 0.08)),
    transparent 100%
  );
  animation: aurora-drift-a 34s ease-in-out infinite alternate;
}

.aurora-blob-b {
  top: -10%;
  right: -14%;
  width: 52vw;
  max-width: 600px;
  aspect-ratio: 1;
  background: radial-gradient(
    closest-side,
    var(--aurora-tint-b, rgba(255, 248, 231, 0.065)),
    transparent 100%
  );
  /* Static on mobile to save GPU bandwidth; drifts only on desktop */
  animation: none;
}

@media (min-width: 768px) {
  .aurora-blob-b {
    animation: aurora-drift-b 42s ease-in-out infinite alternate;
  }
}

/* Pause GPU compositor animation when tab/APK is hidden or importing */
html[data-aurora-paused='true'] .aurora-blob {
  animation-play-state: paused;
}

@media (prefers-reduced-motion: reduce) {
  .aurora-blob {
    animation: none !important;
    transform: none !important;
  }
}
```

### Theme Variable Matrix

| Theme | `--aurora-tint-a` | `--aurora-tint-b` | Visual Feel |
| :--- | :--- | :--- | :--- |
| **Dark (`#121212`)** | `rgba(219, 138, 168, 0.08)` *(Muted Retro Rose)* | `rgba(255, 248, 231, 0.065)` *(Cosmic Latte Mist)* | Warm late-night tape deck ambient glow |
| **Light (`#F4F3EF`)** | `rgba(11, 29, 72, 0.055)` *(Deep Navy Wash)* | `rgba(217, 148, 110, 0.06)` *(Warm Apricot Paper)* | Calm sunlit archival cardstock |

---

## 6. Performance & Verification Checklist (Before Shipping Any Motion Change)

- [ ] **Zero `filter: blur()`** and **zero `backdrop-filter`** inside animated Aurora elements.
- [ ] **Only `transform: translate3d(...)`** is animated (`@keyframes` never animate `background`, `width`, `top`, `left`, or `opacity` on large layers).
- [ ] **Memory & Frame Budget:** DevTools Performance recording shows **0 layout thrashing / 0 main-thread paint storms** while scrolling Library (`100+` items) and scrubbing `<video>` audio.
- [ ] **Background / Screen-Off Safety:** Setting `document.visibilityState` to `hidden` sets `data-aurora-paused="true"` so screen-off audio draws **0%** animation power.
- [ ] **Reduced-Motion & Compact Phone Compliance:** `prefers-reduced-motion: reduce` freezes blobs cleanly; `320×568` through `1280×800` maintain `scrollWidth <= clientWidth` with `overflow: hidden` clipping inside `.aurora-layer`.

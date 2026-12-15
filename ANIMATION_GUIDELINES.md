# TradeSmart AI — Animation & Motion Guidelines

## 1. Performance & Latency Budgets
- **Micro-Interactions (`120ms–180ms`)**: Button hover/active transitions, tab switches, and dropdown chevrons settle within `200ms` using `cubic-bezier(0.16, 1, 0.3, 1)` (`--ts-ease-standard`).
- **Compositor-Only Properties**: Animations animate only GPU-composited properties (`transform`, `opacity`). Layout-triggering properties (`width`, `height`, `top`, `left`, `margin`) are avoided during scroll or continuous loops (except explicit user-triggered sidebar collapse).
- **Zero-Latency Content Availability**: Primary headings, controls, and navigation render immediately without waiting for scroll-reveal entrances.

---

## 2. Cinematic Bull Ambient Motion
- `CinematicBullVisual` uses a subtle `6s` CSS `translate3d` vertical float (`ts-bull-float`) paired with a soft radial glow pulse (`ts-bull-ambient`).
- Avoids heavy `.mp4` / `.webm` background videos, WebGL shaders, and extra JS runtime hook overhead to preserve battery life and initial load speed.

---

## 3. Reduced Motion Support (`prefers-reduced-motion`)
- Global CSS in `src/index.css` disables animation durations, `ts-bull-float`, `ts-bull-ambient`, and transitions when `@media (prefers-reduced-motion: reduce)` is active, rendering a crisp static visual composition.

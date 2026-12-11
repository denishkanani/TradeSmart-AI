# TradeSmart AI — UI Design System

## 1. Design Vision
TradeSmart AI combines the precision of an institutional trading terminal with a modern, dark-mode wealth management workspace tailored for Indian equities (**NSE** and **BSE**).

Core principles:
- **High-Contrast Dark Obsidian Canvas**: Deep charcoal/black canvas (`#06090F`) and elevated slate surfaces (`#0B101A`, `#101724`) minimize visual fatigue during extended market analysis.
- **Disciplined Emerald & Cyan Accents**: Neon emerald (`#10B981` / `#00E676`) highlights primary CTAs, active navigation, and bullish indicators; cool sky-cyan (`#38BDF8`) provides secondary analytical contrast.
- **No Hue-Only State Signaling**: Positive, negative, and neutral market changes always pair semantic color with directional icons (`ArrowUpRight`, `ArrowDownRight`, `Minus`) and screen-reader prefixes.
- **Honest Placeholder Discipline (Phase 2)**: Unconnected market slots explicitly show `₹ —.—` and `Phase 3 Feed` disclosures rather than fabricating live prices.

---

## 2. Design Tokens (`src/styles/tokens.css` & `src/design-system/tokens.ts`)

| Category | Token | Value | Usage |
| --- | --- | --- | --- |
| **Backgrounds** | `--ts-bg-canvas` | `#06090F` | Root application canvas |
| | `--ts-bg-elevated` | `#0B101A` | Sidebar, header, modals, table headers |
| | `--ts-bg-surface` | `#101724` | Interactive controls, secondary cards |
| | `--ts-bg-glass` | `rgba(13, 19, 31, 0.76)` | Translucent `GlassCard` surfaces |
| **Brand** | `--ts-color-primary` | `#10B981` | Primary CTA buttons, active focus |
| | `--ts-color-primary-bright` | `#00E676` | Hover glow highlights, active icons |
| | `--ts-color-secondary` | `#38BDF8` | Secondary accent & bull vector gradient |
| **Market Semantic** | `--ts-market-positive-text` | `#34D399` | Gains / positive deltas |
| | `--ts-market-negative-text` | `#FB7185` | Losses / negative deltas / error states |
| | `--ts-market-warning-text` | `#FBBF24` | Delayed feeds / risk warnings |
| | `--ts-market-neutral` | `#94A3B8` | Unchanged / placeholder values |
| **Borders** | `--ts-border-subtle` | `rgba(148, 163, 184, 0.14)` | Card hairlines & dividers |
| | `--ts-border-emerald` | `rgba(16, 185, 129, 0.36)` | Active navigation & featured cards |
| **Z-Index** | `--ts-z-sticky` .. `--ts-z-tooltip` | `20` .. `80` | Header (`20`), Drawer/Overlay (`50`), Modal (`60`), Toast (`70`), Tooltip (`80`) |

---

## 3. Typography System

- **Display / Headings**: `Plus Jakarta Sans` (Weights `500`, `600`, `700`) — geometric clarity at hero and section scale.
- **Body / UI Controls**: `DM Sans` (Weights `400`, `500`, `600`) — clean legibility for dense financial navigation and descriptions.
- **Financial Numerals / Tickers**: `JetBrains Mono` via `.ts-tabular` (`font-variant-numeric: tabular-nums`) — enforces vertical alignment across stock prices, percentages, timestamps, and table columns.

---

## 4. Cinematic Bull Visual (`src/components/brand/CinematicBullVisual.tsx`)
- Crafted as a lightweight, resolution-independent vector geometric bull mesh layered over radial emerald studio lighting and a subtle candlestick grid backdrop.
- Avoids heavy video files or external 3D WebGL libraries to keep initial load fast and predictable.
- Respects `prefers-reduced-motion: reduce` automatically via `useReducedMotion()` and CSS media queries.

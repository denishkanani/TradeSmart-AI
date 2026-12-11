# TradeSmart AI — Responsive Design Specification

## 1. Validated Target Widths
The application shell, typography, ticker strip, cards, tables, and chart workspace are validated across six target widths:

| Breakpoint | Layout Behavior |
| --- | --- |
| **360px** (Compact Mobile) | Drawer navigation, compact `h-16` header with brand + menu + notification + profile dropdown, search inside drawer, scrollable benchmark ticker, single-column KPI & component grids, zero horizontal overflow. |
| **390px** (Standard Mobile) | Same touch-friendly drawer & stacked card layout with comfortable `16px` horizontal padding and `40px+` interactive targets. |
| **768px** (Tablet Portrait) | Header inline search enabled (`sm:block`), 2-column KPI grid, 2-column component showcase, drawer sidebar toggle. |
| **1024px** (Small Desktop / Tablet Landscape) | Persistent collapsible left sidebar (`260px` expanded / `76px` collapsed), MarketStatusBadge visible in header, full chart drawing toolbar rail (`48px` vertical rail). |
| **1440px** (Primary Desktop Baseline) | 12-column hero split (`7 cols` identity + `5 cols` Cinematic Bull), 4-column KPI strip, spacious data tables and chart canvas. |
| **1920px** (Wide Institutional Display) | Constrained max container (`1600px`) inside `ResponsiveContainer` prevents overly long line measures while keeping full-bleed header and ticker alignment. |

---

## 2. Overflow & Touch-Target Guarantees
- `body { overflow-x: clip; }` plus `min-w-0` on flex/grid children prevent long symbols or wide tables from pushing viewport width beyond `100vw`.
- Wide data tables wrap inside `overflow-x-auto` containers so table columns scroll internally rather than breaking page geometry.
- Interactive buttons and inputs maintain `36px–44px` heights (`h-9` to `h-11`) for reliable touch ergonomics.

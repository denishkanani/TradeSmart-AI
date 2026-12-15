# TradeSmart AI — Component Library Reference

All reusable UI components live under `src/components/` and are re-exported from `src/components/ui/index.ts`.

---

## 1. Action & Navigation Controls
- **`PrimaryButton`** (`src/components/ui/Button.tsx`): High-contrast emerald CTA supporting `sm | md | lg`, `loading`, `active`, `disabled`, and icon slots.
- **`SecondaryButton`** (`src/components/ui/Button.tsx`): Dark surface secondary action button with hairline border and emerald active state.
- **`IconButton`** (`src/components/ui/Button.tsx`): Square icon-only control requiring an explicit `aria-label` (`label` prop) and supporting `aria-pressed` (`active`).
- **`NavigationItem`** (`src/components/ui/NavigationItem.tsx`): Sidebar navigation button supporting `active` (`aria-current="page"`), `collapsed` icon-only mode, `disabled`, and phase hints.
- **`Tabs`** (`src/components/ui/Tabs.tsx`): Accessible `tablist` / `tab` segmented control with horizontal scroll fallback on narrow mobile viewports.
- **`Dropdown`** (`src/components/ui/Dropdown.tsx`): Menu button with outside-click and `Escape` dismissal, `aria-haspopup="menu"`, and optional item descriptions.

## 2. Form Controls
- **`TextInput`** (`src/components/ui/Inputs.tsx`): Labeled text field with helper text, error alert messaging (`aria-invalid`), and adornments.
- **`SearchInput`** (`src/components/ui/Inputs.tsx`): Symbol/module search input with built-in clear button and screen-reader label.
- **`Select`** (`src/components/ui/Select.tsx`): Native `<select>` styled with consistent dark theme surface and error states.

## 3. Surfaces & Layout
- **`GlassCard`** (`src/components/ui/GlassCard.tsx`): Frosted translucent card (`default`, `elevated`, `emerald` variants) with single-level hairline border elevation.
- **`ResponsiveContainer`** (`src/components/layout/ResponsiveContainer.tsx`): Centered responsive wrapper with progressive horizontal padding across `360px` to `1920px`.
- **`AppShell`** (`src/components/layout/AppShell.tsx`): Full desktop/mobile shell housing the 14-item sidebar, sticky header, global search, market status, notifications, user menu, and scrollable ticker.

## 4. Market & Chart Foundation Components
- **`ProfitLossBadge`** (`src/components/market/Badges.tsx`): Tabular delta badge pairing color with directional icon (`ArrowUpRight`, `ArrowDownRight`, `Minus`) and screen-reader prefix.
- **`MarketStatusBadge`** (`src/components/market/Badges.tsx`): Explicit market feed indicator (`awaiting_feed`, `delayed`, `closed`, `live_licensed`).
- **`MarketTicker`** (`src/components/market/MarketTicker.tsx`): Scrollable horizontal benchmark bar for `NIFTY 50`, `SENSEX`, `BANK NIFTY`, `NIFTY IT`.
- **`StockPriceCard`** (`src/components/market/StockPriceCard.tsx`): Instrument summary card with watchlist toggle, loading skeleton, and provenance attribution.
- **`PortfolioSummaryCard`** (`src/components/market/PortfolioSummaryCard.tsx`): KPI metric surface using tabular INR formatting.
- **`ChartWorkspaceFoundation`** (`src/components/charts/ChartWorkspaceFoundation.tsx`): Complete Phase 2 chart UI layout (NSE/BSE selector, symbol search, price/movement placeholders, chart type, timeframes `1D`–`ALL`, indicator toggles, drawing toolbar, volume panel frame, fullscreen toggle, watchlist toggle).

## 5. Data, Feedback & Overlays
- **`DataTable`** & **`Pagination`** (`src/components/data/`): Sortable, paginated table supporting `loading`, `empty`, and `error` states.
- **`LoadingSkeleton`**, **`EmptyState`**, **`ErrorState`** (`src/components/feedback/States.tsx`): Accessible status placeholders (`role="status"` / `role="alert"`).
- **`Toast`** & **`ToastContainer`** (`src/components/feedback/Toast.tsx`): Live-region status alerts (`success`, `warning`, `error`, `info`).
- **`NotificationButton`** & **`NotificationPanel`** (`src/components/feedback/Notifications.tsx`): Header notification trigger with unread count badge and dismissible popover panel.
- **`Modal`** (`src/components/overlay/Modal.tsx`): Accessible modal dialog (`aria-modal="true"`) with `Escape` and backdrop close.
- **`Tooltip`** (`src/components/overlay/Tooltip.tsx`): Hover and keyboard-focus accessible tooltip (`role="tooltip"`).

import { ProfitLossBadge, type MarketDirection } from './Badges';

export interface MarketTickerItem {
  id: string;
  exchange: 'NSE' | 'BSE';
  symbol: string;
  priceText: string;
  changeText: string;
  direction: MarketDirection;
  feedNote: string;
}

export interface MarketTickerProps {
  items: MarketTickerItem[];
  onSelectSymbol?: (item: MarketTickerItem) => void;
}

export function MarketTicker({ items, onSelectSymbol }: MarketTickerProps) {
  return (
    <div
      aria-label="Indian market benchmark slots"
      className="w-full min-w-0 overflow-hidden border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]/90"
    >
      <div className="flex w-full min-w-0 items-center gap-2.5 overflow-x-auto ts-no-scrollbar px-4 py-2 sm:px-6">
        <span className="shrink-0 text-[11px] font-medium uppercase tracking-wider text-[var(--ts-text-subtle)]">
          NSE / BSE
        </span>
        <div className="flex items-center gap-2">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSymbol?.(item)}
              className="flex shrink-0 items-center gap-2 rounded-md border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)]/80 px-2.5 py-1 text-left transition-colors hover:border-[var(--ts-border-default)] hover:bg-[var(--ts-bg-surface-hover)]"
            >
              <span className="text-xs font-semibold text-[var(--ts-text-primary)] whitespace-nowrap">
                {item.symbol}
              </span>
              <span className="text-xs text-[var(--ts-text-secondary)] ts-tabular whitespace-nowrap">
                {item.priceText}
              </span>
              <ProfitLossBadge direction={item.direction} valueText={item.changeText} />
              <span className="hidden 2xl:inline text-[11px] text-[var(--ts-text-subtle)] whitespace-nowrap">
                {item.exchange} · {item.feedNote}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

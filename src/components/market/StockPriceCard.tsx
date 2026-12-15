import { Bookmark } from 'lucide-react';
import { GlassCard } from '../ui/GlassCard';
import { IconButton } from '../ui/Button';
import { LoadingSkeleton } from '../feedback/States';
import { ProfitLossBadge, type MarketDirection } from './Badges';

export interface StockPriceCardProps {
  exchange: 'NSE' | 'BSE';
  symbol: string;
  companyName: string;
  priceText: string;
  changeText: string;
  direction: MarketDirection;
  provenanceLabel: string;
  watchlisted?: boolean;
  loading?: boolean;
  onToggleWatchlist?: () => void;
  onInspectChart?: () => void;
}

export function StockPriceCard({
  exchange,
  symbol,
  companyName,
  priceText,
  changeText,
  direction,
  provenanceLabel,
  watchlisted = false,
  loading = false,
  onToggleWatchlist,
  onInspectChart,
}: StockPriceCardProps) {
  if (loading) {
    return <LoadingSkeleton variant="card" label={`Loading ${symbol} card`} />;
  }

  return (
    <GlassCard padding="sm" className="flex flex-col justify-between gap-4 hover:border-[var(--ts-border-default)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--ts-text-muted)]">
            <span className="font-semibold text-emerald-400">{exchange}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{provenanceLabel}</span>
          </div>
          <h3 className="mt-1 text-base font-semibold text-white truncate">{symbol}</h3>
          <p className="text-xs text-[var(--ts-text-muted)] truncate">{companyName}</p>
        </div>

        {onToggleWatchlist && (
          <IconButton
            size="sm"
            active={watchlisted}
            label={watchlisted ? `Remove ${symbol} from watchlist` : `Add ${symbol} to watchlist`}
            icon={<Bookmark className="h-4 w-4" aria-hidden="true" />}
            onClick={onToggleWatchlist}
          />
        )}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[var(--ts-border-subtle)] pt-3">
        <span className="text-xl font-semibold text-white ts-tabular">{priceText}</span>
        <ProfitLossBadge direction={direction} valueText={changeText} />
      </div>

      {onInspectChart && (
        <button
          type="button"
          onClick={onInspectChart}
          className="text-left text-xs font-medium text-emerald-400 hover:text-emerald-300"
        >
          Open in Chart Workspace →
        </button>
      )}
    </GlassCard>
  );
}

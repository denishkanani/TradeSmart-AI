/**
 * @fileoverview Deterministic Market Intelligence Observation Engine.
 * Detects measurable technical and market conditions from verified Phase 5–7 data
 * without fabricating events or issuing trading instructions.
 */

import type { ScreenerStockResult } from '../screener/screener.types';
import type { MarketIntelligenceFeedItem } from './ai.types';

export function buildDeterministicMarketFeed(
  rows: ScreenerStockResult[],
  limit = 20,
): MarketIntelligenceFeedItem[] {
  const items: MarketIntelligenceFeedItem[] = [];
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

  // Sector average change for relative performance observation (only when >= 2 stocks share a sector)
  const sectorStats = new Map<string, { sum: number; count: number }>();
  for (const row of rows) {
    if (row.sector && row.market.changePercent !== null) {
      const prev = sectorStats.get(row.sector) ?? { sum: 0, count: 0 };
      prev.sum += row.market.changePercent;
      prev.count += 1;
      sectorStats.set(row.sector, prev);
    }
  }

  for (const row of rows) {
    const observedAt =
      row.provenance?.exchangeTimestamp ?? row.provenance?.marketTimestamp ?? new Date().toISOString();
    const feedMode = row.provenance?.feedMode ?? 'DELAYED';
    const eqEvId = `EV-EQ-${row.exchange}-${row.symbol.toUpperCase()}`;

    // 1. Significant price movement (>= 3% absolute change)
    if (row.market.changePercent !== null && Math.abs(row.market.changePercent) >= 3) {
      const dir = row.market.changePercent > 0 ? 'up' : 'down';
      items.push({
        id: `MOVE-${row.exchange}-${row.symbol}`,
        category: 'SIGNIFICANT_PRICE_MOVE',
        exchange: row.exchange,
        symbol: row.symbol,
        companyName: row.companyName,
        instrumentId: row.instrumentId,
        headline: `${row.symbol} moved ${dir} ${Math.abs(row.market.changePercent).toFixed(2)}%`,
        deterministicFact: `${row.companyName} (${row.instrumentId}) last traded at ₹${row.market.lastPrice ?? 'N/A'} (${row.market.changePercent > 0 ? '+' : ''}${row.market.changePercent.toFixed(2)}% vs previous close).`,
        aiExplanation: null,
        severity: Math.abs(row.market.changePercent) >= 5 ? 'HIGH' : 'MEDIUM',
        observedAt,
        feedMode,
        freshness: row.freshness,
        evidenceIds: [eqEvId],
        isAdvisory: false,
      });
    }

    // 2. Unusual volume activity (>= 1.8x 20-day average)
    if (row.technical?.volumeVsAvg20 !== null && row.technical?.volumeVsAvg20 !== undefined && row.technical.volumeVsAvg20 >= 1.8) {
      items.push({
        id: `VOL-${row.exchange}-${row.symbol}`,
        category: 'UNUSUAL_VOLUME',
        exchange: row.exchange,
        symbol: row.symbol,
        companyName: row.companyName,
        instrumentId: row.instrumentId,
        headline: `${row.symbol} volume at ${row.technical.volumeVsAvg20.toFixed(2)}× 20-day average`,
        deterministicFact: `Verified volume (${row.market.volume?.toLocaleString('en-IN') ?? 'N/A'}) is ${row.technical.volumeVsAvg20.toFixed(2)}× the 20-session average (${row.technical.avgVolume20?.toLocaleString('en-IN') ?? 'N/A'}).`,
        aiExplanation: null,
        severity: row.technical.volumeVsAvg20 >= 2.5 ? 'HIGH' : 'MEDIUM',
        observedAt,
        feedMode: 'CALCULATED',
        freshness: row.freshness,
        evidenceIds: [eqEvId],
        isAdvisory: false,
      });
    }

    // 3. Moving average crossover (SMA 20/50 or EMA 20/50)
    if (
      row.technical?.smaCrossover === 'BULLISH_CROSS' ||
      row.technical?.smaCrossover === 'BEARISH_CROSS'
    ) {
      const label = row.technical.smaCrossover === 'BULLISH_CROSS' ? 'bullish SMA 20/50 crossover' : 'bearish SMA 20/50 crossover';
      items.push({
        id: `SMACROSS-${row.exchange}-${row.symbol}`,
        category: 'MOVING_AVERAGE_CROSSOVER',
        exchange: row.exchange,
        symbol: row.symbol,
        companyName: row.companyName,
        instrumentId: row.instrumentId,
        headline: `${row.symbol} registered ${label}`,
        deterministicFact: `SMA 20 (${row.technical.sma20 ?? 'N/A'}) crossed ${row.technical.smaCrossover === 'BULLISH_CROSS' ? 'above' : 'below'} SMA 50 (${row.technical.sma50 ?? 'N/A'}) on verified daily candles.`,
        aiExplanation: null,
        severity: 'MEDIUM',
        observedAt,
        feedMode: 'CALCULATED',
        freshness: row.freshness,
        evidenceIds: [eqEvId],
        isAdvisory: false,
      });
    }

    // 4. RSI Extreme (<= 30 or >= 70)
    if (row.technical?.rsi14 !== null && row.technical?.rsi14 !== undefined) {
      if (row.technical.rsi14 <= 30 || row.technical.rsi14 >= 70) {
        const zone = row.technical.rsi14 <= 30 ? 'oversold (≤ 30)' : 'overbought (≥ 70)';
        items.push({
          id: `RSI-${row.exchange}-${row.symbol}`,
          category: 'RSI_EXTREME',
          exchange: row.exchange,
          symbol: row.symbol,
          companyName: row.companyName,
          instrumentId: row.instrumentId,
          headline: `${row.symbol} RSI(14) at ${row.technical.rsi14.toFixed(2)} — ${zone}`,
          deterministicFact: `14-period Wilder RSI computed from ${row.technical.candleCount} verified daily sessions stands at ${row.technical.rsi14.toFixed(2)}.`,
          aiExplanation: null,
          severity: 'MEDIUM',
          observedAt,
          feedMode: 'CALCULATED',
          freshness: row.freshness,
          evidenceIds: [eqEvId],
          isAdvisory: false,
        });
      }
    }

    // 5. MACD signal state
    if (row.technical?.macdStatus === 'BULLISH' || row.technical?.macdStatus === 'BEARISH') {
      if (row.technical.macdHistogram !== null && Math.abs(row.technical.macdHistogram) >= 1) {
        items.push({
          id: `MACD-${row.exchange}-${row.symbol}`,
          category: 'MACD_CROSSOVER',
          exchange: row.exchange,
          symbol: row.symbol,
          companyName: row.companyName,
          instrumentId: row.instrumentId,
          headline: `${row.symbol} MACD momentum ${row.technical.macdStatus.toLowerCase()}`,
          deterministicFact: `MACD (${row.technical.macd ?? 'N/A'}) vs Signal (${row.technical.macdSignal ?? 'N/A'}), histogram ${row.technical.macdHistogram}.`,
          aiExplanation: null,
          severity: 'INFO',
          observedAt,
          feedMode: 'CALCULATED',
          freshness: row.freshness,
          evidenceIds: [eqEvId],
          isAdvisory: false,
        });
      }
    }

    // 6. Bollinger Band Breakout / Breakdown
    if (
      row.technical?.bollingerPosition === 'ABOVE_UPPER' ||
      row.technical?.bollingerPosition === 'BELOW_LOWER'
    ) {
      const isBreakout = row.technical.bollingerPosition === 'ABOVE_UPPER';
      items.push({
        id: `BB-${row.exchange}-${row.symbol}`,
        category: 'BREAKOUT_OR_BREAKDOWN',
        exchange: row.exchange,
        symbol: row.symbol,
        companyName: row.companyName,
        instrumentId: row.instrumentId,
        headline: `${row.symbol} trading ${isBreakout ? 'above upper' : 'below lower'} Bollinger Band`,
        deterministicFact: `Close price ₹${row.market.lastPrice ?? 'N/A'} sits ${isBreakout ? 'above upper band' : 'below lower band'} (₹${isBreakout ? row.technical.bollingerUpper : row.technical.bollingerLower}).`,
        aiExplanation: null,
        severity: 'MEDIUM',
        observedAt,
        feedMode: 'CALCULATED',
        freshness: row.freshness,
        evidenceIds: [eqEvId],
        isAdvisory: false,
      });
    }

    // 7. Volatility expansion (>= 35% annualized)
    if (
      row.technical?.annualizedVolatilityPct !== null &&
      row.technical?.annualizedVolatilityPct !== undefined &&
      row.technical.annualizedVolatilityPct >= 35
    ) {
      items.push({
        id: `VOLAT-${row.exchange}-${row.symbol}`,
        category: 'VOLATILITY_EXPANSION',
        exchange: row.exchange,
        symbol: row.symbol,
        companyName: row.companyName,
        instrumentId: row.instrumentId,
        headline: `${row.symbol} elevated annualized volatility (${row.technical.annualizedVolatilityPct.toFixed(2)}%)`,
        deterministicFact: `Annualized log-return volatility across verified daily sessions is ${row.technical.annualizedVolatilityPct.toFixed(2)}%.`,
        aiExplanation: null,
        severity: 'MEDIUM',
        observedAt,
        feedMode: 'CALCULATED',
        freshness: row.freshness,
        evidenceIds: [eqEvId],
        isAdvisory: false,
      });
    }

    // 8. Sector-relative performance (>= 2% spread vs sector peers)
    if (row.sector && row.market.changePercent !== null) {
      const stat = sectorStats.get(row.sector);
      if (stat && stat.count >= 2) {
        const peerAvg = stat.sum / stat.count;
        const spread = Number((row.market.changePercent - peerAvg).toFixed(2));
        if (Math.abs(spread) >= 2) {
          items.push({
            id: `SECT-${row.exchange}-${row.symbol}`,
            category: 'SECTOR_RELATIVE_PERFORMANCE',
            exchange: row.exchange,
            symbol: row.symbol,
            companyName: row.companyName,
            instrumentId: row.instrumentId,
            headline: `${row.symbol} ${spread > 0 ? 'outperforming' : 'lagging'} ${row.sector} peers by ${Math.abs(spread).toFixed(2)}%`,
            deterministicFact: `${row.symbol} (${row.market.changePercent.toFixed(2)}%) vs tracked ${row.sector} peer average (${peerAvg.toFixed(2)}%).`,
            aiExplanation: null,
            severity: 'INFO',
            observedAt,
            feedMode: 'CALCULATED',
            freshness: row.freshness,
            evidenceIds: [eqEvId],
            isAdvisory: false,
          });
        }
      }
    }
  }

  const severityRank: Record<MarketIntelligenceFeedItem['severity'], number> = {
    HIGH: 0,
    MEDIUM: 1,
    INFO: 2,
  };

  return items
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
    .slice(0, safeLimit);
}

/**
 * @fileoverview Verified CSV export helper for Phase 7 Stock Screener results.
 * Strictly exports verified displayed rows with provenance metadata headers and
 * neutralizes spreadsheet formula injection (=, +, -, @, tab, CR). Missing values
 * are exported explicitly as "Unavailable" and never coerced to 0.
 */

import type { ScreenerRunResponseDto, ScreenerStockResultDto } from '../types/foundation';
import { formatIstTimestamp } from './marketStatus';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) {
    return 'Unavailable';
  }
  const str = String(raw);
  const safe = FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildVerifiedScreenerCsv(
  response: ScreenerRunResponseDto,
  rows: ScreenerStockResultDto[] = response.items,
): string {
  const exportedAt = formatIstTimestamp(new Date().toISOString());
  const metadataLines = [
    `# TradeSmart AI — Verified Stock Screener Export`,
    `# Exported At (IST): ${sanitizeCsvCell(exportedAt)}`,
    `# Market Data Source: ${sanitizeCsvCell(response.feedStatus.providerName ?? 'Unconfigured')}`,
    `# Feed Mode: ${sanitizeCsvCell(response.feedStatus.feedMode)}`,
    `# Exchange Scope: ${sanitizeCsvCell(response.appliedQuery.exchangeScope)}`,
    `# Filter Logic: ${sanitizeCsvCell(response.appliedQuery.logic)} (${response.appliedQuery.filters.length} filter(s))`,
    `# Fundamental Provider: ${sanitizeCsvCell(response.fundamentalProviderStatus.configured ? response.fundamentalProviderStatus.providerName : 'Not Connected')}`,
    `# Disclosure: ${sanitizeCsvCell(response.nonAdvisoryDisclaimer)}`,
  ];

  const headers = [
    'Company',
    'Symbol',
    'Exchange',
    'Last Price (INR)',
    'Change (%)',
    'Volume',
    'Turnover (INR)',
    'Market Cap (INR Cr)',
    '52W High (INR)',
    '52W Low (INR)',
    'RSI (14) [Calculated]',
    'SMA 20/50 [Calculated]',
    'MACD Status [Calculated]',
    'Vol vs 20D Avg (x) [Calculated]',
    'P/E Ratio [Verified Fundamental]',
    'Dividend Yield (%) [Verified Fundamental]',
    'Debt-to-Equity [Verified Fundamental]',
    'Data Source',
    'Feed Mode',
    'Freshness',
    'Last Updated (IST)',
  ];

  const dataLines = rows.map((row) => {
    const marketCapCr =
      row.fundamentals?.marketCapInr !== null && row.fundamentals?.marketCapInr !== undefined
        ? Number((row.fundamentals.marketCapInr / 10_000_000).toFixed(2))
        : null;
    const updatedAt = row.provenance.exchangeTimestamp ?? row.provenance.marketTimestamp;

    return [
      row.companyName,
      row.symbol,
      row.exchange,
      row.market.lastPrice,
      row.market.changePercent,
      row.market.volume,
      row.market.turnover,
      marketCapCr,
      row.market.high52Week,
      row.market.low52Week,
      row.technical?.rsi14 ?? null,
      row.technical && row.technical.smaCrossover !== 'UNAVAILABLE'
        ? row.technical.smaCrossover
        : null,
      row.technical && row.technical.macdStatus !== 'UNAVAILABLE'
        ? row.technical.macdStatus
        : null,
      row.technical?.volumeVsAvg20 ?? null,
      row.fundamentals?.peRatio ?? null,
      row.fundamentals?.dividendYieldPct ?? null,
      row.fundamentals?.debtToEquity ?? null,
      row.provenance.sourceName,
      row.provenance.feedMode,
      row.freshness,
      formatIstTimestamp(updatedAt),
    ]
      .map(sanitizeCsvCell)
      .join(',');
  });

  return [...metadataLines, headers.map(sanitizeCsvCell).join(','), ...dataLines].join('\r\n');
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

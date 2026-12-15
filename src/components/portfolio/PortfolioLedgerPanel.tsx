import React, { useState } from 'react';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import type {
  ExchangeCode,
  PortfolioLedgerSummaryDto,
  PortfolioTransactionDto,
  PortfolioTransactionTypeDto,
} from '../../types/foundation';
import { formatInrAmount } from '../../utils/dashboardModel';
import {
  EmptyState,
  GlassCard,
  Modal,
  PrimaryButton,
  SecondaryButton,
  Select,
  TextInput,
} from '../ui';

interface PortfolioLedgerPanelProps {
  transactions: PortfolioTransactionDto[];
  ledgerSummary: PortfolioLedgerSummaryDto | null;
  quota: { limit: number; remaining: number } | null;
  onCreateTransaction: (input: {
    entryType: PortfolioTransactionTypeDto;
    entryDate: string;
    exchange: ExchangeCode;
    symbol: string;
    quantity?: number;
    recordedPriceInr?: number;
    chargesInr?: number;
    cashAmountInr?: number | null;
    splitRatio?: number | null;
    notes?: string;
    referenceKey?: string | null;
  }) => Promise<void>;
  onDeleteTransaction: (txId: string) => Promise<void>;
}

const TX_TYPE_LABELS: Record<PortfolioTransactionTypeDto, string> = {
  MANUAL_BUY_RECORD: 'Manual Buy Record',
  MANUAL_SELL_RECORD: 'Manual Sell Record',
  DIVIDEND_RECORD: 'Dividend Record',
  BONUS_RECORD: 'Bonus Share Record',
  SPLIT_ADJUSTMENT: 'Split Adjustment',
  OTHER_ADJUSTMENT: 'Other Adjustment',
};

export function PortfolioLedgerPanel({
  transactions,
  ledgerSummary,
  quota,
  onCreateTransaction,
  onDeleteTransaction,
}: PortfolioLedgerPanelProps) {
  const [filterType, setFilterType] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    entryType: 'MANUAL_BUY_RECORD' as PortfolioTransactionTypeDto,
    entryDate: new Date().toISOString().slice(0, 10),
    exchange: 'NSE' as ExchangeCode,
    symbol: '',
    quantity: '',
    recordedPriceInr: '',
    chargesInr: '0',
    cashAmountInr: '',
    splitRatio: '',
    notes: '',
    referenceKey: '',
  });

  const filtered =
    filterType === 'ALL'
      ? transactions
      : transactions.filter((t) => t.entryType === filterType);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await onCreateTransaction({
        entryType: draft.entryType,
        entryDate: draft.entryDate,
        exchange: draft.exchange,
        symbol: draft.symbol.trim().toUpperCase(),
        quantity: draft.quantity ? Number(draft.quantity) : 0,
        recordedPriceInr: draft.recordedPriceInr ? Number(draft.recordedPriceInr) : 0,
        chargesInr: draft.chargesInr ? Number(draft.chargesInr) : 0,
        cashAmountInr: draft.cashAmountInr ? Number(draft.cashAmountInr) : null,
        splitRatio: draft.splitRatio ? Number(draft.splitRatio) : null,
        notes: draft.notes.trim(),
        referenceKey: draft.referenceKey.trim() || null,
      });
      setModalOpen(false);
      setDraft({
        entryType: 'MANUAL_BUY_RECORD',
        entryDate: new Date().toISOString().slice(0, 10),
        exchange: 'NSE',
        symbol: '',
        quantity: '',
        recordedPriceInr: '',
        chargesInr: '0',
        cashAmountInr: '',
        splitRatio: '',
        notes: '',
        referenceKey: '',
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save manual transaction record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Non-Executable Historical Transaction Ledger
          </h3>
          <p className="text-xs text-[var(--ts-text-muted)]">
            Weighted-average cost basis accounting · Record historical buys, partial sells, dividends, bonuses, and stock splits. No brokerage execution.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {quota && (
            <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
              {transactions.length} / {quota.limit} records
            </span>
          )}
          <PrimaryButton
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setModalOpen(true)}
          >
            Record Historical Entry
          </PrimaryButton>
        </div>
      </div>

      {ledgerSummary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Realized P&amp;L</div>
            <div
              className={`mt-1 text-sm font-semibold ts-tabular ${
                ledgerSummary.totalRealizedPnlInr > 0
                  ? 'text-emerald-400'
                  : ledgerSummary.totalRealizedPnlInr < 0
                    ? 'text-rose-400'
                    : 'text-white'
              }`}
            >
              {ledgerSummary.totalRealizedPnlInr > 0 ? '+' : ''}
              {formatInrAmount(ledgerSummary.totalRealizedPnlInr)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Recorded Dividends</div>
            <div className="mt-1 text-sm font-semibold text-emerald-300 ts-tabular">
              {formatInrAmount(ledgerSummary.totalDividendIncomeInr)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Recorded Charges</div>
            <div className="mt-1 text-sm font-semibold text-slate-200 ts-tabular">
              {formatInrAmount(ledgerSummary.totalChargesInr)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
            <div className="text-[11px] text-[var(--ts-text-muted)]">Corporate Actions</div>
            <div className="mt-1 text-sm font-semibold text-white ts-tabular">
              {ledgerSummary.corporateActionCount} event
              {ledgerSummary.corporateActionCount === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {(['ALL', ...Object.keys(TX_TYPE_LABELS)] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilterType(key)}
            className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              filterType === key
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)] hover:text-white'
            }`}
          >
            {key === 'ALL' ? 'All Entries' : TX_TYPE_LABELS[key as PortfolioTransactionTypeDto]}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
          title="No historical ledger entries recorded"
          description="Log past buys, partial sales, dividends, bonus issues, or split adjustments to track realized P&L and cash-flow-weighted returns."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                <th scope="col" className="px-3 py-2.5">Date</th>
                <th scope="col" className="px-3 py-2.5">Entry Type</th>
                <th scope="col" className="px-3 py-2.5">Instrument</th>
                <th scope="col" className="px-3 py-2.5 text-right">Qty / Ratio</th>
                <th scope="col" className="px-3 py-2.5 text-right">Recorded Price / Cash</th>
                <th scope="col" className="px-3 py-2.5 text-right">Charges</th>
                <th scope="col" className="px-3 py-2.5">Notes</th>
                <th scope="col" className="px-3 py-2.5 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ts-border-subtle)]">
              {filtered.map((tx) => (
                <tr key={tx.id}>
                  <td className="px-3 py-2.5 text-slate-300 ts-tabular">{tx.entryDate}</td>
                  <td className="px-3 py-2.5 font-medium text-white">
                    {TX_TYPE_LABELS[tx.entryType]}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-white">
                    {tx.symbol}{' '}
                    <span className="font-normal text-emerald-400">{tx.exchange}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-200 ts-tabular">
                    {tx.entryType === 'SPLIT_ADJUSTMENT'
                      ? `${tx.splitRatio ?? '—'}x`
                      : tx.quantity > 0
                        ? tx.quantity
                        : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-200 ts-tabular">
                    {tx.cashAmountInr !== null
                      ? formatInrAmount(Number(tx.cashAmountInr))
                      : Number(tx.recordedPriceInr) > 0
                        ? formatInrAmount(Number(tx.recordedPriceInr))
                        : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-400 ts-tabular">
                    {formatInrAmount(Number(tx.chargesInr))}
                  </td>
                  <td className="max-w-[200px] truncate px-3 py-2.5 text-[11px] text-[var(--ts-text-muted)]">
                    {tx.notes || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      aria-label={`Delete transaction ${tx.symbol} on ${tx.entryDate}`}
                      onClick={() => void onDeleteTransaction(tx.id)}
                      className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Non-Executable Historical Transaction"
        description="For personal recordkeeping and P&L calculation only. TradeSmart AI never places or executes brokerage orders."
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {formError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-200">
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Entry Type"
              value={draft.entryType}
              onChange={(v) =>
                setDraft((prev) => ({ ...prev, entryType: v as PortfolioTransactionTypeDto }))
              }
              options={Object.entries(TX_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <TextInput
              label="Entry Date"
              type="date"
              required
              value={draft.entryDate}
              onChange={(e) => setDraft((prev) => ({ ...prev, entryDate: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Ticker Symbol"
              placeholder="e.g., RELIANCE"
              required
              value={draft.symbol}
              onChange={(e) => setDraft((prev) => ({ ...prev, symbol: e.target.value }))}
            />
            <Select
              label="Exchange"
              value={draft.exchange}
              onChange={(v) => setDraft((prev) => ({ ...prev, exchange: v as ExchangeCode }))}
              options={[
                { value: 'NSE', label: 'NSE' },
                { value: 'BSE', label: 'BSE' },
              ]}
            />
          </div>

          {(draft.entryType === 'MANUAL_BUY_RECORD' ||
            draft.entryType === 'MANUAL_SELL_RECORD' ||
            draft.entryType === 'BONUS_RECORD') && (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput
                label="Quantity"
                type="number"
                min="0.0001"
                step="any"
                required
                value={draft.quantity}
                onChange={(e) => setDraft((prev) => ({ ...prev, quantity: e.target.value }))}
              />
              {draft.entryType !== 'BONUS_RECORD' && (
                <TextInput
                  label="Recorded Price (INR)"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={draft.recordedPriceInr}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, recordedPriceInr: e.target.value }))
                  }
                />
              )}
            </div>
          )}

          {draft.entryType === 'SPLIT_ADJUSTMENT' && (
            <TextInput
              label="Split Ratio (e.g. 2 for 2-for-1 split)"
              type="number"
              min="0.01"
              step="any"
              required
              value={draft.splitRatio}
              onChange={(e) => setDraft((prev) => ({ ...prev, splitRatio: e.target.value }))}
            />
          )}

          {(draft.entryType === 'DIVIDEND_RECORD' || draft.entryType === 'OTHER_ADJUSTMENT') && (
            <TextInput
              label="Cash Amount (INR)"
              type="number"
              min="0"
              step="0.01"
              required={draft.entryType === 'DIVIDEND_RECORD'}
              value={draft.cashAmountInr}
              onChange={(e) => setDraft((prev) => ({ ...prev, cashAmountInr: e.target.value }))}
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Brokerage / Statutory Charges (INR)"
              type="number"
              min="0"
              step="0.01"
              value={draft.chargesInr}
              onChange={(e) => setDraft((prev) => ({ ...prev, chargesInr: e.target.value }))}
            />
            <TextInput
              label="Reference Key (Optional, Duplicate Guard)"
              placeholder="e.g., CN-2026-001"
              value={draft.referenceKey}
              onChange={(e) => setDraft((prev) => ({ ...prev, referenceKey: e.target.value }))}
            />
          </div>

          <TextInput
            label="Notes (Optional)"
            placeholder="Historical contract note reference or dividend memo"
            value={draft.notes}
            onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
          />

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm" loading={saving}>
              Save Record
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </GlassCard>
  );
}

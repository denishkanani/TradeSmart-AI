import React, { useCallback, useEffect, useState } from 'react';
import { Activity, BarChart3, Briefcase, Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  addPortfolioHolding,
  createPortfolio,
  deletePortfolio,
  deletePortfolioHolding,
  fetchPortfolioDetail,
  fetchPortfolios,
} from '../services/apiClient';
import type {
  ExchangeCode,
  PortfolioDetailResponse,
  PortfolioTrackerWithSummaryDto,
} from '../types/foundation';
import { formatInrAmount } from '../utils/dashboardModel';
import { formatIstTimestamp } from '../utils/marketStatus';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PortfolioSummaryCard,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  Select,
  TextInput,
  TierBadge,
  type MarketDirection,
} from '../components/ui';

export interface PortfolioTrackerPageProps {
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
}

export function PortfolioTrackerPage({ onNavigate }: PortfolioTrackerPageProps) {
  const { isAuthenticated, isDatabaseConnected, executeWithAuth, user } = useAuth();
  const [portfolios, setPortfolios] = useState<PortfolioTrackerWithSummaryDto[]>([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PortfolioDetailResponse | null>(null);
  const [quota, setQuota] = useState<{ maxTrackedPortfolios: number; maxHoldingsPerPortfolio: number } | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newPortfolioName, setNewPortfolioName] = useState('');
  const [creatingPortfolio, setCreatingPortfolio] = useState(false);

  const [holdingModalOpen, setHoldingModalOpen] = useState(false);
  const [holdingDraft, setHoldingDraft] = useState({
    symbol: '',
    exchange: 'NSE' as ExchangeCode,
    quantity: '',
    averagePurchasePriceInr: '',
    purchaseDate: '2026-02-01',
    sector: 'Technology',
    notes: '',
  });
  const [savingHolding, setSavingHolding] = useState(false);

  const loadPortfolios = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await executeWithAuth((token) => fetchPortfolios(token));
      setPortfolios(res.portfolios);
      setQuota({
        maxTrackedPortfolios: res.quota.maxTrackedPortfolios,
        maxHoldingsPerPortfolio: res.quota.maxHoldingsPerPortfolio,
      });
      if (res.portfolios.length > 0) {
        setSelectedPortfolioId((prev) =>
          prev && res.portfolios.some((p) => p.id === prev) ? prev : res.portfolios[0].id,
        );
      } else {
        setSelectedPortfolioId(null);
        setDetail(null);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load portfolios.');
    } finally {
      setLoading(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  const loadDetail = useCallback(
    async (portfolioId: string) => {
      if (!isAuthenticated) return;
      try {
        const res = await executeWithAuth((token) => fetchPortfolioDetail(token, portfolioId));
        setDetail(res);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load holdings.');
      }
    },
    [executeWithAuth, isAuthenticated],
  );

  useEffect(() => {
    loadPortfolios();
  }, [loadPortfolios]);

  useEffect(() => {
    if (selectedPortfolioId) {
      loadDetail(selectedPortfolioId);
    }
  }, [selectedPortfolioId, loadDetail]);

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (newPortfolioName.trim().length < 2) {
      setErrorMessage('Portfolio name must be at least 2 characters.');
      return;
    }
    setCreatingPortfolio(true);
    try {
      const res = await executeWithAuth((token) => createPortfolio(token, newPortfolioName.trim()));
      setNewPortfolioName('');
      await loadPortfolios();
      setSelectedPortfolioId(res.portfolio.id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to create portfolio.');
    } finally {
      setCreatingPortfolio(false);
    }
  };

  const handleDeletePortfolio = async (portfolioId: string) => {
    setErrorMessage(null);
    try {
      await executeWithAuth((token) => deletePortfolio(token, portfolioId));
      await loadPortfolios();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete portfolio.');
    }
  };

  const handleAddHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPortfolioId) return;
    setErrorMessage(null);
    setSavingHolding(true);
    try {
      await executeWithAuth((token) =>
        addPortfolioHolding(token, selectedPortfolioId, {
          exchange: holdingDraft.exchange,
          symbol: holdingDraft.symbol.trim().toUpperCase(),
          quantity: Number(holdingDraft.quantity),
          averagePurchasePriceInr: Number(holdingDraft.averagePurchasePriceInr),
          purchaseDate: holdingDraft.purchaseDate,
          sector: holdingDraft.sector.trim() || 'Unclassified',
          notes: holdingDraft.notes.trim(),
        }),
      );
      setHoldingDraft({
        symbol: '',
        exchange: 'NSE',
        quantity: '',
        averagePurchasePriceInr: '',
        purchaseDate: '2026-02-01',
        sector: 'Technology',
        notes: '',
      });
      setHoldingModalOpen(false);
      await loadDetail(selectedPortfolioId);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save manual holding.');
    } finally {
      setSavingHolding(false);
    }
  };

  const handleDeleteHolding = async (holdingId: string) => {
    if (!selectedPortfolioId) return;
    setErrorMessage(null);
    try {
      await executeWithAuth((token) => deletePortfolioHolding(token, selectedPortfolioId, holdingId));
      await loadDetail(selectedPortfolioId);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove holding.');
    }
  };

  const pnlTotal = detail?.summary.totalUnrealizedPnlInr ?? null;
  const pnlPct = detail?.summary.totalUnrealizedPnlPct ?? null;
  const pnlDirection: MarketDirection =
    pnlTotal === null ? 'neutral' : pnlTotal > 0 ? 'positive' : pnlTotal < 0 ? 'negative' : 'neutral';

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard variant="emerald" padding="md" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-white">Manual Portfolio Tracker</h1>
            <TierBadge tier={user?.tier ?? 'FREE'} />
          </div>
          <p className="text-xs font-medium text-emerald-300">
            Manual Portfolio Tracking — No trading or fund custody.
          </p>
          <p className="text-xs text-[var(--ts-text-secondary)]">
            Record holdings held at your external NSE/BSE broker. Estimated market value &amp; unrealized P&amp;L compute automatically when verified prices exist for every holding, and remain null otherwise.
          </p>
        </div>

        {quota && (
          <div className="text-xs text-[var(--ts-text-muted)] ts-tabular shrink-0">
            Portfolios: <strong className="text-white">{portfolios.length}</strong> / {quota.maxTrackedPortfolios} · Max holdings:{' '}
            <strong className="text-white">{quota.maxHoldingsPerPortfolio}</strong>
          </div>
        )}
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}

      {!isAuthenticated ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
            title="Sign in to save manual portfolio trackers"
            description={
              isDatabaseConnected
                ? 'Your manually entered equity holdings, cost basis, and notes persist securely to your PostgreSQL account.'
                : 'PostgreSQL persistence requires DATABASE_URL configuration. Meanwhile, you can test calculations in the Overview Manual Portfolio Preview.'
            }
            action={
              <div className="flex flex-wrap gap-2">
                <PrimaryButton size="sm" onClick={() => onNavigate('login')}>
                  Sign In
                </PrimaryButton>
                <SecondaryButton size="sm" onClick={() => onNavigate('register')}>
                  Create Account
                </SecondaryButton>
              </div>
            }
          />
        </GlassCard>
      ) : (
        <>
          <GlassCard padding="md" className="space-y-4">
            <form onSubmit={handleCreatePortfolio} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <TextInput
                  label="Create Portfolio Tracker"
                  placeholder="e.g., Long-Term Core NSE Holdings"
                  value={newPortfolioName}
                  onChange={(e) => setNewPortfolioName(e.target.value)}
                />
              </div>
              <PrimaryButton
                type="submit"
                size="md"
                loading={creatingPortfolio}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                Create Tracker
              </PrimaryButton>
            </form>

            {portfolios.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {portfolios.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                      selectedPortfolioId === p.id
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] text-[var(--ts-text-secondary)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPortfolioId(p.id)}
                      className="font-medium hover:text-white"
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete portfolio ${p.name}`}
                      onClick={() => handleDeletePortfolio(p.id)}
                      className="text-[var(--ts-text-muted)] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          {loading ? (
            <LoadingSkeleton variant="table" rows={4} />
          ) : !detail ? (
            <GlassCard padding="lg">
              <EmptyState
                icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
                title="No portfolio trackers created yet"
                description="Create a manual portfolio tracker above to log NSE/BSE holdings."
              />
            </GlassCard>
          ) : (
            <GlassCard padding="md" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">{detail.portfolio.name}</h2>
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    {detail.liveValuationStatus.reason}
                    {detail.liveValuationStatus.lastUpdatedAt
                      ? ` · Updated: ${formatIstTimestamp(detail.liveValuationStatus.lastUpdatedAt)}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SecondaryButton
                    size="sm"
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => void loadDetail(detail.portfolio.id)}
                  >
                    Refresh Valuation
                  </SecondaryButton>
                  <PrimaryButton
                    size="sm"
                    leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => setHoldingModalOpen(true)}
                  >
                    Log Manual Holding
                  </PrimaryButton>
                </div>
              </div>

              {detail.liveValuationStatus.staleWarning && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  {detail.liveValuationStatus.staleWarning}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <PortfolioSummaryCard
                  variant="emerald"
                  title="Total Invested Amount"
                  valueText={formatInrAmount(detail.summary.totalInvestedAmountInr)}
                  deltaText={`${detail.holdings.length} holdings`}
                  deltaDirection="neutral"
                  subtitle="Exact decimal cost basis in INR"
                  icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
                />
                <PortfolioSummaryCard
                  title="Estimated Current Value"
                  valueText={formatInrAmount(detail.summary.totalCurrentEstimatedValueInr)}
                  deltaText={
                    detail.summary.valuationComplete
                      ? detail.liveValuationStatus.feedMode ?? 'Verified'
                      : 'Unavailable'
                  }
                  deltaDirection="neutral"
                  subtitle={
                    detail.summary.valuationComplete
                      ? `Valued via ${detail.liveValuationStatus.providerName ?? 'verified feed'}`
                      : 'Null until verified exchange quotes exist for all holdings'
                  }
                  icon={<Activity className="h-4 w-4" aria-hidden="true" />}
                />
                <PortfolioSummaryCard
                  title="Unrealized P&L"
                  valueText={formatInrAmount(pnlTotal)}
                  deltaText={
                    pnlPct === null
                      ? 'Unavailable'
                      : `${pnlPct > 0 ? '+' : ''}${pnlPct.toFixed(2)}%`
                  }
                  deltaDirection={pnlDirection}
                  subtitle="Never fabricated without real quotes"
                  icon={<BarChart3 className="h-4 w-4" aria-hidden="true" />}
                />
                <PortfolioSummaryCard
                  title="Top Allocation"
                  valueText={
                    detail.summary.stockBreakdown.length > 0
                      ? `${detail.summary.stockBreakdown[0].symbol} ${detail.summary.stockBreakdown[0].allocationByCostPct}%`
                      : '0 holdings'
                  }
                  deltaText="Cost Basis"
                  deltaDirection="neutral"
                  subtitle="Share of invested capital"
                  icon={<Layers className="h-4 w-4" aria-hidden="true" />}
                />
              </div>

              {detail.holdings.length === 0 ? (
                <EmptyState
                  icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
                  title="No holdings logged in this tracker"
                  description="Add manually entered NSE/BSE equity lots using Log Manual Holding."
                />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                        <th scope="col" className="px-4 py-2.5">Instrument</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Qty</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Avg Price</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Last Feed Price</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Invested</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Allocation</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Est. Value / P&amp;L</th>
                        <th scope="col" className="px-4 py-2.5 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                      {detail.summary.stockBreakdown.map((row) => {
                        const rowPnl = row.unrealizedPnlInr;
                        const rowPct = row.unrealizedPnlPct;
                        const rowColor =
                          rowPnl === null
                            ? 'text-[var(--ts-text-muted)]'
                            : rowPnl > 0
                              ? 'text-emerald-400'
                              : rowPnl < 0
                                ? 'text-rose-400'
                                : 'text-slate-300';

                        return (
                          <tr key={row.holdingId}>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-white">
                                {row.symbol} <span className="font-normal text-emerald-400">{row.exchange}</span>
                              </div>
                              <div className="text-[11px] text-[var(--ts-text-subtle)]">
                                {row.purchaseDate}
                                {row.notes ? ` · ${row.notes}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-right ts-tabular text-slate-200">{row.quantity}</td>
                            <td className="px-4 py-2.5 text-right ts-tabular text-slate-200">
                              {formatInrAmount(row.averagePurchasePriceInr)}
                            </td>
                            <td className="px-4 py-2.5 text-right ts-tabular text-slate-200">
                              {row.currentPriceInr === null
                                ? 'Price unavailable.'
                                : formatInrAmount(row.currentPriceInr)}
                            </td>
                            <td className="px-4 py-2.5 text-right ts-tabular font-medium text-white">
                              {formatInrAmount(row.investedAmountInr)}
                            </td>
                            <td className="px-4 py-2.5 text-right ts-tabular text-emerald-300">
                              {row.allocationByCostPct}%
                            </td>
                            <td className="px-4 py-2.5 text-right ts-tabular">
                              {row.currentEstimatedValueInr === null ? (
                                <span className="text-[var(--ts-text-muted)]">Price unavailable.</span>
                              ) : (
                                <div>
                                  <div className="font-medium text-white">
                                    {formatInrAmount(row.currentEstimatedValueInr)}
                                  </div>
                                  <div className={`text-[11px] ${rowColor}`}>
                                    {rowPnl !== null ? `${rowPnl > 0 ? '+' : ''}${formatInrAmount(rowPnl)}` : '—'}
                                    {rowPct !== null ? ` (${rowPct > 0 ? '+' : ''}${rowPct.toFixed(2)}%)` : ''}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                aria-label={`Remove ${row.symbol} holding`}
                                onClick={() => handleDeleteHolding(row.holdingId)}
                                className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          )}
        </>
      )}

      <Modal
        open={holdingModalOpen}
        onClose={() => setHoldingModalOpen(false)}
        title="Log Manual Portfolio Holding"
        description="Track personal NSE/BSE holdings in PostgreSQL. No wallets, cash balances, or trade execution."
      >
        <form onSubmit={handleAddHolding} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Ticker Symbol"
              placeholder="e.g., INFY"
              required
              value={holdingDraft.symbol}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, symbol: e.target.value }))}
            />
            <Select
              label="Exchange"
              value={holdingDraft.exchange}
              onChange={(v) => setHoldingDraft((prev) => ({ ...prev, exchange: v as ExchangeCode }))}
              options={[
                { value: 'NSE', label: 'NSE' },
                { value: 'BSE', label: 'BSE' },
              ]}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Quantity"
              type="number"
              min="0.0001"
              step="any"
              required
              value={holdingDraft.quantity}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, quantity: e.target.value }))}
            />
            <TextInput
              label="Avg Purchase Price (INR)"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={holdingDraft.averagePurchasePriceInr}
              onChange={(e) =>
                setHoldingDraft((prev) => ({ ...prev, averagePurchasePriceInr: e.target.value }))
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Purchase Date"
              type="date"
              required
              value={holdingDraft.purchaseDate}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, purchaseDate: e.target.value }))}
            />
            <TextInput
              label="Notes (Optional)"
              placeholder="Long-term research thesis"
              value={holdingDraft.notes}
              onChange={(e) => setHoldingDraft((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setHoldingModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm" loading={savingHolding}>
              Save Holding
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </ResponsiveContainer>
  );
}

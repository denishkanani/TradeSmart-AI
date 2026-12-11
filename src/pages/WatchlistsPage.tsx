import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, Edit3, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  addWatchlistSymbol,
  createWatchlist,
  deleteWatchlist,
  fetchWatchlists,
  removeWatchlistSymbol,
  renameWatchlist,
} from '../services/apiClient';
import type {
  ExchangeCode,
  FeedStatusBannerDto,
  WatchlistWithItemsDto,
} from '../types/foundation';
import { formatInrAmount } from '../utils/dashboardModel';
import { formatIstTimestamp } from '../utils/marketStatus';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  Select,
  TextInput,
  TierBadge,
} from '../components/ui';

export interface WatchlistsPageProps {
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
}

export function WatchlistsPage({ onNavigate }: WatchlistsPageProps) {
  const { isAuthenticated, isDatabaseConnected, executeWithAuth, user } = useAuth();
  const [watchlists, setWatchlists] = useState<WatchlistWithItemsDto[]>([]);
  const [feedStatus, setFeedStatus] = useState<FeedStatusBannerDto | null>(null);
  const [quota, setQuota] = useState<{ maxWatchlists: number; maxSymbolsPerWatchlist: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const [newListName, setNewListName] = useState('');
  const [creatingList, setCreatingList] = useState(false);

  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [symbolInput, setSymbolInput] = useState('');
  const [exchangeInput, setExchangeInput] = useState<ExchangeCode>('NSE');
  const [addingSymbol, setAddingSymbol] = useState(false);

  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await executeWithAuth((token) => fetchWatchlists(token));
      setWatchlists(res.watchlists);
      setFeedStatus(res.feedStatus ?? null);
      setQuota({
        maxWatchlists: res.quota.maxWatchlists,
        maxSymbolsPerWatchlist: res.quota.maxSymbolsPerWatchlist,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load saved watchlists.');
    } finally {
      setLoading(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setNoticeMessage(null);
    if (newListName.trim().length < 2) {
      setErrorMessage('Watchlist name must be at least 2 characters.');
      return;
    }
    setCreatingList(true);
    try {
      const res = await executeWithAuth((token) => createWatchlist(token, newListName.trim()));
      setWatchlists((prev) => [...prev, res.watchlist]);
      setNewListName('');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to create watchlist.');
    } finally {
      setCreatingList(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    try {
      const res = await executeWithAuth((token) =>
        renameWatchlist(token, renameTarget.id, renameTarget.name.trim()),
      );
      setWatchlists((prev) => prev.map((w) => (w.id === res.watchlist.id ? res.watchlist : w)));
      setRenameTarget(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to rename watchlist.');
    }
  };

  const handleDeleteWatchlist = async (watchlistId: string) => {
    setErrorMessage(null);
    try {
      await executeWithAuth((token) => deleteWatchlist(token, watchlistId));
      setWatchlists((prev) => prev.filter((w) => w.id !== watchlistId));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete watchlist.');
    }
  };

  const handleAddSymbol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedListId) return;
    setErrorMessage(null);
    setNoticeMessage(null);
    setAddingSymbol(true);
    try {
      const res = await executeWithAuth((token) =>
        addWatchlistSymbol(token, selectedListId, {
          exchange: exchangeInput,
          symbol: symbolInput.trim().toUpperCase(),
        }),
      );
      setWatchlists((prev) =>
        prev.map((wl) =>
          wl.id === selectedListId ? { ...wl, items: [...wl.items, res.item] } : wl,
        ),
      );
      setSymbolInput('');
      setSelectedListId(null);
      setNoticeMessage(res.validation.notice);
      void loadData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to add symbol.');
    } finally {
      setAddingSymbol(false);
    }
  };

  const handleRemoveSymbol = async (watchlistId: string, itemId: string) => {
    setErrorMessage(null);
    try {
      await executeWithAuth((token) => removeWatchlistSymbol(token, watchlistId, itemId));
      setWatchlists((prev) =>
        prev.map((wl) =>
          wl.id === watchlistId ? { ...wl, items: wl.items.filter((i) => i.id !== itemId) } : wl,
        ),
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to remove symbol.');
    }
  };

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard padding="md" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-white">NSE &amp; BSE Watchlists</h1>
            <TierBadge tier={user?.tier ?? 'FREE'} />
          </div>
          <p className="text-xs text-[var(--ts-text-secondary)]">
            Persisted watchlists governed by server-side subscription quotas with verified market quotes when configured.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {quota && (
            <div className="text-xs text-[var(--ts-text-muted)] ts-tabular">
              Watchlists: <strong className="text-white">{watchlists.length}</strong> / {quota.maxWatchlists} · Max symbols/list:{' '}
              <strong className="text-white">{quota.maxSymbolsPerWatchlist}</strong>
            </div>
          )}
          {isAuthenticated && (
            <SecondaryButton
              size="sm"
              loading={loading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void loadData()}
            >
              Refresh Quotes
            </SecondaryButton>
          )}
        </div>
      </GlassCard>

      {feedStatus && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-4 py-2.5 text-xs text-[var(--ts-text-secondary)]">
          <span>
            Feed: <strong className="text-white">{feedStatus.providerName ?? 'Unconfigured'}</strong> ({feedStatus.feedMode}) ·{' '}
            {feedStatus.message}
          </span>
          {feedStatus.lastUpdatedAt && (
            <span className="ts-tabular text-[var(--ts-text-muted)]">
              Updated: {formatIstTimestamp(feedStatus.lastUpdatedAt)}
            </span>
          )}
        </div>
      )}

      {feedStatus?.staleWarning && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          {feedStatus.staleWarning}
        </div>
      )}

      {errorMessage && <ErrorState message={errorMessage} />}
      {noticeMessage && (
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 text-xs text-sky-200">
          {noticeMessage}
        </div>
      )}

      {!isAuthenticated ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={<Bookmark className="h-6 w-6" aria-hidden="true" />}
            title="Sign in to save NSE & BSE watchlists"
            description={
              isDatabaseConnected
                ? 'Watchlists and tracked symbols persist to your authenticated PostgreSQL account across sessions.'
                : 'PostgreSQL persistence requires DATABASE_URL to be configured. Sign in once configured to save watchlists.'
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
          <GlassCard padding="md">
            <form onSubmit={handleCreateWatchlist} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <TextInput
                  label="Create New Watchlist"
                  placeholder="e.g., NIFTY Large-Cap Momentum"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                />
              </div>
              <PrimaryButton
                type="submit"
                size="md"
                loading={creatingList}
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              >
                Create Watchlist
              </PrimaryButton>
            </form>
          </GlassCard>

          {loading ? (
            <LoadingSkeleton variant="table" rows={4} />
          ) : watchlists.length === 0 ? (
            <GlassCard padding="lg">
              <EmptyState
                icon={<Bookmark className="h-6 w-6" aria-hidden="true" />}
                title="No saved watchlists yet"
                description="Create your first NSE/BSE watchlist above to track equity symbols."
              />
            </GlassCard>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {watchlists.map((wl) => (
                <GlassCard key={wl.id} padding="md" className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-white">{wl.name}</h2>
                      <p className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                        {wl.items.length} / {quota?.maxSymbolsPerWatchlist ?? 10} symbols
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <SecondaryButton
                        size="sm"
                        leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => setSelectedListId(wl.id)}
                      >
                        Add Symbol
                      </SecondaryButton>
                      <button
                        type="button"
                        aria-label={`Rename watchlist ${wl.name}`}
                        onClick={() => setRenameTarget({ id: wl.id, name: wl.name })}
                        className="rounded p-1.5 text-[var(--ts-text-muted)] hover:text-white"
                      >
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete watchlist ${wl.name}`}
                        onClick={() => handleDeleteWatchlist(wl.id)}
                        className="rounded p-1.5 text-[var(--ts-text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {wl.items.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--ts-border-subtle)] p-4 text-center text-xs text-[var(--ts-text-muted)]">
                      No symbols added yet. Use Add Symbol to add NSE or BSE tickers.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                            <th scope="col" className="px-3 py-2">Symbol</th>
                            <th scope="col" className="px-3 py-2">Exchange</th>
                            <th scope="col" className="px-3 py-2 text-right">Last Feed Price</th>
                            <th scope="col" className="px-3 py-2 text-right">Mode / Time</th>
                            <th scope="col" className="px-3 py-2 text-right">Remove</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                          {wl.items.map((item) => {
                            const q = item.quote;
                            const pct = q?.changePercent ?? null;
                            const pctColor =
                              pct === null
                                ? 'text-[var(--ts-text-muted)]'
                                : pct > 0
                                  ? 'text-emerald-400'
                                  : pct < 0
                                    ? 'text-rose-400'
                                    : 'text-slate-300';

                            return (
                              <tr key={item.id}>
                                <td className="px-3 py-2 font-semibold text-white">{item.symbol}</td>
                                <td className="px-3 py-2 text-emerald-400">{item.exchange}</td>
                                <td className="px-3 py-2 text-right ts-tabular">
                                  {q && q.lastPrice !== null ? (
                                    <div>
                                      <div className="font-medium text-white">{formatInrAmount(q.lastPrice)}</div>
                                      <div className={`text-[11px] ${pctColor}`}>
                                        {pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-[var(--ts-text-subtle)]">Price unavailable.</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-[11px] text-[var(--ts-text-muted)]">
                                  {q ? (
                                    <div>
                                      <div>{q.provenance.feedMode}</div>
                                      <div>{formatIstTimestamp(q.provenance.exchangeTimestamp ?? q.provenance.marketTimestamp)}</div>
                                    </div>
                                  ) : (
                                    'Unavailable'
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    aria-label={`Remove ${item.symbol} from ${wl.name}`}
                                    onClick={() => handleRemoveSymbol(wl.id, item.id)}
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
              ))}
            </div>
          )}
        </>
      )}

      <Modal
        open={selectedListId !== null}
        onClose={() => setSelectedListId(null)}
        title="Add NSE / BSE Symbol"
        description="Format validated locally; exchange directory verification & live quotes apply when a verified provider is configured."
      >
        <form onSubmit={handleAddSymbol} className="space-y-3 text-xs">
          <TextInput
            label="Stock Symbol"
            placeholder="e.g., TCS or RELIANCE"
            required
            value={symbolInput}
            onChange={(e) => setSymbolInput(e.target.value)}
          />
          <Select
            label="Exchange"
            value={exchangeInput}
            onChange={(v) => setExchangeInput(v as ExchangeCode)}
            options={[
              { value: 'NSE', label: 'NSE' },
              { value: 'BSE', label: 'BSE' },
            ]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setSelectedListId(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm" loading={addingSymbol}>
              Add to Watchlist
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Rename Watchlist"
      >
        <form onSubmit={handleRenameSubmit} className="space-y-3 text-xs">
          <TextInput
            label="Watchlist Name"
            required
            value={renameTarget?.name ?? ''}
            onChange={(e) =>
              setRenameTarget((prev) => (prev ? { ...prev, name: e.target.value } : null))
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setRenameTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm">
              Save Name
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </ResponsiveContainer>
  );
}

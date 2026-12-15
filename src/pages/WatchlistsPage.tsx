import React, { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  CandlestickChart,
  Edit3,
  GitCompare,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  addWatchlistSymbol,
  createWatchlist,
  createAngelOneFeedTicket,
  deleteWatchlist,
  fetchWatchlists,
  removeWatchlistSymbol,
  renameWatchlist,
  updateWatchlistItemNotesApi,
} from '../services/apiClient';
import type {
  ExchangeCode,
  FeedStatusBannerDto,
  WatchlistSortFieldDto,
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
  onOpenStockChart?: (exchange: ExchangeCode, symbol: string) => void;
  onCompareSymbols?: (instruments: Array<{ exchange: ExchangeCode; symbol: string }>) => void;
}

export function WatchlistsPage({
  onNavigate,
  onOpenStockChart,
  onCompareSymbols,
}: WatchlistsPageProps) {
  const { isAuthenticated, isDatabaseConnected, executeWithAuth, user } = useAuth();
  const [watchlists, setWatchlists] = useState<WatchlistWithItemsDto[]>([]);
  const [feedStatus, setFeedStatus] = useState<FeedStatusBannerDto | null>(null);
  const [liveQuotes, setLiveQuotes] = useState<Record<string, {
    lastTradedPrice: number;
    exchangeTimestamp: number;
    receivedAt: string;
  }>>({});
  const [liveFeedStatus, setLiveFeedStatus] = useState('DISCONNECTED');
  const [quota, setQuota] = useState<{
    maxWatchlists: number;
    maxSymbolsPerWatchlist: number;
    maxComparisonInstruments: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Phase 7 Watchlist Intelligence query controls
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<WatchlistSortFieldDto>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [newListName, setNewListName] = useState('');
  const [creatingList, setCreatingList] = useState(false);

  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [symbolInput, setSymbolInput] = useState('');
  const [exchangeInput, setExchangeInput] = useState<ExchangeCode>('NSE');
  const [symbolNotesInput, setSymbolNotesInput] = useState('');
  const [addingSymbol, setAddingSymbol] = useState(false);

  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [noteTarget, setNoteTarget] = useState<{
    watchlistId: string;
    itemId: string;
    symbol: string;
    exchange: ExchangeCode;
    notes: string;
  } | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  const loadData = useCallback(
    async (overrides?: {
      sortBy?: WatchlistSortFieldDto;
      sortDir?: 'asc' | 'desc';
      q?: string;
    }) => {
      if (!isAuthenticated) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await executeWithAuth((token) =>
          fetchWatchlists(token, {
            sortBy: overrides?.sortBy ?? sortBy,
            sortDir: overrides?.sortDir ?? sortDir,
            q: overrides && 'q' in overrides ? overrides.q : searchQuery,
          }),
        );
        setWatchlists(res.watchlists);
        setFeedStatus(res.feedStatus ?? null);
        setQuota({
          maxWatchlists: res.quota.maxWatchlists,
          maxSymbolsPerWatchlist: res.quota.maxSymbolsPerWatchlist,
          maxComparisonInstruments: res.quota.maxComparisonInstruments ?? 2,
        });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load saved watchlists.');
      } finally {
        setLoading(false);
      }
    },
    [executeWithAuth, isAuthenticated, searchQuery, sortBy, sortDir],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Angel One private live feed: subscribe only to symbols in the current watchlists.
  const liveSubscriptionKey = JSON.stringify(
    [...new Map(
      watchlists.flatMap((list) =>
        list.items.map((item) => [
          `${item.exchange}:${item.symbol}`,
          { exchange: item.exchange, symbol: item.symbol },
        ] as const),
      ),
    ).values()].filter(
      (item) => item.exchange === 'NSE' || item.exchange === 'BSE',
    ),
  );

  useEffect(() => {
    if (!isAuthenticated || !liveSubscriptionKey || liveSubscriptionKey === '[]') {
      setLiveFeedStatus('DISCONNECTED');
      setLiveQuotes({});
      return;
    }

    let cancelled = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryCount = 0;
    let sessionExpired = false;

    const scheduleReconnect = () => {
      if (cancelled || retryTimer) return;

      if (retryCount >= 8) {
        setLiveFeedStatus('RECONNECT_LIMIT_REACHED');
        return;
      }

      const delay = Math.min(2_000 * (2 ** retryCount), 30_000);
      retryCount += 1;
      setLiveFeedStatus('RECONNECTING');

      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connectLiveFeed();
      }, delay);
    };

    const connectLiveFeed = async () => {
      if (cancelled) return;

      try {
        setLiveFeedStatus(retryCount > 0 ? 'RECONNECTING' : 'CONNECTING');

        const subscriptions = JSON.parse(liveSubscriptionKey) as Array<{
          exchange: 'NSE' | 'BSE';
          symbol: string;
        }>;

        // Every reconnect must obtain a fresh, single-use ticket.
        const ticketData = await executeWithAuth((token) =>
          createAngelOneFeedTicket(token, subscriptions),
        );

        if (cancelled) return;

        const instrumentMap = new Map(
          ticketData.instruments.map((instrument) => [
            `${instrument.exchangeType}:${instrument.token}`,
            `${instrument.exchange}:${instrument.symbol}`,
          ]),
        );

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const nextSocket = new WebSocket(
          `${protocol}//${window.location.host}/api/v1/angelone/live`,
          ['tradesmart-live', `ticket.${ticketData.ticket}`],
        );

        socket = nextSocket;

        nextSocket.onopen = () => {
          if (!cancelled) setLiveFeedStatus('CONNECTED');
        };

        nextSocket.onmessage = (event) => {
          if (cancelled || typeof event.data !== 'string') return;

          try {
            const message = JSON.parse(event.data) as {
              type?: string;
              data?: {
                exchangeType?: number;
                token?: string;
                lastTradedPrice?: number;
                exchangeTimestamp?: number;
                receivedAt?: string;
              };
              message?: string;
            };

            if (message.type === 'connected') {
              setLiveFeedStatus('CONNECTED');
              return;
            }

            if (message.type === 'status') {
              if (message.data?.toString() === 'CONNECTED') {
                setLiveFeedStatus('CONNECTED');
              }
              return;
            }

            if (message.type === 'error') {
              const errorText = message.message ?? '';
              const isSessionExpired =
                /session|login|credential|token expired|unauthorized/i.test(errorText);

              sessionExpired = isSessionExpired;

              if (sessionExpired) {
                setLiveQuotes({});
                setLiveFeedStatus('SESSION_REQUIRED');
              } else {
                setLiveFeedStatus('ERROR');
              }

              nextSocket.close();
              return;
            }

            if (message.type !== 'tick' || !message.data) return;

            const tick = message.data;
            const key = `${tick.exchangeType}:${tick.token}`;
            const watchlistKey = instrumentMap.get(key);

            if (
              !watchlistKey ||
              typeof tick.lastTradedPrice !== 'number' ||
              !Number.isFinite(tick.lastTradedPrice) ||
              tick.lastTradedPrice < 0
            ) return;

            retryCount = 0;

            setLiveQuotes((previous) => ({
              ...previous,
              [watchlistKey]: {
                lastTradedPrice: tick.lastTradedPrice!,
                exchangeTimestamp: tick.exchangeTimestamp ?? Date.now(),
                receivedAt: tick.receivedAt ?? new Date().toISOString(),
              },
            }));
            setLiveFeedStatus('CONNECTED');
          } catch {
            // Ignore malformed frames; never fabricate a quote.
          }
        };

        nextSocket.onerror = () => {
          if (!cancelled) setLiveFeedStatus('ERROR');
        };

        nextSocket.onclose = () => {
          if (cancelled) return;

          if (sessionExpired) {
            setLiveFeedStatus('SESSION_REQUIRED');
            setLiveQuotes({});
            return;
          }

          setLiveFeedStatus('DISCONNECTED');
          scheduleReconnect();
        };
      } catch (error) {
        if (cancelled) return;

        const message = error instanceof Error ? error.message : '';
        const requiresLogin = /session|login|credential|not configured/i.test(message);

        if (requiresLogin) {
          sessionExpired = true;
          setLiveQuotes({});
          setLiveFeedStatus('SESSION_REQUIRED');
        } else {
          setLiveFeedStatus('UNAVAILABLE');
          scheduleReconnect();
        }
      }
    };

    void connectLiveFeed();

    return () => {
      cancelled = true;

      if (retryTimer) clearTimeout(retryTimer);

      if (socket && socket.readyState < WebSocket.CLOSING) {
        socket.close(1000, 'Watchlist subscription changed');
      }
    };
  }, [executeWithAuth, isAuthenticated, liveSubscriptionKey]);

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
          notes: symbolNotesInput.trim() || undefined,
        }),
      );
      setWatchlists((prev) =>
        prev.map((wl) =>
          wl.id === selectedListId ? { ...wl, items: [...wl.items, res.item] } : wl,
        ),
      );
      setSymbolInput('');
      setSymbolNotesInput('');
      setSelectedListId(null);
      setNoticeMessage(res.validation.notice);
      void loadData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to add symbol.');
    } finally {
      setAddingSymbol(false);
    }
  };

  const handleSaveItemNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTarget) return;
    setSavingNote(true);
    setErrorMessage(null);
    try {
      const res = await executeWithAuth((token) =>
        updateWatchlistItemNotesApi(
          token,
          noteTarget.watchlistId,
          noteTarget.itemId,
          noteTarget.notes.trim(),
        ),
      );
      setWatchlists((prev) =>
        prev.map((wl) =>
          wl.id === noteTarget.watchlistId
            ? {
                ...wl,
                items: wl.items.map((it) =>
                  it.id === noteTarget.itemId ? { ...it, notes: res.item.notes ?? '' } : it,
                ),
              }
            : wl,
        ),
      );
      setNoteTarget(null);
      setNoticeMessage(`Updated research note for ${noteTarget.exchange}:${noteTarget.symbol}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setSavingNote(false);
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

  const handleCompareWatchlist = (wl: WatchlistWithItemsDto) => {
    const cap = quota?.maxComparisonInstruments ?? 2;
    const instruments = wl.items.slice(0, cap).map((item) => ({
      exchange: item.exchange,
      symbol: item.symbol,
    }));
    if (instruments.length < 2) {
      setErrorMessage('Add at least 2 symbols to a watchlist to compare them side by side.');
      return;
    }
    if (onCompareSymbols) {
      onCompareSymbols(instruments);
    } else {
      onNavigate('stock-screener');
    }
  };

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard padding="md" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-white">NSE &amp; BSE Watchlist Intelligence</h1>
            <TierBadge tier={user?.tier ?? 'FREE'} />
          </div>
          <p className="text-xs text-[var(--ts-text-secondary)]">
            Persisted watchlists with sorting, search, custom research notes, provenance-tagged quotes, and quick side-by-side comparison.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {quota && (
            <div className="mr-1 text-xs text-[var(--ts-text-muted)] ts-tabular">
              Watchlists: <strong className="text-white">{watchlists.length}</strong> / {quota.maxWatchlists} · Max symbols/list:{' '}
              <strong className="text-white">{quota.maxSymbolsPerWatchlist}</strong>
            </div>
          )}
          <SecondaryButton
            size="sm"
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onNavigate('stock-screener')}
          >
            Stock Screener
          </SecondaryButton>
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

      {isAuthenticated && (
        <div className="flex items-center gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-4 py-2 text-xs">
          <span className={`h-2 w-2 rounded-full ${
            liveFeedStatus === 'CONNECTED' ? 'bg-emerald-400' :
            ['CONNECTING', 'RECONNECTING'].includes(liveFeedStatus) ? 'bg-amber-400 animate-pulse' :
            liveFeedStatus === 'ERROR' || liveFeedStatus === 'SESSION_REQUIRED' ? 'bg-rose-400' :
            'bg-slate-500'
          }`} />
          <span className="text-[var(--ts-text-secondary)]">
            Angel One Live Feed: <strong className="text-white">{liveFeedStatus}</strong>
          </span>
          {liveFeedStatus === 'SESSION_REQUIRED' && (
            <span className="text-amber-300">Connect your Angel One session in Account Security.</span>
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
                ? 'Watchlists, tracked symbols, and custom research notes persist to your authenticated PostgreSQL account across sessions.'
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
          <div className="grid gap-4 lg:grid-cols-12">
            <GlassCard padding="md" className="lg:col-span-6">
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

            <GlassCard padding="md" className="lg:col-span-6">
              <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-6">
                  <label
                    htmlFor="watchlist-search-input"
                    className="mb-1 block text-xs font-medium text-[var(--ts-text-secondary)]"
                  >
                    Search Watchlists
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ts-text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      id="watchlist-search-input"
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Symbol, company, or note..."
                      className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] py-2 pl-8 pr-3 text-xs text-white placeholder:text-[var(--ts-text-muted)] focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="watchlist-sort-select"
                    className="mb-1 block text-xs font-medium text-[var(--ts-text-secondary)]"
                  >
                    Sort By
                  </label>
                  <select
                    id="watchlist-sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as WatchlistSortFieldDto)}
                    className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none"
                  >
                    <option value="createdAt">Date Added</option>
                    <option value="symbol">Symbol (A–Z)</option>
                    <option value="exchange">Exchange</option>
                    <option value="lastPrice">Last Price</option>
                    <option value="changePercent">Change %</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="watchlist-dir-select"
                    className="mb-1 block text-xs font-medium text-[var(--ts-text-secondary)]"
                  >
                    Order
                  </label>
                  <select
                    id="watchlist-dir-select"
                    value={sortDir}
                    onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')}
                    className="w-full rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-2 text-xs text-white focus:border-emerald-500/60 focus:outline-none"
                  >
                    <option value="asc">Asc</option>
                    <option value="desc">Desc</option>
                  </select>
                </div>
              </div>
            </GlassCard>
          </div>

          {loading ? (
            <LoadingSkeleton variant="table" rows={4} />
          ) : watchlists.length === 0 ? (
            <GlassCard padding="lg">
              <EmptyState
                icon={<Bookmark className="h-6 w-6" aria-hidden="true" />}
                title="No saved watchlists yet"
                description="Create your first NSE/BSE watchlist above to track equity symbols and custom notes."
              />
            </GlassCard>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {watchlists.map((wl) => (
                <GlassCard key={wl.id} padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-white">{wl.name}</h2>
                      <p className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                        {wl.totalItemCount ?? wl.items.length} / {quota?.maxSymbolsPerWatchlist ?? 10} symbols
                        {searchQuery.trim() ? ` · showing ${wl.items.length} match(es)` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SecondaryButton
                        size="sm"
                        disabled={wl.items.length < 2}
                        leftIcon={<GitCompare className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => handleCompareWatchlist(wl)}
                      >
                        Compare
                      </SecondaryButton>
                      <SecondaryButton
                        size="sm"
                        leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => {
                          setSelectedListId(wl.id);
                          setSymbolNotesInput('');
                        }}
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
                      {searchQuery.trim()
                        ? 'No symbols in this watchlist match your search query.'
                        : 'No symbols added yet. Use Add Symbol to track NSE or BSE tickers.'}
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                      <table className="w-full min-w-[500px] text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                            <th scope="col" className="px-3 py-2">Symbol / Note</th>
                            <th scope="col" className="px-3 py-2">Exchange</th>
                            <th scope="col" className="px-3 py-2 text-right">Last Feed Price</th>
                            <th scope="col" className="px-3 py-2 text-right">Provenance / Freshness</th>
                            <th scope="col" className="px-3 py-2 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                          {wl.items.map((item) => {
                            const q = item.quote;
                            const liveQuote = liveQuotes[`${item.exchange}:${item.symbol}`];
                            const displayedPrice = liveQuote?.lastTradedPrice ?? q?.lastPrice ?? null;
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
                                <td className="px-3 py-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenStockChart
                                        ? onOpenStockChart(item.exchange, item.symbol)
                                        : onNavigate('stock-charts')
                                    }
                                    className="text-left font-semibold text-white hover:text-emerald-300 transition-colors"
                                  >
                                    {item.symbol}
                                  </button>
                                  {q?.companyName && (
                                    <div className="max-w-[160px] truncate text-[10px] text-[var(--ts-text-muted)]">
                                      {q.companyName}
                                    </div>
                                  )}
                                  {item.notes && (
                                    <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-sky-300/90">
                                      Note: {item.notes}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2 font-medium text-emerald-400">{item.exchange}</td>
                                <td className="px-3 py-2 text-right ts-tabular">
                                  {displayedPrice !== null ? (
                                    <div>
                                      <div className="flex items-center justify-end gap-1.5 font-medium text-white">
                                        {formatInrAmount(displayedPrice)}
                                        {liveQuote && (
                                          <span className="rounded bg-emerald-500/15 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
                                            LIVE
                                          </span>
                                        )}
                                      </div>
                                      <div className={`text-[11px] ${pctColor}`}>
                                        {pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-[var(--ts-text-subtle)]">Price unavailable.</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-[11px] text-[var(--ts-text-muted)]">
                                  {liveQuote ? (
                                    <div>
                                      <div className="font-semibold text-emerald-300">ANGEL ONE · LIVE</div>
                                      <div>{formatIstTimestamp(new Date(liveQuote.exchangeTimestamp).toISOString())}</div>
                                    </div>
                                  ) : q ? (
                                    <div>
                                      <div className="text-slate-200">
                                        {q.provenance.feedMode} · {q.freshness ?? 'DELAYED'}
                                      </div>
                                      <div>{q.provenance.sourceName}</div>
                                      <div>{formatIstTimestamp(q.provenance.exchangeTimestamp ?? q.provenance.marketTimestamp)}</div>
                                    </div>
                                  ) : (
                                    'Unavailable'
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      aria-label={`Edit note for ${item.exchange}:${item.symbol}`}
                                      title="Edit Research Note"
                                      onClick={() =>
                                        setNoteTarget({
                                          watchlistId: wl.id,
                                          itemId: item.id,
                                          symbol: item.symbol,
                                          exchange: item.exchange,
                                          notes: item.notes ?? '',
                                        })
                                      }
                                      className="rounded p-1 text-sky-400 hover:text-sky-300"
                                    >
                                      <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Open chart for ${item.exchange}:${item.symbol}`}
                                      title="Open Stock Chart"
                                      onClick={() =>
                                        onOpenStockChart
                                          ? onOpenStockChart(item.exchange, item.symbol)
                                          : onNavigate('stock-charts')
                                      }
                                      className="rounded p-1 text-emerald-400 hover:text-emerald-300"
                                    >
                                      <CandlestickChart className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Remove ${item.symbol} from ${wl.name}`}
                                      title="Remove Symbol"
                                      onClick={() => handleRemoveSymbol(wl.id, item.id)}
                                      className="rounded p-1 text-[var(--ts-text-muted)] hover:text-rose-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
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
          <TextInput
            label="Research Note (optional)"
            placeholder="e.g., Tracking Q4 earnings & SMA50 support"
            value={symbolNotesInput}
            onChange={(e) => setSymbolNotesInput(e.target.value)}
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
        open={noteTarget !== null}
        onClose={() => setNoteTarget(null)}
        title={
          noteTarget
            ? `Research Note — ${noteTarget.exchange}:${noteTarget.symbol}`
            : 'Research Note'
        }
        description="Personal notes persist to your account (max 500 characters)."
      >
        <form onSubmit={handleSaveItemNote} className="space-y-3 text-xs">
          <TextInput
            label="Note"
            placeholder="Add personal tracking notes..."
            value={noteTarget?.notes ?? ''}
            onChange={(e) =>
              setNoteTarget((prev) => (prev ? { ...prev, notes: e.target.value } : null))
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setNoteTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm" loading={savingNote}>
              Save Note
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

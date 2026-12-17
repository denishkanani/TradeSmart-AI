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
  deleteWatchlist,
  fetchWatchlists,
  fetchAngelOneQuotes,
  fetchAngelOneSession,
  removeWatchlistSymbol,
  renameWatchlist,
  updateWatchlistItemNotesApi,
  resolveAngelOneCashEquityInstruments,
  subscribeAngelOneFeed,
  unsubscribeAngelOneFeed,
  openAngelOneFeedStream,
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
  const [quota, setQuota] = useState<{
    maxWatchlists: number;
    maxSymbolsPerWatchlist: number;
    maxComparisonInstruments: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [liveQuotes, setLiveQuotes] = useState<Record<string, {
    lastPrice: number;
    changePercent: number | null;
    receivedAt: string;
  }>>({});
  const [liveFeedStatus, setLiveFeedStatus] = useState('DISCONNECTED');
  const [angelOneRestQuotes, setAngelOneRestQuotes] = useState<Record<string, {
    lastPrice: number;
    changePercent: number | null;
    receivedAt: string;
  }>>({});
  const [liveFeedErrorCode, setLiveFeedErrorCode] = useState<string | null>(null);
  const [liveReconnectInfo, setLiveReconnectInfo] = useState<{
    attempt: number;
    maxAttempts: number;
    retryInMs: number;
  } | null>(null);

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

  // Keep the live connection stable when only names, notes or sorting change.
  const liveWatchlistSymbolsKey = [...new Set(
    watchlists.flatMap((watchlist) =>
      watchlist.items
        .filter((item) => item.exchange === 'NSE' || item.exchange === 'BSE')
        .map((item) => `${item.exchange}:${item.symbol.trim().toUpperCase()}`)
        .filter((key) => !key.endsWith(':')),
    ),
  )].sort().join('|');
  // Expire Angel One ticks so disconnected/stale prices are never presented as live.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveQuotes((previous) => {
        const now = Date.now();
        let changed = false;
        const next: typeof previous = {};

        for (const [key, quote] of Object.entries(previous)) {
          const timestamp = Date.parse(quote.receivedAt);
          const age = now - timestamp;

          if (
            !Number.isFinite(timestamp) ||
            age > 60_000 ||
            age < -30_000
          ) {
            changed = true;
            continue;
          }

          next[key] = quote;
        }

        return changed ? next : previous;
      });
    }, 5_000);

    return () => window.clearInterval(timer);
  }, []);
  // Subscribe to Angel One LTP for NSE/BSE cash-equity watchlist symbols.
  useEffect(() => {
    if (!isAuthenticated) {
      setLiveQuotes({});
      setAngelOneRestQuotes({});
      setLiveFeedStatus('DISCONNECTED');
      return;
    }

    const controller = new AbortController();
    let active = true;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let subscribedTokenList: Array<{ exchangeType: 1 | 3; tokens: string[] }> = [];
    let subscriptionStarted = false;

    const startLiveFeed = async () => {
      try {
        setLiveQuotes({});
        setAngelOneRestQuotes({});
        const uniqueItems = new Map<string, {
          exchange: ExchangeCode;
          symbol: string;
        }>();

        for (const watchlist of watchlists) {
          for (const item of watchlist.items) {
            if (item.exchange !== 'NSE' && item.exchange !== 'BSE') continue;

            const symbol = item.symbol.trim().toUpperCase();
            const key = `${item.exchange}:${symbol}`;

            if (symbol && !uniqueItems.has(key)) {
              uniqueItems.set(key, { exchange: item.exchange, symbol });
            }
          }
        }

        const items = [...uniqueItems.values()].slice(0, 100);

        if (items.length === 0) {
          setLiveFeedStatus('NO_SUPPORTED_SYMBOLS');
          return;
        }

        setLiveFeedStatus('RESOLVING_INSTRUMENTS');
        setLiveReconnectInfo(null);
        setLiveFeedErrorCode(null);

        const tokenToWatchlistKey = new Map<string, string>();
        const exchangeTokens = new Map<1 | 3, Set<string>>();

        // Resolve every watchlist symbol in one authenticated request.
        const bulkResult = await executeWithAuth((token) =>
          resolveAngelOneCashEquityInstruments(
            token,
            items,
            controller.signal,
          ),
        );

        if (controller.signal.aborted) return;

        const resolvedByKey = new Map(
          (bulkResult.instruments ?? []).map((instrument) => [
            `${instrument.exch_seg}:${instrument.symbol.toUpperCase()}`,
            instrument,
          ]),
        );

        for (const item of items) {
          const exact =
            resolvedByKey.get(`${item.exchange}:${item.symbol}-EQ`) ??
            resolvedByKey.get(`${item.exchange}:${item.symbol}`);

          if (!exact) continue;

          const exchangeType: 1 | 3 = item.exchange === 'NSE' ? 1 : 3;
          const watchlistKey = `${item.exchange}:${item.symbol}`;

          tokenToWatchlistKey.set(
            `${exchangeType}:${exact.token}`,
            watchlistKey,
          );

          const tokens = exchangeTokens.get(exchangeType) ?? new Set<string>();
          tokens.add(String(exact.token));
          exchangeTokens.set(exchangeType, tokens);
        }

        if (controller.signal.aborted) return;

        // Load initial Angel One REST prices. These remain DELAYED/REST
        // until an actual WebSocket tick arrives.
        const restQuoteUpdates: typeof angelOneRestQuotes = {};

        const numericValue = (value: unknown): number | null => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isFinite(parsed) ? parsed : null;
        };

        for (const [exchangeType, tokens] of exchangeTokens.entries()) {
          if (controller.signal.aborted) return;

          const exchange = exchangeType === 1 ? 'NSE' : 'BSE';
          const tokenList = [...tokens];

          if (tokenList.length === 0) continue;

          const quoteResponse = await executeWithAuth((token) =>
            fetchAngelOneQuotes(token, {
              mode: 'FULL',
              exchangeTokens: {
                [exchange]: tokenList,
              },
            }, controller.signal),
          );

          if (controller.signal.aborted) return;

          const payload = quoteResponse.data as Record<string, unknown> | null;
          if (!payload || typeof payload !== 'object') continue;

          const containers = [
            payload,
            payload.data,
            payload.response,
            payload.result,
          ].filter(
            (value): value is Record<string, unknown> =>
              Boolean(value) && typeof value === 'object' && !Array.isArray(value),
          );

          const rows: Record<string, unknown>[] = [];

          for (const container of containers) {
            if (Array.isArray(container.fetched)) {
              rows.push(
                ...container.fetched.filter(
                  (row): row is Record<string, unknown> =>
                    Boolean(row) && typeof row === 'object' && !Array.isArray(row),
                ),
              );
            }
          }

          for (const row of rows) {
            const token = String(row.symbolToken ?? row.token ?? '');
            const key = tokenToWatchlistKey.get(`${exchangeType}:${token}`);
            if (!key) continue;

            const lastPrice = numericValue(row.ltp);
            if (lastPrice === null || lastPrice <= 0) continue;

            const closePrice = numericValue(row.close);
            const explicitChange = numericValue(row.percentChange);
            const changePercent =
              explicitChange ??
              (closePrice !== null && closePrice > 0
                ? ((lastPrice - closePrice) / closePrice) * 100
                : null);

            restQuoteUpdates[key] = {
              lastPrice,
              changePercent,
              receivedAt: new Date().toISOString(),
            };
          }
        }

        if (controller.signal.aborted) return;
        setAngelOneRestQuotes(restQuoteUpdates);

        subscribedTokenList = [...exchangeTokens.entries()].map(
          ([exchangeType, tokens]) => ({
            exchangeType,
            tokens: [...tokens],
          }),
        );

        if (subscribedTokenList.length === 0) {
          setLiveFeedStatus('NO_MATCHING_INSTRUMENTS');
          return;
        }

        setLiveFeedStatus('CONNECTING');
        let sessionExpired = false;

        const consumeStream = async () => {
          const currentReader = reader;
          if (!currentReader) return;
          const decoder = new TextDecoder();
          let buffer = '';

          while (active && !controller.signal.aborted && !sessionExpired) {
            const result = await currentReader.read();
            if (result.done) return;

            buffer += decoder.decode(result.value, { stream: true });

            const frames = buffer.split(/\r?\n\r?\n/);
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              if (!frame.trim()) continue;

              let eventName = 'message';
              const dataLines: string[] = [];

              for (const line of frame.split(/\r?\n/)) {
                if (line.startsWith('event:')) {
                  eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                  dataLines.push(line.slice(5).trim());
                }
              }

              if (dataLines.length === 0) continue;

              let payload: unknown;

              try {
                payload = JSON.parse(dataLines.join('\n'));
              } catch {
                continue;
              }

              if (!active) return;

              // Backend emits "status", "tick" and "feed-error".
              if (eventName === 'status') {
                const statusPayload = payload as {
                  status?: unknown;
                  reason?: unknown;
                  reconnectAttempt?: unknown;
                  maxReconnectAttempts?: unknown;
                  retryInMs?: unknown;
                };
                const status = typeof statusPayload.status === 'string'
                  ? statusPayload.status.toUpperCase()
                  : 'UNKNOWN';

                setLiveFeedStatus(status);

                if (
                  status === 'CONNECTING' &&
                  Number.isInteger(statusPayload.reconnectAttempt) &&
                  Number.isInteger(statusPayload.maxReconnectAttempts) &&
                  typeof statusPayload.retryInMs === 'number' &&
                  Number.isFinite(statusPayload.retryInMs)
                ) {
                  setLiveReconnectInfo({
                    attempt: statusPayload.reconnectAttempt as number,
                    maxAttempts: statusPayload.maxReconnectAttempts as number,
                    retryInMs: statusPayload.retryInMs,
                  });
                } else {
                  setLiveReconnectInfo(null);
                }

                if (status === 'EXPIRED') {
                  const reason = typeof statusPayload.reason === 'string'
                    ? statusPayload.reason
                    : 'SESSION_EXPIRED';
                  sessionExpired = true;
                  setLiveFeedErrorCode(reason);
                  setLiveQuotes({});
                  return;
                } else if (status === 'CONNECTED' || status === 'CONNECTING') {
                  setLiveFeedErrorCode(null);
                }

                if (
                  status === 'DISCONNECTED' ||
                  status === 'STOPPED' ||
                  status === 'EXPIRED'
                ) {
                  // Do not label old prices as live after disconnection.
                  setLiveQuotes({});
                }

                continue;
              }

              if (eventName === 'feed-error') {
                const errorPayload = payload as { code?: unknown };
                const errorCode = typeof errorPayload.code === 'string' &&
                  /^ANGELONE_[A-Z0-9_]{1,80}$/.test(errorPayload.code)
                    ? errorPayload.code
                    : 'ANGELONE_FEED_ERROR';

                setLiveFeedStatus('FEED_ERROR');
                setLiveReconnectInfo(null);
                setLiveFeedErrorCode(errorCode);
                setLiveQuotes({});
                return;
              }

              if (eventName !== 'tick') continue;

              const tick = payload as {
                token?: string;
                exchangeType?: number;
                lastTradedPrice?: number;
                closePrice?: number;
                receivedAt?: string;
              };

              if (
                !tick.token ||
                !Number.isFinite(tick.exchangeType) ||
                !Number.isFinite(tick.lastTradedPrice)
              ) {
                continue;
              }

              const key = tokenToWatchlistKey.get(
                `${tick.exchangeType}:${tick.token}`,
              );

              if (!key) continue;

              const lastPrice = Number(tick.lastTradedPrice);
              if (!Number.isFinite(lastPrice) || lastPrice <= 0) continue;

              const closePrice = Number(tick.closePrice);
              const changePercent =
                Number.isFinite(closePrice) && closePrice > 0
                  ? ((lastPrice - closePrice) / closePrice) * 100
                  : null;

              setLiveQuotes((previous) => ({
                ...previous,
                [key]: {
                  lastPrice,
                  changePercent,
                  receivedAt: tick.receivedAt ?? new Date().toISOString(),
                },
              }));

              setLiveFeedStatus('CONNECTED');
              setLiveReconnectInfo(null);
              setLiveFeedErrorCode(null);
            }
          }
        };

        const waitBeforeReconnect = (delayMs: number) =>
          new Promise<void>((resolve) => {
            let timer: ReturnType<typeof window.setTimeout> | undefined;
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (timer !== undefined) window.clearTimeout(timer);
              controller.signal.removeEventListener('abort', finish);
              resolve();
            };
            if (controller.signal.aborted) {
              finish();
              return;
            }
            controller.signal.addEventListener('abort', finish, { once: true });
            timer = window.setTimeout(finish, delayMs);
          });

        let reconnectAttempt = 0;
        const maxReconnectAttempts = 8;

        while (
          active &&
          !controller.signal.aborted &&
          !sessionExpired &&
          reconnectAttempt <= maxReconnectAttempts
        ) {
          try {
            setLiveFeedStatus(reconnectAttempt === 0 ? 'CONNECTING' : 'RECONNECTING');

            if (reconnectAttempt > 0) {
              const currentSession = await executeWithAuth((token) =>
                fetchAngelOneSession(token, controller.signal),
              );
              if (!currentSession.connected) {
                sessionExpired = true;
                setLiveFeedStatus('EXPIRED');
                setLiveFeedErrorCode('SESSION_EXPIRED');
                break;
              }
            }

            // Authenticated fetch is required because EventSource cannot set Bearer headers.
            const response = await executeWithAuth((token) =>
              openAngelOneFeedStream(token, controller.signal),
            );
            if (!response.ok) {
              throw new Error(`Angel One stream returned HTTP ${response.status}.`);
            }
            if (!response.body) {
              throw new Error('Angel One stream response has no body.');
            }

            reader = response.body.getReader();
            await executeWithAuth((token) =>
              subscribeAngelOneFeed(token, {
                mode: 1,
                tokenList: subscribedTokenList,
              }),
            );
            subscriptionStarted = true;
            if (!active || controller.signal.aborted) {
              await executeWithAuth((token) =>
                unsubscribeAngelOneFeed(token, {
                  mode: 1,
                  tokenList: subscribedTokenList,
                }),
              ).catch(() => undefined);
              subscriptionStarted = false;
              break;
            }
            await consumeStream();
          } catch {
            // Retry transport and transient SSE failures below. Do not fabricate
            // replacement quotes while no verified tick has arrived.
          } finally {
            const finishedReader = reader;
            reader = null;
            if (finishedReader) {
              try {
                await finishedReader.cancel();
              } catch {
                // The stream can already be closed.
              }
              try {
                finishedReader.releaseLock();
              } catch {
                // A closed reader may already be unlocked.
              }
            }
          }

          if (!active || controller.signal.aborted || sessionExpired) break;
          setLiveQuotes({});
          if (reconnectAttempt >= maxReconnectAttempts) break;

          setLiveFeedStatus('RECONNECTING');
          const delayMs = Math.min(1_000 * 2 ** reconnectAttempt, 15_000);
          setLiveReconnectInfo({
            attempt: reconnectAttempt + 1,
            maxAttempts: maxReconnectAttempts,
            retryInMs: delayMs,
          });
          await waitBeforeReconnect(delayMs);
          reconnectAttempt += 1;
        }

        if (active && !controller.signal.aborted) {
          if (sessionExpired) {
            setLiveFeedStatus('EXPIRED');
          } else if (reconnectAttempt >= maxReconnectAttempts) {
            setLiveFeedStatus('UNAVAILABLE');
            setLiveQuotes({});
          } else {
            setLiveFeedStatus('DISCONNECTED');
          }
        }

      } catch {
        if (active && !controller.signal.aborted) {
          setLiveFeedStatus('UNAVAILABLE');
          setLiveQuotes({});
        }
      }
    };

    void startLiveFeed();

    return () => {
      active = false;
      controller.abort();

      if (reader) {
        void reader.cancel().catch(() => undefined);
      }

      if (subscriptionStarted && subscribedTokenList.length > 0) {
        void executeWithAuth((token) =>
          unsubscribeAngelOneFeed(token, {
            mode: 1,
            tokenList: subscribedTokenList,
          }),
        ).catch(() => undefined);
      }
    };
  }, [executeWithAuth, isAuthenticated, liveWatchlistSymbolsKey]);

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
          <span
            className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${
              liveFeedStatus === 'CONNECTED'
                ? 'border-emerald-500/30 text-emerald-300'
                : liveFeedStatus === 'FEED_ERROR' ||
                    liveFeedStatus === 'STREAM_INTERRUPTED' ||
                    liveFeedStatus === 'UNAVAILABLE' ||
                    liveFeedStatus === 'EXPIRED' ||
                    liveFeedStatus === 'REAUTH_REQUIRED'
                  ? 'border-rose-500/30 text-rose-300'
                  : 'border-amber-500/30 text-amber-300'
            }`}
            role="status"
            aria-live="polite"
          >
            ANGEL ONE: {liveFeedStatus.replace(/_/g, ' ')}
          </span>
          {liveFeedErrorCode && (
            <span className="w-full text-[11px] text-rose-300" role="status">
              Feed detail: {liveFeedErrorCode.replace(/_/g, ' ')}
            </span>
          )}
          {liveFeedStatus === 'CONNECTING' && liveReconnectInfo && (
            <span className="w-full text-[11px] text-amber-300" role="status">
              Reconnecting: attempt {liveReconnectInfo.attempt}/{liveReconnectInfo.maxAttempts}
              {' · '}next retry in {Math.ceil(liveReconnectInfo.retryInMs / 1000)}s
            </span>
          )}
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
                            const q = isAuthenticated ? null : item.quote;
                            const quoteKey = `${item.exchange}:${item.symbol.toUpperCase()}`;
                            const restQuote = isAuthenticated ? angelOneRestQuotes[quoteKey] : null;
                            const liveCandidate = liveQuotes[quoteKey];
                            const liveTimestamp = liveCandidate
                              ? Date.parse(liveCandidate.receivedAt)
                              : Number.NaN;
                            const liveAge = Date.now() - liveTimestamp;
                            const live =
                              liveCandidate &&
                              Number.isFinite(liveTimestamp) &&
                              liveAge >= -30_000 &&
                              liveAge <= 60_000
                                ? liveCandidate
                                : null;
                            const displayedQuote = live ?? restQuote;
                            const pct =
                              live?.changePercent ??
                              restQuote?.changePercent ??
                              q?.changePercent ??
                              null;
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
                                  {live || restQuote || (q && q.lastPrice !== null) ? (
                                    <div>
                                      <div className="font-medium text-white">
                                        {formatInrAmount(
                                          displayedQuote?.lastPrice ??
                                          q!.lastPrice!,
                                        )}
                                      </div>
                                      <div className={`text-[11px] ${pctColor}`}>
                                        {pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                                      </div>
                                      {live && <div className="mt-0.5 text-[9px] font-semibold text-emerald-300">LIVE · ANGEL ONE</div>}
                                    </div>
                                  ) : (
                                    <span className="text-[var(--ts-text-subtle)]">Price unavailable.</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-[11px] text-[var(--ts-text-muted)]">
                                  {live ? (
                                    <div>
                                      <div className="font-semibold text-emerald-300">LTP · LIVE</div>
                                      <div>Angel One SmartAPI WebSocket</div>
                                      <div>{formatIstTimestamp(live.receivedAt)}</div>
                                    </div>
                                  ) : restQuote ? (
                                    <div>
                                      <div className="text-amber-300">REST · DELAYED</div>
                                      <div>Angel One SmartAPI</div>
                                      <div>{formatIstTimestamp(restQuote.receivedAt)}</div>
                                      <div className="text-[10px]">Not a live tick</div>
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











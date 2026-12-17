import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Bookmark,
  BrainCircuit,
  Briefcase,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Menu,
  Scale,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import {
  NAVIGATION_ITEMS,
  type NavGroup,
  type NavItemDefinition,
  type NavRouteId,
} from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  fetchMarketOverview,
  fetchNotificationsInboxApi,
  markNotificationReadApi,
  searchAngelOneInstruments,
  fetchAngelOneMarketStatus,
  fetchAngelOneQuotes,
} from '../../services/apiClient';
import type { AngelOneInstrumentDto, MarketOverviewResponseDto, SubscriptionTier } from '../../types/foundation';
import { formatInrAmount } from '../../utils/dashboardModel';
import { evaluateIndianMarketStatus, formatIstTimestamp } from '../../utils/marketStatus';
import { Dropdown } from '../ui/Dropdown';
import { IconButton } from '../ui/Button';
import { SearchInput } from '../ui/Inputs';
import { NavigationItem } from '../ui/NavigationItem';
import { MarketStatusBadge, type MarketDirection } from '../market/Badges';
import { MarketTicker, type MarketTickerItem } from '../market/MarketTicker';
import {
  NotificationButton,
  NotificationPanel,
  type NotificationEntry,
} from '../feedback/Notifications';

const ICON_MAP: Record<NavItemDefinition['iconName'], React.ReactNode> = {
  LayoutDashboard: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
  Activity: <Activity className="h-4 w-4" aria-hidden="true" />,
  CandlestickChart: <CandlestickChart className="h-4 w-4" aria-hidden="true" />,
  Compass: <Compass className="h-4 w-4" aria-hidden="true" />,
  BrainCircuit: <BrainCircuit className="h-4 w-4" aria-hidden="true" />,
  SlidersHorizontal: <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />,
  Bookmark: <Bookmark className="h-4 w-4" aria-hidden="true" />,
  Briefcase: <Briefcase className="h-4 w-4" aria-hidden="true" />,
  Crown: <Crown className="h-4 w-4" aria-hidden="true" />,
  FileText: <FileText className="h-4 w-4" aria-hidden="true" />,
  Bell: <Bell className="h-4 w-4" aria-hidden="true" />,
  Settings: <Settings className="h-4 w-4" aria-hidden="true" />,
  Scale: <Scale className="h-4 w-4" aria-hidden="true" />,
  ShieldAlert: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
  HelpCircle: <HelpCircle className="h-4 w-4" aria-hidden="true" />,
};

const GROUP_LABELS: Record<NavGroup, string> = {
  markets: 'Markets & Research',
  portfolio: 'Tracking & Plans',
  system: 'Reports, Legal & System',
};

const UNCONFIGURED_BENCHMARK_ITEMS: MarketTickerItem[] = [
  {
    id: 'nifty50',
    exchange: 'NSE',
    symbol: 'NIFTY 50',
    priceText: '₹ —.—',
    changeText: '—%',
    direction: 'neutral',
    feedNote: 'Unconfigured',
  },
  {
    id: 'sensex',
    exchange: 'BSE',
    symbol: 'SENSEX',
    priceText: '₹ —.—',
    changeText: '—%',
    direction: 'neutral',
    feedNote: 'Unconfigured',
  },
  {
    id: 'banknifty',
    exchange: 'NSE',
    symbol: 'BANK NIFTY',
    priceText: '₹ —.—',
    changeText: '—%',
    direction: 'neutral',
    feedNote: 'Unconfigured',
  },
];

const INITIAL_NOTIFICATIONS: NotificationEntry[] = [
  {
    id: 'bm-non-custodial',
    title: 'Non-Custodial Intelligence Model',
    message: 'TradeSmart AI provides NSE/BSE research, Free/Paid tiers, and manual portfolio tracking without fund custody.',
    timestamp: 'Policy',
    category: 'SYSTEM',
    unread: true,
  },
  {
    id: 'p5-market-data',
    title: 'Phase 5 Market Data Engine Active',
    message: 'Provider-independent NSE & BSE quotes, directory lookup, IST calendar, and provenance enforcement are wired.',
    timestamp: 'Phase 5',
    category: 'ROADMAP',
    unread: false,
  },
];

export interface AppShellProps {
  activeRoute: NavRouteId;
  onNavigate: (route: NavRouteId) => void;
  onOpenLanding?: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onOpenAccountSecurity?: () => void;
  globalSearch: string;
  onGlobalSearchChange: (value: string) => void;
  previewTier: SubscriptionTier;
  onChangePreviewTier: (tier: SubscriptionTier) => void;
  children: React.ReactNode;
}

export function AppShell({
  activeRoute,
  onNavigate,
  onOpenLanding,
  onOpenAuth,
  onOpenAccountSecurity,
  globalSearch,
  onGlobalSearchChange,
  previewTier,
  onChangePreviewTier,
  children,
}: AppShellProps) {
  const { user, isAuthenticated, executeWithAuth, logout } = useAuth();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationEntry[]>(INITIAL_NOTIFICATIONS);
  const [marketOverview, setMarketOverview] = useState<MarketOverviewResponseDto | null>(null);
  const [angelOneTickerItems, setAngelOneTickerItems] = useState<MarketTickerItem[]>([]);
  const [angelOneTickerError, setAngelOneTickerError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setAngelOneTickerItems([]);
      setAngelOneTickerError(null);
      return;
    }

    let disposed = false;
    let quoteTimer: ReturnType<typeof setInterval> | undefined;
    let resolvedTokens: {
      NSE: string[];
      BSE: string[];
    } | null = null;

    const resolveIndexTokens = async (token: string) => {
      const [niftyResult, sensexResult, bankResult] = await Promise.all([
        searchAngelOneInstruments(token, { query: 'NIFTY', exchange: 'NSE', limit: 100 }),
        searchAngelOneInstruments(token, { query: 'SENSEX', exchange: 'BSE', limit: 100 }),
        searchAngelOneInstruments(token, { query: 'BANKNIFTY', exchange: 'NSE', limit: 100 }),
      ]);

      const isIndex = (item: AngelOneInstrumentDto) =>
        (item.instrumenttype ?? '').toUpperCase() === 'AMXIDX';

      const nifty = niftyResult.instruments.find((item) => {
        if (!isIndex(item)) return false;
        const symbol = item.symbol.toUpperCase();
        const name = (item.name ?? '').toUpperCase();
        return !symbol.includes('BANK') &&
          (name.includes('NIFTY 50') || symbol === 'NIFTY 26000');
      });

      const sensex = sensexResult.instruments.find((item) =>
        isIndex(item) &&
        (item.symbol.toUpperCase().includes('SENSEX') ||
          (item.name ?? '').toUpperCase().includes('SENSEX')),
      );

      const bankNifty = bankResult.instruments.find((item) =>
        isIndex(item) &&
        (item.symbol.toUpperCase().includes('BANKNIFTY') ||
          (item.name ?? '').toUpperCase().includes('BANK NIFTY')),
      );

      if (!nifty || !sensex || !bankNifty) {
        throw new Error('One or more index instruments could not be resolved from Angel One master.');
      }

      return {
        NSE: [nifty.token, bankNifty.token],
        BSE: [sensex.token],
      };
    };

    const refreshAngelOneQuotes = async () => {
      try {
        const items = await executeWithAuth(async (token) => {
          if (!resolvedTokens) {
            const status = await fetchAngelOneMarketStatus(token);
            if (!status.connected || !status.session) {
              setAngelOneTickerError('Broker session is not connected.');
              return [];
            }

            resolvedTokens = await resolveIndexTokens(token);
          }

          const response = await fetchAngelOneQuotes(token, {
            mode: 'FULL',
            exchangeTokens: resolvedTokens,
          });

          const payload = response.data as {
            fetched?: Array<Record<string, unknown>>;
          } | null;

          const fetched = Array.isArray(payload?.fetched) ? payload.fetched : [];

          const definitions = [
            { id: 'nifty50', exchange: 'NSE', symbol: 'NIFTY 50', token: resolvedTokens!.NSE[0] },
            { id: 'sensex', exchange: 'BSE', symbol: 'SENSEX', token: resolvedTokens!.BSE[0] },
            { id: 'banknifty', exchange: 'NSE', symbol: 'BANK NIFTY', token: resolvedTokens!.NSE[1] },
          ];

          return definitions.flatMap((definition) => {
            const quote = fetched.find(
              (row) => String(row.symbolToken ?? '') === definition.token,
            );

            if (!quote) return [];

            const ltp = Number(quote.ltp);
            const pct = Number(quote.percentChange);

            if (!Number.isFinite(ltp) || ltp <= 0) return [];

            const validPct = Number.isFinite(pct) ? pct : null;

            return [{
              id: definition.id,
              exchange: definition.exchange as 'NSE' | 'BSE',
              symbol: definition.symbol,
              priceText: formatInrAmount(ltp),
              changeText: validPct === null
                ? '—%'
                : `${validPct > 0 ? '+' : ''}${validPct.toFixed(2)}%`,
              direction: validPct === null
                ? 'neutral' as const
                : validPct > 0
                  ? 'positive' as const
                  : validPct < 0
                    ? 'negative' as const
                    : 'neutral' as const,
              feedNote: 'Angel One · REST Quote',
            }];
          });
        });

        if (!disposed) {
          setAngelOneTickerError(null);

          if (items.length > 0) {
            setAngelOneTickerItems(items);
          } else {
            setAngelOneTickerError(
              'Angel One returned no matching index quotes. Check instrument tokens and quote response.',
            );
          }
        }
      } catch (error) {
        if (!disposed) {
          const message =
            error instanceof Error
              ? error.message.slice(0, 140)
              : 'Unknown Angel One market-data error';

          setAngelOneTickerError(message);
        }
        // Keep the last verified quote; never replace it with mock data.
      }
    };

    void refreshAngelOneQuotes();
    quoteTimer = setInterval(() => {
      void refreshAngelOneQuotes();
    }, 15_000);

    return () => {
      disposed = true;
      if (quoteTimer) clearInterval(quoteTimer);
    };
  }, [isAuthenticated, executeWithAuth]);

  useEffect(() => {
    const controller = new AbortController();
    fetchMarketOverview(false, controller.signal)
      .then(setMarketOverview)
      .catch(() => {
        // Ignore transient offline/unmounted error; fallback shows honest unconfigured state
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setNotifications(INITIAL_NOTIFICATIONS);
      return;
    }
    const controller = new AbortController();
    executeWithAuth((token) =>
      fetchNotificationsInboxApi(token, { channel: 'IN_APP', limit: 8 }, controller.signal),
    )
      .then((res) => {
        if (res.items.length > 0) {
          setNotifications(
            res.items.map((item) => ({
              id: item.id,
              title: item.title,
              message: item.message,
              timestamp: formatIstTimestamp(item.createdAt),
              category: item.category === 'SYSTEM_NOTIFICATION' ? 'SYSTEM' : 'ROADMAP',
              unread: !item.readAt,
            })),
          );
        } else {
          setNotifications([]);
        }
      })
      .catch(() => {
        // Keep initial notices if notifications endpoint unavailable
      });
    return () => controller.abort();
  }, [executeWithAuth, isAuthenticated]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen]);

  const unreadCount = notifications.filter((n) => n.unread).length;
  const fallbackClock = evaluateIndianMarketStatus(new Date(), false, null);

  const tickerItems: MarketTickerItem[] =
    angelOneTickerItems.length > 0
      ? angelOneTickerItems
      : marketOverview && marketOverview.feed.configured && marketOverview.indices.length > 0
        ? marketOverview.indices.map((idx) => {
            const pct = idx.changePercent;
            const direction: MarketDirection =
              pct === null ? 'neutral' : pct > 0 ? 'positive' : pct < 0 ? 'negative' : 'neutral';
            return {
              id: idx.indexId,
              exchange: idx.exchange,
              symbol: idx.name,
              priceText: formatInrAmount(idx.lastPrice),
              changeText: pct === null ? '—%' : `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`,
              direction,
              feedNote: idx.provenance.feedMode,
            };
          })
        : UNCONFIGURED_BENCHMARK_ITEMS;

  const badgeState = (() => {
    if (angelOneTickerItems.length > 0) return 'delayed' as const;
    if (!marketOverview || !marketOverview.feed.configured) return 'awaiting_feed' as const;
    if (marketOverview.feed.feedMode === 'LIVE' && marketOverview.feed.freshness === 'FRESH') {
      return 'live_licensed' as const;
    }
    return 'delayed' as const;
  })();

  const sessionLabel = marketOverview?.session.nse.sessionLabel ?? fallbackClock.sessionLabel;
  const feedBadgeLabel =
    angelOneTickerItems.length > 0
      ? `${sessionLabel} · Angel One Quote`
      : angelOneTickerError
        ? `${sessionLabel} · Angel One Error: ${angelOneTickerError}`
        : !marketOverview || !marketOverview.feed.configured
          ? `${sessionLabel} · Feed Unconfigured`
          : `${sessionLabel} · ${marketOverview.feed.feedMode}`;
  const handleNavClick = (route: NavRouteId) => {
    onNavigate(route);
    setMobileDrawerOpen(false);
  };

  const renderSidebarNav = (collapsed: boolean) => (
    <nav aria-label="Primary platform navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {(['markets', 'portfolio', 'system'] as NavGroup[]).map((group) => {
        const groupItems = NAVIGATION_ITEMS.filter(
          (item) => item.group === group && (!item.adminOnly || (isAuthenticated && user?.role === 'ADMIN')),
        );
        return (
          <div key={group} className="space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ts-text-subtle)]">
                {GROUP_LABELS[group]}
              </p>
            )}
            <div className="space-y-1">
              {groupItems.map((item) => (
                <NavigationItem
                  key={item.id}
                  label={item.label}
                  icon={ICON_MAP[item.iconName]}
                  active={activeRoute === item.id}
                  collapsed={collapsed}
                  phaseHint={item.adminOnly ? 'ADMIN' : item.tierAccess === 'PAID' ? 'PRO' : undefined}
                  onClick={() => handleNavClick(item.id)}
                />
              ))}
            </div>
          </div>
        );
      })}
      {isAuthenticated && user?.role === 'ADMIN' && (
        <div className="space-y-1 border-t border-[var(--ts-border-subtle)] pt-3">
          {!collapsed && (
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ts-text-subtle)]">
              Administration
            </p>
          )}
          <NavigationItem
            label="Admin Monitoring"
            icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
            active={activeRoute === 'admin-monitoring'}
            collapsed={collapsed}
            phaseHint="ADMIN"
            onClick={() => handleNavClick('admin-monitoring')}
          />
        </div>
      )}
    </nav>
  );

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-clip bg-[var(--ts-bg-canvas)] text-[var(--ts-text-primary)]">
      {/* Desktop Left Sidebar */}
      <aside
        className={[
          'hidden lg:flex lg:flex-col lg:shrink-0 border-r border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]',
          'transition-[width] duration-[var(--ts-duration-normal)] ease-[var(--ts-ease-standard)]',
          sidebarCollapsed ? 'w-[76px]' : 'w-[260px]',
        ].join(' ')}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--ts-border-subtle)] px-4">
          <button
            type="button"
            onClick={() => handleNavClick('overview')}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-[var(--ts-color-primary-bright)]">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </span>
            {!sidebarCollapsed && (
              <span className="min-w-0">
                <span className="block truncate text-base font-bold tracking-tight text-white">
                  {APP_CONFIG.name}
                </span>
                <span className="block truncate text-[11px] text-[var(--ts-text-muted)]">
                  NSE &amp; BSE Intelligence
                </span>
              </span>
            )}
          </button>

          {!sidebarCollapsed && (
            <IconButton
              size="sm"
              label="Collapse sidebar"
              icon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setSidebarCollapsed(true)}
            />
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center border-b border-[var(--ts-border-subtle)] py-2">
            <IconButton
              size="sm"
              label="Expand sidebar"
              icon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setSidebarCollapsed(false)}
            />
          </div>
        )}

        {renderSidebarNav(sidebarCollapsed)}
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-[var(--ts-z-overlay)] flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation drawer"
        >
          <div
            className="fixed inset-0 bg-[var(--ts-bg-overlay)] backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col border-r border-[var(--ts-border-default)] bg-[var(--ts-bg-elevated)] shadow-[var(--ts-shadow-elevated)]">
            <div className="flex h-16 items-center justify-between border-b border-[var(--ts-border-subtle)] px-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-[var(--ts-color-primary-bright)]">
                  <TrendingUp className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-base font-bold text-white">{APP_CONFIG.name}</span>
              </div>
              <IconButton
                size="sm"
                label="Close navigation menu"
                icon={<X className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setMobileDrawerOpen(false)}
              />
            </div>

            <div className="border-b border-[var(--ts-border-subtle)] p-3 sm:hidden">
              <SearchInput
                compact
                value={globalSearch}
                onChange={onGlobalSearchChange}
                placeholder="Search NSE / BSE..."
              />
            </div>

            {renderSidebarNav(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 w-full flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-[var(--ts-z-sticky)] w-full min-w-0 border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-glass-strong)] backdrop-blur-md">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="lg:hidden">
                <IconButton
                  size="sm"
                  label="Open navigation menu"
                  icon={<Menu className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setMobileDrawerOpen(true)}
                />
              </div>

              <div className="flex items-center gap-2 lg:hidden shrink-0">
                <span className="whitespace-nowrap text-sm font-bold text-white">{APP_CONFIG.name}</span>
              </div>

              <div className="hidden sm:block sm:w-full sm:max-w-sm lg:max-w-md">
                <SearchInput
                  compact
                  value={globalSearch}
                  onChange={onGlobalSearchChange}
                  placeholder="Search NSE / BSE symbols or modules..."
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="hidden md:block">
                <MarketStatusBadge state={badgeState} label={feedBadgeLabel} />
              </div>

              <div className="relative">
                <NotificationButton
                  unreadCount={unreadCount}
                  open={notificationsOpen}
                  onToggle={() => setNotificationsOpen((prev) => !prev)}
                />
                <NotificationPanel
                  open={notificationsOpen}
                  items={notifications}
                  onClose={() => setNotificationsOpen(false)}
                  onOpenCenter={() => onNavigate('notifications')}
                  onMarkAllRead={() => {
                    if (isAuthenticated) {
                      const unreadIds = notifications.filter((n) => n.unread).map((n) => n.id);
                      void Promise.all(
                        unreadIds.map((id) =>
                          executeWithAuth((token) => markNotificationReadApi(token, id)).catch(
                            () => undefined,
                          ),
                        ),
                      );
                    }
                    setNotifications((prev) => prev.map((item) => ({ ...item, unread: false })));
                  }}
                />
              </div>

              <Dropdown
                triggerLabel={
                  isAuthenticated && user
                    ? `${user.fullName.split(' ')[0]} · ${user.tier}`
                    : previewTier === 'PAID'
                      ? 'Guest · Paid'
                      : 'Guest · Free'
                }
                triggerIcon={<User className="h-4 w-4" aria-hidden="true" />}
                items={
                  isAuthenticated && user
                    ? [
                        {
                          id: 'account-security',
                          label: 'Account & Security',
                          description: `${user.email} (${user.role} · ${user.tier})`,
                          onSelect: () => onOpenAccountSecurity?.(),
                        },
                        {
                          id: 'saved-watchlists',
                          label: 'Saved Watchlists',
                          description: 'Manage persisted NSE/BSE symbols',
                          onSelect: () => onNavigate('watchlist'),
                        },
                        {
                          id: 'saved-portfolios',
                          label: 'Manual Portfolio Tracker',
                          description: 'Persisted holdings & cost basis',
                          onSelect: () => onNavigate('portfolio'),
                        },
                        {
                          id: 'plans',
                          label: 'Subscription & Entitlements',
                          description: 'Server-verified Free/Paid status',
                          onSelect: () => onNavigate('plans-pricing'),
                        },
                        ...(user.role === 'ADMIN'
                          ? [
                              {
                                id: 'admin-monitoring',
                                label: 'Admin Monitoring',
                                description: 'Redis, payments, webhooks & compliance gate',
                                onSelect: () => onNavigate('admin-monitoring'),
                              },
                            ]
                          : []),
                        {
                          id: 'legal',
                          label: 'Legal & Risk Disclosures',
                          description: 'Always accessible without paywall',
                          onSelect: () => onNavigate('legal-trust'),
                        },
                        {
                          id: 'sign-out',
                          label: 'Sign Out',
                          description: 'Revoke current browser session',
                          onSelect: () => {
                            void logout();
                          },
                        },
                      ]
                    : [
                        ...(onOpenAuth
                          ? [
                              {
                                id: 'sign-in',
                                label: 'Sign In',
                                description: 'Access your saved watchlists & portfolios',
                                onSelect: () => onOpenAuth('login'),
                              },
                              {
                                id: 'sign-up',
                                label: 'Create Free Account',
                                description: 'Register with email & strong password',
                                onSelect: () => onOpenAuth('register'),
                              },
                            ]
                          : []),
                        {
                          id: 'switch-free',
                          label: 'Guest UI Preview: Free',
                          description: 'Visual preview only (backend enforces real auth)',
                          onSelect: () => onChangePreviewTier('FREE'),
                        },
                        {
                          id: 'switch-paid',
                          label: 'Guest UI Preview: Paid',
                          description: 'Visual layout preview only',
                          onSelect: () => onChangePreviewTier('PAID'),
                        },
                        {
                          id: 'account-security',
                          label: 'Account & Security Status',
                          description: 'Check database & auth configuration',
                          onSelect: () => onOpenAccountSecurity?.(),
                        },
                        {
                          id: 'plans',
                          label: 'Compare Plans & Upgrade',
                          description: 'Subscription tier matrix',
                          onSelect: () => onNavigate('plans-pricing'),
                        },
                        {
                          id: 'legal',
                          label: 'Legal & Risk Disclosures',
                          description: 'Always accessible without paywall',
                          onSelect: () => onNavigate('legal-trust'),
                        },
                        ...(onOpenLanding
                          ? [
                              {
                                id: 'landing',
                                label: 'Public Landing Page',
                                description: 'Return to TradeSmart AI home',
                                onSelect: onOpenLanding,
                              },
                            ]
                          : []),
                      ]
                }
              />
            </div>
          </div>

          <MarketTicker
            items={tickerItems}
            onSelectSymbol={() => onNavigate('overview')}
          />
        </header>

        {/* Main Viewport Content */}
        <main className="flex-1 py-6">{children}</main>

        {/* Quiet Non-Custodial Footer & Always-Free Legal Access */}
        <footer className="border-t border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]/70 px-4 py-4 text-xs text-[var(--ts-text-muted)] sm:px-6">
          <div className="mx-auto flex max-w-[1600px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>
              TradeSmart AI · Market Intelligence &amp; Portfolio Tracking only (Not a broker, bank, or wallet).
            </p>
            <div className="flex flex-wrap items-center gap-4">
              {onOpenLanding && (
                <button
                  type="button"
                  onClick={onOpenLanding}
                  className="text-slate-300 hover:text-white"
                >
                  Landing Page
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('legal-trust')}
                className="text-emerald-400 hover:text-emerald-300"
              >
                Risk &amp; Data Disclosures
              </button>
              <button
                type="button"
                onClick={() => onNavigate('plans-pricing')}
                className="text-slate-300 hover:text-white"
              >
                Free vs Paid Plans
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}




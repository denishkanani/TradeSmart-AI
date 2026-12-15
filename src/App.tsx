/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useEffect, useState } from 'react';
import { NAVIGATION_ITEMS, type NavRouteId } from './config/navigation';
import type { ExchangeCode, SubscriptionTier } from './types/foundation';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/feedback/ErrorBoundary';
import { LandingPage } from './pages/LandingPage';
import type { AuthViewMode } from './pages/AuthPages';
import type { ScreenerTabMode } from './pages/StockScreenerPage';

const MainDashboardPage = lazy(() =>
  import('./pages/MainDashboardPage').then((m) => ({ default: m.MainDashboardPage })),
);
const OverviewDesignSystemPage = lazy(() =>
  import('./pages/OverviewDesignSystemPage').then((m) => ({
    default: m.OverviewDesignSystemPage,
  })),
);
const ModulePlaceholderPage = lazy(() =>
  import('./pages/ModulePlaceholderPage').then((m) => ({ default: m.ModulePlaceholderPage })),
);
const PlansUpgradePage = lazy(() =>
  import('./pages/PlansUpgradePage').then((m) => ({ default: m.PlansUpgradePage })),
);
const LegalDisclosuresPage = lazy(() =>
  import('./pages/LegalDisclosuresPage').then((m) => ({ default: m.LegalDisclosuresPage })),
);
const AuthPages = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.AuthPages })),
);
const AccountSecurityPage = lazy(() =>
  import('./pages/AccountSecurityPage').then((m) => ({ default: m.AccountSecurityPage })),
);
const WatchlistsPage = lazy(() =>
  import('./pages/WatchlistsPage').then((m) => ({ default: m.WatchlistsPage })),
);
const PortfolioTrackerPage = lazy(() =>
  import('./pages/PortfolioTrackerPage').then((m) => ({ default: m.PortfolioTrackerPage })),
);
const StockChartsPage = lazy(() =>
  import('./pages/StockChartsPage').then((m) => ({ default: m.StockChartsPage })),
);
const StockScreenerPage = lazy(() =>
  import('./pages/StockScreenerPage').then((m) => ({ default: m.StockScreenerPage })),
);
const AiIntelligencePage = lazy(() =>
  import('./pages/AiIntelligencePage').then((m) => ({ default: m.AiIntelligencePage })),
);
const RiskAnalysisPage = lazy(() =>
  import('./pages/RiskAnalysisPage').then((m) => ({ default: m.RiskAnalysisPage })),
);
const MarketReportsPage = lazy(() =>
  import('./pages/MarketReportsPage').then((m) => ({ default: m.MarketReportsPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const AdminMonitoringPage = lazy(() =>
  import('./pages/AdminMonitoringPage').then((m) => ({ default: m.AdminMonitoringPage })),
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[260px] items-center justify-center rounded-2xl border border-slate-800/80 bg-[#0d1526]/60 p-8 text-sm text-slate-300"
    >
      Loading workspace module…
    </div>
  );
}

type AppRoute =
  | 'landing'
  | 'design-system'
  | 'account-security'
  | AuthViewMode
  | NavRouteId;

interface ChartQueryParams {
  exchange?: ExchangeCode;
  symbol?: string;
}

interface ScreenerQueryParams {
  tab?: ScreenerTabMode;
  compareInstruments?: Array<{ exchange: ExchangeCode; symbol: string }>;
}

function resolveRouteFromHash(): AppRoute {
  if (typeof window === 'undefined') return 'login';
  const rawHash = window.location.hash.replace(/^#\/?/, '');
  const raw = rawHash.split('?')[0] ?? '';
  if (!raw || raw === 'landing') return 'login';
  if (raw === 'design-system') return 'design-system';
  if (raw === 'account-security') return 'account-security';
  if (
    raw === 'login' ||
    raw === 'register' ||
    raw === 'forgot-password' ||
    raw === 'reset-password'
  ) {
    return raw;
  }
  if (raw === 'daily-reports') return 'market-reports';
  if (raw === 'admin-monitoring') return 'admin-monitoring';
  return NAVIGATION_ITEMS.some((item) => item.id === raw) ? (raw as NavRouteId) : 'login';
}

function resolveChartQueryFromHash(): ChartQueryParams {
  if (typeof window === 'undefined') return {};
  const rawHash = window.location.hash.replace(/^#\/?/, '');
  const queryPart = rawHash.split('?')[1];
  if (!queryPart) return {};
  const params = new URLSearchParams(queryPart);
  const exch = params.get('exchange')?.trim().toUpperCase();
  const sym = params.get('symbol')?.trim().toUpperCase();
  return {
    exchange: exch === 'NSE' || exch === 'BSE' ? exch : undefined,
    symbol: sym && /^[A-Z0-9._&-]{1,24}$/.test(sym) ? sym : undefined,
  };
}

function resolveScreenerQueryFromHash(): ScreenerQueryParams {
  if (typeof window === 'undefined') return {};
  const rawHash = window.location.hash.replace(/^#\/?/, '');
  const queryPart = rawHash.split('?')[1];
  if (!queryPart) return {};
  const params = new URLSearchParams(queryPart);
  const rawTab = params.get('tab')?.trim().toLowerCase();
  const tab: ScreenerTabMode | undefined =
    rawTab === 'compare' || rawTab === 'saved' || rawTab === 'screener' ? rawTab : undefined;

  const rawSymbols = params.get('symbols');
  const compareInstruments: Array<{ exchange: ExchangeCode; symbol: string }> = [];
  if (rawSymbols) {
    for (const token of rawSymbols.split(',')) {
      const [exchRaw, symRaw] = token.split(':');
      const exch = exchRaw?.trim().toUpperCase();
      const sym = symRaw?.trim().toUpperCase();
      if ((exch === 'NSE' || exch === 'BSE') && sym && /^[A-Z0-9._&-]{1,24}$/.test(sym)) {
        compareInstruments.push({ exchange: exch, symbol: sym });
      }
    }
  }
  return {
    tab,
    compareInstruments: compareInstruments.length > 0 ? compareInstruments : undefined,
  };
}

function TradeSmartRouter() {
  const { resolveEffectiveTier, initializing, isAuthenticated } = useAuth();
  const [activeRoute, setActiveRoute] = useState<AppRoute>(resolveRouteFromHash);
  const [chartTarget, setChartTarget] = useState<ChartQueryParams>(resolveChartQueryFromHash);
  const [screenerTarget, setScreenerTarget] = useState<ScreenerQueryParams>(
    resolveScreenerQueryFromHash,
  );
  const [globalSearch, setGlobalSearch] = useState('');
  const [previewTier, setPreviewTier] = useState<SubscriptionTier>('FREE');

  useEffect(() => {
    const onHashChange = () => {
      setActiveRoute(resolveRouteFromHash());
      setChartTarget(resolveChartQueryFromHash());
      setScreenerTarget(resolveScreenerQueryFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Global route protection: private workspace routes require authentication.
  useEffect(() => {
    if (initializing) return;

    const authRoutes: AppRoute[] = [
      'login',
      'register',
      'forgot-password',
      'reset-password',
    ];

    const isAuthRoute = authRoutes.includes(activeRoute);
    const isPublicDisclosureRoute = activeRoute === 'legal-trust';

    if (!isAuthenticated && !isAuthRoute && !isPublicDisclosureRoute) {
      setActiveRoute('login');
      if (window.location.hash !== '#/login') {
        window.location.hash = '#/login';
      }
      return;
    }

    if (isAuthenticated && (activeRoute === 'login' || activeRoute === 'register')) {
      setActiveRoute('overview');
      if (window.location.hash !== '#/overview') {
        window.location.hash = '#/overview';
      }
    }
  }, [initializing, isAuthenticated, activeRoute]);

  const navigateTo = (route: AppRoute) => {
    setActiveRoute(route);
    if (typeof window !== 'undefined') {
      window.location.hash = route === 'landing' ? '#/' : `#/${route}`;
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const openStockChart = (exchange: ExchangeCode, symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    setChartTarget({ exchange, symbol: clean });
    setActiveRoute('stock-charts');
    if (typeof window !== 'undefined') {
      window.location.hash = `#/stock-charts?exchange=${encodeURIComponent(exchange)}&symbol=${encodeURIComponent(clean)}`;
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const openStockComparison = (instruments: Array<{ exchange: ExchangeCode; symbol: string }>) => {
    setScreenerTarget({ tab: 'compare', compareInstruments: instruments });
    setActiveRoute('stock-screener');
    if (typeof window !== 'undefined') {
      const encoded = instruments.map((i) => `${i.exchange}:${i.symbol}`).join(',');
      window.location.hash = `#/stock-screener?tab=compare&symbols=${encodeURIComponent(encoded)}`;
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const handleEnterDashboard = (tier?: SubscriptionTier, targetRoute: NavRouteId = 'overview') => {
    if (tier) {
      setPreviewTier(tier);
    }
    navigateTo(targetRoute);
  };

  if (initializing) {
    return <RouteLoadingFallback />;
  }

  const publicAuthRoutes: AppRoute[] = [
    'login',
    'register',
    'forgot-password',
    'reset-password',
  ];

  const requiresAuthentication =
    !publicAuthRoutes.includes(activeRoute) && activeRoute !== 'legal-trust';

  if (!isAuthenticated && requiresAuthentication) {
    return (
      <ErrorBoundary fallbackTitle="Authentication view error">
        <Suspense fallback={<RouteLoadingFallback />}>
          <AuthPages
            mode="login"
            onNavigateAuth={(mode) => navigateTo(mode)}
            onNavigateApp={(route) => navigateTo(route)}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (isAuthenticated && (activeRoute === 'login' || activeRoute === 'register')) {
    return <RouteLoadingFallback />;
  }

  if (activeRoute === 'landing') {
    return (
      <LandingPage
        onEnterDashboard={handleEnterDashboard}
        onNavigate={(route) => navigateTo(route)}
        onOpenAuth={(mode) => navigateTo(mode)}
      />
    );
  }

  if (
    activeRoute === 'login' ||
    activeRoute === 'register' ||
    activeRoute === 'forgot-password' ||
    activeRoute === 'reset-password'
  ) {
    return (
      <ErrorBoundary fallbackTitle="Authentication view error">
        <Suspense fallback={<RouteLoadingFallback />}>
          <AuthPages
            mode={activeRoute}
            onNavigateAuth={(mode) => navigateTo(mode)}
            onNavigateApp={(route) => navigateTo(route)}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const shellActiveRoute: NavRouteId =
    activeRoute === 'design-system'
      ? 'overview'
      : activeRoute === 'account-security'
        ? 'settings'
        : activeRoute;

  const activeNavItem =
    NAVIGATION_ITEMS.find((item) => item.id === shellActiveRoute) ?? NAVIGATION_ITEMS[0];
  const effectiveTier = resolveEffectiveTier(previewTier);

  return (
    <AppShell
      activeRoute={shellActiveRoute}
      onNavigate={(route) => navigateTo(route)}
      onOpenLanding={() => navigateTo('landing')}
      onOpenAuth={(mode) => navigateTo(mode)}
      onOpenAccountSecurity={() => navigateTo('account-security')}
      globalSearch={globalSearch}
      onGlobalSearchChange={setGlobalSearch}
      previewTier={effectiveTier}
      onChangePreviewTier={setPreviewTier}
    >
      <ErrorBoundary>
        <Suspense fallback={<RouteLoadingFallback />}>
          {activeRoute === 'overview' && (
        <MainDashboardPage
          previewTier={effectiveTier}
          globalSearch={globalSearch}
          onNavigate={(route) => navigateTo(route)}
          onOpenStockChart={openStockChart}
          onOpenLanding={() => navigateTo('landing')}
          onOpenDesignSystem={() => navigateTo('design-system')}
        />
      )}
      {activeRoute === 'design-system' && (
        <OverviewDesignSystemPage
          onNavigate={(route) => navigateTo(route)}
          globalSearch={globalSearch}
          previewTier={effectiveTier}
        />
      )}
      {activeRoute === 'account-security' && (
        <AccountSecurityPage onNavigate={(route) => navigateTo(route)} />
      )}
      {activeRoute === 'settings' && (
        <AccountSecurityPage onNavigate={(route) => navigateTo(route)} />
      )}
      {activeRoute === 'watchlist' && (
        <WatchlistsPage
          onNavigate={(route) => navigateTo(route)}
          onOpenStockChart={openStockChart}
          onCompareSymbols={openStockComparison}
        />
      )}
      {activeRoute === 'portfolio' && (
        <PortfolioTrackerPage
          onNavigate={(route) => navigateTo(route)}
          onOpenStockChart={openStockChart}
        />
      )}
      {activeRoute === 'stock-charts' && (
        <StockChartsPage
          previewTier={effectiveTier}
          initialExchange={chartTarget.exchange}
          initialSymbol={chartTarget.symbol}
          onNavigate={(route) => navigateTo(route)}
        />
      )}
      {activeRoute === 'stock-screener' && (
        <StockScreenerPage
          previewTier={effectiveTier}
          initialTab={screenerTarget.tab}
          initialCompareInstruments={screenerTarget.compareInstruments}
          onNavigate={(route) => navigateTo(route)}
          onOpenStockChart={openStockChart}
        />
      )}
      {activeRoute === 'ai-intelligence' && (
        <AiIntelligencePage
          previewTier={effectiveTier}
          initialExchange={chartTarget.exchange}
          initialSymbol={chartTarget.symbol}
          onNavigate={(route) => navigateTo(route)}
          onOpenAuth={(mode) => navigateTo(mode)}
          onOpenStockChart={openStockChart}
        />
      )}
      {activeRoute === 'risk-analysis' && (
        <RiskAnalysisPage
          previewTier={effectiveTier}
          onNavigate={(route) => navigateTo(route)}
          onOpenAuth={(mode) => navigateTo(mode)}
          onOpenStockChart={openStockChart}
        />
      )}
      {activeRoute === 'market-reports' && (
        <MarketReportsPage
          previewTier={effectiveTier}
          onNavigate={(route) => navigateTo(route)}
          onOpenAuth={(mode) => navigateTo(mode)}
        />
      )}
      {activeRoute === 'notifications' && (
        <NotificationsPage
          previewTier={effectiveTier}
          onNavigate={(route) => navigateTo(route)}
          onOpenAuth={(mode) => navigateTo(mode)}
        />
      )}
      {activeRoute === 'plans-pricing' && (
        <PlansUpgradePage
          previewTier={effectiveTier}
          onChangePreviewTier={setPreviewTier}
          onNavigate={(route) => navigateTo(route)}
        />
      )}
      {activeRoute === 'legal-trust' && (
        <LegalDisclosuresPage onNavigate={(route) => navigateTo(route)} />
      )}
      {activeRoute === 'admin-monitoring' && <AdminMonitoringPage />}
      {activeRoute !== 'overview' &&
        activeRoute !== 'design-system' &&
        activeRoute !== 'account-security' &&
        activeRoute !== 'settings' &&
        activeRoute !== 'watchlist' &&
        activeRoute !== 'portfolio' &&
        activeRoute !== 'stock-charts' &&
        activeRoute !== 'stock-screener' &&
        activeRoute !== 'ai-intelligence' &&
        activeRoute !== 'risk-analysis' &&
        activeRoute !== 'market-reports' &&
        activeRoute !== 'notifications' &&
        activeRoute !== 'plans-pricing' &&
        activeRoute !== 'legal-trust' &&
        activeRoute !== 'admin-monitoring' && (
          <ModulePlaceholderPage
            item={activeNavItem}
            previewTier={effectiveTier}
            onNavigate={(route) => navigateTo(route)}
          />
        )}
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <TradeSmartRouter />
    </AuthProvider>
  );
}

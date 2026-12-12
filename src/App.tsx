/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { NAVIGATION_ITEMS, type NavRouteId } from './config/navigation';
import type { ExchangeCode, SubscriptionTier } from './types/foundation';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { LandingPage } from './pages/LandingPage';
import { MainDashboardPage } from './pages/MainDashboardPage';
import { OverviewDesignSystemPage } from './pages/OverviewDesignSystemPage';
import { ModulePlaceholderPage } from './pages/ModulePlaceholderPage';
import { PlansUpgradePage } from './pages/PlansUpgradePage';
import { LegalDisclosuresPage } from './pages/LegalDisclosuresPage';
import { AuthPages, type AuthViewMode } from './pages/AuthPages';
import { AccountSecurityPage } from './pages/AccountSecurityPage';
import { WatchlistsPage } from './pages/WatchlistsPage';
import { PortfolioTrackerPage } from './pages/PortfolioTrackerPage';
import { StockChartsPage } from './pages/StockChartsPage';
import { StockScreenerPage, type ScreenerTabMode } from './pages/StockScreenerPage';
import { AiIntelligencePage } from './pages/AiIntelligencePage';
import { RiskAnalysisPage } from './pages/RiskAnalysisPage';
import { MarketReportsPage } from './pages/MarketReportsPage';
import { NotificationsPage } from './pages/NotificationsPage';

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
  if (typeof window === 'undefined') return 'landing';
  const rawHash = window.location.hash.replace(/^#\/?/, '');
  const raw = rawHash.split('?')[0] ?? '';
  if (!raw || raw === 'landing') return 'landing';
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
  return NAVIGATION_ITEMS.some((item) => item.id === raw) ? (raw as NavRouteId) : 'landing';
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
  const { resolveEffectiveTier } = useAuth();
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
      <AuthPages
        mode={activeRoute}
        onNavigateAuth={(mode) => navigateTo(mode)}
        onNavigateApp={(route) => navigateTo(route)}
      />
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
        activeRoute !== 'legal-trust' && (
          <ModulePlaceholderPage
            item={activeNavItem}
            previewTier={effectiveTier}
            onNavigate={(route) => navigateTo(route)}
          />
        )}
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

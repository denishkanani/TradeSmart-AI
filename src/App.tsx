/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { NAVIGATION_ITEMS, type NavRouteId } from './config/navigation';
import type { SubscriptionTier } from './types/foundation';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { ChartWorkspaceFoundation, ResponsiveContainer } from './components/ui';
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

type AppRoute =
  | 'landing'
  | 'design-system'
  | 'account-security'
  | AuthViewMode
  | NavRouteId;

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
  return NAVIGATION_ITEMS.some((item) => item.id === raw) ? (raw as NavRouteId) : 'landing';
}

function TradeSmartRouter() {
  const { resolveEffectiveTier } = useAuth();
  const [activeRoute, setActiveRoute] = useState<AppRoute>(resolveRouteFromHash);
  const [globalSearch, setGlobalSearch] = useState('');
  const [previewTier, setPreviewTier] = useState<SubscriptionTier>('FREE');

  useEffect(() => {
    const onHashChange = () => setActiveRoute(resolveRouteFromHash());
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
        <WatchlistsPage onNavigate={(route) => navigateTo(route)} />
      )}
      {activeRoute === 'portfolio' && (
        <PortfolioTrackerPage onNavigate={(route) => navigateTo(route)} />
      )}
      {activeRoute === 'stock-charts' && (
        <ResponsiveContainer>
          <ChartWorkspaceFoundation />
        </ResponsiveContainer>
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

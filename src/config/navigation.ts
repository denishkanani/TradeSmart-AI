/**
 * @fileoverview Centralized navigation registry covering all 14 TradeSmart AI sections.
 * Reflects the non-custodial NSE/BSE Market Intelligence, Research, and Portfolio Tracking business model.
 */

export type NavRouteId =
  | 'overview'
  | 'live-market'
  | 'stock-charts'
  | 'stock-suggestions'
  | 'ai-intelligence'
  | 'stock-screener'
  | 'watchlist'
  | 'portfolio'
  | 'plans-pricing'
  | 'daily-reports'
  | 'notifications'
  | 'settings'
  | 'legal-trust'
  | 'help-support';

export type NavGroup = 'markets' | 'portfolio' | 'system';
export type TierAccessLabel = 'FREE' | 'PAID' | 'BOTH';

export interface NavItemDefinition {
  id: NavRouteId;
  label: string;
  group: NavGroup;
  tierAccess: TierAccessLabel;
  targetPhase: string;
  description: string;
  iconName:
    | 'LayoutDashboard'
    | 'Activity'
    | 'CandlestickChart'
    | 'Compass'
    | 'BrainCircuit'
    | 'SlidersHorizontal'
    | 'Bookmark'
    | 'Briefcase'
    | 'Crown'
    | 'FileText'
    | 'Bell'
    | 'Settings'
    | 'Scale'
    | 'HelpCircle';
}

export const NAVIGATION_ITEMS: NavItemDefinition[] = [
  {
    id: 'overview',
    label: 'Overview',
    group: 'markets',
    tierAccess: 'FREE',
    targetPhase: 'Active Foundation',
    description: 'Market intelligence terminal overview, design tokens, and Free vs Paid capability summary.',
    iconName: 'LayoutDashboard',
  },
  {
    id: 'live-market',
    label: 'Live Market',
    group: 'markets',
    tierAccess: 'FREE',
    targetPhase: 'Phase 3',
    description: 'NSE & BSE index overview (NIFTY 50, SENSEX, BANK NIFTY), volume, and provenance-tagged feeds.',
    iconName: 'Activity',
  },
  {
    id: 'stock-charts',
    label: 'Stock Charts',
    group: 'markets',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 2 UI · Phase 3 Engine',
    description: 'Basic charts on Free tier; advanced multi-indicator charts and drawing tools on Paid tier.',
    iconName: 'CandlestickChart',
  },
  {
    id: 'stock-suggestions',
    label: 'Stock Insights & Signals',
    group: 'markets',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 4',
    description: 'Buy/Hold/Avoid candidates, bullish/bearish signals, support/resistance, and risk disclosures.',
    iconName: 'Compass',
  },
  {
    id: 'ai-intelligence',
    label: 'AI Market Intelligence',
    group: 'markets',
    tierAccess: 'PAID',
    targetPhase: 'Phase 4',
    description: 'Paid-tier AI market synthesis, scenario analysis, and volatility commentary.',
    iconName: 'BrainCircuit',
  },
  {
    id: 'stock-screener',
    label: 'Stock Screener',
    group: 'markets',
    tierAccess: 'PAID',
    targetPhase: 'Phase 3',
    description: 'Paid-tier NSE & BSE multi-factor screener across technical, fundamental, and volatility filters.',
    iconName: 'SlidersHorizontal',
  },
  {
    id: 'watchlist',
    label: 'Watchlist',
    group: 'portfolio',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 3+',
    description: 'Limited watchlists on Free tier; expanded symbol watchlists and custom filters on Paid tier.',
    iconName: 'Bookmark',
  },
  {
    id: 'portfolio',
    label: 'Portfolio Tracker',
    group: 'portfolio',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 3+',
    description: 'Manual holding tracking (symbol, qty, avg price, date, notes). No fund custody or trade execution.',
    iconName: 'Briefcase',
  },
  {
    id: 'plans-pricing',
    label: 'Plans & Upgrade',
    group: 'portfolio',
    tierAccess: 'FREE',
    targetPhase: 'Active Blueprint',
    description: 'Compare Free and Paid intelligence tiers, usage limits, and subscription billing separation.',
    iconName: 'Crown',
  },
  {
    id: 'daily-reports',
    label: 'Daily Reports',
    group: 'system',
    tierAccess: 'PAID',
    targetPhase: 'Phase 6',
    description: 'Paid-tier daily NSE/BSE market wraps, risk summaries, and exportable portfolio reports.',
    iconName: 'FileText',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    group: 'system',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 6',
    description: 'Limited alerts on Free tier; advanced price alerts and WhatsApp notifications (where supported) on Paid tier.',
    iconName: 'Bell',
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'system',
    tierAccess: 'FREE',
    targetPhase: 'Phase 3+',
    description: 'Accessibility preferences, alert channels, and market data source preferences.',
    iconName: 'Settings',
  },
  {
    id: 'legal-trust',
    label: 'Legal & Disclosures',
    group: 'system',
    tierAccess: 'FREE',
    targetPhase: 'Active (Always Free)',
    description: 'Terms, Privacy, Risk Disclosure, Data Source Disclosure, Cancellation, Refund, and Financial Disclaimer.',
    iconName: 'Scale',
  },
  {
    id: 'help-support',
    label: 'Help & Support',
    group: 'system',
    tierAccess: 'FREE',
    targetPhase: 'Phase 3+',
    description: 'Platform guidance, non-brokerage FAQ, and data provenance documentation.',
    iconName: 'HelpCircle',
  },
];

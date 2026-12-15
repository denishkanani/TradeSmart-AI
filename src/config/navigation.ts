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
  | 'risk-analysis'
  | 'plans-pricing'
  | 'market-reports'
  | 'notifications'
  | 'settings'
  | 'legal-trust'
  | 'admin-monitoring'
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
  adminOnly?: boolean;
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
    | 'ShieldAlert'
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
    tierAccess: 'BOTH',
    targetPhase: 'Phase 8 Active',
    description: 'Evidence-grounded daily NSE/BSE market summaries, trend intelligence, and 16-section AI stock research.',
    iconName: 'BrainCircuit',
  },
  {
    id: 'stock-screener',
    label: 'Stock Screener',
    group: 'markets',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 7 Active',
    description: 'NSE & BSE multi-factor stock screener, 10 prebuilt screens, saved screens, and side-by-side comparison.',
    iconName: 'SlidersHorizontal',
  },
  {
    id: 'watchlist',
    label: 'Watchlist',
    group: 'portfolio',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 7 Active',
    description: 'Watchlist intelligence with sorting, search, custom notes, verified provenance quotes, and quick comparison.',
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
    id: 'risk-analysis',
    label: 'Risk Analysis',
    group: 'portfolio',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 9 Active',
    description: 'Deterministic stock & portfolio volatility, drawdown, concentration, correlation matrix, and hypothetical stress tests.',
    iconName: 'ShieldAlert',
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
    id: 'market-reports',
    label: 'Daily Reports',
    group: 'system',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 11 Active',
    description: 'IST pre-market, post-market, and weekly NSE/BSE reports with verified breadth, technicals, and AI summaries.',
    iconName: 'FileText',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    group: 'system',
    tierAccess: 'BOTH',
    targetPhase: 'Phase 11 Active',
    description: 'In-app inbox, notification preferences, and explicit opt-in WhatsApp intelligence settings.',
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

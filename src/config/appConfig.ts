/**
 * @fileoverview Client-safe frontend configuration. Never store secrets or server keys here.
 */

export const APP_CONFIG = {
  name: 'TradeSmart AI',
  tagline: 'Invest Smarter. Grow Bigger.',
  phaseLabel: 'Phase 1 — Project Foundation',
  apiBaseUrl: '/api/v1',
  markets: ['NSE', 'BSE'] as const,
} as const;

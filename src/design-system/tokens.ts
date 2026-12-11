/**
 * @fileoverview Typed TypeScript mirror of TradeSmart AI design tokens for programmatic access & verification.
 */

export const DESIGN_TOKENS = {
  colors: {
    background: {
      canvas: '#06090F',
      elevated: '#0B101A',
      surface: '#101724',
      surfaceHover: '#151F30',
      surfaceActive: '#19253A',
      glass: 'rgba(13, 19, 31, 0.76)',
    },
    brand: {
      primary: '#10B981',
      primaryBright: '#00E676',
      primaryHover: '#059669',
      secondary: '#38BDF8',
    },
    market: {
      positive: '#10B981',
      positiveText: '#34D399',
      negative: '#F43F5E',
      negativeText: '#FB7185',
      warning: '#F59E0B',
      warningText: '#FBBF24',
      neutral: '#94A3B8',
    },
    text: {
      primary: '#F8FAFC',
      secondary: '#CBD5E1',
      muted: '#94A3B8',
      subtle: '#64748B',
    },
    border: {
      subtle: 'rgba(148, 163, 184, 0.14)',
      default: 'rgba(148, 163, 184, 0.24)',
      emerald: 'rgba(16, 185, 129, 0.36)',
    },
  },
  typography: {
    families: {
      display: 'Plus Jakarta Sans',
      body: 'DM Sans',
      mono: 'JetBrains Mono',
    },
    weights: {
      regular: 400,
      medium: 500,
      semibold: 600,
      bold: 700,
    },
    scale: {
      xs: '0.75rem',
      sm: '0.875rem',
      base: '0.9375rem',
      lg: '1.125rem',
      xl: '1.25rem',
      '2xl': '1.5rem',
      '3xl': '1.875rem',
    },
  },
  spacing: {
    1: '0.25rem',
    2: '0.5rem',
    3: '0.75rem',
    4: '1rem',
    5: '1.25rem',
    6: '1.5rem',
    8: '2rem',
    10: '2.5rem',
    12: '3rem',
  },
  radius: {
    sm: '0.375rem',
    md: '0.5rem',
    lg: '0.75rem',
    xl: '1rem',
  },
  durationsMs: {
    fast: 120,
    normal: 180,
    slow: 280,
  },
  zIndex: {
    base: 0,
    sticky: 20,
    sidebar: 30,
    dropdown: 40,
    overlay: 50,
    modal: 60,
    toast: 70,
    tooltip: 80,
  },
} as const;

export const SUPPORTED_BREAKPOINTS = [360, 390, 768, 1024, 1440, 1920] as const;

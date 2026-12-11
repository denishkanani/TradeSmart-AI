import test from 'node:test';
import assert from 'node:assert/strict';
import { DESIGN_TOKENS, SUPPORTED_BREAKPOINTS } from '../../src/design-system/tokens';
import { NAVIGATION_ITEMS } from '../../src/config/navigation';
import { calculatePagination, paginateSlice, sortRowsByKey } from '../../src/utils/tableHelpers';

test('DESIGN_TOKENS define core FinTech palette, typography, and breakpoints', () => {
  assert.equal(DESIGN_TOKENS.colors.background.canvas, '#06090F');
  assert.equal(DESIGN_TOKENS.colors.brand.primary, '#10B981');
  assert.equal(DESIGN_TOKENS.typography.families.display, 'Plus Jakarta Sans');
  assert.equal(DESIGN_TOKENS.typography.families.mono, 'JetBrains Mono');
  assert.deepEqual([...SUPPORTED_BREAKPOINTS], [360, 390, 768, 1024, 1440, 1920]);
});

test('NAVIGATION_ITEMS include all 15 required TradeSmart AI routes with unique IDs', () => {
  assert.equal(NAVIGATION_ITEMS.length, 15);
  const uniqueIds = new Set(NAVIGATION_ITEMS.map((item) => item.id));
  assert.equal(uniqueIds.size, 15);

  const requiredLabels = [
    'Overview',
    'Live Market',
    'Stock Charts',
    'Stock Insights & Signals',
    'AI Market Intelligence',
    'Risk Analysis',
    'Stock Screener',
    'Watchlist',
    'Portfolio Tracker',
    'Plans & Upgrade',
    'Daily Reports',
    'Notifications',
    'Settings',
    'Legal & Disclosures',
    'Help & Support',
  ];
  for (const label of requiredLabels) {
    assert.ok(
      NAVIGATION_ITEMS.some((item) => item.label === label),
      `Missing required navigation item: ${label}`,
    );
  }
});

test('tableHelpers compute pagination ranges, slices, and sorting deterministically', () => {
  const emptyRange = calculatePagination(0, 5, 1);
  assert.deepEqual(emptyRange, {
    currentPage: 1,
    totalPages: 1,
    startItem: 0,
    endItem: 0,
    hasPrevious: false,
    hasNext: false,
  });

  const page2 = calculatePagination(14, 5, 2);
  assert.deepEqual(page2, {
    currentPage: 2,
    totalPages: 3,
    startItem: 6,
    endItem: 10,
    hasPrevious: true,
    hasNext: true,
  });

  assert.deepEqual(paginateSlice(['a', 'b', 'c', 'd', 'e'], 2, 2), ['c', 'd']);

  const sorted = sortRowsByKey(
    [{ name: 'TCS' }, { name: 'HDFCBANK' }, { name: 'INFY' }],
    (r) => r.name,
    'asc',
  );
  assert.deepEqual(
    sorted.map((r) => r.name),
    ['HDFCBANK', 'INFY', 'TCS'],
  );
});

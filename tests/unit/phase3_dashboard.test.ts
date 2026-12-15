import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateIndianMarketStatus } from '../../src/utils/marketStatus';
import {
  computeManualPortfolioMetrics,
  filterAvailableInstruments,
  formatInrAmount,
  validateManualHoldingDraft,
  type VerifiedInstrumentRecord,
} from '../../src/utils/dashboardModel';

test('evaluateIndianMarketStatus distinguishes IST Pre-Market, Open, Closed and decouples feed availability', () => {
  // Monday 2026-08-03 09:05 IST == 03:35 UTC -> Pre-Market
  const preMarket = evaluateIndianMarketStatus(new Date('2026-08-03T03:35:00.000Z'), false);
  assert.equal(preMarket.sessionStatus, 'PRE_MARKET');
  assert.equal(preMarket.feedAvailability, 'UNAVAILABLE');
  assert.equal(preMarket.istTimeFormatted, '09:05 IST');

  // Monday 2026-08-03 11:30 IST == 06:00 UTC -> Market Open, yet feed remains Unavailable when unconnected
  const openUnconnected = evaluateIndianMarketStatus(new Date('2026-08-03T06:00:00.000Z'), false);
  assert.equal(openUnconnected.sessionStatus, 'MARKET_OPEN');
  assert.equal(openUnconnected.feedAvailability, 'UNAVAILABLE');

  // Sunday 2026-08-02 12:00 IST == 06:30 UTC -> Market Closed
  const weekendClosed = evaluateIndianMarketStatus(new Date('2026-08-02T06:30:00.000Z'), false);
  assert.equal(weekendClosed.sessionStatus, 'MARKET_CLOSED');
  assert.equal(weekendClosed.feedAvailability, 'UNAVAILABLE');
});

test('filterAvailableInstruments never fabricates search results when provider list is empty', () => {
  assert.deepEqual(filterAvailableInstruments([], 'TCS', 'ALL'), []);

  const mockFeedRecords: VerifiedInstrumentRecord[] = [
    {
      symbol: 'TCS',
      exchange: 'NSE',
      companyName: 'Tata Consultancy Services Ltd.',
      lastPriceInr: null,
      changePercent: null,
      dataTimestamp: null,
    },
    {
      symbol: '500325',
      exchange: 'BSE',
      companyName: 'Reliance Industries Ltd.',
      lastPriceInr: null,
      changePercent: null,
      dataTimestamp: null,
    },
  ];

  assert.equal(filterAvailableInstruments(mockFeedRecords, 'tata', 'NSE').length, 1);
  assert.equal(filterAvailableInstruments(mockFeedRecords, 'tata', 'BSE').length, 0);
  assert.equal(filterAvailableInstruments(mockFeedRecords, 'unknown', 'ALL').length, 0);
});

test('Manual portfolio helper validates inputs and computes cost basis without inventing missing prices', () => {
  assert.ok(
    validateManualHoldingDraft({
      symbol: '',
      exchange: 'NSE',
      quantity: '10',
      averagePurchasePriceInr: '100',
      purchaseDate: '2026-01-15',
    }),
  );

  assert.equal(
    validateManualHoldingDraft({
      symbol: 'INFY',
      exchange: 'NSE',
      quantity: '10',
      averagePurchasePriceInr: '1500',
      purchaseDate: '2026-01-15',
    }),
    null,
  );

  const metricsUnpriced = computeManualPortfolioMetrics(
    [
      {
        id: '1',
        symbol: 'INFY',
        exchange: 'NSE',
        quantity: 10,
        averagePurchasePriceInr: 1500,
        purchaseDate: '2026-01-15',
        notes: 'Core IT',
      },
      {
        id: '2',
        symbol: 'TCS',
        exchange: 'BSE',
        quantity: 5,
        averagePurchasePriceInr: 3000,
        purchaseDate: '2026-01-20',
        notes: '',
      },
    ],
    {},
  );

  assert.equal(metricsUnpriced.holdingsCount, 2);
  assert.equal(metricsUnpriced.totalInvestedInr, 30000);
  assert.equal(metricsUnpriced.estimatedCurrentValueInr, null);
  assert.equal(metricsUnpriced.unrealizedPnlInr, null);
  assert.equal(metricsUnpriced.hasMissingMarketPrices, true);
  assert.equal(metricsUnpriced.allocations[0].allocationPct, 50);
  assert.equal(metricsUnpriced.allocations[1].allocationPct, 50);
  assert.equal(formatInrAmount(null), 'Unavailable');
});

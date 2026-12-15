/**
 * @fileoverview Phase 11 Daily Market Report, IST Scheduling, and Validation domain contracts.
 */

import type {
  MarketReportStatus,
  MarketReportType,
  ReportGenerationMode,
  ScheduledJobStatus,
  SubscriptionTier,
} from '../../models/entities';
import type { Exchange } from '../../schemas/market.schema';
import type { EvidenceReferenceItem } from '../ai/ai.types';

export const MANDATORY_REPORT_DISCLOSURE =
  'TradeSmart AI is a non-custodial Indian market research and informational analytics platform. Daily Market Reports summarize historical or delayed/live market observations solely for educational and informational review and do NOT constitute SEBI-registered investment advice, portfolio management, or buy/sell recommendations. Market investments involve risk; past index or sector performance does not indicate future returns.';

export interface BenchmarkSnapshot {
  indexId: string;
  name: string;
  exchange: Exchange;
  lastPrice: number | null;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  dataTimestamp: string | null;
  freshness: string;
}

export interface MarketOverviewSection {
  available: boolean;
  nifty50: BenchmarkSnapshot | null;
  sensex: BenchmarkSnapshot | null;
  bankNifty: BenchmarkSnapshot | null;
  allIndices: BenchmarkSnapshot[];
  marketSession: string;
  sessionLabel: string;
  exchangeCalendarNotice: string;
  dataSource: string;
  feedMode: string;
  dataFreshness: string;
  lastUpdatedAt: string | null;
}

export interface MarketBreadthSection {
  available: boolean;
  advancing: number | null;
  declining: number | null;
  unchanged: number | null;
  advanceDeclineRatio: number | null;
  totalEvaluated: number;
  exchangeCoverage: string;
  unavailableReason: string | null;
}

export interface SectorPerformanceItem {
  sector: string;
  averageChangePercent: number;
  stockCount: number;
  advancingCount: number;
  decliningCount: number;
}

export interface SectorIntelligenceSection {
  available: boolean;
  strongestSectors: SectorPerformanceItem[];
  weakestSectors: SectorPerformanceItem[];
  benchmarkComparisonNote: string;
  unavailableReason: string | null;
}

export interface TechnicalKeyLevelSnapshot {
  instrumentId: string;
  lastPrice: number | null;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  annualizedVolatilityPct: number | null;
}

export interface TechnicalIntelligenceSection {
  available: boolean;
  trendObservations: string[];
  movingAverageContext: string[];
  rsiContext: string[];
  volumeObservations: string[];
  volatilityObservations: string[];
  drawdownContext: string[];
  keyLevels: TechnicalKeyLevelSnapshot[];
  unavailableReason: string | null;
}

export interface ImportantObservationsSection {
  available: boolean;
  screenerHighlights: Array<{
    instrumentId: string;
    symbol: string;
    exchange: Exchange;
    changePercent: number | null;
    note: string;
  }>;
  intelligenceFeedItems: Array<{
    category: string;
    instrumentId: string;
    headline: string;
    deterministicFact: string;
  }>;
  riskObservations: string[];
  newsHighlights: {
    configured: boolean;
    message: string;
    items: Array<{
      title: string;
      source: string;
      publishedAt: string;
      url: string;
    }>;
  };
}

export interface RiskAndLimitationsSection {
  dataSource: string;
  providerId: string;
  feedMode: string;
  dataFreshness: string;
  dataTimestamp: string | null;
  missingInformation: string[];
  providerLimitations: string[];
  calculationMethodology: string[];
  mandatoryDisclosure: string;
}

export interface ReportAiEnhancementBlock {
  requested: boolean;
  applied: boolean;
  mode: ReportGenerationMode;
  providerId: string;
  modelId: string;
  headline: string | null;
  executiveSummary: string | null;
  marketOverviewNarrative: string | null;
  technicalNarrative: string | null;
  riskNarrative: string | null;
  keyTakeaways: string[];
  evidenceIdsUsed: string[];
  fallbackReason: string | null;
}

export interface DailyMarketReport {
  id: string;
  reportType: MarketReportType;
  reportDateIst: string;
  scheduleKey: string;
  status: MarketReportStatus;
  generationMode: ReportGenerationMode;
  generatedAt: string;
  expiresAt: string;
  isStale: boolean;
  staleReason: string | null;
  tierView: SubscriptionTier;
  cached: boolean;
  headline: string;
  summaryText: string;
  marketOverview: MarketOverviewSection;
  marketBreadth: MarketBreadthSection;
  sectorIntelligence: SectorIntelligenceSection;
  technicalIntelligence: TechnicalIntelligenceSection;
  importantObservations: ImportantObservationsSection;
  riskAndLimitations: RiskAndLimitationsSection;
  aiEnhancement: ReportAiEnhancementBlock;
  evidenceSources: EvidenceReferenceItem[];
  restrictedSectionsForFreeTier: string[];
}

export interface ReportScheduleSlot {
  reportType: MarketReportType;
  label: string;
  istTime: string;
  frequency: string;
  lastJobStatus: ScheduledJobStatus | 'NOT_RUN';
  lastRunIstDate: string | null;
  lastReportId: string | null;
  nextScheduledIst: string;
}

export interface ReportScheduleOverview {
  timezone: 'Asia/Kolkata';
  currentIstDate: string;
  currentIstTime: string;
  isTradingDay: boolean;
  holidayName: string | null;
  sessionStatus: string;
  slots: ReportScheduleSlot[];
  recentJobs: Array<{
    id: string;
    jobKey: string;
    reportType: MarketReportType;
    scheduledForIst: string;
    istDate: string;
    status: ScheduledJobStatus;
    attemptCount: number;
    maxAttempts: number;
    reportId: string | null;
    lastErrorCode: string | null;
    lastErrorMessage: string | null;
    completedAt: string | null;
  }>;
}

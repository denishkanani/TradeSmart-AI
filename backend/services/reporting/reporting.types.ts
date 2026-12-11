/**
 * @fileoverview Portfolio tracking & daily market intelligence reporting contracts.
 */

export type ReportFormat = 'JSON' | 'CSV';
export type ReportType = 'PORTFOLIO_TRACKING_SUMMARY' | 'UNREALIZED_PNL_ESTIMATE' | 'DAILY_MARKET_REPORT';

export interface GenerateReportRequest {
  userId: string;
  portfolioId?: string;
  reportType: ReportType;
  format: ReportFormat;
  fromDate?: string;
  toDate?: string;
}

export interface ReportingServiceContract {
  generateReport(request: GenerateReportRequest): Promise<{
    filename: string;
    mimeType: string;
    content: string;
    generatedAt: string;
  }>;
}

/**
 * @fileoverview In-process observability metrics collector for latency percentiles,
 * 4xx/5xx error rates, auth/webhook/market-data failure counters, memory telemetry, and alert flags.
 */

export interface ObservabilitySnapshot {
  collectedAt: string;
  requests: {
    total: number;
    errors4xx: number;
    errors5xx: number;
    errorRate4xxPct: number;
    errorRate5xxPct: number;
  };
  failures: {
    authFailuresCount: number;
    webhookFailuresCount: number;
    marketDataFailuresCount: number;
  };
  latencyMs: {
    sampleCount: number;
    avg: number;
    p95: number;
    max: number;
  };
  process: {
    uptimeSeconds: number;
    memoryRssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  alerts: {
    highErrorRate5xx: boolean;
    highLatencyP95: boolean;
    authFailureSpike: boolean;
    webhookFailureDetected: boolean;
    marketDataFailureDetected: boolean;
  };
}

const MAX_LATENCY_SAMPLES = 1000;

export class MetricsCollector {
  private totalRequests = 0;
  private totalErrors4xx = 0;
  private totalErrors5xx = 0;
  private authFailuresCount = 0;
  private webhookFailuresCount = 0;
  private marketDataFailuresCount = 0;
  private readonly latencySamples: number[] = [];

  recordRequest(statusCode: number, durationMs: number): void {
    this.totalRequests += 1;
    if (statusCode >= 400 && statusCode < 500) {
      this.totalErrors4xx += 1;
    } else if (statusCode >= 500) {
      this.totalErrors5xx += 1;
    }

    const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    if (this.latencySamples.length >= MAX_LATENCY_SAMPLES) {
      this.latencySamples.shift();
    }
    this.latencySamples.push(safeDuration);
  }

  recordAuthFailure(): void {
    this.authFailuresCount += 1;
  }

  recordWebhookFailure(): void {
    this.webhookFailuresCount += 1;
  }

  recordMarketDataFailure(): void {
    this.marketDataFailuresCount += 1;
  }

  getSnapshot(): ObservabilitySnapshot {
    const sampleCount = this.latencySamples.length;
    const sorted = [...this.latencySamples].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const avg = sampleCount > 0 ? Math.round((sum / sampleCount) * 100) / 100 : 0;
    const p95Index = sampleCount > 0 ? Math.min(sampleCount - 1, Math.floor(sampleCount * 0.95)) : 0;
    const p95 = sampleCount > 0 ? Math.round(sorted[p95Index]! * 100) / 100 : 0;
    const max = sampleCount > 0 ? Math.round(sorted[sampleCount - 1]! * 100) / 100 : 0;

    const errorRate4xxPct =
      this.totalRequests > 0
        ? Math.round((this.totalErrors4xx / this.totalRequests) * 10000) / 100
        : 0;
    const errorRate5xxPct =
      this.totalRequests > 0
        ? Math.round((this.totalErrors5xx / this.totalRequests) * 10000) / 100
        : 0;

    const mem = process.memoryUsage();
    const toMb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 100) / 100;

    return {
      collectedAt: new Date().toISOString(),
      requests: {
        total: this.totalRequests,
        errors4xx: this.totalErrors4xx,
        errors5xx: this.totalErrors5xx,
        errorRate4xxPct,
        errorRate5xxPct,
      },
      failures: {
        authFailuresCount: this.authFailuresCount,
        webhookFailuresCount: this.webhookFailuresCount,
        marketDataFailuresCount: this.marketDataFailuresCount,
      },
      latencyMs: {
        sampleCount,
        avg,
        p95,
        max,
      },
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        memoryRssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
      },
      alerts: {
        highErrorRate5xx: this.totalRequests >= 20 && errorRate5xxPct > 5,
        highLatencyP95: sampleCount >= 20 && p95 > 1000,
        authFailureSpike: this.authFailuresCount >= 25,
        webhookFailureDetected: this.webhookFailuresCount > 0,
        marketDataFailureDetected: this.marketDataFailuresCount > 0,
      },
    };
  }
}

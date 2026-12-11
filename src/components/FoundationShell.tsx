import { useEffect, useState } from 'react';
import { ShieldCheck, Layers, Database, TrendingUp } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';
import { fetchArchitectureOverview } from '../services/apiClient';
import type { ArchitectureOverview } from '../types/foundation';

export function FoundationShell() {
  const [overview, setOverview] = useState<ArchitectureOverview | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchArchitectureOverview(controller.signal)
      .then((data) => setOverview(data))
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load architecture summary.');
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="min-h-screen bg-[#070B12] text-slate-100 antialiased">
      <header className="border-b border-slate-800/80 bg-[#0A101B]/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">{APP_CONFIG.name}</h1>
              <p className="text-xs text-slate-400">{APP_CONFIG.tagline}</p>
            </div>
          </div>
          <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            {APP_CONFIG.phaseLabel}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
        <section className="rounded-xl border border-slate-800 bg-[#0D1422] p-6">
          <h2 className="text-xl font-semibold text-white">Indian Stock Market Intelligence Foundation (NSE &amp; BSE)</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
            Phase 1 establishes the modular folder architecture, security baseline, provider-independent NSE/BSE data
            contracts, and project documentation. Interactive dashboards, charts, subscriptions, and portfolio tracking
            modules are scheduled for subsequent phases.
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-[#090E18] p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-400">
                <Layers className="h-4 w-4" aria-hidden="true" />
                <span>Modular Architecture</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Clean separation across frontend, Express API v1, domain contracts, schemas, and unit tests.
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090E18] p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-sky-400">
                <Database className="h-4 w-4" aria-hidden="true" />
                <span>Provenance Integrity</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Strict separation of LIVE, DELAYED, HISTORICAL, and MOCK feeds. Mock data never poses as live prices.
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090E18] p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-400">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Security Baseline</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Server-side secrets, HTTP security headers, input validation, rate limiting, and audit log contracts.
              </p>
            </div>
          </div>
        </section>

        {errorMessage && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            {errorMessage}
          </div>
        )}

        {overview && (
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-xl border border-slate-800 bg-[#0D1422] p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Market Provider Registry ({overview.marketsSupported.join(' / ')})
              </h3>
              <ul className="mt-4 space-y-3">
                {overview.registeredMarketProviders.map((provider) => (
                  <li key={provider.providerId} className="rounded-lg border border-slate-800/90 bg-[#090E18] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">{provider.displayName}</span>
                      <span className="text-xs font-medium text-slate-400">
                        {provider.isConfigured ? 'Configured' : 'Unconfigured'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Modes: {provider.supportedModes.join(', ')}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{provider.notes}</p>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border border-slate-800 bg-[#0D1422] p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Phased Subsystem Roadmap
              </h3>
              <ul className="mt-4 space-y-2.5">
                {overview.plannedSubsystems.map((sub) => (
                  <li
                    key={sub.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-[#090E18] px-3.5 py-2.5 text-sm"
                  >
                    <span className="text-slate-200">{sub.name}</span>
                    <span className="text-xs text-slate-400">{sub.targetPhase}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

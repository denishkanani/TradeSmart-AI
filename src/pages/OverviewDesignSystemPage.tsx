import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Briefcase,
  CandlestickChart,
  Crown,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { fetchArchitectureOverview } from '../services/apiClient';
import type { ArchitectureOverview, SubscriptionTier } from '../types/foundation';
import {
  CinematicBullVisual,
  DataTable,
  Dropdown,
  EmptyState,
  ErrorState,
  FeatureAccessGate,
  GlassCard,
  IconButton,
  LoadingSkeleton,
  MarketStatusBadge,
  Modal,
  PortfolioSummaryCard,
  PrimaryButton,
  ProfitLossBadge,
  ResponsiveContainer,
  SearchInput,
  SecondaryButton,
  Select,
  StockPriceCard,
  Tabs,
  TextInput,
  TierBadge,
  ToastContainer,
  Tooltip,
} from '../components/ui';
import type { DataTableColumn } from '../components/data/DataTable';
import type { ToastItem } from '../components/feedback/Toast';

type ShowcaseTab = 'market' | 'controls' | 'table' | 'architecture';

interface SchemaPreviewRow {
  id: string;
  exchange: 'NSE' | 'BSE';
  symbol: string;
  company: string;
  slotState: string;
  tierAccess: 'FREE' | 'PAID';
}

const SCHEMA_PREVIEW_ROWS: SchemaPreviewRow[] = [
  { id: '1', exchange: 'NSE', symbol: 'TCS', company: 'Tata Consultancy Services', slotState: '₹ —.—', tierAccess: 'FREE' },
  { id: '2', exchange: 'NSE', symbol: 'RELIANCE', company: 'Reliance Industries Ltd.', slotState: '₹ —.—', tierAccess: 'FREE' },
  { id: '3', exchange: 'NSE', symbol: 'HDFCBANK', company: 'HDFC Bank Ltd.', slotState: '₹ —.—', tierAccess: 'PAID' },
  { id: '4', exchange: 'NSE', symbol: 'INFY', company: 'Infosys Ltd.', slotState: '₹ —.—', tierAccess: 'FREE' },
  { id: '5', exchange: 'BSE', symbol: '500325', company: 'Reliance Industries (BSE)', slotState: '₹ —.—', tierAccess: 'PAID' },
  { id: '6', exchange: 'NSE', symbol: 'ICICIBANK', company: 'ICICI Bank Ltd.', slotState: '₹ —.—', tierAccess: 'FREE' },
];

export interface OverviewDesignSystemPageProps {
  onNavigate: (route: NavRouteId) => void;
  globalSearch: string;
  previewTier: SubscriptionTier;
}

export function OverviewDesignSystemPage({
  onNavigate,
  globalSearch,
  previewTier,
}: OverviewDesignSystemPageProps) {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('market');
  const [modalOpen, setModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoSearch, setDemoSearch] = useState('');
  const [demoExchange, setDemoExchange] = useState('NSE');
  const [demoText, setDemoText] = useState('');
  const [watchlistedIds, setWatchlistedIds] = useState<string[]>(['TCS']);
  const [tableStateMode, setTableStateMode] = useState<'populated' | 'loading' | 'empty' | 'error'>('populated');
  const [overview, setOverview] = useState<ArchitectureOverview | null>(null);
  const [archError, setArchError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchArchitectureOverview(controller.signal)
      .then(setOverview)
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setArchError(err instanceof Error ? err.message : 'Unable to reach /api/v1/architecture.');
      });
    return () => controller.abort();
  }, []);

  const pushToast = (variant: ToastItem['variant'], title: string, description: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, variant, title, description }]);
  };

  const toggleWatchlist = (symbol: string) => {
    setWatchlistedIds((prev) =>
      prev.includes(symbol) ? prev.filter((item) => item !== symbol) : [...prev, symbol],
    );
  };

  const filteredTableRows = SCHEMA_PREVIEW_ROWS.filter((row) => {
    const query = (globalSearch || demoSearch).trim().toLowerCase();
    if (!query) return true;
    return (
      row.symbol.toLowerCase().includes(query) ||
      row.company.toLowerCase().includes(query) ||
      row.exchange.toLowerCase().includes(query)
    );
  });

  const tableColumns: DataTableColumn<SchemaPreviewRow>[] = [
    {
      id: 'symbol',
      header: 'Symbol',
      sortable: true,
      sortAccessor: (row) => row.symbol,
      renderCell: (row) => (
        <div>
          <span className="font-semibold text-white">{row.symbol}</span>
          <span className="ml-2 text-xs text-emerald-400">{row.exchange}</span>
        </div>
      ),
    },
    {
      id: 'company',
      header: 'Instrument',
      sortable: true,
      sortAccessor: (row) => row.company,
      renderCell: (row) => <span className="text-[var(--ts-text-secondary)]">{row.company}</span>,
    },
    {
      id: 'slotState',
      header: 'Price Slot',
      align: 'right',
      renderCell: (row) => <span className="text-[var(--ts-text-muted)]">{row.slotState}</span>,
    },
    {
      id: 'tierAccess',
      header: 'Deep Insights Tier',
      align: 'right',
      sortable: true,
      sortAccessor: (row) => row.tierAccess,
      renderCell: (row) => <TierBadge tier={row.tierAccess} />,
    },
  ];

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Hero Split: Non-Custodial Intelligence Identity + Cinematic Bull Visual */}
      <section className="grid items-stretch gap-6 lg:grid-cols-12">
        <GlassCard variant="default" padding="lg" className="flex flex-col justify-between lg:col-span-7">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ts-text-muted)]">
              <span className="font-semibold text-emerald-400">NSE &amp; BSE Market Intelligence</span>
              <span aria-hidden="true">·</span>
              <span>Non-Custodial Portfolio Tracker</span>
              <span aria-hidden="true">·</span>
              <TierBadge tier={previewTier} />
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-[2.25rem] lg:leading-[1.15] [text-wrap:balance]">
              Indian Stock Market Intelligence &amp; Portfolio Tracking Platform
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-[var(--ts-text-secondary)] sm:text-base">
              Analyze NSE &amp; BSE equities, study technical charts, review AI-assisted signals with transparent
              provenance, and track manually entered holdings. TradeSmart AI never holds customer funds or executes trades.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 pt-2">
            <PrimaryButton
              leftIcon={<CandlestickChart className="h-4 w-4" aria-hidden="true" />}
              onClick={() => onNavigate('stock-charts')}
            >
              Open Chart Foundation
            </PrimaryButton>

            <SecondaryButton
              leftIcon={<Crown className="h-4 w-4" aria-hidden="true" />}
              onClick={() => onNavigate('plans-pricing')}
            >
              Compare Free &amp; Paid
            </SecondaryButton>

            <SecondaryButton
              leftIcon={<Layers className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setModalOpen(true)}
            >
              Design Tokens
            </SecondaryButton>
          </div>
        </GlassCard>

        <div className="lg:col-span-5">
          <CinematicBullVisual />
        </div>
      </section>

      {/* 4-Column Non-Custodial KPI Placeholders */}
      <section aria-label="Portfolio tracking and subscription placeholders" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PortfolioSummaryCard
          variant="emerald"
          title="Tracked Portfolio Value"
          valueText="₹ —.—"
          deltaText="Manual Tracker"
          deltaDirection="neutral"
          subtitle="Calculated from manually entered holdings (No fund custody)"
          icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
        />
        <PortfolioSummaryCard
          title="Subscription Access"
          valueText={previewTier === 'PAID' ? 'Paid Tier' : 'Free Tier'}
          deltaText="Configurable"
          deltaDirection="neutral"
          subtitle="Software access only · Separate from investment funds"
          icon={<Crown className="h-4 w-4" aria-hidden="true" />}
        />
        <PortfolioSummaryCard
          title="Market Feed Status"
          valueText="Unconnected"
          deltaText="Phase 3"
          deltaDirection="neutral"
          subtitle="NSE/BSE delayed or licensed feeds wire in Phase 3"
          icon={<Activity className="h-4 w-4" aria-hidden="true" />}
        />
        <PortfolioSummaryCard
          title="Price Alerts Quota"
          valueText={previewTier === 'PAID' ? '0 / 100' : '0 / 3'}
          deltaText={previewTier === 'PAID' ? 'In-App + WA' : 'In-App'}
          deltaDirection="neutral"
          subtitle="Alert limits adapt dynamically by subscription tier"
          icon={<Bell className="h-4 w-4" aria-hidden="true" />}
        />
      </section>

      {/* Feature Gating Preview Card (Free vs Paid Entitlement Demonstration) */}
      <FeatureAccessGate
        currentTier={previewTier}
        requiredTier="PAID"
        featureName="AI Market Intelligence & Detailed Risk Analytics"
        usageSummary="Free Tier includes basic NSE/BSE overview, basic charts, and all essential risk disclosures."
        onUpgradeClick={() => onNavigate('plans-pricing')}
      >
        <GlassCard variant="emerald" padding="md">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white">Paid Intelligence Tier Preview Unlocked</h2>
                <TierBadge tier="PAID" />
              </div>
              <p className="mt-1 text-xs text-[var(--ts-text-secondary)]">
                Advanced multi-indicator charts, AI market intelligence, advanced screener, daily reports, and WhatsApp
                alerts (where supported) are unlocked in Paid Tier preview.
              </p>
            </div>
            <SecondaryButton size="sm" onClick={() => onNavigate('stock-suggestions')}>
              View Stock Insights Slot
            </SecondaryButton>
          </div>
        </GlassCard>
      </FeatureAccessGate>

      {/* Interactive Reusable Component Library Showcase */}
      <GlassCard padding="md" className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Reusable Component Library Showcase</h2>
            <p className="text-xs text-[var(--ts-text-muted)]">
              Interactive verification of tokens, states, Free/Paid gating, and preserved Phase 1 backend endpoints.
            </p>
          </div>

          <Tabs<ShowcaseTab>
            size="sm"
            ariaLabel="Component showcase categories"
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'market', label: 'Market Cards' },
              { id: 'controls', label: 'Controls & Inputs' },
              { id: 'table', label: 'Data Table & States' },
              { id: 'architecture', label: 'Phase 1 API Status' },
            ]}
          />
        </div>

        {activeTab === 'market' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <ProfitLossBadge direction="positive" valueText="+2.45%" label="Positive State" />
              <ProfitLossBadge direction="negative" valueText="-1.18%" label="Negative State" />
              <ProfitLossBadge direction="neutral" valueText="0.00%" label="Neutral State" />
              <MarketStatusBadge state="awaiting_feed" />
              <MarketStatusBadge state="delayed" />
              <MarketStatusBadge state="closed" />
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <StockPriceCard
                exchange="NSE"
                symbol="TCS"
                companyName="Tata Consultancy Services Ltd."
                priceText="₹ —.—"
                changeText="—%"
                direction="neutral"
                provenanceLabel="Design Slot"
                watchlisted={watchlistedIds.includes('TCS')}
                onToggleWatchlist={() => toggleWatchlist('TCS')}
                onInspectChart={() => onNavigate('stock-charts')}
              />
              <StockPriceCard
                exchange="NSE"
                symbol="RELIANCE"
                companyName="Reliance Industries Ltd."
                priceText="₹ —.—"
                changeText="—%"
                direction="neutral"
                provenanceLabel="Design Slot"
                watchlisted={watchlistedIds.includes('RELIANCE')}
                onToggleWatchlist={() => toggleWatchlist('RELIANCE')}
                onInspectChart={() => onNavigate('stock-charts')}
              />
              <StockPriceCard
                exchange="BSE"
                symbol="500325"
                companyName="Loading State Preview"
                priceText="₹ —.—"
                changeText="—%"
                direction="neutral"
                provenanceLabel="Skeleton"
                loading
              />
            </div>
          </div>
        )}

        {activeTab === 'controls' && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-white">Buttons, Tooltips &amp; Overlays</h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <PrimaryButton
                  loading={demoLoading}
                  onClick={() => {
                    setDemoLoading(true);
                    setTimeout(() => setDemoLoading(false), 900);
                  }}
                >
                  {demoLoading ? 'Loading State' : 'Test Loading State'}
                </PrimaryButton>
                <SecondaryButton
                  onClick={() =>
                    pushToast('success', 'Design System Toast', 'Toast feedback rendered with polite ARIA live region.')
                  }
                >
                  Trigger Toast
                </SecondaryButton>
                <SecondaryButton disabled>Disabled</SecondaryButton>
                <Tooltip content="Accessible keyboard & hover tooltip">
                  <IconButton
                    label="Security status tooltip"
                    icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                  />
                </Tooltip>
                <Dropdown
                  triggerLabel="Quick Actions"
                  items={[
                    { id: 'chart', label: 'Go to Stock Charts', onSelect: () => onNavigate('stock-charts') },
                    { id: 'plans', label: 'Compare Free & Paid', onSelect: () => onNavigate('plans-pricing') },
                    { id: 'modal', label: 'Open Token Modal', onSelect: () => setModalOpen(true) },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-white">Form Controls &amp; Validation States</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="Exchange Selector"
                  value={demoExchange}
                  onChange={setDemoExchange}
                  options={[
                    { value: 'NSE', label: 'NSE (National Stock Exchange)' },
                    { value: 'BSE', label: 'BSE (Bombay Stock Exchange)' },
                  ]}
                />
                <TextInput
                  label="Symbol Input (Validation Demo)"
                  value={demoText}
                  onChange={(e) => setDemoText(e.target.value)}
                  placeholder="Enter uppercase ticker..."
                  errorText={
                    demoText.includes(' ') ? 'Ticker symbols cannot contain spaces.' : undefined
                  }
                  helperText={!demoText.includes(' ') ? 'Validates whitespace in real time.' : undefined}
                />
              </div>
              <SearchInput
                value={demoSearch}
                onChange={setDemoSearch}
                placeholder="Filter schema preview table..."
              />
            </div>
          </div>
        )}

        {activeTab === 'table' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--ts-text-muted)]">
                Switch states to verify DataTable loading skeletons, empty states, error recovery, and pagination:
              </p>
              <Tabs<'populated' | 'loading' | 'empty' | 'error'>
                size="sm"
                ariaLabel="Table state preview"
                activeId={tableStateMode}
                onChange={setTableStateMode}
                items={[
                  { id: 'populated', label: 'Populated' },
                  { id: 'loading', label: 'Loading' },
                  { id: 'empty', label: 'Empty' },
                  { id: 'error', label: 'Error' },
                ]}
              />
            </div>

            <DataTable
              caption="NSE and BSE schema slot preview"
              columns={tableColumns}
              rows={tableStateMode === 'empty' ? [] : filteredTableRows}
              rowKey={(row) => row.id}
              loading={tableStateMode === 'loading'}
              errorMessage={
                tableStateMode === 'error'
                  ? 'Simulated error state preview. Click Retry to restore the populated table.'
                  : null
              }
              onRetry={() => setTableStateMode('populated')}
              pageSize={4}
            />
          </div>
        )}

        {activeTab === 'architecture' && (
          <div className="space-y-4">
            {archError && <ErrorState message={archError} />}
            {!overview && !archError && <LoadingSkeleton variant="table" rows={4} />}
            {overview && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4">
                  <h3 className="text-sm font-semibold text-white">
                    Preserved Phase 1 Provider Registry ({overview.marketsSupported.join(' / ')})
                  </h3>
                  <ul className="mt-3 space-y-2 text-xs">
                    {overview.registeredMarketProviders.map((provider) => (
                      <li
                        key={provider.providerId}
                        className="flex items-center justify-between gap-2 border-b border-[var(--ts-border-subtle)] pb-2 last:border-b-0 last:pb-0"
                      >
                        <span className="text-[var(--ts-text-secondary)]">{provider.displayName}</span>
                        <span className="ts-tabular text-[var(--ts-text-muted)]">
                          {provider.isConfigured ? 'Configured' : 'Unconfigured'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-4">
                  <h3 className="text-sm font-semibold text-white">API v1 Subsystem Readiness</h3>
                  <ul className="mt-3 space-y-2 text-xs">
                    {overview.plannedSubsystems.slice(0, 6).map((sub) => (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-2 border-b border-[var(--ts-border-subtle)] pb-2 last:border-b-0 last:pb-0"
                      >
                        <span className="text-[var(--ts-text-secondary)]">{sub.name}</span>
                        <span className="text-[var(--ts-text-muted)]">{sub.targetPhase}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* Modal Preview for Design Tokens */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="TradeSmart AI — Design Token Summary"
        description="Centralized CSS custom properties defined in src/styles/tokens.css."
        footer={
          <PrimaryButton size="sm" onClick={() => setModalOpen(false)}>
            Done
          </PrimaryButton>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3">
              <span className="block text-[var(--ts-text-muted)]">Canvas &amp; Surface</span>
              <span className="mt-1 block font-semibold text-white ts-tabular">#06090F / #101724</span>
            </div>
            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3">
              <span className="block text-[var(--ts-text-muted)]">Primary Emerald</span>
              <span className="mt-1 block font-semibold text-emerald-400 ts-tabular">#10B981 / #00E676</span>
            </div>
            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3">
              <span className="block text-[var(--ts-text-muted)]">Display &amp; Body</span>
              <span className="mt-1 block font-semibold text-white">Plus Jakarta / DM Sans</span>
            </div>
            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] p-3">
              <span className="block text-[var(--ts-text-muted)]">Tabular Numerals</span>
              <span className="mt-1 block font-semibold text-white">JetBrains Mono</span>
            </div>
          </div>
          <EmptyState
            title="Accessible Modal Focus & Escape Support"
            description="All overlays support Escape dismissal, backdrop click, and visible focus rings."
          />
        </div>
      </Modal>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
    </ResponsiveContainer>
  );
}

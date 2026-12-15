import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Lock,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  confirmWhatsAppVerificationApi,
  fetchNotificationPreferencesApi,
  fetchNotificationsInboxApi,
  fetchWhatsAppStatusApi,
  fetchWhatsAppTemplatesApi,
  markNotificationReadApi,
  requestWhatsAppVerificationApi,
  revokeWhatsAppConsentApi,
  sendTestWhatsAppApi,
  submitWhatsAppConsentApi,
  updateNotificationPreferencesApi,
} from '../services/apiClient';
import type {
  NotificationCategoryDto,
  NotificationDeliveryDto,
  NotificationPreferencesDto,
  SubscriptionTier,
  WhatsAppStatusSummaryDto,
  WhatsAppTemplateDto,
} from '../types/foundation';
import { formatIstTimestamp } from '../utils/marketStatus';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  Tabs,
  TextInput,
  TierBadge,
} from '../components/ui';

type NotificationsTab = 'inbox' | 'preferences' | 'whatsapp' | 'templates';

const CONSENT_CATEGORY_OPTIONS: Array<{
  id: NotificationCategoryDto;
  label: string;
  description: string;
}> = [
  {
    id: 'DAILY_MARKET_REPORT',
    label: 'Daily Market Report Summaries',
    description: 'Pre-market, post-market, and weekly IST research briefs.',
  },
  {
    id: 'PORTFOLIO_ALERT',
    label: 'Portfolio Alert Notices',
    description: 'Manual holding threshold & concentration notifications.',
  },
  {
    id: 'WATCHLIST_ALERT',
    label: 'Watchlist Price Notices',
    description: 'Triggered watchlist threshold alerts.',
  },
  {
    id: 'RISK_NOTIFICATION',
    label: 'Risk & Drawdown Observations',
    description: 'Significant volatility or drawdown notices.',
  },
  {
    id: 'SYSTEM_NOTIFICATION',
    label: 'System & Consent Confirmations',
    description: 'Security and opt-in channel confirmation templates.',
  },
];

export interface NotificationsPageProps {
  previewTier: SubscriptionTier;
  onNavigate: (route: NavRouteId) => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
}

export function NotificationsPage({
  previewTier,
  onNavigate,
  onOpenAuth,
}: NotificationsPageProps) {
  const { isAuthenticated, executeWithAuth, resolveEffectiveTier } = useAuth();
  const effectiveTier = resolveEffectiveTier(previewTier);

  const [activeTab, setActiveTab] = useState<NotificationsTab>('inbox');
  const [deliveries, setDeliveries] = useState<NotificationDeliveryDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preferences, setPreferences] = useState<NotificationPreferencesDto | null>(null);
  const [waStatus, setWaStatus] = useState<WhatsAppStatusSummaryDto | null>(null);
  const [templates, setTemplates] = useState<WhatsAppTemplateDto[]>([]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // WhatsApp verification & explicit consent form state (NEVER pre-checked!)
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<NotificationCategoryDto[]>([
    'DAILY_MARKET_REPORT',
    'PORTFOLIO_ALERT',
  ]);
  const [quietHoursDraft, setQuietHoursDraft] = useState('');

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!isAuthenticated) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const [inboxRes, prefsRes, waRes, tmplRes] = await Promise.all([
          executeWithAuth((token) => fetchNotificationsInboxApi(token, { limit: 60 }, signal)),
          executeWithAuth((token) => fetchNotificationPreferencesApi(token, signal)),
          executeWithAuth((token) => fetchWhatsAppStatusApi(token, signal)),
          executeWithAuth((token) => fetchWhatsAppTemplatesApi(token, signal)),
        ]);
        setDeliveries(inboxRes.items);
        setUnreadCount(inboxRes.unreadCount);
        setPreferences(prefsRes.preferences);
        setQuietHoursDraft(prefsRes.preferences.quietHoursIst ?? '');
        setWaStatus(waRes.status);
        setTemplates(tmplRes.templates);

        if (waRes.status.consent.selectedCategories.length > 0) {
          setSelectedCategories(waRes.status.consent.selectedCategories);
        }
        setConsentAccepted(waRes.status.consent.consentGiven && !waRes.status.consent.optOutStatus);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load notifications.');
      } finally {
        setLoading(false);
      }
    },
    [executeWithAuth, isAuthenticated],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const handleMarkRead = async (id: string) => {
    try {
      await executeWithAuth((token) => markNotificationReadApi(token, id));
      await loadAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to mark notification read.');
    }
  };

  const handleTogglePreference = async (
    key: keyof Omit<
      NotificationPreferencesDto,
      'userId' | 'whatsappEligible' | 'whatsappBlockedReason' | 'updatedAt' | 'quietHoursIst'
    >,
    value: boolean,
  ) => {
    setSaving(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const res = await executeWithAuth((token) =>
        updateNotificationPreferencesApi(token, { [key]: value }),
      );
      setPreferences(res.preferences);
      setStatusNotice('Notification preferences updated.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update preference.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveQuietHours = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    try {
      const res = await executeWithAuth((token) =>
        updateNotificationPreferencesApi(token, {
          quietHoursIst: quietHoursDraft.trim() || null,
        }),
      );
      setPreferences(res.preferences);
      setStatusNotice('IST quiet hours saved.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid IST quiet hours format.');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestPhoneChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const res = await executeWithAuth((token) =>
        requestWhatsAppVerificationApi(token, phoneInput),
      );
      setStatusNotice(res.message);
      setPhoneInput('');
      await loadAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to register phone number.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      await executeWithAuth((token) => confirmWhatsAppVerificationApi(token, otpInput));
      setOtpInput('');
      setStatusNotice('Phone number ownership verified. You may now grant explicit opt-in consent.');
      await loadAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      await executeWithAuth((token) =>
        submitWhatsAppConsentApi(token, {
          consentAccepted,
          selectedCategories,
          consentSource: 'WEB_NOTIFICATIONS_SETTINGS',
        }),
      );
      setStatusNotice('Explicit WhatsApp notification consent recorded.');
      await loadAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save consent.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeConsent = async (deletePhone: boolean) => {
    setSaving(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      await executeWithAuth((token) => revokeWhatsAppConsentApi(token, deletePhone));
      setConsentAccepted(false);
      setStatusNotice(
        deletePhone
          ? 'WhatsApp consent revoked and encrypted phone record deleted.'
          : 'WhatsApp messaging consent revoked immediately.',
      );
      await loadAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to revoke WhatsApp consent.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestWhatsApp = async () => {
    setSaving(true);
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const res = await executeWithAuth((token) => sendTestWhatsAppApi(token));
      setStatusNotice(
        `WhatsApp dispatch recorded with status ${res.delivery.deliveryStatus}${res.blockedReason ? ` (${res.blockedReason})` : ''}.`,
      );
      await loadAll();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Test WhatsApp send failed.');
    } finally {
      setSaving(false);
    }
  };

  const inAppItems = deliveries.filter((d) => d.channel === 'IN_APP');

  return (
    <ResponsiveContainer className="space-y-6">
      {/* Header & Strict Boundary Notice */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ts-text-muted)]">
              <span className="font-semibold text-emerald-400">Phase 11 Notification Engine</span>
              <span aria-hidden="true">·</span>
              <span>Non-Custodial Informational Alerts</span>
              <span aria-hidden="true">·</span>
              <TierBadge tier={effectiveTier} />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Notification Center &amp; WhatsApp Intelligence
            </h1>
            <p className="max-w-3xl text-xs leading-relaxed text-[var(--ts-text-secondary)]">
              Manage your in-app research alerts, channel preferences, and explicit revocable WhatsApp opt-in consent.
              Upgrading to a Paid subscription never automatically enables WhatsApp messages.
            </p>
          </div>

          {isAuthenticated && (
            <SecondaryButton
              size="sm"
              className="whitespace-nowrap shrink-0"
              loading={loading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void loadAll()}
            >
              Refresh Inbox
            </SecondaryButton>
          )}
        </div>

        <Tabs<NotificationsTab>
          size="sm"
          ariaLabel="Notifications sections"
          activeId={activeTab}
          onChange={setActiveTab}
          items={[
            { id: 'inbox', label: `In-App Inbox (${unreadCount} unread)` },
            { id: 'preferences', label: 'Channel Preferences' },
            { id: 'whatsapp', label: 'WhatsApp Consent & Setup' },
            { id: 'templates', label: 'Templates & Delivery Log' },
          ]}
        />
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}
      {statusNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
        >
          {statusNotice}
        </div>
      )}

      {!isAuthenticated ? (
        <GlassCard padding="lg" className="text-center space-y-4">
          <Bell className="mx-auto h-8 w-8 text-emerald-400" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">
              Sign in to manage notifications and explicit WhatsApp consent
            </h2>
            <p className="mx-auto max-w-lg text-xs text-[var(--ts-text-muted)]">
              Notification preferences, phone verification, encrypted E.164 numbers, and delivery logs are scoped
              to your authenticated TradeSmart AI account.
            </p>
          </div>
          <div className="flex justify-center gap-3">
            <PrimaryButton size="sm" onClick={() => onOpenAuth?.('login')}>
              Sign In
            </PrimaryButton>
            <SecondaryButton size="sm" onClick={() => onNavigate('market-reports')}>
              View Public Market Reports
            </SecondaryButton>
          </div>
        </GlassCard>
      ) : loading && !preferences ? (
        <LoadingSkeleton variant="card" rows={4} label="Loading notifications workspace" />
      ) : (
        <>
          {/* TAB 1: IN-APP INBOX */}
          {activeTab === 'inbox' && (
            <GlassCard padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">In-App Notifications</h2>
                <span className="text-xs text-[var(--ts-text-muted)] ts-tabular">
                  {unreadCount} unread · {inAppItems.length} total displayed
                </span>
              </div>

              {inAppItems.length === 0 ? (
                <EmptyState
                  icon={<Bell className="h-5 w-5" aria-hidden="true" />}
                  title="Your notification inbox is empty"
                  description="Portfolio threshold alerts and scheduled daily IST market summaries will appear here when triggered."
                />
              ) : (
                <div className="space-y-2.5">
                  {inAppItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-white">{item.title}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--ts-text-muted)]">
                            {item.category.replace(/_/g, ' ')}
                          </span>
                          {!item.readAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-emerald-400">Unread</span>
                            </>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--ts-text-secondary)]">
                          {item.message}
                        </p>
                        <p className="text-[11px] text-[var(--ts-text-subtle)] ts-tabular">
                          {formatIstTimestamp(item.createdAt)} · Status: {item.deliveryStatus}
                        </p>
                      </div>

                      {!item.readAt && (
                        <SecondaryButton
                          size="sm"
                          className="whitespace-nowrap shrink-0"
                          onClick={() => void handleMarkRead(item.id)}
                        >
                          Mark Read
                        </SecondaryButton>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          )}

          {/* TAB 2: PREFERENCES */}
          {activeTab === 'preferences' && preferences && (
            <GlassCard padding="md" className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-white">Channel &amp; Topic Preferences</h2>
                <p className="text-xs text-[var(--ts-text-muted)]">
                  WhatsApp delivery requires a Paid subscription, a verified phone number, and explicit opt-in consent.
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2 text-xs">
                <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5">
                  <div>
                    <span className="block font-semibold text-white">In-App Notifications</span>
                    <span className="text-[var(--ts-text-muted)]">
                      Research alerts and scheduled report notices inside the web app.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.inAppEnabled}
                    disabled={saving}
                    onChange={(e) => void handleTogglePreference('inAppEnabled', e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3.5">
                  <div>
                    <span className="block font-semibold text-white">WhatsApp Notifications Channel</span>
                    <span className="text-[var(--ts-text-muted)]">
                      {preferences.whatsappEligible
                        ? 'Eligible (Paid + Verified + Consented)'
                        : preferences.whatsappBlockedReason ?? 'Consent required'}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={preferences.whatsappEnabled}
                    disabled={saving || (!preferences.whatsappEligible && !preferences.whatsappEnabled)}
                    onChange={(e) => void handleTogglePreference('whatsappEnabled', e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {(
                  [
                    ['dailyMarketReports', 'Daily Market Reports'],
                    ['preMarketReports', 'Pre-Market IST Briefs'],
                    ['postMarketReports', 'Post-Market IST Reports'],
                    ['weeklyReports', 'Weekly Market Summaries'],
                    ['portfolioAlerts', 'Portfolio Threshold Alerts'],
                    ['watchlistAlerts', 'Watchlist Alerts'],
                    ['riskNotifications', 'Risk & Drawdown Notices'],
                    ['systemNotifications', 'System & Security Notices'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3"
                  >
                    <span className="font-medium text-slate-200">{label}</span>
                    <input
                      type="checkbox"
                      checked={preferences[key]}
                      disabled={saving}
                      onChange={(e) => void handleTogglePreference(key, e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                  </label>
                ))}
              </div>

              <form onSubmit={handleSaveQuietHours} className="flex flex-wrap items-end gap-3 text-xs">
                <div className="w-60">
                  <TextInput
                    label="Quiet Hours (IST HH:MM-HH:MM)"
                    placeholder="22:00-07:00"
                    value={quietHoursDraft}
                    onChange={(e) => setQuietHoursDraft(e.target.value)}
                  />
                </div>
                <SecondaryButton size="sm" type="submit" loading={saving}>
                  Save Quiet Hours
                </SecondaryButton>
              </form>
            </GlassCard>
          )}

          {/* TAB 3: WHATSAPP CONSENT & SETUP */}
          {activeTab === 'whatsapp' && waStatus && (
            <div className="space-y-6">
              {/* Honest Provider Configuration Card */}
              <GlassCard
                variant={waStatus.providerConfigured ? 'emerald' : 'default'}
                padding="md"
                className="space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>{waStatus.providerName}</span>
                  </div>
                  <span
                    className={
                      waStatus.providerConfigured
                        ? 'font-medium text-emerald-400'
                        : 'font-medium text-amber-300'
                    }
                  >
                    {waStatus.statusCode}
                  </span>
                </div>
                <p className="text-[var(--ts-text-secondary)]">{waStatus.statusMessage}</p>
                <p className="text-[var(--ts-text-muted)]">{waStatus.boundaryNotice}</p>
              </GlassCard>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Step 1 & 2: Phone Verification */}
                <GlassCard padding="md" className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      1. Encrypted Phone Registration &amp; Verification
                    </h3>
                    {waStatus.consent.phoneVerified ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Verified ({waStatus.consent.phoneMasked})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--ts-text-muted)]">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        AES-256-GCM Encrypted
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleRequestPhoneChallenge} className="space-y-3 text-xs">
                    <TextInput
                      label="Mobile Number (E.164 or 10-digit Indian Mobile)"
                      placeholder="+919876543210"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                    />
                    <SecondaryButton size="sm" type="submit" loading={saving}>
                      Register &amp; Request Verification Code
                    </SecondaryButton>
                  </form>

                  {waStatus.consent.verificationPending && (
                    <form
                      onSubmit={handleVerifyCode}
                      className="space-y-3 border-t border-[var(--ts-border-subtle)] pt-3 text-xs"
                    >
                      <p className="text-[var(--ts-text-muted)] ts-tabular">
                        Pending verification for {waStatus.consent.phoneMasked} ·{' '}
                        {waStatus.consent.verificationAttemptsRemaining} attempt(s) remaining.
                      </p>
                      <TextInput
                        label="6-Digit Verification Code"
                        placeholder="123456"
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                      />
                      <PrimaryButton size="sm" type="submit" loading={saving}>
                        Verify Phone Ownership
                      </PrimaryButton>
                    </form>
                  )}
                </GlassCard>

                {/* Step 3 & 4: Explicit Consent & Instant Revocation */}
                <GlassCard padding="md" className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      2. Explicit WhatsApp Opt-In Consent
                    </h3>
                    <span className="text-xs text-[var(--ts-text-muted)]">
                      Status: {waStatus.consent.consentStatus}
                    </span>
                  </div>

                  <form onSubmit={handleSubmitConsent} className="space-y-3 text-xs">
                    <div className="space-y-2">
                      {CONSENT_CATEGORY_OPTIONS.map((cat) => {
                        const checked = selectedCategories.includes(cat.id);
                        return (
                          <label
                            key={cat.id}
                            className="flex items-start gap-2.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-2.5"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedCategories((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, cat.id]))
                                    : prev.filter((item) => item !== cat.id),
                                );
                              }}
                              className="mt-0.5 h-4 w-4 accent-emerald-500"
                            />
                            <div>
                              <span className="block font-medium text-white">{cat.label}</span>
                              <span className="text-[var(--ts-text-muted)]">{cat.description}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    <label className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <input
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(e) => setConsentAccepted(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-emerald-500"
                      />
                      <span className="leading-relaxed text-slate-200">
                        I explicitly opt in to receive informational market reports and manual portfolio alert
                        notices on WhatsApp from TradeSmart AI. I understand no trades are executed and I can reply
                        STOP anytime to opt out.
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      <PrimaryButton
                        size="sm"
                        type="submit"
                        loading={saving}
                        disabled={!waStatus.consent.phoneVerified}
                        leftIcon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Save Explicit Consent
                      </PrimaryButton>

                      <SecondaryButton
                        size="sm"
                        type="button"
                        loading={saving}
                        disabled={!waStatus.providerConfigured || !waStatus.consent.consentGiven}
                        onClick={() => void handleTestWhatsApp()}
                      >
                        Send Test Template
                      </SecondaryButton>

                      {waStatus.consent.configured && (
                        <>
                          <SecondaryButton
                            size="sm"
                            type="button"
                            loading={saving}
                            onClick={() => void handleRevokeConsent(false)}
                          >
                            Revoke Consent
                          </SecondaryButton>
                          <SecondaryButton
                            size="sm"
                            type="button"
                            loading={saving}
                            leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                            onClick={() => void handleRevokeConsent(true)}
                          >
                            Delete Phone
                          </SecondaryButton>
                        </>
                      )}
                    </div>
                  </form>
                </GlassCard>
              </div>

              {/* Consent Audit Trail */}
              {waStatus.consent.auditHistory.length > 0 && (
                <GlassCard padding="md" className="space-y-3 text-xs">
                  <h3 className="font-semibold text-white">Consent Audit History</h3>
                  <ul className="space-y-1.5 text-[var(--ts-text-muted)] ts-tabular">
                    {waStatus.consent.auditHistory.map((entry, idx) => (
                      <li key={idx}>
                        <strong className="text-slate-200">{entry.action}</strong> ·{' '}
                        {formatIstTimestamp(entry.timestamp)} · {entry.source} · {entry.note}
                      </li>
                    ))}
                  </ul>
                </GlassCard>
              )}
            </div>
          )}

          {/* TAB 4: TEMPLATES & DELIVERY LOG */}
          {activeTab === 'templates' && (
            <div className="space-y-6">
              <GlassCard padding="md" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      WhatsApp Template Registry
                    </h2>
                    <p className="text-xs text-[var(--ts-text-muted)]">
                      Only Meta <strong className="text-white">APPROVED</strong> templates can be dispatched. Locally
                      configured templates (<strong className="text-white">CONFIGURED</strong>) are blocked from live sending.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                        <th scope="col" className="px-4 py-2.5">Template ID</th>
                        <th scope="col" className="px-4 py-2.5">Meta Status</th>
                        <th scope="col" className="px-4 py-2.5">Preview</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ts-border-subtle)]">
                      {templates.map((t) => (
                        <tr key={t.id}>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-white">{t.templateId}</div>
                            <div className="text-[11px] text-[var(--ts-text-muted)]">
                              {t.templateName} · {t.language} · v{t.templateVersion}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={
                                t.approvedForDispatch
                                  ? 'font-medium text-emerald-400'
                                  : 'font-medium text-amber-300'
                              }
                            >
                              {t.approvalStatus}
                            </span>
                            <div className="text-[11px] text-[var(--ts-text-subtle)]">
                              {t.approvedForDispatch ? 'Dispatch eligible' : 'Blocked until APPROVED'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[var(--ts-text-secondary)]">{t.bodyPreview}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassCard>

              <GlassCard padding="md" className="space-y-3">
                <h3 className="text-base font-semibold text-white">
                  Notification Delivery &amp; Retry Audit Log
                </h3>
                {deliveries.length === 0 ? (
                  <EmptyState
                    icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
                    title="No delivery records yet"
                    description="In-app alerts and WhatsApp template attempts appear here with masked destination and attempt tracking."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                    <table className="w-full min-w-[660px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]">
                          <th scope="col" className="px-4 py-2.5">Channel / Category</th>
                          <th scope="col" className="px-4 py-2.5">Destination</th>
                          <th scope="col" className="px-4 py-2.5">Status</th>
                          <th scope="col" className="px-4 py-2.5 text-right">Attempts</th>
                          <th scope="col" className="px-4 py-2.5 text-right">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ts-border-subtle)] ts-tabular">
                        {deliveries.map((d) => (
                          <tr key={d.id}>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-white">{d.title}</div>
                              <div className="text-[11px] text-[var(--ts-text-muted)]">
                                {d.channel} · {d.category}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-slate-200">{d.destinationMasked ?? '—'}</td>
                            <td className="px-4 py-2.5">
                              <span className="font-medium text-slate-200">{d.deliveryStatus}</span>
                              {d.lastErrorCategory && (
                                <div className="text-[11px] text-rose-300">{d.lastErrorCategory}</div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[var(--ts-text-muted)]">
                              {d.attemptCount} / {d.maxAttempts}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[var(--ts-text-muted)]">
                              {formatIstTimestamp(d.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </GlassCard>
            </div>
          )}
        </>
      )}
    </ResponsiveContainer>
  );
}

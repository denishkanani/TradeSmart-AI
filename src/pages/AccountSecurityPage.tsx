import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  Link2,
  Unlink,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  LogOut,
  Mail,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  deleteMyAccountApi,
  exportPersonalDataApi,
  fetchPrivacyConsentsApi,
  fetchUserSessions,
  revokeUserSession,
  updatePrivacyConsentsApi,
  updateUserProfile,
  deleteAngelOneCredentials,
  fetchAngelOneConnectionStatus,
  loginAngelOne,
  fetchAngelOneSession,
  fetchAngelOneMarketStatus,
  logoutAngelOne,
  type AngelOneSafeSessionDto,
  type AngelOneMarketStatusDto,
  saveAngelOneCredentials,
  AngelOneConnectionStatusDto,
} from '../services/apiClient';
import type { PrivacyConsentCatalogItemDto, SessionSummaryDto } from '../types/foundation';
import {
  EmptyState,
  ErrorState,
  GlassCard,
  LoadingSkeleton,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  TextInput,
  
  TierBadge,
  
} from '../components/ui';

export interface AccountSecurityPageProps {
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
}

export function AccountSecurityPage({ onNavigate }: AccountSecurityPageProps) {
  const {
    user,
    isAuthenticated,
    isDatabaseConnected,
    isEmailConfigured,
    healthStatus,
    syncUserProfile,
    executeWithAuth,
    logout,
    logoutAll,
  } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [sessions, setSessions] = useState<SessionSummaryDto[]>([]);
  const [consents, setConsents] = useState<PrivacyConsentCatalogItemDto[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
    const [angelOneStatus, setAngelOneStatus] =
    useState<AngelOneConnectionStatusDto | null>(null);
  const [angelOneAvailable, setAngelOneAvailable] = useState(false);
  const [angelOneLoading, setAngelOneLoading] = useState(false);
  const [angelOneSaving, setAngelOneSaving] = useState(false);
  const [angelOneDeleting, setAngelOneDeleting] = useState(false);
  const [angelOneApiKey, setAngelOneApiKey] = useState('');
  const [angelOneClientCode, setAngelOneClientCode] = useState('');
  const [angelOneConsent, setAngelOneConsent] = useState(false);

  // Broker authentication secrets remain in component memory only.
  const [angelOnePin, setAngelOnePin] = useState('');
  const [angelOneTotp, setAngelOneTotp] = useState('');
  const [angelOneSession, setAngelOneSession] =
    useState<AngelOneSafeSessionDto | null>(null);
  const [angelOneMarketStatus, setAngelOneMarketStatus] =
    useState<AngelOneMarketStatusDto | null>(null);
  const [angelOneLoggingIn, setAngelOneLoggingIn] = useState(false);
  const [angelOneLoggingOut, setAngelOneLoggingOut] = useState(false);

  useEffect(() => {
    if (user?.fullName) setFullName(user.fullName);
  }, [user?.fullName]);

    const loadAngelOneStatus = useCallback(async () => {
    if (!isAuthenticated) return;

    setAngelOneLoading(true);

    try {
      const result = await executeWithAuth((token) =>
        fetchAngelOneConnectionStatus(token),
      );

      setAngelOneStatus(result.connection);
      setAngelOneAvailable(result.connectionAvailable);
    } catch (error) {
      setAngelOneStatus(null);
      setAngelOneAvailable(false);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to load Angel One credential status. Please try again.',
      );
    } finally {
      setAngelOneLoading(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  const loadAngelOneBrokerSession = useCallback(async () => {
    if (!isAuthenticated) return;

    try {
      const [sessionResult, marketResult] = await Promise.all([
        executeWithAuth((token) => fetchAngelOneSession(token)),
        executeWithAuth((token) => fetchAngelOneMarketStatus(token)),
      ]);

      setAngelOneSession(sessionResult.session);
      setAngelOneMarketStatus(marketResult);
    } catch (error) {
      setAngelOneSession(null);
      setAngelOneMarketStatus(null);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to load Angel One broker session.',
      );
    }
  }, [executeWithAuth, isAuthenticated]);
  const loadAccountSecurityData = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingSessions(true);
    try {
      const [sessRes, consentRes] = await Promise.all([
        executeWithAuth((token) => fetchUserSessions(token)),
        executeWithAuth((token) => fetchPrivacyConsentsApi(token)).catch(() => ({ consents: [] })),
      ]);
      setSessions(sessRes.sessions);
      setConsents(consentRes.consents);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load active sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  useEffect(() => {
    void loadAccountSecurityData();
  }, [loadAccountSecurityData]);

    useEffect(() => {
    void loadAngelOneStatus();
    void loadAngelOneBrokerSession();
  }, [loadAngelOneStatus, loadAngelOneBrokerSession]);

    const handleSaveAngelOne = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!angelOneAvailable) {
      setErrorMessage('Personal Angel One credential storage is unavailable. Check server-side encryption configuration.');
      return;
    }

    if (!angelOneConsent) {
      setErrorMessage('Please accept the Angel One credential consent.');
      return;
    }

    setErrorMessage(null);
    setStatusNotice(null);
    setAngelOneSaving(true);

    try {
      const result = await executeWithAuth((token) =>
        saveAngelOneCredentials(token, {
          apiKey: angelOneApiKey.trim(),
          clientCode: angelOneClientCode.trim(),
          consentAccepted: true,
        }),
      );

      setAngelOneStatus(result.connection);
      setAngelOneApiKey('');
      setAngelOneClientCode('');
      setAngelOneConsent(false);

      setStatusNotice(
        'Angel One credentials saved securely. Broker connection has not been established.',
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to save Angel One credentials.',
      );
    } finally {
      setAngelOneSaving(false);
    }
  };

  const handleAngelOneLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!angelOnePin.trim() || !/^\d{6}$/.test(angelOneTotp.trim())) {
      setErrorMessage('Enter your Angel One PIN and current 6-digit TOTP.');
      return;
    }

    setErrorMessage(null);
    setStatusNotice(null);
    setAngelOneLoggingIn(true);

    try {
      const result = await executeWithAuth((token) =>
        loginAngelOne(token, {
          pin: angelOnePin,
          totp: angelOneTotp.trim(),
        }),
      );

      setAngelOneSession(result.session);
      setAngelOnePin('');
      setAngelOneTotp('');
      setStatusNotice(
        'Angel One broker session connected. Session tokens remain on the server.',
      );

      await loadAngelOneBrokerSession().catch(() => undefined);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Angel One login failed.',
      );
      setAngelOnePin('');
      setAngelOneTotp('');
    } finally {
      setAngelOneLoggingIn(false);
    }
  };

  const handleAngelOneLogout = async () => {
    setErrorMessage(null);
    setStatusNotice(null);
    setAngelOneLoggingOut(true);

    try {
      await executeWithAuth((token) => logoutAngelOne(token));
      setAngelOneSession(null);
      setAngelOneMarketStatus(null);
      setAngelOnePin('');
      setAngelOneTotp('');
      setStatusNotice('Angel One broker session disconnected.');
      await loadAngelOneBrokerSession();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Angel One logout failed.',
      );
    } finally {
      setAngelOneLoggingOut(false);
    }
  };
  const handleDeleteAngelOne = async () => {
    if (!window.confirm('Delete your saved Angel One credentials?')) return;

    setErrorMessage(null);
    setStatusNotice(null);
    setAngelOneDeleting(true);

    try {
      await executeWithAuth((token) => deleteAngelOneCredentials(token));

      setAngelOneStatus({
        configured: false,
        status: 'DISCONNECTED',
        consentVersion: null,
        consentGrantedAt: null,
        connectedAt: null,
        lastConnectedAt: null,
        lastErrorCode: null,
        createdAt: null,
        updatedAt: null,
      });

      setAngelOneApiKey('');
      setAngelOneClientCode('');
      setAngelOneConsent(false);
      setAngelOneAvailable(false);
      setAngelOneSession(null);
      setAngelOneMarketStatus(null);
      setAngelOnePin('');
      setAngelOneTotp('');
      setStatusNotice('Saved Angel One credentials deleted.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to delete Angel One credentials.',
      );
    } finally {
      setAngelOneDeleting(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusNotice(null);
    setSavingProfile(true);
    try {
      const res = await executeWithAuth((token) => updateUserProfile(token, fullName.trim()));
      syncUserProfile(res.user);
      setStatusNotice('Profile name updated in PostgreSQL.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      await executeWithAuth((token) => revokeUserSession(token, sessionId));
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setStatusNotice('Selected refresh session was revoked.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to revoke session.');
    }
  };

  const handleLogoutAll = async () => {
    setErrorMessage(null);
    try {
      const count = await logoutAll();
      setStatusNotice(`Revoked ${count} active session(s).`);
      onNavigate('login');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to revoke all sessions.');
    }
  };

  const handleToggleConsent = async (item: PrivacyConsentCatalogItemDto) => {
    setErrorMessage(null);
    setStatusNotice(null);
    try {
      const res = await executeWithAuth((token) =>
        updatePrivacyConsentsApi(token, [
          { consentType: item.consentType, granted: !item.granted },
        ]),
      );
      setConsents(res.consents);
      setStatusNotice(`${item.title} preference updated.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update privacy consent.');
    }
  };

  const handleExportPersonalData = async () => {
    setErrorMessage(null);
    setStatusNotice(null);
    setExportingData(true);
    try {
      const res = await executeWithAuth((token) => exportPersonalDataApi(token));
      const blob = new Blob([JSON.stringify(res.exportBundle, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tradesmart-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatusNotice('DPDP personal data export generated and downloaded.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to export personal data.');
    } finally {
      setExportingData(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusNotice(null);
    if (deleteConfirmText.trim() !== 'DELETE MY ACCOUNT') {
      setErrorMessage('Type DELETE MY ACCOUNT exactly to confirm account erasure.');
      return;
    }
    setDeletingAccount(true);
    try {
      await executeWithAuth((token) => deleteMyAccountApi(token, deleteReason.trim()));
      await logout().catch(() => undefined);
      onNavigate('register');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Account deletion failed.');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard
        padding="md"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p className="text-xs font-semibold text-emerald-400">Account, Security &amp; DPDP Rights</p>
          <h1 className="text-xl font-bold text-white">Profile, Sessions &amp; Privacy Controls</h1>
          <p className="text-xs text-[var(--ts-text-secondary)]">
            Server-verified identity, RBAC tier status, active sessions, DPDP consents, export, and erasure.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
              isDatabaseConnected
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            }`}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            <span>PostgreSQL: {healthStatus?.database.status ?? 'Checking...'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2.5 py-1 text-[var(--ts-text-muted)]">
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Email SMTP: {isEmailConfigured ? 'Configured' : 'Unconfigured'}</span>
          </span>
        </div>
      </GlassCard>

      {errorMessage && <ErrorState message={errorMessage} />}
      {statusNotice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}

      {!isAuthenticated || !user ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={<UserCheck className="h-6 w-6" aria-hidden="true" />}
            title="Sign in required for Account & Security settings"
            description={
              isDatabaseConnected
                ? 'Sign in or create an account to manage your profile, active sessions, DPDP privacy consents, and personal data export.'
                : 'PostgreSQL persistence is currently not configured (DATABASE_URL missing). Configure PostgreSQL and run migrations to enable account registration and sessions.'
            }
            action={
              <div className="flex flex-wrap gap-2">
                <PrimaryButton size="sm" onClick={() => onNavigate('login')}>
                  Sign In
                </PrimaryButton>
                <SecondaryButton size="sm" onClick={() => onNavigate('register')}>
                  Create Account
                </SecondaryButton>
              </div>
            }
          />
        </GlassCard>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Profile & Entitlements */}
            <GlassCard padding="md" className="space-y-4 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Account Profile</h2>
                <TierBadge tier={user.tier} />
              </div>

              <div className="space-y-2 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--ts-text-muted)]">Email</span>
                  <span className="font-medium text-white">{user.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ts-text-muted)]">Role (Server RBAC)</span>
                  <span className="font-medium text-emerald-300">{user.role}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ts-text-muted)]">Email Verified</span>
                  <span className="text-slate-200">{user.emailVerifiedAt ? 'Verified' : 'Unverified'}</span>
                </div>
              </div>

              <form onSubmit={handleProfileSave} className="space-y-3">
                <TextInput
                  label="Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
                <PrimaryButton type="submit" size="sm" loading={savingProfile}>
                  Save Profile Name
                </PrimaryButton>
              </form>
            </GlassCard>

            {/* Active Refresh Sessions */}
            <GlassCard padding="md" className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-white">Active Refresh Sessions</h2>
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    Rotating HttpOnly cookie sessions with family-wide reuse detection.
                  </p>
                </div>
                <SecondaryButton
                  size="sm"
                  leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={handleLogoutAll}
                >
                  Log Out All Devices
                </SecondaryButton>
              </div>

              {loadingSessions ? (
                <LoadingSkeleton variant="line" rows={3} />
              ) : sessions.length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
                  title="No active refresh sessions found"
                  description="Sign in again to issue a rotating refresh cookie session."
                />
              ) : (
                <ul className="divide-y divide-[var(--ts-border-subtle)] rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]">
                  {sessions.map((session) => (
                    <li
                      key={session.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 font-medium text-white">
                          <Smartphone className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                          <span className="truncate">{session.deviceLabel || 'Browser session'}</span>
                          {session.isCurrent && (
                            <span className="text-[11px] font-semibold text-emerald-400">· Current</span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--ts-text-subtle)] ts-tabular">
                          Started {new Date(session.createdAt).toLocaleString()} · Expires{' '}
                          {new Date(session.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Revoke session ${session.id}`}
                        onClick={() => handleRevokeSession(session.id)}
                        className="rounded p-1.5 text-[var(--ts-text-muted)] hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </GlassCard>
          </div>

                    {/* Angel One Private Credential Management */}
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2">
                  <KeyRound className="h-5 w-5 text-amber-300" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Angel One Account
                  </h2>
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    Secure, user-owned credential management
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => { void loadAngelOneStatus(); void loadAngelOneBrokerSession(); }}
                disabled={angelOneLoading}
                className="rounded-lg border border-[var(--ts-border-subtle)] px-3 py-2 text-xs text-white hover:bg-white/5 disabled:opacity-50"
              >
                {angelOneLoading ? 'Refreshing...' : 'Refresh Status'}
              </button>
            </div>

            <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--ts-text-muted)]">
                  Credential status
                </span>

                <span
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                    angelOneStatus?.configured
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]'
                  }`}
                >
                  {angelOneLoading
                    ? 'Checking...'
                    : angelOneStatus?.configured
                      ? 'SAVED'
                      : 'NOT CONFIGURED'}
                </span>
              </div>

              <p className="mt-2 text-xs text-[var(--ts-text-secondary)]">
                {angelOneStatus?.configured
                  ? 'Encrypted credentials are stored for your account. This does not mean a broker session is connected.'
                  : 'No Angel One credentials are currently stored.'}
              </p>
            </div>

            {!angelOneAvailable && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Personal credential storage is currently unavailable.
                  Server-side encryption configuration is required before
                  credentials can be saved. Broker sessions and commercial
                  market-data access have separate approval requirements.
                </p>
              </div>
            )}

            {angelOneAvailable && (
              <form onSubmit={handleSaveAngelOne} className="space-y-3">
                <TextInput
                  label="Angel One API Key"
                  value={angelOneApiKey}
                  onChange={(e) => setAngelOneApiKey(e.target.value)}
                  placeholder="Enter your API key"
                  required
                  autoComplete="off"
                />

                <TextInput
                  label="Angel One Client Code"
                  value={angelOneClientCode}
                  onChange={(e) => setAngelOneClientCode(e.target.value)}
                  placeholder="Enter your client code"
                  required
                  autoComplete="off"
                />

                <label className="flex items-start gap-2 text-xs text-[var(--ts-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={angelOneConsent}
                    onChange={(e) => setAngelOneConsent(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I authorize TradeSmart AI to securely store my encrypted
                    Angel One API key and client code for my account. I
                    understand this does not authorize order execution or
                    establish a broker session.
                  </span>
                </label>

                <PrimaryButton
                  type="submit"
                  size="sm"
                  loading={angelOneSaving}
                  disabled={
                    !angelOneConsent ||
                    !angelOneApiKey.trim() ||
                    !angelOneClientCode.trim()
                  }
                  leftIcon={<Link2 className="h-4 w-4" />}
                >
                  Save Encrypted Credentials
                </PrimaryButton>
              </form>
            )}

            {angelOneStatus?.configured && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ts-border-subtle)] pt-3">
                <p className="text-xs text-[var(--ts-text-muted)]">
                  Your API key and client code are never returned to this page.
                </p>

                <SecondaryButton
                  size="sm"
                  loading={angelOneDeleting}
                  onClick={() => void handleDeleteAngelOne()}
                  leftIcon={<Unlink className="h-3.5 w-3.5" />}
                >
                  Delete Credentials
                </SecondaryButton>
              </div>
            )}

            {/* Angel One Broker Session */}
            <div className="space-y-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Broker Session &amp; Market Data
                  </h3>
                  <p className="mt-1 text-xs text-[var(--ts-text-muted)]">
                    Authenticate your own Angel One account for private market data.
                  </p>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  angelOneSession?.connected
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-[var(--ts-border-subtle)] text-[var(--ts-text-muted)]'
                }`}>
                  {angelOneSession?.connected ? 'BROKER CONNECTED' : 'NOT CONNECTED'}
                </span>
              </div>

              {angelOneSession?.connected ? (
                <div className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                      <p className="text-[11px] text-[var(--ts-text-muted)]">Client Code</p>
                      <p className="mt-1 text-sm font-medium text-white">
                        {angelOneSession.clientCode}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3">
                      <p className="text-[11px] text-[var(--ts-text-muted)]">Session Expires</p>
                      <p className="mt-1 text-sm font-medium text-white">
                        {new Date(angelOneSession.expiresAt).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-[var(--ts-text-secondary)]">
                    Feed status: <strong className="text-white">
                      {angelOneMarketStatus?.feed ?? 'Checking...'}
                    </strong>
                    <span className="mx-2">·</span>
                    Market data: <strong className="text-white">
                      {angelOneMarketStatus?.marketDataAvailable ? 'Session available' : 'Unavailable'}
                    </strong>
                  </div>

                  <SecondaryButton
                    size="sm"
                    loading={angelOneLoggingOut}
                    onClick={() => void handleAngelOneLogout()}
                    leftIcon={<Unlink className="h-3.5 w-3.5" />}
                  >
                    Disconnect Broker Session
                  </SecondaryButton>
                </div>
              ) : (
                angelOneStatus?.configured ? (
                <form onSubmit={handleAngelOneLogin} className="space-y-3">
                  {angelOneStatus.status === 'REAUTH_REQUIRED' && (
                    <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                      Your Angel One authorization needs to be renewed. Enter your current PIN and 6-digit TOTP to reconnect.
                    </p>
                  )}

                  {angelOneStatus.status === 'ERROR' && (
                    <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                      The previous Angel One connection attempt failed. Check your broker credentials and try again.
                      {angelOneStatus.lastErrorCode ? ` Error code: ${angelOneStatus.lastErrorCode}` : ''}
                    </p>
                  )}
                  <TextInput
                    label="Angel One PIN"
                    type="password"
                    value={angelOnePin}
                    onChange={(e) => setAngelOnePin(e.target.value)}
                    placeholder="Enter broker PIN"
                    autoComplete="off"
                    required
                  />

                  <TextInput
                    label="Current 6-digit TOTP"
                    type="password"
                    value={angelOneTotp}
                    onChange={(e) => setAngelOneTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    autoComplete="off"
                    required
                  />

                  <PrimaryButton
                    type="submit"
                    size="sm"
                    loading={angelOneLoggingIn}
                    disabled={
                      !angelOnePin.trim() ||
                      !/^\d{6}$/.test(angelOneTotp.trim())
                    }
                    leftIcon={<KeyRound className="h-4 w-4" />}
                  >
                    Connect Angel One Account
                  </PrimaryButton>

                  <p className="text-[11px] leading-relaxed text-[var(--ts-text-muted)]">
                    PIN and TOTP are sent only to the backend for authentication and are cleared
                    from this form after the attempt. They are not saved in browser storage.
                  </p>
                </form>
              ) : (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Save your encrypted API key and client code above before connecting your broker session.
                </p>
              )
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--ts-text-muted)]">
              TradeSmart AI is a non-custodial market intelligence platform.
              Angel One authentication creates a broker session for market-data access. This feature does not execute trades or access your funds. Never share your PIN, password,
              TOTP, JWT, or feed token.
            </p>
          </GlassCard>

          {/* DPDP Privacy Consents, Export & Erasure */}
          <div className="grid gap-6 lg:grid-cols-12">
            <GlassCard padding="md" className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    DPDP Privacy Consents &amp; Data Export
                  </h2>
                  <p className="text-xs text-[var(--ts-text-muted)]">
                    Manage granular processing consents and export your stored records under the DPDP
                    Act, 2023.
                  </p>
                </div>
                <SecondaryButton
                  size="sm"
                  loading={exportingData}
                  onClick={() => void handleExportPersonalData()}
                  leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Export Personal Data (JSON)
                </SecondaryButton>
              </div>

              <div className="space-y-2">
                {consents.map((item) => (
                  <div
                    key={item.consentType}
                    className="flex items-start justify-between gap-3 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-semibold text-white">
                        {item.title}{' '}
                        <span className="text-[11px] font-normal text-[var(--ts-text-muted)]">
                          (v{item.policyVersion})
                        </span>
                      </p>
                      <p className="text-[var(--ts-text-secondary)]">{item.description}</p>
                    </div>
                    <SecondaryButton
                      size="sm"
                      active={item.granted}
                      onClick={() => void handleToggleConsent(item)}
                    >
                      {item.granted ? 'Granted' : 'Withdrawn'}
                    </SecondaryButton>
                  </div>
                ))}
              </div>
            </GlassCard>

            <GlassCard padding="md" className="space-y-4 lg:col-span-5 border-rose-500/30">
              <div className="flex items-start gap-2.5 text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-white">Delete Account &amp; Erase Data</h2>
                  <p className="mt-1 text-xs text-[var(--ts-text-secondary)]">
                    Permanently revokes all sessions and erases your profile, watchlists, manual
                    portfolios, alert rules, and consents. Non-PII audit metadata may be retained for
                    statutory tax/payment compliance.
                  </p>
                </div>
              </div>

              <form onSubmit={handleDeleteAccount} className="space-y-3">
                <TextInput
                  label="Reason (optional)"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="Optional feedback"
                />
                <TextInput
                  label='Type "DELETE MY ACCOUNT" to confirm'
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE MY ACCOUNT"
                  required
                />
                <PrimaryButton
                  type="submit"
                  size="sm"
                  loading={deletingAccount}
                  disabled={deleteConfirmText.trim() !== 'DELETE MY ACCOUNT'}
                >
                  Permanently Delete Account
                </PrimaryButton>
              </form>
            </GlassCard>
          </div>
        </div>
      )}
    </ResponsiveContainer>
  );
}








import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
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
  fetchUserSessions,
  revokeUserSession,
  updateUserProfile,
} from '../services/apiClient';
import type { SessionSummaryDto } from '../types/foundation';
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
    logoutAll,
  } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [sessions, setSessions] = useState<SessionSummaryDto[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user?.fullName) setFullName(user.fullName);
  }, [user?.fullName]);

  const loadSessions = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingSessions(true);
    try {
      const res = await executeWithAuth((token) => fetchUserSessions(token));
      setSessions(res.sessions);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load active sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, [executeWithAuth, isAuthenticated]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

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

  return (
    <ResponsiveContainer className="space-y-6">
      <GlassCard padding="md" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold text-emerald-400">Account &amp; Security Controls</p>
          <h1 className="text-xl font-bold text-white">Profile, Sessions &amp; Persistence Status</h1>
          <p className="text-xs text-[var(--ts-text-secondary)]">
            Server-verified identity, RBAC tier status, and active refresh session management.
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
                ? 'Sign in or create an account to manage your profile, active sessions, and saved watchlists or portfolios.'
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
      )}
    </ResponsiveContainer>
  );
}

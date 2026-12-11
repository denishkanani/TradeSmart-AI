import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { NavRouteId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import {
  ApiHttpError,
  requestPasswordReset,
  resetPasswordWithToken,
} from '../services/apiClient';
import {
  ErrorState,
  GlassCard,
  PrimaryButton,
  ResponsiveContainer,
  SecondaryButton,
  TextInput,
} from '../components/ui';

export type AuthViewMode = 'login' | 'register' | 'forgot-password' | 'reset-password';

export interface AuthPagesProps {
  mode: AuthViewMode;
  onNavigateAuth: (mode: AuthViewMode) => void;
  onNavigateApp: (route: NavRouteId | 'landing') => void;
}

function getPasswordChecklist(password: string) {
  return [
    { label: 'At least 10 characters', met: password.length >= 10 },
    { label: 'Uppercase & lowercase letters', met: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: 'At least one digit (0-9)', met: /[0-9]/.test(password) },
    { label: 'At least one special character', met: /[^A-Za-z0-9]/.test(password) },
  ];
}

function readTokenFromHash(): string {
  if (typeof window === 'undefined') return '';
  const hash = window.location.hash;
  const queryIdx = hash.indexOf('?');
  if (queryIdx === -1) return '';
  const params = new URLSearchParams(hash.slice(queryIdx + 1));
  return params.get('token') ?? '';
}

export function AuthPages({ mode, onNavigateAuth, onNavigateApp }: AuthPagesProps) {
  const { login, register, isDatabaseConnected, isEmailConfigured, healthStatus } = useAuth();

  // Shared form fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [resetToken, setResetToken] = useState(() => readTokenFromHash());

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const checklist = useMemo(() => getPasswordChecklist(password), [password]);
  const dbReady = healthStatus ? isDatabaseConnected : true;

  const resetMessages = () => {
    setErrorMessage(null);
    setSuccessNotice(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim() || !password) {
      setErrorMessage('Enter both your email address and password.');
      return;
    }
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      onNavigateApp('overview');
    } catch (err) {
      if (err instanceof ApiHttpError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (fullName.trim().length < 2) {
      setErrorMessage('Enter your full name (at least 2 characters).');
      return;
    }
    if (!acceptedTerms) {
      setErrorMessage('You must acknowledge the non-custodial platform terms and risk disclosures.');
      return;
    }
    if (checklist.some((c) => !c.met)) {
      setErrorMessage('Choose a stronger password that satisfies all security rules below.');
      return;
    }
    setSubmitting(true);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        acceptedTerms,
      });
      onNavigateApp('overview');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim()) {
      setErrorMessage('Enter the email address associated with your TradeSmart AI account.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await requestPasswordReset(email.trim());
      setSuccessNotice(res.message);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Password reset request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!resetToken.trim()) {
      setErrorMessage('Enter the single-use reset token from your email.');
      return;
    }
    if (checklist.some((c) => !c.met)) {
      setErrorMessage('Choose a stronger new password satisfying every policy requirement.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await resetPasswordWithToken(resetToken.trim(), password);
      setSuccessNotice(res.message);
      setPassword('');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--ts-bg-canvas)] text-[var(--ts-text-primary)]">
      <header className="border-b border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)]/80">
        <ResponsiveContainer className="flex h-16 items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigateApp('landing')}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--ts-border-emerald)] bg-[var(--ts-color-primary-muted)] text-emerald-400">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-base font-bold text-white">TradeSmart AI</span>
          </button>

          <div className="flex items-center gap-3">
            <SecondaryButton
              size="sm"
              leftIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => onNavigateApp('overview')}
            >
              Dashboard Preview
            </SecondaryButton>
          </div>
        </ResponsiveContainer>
      </header>

      <main className="flex flex-1 items-center py-10">
        <ResponsiveContainer className="grid max-w-5xl gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left Security & Non-Custodial Context */}
          <div className="space-y-5 lg:col-span-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-emerald-400">Account &amp; Workspace Security</p>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {mode === 'login' && 'Sign in to TradeSmart AI'}
                {mode === 'register' && 'Create your intelligence account'}
                {mode === 'forgot-password' && 'Reset account password'}
                {mode === 'reset-password' && 'Set a new password'}
              </h1>
              <p className="text-sm leading-relaxed text-[var(--ts-text-secondary)]">
                Access your saved NSE/BSE watchlists, manual portfolio trackers, and server-verified subscription tier.
              </p>
            </div>

            <GlassCard variant="emerald" padding="md" className="space-y-3 text-xs leading-relaxed">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Non-Custodial Security Guarantees</span>
              </div>
              <ul className="space-y-2 text-[var(--ts-text-secondary)]">
                <li>• Passwords use memory-hard scrypt hashing; tokens are never stored in browser storage.</li>
                <li>• TradeSmart AI never accepts investment deposits, holds brokerage funds, or places orders.</li>
                <li>• Risk and regulatory disclosures remain public and unrestricted regardless of login state.</li>
              </ul>
            </GlassCard>

            {!dbReady && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>PostgreSQL Database Not Connected</span>
                </div>
                <p className="mt-1.5">
                  {healthStatus?.database.message ??
                    'DATABASE_URL is not configured in this environment. Account registration and sign-in require an active PostgreSQL instance with Phase 4 migrations applied.'}
                </p>
              </div>
            )}
          </div>

          {/* Right Form Card */}
          <GlassCard padding="lg" className="space-y-5 lg:col-span-7">
            {/* Mode Switcher Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-[var(--ts-border-subtle)] pb-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  onNavigateAuth('login');
                }}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  mode === 'login'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  onNavigateAuth('register');
                }}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  onNavigateAuth('forgot-password');
                }}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  mode === 'forgot-password' || mode === 'reset-password'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'text-[var(--ts-text-muted)] hover:text-white'
                }`}
              >
                Reset Password
              </button>
            </div>

            {errorMessage && <ErrorState title="Request could not be completed" message={errorMessage} />}

            {successNotice && (
              <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>{successNotice}</span>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <TextInput
                  label="Email Address"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="investor@example.com"
                  leftAdornment={<Mail className="h-4 w-4" aria-hidden="true" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <TextInput
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder="Enter your password"
                  leftAdornment={<Lock className="h-4 w-4" aria-hidden="true" />}
                  rightAdornment={
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((p) => !p)}
                      className="text-[var(--ts-text-muted)] hover:text-white"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      onNavigateAuth('forgot-password');
                    }}
                    className="text-emerald-400 hover:text-emerald-300"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateApp('legal-trust')}
                    className="text-[var(--ts-text-muted)] hover:text-white"
                  >
                    Read Risk Disclosures
                  </button>
                </div>

                <PrimaryButton type="submit" className="w-full" loading={submitting}>
                  Sign In to Workspace
                </PrimaryButton>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                <TextInput
                  label="Full Name"
                  type="text"
                  autoComplete="name"
                  required
                  placeholder="e.g., Aarav Sharma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />

                <TextInput
                  label="Email Address"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="investor@example.com"
                  leftAdornment={<Mail className="h-4 w-4" aria-hidden="true" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <TextInput
                  label="Create Strong Password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  placeholder="Minimum 10 characters with mixed types"
                  leftAdornment={<Lock className="h-4 w-4" aria-hidden="true" />}
                  rightAdornment={
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((p) => !p)}
                      className="text-[var(--ts-text-muted)] hover:text-white"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />

                <div className="grid gap-1.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs sm:grid-cols-2">
                  {checklist.map((item) => (
                    <div
                      key={item.label}
                      className={`flex items-center gap-1.5 ${item.met ? 'text-emerald-400' : 'text-[var(--ts-text-subtle)]'}`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>

                <label className="flex items-start gap-2.5 rounded-lg border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] p-3 text-xs text-[var(--ts-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-emerald-500"
                  />
                  <span>
                    I acknowledge that TradeSmart AI is a non-custodial NSE/BSE research &amp; manual portfolio tracking
                    platform (not a broker or adviser), and I accept the{' '}
                    <button
                      type="button"
                      onClick={() => onNavigateApp('legal-trust')}
                      className="font-medium text-emerald-400 underline hover:text-emerald-300"
                    >
                      Terms &amp; Risk Disclosures
                    </button>
                    .
                  </span>
                </label>

                <PrimaryButton type="submit" className="w-full" loading={submitting}>
                  Create Free Account
                </PrimaryButton>
              </form>
            )}

            {mode === 'forgot-password' && (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                {!isEmailConfigured && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
                    Outbound email delivery (SMTP) is not configured in this environment. Submitting this form will
                    return an honest unconfigured-provider status rather than simulating email delivery.
                  </div>
                )}

                <TextInput
                  label="Registered Email Address"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="investor@example.com"
                  leftAdornment={<Mail className="h-4 w-4" aria-hidden="true" />}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      onNavigateAuth('reset-password');
                    }}
                    className="text-emerald-400 hover:text-emerald-300"
                  >
                    Already have a reset token?
                  </button>
                </div>

                <PrimaryButton type="submit" className="w-full" loading={submitting}>
                  Request Password Reset
                </PrimaryButton>
              </form>
            )}

            {mode === 'reset-password' && (
              <form onSubmit={handleResetSubmit} className="space-y-4">
                <TextInput
                  label="Single-Use Reset Token"
                  type="text"
                  required
                  placeholder="Paste the reset token from your email"
                  leftAdornment={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                />

                <TextInput
                  label="New Password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  placeholder="Minimum 10 characters with mixed types"
                  leftAdornment={<Lock className="h-4 w-4" aria-hidden="true" />}
                  rightAdornment={
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((p) => !p)}
                      className="text-[var(--ts-text-muted)] hover:text-white"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />

                <PrimaryButton type="submit" className="w-full" loading={submitting}>
                  Update Password &amp; Revoke Sessions
                </PrimaryButton>
              </form>
            )}
          </GlassCard>
        </ResponsiveContainer>
      </main>
    </div>
  );
}

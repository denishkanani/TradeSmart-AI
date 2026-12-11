import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ApiHttpError,
  fetchHealthStatus,
  loginAccount,
  logoutAccount,
  logoutAllSessions,
  refreshAuthSession,
  registerAccount,
} from '../services/apiClient';
import type {
  AuthBundleResponse,
  HealthStatusResponse,
  SafeUserProfileDto,
  SubscriptionPlanDto,
  SubscriptionTier,
} from '../types/foundation';

export interface AuthContextValue {
  user: SafeUserProfileDto | null;
  accessToken: string | null;
  plan: SubscriptionPlanDto | null;
  healthStatus: HealthStatusResponse | null;
  initializing: boolean;
  isAuthenticated: boolean;
  isDatabaseConnected: boolean;
  isEmailConfigured: boolean;
  login: (email: string, password: string) => Promise<AuthBundleResponse>;
  register: (input: {
    fullName: string;
    email: string;
    password: string;
    acceptedTerms: boolean;
  }) => Promise<AuthBundleResponse>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<number>;
  refreshSession: () => Promise<string | null>;
  syncUserProfile: (user: SafeUserProfileDto) => void;
  executeWithAuth: <T>(operation: (token: string) => Promise<T>) => Promise<T>;
  resolveEffectiveTier: (guestPreviewTier: SubscriptionTier) => SubscriptionTier;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Access tokens are strictly held in React memory — NEVER stored in localStorage or sessionStorage
  const [user, setUser] = useState<SafeUserProfileDto | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [plan, setPlan] = useState<SubscriptionPlanDto | null>(null);
  const [healthStatus, setHealthStatus] = useState<HealthStatusResponse | null>(null);
  const [initializing, setInitializing] = useState(true);

  const applyBundle = useCallback((bundle: AuthBundleResponse) => {
    setUser(bundle.user);
    setAccessToken(bundle.accessToken);
    setPlan(bundle.plan);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setAccessToken(null);
    setPlan(null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;

    async function bootstrapAuth() {
      try {
        const health = await fetchHealthStatus(controller.signal);
        if (!mounted) return;
        setHealthStatus(health);

        if (health.database.connected) {
          try {
            const refreshed = await refreshAuthSession();
            if (mounted) {
              applyBundle(refreshed);
            }
          } catch {
            // No active cookie session — guest state
          }
        }
      } catch {
        // Ignore network abort
      } finally {
        if (mounted) setInitializing(false);
      }
    }

    bootstrapAuth();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [applyBundle]);

  const login = useCallback(
    async (email: string, password: string) => {
      const bundle = await loginAccount({ email, password });
      applyBundle(bundle);
      return bundle;
    },
    [applyBundle],
  );

  const register = useCallback(
    async (input: { fullName: string; email: string; password: string; acceptedTerms: boolean }) => {
      const bundle = await registerAccount(input);
      applyBundle(bundle);
      return bundle;
    },
    [applyBundle],
  );

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const logoutAll = useCallback(async () => {
    if (!accessToken) return 0;
    const res = await logoutAllSessions(accessToken);
    clearSession();
    return res.revokedSessions;
  }, [accessToken, clearSession]);

  const refreshSession = useCallback(async () => {
    try {
      const bundle = await refreshAuthSession();
      applyBundle(bundle);
      return bundle.accessToken;
    } catch {
      clearSession();
      return null;
    }
  }, [applyBundle, clearSession]);

  const executeWithAuth = useCallback(
    async <T,>(operation: (token: string) => Promise<T>): Promise<T> => {
      if (!accessToken) {
        throw new ApiHttpError(401, 'UNAUTHORIZED', 'Sign in to access your saved account data.');
      }
      try {
        return await operation(accessToken);
      } catch (err) {
        if (err instanceof ApiHttpError && err.status === 401) {
          const freshToken = await refreshSession();
          if (freshToken) {
            return await operation(freshToken);
          }
        }
        throw err;
      }
    },
    [accessToken, refreshSession],
  );

  const resolveEffectiveTier = useCallback(
    (guestPreviewTier: SubscriptionTier): SubscriptionTier => {
      if (user) {
        return user.tier;
      }
      return guestPreviewTier;
    },
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        plan,
        healthStatus,
        initializing,
        isAuthenticated: Boolean(user && accessToken),
        isDatabaseConnected: Boolean(healthStatus?.database.connected),
        isEmailConfigured: Boolean(healthStatus?.configuration.services.emailDelivery.configured),
        login,
        register,
        logout,
        logoutAll,
        refreshSession,
        syncUserProfile: setUser,
        executeWithAuth,
        resolveEffectiveTier,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}

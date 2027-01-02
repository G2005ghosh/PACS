import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ROLE_PROFILES,
  buildEffectiveRoleProfile,
} from './constants/roles';
import { ApiClientError, clearAuthTokens, configureApiClient } from './services/apiClient';
import {
  authApi,
  type BackendSafeUser,
  type BackendSessionDto,
  type OfficialRoleCode,
} from './services/authApi';
import { mapBackendScopeToDataScope, mapBackendUserToSession } from './services/authMapper';
import { fetchReadiness } from './services/healthApi';
import type {
  AppError,
  AuthResult,
  AuthSession,
  BackendConnectionState,
  DataScope,
  RoleKey,
  RoleProfile,
  ScopedResource,
} from './types';
import { evaluateDataScope, hasPermission } from './utils/rbac';

interface ToastItem {
  id: string;
  message: string;
}

export const THEME_STORAGE_KEY = 'bfms-pacs-theme';
export const DEV_TOOLS_STORAGE_KEY = 'bfms-pacs-dev-tools';
export const SESSION_CONFIG_STORAGE_KEY = 'bfms_pacs_session_config';
export const LAST_ACTIVITY_STORAGE_KEY = 'bfms_pacs_last_activity';

const OBSOLETE_DEMO_KEYS = [
  ['bfms_pacs', 'demo', 'session'].join('_'),
  ['bfms_pacs', 'prototype', 'lockouts'].join('_'),
  ['bfms_pacs', 'prototype', 'audit', 'events'].join('_'),
] as const;

export const DEFAULT_SESSION_TIMEOUT_MINUTES = 30;
export const DEFAULT_REPORTING_PERIOD = 'FY 2026–27';

interface SessionConfigState {
  sessionTimeoutMinutes: number;
  reportingPeriod: string;
}

function loadSessionConfig(): SessionConfigState {
  if (typeof window === 'undefined') {
    return {
      sessionTimeoutMinutes: DEFAULT_SESSION_TIMEOUT_MINUTES,
      reportingPeriod: DEFAULT_REPORTING_PERIOD,
    };
  }
  try {
    const raw = localStorage.getItem(SESSION_CONFIG_STORAGE_KEY);
    if (!raw) {
      return {
        sessionTimeoutMinutes: DEFAULT_SESSION_TIMEOUT_MINUTES,
        reportingPeriod: DEFAULT_REPORTING_PERIOD,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SessionConfigState>;
    const minutes =
      typeof parsed.sessionTimeoutMinutes === 'number' &&
      Number.isFinite(parsed.sessionTimeoutMinutes) &&
      parsed.sessionTimeoutMinutes >= 1 &&
      parsed.sessionTimeoutMinutes <= 240
        ? Math.round(parsed.sessionTimeoutMinutes)
        : DEFAULT_SESSION_TIMEOUT_MINUTES;
    const rawPeriod =
      typeof parsed.reportingPeriod === 'string' && parsed.reportingPeriod.trim()
        ? parsed.reportingPeriod.replace(/\s*\(Demo\)\s*/gi, '').trim()
        : DEFAULT_REPORTING_PERIOD;
    return {
      sessionTimeoutMinutes: minutes,
      reportingPeriod: rawPeriod || DEFAULT_REPORTING_PERIOD,
    };
  } catch {
    return {
      sessionTimeoutMinutes: DEFAULT_SESSION_TIMEOUT_MINUTES,
      reportingPeriod: DEFAULT_REPORTING_PERIOD,
    };
  }
}

function saveSessionConfig(config: SessionConfigState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SESSION_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage restrictions
  }
}

function readLastActivity(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeLastActivity(ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(ts));
  } catch {
    // ignore storage restrictions
  }
}

function clearLastActivity(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
  } catch {
    // ignore storage restrictions
  }
}

function purgeObsoleteDemoStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of OBSOLETE_DEMO_KEYS) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // ignore
    }
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

function resolveInitialDevTools(): boolean {
  if (import.meta.env.VITE_ENABLE_DEV_TOOLS === 'true') {
    return true;
  }
  if (!import.meta.env.DEV) {
    return false;
  }
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('devTools');
      if (q === '1') {
        localStorage.setItem(DEV_TOOLS_STORAGE_KEY, '1');
        return true;
      }
      if (q === '0') {
        localStorage.setItem(DEV_TOOLS_STORAGE_KEY, '0');
        return false;
      }
      return localStorage.getItem(DEV_TOOLS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
  return false;
}

export interface PasswordMutationResult {
  ok: boolean;
  message: string;
}

interface AppContextValue {
  session: AuthSession | null;
  authUser: BackendSafeUser | null;
  authLoading: boolean;
  isCentralAdmin: boolean;
  backendHealth: BackendConnectionState;
  refreshBackendHealth: () => Promise<BackendConnectionState>;
  loginWithBackend: (
    loginId: string,
    password: string,
    roleCode: OfficialRoleCode,
  ) => Promise<AuthResult>;
  logoutWithBackend: (allSessions?: boolean, notifyMsg?: string) => Promise<void>;
  changePasswordWithBackend: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<PasswordMutationResult>;
  forgotPasswordWithBackend: (loginId: string) => Promise<PasswordMutationResult>;
  resetPasswordWithBackend: (
    token: string,
    newPassword: string,
  ) => Promise<PasswordMutationResult>;
  listSessionsWithBackend: () => Promise<BackendSessionDto[]>;
  revokeSessionWithBackend: (sessionId: string) => Promise<void>;
  sessionTimeoutMinutes: number;
  setSessionTimeoutMinutes: (minutes: number) => void;
  reportingPeriod: string;
  setReportingPeriod: (period: string) => void;
  roleKey: RoleKey;
  role: RoleProfile;
  effectiveScope: DataScope;
  previewRoleKey: RoleKey | null;
  setPreviewRoleKey: (role: RoleKey | null) => void;
  hasPerm: (perm: string) => boolean;
  canAccessRecord: (resource: ScopedResource) => boolean;
  notify: (msg: string) => void;
  toasts: ToastItem[];
  isDark: boolean;
  toggleTheme: () => void;
  activeError: AppError | null;
  setActiveError: React.Dispatch<React.SetStateAction<AppError | null>>;
  clearActiveError: () => void;
  devToolsEnabled: boolean;
  canToggleDevTools: boolean;
  setDevToolsEnabled: (enabled: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

interface BootstrapResult {
  user: BackendSafeUser;
  sessionId: string;
  allowPermissions: string[];
  denyPermissions: string[];
}

// StrictMode-safe module-level single-flight guard so a browser refresh
// executes GET /auth/csrf + POST /auth/refresh EXACTLY ONCE (preventing
// concurrent cookie overwrites and false refresh-token reuse revocation).
let inFlightBootstrap: Promise<BootstrapResult | null> | null = null;

function bootstrapSessionOnce(): Promise<BootstrapResult | null> {
  if (inFlightBootstrap) {
    return inFlightBootstrap;
  }
  inFlightBootstrap = (async () => {
    try {
      await authApi.fetchCsrf();
      const refreshed = await authApi.refresh();
      if (!refreshed) {
        return null;
      }
      const [me, verified] = await Promise.all([
        authApi.getMe(),
        authApi.verify().catch(() => null),
      ]);
      return {
        user: me.user,
        sessionId: me.sessionId,
        allowPermissions: verified?.principal.allowPermissions ?? [],
        denyPermissions: verified?.principal.denyPermissions ?? [],
      };
    } catch {
      return null;
    } finally {
      // Allow future explicit remounts/re-logins after current bootstrap settles
      setTimeout(() => {
        inFlightBootstrap = null;
      }, 250);
    }
  })();
  return inFlightBootstrap;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialConfig = useMemo(() => loadSessionConfig(), []);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authUser, setAuthUser] = useState<BackendSafeUser | null>(null);
  const [allowPermissions, setAllowPermissions] = useState<string[]>([]);
  const [denyPermissions, setDenyPermissions] = useState<string[]>([]);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [backendHealth, setBackendHealth] = useState<BackendConnectionState>({
    status: 'checking',
  });
  const [sessionTimeoutMinutes, setSessionTimeoutMinutesState] = useState<number>(
    initialConfig.sessionTimeoutMinutes,
  );
  const [reportingPeriod, setReportingPeriodState] = useState<string>(initialConfig.reportingPeriod);
  const [previewRoleKeyState, setPreviewRoleKeyState] = useState<RoleKey | null>(null);

  const hydrationExpiryCheckedRef = useRef(false);
  const lastActivityWriteRef = useRef(0);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeError, setActiveError] = useState<AppError | null>(null);
  const [devToolsEnabled, setDevToolsState] = useState<boolean>(() => resolveInitialDevTools());

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        if (saved !== null) return saved === 'dark';
      } catch {
        // ignore storage restrictions
      }
      if (document.documentElement.getAttribute('data-theme') === 'dark') return true;
      return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    return false;
  });

  const canToggleDevTools =
    Boolean(import.meta.env.DEV) && import.meta.env.VITE_ENABLE_DEV_TOOLS !== 'true';

  const roleKey: RoleKey = authUser?.roleCode ?? session?.roleKey ?? 'PACS_USER';
  const isCentralAdmin = roleKey === 'CENTRAL_ADMIN' && Boolean(session);

  const effectiveScope: DataScope = useMemo(() => {
    if (authUser) {
      return mapBackendScopeToDataScope(authUser.scope, authUser);
    }
    if (session?.scope) {
      return session.scope;
    }
    return ROLE_PROFILES[roleKey].scope;
  }, [authUser, roleKey, session]);

  const role: RoleProfile = useMemo(() => {
    if (!session) {
      return ROLE_PROFILES.PACS_USER;
    }
    return buildEffectiveRoleProfile(roleKey, effectiveScope, allowPermissions, denyPermissions);
  }, [allowPermissions, denyPermissions, effectiveScope, roleKey, session]);

  const hasPerm = useCallback(
    (perm: string) => hasPermission(role, perm, effectiveScope),
    [effectiveScope, role],
  );

  const canAccessRecord = useCallback(
    (resource: ScopedResource) =>
      evaluateDataScope(
        { roleKey, scope: effectiveScope, permissions: role.permissions },
        resource,
      ).allowed,
    [effectiveScope, role.permissions, roleKey],
  );

  const clearActiveError = useCallback(() => setActiveError(null), []);

  const notify = useCallback((msg: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message: msg }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const setSessionTimeoutMinutes = useCallback(
    (minutes: number) => {
      const clamped = Math.max(1, Math.min(240, Math.round(minutes)));
      setSessionTimeoutMinutesState(clamped);
      saveSessionConfig({ sessionTimeoutMinutes: clamped, reportingPeriod });
    },
    [reportingPeriod],
  );

  const setReportingPeriod = useCallback(
    (period: string) => {
      const clean = period.trim() || DEFAULT_REPORTING_PERIOD;
      setReportingPeriodState(clean);
      saveSessionConfig({ sessionTimeoutMinutes, reportingPeriod: clean });
    },
    [sessionTimeoutMinutes],
  );

  const setDevToolsEnabled = useCallback((enabled: boolean) => {
    if (import.meta.env.VITE_ENABLE_DEV_TOOLS === 'true') {
      setDevToolsState(true);
      return;
    }
    if (!import.meta.env.DEV) {
      setDevToolsState(false);
      return;
    }
    setDevToolsState(enabled);
    try {
      localStorage.setItem(DEV_TOOLS_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshBackendHealth = useCallback(async (): Promise<BackendConnectionState> => {
    const next = await fetchReadiness();
    setBackendHealth(next);
    return next;
  }, []);

  const loginWithBackend = useCallback(
    async (
      loginId: string,
      password: string,
      roleCode: OfficialRoleCode,
    ): Promise<AuthResult> => {
      try {
        await authApi.fetchCsrf();
        const data = await authApi.login({ loginId, password, roleCode });
        let nextAllow: string[] = [];
        let nextDeny: string[] = [];
        try {
          const verified = await authApi.verify();
          nextAllow = verified.principal.allowPermissions ?? [];
          nextDeny = verified.principal.denyPermissions ?? [];
        } catch {
          // If verify fails unexpectedly right after login, keep role base matrix
        }

        const nextSession = mapBackendUserToSession(data.user, data.sessionId);
        const nowMs = Date.now();
        writeLastActivity(nowMs);
        lastActivityWriteRef.current = nowMs;
        setAuthUser(data.user);
        setAllowPermissions(nextAllow);
        setDenyPermissions(nextDeny);
        setSession(nextSession);
        setActiveError(null);
        purgeObsoleteDemoStorage();
        notify(`Signed in as ${nextSession.fullName}.`);
        return { ok: true, session: nextSession };
      } catch (err) {
        if (err instanceof ApiClientError) {
          const code =
            err.status === 0
              ? 'NETWORK_FAILURE'
              : err.status === 423
                ? 'ACCOUNT_LOCKED'
                : err.status === 503 || err.status >= 500
                  ? 'TEMP_FAILURE'
                  : 'INVALID_CREDENTIALS';
          return { ok: false, code, message: err.message };
        }
        return {
          ok: false,
          code: 'TEMP_FAILURE',
          message: 'Unable to complete sign-in. Please try again.',
        };
      }
    },
    [notify],
  );

  const logoutWithBackend = useCallback(
    async (allSessions = false, notifyMsg?: string): Promise<void> => {
      try {
        await authApi.logout(allSessions);
      } catch {
        // Always wipe client state even if server logout fails
      } finally {
        clearLastActivity();
        clearAuthTokens();
        purgeObsoleteDemoStorage();
        setSession(null);
        setAuthUser(null);
        setAllowPermissions([]);
        setDenyPermissions([]);
        setActiveError(null);
        if (notifyMsg) notify(notifyMsg);
      }
    },
    [notify],
  );

  const changePasswordWithBackend = useCallback(
    async (currentPassword: string, newPassword: string): Promise<PasswordMutationResult> => {
      try {
        await authApi.changePassword({ currentPassword, newPassword });
        clearLastActivity();
        setSession(null);
        setAuthUser(null);
        setAllowPermissions([]);
        setDenyPermissions([]);
        notify('Password updated. Please sign in again with your new password.');
        return { ok: true, message: 'Password updated. All active sessions have been revoked.' };
      } catch (err) {
        if (err instanceof ApiClientError) {
          return { ok: false, message: err.message };
        }
        return { ok: false, message: 'Unable to update password. Please try again.' };
      }
    },
    [notify],
  );

  const forgotPasswordWithBackend = useCallback(
    async (loginId: string): Promise<PasswordMutationResult> => {
      try {
        const res = await authApi.forgotPassword(loginId);
        return {
          ok: true,
          message:
            res.message ??
            'If an eligible account matches that Login ID, password reset instructions will be dispatched.',
        };
      } catch (err) {
        if (err instanceof ApiClientError) {
          return { ok: false, message: err.message };
        }
        return { ok: false, message: 'Unable to submit recovery request. Please try again.' };
      }
    },
    [],
  );

  const resetPasswordWithBackend = useCallback(
    async (token: string, newPassword: string): Promise<PasswordMutationResult> => {
      try {
        await authApi.resetPassword({ token, newPassword });
        clearAuthTokens();
        clearLastActivity();
        setSession(null);
        setAuthUser(null);
        setAllowPermissions([]);
        setDenyPermissions([]);
        return {
          ok: true,
          message:
            'Password reset succeeded. All active sessions have been revoked. Please sign in.',
        };
      } catch (err) {
        if (err instanceof ApiClientError) {
          return { ok: false, message: err.message };
        }
        return { ok: false, message: 'Unable to reset password. Please try again.' };
      }
    },
    [],
  );

  const listSessionsWithBackend = useCallback(async (): Promise<BackendSessionDto[]> => {
    return authApi.listSessions();
  }, []);

  const revokeSessionWithBackend = useCallback(async (sessionId: string): Promise<void> => {
    await authApi.revokeSession(sessionId);
  }, []);

  // Configure session-expiry callback, probe backend readiness, and bootstrap auth from HttpOnly refresh cookie
  useEffect(() => {
    purgeObsoleteDemoStorage();

    configureApiClient({
      onSessionExpired: () => {
        clearLastActivity();
        clearAuthTokens();
        setSession(null);
        setAuthUser(null);
        setAllowPermissions([]);
        setDenyPermissions([]);
      },
    });

    let active = true;
    const bootstrap = async () => {
      const healthPromise = fetchReadiness().then((state) => {
        if (active) setBackendHealth(state);
      });

      try {
        const result = await bootstrapSessionOnce();
        if (!active) return;
        if (result) {
          const nextSession = mapBackendUserToSession(result.user, result.sessionId);
          setAuthUser(result.user);
          setAllowPermissions(result.allowPermissions);
          setDenyPermissions(result.denyPermissions);
          setSession(nextSession);
          writeLastActivity(Date.now());
        } else {
          clearAuthTokens();
          setSession(null);
          setAuthUser(null);
          setAllowPermissions([]);
          setDenyPermissions([]);
        }
      } finally {
        await healthPromise;
        if (active) {
          setAuthLoading(false);
        }
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Real inactivity tracking when session is active
  useEffect(() => {
    if (!session) {
      hydrationExpiryCheckedRef.current = false;
      return;
    }

    const timeoutMs = sessionTimeoutMinutes * 60_000;
    const now = Date.now();

    if (!hydrationExpiryCheckedRef.current) {
      hydrationExpiryCheckedRef.current = true;
      const last = readLastActivity();
      if (last !== null && now - last > timeoutMs) {
        void logoutWithBackend(false, 'Session expired due to inactivity.');
        return;
      }
      if (last === null) {
        writeLastActivity(now);
        lastActivityWriteRef.current = now;
      }
    }

    if (typeof window === 'undefined') return;

    const recordActivity = () => {
      const ts = Date.now();
      if (ts - lastActivityWriteRef.current >= 2000) {
        lastActivityWriteRef.current = ts;
        writeLastActivity(ts);
      }
    };

    const events: Array<keyof WindowEventMap> = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));

    const intervalId = window.setInterval(() => {
      const last = readLastActivity();
      if (last !== null && Date.now() - last > timeoutMs) {
        void logoutWithBackend(false, 'Session expired due to inactivity.');
      }
    }, 15_000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.clearInterval(intervalId);
    };
  }, [logoutWithBackend, session, sessionTimeoutMinutes]);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  useEffect(() => {
    if (!session || session.roleKey !== 'CENTRAL_ADMIN') {
      setPreviewRoleKeyState(null);
    }
  }, [session]);

  const setPreviewRoleKey = useCallback(
    (next: RoleKey | null) => {
      if (!session || session.roleKey !== 'CENTRAL_ADMIN') {
        setPreviewRoleKeyState(null);
        return;
      }
      setPreviewRoleKeyState(next === 'CENTRAL_ADMIN' ? null : next);
    },
    [session],
  );

  const previewRoleKey =
    session?.roleKey === 'CENTRAL_ADMIN' ? previewRoleKeyState : null;

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
  }, [isDark]);

  return (
    <AppContext.Provider
      value={{
        session,
        authUser,
        authLoading,
        isCentralAdmin,
        backendHealth,
        refreshBackendHealth,
        loginWithBackend,
        logoutWithBackend,
        changePasswordWithBackend,
        forgotPasswordWithBackend,
        resetPasswordWithBackend,
        listSessionsWithBackend,
        revokeSessionWithBackend,
        sessionTimeoutMinutes,
        setSessionTimeoutMinutes,
        reportingPeriod,
        setReportingPeriod,
        roleKey,
        role,
        effectiveScope,
        previewRoleKey,
        setPreviewRoleKey,
        hasPerm,
        canAccessRecord,
        notify,
        toasts,
        isDark,
        toggleTheme,
        activeError,
        setActiveError,
        clearActiveError,
        devToolsEnabled,
        canToggleDevTools,
        setDevToolsEnabled,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
};

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEMO_ASSETS,
  DEMO_COMPLAINTS,
  DEMO_FILES,
  DEMO_LOAN_TYPES,
  DEMO_NOTIFICATIONS,
  DEMO_PACS,
  DEMO_PACS_BANK,
  DEMO_SOLUTIONS,
  DEMO_UPLOADS,
  DEMO_USERS,
  ROLE_PROFILES,
} from './data/demoData';
import {
  authenticateDemoUser,
  clearAccountLockout,
  DEMO_SESSION_KEY,
  DemoAuthResult,
  DemoAuthSession,
  getAccountLockoutState,
  MAX_LOCKOUT_ATTEMPTS,
  recordFailedLoginAttempt,
  setPrototypePasscodeOverride,
  verifyDemoPasscode,
} from './data/demoAuth';
import {
  auditService,
  createSessionRef,
  inferAuditEventType,
} from './services/auditService';
import {
  AppError,
  AuditStreamStatus,
  DataScope,
  DemoAsset,
  DemoAuditLog,
  DemoComplaint,
  DemoFileRecord,
  DemoLoanType,
  DemoNotification,
  DemoPacsBankStatus,
  DemoSolution,
  DemoUpload,
  DemoUser,
  NavKey,
  RoleKey,
  RoleProfile,
  ScopedResource,
} from './types';
import {
  canAccessNav,
  canPreviewRole,
  evaluateDataScope,
  hasPermission,
  isScopeEmpty,
  normalizeOrgName,
} from './utils/rbac';

interface ToastItem {
  id: string;
  message: string;
}

export const THEME_STORAGE_KEY = 'bfms-pacs-theme';
export const DEV_TOOLS_STORAGE_KEY = 'bfms-pacs-dev-tools';
export const SESSION_CONFIG_STORAGE_KEY = 'bfms_pacs_session_config';
export const LAST_ACTIVITY_STORAGE_KEY = 'bfms_pacs_last_activity';

export const DEFAULT_SESSION_TIMEOUT_MINUTES = 30;
export const DEFAULT_REPORTING_PERIOD = 'FY 2026–27 (Demo)';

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
    const period =
      typeof parsed.reportingPeriod === 'string' && parsed.reportingPeriod.trim()
        ? parsed.reportingPeriod.trim()
        : DEFAULT_REPORTING_PERIOD;
    return { sessionTimeoutMinutes: minutes, reportingPeriod: period };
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

function loadStoredSession(): DemoAuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoAuthSession;
    if (
      !parsed?.loginId ||
      !parsed?.roleKey ||
      (parsed.roleKey as string) === 'OPERATOR_PREVIEW' ||
      !ROLE_PROFILES[parsed.roleKey]
    ) {
      return null;
    }
    return {
      userId: parsed.userId ?? parsed.loginId,
      loginId: parsed.loginId,
      fullName: parsed.fullName,
      roleKey: parsed.roleKey,
      scope: parsed.scope ?? ROLE_PROFILES[parsed.roleKey].scope,
      authenticatedAt: parsed.authenticatedAt,
      authenticatedAtMs:
        typeof parsed.authenticatedAtMs === 'number' && Number.isFinite(parsed.authenticatedAtMs)
          ? parsed.authenticatedAtMs
          : undefined,
      sessionRef: parsed.sessionRef,
    };
  } catch {
    return null;
  }
}

function formatScopeLabel(scope?: DataScope): string {
  if (!scope) return 'Unassigned';
  if (scope.type === 'ALL') return 'Global Scope (ALL)';
  const parts: string[] = [scope.type];
  if (scope.district) parts.push(`District: ${scope.district}`);
  if (scope.society) parts.push(`Society: ${scope.society}`);
  if (scope.pacs) parts.push(`PACS: ${scope.pacs}`);
  if (scope.department) parts.push(`Dept: ${scope.department}`);
  if (scope.districtIds?.length) parts.push(`Districts: ${scope.districtIds.join(', ')}`);
  if (scope.assignedCourseIds?.length) parts.push(`Courses: ${scope.assignedCourseIds.join(', ')}`);
  return parts.join(' · ');
}

function formatLockoutDuration(remainingSeconds: number): string {
  if (remainingSeconds >= 60) {
    const mins = Math.ceil(remainingSeconds / 60);
    return `${mins} minute${mins === 1 ? '' : 's'}`;
  }
  return `${remainingSeconds} second${remainingSeconds === 1 ? '' : 's'}`;
}

function isStrongPassword(pw: string): boolean {
  return (
    pw.length >= 10 &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /\d/.test(pw) &&
    /[^A-Za-z0-9]/.test(pw)
  );
}

const NOTIFICATION_MODULE_TO_NAV: Record<string, NavKey> = {
  Complaints: 'complaints',
  'Data Upload': 'uploads',
  Solutions: 'solutions',
  'File Movement': 'files',
  Attendance: 'attendance',
  'PACS & Bank': 'pacs-bank-status',
  'Loans & Banks': 'loans-banks',
  Assets: 'assets',
  Users: 'users',
};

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
  session: DemoAuthSession | null;
  isCentralAdmin: boolean;
  loginDemo: (loginId: string, password: string, selectedRole: Exclude<RoleKey, 'OPERATOR_PREVIEW'>) => DemoAuthResult;
  logoutDemo: (notifyMsg?: string) => void;
  expireSessionDemo: (silent?: boolean) => void;
  changePasswordDemo: (currentPassword: string, newPassword: string) => PasswordMutationResult;
  resetPasswordDemo: (loginId: string, newPassword: string) => PasswordMutationResult;
  recordAuditDemo: (entry: Omit<DemoAuditLog, 'id' | 'at'>) => void;
  auditLogs: DemoAuditLog[];
  isAuditLive: boolean;
  auditStreamStatus: AuditStreamStatus;
  sessionTimeoutMinutes: number;
  setSessionTimeoutMinutes: (minutes: number) => void;
  reportingPeriod: string;
  setReportingPeriod: (period: string) => void;
  roleKey: RoleKey;
  setPreviewRole: (k: RoleKey) => void;
  role: RoleProfile;
  effectiveScope: DataScope;
  isPreviewingOtherRole: boolean;
  hasPerm: (perm: string) => boolean;
  canAccessRecord: (resource: ScopedResource) => boolean;
  users: DemoUser[];
  setUsers: React.Dispatch<React.SetStateAction<DemoUser[]>>;
  uploads: DemoUpload[];
  setUploads: React.Dispatch<React.SetStateAction<DemoUpload[]>>;
  complaints: DemoComplaint[];
  setComplaints: React.Dispatch<React.SetStateAction<DemoComplaint[]>>;
  solutions: DemoSolution[];
  setSolutions: React.Dispatch<React.SetStateAction<DemoSolution[]>>;
  notifications: DemoNotification[];
  setNotifications: React.Dispatch<React.SetStateAction<DemoNotification[]>>;
  unreadCount: number;
  pacsBank: DemoPacsBankStatus[];
  setPacsBank: React.Dispatch<React.SetStateAction<DemoPacsBankStatus[]>>;
  loanTypes: DemoLoanType[];
  setLoanTypes: React.Dispatch<React.SetStateAction<DemoLoanType[]>>;
  assets: DemoAsset[];
  setAssets: React.Dispatch<React.SetStateAction<DemoAsset[]>>;
  files: DemoFileRecord[];
  setFiles: React.Dispatch<React.SetStateAction<DemoFileRecord[]>>;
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialConfig = useMemo(() => loadSessionConfig(), []);
  const [session, setSession] = useState<DemoAuthSession | null>(() => loadStoredSession());
  const [roleKey, setRoleKeyState] = useState<RoleKey>(() => loadStoredSession()?.roleKey ?? 'CENTRAL_ADMIN');
  const [auditLogs, setAuditLogs] = useState<DemoAuditLog[]>(() => auditService.listEvents());
  const [auditStreamStatus, setAuditStreamStatus] = useState<AuditStreamStatus>(() =>
    auditService.getStreamStatus(),
  );
  const [sessionTimeoutMinutes, setSessionTimeoutMinutesState] = useState<number>(
    initialConfig.sessionTimeoutMinutes,
  );
  const [reportingPeriod, setReportingPeriodState] = useState<string>(initialConfig.reportingPeriod);

  const isAuditLive = auditStreamStatus === 'LIVE';
  const hydrationExpiryCheckedRef = useRef(false);
  const lastActivityWriteRef = useRef(0);

  useEffect(() => {
    const unsubscribe = auditService.subscribe((nextEvents, status) => {
      setAuditLogs(nextEvents);
      setAuditStreamStatus(status);
    });
    setAuditLogs(auditService.listEvents());
    setAuditStreamStatus(auditService.getStreamStatus());
    return () => {
      unsubscribe();
      setAuditStreamStatus(auditService.getStreamStatus());
    };
  }, []);

  const [users, setUsers] = useState<DemoUser[]>(DEMO_USERS);
  const [uploads, setUploads] = useState<DemoUpload[]>(DEMO_UPLOADS);
  const [complaints, setComplaints] = useState<DemoComplaint[]>(DEMO_COMPLAINTS);
  const [solutions, setSolutions] = useState<DemoSolution[]>(DEMO_SOLUTIONS);
  const [notifications, setNotifications] = useState<DemoNotification[]>(DEMO_NOTIFICATIONS);
  const [pacsBank, setPacsBank] = useState<DemoPacsBankStatus[]>(DEMO_PACS_BANK);
  const [loanTypes, setLoanTypes] = useState<DemoLoanType[]>(DEMO_LOAN_TYPES);
  const [assets, setAssets] = useState<DemoAsset[]>(DEMO_ASSETS);
  const [files, setFiles] = useState<DemoFileRecord[]>(DEMO_FILES);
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

  const canToggleDevTools = Boolean(import.meta.env.DEV) && import.meta.env.VITE_ENABLE_DEV_TOOLS !== 'true';
  const isCentralAdmin = canPreviewRole(session?.roleKey);
  const effectiveRoleKey: RoleKey = isCentralAdmin ? roleKey : (session?.roleKey ?? 'PACS_USER');
  const role = ROLE_PROFILES[effectiveRoleKey];
  const isPreviewingOtherRole = isCentralAdmin && effectiveRoleKey !== 'CENTRAL_ADMIN';

  const effectiveScope: DataScope = useMemo(() => {
    if (isPreviewingOtherRole) {
      return ROLE_PROFILES[effectiveRoleKey].scope;
    }
    if (session) {
      return session.scope ?? ROLE_PROFILES[session.roleKey].scope;
    }
    return ROLE_PROFILES.PACS_USER.scope;
  }, [effectiveRoleKey, isPreviewingOtherRole, session]);

  const hasPerm = useCallback(
    (perm: string) => hasPermission(role, perm, effectiveScope),
    [effectiveScope, role],
  );

  const canAccessRecord = useCallback(
    (resource: ScopedResource) =>
      evaluateDataScope(
        { roleKey: effectiveRoleKey, scope: effectiveScope, permissions: role.permissions },
        resource,
      ).allowed,
    [effectiveRoleKey, effectiveScope, role.permissions],
  );

  const unreadCount = useMemo(() => {
    if (isScopeEmpty(effectiveScope)) return 0;

    return notifications.filter((n) => {
      if (n.read) return false;

      // PRM-06 self-notification check anchored to effectiveScope (supports Central Admin preview)
      const selfOk = canAccessRecord({
        module: 'notifications',
        loginId: effectiveScope.loginId,
        userId: effectiveScope.userFullName,
      });
      if (!selfOk) return false;

      // e-Course / COURSE_ONLY isolation from operational PACS alerts
      const targetNav = NOTIFICATION_MODULE_TO_NAV[n.module];
      if (effectiveRoleKey === 'ECOURSE_USER' || effectiveScope.type === 'COURSE_ONLY') {
        if (targetNav) return false;
      } else if (targetNav && !canAccessNav(role, targetNav, effectiveScope)) {
        return false;
      }

      // Exclude alerts linked to out-of-scope complaints, uploads, files, assets, or PACS-bank rows
      const linkedComplaint = complaints.find((c) => c.ref === n.ref);
      if (linkedComplaint) {
        return canAccessRecord({
          module: 'complaints',
          district: linkedComplaint.district,
          society: linkedComplaint.society,
          pacs: linkedComplaint.pacs,
        });
      }

      const linkedUpload = uploads.find((u) => u.ref === n.ref);
      if (linkedUpload) {
        const normJur = normalizeOrgName(linkedUpload.jurisdiction);
        const pacsMatch = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normJur || normalizeOrgName(p.code) === normJur,
        );
        return canAccessRecord(
          pacsMatch
            ? {
                module: 'uploads',
                district: pacsMatch.district,
                society: pacsMatch.society,
                pacs: pacsMatch.name,
                jurisdiction: linkedUpload.jurisdiction,
              }
            : {
                module: 'uploads',
                district: linkedUpload.jurisdiction,
                jurisdiction: linkedUpload.jurisdiction,
              },
        );
      }

      const linkedFile = files.find((f) => f.fileNumber === n.ref);
      if (linkedFile) {
        const normPacs = normalizeOrgName(linkedFile.originPacs);
        const pacsMatch = DEMO_PACS.find(
          (p) => normalizeOrgName(p.name) === normPacs || normalizeOrgName(p.code) === normPacs,
        );
        return canAccessRecord({
          module: 'files',
          originDistrict: linkedFile.originDistrict,
          originPacs: linkedFile.originPacs,
          society: pacsMatch?.society,
          currentHolder: linkedFile.currentHolder,
          currentDepartment: linkedFile.currentDepartment,
          movements: linkedFile.movements,
        });
      }

      const linkedAsset = assets.find((a) => a.assetId === n.ref);
      if (linkedAsset) {
        return canAccessRecord({
          module: 'assets',
          district: linkedAsset.district,
          society: linkedAsset.society,
          pacs: linkedAsset.pacs,
        });
      }

      const linkedPb = pacsBank.find((p) => p.pacsCode === n.ref || p.id === n.ref);
      if (linkedPb) {
        return canAccessRecord({
          module: 'pacs_bank_status',
          district: linkedPb.district,
          society: linkedPb.society,
          pacs: linkedPb.pacsName,
          pacsCode: linkedPb.pacsCode,
        });
      }

      return true;
    }).length;
  }, [
    assets,
    canAccessRecord,
    complaints,
    effectiveRoleKey,
    effectiveScope,
    files,
    notifications,
    pacsBank,
    role,
    uploads,
  ]);

  const clearActiveError = useCallback(() => setActiveError(null), []);

  const notify = useCallback((msg: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message: msg }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const recordAuditDemo = useCallback(
    (entry: Omit<DemoAuditLog, 'id' | 'at'>) => {
      auditService.appendEvent({
        ...entry,
        actorUserId: entry.actorUserId ?? session?.loginId ?? entry.loginId,
        loginId: entry.loginId ?? session?.loginId,
        scopeLabel: entry.scopeLabel ?? formatScopeLabel(effectiveScope),
        sessionRef: entry.sessionRef ?? session?.sessionRef,
        eventType: entry.eventType ?? inferAuditEventType(entry.action),
      });
    },
    [effectiveScope, session],
  );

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

  const setPreviewRole = (next: RoleKey) => {
    // Only CENTRAL_ADMIN accounts may enter dashboard preview mode.
    if (!canPreviewRole(session?.roleKey) || !session) return;
    setRoleKeyState(next);
    recordAuditDemo({
      actor: session.fullName,
      role: session.roleKey,
      module: 'Role Preview',
      action: next === 'CENTRAL_ADMIN' ? 'PREVIEW_EXIT' : 'PREVIEW_ENTER',
      recordRef: next,
      outcome: 'SUCCESS',
      previousValue: effectiveRoleKey,
      updatedValue: `${next} (read-only UI preview)`,
    });
  };

  const loginDemo = (
    loginId: string,
    password: string,
    selectedRole: Exclude<RoleKey, 'OPERATOR_PREVIEW'>,
  ): DemoAuthResult => {
    const normalizedId = loginId.trim().toLowerCase() || 'anonymous';
    const lockoutState = getAccountLockoutState(normalizedId);

    if (lockoutState.isLocked) {
      auditService.appendEvent({
        actor: normalizedId,
        actorUserId: normalizedId,
        loginId: normalizedId,
        role: selectedRole,
        scopeLabel: 'Unauthenticated',
        module: 'Auth',
        action: 'DEMO_ACCOUNT_LOCKED',
        eventType: 'ACCOUNT_LOCKED',
        recordRef: normalizedId,
        outcome: 'DENIED',
        previousValue: 'locked',
        updatedValue: `account_locked_retry_in_${lockoutState.remainingSeconds}s`,
      });
      return {
        ok: false,
        code: 'ACCOUNT_LOCKED',
        message: `Account locked after ${MAX_LOCKOUT_ATTEMPTS} consecutive failed sign-in attempts. Try again in ${formatLockoutDuration(lockoutState.remainingSeconds)}.`,
      };
    }

    const res = authenticateDemoUser(loginId, password, selectedRole);
    if (res.ok) {
      clearAccountLockout(normalizedId);
      const sessionRef = createSessionRef();
      const sessionWithRef: DemoAuthSession = {
        ...res.session,
        userId: res.session.userId ?? res.session.loginId,
        sessionRef,
      };
      const nowMs =
        typeof sessionWithRef.authenticatedAtMs === 'number' &&
        Number.isFinite(sessionWithRef.authenticatedAtMs)
          ? sessionWithRef.authenticatedAtMs
          : Date.now();
      writeLastActivity(nowMs);
      lastActivityWriteRef.current = nowMs;
      setSession(sessionWithRef);
      setRoleKeyState(sessionWithRef.roleKey);
      setActiveError(null);
      try {
        const nonSecretSession: DemoAuthSession = {
          userId: sessionWithRef.userId,
          loginId: sessionWithRef.loginId,
          fullName: sessionWithRef.fullName,
          roleKey: sessionWithRef.roleKey,
          scope: sessionWithRef.scope,
          authenticatedAt: sessionWithRef.authenticatedAt,
          authenticatedAtMs: sessionWithRef.authenticatedAtMs,
          sessionRef,
        };
        sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(nonSecretSession));
      } catch {
        // ignore storage restrictions
      }
      auditService.appendEvent({
        actor: sessionWithRef.fullName,
        actorUserId: sessionWithRef.loginId,
        loginId: sessionWithRef.loginId,
        role: sessionWithRef.roleKey,
        scopeLabel: formatScopeLabel(sessionWithRef.scope),
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        eventType: 'LOGIN_SUCCESS',
        recordRef: sessionWithRef.loginId,
        outcome: 'SUCCESS',
        sessionRef,
        occurredAt: sessionWithRef.authenticatedAt,
        previousValue: 'signed_out',
        updatedValue: `role=${sessionWithRef.roleKey}`,
      });
      notify(`Signed in as ${sessionWithRef.fullName} (prototype demo session only).`);
      return { ok: true, session: sessionWithRef };
    }

    const shouldCountFailure =
      res.code === 'INVALID_CREDENTIALS' || res.code === 'ROLE_MISMATCH';
    const nextLockout = shouldCountFailure
      ? recordFailedLoginAttempt(normalizedId)
      : { isLocked: false, justLocked: false, attempts: 0, remainingSeconds: 0 };

    auditService.appendEvent({
      actor: normalizedId,
      actorUserId: normalizedId,
      loginId: normalizedId,
      role: selectedRole,
      scopeLabel: 'Unauthenticated',
      module: 'Auth',
      action:
        res.code === 'ROLE_MISMATCH'
          ? 'DEMO_ROLE_MISMATCH'
          : res.code === 'ACCOUNT_INACTIVE'
            ? 'DEMO_ACCOUNT_INACTIVE'
            : res.code === 'NETWORK_FAILURE'
              ? 'DEMO_LOGIN_NETWORK_ERROR'
              : 'DEMO_LOGIN_FAILED',
      eventType: 'LOGIN_FAILED',
      recordRef: normalizedId,
      outcome: res.code === 'TEMP_FAILURE' || res.code === 'NETWORK_FAILURE' ? 'FAILED' : 'DENIED',
      previousValue: 'signed_out',
      updatedValue: res.code,
    });

    if (nextLockout.justLocked) {
      auditService.appendEvent({
        actor: normalizedId,
        actorUserId: normalizedId,
        loginId: normalizedId,
        role: selectedRole,
        scopeLabel: 'Unauthenticated',
        module: 'Auth',
        action: 'DEMO_ACCOUNT_LOCKED',
        eventType: 'ACCOUNT_LOCKED',
        recordRef: normalizedId,
        outcome: 'DENIED',
        previousValue: 'active_login_attempts',
        updatedValue: `locked_after_${MAX_LOCKOUT_ATTEMPTS}_failures_for_15m`,
      });
      return {
        ok: false,
        code: 'ACCOUNT_LOCKED',
        message: `Account locked for 15 minutes after ${MAX_LOCKOUT_ATTEMPTS} consecutive failed sign-in attempts.`,
      };
    }

    return res;
  };

  const logoutDemo = useCallback(
    (notifyMsg?: string) => {
      const activeSession = session;
      if (activeSession) {
        auditService.appendEvent({
          actor: activeSession.fullName,
          actorUserId: activeSession.loginId,
          loginId: activeSession.loginId,
          role: activeSession.roleKey,
          scopeLabel: formatScopeLabel(activeSession.scope),
          module: 'Auth',
          action: 'DEMO_LOGOUT',
          eventType: 'LOGOUT',
          recordRef: activeSession.loginId,
          outcome: 'SUCCESS',
          sessionRef: activeSession.sessionRef,
          previousValue: 'active_session',
          updatedValue: 'signed_out',
        });
      }
      clearLastActivity();
      setSession(null);
      setRoleKeyState('CENTRAL_ADMIN');
      setActiveError(null);
      try {
        sessionStorage.removeItem(DEMO_SESSION_KEY);
      } catch {
        // ignore
      }
      if (notifyMsg) notify(notifyMsg);
    },
    [notify, session],
  );

  const expireSessionDemo = useCallback(
    (silent = false) => {
      // Capture and emit SESSION_EXPIRED while authenticated identity and sessionRef are still available
      const activeSession = session;
      if (activeSession) {
        auditService.appendEvent({
          actor: activeSession.fullName,
          actorUserId: activeSession.loginId,
          loginId: activeSession.loginId,
          role: activeSession.roleKey,
          scopeLabel: formatScopeLabel(activeSession.scope),
          module: 'Auth',
          action: 'DEMO_SESSION_EXPIRED',
          eventType: 'SESSION_EXPIRED',
          recordRef: activeSession.loginId,
          outcome: 'SUCCESS',
          sessionRef: activeSession.sessionRef,
          previousValue: 'active_session',
          updatedValue: 'expired',
        });
      }
      clearLastActivity();
      setSession(null);
      setRoleKeyState('CENTRAL_ADMIN');
      try {
        sessionStorage.removeItem(DEMO_SESSION_KEY);
      } catch {
        // ignore
      }
      if (!silent) {
        notify('Demo session expired due to inactivity timeout.');
      }
    },
    [notify, session],
  );

  const changePasswordDemo = useCallback(
    (currentPassword: string, newPassword: string): PasswordMutationResult => {
      if (!session) {
        return { ok: false, message: 'An active session is required to change your password.' };
      }
      const currentValid = verifyDemoPasscode(session.loginId, currentPassword);
      if (!currentValid) {
        auditService.appendEvent({
          actor: session.fullName,
          actorUserId: session.loginId,
          loginId: session.loginId,
          role: session.roleKey,
          scopeLabel: formatScopeLabel(session.scope),
          module: 'Auth',
          action: 'DEMO_PASSWORD_CHANGE_FAILED',
          eventType: 'PASSWORD_CHANGE',
          recordRef: session.loginId,
          outcome: 'FAILED',
          sessionRef: session.sessionRef,
          previousValue: 'current_passcode_mismatch',
          updatedValue: 'password_unchanged (credentials never logged)',
        });
        return { ok: false, message: 'Current demonstration password is incorrect.' };
      }
      if (!isStrongPassword(newPassword)) {
        return {
          ok: false,
          message:
            'New password must be at least 10 characters and include uppercase, lowercase, digit, and symbol.',
        };
      }
      if (newPassword === currentPassword) {
        return {
          ok: false,
          message: 'New password must differ from your current password.',
        };
      }

      setPrototypePasscodeOverride(session.loginId, newPassword);
      auditService.appendEvent({
        actor: session.fullName,
        actorUserId: session.loginId,
        loginId: session.loginId,
        role: session.roleKey,
        scopeLabel: formatScopeLabel(session.scope),
        module: 'Auth',
        action: 'DEMO_PASSWORD_CHANGE',
        eventType: 'PASSWORD_CHANGE',
        recordRef: session.loginId,
        outcome: 'SUCCESS',
        sessionRef: session.sessionRef,
        previousValue: 'password_unchanged',
        updatedValue: 'password_changed_in_memory (credentials never logged)',
      });
      notify('Prototype password updated in memory for this session (no real credentials changed).');
      return {
        ok: true,
        message: 'Prototype password updated in memory for this session.',
      };
    },
    [notify, session],
  );

  const resetPasswordDemo = useCallback(
    (rawLoginId: string, newPassword: string): PasswordMutationResult => {
      if (!isStrongPassword(newPassword)) {
        return {
          ok: false,
          message:
            'Password must be at least 10 characters with uppercase, lowercase, digit, and symbol.',
        };
      }
      const targetId = rawLoginId.trim().toLowerCase() || 'self-service-reset';
      const matched = targetId !== 'self-service-reset' ? setPrototypePasscodeOverride(targetId, newPassword) : false;

      auditService.appendEvent({
        actor: targetId !== 'self-service-reset' ? targetId : 'Password Recovery Flow',
        actorUserId: targetId,
        loginId: targetId !== 'self-service-reset' ? targetId : undefined,
        role: 'UNAUTHENTICATED',
        scopeLabel: 'Password Recovery',
        module: 'Auth',
        action: 'DEMO_PASSWORD_RESET',
        eventType: 'PASSWORD_RESET',
        recordRef: targetId,
        outcome: 'SUCCESS',
        previousValue: 'reset_requested',
        updatedValue: matched
          ? 'password_reset_in_memory (credentials never logged)'
          : 'password_reset_simulated (credentials never logged)',
      });
      notify('Simulated: Password reset complete (no real account modified).');
      return {
        ok: true,
        message: 'Password reset simulated successfully.',
      };
    },
    [notify],
  );

  // Hydration check + real inactivity tracking when session is active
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
        expireSessionDemo(false);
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
        expireSessionDemo(false);
      }
    }, 15_000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.clearInterval(intervalId);
    };
  }, [expireSessionDemo, session, sessionTimeoutMinutes]);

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

  // Apply theme to document element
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
        isCentralAdmin,
        loginDemo,
        logoutDemo,
        expireSessionDemo,
        changePasswordDemo,
        resetPasswordDemo,
        recordAuditDemo,
        auditLogs,
        isAuditLive,
        auditStreamStatus,
        sessionTimeoutMinutes,
        setSessionTimeoutMinutes,
        reportingPeriod,
        setReportingPeriod,
        roleKey: effectiveRoleKey,
        setPreviewRole,
        role,
        effectiveScope,
        isPreviewingOtherRole,
        hasPerm,
        canAccessRecord,
        users,
        setUsers,
        uploads,
        setUploads,
        complaints,
        setComplaints,
        solutions,
        setSolutions,
        notifications,
        setNotifications,
        unreadCount,
        pacsBank,
        setPacsBank,
        loanTypes,
        setLoanTypes,
        assets,
        setAssets,
        files,
        setFiles,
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

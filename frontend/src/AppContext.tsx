import React, { createContext, useContext, useMemo, useState } from 'react';
import {
  DEMO_ASSETS,
  DEMO_AUDIT_LOGS,
  DEMO_COMPLAINTS,
  DEMO_FILES,
  DEMO_LOAN_TYPES,
  DEMO_NOTIFICATIONS,
  DEMO_PACS_BANK,
  DEMO_SOLUTIONS,
  DEMO_UPLOADS,
  DEMO_USERS,
  ROLE_PROFILES,
} from './data/demoData';
import {
  authenticateDemoUser,
  DEMO_SESSION_KEY,
  DemoAuthResult,
  DemoAuthSession,
} from './data/demoAuth';
import {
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
  RoleKey,
  RoleProfile,
} from './types';

interface ToastItem {
  id: string;
  message: string;
}

function loadStoredSession(): DemoAuthSession | null {
  try {
    const raw = sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoAuthSession;
    if (!parsed?.loginId || !parsed?.roleKey || !ROLE_PROFILES[parsed.roleKey]) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface AppContextValue {
  session: DemoAuthSession | null;
  isCentralAdmin: boolean;
  loginDemo: (loginId: string, password: string, selectedRole: Exclude<RoleKey, 'OPERATOR_PREVIEW'>) => DemoAuthResult;
  logoutDemo: (notifyMsg?: string) => void;
  expireSessionDemo: () => void;
  recordAuditDemo: (entry: Omit<DemoAuditLog, 'id' | 'at'>) => void;
  auditLogs: DemoAuditLog[];
  roleKey: RoleKey;
  setPreviewRole: (k: RoleKey) => void;
  role: RoleProfile;
  isPreviewingOtherRole: boolean;
  hasPerm: (perm: string) => boolean;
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
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<DemoAuthSession | null>(() => loadStoredSession());
  const [roleKey, setRoleKeyState] = useState<RoleKey>(() => loadStoredSession()?.roleKey ?? 'CENTRAL_ADMIN');
  const [auditLogs, setAuditLogs] = useState<DemoAuditLog[]>(DEMO_AUDIT_LOGS);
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

  const isCentralAdmin = session?.roleKey === 'CENTRAL_ADMIN';
  const effectiveRoleKey: RoleKey = isCentralAdmin ? roleKey : (session?.roleKey ?? 'PACS_USER');
  const role = ROLE_PROFILES[effectiveRoleKey];
  const isPreviewingOtherRole = isCentralAdmin && effectiveRoleKey !== 'CENTRAL_ADMIN';
  const hasPerm = (perm: string) => role.permissions.includes(perm);
  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const notify = (msg: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message: msg }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  };

  const recordAuditDemo = (entry: Omit<DemoAuditLog, 'id' | 'at'>) => {
    const at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    setAuditLogs((prev) => [{ id: `au-${Date.now()}-${Math.random()}`, at, ...entry }, ...prev]);
  };

  const setPreviewRole = (next: RoleKey) => {
    // Only CENTRAL_ADMIN accounts may enter dashboard preview mode.
    if (!isCentralAdmin) return;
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
    const res = authenticateDemoUser(loginId, password, selectedRole);
    if (res.ok) {
      setSession(res.session);
      setRoleKeyState(res.session.roleKey);
      try {
        sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(res.session));
      } catch {
        // ignore storage restrictions
      }
      recordAuditDemo({
        actor: res.session.fullName,
        role: res.session.roleKey,
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        recordRef: res.session.loginId,
        outcome: 'SUCCESS',
        previousValue: 'signed_out',
        updatedValue: `role=${res.session.roleKey}`,
      });
      notify(`Signed in as ${res.session.fullName} (prototype demo session only).`);
    } else {
      recordAuditDemo({
        actor: loginId.trim() || 'anonymous',
        role: selectedRole,
        module: 'Auth',
        action:
          res.code === 'ROLE_MISMATCH'
            ? 'DEMO_ROLE_MISMATCH'
            : res.code === 'ACCOUNT_INACTIVE'
              ? 'DEMO_ACCOUNT_INACTIVE'
              : 'DEMO_LOGIN_FAILED',
        recordRef: loginId.trim() || 'empty',
        outcome: res.code === 'TEMP_FAILURE' ? 'FAILED' : 'DENIED',
        previousValue: 'signed_out',
        updatedValue: res.code,
      });
    }
    return res;
  };

  const logoutDemo = (notifyMsg?: string) => {
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Auth',
        action: 'DEMO_LOGOUT',
        recordRef: session.loginId,
        outcome: 'SUCCESS',
        previousValue: 'active_session',
        updatedValue: 'signed_out',
      });
    }
    setSession(null);
    setRoleKeyState('CENTRAL_ADMIN');
    try {
      sessionStorage.removeItem(DEMO_SESSION_KEY);
    } catch {
      // ignore
    }
    if (notifyMsg) notify(notifyMsg);
  };

  const expireSessionDemo = () => {
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Auth',
        action: 'DEMO_SESSION_EXPIRED',
        recordRef: session.loginId,
        outcome: 'SUCCESS',
        previousValue: 'active_session',
        updatedValue: 'expired',
      });
    }
    setSession(null);
    setRoleKeyState('CENTRAL_ADMIN');
    try {
      sessionStorage.removeItem(DEMO_SESSION_KEY);
    } catch {
      // ignore
    }
    notify('Demo session expired due to simulated inactivity timeout.');
  };

  return (
    <AppContext.Provider
      value={{
        session, isCentralAdmin, loginDemo, logoutDemo, expireSessionDemo,
        recordAuditDemo, auditLogs,
        roleKey: effectiveRoleKey, setPreviewRole, role, isPreviewingOtherRole, hasPerm,
        users, setUsers, uploads, setUploads, complaints, setComplaints,
        solutions, setSolutions, notifications, setNotifications, unreadCount,
        pacsBank, setPacsBank, loanTypes, setLoanTypes, assets, setAssets, files, setFiles,
        notify, toasts,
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

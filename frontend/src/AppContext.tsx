import React, { createContext, useContext, useMemo, useState } from 'react';
import {
  DEMO_ASSETS,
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
  loginDemo: (loginId: string, password: string) => DemoAuthResult;
  logoutDemo: (notifyMsg?: string) => void;
  expireSessionDemo: () => void;
  roleKey: RoleKey;
  setRoleKey: (k: RoleKey) => void;
  role: RoleProfile;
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
  const [roleKey, setRoleKey] = useState<RoleKey>(() => loadStoredSession()?.roleKey ?? 'CENTRAL_ADMIN');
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

  const role = ROLE_PROFILES[roleKey];
  const hasPerm = (perm: string) => role.permissions.includes(perm);
  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const notify = (msg: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message: msg }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  };

  const loginDemo = (loginId: string, password: string): DemoAuthResult => {
    const res = authenticateDemoUser(loginId, password);
    if (res.ok) {
      setSession(res.session);
      setRoleKey(res.session.roleKey);
      try {
        sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(res.session));
      } catch {
        // ignore storage restrictions
      }
      notify(`Signed in as ${res.session.fullName} (prototype demo session only).`);
    }
    return res;
  };

  const logoutDemo = (notifyMsg?: string) => {
    setSession(null);
    try {
      sessionStorage.removeItem(DEMO_SESSION_KEY);
    } catch {
      // ignore
    }
    if (notifyMsg) notify(notifyMsg);
  };

  const expireSessionDemo = () => {
    logoutDemo('Demo session expired due to simulated inactivity timeout.');
  };

  return (
    <AppContext.Provider
      value={{
        session, loginDemo, logoutDemo, expireSessionDemo,
        roleKey, setRoleKey, role, hasPerm,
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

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

interface AppContextValue {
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
  const [roleKey, setRoleKey] = useState<RoleKey>('CENTRAL_ADMIN');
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

  return (
    <AppContext.Provider
      value={{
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

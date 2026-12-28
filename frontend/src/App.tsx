import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './AppContext';
import { ROLE_PROFILES } from './data/demoData';
import { Layout } from './layouts/Layout';
import { NavKey } from './types';
import { ForgotPasswordPage, LoginPage, ProfileSecurityPage, ResetPasswordPage } from './features/auth/AuthPages';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { RolePreviewPage } from './features/dashboard/RolePreviewPage';
import { AdminControlCenterPage } from './features/admin/AdminControlCenterPage';
import { UsersPage } from './features/users/UsersPage';
import { UploadsPage } from './features/uploads/UploadsPage';
import { ComplaintsPage } from './features/complaints/ComplaintsPage';
import { SolutionsPage } from './features/solutions/SolutionsPage';
import { NotificationsPage } from './features/notifications/NotificationsPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { AttendancePage } from './features/attendance/AttendancePage';
import { PacsBankPage } from './features/pacs-bank/PacsBankPage';
import { LoansBanksPage } from './features/loans-banks/LoansBanksPage';
import { AssetsPage } from './features/assets/AssetsPage';
import { FilesPage } from './features/files/FilesPage';
import { AuditLogsPage, SettingsPage } from './features/settings/SettingsPages';
import {
  ConflictScanPage, ForbiddenPage, NotFoundPage, ServerErrorPage, SessionExpiredPage,
} from './features/system/SystemStatePages';

const DeniedTracker: React.FC<{ target: string }> = ({ target }) => {
  const { session, recordAuditDemo } = useApp();
  useEffect(() => {
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Route Guard',
        action: 'DEMO_UNAUTHORIZED_ROUTE',
        recordRef: target,
        outcome: 'DENIED',
        previousValue: 'authorized_only',
        updatedValue: '403_FORBIDDEN',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return (
    <Layout>
      <ForbiddenPage />
    </Layout>
  );
};

/**
 * Centralized default-deny prototype route guard.
 * Checks (1) authenticated session, (2) true role from session (never query params
 * or preview state), (3) required module nav access, and (4) explicit permission.
 */
const ProtectedShell: React.FC<{
  navKey?: NavKey;
  requireCentralAdmin?: boolean;
  requiredPerm?: string;
  children: React.ReactNode;
}> = ({ navKey, requireCentralAdmin, requiredPerm, children }) => {
  const { session, isCentralAdmin } = useApp();
  const location = useLocation();
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  const trueProfile = ROLE_PROFILES[session.roleKey];
  if (requireCentralAdmin && !isCentralAdmin) {
    return <DeniedTracker target={location.pathname} />;
  }
  if (navKey && !trueProfile.allowedNav.includes(navKey)) {
    return <DeniedTracker target={location.pathname} />;
  }
  if (requiredPerm && !trueProfile.permissions.includes(requiredPerm)) {
    return <DeniedTracker target={location.pathname} />;
  }
  return <Layout>{children}</Layout>;
};

const RootRedirect: React.FC = () => {
  const { session } = useApp();
  return <Navigate to={session ? '/dashboard' : '/login'} replace />;
};

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/" element={<RootRedirect />} />

          <Route path="/dashboard" element={<ProtectedShell navKey="dashboard"><DashboardPage /></ProtectedShell>} />
          <Route path="/admin" element={<ProtectedShell requireCentralAdmin requiredPerm="settings:configure"><AdminControlCenterPage /></ProtectedShell>} />
          <Route path="/role-preview" element={<ProtectedShell requireCentralAdmin><RolePreviewPage /></ProtectedShell>} />
          <Route path="/profile/security" element={<ProtectedShell><ProfileSecurityPage /></ProtectedShell>} />
          <Route path="/users" element={<ProtectedShell navKey="users" requiredPerm="users:view"><UsersPage /></ProtectedShell>} />
          <Route path="/uploads" element={<ProtectedShell navKey="uploads"><UploadsPage /></ProtectedShell>} />
          <Route path="/complaints" element={<ProtectedShell navKey="complaints"><ComplaintsPage /></ProtectedShell>} />
          <Route path="/solutions" element={<ProtectedShell navKey="solutions"><SolutionsPage /></ProtectedShell>} />
          <Route path="/notifications" element={<ProtectedShell navKey="notifications"><NotificationsPage /></ProtectedShell>} />
          <Route path="/reports" element={<ProtectedShell navKey="reports"><ReportsPage /></ProtectedShell>} />
          <Route path="/attendance" element={<ProtectedShell navKey="attendance"><AttendancePage /></ProtectedShell>} />
          <Route path="/pacs-bank-status" element={<ProtectedShell navKey="pacs-bank-status"><PacsBankPage /></ProtectedShell>} />
          <Route path="/loan-types" element={<ProtectedShell navKey="loans-banks"><LoansBanksPage /></ProtectedShell>} />
          <Route path="/bank-accounts" element={<ProtectedShell navKey="loans-banks"><LoansBanksPage /></ProtectedShell>} />
          <Route path="/assets" element={<ProtectedShell navKey="assets"><AssetsPage /></ProtectedShell>} />
          <Route path="/files" element={<ProtectedShell navKey="files"><FilesPage /></ProtectedShell>} />
          <Route path="/settings" element={<ProtectedShell navKey="settings" requiredPerm="settings:configure"><SettingsPage /></ProtectedShell>} />
          <Route path="/audit-logs" element={<ProtectedShell navKey="audit-logs" requiredPerm="audit:view"><AuditLogsPage /></ProtectedShell>} />

          <Route path="/states/403" element={<ProtectedShell><ForbiddenPage /></ProtectedShell>} />
          <Route path="/states/404" element={<ProtectedShell><NotFoundPage /></ProtectedShell>} />
          <Route path="/states/500" element={<ProtectedShell><ServerErrorPage /></ProtectedShell>} />
          <Route path="/states/session-expired" element={<ProtectedShell><SessionExpiredPage /></ProtectedShell>} />
          <Route path="/states/conflict" element={<ProtectedShell><ConflictScanPage /></ProtectedShell>} />
          <Route path="*" element={<ProtectedShell><NotFoundPage /></ProtectedShell>} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}

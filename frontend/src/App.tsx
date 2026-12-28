import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './AppContext';
import { Layout } from './layouts/Layout';
import { NavKey } from './types';
import { ForgotPasswordPage, LoginPage, ProfileSecurityPage, ResetPasswordPage } from './features/auth/AuthPages';
import { DashboardPage } from './features/dashboard/DashboardPage';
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

/**
 * Prototype-only route guard.
 * Prevents direct navigation to dashboards/modules without a demo session,
 * and renders 403 when navigating outside the active role's allowedNav.
 * Does NOT trust URL query parameters (e.g. ?role=...) to grant access.
 */
const ProtectedShell: React.FC<{ navKey?: NavKey; children: React.ReactNode }> = ({ navKey, children }) => {
  const { session, role } = useApp();
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  if (navKey && !role.allowedNav.includes(navKey)) {
    return (
      <Layout>
        <ForbiddenPage />
      </Layout>
    );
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
          <Route path="/profile/security" element={<ProtectedShell><ProfileSecurityPage /></ProtectedShell>} />
          <Route path="/users" element={<ProtectedShell navKey="users"><UsersPage /></ProtectedShell>} />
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
          <Route path="/settings" element={<ProtectedShell navKey="settings"><SettingsPage /></ProtectedShell>} />
          <Route path="/audit-logs" element={<ProtectedShell navKey="audit-logs"><AuditLogsPage /></ProtectedShell>} />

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

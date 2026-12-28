import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './AppContext';
import { Layout } from './components/Layout';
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

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => <Layout>{children}</Layout>;

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Shell><DashboardPage /></Shell>} />
          <Route path="/profile/security" element={<Shell><ProfileSecurityPage /></Shell>} />
          <Route path="/users" element={<Shell><UsersPage /></Shell>} />
          <Route path="/uploads" element={<Shell><UploadsPage /></Shell>} />
          <Route path="/complaints" element={<Shell><ComplaintsPage /></Shell>} />
          <Route path="/solutions" element={<Shell><SolutionsPage /></Shell>} />
          <Route path="/notifications" element={<Shell><NotificationsPage /></Shell>} />
          <Route path="/reports" element={<Shell><ReportsPage /></Shell>} />
          <Route path="/attendance" element={<Shell><AttendancePage /></Shell>} />
          <Route path="/pacs-bank-status" element={<Shell><PacsBankPage /></Shell>} />
          <Route path="/loan-types" element={<Shell><LoansBanksPage /></Shell>} />
          <Route path="/bank-accounts" element={<Shell><LoansBanksPage /></Shell>} />
          <Route path="/assets" element={<Shell><AssetsPage /></Shell>} />
          <Route path="/files" element={<Shell><FilesPage /></Shell>} />
          <Route path="/settings" element={<Shell><SettingsPage /></Shell>} />
          <Route path="/audit-logs" element={<Shell><AuditLogsPage /></Shell>} />
          <Route path="/states/403" element={<Shell><ForbiddenPage /></Shell>} />
          <Route path="/states/404" element={<Shell><NotFoundPage /></Shell>} />
          <Route path="/states/500" element={<Shell><ServerErrorPage /></Shell>} />
          <Route path="/states/session-expired" element={<Shell><SessionExpiredPage /></Shell>} />
          <Route path="/states/conflict" element={<Shell><ConflictScanPage /></Shell>} />
          <Route path="*" element={<Shell><NotFoundPage /></Shell>} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}

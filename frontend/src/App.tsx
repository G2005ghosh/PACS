import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './AppContext';
import { Layout } from './layouts/Layout';
import { NavKey } from './types';
import { ErrorBoundary, InnerRouteErrorBoundary } from './components/ErrorBoundary';
import { BackendStatusBar } from './components/UI';
import { validateSafeReturnUrl } from './utils/errorHandler';
import { getDashboardRouteForRole } from './constants/roles';
import { canAccessNav, hasPermission } from './utils/rbac';
import type { RoleKey } from './types';
import {
  ForgotPasswordPage,
  LoginPage,
  ProfileSecurityPage,
  ResetPasswordPage,
} from './features/auth/AuthPages';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { RolePreviewPage } from './features/dashboard/RolePreviewPage';
import { AdminControlCenterPage } from './features/admin/AdminControlCenterPage';
import { UsersPage } from './features/users/UsersPage';
import { UploadsPage } from './features/uploads/UploadsPage';
import { DataReviewPage } from './features/uploads/DataReviewPage';
import { ComplaintsPage } from './features/complaints/ComplaintsPage';
import { SolutionsPage } from './features/solutions/SolutionsPage';
import { NotificationsPage } from './features/notifications/NotificationsPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { AttendancePage } from './features/attendance/AttendancePage';
import { PacsBankPage } from './features/pacs-bank/PacsBankPage';
import { LoansBanksPage } from './features/loans-banks/LoansBanksPage';
import { AssetsPage } from './features/assets/AssetsPage';
import { FilesPage } from './features/files/FilesPage';
import { SettingsPage } from './features/settings/SettingsPages';
import { AuditLogsPage } from './features/audit/AuditLogsPage';
import {
  ConflictPage,
  ForbiddenPage,
  LockedScanPage,
  NetworkErrorPage,
  NotFoundPage,
  ServerErrorPage,
  SessionExpiredPage,
} from './features/system/SystemStatePages';

/**
 * Centralized default-deny route guard.
 * Authorizes strictly against backend-resolved identity, role, permissions, and scope.
 */
const ProtectedShell: React.FC<{
  navKey?: NavKey;
  requireCentralAdmin?: boolean;
  allowedRole?: RoleKey;
  requiredPerm?: string;
  children: React.ReactNode;
}> = ({ navKey, requireCentralAdmin, allowedRole, requiredPerm, children }) => {
  const { session, authUser, authLoading, isCentralAdmin, role, effectiveScope } = useApp();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="auth-page" role="status" aria-live="polite">
        <div className="auth-card" style={{ alignItems: 'center', textAlign: 'center', gap: 10 }}>
          <div className="login-spinner" aria-hidden="true" />
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>
            Verifying session...
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    const safeReturnUrl = validateSafeReturnUrl(`${location.pathname}${location.search}`);
    const loginTarget =
      safeReturnUrl && safeReturnUrl !== '/dashboard'
        ? `/login?returnUrl=${encodeURIComponent(safeReturnUrl)}`
        : '/login';
    return <Navigate to={loginTarget} replace />;
  }

  // Mandatory first-login password change gate (cannot be bypassed by navigating to business routes)
  if (
    authUser?.mustChangePassword === true &&
    location.pathname !== '/profile/security'
  ) {
    return <Navigate to="/profile/security#change-password" replace />;
  }

  // Prevent non-admin users from navigating to another role's dashboard route directly
  if (
    allowedRole &&
    session.roleKey !== allowedRole &&
    !(isCentralAdmin && session.roleKey === 'CENTRAL_ADMIN')
  ) {
    return (
      <Layout>
        <ForbiddenPage />
      </Layout>
    );
  }

  if (requireCentralAdmin && (!isCentralAdmin || session.roleKey !== 'CENTRAL_ADMIN')) {
    return (
      <Layout>
        <ForbiddenPage />
      </Layout>
    );
  }
  if (navKey && !canAccessNav(role, navKey, effectiveScope)) {
    return (
      <Layout>
        <ForbiddenPage />
      </Layout>
    );
  }
  if (requiredPerm && !hasPermission(role, requiredPerm, effectiveScope)) {
    return (
      <Layout>
        <ForbiddenPage />
      </Layout>
    );
  }

  return <Layout>{children}</Layout>;
};

const SystemStateShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session, backendHealth } = useApp();
  if (session) {
    return <Layout>{children}</Layout>;
  }
  return (
    <>
      <BackendStatusBar health={backendHealth} isAuthenticated={false} />
      <div className="auth-page">{children}</div>
    </>
  );
};

const DevGatedState: React.FC<{
  requiredStatus: 0 | 409 | 423 | 500;
  children: React.ReactNode;
}> = ({ requiredStatus, children }) => {
  const { devToolsEnabled, activeError } = useApp();
  const allowed = devToolsEnabled || activeError?.statusCode === requiredStatus;
  return <SystemStateShell>{allowed ? children : <NotFoundPage />}</SystemStateShell>;
};

const RoleDashboardRedirect: React.FC = () => {
  const { session, authUser, authLoading } = useApp();
  if (authLoading) {
    return (
      <div className="auth-page" role="status" aria-live="polite">
        <div className="auth-card" style={{ alignItems: 'center', textAlign: 'center', gap: 10 }}>
          <div className="login-spinner" aria-hidden="true" />
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>
            Verifying session...
          </div>
        </div>
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  if (authUser?.mustChangePassword === true) {
    return <Navigate to="/profile/security#change-password" replace />;
  }
  return <Navigate to={getDashboardRouteForRole(session.roleKey)} replace />;
};

const RootRedirect: React.FC = () => {
  const { session, authUser, authLoading } = useApp();
  if (authLoading) {
    return (
      <div className="auth-page" role="status" aria-live="polite">
        <div className="auth-card" style={{ alignItems: 'center', textAlign: 'center', gap: 10 }}>
          <div className="login-spinner" aria-hidden="true" />
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>
            Verifying session...
          </div>
        </div>
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  if (authUser?.mustChangePassword === true) {
    return <Navigate to="/profile/security#change-password" replace />;
  }
  return <Navigate to={getDashboardRouteForRole(session.roleKey)} replace />;
};

export default function App() {
  return (
    <ErrorBoundary tier="outer">
      <AppProvider>
        <BrowserRouter>
          <InnerRouteErrorBoundary>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/" element={<RootRedirect />} />

              <Route path="/dashboard" element={<RoleDashboardRedirect />} />
              <Route path="/dashboard/central-admin" element={<ProtectedShell navKey="dashboard" allowedRole="CENTRAL_ADMIN"><DashboardPage /></ProtectedShell>} />
              <Route path="/dashboard/society-admin" element={<ProtectedShell navKey="dashboard" allowedRole="SOCIETY_ADMIN"><DashboardPage /></ProtectedShell>} />
              <Route path="/dashboard/ceo-drc" element={<ProtectedShell navKey="dashboard" allowedRole="CEO_DRC"><DashboardPage /></ProtectedShell>} />
              <Route path="/dashboard/district" element={<ProtectedShell navKey="dashboard" allowedRole="DISTRICT_USER"><DashboardPage /></ProtectedShell>} />
              <Route path="/dashboard/pacs" element={<ProtectedShell navKey="dashboard" allowedRole="PACS_USER"><DashboardPage /></ProtectedShell>} />
              <Route path="/dashboard/ecourse" element={<ProtectedShell navKey="dashboard" allowedRole="ECOURSE_USER"><DashboardPage /></ProtectedShell>} />
              <Route path="/dashboard/authorized" element={<ProtectedShell navKey="dashboard" allowedRole="OTHER_USER"><DashboardPage /></ProtectedShell>} />
              <Route path="/role-preview" element={<ProtectedShell requireCentralAdmin><RolePreviewPage /></ProtectedShell>} />
              <Route path="/admin" element={<ProtectedShell requireCentralAdmin requiredPerm="settings:configure"><AdminControlCenterPage /></ProtectedShell>} />
              <Route path="/profile/security" element={<ProtectedShell><ProfileSecurityPage /></ProtectedShell>} />
              <Route path="/users" element={<ProtectedShell navKey="users" requiredPerm="users:view"><UsersPage /></ProtectedShell>} />
              <Route path="/uploads" element={<ProtectedShell navKey="uploads"><UploadsPage /></ProtectedShell>} />
              <Route path="/data-review" element={<ProtectedShell navKey="uploads"><DataReviewPage /></ProtectedShell>} />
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

              {/* Canonical System Error & State Routes */}
              <Route path="/401" element={<SystemStateShell><SessionExpiredPage /></SystemStateShell>} />
              <Route path="/states/401" element={<SystemStateShell><SessionExpiredPage /></SystemStateShell>} />

              <Route path="/403" element={<SystemStateShell><ForbiddenPage /></SystemStateShell>} />
              <Route path="/states/403" element={<SystemStateShell><ForbiddenPage /></SystemStateShell>} />

              <Route path="/404" element={<SystemStateShell><NotFoundPage /></SystemStateShell>} />
              <Route path="/states/404" element={<SystemStateShell><NotFoundPage /></SystemStateShell>} />

              <Route path="/session-expired" element={<SystemStateShell><SessionExpiredPage /></SystemStateShell>} />
              <Route path="/states/session-expired" element={<SystemStateShell><SessionExpiredPage /></SystemStateShell>} />

              <Route path="/500" element={<DevGatedState requiredStatus={500}><ServerErrorPage /></DevGatedState>} />
              <Route path="/states/500" element={<DevGatedState requiredStatus={500}><ServerErrorPage /></DevGatedState>} />

              <Route path="/conflict" element={<DevGatedState requiredStatus={409}><ConflictPage /></DevGatedState>} />
              <Route path="/states/conflict" element={<DevGatedState requiredStatus={409}><ConflictPage /></DevGatedState>} />

              <Route path="/locked" element={<DevGatedState requiredStatus={423}><LockedScanPage /></DevGatedState>} />
              <Route path="/states/locked" element={<DevGatedState requiredStatus={423}><LockedScanPage /></DevGatedState>} />

              <Route path="/network-error" element={<DevGatedState requiredStatus={0}><NetworkErrorPage /></DevGatedState>} />
              <Route path="/states/network-error" element={<DevGatedState requiredStatus={0}><NetworkErrorPage /></DevGatedState>} />

              <Route path="*" element={<SystemStateShell><NotFoundPage /></SystemStateShell>} />
            </Routes>
          </InnerRouteErrorBoundary>
        </BrowserRouter>
      </AppProvider>
    </ErrorBoundary>
  );
}

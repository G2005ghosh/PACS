import React, { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './AppContext';
import { ROLE_PROFILES } from './data/demoData';
import { Layout } from './layouts/Layout';
import { NavKey } from './types';
import { ErrorBoundary, InnerRouteErrorBoundary } from './components/ErrorBoundary';
import { validateSafeReturnUrl } from './utils/errorHandler';
import { canAccessNav, canPreviewRole, hasPermission } from './utils/rbac';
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

const DeniedTracker: React.FC<{ target: string }> = ({ target }) => {
  const { session, recordAuditDemo } = useApp();
  const loggedRef = useRef<string>('');

  useEffect(() => {
    if (!session) return;
    const dedupKey = `${target}:${session.loginId}:${session.sessionRef ?? ''}`;
    if (loggedRef.current === dedupKey) return;
    loggedRef.current = dedupKey;

    recordAuditDemo({
      actor: session.fullName,
      actorUserId: session.loginId,
      loginId: session.loginId,
      role: session.roleKey,
      eventType: 'ACCESS_DENIED',
      module: 'Route Guard',
      action: 'DEMO_UNAUTHORIZED_ROUTE',
      recordRef: target,
      outcome: 'DENIED',
      sessionRef: session.sessionRef,
      previousValue: 'authorized_only',
      updatedValue: '403_FORBIDDEN',
    });
  }, [recordAuditDemo, session, target]);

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
    const safeReturnUrl = validateSafeReturnUrl(`${location.pathname}${location.search}`);
    const loginTarget =
      safeReturnUrl && safeReturnUrl !== '/dashboard'
        ? `/login?returnUrl=${encodeURIComponent(safeReturnUrl)}`
        : '/login';
    return <Navigate to={loginTarget} replace />;
  }

  const trueProfile = ROLE_PROFILES[session.roleKey];
  const trueScope = session.scope ?? trueProfile.scope;
  if (requireCentralAdmin && (!isCentralAdmin || !canPreviewRole(session.roleKey))) {
    return <DeniedTracker target={location.pathname} />;
  }
  if (navKey && !canAccessNav(trueProfile, navKey, trueScope)) {
    return <DeniedTracker target={location.pathname} />;
  }
  if (requiredPerm && !hasPermission(trueProfile, requiredPerm, trueScope)) {
    return <DeniedTracker target={location.pathname} />;
  }

  return <Layout>{children}</Layout>;
};

const SystemStateShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session } = useApp();
  if (session) {
    return <Layout>{children}</Layout>;
  }
  return (
    <>
      <div className="demo-banner">
        <span>
          <span className="demo-banner-dot" aria-hidden="true" />
          BFMS PACS PROTOTYPE · DEMO DATA — NOT LIVE GOVERNMENT DATA
        </span>
      </div>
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

const RootRedirect: React.FC = () => {
  const { session } = useApp();
  return <Navigate to={session ? '/dashboard' : '/login'} replace />;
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

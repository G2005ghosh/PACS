import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckSquare,
  Clock,
  Eye,
  Flame,
  FolderKanban,
  GitCompareArrows,
  KeyRound,
  Landmark,
  Lock,
  MessageSquareWarning,
  Package,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { OFFICIAL_ROLE_NAMES, ROLE_PROFILES, formatScopeBadge } from '../../constants/roles';
import { analyticsApi, type AnalyticsOverviewDto } from '../../services/analyticsApi';
import {
  auditApi,
  type BackendAuditLogDto,
} from '../../services/auditApi';
import { rbacApi } from '../../services/rbacApi';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';
import { canAccessNav } from '../../utils/rbac';
import type { NavKey, RoleKey } from '../../types';
import {
  Badge,
  ChartCard,
  EmptyState,
  KpiCard,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PendingChartPlaceholder,
  SkeletonBlock,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

const ROLE_META: Record<RoleKey, { headline: string; summary: string }> = {
  CENTRAL_ADMIN: {
    headline: 'Central Administrator Command Dashboard',
    summary: 'Global oversight across societies, PACS, RBAC directory, security health, and system administration.',
  },
  SOCIETY_ADMIN: {
    headline: 'Society Administrator Dashboard',
    summary: 'Assigned cooperative society operations, child PACS compliance, bank mismatches, and verification queues.',
  },
  CEO_DRC: {
    headline: 'CEO / DRC Oversight Dashboard',
    summary: 'Supervisory view across assigned jurisdiction for escalated complaints, solution verification, and bottlenecks.',
  },
  DISTRICT_USER: {
    headline: 'District Operations Dashboard',
    summary: 'District-scoped coordination for PACS uploads, complaints, attendance, assets, and active files.',
  },
  PACS_USER: {
    headline: 'PACS Operations Dashboard',
    summary: 'Local PACS workspace for daily submissions, own complaints, masked bank accounts, files, and assets.',
  },
  ECOURSE_USER: {
    headline: 'e-Course Learner Dashboard',
    summary: 'Isolated training workspace strictly scoped to assigned e-courses and personal notifications.',
  },
  OTHER_USER: {
    headline: 'Authorized User Dashboard',
    summary: 'Permission-limited workspace strictly scoped to your backend-assigned jurisdiction and modules.',
  },
};

const MODULE_LINKS: {
  key: NavKey;
  label: string;
  to: string;
  icon: React.ReactNode;
  status: 'LIVE' | 'API PENDING' | 'QUERY API PENDING';
}[] = [
  { key: 'users', label: 'User Management', to: '/users', icon: <Users size={15} />, status: 'LIVE' },
  { key: 'uploads', label: 'Data Upload & Mgmt', to: '/uploads', icon: <Upload size={15} />, status: 'API PENDING' },
  { key: 'complaints', label: 'Complaint Management', to: '/complaints', icon: <MessageSquareWarning size={15} />, status: 'API PENDING' },
  { key: 'solutions', label: 'Solution Management', to: '/solutions', icon: <CheckSquare size={15} />, status: 'API PENDING' },
  { key: 'files', label: 'File Movement', to: '/files', icon: <FolderKanban size={15} />, status: 'API PENDING' },
  { key: 'attendance', label: 'Daily Attendance', to: '/attendance', icon: <CalendarCheck size={15} />, status: 'API PENDING' },
  { key: 'pacs-bank-status', label: 'PACS & Bank Status', to: '/pacs-bank-status', icon: <GitCompareArrows size={15} />, status: 'API PENDING' },
  { key: 'loans-banks', label: 'Loan Type & Bank Accts', to: '/loan-types', icon: <Landmark size={15} />, status: 'API PENDING' },
  { key: 'assets', label: 'Asset Inventory', to: '/assets', icon: <Package size={15} />, status: 'API PENDING' },
  { key: 'reports', label: 'Reports & Analytics', to: '/reports', icon: <BarChart3 size={15} />, status: 'API PENDING' },
  { key: 'notifications', label: 'Notifications', to: '/notifications', icon: <Bell size={15} />, status: 'API PENDING' },
  { key: 'settings', label: 'Settings & Masters', to: '/settings', icon: <Settings size={15} />, status: 'API PENDING' },
  { key: 'audit-logs', label: 'Audit Logs', to: '/audit-logs', icon: <ScrollText size={15} />, status: 'QUERY API PENDING' },
];

export const DashboardPage: React.FC = () => {
  const {
    session,
    authUser,
    role,
    roleKey,
    effectiveScope,
    isCentralAdmin,
    previewRoleKey,
    backendHealth,
    refreshBackendHealth,
    reportingPeriod,
  } = useApp();
  const navigate = useNavigate();
  const chart = useChartTheme();

  const isPreviewing = isCentralAdmin && previewRoleKey !== null && previewRoleKey !== 'CENTRAL_ADMIN';
  const displayRoleKey: RoleKey = isPreviewing ? previewRoleKey : roleKey;
  const displayProfile = isPreviewing ? ROLE_PROFILES[displayRoleKey] : role;
  const meta = ROLE_META[displayRoleKey];
  const scopeLabel = isPreviewing ? displayProfile.scopeBadge : formatScopeBadge(effectiveScope);

  const [rbacCounts, setRbacCounts] = useState<{
    users?: number;
    roles?: number;
    permissions?: number;
    loading: boolean;
    error?: string;
  }>({ loading: false });
  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [recentAudits, setRecentAudits] = useState<BackendAuditLogDto[]>([]);

  // Never fetch protected data under a previewed role identity — only load for the real authenticated role when not previewing.
  const loadRbacSummary = useCallback(async () => {
    if (isPreviewing || !canAccessNav(role, 'users', effectiveScope)) return;
    setRbacCounts((prev) => ({ ...prev, loading: true, error: undefined }));
    try {
      const [usersRes, rolesRes, permsRes, overviewRes, auditListRes] =
        await Promise.all([
          rbacApi.listUsers({ page: 1, limit: 1 }),
          isCentralAdmin ? rbacApi.listRoles({ page: 1, limit: 50 }) : Promise.resolve(null),
          isCentralAdmin ? rbacApi.listPermissions() : Promise.resolve(null),
          analyticsApi.getOverview({ days: 14 }).catch(() => null),
          isCentralAdmin ? auditApi.listAuditLogs({ page: 1, limit: 5 }).catch(() => null) : Promise.resolve(null),
        ]);
      setRbacCounts({
        users: usersRes.meta.total ?? usersRes.users.length,
        roles: rolesRes?.roles.length,
        permissions: permsRes?.length,
        loading: false,
      });
      setOverview(overviewRes);
      setRecentAudits(auditListRes?.logs ?? []);
    } catch {
      setRbacCounts({
        loading: false,
        error: 'Unable to load live directory counts from backend.',
      });
    }
  }, [isPreviewing, role, effectiveScope, isCentralAdmin]);

  useEffect(() => {
    void loadRbacSummary();
  }, [loadRbacSummary]);

  const authorizedModules = MODULE_LINKS.filter((m) =>
    isPreviewing
      ? displayProfile.allowedNav.includes(m.key)
      : canAccessNav(role, m.key, effectiveScope),
  );

  const renderRoleKpis = () => {
    if (displayRoleKey === 'CENTRAL_ADMIN') {
      return (
        <>
          <div className="kpi-grid cols-4" style={{ marginBottom: 14 }}>
            <KpiCard
              label="Total Societies"
              value="API Pending"
              meta="Active / Inactive · FR-082"
              icon={<Building2 size={18} />}
              onClick={() => navigate('/settings')}
            />
            <KpiCard
              label="Total PACS"
              value="API Pending"
              meta="Active / Inactive · Master API"
              icon={<Building2 size={18} />}
              onClick={() => navigate('/pacs-bank-status')}
            />
            <KpiCard
              label="Active Users (Live)"
              value={rbacCounts.loading ? '...' : (rbacCounts.users ?? '—')}
              meta="From GET /api/v1/users"
              icon={<Users size={18} />}
              onClick={() => navigate('/users')}
            />
            <KpiCard
              label="Roles / Permissions (Live)"
              value={
                rbacCounts.loading
                  ? '...'
                  : `${rbacCounts.roles ?? '—'} / ${rbacCounts.permissions ?? '—'}`
              }
              meta="Seeded in MongoDB Atlas"
              icon={<KeyRound size={18} />}
              onClick={() => navigate('/admin')}
            />
          </div>
          <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
            <KpiCard
              label="Data Uploads"
              value="API Pending"
              meta="Success / Rejected / Failed"
              icon={<Upload size={18} />}
              onClick={() => navigate('/uploads')}
            />
            <KpiCard
              label="Complaints"
              value="API Pending"
              meta="Total / Pending / Overdue"
              icon={<MessageSquareWarning size={18} />}
              onClick={() => navigate('/complaints')}
            />
            <KpiCard
              label="Daily Attendance"
              value="API N/A"
              meta="Sync pending (never shown as 0)"
              icon={<CalendarCheck size={18} />}
              onClick={() => navigate('/attendance')}
            />
            <KpiCard
              label="PACS & Bank Mismatches"
              value="API Pending"
              meta="Matched / Mismatch / Missing"
              icon={<GitCompareArrows size={18} />}
              onClick={() => navigate('/pacs-bank-status')}
            />
            <KpiCard
              label="Registered Assets"
              value="API Pending"
              meta="Active / Transferred / Disposed"
              icon={<Package size={18} />}
              onClick={() => navigate('/assets')}
            />
            <KpiCard
              label="File Movement"
              value="API Pending"
              meta="Pending / Overdue / Closed"
              icon={<FolderKanban size={18} />}
              onClick={() => navigate('/files')}
            />
            <KpiCard
              label="Solutions Pending"
              value="API Pending"
              meta="Verifier != Submitter queue"
              icon={<CheckSquare size={18} />}
              onClick={() => navigate('/solutions')}
            />
            <KpiCard
              label="Backend Readiness"
              value={backendHealth.status.toUpperCase()}
              meta={`DB: ${backendHealth.database ?? '—'} · Redis: ${backendHealth.redisSecurity ?? '—'}`}
              icon={<Lock size={18} />}
            />
          </div>
        </>
      );
    }

    if (displayRoleKey === 'SOCIETY_ADMIN') {
      return (
        <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
          <KpiCard label="Linked PACS" value="API Pending" meta="Active / Inactive in society" icon={<Building2 size={18} />} />
          <KpiCard label="Society Users" value="API Pending" meta="Scoped society accounts" icon={<Users size={18} />} />
          <KpiCard label="Society Uploads" value="API Pending" meta="Successful / Rejected" icon={<Upload size={18} />} />
          <KpiCard label="Society Complaints" value="API Pending" meta="Open / Overdue / Closed" icon={<MessageSquareWarning size={18} />} />
          <KpiCard label="Daily Attendance" value="API N/A" meta="Present / Absent / Missing" icon={<CalendarCheck size={18} />} />
          <KpiCard label="Bank Mismatches" value="API Pending" meta="Non-mutating comparison" icon={<GitCompareArrows size={18} />} />
          <KpiCard label="Society Assets" value="API Pending" meta="Total / Active" icon={<Package size={18} />} />
          <KpiCard label="Pending Society Files" value="API Pending" meta="Assigned to society" icon={<FolderKanban size={18} />} />
        </div>
      );
    }

    if (displayRoleKey === 'CEO_DRC') {
      return (
        <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
          <KpiCard label="Jurisdiction PACS" value="API Pending" meta="Assigned district(s)/societies" icon={<Building2 size={18} />} />
          <KpiCard label="Escalated / Overdue" value="API Pending" meta="Priority complaint queue" icon={<Flame size={18} />} />
          <KpiCard label="Verification Queue" value="API Pending" meta="Solutions awaiting review" icon={<CheckSquare size={18} />} />
          <KpiCard label="Attendance Sync" value="API N/A" meta="Rate & delayed units" icon={<CalendarCheck size={18} />} />
          <KpiCard label="Bank Mismatches" value="API Pending" meta="Awaiting verification" icon={<GitCompareArrows size={18} />} />
          <KpiCard label="Overdue File Bottlenecks" value="API Pending" meta="Files beyond SLA" icon={<FolderKanban size={18} />} />
          <KpiCard label="Jurisdiction Assets" value="API Pending" meta="Active under jurisdiction" icon={<Package size={18} />} />
        </div>
      );
    }

    if (displayRoleKey === 'DISTRICT_USER') {
      return (
        <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
          <KpiCard label="District PACS" value="API Pending" meta="Societies & PACS in district" icon={<Building2 size={18} />} />
          <KpiCard label="District Uploads" value="API Pending" meta="Success / Rejected / Dup" icon={<Upload size={18} />} />
          <KpiCard label="District Complaints" value="API Pending" meta="New / Assigned / Overdue" icon={<MessageSquareWarning size={18} />} />
          <KpiCard label="Daily Attendance" value="API N/A" meta="Present / Absent / Missing" icon={<CalendarCheck size={18} />} />
          <KpiCard label="Bank Mismatches" value="API Pending" meta="In district" icon={<GitCompareArrows size={18} />} />
          <KpiCard label="District Assets" value="API Pending" meta="Active / Transferred / Damaged" icon={<Package size={18} />} />
          <KpiCard label="District Files" value="API Pending" meta="Pending / Overdue" icon={<FolderKanban size={18} />} />
        </div>
      );
    }

    if (displayRoleKey === 'PACS_USER') {
      return (
        <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
          <KpiCard label="Own Complaints" value="API Pending" meta="Open / Overdue" icon={<MessageSquareWarning size={18} />} />
          <KpiCard label="Own Upload Batches" value="API Pending" meta="Completed / Correction needed" icon={<Upload size={18} />} />
          <KpiCard label="Masked Bank Accts" value="API Pending" meta="PRM-04 PACS-only masked" icon={<Landmark size={18} />} />
          <KpiCard label="Own Attendance" value="API N/A" meta="Awaiting attendance sync" icon={<CalendarCheck size={18} />} />
          <KpiCard label="Own Files & Assets" value="API Pending" meta="Linked to assigned PACS" icon={<Package size={18} />} />
        </div>
      );
    }

    if (displayRoleKey === 'ECOURSE_USER') {
      return (
        <div className="kpi-grid cols-3" style={{ marginBottom: 18 }}>
          <KpiCard label="Assigned Courses" value="API Pending" meta="COURSE_ONLY isolation" icon={<BookOpen size={18} />} />
          <KpiCard label="Course Progress" value="—" meta="Pending syllabus API" icon={<Clock size={18} />} />
          <KpiCard label="Personal Notifications" value="API Pending" meta="SELF scope only" icon={<Bell size={18} />} />
        </div>
      );
    }

    return (
      <div className="kpi-grid cols-3" style={{ marginBottom: 18 }}>
        <KpiCard label="Assigned Assets" value="API Pending" meta="Custom scope only" icon={<Package size={18} />} />
        <KpiCard label="File Movement" value="API Pending" meta="Inbox / In-Process" icon={<FolderKanban size={18} />} />
        <KpiCard label="Self Notifications" value="API Pending" meta="SELF scope only" icon={<Bell size={18} />} />
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        title={meta.headline}
        subtitle={`${meta.summary} · Reporting Period: ${reportingPeriod} · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Badge variant={isPreviewing ? 'warning' : 'info'}>
              {isPreviewing ? `PREVIEW: ${displayRoleKey}` : OFFICIAL_ROLE_NAMES[roleKey]}
            </Badge>
            {isCentralAdmin && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => navigate('/role-preview')}
              >
                <Eye size={14} /> Role Dashboard Preview
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void refreshBackendHealth();
                void loadRbacSummary();
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => navigate('/profile/security')}
            >
              <Lock size={14} /> Profile &amp; Sessions
            </button>
          </div>
        }
      />

      {rbacCounts.error && !isPreviewing && (
        <div style={{ marginBottom: 14 }}>
          <Notice variant="warning">{rbacCounts.error}</Notice>
        </div>
      )}

      {/* Quick Actions Bar (disabled during visual preview) */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)' }}>
            Quick Actions
          </div>
          <div className="quick-actions">
            {displayRoleKey === 'CENTRAL_ADMIN' && (
              <>
                <button type="button" className="btn btn-sm btn-primary" disabled={isPreviewing} onClick={() => navigate('/users')}>
                  <Users size={13} /> Manage Users
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing} onClick={() => navigate('/uploads')}>
                  <Upload size={13} /> Upload Data
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing} onClick={() => navigate('/pacs-bank-status')}>
                  <GitCompareArrows size={13} /> Compare PACS/Bank
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing} onClick={() => navigate('/audit-logs')}>
                  <ScrollText size={13} /> View Audit Logs
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing} onClick={() => navigate('/settings')}>
                  <Settings size={13} /> Master Settings
                </button>
              </>
            )}
            {displayRoleKey !== 'CENTRAL_ADMIN' && displayRoleKey !== 'ECOURSE_USER' && (
              <>
                <button type="button" className="btn btn-sm" disabled={isPreviewing}>
                  <Upload size={13} /> Upload Data
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing}>
                  <MessageSquareWarning size={13} /> Register Complaint
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing}>
                  <FolderKanban size={13} /> Forward File
                </button>
                <button type="button" className="btn btn-sm" disabled={isPreviewing}>
                  <BarChart3 size={13} /> Export Report
                </button>
              </>
            )}
            {displayRoleKey === 'ECOURSE_USER' && (
              <button type="button" className="btn btn-sm" disabled={isPreviewing}>
                <BookOpen size={13} /> Open Assigned Courses
              </button>
            )}
            {isPreviewing && <Badge variant="warning">Disabled in Preview</Badge>}
          </div>
        </div>
      </div>

      {/* Role-specific KPI Grid */}
      {renderRoleKpis()}

      {/* Analytics Chart Panels — §12.A: Users by Role, Active vs Inactive, User Registration Trend */}
      {displayRoleKey === 'CENTRAL_ADMIN' && !isPreviewing ? (
        <>
          <div className="grid-2" style={{ marginBottom: 18 }}>
            <ChartCard
              title="Users by Official Role"
              subtitle="Live aggregation from MongoDB Atlas"
              badge="LIVE"
              height={230}
            >
              {rbacCounts.loading ? (
                <SkeletonBlock rows={4} />
              ) : !overview || overview.users.byRole.length === 0 ? (
                <EmptyState title="No user distribution data" description="No users available in scope." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.users.byRole} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                    <XAxis dataKey="roleCode" tick={{ fill: chart.axisText, fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                    <Tooltip contentStyle={chart.tooltipStyle} />
                    <Bar dataKey="count" name="Users" fill={chart.primary} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Active vs. Inactive / Locked Users"
              subtitle="Account status distribution across authorized scope"
              badge="LIVE"
              height={230}
            >
              {rbacCounts.loading ? (
                <SkeletonBlock rows={4} />
              ) : !overview || overview.users.totalUsers === 0 ? (
                <EmptyState title="No user status data" description="No users available to chart." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[
                        { name: 'Active', value: overview.users.activeUsers, color: chart.emerald },
                        { name: 'Inactive / Locked', value: overview.users.inactiveOrLockedUsers, color: chart.warning },
                      ].filter((d) => d.value > 0)}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {[
                        { name: 'Active', value: overview.users.activeUsers, color: chart.emerald },
                        { name: 'Inactive / Locked', value: overview.users.inactiveOrLockedUsers, color: chart.warning },
                      ]
                        .filter((d) => d.value > 0)
                        .map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                    </Pie>
                    <Tooltip contentStyle={chart.tooltipStyle} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div style={{ marginBottom: 18 }}>
            <ChartCard
              title="User Registration Trend (IST)"
              subtitle="Accounts created in the last 14 days"
              badge="LIVE"
              height={210}
            >
              {rbacCounts.loading ? (
                <SkeletonBlock rows={4} />
              ) : !overview || overview.users.creationTrend.length === 0 ? (
                <EmptyState title="No registrations in window" description="Create users in User Management to populate this trend." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.users.creationTrend} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                    <XAxis dataKey="date" tick={{ fill: chart.axisText, fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                    <Tooltip contentStyle={chart.tooltipStyle} />
                    <Bar dataKey="count" name="Users Created" fill={chart.emerald} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </>
      ) : (
        <div className="grid-2" style={{ marginBottom: 18 }}>
          <ChartCard
            title={
              displayRoleKey === 'ECOURSE_USER'
                ? 'Course Completion Progress'
                : displayRoleKey === 'PACS_USER'
                  ? 'Submission & Complaint Status'
                  : 'District / Unit Performance Overview'
            }
            subtitle="Structured analytics panel awaiting live backend aggregation"
            badge="API PENDING"
            height={230}
          >
            <PendingChartPlaceholder
              endpointHint={
                displayRoleKey === 'ECOURSE_USER'
                  ? 'GET /api/v1/ecourse/progress'
                  : 'GET /api/v1/dashboard/performance'
              }
            />
          </ChartCard>

          <ChartCard
            title={
              displayRoleKey === 'ECOURSE_USER'
                ? 'Recent Learning Activity'
                : 'Complaint Trend (Opened vs. Resolved)'
            }
            subtitle={`Selected period: ${reportingPeriod}`}
            badge="API PENDING"
            height={230}
          >
            <PendingChartPlaceholder
              endpointHint={
                displayRoleKey === 'ECOURSE_USER'
                  ? 'GET /api/v1/ecourse/activity'
                  : 'GET /api/v1/dashboard/complaint-trend'
              }
            />
          </ChartCard>
        </div>
      )}

      {/* Pending Work Table & Recent Activity Panel */}
      <div className="grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                {displayRoleKey === 'ECOURSE_USER' ? 'Assigned Courses' : 'Top Overdue & Pending Work'}
              </h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                {displayRoleKey === 'ECOURSE_USER'
                  ? 'Strictly isolated course assignments'
                  : 'Complaints, files & rejected upload rows requiring attention'}
              </div>
            </div>
            <ModuleStatusBadge status="API PENDING" />
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ref ID</th>
                  <th>Type</th>
                  <th>Subject / Unit</th>
                  <th>Due Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      title="No pending work records loaded"
                      description="This panel will display live authorized items once GET /api/v1/dashboard/pending-work is implemented."
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                {displayRoleKey === 'CENTRAL_ADMIN' ? 'Recent Audit & Security Activity' : 'Recent Notifications'}
              </h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                {displayRoleKey === 'CENTRAL_ADMIN'
                  ? 'MongoDB Atlas audit writes are live; query endpoint pending'
                  : 'Scoped workflow alerts and updates'}
              </div>
            </div>
            <ModuleStatusBadge
              status={
                displayRoleKey === 'CENTRAL_ADMIN' && !isPreviewing
                  ? 'LIVE'
                  : 'API PENDING'
              }
            />
          </div>
          {displayRoleKey === 'CENTRAL_ADMIN' && !isPreviewing && recentAudits.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp (IST)</th>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {recentAudits.map((ev) => (
                    <tr key={ev.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        {formatAuditTimestampDisplay(ev.createdAt).displayDateTime}
                      </td>
                      <td><code>{ev.action}</code></td>
                      <td>{ev.actorLoginId ?? 'anonymous'}</td>
                      <td><Badge variant={statusVariant(ev.outcome)}>{ev.outcome}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp (IST)</th>
                    <th>Event</th>
                    <th>Actor / Source</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td colSpan={4}>
                      <EmptyState
                        title={
                          displayRoleKey === 'CENTRAL_ADMIN'
                            ? 'No recent audit events loaded'
                            : 'No notifications loaded'
                        }
                        description={
                          displayRoleKey === 'CENTRAL_ADMIN'
                            ? 'Events appear here as live authentication and RBAC actions occur.'
                            : 'Notifications will appear once GET /api/v1/notifications is implemented.'
                        }
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Authorized Modules & Real Session Identity */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Authorized Modules ({authorizedModules.length})</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                {isPreviewing
                  ? `Modules allowed by ${displayRoleKey} template (read-only preview)`
                  : 'Strictly gated by backend-resolved role and permissions'}
              </div>
            </div>
            <ModuleStatusBadge status={isPreviewing ? 'EMPTY' : 'LIVE'} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
            {authorizedModules.map((mod) => (
              <button
                key={mod.key}
                type="button"
                className="btn"
                disabled={isPreviewing}
                onClick={() => navigate(mod.to)}
                style={{
                  justifyContent: 'space-between',
                  padding: '9px 12px',
                  height: 'auto',
                  textAlign: 'left',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  {mod.icon}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {mod.label}
                  </span>
                </span>
                <ArrowRight size={14} />
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Real Authenticated Session Identity</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Always reflects <code>GET /api/v1/auth/me</code> (never altered by preview)
              </div>
            </div>
            <Badge variant="success">AUTHENTICATED</Badge>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <div><strong>Login ID:</strong> {session?.loginId ?? '—'}</div>
            <div><strong>Full Name:</strong> {authUser?.fullName ?? session?.fullName ?? '—'}</div>
            <div><strong>Real Role:</strong> <code>{session?.roleKey ?? '—'}</code></div>
            <div><strong>Real Data Scope:</strong> {formatScopeBadge(effectiveScope)}</div>
            <div><strong>Account Status:</strong> {authUser?.status ?? 'ACTIVE'}</div>
            <div>
              <strong>Dependencies:</strong> DB <code>{backendHealth.database ?? '—'}</code> · Redis Security{' '}
              <code>{backendHealth.redisSecurity ?? '—'}</code> · Redis Queue{' '}
              <code>{backendHealth.redisQueue ?? '—'}</code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

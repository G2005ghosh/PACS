import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Database,
  Eye,
  KeyRound,
  Lock,
  RefreshCw,
  ScrollText,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { ApiClientError } from '../../services/apiClient';
import { analyticsApi, type AnalyticsOverviewDto } from '../../services/analyticsApi';
import {
  auditApi,
  type BackendAuditAnalyticsDto,
  type BackendAuditLogDto,
  type BackendAuditSummaryDto,
} from '../../services/auditApi';
import {
  rbacApi,
  type BackendPermissionDto,
  type BackendRoleDto,
} from '../../services/rbacApi';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';
import {
  Badge,
  ChartCard,
  EmptyState,
  KpiCard,
  LiveStatusBadge,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  SkeletonBlock,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

const WINDOW_OPTIONS = [7, 14, 30, 90] as const;

export const AdminControlCenterPage: React.FC = () => {
  const {
    session,
    authUser,
    backendHealth,
    refreshBackendHealth,
    sessionTimeoutMinutes,
    reportingPeriod,
  } = useApp();
  const navigate = useNavigate();
  const chart = useChartTheme();

  const [days, setDays] = useState<number>(14);
  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [auditAnalytics, setAuditAnalytics] = useState<BackendAuditAnalyticsDto | null>(null);
  const [auditSummary, setAuditSummary] = useState<BackendAuditSummaryDto | null>(null);
  const [recentAudits, setRecentAudits] = useState<BackendAuditLogDto[]>([]);
  const [roles, setRoles] = useState<BackendRoleDto[]>([]);
  const [permissions, setPermissions] = useState<BackendPermissionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [overviewRes, auditAnalyticsRes, auditSummaryRes, auditListRes, rolesRes, permsRes] =
        await Promise.all([
          analyticsApi.getOverview({ days }),
          auditApi.getAnalytics({ days }),
          auditApi.getSummary(),
          auditApi.listAuditLogs({ page: 1, limit: 8 }),
          rbacApi.listRoles({ page: 1, limit: 50 }),
          rbacApi.listPermissions(),
        ]);
      setOverview(overviewRes);
      setAuditAnalytics(auditAnalyticsRes);
      setAuditSummary(auditSummaryRes);
      setRecentAudits(auditListRes.logs);
      setRoles(rolesRes.roles);
      setPermissions(permsRes);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load live governance analytics from backend.',
      );
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const sessionPieData = useMemo(() => {
    if (!overview) return [];
    return [
      { name: 'Active', value: overview.sessions.activeSessions, color: chart.primary },
      { name: 'Revoked', value: overview.sessions.revokedSessions, color: chart.danger },
      { name: 'Expired', value: overview.sessions.expiredSessions, color: chart.neutral },
    ].filter((d) => d.value > 0);
  }, [overview, chart.primary, chart.danger, chart.neutral]);

  const deniedChartData = useMemo(() => {
    if (!auditAnalytics) return [];
    return auditAnalytics.deniedByModuleAction.map((d) => ({
      label: `${d.module}:${d.action}`,
      count: d.count,
    }));
  }, [auditAnalytics]);

  const configChecks = [
    {
      label: 'Database Readiness',
      value: backendHealth.database === 'up' ? 'Connected (MongoDB Atlas)' : 'Unavailable / Checking',
      status: backendHealth.database === 'up' ? 'ACTIVE' : 'UNAVAILABLE',
    },
    {
      label: 'Security Redis (Rate Limit & Cache)',
      value: backendHealth.redisSecurity === 'up' ? 'Connected' : 'Unavailable / Checking',
      status: backendHealth.redisSecurity === 'up' ? 'ACTIVE' : 'UNAVAILABLE',
    },
    {
      label: 'Queue Redis (BullMQ)',
      value: backendHealth.redisQueue === 'up' ? 'Connected' : 'Unavailable / Checking',
      status: backendHealth.redisQueue === 'up' ? 'ACTIVE' : 'UNAVAILABLE',
    },
    {
      label: 'Session Inactivity Timeout (Client)',
      value: `${sessionTimeoutMinutes} min inactivity`,
      status: 'CONFIGURED',
    },
    {
      label: 'Active Reporting Period (Display)',
      value: reportingPeriod,
      status: 'CONFIGURED',
    },
  ];

  return (
    <div>
      <PageHeader
        title="Admin Control Center"
        subtitle="CENTRAL_ADMIN ONLY · Live MongoDB Atlas governance analytics, RBAC directory & security oversight"
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="select"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              aria-label="Analytics date window"
            >
              {WINDOW_OPTIONS.map((w) => (
                <option key={w} value={w}>Last {w} days (IST)</option>
              ))}
            </select>
            <ModuleStatusBadge status={loading ? 'EMPTY' : errorMsg ? 'UNAVAILABLE' : 'LIVE'} />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => navigate('/role-preview')}
            >
              <Eye size={14} /> Role Preview
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void refreshBackendHealth();
                void loadData();
              }}
              disabled={loading}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => navigate('/users')}
            >
              <Users size={14} /> Manage Users
            </button>
          </div>
        }
      />

      {errorMsg && (
        <div style={{ marginBottom: 16 }}>
          <Notice variant="danger">{errorMsg}</Notice>
        </div>
      )}

      {/* 5-KPI Row */}
      <div className="kpi-grid cols-5" style={{ marginBottom: 20 }}>
        <KpiCard
          label="Total Users (Live)"
          value={loading ? '...' : overview ? overview.users.totalUsers : '—'}
          meta={
            overview
              ? `${overview.users.activeUsers} active · ${overview.users.inactiveOrLockedUsers} inactive/locked`
              : 'MongoDB Atlas aggregation'
          }
          icon={<Users size={18} />}
          onClick={() => navigate('/users')}
        />
        <KpiCard
          label="Security Alerts (Live)"
          value={loading ? '...' : auditSummary ? auditSummary.deniedOrFailedCount : '—'}
          meta={auditSummary ? `${auditSummary.totalEvents} total audit events` : 'Audit summary'}
          icon={<ShieldAlert size={18} />}
          onClick={() => navigate('/audit-logs')}
        />
        <KpiCard
          label="Official Roles"
          value={loading ? '...' : roles.length}
          meta="From /api/v1/roles"
          icon={<ShieldCheck size={18} />}
          onClick={() => navigate('/settings')}
        />
        <KpiCard
          label="Permissions"
          value={loading ? '...' : permissions.length}
          meta="From /api/v1/permissions"
          icon={<KeyRound size={18} />}
        />
        <KpiCard
          label="Active Sessions"
          value={loading ? '...' : overview ? overview.sessions.activeSessions : '—'}
          meta={overview ? `${overview.sessions.revokedSessions} revoked` : 'Live session store'}
          icon={<Lock size={18} />}
          onClick={() => navigate('/profile/security')}
        />
      </div>

      {/* Row 1: Administration Analytics — Role Distribution & Session Summary */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <ChartCard
          title="Users by Official Role"
          subtitle="Live aggregation from GET /api/v1/analytics/overview"
          badge="LIVE"
          height={240}
        >
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : !overview || overview.users.byRole.length === 0 ? (
            <EmptyState title="No user data" description="No active users found in scope." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.users.byRole} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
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
          title="Session Activity & Revocation Summary"
          subtitle="Live aggregation from MongoDB Atlas sessions"
          badge="LIVE"
          height={240}
        >
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : sessionPieData.length === 0 ? (
            <EmptyState title="No session records" description="No session documents available." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={sessionPieData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3}>
                  {sessionPieData.map((entry) => (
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

      {/* Row 2: Security Overview — Auth Trend & Denied/Failed Breakdown */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <ChartCard
          title="Authentication Success vs. Failure Trend (IST)"
          subtitle={`Last ${days} days from audit_logs`}
          badge="LIVE"
          height={240}
        >
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : !auditAnalytics || auditAnalytics.authTrend.length === 0 ? (
            <EmptyState title="No auth events in window" description="Try expanding the date range." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={auditAnalytics.authTrend} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                <XAxis dataKey="date" tick={{ fill: chart.axisText, fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                <Tooltip contentStyle={chart.tooltipStyle} />
                <Legend />
                <Line type="monotone" dataKey="success" name="Success" stroke={chart.emerald} strokeWidth={2} />
                <Line type="monotone" dataKey="failed" name="Failed / Denied" stroke={chart.danger} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Denied / Failed Events by Module & Action"
          subtitle="Security monitoring from audit_logs"
          badge="LIVE"
          height={240}
        >
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : deniedChartData.length === 0 ? (
            <EmptyState title="No denied/failed events" description="No denied or failed events recorded in this date window." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deniedChartData} layout="vertical" margin={{ top: 8, right: 16, left: 20, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                <XAxis type="number" allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                <YAxis type="category" dataKey="label" width={140} tick={{ fill: chart.axisText, fontSize: 10 }} />
                <Tooltip contentStyle={chart.tooltipStyle} />
                <Bar dataKey="count" name="Events" fill={chart.danger} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Infrastructure & Recent Audit Table */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Live Infrastructure &amp; Session Controls</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                From <code>/api/v1/health/ready</code> and authenticated session context
              </div>
            </div>
            <LiveStatusBadge
              status={
                backendHealth.status === 'ready'
                  ? 'LIVE'
                  : backendHealth.status === 'offline'
                    ? 'ERROR'
                    : 'DISCONNECTED'
              }
              label={backendHealth.status.toUpperCase()}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {configChecks.map((item) => (
              <div
                key={item.label}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-alt)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                    {item.label}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>{item.value}</div>
                </div>
                <Badge variant={statusVariant(item.status)}>{item.status}</Badge>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 8, alignItems: 'center' }}>
            <Lock size={13} />
            <span>
              Signed in as <strong>{session?.loginId ?? 'unknown'}</strong> (
              {authUser?.roleCode ?? session?.roleKey})
            </span>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Recent Security &amp; Administrative Events</h3>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Live stream from MongoDB Atlas <code>audit_logs</code> (IST display)
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/audit-logs')}>
              <ScrollText size={13} /> View All
            </button>
          </div>
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : recentAudits.length === 0 ? (
            <EmptyState title="No audit events returned" description="No recent audit events found." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Time (IST)</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {recentAudits.map((ev) => (
                    <tr key={ev.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        {formatAuditTimestampDisplay(ev.createdAt).displayDateTime}
                      </td>
                      <td>{ev.actorLoginId ?? 'anonymous'}</td>
                      <td><code>{ev.action}</code></td>
                      <td><Badge variant={statusVariant(ev.outcome)}>{ev.outcome}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-header">
          <div>
            <h3 className="card-title">Official Role Catalog (Live)</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
              Backend-seeded RBAC roles from MongoDB Atlas
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/settings')}>
            <Settings size={14} /> Settings &amp; Masters
          </button>
        </div>
        {loading ? (
          <SkeletonBlock rows={5} />
        ) : roles.length === 0 ? (
          <EmptyState title="No roles found" description="Seeded roles are unavailable from the backend." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Role Code</th>
                  <th>Name</th>
                  <th>Default Scope</th>
                  <th>Permissions</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td><code>{r.code}</code></td>
                    <td>{r.name}</td>
                    <td><Badge variant="info">{r.defaultScopeType}</Badge></td>
                    <td>{r.permissionCodes.length}</td>
                    <td>
                      <Badge variant={statusVariant(r.isActive ? 'ACTIVE' : 'INACTIVE')}>
                        {r.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Database size={16} />
            <h3 className="card-title">Connected Runtime Summary</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-soft)' }}>
            <Server size={13} />
            <span>
              Checked:{' '}
              {backendHealth.checkedAt
                ? new Date(backendHealth.checkedAt).toLocaleTimeString('en-IN')
                : 'Pending'}
            </span>
          </div>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          All charts and counts marked <code>LIVE</code> above are computed dynamically from MongoDB Atlas aggregation pipelines. Business modules (uploads, complaints, attendance, loans, assets, files) retain honest <code>API PENDING</code> states until implemented.
        </div>
      </div>
    </div>
  );
};

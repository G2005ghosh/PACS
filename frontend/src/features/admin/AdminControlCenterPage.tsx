import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  ShieldCheck,
  Users,
  ShieldAlert,
  ScrollText,
  Settings,
  Building2,
  Eye,
  KeyRound,
  Lock,
  Clock,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_DEPARTMENTS, DEMO_DISTRICTS, DEMO_SOCIETIES } from '../../data/demoData';
import { inferAuditEventType } from '../../services/auditService';
import { formatAuditTimestampDisplay, type TimestampStatus } from '../../utils/dateTime';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  EmptyState,
  KpiCard,
  LiveStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
  PendingTag,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

const PAGE_SIZE = 5;

function timestampBadgeVariant(
  status: TimestampStatus,
): 'success' | 'neutral' | 'warning' | 'danger' {
  switch (status) {
    case 'CANONICAL':
      return 'success';
    case 'LEGACY_LOCAL':
      return 'neutral';
    case 'MISSING':
      return 'warning';
    case 'INVALID':
      return 'danger';
  }
}

export const AdminControlCenterPage: React.FC = () => {
  const {
    users,
    auditLogs,
    auditStreamStatus,
    sessionTimeoutMinutes,
    reportingPeriod,
  } = useApp();
  const navigate = useNavigate();
  const chart = useChartTheme();
  const [activityPage, setActivityPage] = useState(1);

  const activeUsers = users.filter((u) => u.status === 'ACTIVE').length;
  const inactiveUsers = users.length - activeUsers;
  const securityAlerts = useMemo(
    () => auditLogs.filter((l) => l.outcome === 'DENIED' || l.outcome === 'FAILED'),
    [auditLogs],
  );

  const roleDist = useMemo(() => {
    const map: Record<string, number> = {};
    users.forEach((u) => {
      map[u.role] = (map[u.role] || 0) + 1;
    });
    return Object.entries(map).map(([role, count]) => ({
      role: role.replace('Administrator', 'Admin'),
      count,
    }));
  }, [users]);

  const totalPages = Math.max(1, Math.ceil(auditLogs.length / PAGE_SIZE));
  const safePage = Math.min(activityPage, totalPages);

  const pagedLogs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return auditLogs.slice(start, start + PAGE_SIZE);
  }, [auditLogs, safePage]);

  const configChecks = [
    {
      label: 'Session Inactivity Timeout',
      value: `${sessionTimeoutMinutes} min inactivity (configurable in Settings)`,
      status: 'CONFIGURED',
    },
    {
      label: 'Active Reporting Period (FR-084)',
      value: reportingPeriod,
      status: 'CONFIGURED',
    },
    {
      label: 'Append-Only Audit DB Role (SEC-02)',
      value: 'find + insert only (target prod)',
      status: 'PLANNED',
    },
    {
      label: 'Bank Account Encryption (SEC-01)',
      value: 'AES-256-GCM + AAD (target prod)',
      status: 'PLANNED',
    },
    {
      label: 'Step-Up MFA for Sensitive Actions',
      value: 'Policy awaiting UQ-10 approval',
      status: 'PENDING',
    },
    {
      label: 'MongoDB Atlas Production Tier',
      value: 'Awaiting ADR-01 / ADR-02 sign-off',
      status: 'PENDING',
    },
  ];

  return (
    <>
      <PageHeader
        title="Admin Control Center"
        subtitle="CENTRAL_ADMIN ONLY · Governance, RBAC, live security alerts & audit oversight"
        actions={
          <>
            <DemoDataBanner />
            <LiveStatusBadge status={auditStreamStatus} />
            <button type="button" className="btn btn-sm" onClick={() => navigate('/users')}>
              <Users size={14} /> Manage Users
            </button>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/settings')}>
              <Settings size={14} /> Settings &amp; Masters
            </button>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/audit-logs')}>
              <ScrollText size={14} /> Audit Logs
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/role-preview')}>
              <Eye size={14} /> Role Preview
            </button>
          </>
        }
      />

      <Notice variant="warning">
        <strong>Prototype Security Boundary:</strong> Client-side route guards and confirmation modals are UX demonstrations only and are <strong>not</strong> production security controls. Production admin APIs require server-side Express RBAC, scope validation, CSRF, rate limiting, and step-up MFA (pending approved policy).
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard
          label="Total Users"
          value={users.length}
          meta={`${activeUsers} active · ${inactiveUsers} inactive/locked`}
          icon={<Users size={18} />}
          accent={chart.teal}
          onClick={() => navigate('/users')}
        />
        <KpiCard
          label="Security Alerts"
          value={securityAlerts.length}
          meta="Live denied / failed events"
          icon={<ShieldAlert size={18} />}
          accent={chart.danger}
          onClick={() => navigate('/audit-logs')}
        />
        <KpiCard
          label="Master Entities"
          value={DEMO_DISTRICTS.length + DEMO_SOCIETIES.length + DEMO_DEPARTMENTS.length}
          meta={`${DEMO_DISTRICTS.length} dist · ${DEMO_SOCIETIES.length} soc · ${DEMO_DEPARTMENTS.length} dept`}
          icon={<Building2 size={18} />}
          accent={chart.emerald}
          onClick={() => navigate('/settings')}
        />
        <KpiCard
          label="Live Audit Events"
          value={auditLogs.length}
          meta="Browser-local read-only stream"
          icon={<ScrollText size={18} />}
          accent={chart.primary}
          onClick={() => navigate('/audit-logs')}
        />
        <KpiCard
          label="Session Policy"
          value={`${sessionTimeoutMinutes}m`}
          meta={`${reportingPeriod} · Default Deny RBAC`}
          icon={<Clock size={18} />}
          accent={chart.gold}
          onClick={() => navigate('/settings')}
        />
      </div>

      <div className="grid-2">
        <ChartCard title="User Distribution by Role" subtitle="Live demo directory" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={roleDist} layout="vertical" margin={{ left: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} />
              <YAxis type="category" dataKey="role" width={125} tick={{ fill: chart.axisText, fontSize: 11.5 }} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Bar dataKey="count" name="Accounts" fill={chart.emerald} radius={[0, 5, 5, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Organizational Footprint" subtitle="Societies & PACS by District" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={DEMO_DISTRICTS}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="name" tick={{ fill: chart.axisText, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
              <Bar dataKey="societies" name="Societies" fill={chart.primary} radius={[4, 4, 0, 0]} isAnimationActive />
              <Bar dataKey="pacs" name="PACS" fill={chart.emerald} radius={[4, 4, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              <ShieldAlert size={15} style={{ verticalAlign: 'middle' }} /> Security Alerts &amp; Denied Attempts
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <LiveStatusBadge status={auditStreamStatus} label={auditStreamStatus} />
              <button type="button" className="btn btn-sm" onClick={() => navigate('/audit-logs')}>
                Open Audit Logs
              </button>
            </div>
          </div>

          {securityAlerts.length === 0 ? (
            <EmptyState
              title="No denied or failed security events yet"
              description="Failed logins, 5x lockouts, and 403 access denials emitted in this browser session will stream here automatically."
            />
          ) : (
            <>
              <div className="table-wrap desktop-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Timestamp (IST)</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Ref</th>
                      <th>Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {securityAlerts.slice(0, 5).map((l) => {
                      const display = formatAuditTimestampDisplay(l);
                      return (
                        <tr key={l.id}>
                          <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                            <div>{display.displayDateTime}</div>
                            {!display.isCanonical && display.statusLabel && (
                              <div style={{ marginTop: 2 }}>
                                <Badge variant={timestampBadgeVariant(display.status)}>
                                  {display.statusLabel}
                                </Badge>
                              </div>
                            )}
                          </td>
                          <td>
                            <strong>{l.actor}</strong>
                            {l.loginId && (
                              <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>
                                <code>{l.loginId}</code>
                              </div>
                            )}
                          </td>
                          <td><code>{l.action}</code></td>
                          <td><code>{l.recordRef}</code></td>
                          <td><Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mobile-cards">
                {securityAlerts.slice(0, 5).map((l) => {
                  const display = formatAuditTimestampDisplay(l);
                  return (
                    <div key={l.id} className="mobile-data-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong>{l.actor}</strong>
                        <Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        <code>{l.action}</code> · Ref: <code>{l.recordRef}</code>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-soft)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>
                          {display.displayDateTime}
                          {display.isCanonical ? ' IST' : ''}
                        </span>
                        {!display.isCanonical && display.statusLabel && (
                          <Badge variant={timestampBadgeVariant(display.status)}>
                            {display.statusLabel}
                          </Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Lock size={15} style={{ verticalAlign: 'middle' }} /> System Security Configuration Status
            </h3>
            <PendingTag label="PROD TARGET" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {configChecks.map((c) => (
              <div
                key={c.label}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  padding: '9px 12px',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  background: 'var(--surface-alt)',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{c.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.value}</div>
                </div>
                <Badge variant={c.status === 'CONFIGURED' ? 'success' : c.status === 'PLANNED' ? 'info' : 'pending'}>
                  {c.status}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <KeyRound size={15} style={{ verticalAlign: 'middle' }} /> Live Administrative &amp; Auth Stream (Read-Only)
            </h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Synced directly to browser-local audit bus · Zero hardcoded sample rows
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={15} style={{ color: 'var(--success)' }} aria-hidden="true" />
            <button type="button" className="btn btn-sm" onClick={() => navigate('/audit-logs')}>
              Full Audit Stream
            </button>
          </div>
        </div>

        {auditLogs.length === 0 ? (
          <EmptyState
            title="No live administrative or authentication events recorded yet"
            description="Authenticate, preview roles, change settings, or trigger guarded routes to inspect live redacted audit events here."
          />
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp (IST)</th>
                    <th>Event Type</th>
                    <th>Actor</th>
                    <th>Role</th>
                    <th>Module</th>
                    <th>Action</th>
                    <th>Change (Redacted)</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedLogs.map((l) => {
                    const resolvedType = l.eventType ?? inferAuditEventType(l.action);
                    const display = formatAuditTimestampDisplay(l);
                    return (
                      <tr key={l.id}>
                        <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                          <div>{display.displayDateTime}</div>
                          {!display.isCanonical && display.statusLabel && (
                            <div style={{ marginTop: 2 }}>
                              <Badge variant={timestampBadgeVariant(display.status)}>
                                {display.statusLabel}
                              </Badge>
                            </div>
                          )}
                        </td>
                        <td><Badge variant="info">{resolvedType}</Badge></td>
                        <td>
                          <strong>{l.actor}</strong>
                          {l.loginId && (
                            <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>
                              <code>{l.loginId}</code>
                            </div>
                          )}
                        </td>
                        <td><code>{l.role}</code></td>
                        <td>{l.module}</td>
                        <td><code>{l.action}</code></td>
                        <td style={{ fontSize: 12 }}>
                          <code>{l.previousValue}</code> → <code>{l.updatedValue}</code>
                        </td>
                        <td><Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mobile-cards">
              {pagedLogs.map((l) => {
                const resolvedType = l.eventType ?? inferAuditEventType(l.action);
                const display = formatAuditTimestampDisplay(l);
                return (
                  <div key={l.id} className="mobile-data-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Badge variant="info">{resolvedType}</Badge>
                      <Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge>
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>{l.actor}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {l.module} · <code>{l.action}</code>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                      <code>{l.previousValue}</code> → <code>{l.updatedValue}</code>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-soft)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>
                        {display.displayDateTime}
                        {display.isCanonical ? ' IST' : ''}
                      </span>
                      {!display.isCanonical && display.statusLabel && (
                        <Badge variant={timestampBadgeVariant(display.status)}>
                          {display.statusLabel}
                        </Badge>
                      )}
                      <span>· <code>{l.role}</code></span>
                    </div>
                  </div>
                );
              })}
            </div>
            <PaginationBar
              page={safePage}
              pageSize={PAGE_SIZE}
              total={auditLogs.length}
              onPageChange={setActivityPage}
            />
          </>
        )}
      </div>
    </>
  );
};

import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import {
  ShieldCheck, Users, ShieldAlert, ScrollText, Settings, Building2, Eye, KeyRound, Lock,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_DEPARTMENTS, DEMO_DISTRICTS, DEMO_SOCIETIES } from '../../data/demoData';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Notice, PageHeader,
  PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

export const AdminControlCenterPage: React.FC = () => {
  const { users, auditLogs } = useApp();
  const navigate = useNavigate();

  const activeUsers = users.filter((u) => u.status === 'ACTIVE').length;
  const inactiveUsers = users.length - activeUsers;
  const securityAlerts = auditLogs.filter((l) => l.outcome === 'DENIED' || l.outcome === 'FAILED');

  const roleDist = useMemo(() => {
    const map: Record<string, number> = {};
    users.forEach((u) => { map[u.role] = (map[u.role] || 0) + 1; });
    return Object.entries(map).map(([role, count]) => ({ role: role.replace('Administrator', 'Admin'), count }));
  }, [users]);

  const configChecks = [
    { label: 'Session Inactivity Timeout', value: '30 min (configurable)', status: 'CONFIGURED' },
    { label: 'Append-Only Audit DB Role (SEC-02)', value: 'find + insert only (target prod)', status: 'PLANNED' },
    { label: 'Bank Account Encryption (SEC-01)', value: 'AES-256-GCM + AAD (target prod)', status: 'PLANNED' },
    { label: 'Step-Up MFA for Sensitive Actions', value: 'Policy awaiting UQ-10 approval', status: 'PENDING' },
    { label: 'MongoDB Atlas Production Tier', value: 'Awaiting ADR-01 / ADR-02 sign-off', status: 'PENDING' },
  ];

  return (
    <>
      <PageHeader
        title="Admin Control Center"
        subtitle="CENTRAL_ADMIN ONLY · Governance, RBAC, security alerts & audit oversight · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={
          <>
            <button className="btn btn-sm" onClick={() => navigate('/users')}><Users size={14} /> Manage Users</button>
            <button className="btn btn-sm" onClick={() => navigate('/settings')}><Settings size={14} /> Settings &amp; Masters</button>
            <button className="btn btn-sm btn-primary" onClick={() => navigate('/role-preview')}><Eye size={14} /> Role Preview</button>
          </>
        }
      />

      <Notice variant="warning">
        <strong>Prototype Security Boundary:</strong> Client-side route guards and confirmation modals are UX demonstrations only and are <strong>not</strong> production security controls. Production admin APIs require server-side Express RBAC, scope validation, CSRF, rate limiting, and step-up MFA (pending approved policy).
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Users" value={users.length} meta={`${activeUsers} active · ${inactiveUsers} inactive/locked`} icon={<Users size={18} />} accent={THEME_COLORS.deepTeal} onClick={() => navigate('/users')} />
        <KpiCard label="Security Alerts" value={securityAlerts.length} meta="Denied / failed demo events" icon={<ShieldAlert size={18} />} accent={THEME_COLORS.danger} onClick={() => navigate('/audit-logs')} />
        <KpiCard label="Master Entities" value={DEMO_DISTRICTS.length + DEMO_SOCIETIES.length + DEMO_DEPARTMENTS.length} meta={`${DEMO_DISTRICTS.length} dist · ${DEMO_SOCIETIES.length} soc · ${DEMO_DEPARTMENTS.length} dept`} icon={<Building2 size={18} />} accent={THEME_COLORS.emerald} onClick={() => navigate('/settings')} />
        <KpiCard label="Audit Log Events" value={auditLogs.length} meta="Read-only demo trail" icon={<ScrollText size={18} />} accent={THEME_COLORS.info} onClick={() => navigate('/audit-logs')} />
        <KpiCard label="RBAC Status" value="Default Deny" meta="Least privilege enforced" icon={<ShieldCheck size={18} />} accent={THEME_COLORS.emerald} />
      </div>

      <div className="grid-2">
        <ChartCard title="User Distribution by Role" subtitle="Live demo directory" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={roleDist} layout="vertical" margin={{ left: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} />
              <YAxis type="category" dataKey="role" width={125} tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11.5 }} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" name="Accounts" fill={THEME_COLORS.emerald} radius={[0, 5, 5, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Organizational Footprint" subtitle="Societies & PACS by District (no hardcoding)" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={DEMO_DISTRICTS}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="name" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="societies" name="Societies" fill={THEME_COLORS.deepTeal} radius={[4, 4, 0, 0]} isAnimationActive />
              <Bar dataKey="pacs" name="PACS" fill={THEME_COLORS.emerald} radius={[4, 4, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><ShieldAlert size={15} style={{ verticalAlign: 'middle' }} /> Security Alerts &amp; Denied Attempts</h3>
            <button className="btn btn-sm" onClick={() => navigate('/audit-logs')}>Open Audit Logs</button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Ref</th><th>Outcome</th></tr></thead>
              <tbody>
                {securityAlerts.slice(0, 5).map((l) => (
                  <tr key={l.id}>
                    <td style={{ fontSize: 12 }}>{l.at}</td>
                    <td>{l.actor}</td>
                    <td><code>{l.action}</code></td>
                    <td>{l.recordRef}</td>
                    <td><Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Lock size={15} style={{ verticalAlign: 'middle' }} /> System Security Configuration Status</h3>
            <PendingTag label="PROD TARGET" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {configChecks.map((c) => (
              <div key={c.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 7, background: 'var(--soft-mint)' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{c.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.value}</div>
                </div>
                <Badge variant={c.status === 'CONFIGURED' ? 'success' : c.status === 'PLANNED' ? 'info' : 'pending'}>{c.status}</Badge>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><KeyRound size={15} style={{ verticalAlign: 'middle' }} /> Recent Administrative &amp; Auth Activity (Read-Only)</h3>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Role</th><th>Module</th><th>Action</th><th>Change</th><th>Outcome</th></tr></thead>
            <tbody>
              {auditLogs.slice(0, 8).map((l) => (
                <tr key={l.id}>
                  <td style={{ fontSize: 12 }}>{l.at}</td>
                  <td><strong>{l.actor}</strong></td>
                  <td><code>{l.role}</code></td>
                  <td>{l.module}</td>
                  <td><code>{l.action}</code></td>
                  <td style={{ fontSize: 12 }}>{l.previousValue} → {l.updatedValue}</td>
                  <td><Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
};

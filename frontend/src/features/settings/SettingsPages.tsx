import React, { useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import { ChevronDown, ChevronRight, MapPin, Building2, GitBranch, ScrollText, Shield } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_AUDIT_LOGS, DEMO_DEPARTMENTS, DEMO_DISTRICTS, DEMO_SOCIETIES } from '../../data/demoData';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

const MATRIX_MODULES = [
  { module: 'Complaints', actions: ['view', 'create', 'assign', 'escalate', 'close'] },
  { module: 'Solutions', actions: ['view', 'create', 'verify'] },
  { module: 'PACS & Bank Status', actions: ['view', 'compare', 'verify', 'export'] },
  { module: 'Assets', actions: ['view', 'create', 'update', 'forward', 'dispose'] },
  { module: 'File Movement', actions: ['view', 'create', 'forward', 'acknowledge', 'return', 'approve', 'close'] },
  { module: 'Audit Logs', actions: ['view (read-only)', 'export'] },
];

export const SettingsPage: React.FC = () => {
  const { notify, session, recordAuditDemo } = useApp();
  const [tab, setTab] = useState<'config' | 'districts' | 'societies' | 'pacs' | 'departments' | 'roles'>('config');
  const [openMod, setOpenMod] = useState<string>('Complaints');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [configReason, setConfigReason] = useState('');

  const confirmConfigSave = () => {
    if (!configReason.trim()) return;
    recordAuditDemo({
      actor: session?.fullName ?? 'Admin',
      role: session?.roleKey ?? 'CENTRAL_ADMIN',
      module: 'Settings',
      action: 'DEMO_CONFIG_UPDATE',
      recordRef: 'system_settings',
      outcome: 'SUCCESS',
      previousValue: 'demo_baseline',
      updatedValue: configReason.trim(),
    });
    notify('Simulated: System configuration updated & logged (step-up MFA pending UQ-10 in prod).');
    setConfigReason('');
    setConfirmOpen(false);
  };

  return (
    <>
      <PageHeader title="Settings, Masters & RBAC Administration" subtitle="FR-076, FR-082, FR-084, FR-086 · Zero hardcoded master data · DEMO DATA — NOT LIVE GOVERNMENT DATA" />

      <div className="kpi-grid cols-5">
        <KpiCard label="Districts" value={DEMO_DISTRICTS.length} meta="Master table" icon={<MapPin size={18} />} accent={THEME_COLORS.deepTeal} onClick={() => setTab('districts')} active={tab === 'districts'} />
        <KpiCard label="Societies" value={DEMO_SOCIETIES.length} meta="Linked to districts" icon={<Building2 size={18} />} accent={THEME_COLORS.emerald} onClick={() => setTab('societies')} active={tab === 'societies'} />
        <KpiCard label="Departments" value={DEMO_DEPARTMENTS.length} meta="REQ-01 master" icon={<GitBranch size={18} />} accent={THEME_COLORS.info} onClick={() => setTab('departments')} active={tab === 'departments'} />
        <KpiCard label="RBAC Modules" value={MATRIX_MODULES.length} meta="Permission matrix" icon={<Shield size={18} />} accent={THEME_COLORS.emerald} onClick={() => setTab('roles')} active={tab === 'roles'} />
        <KpiCard label="Audit Events" value={DEMO_AUDIT_LOGS.length} meta="Read-only demo" icon={<ScrollText size={18} />} accent={THEME_COLORS.deepTeal} />
      </div>

      <ChartCard title="Organizational Footprint by District" subtitle="Societies & PACS from master data (zero hardcoding)" height={210}>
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

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'config' ? 'active' : ''}`} onClick={() => setTab('config')}>System Config</button>
          <button className={`tab-btn ${tab === 'districts' ? 'active' : ''}`} onClick={() => setTab('districts')}>Districts</button>
          <button className={`tab-btn ${tab === 'societies' ? 'active' : ''}`} onClick={() => setTab('societies')}>Societies</button>
          <button className={`tab-btn ${tab === 'pacs' ? 'active' : ''}`} onClick={() => setTab('pacs')}>PACS</button>
          <button className={`tab-btn ${tab === 'departments' ? 'active' : ''}`} onClick={() => setTab('departments')}>Departments (`REQ-01`)</button>
          <button className={`tab-btn ${tab === 'roles' ? 'active' : ''}`} onClick={() => setTab('roles')}>Role Matrix (`UI-SET-03`)</button>
        </div>

        {tab === 'config' && (
          <div className="form-grid" style={{ maxWidth: 680 }}>
            <div className="form-field"><label className="form-label">Session Inactivity Timeout (minutes)</label><input className="input" defaultValue="30" /></div>
            <div className="form-field"><label className="form-label">Current Reporting Period <PendingTag label="UQ-13" /></label><input className="input" defaultValue="FY 2026–27 (Demo)" /></div>
            <div className="form-field"><label className="form-label">Complaint Overdue SLA (days) <PendingTag label="UQ-04" /></label><input className="input" defaultValue="[Pending]" /></div>
            <div className="form-field"><label className="form-label">File Movement SLA (days) <PendingTag label="UQ-04" /></label><input className="input" defaultValue="[Pending]" /></div>
            <div className="form-field full">
              <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => setConfirmOpen(true)}>Save Config (Confirm)</button>
            </div>
          </div>
        )}

        {tab === 'districts' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>Societies</th><th>PACS</th><th>Status</th></tr></thead>
              <tbody>{DEMO_DISTRICTS.map((d) => <tr key={d.id}><td><code>{d.code}</code></td><td><strong>{d.name}</strong></td><td>{d.societies}</td><td>{d.pacs}</td><td><Badge variant="success">{d.status}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}

        {tab === 'societies' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>District</th><th>Linked PACS</th><th>Status</th></tr></thead>
              <tbody>{DEMO_SOCIETIES.map((s) => <tr key={s.id}><td><code>{s.code}</code></td><td><strong>{s.name}</strong></td><td>{s.district}</td><td>{s.pacsCount}</td><td><Badge variant={statusVariant(s.status)}>{s.status}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}

        {tab === 'pacs' && (
          <>
            <Notice variant="warning">
              <strong>Separated Permissions (`PRM-05`):</strong> Profile editing uses <code>pacs:update_profile</code> (strips <code>status</code>). Changing PACS status requires privileged <code>pacs:change_status</code> + mandatory reason + audit log.
            </Notice>
            <div className="quick-actions" style={{ marginTop: 12 }}>
              <button className="btn btn-sm" onClick={() => notify('Simulated: Profile edit drawer (status field stripped).')}>Edit PACS Profile</button>
              <button className="btn btn-sm btn-danger" onClick={() => notify('Simulated: Privileged PACS status change modal (requires pacs:change_status).')}>Change PACS Status (Privileged)</button>
            </div>
          </>
        )}

        {tab === 'departments' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Department Name</th><th>Level</th><th>District Scope</th><th>Status</th></tr></thead>
              <tbody>{DEMO_DEPARTMENTS.map((dep) => <tr key={dep.id}><td><code>{dep.code}</code></td><td><strong>{dep.name}</strong></td><td>{dep.level}</td><td>{dep.district}</td><td><Badge variant="success">{dep.status}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}

        {tab === 'roles' && (
          <>
            <Notice variant="info">
              <strong>Least Privilege &amp; Self-Escalation Guard:</strong> Ordinary users cannot grant themselves administrative permissions. Responsive check (`WF-03`): desktop displays table matrix; mobile switches to 44px accordions.
            </Notice>
            <div className="desktop-table-wrap table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead><tr><th>Module</th><th>Actions</th><th>Central Admin</th><th>District User</th></tr></thead>
                <tbody>
                  {MATRIX_MODULES.map((m) => (
                    <tr key={m.module}>
                      <td><strong>{m.module}</strong></td>
                      <td style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{m.actions.map((a) => <Badge key={a} variant="neutral">{a}</Badge>)}</td>
                      <td><Badge variant="success">Granted</Badge></td>
                      <td><Badge variant="warning">Scoped / Partial</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-cards" style={{ marginTop: 10 }}>
              {MATRIX_MODULES.map((m) => (
                <div className="accordion-card" key={m.module}>
                  <button className="accordion-header" onClick={() => setOpenMod(openMod === m.module ? '' : m.module)}>
                    <span>{m.module}</span>
                    {openMod === m.module ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </button>
                  {openMod === m.module && (
                    <div className="accordion-body">
                      {m.actions.map((a) => <label key={a} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36 }}><input type="checkbox" defaultChecked readOnly /> <span>{a}</span></label>)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => { setConfirmOpen(false); setConfigReason(''); }}
        title="Confirm Sensitive Configuration Change"
        footer={
          <>
            <button className="btn" onClick={() => { setConfirmOpen(false); setConfigReason(''); }}>Cancel</button>
            <button className="btn btn-primary" disabled={!configReason.trim()} onClick={confirmConfigSave}>Confirm &amp; Log (Demo)</button>
          </>
        }
      >
        <Notice variant="warning">
          Frontend confirmation is UX only — <strong>not</strong> a security control. Production backend enforces server-side RBAC, audit logging, and optional step-up MFA (pending approved policy).
        </Notice>
        <div className="form-field">
          <label className="form-label">Mandatory Change Reason *</label>
          <textarea className="textarea" value={configReason} onChange={(e) => setConfigReason(e.target.value)} placeholder="Reference approval memo or operational reason..." />
        </div>
      </Modal>
    </>
  );
};

export const AuditLogsPage: React.FC = () => {
  const { auditLogs } = useApp();
  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState('ALL');
  const filtered = auditLogs.filter((l) => {
    const oOk = outcome === 'ALL' || l.outcome === outcome;
    const tOk = `${l.actor} ${l.module} ${l.action} ${l.recordRef}`.toLowerCase().includes(search.toLowerCase());
    return oOk && tOk;
  });

  return (
    <>
      <PageHeader title="Audit Logs (Read-Only)" subtitle="FR-080, SRS §9 · Append-only immutable trail (`SEC-02`) · DEMO DATA" />
      <Notice variant="info">No UPDATE or DELETE endpoints exist. In production, a custom Atlas DB role restricts the app to <code>find</code> + <code>insert</code> only on <code>audit_logs</code>.</Notice>
      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <input className="input" placeholder="Search actor, module, action, ref..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, maxWidth: 320 }} />
          <select className="select" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="ALL">All Outcomes</option><option value="SUCCESS">Success</option><option value="DENIED">Denied</option><option value="FAILED">Failed</option>
          </select>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Role</th><th>Module</th><th>Action</th><th>Ref</th><th>Previous → Updated</th><th>Outcome</th></tr></thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.id}>
                  <td>{l.at}</td><td><strong>{l.actor}</strong></td><td><code>{l.role}</code></td><td>{l.module}</td>
                  <td><code>{l.action}</code></td><td>{l.recordRef}</td>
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

import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_AUDIT_LOGS, DEMO_DEPARTMENTS, DEMO_DISTRICTS, DEMO_SOCIETIES } from '../../data/demoData';
import { Badge, Notice, PageHeader, PendingTag, statusVariant } from '../../components/UI';

const MATRIX_MODULES = [
  { module: 'Complaints', actions: ['view', 'create', 'assign', 'escalate', 'close'] },
  { module: 'Solutions', actions: ['view', 'create', 'verify'] },
  { module: 'PACS & Bank Status', actions: ['view', 'compare', 'verify', 'export'] },
  { module: 'Assets', actions: ['view', 'create', 'update', 'forward', 'dispose'] },
  { module: 'File Movement', actions: ['view', 'create', 'forward', 'acknowledge', 'return', 'approve', 'close'] },
  { module: 'Audit Logs', actions: ['view (read-only)', 'export'] },
];

export const SettingsPage: React.FC = () => {
  const { notify } = useApp();
  const [tab, setTab] = useState<'config' | 'districts' | 'societies' | 'pacs' | 'departments' | 'roles'>('config');
  const [openMod, setOpenMod] = useState<string>('Complaints');

  return (
    <>
      <PageHeader title="Settings, Masters & RBAC Administration" subtitle="FR-076, FR-082, FR-084, FR-086 · Zero hardcoded master data · DEMO DATA" />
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
              <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => notify('Simulated: System settings saved (no backend updated).')}>Save Config (Demo)</button>
            </div>
          </div>
        )}

        {tab === 'districts' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>Societies</th><th>PACS</th><th>Status</th></tr></thead>
              <tbody>{DEMO_DISTRICTS.map((d) => <tr key={d.id}><td><code>{d.code}</code></td><td>{d.name}</td><td>{d.societies}</td><td>{d.pacs}</td><td><Badge variant="success">{d.status}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}

        {tab === 'societies' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>District</th><th>Linked PACS</th><th>Status</th></tr></thead>
              <tbody>{DEMO_SOCIETIES.map((s) => <tr key={s.id}><td><code>{s.code}</code></td><td>{s.name}</td><td>{s.district}</td><td>{s.pacsCount}</td><td><Badge variant={statusVariant(s.status)}>{s.status}</Badge></td></tr>)}</tbody>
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
              <tbody>
                {DEMO_DEPARTMENTS.map((dep) => (
                  <tr key={dep.id}><td><code>{dep.code}</code></td><td><strong>{dep.name}</strong></td><td>{dep.level}</td><td>{dep.district}</td><td><Badge variant="success">{dep.status}</Badge></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'roles' && (
          <>
            <Notice variant="info">Responsive check (`WF-03`): desktop displays table matrix; mobile automatically switches to 44px touch-target accordions.</Notice>
            <div className="desktop-table-wrap table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead><tr><th>Module</th><th>Actions</th><th>Central Admin</th><th>District User</th></tr></thead>
                <tbody>
                  {MATRIX_MODULES.map((m) => (
                    <tr key={m.module}>
                      <td><strong>{m.module}</strong></td>
                      <td>{m.actions.map((a) => <Badge key={a} variant="neutral">{a}</Badge>)}</td>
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
                      {m.actions.map((a) => (
                        <label key={a} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36 }}>
                          <input type="checkbox" defaultChecked readOnly /> <span>{a}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
};

export const AuditLogsPage: React.FC = () => (
  <>
    <PageHeader title="Audit Logs (Read-Only)" subtitle="FR-080, SRS §9 · Append-only immutable trail (`SEC-02`) · DEMO DATA" />
    <Notice variant="info">No UPDATE or DELETE endpoints exist. In production, a custom Atlas DB role restricts the app to <code>find</code> + <code>insert</code> only on <code>audit_logs</code>.</Notice>
    <div className="card">
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Timestamp</th><th>Actor</th><th>Role</th><th>Module</th><th>Action</th><th>Ref</th><th>Previous → Updated</th><th>Outcome</th></tr></thead>
          <tbody>
            {DEMO_AUDIT_LOGS.map((l) => (
              <tr key={l.id}>
                <td>{l.at}</td><td>{l.actor}</td><td><code>{l.role}</code></td><td>{l.module}</td>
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

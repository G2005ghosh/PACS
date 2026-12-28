import React, { useState } from 'react';
import { Plus, UserX } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoUser } from '../../types';
import { Badge, Modal, Notice, PageHeader, statusVariant } from '../../components/UI';

export const UsersPage: React.FC = () => {
  const { users, setUsers, hasPerm, notify } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [deactivateUser, setDeactivateUser] = useState<DemoUser | null>(null);
  const [handoverTo, setHandoverTo] = useState('u4');
  const [reason, setReason] = useState('');
  const [form, setForm] = useState({ fullName: '', loginId: '', email: '', role: 'District User', scopeLabel: '' });

  const filtered = users.filter((u) => {
    const matchText = `${u.fullName} ${u.loginId} ${u.role} ${u.scopeLabel}`.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || u.status === statusFilter;
    return matchText && matchStatus;
  });

  const handleCreate = () => {
    if (!form.fullName || !form.loginId) return;
    setUsers((prev) => [
      {
        id: `u-${Date.now()}`, loginId: form.loginId, fullName: form.fullName, email: form.email || 'demo@example.invalid',
        mobile: '90000-00999', role: form.role, roleCode: 'DISTRICT_USER',
        scopeLabel: form.scopeLabel || 'Pending assignment', district: 'Eastport',
        status: 'ACTIVE', lastLogin: 'Never (setup link demo)', pendingItems: { complaints: 0, files: 0, assets: 0 },
      },
      ...prev,
    ]);
    setCreateOpen(false);
    setForm({ fullName: '', loginId: '', email: '', role: 'District User', scopeLabel: '' });
    notify('Simulated: User created. In production, a single-use onboarding link is issued (zero hardcoded passwords).');
  };

  const handleDeactivate = () => {
    if (!deactivateUser || !reason.trim()) return;
    setUsers((prev) => prev.map((u) => (u.id === deactivateUser.id ? { ...u, status: 'DEACTIVATED' } : u)));
    notify(`Simulated: ${deactivateUser.fullName} deactivated, sessions revoked & pending items handed over.`);
    setDeactivateUser(null);
    setReason('');
  };

  return (
    <>
      <PageHeader
        title="User Management"
        subtitle="FR-075 · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={hasPerm('users:create') ? <button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> Create User</button> : undefined}
      />
      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <input className="input" placeholder="Search name, login ID, role..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ minWidth: 220 }} />
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="LOCKED">Locked</option>
            <option value="DEACTIVATED">Deactivated</option>
          </select>
        </div>

        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>User</th><th>Login ID</th><th>Role</th><th>Jurisdiction Scope</th><th>Pending Items</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.fullName}</strong><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</div></td>
                  <td><code>{u.loginId}</code></td>
                  <td>{u.role}</td>
                  <td>{u.scopeLabel}</td>
                  <td style={{ fontSize: 12 }}>C:{u.pendingItems.complaints} · F:{u.pendingItems.files} · A:{u.pendingItems.assets}</td>
                  <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                  <td>
                    {hasPerm('users:update') && u.status !== 'DEACTIVATED' ? (
                      <button className="btn btn-sm" onClick={() => setDeactivateUser(u)}><UserX size={13} /> Deactivate</button>
                    ) : <span style={{ fontSize: 12, color: 'var(--text-soft)' }}>View only</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-cards">
          {filtered.map((u) => (
            <div className="mobile-data-card" key={u.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <strong>{u.fullName}</strong>
                <Badge variant={statusVariant(u.status)}>{u.status}</Badge>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.role} · {u.scopeLabel}</div>
              {hasPerm('users:update') && u.status !== 'DEACTIVATED' && (
                <button className="btn btn-sm" onClick={() => setDeactivateUser(u)}><UserX size={13} /> Deactivate / Handover</button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create User (Demo — UI-USR-02)"
        footer={<><button className="btn" onClick={() => setCreateOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={handleCreate}>Create (Simulated)</button></>}
      >
        <Notice variant="info">No default password is assigned. Production onboarding uses a single-use expiring setup link (<code>SEC-10</code>).</Notice>
        <div className="form-grid">
          <div className="form-field"><label className="form-label">Full Name *</label><input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></div>
          <div className="form-field"><label className="form-label">Login ID *</label><input className="input" value={form.loginId} onChange={(e) => setForm({ ...form, loginId: e.target.value })} /></div>
          <div className="form-field"><label className="form-label">Email</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="form-field">
            <label className="form-label">Role</label>
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option>Society Administrator</option><option>CEO / DRC</option><option>District User</option><option>PACS User</option><option>e-Course User</option><option>Other Authorized User</option>
            </select>
          </div>
          <div className="form-field full"><label className="form-label">Jurisdiction Scope</label><input className="input" placeholder="e.g. Eastport District" value={form.scopeLabel} onChange={(e) => setForm({ ...form, scopeLabel: e.target.value })} /></div>
        </div>
      </Modal>

      {/* Deactivation & Handover Modal (UI-USR-03) */}
      <Modal
        open={Boolean(deactivateUser)}
        onClose={() => setDeactivateUser(null)}
        title="Deactivate User & Handover Pending Items (UI-USR-03)"
        footer={<><button className="btn" onClick={() => setDeactivateUser(null)}>Cancel</button><button className="btn btn-danger" disabled={!reason.trim()} onClick={handleDeactivate}>Confirm Deactivation (Demo)</button></>}
      >
        {deactivateUser && (
          <>
            <Notice variant="warning">
              <strong>{deactivateUser.fullName}</strong> has <strong>{deactivateUser.pendingItems.complaints}</strong> complaints, <strong>{deactivateUser.pendingItems.files}</strong> files, and <strong>{deactivateUser.pendingItems.assets}</strong> assets pending. Reassign before deactivation.
            </Notice>
            <div className="form-field">
              <label className="form-label">Handover Pending Items To</label>
              <select className="select" value={handoverTo} onChange={(e) => setHandoverTo(e.target.value)}>
                {users.filter((u) => u.id !== deactivateUser.id && u.status === 'ACTIVE').map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName} ({u.role})</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Mandatory Reason *</label>
              <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Transfer / retirement / audit instruction..." />
            </div>
          </>
        )}
      </Modal>
    </>
  );
};

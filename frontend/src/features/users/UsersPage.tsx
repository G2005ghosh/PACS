import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Plus, UserX, Users, UserCheck, Lock, UserMinus, Briefcase } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoUser } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  PaginationBar, statusVariant, THEME_COLORS,
} from '../../components/UI';

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: THEME_COLORS.emerald,
  LOCKED: THEME_COLORS.warning,
  DEACTIVATED: THEME_COLORS.danger,
};

export const UsersPage: React.FC = () => {
  const { users, setUsers, hasPerm, notify } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [createOpen, setCreateOpen] = useState(false);
  const [detailUser, setDetailUser] = useState<DemoUser | null>(null);
  const [deactivateUser, setDeactivateUser] = useState<DemoUser | null>(null);
  const [handoverTo, setHandoverTo] = useState('u4');
  const [reason, setReason] = useState('');
  const [form, setForm] = useState({ fullName: '', loginId: '', email: '', role: 'District User', scopeLabel: '' });

  const activeCount = users.filter((u) => u.status === 'ACTIVE').length;
  const lockedCount = users.filter((u) => u.status === 'LOCKED').length;
  const deactivatedCount = users.filter((u) => u.status === 'DEACTIVATED').length;
  const totalPendingItems = users.reduce((s, u) => s + u.pendingItems.complaints + u.pendingItems.files + u.pendingItems.assets, 0);

  const roleChart = useMemo(() => {
    const map: Record<string, number> = {};
    users.forEach((u) => { map[u.role] = (map[u.role] || 0) + 1; });
    return Object.entries(map).map(([role, count]) => ({ role: role.replace('Administrator', 'Admin'), count }));
  }, [users]);

  const statusChart = useMemo(() => ([
    { name: 'ACTIVE', value: activeCount },
    { name: 'LOCKED', value: lockedCount },
    { name: 'DEACTIVATED', value: deactivatedCount },
  ].filter((d) => d.value > 0)), [activeCount, lockedCount, deactivatedCount]);

  const districts = useMemo(() => Array.from(new Set(users.map((u) => u.district))), [users]);
  const roles = useMemo(() => Array.from(new Set(users.map((u) => u.role))), [users]);

  const filtered = users.filter((u) => {
    const matchText = `${u.fullName} ${u.loginId} ${u.role} ${u.scopeLabel} ${u.department ?? ''}`.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || u.status === statusFilter;
    const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
    const matchDist = districtFilter === 'ALL' || u.district === districtFilter;
    return matchText && matchStatus && matchRole && matchDist;
  });

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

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
    notify('Simulated: User created. Production issues a single-use onboarding link (SEC-10).');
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
        title="User Administration"
        subtitle="FR-075 · Account lifecycle, role distribution & jurisdiction scoping · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={hasPerm('users:create') ? <button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> Create User</button> : undefined}
      />

      {/* Interactive Click-to-Filter KPIs */}
      <div className="kpi-grid cols-5">
        <KpiCard label="Total Users" value={users.length} meta="All registered accounts" icon={<Users size={18} />} accent={THEME_COLORS.deepTeal} active={statusFilter === 'ALL'} onClick={() => { setStatusFilter('ALL'); setPage(1); }} />
        <KpiCard label="Active" value={activeCount} meta="Click to filter" icon={<UserCheck size={18} />} accent={THEME_COLORS.emerald} progress={(activeCount / Math.max(1, users.length)) * 100} active={statusFilter === 'ACTIVE'} onClick={() => { setStatusFilter('ACTIVE'); setPage(1); }} />
        <KpiCard label="Locked" value={lockedCount} meta="Click to filter" icon={<Lock size={18} />} accent={THEME_COLORS.warning} active={statusFilter === 'LOCKED'} onClick={() => { setStatusFilter('LOCKED'); setPage(1); }} />
        <KpiCard label="Deactivated" value={deactivatedCount} meta="Click to filter" icon={<UserMinus size={18} />} accent={THEME_COLORS.danger} active={statusFilter === 'DEACTIVATED'} onClick={() => { setStatusFilter('DEACTIVATED'); setPage(1); }} />
        <KpiCard label="Pending Items" value={totalPendingItems} meta="Complaints, files & assets" icon={<Briefcase size={18} />} accent={THEME_COLORS.info} />
      </div>

      {/* Analytics Row */}
      <div className="grid-2">
        <ChartCard title="Users by Role" subtitle="Computed from current demo user directory">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={roleChart} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} />
              <YAxis type="category" dataKey="role" width={125} tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11.5 }} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" name="Users" fill={THEME_COLORS.emerald} radius={[0, 5, 5, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Account Status Breakdown" subtitle="Click slice to filter table below">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={statusChart}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={48}
                outerRadius={82}
                paddingAngle={3}
                onClick={(d) => { setStatusFilter(d.name); setPage(1); }}
                style={{ cursor: 'pointer' }}
                isAnimationActive
              >
                {statusChart.map((entry) => <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || THEME_COLORS.deepTeal} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Directory Table */}
      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input className="input" placeholder="Search name, login ID, department..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} style={{ minWidth: 220, flex: 1, maxWidth: 320 }} />
          <select className="select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Statuses</option><option value="ACTIVE">Active</option><option value="LOCKED">Locked</option><option value="DEACTIVATED">Deactivated</option>
          </select>
          <select className="select" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Roles</option>{roles.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select className="select" value={districtFilter} onChange={(e) => { setDistrictFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Districts</option>{districts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>

        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>User</th><th>Login ID</th><th>Role</th><th>Jurisdiction Scope</th><th>Pending Items</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {paged.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.fullName}</strong><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</div></td>
                  <td><code>{u.loginId}</code></td>
                  <td>{u.role}</td>
                  <td>{u.scopeLabel}</td>
                  <td style={{ fontSize: 12 }}>C:{u.pendingItems.complaints} · F:{u.pendingItems.files} · A:{u.pendingItems.assets}</td>
                  <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-sm" onClick={() => setDetailUser(u)}>Profile</button>
                      {hasPerm('users:update') && u.status !== 'DEACTIVATED' && (
                        <button className="btn btn-sm" onClick={() => setDeactivateUser(u)}><UserX size={13} /> Deactivate</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-cards">
          {paged.map((u) => (
            <div className="mobile-data-card" key={u.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><strong>{u.fullName}</strong><Badge variant={statusVariant(u.status)}>{u.status}</Badge></div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.role} · {u.scopeLabel}</div>
              <div className="quick-actions">
                <button className="btn btn-sm" onClick={() => setDetailUser(u)}>Profile</button>
                {hasPerm('users:update') && u.status !== 'DEACTIVATED' && <button className="btn btn-sm" onClick={() => setDeactivateUser(u)}>Deactivate</button>}
              </div>
            </div>
          ))}
        </div>

        <PaginationBar page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />
      </div>

      {/* User Detail Modal */}
      <Modal open={Boolean(detailUser)} onClose={() => setDetailUser(null)} title={detailUser ? `User Profile — ${detailUser.fullName}` : ''} footer={<button className="btn" onClick={() => setDetailUser(null)}>Close</button>}>
        {detailUser && (
          <div className="form-grid">
            <div><div className="form-label">Login ID</div><code>{detailUser.loginId}</code></div>
            <div><div className="form-label">Status</div><Badge variant={statusVariant(detailUser.status)}>{detailUser.status}</Badge></div>
            <div><div className="form-label">Role</div><div>{detailUser.role}</div></div>
            <div><div className="form-label">Scope</div><div>{detailUser.scopeLabel}</div></div>
            <div><div className="form-label">Email</div><div>{detailUser.email}</div></div>
            <div><div className="form-label">Last Login (Demo)</div><div>{detailUser.lastLogin}</div></div>
            <div className="form-field full">
              <Notice variant="info">Pending Workload: <strong>{detailUser.pendingItems.complaints}</strong> complaints, <strong>{detailUser.pendingItems.files}</strong> files, <strong>{detailUser.pendingItems.assets}</strong> assets.</Notice>
            </div>
          </div>
        )}
      </Modal>

      {/* Create User Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create User (Demo — UI-USR-02)" footer={<><button className="btn" onClick={() => setCreateOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={handleCreate}>Create (Simulated)</button></>}>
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

      {/* Deactivation & Handover Modal */}
      <Modal open={Boolean(deactivateUser)} onClose={() => setDeactivateUser(null)} title="Deactivate User & Handover Pending Items (UI-USR-03)" footer={<><button className="btn" onClick={() => setDeactivateUser(null)}>Cancel</button><button className="btn btn-danger" disabled={!reason.trim()} onClick={handleDeactivate}>Confirm Deactivation (Demo)</button></>}>
        {deactivateUser && (
          <>
            <Notice variant="warning"><strong>{deactivateUser.fullName}</strong> has <strong>{deactivateUser.pendingItems.complaints}</strong> complaints, <strong>{deactivateUser.pendingItems.files}</strong> files, and <strong>{deactivateUser.pendingItems.assets}</strong> assets pending.</Notice>
            <div className="form-field">
              <label className="form-label">Handover Pending Items To</label>
              <select className="select" value={handoverTo} onChange={(e) => setHandoverTo(e.target.value)}>
                {users.filter((u) => u.id !== deactivateUser.id && u.status === 'ACTIVE').map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.role})</option>)}
              </select>
            </div>
            <div className="form-field"><label className="form-label">Mandatory Reason *</label><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Transfer / retirement / audit instruction..." /></div>
          </>
        )}
      </Modal>
    </>
  );
};

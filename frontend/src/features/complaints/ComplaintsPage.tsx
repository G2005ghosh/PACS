import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, CartesianGrid, Legend } from 'recharts';
import { Plus, ArrowUpCircle, MessageSquareWarning, Clock, CheckCircle2, AlertOctagon, Flame } from 'lucide-react';
import { useApp } from '../../AppContext';
import { CHART_COMPLAINT_TREND } from '../../data/demoData';
import { DemoComplaint } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  PaginationBar, PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

const STATUS_PIE_COLORS = [THEME_COLORS.danger, THEME_COLORS.warning, THEME_COLORS.info, THEME_COLORS.emerald, THEME_COLORS.deepTeal];

export const ComplaintsPage: React.FC = () => {
  const { complaints, setComplaints, hasPerm, notify } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [selected, setSelected] = useState<DemoComplaint | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [remark, setRemark] = useState('');
  const [form, setForm] = useState({ title: '', category: 'Bank Monitoring', priority: 'MEDIUM' as DemoComplaint['priority'], description: '' });

  const openCount = complaints.filter((c) => c.status !== 'CLOSED').length;
  const overdueCount = complaints.filter((c) => c.overdue && c.status !== 'CLOSED').length;
  const escalatedCount = complaints.filter((c) => c.status === 'ESCALATED').length;
  const closedCount = complaints.filter((c) => c.status === 'CLOSED').length;

  const statusChart = useMemo(() => {
    const m: Record<string, number> = {};
    complaints.forEach((c) => { m[c.status] = (m[c.status] || 0) + 1; });
    return Object.entries(m).map(([name, value]) => ({ name, value }));
  }, [complaints]);

  const priorityChart = useMemo(() => (
    ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((p) => ({
      priority: p,
      count: complaints.filter((c) => c.priority === p).length,
    }))
  ), [complaints]);

  const filtered = complaints.filter((c) => {
    const matchText = `${c.ref} ${c.title} ${c.district} ${c.pacs} ${c.assignedTo}`.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || c.status === statusFilter;
    const matchPrio = priorityFilter === 'ALL' || c.priority === priorityFilter;
    const matchOverdue = !onlyOverdue || c.overdue;
    return matchText && matchStatus && matchPrio && matchOverdue;
  });

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleRegister = () => {
    if (!form.title.trim()) return;
    const newRef = `CMP-2026-000${143 + complaints.length}`;
    const item: DemoComplaint = {
      id: `c-${Date.now()}`, ref: newRef, title: form.title, category: form.category, priority: form.priority,
      district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101',
      submittedBy: 'Current Demo User', assignedTo: 'Unassigned', status: 'REGISTERED',
      overdue: false, dueDate: '2027-01-05', createdAt: '2026-12-28',
      description: form.description || 'Demo complaint entry.',
      history: [{ at: '2026-12-28 11:00', actor: 'Current Demo User', action: 'CREATED', remarks: 'Simulated registration.' }],
    };
    setComplaints((prev) => [item, ...prev]);
    setCreateOpen(false);
    setForm({ title: '', category: 'Bank Monitoring', priority: 'MEDIUM', description: '' });
    notify(`Simulated: Registered ${newRef} (not saved to any database).`);
  };

  const updateStatus = (id: string, nextStatus: DemoComplaint['status'], action: string) => {
    setComplaints((prev) => prev.map((c) => {
      if (c.id !== id) return c;
      const updated = {
        ...c,
        status: nextStatus,
        overdue: nextStatus === 'CLOSED' ? false : c.overdue,
        history: [...c.history, { at: '2026-12-28 12:00', actor: 'Current Demo User', action, remarks: remark || `Demo transition to ${nextStatus}` }],
      };
      setSelected(updated);
      return updated;
    }));
    setRemark('');
    notify(`Simulated: Complaint transitioned to ${nextStatus}.`);
  };

  return (
    <>
      <PageHeader
        title="Complaint Management"
        subtitle="FR-009–FR-016 · Unique IDs, assignments, escalation & immutable history · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={<button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> Register Complaint</button>}
      />

      <Notice variant="info">
        SLA overdue thresholds &amp; escalation hierarchy are provisional <PendingTag label="PENDING APPROVAL — UQ-04 / UQ-05" />.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Complaints" value={complaints.length} meta="All demo records" icon={<MessageSquareWarning size={18} />} accent={THEME_COLORS.deepTeal} active={statusFilter === 'ALL' && !onlyOverdue} onClick={() => { setStatusFilter('ALL'); setOnlyOverdue(false); setPage(1); }} />
        <KpiCard label="Open / Pending" value={openCount} meta="Click to view open" icon={<Clock size={18} />} accent={THEME_COLORS.warning} active={statusFilter === 'UNDER_PROCESS'} onClick={() => { setStatusFilter('UNDER_PROCESS'); setOnlyOverdue(false); setPage(1); }} />
        <KpiCard label="Escalated" value={escalatedCount} meta="Needs higher review" icon={<Flame size={18} />} accent={THEME_COLORS.danger} active={statusFilter === 'ESCALATED'} onClick={() => { setStatusFilter('ESCALATED'); setOnlyOverdue(false); setPage(1); }} />
        <KpiCard label="Overdue" value={overdueCount} meta="Past demo SLA" icon={<AlertOctagon size={18} />} accent={THEME_COLORS.danger} active={onlyOverdue} onClick={() => { setOnlyOverdue((v) => !v); setPage(1); }} />
        <KpiCard label="Resolved / Closed" value={closedCount} meta="Verified closure" icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.emerald} progress={(closedCount / Math.max(1, complaints.length)) * 100} active={statusFilter === 'CLOSED'} onClick={() => { setStatusFilter('CLOSED'); setOnlyOverdue(false); setPage(1); }} />
      </div>

      <div className="grid-3">
        <ChartCard title="Status Distribution" subtitle="Click slice to filter" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={statusChart} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} paddingAngle={3} onClick={(d) => { setStatusFilter(d.name); setPage(1); }} style={{ cursor: 'pointer' }} isAnimationActive>
                {statusChart.map((e, i) => <Cell key={e.name} fill={STATUS_PIE_COLORS[i % STATUS_PIE_COLORS.length]} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Priority Breakdown" subtitle="Click bar to filter" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={priorityChart}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="priority" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" name="Complaints" fill={THEME_COLORS.deepTeal} radius={[4, 4, 0, 0]} onClick={(d) => { setPriorityFilter(d.priority); setPage(1); }} style={{ cursor: 'pointer' }} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="6-Month Volume Trend" subtitle="Opened vs. Resolved" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={CHART_COMPLAINT_TREND}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="period" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11 }} />
              <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Line type="monotone" dataKey="opened" name="Opened" stroke={THEME_COLORS.deepTeal} strokeWidth={2} isAnimationActive />
              <Line type="monotone" dataKey="resolved" name="Resolved" stroke={THEME_COLORS.emerald} strokeWidth={2} isAnimationActive />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input className="input" placeholder="Search ref, title, district, assignee..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} style={{ minWidth: 220, flex: 1, maxWidth: 320 }} />
          <select className="select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Statuses</option><option value="REGISTERED">Registered</option><option value="ASSIGNED">Assigned</option>
            <option value="UNDER_PROCESS">Under Process</option><option value="SOLUTION_SUBMITTED">Solution Submitted</option>
            <option value="ESCALATED">Escalated</option><option value="CLOSED">Closed</option>
          </select>
          <select className="select" value={priorityFilter} onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Priorities</option><option value="CRITICAL">Critical</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={onlyOverdue} onChange={(e) => { setOnlyOverdue(e.target.checked); setPage(1); }} /> Overdue only
          </label>
        </div>

        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead><tr><th>Ref</th><th>Title</th><th>Jurisdiction</th><th>Priority</th><th>Assignee</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {paged.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.ref}</strong></td>
                  <td>{c.title}</td>
                  <td>{c.district} · {c.pacs}</td>
                  <td><Badge variant={statusVariant(c.priority)}>{c.priority}</Badge></td>
                  <td>{c.assignedTo}</td>
                  <td><Badge variant={statusVariant(c.status)}>{c.status}</Badge> {c.overdue && <Badge variant="danger">OVERDUE</Badge>}</td>
                  <td><button className="btn btn-sm" onClick={() => setSelected(c)}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-cards">
          {paged.map((c) => (
            <div className="mobile-data-card" key={c.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><strong>{c.ref}</strong><Badge variant={statusVariant(c.status)}>{c.status}</Badge></div>
              <div>{c.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.district} · {c.pacs}</div>
              <button className="btn btn-sm" onClick={() => setSelected(c)}>View Details</button>
            </div>
          ))}
        </div>

        <PaginationBar page={page} pageSize={pageSize} total={filtered.length} onPageChange={setPage} />
      </div>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} wide title={selected ? `${selected.ref} — Complaint Detail (UI-CMP-03)` : ''} footer={<button className="btn" onClick={() => setSelected(null)}>Close</button>}>
        {selected && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge>
              <Badge variant={statusVariant(selected.priority)}>{selected.priority}</Badge>
              {selected.overdue && <Badge variant="danger">OVERDUE</Badge>}
            </div>
            <div><strong>{selected.title}</strong><p style={{ margin: '4px 0', color: 'var(--text-muted)' }}>{selected.description}</p></div>
            <div className="form-field">
              <label className="form-label">Add Remark (Demo)</label>
              <input className="input" value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Optional remark for workflow action..." />
            </div>
            <div className="quick-actions">
              {hasPerm('complaints:assign') && <button className="btn btn-sm" onClick={() => updateStatus(selected.id, 'UNDER_PROCESS', 'STATUS_CHANGED')}>Mark Under Process</button>}
              {hasPerm('complaints:escalate') && <button className="btn btn-sm btn-danger" onClick={() => updateStatus(selected.id, 'ESCALATED', 'ESCALATED')}><ArrowUpCircle size={13} /> Escalate</button>}
              {hasPerm('complaints:close') && <button className="btn btn-sm btn-primary" onClick={() => updateStatus(selected.id, 'CLOSED', 'CLOSED')}>Close Complaint</button>}
            </div>
            <h4 style={{ margin: '8px 0 4px' }}>Immutable History Timeline</h4>
            <div className="timeline">
              {selected.history.map((h, i) => (
                <div className="timeline-item" key={i}>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{h.action} · {h.actor}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{h.at} — {h.remarks}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Register Complaint (Demo — UI-CMP-02)" footer={<><button className="btn" onClick={() => setCreateOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={handleRegister}>Submit (Simulated)</button></>}>
        <div className="form-grid">
          <div className="form-field full"><label className="form-label">Title *</label><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="form-field"><label className="form-label">Category</label><select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}><option>Bank Monitoring</option><option>Attendance API</option><option>Data Upload</option><option>Assets</option></select></div>
          <div className="form-field"><label className="form-label">Priority</label><select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as DemoComplaint['priority'] })}><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option></select></div>
          <div className="form-field full"><label className="form-label">Description</label><textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        </div>
      </Modal>
    </>
  );
};

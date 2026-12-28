import React, { useState } from 'react';
import { Plus, ArrowUpCircle } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoComplaint } from '../../types';
import { Badge, Modal, Notice, PageHeader, PendingTag, statusVariant } from '../../components/UI';

export const ComplaintsPage: React.FC = () => {
  const { complaints, setComplaints, hasPerm, notify } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [selected, setSelected] = useState<DemoComplaint | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [remark, setRemark] = useState('');
  const [form, setForm] = useState({ title: '', category: 'Bank Monitoring', priority: 'MEDIUM' as DemoComplaint['priority'], description: '' });

  const filtered = complaints.filter((c) => {
    const matchText = `${c.ref} ${c.title} ${c.district} ${c.pacs}`.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || c.status === statusFilter;
    const matchOverdue = !onlyOverdue || c.overdue;
    return matchText && matchStatus && matchOverdue;
  });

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
        subtitle="FR-009–FR-016 · Unique IDs, assignments, escalation & immutable history · DEMO DATA"
        actions={<button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> Register Complaint</button>}
      />

      <Notice variant="info">
        SLA overdue thresholds &amp; escalation hierarchy are provisional <PendingTag label="PENDING APPROVAL — UQ-04 / UQ-05" />.
      </Notice>

      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <input className="input" placeholder="Search ref, title, district..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ minWidth: 220 }} />
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="REGISTERED">Registered</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="UNDER_PROCESS">Under Process</option>
            <option value="SOLUTION_SUBMITTED">Solution Submitted</option>
            <option value="ESCALATED">Escalated</option>
            <option value="CLOSED">Closed</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} /> Overdue only
          </label>
        </div>

        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead><tr><th>Ref</th><th>Title</th><th>Jurisdiction</th><th>Priority</th><th>Assignee</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {filtered.map((c) => (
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
          {filtered.map((c) => (
            <div className="mobile-data-card" key={c.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><strong>{c.ref}</strong><Badge variant={statusVariant(c.status)}>{c.status}</Badge></div>
              <div>{c.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.district} · {c.pacs}</div>
              <button className="btn btn-sm" onClick={() => setSelected(c)}>View Details</button>
            </div>
          ))}
        </div>
      </div>

      {/* Complaint Detail Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        wide
        title={selected ? `${selected.ref} — Complaint Detail (UI-CMP-03)` : ''}
        footer={<button className="btn" onClick={() => setSelected(null)}>Close</button>}
      >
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

      {/* Register Complaint Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register Complaint (Demo — UI-CMP-02)"
        footer={<><button className="btn" onClick={() => setCreateOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={handleRegister}>Submit (Simulated)</button></>}
      >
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

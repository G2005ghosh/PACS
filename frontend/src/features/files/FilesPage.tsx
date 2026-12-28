import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Send, Check, CornerUpLeft, FolderKanban, Inbox, Clock, CheckCircle2, AlertOctagon } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoFileRecord } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  statusVariant, THEME_COLORS,
} from '../../components/UI';

export const FilesPage: React.FC = () => {
  const { files, setFiles, hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'all' | 'inbox' | 'overdue' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DemoFileRecord | null>(null);
  const [remarks, setRemarks] = useState('');

  const inboxCount = files.filter((f) => f.status === 'FORWARDED').length;
  const inProcessCount = files.filter((f) => f.status === 'IN_PROCESS' || f.status === 'RECEIVED').length;
  const overdueCount = files.filter((f) => f.overdue && f.status !== 'CLOSED').length;
  const closedCount = files.filter((f) => f.status === 'CLOSED').length;

  const byDept = useMemo(() => {
    const map: Record<string, number> = {};
    files.forEach((f) => { map[f.currentDepartment] = (map[f.currentDepartment] || 0) + 1; });
    return Object.entries(map).map(([dept, count]) => ({ dept: dept.replace(' Cell', '').replace(' Wing', ''), count }));
  }, [files]);

  const pieData = [
    { name: 'Pending / Active', value: files.length - closedCount, color: THEME_COLORS.warning },
    { name: 'Closed', value: closedCount, color: THEME_COLORS.emerald },
  ].filter((d) => d.value > 0);

  const filtered = files.filter((f) => {
    const tabOk =
      tab === 'all' ||
      (tab === 'inbox' && f.status === 'FORWARDED') ||
      (tab === 'overdue' && f.overdue && f.status !== 'CLOSED') ||
      (tab === 'closed' && f.status === 'CLOSED');
    const txtOk = `${f.fileNumber} ${f.subject} ${f.originDistrict} ${f.currentHolder} ${f.currentDepartment}`.toLowerCase().includes(search.toLowerCase());
    return tabOk && txtOk;
  });

  const actOnFile = (action: string, nextStatus: DemoFileRecord['status']) => {
    if (!selected) return;
    setFiles((prev) => prev.map((f) => {
      if (f.id !== selected.id) return f;
      const updated = {
        ...f,
        status: nextStatus,
        overdue: nextStatus === 'CLOSED' ? false : f.overdue,
        movements: [...f.movements, { at: '2026-12-28 12:15', action, from: f.currentHolder, to: action === 'CLOSED' ? 'Archive' : f.currentDepartment, remarks: remarks || `Demo ${action}` }],
      };
      setSelected(updated);
      return updated;
    }));
    setRemarks('');
    notify(`Simulated: File ${action} (${nextStatus}). Dual-scope access preserves receiver visibility.`);
  };

  return (
    <>
      <PageHeader title="File Movement Monitoring" subtitle="FR-065–FR-074 · Dual-scope origin & receiver tracking (`PRM-01`) · DEMO DATA — NOT LIVE GOVERNMENT DATA" />
      <Notice variant="info">
        <strong>Dual-Scope Access (`PRM-01`):</strong> Files remain visible to receiving officers/departments even when the file&apos;s origin district or PACS differs from the receiver&apos;s scope.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Files" value={files.length} meta="All authorized" icon={<FolderKanban size={18} />} accent={THEME_COLORS.deepTeal} active={tab === 'all'} onClick={() => setTab('all')} />
        <KpiCard label="Pending Ack (Inbox)" value={inboxCount} meta="Awaiting receipt" icon={<Inbox size={18} />} accent={THEME_COLORS.info} active={tab === 'inbox'} onClick={() => setTab('inbox')} />
        <KpiCard label="Under Processing" value={inProcessCount} meta="Active desks" icon={<Clock size={18} />} accent={THEME_COLORS.warning} />
        <KpiCard label="Overdue" value={overdueCount} meta="Past demo SLA" icon={<AlertOctagon size={18} />} accent={THEME_COLORS.danger} active={tab === 'overdue'} onClick={() => setTab('overdue')} />
        <KpiCard label="Closed" value={closedCount} meta="Disposed & archived" icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.emerald} active={tab === 'closed'} onClick={() => setTab('closed')} />
      </div>

      <div className="grid-2">
        <ChartCard title="Files by Current Department" subtitle="Live demo distribution" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byDept}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="dept" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11.5 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" name="Files" fill={THEME_COLORS.deepTeal} radius={[5, 5, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Pending vs. Closed Files" subtitle="Overall completion status" height={220}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={78} paddingAngle={3} isAnimationActive>
                {pieData.map((e) => <Cell key={e.name} fill={e.color} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All Authorized ({files.length})</button>
          <button className={`tab-btn ${tab === 'inbox' ? 'active' : ''}`} onClick={() => setTab('inbox')}>Inbox ({inboxCount})</button>
          <button className={`tab-btn ${tab === 'overdue' ? 'active' : ''}`} onClick={() => setTab('overdue')}>Overdue ({overdueCount})</button>
          <button className={`tab-btn ${tab === 'closed' ? 'active' : ''}`} onClick={() => setTab('closed')}>Closed ({closedCount})</button>
        </div>
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <input className="input" placeholder="Search file number, subject, officer..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, maxWidth: 320 }} />
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>File No.</th><th>Subject</th><th>Origin</th><th>Current Holder / Dept</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {filtered.map((f) => (
                <tr key={f.id}>
                  <td><strong>{f.fileNumber}</strong></td><td>{f.subject}</td><td>{f.originDistrict} · {f.originPacs}</td>
                  <td>{f.currentHolder}<div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{f.currentDepartment}</div></td>
                  <td><Badge variant={statusVariant(f.status)}>{f.status}</Badge> {f.overdue && <Badge variant="danger">OVERDUE</Badge>}</td>
                  <td><button className="btn btn-sm" onClick={() => setSelected(f)}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} wide title={selected ? `${selected.fileNumber} — File Movement (UI-FIL-03)` : ''} footer={<button className="btn" onClick={() => setSelected(null)}>Close</button>}>
        {selected && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge>
              <span style={{ fontSize: 13 }}>Origin: <strong>{selected.originDistrict}</strong> · Current: <strong>{selected.currentDepartment}</strong></span>
            </div>
            <div className="form-field"><label className="form-label">Movement Remarks (Demo)</label><input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional remarks..." /></div>
            <div className="quick-actions">
              {hasPerm('files:acknowledge') && <button className="btn btn-sm" onClick={() => actOnFile('RECEIVED_ACK', 'RECEIVED')}><Check size={13} /> Acknowledge</button>}
              {hasPerm('files:forward') && <button className="btn btn-sm" onClick={() => actOnFile('FORWARDED', 'FORWARDED')}><Send size={13} /> Forward</button>}
              {hasPerm('files:return') && <button className="btn btn-sm" onClick={() => actOnFile('RETURNED', 'RETURNED')}><CornerUpLeft size={13} /> Return</button>}
              {hasPerm('files:approve') && <button className="btn btn-sm btn-primary" onClick={() => actOnFile('APPROVED', 'APPROVED')}>Approve [UQ-01]</button>}
              {hasPerm('files:close') && <button className="btn btn-sm btn-primary" onClick={() => actOnFile('CLOSED', 'CLOSED')}>Close [UQ-01]</button>}
            </div>
            <h4 style={{ margin: '8px 0 4px' }}>Movement History</h4>
            <div className="timeline">
              {selected.movements.map((m, i) => (
                <div className="timeline-item" key={i}>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{m.action} · {m.from} → {m.to}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{m.at} — {m.remarks}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>
    </>
  );
};

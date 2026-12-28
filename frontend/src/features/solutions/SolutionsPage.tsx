import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { CheckSquare, Clock, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoSolution } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  statusVariant, THEME_COLORS,
} from '../../components/UI';

const SOL_COLORS: Record<string, string> = {
  PENDING: THEME_COLORS.warning,
  VERIFIED: THEME_COLORS.emerald,
  REJECTED: THEME_COLORS.danger,
};

export const SolutionsPage: React.FC = () => {
  const { solutions, setSolutions, complaints, hasPerm, notify } = useApp();
  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState<DemoSolution | null>(null);
  const [remarks, setRemarks] = useState('');

  const pendingCount = solutions.filter((s) => s.verificationStatus === 'PENDING').length;
  const verifiedCount = solutions.filter((s) => s.verificationStatus === 'VERIFIED').length;
  const rejectedCount = solutions.filter((s) => s.verificationStatus === 'REJECTED').length;
  const unresolvedComplaints = complaints.filter((c) => c.status !== 'CLOSED').length;

  const pieData = useMemo(() => ([
    { name: 'PENDING', value: pendingCount },
    { name: 'VERIFIED', value: verifiedCount },
    { name: 'REJECTED', value: rejectedCount },
  ].filter((d) => d.value > 0)), [pendingCount, verifiedCount, rejectedCount]);

  const byOfficer = useMemo(() => {
    const map: Record<string, number> = {};
    solutions.forEach((s) => { map[s.officer] = (map[s.officer] || 0) + 1; });
    return Object.entries(map).map(([officer, count]) => ({ officer: officer.replace(' (Demo)', ''), count }));
  }, [solutions]);

  const visible = solutions.filter((s) => filter === 'ALL' || s.verificationStatus === filter);

  const handleDecision = (status: 'VERIFIED' | 'REJECTED') => {
    if (!selected || !remarks.trim()) return;
    setSolutions((prev) => prev.map((s) => (s.id === selected.id ? { ...s, verificationStatus: status, verifiedBy: 'Current Demo Verifier', remarks } : s)));
    notify(`Simulated: Solution ${status.toLowerCase()} (separation of duties enforced server-side in prod).`);
    setSelected(null);
    setRemarks('');
  };

  return (
    <>
      <PageHeader title="Solution Management & Verification" subtitle="FR-017–FR-021 · Versioned resolutions & reviewer sign-off · DEMO DATA — NOT LIVE GOVERNMENT DATA" />

      <Notice variant="info">
        <strong>Separation of Duties:</strong> The officer who submits a solution cannot verify their own submission. Unresolved complaints remain visible in pending reports.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Submitted Solutions" value={solutions.length} meta="All versions" icon={<CheckSquare size={18} />} accent={THEME_COLORS.deepTeal} active={filter === 'ALL'} onClick={() => setFilter('ALL')} />
        <KpiCard label="Pending Verification" value={pendingCount} meta="Awaiting reviewer" icon={<Clock size={18} />} accent={THEME_COLORS.warning} active={filter === 'PENDING'} onClick={() => setFilter('PENDING')} />
        <KpiCard label="Verified" value={verifiedCount} meta="Approved" icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.emerald} active={filter === 'VERIFIED'} onClick={() => setFilter('VERIFIED')} />
        <KpiCard label="Rejected" value={rejectedCount} meta="Sent for rework" icon={<XCircle size={18} />} accent={THEME_COLORS.danger} active={filter === 'REJECTED'} onClick={() => setFilter('REJECTED')} />
        <KpiCard label="Unresolved Complaints" value={unresolvedComplaints} meta="FR-021 invariant" icon={<AlertTriangle size={18} />} accent={THEME_COLORS.info} />
      </div>

      <div className="grid-2">
        <ChartCard title="Verification Status Breakdown" subtitle="Click slice to filter">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={82} paddingAngle={3} onClick={(d) => setFilter(d.name)} style={{ cursor: 'pointer' }} isAnimationActive>
                {pieData.map((e) => <Cell key={e.name} fill={SOL_COLORS[e.name]} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Submissions by Responsible Officer" subtitle="Computed from current demo dataset">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byOfficer}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="officer" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" name="Solutions" fill={THEME_COLORS.emerald} radius={[5, 5, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Complaint Ref</th><th>Title</th><th>Ver.</th><th>Responsible Officer</th><th>Date</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.complaintRef}</strong></td>
                  <td>{s.complaintTitle}</td>
                  <td>v{s.version}</td>
                  <td>{s.officer}</td>
                  <td>{s.date}</td>
                  <td><Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge></td>
                  <td><button className="btn btn-sm" onClick={() => setSelected(s)}>Review</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Solution Review — ${selected.complaintRef} (v${selected.version})` : ''}
        footer={
          selected && selected.verificationStatus === 'PENDING' && hasPerm('solutions:verify') ? (
            <>
              <button className="btn btn-danger" disabled={!remarks.trim()} onClick={() => handleDecision('REJECTED')}>Reject (Rework)</button>
              <button className="btn btn-primary" disabled={!remarks.trim()} onClick={() => handleDecision('VERIFIED')}>Verify Solution</button>
            </>
          ) : <button className="btn" onClick={() => setSelected(null)}>Close</button>
        }
      >
        {selected && (
          <>
            <div><strong>{selected.complaintTitle}</strong></div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Officer: {selected.officer} · Date: {selected.date}</div>
            <div className="card" style={{ background: 'var(--soft-mint)' }}>{selected.description}</div>
            {selected.remarks && <div style={{ fontSize: 12.5 }}>Previous Remarks: <em>{selected.remarks}</em></div>}
            {selected.verificationStatus === 'PENDING' && hasPerm('solutions:verify') && (
              <div className="form-field">
                <label className="form-label">Verification Remarks (Required) *</label>
                <textarea className="textarea" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Enter verification or rejection reason..." />
              </div>
            )}
          </>
        )}
      </Modal>
    </>
  );
};

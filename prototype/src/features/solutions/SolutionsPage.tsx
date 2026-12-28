import React, { useState } from 'react';
import { useApp } from '../../AppContext';
import { DemoSolution } from '../../types';
import { Badge, Modal, Notice, PageHeader, statusVariant } from '../../components/UI';

export const SolutionsPage: React.FC = () => {
  const { solutions, setSolutions, hasPerm, notify } = useApp();
  const [selected, setSelected] = useState<DemoSolution | null>(null);
  const [remarks, setRemarks] = useState('');

  const handleDecision = (status: 'VERIFIED' | 'REJECTED') => {
    if (!selected || !remarks.trim()) return;
    setSolutions((prev) => prev.map((s) => (s.id === selected.id ? { ...s, verificationStatus: status, verifiedBy: 'Current Demo Verifier', remarks } : s)));
    notify(`Simulated: Solution ${status.toLowerCase()} (separation of duties enforced server-side in prod).`);
    setSelected(null);
    setRemarks('');
  };

  return (
    <>
      <PageHeader title="Solution Management" subtitle="FR-017–FR-021 · Versioned resolutions & verification · DEMO DATA" />
      <Notice variant="info">
        <strong>Separation of Duties:</strong> The officer who submits a solution cannot verify their own submission (enforced by server rules in production). Unresolved complaints remain in pending reports.
      </Notice>
      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Complaint Ref</th><th>Title</th><th>Ver.</th><th>Responsible Officer</th><th>Date</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {solutions.map((s) => (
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
            <div className="card" style={{ background: 'var(--surface-alt)' }}>{selected.description}</div>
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

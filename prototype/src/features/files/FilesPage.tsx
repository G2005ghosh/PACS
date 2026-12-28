import React, { useState } from 'react';
import { Send, Check, CornerUpLeft } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoFileRecord } from '../../types';
import { Badge, Modal, Notice, PageHeader, statusVariant } from '../../components/UI';

export const FilesPage: React.FC = () => {
  const { files, setFiles, hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'all' | 'inbox' | 'overdue'>('all');
  const [selected, setSelected] = useState<DemoFileRecord | null>(null);
  const [remarks, setRemarks] = useState('');

  const filtered = files.filter((f) => {
    if (tab === 'inbox') return f.status === 'FORWARDED';
    if (tab === 'overdue') return f.overdue && f.status !== 'CLOSED';
    return true;
  });

  const actOnFile = (action: string, nextStatus: DemoFileRecord['status']) => {
    if (!selected) return;
    setFiles((prev) => prev.map((f) => {
      if (f.id !== selected.id) return f;
      const updated = {
        ...f,
        status: nextStatus,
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
      <PageHeader title="File Movement Monitoring" subtitle="FR-065–FR-074 · Dual-scope origin & receiver tracking (`PRM-01`) · DEMO DATA" />
      <Notice variant="info">
        <strong>Dual-Scope Access (`PRM-01`):</strong> Files remain visible to receiving officers/departments even when the file&apos;s origin district or PACS differs from the receiver&apos;s scope.
      </Notice>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All Authorized Files ({files.length})</button>
          <button className={`tab-btn ${tab === 'inbox' ? 'active' : ''}`} onClick={() => setTab('inbox')}>Inbox (Pending Ack)</button>
          <button className={`tab-btn ${tab === 'overdue' ? 'active' : ''}`} onClick={() => setTab('overdue')}>Overdue</button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>File No.</th><th>Subject</th><th>Origin</th><th>Current Holder / Dept</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {filtered.map((f) => (
                <tr key={f.id}>
                  <td><strong>{f.fileNumber}</strong></td>
                  <td>{f.subject}</td>
                  <td>{f.originDistrict} · {f.originPacs}</td>
                  <td>{f.currentHolder}<div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{f.currentDepartment}</div></td>
                  <td><Badge variant={statusVariant(f.status)}>{f.status}</Badge> {f.overdue && <Badge variant="danger">OVERDUE</Badge>}</td>
                  <td><button className="btn btn-sm" onClick={() => setSelected(f)}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        wide
        title={selected ? `${selected.fileNumber} — File Movement (UI-FIL-03)` : ''}
        footer={<button className="btn" onClick={() => setSelected(null)}>Close</button>}
      >
        {selected && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge>
              <span style={{ fontSize: 13 }}>Origin: <strong>{selected.originDistrict}</strong> · Current: <strong>{selected.currentDepartment}</strong></span>
            </div>
            <div className="form-field">
              <label className="form-label">Movement Remarks (Demo)</label>
              <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional remarks..." />
            </div>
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

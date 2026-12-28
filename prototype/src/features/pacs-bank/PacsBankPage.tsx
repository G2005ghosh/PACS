import React, { useState } from 'react';
import { GitCompareArrows, Upload } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoPacsBankStatus } from '../../types';
import { Badge, Modal, Notice, PageHeader, PendingTag, statusVariant } from '../../components/UI';

export const PacsBankPage: React.FC = () => {
  const { pacsBank, setPacsBank, hasPerm, notify } = useApp();
  const [selected, setSelected] = useState<DemoPacsBankStatus | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [vStatus, setVStatus] = useState<DemoPacsBankStatus['verificationStatus']>('VERIFIED');

  const handleVerify = () => {
    if (!selected || !remarks.trim()) return;
    setPacsBank((prev) => prev.map((p) => (p.id === selected.id ? { ...p, verificationStatus: vStatus, remarks, verifiedAt: '2026-12-28 (demo)' } : p)));
    notify(`Simulated: Verification remark saved for ${selected.pacsCode}. Master PACS & bank statuses were NOT changed.`);
    setSelected(null);
    setRemarks('');
  };

  return (
    <>
      <PageHeader
        title="PACS & Bank Account Status Comparison"
        subtitle="FR-042–FR-049 · Manual verification only · DEMO DATA"
        actions={
          <>
            {hasPerm('pacs_bank_status:compare') && (
              <button className="btn btn-primary btn-sm" onClick={() => notify('Simulated: Comparison batch executed (no status auto-mutation).')}>
                <GitCompareArrows size={13} /> Run Comparison
              </button>
            )}
            <button className="btn btn-sm" onClick={() => setImportOpen(true)}>
              <Upload size={13} /> Manual Import Fallback [UQ-08]
            </button>
          </>
        }
      />

      <Notice variant="warning">
        <strong>Governance Rule (SRS §3.7, EX-05/EX-06):</strong> Comparison <strong>never automatically changes</strong> PACS status or bank account status. Discrepancies require separate authorized manual verification.
      </Notice>

      <div className="card">
        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead><tr><th>PACS</th><th>District</th><th>Account (Masked)</th><th>PACS Status</th><th>Bank Status</th><th>Result</th><th>Verification</th><th>Action</th></tr></thead>
            <tbody>
              {pacsBank.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.pacsName}</strong><div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{p.pacsCode}</div></td>
                  <td>{p.district}</td>
                  <td><code>{p.accountMasked}</code></td>
                  <td><Badge variant={statusVariant(p.pacsStatus)}>{p.pacsStatus}</Badge></td>
                  <td><Badge variant={statusVariant(p.bankStatus)}>{p.bankStatus}</Badge></td>
                  <td><Badge variant={statusVariant(p.result)}>{p.result}</Badge></td>
                  <td><Badge variant={statusVariant(p.verificationStatus)}>{p.verificationStatus}</Badge></td>
                  <td><button className="btn btn-sm" onClick={() => { setSelected(p); setRemarks(p.remarks); }}>Inspect / Verify</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mobile-cards">
          {pacsBank.map((p) => (
            <div className="mobile-data-card" key={p.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{p.pacsName}</strong><Badge variant={statusVariant(p.result)}>{p.result}</Badge></div>
              <div style={{ fontSize: 12 }}>PACS: <strong>{p.pacsStatus}</strong> · Bank: <strong>{p.bankStatus}</strong></div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Acct: <code>{p.accountMasked}</code> · Ver: {p.verificationStatus}</div>
              <button className="btn btn-sm" onClick={() => { setSelected(p); setRemarks(p.remarks); }}>Inspect / Verify</button>
            </div>
          ))}
        </div>
      </div>

      {/* Side-by-Side Comparison Modal (UI-BNK-03 — stacks vertically on mobile!) */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        wide
        title={selected ? `Comparison Detail — ${selected.pacsName} (UI-BNK-03)` : ''}
        footer={
          selected && hasPerm('pacs_bank_status:verify') ? (
            <><button className="btn" onClick={() => setSelected(null)}>Cancel</button><button className="btn btn-primary" disabled={!remarks.trim()} onClick={handleVerify}>Save Verification (Demo)</button></>
          ) : <button className="btn" onClick={() => setSelected(null)}>Close</button>
        }
      >
        {selected && (
          <>
            <div className="grid-2">
              <div className="card" style={{ background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>PACS MASTER SNAPSHOT</div>
                <strong style={{ fontSize: 15 }}>{selected.pacsName}</strong>
                <div style={{ marginTop: 6 }}><Badge variant={statusVariant(selected.pacsStatus)}>{selected.pacsStatus}</Badge></div>
              </div>
              <div className="card" style={{ background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>BANK ACCOUNT SNAPSHOT</div>
                <strong style={{ fontSize: 15 }}>{selected.bankName}</strong>
                <div style={{ marginTop: 4 }}><code>{selected.accountMasked}</code></div>
                <div style={{ marginTop: 6 }}><Badge variant={statusVariant(selected.bankStatus)}>{selected.bankStatus}</Badge></div>
              </div>
            </div>
            <Notice variant="info">Result: <strong>{selected.result}</strong> — Recording remarks below does <strong>not</strong> mutate master statuses.</Notice>
            <div className="form-field">
              <label className="form-label">Verification Status</label>
              <select className="select" value={vStatus} onChange={(e) => setVStatus(e.target.value as DemoPacsBankStatus['verificationStatus'])}>
                <option value="VERIFIED">VERIFIED</option>
                <option value="NEEDS_ACTION">NEEDS_ACTION</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">Mandatory Remarks *</label>
              <textarea className="textarea" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </div>
          </>
        )}
      </Modal>

      {/* Manual Import Fallback Modal (UI-BNK-04) */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Manual Bank Data Import Fallback (UI-BNK-04)"
        footer={<button className="btn" onClick={() => setImportOpen(false)}>Close</button>}
      >
        <Notice variant="warning">
          <PendingTag label="PENDING APPROVAL — UQ-08" /> Per SRS §8, if a Bank Data API is unavailable, an authorized manual/file-based import process may be used subject to department approval.
        </Notice>
      </Modal>
    </>
  );
};

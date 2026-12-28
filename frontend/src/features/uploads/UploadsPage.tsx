import React, { useState } from 'react';
import { Upload, Download, RotateCcw } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_UPLOAD_ROWS } from '../../data/demoData';
import { DemoUpload } from '../../types';
import { Badge, Modal, Notice, PageHeader, PendingTag, statusVariant } from '../../components/UI';

export const UploadsPage: React.FC = () => {
  const { uploads, hasPerm, notify } = useApp();
  const [selected, setSelected] = useState<DemoUpload | null>(uploads[0] ?? null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [rowFilter, setRowFilter] = useState('ALL');

  const rows = DEMO_UPLOAD_ROWS.filter((r) => rowFilter === 'ALL' || r.status === rowFilter);

  return (
    <>
      <PageHeader
        title="Data Upload & Management"
        subtitle="FR-001–FR-008 · Excel/CSV validation, duplicate detection & re-upload · DEMO DATA"
        actions={hasPerm('uploads:upload') ? <button className="btn btn-primary" onClick={() => setUploadOpen(true)}><Upload size={15} /> New Upload (Demo)</button> : undefined}
      />

      <Notice variant="info">
        Official Excel/CSV column templates and duplicate-matching keys are provisional <PendingTag label="PENDING APPROVAL — UQ-06" />. No real files are uploaded or stored in this prototype.
      </Notice>

      <div className="card">
        <div className="card-header"><h3 className="card-title">Upload History (`UI-UPL-04`)</h3></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Ref</th><th>File Name</th><th>Entity</th><th>Total</th><th>Success</th><th>Rejected</th><th>Duplicates</th><th>Failed</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {uploads.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.ref}</strong></td>
                  <td>{u.fileName}</td>
                  <td>{u.entityType}</td>
                  <td>{u.totalRows}</td>
                  <td>{u.successRows}</td>
                  <td>{u.rejectedRows}</td>
                  <td>{u.duplicateRows}</td>
                  <td>{u.failedRows}</td>
                  <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                  <td><button className="btn btn-sm" onClick={() => setSelected(u)}>Inspect Rows</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Row Validation Detail — {selected.ref} (`UI-UPL-02`)</h3>
            <div className="quick-actions">
              <button className="btn btn-sm" onClick={() => notify('Simulated: Rejected rows CSV export generated (formula-safe).')}><Download size={13} /> Export Rejected</button>
              {hasPerm('uploads:reupload') && <button className="btn btn-sm btn-primary" onClick={() => notify('Simulated: Re-upload correction flow opened (UI-UPL-03).')}><RotateCcw size={13} /> Re-upload Corrected</button>}
            </div>
          </div>
          <div className="tabs">
            {['ALL', 'REJECTED', 'DUPLICATE', 'FAILED', 'IMPORTED', 'VALID'].map((st) => (
              <button key={st} className={`tab-btn ${rowFilter === st ? 'active' : ''}`} onClick={() => setRowFilter(st)}>{st}</button>
            ))}
          </div>
          <div className="desktop-table-wrap table-wrap">
            <table className="data-table">
              <thead><tr><th>Row #</th><th>Entity Ref</th><th>District</th><th>Status</th><th>Validation Errors</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.rowNumber}>
                    <td>{r.rowNumber}</td><td>{r.entityRef}</td><td>{r.district}</td>
                    <td><Badge variant={statusVariant(r.status)}>{r.status}</Badge></td>
                    <td>{r.errors.length ? r.errors.join('; ') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mobile-cards">
            {rows.map((r) => (
              <div className="mobile-data-card" key={r.rowNumber}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>Row #{r.rowNumber} · {r.entityRef}</strong><Badge variant={statusVariant(r.status)}>{r.status}</Badge></div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.district}</div>
                {r.errors.length > 0 && <div className="form-error">{r.errors.join('; ')}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="New Excel / CSV Upload (Demo — UI-UPL-01)"
        footer={<><button className="btn" onClick={() => setUploadOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={() => { setUploadOpen(false); notify('Simulated: Upload queued for validation (ZIP-bomb & schema checks run server-side in prod).'); }}>Simulate Upload</button></>}
      >
        <div className="form-field">
          <label className="form-label">Entity Type</label>
          <select className="select">
            <option>PACS Activity Data [Template UQ-06]</option>
            <option>Bank Status Import [Fallback UQ-08]</option>
            <option>Asset Register [Template UQ-06]</option>
          </select>
        </div>
        <div style={{ border: '2px dashed var(--border-strong)', borderRadius: 8, padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
          <Upload size={26} />
          <div style={{ marginTop: 6, fontWeight: 600 }}>Demo Dropzone (.xlsx / .xls / .csv)</div>
          <div style={{ fontSize: 12 }}>Real file parsing &amp; storage are disabled in this review-only prototype.</div>
        </div>
      </Modal>
    </>
  );
};

import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Upload, Download, RotateCcw, CheckCircle2, AlertTriangle, XCircle, Copy, Layers } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_UPLOAD_ROWS } from '../../data/demoData';
import { DemoUpload } from '../../types';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Modal, Notice, PageHeader,
  PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

export const UploadsPage: React.FC = () => {
  const { uploads, hasPerm, notify } = useApp();
  const [selected, setSelected] = useState<DemoUpload | null>(uploads[0] ?? null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [rowFilter, setRowFilter] = useState('ALL');

  const totals = useMemo(() => ({
    completed: uploads.filter((u) => u.status === 'COMPLETED').length,
    partial: uploads.filter((u) => u.status === 'PARTIAL').length,
    failed: uploads.filter((u) => u.status === 'FAILED').length,
    successRows: uploads.reduce((s, u) => s + u.successRows, 0),
    rejectedRows: uploads.reduce((s, u) => s + u.rejectedRows, 0),
    duplicateRows: uploads.reduce((s, u) => s + u.duplicateRows, 0),
    failedRows: uploads.reduce((s, u) => s + u.failedRows, 0),
  }), [uploads]);

  const batchChart = uploads.map((u) => ({
    ref: u.ref.replace('UPL-2026-', '#'),
    success: u.successRows,
    rejected: u.rejectedRows,
    duplicate: u.duplicateRows,
    failed: u.failedRows,
  }));

  const breakdownPie = [
    { name: 'Success', value: totals.successRows, color: THEME_COLORS.emerald },
    { name: 'Rejected', value: totals.rejectedRows, color: THEME_COLORS.warning },
    { name: 'Duplicates', value: totals.duplicateRows, color: THEME_COLORS.info },
    { name: 'Failed', value: totals.failedRows, color: THEME_COLORS.danger },
  ].filter((d) => d.value > 0);

  const visibleUploads = uploads.filter((u) => batchFilter === 'ALL' || u.status === batchFilter);
  const rows = DEMO_UPLOAD_ROWS.filter((r) => rowFilter === 'ALL' || r.status === rowFilter);

  return (
    <>
      <PageHeader
        title="Data Upload & Validation Workspace"
        subtitle="FR-001–FR-008 · Excel/CSV validation, duplicate detection & correction · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={hasPerm('uploads:upload') ? <button className="btn btn-primary" onClick={() => setUploadOpen(true)}><Upload size={15} /> New Upload (Demo)</button> : undefined}
      />

      <Notice variant="info">
        Official Excel/CSV column templates and duplicate-matching keys are provisional <PendingTag label="PENDING APPROVAL — UQ-06" />. No real files are uploaded or stored in this prototype.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Uploads" value={uploads.length} meta="Demo batches" icon={<Layers size={18} />} accent={THEME_COLORS.deepTeal} active={batchFilter === 'ALL'} onClick={() => setBatchFilter('ALL')} />
        <KpiCard label="Completed" value={totals.completed} meta="Clean batches" icon={<CheckCircle2 size={18} />} accent={THEME_COLORS.emerald} active={batchFilter === 'COMPLETED'} onClick={() => setBatchFilter('COMPLETED')} />
        <KpiCard label="Partial" value={totals.partial} meta="Needs correction" icon={<AlertTriangle size={18} />} accent={THEME_COLORS.warning} active={batchFilter === 'PARTIAL'} onClick={() => setBatchFilter('PARTIAL')} />
        <KpiCard label="Failed" value={totals.failed} meta="Click to filter" icon={<XCircle size={18} />} accent={THEME_COLORS.danger} active={batchFilter === 'FAILED'} onClick={() => setBatchFilter('FAILED')} />
        <KpiCard label="Duplicate Rows" value={totals.duplicateRows} meta={`${totals.rejectedRows} rejected rows`} icon={<Copy size={18} />} accent={THEME_COLORS.info} />
      </div>

      <div className="grid-2">
        <ChartCard title="Batch Validation Outcome" subtitle="Success vs. Rejected vs. Duplicate vs. Failed rows">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={batchChart}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="ref" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
              <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="success" stackId="a" name="Success" fill={THEME_COLORS.emerald} isAnimationActive />
              <Bar dataKey="rejected" stackId="a" name="Rejected" fill={THEME_COLORS.warning} isAnimationActive />
              <Bar dataKey="duplicate" stackId="a" name="Duplicates" fill={THEME_COLORS.info} isAnimationActive />
              <Bar dataKey="failed" stackId="a" name="Failed" fill={THEME_COLORS.danger} radius={[4, 4, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Overall Row Quality Breakdown" subtitle="Derived directly from demo upload batches">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={breakdownPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={84} paddingAngle={3} isAnimationActive>
                {breakdownPie.map((e) => <Cell key={e.name} fill={e.color} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="card-header"><h3 className="card-title">Upload History ({visibleUploads.length})</h3></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Ref</th><th>File Name</th><th>Entity</th><th>Total</th><th>Success</th><th>Rejected</th><th>Duplicates</th><th>Failed</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {visibleUploads.map((u) => (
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
                  <td><button className="btn btn-sm" onClick={() => setSelected(u)}>Inspect</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Row Validation Detail — {selected.ref} ({selected.fileName})</h3>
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
                    <td>{r.rowNumber}</td><td><strong>{r.entityRef}</strong></td><td>{r.district}</td>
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

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="New Excel / CSV Upload (Demo — UI-UPL-01)" footer={<><button className="btn" onClick={() => setUploadOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={() => { setUploadOpen(false); notify('Simulated: Upload queued for validation (ZIP-bomb & schema checks run server-side in prod).'); }}>Simulate Upload</button></>}>
        <div className="form-field">
          <label className="form-label">Entity Type</label>
          <select className="select">
            <option>PACS Activity Data [Template UQ-06]</option>
            <option>Bank Status Import [Fallback UQ-08]</option>
            <option>Asset Register [Template UQ-06]</option>
          </select>
        </div>
        <div style={{ border: '2px dashed var(--border-strong)', borderRadius: 8, padding: 28, textAlign: 'center', color: 'var(--text-muted)', background: 'var(--soft-mint)' }}>
          <Upload size={26} />
          <div style={{ marginTop: 6, fontWeight: 600 }}>Demo Dropzone (.xlsx / .xls / .csv)</div>
          <div style={{ fontSize: 12 }}>Real file parsing &amp; storage are disabled in this review-only prototype.</div>
        </div>
      </Modal>
    </>
  );
};

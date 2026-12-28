import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useApp } from '../../AppContext';
import { CHART_DISTRICT_DATA } from '../../data/demoData';
import { Badge, Notice, PageHeader, PendingTag } from '../../components/UI';

export const ReportsPage: React.FC = () => {
  const { notify } = useApp();
  const [reportType, setReportType] = useState('District Summary');
  const [tab, setTab] = useState<'builder' | 'history'>('builder');
  const [jobs, setJobs] = useState([
    { id: 'RJ-2026-011', type: 'District Summary', format: 'EXCEL', requestedAt: '2026-12-27 15:20', status: 'COMPLETED' },
    { id: 'RJ-2026-010', type: 'PACS & Bank Mismatch', format: 'PDF', requestedAt: '2026-12-26 10:05', status: 'COMPLETED' },
  ]);

  const triggerExport = (format: 'EXCEL' | 'PDF') => {
    const id = `RJ-2026-0${12 + jobs.length}`;
    setJobs((prev) => [{ id, type: reportType, format, requestedAt: 'Just now (demo)', status: 'QUEUED' }, ...prev]);
    notify(`Simulated: Async ${format} export ${id} queued (formula-safe & redacted — no real file generated).`);
  };

  return (
    <>
      <PageHeader title="Reports & Analytics" subtitle="FR-029–FR-034, FR-079, FR-084 · Scoped exports & history · DEMO DATA" />
      <Notice variant="info">
        Official PDF branding, report templates &amp; financial year rules are provisional <PendingTag label="PENDING APPROVAL — UQ-13" />. All exports exclude encrypted/plaintext bank account numbers and secrets (<code>SEC-04</code>).
      </Notice>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'builder' ? 'active' : ''}`} onClick={() => setTab('builder')}>Report Builder (`UI-RPT-01`)</button>
          <button className={`tab-btn ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>Export History (`UI-RPT-03`)</button>
        </div>

        {tab === 'builder' ? (
          <>
            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <select className="select" value={reportType} onChange={(e) => setReportType(e.target.value)}>
                <option>District Summary</option>
                <option>Society-wise Report</option>
                <option>PACS-wise Report</option>
                <option>Complaints &amp; Overdue Report</option>
                <option>Daily/Monthly Attendance Report</option>
                <option>PACS &amp; Bank Mismatch Report</option>
                <option>Loan-Type-Wise Report</option>
                <option>Asset &amp; Location Report</option>
                <option>File Movement Aging Report</option>
              </select>
              <input className="input" type="date" defaultValue="2026-12-01" />
              <input className="input" type="date" defaultValue="2026-12-28" />
              <button className="btn btn-primary btn-sm" onClick={() => triggerExport('EXCEL')}><Download size={13} /> Export Excel (Demo)</button>
              <button className="btn btn-sm" onClick={() => triggerExport('PDF')}><Download size={13} /> Export PDF (Demo)</button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>District</th><th>Resolved Complaints</th><th>Pending Complaints</th><th>Bank Mismatches</th><th>Attendance % (Demo)</th></tr></thead>
                <tbody>
                  {CHART_DISTRICT_DATA.map((d) => (
                    <tr key={d.district}><td><strong>{d.district}</strong></td><td>{d.resolved}</td><td>{d.pending}</td><td>{d.mismatches}</td><td>{d.attendancePct}%</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Job ID</th><th>Report Type</th><th>Format</th><th>Requested</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td><strong>{j.id}</strong></td><td>{j.type}</td><td>{j.format}</td><td>{j.requestedAt}</td>
                    <td><Badge variant={j.status === 'COMPLETED' ? 'success' : 'warning'}>{j.status}</Badge></td>
                    <td><button className="btn btn-sm" onClick={() => notify('Simulated download only (no file stored).')}>Download</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
};

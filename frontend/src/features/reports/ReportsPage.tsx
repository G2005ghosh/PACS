import React, { useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { Download, BarChart3, FileCheck, Clock, MapPin } from 'lucide-react';
import { useApp } from '../../AppContext';
import { CHART_COMPLAINT_TREND, CHART_DISTRICT_DATA, DEMO_DISTRICTS } from '../../data/demoData';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Notice, PageHeader,
  PendingTag, THEME_COLORS,
} from '../../components/UI';

const REPORT_CATEGORIES = [
  'District Summary',
  'Complaints & Overdue Trend',
  'PACS & Bank Mismatch Report',
  'Loan-Type-Wise Report',
  'Asset Status Summary',
  'Upload Quality Summary',
];

export const ReportsPage: React.FC = () => {
  const { pacsBank, loanTypes, assets, uploads, notify } = useApp();
  const [reportType, setReportType] = useState(REPORT_CATEGORIES[0]);
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [tab, setTab] = useState<'builder' | 'history'>('builder');
  const [jobs, setJobs] = useState([
    { id: 'RJ-2026-011', type: 'District Summary', format: 'EXCEL', requestedAt: '2026-12-27 15:20', status: 'COMPLETED' },
    { id: 'RJ-2026-010', type: 'PACS & Bank Mismatch Report', format: 'PDF', requestedAt: '2026-12-26 10:05', status: 'COMPLETED' },
  ]);

  const districtRows = CHART_DISTRICT_DATA.filter((d) => districtFilter === 'ALL' || d.district === districtFilter);

  const bankPie = [
    { name: 'Matched', value: pacsBank.filter((p) => p.result === 'MATCHED').length, color: THEME_COLORS.emerald },
    { name: 'Mismatch', value: pacsBank.filter((p) => p.result === 'MISMATCH').length, color: THEME_COLORS.danger },
    { name: 'Missing', value: pacsBank.filter((p) => p.result === 'MISSING_BANK_RECORD').length, color: THEME_COLORS.warning },
  ].filter((x) => x.value > 0);

  const assetPie = [
    { name: 'Active', value: assets.filter((a) => a.status === 'ACTIVE').length, color: THEME_COLORS.emerald },
    { name: 'Transferred', value: assets.filter((a) => a.status === 'TRANSFERRED').length, color: THEME_COLORS.info },
    { name: 'Damaged', value: assets.filter((a) => a.status === 'DAMAGED').length, color: THEME_COLORS.warning },
    { name: 'Disposed', value: assets.filter((a) => a.status === 'DISPOSED').length, color: THEME_COLORS.danger },
  ].filter((x) => x.value > 0);

  const triggerExport = (format: 'EXCEL' | 'PDF') => {
    const id = `RJ-2026-0${12 + jobs.length}`;
    setJobs((prev) => [{ id, type: reportType, format, requestedAt: 'Just now (demo)', status: 'QUEUED' }, ...prev]);
    notify(`Simulated: Async ${format} export ${id} queued (formula-safe & redacted).`);
  };

  return (
    <>
      <PageHeader title="Reports & Analytics Workspace" subtitle="FR-029–FR-034, FR-079, FR-084 · Interactive analytical summaries & async exports · DEMO DATA" />
      <Notice variant="info">
        Official PDF branding, report templates &amp; financial year rules are provisional <PendingTag label="PENDING APPROVAL — UQ-13" />. All exports exclude sensitive bank fields &amp; secrets (<code>SEC-04</code>).
      </Notice>

      <div className="kpi-grid">
        <KpiCard label="Report Categories" value={REPORT_CATEGORIES.length} meta="Interactive previews" icon={<BarChart3 size={18} />} accent={THEME_COLORS.deepTeal} />
        <KpiCard label="Completed Exports" value={jobs.filter((j) => j.status === 'COMPLETED').length} meta="Download history" icon={<FileCheck size={18} />} accent={THEME_COLORS.emerald} />
        <KpiCard label="Queued Jobs" value={jobs.filter((j) => j.status === 'QUEUED').length} meta="Async background queue" icon={<Clock size={18} />} accent={THEME_COLORS.warning} />
        <KpiCard label="Districts Covered" value={DEMO_DISTRICTS.length} meta="Scoped dynamically" icon={<MapPin size={18} />} accent={THEME_COLORS.info} />
      </div>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'builder' ? 'active' : ''}`} onClick={() => setTab('builder')}>Analytical Builder (`UI-RPT-01`)</button>
          <button className={`tab-btn ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>Export History (`UI-RPT-03`)</button>
        </div>

        {tab === 'builder' ? (
          <>
            <div className="filter-bar" style={{ marginBottom: 16 }}>
              <select className="select" value={reportType} onChange={(e) => setReportType(e.target.value)} style={{ minWidth: 220 }}>
                {REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="select" value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
                <option value="ALL">All Districts</option>
                {CHART_DISTRICT_DATA.map((d) => <option key={d.district} value={d.district}>{d.district}</option>)}
              </select>
              <input className="input" type="date" defaultValue="2026-12-01" />
              <input className="input" type="date" defaultValue="2026-12-28" />
              <button className="btn btn-primary btn-sm" onClick={() => triggerExport('EXCEL')}><Download size={13} /> Export Excel</button>
              <button className="btn btn-sm" onClick={() => triggerExport('PDF')}><Download size={13} /> Export PDF</button>
            </div>

            <div className="grid-2" style={{ marginBottom: 16 }}>
              <ChartCard title={`Visual Preview — ${reportType}`} height={250}>
                <ResponsiveContainer width="100%" height="100%">
                  {reportType === 'Complaints & Overdue Trend' ? (
                    <LineChart data={CHART_COMPLAINT_TREND}>
                      <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
                      <XAxis dataKey="period" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
                      <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line type="monotone" dataKey="opened" stroke={THEME_COLORS.deepTeal} strokeWidth={2.5} isAnimationActive />
                      <Line type="monotone" dataKey="resolved" stroke={THEME_COLORS.emerald} strokeWidth={2.5} isAnimationActive />
                    </LineChart>
                  ) : reportType === 'PACS & Bank Mismatch Report' ? (
                    <PieChart>
                      <Pie data={bankPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={84} paddingAngle={3} isAnimationActive>
                        {bankPie.map((e) => <Cell key={e.name} fill={e.color} />)}
                      </Pie>
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <Legend />
                    </PieChart>
                  ) : reportType === 'Asset Status Summary' ? (
                    <PieChart>
                      <Pie data={assetPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={84} paddingAngle={3} isAnimationActive>
                        {assetPie.map((e) => <Cell key={e.name} fill={e.color} />)}
                      </Pie>
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <Legend />
                    </PieChart>
                  ) : reportType === 'Loan-Type-Wise Report' ? (
                    <BarChart data={loanTypes}>
                      <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
                      <XAxis dataKey="code" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
                      <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <Bar dataKey="accountCount" name="Accounts" fill={THEME_COLORS.emerald} radius={[5, 5, 0, 0]} isAnimationActive />
                    </BarChart>
                  ) : reportType === 'Upload Quality Summary' ? (
                    <BarChart data={uploads}>
                      <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
                      <XAxis dataKey="ref" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11 }} />
                      <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <Legend />
                      <Bar dataKey="successRows" stackId="a" name="Success" fill={THEME_COLORS.emerald} isAnimationActive />
                      <Bar dataKey="rejectedRows" stackId="a" name="Rejected" fill={THEME_COLORS.warning} isAnimationActive />
                      <Bar dataKey="duplicateRows" stackId="a" name="Duplicates" fill={THEME_COLORS.info} isAnimationActive />
                    </BarChart>
                  ) : (
                    <BarChart data={districtRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
                      <XAxis dataKey="district" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 12 }} />
                      <YAxis tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <Legend />
                      <Bar dataKey="resolved" name="Resolved" fill={THEME_COLORS.emerald} radius={[5, 5, 0, 0]} isAnimationActive />
                      <Bar dataKey="pending" name="Pending" fill={THEME_COLORS.warning} radius={[5, 5, 0, 0]} isAnimationActive />
                      <Bar dataKey="mismatches" name="Mismatch" fill={THEME_COLORS.danger} radius={[5, 5, 0, 0]} isAnimationActive />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </ChartCard>

              <div className="card" style={{ background: 'var(--soft-mint)' }}>
                <h4 style={{ margin: '0 0 8px' }}>Preview Summary — {districtFilter === 'ALL' ? 'All Districts' : districtFilter}</h4>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>District</th><th>Resolved</th><th>Pending</th><th>Mismatches</th></tr></thead>
                    <tbody>
                      {districtRows.map((d) => (
                        <tr key={d.district}><td><strong>{d.district}</strong></td><td>{d.resolved}</td><td>{d.pending}</td><td>{d.mismatches}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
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

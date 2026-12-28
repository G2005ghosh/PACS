import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line,
  PieChart, Pie, Cell, CartesianGrid, Legend,
} from 'recharts';
import {
  Building2, Users, Upload, MessageSquareWarning, CalendarCheck, GitCompareArrows,
  Package, FolderKanban, ShieldAlert, Plus, RefreshCw, FileSpreadsheet, BookOpen,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import {
  CHART_COMPLAINT_TREND,
  CHART_DISTRICT_DATA,
  DEMO_ATTENDANCE,
  DEMO_AUDIT_LOGS,
  DEMO_BANK_ACCOUNTS,
  DEMO_DISTRICTS,
  DEMO_SOCIETIES,
} from '../../data/demoData';
import {
  Badge, EmptyState, KpiCard, Notice, PageHeader, PendingTag, SkeletonBlock, statusVariant,
} from '../../components/UI';

const PIE_COLORS = ['#b42318', '#a15c07', '#175cd3', '#18794e'];

export const DashboardPage: React.FC = () => {
  const {
    roleKey, role, hasPerm, complaints, uploads, files, assets, pacsBank,
    notifications, solutions, notify,
  } = useApp();
  const navigate = useNavigate();
  const [viewState, setViewState] = useState<'normal' | 'loading' | 'empty' | 'error'>('normal');
  const [workSearch, setWorkSearch] = useState('');

  const pendingComplaints = complaints.filter((c) => c.status !== 'CLOSED');
  const overdueComplaints = complaints.filter((c) => c.overdue && c.status !== 'CLOSED');
  const pendingFiles = files.filter((f) => f.status !== 'CLOSED');
  const overdueFiles = files.filter((f) => f.overdue && f.status !== 'CLOSED');
  const mismatchedBank = pacsBank.filter((p) => p.result !== 'MATCHED');
  const rejectedUploads = uploads.reduce((sum, u) => sum + u.rejectedRows, 0);
  const duplicateUploads = uploads.reduce((sum, u) => sum + u.duplicateRows, 0);
  const pendingSolutions = solutions.filter((s) => s.verificationStatus === 'PENDING');

  const complaintPie = [
    { name: 'Escalated', value: complaints.filter((c) => c.status === 'ESCALATED').length },
    { name: 'In Process', value: complaints.filter((c) => ['UNDER_PROCESS', 'ASSIGNED'].includes(c.status)).length },
    { name: 'Solution Sub.', value: complaints.filter((c) => c.status === 'SOLUTION_SUBMITTED').length },
    { name: 'Closed', value: complaints.filter((c) => c.status === 'CLOSED').length },
  ].filter((d) => d.value > 0);

  const pendingWorkRows = [
    ...pendingComplaints.map((c) => ({
      id: c.ref, type: 'Complaint', title: c.title, jurisdiction: `${c.district} · ${c.pacs}`,
      status: c.status, overdue: c.overdue, to: '/complaints',
    })),
    ...pendingFiles.map((f) => ({
      id: f.fileNumber, type: 'File Movement', title: f.subject, jurisdiction: f.currentDepartment,
      status: f.status, overdue: f.overdue, to: '/files',
    })),
    ...uploads.filter((u) => u.rejectedRows > 0 || u.duplicateRows > 0).map((u) => ({
      id: u.ref, type: 'Upload Correction', title: `${u.fileName} (${u.rejectedRows} rej, ${u.duplicateRows} dup)`,
      jurisdiction: u.jurisdiction, status: u.status, overdue: false, to: '/uploads',
    })),
  ].filter((r) => `${r.id} ${r.type} ${r.title} ${r.jurisdiction}`.toLowerCase().includes(workSearch.toLowerCase()));

  const renderStateSwitcher = () => (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Demo State:</span>
      {(['normal', 'loading', 'empty', 'error'] as const).map((st) => (
        <button
          key={st}
          className={`btn btn-sm ${viewState === st ? 'btn-primary' : ''}`}
          onClick={() => setViewState(st)}
        >
          {st.charAt(0).toUpperCase() + st.slice(1)}
        </button>
      ))}
    </div>
  );

  if (viewState === 'loading') {
    return (
      <>
        <PageHeader title={`${role.shortLabel} Dashboard`} subtitle="Simulated loading skeleton state" actions={renderStateSwitcher()} />
        <div className="kpi-grid">{[1, 2, 3, 4].map((i) => <div key={i} className="card"><SkeletonBlock rows={2} /></div>)}</div>
        <div className="card"><SkeletonBlock rows={6} /></div>
      </>
    );
  }

  if (viewState === 'empty') {
    return (
      <>
        <PageHeader title={`${role.shortLabel} Dashboard`} subtitle="Simulated empty-data state (never uses fake zero stats)" actions={renderStateSwitcher()} />
        <div className="card">
          <EmptyState
            title="No records available for this jurisdiction"
            description="When no live records exist or an external API is not configured, dashboards display an explicit empty state rather than fabricated zeros."
            action={<button className="btn btn-primary" onClick={() => setViewState('normal')}>Return to Demo Data</button>}
          />
        </div>
      </>
    );
  }

  if (viewState === 'error') {
    return (
      <>
        <PageHeader title={`${role.shortLabel} Dashboard`} subtitle="Simulated API error state" actions={renderStateSwitcher()} />
        <Notice variant="danger">
          <strong>Unable to load live dashboard metrics (DEMO ERROR STATE).</strong> Request ID: <code>req-demo-err-500</code>.
          No fabricated fallback figures are shown. <button className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => setViewState('normal')}>Retry</button>
        </Notice>
      </>
    );
  }

  // e-Course User (isolated — zero PACS/bank access)
  if (roleKey === 'ECOURSE_USER') {
    return (
      <>
        <PageHeader
          title="e-Course User Dashboard"
          subtitle="Restricted strictly to assigned courses · Zero access to PACS, banking, complaints, assets or files"
          actions={renderStateSwitcher()}
        />
        <Notice variant="info">
          <strong>e-Course Module Placeholder</strong> <PendingTag label="PENDING APPROVAL — UQ-02" /> — The SRS lists e-Course users in §2.1/§2.2 without functional requirements in §3 or §6. No unapproved course logic has been invented.
        </Notice>
        <div className="kpi-grid cols-3">
          <KpiCard label="Assigned Courses" value="—" meta="Pending UQ-02 module spec" icon={<BookOpen size={17} />} />
          <KpiCard label="Completed Courses" value="—" meta="Pending UQ-02 module spec" icon={<BookOpen size={17} />} />
          <KpiCard label="Unread Notifications" value={notifications.filter((n) => !n.read).length} meta="Demo in-app alerts" icon={<ShieldAlert size={17} />} />
        </div>
        <div className="card">
          <EmptyState
            title="e-Course catalog awaiting specification approval"
            description="Once the department approves e-Course functional requirements (UQ-02), assigned courses will appear here."
          />
        </div>
      </>
    );
  }

  // Other Authorized Users (dynamic widget grid)
  if (roleKey === 'OTHER_USER') {
    return (
      <>
        <PageHeader
          title="Authorized Module Dashboard (Custom Scope)"
          subtitle="Dynamically renders ONLY widgets for granted permissions — fail-closed if allow-list is empty"
          actions={renderStateSwitcher()}
        />
        <Notice variant="info">
          Showing demo custom permission bundle: <strong>Assets &amp; File Movement only</strong>. Complaints, Banking, Uploads, Attendance, Users &amp; Settings are hidden.
        </Notice>
        <div className="kpi-grid cols-3">
          <KpiCard label="Assigned Assets" value={assets.length} meta="Demo custom scope" icon={<Package size={17} />} />
          <KpiCard label="Pending Files" value={pendingFiles.length} meta={`${overdueFiles.length} overdue`} icon={<FolderKanban size={17} />} />
          <KpiCard label="Unread Notifications" value={notifications.filter((n) => !n.read).length} meta="Self-scoped alerts" icon={<ShieldAlert size={17} />} />
        </div>
        <div className="grid-2">
          <div className="card">
            <div className="card-header"><h3 className="card-title">Assigned Assets (Demo)</h3><button className="btn btn-sm" onClick={() => navigate('/assets')}>Open Assets</button></div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Asset ID</th><th>Name</th><th>Status</th></tr></thead>
                <tbody>{assets.map((a) => <tr key={a.id}><td>{a.assetId}</td><td>{a.name}</td><td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td></tr>)}</tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <div className="card-header"><h3 className="card-title">Pending Files (Demo)</h3><button className="btn btn-sm" onClick={() => navigate('/files')}>Open Files</button></div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>File No.</th><th>Subject</th><th>Status</th></tr></thead>
                <tbody>{pendingFiles.map((f) => <tr key={f.id}><td>{f.fileNumber}</td><td>{f.subject}</td><td><Badge variant={statusVariant(f.status)}>{f.status}</Badge></td></tr>)}</tbody>
              </table>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={`${role.label} — Dashboard`}
        subtitle={`${role.description} · Showing DEMO DATA — NOT LIVE GOVERNMENT DATA`}
        actions={renderStateSwitcher()}
      />

      {roleKey === 'OPERATOR_PREVIEW' && (
        <Notice variant="warning">
          <strong>Provisional Operator Preview:</strong> Operator is <strong>not</strong> a permanent SRS role. Reference files (<code>Dashboard Solution.docx</code> and Operator wireframe image) were not found in <code>d:\PC\Blogs\pacs\</code>, so this preview implements the requested sections strictly against Docs 00–10. <PendingTag label="ROLE MAPPING PENDING" />
        </Notice>
      )}

      {roleKey === 'CEO_DRC' && (
        <Notice variant="warning">
          <strong>Scope &amp; Permissions Pending:</strong> Exact CEO/DRC reporting lines and Audit Log visibility remain provisional. <PendingTag label="PENDING APPROVAL — UQ-01" />
        </Notice>
      )}

      {/* Quick Actions (permission-gated) */}
      <div className="card" style={{ padding: '12px 16px' }}>
        <div className="card-header" style={{ marginBottom: 8 }}>
          <h3 className="card-title">Quick Actions (Permission-Gated Preview)</h3>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Actions appear only for granted demo permissions</span>
        </div>
        <div className="quick-actions">
          {hasPerm('users:create') && <button className="btn btn-primary btn-sm" onClick={() => navigate('/users')}><Plus size={14} /> Create User</button>}
          {hasPerm('uploads:upload') && <button className="btn btn-sm" onClick={() => navigate('/uploads')}><Upload size={14} /> Upload Excel/CSV</button>}
          <button className="btn btn-sm" onClick={() => navigate('/complaints')}><MessageSquareWarning size={14} /> Register Complaint</button>
          {hasPerm('pacs_bank_status:compare') && <button className="btn btn-sm" onClick={() => { notify('Simulated: Status comparison triggered (no live DB changes).'); navigate('/pacs-bank-status'); }}><GitCompareArrows size={14} /> Run Comparison</button>}
          {hasPerm('attendance:sync') && <button className="btn btn-sm" onClick={() => { notify('Simulated: Attendance API unavailable — pending UQ-07.'); navigate('/attendance'); }}><RefreshCw size={14} /> Trigger Sync</button>}
          {hasPerm('files:forward') && <button className="btn btn-sm" onClick={() => navigate('/files')}><FolderKanban size={14} /> Forward File</button>}
          {hasPerm('reports:export') && <button className="btn btn-sm" onClick={() => navigate('/reports')}><FileSpreadsheet size={14} /> Export Report</button>}
        </div>
      </div>

      {/* KPI Cards */}
      <div className={`kpi-grid ${roleKey === 'CENTRAL_ADMIN' ? 'cols-5' : ''}`}>
        {(roleKey === 'CENTRAL_ADMIN' || roleKey === 'CEO_DRC') && (
          <KpiCard label="Total Societies" value={DEMO_SOCIETIES.length} meta={`${DEMO_DISTRICTS.length} districts (demo)`} icon={<Building2 size={16} />} />
        )}
        <KpiCard label="Registered PACS" value={roleKey === 'PACS_USER' ? 1 : 4} meta={roleKey === 'PACS_USER' ? 'Own PACS only' : 'Demo dataset'} icon={<Building2 size={16} />} />
        {(roleKey === 'CENTRAL_ADMIN' || roleKey === 'SOCIETY_ADMIN') && (
          <KpiCard label="Active Users" value={6} meta="1 locked (demo)" icon={<Users size={16} />} />
        )}
        <KpiCard label="Data Uploads" value={uploads.length} meta={`${rejectedUploads} rejected · ${duplicateUploads} dup`} icon={<Upload size={16} />} />
        <KpiCard label="Complaints" value={complaints.length} meta={`${pendingComplaints.length} pending · ${overdueComplaints.length} overdue`} icon={<MessageSquareWarning size={16} />} accent="#b42318" />
        <KpiCard
          label="Daily Attendance"
          value="API N/A"
          meta="Unavailable [UQ-07] — never shown as 0"
          icon={<CalendarCheck size={16} />}
          accent="#a15c07"
        />
        <KpiCard label="PACS / Bank Status" value={mismatchedBank.length} meta="Mismatch / missing records" icon={<GitCompareArrows size={16} />} accent="#b42318" />
        <KpiCard label="Assets" value={assets.length} meta={`${assets.filter((a) => a.status === 'DAMAGED').length} damaged`} icon={<Package size={16} />} />
        <KpiCard label="File Movement" value={pendingFiles.length} meta={`${overdueFiles.length} overdue`} icon={<FolderKanban size={16} />} />
      </div>

      {/* Charts Row */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              {roleKey === 'CENTRAL_ADMIN' || roleKey === 'CEO_DRC'
                ? 'District-wise Performance (DEMO DATA)'
                : 'Complaint Status Breakdown (DEMO DATA)'}
            </h3>
          </div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              {roleKey === 'CENTRAL_ADMIN' || roleKey === 'CEO_DRC' ? (
                <BarChart data={CHART_DISTRICT_DATA}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf1" />
                  <XAxis dataKey="district" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="resolved" name="Resolved" fill="#18794e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pending" name="Pending" fill="#a15c07" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="mismatches" name="Bank Mismatch" fill="#b42318" radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : (
                <PieChart>
                  <Pie data={complaintPie} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                    {complaintPie.map((_, idx) => <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><h3 className="card-title">Complaint Trend (Opened vs. Resolved — DEMO DATA)</h3></div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={CHART_COMPLAINT_TREND}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ebf1" />
                <XAxis dataKey="period" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="opened" name="Opened" stroke="#14497c" strokeWidth={2} />
                <Line type="monotone" dataKey="resolved" name="Resolved" stroke="#18794e" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* My Pending Work Table (with search) */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">My Pending Work ({pendingWorkRows.length} items — DEMO DATA)</h3>
          <input
            className="input"
            placeholder="Filter pending work..."
            value={workSearch}
            onChange={(e) => setWorkSearch(e.target.value)}
            style={{ maxWidth: 240 }}
          />
        </div>
        <div className="desktop-table-wrap table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Ref</th><th>Type</th><th>Title</th><th>Jurisdiction</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {pendingWorkRows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.id}</strong></td>
                  <td>{row.type}</td>
                  <td>{row.title}</td>
                  <td>{row.jurisdiction}</td>
                  <td>
                    <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                    {row.overdue && <> <Badge variant="danger">OVERDUE</Badge></>}
                  </td>
                  <td><button className="btn btn-sm" onClick={() => navigate(row.to)}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mobile-cards">
          {pendingWorkRows.map((row) => (
            <div className="mobile-data-card" key={row.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <strong>{row.id}</strong>
                <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
              </div>
              <div>{row.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.type} · {row.jurisdiction}</div>
              <button className="btn btn-sm" onClick={() => navigate(row.to)}>Open</button>
            </div>
          ))}
        </div>
      </div>

      {/* Summary Panels: Notifications, Attendance, Uploads, Bank/Assets */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Notifications</h3>
            <button className="btn btn-sm" onClick={() => navigate('/notifications')}>View All</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {notifications.slice(0, 4).map((n) => (
              <div key={n.id} style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: n.read ? '#fff' : '#f5f9ff' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>{n.title}</strong>
                  <Badge variant={n.severity === 'danger' ? 'danger' : n.severity === 'warning' ? 'warning' : 'info'}>{n.module}</Badge>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{n.message}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Attendance Status <PendingTag label="UQ-07" /></h3>
            <button className="btn btn-sm" onClick={() => navigate('/attendance')}>Attendance</button>
          </div>
          <Notice variant="warning">
            External Attendance API is not yet configured. Missing or unavailable units display <strong>Unavailable</strong> — never <strong>0</strong>.
          </Notice>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>PACS</th><th>Present / Absent</th><th>Status</th></tr></thead>
              <tbody>
                {DEMO_ATTENDANCE.map((a) => (
                  <tr key={a.id}>
                    <td>{a.pacs}</td>
                    <td>{a.present === null ? 'Unavailable' : `${a.present} / ${a.absent}`}</td>
                    <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Upload Status (Incl. Duplicates &amp; Corrections)</h3>
            <button className="btn btn-sm" onClick={() => navigate('/uploads')}>Open Uploads</button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Ref</th><th>Success</th><th>Rejected</th><th>Duplicates</th><th>Status</th></tr></thead>
              <tbody>
                {uploads.map((u) => (
                  <tr key={u.id}>
                    <td>{u.ref}</td>
                    <td>{u.successRows}</td>
                    <td>{u.rejectedRows}</td>
                    <td>{u.duplicateRows}</td>
                    <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              {roleKey === 'PACS_USER' ? 'Own Bank Accounts (Masked)' : 'Verification & Solutions Queue'}
            </h3>
            <button className="btn btn-sm" onClick={() => navigate(roleKey === 'PACS_USER' ? '/loan-types' : '/solutions')}>
              View Module
            </button>
          </div>
          {roleKey === 'PACS_USER' ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Bank</th><th>Account (Masked)</th><th>Status</th></tr></thead>
                <tbody>
                  {DEMO_BANK_ACCOUNTS.slice(0, 2).map((b) => (
                    <tr key={b.id}><td>{b.bankName}</td><td><code>{b.accountMasked}</code></td><td><Badge variant={statusVariant(b.status)}>{b.status}</Badge></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Complaint</th><th>Officer</th><th>Status</th></tr></thead>
                <tbody>
                  {solutions.map((s) => (
                    <tr key={s.id}><td>{s.complaintRef}</td><td>{s.officer}</td><td><Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Central Admin Audit Activity Snapshot */}
      {roleKey === 'CENTRAL_ADMIN' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Audit Activity (Read-Only · DEMO DATA)</h3>
            <button className="btn btn-sm" onClick={() => navigate('/audit-logs')}>All Audit Logs</button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Time</th><th>Actor</th><th>Module</th><th>Action</th><th>Ref</th><th>Outcome</th></tr></thead>
              <tbody>
                {DEMO_AUDIT_LOGS.map((l) => (
                  <tr key={l.id}>
                    <td>{l.at}</td><td>{l.actor}</td><td>{l.module}</td><td><code>{l.action}</code></td>
                    <td>{l.recordRef}</td><td><Badge variant={statusVariant(l.outcome)}>{l.outcome}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {roleKey !== 'CENTRAL_ADMIN' && pendingSolutions.length > 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Pending solutions in jurisdiction: {pendingSolutions.length} · All metrics above are fictional DEMO DATA.
        </div>
      )}
    </>
  );
};

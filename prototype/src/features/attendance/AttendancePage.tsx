import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_ATTENDANCE } from '../../data/demoData';
import { Badge, KpiCard, Notice, PageHeader, PendingTag, statusVariant } from '../../components/UI';

export const AttendancePage: React.FC = () => {
  const { hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'daily' | 'missing' | 'logs'>('daily');

  const rows = tab === 'missing'
    ? DEMO_ATTENDANCE.filter((a) => ['MISSING', 'API_UNAVAILABLE', 'DELAYED'].includes(a.status))
    : DEMO_ATTENDANCE;

  return (
    <>
      <PageHeader
        title="Daily Attendance Reporting"
        subtitle="FR-035–FR-041 · External API sync, missing reports & retry logs · DEMO DATA"
        actions={hasPerm('attendance:sync') ? (
          <button className="btn btn-primary btn-sm" onClick={() => notify('Simulated: Sync blocked — external Attendance API docs pending (UQ-07).')}>
            <RefreshCw size={13} /> Trigger Sync (Demo)
          </button>
        ) : undefined}
      />

      <Notice variant="warning">
        <strong>Attendance API Not Yet Configured</strong> <PendingTag label="BLOCKED BY UQ-07" /> — Missing or unavailable records are explicitly labeled <strong>Unavailable</strong>, never displayed as <strong>0</strong>.
      </Notice>

      <div className="kpi-grid">
        <KpiCard label="Reported PACS (Demo)" value="2" meta="Present / Delayed snapshots" />
        <KpiCard label="Missing / Unavailable" value="2" meta="Shown explicitly (never 0)" />
        <KpiCard label="API Connection" value="Not Set" meta="Awaiting UQ-07 credentials" />
        <KpiCard label="Last Live Sync" value="—" meta="None performed" />
      </div>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'daily' ? 'active' : ''}`} onClick={() => setTab('daily')}>Daily View (`UI-ATT-01`)</button>
          <button className={`tab-btn ${tab === 'missing' ? 'active' : ''}`} onClick={() => setTab('missing')}>Missing / Delayed (`UI-ATT-02`)</button>
          <button className={`tab-btn ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>API Sync Logs (`UI-ATT-03`)</button>
        </div>

        {tab === 'logs' ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Timestamp</th><th>Integration</th><th>Status</th><th>Fetched</th><th>Details</th></tr></thead>
              <tbody>
                <tr><td>2026-12-28 08:00</td><td><code>ATTENDANCE_API</code></td><td><Badge variant="danger">FAILED</Badge></td><td>—</td><td>Endpoint not configured (pending UQ-07; secrets sanitized per SEC-11)</td></tr>
                <tr><td>2026-12-27 08:00</td><td><code>ATTENDANCE_API</code></td><td><Badge variant="warning">RETRYING</Badge></td><td>—</td><td>Demo retry queue entry</td></tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Date</th><th>District</th><th>Society</th><th>PACS</th><th>Present</th><th>Absent</th><th>Status</th><th>Sync Info</th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td>{a.date}</td><td>{a.district}</td><td>{a.society}</td><td><strong>{a.pacs}</strong></td>
                    <td>{a.present === null ? 'Unavailable' : a.present}</td>
                    <td>{a.absent === null ? 'Unavailable' : a.absent}</td>
                    <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                    <td>{a.syncedAt}</td>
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

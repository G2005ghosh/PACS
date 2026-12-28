import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend } from 'recharts';
import { RefreshCw, CalendarCheck, UserCheck, UserX, AlertCircle } from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_ATTENDANCE } from '../../data/demoData';
import {
  Badge, ChartCard, CHART_TOOLTIP_STYLE, KpiCard, Notice, PageHeader,
  PendingTag, statusVariant, THEME_COLORS,
} from '../../components/UI';

const ATT_COLORS: Record<string, string> = {
  PRESENT: THEME_COLORS.emerald,
  DELAYED: THEME_COLORS.warning,
  MISSING: THEME_COLORS.danger,
  API_UNAVAILABLE: THEME_COLORS.deepTeal,
};

export const AttendancePage: React.FC = () => {
  const { hasPerm, notify } = useApp();
  const [tab, setTab] = useState<'daily' | 'missing' | 'logs'>('daily');

  const validRows = DEMO_ATTENDANCE.filter((a) => a.present !== null && a.absent !== null);
  const presentSum = validRows.reduce((s, a) => s + (a.present ?? 0), 0);
  const absentSum = validRows.reduce((s, a) => s + (a.absent ?? 0), 0);
  const unavailableCount = DEMO_ATTENDANCE.length - validRows.length;
  const validDenom = presentSum + absentSum;
  const pctLabel = validDenom > 0 ? `${Math.round((presentSum / validDenom) * 100)}% (reported)` : 'Unavailable';

  const statusPie = useMemo(() => {
    const m: Record<string, number> = {};
    DEMO_ATTENDANCE.forEach((a) => { m[a.status] = (m[a.status] || 0) + 1; });
    return Object.entries(m).map(([name, value]) => ({ name, value }));
  }, []);

  const validBar = validRows.map((a) => ({ pacs: a.pacs.replace(' (Demo)', ''), present: a.present, absent: a.absent }));

  const rows = tab === 'missing'
    ? DEMO_ATTENDANCE.filter((a) => ['MISSING', 'API_UNAVAILABLE', 'DELAYED'].includes(a.status))
    : DEMO_ATTENDANCE;

  return (
    <>
      <PageHeader
        title="Daily Attendance Reporting"
        subtitle="FR-035–FR-041 · External API sync, missing reports & retry logs · DEMO DATA — NOT LIVE GOVERNMENT DATA"
        actions={hasPerm('attendance:sync') ? (
          <button className="btn btn-primary btn-sm" onClick={() => notify('Simulated: Sync blocked — external Attendance API docs pending (UQ-07).')}>
            <RefreshCw size={13} /> Trigger Sync (Demo)
          </button>
        ) : undefined}
      />

      <Notice variant="warning">
        <strong>Attendance API Not Yet Configured</strong> <PendingTag label="BLOCKED BY UQ-07" /> — Missing or unavailable records are explicitly labeled <strong>Unavailable</strong>, never displayed as <strong>0</strong>.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard label="Total Tracked Units" value={DEMO_ATTENDANCE.length} meta="Demo PACS snapshot" icon={<CalendarCheck size={18} />} accent={THEME_COLORS.deepTeal} />
        <KpiCard label="Present (Reported)" value={presentSum} meta="Valid reported rows only" icon={<UserCheck size={18} />} accent={THEME_COLORS.emerald} />
        <KpiCard label="Absent (Reported)" value={absentSum} meta="Valid reported rows only" icon={<UserX size={18} />} accent={THEME_COLORS.warning} />
        <KpiCard label="Missing / API N/A" value={unavailableCount} meta="Never shown as 0" icon={<AlertCircle size={18} />} accent={THEME_COLORS.danger} />
        <KpiCard label="Attendance Rate" value={pctLabel} meta="Denominator: reported units" icon={<CalendarCheck size={18} />} accent={THEME_COLORS.info} />
      </div>

      <div className="grid-2">
        <ChartCard title="Reported PACS Attendance" subtitle="Excludes API_UNAVAILABLE & MISSING rows (no fake zeros)">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={validBar}>
              <CartesianGrid strokeDasharray="3 3" stroke={THEME_COLORS.paleGreen} vertical={false} />
              <XAxis dataKey="pacs" tick={{ fill: THEME_COLORS.darkSlate, fontSize: 11.5 }} />
              <YAxis allowDecimals={false} tick={{ fill: THEME_COLORS.muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="present" stackId="a" name="Present" fill={THEME_COLORS.emerald} isAnimationActive />
              <Bar dataKey="absent" stackId="a" name="Absent" fill={THEME_COLORS.danger} radius={[4, 4, 0, 0]} isAnimationActive />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Sync & Reporting Status" subtitle="All tracked demo units">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={statusPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={82} paddingAngle={3} isAnimationActive>
                {statusPie.map((e) => <Cell key={e.name} fill={ATT_COLORS[e.name] || THEME_COLORS.deepTeal} />)}
              </Pie>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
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

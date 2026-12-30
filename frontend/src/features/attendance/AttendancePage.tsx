import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  Legend,
  LineChart,
  Line,
} from 'recharts';
import {
  RefreshCw,
  CalendarCheck,
  UserCheck,
  UserX,
  AlertCircle,
  WifiOff,
  Eye,
  X,
  RotateCw,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { CHART_DISTRICT_DATA, DEMO_ATTENDANCE } from '../../data/demoData';
import { AppError, DemoAttendance } from '../../types';
import { createNetworkOfflineError, isNetworkError } from '../../utils/errorHandler';
import { filterRecordsByScope, isScopeEmpty } from '../../utils/rbac';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  KpiCard,
  Notice,
  PageHeader,
  PaginationBar,
  PendingTag,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

interface SyncHistoryEntry {
  id: string;
  timestamp: string;
  integration: string;
  status: 'FAILED' | 'RETRYING' | 'NETWORK_ERROR';
  fetched: string;
  details: string;
}

const MONTHLY_TREND_TEMPLATE = [
  { month: 'Jul', pctDelta: -1 },
  { month: 'Aug', pctDelta: -4 },
  { month: 'Sep', pctDelta: 1 },
  { month: 'Oct', pctDelta: -6 },
  { month: 'Nov', pctDelta: -1 },
  { month: 'Dec', pctDelta: 0 },
];

const PAGE_SIZE = 5;

export const AttendancePage: React.FC = () => {
  const { hasPerm, notify, recordAuditDemo, session, effectiveScope, roleKey, role } = useApp();
  const chart = useChartTheme();

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopedAttendance = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_ATTENDANCE, (a) => ({
        module: 'attendance',
        district: a.district,
        society: a.society,
        pacs: a.pacs,
      })),
    [scopeSubject],
  );

  const [tab, setTab] = useState<'daily' | 'monthly' | 'missing' | 'logs'>('daily');
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<string>('pacs');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [logSortKey, setLogSortKey] = useState<string>('timestamp');
  const [logSortDir, setLogSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [selectedUnit, setSelectedUnit] = useState<DemoAttendance | null>(null);
  const [offlineError, setOfflineError] = useState<AppError | null>(null);

  const [syncLogs, setSyncLogs] = useState<SyncHistoryEntry[]>([
    {
      id: 'sync-1',
      timestamp: '2026-12-28 08:00',
      integration: 'ATTENDANCE_API',
      status: 'FAILED',
      fetched: 'Awaiting Attendance Data (API N/A)',
      details: 'Endpoint not configured (pending UQ-07; credentials sanitized per SEC-11).',
    },
    {
      id: 'sync-2',
      timestamp: '2026-12-27 08:00',
      integration: 'ATTENDANCE_API',
      status: 'RETRYING',
      fetched: 'Awaiting Attendance Data (API N/A)',
      details: 'Demo retry queue entry — awaiting UQ-07 API schema.',
    },
  ]);

  const attColorMap: Record<string, string> = {
    PRESENT: chart.emerald,
    DELAYED: chart.warning,
    MISSING: chart.neutral,
    API_UNAVAILABLE: chart.neutral,
    INCOMPLETE: chart.info,
  };

  // Strict FR-039 invariant: exclude null/unavailable rows from reported sums & denominators
  const validRows = useMemo(
    () => scopedAttendance.filter((a) => a.present !== null && a.absent !== null),
    [scopedAttendance],
  );
  const presentSum = useMemo(
    () => validRows.reduce((s, a) => s + (a.present ?? 0), 0),
    [validRows],
  );
  const absentSum = useMemo(
    () => validRows.reduce((s, a) => s + (a.absent ?? 0), 0),
    [validRows],
  );
  const unavailableCount = scopedAttendance.length - validRows.length;
  const validDenom = presentSum + absentSum;
  const pctLabel =
    validDenom > 0 ? `${Math.round((presentSum / validDenom) * 100)}% (reported)` : 'Awaiting Attendance Data (API N/A)';

  const monthlyTrend = useMemo(() => {
    if (roleKey === 'ECOURSE_USER' || isScopeEmpty(effectiveScope)) return [];
    if (scopedAttendance.length === 0 || validRows.length === 0 || validDenom === 0) return [];
    const currentPct = Math.round((presentSum / validDenom) * 100);
    const maxUnits = Math.max(1, validRows.length);
    return MONTHLY_TREND_TEMPLATE.map((m, idx) => ({
      month: m.month,
      reportedUnits: idx === MONTHLY_TREND_TEMPLATE.length - 1 ? validRows.length : Math.min(scopedAttendance.length, maxUnits),
      avgAttendancePct: Math.min(100, Math.max(50, currentPct + m.pctDelta)),
    }));
  }, [effectiveScope, presentSum, roleKey, scopedAttendance.length, validDenom, validRows.length]);

  const statusPie = useMemo(() => {
    const m: Record<string, number> = {};
    scopedAttendance.forEach((a) => {
      m[a.status] = (m[a.status] || 0) + 1;
    });
    return Object.entries(m).map(([name, value]) => ({ name, value }));
  }, [scopedAttendance]);

  const validBar = useMemo(
    () =>
      validRows.map((a) => ({
        pacs: a.pacs.replace(' (Demo)', ''),
        present: a.present,
        absent: a.absent,
      })),
    [validRows],
  );

  // District comparison built strictly from reported counts (null/unavailable excluded)
  const districtComparison = useMemo(() => {
    const scopedDistricts = Array.from(new Set(scopedAttendance.map((a) => a.district)));
    return CHART_DISTRICT_DATA.filter((d) => scopedDistricts.includes(d.district)).map((d) => {
      const distReported = validRows.filter((r) => r.district === d.district);
      const p = distReported.reduce((s, r) => s + (r.present ?? 0), 0);
      const ab = distReported.reduce((s, r) => s + (r.absent ?? 0), 0);
      const denom = p + ab;
      return {
        district: d.district,
        reportedPresent: denom > 0 ? p : null,
        reportedPct: denom > 0 ? Math.round((p / denom) * 100) : null,
        unavailableUnits: scopedAttendance.filter(
          (r) => r.district === d.district && (r.present === null || r.absent === null),
        ).length,
      };
    });
  }, [scopedAttendance, validRows]);

  const districts = useMemo(
    () => Array.from(new Set(scopedAttendance.map((a) => a.district))),
    [scopedAttendance],
  );

  const filteredRows = useMemo(() => {
    const base =
      tab === 'missing'
        ? scopedAttendance.filter((a) =>
            ['MISSING', 'API_UNAVAILABLE', 'DELAYED', 'INCOMPLETE'].includes(a.status),
          )
        : scopedAttendance;

    const list = base.filter((a) => {
      const distOk = districtFilter === 'ALL' || a.district === districtFilter;
      const statusOk = statusFilter === 'ALL' || a.status === statusFilter;
      const q = search.trim().toLowerCase();
      const textOk =
        !q ||
        `${a.pacs} ${a.society} ${a.district} ${a.status} ${a.syncedAt}`.toLowerCase().includes(q);
      return distOk && statusOk && textOk;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortKey === 'present' || sortKey === 'absent') {
        const na = a[sortKey] ?? -1;
        const nb = b[sortKey] ?? -1;
        return sortDir === 'asc' ? na - nb : nb - na;
      }
      const va = String(a[sortKey as keyof DemoAttendance] ?? '').toLowerCase();
      const vb = String(b[sortKey as keyof DemoAttendance] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedAttendance, tab, districtFilter, statusFilter, search, sortKey, sortDir]);

  const sortedLogs = useMemo(() => {
    const copy = [...syncLogs];
    copy.sort((a, b) => {
      const va = String(a[logSortKey as keyof SyncHistoryEntry] ?? '').toLowerCase();
      const vb = String(b[logSortKey as keyof SyncHistoryEntry] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return logSortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [logSortDir, logSortKey, syncLogs]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleLogSort = (key: string) => {
    if (logSortKey === key) setLogSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setLogSortKey(key);
      setLogSortDir('asc');
    }
  };

  const triggerManualSync = (unitLabel?: string) => {
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    setSyncLogs((prev) => [
      {
        id: `sync-${Date.now()}`,
        timestamp,
        integration: 'ATTENDANCE_API',
        status: 'RETRYING',
        fetched: 'Awaiting Attendance Data (API N/A)',
        details: unitLabel
          ? `Manual retry queued for ${unitLabel} — external API specification pending approval (UQ-07).`
          : 'Manual sync triggered — external Attendance API specification pending approval (UQ-07).',
      },
      ...prev,
    ]);
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Attendance',
        action: 'ATTENDANCE_MANUAL_SYNC_QUEUED',
        recordRef: unitLabel ?? 'ATTENDANCE_API',
        outcome: 'FAILED',
        previousValue: 'API_UNAVAILABLE',
        updatedValue: 'Pending UQ-07 API configuration (unavailable units not coerced to 0)',
      });
    }
    notify('Simulated: Sync retry logged — external Attendance API pending approval (UQ-07).');
  };

  const simulateOfflineSync = () => {
    const netErr = createNetworkOfflineError('/attendance');
    setOfflineError(netErr);
    setSyncLogs((prev) => [
      {
        id: `sync-${Date.now()}`,
        timestamp: 'Just now (demo)',
        integration: 'ATTENDANCE_API',
        status: 'NETWORK_ERROR',
        fetched: 'Awaiting Attendance Data (API N/A)',
        details: `statusCode=${netErr.statusCode} (${netErr.code}) — Network unreachable during manual sync check. Distinct from HTTP 500.`,
      },
      ...prev,
    ]);
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Attendance',
        action: 'SYNC_NETWORK_ERROR_SIM',
        recordRef: 'ATTENDANCE_API',
        outcome: 'FAILED',
        previousValue: 'idle',
        updatedValue: 'NETWORK_ERROR (statusCode=0)',
      });
    }
    notify('Simulated offline sync failure (NETWORK_ERROR, statusCode: 0).');
  };

  const retryFromOffline = () => {
    setOfflineError(null);
    notify('Connectivity check restored. External Attendance API remains pending UQ-07 configuration.');
  };

  const formatMetric = (val: number | null) => {
    if (val === null) {
      return 'Awaiting Attendance Data (API N/A)';
    }
    return String(val);
  };

  return (
    <>
      <PageHeader
        title="Attendance Sync Health & Unit Availability"
        subtitle="FR-035–FR-041 · External API sync monitor, missing reports & retry logs"
        actions={
          <>
            <DemoDataBanner />
            {hasPerm('attendance:sync') && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => triggerManualSync()}>
                <RefreshCw size={13} /> Trigger Sync (Demo)
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={simulateOfflineSync}>
              <WifiOff size={13} /> Test Offline Sync (Status 0)
            </button>
          </>
        }
      />

      <Notice variant="warning">
        <strong>Attendance API Not Yet Configured</strong> <PendingTag label="PENDING APPROVAL — UQ-07" /> — Missing or unavailable units are explicitly labeled <strong>Awaiting Attendance Data (API N/A)</strong>, never displayed as <strong>0</strong>, and strictly excluded from Present/Absent sums and percentage denominators.
      </Notice>

      {offlineError && isNetworkError(offlineError) && (
        <div className="notice danger" role="alert" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <WifiOff size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Offline / Connectivity Error (statusCode: {offlineError.statusCode} · {offlineError.errorType})</strong>
              <div style={{ fontSize: 12.5, marginTop: 2 }}>
                {offlineError.userMessage} Unavailable units remain marked <strong>Awaiting Attendance Data (API N/A)</strong> (never 0).
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={retryFromOffline}>
              <RefreshCw size={13} /> Retry Sync
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setOfflineError(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="kpi-grid cols-5">
        <KpiCard
          label="Tracked Units"
          value={scopedAttendance.length}
          meta="In active scope"
          icon={<CalendarCheck size={18} />}
          accent={chart.teal}
          active={statusFilter === 'ALL'}
          onClick={() => { setStatusFilter('ALL'); setPage(1); }}
        />
        <KpiCard
          label="Present (Reported)"
          value={validRows.length > 0 ? presentSum : 'Awaiting Attendance Data (API N/A)'}
          meta="Reported units only"
          icon={<UserCheck size={18} />}
          accent={chart.emerald}
          active={statusFilter === 'PRESENT'}
          onClick={() => { setStatusFilter(statusFilter === 'PRESENT' ? 'ALL' : 'PRESENT'); setPage(1); }}
        />
        <KpiCard
          label="Absent (Reported)"
          value={validRows.length > 0 ? absentSum : 'Awaiting Attendance Data (API N/A)'}
          meta="Reported units only"
          icon={<UserX size={18} />}
          accent={chart.warning}
        />
        <KpiCard
          label="Missing & Unavailable"
          value={unavailableCount}
          meta="Excluded from sums/rates"
          icon={<AlertCircle size={18} />}
          accent={chart.neutral}
          active={tab === 'missing'}
          onClick={() => {
            setTab('missing');
            setStatusFilter('ALL');
            setPage(1);
          }}
        />
        <KpiCard
          label="Attendance Rate"
          value={pctLabel}
          meta={`Denominator: ${validRows.length} reported unit${validRows.length === 1 ? '' : 's'}`}
          icon={<CalendarCheck size={18} />}
          accent={chart.info}
        />
      </div>

      <div className="grid-3">
        <ChartCard title="Reported PACS Attendance" subtitle="Excludes API_UNAVAILABLE & MISSING rows" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={validBar}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="pacs" tick={{ fill: chart.axisText, fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
              <Bar dataKey="present" stackId="a" name="Present" fill={chart.emerald} />
              <Bar dataKey="absent" stackId="a" name="Absent" fill={chart.danger} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="District Sync Health" subtitle="Reported Rate % vs Unavailable Units" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={districtComparison}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="district" tick={{ fill: chart.axisText, fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
              <Bar
                dataKey="reportedPct"
                name="Reported Rate %"
                fill={chart.primary}
                radius={[4, 4, 0, 0]}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  if (d?.district) {
                    setDistrictFilter(districtFilter === d.district ? 'ALL' : d.district);
                    setPage(1);
                  }
                }}
              />
              <Bar dataKey="unavailableUnits" name="Unavailable Units" fill={chart.neutral} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Unit Availability Status" subtitle="Click slice to filter table" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={statusPie}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={44}
                outerRadius={76}
                paddingAngle={3}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  if (d?.name) {
                    if (tab === 'logs' || tab === 'monthly') setTab('daily');
                    setStatusFilter(statusFilter === d.name ? 'ALL' : d.name);
                    setPage(1);
                  }
                }}
              >
                {statusPie.map((e) => (
                  <Cell key={e.name} fill={attColorMap[e.name] || chart.teal} />
                ))}
              </Pie>
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="tabs">
          <button type="button" className={`tab-btn ${tab === 'daily' ? 'active' : ''}`} onClick={() => { setTab('daily'); setPage(1); }}>
            Daily
          </button>
          <button type="button" className={`tab-btn ${tab === 'monthly' ? 'active' : ''}`} onClick={() => setTab('monthly')}>
            Monthly
          </button>
          <button type="button" className={`tab-btn ${tab === 'missing' ? 'active' : ''}`} onClick={() => { setTab('missing'); setPage(1); }}>
            Missing &amp; Unavailable ({unavailableCount + scopedAttendance.filter((a) => a.status === 'DELAYED').length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>
            Sync Logs ({syncLogs.length})
          </button>
        </div>

        {tab === 'monthly' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Notice variant="info">
              Monthly analytics aggregate <strong>only reported PACS</strong> in your active scope ({validRows.length} of {scopedAttendance.length} units reported). Units with <code>API_UNAVAILABLE</code> or <code>MISSING</code> are excluded rather than coerced to 0.
            </Notice>
            {monthlyTrend.length === 0 ? (
              <EmptyState
                title="Awaiting Attendance Data (API N/A)"
                description="No reported attendance units are available in your active organizational scope yet. Unavailable units are never shown as 0."
              />
            ) : (
              <ChartCard title="6-Month Reported Attendance Rate Trend" subtitle={`Scoped reported PACS denominator (${validRows.length} active unit${validRows.length === 1 ? '' : 's'})`} height={250}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                    <XAxis dataKey="month" tick={{ fill: chart.axisText, fontSize: 12 }} />
                    <YAxis domain={[50, 100]} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={chart.tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
                    <Line type="monotone" dataKey="avgAttendancePct" name="Reported Attendance %" stroke={chart.emerald} strokeWidth={2.5} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
          </div>
        ) : tab === 'logs' ? (
          <>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="Timestamp" sortKey="timestamp" activeKey={logSortKey} sortDir={logSortDir} onSort={handleLogSort} />
                    <SortableTh label="Integration" sortKey="integration" activeKey={logSortKey} sortDir={logSortDir} onSort={handleLogSort} />
                    <SortableTh label="Status" sortKey="status" activeKey={logSortKey} sortDir={logSortDir} onSort={handleLogSort} />
                    <th>Fetched Records</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{log.timestamp}</td>
                      <td><code>{log.integration}</code></td>
                      <td>
                        <Badge variant={log.status === 'RETRYING' ? 'warning' : 'danger'}>
                          {log.status}
                        </Badge>
                      </td>
                      <td><Badge variant="neutral">{log.fetched}</Badge></td>
                      <td>{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-cards">
              {sortedLogs.map((log) => (
                <div className="mobile-data-card" key={log.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <code>{log.integration}</code>
                    <Badge variant={log.status === 'RETRYING' ? 'warning' : 'danger'}>{log.status}</Badge>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>{log.timestamp} · {log.fetched}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{log.details}</div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input
                className="input"
                placeholder="Search PACS, society, district..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                style={{ flex: 1, minWidth: 200, maxWidth: 280 }}
                aria-label="Search attendance units"
              />
              <select
                className="select"
                value={districtFilter}
                onChange={(e) => { setDistrictFilter(e.target.value); setPage(1); }}
                aria-label="Filter by district"
              >
                <option value="ALL">All Districts</option>
                {districts.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                aria-label="Filter by attendance status"
              >
                <option value="ALL">All Statuses</option>
                <option value="PRESENT">PRESENT</option>
                <option value="DELAYED">DELAYED</option>
                <option value="MISSING">MISSING</option>
                <option value="API_UNAVAILABLE">API_UNAVAILABLE</option>
              </select>
              {(districtFilter !== 'ALL' || statusFilter !== 'ALL' || search.trim() !== '') && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => { setDistrictFilter('ALL'); setStatusFilter('ALL'); setSearch(''); setPage(1); }}
                >
                  <X size={13} /> Clear
                </button>
              )}
            </div>

            {pagedRows.length === 0 ? (
              <EmptyState title="No Matching Attendance Records" description="Reset district or status filters to inspect all tracked units." />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Date" sortKey="date" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="District" sortKey="district" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Society" sortKey="society" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="PACS" sortKey="pacs" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Present" sortKey="present" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Absent" sortKey="absent" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Status" sortKey="status" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <th>Sync Info</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRows.map((a) => (
                        <tr key={a.id}>
                          <td>{a.date}</td>
                          <td>{a.district}</td>
                          <td>{a.society}</td>
                          <td><strong>{a.pacs}</strong></td>
                          <td>
                            {a.present === null ? (
                              <Badge variant="neutral">{formatMetric(a.present)}</Badge>
                            ) : (
                              a.present
                            )}
                          </td>
                          <td>
                            {a.absent === null ? (
                              <Badge variant="neutral">{formatMetric(a.absent)}</Badge>
                            ) : (
                              a.absent
                            )}
                          </td>
                          <td><Badge variant={statusVariant(a.status)}>{a.status}</Badge></td>
                          <td>{a.syncedAt}</td>
                          <td>
                            <button type="button" className="btn btn-sm" onClick={() => setSelectedUnit(a)}>
                              <Eye size={13} /> Breakdown
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-cards">
                  {pagedRows.map((a) => (
                    <div className="mobile-data-card" key={a.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong>{a.pacs}</strong>
                        <Badge variant={statusVariant(a.status)}>{a.status}</Badge>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {a.district} · {a.society} · {a.date}
                      </div>
                      <div style={{ fontSize: 12.5 }}>
                        Present: <strong>{formatMetric(a.present)}</strong> · Absent: <strong>{formatMetric(a.absent)}</strong>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>Sync: {a.syncedAt}</div>
                      <button type="button" className="btn btn-sm" onClick={() => setSelectedUnit(a)}>
                        <Eye size={13} /> Unit Breakdown
                      </button>
                    </div>
                  ))}
                </div>

                <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filteredRows.length} onPageChange={setPage} />
              </>
            )}
          </>
        )}
      </div>

      {/* Unit Breakdown Slide-Over DetailDrawer */}
      <DetailDrawer
        open={Boolean(selectedUnit)}
        onClose={() => setSelectedUnit(null)}
        title={selectedUnit ? selectedUnit.pacs : ''}
        subtitle={selectedUnit ? `${selectedUnit.district} · ${selectedUnit.society} · ${selectedUnit.date}` : undefined}
        badge={selectedUnit ? <Badge variant={statusVariant(selectedUnit.status)}>{selectedUnit.status}</Badge> : undefined}
        footer={
          selectedUnit ? (
            <>
              {hasPerm('attendance:sync') && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => triggerManualSync(selectedUnit.pacs)}
                >
                  <RotateCw size={13} /> Retry Unit Sync (Demo)
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setSelectedUnit(null)}>
                Close
              </button>
            </>
          ) : undefined
        }
      >
        {selectedUnit && (
          <>
            <div className="error-diff-grid">
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Present Count
                </div>
                <div style={{ marginTop: 6 }}>
                  {selectedUnit.present === null ? (
                    <Badge variant="neutral">Awaiting Attendance Data (API N/A)</Badge>
                  ) : (
                    <strong style={{ fontSize: 20 }}>{selectedUnit.present}</strong>
                  )}
                </div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Absent Count
                </div>
                <div style={{ marginTop: 6 }}>
                  {selectedUnit.absent === null ? (
                    <Badge variant="neutral">Awaiting Attendance Data (API N/A)</Badge>
                  ) : (
                    <strong style={{ fontSize: 20 }}>{selectedUnit.absent}</strong>
                  )}
                </div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Sync State
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>{selectedUnit.syncedAt}</div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-soft)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Rate Denominator Inclusion
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>
                  {selectedUnit.present === null ? 'Excluded (Never 0)' : 'Included in Reported Sum'}
                </div>
              </div>
            </div>
            <Notice variant={selectedUnit.present === null ? 'warning' : 'info'}>
              {selectedUnit.present === null
                ? 'Per FR-039 & UQ-07, units with MISSING or API_UNAVAILABLE telemetry display "Awaiting Attendance Data (API N/A)" and are never converted to 0 in totals or percentages.'
                : `Unit telemetry reported ${selectedUnit.present} present and ${selectedUnit.absent} absent on ${selectedUnit.date}.`}
            </Notice>
          </>
        )}
      </DetailDrawer>
    </>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  FileText,
  FilterX,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { OFFICIAL_ROLES, formatScopeBadge } from '../../constants/roles';
import { ApiClientError } from '../../services/apiClient';
import { analyticsApi, type AnalyticsOverviewDto } from '../../services/analyticsApi';
import {
  auditApi,
  type AuditOutcomeDto,
  type BackendAuditAnalyticsDto,
} from '../../services/auditApi';
import {
  Badge,
  ChartCard,
  EmptyState,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
  SkeletonBlock,
  useChartTheme,
} from '../../components/UI';

const REPORT_CATALOG = [
  { id: 'audit', name: 'Audit & Security Analytics', desc: 'LIVE — daily audit activity, module volume & auth trends (MongoDB Atlas).' },
  { id: 'exec', name: 'Executive Summary Report', desc: 'API PENDING — consolidated societies, PACS, complaints, files, and assets.' },
  { id: 'complaints', name: 'Complaint & SLA Aging Report', desc: 'API PENDING — opened, assigned, overdue, escalated, and verified resolutions.' },
  { id: 'uploads', name: 'Upload Validation Report', desc: 'API PENDING — batch success, duplicate, failed, and correction rework logs.' },
  { id: 'attendance', name: 'Attendance Compliance Report', desc: 'API PENDING — unit-level attendance and sync gaps (never defaults missing to 0).' },
  { id: 'pacs-bank', name: 'PACS & Bank Mismatch Report', desc: 'API PENDING — side-by-side reconciliation status with officer remarks.' },
];

const WINDOW_OPTIONS = [7, 14, 30, 90] as const;

export const ReportsPage: React.FC = () => {
  const { effectiveScope, reportingPeriod, hasPerm, notify } = useApp();
  const chart = useChartTheme();
  const scopeLabel = formatScopeBadge(effectiveScope);
  const canViewAudit = hasPerm('audit:view');
  const canExportAudit = hasPerm('audit:export');

  const [selectedReport, setSelectedReport] = useState(REPORT_CATALOG[0].id);
  const [days, setDays] = useState<number>(14);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | AuditOutcomeDto>('ALL');
  const [page, setPage] = useState(1);

  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [auditAnalytics, setAuditAnalytics] = useState<BackendAuditAnalyticsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [overviewRes, auditRes] = await Promise.all([
        analyticsApi.getOverview({
          days,
          dateFrom: fromDate || undefined,
          dateTo: toDate || undefined,
        }),
        canViewAudit
          ? auditApi.getAnalytics({
              days,
              dateFrom: fromDate || undefined,
              dateTo: toDate || undefined,
              module: moduleFilter === 'ALL' ? undefined : moduleFilter,
              actorRole: roleFilter === 'ALL' ? undefined : roleFilter,
              outcome: outcomeFilter === 'ALL' ? undefined : outcomeFilter,
            })
          : Promise.resolve(null),
      ]);
      setOverview(overviewRes);
      setAuditAnalytics(auditRes);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load live analytics from backend.',
      );
    } finally {
      setLoading(false);
    }
  }, [days, fromDate, toDate, moduleFilter, roleFilter, outcomeFilter, canViewAudit]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleAuditExport = async () => {
    if (!canExportAudit) return;
    setExporting(true);
    try {
      const { blob, filename } = await auditApi.exportCsv({
        limit: 1000,
        dateFrom: fromDate || undefined,
        dateTo: toDate || undefined,
        module: moduleFilter === 'ALL' ? undefined : moduleFilter,
        actorRole: roleFilter === 'ALL' ? undefined : roleFilter,
        outcome: outcomeFilter === 'ALL' ? undefined : outcomeFilter,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(`Exported ${filename} (formula-safe CSV).`);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setDays(14);
    setFromDate('');
    setToDate('');
    setModuleFilter('ALL');
    setRoleFilter('ALL');
    setOutcomeFilter('ALL');
  };

  const roleChartData = useMemo(() => overview?.users.byRole ?? [], [overview]);

  return (
    <div>
      <PageHeader
        title="Reports & Scoped Analytics Builder"
        subtitle={`FR-029–FR-034, FR-079, FR-084 · Primary interactive analytics workspace · Period: ${reportingPeriod} · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status={loading ? 'EMPTY' : errorMsg ? 'UNAVAILABLE' : 'LIVE'} />
            <button type="button" className="btn btn-sm" onClick={() => void loadAnalytics()} disabled={loading}>
              <RefreshCw size={14} /> Refresh
            </button>
            {canExportAudit && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleAuditExport()}
                disabled={exporting || loading}
              >
                <Download size={14} /> {exporting ? 'Exporting...' : 'Export Audit CSV (IST)'}
              </button>
            )}
          </div>
        }
      />

      {errorMsg && (
        <div style={{ marginBottom: 16 }}>
          <Notice variant="danger">{errorMsg}</Notice>
        </div>
      )}

      {/* Interactive Analytics Filter Bar */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BarChart3 size={16} />
            <h3 className="card-title">Analytics Filters &amp; Date Window</h3>
          </div>
          <Badge variant="info">{reportingPeriod} · IST (Asia/Kolkata)</Badge>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <span>Window</span>
            <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {WINDOW_OPTIONS.map((w) => (
                <option key={w} value={w}>Last {w} days</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <span>From Date</span>
            <input type="date" className="input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <span>To Date</span>
            <input type="date" className="input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </label>
          {canViewAudit && (
            <>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <span>Module</span>
                <select className="select" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
                  <option value="ALL">All Modules</option>
                  <option value="auth">auth</option>
                  <option value="users">users</option>
                  <option value="roles">roles</option>
                  <option value="rbac">rbac</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <span>Role</span>
                <select className="select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                  <option value="ALL">All Roles</option>
                  {OFFICIAL_ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                <span>Outcome</span>
                <select className="select" value={outcomeFilter} onChange={(e) => setOutcomeFilter(e.target.value as typeof outcomeFilter)}>
                  <option value="ALL">All Outcomes</option>
                  <option value="SUCCESS">Success</option>
                  <option value="DENIED">Denied</option>
                  <option value="FAILED">Failed</option>
                </select>
              </label>
            </>
          )}
          <button type="button" className="btn btn-sm" onClick={resetFilters}>
            <FilterX size={14} /> Reset
          </button>
        </div>
      </div>

      {/* Primary Live Analytics Charts */}
      <div className="grid-2" style={{ marginBottom: 18 }}>
        <ChartCard
          title="Users by Official Role"
          subtitle="Scoped aggregation from GET /api/v1/analytics/overview"
          badge="LIVE"
          height={240}
        >
          {loading ? (
            <SkeletonBlock rows={5} />
          ) : roleChartData.length === 0 ? (
            <EmptyState title="No user distribution data" description="No users available in scope." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roleChartData} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                <XAxis dataKey="roleCode" tick={{ fill: chart.axisText, fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                <Tooltip contentStyle={chart.tooltipStyle} />
                <Legend />
                <Bar dataKey="count" name="Users" fill={chart.primary} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {canViewAudit ? (
          <ChartCard
            title="Daily Audit Activity Trend (IST)"
            subtitle="Success vs. failed/denied events"
            badge="LIVE"
            height={240}
          >
            {loading ? (
              <SkeletonBlock rows={5} />
            ) : !auditAnalytics || auditAnalytics.activityTrend.length === 0 ? (
              <EmptyState title="No audit trend data" description="No audit events found for the selected filter window." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={auditAnalytics.activityTrend} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="date" tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend />
                  <Bar dataKey="success" stackId="a" name="Success" fill={chart.primary} />
                  <Bar dataKey="failedOrDenied" stackId="a" name="Failed / Denied" fill={chart.danger} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        ) : (
          <div className="card">
            <h3 className="card-title">Audit Analytics</h3>
            <EmptyState
              title="Permission required (audit:view)"
              description="Your assigned role does not have permission to view audit analytics."
            />
          </div>
        )}
      </div>

      {canViewAudit && (
        <div className="grid-2" style={{ marginBottom: 18 }}>
          <ChartCard
            title="Module-Wise Audit Activity"
            subtitle="Events grouped by backend module"
            badge="LIVE"
            height={240}
          >
            {loading ? (
              <SkeletonBlock rows={5} />
            ) : !auditAnalytics || auditAnalytics.byModule.length === 0 ? (
              <EmptyState title="No module activity" description="No events found for the selected window." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={auditAnalytics.byModule} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="module" tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend />
                  <Bar dataKey="count" name="Events" fill={chart.emerald} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <ChartCard
            title="Authentication Success vs. Failure Trend (IST)"
            subtitle="Login, logout, refresh & password events"
            badge="LIVE"
            height={240}
          >
            {loading ? (
              <SkeletonBlock rows={5} />
            ) : !auditAnalytics || auditAnalytics.authTrend.length === 0 ? (
              <EmptyState title="No auth trend data" description="No authentication events in this window." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={auditAnalytics.authTrend} margin={{ top: 8, right: 16, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="date" tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 11 }} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend />
                  <Line type="monotone" dataKey="success" name="Success" stroke={chart.emerald} strokeWidth={2} />
                  <Line type="monotone" dataKey="failed" name="Failed / Denied" stroke={chart.danger} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>
      )}

      {/* Report Catalog */}
      <div className="grid-3" style={{ marginBottom: 18 }}>
        {REPORT_CATALOG.map((rep) => (
          <div
            key={rep.id}
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              borderColor: selectedReport === rep.id ? 'var(--primary)' : undefined,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                {rep.id === 'uploads' ? <FileSpreadsheet size={15} /> : <FileText size={15} />}
                {rep.name}
              </strong>
              <Badge variant={rep.id === 'audit' ? 'success' : 'neutral'}>
                {rep.id === 'audit' ? 'LIVE' : 'PENDING'}
              </Badge>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)', flex: 1 }}>{rep.desc}</p>
            <button
              type="button"
              className={`btn btn-sm ${selectedReport === rep.id ? 'btn-primary' : ''}`}
              onClick={() => setSelectedReport(rep.id)}
            >
              {selectedReport === rep.id ? 'Selected' : 'Select'}
            </button>
          </div>
        ))}
      </div>

      {/* Export Jobs History (UI-RPT-03) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Async Business Export Job History (UI-RPT-03)</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Durable BullMQ export jobs for Phase 5 business modules
            </div>
          </div>
          <ModuleStatusBadge status="API PENDING" />
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Job ID</th>
                <th>Report</th>
                <th>Format</th>
                <th>Requested At (IST)</th>
                <th>Status</th>
                <th>Download</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    title="No async business export jobs available"
                    description="Business report export jobs will appear here once POST /api/v1/reports/export is implemented. Live audit CSV export is available above."
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar page={page} pageSize={10} total={0} onPageChange={setPage} />
      </div>
    </div>
  );
};

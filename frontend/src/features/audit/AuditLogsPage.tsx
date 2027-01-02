import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FilterX,
  Lock,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { OFFICIAL_ROLES, formatScopeBadge } from '../../constants/roles';
import { ApiClientError } from '../../services/apiClient';
import {
  auditApi,
  type AuditOutcomeDto,
  type BackendAuditLogDto,
  type BackendAuditSummaryDto,
} from '../../services/auditApi';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';
import {
  Badge,
  DetailDrawer,
  EmptyState,
  KpiCard,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
  SkeletonBlock,
  statusVariant,
} from '../../components/UI';

const PAGE_SIZE = 15;

export const AuditLogsPage: React.FC = () => {
  const { effectiveScope, hasPerm, notify } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);
  const canExport = hasPerm('audit:export');

  const [logs, setLogs] = useState<BackendAuditLogDto[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<BackendAuditSummaryDto | null>(null);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [actorLoginInput, setActorLoginInput] = useState('');
  const [actorLoginId, setActorLoginId] = useState('');
  const [actorRole, setActorRole] = useState('ALL');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [eventType, setEventType] = useState('ALL');
  const [outcome, setOutcome] = useState<'ALL' | AuditOutcomeDto>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [selectedLog, setSelectedLog] = useState<BackendAuditLogDto | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [logsRes, summaryRes] = await Promise.all([
        auditApi.listAuditLogs({
          page,
          limit: PAGE_SIZE,
          search: search || undefined,
          actorLoginId: actorLoginId || undefined,
          actorRole: actorRole === 'ALL' ? undefined : actorRole,
          module: moduleFilter === 'ALL' ? undefined : moduleFilter,
          eventType: eventType === 'ALL' ? undefined : eventType,
          outcome: outcome === 'ALL' ? undefined : outcome,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        }),
        auditApi.getSummary({
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        }),
      ]);
      setLogs(logsRes.logs);
      setTotal(logsRes.meta.total ?? logsRes.logs.length);
      setSummary(summaryRes);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load audit logs from backend.',
      );
      setLogs([]);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [page, search, actorLoginId, actorRole, moduleFilter, eventType, outcome, dateFrom, dateTo]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await auditApi.exportCsv({
        limit: 1000,
        search: search || undefined,
        actorLoginId: actorLoginId || undefined,
        actorRole: actorRole === 'ALL' ? undefined : actorRole,
        module: moduleFilter === 'ALL' ? undefined : moduleFilter,
        eventType: eventType === 'ALL' ? undefined : eventType,
        outcome: outcome === 'ALL' ? undefined : outcome,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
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
      notify(err instanceof ApiClientError ? err.message : 'Audit CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setActorLoginInput('');
    setActorLoginId('');
    setActorRole('ALL');
    setModuleFilter('ALL');
    setEventType('ALL');
    setOutcome('ALL');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        title="Audit Logs — Append-Only Activity Stream (Read-Only)"
        subtitle={`FR-080, SRS §9 · MongoDB Atlas Live Stream · IST (Asia/Kolkata, UTC+05:30) · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status={loading ? 'EMPTY' : errorMsg ? 'UNAVAILABLE' : 'LIVE'} />
            <button type="button" className="btn btn-sm" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw size={14} /> Refresh
            </button>
            {canExport && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void handleExport()}
                disabled={exporting || loading}
              >
                <Download size={14} /> {exporting ? 'Exporting...' : 'Export CSV (IST)'}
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

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard
          label="Total Events"
          value={loading ? '...' : summary ? summary.totalEvents : '—'}
          meta="Live Atlas aggregation"
          icon={<ScrollText size={18} />}
        />
        <KpiCard
          label="Auth Success"
          value={loading ? '...' : summary ? summary.authSuccessCount : '—'}
          meta="Login / refresh / password"
          icon={<CheckCircle2 size={18} />}
        />
        <KpiCard
          label="Denied / Failed"
          value={loading ? '...' : summary ? summary.deniedOrFailedCount : '—'}
          meta="401 / 403 / 423 events"
          icon={<ShieldAlert size={18} />}
        />
        <KpiCard
          label="Immutability"
          value={summary?.immutability ?? 'APPEND-ONLY'}
          meta="Read-only API (no update/delete)"
          icon={<Lock size={18} />}
        />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Security &amp; Administrative Audit Stream</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Canonical UTC ISO-8601 stored in MongoDB Atlas · Displayed in IST (Asia/Kolkata)
            </div>
          </div>
          <Badge variant="info">{total} matching event(s)</Badge>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(searchInput.trim());
            setActorLoginId(actorLoginInput.trim());
            setPage(1);
          }}
          style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}
        >
          <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search action, record ref, reason, request ID..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search audit logs"
            />
          </div>
          <input
            className="input"
            style={{ minWidth: 140 }}
            placeholder="Actor / Login ID"
            value={actorLoginInput}
            onChange={(e) => setActorLoginInput(e.target.value)}
            aria-label="Filter by actor login ID"
          />
          <select
            className="select"
            value={actorRole}
            onChange={(e) => {
              setActorRole(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by role"
          >
            <option value="ALL">All Roles</option>
            {OFFICIAL_ROLES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
            <option value="ANONYMOUS">ANONYMOUS</option>
          </select>
          <select
            className="select"
            value={moduleFilter}
            onChange={(e) => {
              setModuleFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by module"
          >
            <option value="ALL">All Modules</option>
            <option value="auth">auth</option>
            <option value="users">users</option>
            <option value="roles">roles</option>
            <option value="rbac">rbac</option>
          </select>
          <select
            className="select"
            value={eventType}
            onChange={(e) => {
              setEventType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by action or event type"
          >
            <option value="ALL">All Actions</option>
            <option value="LOGIN">Login Events</option>
            <option value="LOGOUT">Logout Events</option>
            <option value="REFRESH">Token Refresh</option>
            <option value="PASSWORD">Password Events</option>
            <option value="USER_">User Management</option>
            <option value="ROLE_">Role Changes</option>
            <option value="ACCESS_DENIED">Access Denied</option>
          </select>
          <select
            className="select"
            value={outcome}
            onChange={(e) => {
              setOutcome(e.target.value as typeof outcome);
              setPage(1);
            }}
            aria-label="Filter by outcome"
          >
            <option value="ALL">All Outcomes</option>
            <option value="SUCCESS">Success</option>
            <option value="DENIED">Denied</option>
            <option value="FAILED">Failed</option>
          </select>
          <input
            type="date"
            className="input"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date (IST)"
          />
          <input
            type="date"
            className="input"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date (IST)"
          />
          <button type="submit" className="btn btn-sm btn-primary">
            Apply
          </button>
          <button type="button" className="btn btn-sm" onClick={resetFilters}>
            <FilterX size={14} /> Reset
          </button>
        </form>

        {loading ? (
          <SkeletonBlock rows={6} />
        ) : logs.length === 0 ? (
          <EmptyState
            title={errorMsg ? 'Unable to display audit logs' : 'No audit events match your filters'}
            description={
              errorMsg
                ? 'Resolve the backend error above and click Refresh.'
                : 'Try adjusting your search or date range filters.'
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp (IST)</th>
                  <th>Action</th>
                  <th>Actor / Login ID</th>
                  <th>Role</th>
                  <th>Module</th>
                  <th>Outcome</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((ev) => {
                  const ts = formatAuditTimestampDisplay(ev.createdAt);
                  return (
                    <tr key={ev.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        <div>{ts.displayDateTime}</div>
                      </td>
                      <td>
                        <code>{ev.action}</code>
                      </td>
                      <td>{ev.actorLoginId ?? 'anonymous'}</td>
                      <td><Badge variant="info">{ev.actorRole}</Badge></td>
                      <td>{ev.module}</td>
                      <td><Badge variant={statusVariant(ev.outcome)}>{ev.outcome}</Badge></td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setSelectedLog(ev)}
                        >
                          <Eye size={13} /> View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <PaginationBar page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
      </div>

      <DetailDrawer
        open={selectedLog !== null}
        onClose={() => setSelectedLog(null)}
        title={selectedLog ? selectedLog.action : 'Audit Event'}
        subtitle={
          selectedLog
            ? `${formatAuditTimestampDisplay(selectedLog.createdAt).displayDateTime} IST · Request ${selectedLog.requestId}`
            : undefined
        }
        badge={
          selectedLog ? (
            <Badge variant={statusVariant(selectedLog.outcome)}>{selectedLog.outcome}</Badge>
          ) : undefined
        }
      >
        {selectedLog && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
            <div><strong>Event ID:</strong> <code>{selectedLog.id}</code></div>
            <div><strong>UTC Timestamp:</strong> <code>{selectedLog.createdAt}</code></div>
            <div><strong>Actor Login ID:</strong> {selectedLog.actorLoginId ?? '—'}</div>
            <div><strong>Actor Role:</strong> <code>{selectedLog.actorRole}</code></div>
            <div><strong>Module:</strong> {selectedLog.module}</div>
            <div><strong>Record Ref:</strong> {selectedLog.recordRef ?? '—'}</div>
            <div><strong>Severity:</strong> <Badge variant={statusVariant(selectedLog.severity)}>{selectedLog.severity}</Badge></div>
            <div><strong>Reason:</strong> {selectedLog.reason ?? '—'}</div>
            <div>
              <strong>Previous Value (Redacted):</strong>
              <pre style={{ fontSize: 11.5, background: 'var(--surface-alt)', padding: 10, borderRadius: 6, overflowX: 'auto', marginTop: 4 }}>
                {JSON.stringify(selectedLog.previousValue ?? null, null, 2)}
              </pre>
            </div>
            <div>
              <strong>Updated Value (Redacted):</strong>
              <pre style={{ fontSize: 11.5, background: 'var(--surface-alt)', padding: 10, borderRadius: 6, overflowX: 'auto', marginTop: 4 }}>
                {JSON.stringify(selectedLog.updatedValue ?? null, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
};

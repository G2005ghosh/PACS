import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Download,
  FilterX,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import {
  PROTOTYPE_AUDIT_BANNER,
  auditService,
  inferAuditEventType,
} from '../../services/auditService';
import {
  compareAuditTimestamps,
  exportAuditLogsToCsv,
  formatAuditTimestampDisplay,
  getISTDateKey,
  matchesISTDateRange,
  type TimestampStatus,
} from '../../utils/dateTime';
import type { AuditEventType, AuditOutcome, DemoAuditLog } from '../../types';
import {
  Badge,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  KpiCard,
  LiveStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
  SkeletonBlock,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

const PAGE_SIZE = 10;

const EVENT_TYPE_OPTIONS: AuditEventType[] = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'SESSION_EXPIRED',
  'ACCOUNT_LOCKED',
  'ACCESS_DENIED',
  'PASSWORD_CHANGE',
  'PASSWORD_RESET',
  'PREVIEW_ENTER',
  'PREVIEW_EXIT',
  'SYSTEM_ACTION',
];

type SortKey = 'at' | 'eventType' | 'actor' | 'role' | 'module' | 'action' | 'recordRef' | 'outcome';

function eventTypeVariant(
  eventType: AuditEventType,
): 'success' | 'warning' | 'danger' | 'info' | 'pending' | 'neutral' {
  switch (eventType) {
    case 'LOGIN_SUCCESS':
      return 'success';
    case 'LOGIN_FAILED':
    case 'ACCOUNT_LOCKED':
    case 'ACCESS_DENIED':
      return 'danger';
    case 'SESSION_EXPIRED':
    case 'PREVIEW_ENTER':
      return 'warning';
    case 'LOGOUT':
    case 'PREVIEW_EXIT':
      return 'neutral';
    case 'PASSWORD_CHANGE':
    case 'PASSWORD_RESET':
      return 'info';
    default:
      return 'info';
  }
}

function timestampBadgeVariant(
  status: TimestampStatus,
): 'success' | 'neutral' | 'warning' | 'danger' {
  switch (status) {
    case 'CANONICAL':
      return 'success';
    case 'LEGACY_LOCAL':
      return 'neutral';
    case 'MISSING':
      return 'warning';
    case 'INVALID':
      return 'danger';
  }
}

/**
 * Strictly Read-Only Live Audit Logs Stream (FR-080, SRS §9).
 * - Zero hardcoded sample rows.
 * - Zero events emitted on initialization or page open.
 * - Zero edit, update, or delete actions anywhere on this page.
 */
export const AuditLogsPage: React.FC = () => {
  const {
    auditLogs,
    auditStreamStatus,
    session,
    roleKey,
    isPreviewingOtherRole,
    sessionTimeoutMinutes,
  } = useApp();
  const chart = useChartTheme();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [eventTypeFilter, setEventTypeFilter] = useState('ALL');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<AuditOutcome | 'ALL'>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [sortKey, setSortKey] = useState<SortKey>('at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<DemoAuditLog | null>(null);

  const enrichedLogs = useMemo(
    () =>
      auditLogs.map((log) => ({
        ...log,
        resolvedType: log.eventType ?? inferAuditEventType(log.action),
      })),
    [auditLogs],
  );

  // Real summary counters derived strictly from live auditLogs (never hardcoded)
  const counters = useMemo(() => {
    let loginSuccess = 0;
    let loginFailed = 0;
    let logoutOrExpired = 0;
    let accessDenied = 0;
    let accountLocked = 0;

    for (const ev of enrichedLogs) {
      if (ev.resolvedType === 'LOGIN_SUCCESS') loginSuccess += 1;
      else if (ev.resolvedType === 'LOGIN_FAILED') loginFailed += 1;
      else if (ev.resolvedType === 'LOGOUT' || ev.resolvedType === 'SESSION_EXPIRED') {
        logoutOrExpired += 1;
      } else if (ev.resolvedType === 'ACCESS_DENIED') accessDenied += 1;
      else if (ev.resolvedType === 'ACCOUNT_LOCKED') accountLocked += 1;
    }

    return {
      total: enrichedLogs.length,
      loginSuccess,
      loginFailed,
      logoutOrExpired,
      accessDenied,
      accountLocked,
    };
  }, [enrichedLogs]);

  const roleOptions = useMemo(() => {
    const set = new Set<string>([
      'CENTRAL_ADMIN',
      'SOCIETY_ADMIN',
      'CEO_DRC',
      'DISTRICT_USER',
      'PACS_USER',
      'ECOURSE_USER',
      'OTHER_USER',
      'UNAUTHENTICATED',
    ]);
    enrichedLogs.forEach((ev) => {
      if (ev.role) set.add(ev.role);
    });
    return Array.from(set);
  }, [enrichedLogs]);

  const moduleOptions = useMemo(() => {
    const set = new Set<string>([
      'Auth',
      'Route Guard',
      'Role Preview',
      'Users',
      'Data Upload',
      'Complaints',
      'Solutions',
      'PACS & Bank',
      'Loans & Banks',
      'Assets',
      'File Movement',
      'Settings',
    ]);
    enrichedLogs.forEach((ev) => {
      if (ev.module) set.add(ev.module);
    });
    return Array.from(set);
  }, [enrichedLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedLogs.filter((ev) => {
      if (roleFilter !== 'ALL' && ev.role !== roleFilter) return false;
      if (eventTypeFilter !== 'ALL' && ev.resolvedType !== eventTypeFilter) return false;
      if (moduleFilter !== 'ALL' && ev.module !== moduleFilter) return false;
      if (outcomeFilter !== 'ALL' && ev.outcome !== outcomeFilter) return false;

      if (!matchesISTDateRange(ev, dateFrom, dateTo)) return false;

      if (q) {
        const hay = [
          ev.id,
          ev.requestId,
          ev.actor,
          ev.actorUserId,
          ev.loginId,
          ev.role,
          ev.scopeLabel,
          ev.module,
          ev.action,
          ev.resolvedType,
          ev.recordRef,
          ev.sessionRef,
          ev.previousValue,
          ev.updatedValue,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    dateFrom,
    dateTo,
    enrichedLogs,
    eventTypeFilter,
    moduleFilter,
    outcomeFilter,
    roleFilter,
    search,
  ]);

  const sortedLogs = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filteredLogs].sort((a, b) => {
      if (sortKey === 'at') {
        return compareAuditTimestamps(a, b, sortDir);
      }
      let va = '';
      let vb = '';
      switch (sortKey) {
        case 'eventType':
          va = a.resolvedType;
          vb = b.resolvedType;
          break;
        case 'actor':
          va = `${a.actor} ${a.loginId ?? ''}`;
          vb = `${b.actor} ${b.loginId ?? ''}`;
          break;
        case 'role':
          va = a.role;
          vb = b.role;
          break;
        case 'module':
          va = a.module;
          vb = b.module;
          break;
        case 'action':
          va = a.action;
          vb = b.action;
          break;
        case 'recordRef':
          va = a.recordRef;
          vb = b.recordRef;
          break;
        case 'outcome':
          va = a.outcome;
          vb = b.outcome;
          break;
      }
      return va.localeCompare(vb) * dir;
    });
  }, [filteredLogs, sortDir, sortKey]);

  const totalPages = Math.max(1, Math.ceil(sortedLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pagedLogs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return sortedLogs.slice(start, start + PAGE_SIZE);
  }, [safePage, sortedLogs]);

  const hasActiveFilters =
    search.trim() !== '' ||
    roleFilter !== 'ALL' ||
    eventTypeFilter !== 'ALL' ||
    moduleFilter !== 'ALL' ||
    outcomeFilter !== 'ALL' ||
    dateFrom !== '' ||
    dateTo !== '';

  const clearFilters = () => {
    setSearch('');
    setRoleFilter('ALL');
    setEventTypeFilter('ALL');
    setModuleFilter('ALL');
    setOutcomeFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const handleSort = (key: string) => {
    const typedKey = key as SortKey;
    if (sortKey === typedKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(typedKey);
      setSortDir(typedKey === 'at' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const handleRefreshCheck = () => {
    setRefreshing(true);
    window.setTimeout(() => {
      // Read-only stream verification — never emits any audit event
      auditService.listEvents();
      setRefreshing(false);
    }, 240);
  };

  const handleExportCsv = () => {
    if (sortedLogs.length === 0) return;
    const csv = exportAuditLogsToCsv(sortedLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-logs-ist-${getISTDateKey(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const selectedResolvedType = selectedEvent
    ? selectedEvent.eventType ?? inferAuditEventType(selectedEvent.action)
    : 'SYSTEM_ACTION';
  const selectedDisplay = selectedEvent ? formatAuditTimestampDisplay(selectedEvent) : null;

  return (
    <>
      <PageHeader
        title="Audit Logs — Live Activity Stream (Read-Only)"
        subtitle="FR-080, SRS §9 · Browser-local live security & authentication trail · IST (Asia/Kolkata, UTC+05:30) · CENTRAL_ADMIN only (CEO/DRC scope pending UQ-01)"
        actions={
          <>
            <DemoDataBanner />
            <LiveStatusBadge status={auditStreamStatus} />
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleExportCsv}
              disabled={sortedLogs.length === 0}
              title={
                sortedLogs.length === 0
                  ? 'No audit events available to export'
                  : 'Export filtered audit events to CSV (IST)'
              }
            >
              <Download size={14} /> Export CSV (IST)
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleRefreshCheck}
              disabled={refreshing}
            >
              <RefreshCw size={14} /> {refreshing ? 'Syncing...' : 'Sync Stream'}
            </button>
          </>
        }
      />

      <Notice variant="warning">
        <div>
          <strong>{PROTOTYPE_AUDIT_BANNER}</strong> Zero hardcoded login/logout rows exist, zero
          events are emitted on initialization or page open, and all sensitive secrets/bank numbers
          are redacted before persistence. Edit and delete actions do not exist anywhere on this
          screen.
        </div>
      </Notice>

      {auditStreamStatus === 'ERROR' && (
        <Notice variant="danger">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <span>
              <strong>Audit Stream Storage Error:</strong> Unable to read or persist browser-local
              audit events (storage unavailable or corrupted). Live updates are degraded.
            </span>
            <button type="button" className="btn btn-sm" onClick={handleRefreshCheck}>
              <RefreshCw size={13} /> Retry Stream Read
            </button>
          </div>
        </Notice>
      )}

      {/* Active Authentication Status Strip */}
      <div className="card" style={{ padding: '14px 18px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="kpi-icon" style={{ width: 34, height: 34 }}>
              <UserCheck size={17} />
            </span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                Active Session: {session?.fullName ?? 'Unauthenticated'}
                {isPreviewingOtherRole && (
                  <span style={{ marginLeft: 8, fontSize: 11.5, color: 'var(--warning)' }}>
                    (Previewing UI as {roleKey})
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 2 }}>
                <span>
                  Login ID: <code>{session?.loginId ?? '—'}</code>
                </span>
                <span>
                  Role: <code>{session?.roleKey ?? '—'}</code>
                </span>
                <span>
                  Session Ref: <code>{session?.sessionRef ?? '—'}</code>
                </span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="header-meta-pill">
              <Clock size={13} /> Session expires after {sessionTimeoutMinutes}m inactivity
            </span>
            <Badge variant="neutral">READ-ONLY</Badge>
          </div>
        </div>
      </div>

      {/* Live Event Summary Counters (derived strictly from auditLogs) */}
      <div className="kpi-grid cols-5">
        <KpiCard
          label="Total Live Events"
          value={counters.total}
          meta="Captured in browser-local stream"
          icon={<Activity size={18} />}
          accent={chart.primary}
          active={eventTypeFilter === 'ALL'}
          onClick={() => {
            setEventTypeFilter('ALL');
            setPage(1);
          }}
        />
        <KpiCard
          label="Login Success"
          value={counters.loginSuccess}
          meta="LOGIN_SUCCESS events"
          icon={<ShieldCheck size={18} />}
          accent={chart.emerald}
          active={eventTypeFilter === 'LOGIN_SUCCESS'}
          onClick={() => {
            setEventTypeFilter((prev) => (prev === 'LOGIN_SUCCESS' ? 'ALL' : 'LOGIN_SUCCESS'));
            setPage(1);
          }}
        />
        <KpiCard
          label="Login Failed"
          value={counters.loginFailed}
          meta="LOGIN_FAILED attempts"
          icon={<KeyRound size={18} />}
          accent={chart.warning}
          active={eventTypeFilter === 'LOGIN_FAILED'}
          onClick={() => {
            setEventTypeFilter((prev) => (prev === 'LOGIN_FAILED' ? 'ALL' : 'LOGIN_FAILED'));
            setPage(1);
          }}
        />
        <KpiCard
          label="Access Denied"
          value={counters.accessDenied}
          meta="ACCESS_DENIED (403) hits"
          icon={<ShieldAlert size={18} />}
          accent={chart.danger}
          active={eventTypeFilter === 'ACCESS_DENIED'}
          onClick={() => {
            setEventTypeFilter((prev) => (prev === 'ACCESS_DENIED' ? 'ALL' : 'ACCESS_DENIED'));
            setPage(1);
          }}
        />
        <KpiCard
          label="Lockouts & Expiries"
          value={counters.accountLocked + counters.logoutOrExpired}
          meta={`${counters.accountLocked} locked · ${counters.logoutOrExpired} logout/expired`}
          icon={<Lock size={18} />}
          accent={chart.neutral}
          active={eventTypeFilter === 'ACCOUNT_LOCKED'}
          onClick={() => {
            setEventTypeFilter((prev) => (prev === 'ACCOUNT_LOCKED' ? 'ALL' : 'ACCOUNT_LOCKED'));
            setPage(1);
          }}
        />
      </div>

      {/* Filters & Live Event Stream Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              Live Security &amp; Audit Event Stream ({filteredLogs.length}
              {filteredLogs.length !== enrichedLogs.length ? ` of ${enrichedLogs.length}` : ''})
            </h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Ordered newest-first by default · Click any row to inspect redacted details in the read-only drawer
            </div>
          </div>
          {hasActiveFilters && (
            <button type="button" className="btn btn-sm" onClick={clearFilters}>
              <FilterX size={13} /> Clear Filters
            </button>
          )}
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 200 }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-soft)',
                pointerEvents: 'none',
              }}
              aria-hidden="true"
            />
            <input
              className="input"
              style={{ width: '100%', paddingLeft: 32 }}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search ID, actor, login ID, action, record ref, request/session ref..."
              aria-label="Search audit events"
            />
          </div>

          <select
            className="select"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by role"
          >
            <option value="ALL">All Roles</option>
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={eventTypeFilter}
            onChange={(e) => {
              setEventTypeFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by event type"
          >
            <option value="ALL">All Event Types</option>
            {EVENT_TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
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
            {moduleOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={outcomeFilter}
            onChange={(e) => {
              setOutcomeFilter(e.target.value as AuditOutcome | 'ALL');
              setPage(1);
            }}
            aria-label="Filter by outcome"
          >
            <option value="ALL">All Outcomes</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="DENIED">DENIED</option>
            <option value="FAILED">FAILED</option>
          </select>

          <input
            type="datetime-local"
            className="input"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date/time (IST)"
            title="From date/time (IST)"
          />
          <input
            type="datetime-local"
            className="input"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date/time (IST)"
            title="To date/time (IST)"
          />
        </div>

        {refreshing ? (
          <SkeletonBlock rows={6} />
        ) : auditStreamStatus === 'ERROR' && enrichedLogs.length === 0 ? (
          <EmptyState
            title="Audit stream unavailable"
            description="Browser storage returned a read error. Retry syncing the stream to recover."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={handleRefreshCheck}>
                <RefreshCw size={13} /> Retry Stream
              </button>
            }
          />
        ) : enrichedLogs.length === 0 ? (
          <EmptyState
            title="No live audit events recorded yet"
            description="Zero hardcoded sample rows are loaded and zero events are emitted on initialization or page open. Sign in, fail authentication, trigger a 403 access denial, change a password, or sign out to observe live events stream here."
          />
        ) : filteredLogs.length === 0 ? (
          <EmptyState
            title="No audit events match the active filters"
            description="Adjust or clear your search, role, event type, module, outcome, or date/time range filters."
            action={
              <button type="button" className="btn btn-sm" onClick={clearFilters}>
                <FilterX size={13} /> Clear All Filters
              </button>
            }
          />
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="Timestamp (IST)" sortKey="at" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Event Type" sortKey="eventType" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Actor" sortKey="actor" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Role" sortKey="role" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Module" sortKey="module" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Action" sortKey="action" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Record Ref" sortKey="recordRef" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Outcome" sortKey="outcome" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  </tr>
                </thead>
                <tbody>
                  {pagedLogs.map((ev) => {
                    const display = formatAuditTimestampDisplay(ev);
                    return (
                      <tr
                        key={ev.id}
                        onClick={() => setSelectedEvent(ev)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedEvent(ev);
                          }
                        }}
                        tabIndex={0}
                        style={{ cursor: 'pointer' }}
                        title="Click to inspect full redacted audit details"
                      >
                        <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                          <div>{display.displayDateTime}</div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-soft)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <code>{ev.id}</code>
                            {!display.isCanonical && display.statusLabel && (
                              <Badge variant={timestampBadgeVariant(display.status)}>{display.statusLabel}</Badge>
                            )}
                          </div>
                        </td>
                        <td>
                          <Badge variant={eventTypeVariant(ev.resolvedType)}>{ev.resolvedType}</Badge>
                        </td>
                        <td>
                          <strong>{ev.actor}</strong>
                          <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>
                            <code>{ev.loginId ?? ev.actorUserId ?? '—'}</code>
                          </div>
                        </td>
                        <td>
                          <code>{ev.role}</code>
                        </td>
                        <td>{ev.module}</td>
                        <td>
                          <code>{ev.action}</code>
                        </td>
                        <td>
                          <code>{ev.recordRef}</code>
                        </td>
                        <td>
                          <Badge variant={statusVariant(ev.outcome)}>{ev.outcome}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {pagedLogs.map((ev) => {
                const display = formatAuditTimestampDisplay(ev);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className="mobile-data-card"
                    style={{ textAlign: 'left', width: '100%', cursor: 'pointer' }}
                    onClick={() => setSelectedEvent(ev)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
                      <Badge variant={eventTypeVariant(ev.resolvedType)}>{ev.resolvedType}</Badge>
                      <Badge variant={statusVariant(ev.outcome)}>{ev.outcome}</Badge>
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
                      {ev.actor}{' '}
                      <span style={{ fontWeight: 500, fontSize: 12, color: 'var(--text-muted)' }}>
                        (<code>{ev.loginId ?? ev.actorUserId ?? '—'}</code>)
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {ev.module} · <code>{ev.action}</code> · Ref: <code>{ev.recordRef}</code>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-soft)', display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>
                          {display.displayDateTime}
                          {display.isCanonical ? ' IST' : ''}
                        </span>
                        {!display.isCanonical && display.statusLabel && (
                          <Badge variant={timestampBadgeVariant(display.status)}>{display.statusLabel}</Badge>
                        )}
                      </span>
                      <code>{ev.role}</code>
                    </div>
                  </button>
                );
              })}
            </div>

            <PaginationBar
              page={safePage}
              pageSize={PAGE_SIZE}
              total={sortedLogs.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Read-Only Detail Drawer (All R4 fields) */}
      <DetailDrawer
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title="Audit Event Details (Read-Only)"
        subtitle={
          selectedEvent && selectedDisplay
            ? `${selectedEvent.id} · ${selectedDisplay.displayDateTime}${selectedDisplay.isCanonical ? ' IST (Asia/Kolkata, UTC+05:30)' : selectedDisplay.statusLabel ? ` · ${selectedDisplay.statusLabel}` : ''}`
            : undefined
        }
        badge={
          selectedEvent ? (
            <Badge variant={statusVariant(selectedEvent.outcome)}>{selectedEvent.outcome}</Badge>
          ) : undefined
        }
        footer={
          <>
            <span style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>
              Source: <code>{selectedEvent?.source ?? 'PROTOTYPE_LOCAL'}</code> · Immutable in prod (SEC-02)
            </span>
            <button type="button" className="btn btn-sm" onClick={() => setSelectedEvent(null)}>
              Close
            </button>
          </>
        }
      >
        {selectedEvent && selectedDisplay && (
          <>
            <Notice variant="info">
              <div>
                <strong>Non-Immutability Disclosure:</strong> Browser-local prototype storage is{' '}
                <strong>not</strong> immutable or tamper-proof. In production, audit records are
                written via an append-only <code>find</code> + <code>insert</code> database role
                (<code>SEC-02</code>) with zero update/delete permissions.
              </div>
            </Notice>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 10,
              }}
            >
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Event ID</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.id}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Request ID</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.requestId ?? '—'}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>
                  Event Date (IST)
                </div>
                <div style={{ marginTop: 3, fontWeight: 600 }}>{selectedDisplay.displayDate}</div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>
                  Exact Event Time (IST)
                </div>
                <div style={{ marginTop: 3, fontWeight: 600 }}>
                  <code>{selectedDisplay.displayExactTime}</code>
                </div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>
                  Canonical Timestamp (UTC)
                </div>
                <div style={{ marginTop: 3, fontSize: 12 }}>
                  <code>{selectedDisplay.canonicalUtcIso ?? 'Unavailable (unverified / non-canonical)'}</code>
                </div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>
                  Timestamp Status
                </div>
                <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Badge variant={timestampBadgeVariant(selectedDisplay.status)}>
                    {selectedDisplay.statusLabel ?? 'Canonical (UTC -> IST)'}
                  </Badge>
                  <code style={{ fontSize: 11 }}>{selectedDisplay.status}</code>
                </div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Actor User ID</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.actorUserId ?? '—'}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Login ID</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.loginId ?? '—'}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Actor Name</div>
                <div style={{ marginTop: 3, fontWeight: 600 }}>{selectedEvent.actor}</div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Role</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.role}</code></div>
              </div>
              <div style={{ gridColumn: '1 / -1', padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Assigned Scope</div>
                <div style={{ marginTop: 3, fontWeight: 600 }}>{selectedEvent.scopeLabel ?? 'Unassigned'}</div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Event Type</div>
                <div style={{ marginTop: 4 }}>
                  <Badge variant={eventTypeVariant(selectedResolvedType)}>{selectedResolvedType}</Badge>
                </div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Module</div>
                <div style={{ marginTop: 3, fontWeight: 600 }}>{selectedEvent.module}</div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Action</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.action}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Record Ref</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.recordRef}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Outcome</div>
                <div style={{ marginTop: 4 }}>
                  <Badge variant={statusVariant(selectedEvent.outcome)}>{selectedEvent.outcome}</Badge>
                </div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Session Ref</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.sessionRef ?? '—'}</code></div>
              </div>
              <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 7 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase' }}>Source</div>
                <div style={{ marginTop: 3 }}><code>{selectedEvent.source ?? 'PROTOTYPE_LOCAL'}</code></div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase', marginBottom: 4 }}>
                  Previous Value (Redacted)
                </div>
                <div style={{ fontSize: 12.5, wordBreak: 'break-word' }}>
                  <code>{selectedEvent.previousValue || '—'}</code>
                </div>
              </div>
              <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 7, background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-soft)', textTransform: 'uppercase', marginBottom: 4 }}>
                  Updated Value (Redacted)
                </div>
                <div style={{ fontSize: 12.5, wordBreak: 'break-word' }}>
                  <code>{selectedEvent.updatedValue || '—'}</code>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-soft)' }}>
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>
                Passwords, hashes, tokens, cookies, CSRF secrets, and unmasked bank account numbers
                are automatically scrubbed prior to storage and display.
              </span>
            </div>
          </>
        )}
      </DetailDrawer>
    </>
  );
};

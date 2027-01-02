import React, { useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, FilterX, RefreshCw, Search, AlertTriangle } from 'lucide-react';
import { useApp } from '../../AppContext';
import { formatScopeBadge } from '../../constants/roles';
import {
  EmptyState,
  KpiCard,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
} from '../../components/UI';

export const AttendancePage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="Attendance Sync Health & Unit Availability"
        subtitle={`FR-035–FR-041 · External API sync monitor, missing reports & retry logs · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-sm" disabled>
              <RefreshCw size={14} /> Trigger Sync (API Pending)
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="warning">
          <strong>Attendance API Not Configured:</strong> Unavailable attendance data is explicitly shown as <code>API N/A</code> — never displayed as <code>0</code> present or absent.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Present Today" value="API N/A" meta="Awaiting sync adapter" icon={<CheckCircle2 size={18} />} />
        <KpiCard label="Absent Today" value="API N/A" meta="Awaiting sync adapter" icon={<AlertTriangle size={18} />} />
        <KpiCard label="Missing / Delayed" value="API N/A" meta="Units not reported" icon={<Clock size={18} />} />
        <KpiCard label="Sync Health" value="PENDING" meta="External provider TBD" icon={<CalendarCheck size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Daily Attendance Register</h3>
          <ModuleStatusBadge status="API PENDING" />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search PACS, society, or district..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <input
            type="date"
            className="input"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by date"
          />
          <button type="button" className="btn btn-sm" onClick={() => { setSearch(''); setDateFilter(''); setPage(1); }}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>PACS / Unit</th>
                <th>District</th>
                <th>Present</th>
                <th>Absent</th>
                <th>Sync Source</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    title="Attendance data unavailable"
                    description="Records will display here once GET /api/v1/attendance and the approved attendance API adapter are implemented."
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

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FilterX,
  Flame,
  MessageSquareWarning,
  Plus,
  Search,
} from 'lucide-react';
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

export const ComplaintsPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="Complaint Triage, SLA Ageing & Resolution Workspace"
        subtitle={`FR-009–FR-016 · Unique IDs, assignments, escalation, HTTP 409 concurrency safety & immutable history · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-primary btn-sm" disabled>
              <Plus size={14} /> Register Complaint (API Pending)
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="info">
          <strong>Backend API Pending (Phase 5):</strong> Complaint lifecycle endpoints (<code>GET / POST /api/v1/complaints</code>) are not yet implemented. Table structure and triage controls are ready for live wiring.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Total Complaints" value="API Pending" meta="Within active scope" icon={<MessageSquareWarning size={18} />} />
        <KpiCard label="Open / Assigned" value="API Pending" meta="Under active processing" icon={<Clock size={18} />} />
        <KpiCard label="Overdue / Escalated" value="API Pending" meta="SLA breach queue" icon={<Flame size={18} />} />
        <KpiCard label="Resolved / Closed" value="API Pending" meta="Verified resolutions" icon={<CheckCircle2 size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Complaints Register</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
              Search, filter by SLA/priority, and inspect immutable complaint history
            </div>
          </div>
          <AlertTriangle size={16} style={{ color: 'var(--text-soft)' }} />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search ref ID, subject, PACS, or assigned officer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
            <option value="ALL">All Statuses</option>
            <option value="REGISTERED">Registered</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="IN_PROCESS">In Process</option>
            <option value="ESCALATED">Escalated</option>
            <option value="CLOSED">Closed</option>
          </select>
          <select className="select" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Filter by priority">
            <option value="ALL">All Priorities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setSearch('');
              setStatusFilter('ALL');
              setPriorityFilter('ALL');
              setPage(1);
            }}
          >
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Ref ID</th>
                <th>Subject</th>
                <th>Jurisdiction</th>
                <th>Priority</th>
                <th>Assigned To</th>
                <th>Due Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    title="No complaint records loaded"
                    description="Authorized complaints will display here once GET /api/v1/complaints is implemented."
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

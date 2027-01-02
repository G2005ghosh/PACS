import React, { useState } from 'react';
import { CheckSquare, Clock, FilterX, RotateCcw, Search, ShieldCheck } from 'lucide-react';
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

export const SolutionsPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [tab, setTab] = useState<'ALL' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED_REWORK'>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="Solution Verification & Separation-of-Duties Queue"
        subtitle={`FR-017–FR-021 · Versioned resolutions & independent Verifier != Submitter sign-off · Scope: ${scopeLabel}`}
        actions={<ModuleStatusBadge status="API PENDING" />}
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="warning">
          <strong>Separation of Duties Enforced (Backend Rule):</strong> The user who submits a solution can never verify or close it (<code>Verifier != Submitter</code>). Verification endpoints (<code>POST /api/v1/solutions/:id/verify</code>) are scheduled for Phase 5.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Total Solutions" value="API Pending" meta="Within active scope" icon={<CheckSquare size={18} />} />
        <KpiCard label="Awaiting Verification" value="API Pending" meta="Independent review queue" icon={<Clock size={18} />} />
        <KpiCard label="Verified & Closed" value="API Pending" meta="Locked resolution history" icon={<ShieldCheck size={18} />} />
        <KpiCard label="Rejected / Rework" value="API Pending" meta="Returned with remarks" icon={<RotateCcw size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['ALL', 'SUBMITTED', 'VERIFIED', 'REJECTED_REWORK'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn btn-sm ${tab === t ? 'btn-primary' : ''}`}
                onClick={() => setTab(t)}
              >
                {t.replace('_', ' / ')}
              </button>
            ))}
          </div>
          <ModuleStatusBadge status="API PENDING" />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search complaint ref, submitter, or resolution summary..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-sm" onClick={() => { setSearch(''); setTab('ALL'); setPage(1); }}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Complaint Ref</th>
                <th>Solution Version</th>
                <th>Submitted By</th>
                <th>Submitted Date</th>
                <th>Verified By</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    title="No solution records loaded"
                    description="Solution submissions and verification queues will populate once GET /api/v1/solutions is implemented."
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

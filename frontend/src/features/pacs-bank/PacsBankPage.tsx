import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FilterX, GitCompareArrows, RefreshCw, Search, HelpCircle } from 'lucide-react';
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

export const PacsBankPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [tab, setTab] = useState<'ALL' | 'MATCHED' | 'MISMATCH' | 'MISSING_BANK_RECORD'>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="PACS & Bank Account Reconciliation Workbench"
        subtitle={`FR-042–FR-049 · Side-by-side comparison & manual verification (zero auto-mutation) · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-primary btn-sm" disabled>
              <RefreshCw size={14} /> Run Comparison (API Pending)
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="info">
          <strong>Non-Mutating Comparison Rule:</strong> Running a PACS-vs-Bank comparison never automatically overwrites master status. Discrepancies require authorized officer review, remarks, and audit logging.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Total Compared" value="API Pending" meta="Authorized PACS records" icon={<GitCompareArrows size={18} />} />
        <KpiCard label="Matched" value="API Pending" meta="Master & bank aligned" icon={<CheckCircle2 size={18} />} />
        <KpiCard label="Mismatched" value="API Pending" meta="Needs manual verification" icon={<AlertTriangle size={18} />} />
        <KpiCard label="Missing Bank Record" value="API Pending" meta="Unlinked PACS accounts" icon={<HelpCircle size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['ALL', 'MATCHED', 'MISMATCH', 'MISSING_BANK_RECORD'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn btn-sm ${tab === t ? 'btn-primary' : ''}`}
                onClick={() => setTab(t)}
              >
                {t.replace(/_/g, ' ')}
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
              placeholder="Search PACS code, name, or district..."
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
                <th>PACS Code</th>
                <th>PACS Name</th>
                <th>District</th>
                <th>Master Status</th>
                <th>Bank Account (Masked)</th>
                <th>Bank Status</th>
                <th>Comparison</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    title="No reconciliation records loaded"
                    description="Comparison results will appear here once GET /api/v1/pacs-bank-status is implemented."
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

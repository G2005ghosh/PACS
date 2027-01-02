import React, { useState } from 'react';
import { Clock, FilterX, FolderKanban, Forward, Plus, Search, CheckCircle2 } from 'lucide-react';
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

export const FilesPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [scopeTab, setScopeTab] = useState<'INBOX' | 'ORIGIN' | 'PARTICIPANT' | 'CLOSED'>('INBOX');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="File Movement & Dual-Scope Inbox"
        subtitle={`FR-065–FR-074 · Origin & receiver custody tracking (PRM-01) · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-primary btn-sm" disabled>
              <Plus size={14} /> Register File (API Pending)
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="info">
          <strong>Dual-Scope Authorization (PRM-01):</strong> File visibility preserves origin ownership, current holder/department custody, and authorized participant history. Endpoints (<code>GET /api/v1/files</code>, <code>POST /api/v1/files/:id/forward</code>) are pending Phase 5.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Current Inbox" value="API Pending" meta="Assigned to your desk/dept" icon={<FolderKanban size={18} />} />
        <KpiCard label="Forwarded / In Transit" value="API Pending" meta="Active movement trail" icon={<Forward size={18} />} />
        <KpiCard label="Overdue Files" value="API Pending" meta="Beyond processing SLA" icon={<Clock size={18} />} />
        <KpiCard label="Disposed / Closed" value="API Pending" meta="Immutable movement history" icon={<CheckCircle2 size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['INBOX', 'ORIGIN', 'PARTICIPANT', 'CLOSED'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn btn-sm ${scopeTab === t ? 'btn-primary' : ''}`}
                onClick={() => setScopeTab(t)}
              >
                {t}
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
              placeholder="Search file number, subject, origin, or current holder..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-sm" onClick={() => { setSearch(''); setScopeTab('INBOX'); setPage(1); }}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>File No.</th>
                <th>Subject</th>
                <th>Origin Scope</th>
                <th>Current Holder / Dept</th>
                <th>Last Forwarded</th>
                <th>Due Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    title="No file movement records loaded"
                    description="Official files and custody timelines will appear here once GET /api/v1/files is implemented."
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

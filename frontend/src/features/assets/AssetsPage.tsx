import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FilterX, Package, Plus, Search, ShieldAlert, Truck } from 'lucide-react';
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

export const AssetsPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="Asset Lifecycle, Custody & Disposal Workspace"
        subtitle={`FR-057–FR-064 · Allocation, movement & isolated privileged disposal (CNF-04) · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-primary btn-sm" disabled>
              <Plus size={14} /> Register Asset (API Pending)
            </button>
            <button type="button" className="btn btn-sm" disabled title="Separate privileged permission assets:dispose">
              <ShieldAlert size={14} /> Privileged Disposal (API Pending)
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="warning">
          <strong>Separated Asset Disposal Control (CNF-04):</strong> Ordinary asset updates (<code>ACTIVE</code> / <code>DAMAGED</code>) can never dispose of an asset. Disposal requires the separate privileged permission (<code>assets:dispose</code>), mandatory remarks, confirmation modal, and atomic audit logging once Phase 5 APIs are live.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Registered Assets" value="API Pending" meta="Within active scope" icon={<Package size={18} />} />
        <KpiCard label="Active / Allocated" value="API Pending" meta="Assigned custody" icon={<CheckCircle2 size={18} />} />
        <KpiCard label="Transferred" value="API Pending" meta="Movement history logged" icon={<Truck size={18} />} />
        <KpiCard label="Damaged / Disposed" value="API Pending" meta="Disposal requires assets:dispose" icon={<AlertTriangle size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Asset Inventory Register</h3>
          <ModuleStatusBadge status="API PENDING" />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Search asset ID, serial number, category, or custodian..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by asset status">
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="TRANSFERRED">Transferred</option>
            <option value="DAMAGED">Damaged</option>
            <option value="DISPOSED">Disposed</option>
          </select>
          <button type="button" className="btn btn-sm" onClick={() => { setSearch(''); setStatusFilter('ALL'); setPage(1); }}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Asset ID</th>
                <th>Name / Category</th>
                <th>Assigned Unit</th>
                <th>Custodian</th>
                <th>Last Movement</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    title="No asset records loaded"
                    description="Asset inventory and movement timelines will populate once GET /api/v1/assets is implemented."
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

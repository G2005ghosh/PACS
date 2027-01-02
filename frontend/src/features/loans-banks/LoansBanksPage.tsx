import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FilterX, Landmark, Lock, Plus, Search, ShieldCheck } from 'lucide-react';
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

export const LoansBanksPage: React.FC = () => {
  const { effectiveScope } = useApp();
  const scopeLabel = formatScopeBadge(effectiveScope);
  const location = useLocation();
  const navigate = useNavigate();

  const activeTab: 'LOAN_TYPES' | 'BANK_ACCOUNTS' =
    location.pathname.includes('/bank-accounts') ? 'BANK_ACCOUNTS' : 'LOAN_TYPES';

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  return (
    <div>
      <PageHeader
        title="Loan Catalog & Masked Bank Account Registry"
        subtitle={`FR-050–FR-056 · Route-synced Loan Types & PRM-04 Masked Bank Accounts · Scope: ${scopeLabel}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ModuleStatusBadge status="API PENDING" />
            <button type="button" className="btn btn-primary btn-sm" disabled>
              <Plus size={14} />{' '}
              {activeTab === 'LOAN_TYPES' ? 'Add Loan Type (API Pending)' : 'Add Bank Account (API Pending)'}
            </button>
          </div>
        }
      />

      <div style={{ marginBottom: 16 }}>
        <Notice variant="warning">
          <strong>Bank Account Masking &amp; Encryption Policy (SEC-01 / PRM-04):</strong> Account numbers are encrypted server-side (AES-256-GCM + AAD) and returned masked (<code>XXXX-XXXX-1234</code>). Unmasked values are never stored in browser state or exposed without explicit backend permission.
        </Notice>
      </div>

      <div className="kpi-grid cols-4" style={{ marginBottom: 18 }}>
        <KpiCard label="Loan Types" value="API Pending" meta="Active catalog schemes" icon={<Landmark size={18} />} />
        <KpiCard label="Linked Bank Accounts" value="API Pending" meta="Masked in active scope" icon={<Lock size={18} />} />
        <KpiCard label="Verified Accounts" value="API Pending" meta="Officer-verified mappings" icon={<ShieldCheck size={18} />} />
        <KpiCard label="Pending Review" value="API Pending" meta="Awaiting verification" icon={<Landmark size={18} />} />
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'LOAN_TYPES' ? 'btn-primary' : ''}`}
              onClick={() => navigate('/loan-types')}
            >
              Loan Types Catalog
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'BANK_ACCOUNTS' ? 'btn-primary' : ''}`}
              onClick={() => navigate('/bank-accounts')}
            >
              Masked Bank Accounts
            </button>
          </div>
          <ModuleStatusBadge status="API PENDING" />
        </div>

        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-soft)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder={
                activeTab === 'LOAN_TYPES'
                  ? 'Search loan code or scheme name...'
                  : 'Search PACS, bank name, IFSC, or masked account...'
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-sm" onClick={() => { setSearch(''); setPage(1); }}>
            <FilterX size={14} /> Reset
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              {activeTab === 'LOAN_TYPES' ? (
                <tr>
                  <th>Code</th>
                  <th>Loan Type Name</th>
                  <th>Category</th>
                  <th>Tenure / Terms</th>
                  <th>Status</th>
                </tr>
              ) : (
                <tr>
                  <th>Owner / Unit</th>
                  <th>Owner Type</th>
                  <th>Bank Name</th>
                  <th>IFSC</th>
                  <th>Account (Masked)</th>
                  <th>Status</th>
                </tr>
              )}
            </thead>
            <tbody>
              <tr>
                <td colSpan={activeTab === 'LOAN_TYPES' ? 5 : 6}>
                  <EmptyState
                    title={
                      activeTab === 'LOAN_TYPES'
                        ? 'No loan types loaded'
                        : 'No masked bank accounts loaded'
                    }
                    description={
                      activeTab === 'LOAN_TYPES'
                        ? 'Loan catalog records will display here once GET /api/v1/loan-types is implemented.'
                        : 'Scoped masked bank accounts will display here once GET /api/v1/bank-accounts is implemented.'
                    }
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

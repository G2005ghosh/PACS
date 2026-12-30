import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Eye,
  Plus,
  Landmark,
  Layers,
  CheckCircle2,
  Shield,
  History,
  X,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_BANK_ACCOUNTS } from '../../data/demoData';
import { DemoBankAccount, DemoLoanType } from '../../types';
import { filterRecordsByScope, isScopeEmpty } from '../../utils/rbac';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  FieldError,
  KpiCard,
  Modal,
  Notice,
  PageHeader,
  PaginationBar,
  PendingTag,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';

const PAGE_SIZE = 5;

export const LoansBanksPage: React.FC = () => {
  const {
    loanTypes,
    setLoanTypes,
    hasPerm,
    notify,
    recordAuditDemo,
    session,
    effectiveScope,
    roleKey,
    role,
  } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const chart = useChartTheme();

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  // PRM-04: bank_accounts enforce non-null ownerType scoping + fail-closed empty scope
  const scopedBankAccounts = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_BANK_ACCOUNTS, (b) => ({
        module: 'bank_accounts',
        ownerType: b.ownerType,
        ownerName: b.ownerName,
        district: b.district,
        society: b.society,
        pacs: b.ownerType === 'PACS' ? b.ownerName : undefined,
      })),
    [scopeSubject],
  );

  const scopedLoanTypes = useMemo(() => {
    if (roleKey === 'ECOURSE_USER' || isScopeEmpty(effectiveScope)) return [];
    return loanTypes;
  }, [effectiveScope, loanTypes, roleKey]);

  const resolveRouteTab = (pathname: string): 'loans' | 'accounts' =>
    pathname.includes('loan-types') ? 'loans' : 'accounts';

  const [tab, setTab] = useState<'loans' | 'accounts'>(() =>
    resolveRouteTab(location.pathname),
  );

  useEffect(() => {
    setTab(resolveRouteTab(location.pathname));
    setPage(1);
  }, [location.pathname]);

  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [loanFilter, setLoanFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [acctSortKey, setAcctSortKey] = useState<string>('ownerName');
  const [acctSortDir, setAcctSortDir] = useState<'asc' | 'desc'>('asc');
  const [loanSortKey, setLoanSortKey] = useState<string>('code');
  const [loanSortDir, setLoanSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [revealTarget, setRevealTarget] = useState<DemoBankAccount | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');

  const [historyTarget, setHistoryTarget] = useState<DemoBankAccount | null>(null);

  const [addLoanOpen, setAddLoanOpen] = useState(false);
  const [loanCode, setLoanCode] = useState('');
  const [loanName, setLoanName] = useState('');
  const [loanCategory, setLoanCategory] = useState('Agricultural');
  const [loanDesc, setLoanDesc] = useState('');
  const [loanErrors, setLoanErrors] = useState<Record<string, string>>({});

  const totalLinked = scopedLoanTypes.reduce((s, l) => s + l.accountCount, 0);
  const activeAccts = scopedBankAccounts.filter((b) => b.status === 'ACTIVE').length;

  const districts = useMemo(
    () => Array.from(new Set(scopedBankAccounts.map((b) => b.district))),
    [scopedBankAccounts],
  );

  const acctStatusPie = useMemo(
    () =>
      [
        { name: 'ACTIVE', value: activeAccts, color: chart.emerald },
        {
          name: 'INACTIVE',
          value: scopedBankAccounts.filter((b) => b.status !== 'ACTIVE').length,
          color: chart.neutral,
        },
      ].filter((d) => d.value > 0),
    [activeAccts, chart, scopedBankAccounts],
  );

  const filteredAccts = useMemo(() => {
    const list = scopedBankAccounts.filter((b) => {
      const distOk = districtFilter === 'ALL' || b.district === districtFilter;
      const loanOk = loanFilter === 'ALL' || b.loanType === loanFilter;
      const statusOk =
        statusFilter === 'ALL' ||
        (statusFilter === 'INACTIVE' ? b.status !== 'ACTIVE' : b.status === statusFilter);
      const q = search.trim().toLowerCase();
      const textOk =
        !q ||
        `${b.ownerName} ${b.bankName} ${b.ifsc} ${b.loanType} ${b.accountMasked}`.toLowerCase().includes(q);
      return distOk && loanOk && statusOk && textOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      const va = String(a[acctSortKey as keyof DemoBankAccount] ?? '').toLowerCase();
      const vb = String(b[acctSortKey as keyof DemoBankAccount] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return acctSortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedBankAccounts, districtFilter, loanFilter, statusFilter, search, acctSortKey, acctSortDir]);

  const filteredLoans = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedLoanTypes.filter(
      (l) => !q || `${l.code} ${l.name} ${l.category} ${l.description}`.toLowerCase().includes(q),
    );
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (loanSortKey === 'accountCount') {
        return loanSortDir === 'asc' ? a.accountCount - b.accountCount : b.accountCount - a.accountCount;
      }
      const va = String(a[loanSortKey as keyof DemoLoanType] ?? '').toLowerCase();
      const vb = String(b[loanSortKey as keyof DemoLoanType] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return loanSortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedLoanTypes, search, loanSortKey, loanSortDir]);

  const activeList = tab === 'accounts' ? filteredAccts : filteredLoans;
  const totalPages = Math.max(1, Math.ceil(activeList.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedAccts = filteredAccts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pagedLoans = filteredLoans.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleAcctSort = (key: string) => {
    if (acctSortKey === key) setAcctSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setAcctSortKey(key);
      setAcctSortDir('asc');
    }
  };

  const handleLoanSort = (key: string) => {
    if (loanSortKey === key) setLoanSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setLoanSortKey(key);
      setLoanSortDir('asc');
    }
  };

  const clearFilters = () => {
    setSearch('');
    setDistrictFilter('ALL');
    setLoanFilter('ALL');
    setStatusFilter('ALL');
    setPage(1);
  };

  const handleTabSwitch = (next: 'loans' | 'accounts') => {
    setTab(next);
    setPage(1);
    if (next === 'loans' && location.pathname !== '/loan-types') {
      navigate('/loan-types', { replace: true });
    } else if (next === 'accounts' && location.pathname !== '/bank-accounts') {
      navigate('/bank-accounts', { replace: true });
    }
  };

  const addLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!loanCode.trim()) errs.code = 'Loan code is required (e.g. LT-DAIRY).';
    if (!loanName.trim() || loanName.trim().length < 3) {
      errs.name = 'Loan type name must be at least 3 characters.';
    }
    if (!loanCategory.trim()) errs.category = 'Select a loan category.';

    if (Object.keys(errs).length > 0) {
      setLoanErrors(errs);
      return;
    }

    const code = loanCode.trim().toUpperCase();
    setLoanTypes((prev) => [
      ...prev,
      {
        id: `lt-${Date.now()}`,
        code,
        name: loanName.trim(),
        category: loanCategory,
        description: loanDesc.trim() || 'Added in configurable loan master (demo).',
        status: 'ACTIVE',
        accountCount: 0,
      },
    ]);
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Loan Types',
        action: 'LOAN_TYPE_CREATED',
        recordRef: code,
        outcome: 'SUCCESS',
        previousValue: 'none',
        updatedValue: loanName.trim(),
      });
    }
    setLoanCode('');
    setLoanName('');
    setLoanDesc('');
    setLoanErrors({});
    setAddLoanOpen(false);
    notify(`Simulated: Loan category ${code} added (no hardcoded loan master data).`);
  };

  const submitReveal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revealTarget) return;
    if (!reason.trim() || reason.trim().length < 8) {
      setReasonError('Mandatory business reason required (at least 8 characters) for audit logging.');
      return;
    }

    if (session) {
      // Never log or persist any full account number; only masked identifier & reason
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'Bank Accounts',
        action: 'REVEAL_SENSITIVE_REQUESTED',
        recordRef: revealTarget.id,
        outcome: 'DENIED',
        previousValue: revealTarget.accountMasked,
        updatedValue: `Masked-only (${revealTarget.accountMasked}); reason="${reason.trim()}"; reveal policy pending UQ-10`,
      });
    }

    notify('Simulated: Full account numbers are never stored or persisted. Audited reveal request logged [UQ-10].');
    setRevealTarget(null);
    setReason('');
    setReasonError('');
  };

  return (
    <>
      <PageHeader
        title="Loan Catalog & Masked Bank Account Registry"
        subtitle="FR-050–FR-056 · Route-synced Loan Types & PRM-04 Masked Bank Accounts"
        actions={
          <>
            <DemoDataBanner />
            {hasPerm('masters:configure') && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddLoanOpen(true)}>
                <Plus size={14} /> Add Loan Type
              </button>
            )}
          </>
        }
      />

      <Notice variant="info">
        Bank account numbers remain <strong>masked by default</strong> (<code>XXXX-XXXX-NNNN</code>) and scoped by non-null <code>ownerType</code> (<code>PRM-04</code>). Sensitive reveal requires <code>bank_accounts:reveal_sensitive</code> and remains provisional <PendingTag label="PENDING APPROVAL — UQ-10" />. Full account numbers are never persisted in storage or audit logs.
      </Notice>

      <div className="kpi-grid">
        <KpiCard
          label="Loan Categories"
          value={scopedLoanTypes.length}
          meta="Configurable catalog"
          icon={<Layers size={18} />}
          accent={chart.teal}
          active={tab === 'loans'}
          onClick={() => handleTabSwitch('loans')}
        />
        <KpiCard
          label="Linked Accounts"
          value={totalLinked}
          meta="Across loan catalog"
          icon={<Landmark size={18} />}
          accent={chart.primary}
          onClick={() => handleTabSwitch('loans')}
        />
        <KpiCard
          label="Active Masked Accts"
          value={activeAccts}
          meta={`of ${scopedBankAccounts.length} in active scope`}
          icon={<CheckCircle2 size={18} />}
          accent={chart.emerald}
          active={tab === 'accounts' && statusFilter === 'ACTIVE'}
          onClick={() => {
            handleTabSwitch('accounts');
            setStatusFilter(statusFilter === 'ACTIVE' ? 'ALL' : 'ACTIVE');
          }}
        />
        <KpiCard
          label="PRM-04 Protected"
          value={scopedBankAccounts.length}
          meta="ownerType non-null scoped"
          icon={<Shield size={18} />}
          accent={chart.info}
          active={tab === 'accounts' && statusFilter === 'ALL'}
          onClick={() => {
            handleTabSwitch('accounts');
            setStatusFilter('ALL');
          }}
        />
      </div>

      <div className="grid-2">
        <ChartCard title="Accounts by Loan Category" subtitle="Click bar to filter bank accounts" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={scopedLoanTypes}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="code" tick={{ fill: chart.axisText, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Bar
                dataKey="accountCount"
                name="Accounts"
                fill={chart.primary}
                radius={[5, 5, 0, 0]}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  if (d?.name) {
                    handleTabSwitch('accounts');
                    setLoanFilter(loanFilter === d.name ? 'ALL' : d.name);
                  }
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Masked Bank Account Status" subtitle="Click slice to filter status" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={acctStatusPie}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={46}
                outerRadius={80}
                paddingAngle={3}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  if (d?.name) {
                    handleTabSwitch('accounts');
                    setStatusFilter(statusFilter === d.name ? 'ALL' : d.name);
                  }
                }}
              >
                {acctStatusPie.map((e) => (
                  <Cell key={e.name} fill={e.color} />
                ))}
              </Pie>
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="tabs">
          <button type="button" className={`tab-btn ${tab === 'loans' ? 'active' : ''}`} onClick={() => handleTabSwitch('loans')}>
            Loan Catalog (/loan-types)
          </button>
          <button type="button" className={`tab-btn ${tab === 'accounts' ? 'active' : ''}`} onClick={() => handleTabSwitch('accounts')}>
            Masked Bank Account Registry (/bank-accounts)
          </button>
        </div>

        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input
            className="input"
            placeholder={tab === 'accounts' ? 'Search owner, bank, IFSC, loan type...' : 'Search loan code, name, category...'}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            style={{ flex: 1, minWidth: 200, maxWidth: 300 }}
            aria-label="Search loans and bank accounts"
          />
          {tab === 'accounts' && (
            <>
              <select
                className="select"
                value={districtFilter}
                onChange={(e) => { setDistrictFilter(e.target.value); setPage(1); }}
                aria-label="Filter by district"
              >
                <option value="ALL">All Districts</option>
                {districts.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select
                className="select"
                value={loanFilter}
                onChange={(e) => { setLoanFilter(e.target.value); setPage(1); }}
                aria-label="Filter by loan type"
              >
                <option value="ALL">All Loan Types</option>
                {scopedLoanTypes.map((l) => (
                  <option key={l.id} value={l.name}>{l.name}</option>
                ))}
              </select>
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                aria-label="Filter by account status"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </>
          )}
          {(search || districtFilter !== 'ALL' || loanFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <button type="button" className="btn btn-sm" onClick={clearFilters}>
              <X size={13} /> Clear Filters
            </button>
          )}
        </div>

        {tab === 'accounts' ? (
          pagedAccts.length === 0 ? (
            <EmptyState
              title="No Bank Accounts Match Filters"
              description="Reset district, loan type, or search filters to view masked accounts."
              action={<button type="button" className="btn btn-sm" onClick={clearFilters}>Reset Filters</button>}
            />
          ) : (
            <>
              <div className="desktop-table-wrap table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <SortableTh label="Owner" sortKey="ownerName" activeKey={acctSortKey} sortDir={acctSortDir} onSort={handleAcctSort} />
                      <SortableTh label="District" sortKey="district" activeKey={acctSortKey} sortDir={acctSortDir} onSort={handleAcctSort} />
                      <SortableTh label="Bank / IFSC" sortKey="bankName" activeKey={acctSortKey} sortDir={acctSortDir} onSort={handleAcctSort} />
                      <th>Account (Masked)</th>
                      <SortableTh label="Loan Type" sortKey="loanType" activeKey={acctSortKey} sortDir={acctSortDir} onSort={handleAcctSort} />
                      <SortableTh label="Verification" sortKey="verificationStatus" activeKey={acctSortKey} sortDir={acctSortDir} onSort={handleAcctSort} />
                      <SortableTh label="Status" sortKey="status" activeKey={acctSortKey} sortDir={acctSortDir} onSort={handleAcctSort} />
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAccts.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.ownerName}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>ownerType: {b.ownerType} · {b.source}</div>
                        </td>
                        <td>{b.district}</td>
                        <td>
                          {b.bankName}
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {b.branchName} · <code>{b.ifsc}</code>
                          </div>
                        </td>
                        <td><code>{b.accountMasked}</code></td>
                        <td>{b.loanType}</td>
                        <td>
                          <Badge variant={statusVariant(b.verificationStatus || 'PENDING')}>
                            {b.verificationStatus || 'PENDING'}
                          </Badge>
                          <div style={{ fontSize: 11, color: 'var(--text-soft)', marginTop: 2 }}>
                            {b.verifiedAt ? `Verified ${b.verifiedAt}` : 'Not yet verified'}
                          </div>
                        </td>
                        <td><Badge variant={statusVariant(b.status)}>{b.status}</Badge></td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button type="button" className="btn btn-sm" onClick={() => setHistoryTarget(b)}>
                              <History size={13} /> History
                            </button>
                            {hasPerm('bank_accounts:reveal_sensitive') ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                  setRevealTarget(b);
                                  setReason('');
                                  setReasonError('');
                                }}
                              >
                                <Eye size={13} /> Reveal [UQ-10]
                              </button>
                            ) : (
                              <span style={{ fontSize: 12, color: 'var(--text-soft)', alignSelf: 'center' }}>Masked</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mobile-cards">
                {pagedAccts.map((b) => (
                  <div className="mobile-data-card" key={b.id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong>{b.ownerName}</strong>
                      <Badge variant={statusVariant(b.status)}>{b.status}</Badge>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {b.bankName} ({b.ifsc}) · {b.district} · <code>{b.ownerType}</code>
                    </div>
                    <div style={{ fontSize: 12.5 }}>
                      Acct: <code>{b.accountMasked}</code> · Ver: <Badge variant={statusVariant(b.verificationStatus || 'PENDING')}>{b.verificationStatus || 'PENDING'}</Badge>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>
                      {b.loanType} {b.verifiedAt ? `· Verified ${b.verifiedAt}` : ''}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <button type="button" className="btn btn-sm" onClick={() => setHistoryTarget(b)}>
                        <History size={13} /> History
                      </button>
                      {hasPerm('bank_accounts:reveal_sensitive') && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setRevealTarget(b);
                            setReason('');
                            setReasonError('');
                          }}
                        >
                          <Eye size={13} /> Reveal [UQ-10]
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filteredAccts.length} onPageChange={setPage} />
            </>
          )
        ) : pagedLoans.length === 0 ? (
          <EmptyState title="No Loan Types Match Filters" description="Clear search filters to inspect all configured loan categories." />
        ) : (
          <>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="Code" sortKey="code" activeKey={loanSortKey} sortDir={loanSortDir} onSort={handleLoanSort} />
                    <SortableTh label="Loan Type Name" sortKey="name" activeKey={loanSortKey} sortDir={loanSortDir} onSort={handleLoanSort} />
                    <SortableTh label="Category" sortKey="category" activeKey={loanSortKey} sortDir={loanSortDir} onSort={handleLoanSort} />
                    <th>Description</th>
                    <SortableTh label="Linked Accounts" sortKey="accountCount" activeKey={loanSortKey} sortDir={loanSortDir} onSort={handleLoanSort} />
                    <SortableTh label="Status" sortKey="status" activeKey={loanSortKey} sortDir={loanSortDir} onSort={handleLoanSort} />
                  </tr>
                </thead>
                <tbody>
                  {pagedLoans.map((l) => (
                    <tr key={l.id}>
                      <td><code>{l.code}</code></td>
                      <td><strong>{l.name}</strong></td>
                      <td>{l.category}</td>
                      <td style={{ color: 'var(--text-muted)' }}>{l.description}</td>
                      <td>{l.accountCount}</td>
                      <td><Badge variant={statusVariant(l.status)}>{l.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {pagedLoans.map((l) => (
                <div className="mobile-data-card" key={l.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <code>{l.code}</code>
                    <Badge variant={statusVariant(l.status)}>{l.status}</Badge>
                  </div>
                  <strong>{l.name}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {l.category} · {l.accountCount} linked accounts
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>{l.description}</div>
                </div>
              ))}
            </div>

            <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={filteredLoans.length} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Account Verification History Slide-Over DetailDrawer */}
      <DetailDrawer
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={historyTarget ? historyTarget.ownerName : ''}
        subtitle={historyTarget ? `${historyTarget.bankName} · ${historyTarget.district} · ownerType=${historyTarget.ownerType}` : undefined}
        badge={
          historyTarget ? (
            <Badge variant={statusVariant(historyTarget.verificationStatus || 'PENDING')}>
              {historyTarget.verificationStatus || 'PENDING'}
            </Badge>
          ) : undefined
        }
        footer={
          historyTarget ? (
            <>
              {hasPerm('bank_accounts:reveal_sensitive') && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const t = historyTarget;
                    setHistoryTarget(null);
                    setRevealTarget(t);
                    setReason('');
                    setReasonError('');
                  }}
                >
                  <Eye size={13} /> Reveal Account [UQ-10]
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setHistoryTarget(null)}>
                Close
              </button>
            </>
          ) : undefined
        }
      >
        {historyTarget && (
          <>
            <div className="scan-status-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span>Masked Account: <code>{historyTarget.accountMasked}</code></span>
                <Badge variant={statusVariant(historyTarget.status)}>{historyTarget.status}</Badge>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                IFSC: <code>{historyTarget.ifsc}</code> · Branch: {historyTarget.branchName} · Source: {historyTarget.source}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                Loan Category: {historyTarget.loanType} {historyTarget.verifiedAt ? `· Last Verified: ${historyTarget.verifiedAt}` : ''}
              </div>
            </div>
            <div>
              <h4 style={{ margin: '4px 0 10px', fontSize: 13.5 }}>Account Verification &amp; Change History</h4>
              {(historyTarget.history || []).length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-soft)' }}>No change history entries recorded.</div>
              ) : (
                <div className="timeline">
                  {(historyTarget.history || []).map((h, i) => (
                    <div className="timeline-item" key={`${h.at}-${i}`}>
                      <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                        {h.at} · <strong>{h.actor}</strong> · <code>{h.action}</code>
                      </div>
                      <div style={{ fontSize: 13, marginTop: 3 }}>{h.remarks}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </DetailDrawer>

      <Modal
        open={Boolean(revealTarget)}
        onClose={() => { setRevealTarget(null); setReason(''); setReasonError(''); }}
        title="Audited Bank Account Reveal [PENDING APPROVAL — UQ-10]"
        footer={
          <>
            <button type="button" className="btn" onClick={() => { setRevealTarget(null); setReason(''); setReasonError(''); }}>
              Cancel
            </button>
            <button type="submit" form="reveal-acct-form" className="btn btn-primary">
              Simulate Audited Reveal
            </button>
          </>
        }
      >
        <Notice variant="warning">
          <PendingTag label="PENDING APPROVAL — UQ-10" /> In production, decrypting AES-256-GCM+AAD requires <code>bank_accounts:reveal_sensitive</code>, mandatory business reason, rate limiting, optional MFA, and an immutable <code>audit_logs</code> entry. Full account numbers are never stored or logged here.
        </Notice>
        {revealTarget && (
          <div style={{ fontSize: 13 }}>
            Target Record: <strong>{revealTarget.ownerName}</strong> ({revealTarget.ownerType}) · Masked: <code>{revealTarget.accountMasked}</code>
          </div>
        )}
        <form id="reveal-acct-form" onSubmit={submitReveal} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="reveal-reason">Mandatory Business Reason *</label>
            <textarea
              id="reveal-reason"
              className={`textarea ${reasonError ? 'input-invalid' : ''}`}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError('');
              }}
              placeholder="State audit, reconciliation, or verification purpose..."
            />
            <FieldError error={reasonError} />
          </div>
        </form>
      </Modal>

      <Modal
        open={addLoanOpen}
        onClose={() => { setAddLoanOpen(false); setLoanErrors({}); }}
        title="Add Configurable Loan Type (Demo)"
        footer={
          <>
            <button type="button" className="btn" onClick={() => { setAddLoanOpen(false); setLoanErrors({}); }}>
              Cancel
            </button>
            <button type="submit" form="add-loan-type-form" className="btn btn-primary">
              Add Loan Type (Simulated)
            </button>
          </>
        }
      >
        <form id="add-loan-type-form" className="form-grid" onSubmit={addLoan} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="loan-code">Loan Code *</label>
            <input
              id="loan-code"
              className={`input ${loanErrors.code ? 'input-invalid' : ''}`}
              value={loanCode}
              onChange={(e) => {
                setLoanCode(e.target.value);
                if (loanErrors.code) setLoanErrors((p) => ({ ...p, code: '' }));
              }}
              placeholder="e.g. LT-DAIRY"
            />
            <FieldError error={loanErrors.code} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="loan-cat">Category *</label>
            <select
              id="loan-cat"
              className={`select ${loanErrors.category ? 'input-invalid' : ''}`}
              value={loanCategory}
              onChange={(e) => {
                setLoanCategory(e.target.value);
                if (loanErrors.category) setLoanErrors((p) => ({ ...p, category: '' }));
              }}
            >
              <option value="Agricultural">Agricultural</option>
              <option value="Medium-Term">Medium-Term</option>
              <option value="Infrastructure">Infrastructure</option>
              <option value="Configurable">Configurable</option>
            </select>
            <FieldError error={loanErrors.category} />
          </div>
          <div className="form-field full">
            <label className="form-label" htmlFor="loan-name">Loan Type Name *</label>
            <input
              id="loan-name"
              className={`input ${loanErrors.name ? 'input-invalid' : ''}`}
              value={loanName}
              onChange={(e) => {
                setLoanName(e.target.value);
                if (loanErrors.name) setLoanErrors((p) => ({ ...p, name: '' }));
              }}
              placeholder="e.g. Dairy Development Loan (Demo)"
            />
            <FieldError error={loanErrors.name} />
          </div>
          <div className="form-field full">
            <label className="form-label" htmlFor="loan-desc">Description</label>
            <textarea
              id="loan-desc"
              className="textarea"
              value={loanDesc}
              onChange={(e) => setLoanDesc(e.target.value)}
              placeholder="Optional description of eligible PACS & society loans..."
            />
          </div>
        </form>
      </Modal>
    </>
  );
};

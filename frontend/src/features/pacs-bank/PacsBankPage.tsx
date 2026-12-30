import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  GitCompareArrows,
  Upload,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Clock,
  Layers,
  X,
  ArrowLeftRight,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoPacsBankStatus } from '../../types';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { filterRecordsByScope } from '../../utils/rbac';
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

export const PacsBankPage: React.FC = () => {
  const {
    pacsBank,
    setPacsBank,
    hasPerm,
    notify,
    recordAuditDemo,
    session,
    effectiveScope,
    roleKey,
    role,
    canAccessRecord,
  } = useApp();
  const [searchParams] = useSearchParams();
  const chart = useChartTheme();
  const loggedBlockedRef = useRef<string>('');

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopedPacsBank = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, pacsBank, (p) => ({
        module: 'pacs_bank_status',
        district: p.district,
        society: p.society,
        pacs: p.pacsName,
        pacsCode: p.pacsCode,
      })),
    [pacsBank, scopeSubject],
  );

  const [resultFilter, setResultFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [verFilter, setVerFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string>('pacsCode');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<DemoPacsBankStatus | null>(null);
  const [remarks, setRemarks] = useState('');
  const [remarksError, setRemarksError] = useState('');
  const [vStatus, setVStatus] = useState<DemoPacsBankStatus['verificationStatus']>('VERIFIED');

  const [importOpen, setImportOpen] = useState(false);
  const [importSource, setImportSource] = useState('CSV_FALLBACK');
  const [importRef, setImportRef] = useState('');
  const [importNote, setImportNote] = useState('');
  const [importErrors, setImportErrors] = useState<Record<string, string>>({});

  const recordParam = searchParams.get('record')?.trim() || '';
  const matchedRecord = useMemo(
    () =>
      recordParam
        ? pacsBank.find(
            (p) =>
              p.id.toLowerCase() === recordParam.toLowerCase() ||
              p.pacsCode.toLowerCase() === recordParam.toLowerCase(),
          ) || null
        : null,
    [pacsBank, recordParam],
  );

  const isRecordAuthorized = useMemo(() => {
    if (!matchedRecord) return true;
    return canAccessRecord({
      module: 'pacs_bank_status',
      district: matchedRecord.district,
      society: matchedRecord.society,
      pacs: matchedRecord.pacsName,
      pacsCode: matchedRecord.pacsCode,
    });
  }, [canAccessRecord, matchedRecord]);

  useEffect(() => {
    if (recordParam && matchedRecord && !isRecordAuthorized && session) {
      const dedupKey = `${recordParam}:${session.loginId}:${session.sessionRef ?? ''}`;
      if (loggedBlockedRef.current !== dedupKey) {
        loggedBlockedRef.current = dedupKey;
        recordAuditDemo({
          actor: session.fullName,
          actorUserId: session.loginId,
          loginId: session.loginId,
          role: session.roleKey,
          eventType: 'ACCESS_DENIED',
          module: 'PACS & Bank Status',
          action: 'DEMO_UNAUTHORIZED_RECORD',
          recordRef: matchedRecord.pacsCode,
          outcome: 'DENIED',
          sessionRef: session.sessionRef,
          previousValue: 'authorized_only',
          updatedValue: '403_CROSS_SCOPE_BLOCKED',
        });
      }
    }
  }, [isRecordAuthorized, matchedRecord, recordAuditDemo, recordParam, session]);

  useEffect(() => {
    if (matchedRecord && isRecordAuthorized) {
      setSelected(matchedRecord);
      setVStatus(matchedRecord.verificationStatus === 'PENDING' ? 'VERIFIED' : matchedRecord.verificationStatus);
      setRemarks(matchedRecord.remarks);
      setRemarksError('');
    } else if (recordParam && !isRecordAuthorized) {
      setSelected(null);
    }
  }, [isRecordAuthorized, matchedRecord, recordParam]);

  const resColorMap: Record<string, string> = {
    MATCHED: chart.emerald,
    MISMATCH: chart.danger,
    MISSING_BANK_RECORD: chart.neutral,
  };

  const matched = scopedPacsBank.filter((p) => p.result === 'MATCHED').length;
  const mismatched = scopedPacsBank.filter((p) => p.result === 'MISMATCH').length;
  const missing = scopedPacsBank.filter((p) => p.result === 'MISSING_BANK_RECORD').length;
  const needsActionCount = scopedPacsBank.filter(
    (p) => p.verificationStatus === 'NEEDS_ACTION' || p.verificationStatus === 'PENDING',
  ).length;

  const districts = useMemo(() => Array.from(new Set(scopedPacsBank.map((p) => p.district))), [scopedPacsBank]);

  const pieData = useMemo(
    () =>
      [
        { name: 'MATCHED', label: 'Matched', value: matched },
        { name: 'MISMATCH', label: 'Mismatch', value: mismatched },
        { name: 'MISSING_BANK_RECORD', label: 'Missing Bank', value: missing },
      ].filter((d) => d.value > 0),
    [matched, mismatched, missing],
  );

  const byDistrict = useMemo(() => {
    const map: Record<string, { district: string; matched: number; mismatch: number; missing: number }> = {};
    scopedPacsBank.forEach((p) => {
      if (!map[p.district]) map[p.district] = { district: p.district, matched: 0, mismatch: 0, missing: 0 };
      if (p.result === 'MATCHED') map[p.district].matched += 1;
      else if (p.result === 'MISMATCH') map[p.district].mismatch += 1;
      else map[p.district].missing += 1;
    });
    return Object.values(map);
  }, [scopedPacsBank]);

  const visible = useMemo(() => {
    const list = scopedPacsBank.filter((p) => {
      const resOk =
        resultFilter === 'ALL'
          ? true
          : resultFilter === 'NEEDS_ACTION_GROUP'
            ? p.verificationStatus === 'NEEDS_ACTION' || p.verificationStatus === 'PENDING'
            : p.result === resultFilter;
      const distOk = districtFilter === 'ALL' || p.district === districtFilter;
      const verOk = verFilter === 'ALL' || p.verificationStatus === verFilter;
      const q = search.trim().toLowerCase();
      const textOk =
        !q ||
        `${p.pacsCode} ${p.pacsName} ${p.district} ${p.bankName} ${p.accountMasked}`.toLowerCase().includes(q);
      return resOk && distOk && verOk && textOk;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      const va = String(a[sortKey as keyof DemoPacsBankStatus] ?? '').toLowerCase();
      const vb = String(b[sortKey as keyof DemoPacsBankStatus] ?? '').toLowerCase();
      const cmp = va.localeCompare(vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [scopedPacsBank, resultFilter, districtFilter, verFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // ?record=<id> 404 & cross-scope 403 checks placed strictly after all hooks to preserve Rules of Hooks
  if (recordParam && !matchedRecord) {
    return (
      <NotFoundPage
        recordRef={recordParam}
        moduleLabel="PACS & Bank Status"
        moduleListPath="/pacs-bank-status"
      />
    );
  }
  if (recordParam && matchedRecord && !isRecordAuthorized) {
    return <ForbiddenPage />;
  }

  const handleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const clearFilters = () => {
    setResultFilter('ALL');
    setDistrictFilter('ALL');
    setVerFilter('ALL');
    setSearch('');
    setPage(1);
  };

  const openInspectDrawer = (item: DemoPacsBankStatus) => {
    setSelected(item);
    setVStatus(item.verificationStatus === 'PENDING' ? 'VERIFIED' : item.verificationStatus);
    setRemarks(item.remarks);
    setRemarksError('');
  };

  // Strict FR-044–FR-049 invariant: only updates verificationStatus, remarks & verificationHistory; NEVER mutates pacsStatus or bankStatus
  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!remarks.trim() || remarks.trim().length < 5) {
      setRemarksError('Mandatory verification remarks required (minimum 5 characters).');
      return;
    }

    const actorName = session?.fullName || 'Authorized Officer (Demo)';
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const trimmedRemarks = remarks.trim();

    let updatedRecord: DemoPacsBankStatus | null = null;
    setPacsBank((prev) =>
      prev.map((p) => {
        if (p.id !== selected.id) return p;
        const nextHistory = [
          {
            at: timestamp,
            actor: actorName,
            status: vStatus,
            remarks: trimmedRemarks,
          },
          ...(p.verificationHistory || []),
        ];
        updatedRecord = {
          ...p,
          // Strictly preserve pacsStatus and bankStatus unchanged
          verificationStatus: vStatus,
          remarks: trimmedRemarks,
          verifiedAt: '2026-12-28 (demo)',
          verificationHistory: nextHistory,
        };
        return updatedRecord;
      }),
    );

    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'PACS & Bank Status',
        action: 'VERIFICATION_RECORDED',
        recordRef: selected.pacsCode,
        outcome: 'SUCCESS',
        previousValue: selected.verificationStatus,
        updatedValue: `${vStatus} (pacsStatus=${selected.pacsStatus}, bankStatus=${selected.bankStatus} unchanged)`,
      });
    }

    notify(`Simulated: Verification remark saved for ${selected.pacsCode}. Master PACS & bank statuses were NOT changed.`);
    if (updatedRecord) {
      setSelected(updatedRecord);
    }
    setRemarksError('');
  };

  const handleRunComparison = () => {
    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'PACS & Bank Status',
        action: 'PACS_BANK_COMPARISON_EXECUTED',
        recordRef: `SCOPE:${scopedPacsBank.length}_UNITS`,
        outcome: 'SUCCESS',
        previousValue: 'snapshot_read',
        updatedValue: 'comparison_refreshed (zero auto-mutation of pacsStatus/bankStatus)',
      });
    }
    notify('Simulated: Side-by-side comparison executed (pacsStatus & bankStatus strictly unchanged per FR-044–049).');
  };

  const handleManualImport = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!importRef.trim() || importRef.trim().length < 3) {
      errs.ref = 'Enter a batch filename or reference code.';
    }
    if (!importNote.trim() || importNote.trim().length < 5) {
      errs.note = 'Provide a justification note for manual fallback import.';
    }
    if (Object.keys(errs).length > 0) {
      setImportErrors(errs);
      return;
    }

    if (session) {
      recordAuditDemo({
        actor: session.fullName,
        role: session.roleKey,
        module: 'PACS & Bank Status',
        action: 'MANUAL_BANK_IMPORT_FALLBACK',
        recordRef: importRef.trim(),
        outcome: 'SUCCESS',
        previousValue: 'API_UNAVAILABLE',
        updatedValue: `${importSource} (pending UQ-08 approval; zero auto-mutation)`,
      });
    }

    notify(`Simulated: Manual fallback batch "${importRef.trim()}" queued for comparison only (no master status auto-changed).`);
    setImportOpen(false);
    setImportRef('');
    setImportNote('');
    setImportErrors({});
  };

  return (
    <>
      <PageHeader
        title="PACS & Bank Account Reconciliation Workbench"
        subtitle="FR-042–FR-049 · Side-by-side comparison & manual verification (zero auto-mutation)"
        actions={
          <>
            <DemoDataBanner />
            {hasPerm('pacs_bank_status:compare') && (
              <button type="button" className="btn btn-primary btn-sm" onClick={handleRunComparison}>
                <GitCompareArrows size={13} /> Run Comparison
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => setImportOpen(true)}>
              <Upload size={13} /> Manual Import Fallback [UQ-08]
            </button>
          </>
        }
      />

      <Notice variant="warning">
        <strong>Non-Mutation Guarantee [FR-044–049 · EX-05/EX-06]:</strong> Comparison results <strong>never automatically change</strong> <code>pacsStatus</code> or <code>bankStatus</code>. Discrepancies are flagged for authorized manual verification and audit trail recording only.
      </Notice>

      <div className="kpi-grid cols-5">
        <KpiCard
          label="Total Compared"
          value={scopedPacsBank.length}
          meta="Click to show all"
          icon={<Layers size={18} />}
          accent={chart.teal}
          active={resultFilter === 'ALL'}
          onClick={() => { setResultFilter('ALL'); setPage(1); }}
        />
        <KpiCard
          label="Matched"
          value={matched}
          meta="PACS = Bank status"
          icon={<CheckCircle2 size={18} />}
          accent={chart.emerald}
          progress={(matched / Math.max(1, scopedPacsBank.length)) * 100}
          active={resultFilter === 'MATCHED'}
          onClick={() => { setResultFilter(resultFilter === 'MATCHED' ? 'ALL' : 'MATCHED'); setPage(1); }}
        />
        <KpiCard
          label="Mismatch"
          value={mismatched}
          meta="Status discrepancy"
          icon={<AlertTriangle size={18} />}
          accent={chart.danger}
          active={resultFilter === 'MISMATCH'}
          onClick={() => { setResultFilter(resultFilter === 'MISMATCH' ? 'ALL' : 'MISMATCH'); setPage(1); }}
        />
        <KpiCard
          label="Missing Bank Record"
          value={missing}
          meta="No linked bank record"
          icon={<HelpCircle size={18} />}
          accent={chart.neutral}
          active={resultFilter === 'MISSING_BANK_RECORD'}
          onClick={() => { setResultFilter(resultFilter === 'MISSING_BANK_RECORD' ? 'ALL' : 'MISSING_BANK_RECORD'); setPage(1); }}
        />
        <KpiCard
          label="Needs Action"
          value={needsActionCount}
          meta="Pending / Needs Action"
          icon={<Clock size={18} />}
          accent={chart.warning}
          active={resultFilter === 'NEEDS_ACTION_GROUP'}
          onClick={() => { setResultFilter(resultFilter === 'NEEDS_ACTION_GROUP' ? 'ALL' : 'NEEDS_ACTION_GROUP'); setPage(1); }}
        />
      </div>

      {/* Side-by-Side PACS vs Bank Status Comparison Cards */}
      <div className="card">
        <div className="card-header" style={{ marginBottom: 12 }}>
          <div>
            <h3 className="card-title">Side-by-Side PACS vs. Bank Status Snapshots</h3>
            <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
              Click any unit card to open its verification history &amp; audit drawer (read-only comparison)
            </div>
          </div>
          <Badge variant="info">{visible.length} shown</Badge>
        </div>
        {visible.length === 0 ? (
          <EmptyState
            title="No Units Match Active Filter"
            description="Clear filters to inspect side-by-side PACS vs Bank status snapshots."
          />
        ) : (
          <div className="grid-2">
            {visible.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openInspectDrawer(item)}
                style={{
                  textAlign: 'left',
                  padding: 14,
                  borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${selected?.id === item.id ? 'var(--primary)' : 'var(--border)'}`,
                  background: 'var(--surface-alt)',
                  color: 'var(--text)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong>{item.pacsName}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>
                      <code>{item.pacsCode}</code> · {item.district} · <code>{item.accountMasked}</code>
                    </div>
                  </div>
                  <Badge variant={statusVariant(item.result)}>{item.result}</Badge>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr auto 1fr',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-soft)', fontWeight: 700 }}>PACS Status</div>
                    <div style={{ marginTop: 3 }}><Badge variant={statusVariant(item.pacsStatus)}>{item.pacsStatus}</Badge></div>
                  </div>
                  <ArrowLeftRight size={15} style={{ color: 'var(--text-soft)' }} aria-hidden="true" />
                  <div>
                    <div style={{ fontSize: 10.5, textTransform: 'uppercase', color: 'var(--text-soft)', fontWeight: 700 }}>Bank Status</div>
                    <div style={{ marginTop: 3 }}><Badge variant={statusVariant(item.bankStatus)}>{item.bankStatus}</Badge></div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                  <span>Verification: <Badge variant={statusVariant(item.verificationStatus)}>{item.verificationStatus}</Badge></span>
                  <span>{item.verificationHistory?.length ?? 0} audit note(s)</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid-2">
        <ChartCard title="Match vs. Mismatch Breakdown" subtitle="Click slice to filter table" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={48}
                outerRadius={80}
                paddingAngle={3}
                style={{ cursor: 'pointer' }}
                onClick={(d) => {
                  if (d?.name) {
                    setResultFilter(resultFilter === d.name ? 'ALL' : d.name);
                    setPage(1);
                  }
                }}
              >
                {pieData.map((e) => (
                  <Cell key={e.name} fill={resColorMap[e.name] || chart.primary} />
                ))}
              </Pie>
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="District Reconciliation Status" subtitle="Click bar to drill into district" height={230}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byDistrict}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="district" tick={{ fill: chart.axisText, fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: chart.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={chart.tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: chart.axisText }} />
              <Bar
                dataKey="matched"
                stackId="a"
                name="Matched"
                fill={chart.emerald}
                style={{ cursor: 'pointer' }}
                onClick={(d: { district?: string; payload?: { district?: string } }) => {
                  const dist = d?.district || d?.payload?.district;
                  if (dist) {
                    setDistrictFilter(districtFilter === dist ? 'ALL' : dist);
                    setPage(1);
                  }
                }}
              />
              <Bar
                dataKey="mismatch"
                stackId="a"
                name="Mismatch"
                fill={chart.danger}
                style={{ cursor: 'pointer' }}
                onClick={(d: { district?: string; payload?: { district?: string } }) => {
                  const dist = d?.district || d?.payload?.district;
                  if (dist) {
                    setDistrictFilter(districtFilter === dist ? 'ALL' : dist);
                    setPage(1);
                  }
                }}
              />
              <Bar
                dataKey="missing"
                stackId="a"
                name="Missing"
                fill={chart.neutral}
                radius={[4, 4, 0, 0]}
                style={{ cursor: 'pointer' }}
                onClick={(d: { district?: string; payload?: { district?: string } }) => {
                  const dist = d?.district || d?.payload?.district;
                  if (dist) {
                    setDistrictFilter(districtFilter === dist ? 'ALL' : dist);
                    setPage(1);
                  }
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 14 }}>
          <input
            className="input"
            placeholder="Search PACS code, name, bank, account..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            style={{ flex: 1, minWidth: 200, maxWidth: 290 }}
            aria-label="Search PACS and bank comparisons"
          />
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
            value={verFilter}
            onChange={(e) => { setVerFilter(e.target.value); setPage(1); }}
            aria-label="Filter by verification status"
          >
            <option value="ALL">All Verification States</option>
            <option value="PENDING">PENDING</option>
            <option value="NEEDS_ACTION">NEEDS_ACTION</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
          {(resultFilter !== 'ALL' || districtFilter !== 'ALL' || verFilter !== 'ALL' || search.trim() !== '') && (
            <button type="button" className="btn btn-sm" onClick={clearFilters}>
              <X size={13} /> Clear Filters
            </button>
          )}
        </div>

        {paged.length === 0 ? (
          <EmptyState
            title="No Matching Reconciliation Records"
            description="Adjust comparison result, district, or verification filters to inspect records."
            action={<button type="button" className="btn btn-sm" onClick={clearFilters}>Reset Filters</button>}
          />
        ) : (
          <>
            <div className="desktop-table-wrap table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <SortableTh label="PACS" sortKey="pacsCode" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="District" sortKey="district" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <th>Account (Masked)</th>
                    <SortableTh label="PACS Status" sortKey="pacsStatus" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Bank Status" sortKey="bankStatus" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Result" sortKey="result" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Verification" sortKey="verificationStatus" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.pacsName}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{p.pacsCode}</div>
                      </td>
                      <td>{p.district}</td>
                      <td><code>{p.accountMasked}</code></td>
                      <td><Badge variant={statusVariant(p.pacsStatus)}>{p.pacsStatus}</Badge></td>
                      <td><Badge variant={statusVariant(p.bankStatus)}>{p.bankStatus}</Badge></td>
                      <td><Badge variant={statusVariant(p.result)}>{p.result}</Badge></td>
                      <td>
                        <Badge variant={statusVariant(p.verificationStatus)}>{p.verificationStatus}</Badge>
                        {p.verifiedAt && (
                          <div style={{ fontSize: 11, color: 'var(--text-soft)', marginTop: 2 }}>{p.verifiedAt}</div>
                        )}
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => openInspectDrawer(p)}>
                          Inspect / Verify
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {paged.map((p) => (
                <div className="mobile-data-card" key={p.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong>{p.pacsName}</strong>
                    <Badge variant={statusVariant(p.result)}>{p.result}</Badge>
                  </div>
                  <div style={{ fontSize: 12 }}>
                    PACS: <strong>{p.pacsStatus}</strong> · Bank: <strong>{p.bankStatus}</strong>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Acct: <code>{p.accountMasked}</code> · Ver: <strong>{p.verificationStatus}</strong>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => openInspectDrawer(p)}>
                    Inspect / Verify
                  </button>
                </div>
              ))}
            </div>

            <PaginationBar page={safePage} pageSize={PAGE_SIZE} total={visible.length} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Verification History & Side-by-Side DetailDrawer */}
      <DetailDrawer
        open={Boolean(selected)}
        onClose={() => { setSelected(null); setRemarksError(''); }}
        wide
        title={selected ? `${selected.pacsName} (${selected.pacsCode})` : ''}
        subtitle={selected ? `${selected.district} · ${selected.society} · ${selected.bankName}` : undefined}
        badge={selected ? <Badge variant={statusVariant(selected.result)}>{selected.result}</Badge> : undefined}
        footer={
          selected && hasPerm('pacs_bank_status:verify') ? (
            <>
              <button type="submit" form="pacs-bank-verify-form" className="btn btn-primary btn-sm">
                Save Verification (Demo)
              </button>
              <button type="button" className="btn btn-sm" onClick={() => { setSelected(null); setRemarksError(''); }}>
                Close
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>
              Close
            </button>
          )
        }
      >
        {selected && (
          <>
            <div className="error-diff-grid">
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  PACS Master Snapshot
                </div>
                <strong style={{ fontSize: 15, display: 'block', marginTop: 4 }}>{selected.pacsName}</strong>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  {selected.pacsCode} · {selected.district}
                </div>
                <div style={{ marginTop: 8 }}>
                  <Badge variant={statusVariant(selected.pacsStatus)}>{selected.pacsStatus}</Badge>
                </div>
              </div>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                  Bank Account Snapshot
                </div>
                <strong style={{ fontSize: 15, display: 'block', marginTop: 4 }}>{selected.bankName}</strong>
                <div style={{ marginTop: 4 }}><code>{selected.accountMasked}</code></div>
                <div style={{ marginTop: 8 }}>
                  <Badge variant={statusVariant(selected.bankStatus)}>{selected.bankStatus}</Badge>
                </div>
              </div>
            </div>

            <Notice variant="info">
              Comparison result: <strong>{selected.result}</strong> — Recording verification remarks below does <strong>not</strong> mutate <code>pacsStatus</code> ({selected.pacsStatus}) or <code>bankStatus</code> ({selected.bankStatus}).
            </Notice>

            {hasPerm('pacs_bank_status:verify') && (
              <form id="pacs-bank-verify-form" onSubmit={handleVerify} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="form-field">
                  <label className="form-label" htmlFor="pb-ver-status">Verification Decision</label>
                  <select
                    id="pb-ver-status"
                    className="select"
                    value={vStatus}
                    onChange={(e) => setVStatus(e.target.value as DemoPacsBankStatus['verificationStatus'])}
                  >
                    <option value="VERIFIED">VERIFIED</option>
                    <option value="NEEDS_ACTION">NEEDS_ACTION</option>
                    <option value="REJECTED">REJECTED</option>
                  </select>
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="pb-ver-remarks">Mandatory Verification Remarks *</label>
                  <textarea
                    id="pb-ver-remarks"
                    className={`textarea ${remarksError ? 'input-invalid' : ''}`}
                    value={remarks}
                    onChange={(e) => {
                      setRemarks(e.target.value);
                      if (remarksError) setRemarksError('');
                    }}
                    placeholder="Document manual reconciliation findings..."
                  />
                  <FieldError error={remarksError} />
                </div>
              </form>
            )}

            <div>
              <h4 style={{ margin: '6px 0 10px', fontSize: 13.5 }}>Verification History &amp; Audit Trail</h4>
              {(selected.verificationHistory || []).length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-soft)' }}>No prior verification actions recorded.</div>
              ) : (
                <div className="timeline">
                  {(selected.verificationHistory || []).map((vh, i) => (
                    <div className="timeline-item" key={`${vh.at}-${i}`}>
                      <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                        {vh.at} · <strong>{vh.actor}</strong> · <Badge variant={statusVariant(vh.status)}>{vh.status}</Badge>
                      </div>
                      <div style={{ fontSize: 13, marginTop: 3 }}>{vh.remarks}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </DetailDrawer>

      <Modal
        open={importOpen}
        onClose={() => { setImportOpen(false); setImportErrors({}); }}
        title="Manual Bank Data Import Fallback (UI-BNK-04)"
        footer={
          <>
            <button type="button" className="btn" onClick={() => { setImportOpen(false); setImportErrors({}); }}>
              Cancel
            </button>
            <button type="submit" form="manual-bank-import-form" className="btn btn-primary">
              Queue Fallback Import (Demo)
            </button>
          </>
        }
      >
        <Notice variant="warning">
          <PendingTag label="PENDING APPROVAL — UQ-08" /> Per SRS §8, if a Bank Data API is unavailable, an authorized manual/file-based import process may be used for comparison only without auto-modifying master PACS records.
        </Notice>
        <form id="manual-bank-import-form" className="form-grid" onSubmit={handleManualImport} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="imp-source">Fallback Source Type</label>
            <select
              id="imp-source"
              className="select"
              value={importSource}
              onChange={(e) => setImportSource(e.target.value)}
            >
              <option value="CSV_FALLBACK">Signed Bank Status CSV</option>
              <option value="EXCEL_FALLBACK">Bank Reconciliation XLSX</option>
            </select>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="imp-ref">Batch File / Reference *</label>
            <input
              id="imp-ref"
              className={`input ${importErrors.ref ? 'input-invalid' : ''}`}
              value={importRef}
              onChange={(e) => {
                setImportRef(e.target.value);
                if (importErrors.ref) setImportErrors((p) => ({ ...p, ref: '' }));
              }}
              placeholder="e.g. bank_snapshot_dec28.csv"
            />
            <FieldError error={importErrors.ref} />
          </div>
          <div className="form-field full">
            <label className="form-label" htmlFor="imp-note">Officer Justification Note *</label>
            <textarea
              id="imp-note"
              className={`textarea ${importErrors.note ? 'input-invalid' : ''}`}
              value={importNote}
              onChange={(e) => {
                setImportNote(e.target.value);
                if (importErrors.note) setImportErrors((p) => ({ ...p, note: '' }));
              }}
              placeholder="State reason for manual bank snapshot import..."
            />
            <FieldError error={importErrors.note} />
          </div>
        </form>
      </Modal>
    </>
  );
};

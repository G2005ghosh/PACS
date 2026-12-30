import React, { useMemo, useState } from 'react';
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
  CheckSquare,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCcw,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DemoSolution } from '../../types';
import {
  Badge,
  ChartCard,
  DemoDataBanner,
  DetailDrawer,
  EmptyState,
  FieldError,
  KpiCard,
  Notice,
  PageHeader,
  PaginationBar,
  SkeletonBlock,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import { extractFieldErrors } from '../../utils/errorHandler';
import { canVerifySolution, filterRecordsByScope } from '../../utils/rbac';

type SolutionSortKey = 'complaintRef' | 'complaintTitle' | 'version' | 'officer' | 'date' | 'verificationStatus';

export const SolutionsPage: React.FC = () => {
  const {
    solutions,
    setSolutions,
    complaints,
    hasPerm,
    notify,
    session,
    recordAuditDemo,
    effectiveScope,
    roleKey,
    role,
  } = useApp();
  const ct = useChartTheme();

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const complaintByRef = useMemo(() => {
    const map = new Map<string, (typeof complaints)[number]>();
    complaints.forEach((c) => map.set(c.ref, c));
    return map;
  }, [complaints]);

  const scopedSolutions = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, solutions, (s) => {
        const linked = complaintByRef.get(s.complaintRef);
        return {
          module: 'solutions',
          district: linked?.district,
          society: linked?.society,
          pacs: linked?.pacs,
        };
      }),
    [complaintByRef, scopeSubject, solutions],
  );

  const scopedComplaints = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, complaints, (c) => ({
        module: 'complaints',
        district: c.district,
        society: c.society,
        pacs: c.pacs,
      })),
    [complaints, scopeSubject],
  );

  const [viewState, setViewState] = useState<'normal' | 'loading' | 'empty' | 'error'>('normal');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [officerFilter, setOfficerFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<SolutionSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [selected, setSelected] = useState<DemoSolution | null>(null);
  const [remarks, setRemarks] = useState('');
  const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({});

  const solColors: Record<string, string> = useMemo(
    () => ({
      PENDING: ct.warning,
      VERIFIED: ct.emerald,
      REJECTED: ct.danger,
    }),
    [ct],
  );

  const pendingCount = scopedSolutions.filter((s) => s.verificationStatus === 'PENDING').length;
  const verifiedCount = scopedSolutions.filter((s) => s.verificationStatus === 'VERIFIED').length;
  const rejectedCount = scopedSolutions.filter((s) => s.verificationStatus === 'REJECTED').length;
  const unresolvedComplaints = scopedComplaints.filter((c) => c.status !== 'CLOSED').length;

  const pieData = useMemo(
    () =>
      [
        { name: 'PENDING', value: pendingCount },
        { name: 'VERIFIED', value: verifiedCount },
        { name: 'REJECTED', value: rejectedCount },
      ].filter((d) => d.value > 0),
    [pendingCount, verifiedCount, rejectedCount],
  );

  const officers = useMemo(() => Array.from(new Set(scopedSolutions.map((s) => s.officer))), [scopedSolutions]);

  const byOfficer = useMemo(() => {
    const map: Record<string, number> = {};
    scopedSolutions.forEach((s) => {
      map[s.officer] = (map[s.officer] || 0) + 1;
    });
    return Object.entries(map).map(([fullOfficer, count]) => ({
      fullOfficer,
      officer: fullOfficer.replace(' (Demo)', ''),
      count,
    }));
  }, [scopedSolutions]);

  const visibleSorted = useMemo(() => {
    const base = scopedSolutions.filter((s) => {
      const q = search.trim().toLowerCase();
      const matchText =
        !q ||
        `${s.complaintRef} ${s.complaintTitle} ${s.officer} ${s.description}`.toLowerCase().includes(q);
      const matchStatus = statusFilter === 'ALL' || s.verificationStatus === statusFilter;
      const matchOfficer = officerFilter === 'ALL' || s.officer === officerFilter;
      return matchText && matchStatus && matchOfficer;
    });

    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'version') {
        cmp = a.version - b.version;
      } else {
        cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedSolutions, search, statusFilter, officerFilter, sortKey, sortDir]);

  const paged = visibleSorted.slice((page - 1) * pageSize, page * pageSize);

  const linkedComplaint = useMemo(() => {
    if (!selected) return null;
    return scopedComplaints.find((c) => c.ref === selected.complaintRef) ?? null;
  }, [selected, scopedComplaints]);

  const activeActorName = effectiveScope.userFullName ?? session?.fullName;

  const isSameOfficerViolation = Boolean(
    selected && !canVerifySolution(activeActorName, selected.officer),
  );

  const handleSort = (key: string) => {
    const typed = key as SolutionSortKey;
    if (sortKey === typed) {
      setSortDir((p) => (p === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(typed);
      setSortDir('asc');
    }
    setPage(1);
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setOfficerFilter('ALL');
    setPage(1);
  };

  const openReviewDrawer = (s: DemoSolution) => {
    setSelected(s);
    setRemarks('');
    setReviewErrors({});
  };

  const handleDecision = (status: 'VERIFIED' | 'REJECTED') => {
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (isSameOfficerViolation) {
      errs.remarks = 'Separation-of-Duties block: You cannot verify or reject your own submitted solution.';
    } else if (remarks.trim().length < 5) {
      errs.remarks = `Mandatory ${status === 'VERIFIED' ? 'verification' : 'rejection'} remarks must be at least 5 characters.`;
    }

    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setReviewErrors(normalized);
      return;
    }

    const cleanRemarks = remarks.trim();
    const verifier = activeActorName || 'Current Demo Verifier';
    setSolutions((prev) =>
      prev.map((s) =>
        s.id === selected.id
          ? { ...s, verificationStatus: status, verifiedBy: verifier, remarks: cleanRemarks }
          : s,
      ),
    );
    recordAuditDemo({
      actor: verifier,
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Solutions',
      action: status === 'VERIFIED' ? 'SOLUTION_VERIFIED' : 'SOLUTION_REJECTED',
      recordRef: selected.complaintRef,
      outcome: 'SUCCESS',
      previousValue: selected.verificationStatus,
      updatedValue: `${status} (${cleanRemarks})`,
    });
    notify(`Simulated: Solution ${status.toLowerCase()} (separation of duties enforced server-side in prod).`);
    setSelected(null);
    setRemarks('');
    setReviewErrors({});
  };

  return (
    <>
      <PageHeader
        title="Solution Verification & Separation-of-Duties Queue"
        subtitle="FR-017–FR-021 · Versioned resolutions & independent Verifier != Submitter sign-off"
        actions={
          <div className="quick-actions">
            <DemoDataBanner />
            <div style={{ display: 'inline-flex', gap: 4, border: '1px solid var(--border)', borderRadius: 6, padding: 2, background: 'var(--surface-alt)' }} role="group" aria-label="View state">
              {(['normal', 'loading', 'empty', 'error'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`btn btn-sm ${viewState === st ? 'btn-primary' : ''}`}
                  style={{ minHeight: 26, padding: '2px 8px', fontSize: 11.5 }}
                  onClick={() => setViewState(st)}
                >
                  {st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
          </div>
        }
      />

      <Notice variant="info">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <ShieldCheck size={16} style={{ flexShrink: 0 }} />
          <span>
            <strong>Separation of Duties (Verifier != Submitter):</strong> The officer who submits a solution cannot verify or reject their own submission. Unresolved complaints remain visible in pending reports (FR-021).
          </span>
        </div>
      </Notice>

      {viewState === 'loading' && (
        <>
          <div className="kpi-grid cols-5">
            {[1, 2, 3, 4, 5].map((i) => <div key={i} className="card"><SkeletonBlock rows={2} /></div>)}
          </div>
          <div className="card"><SkeletonBlock rows={6} /></div>
        </>
      )}

      {viewState === 'empty' && (
        <div className="card">
          <EmptyState
            title="No submitted solutions in this jurisdiction"
            description="Solutions submitted from Complaint Triage will appear here for independent review."
            action={<button type="button" className="btn btn-primary" onClick={() => setViewState('normal')}>Restore Demo Queue</button>}
          />
        </div>
      )}

      {viewState === 'error' && (
        <Notice variant="danger">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Solution verification service unavailable (DEMO ERROR STATE).</strong> Request ID: <code>req-sol-demo-500</code>.
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setViewState('normal')}>Retry</button>
          </div>
        </Notice>
      )}

      {viewState === 'normal' && (
        <>
          {/* Click-to-Filter KPIs */}
          <div className="kpi-grid cols-5">
            <KpiCard
              label="Submitted Solutions"
              value={scopedSolutions.length}
              meta="In active scope"
              icon={<CheckSquare size={18} />}
              accent={ct.teal}
              active={statusFilter === 'ALL'}
              onClick={() => { setStatusFilter('ALL'); setPage(1); }}
            />
            <KpiCard
              label="Pending Verification"
              value={pendingCount}
              meta="Awaiting reviewer"
              icon={<Clock size={18} />}
              accent={ct.warning}
              active={statusFilter === 'PENDING'}
              onClick={() => { setStatusFilter('PENDING'); setPage(1); }}
            />
            <KpiCard
              label="Verified"
              value={verifiedCount}
              meta="Approved"
              icon={<CheckCircle2 size={18} />}
              accent={ct.emerald}
              active={statusFilter === 'VERIFIED'}
              onClick={() => { setStatusFilter('VERIFIED'); setPage(1); }}
            />
            <KpiCard
              label="Rejected"
              value={rejectedCount}
              meta="Sent for rework"
              icon={<XCircle size={18} />}
              accent={ct.danger}
              active={statusFilter === 'REJECTED'}
              onClick={() => { setStatusFilter('REJECTED'); setPage(1); }}
            />
            <KpiCard
              label="Unresolved Complaints"
              value={unresolvedComplaints}
              meta="FR-021 invariant"
              icon={<AlertTriangle size={18} />}
              accent={ct.primary}
            />
          </div>

          {/* Analytics Row */}
          <div className="grid-2">
            <ChartCard title="Verification Status Breakdown" subtitle="Click slice to filter queue">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={82}
                    paddingAngle={3}
                    onClick={(d) => {
                      setStatusFilter((prev) => (prev === d.name ? 'ALL' : d.name));
                      setPage(1);
                    }}
                    style={{ cursor: 'pointer' }}
                    isAnimationActive
                  >
                    {pieData.map((e) => (
                      <Cell key={e.name} fill={solColors[e.name] || ct.primary} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Submissions by Responsible Officer" subtitle="Click bar to filter by officer">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byOfficer}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="officer" tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Bar
                    dataKey="count"
                    name="Solutions"
                    fill={ct.primary}
                    radius={[5, 5, 0, 0]}
                    style={{ cursor: 'pointer' }}
                    onClick={(entry) => {
                      const full = (entry as { fullOfficer?: string }).fullOfficer;
                      if (full) {
                        setOfficerFilter((prev) => (prev === full ? 'ALL' : full));
                        setPage(1);
                      }
                    }}
                    isAnimationActive
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Verification Queue Card */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Verification Queue ({visibleSorted.length})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Side-by-side complaint context &amp; Separation-of-Duties locks shown in review drawer
                </div>
              </div>
            </div>

            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input
                className="input"
                placeholder="Search complaint ref, title, officer..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                style={{ minWidth: 210, flex: 1, maxWidth: 320 }}
              />
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                aria-label="Filter solutions by verification status"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending Verification</option>
                <option value="VERIFIED">Verified</option>
                <option value="REJECTED">Rejected</option>
              </select>
              <select
                className="select"
                value={officerFilter}
                onChange={(e) => { setOfficerFilter(e.target.value); setPage(1); }}
                aria-label="Filter solutions by officer"
              >
                <option value="ALL">All Officers</option>
                {officers.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              {(search || statusFilter !== 'ALL' || officerFilter !== 'ALL') && (
                <button type="button" className="btn btn-sm" onClick={resetFilters}>
                  <RotateCcw size={13} /> Clear
                </button>
              )}
            </div>

            {paged.length === 0 ? (
              <EmptyState
                title="No solutions match your filters"
                description="Adjust search, verification status, or officer filter."
                action={<button type="button" className="btn btn-sm" onClick={resetFilters}>Clear Filters</button>}
              />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Complaint Ref" sortKey="complaintRef" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Title" sortKey="complaintTitle" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Ver." sortKey="version" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Responsible Officer" sortKey="officer" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Date" sortKey="date" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Status" sortKey="verificationStatus" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <th>SoD &amp; Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.map((s) => {
                        const ownSubmission = !canVerifySolution(activeActorName, s.officer);
                        const canVerifyNow = s.verificationStatus === 'PENDING' && hasPerm('solutions:verify') && !ownSubmission;
                        return (
                          <tr key={s.id}>
                            <td><strong>{s.complaintRef}</strong></td>
                            <td>{s.complaintTitle}</td>
                            <td><code>v{s.version}</code></td>
                            <td>{s.officer}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{s.date}</td>
                            <td><Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge></td>
                            <td>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                <button type="button" className="btn btn-sm" onClick={() => openReviewDrawer(s)}>
                                  {canVerifyNow ? 'Review' : 'Inspect'}
                                </button>
                                {ownSubmission && (
                                  <Badge variant="warning">
                                    <Lock size={11} /> Verifier != Submitter
                                  </Badge>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-cards">
                  {paged.map((s) => {
                    const ownSubmission = !canVerifySolution(activeActorName, s.officer);
                    return (
                      <div className="mobile-data-card" key={s.id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                          <strong>{s.complaintRef} · v{s.version}</strong>
                          <Badge variant={statusVariant(s.verificationStatus)}>{s.verificationStatus}</Badge>
                        </div>
                        <div>{s.complaintTitle}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {s.officer} · {s.date}
                        </div>
                        {ownSubmission && (
                          <Badge variant="warning"><Lock size={11} /> SoD Lock (Own Submission)</Badge>
                        )}
                        <button type="button" className="btn btn-sm" onClick={() => openReviewDrawer(s)}>
                          {s.verificationStatus === 'PENDING' && !ownSubmission ? 'Review Solution' : 'Inspect Details'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <PaginationBar page={page} pageSize={pageSize} total={visibleSorted.length} onPageChange={setPage} />
              </>
            )}
          </div>
        </>
      )}

      {/* Side-by-Side Solution Review & History Slide-Over Drawer */}
      <DetailDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        wide
        title={selected ? `${selected.complaintRef} — Solution Verification` : ''}
        subtitle={selected ? `Version v${selected.version} · Submitted by ${selected.officer} on ${selected.date}` : undefined}
        badge={
          selected ? (
            <Badge variant={statusVariant(selected.verificationStatus)}>{selected.verificationStatus}</Badge>
          ) : undefined
        }
        footer={
          selected && selected.verificationStatus === 'PENDING' && hasPerm('solutions:verify') && !isSameOfficerViolation ? (
            <>
              <DemoDataBanner label="VERIFIER != SUBMITTER ENFORCED" />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>Cancel</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => handleDecision('REJECTED')}>
                  Reject (Rework)
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => handleDecision('VERIFIED')}>
                  Verify Solution
                </button>
              </div>
            </>
          ) : (
            <>
              <DemoDataBanner label="READ-ONLY / SOD CHECKED" />
              <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>Close</button>
            </>
          )
        }
      >
        {selected && (
          <>
            {isSameOfficerViolation && (
              <Notice variant="danger">
                <strong>Separation of Duties Guard (Locked):</strong> Your active user matches the submitting officer ({selected.officer}).{' '}
                <code>canVerifySolution</code> requires an independent verifier before Verify / Reject actions unlock.
              </Notice>
            )}

            {/* Side-by-side Linked Complaint Context + Submitted Solution Evidence */}
            <div className="error-diff-grid" style={{ marginTop: 0 }}>
              <div className="error-diff-box">
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: 4 }}>
                  Linked Complaint Context
                </div>
                <strong>{selected.complaintTitle}</strong>
                {linkedComplaint ? (
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)' }}>
                    <div>{linkedComplaint.district} · {linkedComplaint.society} · {linkedComplaint.pacs}</div>
                    <div>Priority: <Badge variant={statusVariant(linkedComplaint.priority)}>{linkedComplaint.priority}</Badge> · Status: <Badge variant={statusVariant(linkedComplaint.status)}>{linkedComplaint.status}</Badge></div>
                    <div>{linkedComplaint.description}</div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 4 }}>Linked complaint details unavailable.</div>
                )}
              </div>

              <div className="error-diff-box" style={{ borderColor: 'var(--primary)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--primary)', marginBottom: 4 }}>
                  Solution Evidence (v{selected.version})
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text)', lineHeight: 1.45 }}>
                  {selected.description}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-soft)', marginTop: 8 }}>
                  Submitter: <strong>{selected.officer}</strong> · {selected.date}
                </div>
              </div>
            </div>

            {selected.verifiedBy && (
              <Notice variant={selected.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}>
                Reviewed by <strong>{selected.verifiedBy}</strong>
                {selected.remarks ? ` — "${selected.remarks}"` : ''}
              </Notice>
            )}

            {selected.verificationStatus === 'PENDING' && hasPerm('solutions:verify') && !isSameOfficerViolation && (
              <div className="form-field">
                <label className="form-label" htmlFor="sol-remarks">Verification / Rejection Remarks (Required) *</label>
                <textarea
                  id="sol-remarks"
                  className={`textarea ${reviewErrors.remarks ? 'input-invalid' : ''}`}
                  value={remarks}
                  onChange={(e) => {
                    setRemarks(e.target.value);
                    if (reviewErrors.remarks) setReviewErrors({});
                  }}
                  placeholder="Enter mandatory verification or rejection reason (min 5 chars)..."
                  aria-invalid={Boolean(reviewErrors.remarks)}
                />
                <FieldError error={reviewErrors.remarks} />
              </div>
            )}

            {linkedComplaint && (
              <div>
                <h4 style={{ margin: '6px 0 10px' }}>Linked Complaint History ({linkedComplaint.ref})</h4>
                <div className="timeline">
                  {linkedComplaint.history.map((h, i) => (
                    <div className="timeline-item" key={i}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{h.action} · {h.actor}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{h.at} — {h.remarks}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </DetailDrawer>
    </>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
  LineChart,
  Line,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Plus,
  ArrowUpCircle,
  MessageSquareWarning,
  Clock,
  CheckCircle2,
  AlertOctagon,
  Flame,
  RotateCcw,
  GitMerge,
  RefreshCw,
  Edit3,
  UserPlus,
  Send,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { CHART_COMPLAINT_TREND, DEMO_DISTRICTS, DEMO_PACS } from '../../data/demoData';
import { AppError, DemoComplaint } from '../../types';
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
  SkeletonBlock,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { createConflictError, extractFieldErrors } from '../../utils/errorHandler';
import { filterRecordsByScope, isScopeEmpty } from '../../utils/rbac';

type ComplaintSortKey = 'ref' | 'title' | 'priority' | 'assignedTo' | 'dueDate' | 'status';

const PRIORITY_RANK: Record<DemoComplaint['priority'], number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export const ComplaintsPage: React.FC = () => {
  const {
    complaints,
    setComplaints,
    setSolutions,
    users,
    hasPerm,
    notify,
    session,
    recordAuditDemo,
    setActiveError,
    effectiveScope,
    roleKey,
    role,
    canAccessRecord,
  } = useApp();
  const ct = useChartTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get('record')?.trim() || '';
  const loggedBlockedRef = useRef<string>('');

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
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

  const scopedMasterPacs = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, DEMO_PACS, (p) => ({
        module: 'complaints',
        district: p.district,
        society: p.society,
        pacs: p.name,
        pacsCode: p.code,
      })),
    [scopeSubject],
  );

  const scopedMasterDistricts = useMemo(() => {
    const allowedDistrictNames = new Set(scopedMasterPacs.map((p) => p.district));
    const filtered = DEMO_DISTRICTS.filter((d) =>
      allowedDistrictNames.has(d.name.replace(' (Demo)', '')),
    );
    return filtered.length > 0 ? filtered : DEMO_DISTRICTS;
  }, [scopedMasterPacs]);

  const [viewState, setViewState] = useState<'normal' | 'loading' | 'empty' | 'error'>('normal');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [sortKey, setSortKey] = useState<ComplaintSortKey>('dueDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [timelineTab, setTimelineTab] = useState<'all' | 'assignment' | 'escalation'>('all');
  const [remark, setRemark] = useState('');
  const [remarkError, setRemarkError] = useState('');

  // Optimistic Concurrency (HTTP 409) Edit State
  const [editingDraft, setEditingDraft] = useState(false);
  const [loadedVersion, setLoadedVersion] = useState<number>(1);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [conflictErr, setConflictErr] = useState<AppError | null>(null);

  // Assign / Escalate / Submit Solution Modals
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTargetOfficer, setAssignTargetOfficer] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [assignErrors, setAssignErrors] = useState<Record<string, string>>({});

  const [solutionModalOpen, setSolutionModalOpen] = useState(false);
  const [solutionText, setSolutionText] = useState('');
  const [solutionErrors, setSolutionErrors] = useState<Record<string, string>>({});

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    category: 'Bank Monitoring',
    priority: 'MEDIUM' as DemoComplaint['priority'],
    district: scopedMasterDistricts[0]?.name.replace(' (Demo)', '') || 'Eastport',
    pacsId: scopedMasterPacs[0]?.id || DEMO_PACS[0]?.id || '',
    description: '',
  });
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});

  const matchedRecord = useMemo(() => {
    if (!recordParam) return null;
    const q = recordParam.toLowerCase();
    return complaints.find((c) => c.id.toLowerCase() === q || c.ref.toLowerCase() === q) ?? null;
  }, [recordParam, complaints]);

  const isRecordAuthorized = useMemo(() => {
    if (!matchedRecord) return true;
    return canAccessRecord({
      module: 'complaints',
      district: matchedRecord.district,
      society: matchedRecord.society,
      pacs: matchedRecord.pacs,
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
          module: 'Complaints',
          action: 'DEMO_UNAUTHORIZED_RECORD',
          recordRef: matchedRecord.ref,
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
      setSelectedId(matchedRecord.id);
      setEditingDraft(false);
      setConflictErr(null);
      setTimelineTab('all');
    } else if (recordParam && !isRecordAuthorized) {
      setSelectedId(null);
    }
  }, [isRecordAuthorized, matchedRecord, recordParam]);

  const selected = useMemo(
    () => (selectedId ? scopedComplaints.find((c) => c.id === selectedId) ?? null : null),
    [scopedComplaints, selectedId],
  );

  const statusPieColors = [ct.danger, ct.warning, ct.primary, ct.emerald, ct.teal];

  const openCount = scopedComplaints.filter((c) => c.status !== 'CLOSED').length;
  const overdueCount = scopedComplaints.filter((c) => c.overdue && c.status !== 'CLOSED').length;
  const escalatedCount = scopedComplaints.filter((c) => c.status === 'ESCALATED').length;
  const closedCount = scopedComplaints.filter((c) => c.status === 'CLOSED').length;

  const statusChart = useMemo(() => {
    const m: Record<string, number> = {};
    scopedComplaints.forEach((c) => {
      m[c.status] = (m[c.status] || 0) + 1;
    });
    return Object.entries(m).map(([name, value]) => ({ name, value }));
  }, [scopedComplaints]);

  const categoryChart = useMemo(() => {
    const m: Record<string, number> = {};
    scopedComplaints.forEach((c) => {
      m[c.category] = (m[c.category] || 0) + 1;
    });
    return Object.entries(m).map(([category, count]) => ({ category, count }));
  }, [scopedComplaints]);

  const scopedComplaintTrend = useMemo(() => {
    if (roleKey === 'ECOURSE_USER' || isScopeEmpty(effectiveScope)) return [];
    if (scopedComplaints.length === 0) return [];
    if (effectiveScope.type === 'ALL') return CHART_COMPLAINT_TREND;
    const scale = scopedComplaints.length / Math.max(1, complaints.length);
    return CHART_COMPLAINT_TREND.map((pt) => ({
      period: pt.period,
      opened: Math.max(1, Math.round(pt.opened * scale)),
      resolved: Math.max(0, Math.round(pt.resolved * scale)),
    }));
  }, [complaints.length, effectiveScope, roleKey, scopedComplaints.length]);

  const districts = useMemo(() => Array.from(new Set(scopedComplaints.map((c) => c.district))), [scopedComplaints]);
  const categories = useMemo(() => Array.from(new Set(scopedComplaints.map((c) => c.category))), [scopedComplaints]);

  const districtPacsOptions = useMemo(() => {
    const pool = scopedMasterPacs.length > 0 ? scopedMasterPacs : DEMO_PACS;
    const matches = pool.filter((p) => p.district.toLowerCase() === form.district.toLowerCase());
    return matches.length > 0 ? matches : pool;
  }, [form.district, scopedMasterPacs]);

  const assignableOfficers = useMemo(
    () => users.filter((u) => u.status === 'ACTIVE' && u.roleCode !== 'ECOURSE_USER'),
    [users],
  );

  const filteredSorted = useMemo(() => {
    const base = scopedComplaints.filter((c) => {
      const q = search.trim().toLowerCase();
      const matchText =
        !q || `${c.ref} ${c.title} ${c.category} ${c.district} ${c.pacs} ${c.assignedTo}`.toLowerCase().includes(q);
      const matchStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'OPEN_GROUP'
            ? c.status !== 'CLOSED'
            : c.status === statusFilter;
      const matchPrio = priorityFilter === 'ALL' || c.priority === priorityFilter;
      const matchCat = categoryFilter === 'ALL' || c.category === categoryFilter;
      const matchDistrict = districtFilter === 'ALL' || c.district === districtFilter;
      const matchOverdue = !onlyOverdue || c.overdue;
      return matchText && matchStatus && matchPrio && matchCat && matchDistrict && matchOverdue;
    });

    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'priority') {
        cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      } else {
        cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedComplaints, search, statusFilter, priorityFilter, categoryFilter, districtFilter, onlyOverdue, sortKey, sortDir]);

  const paged = filteredSorted.slice((page - 1) * pageSize, page * pageSize);

  // Respect ?record=<id> 404 & cross-scope 403 checks after all hooks
  if (recordParam && !matchedRecord) {
    return <NotFoundPage recordRef={recordParam} moduleLabel="Complaint Management" moduleListPath="/complaints" />;
  }
  if (recordParam && matchedRecord && !isRecordAuthorized) {
    return <ForbiddenPage />;
  }

  const handleSort = (key: string) => {
    const typed = key as ComplaintSortKey;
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
    setPriorityFilter('ALL');
    setCategoryFilter('ALL');
    setDistrictFilter('ALL');
    setOnlyOverdue(false);
    setPage(1);
  };

  const openDetailDrawer = (c: DemoComplaint) => {
    setSelectedId(c.id);
    setTimelineTab('all');
    setRemark('');
    setRemarkError('');
    setEditingDraft(false);
    setConflictErr(null);
    setDraftErrors({});
  };

  const closeDetailDrawer = () => {
    setSelectedId(null);
    setEditingDraft(false);
    setConflictErr(null);
    if (recordParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('record');
      setSearchParams(next, { replace: true });
    }
  };

  const handleRegister = () => {
    const errs: Record<string, string> = {};
    if (form.title.trim().length < 5) {
      errs.title = 'Complaint title is required (at least 5 characters).';
    }
    if (!form.district) {
      errs.district = 'Select a district from master data.';
    }
    const pacsRecord = DEMO_PACS.find((p) => p.id === form.pacsId);
    if (!pacsRecord) {
      errs.pacsId = 'Select a valid PACS master record.';
    }
    if (form.description.trim().length < 10) {
      errs.description = 'Description must be at least 10 characters.';
    }

    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setCreateErrors(normalized);
      return;
    }

    const newRef = `CMP-2026-000${143 + complaints.length}`;
    const nowDate = '2026-12-28';
    const item: DemoComplaint = {
      id: `c-${Date.now()}`,
      ref: newRef,
      title: form.title.trim(),
      category: form.category,
      priority: form.priority,
      district: pacsRecord!.district,
      society: pacsRecord!.society.replace(' (Demo)', ''),
      pacs: pacsRecord!.name,
      submittedBy: session?.fullName || 'Current Demo User',
      assignedTo: 'Unassigned',
      status: 'REGISTERED',
      version: 1,
      overdue: false,
      dueDate: '2027-01-05',
      createdAt: nowDate,
      description: form.description.trim(),
      history: [
        {
          at: `${nowDate} 11:00`,
          actor: session?.fullName || 'Current Demo User',
          action: 'CREATED',
          remarks: 'Simulated registration.',
        },
      ],
      assignmentHistory: [],
      escalationHistory: [],
    };
    setComplaints((prev) => [item, ...prev]);
    recordAuditDemo({
      actor: session?.fullName || 'Demo User',
      role: session?.roleKey || 'DISTRICT_USER',
      module: 'Complaints',
      action: 'COMPLAINT_REGISTERED_DEMO',
      recordRef: newRef,
      outcome: 'SUCCESS',
      previousValue: 'none',
      updatedValue: `${form.priority} · ${pacsRecord!.name}`,
    });
    setCreateOpen(false);
    setCreateErrors({});
    setForm({
      title: '',
      category: 'Bank Monitoring',
      priority: 'MEDIUM',
      district: scopedMasterDistricts[0]?.name.replace(' (Demo)', '') || 'Eastport',
      pacsId: scopedMasterPacs[0]?.id || DEMO_PACS[0]?.id || '',
      description: '',
    });
    notify(`Simulated: Registered ${newRef} for ${pacsRecord!.name} (not saved to any database).`);
  };

  const handleAssignSubmit = () => {
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (!assignTargetOfficer) errs.officer = 'Select an active officer to assign.';
    if (assignNotes.trim().length < 5) errs.notes = 'Assignment remark must be at least 5 characters.';
    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setAssignErrors(normalized);
      return;
    }

    const nowAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const actor = session?.fullName || 'Current Demo User';
    setComplaints((prev) =>
      prev.map((c) => {
        if (c.id !== selected.id) return c;
        return {
          ...c,
          assignedTo: assignTargetOfficer,
          status: c.status === 'REGISTERED' ? 'ASSIGNED' : c.status,
          version: (c.version ?? 1) + 1,
          history: [
            ...c.history,
            { at: nowAt, actor, action: 'ASSIGNED', remarks: `Assigned to ${assignTargetOfficer}: ${assignNotes.trim()}` },
          ],
          assignmentHistory: [
            ...(c.assignmentHistory || []),
            { at: nowAt, from: c.assignedTo, to: assignTargetOfficer, by: actor, remarks: assignNotes.trim() },
          ],
        };
      }),
    );
    recordAuditDemo({
      actor,
      role: session?.roleKey || 'DISTRICT_USER',
      module: 'Complaints',
      action: 'COMPLAINT_ASSIGNED_DEMO',
      recordRef: selected.ref,
      outcome: 'SUCCESS',
      previousValue: selected.assignedTo,
      updatedValue: assignTargetOfficer,
    });
    setAssignModalOpen(false);
    setAssignNotes('');
    setAssignErrors({});
    notify(`Simulated: Assigned ${selected.ref} to ${assignTargetOfficer}.`);
  };

  const handleSolutionSubmit = () => {
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (solutionText.trim().length < 10) errs.solutionText = 'Solution description must be at least 10 characters.';
    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setSolutionErrors(normalized);
      return;
    }

    const nowDate = new Date().toISOString().slice(0, 10);
    const nowAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const actor = effectiveScope.userFullName ?? session?.fullName ?? 'Current Demo Officer';

    setSolutions((prev) => [
      {
        id: `sol-${Date.now()}`,
        complaintRef: selected.ref,
        complaintTitle: selected.title,
        version: 1,
        officer: actor,
        date: nowDate,
        description: solutionText.trim(),
        verificationStatus: 'PENDING',
      },
      ...prev,
    ]);
    setComplaints((prev) =>
      prev.map((c) =>
        c.id === selected.id
          ? {
              ...c,
              status: 'SOLUTION_SUBMITTED',
              version: (c.version ?? 1) + 1,
              history: [
                ...c.history,
                { at: nowAt, actor, action: 'SOLUTION_SUBMITTED', remarks: solutionText.trim() },
              ],
            }
          : c,
      ),
    );
    recordAuditDemo({
      actor,
      role: session?.roleKey || 'DISTRICT_USER',
      module: 'Solutions',
      action: 'SOLUTION_SUBMITTED_DEMO',
      recordRef: selected.ref,
      outcome: 'SUCCESS',
      previousValue: selected.status,
      updatedValue: 'SOLUTION_SUBMITTED (PENDING_VERIFICATION)',
    });
    setSolutionModalOpen(false);
    setSolutionText('');
    setSolutionErrors({});
    notify(`Simulated: Submitted solution for ${selected.ref} — queued for independent verification.`);
  };

  const updateStatus = (id: string, nextStatus: DemoComplaint['status'], action: string) => {
    if ((nextStatus === 'ESCALATED' || nextStatus === 'CLOSED') && remark.trim().length < 5) {
      setRemarkError(`A remark (min 5 characters) is required before marking ${nextStatus}.`);
      return;
    }
    setRemarkError('');
    const nowAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const actor = session?.fullName || 'Current Demo User';

    setComplaints((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const nextVersion = (c.version ?? 1) + 1;
        const note = remark.trim() || `Demo transition to ${nextStatus}`;
        return {
          ...c,
          status: nextStatus,
          version: nextVersion,
          overdue: nextStatus === 'CLOSED' ? false : c.overdue,
          history: [...c.history, { at: nowAt, actor, action, remarks: note }],
          escalationHistory:
            nextStatus === 'ESCALATED'
              ? [...(c.escalationHistory || []), { at: nowAt, level: 'Level 2 — Oversight', reason: note, by: actor }]
              : c.escalationHistory,
        };
      }),
    );
    setRemark('');
    notify(`Simulated: Complaint transitioned to ${nextStatus}.`);
  };

  const startEditing = (c: DemoComplaint) => {
    setEditingDraft(true);
    setLoadedVersion(c.version ?? 1);
    setDraftTitle(c.title);
    setDraftDescription(c.description);
    setDraftErrors({});
    setConflictErr(null);
  };

  const simulateConcurrentOfficerEdit = (c: DemoComplaint) => {
    const currentVer = c.version ?? 1;
    const bumpedVer = currentVer + 1;
    const nowAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
    setComplaints((prev) =>
      prev.map((item) =>
        item.id === c.id
          ? {
              ...item,
              version: bumpedVer,
              status: item.status === 'UNDER_PROCESS' ? 'SOLUTION_SUBMITTED' : item.status,
              history: [
                ...item.history,
                {
                  at: nowAt,
                  actor: 'Kavita Sharma (Demo)',
                  action: 'CONCURRENT_UPDATE',
                  remarks: `Simulated remote save bumped version to v${bumpedVer}.`,
                },
              ],
            }
          : item,
      ),
    );
    notify(`Simulated: Another officer updated ${c.ref} to v${bumpedVer}. Your editor still holds stale v${loadedVersion}.`);
  };

  const saveDraft = (c: DemoComplaint, forceStaleTest = false) => {
    const errs: Record<string, string> = {};
    if (draftTitle.trim().length < 5) {
      errs.draftTitle = 'Title must be at least 5 characters.';
    }
    if (draftDescription.trim().length < 10) {
      errs.draftDescription = 'Description must be at least 10 characters.';
    }
    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setDraftErrors(normalized);
      return;
    }

    const latestVersion = c.version ?? 1;
    if (forceStaleTest || loadedVersion !== latestVersion) {
      const targetCurr = forceStaleTest && loadedVersion === latestVersion ? latestVersion + 1 : latestVersion;
      if (forceStaleTest && loadedVersion === latestVersion) {
        setComplaints((prev) =>
          prev.map((item) => (item.id === c.id ? { ...item, version: targetCurr } : item)),
        );
      }
      const err = createConflictError(c.ref, loadedVersion, targetCurr);
      setConflictErr(err);
      recordAuditDemo({
        actor: session?.fullName || 'Demo User',
        role: session?.roleKey || 'DISTRICT_USER',
        module: 'Complaints',
        action: 'CONFLICT_409_BLOCKED',
        recordRef: c.ref,
        outcome: 'DENIED',
        previousValue: `stale v${loadedVersion}`,
        updatedValue: `latest v${targetCurr}`,
      });
      return;
    }

    const nextVer = latestVersion + 1;
    const nowAt = new Date().toISOString().replace('T', ' ').slice(0, 16);
    setComplaints((prev) =>
      prev.map((item) =>
        item.id === c.id
          ? {
              ...item,
              title: draftTitle.trim(),
              description: draftDescription.trim(),
              version: nextVer,
              history: [
                ...item.history,
                {
                  at: nowAt,
                  actor: session?.fullName || 'Current Demo User',
                  action: 'UPDATED',
                  remarks: `Saved clean edit (v${nextVer}).`,
                },
              ],
            }
          : item,
      ),
    );
    setEditingDraft(false);
    setConflictErr(null);
    notify(`Saved ${c.ref} cleanly at version v${nextVer}.`);
  };

  const reloadLatestDraft = (c: DemoComplaint) => {
    const latestVer = c.version ?? 1;
    setLoadedVersion(latestVer);
    setDraftTitle(c.title);
    setDraftDescription(c.description);
    setConflictErr(null);
    setDraftErrors({});
    notify(`Reloaded latest record v${latestVer} for ${c.ref}. No stale data overwritten.`);
  };

  return (
    <>
      <PageHeader
        title="Complaint Triage, SLA Ageing & Resolution Workspace"
        subtitle="FR-009–FR-016 · Unique IDs, assignments, escalation, HTTP 409 concurrency safety & immutable history"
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
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setCreateErrors({});
                setCreateOpen(true);
              }}
            >
              <Plus size={15} /> Register Complaint
            </button>
          </div>
        }
      />

      <Notice variant="info">
        SLA overdue thresholds &amp; escalation hierarchy are provisional <PendingTag label="PENDING APPROVAL — UQ-04 / UQ-05" />.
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
            title="No complaints logged in this jurisdiction"
            description="When no open or historical complaints exist, an explicit empty state is rendered."
            action={<button type="button" className="btn btn-primary" onClick={() => setViewState('normal')}>Restore Demo Complaints</button>}
          />
        </div>
      )}

      {viewState === 'error' && (
        <Notice variant="danger">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Unable to load complaint queue (DEMO ERROR STATE).</strong> Request ID: <code>req-cmp-demo-500</code>.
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
              label="Total Complaints"
              value={scopedComplaints.length}
              meta="In active scope"
              icon={<MessageSquareWarning size={18} />}
              accent={ct.teal}
              active={statusFilter === 'ALL' && !onlyOverdue}
              onClick={() => { setStatusFilter('ALL'); setOnlyOverdue(false); setPage(1); }}
            />
            <KpiCard
              label="Open / In-Process"
              value={openCount}
              meta="Click to view open"
              icon={<Clock size={18} />}
              accent={ct.warning}
              active={statusFilter === 'OPEN_GROUP'}
              onClick={() => { setStatusFilter('OPEN_GROUP'); setOnlyOverdue(false); setPage(1); }}
            />
            <KpiCard
              label="Escalated"
              value={escalatedCount}
              meta="Needs higher review"
              icon={<Flame size={18} />}
              accent={ct.danger}
              active={statusFilter === 'ESCALATED'}
              onClick={() => { setStatusFilter('ESCALATED'); setOnlyOverdue(false); setPage(1); }}
            />
            <KpiCard
              label="Overdue"
              value={overdueCount}
              meta="Past demo SLA"
              icon={<AlertOctagon size={18} />}
              accent={ct.danger}
              active={onlyOverdue}
              onClick={() => { setOnlyOverdue((v) => !v); setPage(1); }}
            />
            <KpiCard
              label="Resolved / Closed"
              value={closedCount}
              meta="Verified closure"
              icon={<CheckCircle2 size={18} />}
              accent={ct.emerald}
              progress={(closedCount / Math.max(1, scopedComplaints.length)) * 100}
              active={statusFilter === 'CLOSED'}
              onClick={() => { setStatusFilter('CLOSED'); setOnlyOverdue(false); setPage(1); }}
            />
          </div>

          {/* 3-Chart Analytics Row */}
          <div className="grid-3">
            <ChartCard title="Status Distribution" subtitle="Click slice to filter" height={220}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusChart}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={42}
                    outerRadius={72}
                    paddingAngle={3}
                    onClick={(d) => {
                      setStatusFilter((prev) => (prev === d.name ? 'ALL' : d.name));
                      setPage(1);
                    }}
                    style={{ cursor: 'pointer' }}
                    isAnimationActive
                  >
                    {statusChart.map((e, i) => (
                      <Cell key={e.name} fill={statusPieColors[i % statusPieColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Category Breakdown" subtitle="Click bar to filter by category" height={220}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                  <XAxis dataKey="category" tick={{ fill: ct.axisText, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Bar
                    dataKey="count"
                    name="Complaints"
                    fill={ct.primary}
                    radius={[4, 4, 0, 0]}
                    onClick={(d) => {
                      setCategoryFilter((prev) => (prev === d.category ? 'ALL' : String(d.category)));
                      setPage(1);
                    }}
                    style={{ cursor: 'pointer' }}
                    isAnimationActive
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="6-Month SLA Volume Trend" subtitle="Scoped opened vs. resolved" height={220}>
              {scopedComplaintTrend.length === 0 ? (
                <EmptyState title="No trend data in active scope" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={scopedComplaintTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} vertical={false} />
                    <XAxis dataKey="period" tick={{ fill: ct.axisText, fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={ct.tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="opened" name="Opened" stroke={ct.primary} strokeWidth={2.2} isAnimationActive />
                    <Line type="monotone" dataKey="resolved" name="Resolved" stroke={ct.emerald} strokeWidth={2.2} isAnimationActive />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          {/* Complaints Triage Table */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Scoped Triage Queue ({filteredSorted.length})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Click column headers to sort · Open a row to inspect timeline &amp; test 409 concurrency
                </div>
              </div>
            </div>

            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input
                className="input"
                placeholder="Search ref, title, PACS, assignee..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                style={{ minWidth: 200, flex: 1, maxWidth: 280 }}
              />
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                aria-label="Filter complaints by status"
              >
                <option value="ALL">All Statuses</option>
                <option value="OPEN_GROUP">All Open / In-Process</option>
                <option value="REGISTERED">Registered</option>
                <option value="ASSIGNED">Assigned</option>
                <option value="UNDER_PROCESS">Under Process</option>
                <option value="SOLUTION_SUBMITTED">Solution Submitted</option>
                <option value="ESCALATED">Escalated</option>
                <option value="CLOSED">Closed</option>
              </select>
              <select
                className="select"
                value={priorityFilter}
                onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
                aria-label="Filter complaints by priority"
              >
                <option value="ALL">All Priorities</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
              <select
                className="select"
                value={categoryFilter}
                onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
                aria-label="Filter complaints by category"
              >
                <option value="ALL">All Categories</option>
                {categories.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </select>
              <select
                className="select"
                value={districtFilter}
                onChange={(e) => { setDistrictFilter(e.target.value); setPage(1); }}
                aria-label="Filter complaints by district"
              >
                <option value="ALL">All Districts</option>
                {districts.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={onlyOverdue}
                  onChange={(e) => { setOnlyOverdue(e.target.checked); setPage(1); }}
                />
                Overdue only
              </label>
              {(search || statusFilter !== 'ALL' || priorityFilter !== 'ALL' || categoryFilter !== 'ALL' || districtFilter !== 'ALL' || onlyOverdue) && (
                <button type="button" className="btn btn-sm" onClick={resetFilters}>
                  <RotateCcw size={13} /> Clear
                </button>
              )}
            </div>

            {paged.length === 0 ? (
              <EmptyState
                title="No complaints match your filters"
                description="Reset or adjust search, status, priority, category, district, or overdue filters."
                action={<button type="button" className="btn btn-sm" onClick={resetFilters}>Clear Filters</button>}
              />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Ref" sortKey="ref" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Title & Category" sortKey="title" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <th>Jurisdiction</th>
                        <SortableTh label="Priority" sortKey="priority" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Assignee" sortKey="assignedTo" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="SLA Due" sortKey="dueDate" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Status" sortKey="status" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <strong>{c.ref}</strong>
                            <div style={{ fontSize: 11, color: 'var(--text-soft)' }}><code>v{c.version ?? 1}</code></div>
                          </td>
                          <td>
                            <div>{c.title}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{c.category}</div>
                          </td>
                          <td>{c.district} · {c.pacs}</td>
                          <td><Badge variant={statusVariant(c.priority)}>{c.priority}</Badge></td>
                          <td>{c.assignedTo}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{c.dueDate}</td>
                          <td>
                            <Badge variant={statusVariant(c.status)}>{c.status}</Badge>
                            {c.overdue && <> <Badge variant="danger">OVERDUE</Badge></>}
                          </td>
                          <td>
                            <button type="button" className="btn btn-sm" onClick={() => openDetailDrawer(c)}>
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-cards">
                  {paged.map((c) => (
                    <div className="mobile-data-card" key={c.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{c.ref} (v{c.version ?? 1})</strong>
                        <Badge variant={statusVariant(c.status)}>{c.status}</Badge>
                      </div>
                      <div>{c.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {c.district} · {c.pacs} · {c.priority} · Due {c.dueDate}
                      </div>
                      <button type="button" className="btn btn-sm" onClick={() => openDetailDrawer(c)}>
                        View Details
                      </button>
                    </div>
                  ))}
                </div>

                <PaginationBar page={page} pageSize={pageSize} total={filteredSorted.length} onPageChange={setPage} />
              </>
            )}
          </div>
        </>
      )}

      {/* Complaint Detail & 409 Optimistic Concurrency Slide-Over Drawer */}
      <DetailDrawer
        open={Boolean(selected)}
        onClose={closeDetailDrawer}
        wide
        title={selected ? `${selected.ref} — Complaint Triage` : ''}
        subtitle={selected ? `${selected.district} · ${selected.society} · ${selected.pacs}` : undefined}
        badge={
          selected ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Badge variant={statusVariant(selected.status)}>{selected.status}</Badge>
              <Badge variant={statusVariant(selected.priority)}>{selected.priority}</Badge>
              <Badge variant="neutral">v{selected.version ?? 1}</Badge>
            </div>
          ) : undefined
        }
        footer={
          selected ? (
            <>
              <DemoDataBanner label="UI-CMP-03 · 409 CONCURRENCY SAFE" />
              <button type="button" className="btn btn-sm" onClick={closeDetailDrawer}>Close</button>
            </>
          ) : undefined
        }
      >
        {selected && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {selected.overdue && <Badge variant="danger">OVERDUE (Due {selected.dueDate})</Badge>}
                <Badge variant="info">{selected.category}</Badge>
              </div>
              {!editingDraft && (
                <button type="button" className="btn btn-sm" onClick={() => startEditing(selected)}>
                  <Edit3 size={13} /> Edit / Test 409 Conflict
                </button>
              )}
            </div>

            <div>
              <strong>{selected.title}</strong>
              <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                Submitted by {selected.submittedBy} ({selected.createdAt}) · Assigned to <strong>{selected.assignedTo}</strong>
              </div>
              <p style={{ margin: '8px 0 0', color: 'var(--text-muted)' }}>{selected.description}</p>
            </div>

            {/* Optimistic Concurrency Editor & HTTP 409 Conflict Box */}
            {editingDraft && (
              <div
                style={{
                  border: '1px solid var(--border-strong)',
                  borderRadius: 8,
                  padding: 14,
                  background: 'var(--surface-alt)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>
                    Edit Complaint (Loaded <code>v{loadedVersion}</code> · Current <code>v{selected.version ?? 1}</code>)
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => simulateConcurrentOfficerEdit(selected)}
                  >
                    <GitMerge size={13} /> Simulate Remote Officer Edit (v+1)
                  </button>
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="ed-title">Title *</label>
                  <input
                    id="ed-title"
                    className={`input ${draftErrors.draftTitle ? 'input-invalid' : ''}`}
                    value={draftTitle}
                    onChange={(e) => {
                      setDraftTitle(e.target.value);
                      if (draftErrors.draftTitle) setDraftErrors((p) => ({ ...p, draftTitle: '' }));
                    }}
                  />
                  <FieldError error={draftErrors.draftTitle} />
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="ed-desc">Description *</label>
                  <textarea
                    id="ed-desc"
                    className={`textarea ${draftErrors.draftDescription ? 'input-invalid' : ''}`}
                    value={draftDescription}
                    onChange={(e) => {
                      setDraftDescription(e.target.value);
                      if (draftErrors.draftDescription) setDraftErrors((p) => ({ ...p, draftDescription: '' }));
                    }}
                  />
                  <FieldError error={draftErrors.draftDescription} />
                </div>

                {conflictErr && (
                  <div className="card" style={{ borderColor: 'var(--warning)', padding: 12 }} role="alert">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <Badge variant="warning">HTTP 409 · {conflictErr.code}</Badge>
                      <strong style={{ fontSize: 13 }}>Optimistic Concurrency Conflict</strong>
                    </div>
                    <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--text-muted)' }}>
                      {conflictErr.userMessage}
                    </p>
                    <div className="error-diff-grid" style={{ marginTop: 4 }}>
                      <div className="error-diff-box">
                        <strong>Your Draft (Stale v{conflictErr.details?.previousVersion})</strong>
                        <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>{draftTitle}</div>
                      </div>
                      <div className="error-diff-box" style={{ borderColor: 'var(--primary)' }}>
                        <strong>Latest Record (v{conflictErr.details?.currentVersion})</strong>
                        <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>{selected.title} ({selected.status})</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => reloadLatestDraft(selected)}>
                        <RefreshCw size={13} /> Reload Latest Record
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEditingDraft(false);
                          setConflictErr(null);
                        }}
                      >
                        Cancel Editing
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setActiveError(conflictErr);
                          navigate('/conflict');
                        }}
                      >
                        Open /conflict View
                      </button>
                    </div>
                  </div>
                )}

                {!conflictErr && (
                  <div className="quick-actions">
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => saveDraft(selected, false)}>
                      Save Changes
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => saveDraft(selected, true)}>
                      <GitMerge size={13} /> Save with Stale Version (409 Test)
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setEditingDraft(false)}>
                      Cancel Editing
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Status Transitions */}
            <div className="form-field">
              <label className="form-label" htmlFor="cmp-remark">Workflow Remark (Required for Escalate / Close)</label>
              <input
                id="cmp-remark"
                className={`input ${remarkError ? 'input-invalid' : ''}`}
                value={remark}
                onChange={(e) => {
                  setRemark(e.target.value);
                  if (remarkError) setRemarkError('');
                }}
                placeholder="Enter action remark..."
                aria-invalid={Boolean(remarkError)}
              />
              <FieldError error={remarkError} />
            </div>

            <div className="quick-actions">
              {hasPerm('complaints:assign') && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setAssignTargetOfficer(assignableOfficers[0]?.fullName || '');
                    setAssignNotes('');
                    setAssignErrors({});
                    setAssignModalOpen(true);
                  }}
                >
                  <UserPlus size={13} /> Assign Officer
                </button>
              )}
              {hasPerm('complaints:assign') && (
                <button type="button" className="btn btn-sm" onClick={() => updateStatus(selected.id, 'UNDER_PROCESS', 'STATUS_CHANGED')}>
                  Mark Under Process
                </button>
              )}
              {selected.status !== 'CLOSED' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSolutionText('');
                    setSolutionErrors({});
                    setSolutionModalOpen(true);
                  }}
                >
                  <Send size={13} /> Submit Solution
                </button>
              )}
              {hasPerm('complaints:escalate') && (
                <button type="button" className="btn btn-sm btn-danger" onClick={() => updateStatus(selected.id, 'ESCALATED', 'ESCALATED')}>
                  <ArrowUpCircle size={13} /> Escalate
                </button>
              )}
              {hasPerm('complaints:close') && (
                <button type="button" className="btn btn-sm btn-primary" onClick={() => updateStatus(selected.id, 'CLOSED', 'CLOSED')}>
                  Close Complaint
                </button>
              )}
            </div>

            {/* Tabbed Timelines: All, Assignments, Escalations */}
            <div className="tabs" style={{ marginBottom: 4 }}>
              <button type="button" className={`tab-btn ${timelineTab === 'all' ? 'active' : ''}`} onClick={() => setTimelineTab('all')}>
                All ({selected.history.length})
              </button>
              <button type="button" className={`tab-btn ${timelineTab === 'assignment' ? 'active' : ''}`} onClick={() => setTimelineTab('assignment')}>
                Assignments ({selected.assignmentHistory?.length ?? 0})
              </button>
              <button type="button" className={`tab-btn ${timelineTab === 'escalation' ? 'active' : ''}`} onClick={() => setTimelineTab('escalation')}>
                Escalations ({selected.escalationHistory?.length ?? 0})
              </button>
            </div>

            {timelineTab === 'all' && (
              <div className="timeline">
                {selected.history.map((h, i) => (
                  <div className="timeline-item" key={i}>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{h.action} · {h.actor}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{h.at} — {h.remarks}</div>
                  </div>
                ))}
              </div>
            )}

            {timelineTab === 'assignment' && (
              selected.assignmentHistory && selected.assignmentHistory.length > 0 ? (
                <div className="timeline">
                  {selected.assignmentHistory.map((a, i) => (
                    <div className="timeline-item" key={i}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{a.from} → {a.to}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.at} by {a.by} — {a.remarks}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--text-soft)' }}>No assignment transfers recorded yet.</div>
              )
            )}

            {timelineTab === 'escalation' && (
              selected.escalationHistory && selected.escalationHistory.length > 0 ? (
                <div className="timeline">
                  {selected.escalationHistory.map((esc, i) => (
                    <div className="timeline-item" key={i}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{esc.level} · {esc.by}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{esc.at} — {esc.reason}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--text-soft)' }}>No escalations recorded for this complaint.</div>
              )
            )}
          </>
        )}
      </DetailDrawer>

      {/* Assign Officer Modal */}
      <Modal
        open={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        title={selected ? `Assign Complaint — ${selected.ref}` : 'Assign Complaint'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setAssignModalOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleAssignSubmit}>Confirm Assignment</button>
          </>
        }
      >
        <div className="form-field">
          <label className="form-label" htmlFor="asg-officer">Responsible Officer *</label>
          <select
            id="asg-officer"
            className={`select ${assignErrors.officer ? 'input-invalid' : ''}`}
            value={assignTargetOfficer}
            onChange={(e) => {
              setAssignTargetOfficer(e.target.value);
              if (assignErrors.officer) setAssignErrors((p) => ({ ...p, officer: '' }));
            }}
          >
            <option value="">Select active officer...</option>
            {assignableOfficers.map((u) => (
              <option key={u.id} value={u.fullName}>{u.fullName} ({u.role})</option>
            ))}
          </select>
          <FieldError error={assignErrors.officer} />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="asg-notes">Assignment Remarks *</label>
          <textarea
            id="asg-notes"
            className={`textarea ${assignErrors.notes ? 'input-invalid' : ''}`}
            value={assignNotes}
            onChange={(e) => {
              setAssignNotes(e.target.value);
              if (assignErrors.notes) setAssignErrors((p) => ({ ...p, notes: '' }));
            }}
            placeholder="Describe triage instructions or SLA target..."
          />
          <FieldError error={assignErrors.notes} />
        </div>
      </Modal>

      {/* Submit Solution Modal */}
      <Modal
        open={solutionModalOpen}
        onClose={() => setSolutionModalOpen(false)}
        title={selected ? `Submit Solution — ${selected.ref}` : 'Submit Solution'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setSolutionModalOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleSolutionSubmit}>Submit Solution</button>
          </>
        }
      >
        <Notice variant="info">
          Submitted solutions require independent verification (<code>Verifier != Submitter</code>) in the Solution Management queue before complaint closure.
        </Notice>
        <div className="form-field">
          <label className="form-label" htmlFor="sol-submit-desc">Resolution Summary &amp; Evidence *</label>
          <textarea
            id="sol-submit-desc"
            className={`textarea ${solutionErrors.solutionText ? 'input-invalid' : ''}`}
            value={solutionText}
            onChange={(e) => {
              setSolutionText(e.target.value);
              if (solutionErrors.solutionText) setSolutionErrors({});
            }}
            placeholder="Describe the corrective actions taken and evidence attached..."
          />
          <FieldError error={solutionErrors.solutionText} />
        </div>
      </Modal>

      {/* Register Complaint Modal (Master-Driven + On-Submit FieldError) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register Complaint (Demo — UI-CMP-02)"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleRegister}>Submit (Simulated)</button>
          </>
        }
      >
        <div className="form-grid">
          <div className="form-field full">
            <label className="form-label" htmlFor="rc-title">Title *</label>
            <input
              id="rc-title"
              className={`input ${createErrors.title ? 'input-invalid' : ''}`}
              value={form.title}
              onChange={(e) => {
                setForm({ ...form, title: e.target.value });
                if (createErrors.title) setCreateErrors((p) => ({ ...p, title: '' }));
              }}
              aria-invalid={Boolean(createErrors.title)}
            />
            <FieldError error={createErrors.title} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="rc-dist">District (Master) *</label>
            <select
              id="rc-dist"
              className={`select ${createErrors.district ? 'input-invalid' : ''}`}
              value={form.district}
              onChange={(e) => {
                const nextDist = e.target.value;
                const pool = scopedMasterPacs.length > 0 ? scopedMasterPacs : DEMO_PACS;
                const firstPacs = pool.find((p) => p.district.toLowerCase() === nextDist.toLowerCase()) || pool[0];
                setForm({ ...form, district: nextDist, pacsId: firstPacs?.id || '' });
              }}
            >
              {scopedMasterDistricts.map((d) => {
                const name = d.name.replace(' (Demo)', '');
                return <option key={d.id} value={name}>{d.name}</option>;
              })}
            </select>
            <FieldError error={createErrors.district} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="rc-pacs">PACS (Master) *</label>
            <select
              id="rc-pacs"
              className={`select ${createErrors.pacsId ? 'input-invalid' : ''}`}
              value={form.pacsId}
              onChange={(e) => {
                setForm({ ...form, pacsId: e.target.value });
                if (createErrors.pacsId) setCreateErrors((p) => ({ ...p, pacsId: '' }));
              }}
            >
              {districtPacsOptions.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
              ))}
            </select>
            <FieldError error={createErrors.pacsId} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="rc-cat">Category</label>
            <select
              id="rc-cat"
              className="select"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            >
              <option>Bank Monitoring</option>
              <option>Attendance API</option>
              <option>Data Upload</option>
              <option>Assets</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="rc-prio">Priority</label>
            <select
              id="rc-prio"
              className="select"
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value as DemoComplaint['priority'] })}
            >
              <option>LOW</option>
              <option>MEDIUM</option>
              <option>HIGH</option>
              <option>CRITICAL</option>
            </select>
          </div>

          <div className="form-field full">
            <label className="form-label" htmlFor="rc-desc">Description *</label>
            <textarea
              id="rc-desc"
              className={`textarea ${createErrors.description ? 'input-invalid' : ''}`}
              value={form.description}
              onChange={(e) => {
                setForm({ ...form, description: e.target.value });
                if (createErrors.description) setCreateErrors((p) => ({ ...p, description: '' }));
              }}
              aria-invalid={Boolean(createErrors.description)}
            />
            <FieldError error={createErrors.description} />
          </div>
        </div>
      </Modal>
    </>
  );
};

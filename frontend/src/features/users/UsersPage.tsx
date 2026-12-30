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
  Plus,
  UserX,
  Users,
  UserCheck,
  Lock,
  UserMinus,
  Briefcase,
  RotateCcw,
  Edit3,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import { DEMO_DISTRICTS, DEMO_PACS, DEMO_SOCIETIES } from '../../data/demoData';
import { DemoUser, RoleKey } from '../../types';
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
  SkeletonBlock,
  SortableTh,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { extractFieldErrors } from '../../utils/errorHandler';
import { filterRecordsByScope } from '../../utils/rbac';
import { createCanonicalTimestamp, formatAuditTimestampDisplay } from '../../utils/dateTime';

const ROLE_CODE_BY_LABEL: Record<string, Exclude<RoleKey, 'OPERATOR_PREVIEW'>> = {
  'Central Administrator': 'CENTRAL_ADMIN',
  'Society Administrator': 'SOCIETY_ADMIN',
  'CEO / DRC': 'CEO_DRC',
  'District User': 'DISTRICT_USER',
  'PACS User': 'PACS_USER',
  'e-Course User': 'ECOURSE_USER',
  'Other Authorized User': 'OTHER_USER',
};

type UserSortKey = 'fullName' | 'loginId' | 'role' | 'district' | 'pending' | 'status';

export const UsersPage: React.FC = () => {
  const {
    users,
    setUsers,
    hasPerm,
    notify,
    session,
    recordAuditDemo,
    effectiveScope,
    roleKey,
    role,
    canAccessRecord,
  } = useApp();
  const ct = useChartTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get('record')?.trim() || '';
  const loggedBlockedRef = useRef<string>('');

  const [viewState, setViewState] = useState<'normal' | 'loading' | 'empty' | 'error'>('normal');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [orgFilter, setOrgFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState<UserSortKey>('fullName');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [createOpen, setCreateOpen] = useState(false);
  const [detailUser, setDetailUser] = useState<DemoUser | null>(null);
  const [editUser, setEditUser] = useState<DemoUser | null>(null);
  const [editForm, setEditForm] = useState({ fullName: '', email: '', mobile: '', district: '', scopeLabel: '' });
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});

  const [deactivateUser, setDeactivateUser] = useState<DemoUser | null>(null);
  const [handoverTo, setHandoverTo] = useState('');
  const [reason, setReason] = useState('');
  const [deactivateErrors, setDeactivateErrors] = useState<Record<string, string>>({});

  const [form, setForm] = useState({
    fullName: '',
    loginId: '',
    email: '',
    role: 'District User',
    district: DEMO_DISTRICTS[0]?.name.replace(' (Demo)', '') || 'Eastport',
    organization: DEMO_SOCIETIES[0]?.name.replace(' (Demo)', '') || 'North Valley Coop',
    scopeLabel: '',
  });
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});

  const scopeSubject = useMemo(
    () => ({ roleKey, scope: effectiveScope, permissions: role.permissions }),
    [roleKey, effectiveScope, role.permissions],
  );

  const scopedUsers = useMemo(
    () =>
      filterRecordsByScope(scopeSubject, users, (u) => ({
        module: 'users',
        district: u.district,
        society: u.society,
        pacs: u.pacs,
        department: u.department,
        loginId: u.loginId,
        userId: u.id,
      })),
    [scopeSubject, users],
  );

  const matchedRecordUser = useMemo(() => {
    if (!recordParam) return null;
    const q = recordParam.toLowerCase();
    return users.find((u) => u.id.toLowerCase() === q || u.loginId.toLowerCase() === q) ?? null;
  }, [recordParam, users]);

  const isRecordAuthorized = useMemo(() => {
    if (!matchedRecordUser) return true;
    return canAccessRecord({
      module: 'users',
      district: matchedRecordUser.district,
      society: matchedRecordUser.society,
      pacs: matchedRecordUser.pacs,
      department: matchedRecordUser.department,
      loginId: matchedRecordUser.loginId,
      userId: matchedRecordUser.id,
    });
  }, [canAccessRecord, matchedRecordUser]);

  useEffect(() => {
    if (recordParam && matchedRecordUser && !isRecordAuthorized && session) {
      const dedupKey = `${recordParam}:${session.loginId}:${session.sessionRef ?? ''}`;
      if (loggedBlockedRef.current !== dedupKey) {
        loggedBlockedRef.current = dedupKey;
        recordAuditDemo({
          actor: session.fullName,
          actorUserId: session.loginId,
          loginId: session.loginId,
          role: session.roleKey,
          eventType: 'ACCESS_DENIED',
          module: 'Users',
          action: 'DEMO_UNAUTHORIZED_RECORD',
          recordRef: matchedRecordUser.loginId,
          outcome: 'DENIED',
          sessionRef: session.sessionRef,
          previousValue: 'authorized_only',
          updatedValue: '403_CROSS_SCOPE_BLOCKED',
        });
      }
    }
  }, [isRecordAuthorized, matchedRecordUser, recordAuditDemo, recordParam, session]);

  useEffect(() => {
    if (matchedRecordUser && isRecordAuthorized) {
      setDetailUser(matchedRecordUser);
    } else if (recordParam && !isRecordAuthorized) {
      setDetailUser(null);
    }
  }, [isRecordAuthorized, matchedRecordUser, recordParam]);

  const statusColors: Record<string, string> = useMemo(
    () => ({
      ACTIVE: ct.emerald,
      LOCKED: ct.warning,
      DEACTIVATED: ct.neutral,
    }),
    [ct],
  );

  const activeCount = scopedUsers.filter((u) => u.status === 'ACTIVE').length;
  const lockedCount = scopedUsers.filter((u) => u.status === 'LOCKED').length;
  const deactivatedCount = scopedUsers.filter((u) => u.status === 'DEACTIVATED').length;
  const totalPendingItems = scopedUsers.reduce(
    (s, u) => s + u.pendingItems.complaints + u.pendingItems.files + u.pendingItems.assets,
    0,
  );

  const roleChart = useMemo(() => {
    const map: Record<string, number> = {};
    scopedUsers.forEach((u) => {
      map[u.role] = (map[u.role] || 0) + 1;
    });
    return Object.entries(map).map(([roleName, count]) => ({
      fullRole: roleName,
      role: roleName.replace('Administrator', 'Admin'),
      count,
    }));
  }, [scopedUsers]);

  const statusChart = useMemo(
    () =>
      [
        { name: 'ACTIVE', value: activeCount },
        { name: 'LOCKED', value: lockedCount },
        { name: 'DEACTIVATED', value: deactivatedCount },
      ].filter((d) => d.value > 0),
    [activeCount, lockedCount, deactivatedCount],
  );

  const districts = useMemo(() => Array.from(new Set(scopedUsers.map((u) => u.district))), [scopedUsers]);
  const roles = useMemo(() => Array.from(new Set(scopedUsers.map((u) => u.role))), [scopedUsers]);
  const organizations = useMemo(
    () => Array.from(new Set(scopedUsers.map((u) => u.pacs || u.society || u.department || u.scopeLabel).filter(Boolean))),
    [scopedUsers],
  );

  const filteredSorted = useMemo(() => {
    const base = scopedUsers.filter((u) => {
      const orgValue = u.pacs || u.society || u.department || u.scopeLabel;
      const matchText = `${u.fullName} ${u.loginId} ${u.email} ${u.role} ${u.scopeLabel} ${u.department ?? ''}`
        .toLowerCase()
        .includes(search.toLowerCase());
      const matchStatus = statusFilter === 'ALL' || u.status === statusFilter;
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
      const matchDist = districtFilter === 'ALL' || u.district === districtFilter;
      const matchOrg = orgFilter === 'ALL' || orgValue === orgFilter;
      return matchText && matchStatus && matchRole && matchDist && matchOrg;
    });

    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'pending') {
        const pa = a.pendingItems.complaints + a.pendingItems.files + a.pendingItems.assets;
        const pb = b.pendingItems.complaints + b.pendingItems.files + b.pendingItems.assets;
        cmp = pa - pb;
      } else {
        cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [scopedUsers, search, statusFilter, roleFilter, districtFilter, orgFilter, sortKey, sortDir]);

  const paged = filteredSorted.slice((page - 1) * pageSize, page * pageSize);

  // Respect ?record=<id> lookup: render 404 when missing, 403 when out-of-scope
  if (recordParam && !matchedRecordUser) {
    return <NotFoundPage recordRef={recordParam} moduleLabel="User Management" moduleListPath="/users" />;
  }
  if (recordParam && matchedRecordUser && !isRecordAuthorized) {
    return <ForbiddenPage />;
  }

  const handleSort = (key: string) => {
    const typed = key as UserSortKey;
    if (sortKey === typed) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(typed);
      setSortDir('asc');
    }
    setPage(1);
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setRoleFilter('ALL');
    setDistrictFilter('ALL');
    setOrgFilter('ALL');
    setPage(1);
  };

  const openDeactivateModal = (u: DemoUser) => {
    const firstEligible = scopedUsers.find((cand) => cand.id !== u.id && cand.status === 'ACTIVE');
    setHandoverTo(firstEligible?.id || '');
    setReason('');
    setDeactivateErrors({});
    setDeactivateUser(u);
  };

  const openEditModal = (u: DemoUser) => {
    setEditUser(u);
    setEditForm({
      fullName: u.fullName,
      email: u.email,
      mobile: u.mobile,
      district: u.district,
      scopeLabel: u.scopeLabel,
    });
    setEditErrors({});
  };

  const handleSaveEdit = () => {
    if (!editUser) return;
    const errs: Record<string, string> = {};
    if (editForm.fullName.trim().length < 3) errs.fullName = 'Full name must be at least 3 characters.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.email.trim())) errs.email = 'Enter a valid email address.';
    if (editForm.scopeLabel.trim().length < 3) errs.scopeLabel = 'Scope label is required.';
    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setEditErrors(normalized);
      return;
    }
    const nowStr = createCanonicalTimestamp().occurredAt;
    const updatedUser: DemoUser = {
      ...editUser,
      fullName: editForm.fullName.trim(),
      email: editForm.email.trim(),
      mobile: editForm.mobile.trim() || editUser.mobile,
      district: editForm.district,
      scopeLabel: editForm.scopeLabel.trim(),
      accountHistory: [
        {
          at: nowStr,
          actor: session?.fullName || 'Central Admin (Demo)',
          action: 'USER_PROFILE_UPDATED',
          remarks: `Updated profile/scope label to "${editForm.scopeLabel.trim()}".`,
        },
        ...(editUser.accountHistory || []),
      ],
    };
    setUsers((prev) => prev.map((u) => (u.id === editUser.id ? updatedUser : u)));
    if (detailUser?.id === editUser.id) setDetailUser(updatedUser);
    recordAuditDemo({
      actor: session?.fullName || 'Admin (Demo)',
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Users',
      action: 'USER_UPDATED_DEMO',
      recordRef: editUser.loginId,
      outcome: 'SUCCESS',
      previousValue: `${editUser.fullName} (${editUser.scopeLabel})`,
      updatedValue: `${updatedUser.fullName} (${updatedUser.scopeLabel})`,
    });
    setEditUser(null);
    notify(`Simulated: Updated directory profile for ${updatedUser.loginId}.`);
  };

  const handleCreate = () => {
    const errs: Record<string, string> = {};
    const fullName = form.fullName.trim();
    const loginId = form.loginId.trim();
    const email = form.email.trim();
    const scopeLabel = form.scopeLabel.trim() || `${form.district} · ${form.organization}`;

    if (fullName.length < 3) {
      errs.fullName = 'Full name is required (at least 3 characters).';
    }
    if (!/^[a-zA-Z0-9._-]{4,}$/.test(loginId)) {
      errs.loginId = 'Login ID must be at least 4 characters (letters, numbers, ., _, -).';
    } else if (users.some((u) => u.loginId.toLowerCase() === loginId.toLowerCase())) {
      errs.loginId = `Login ID "${loginId}" already exists in the demo directory.`;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errs.email = 'Enter a valid institutional or demo email address.';
    }
    if (scopeLabel.length < 3) {
      errs.scopeLabel = 'Jurisdiction scope label is required.';
    }

    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setCreateErrors(normalized);
      return;
    }

    const nowStr = createCanonicalTimestamp().occurredAt;
    const newUser: DemoUser = {
      id: `u-${Date.now()}`,
      loginId,
      fullName,
      email,
      mobile: '90000-00999',
      role: form.role,
      roleCode: ROLE_CODE_BY_LABEL[form.role] || 'DISTRICT_USER',
      scopeLabel,
      district: form.district,
      society: form.organization,
      status: 'ACTIVE',
      lastLogin: 'Never (setup link demo)',
      pendingItems: { complaints: 0, files: 0, assets: 0 },
      accountHistory: [
        {
          at: nowStr,
          actor: session?.fullName || 'Central Admin (Demo)',
          action: 'USER_PROVISIONED',
          remarks: `Onboarding link generated (SEC-10) for ${scopeLabel}.`,
        },
      ],
    };

    setUsers((prev) => [newUser, ...prev]);
    recordAuditDemo({
      actor: session?.fullName || 'Central Admin (Demo)',
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Users',
      action: 'USER_CREATED_DEMO',
      recordRef: loginId,
      outcome: 'SUCCESS',
      previousValue: 'none',
      updatedValue: `${form.role} (${scopeLabel})`,
    });
    setCreateOpen(false);
    setCreateErrors({});
    setForm({
      fullName: '',
      loginId: '',
      email: '',
      role: 'District User',
      district: DEMO_DISTRICTS[0]?.name.replace(' (Demo)', '') || 'Eastport',
      organization: DEMO_SOCIETIES[0]?.name.replace(' (Demo)', '') || 'North Valley Coop',
      scopeLabel: '',
    });
    notify('Simulated: User created. Production issues a single-use onboarding link (SEC-10).');
  };

  const handleDeactivate = () => {
    if (!deactivateUser) return;
    const errs: Record<string, string> = {};
    const trimmedReason = reason.trim();
    if (!handoverTo) {
      errs.handoverTo = 'Select an active officer to receive pending workload items.';
    }
    if (trimmedReason.length < 5) {
      errs.reason = 'Mandatory deactivation reason must be at least 5 characters.';
    }

    const normalized = extractFieldErrors(errs);
    if (Object.keys(normalized).length > 0) {
      setDeactivateErrors(normalized);
      return;
    }

    const targetUser = users.find((u) => u.id === handoverTo);
    const nowStr = createCanonicalTimestamp().occurredAt;
    const workload = deactivateUser.pendingItems;

    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === deactivateUser.id) {
          return {
            ...u,
            status: 'DEACTIVATED',
            pendingItems: { complaints: 0, files: 0, assets: 0 },
            accountHistory: [
              {
                at: nowStr,
                actor: session?.fullName || 'Admin (Demo)',
                action: 'USER_DEACTIVATED',
                remarks: `${trimmedReason} (Handover to ${targetUser?.fullName || handoverTo})`,
              },
              ...(u.accountHistory || []),
            ],
          };
        }
        if (u.id === handoverTo) {
          return {
            ...u,
            pendingItems: {
              complaints: u.pendingItems.complaints + workload.complaints,
              files: u.pendingItems.files + workload.files,
              assets: u.pendingItems.assets + workload.assets,
            },
            accountHistory: [
              {
                at: nowStr,
                actor: session?.fullName || 'Admin (Demo)',
                action: 'WORKLOAD_HANDOVER_RECEIVED',
                remarks: `Received ${workload.complaints} complaints, ${workload.files} files, ${workload.assets} assets from ${deactivateUser.loginId}.`,
              },
              ...(u.accountHistory || []),
            ],
          };
        }
        return u;
      }),
    );

    if (detailUser?.id === deactivateUser.id) {
      setDetailUser(null);
    }

    recordAuditDemo({
      actor: session?.fullName || 'Admin (Demo)',
      role: session?.roleKey || 'CENTRAL_ADMIN',
      module: 'Users',
      action: 'USER_DEACTIVATED_HANDOVER',
      recordRef: deactivateUser.loginId,
      outcome: 'SUCCESS',
      previousValue: 'ACTIVE',
      updatedValue: `DEACTIVATED -> Handover to ${targetUser?.loginId || handoverTo}`,
    });

    notify(`Simulated: ${deactivateUser.fullName} deactivated, sessions revoked & pending items handed over.`);
    setDeactivateUser(null);
    setReason('');
    setDeactivateErrors({});
  };

  const closeDetailDrawer = () => {
    setDetailUser(null);
    if (recordParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('record');
      setSearchParams(next, { replace: true });
    }
  };

  const detailPendingTotal = detailUser
    ? detailUser.pendingItems.complaints + detailUser.pendingItems.files + detailUser.pendingItems.assets
    : 0;

  return (
    <>
      <PageHeader
        title="User Directory & Lifecycle Roster"
        subtitle="FR-075 · Jurisdiction-scoped roster, workload handover (UI-USR-03) & account lifecycle"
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
            {hasPerm('users:create') && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCreateErrors({});
                  setCreateOpen(true);
                }}
              >
                <Plus size={15} /> Create User
              </button>
            )}
          </div>
        }
      />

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
            title="No directory accounts found in this jurisdiction"
            description="When no users are provisioned in the selected scope, an explicit empty state is rendered."
            action={<button type="button" className="btn btn-primary" onClick={() => setViewState('normal')}>Restore Demo Directory</button>}
          />
        </div>
      )}

      {viewState === 'error' && (
        <Notice variant="danger">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', width: '100%' }}>
            <div>
              <strong>Unable to fetch user directory (DEMO ERROR STATE).</strong> Request ID: <code>req-usr-demo-500</code>.
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setViewState('normal')}>Retry</button>
          </div>
        </Notice>
      )}

      {viewState === 'normal' && (
        <>
          {/* Interactive Click-to-Filter KPIs */}
          <div className="kpi-grid cols-5">
            <KpiCard
              label="Total Users"
              value={scopedUsers.length}
              meta="In active scope"
              icon={<Users size={18} />}
              accent={ct.teal}
              active={statusFilter === 'ALL'}
              onClick={() => { setStatusFilter('ALL'); setPage(1); }}
            />
            <KpiCard
              label="Active"
              value={activeCount}
              meta="Click to filter"
              icon={<UserCheck size={18} />}
              accent={ct.emerald}
              progress={(activeCount / Math.max(1, scopedUsers.length)) * 100}
              active={statusFilter === 'ACTIVE'}
              onClick={() => { setStatusFilter('ACTIVE'); setPage(1); }}
            />
            <KpiCard
              label="Locked"
              value={lockedCount}
              meta="Click to filter"
              icon={<Lock size={18} />}
              accent={ct.warning}
              active={statusFilter === 'LOCKED'}
              onClick={() => { setStatusFilter('LOCKED'); setPage(1); }}
            />
            <KpiCard
              label="Deactivated"
              value={deactivatedCount}
              meta="Click to filter"
              icon={<UserMinus size={18} />}
              accent={ct.neutral}
              active={statusFilter === 'DEACTIVATED'}
              onClick={() => { setStatusFilter('DEACTIVATED'); setPage(1); }}
            />
            <KpiCard
              label="Pending Workload"
              value={totalPendingItems}
              meta="Handover items tracked"
              icon={<Briefcase size={18} />}
              accent={ct.primary}
            />
          </div>

          {/* Analytics Row */}
          <div className="grid-2">
            <ChartCard title="Roster by Role" subtitle="Click a bar to filter directory by role">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={roleChart} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: ct.axisText, fontSize: 12 }} />
                  <YAxis type="category" dataKey="role" width={130} tick={{ fill: ct.axisText, fontSize: 11.5 }} />
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Bar
                    dataKey="count"
                    name="Users"
                    fill={ct.primary}
                    radius={[0, 5, 5, 0]}
                    style={{ cursor: 'pointer' }}
                    onClick={(entry) => {
                      const full = (entry as { fullRole?: string }).fullRole;
                      if (full) {
                        setRoleFilter((prev) => (prev === full ? 'ALL' : full));
                        setPage(1);
                      }
                    }}
                    isAnimationActive
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Account Status Breakdown" subtitle="Click slice to filter directory table">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusChart}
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
                    {statusChart.map((entry) => (
                      <Cell key={entry.name} fill={statusColors[entry.name] || ct.teal} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={ct.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Directory Table */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Scoped User Roster ({filteredSorted.length})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  Click any column header to sort · Select Profile to open slide-over inspection drawer
                </div>
              </div>
            </div>

            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input
                className="input"
                placeholder="Search name, login ID, email, scope..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                style={{ minWidth: 210, flex: 1, maxWidth: 300 }}
              />
              <select className="select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} aria-label="Filter by status">
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="LOCKED">Locked</option>
                <option value="DEACTIVATED">Deactivated</option>
              </select>
              <select className="select" value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} aria-label="Filter by role">
                <option value="ALL">All Roles</option>
                {roles.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <select className="select" value={districtFilter} onChange={(e) => { setDistrictFilter(e.target.value); setPage(1); }} aria-label="Filter by district">
                <option value="ALL">All Districts</option>
                {districts.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select className="select" value={orgFilter} onChange={(e) => { setOrgFilter(e.target.value); setPage(1); }} aria-label="Filter by organization">
                <option value="ALL">All Organizations</option>
                {organizations.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              {(search || statusFilter !== 'ALL' || roleFilter !== 'ALL' || districtFilter !== 'ALL' || orgFilter !== 'ALL') && (
                <button type="button" className="btn btn-sm" onClick={resetFilters}>
                  <RotateCcw size={13} /> Clear
                </button>
              )}
            </div>

            {paged.length === 0 ? (
              <EmptyState
                title="No users match the selected filters"
                description="Reset or broaden your search, status, role, district, or organization filter."
                action={<button type="button" className="btn btn-sm" onClick={resetFilters}>Clear Filters</button>}
              />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="User" sortKey="fullName" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Login ID" sortKey="loginId" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Role" sortKey="role" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Jurisdiction Scope" sortKey="district" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Pending Items" sortKey="pending" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <SortableTh label="Status" sortKey="status" activeKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <strong>{u.fullName}</strong>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</div>
                          </td>
                          <td><code>{u.loginId}</code></td>
                          <td>{u.role}</td>
                          <td>
                            {u.scopeLabel}
                            <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>{u.district}</div>
                          </td>
                          <td style={{ fontSize: 12 }}>
                            C:{u.pendingItems.complaints} · F:{u.pendingItems.files} · A:{u.pendingItems.assets}
                          </td>
                          <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button type="button" className="btn btn-sm" onClick={() => setDetailUser(u)}>Profile</button>
                              {hasPerm('users:update') && (
                                <button type="button" className="btn btn-sm" onClick={() => openEditModal(u)}>
                                  <Edit3 size={13} /> Edit
                                </button>
                              )}
                              {hasPerm('users:update') && u.status !== 'DEACTIVATED' && (
                                <button type="button" className="btn btn-sm" onClick={() => openDeactivateModal(u)}>
                                  <UserX size={13} /> Deactivate
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-cards">
                  {paged.map((u) => (
                    <div className="mobile-data-card" key={u.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                        <strong>{u.fullName}</strong>
                        <Badge variant={statusVariant(u.status)}>{u.status}</Badge>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {u.role} · {u.scopeLabel} ({u.district})
                      </div>
                      <div style={{ fontSize: 12 }}>
                        <code>{u.loginId}</code> · C:{u.pendingItems.complaints} F:{u.pendingItems.files} A:{u.pendingItems.assets}
                      </div>
                      <div className="quick-actions">
                        <button type="button" className="btn btn-sm" onClick={() => setDetailUser(u)}>Profile</button>
                        {hasPerm('users:update') && (
                          <button type="button" className="btn btn-sm" onClick={() => openEditModal(u)}>Edit</button>
                        )}
                        {hasPerm('users:update') && u.status !== 'DEACTIVATED' && (
                          <button type="button" className="btn btn-sm" onClick={() => openDeactivateModal(u)}>Deactivate</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <PaginationBar page={page} pageSize={pageSize} total={filteredSorted.length} onPageChange={setPage} />
              </>
            )}
          </div>
        </>
      )}

      {/* User Detail Slide-Over Drawer with Workload Handover & Account History */}
      <DetailDrawer
        open={Boolean(detailUser)}
        onClose={closeDetailDrawer}
        wide
        title={detailUser ? detailUser.fullName : ''}
        subtitle={detailUser ? `${detailUser.role} · ${detailUser.loginId}` : undefined}
        badge={detailUser ? <Badge variant={statusVariant(detailUser.status)}>{detailUser.status}</Badge> : undefined}
        footer={
          detailUser ? (
            <>
              <DemoDataBanner label="UI-USR-03 · WORKLOAD TRACKED" />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {hasPerm('users:update') && (
                  <button type="button" className="btn btn-sm" onClick={() => openEditModal(detailUser)}>
                    <Edit3 size={13} /> Edit Profile
                  </button>
                )}
                {hasPerm('users:update') && detailUser.status !== 'DEACTIVATED' && (
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => openDeactivateModal(detailUser)}>
                    <UserX size={13} /> Deactivate &amp; Handover
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={closeDetailDrawer}>Close</button>
              </div>
            </>
          ) : undefined
        }
      >
        {detailUser && (
          <>
            <div className="form-grid">
              <div><div className="form-label">Login ID</div><code>{detailUser.loginId}</code></div>
              <div><div className="form-label">Role Code</div><code>{detailUser.roleCode}</code></div>
              <div>
                <div className="form-label">Jurisdiction Scope</div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ShieldCheck size={14} style={{ color: 'var(--primary)' }} />
                  <span>{detailUser.scopeLabel} ({detailUser.district})</span>
                </div>
              </div>
              <div>
                <div className="form-label">Last Login (IST)</div>
                {(() => {
                  const rawLastLogin = detailUser.lastLogin?.trim() ?? '';
                  if (rawLastLogin.toLowerCase().startsWith('never')) {
                    return <div>{detailUser.lastLogin}</div>;
                  }
                  const formatted = formatAuditTimestampDisplay(detailUser.lastLogin);
                  return (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>{formatted.displayDateTime}</span>
                      {!formatted.isCanonical && formatted.statusLabel && (
                        <Badge variant="warning">{formatted.statusLabel}</Badge>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div><div className="form-label">Email</div><div>{detailUser.email}</div></div>
              <div><div className="form-label">Mobile</div><div>{detailUser.mobile}</div></div>
            </div>

            <div className="card" style={{ padding: 14, background: 'var(--surface-alt)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 13 }}>Pending Workload Handover Preview (UI-USR-03)</strong>
                <Badge variant={detailPendingTotal > 0 ? 'warning' : 'success'}>
                  {detailPendingTotal} items
                </Badge>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                <div style={{ padding: '8px 10px', borderRadius: 6, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>Complaints</div>
                  <strong>{detailUser.pendingItems.complaints}</strong>
                </div>
                <div style={{ padding: '8px 10px', borderRadius: 6, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>Files</div>
                  <strong>{detailUser.pendingItems.files}</strong>
                </div>
                <div style={{ padding: '8px 10px', borderRadius: 6, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-soft)' }}>Assets</div>
                  <strong>{detailUser.pendingItems.assets}</strong>
                </div>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '4px 0 10px' }}>Account Activity &amp; Audit History</h4>
              {detailUser.accountHistory && detailUser.accountHistory.length > 0 ? (
                <div className="timeline">
                  {detailUser.accountHistory.map((h, idx) => {
                    const formattedAt = formatAuditTimestampDisplay(h.at);
                    return (
                      <div className="timeline-item" key={`${h.at}-${idx}`}>
                        <div style={{ fontWeight: 600, fontSize: 12.5 }}>{h.action} · {h.actor}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{formattedAt.displayDateTime}</span>
                          {!formattedAt.isCanonical && formattedAt.statusLabel && (
                            <Badge variant="warning">{formattedAt.statusLabel}</Badge>
                          )}
                          <span>— {h.remarks}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--text-soft)' }}>No recorded account events in this demo snapshot.</div>
              )}
            </div>
          </>
        )}
      </DetailDrawer>

      {/* Create User Modal with On-Submit FieldError Validation */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create User (Demo — UI-USR-02)"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleCreate}>Create (Simulated)</button>
          </>
        }
      >
        <Notice variant="info">
          No default password is assigned. Production onboarding uses a single-use expiring setup link (<code>SEC-10</code>).
        </Notice>
        <div className="form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="cu-fullname">Full Name *</label>
            <input
              id="cu-fullname"
              className={`input ${createErrors.fullName ? 'input-invalid' : ''}`}
              value={form.fullName}
              onChange={(e) => {
                setForm({ ...form, fullName: e.target.value });
                if (createErrors.fullName) setCreateErrors((p) => ({ ...p, fullName: '' }));
              }}
              aria-invalid={Boolean(createErrors.fullName)}
            />
            <FieldError error={createErrors.fullName} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="cu-loginid">Login ID *</label>
            <input
              id="cu-loginid"
              className={`input ${createErrors.loginId ? 'input-invalid' : ''}`}
              value={form.loginId}
              onChange={(e) => {
                setForm({ ...form, loginId: e.target.value });
                if (createErrors.loginId) setCreateErrors((p) => ({ ...p, loginId: '' }));
              }}
              aria-invalid={Boolean(createErrors.loginId)}
            />
            <FieldError error={createErrors.loginId} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="cu-email">Email *</label>
            <input
              id="cu-email"
              className={`input ${createErrors.email ? 'input-invalid' : ''}`}
              value={form.email}
              onChange={(e) => {
                setForm({ ...form, email: e.target.value });
                if (createErrors.email) setCreateErrors((p) => ({ ...p, email: '' }));
              }}
              aria-invalid={Boolean(createErrors.email)}
            />
            <FieldError error={createErrors.email} />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="cu-role">Role</label>
            <select
              id="cu-role"
              className="select"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
            >
              <option>Society Administrator</option>
              <option>CEO / DRC</option>
              <option>District User</option>
              <option>PACS User</option>
              <option>e-Course User</option>
              <option>Other Authorized User</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="cu-district">District (Master)</label>
            <select
              id="cu-district"
              className="select"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
            >
              {DEMO_DISTRICTS.map((d) => {
                const name = d.name.replace(' (Demo)', '');
                return <option key={d.id} value={name}>{d.name}</option>;
              })}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="cu-org">Organization / PACS (Master)</label>
            <select
              id="cu-org"
              className="select"
              value={form.organization}
              onChange={(e) => setForm({ ...form, organization: e.target.value })}
            >
              {DEMO_SOCIETIES.map((s) => {
                const name = s.name.replace(' (Demo)', '');
                return <option key={s.id} value={name}>{s.name}</option>;
              })}
              {DEMO_PACS.map((p) => (
                <option key={p.id} value={p.name}>{p.name} ({p.district})</option>
              ))}
            </select>
          </div>

          <div className="form-field full">
            <label className="form-label" htmlFor="cu-scope">Jurisdiction Scope Label *</label>
            <input
              id="cu-scope"
              className={`input ${createErrors.scopeLabel ? 'input-invalid' : ''}`}
              placeholder={`${form.district} · ${form.organization}`}
              value={form.scopeLabel}
              onChange={(e) => {
                setForm({ ...form, scopeLabel: e.target.value });
                if (createErrors.scopeLabel) setCreateErrors((p) => ({ ...p, scopeLabel: '' }));
              }}
              aria-invalid={Boolean(createErrors.scopeLabel)}
            />
            <FieldError error={createErrors.scopeLabel} />
          </div>
        </div>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={editUser ? `Edit User — ${editUser.loginId}` : 'Edit User'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditUser(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleSaveEdit}>Save Changes (Demo)</button>
          </>
        }
      >
        {editUser && (
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="eu-fullname">Full Name *</label>
              <input
                id="eu-fullname"
                className={`input ${editErrors.fullName ? 'input-invalid' : ''}`}
                value={editForm.fullName}
                onChange={(e) => {
                  setEditForm({ ...editForm, fullName: e.target.value });
                  if (editErrors.fullName) setEditErrors((p) => ({ ...p, fullName: '' }));
                }}
              />
              <FieldError error={editErrors.fullName} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="eu-email">Email *</label>
              <input
                id="eu-email"
                className={`input ${editErrors.email ? 'input-invalid' : ''}`}
                value={editForm.email}
                onChange={(e) => {
                  setEditForm({ ...editForm, email: e.target.value });
                  if (editErrors.email) setEditErrors((p) => ({ ...p, email: '' }));
                }}
              />
              <FieldError error={editErrors.email} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="eu-mobile">Mobile</label>
              <input
                id="eu-mobile"
                className="input"
                value={editForm.mobile}
                onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="eu-district">District</label>
              <select
                id="eu-district"
                className="select"
                value={editForm.district}
                onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
              >
                <option value="All">All</option>
                {DEMO_DISTRICTS.map((d) => {
                  const name = d.name.replace(' (Demo)', '');
                  return <option key={d.id} value={name}>{d.name}</option>;
                })}
              </select>
            </div>
            <div className="form-field full">
              <label className="form-label" htmlFor="eu-scope">Jurisdiction Scope Label *</label>
              <input
                id="eu-scope"
                className={`input ${editErrors.scopeLabel ? 'input-invalid' : ''}`}
                value={editForm.scopeLabel}
                onChange={(e) => {
                  setEditForm({ ...editForm, scopeLabel: e.target.value });
                  if (editErrors.scopeLabel) setEditErrors((p) => ({ ...p, scopeLabel: '' }));
                }}
              />
              <FieldError error={editErrors.scopeLabel} />
            </div>
          </div>
        )}
      </Modal>

      {/* Deactivation & Handover Modal (UI-USR-03) with On-Submit FieldError */}
      <Modal
        open={Boolean(deactivateUser)}
        onClose={() => setDeactivateUser(null)}
        title="Deactivate User & Handover Pending Items (UI-USR-03)"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDeactivateUser(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={handleDeactivate}>Confirm Deactivation (Demo)</button>
          </>
        }
      >
        {deactivateUser && (
          <>
            <Notice variant="warning">
              <strong>{deactivateUser.fullName}</strong> has <strong>{deactivateUser.pendingItems.complaints}</strong> complaints,{' '}
              <strong>{deactivateUser.pendingItems.files}</strong> files, and <strong>{deactivateUser.pendingItems.assets}</strong> assets pending.
            </Notice>
            <div className="form-field">
              <label className="form-label" htmlFor="du-handover">Handover Pending Items To *</label>
              <select
                id="du-handover"
                className={`select ${deactivateErrors.handoverTo ? 'input-invalid' : ''}`}
                value={handoverTo}
                onChange={(e) => {
                  setHandoverTo(e.target.value);
                  if (deactivateErrors.handoverTo) setDeactivateErrors((p) => ({ ...p, handoverTo: '' }));
                }}
              >
                <option value="">Select active recipient officer...</option>
                {scopedUsers
                  .filter((u) => u.id !== deactivateUser.id && u.status === 'ACTIVE')
                  .map((u) => (
                    <option key={u.id} value={u.id}>{u.fullName} ({u.role})</option>
                  ))}
              </select>
              <FieldError error={deactivateErrors.handoverTo} />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="du-reason">Mandatory Reason *</label>
              <textarea
                id="du-reason"
                className={`textarea ${deactivateErrors.reason ? 'input-invalid' : ''}`}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (deactivateErrors.reason) setDeactivateErrors((p) => ({ ...p, reason: '' }));
                }}
                placeholder="Transfer / retirement / audit instruction..."
                aria-invalid={Boolean(deactivateErrors.reason)}
              />
              <FieldError error={deactivateErrors.reason} />
            </div>
          </>
        )}
      </Modal>
    </>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Users,
  UserCheck,
  UserPlus,
  Lock,
  UserMinus,
  RotateCcw,
  Edit3,
  ShieldCheck,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../AppContext';
import {
  ALL_PERMISSION_CODES,
  OFFICIAL_ROLES,
  OFFICIAL_ROLE_NAMES,
  ROLE_ALLOWED_SCOPES_MAP,
  formatScopeBadge,
} from '../../constants/roles';
import { ApiClientError } from '../../services/apiClient';
import {
  rbacApi,
  type BackendUserDirectoryDto,
  type UpdateUserRbacPayload,
} from '../../services/rbacApi';
import {
  mastersApi,
  type DepartmentDto,
  type DistrictDto,
  type PacsDto,
  type SocietyDto,
} from '../../services/mastersApi';
import { mapBackendScopeToDataScope } from '../../services/authMapper';
import { isScopeEmpty } from '../../utils/rbac';
import type { DataScopeType, RoleKey } from '../../types';
import {
  Badge,
  DetailDrawer,
  EmptyState,
  FieldError,
  KpiCard,
  Modal,
  ModuleStatusBadge,
  Notice,
  PageHeader,
  PaginationBar,
  SkeletonBlock,
  statusVariant,
  useChartTheme,
} from '../../components/UI';
import { ForbiddenPage, NotFoundPage } from '../system/SystemStatePages';
import { formatAuditTimestampDisplay } from '../../utils/dateTime';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

function parseIdList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

export const UsersPage: React.FC = () => {
  const { hasPerm, notify, roleKey, session, isCentralAdmin } = useApp();
  const ct = useChartTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const recordParam = searchParams.get('record')?.trim() || '';

  const [users, setUsers] = useState<BackendUserDirectoryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 10;

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forbiddenError, setForbiddenError] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'LOCKED' | 'DEACTIVATED'>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | RoleKey>('ALL');

  const [detailUser, setDetailUser] = useState<BackendUserDirectoryDto | null>(null);
  const [detailNotFound, setDetailNotFound] = useState(false);

  // RBAC & Scope Update modal (strictly matches PATCH /api/v1/users/:id updateUserRbacBodySchema)
  const [editUser, setEditUser] = useState<BackendUserDirectoryDto | null>(null);
  const [editRoleCode, setEditRoleCode] = useState<RoleKey>('DISTRICT_USER');
  const [editScopeType, setEditScopeType] = useState<DataScopeType>('DISTRICT');
  const [editDistrictId, setEditDistrictId] = useState('');
  const [editSocietyId, setEditSocietyId] = useState('');
  const [editPacsId, setEditPacsId] = useState('');
  const [editDepartmentId, setEditDepartmentId] = useState('');
  const [editDistrictIds, setEditDistrictIds] = useState('');
  const [editSocietyIds, setEditSocietyIds] = useState('');
  const [editPacsIds, setEditPacsIds] = useState('');
  const [editCourseIds, setEditCourseIds] = useState('');
  const [editAllowPerms, setEditAllowPerms] = useState('');
  const [editDenyPerms, setEditDenyPerms] = useState('');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [editSubmitError, setEditSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canUpdateRbac = hasPerm('users:update');
  const canCreateUser = hasPerm('users:create');
  const canChangeStatus = hasPerm('users:change_status');

  // Create User modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createLoginId, setCreateLoginId] = useState('');
  const [createFullName, setCreateFullName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createMobile, setCreateMobile] = useState('');
  const [createRoleCode, setCreateRoleCode] = useState<RoleKey>('DISTRICT_USER');
  const [createScopeType, setCreateScopeType] = useState<DataScopeType>('DISTRICT');
  const [createDistrictId, setCreateDistrictId] = useState('');
  const [createSocietyId, setCreateSocietyId] = useState('');
  const [createPacsId, setCreatePacsId] = useState('');
  const [createDepartmentId, setCreateDepartmentId] = useState('');
  const [createCourseIds, setCreateCourseIds] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createConfirmPassword, setCreateConfirmPassword] = useState('');
  const [createMustChangePassword, setCreateMustChangePassword] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Live master data options for dependent dropdowns (Create User modal)
  const [masterDistricts, setMasterDistricts] = useState<DistrictDto[]>([]);
  const [masterSocieties, setMasterSocieties] = useState<SocietyDto[]>([]);
  const [masterPacs, setMasterPacs] = useState<PacsDto[]>([]);
  const [masterDepartments, setMasterDepartments] = useState<DepartmentDto[]>([]);
  const [mastersLoaded, setMastersLoaded] = useState(false);

  const loadMasterOptions = useCallback(async () => {
    try {
      const [dRes, sRes, pRes, deptRes] = await Promise.all([
        mastersApi.listDistricts({ status: 'ACTIVE', limit: 100 }),
        mastersApi.listSocieties({ status: 'ACTIVE', limit: 100 }),
        mastersApi.listPacs({ status: 'ACTIVE', limit: 100 }),
        mastersApi.listDepartments({ status: 'ACTIVE', limit: 100 }),
      ]);
      setMasterDistricts(dRes.districts);
      setMasterSocieties(sRes.societies);
      setMasterPacs(pRes.pacs);
      setMasterDepartments(deptRes.departments);
      setMastersLoaded(true);
    } catch {
      setMastersLoaded(false);
    }
  }, []);

  // Status Change modal state
  const [statusUser, setStatusUser] = useState<BackendUserDirectoryDto | null>(null);
  const [nextStatus, setNextStatus] = useState<'ACTIVE' | 'LOCKED' | 'DEACTIVATED'>('DEACTIVATED');
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Soft Delete modal state (CENTRAL_ADMIN only)
  const [deleteTarget, setDeleteTarget] = useState<BackendUserDirectoryDto | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openDeleteModal = (target: BackendUserDirectoryDto) => {
    setDeleteTarget(target);
    setDeleteConfirmText('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    if (deleteConfirmText.trim() !== deleteTarget.loginId) {
      setDeleteError(`Please type "${deleteTarget.loginId}" exactly to confirm deletion.`);
      return;
    }
    setDeleteError(null);
    setDeleting(true);
    try {
      await rbacApi.deleteUser(deleteTarget.id, deleteTarget.version);
      const deletedLogin = deleteTarget.loginId;
      if (detailUser?.id === deleteTarget.id) {
        setDetailUser(null);
      }
      setDeleteTarget(null);
      setDeleteConfirmText('');
      notify(`User "${deletedLogin}" has been soft-deleted. Active sessions revoked and audit history retained.`);
      await loadUsers();
    } catch (err) {
      setDeleteError(
        err instanceof ApiClientError ? err.message : 'Unable to delete user account.',
      );
    } finally {
      setDeleting(false);
    }
  };

  const openCreateModal = () => {
    setCreateLoginId('');
    setCreateFullName('');
    setCreateEmail('');
    setCreateMobile('');
    setCreateRoleCode('DISTRICT_USER');
    setCreateScopeType('DISTRICT');
    setCreateDistrictId('');
    setCreateSocietyId('');
    setCreatePacsId('');
    setCreateDepartmentId('');
    setCreateCourseIds('');
    setCreatePassword('');
    setCreateConfirmPassword('');
    setCreateMustChangePassword(true);
    setCreateError(null);
    setCreateOpen(true);
    void loadMasterOptions();
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (createPassword.length < 10 || createPassword.length > 128) {
      setCreateError('Password must be between 10 and 128 characters.');
      return;
    }
    if (createPassword !== createConfirmPassword) {
      setCreateError('Passwords do not match.');
      return;
    }
    if (createScopeType === 'DISTRICT' && !OBJECT_ID_REGEX.test(createDistrictId.trim())) {
      setCreateError('A valid 24-character District ObjectId is required for DISTRICT scope.');
      return;
    }
    if (createScopeType === 'SOCIETY' && !OBJECT_ID_REGEX.test(createSocietyId.trim())) {
      setCreateError('A valid 24-character Society ObjectId is required for SOCIETY scope.');
      return;
    }
    if (createScopeType === 'PACS' && !OBJECT_ID_REGEX.test(createPacsId.trim())) {
      setCreateError('A valid 24-character PACS ObjectId is required for PACS scope.');
      return;
    }
    if (createScopeType === 'DEPARTMENT' && !OBJECT_ID_REGEX.test(createDepartmentId.trim())) {
      setCreateError('A valid 24-character Department ObjectId is required for DEPARTMENT scope.');
      return;
    }
    const parsedCourses = parseIdList(createCourseIds);
    if (createScopeType === 'COURSE_ONLY' && parsedCourses.length === 0) {
      setCreateError('At least one assigned Course ObjectId is required for COURSE_ONLY scope.');
      return;
    }
    setCreating(true);
    try {
      await rbacApi.createUser({
        loginId: createLoginId.trim(),
        fullName: createFullName.trim(),
        ...(createEmail.trim() ? { email: createEmail.trim() } : {}),
        ...(createMobile.trim() ? { mobile: createMobile.trim() } : {}),
        roleCode: createRoleCode,
        scope: {
          type: createScopeType,
          districtId: createDistrictId.trim() || null,
          societyId: createSocietyId.trim() || null,
          pacsId: createPacsId.trim() || null,
          departmentId: createDepartmentId.trim() || null,
          assignedCourseIds: parsedCourses,
        },
        password: createPassword,
        confirmPassword: createConfirmPassword,
        mustChangePassword: createMustChangePassword,
      });
      setCreateOpen(false);
      notify(`User "${createLoginId.trim()}" created successfully.`);
      await loadUsers();
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : 'Unable to create user account.',
      );
    } finally {
      setCreating(false);
    }
  };

  const openStatusModal = (target: BackendUserDirectoryDto) => {
    setStatusUser(target);
    setNextStatus(target.status === 'ACTIVE' ? 'DEACTIVATED' : 'ACTIVE');
    setStatusReason('');
    setStatusError(null);
  };

  const handleStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusUser) return;
    setStatusError(null);
    setUpdatingStatus(true);
    try {
      await rbacApi.updateUserStatus(statusUser.id, {
        status: nextStatus,
        reason: statusReason.trim() || undefined,
        expectedVersion: statusUser.version,
      });
      setStatusUser(null);
      notify(`Updated status for "${statusUser.loginId}" to ${nextStatus}.`);
      await loadUsers();
    } catch (err) {
      setStatusError(
        err instanceof ApiClientError ? err.message : 'Unable to update user status.',
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setForbiddenError(false);
    try {
      const res = await rbacApi.listUsers({
        page,
        limit,
        roleCode: roleFilter !== 'ALL' ? roleFilter : undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        search: searchQuery || undefined,
      });
      setUsers(res.users);
      setTotal(res.meta.total ?? res.users.length);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setForbiddenError(true);
      } else if (err instanceof ApiClientError) {
        setErrorMsg(`${err.message} (${err.code})`);
      } else {
        setErrorMsg('Unable to load user directory from backend.');
      }
      setUsers([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, roleFilter, searchQuery, statusFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (!recordParam) {
      setDetailNotFound(false);
      return;
    }
    if (!OBJECT_ID_REGEX.test(recordParam)) {
      const localMatch = users.find(
        (u) => u.loginId.toLowerCase() === recordParam.toLowerCase(),
      );
      if (localMatch) {
        setDetailUser(localMatch);
        setDetailNotFound(false);
      }
      return;
    }

    let active = true;
    void rbacApi
      .getUserById(recordParam)
      .then((user) => {
        if (!active) return;
        setDetailUser(user);
        setDetailNotFound(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 404) {
          setDetailNotFound(true);
        } else if (err instanceof ApiClientError && err.status === 403) {
          setForbiddenError(true);
        }
      });
    return () => {
      active = false;
    };
  }, [recordParam, users]);

  if (forbiddenError) {
    return <ForbiddenPage />;
  }
  if (recordParam && detailNotFound) {
    return <NotFoundPage recordRef={recordParam} moduleLabel="User Management" moduleListPath="/users" />;
  }

  const activeOnPage = users.filter((u) => u.status === 'ACTIVE').length;
  const lockedOnPage = users.filter((u) => u.status === 'LOCKED').length;
  const deactivatedOnPage = users.filter((u) => u.status === 'DEACTIVATED').length;

  const openRbacModal = (u: BackendUserDirectoryDto) => {
    setEditUser(u);
    setEditRoleCode(u.roleCode);
    setEditScopeType(u.scope.type);
    setEditDistrictId(u.scope.districtId ?? '');
    setEditSocietyId(u.scope.societyId ?? '');
    setEditPacsId(u.scope.pacsId ?? '');
    setEditDepartmentId(u.scope.departmentId ?? '');
    setEditDistrictIds((u.scope.districtIds ?? []).join(', '));
    setEditSocietyIds((u.scope.societyIds ?? []).join(', '));
    setEditPacsIds((u.scope.pacsIds ?? []).join(', '));
    setEditCourseIds((u.scope.assignedCourseIds ?? []).join(', '));
    setEditAllowPerms((u.allowPermissions ?? []).join(', '));
    setEditDenyPerms((u.denyPermissions ?? []).join(', '));
    setEditErrors({});
    setEditSubmitError(null);
  };

  const handleRoleChangeInModal = (nextRole: RoleKey) => {
    setEditRoleCode(nextRole);
    const allowed = ROLE_ALLOWED_SCOPES_MAP[nextRole];
    if (!allowed.includes(editScopeType)) {
      setEditScopeType(allowed[0]);
    }
  };

  const handleSaveRbac = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;

    const errs: Record<string, string> = {};
    const allowedScopes = ROLE_ALLOWED_SCOPES_MAP[editRoleCode];
    if (!allowedScopes.includes(editScopeType)) {
      errs.scopeType = `Scope "${editScopeType}" is not allowed for role ${editRoleCode}.`;
    }

    if (editScopeType === 'DISTRICT' && !OBJECT_ID_REGEX.test(editDistrictId.trim())) {
      errs.districtId = 'DISTRICT scope requires a valid 24-hex ObjectId for districtId.';
    }
    if (editScopeType === 'SOCIETY' && !OBJECT_ID_REGEX.test(editSocietyId.trim())) {
      errs.societyId = 'SOCIETY scope requires a valid 24-hex ObjectId for societyId.';
    }
    if (editScopeType === 'PACS' && !OBJECT_ID_REGEX.test(editPacsId.trim())) {
      errs.pacsId = 'PACS scope requires a valid 24-hex ObjectId for pacsId.';
    }
    if (editScopeType === 'DEPARTMENT' && !OBJECT_ID_REGEX.test(editDepartmentId.trim())) {
      errs.departmentId = 'DEPARTMENT scope requires a valid 24-hex ObjectId for departmentId.';
    }

    const districtIds = parseIdList(editDistrictIds);
    const societyIds = parseIdList(editSocietyIds);
    const pacsIds = parseIdList(editPacsIds);
    const assignedCourseIds = parseIdList(editCourseIds);

    if (editScopeType === 'COURSE_ONLY' && assignedCourseIds.length === 0) {
      errs.courseIds = 'COURSE_ONLY scope requires at least one 24-hex course ObjectId.';
    }
    if (
      editScopeType === 'CUSTOM' &&
      districtIds.length === 0 &&
      societyIds.length === 0 &&
      pacsIds.length === 0
    ) {
      errs.customIds = 'CUSTOM scope requires at least one districtId, societyId, or pacsId.';
    }

    for (const id of [...districtIds, ...societyIds, ...pacsIds, ...assignedCourseIds]) {
      if (!OBJECT_ID_REGEX.test(id)) {
        errs.customIds = `Invalid ObjectId "${id}". All IDs must be 24-character hex ObjectIds.`;
        break;
      }
    }

    const knownSet = new Set<string>(ALL_PERMISSION_CODES);
    const allowList = parseIdList(editAllowPerms);
    const denyList = parseIdList(editDenyPerms);
    const invalidAllow = allowList.find((c) => !knownSet.has(c));
    if (invalidAllow) {
      errs.allowPermissions = `Unknown permission code "${invalidAllow}".`;
    }
    const invalidDeny = denyList.find((c) => !knownSet.has(c));
    if (invalidDeny) {
      errs.denyPermissions = `Unknown permission code "${invalidDeny}".`;
    }

    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }

    const payload: UpdateUserRbacPayload = {
      roleCode: editRoleCode,
      allowPermissions: allowList,
      denyPermissions: denyList,
      scope: {
        type: editScopeType,
        districtId: editDistrictId.trim() || null,
        societyId: editSocietyId.trim() || null,
        pacsId: editPacsId.trim() || null,
        departmentId: editDepartmentId.trim() || null,
        districtIds,
        societyIds,
        pacsIds,
        assignedCourseIds,
      },
      expectedVersion: editUser.version,
    };

    setSaving(true);
    setEditSubmitError(null);
    try {
      const updated = await rbacApi.updateUserRbac(editUser.id, payload);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      if (detailUser?.id === updated.id) {
        setDetailUser(updated);
      }
      setEditUser(null);
      notify(`Updated RBAC role & scope for ${updated.loginId} (v${updated.version}).`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setEditSubmitError(`${err.message} (${err.code})`);
      } else {
        setEditSubmitError('Failed to update user RBAC settings.');
      }
    } finally {
      setSaving(false);
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearchQuery('');
    setStatusFilter('ALL');
    setRoleFilter('ALL');
    setPage(1);
  };

  const closeDetailDrawer = () => {
    setDetailUser(null);
    if (recordParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('record');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <>
      <PageHeader
        title="User Directory & Authorization"
        subtitle="Live MongoDB Atlas directory — create, inspect, update role/scope, and manage account status"
        actions={
          <div className="quick-actions">
            <ModuleStatusBadge status={errorMsg ? 'UNAVAILABLE' : 'LIVE'} />
            <button type="button" className="btn btn-sm" onClick={() => void loadUsers()} disabled={loading}>
              <RefreshCw size={14} /> Refresh
            </button>
            {canCreateUser && (
              <button type="button" className="btn btn-sm btn-primary" onClick={openCreateModal}>
                <UserPlus size={14} /> Create User
              </button>
            )}
          </div>
        }
      />

      <Notice variant="info">
        <div>
          <strong>Live Endpoints Connected:</strong> Listing (<code>GET /api/v1/users</code>), creation (<code>POST /api/v1/users</code>), role/scope updates (<code>PATCH /api/v1/users/:id</code>), and status transitions (<code>PATCH /api/v1/users/:id/status</code>) are wired directly to MongoDB Atlas with Argon2id+pepper hashing and append-only audit logging.
        </div>
      </Notice>

      {errorMsg && (
        <Notice variant="danger">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', width: '100%' }}>
            <span><strong>Failed to load users:</strong> {errorMsg}</span>
            <button type="button" className="btn btn-sm" onClick={() => void loadUsers()}>Retry</button>
          </div>
        </Notice>
      )}

      {loading ? (
        <>
          <div className="kpi-grid cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="card"><SkeletonBlock rows={2} /></div>
            ))}
          </div>
          <div className="card"><SkeletonBlock rows={6} /></div>
        </>
      ) : (
        <>
          <div className="kpi-grid cols-4">
            <KpiCard
              label="Total Scoped Users"
              value={total}
              meta="Returned by MongoDB Atlas"
              icon={<Users size={18} />}
              accent={ct.teal}
              active={statusFilter === 'ALL'}
              onClick={() => { setStatusFilter('ALL'); setPage(1); }}
            />
            <KpiCard
              label="Active (Current Page)"
              value={activeOnPage}
              meta="Click to filter ACTIVE"
              icon={<UserCheck size={18} />}
              accent={ct.emerald}
              active={statusFilter === 'ACTIVE'}
              onClick={() => { setStatusFilter('ACTIVE'); setPage(1); }}
            />
            <KpiCard
              label="Locked (Current Page)"
              value={lockedOnPage}
              meta="Click to filter LOCKED"
              icon={<Lock size={18} />}
              accent={ct.warning}
              active={statusFilter === 'LOCKED'}
              onClick={() => { setStatusFilter('LOCKED'); setPage(1); }}
            />
            <KpiCard
              label="Deactivated (Current Page)"
              value={deactivatedOnPage}
              meta="Click to filter DEACTIVATED"
              icon={<UserMinus size={18} />}
              accent={ct.neutral}
              active={statusFilter === 'DEACTIVATED'}
              onClick={() => { setStatusFilter('DEACTIVATED'); setPage(1); }}
            />
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Scoped User Roster ({total})</h3>
                <div style={{ fontSize: 12, color: 'var(--text-soft)', marginTop: 2 }}>
                  {roleKey === 'CEO_DRC'
                    ? 'CEO_DRC has users:view (permission overrides omitted per PRM-07; users:update not granted)'
                    : 'Click Details to inspect user metadata and scope'}
                </div>
              </div>
            </div>

            <form
              className="filter-bar"
              style={{ marginBottom: 14 }}
              onSubmit={(e) => {
                e.preventDefault();
                setSearchQuery(searchInput.trim());
                setPage(1);
              }}
            >
              <input
                className="input"
                placeholder="Search loginId or fullName..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                style={{ minWidth: 210, flex: 1, maxWidth: 300 }}
              />
              <button type="submit" className="btn btn-sm">Search</button>
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }}
                aria-label="Filter by status"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="LOCKED">LOCKED</option>
                <option value="DEACTIVATED">DEACTIVATED</option>
              </select>
              <select
                className="select"
                value={roleFilter}
                onChange={(e) => { setRoleFilter(e.target.value as typeof roleFilter); setPage(1); }}
                aria-label="Filter by role"
              >
                <option value="ALL">All Roles</option>
                {OFFICIAL_ROLES.map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
              {(searchQuery || searchInput || statusFilter !== 'ALL' || roleFilter !== 'ALL') && (
                <button type="button" className="btn btn-sm" onClick={resetFilters}>
                  <RotateCcw size={13} /> Clear
                </button>
              )}
            </form>

            {users.length === 0 ? (
              <EmptyState
                title="No users found in authorized scope"
                description="No records matched the current query or your backend organizational scope."
                action={
                  (searchQuery || statusFilter !== 'ALL' || roleFilter !== 'ALL') ? (
                    <button type="button" className="btn btn-sm" onClick={resetFilters}>Clear Filters</button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="desktop-table-wrap table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Login ID</th>
                        <th>Role</th>
                        <th>Scope</th>
                        <th>Last Login</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => {
                        const mappedScope = mapBackendScopeToDataScope(u.scope, u);
                        const lastLoginDisplay = u.lastLoginAt
                          ? formatAuditTimestampDisplay(u.lastLoginAt).displayDateTime
                          : 'Never';
                        return (
                          <tr key={u.id}>
                            <td>
                              <strong>{u.fullName}</strong>
                              {u.email && (
                                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</div>
                              )}
                            </td>
                            <td><code>{u.loginId}</code></td>
                            <td>
                              <div><code>{u.roleCode}</code></div>
                              <div style={{ fontSize: 11.5, color: 'var(--text-soft)' }}>
                                {OFFICIAL_ROLE_NAMES[u.roleCode]}
                              </div>
                            </td>
                            <td>
                              <div>{formatScopeBadge(mappedScope)}</div>
                              {isScopeEmpty(mappedScope) && (
                                <div style={{ marginTop: 4 }}>
                                  <Badge variant="warning">SCOPE MISSING</Badge>
                                </div>
                              )}
                            </td>
                            <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{lastLoginDisplay}</td>
                            <td><Badge variant={statusVariant(u.status)}>{u.status}</Badge></td>
                            <td>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                <button type="button" className="btn btn-sm" onClick={() => setDetailUser(u)}>
                                  Details
                                </button>
                                {canUpdateRbac && (
                                  <button type="button" className="btn btn-sm" onClick={() => openRbacModal(u)}>
                                    <Edit3 size={13} /> Role &amp; Scope
                                  </button>
                                )}
                                {canChangeStatus && (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => openStatusModal(u)}
                                    disabled={session?.userId === u.id && u.status === 'ACTIVE'}
                                    title={
                                      session?.userId === u.id && u.status === 'ACTIVE'
                                        ? 'You cannot deactivate your own active account'
                                        : 'Change account status'
                                    }
                                  >
                                    <UserMinus size={13} /> {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                                  </button>
                                )}
                                {isCentralAdmin && (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                                    onClick={() => openDeleteModal(u)}
                                    disabled={session?.userId === u.id}
                                    title={
                                      session?.userId === u.id
                                        ? 'You cannot delete your own active Central Admin account'
                                        : 'Soft-delete user account'
                                    }
                                  >
                                    <Trash2 size={13} /> Delete
                                  </button>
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
                  {users.map((u) => {
                    const mappedScope = mapBackendScopeToDataScope(u.scope, u);
                    return (
                      <div className="mobile-data-card" key={u.id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{u.fullName}</strong>
                          <Badge variant={statusVariant(u.status)}>{u.status}</Badge>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          <code>{u.loginId}</code> · <code>{u.roleCode}</code>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
                          {formatScopeBadge(mappedScope)}
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-sm" onClick={() => setDetailUser(u)}>
                            Details
                          </button>
                          {canUpdateRbac && (
                            <button type="button" className="btn btn-sm" onClick={() => openRbacModal(u)}>
                              <Edit3 size={13} /> Role &amp; Scope
                            </button>
                          )}
                          {isCentralAdmin && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                              onClick={() => openDeleteModal(u)}
                              disabled={session?.userId === u.id}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <PaginationBar page={page} pageSize={limit} total={total} onPageChange={setPage} />
              </>
            )}
          </div>
        </>
      )}

      <DetailDrawer
        open={Boolean(detailUser)}
        onClose={closeDetailDrawer}
        title={detailUser?.fullName ?? 'User Details'}
        subtitle={detailUser ? `${detailUser.loginId} · v${detailUser.version}` : undefined}
        badge={detailUser ? <Badge variant={statusVariant(detailUser.status)}>{detailUser.status}</Badge> : undefined}
        footer={
          detailUser ? (
            <>
              <button type="button" className="btn" onClick={closeDetailDrawer}>Close</button>
              {canUpdateRbac && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const target = detailUser;
                    closeDetailDrawer();
                    openRbacModal(target);
                  }}
                >
                  <ShieldCheck size={14} /> Update Role &amp; Scope
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {detailUser && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: 6 }}>
                Identity &amp; Role
              </div>
              <div style={{ display: 'grid', gap: 5, fontSize: 13 }}>
                <div><strong>User ID:</strong> <code>{detailUser.id}</code></div>
                <div><strong>Login ID:</strong> <code>{detailUser.loginId}</code></div>
                <div><strong>Role:</strong> <code>{detailUser.roleCode}</code> ({OFFICIAL_ROLE_NAMES[detailUser.roleCode]})</div>
                <div><strong>Version:</strong> <code>v{detailUser.version}</code></div>
                {detailUser.email && <div><strong>Email:</strong> {detailUser.email}</div>}
                {detailUser.mobile && <div><strong>Mobile:</strong> {detailUser.mobile}</div>}
              </div>
            </div>

            <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: 6 }}>
                Backend Scope
              </div>
              <div style={{ display: 'grid', gap: 5, fontSize: 13 }}>
                <div><strong>Type:</strong> <code>{detailUser.scope.type}</code></div>
                {detailUser.scope.districtId && <div><strong>districtId:</strong> <code>{detailUser.scope.districtId}</code></div>}
                {detailUser.scope.societyId && <div><strong>societyId:</strong> <code>{detailUser.scope.societyId}</code></div>}
                {detailUser.scope.pacsId && <div><strong>pacsId:</strong> <code>{detailUser.scope.pacsId}</code></div>}
                {detailUser.scope.departmentId && <div><strong>departmentId:</strong> <code>{detailUser.scope.departmentId}</code></div>}
                {detailUser.scope.districtIds.length > 0 && (
                  <div><strong>districtIds:</strong> <code>{detailUser.scope.districtIds.join(', ')}</code></div>
                )}
                {detailUser.scope.societyIds.length > 0 && (
                  <div><strong>societyIds:</strong> <code>{detailUser.scope.societyIds.join(', ')}</code></div>
                )}
                {detailUser.scope.pacsIds.length > 0 && (
                  <div><strong>pacsIds:</strong> <code>{detailUser.scope.pacsIds.join(', ')}</code></div>
                )}
                {detailUser.scope.assignedCourseIds.length > 0 && (
                  <div><strong>assignedCourseIds:</strong> <code>{detailUser.scope.assignedCourseIds.join(', ')}</code></div>
                )}
              </div>
            </div>

            {detailUser.allowPermissions !== undefined && (
              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-alt)' }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-soft)', marginBottom: 6 }}>
                  Permission Overrides
                </div>
                <div style={{ fontSize: 12.5, display: 'grid', gap: 6 }}>
                  <div>
                    <strong>Allow:</strong>{' '}
                    {detailUser.allowPermissions.length > 0 ? detailUser.allowPermissions.join(', ') : 'None'}
                  </div>
                  <div>
                    <strong>Deny:</strong>{' '}
                    {detailUser.denyPermissions?.length ? detailUser.denyPermissions.join(', ') : 'None'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </DetailDrawer>

      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={`Update Role & Scope — ${editUser?.loginId ?? ''}`}
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditUser(null)} disabled={saving}>
              Cancel
            </button>
            <button type="submit" form="user-rbac-form" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : `Save RBAC (If-Match v${editUser?.version ?? 1})`}
            </button>
          </>
        }
      >
        {editUser && (
          <form id="user-rbac-form" onSubmit={(e) => void handleSaveRbac(e)} className="form-grid" noValidate>
            {editSubmitError && (
              <div className="form-field full">
                <Notice variant="danger">{editSubmitError}</Notice>
              </div>
            )}

            <div className="form-field">
              <label className="form-label" htmlFor="rbac-role">Assigned Role</label>
              <select
                id="rbac-role"
                className="select"
                value={editRoleCode}
                onChange={(e) => handleRoleChangeInModal(e.target.value as RoleKey)}
                disabled={saving}
              >
                {OFFICIAL_ROLES.map((code) => (
                  <option key={code} value={code}>
                    {code} — {OFFICIAL_ROLE_NAMES[code]}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="rbac-scope-type">Scope Type</label>
              <select
                id="rbac-scope-type"
                className={`select ${editErrors.scopeType ? 'input-invalid' : ''}`}
                value={editScopeType}
                onChange={(e) => setEditScopeType(e.target.value as DataScopeType)}
                disabled={saving}
              >
                {ROLE_ALLOWED_SCOPES_MAP[editRoleCode].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              <FieldError error={editErrors.scopeType} />
            </div>

            {(editScopeType === 'DISTRICT' || editScopeType === 'DEPARTMENT') && (
              <div className="form-field">
                <label className="form-label" htmlFor="rbac-district-id">districtId (24-hex ObjectId)</label>
                <input
                  id="rbac-district-id"
                  className={`input ${editErrors.districtId ? 'input-invalid' : ''}`}
                  value={editDistrictId}
                  onChange={(e) => setEditDistrictId(e.target.value)}
                  placeholder="24-char ObjectId"
                  disabled={saving}
                />
                <FieldError error={editErrors.districtId} />
              </div>
            )}

            {editScopeType === 'SOCIETY' && (
              <div className="form-field">
                <label className="form-label" htmlFor="rbac-society-id">societyId (24-hex ObjectId)</label>
                <input
                  id="rbac-society-id"
                  className={`input ${editErrors.societyId ? 'input-invalid' : ''}`}
                  value={editSocietyId}
                  onChange={(e) => setEditSocietyId(e.target.value)}
                  placeholder="24-char ObjectId"
                  disabled={saving}
                />
                <FieldError error={editErrors.societyId} />
              </div>
            )}

            {editScopeType === 'PACS' && (
              <div className="form-field">
                <label className="form-label" htmlFor="rbac-pacs-id">pacsId (24-hex ObjectId)</label>
                <input
                  id="rbac-pacs-id"
                  className={`input ${editErrors.pacsId ? 'input-invalid' : ''}`}
                  value={editPacsId}
                  onChange={(e) => setEditPacsId(e.target.value)}
                  placeholder="24-char ObjectId"
                  disabled={saving}
                />
                <FieldError error={editErrors.pacsId} />
              </div>
            )}

            {editScopeType === 'DEPARTMENT' && (
              <div className="form-field">
                <label className="form-label" htmlFor="rbac-dept-id">departmentId (24-hex ObjectId)</label>
                <input
                  id="rbac-dept-id"
                  className={`input ${editErrors.departmentId ? 'input-invalid' : ''}`}
                  value={editDepartmentId}
                  onChange={(e) => setEditDepartmentId(e.target.value)}
                  placeholder="24-char ObjectId"
                  disabled={saving}
                />
                <FieldError error={editErrors.departmentId} />
              </div>
            )}

            {editScopeType === 'CUSTOM' && (
              <>
                <div className="form-field">
                  <label className="form-label" htmlFor="rbac-district-ids">districtIds (comma-separated ObjectIds)</label>
                  <input
                    id="rbac-district-ids"
                    className={`input ${editErrors.customIds ? 'input-invalid' : ''}`}
                    value={editDistrictIds}
                    onChange={(e) => setEditDistrictIds(e.target.value)}
                    disabled={saving}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="rbac-society-ids">societyIds (comma-separated ObjectIds)</label>
                  <input
                    id="rbac-society-ids"
                    className={`input ${editErrors.customIds ? 'input-invalid' : ''}`}
                    value={editSocietyIds}
                    onChange={(e) => setEditSocietyIds(e.target.value)}
                    disabled={saving}
                  />
                </div>
                <div className="form-field full">
                  <label className="form-label" htmlFor="rbac-pacs-ids">pacsIds (comma-separated ObjectIds)</label>
                  <input
                    id="rbac-pacs-ids"
                    className={`input ${editErrors.customIds ? 'input-invalid' : ''}`}
                    value={editPacsIds}
                    onChange={(e) => setEditPacsIds(e.target.value)}
                    disabled={saving}
                  />
                  <FieldError error={editErrors.customIds} />
                </div>
              </>
            )}

            {editScopeType === 'COURSE_ONLY' && (
              <div className="form-field full">
                <label className="form-label" htmlFor="rbac-course-ids">assignedCourseIds (comma-separated ObjectIds)</label>
                <input
                  id="rbac-course-ids"
                  className={`input ${editErrors.courseIds ? 'input-invalid' : ''}`}
                  value={editCourseIds}
                  onChange={(e) => setEditCourseIds(e.target.value)}
                  disabled={saving}
                />
                <FieldError error={editErrors.courseIds} />
              </div>
            )}

            <div className="form-field full">
              <label className="form-label" htmlFor="rbac-allow">allowPermissions (comma-separated codes)</label>
              <input
                id="rbac-allow"
                className={`input ${editErrors.allowPermissions ? 'input-invalid' : ''}`}
                value={editAllowPerms}
                onChange={(e) => setEditAllowPerms(e.target.value)}
                placeholder="e.g. assets:view, files:view"
                disabled={saving}
              />
              <FieldError error={editErrors.allowPermissions} />
            </div>

            <div className="form-field full">
              <label className="form-label" htmlFor="rbac-deny">denyPermissions (comma-separated codes)</label>
              <input
                id="rbac-deny"
                className={`input ${editErrors.denyPermissions ? 'input-invalid' : ''}`}
                value={editDenyPerms}
                onChange={(e) => setEditDenyPerms(e.target.value)}
                placeholder="e.g. reports:export"
                disabled={saving}
              />
              <FieldError error={editErrors.denyPermissions} />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="Create New User Account"
        wide
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </button>
            <button type="submit" form="create-user-form" className="btn btn-primary" disabled={creating}>
              {creating ? 'Creating...' : 'Create User'}
            </button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={handleCreateSubmit} className="form-grid">
          {createError && (
            <div className="form-field full">
              <Notice variant="danger">{createError}</Notice>
            </div>
          )}
          <div className="form-field">
            <label className="form-label" htmlFor="create-fullname">Full Name *</label>
            <input id="create-fullname" className="input" required value={createFullName} onChange={(e) => setCreateFullName(e.target.value)} disabled={creating} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="create-loginid">Login ID *</label>
            <input id="create-loginid" className="input" required value={createLoginId} onChange={(e) => setCreateLoginId(e.target.value)} placeholder="Normalized lowercase, no spaces" disabled={creating} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="create-email">Email</label>
            <input id="create-email" type="email" className="input" value={createEmail} onChange={(e) => setCreateEmail(e.target.value)} disabled={creating} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="create-mobile">Mobile</label>
            <input id="create-mobile" className="input" value={createMobile} onChange={(e) => setCreateMobile(e.target.value)} disabled={creating} />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="create-role">Official Role *</label>
            <select
              id="create-role"
              className="select"
              value={createRoleCode}
              onChange={(e) => {
                const nextRole = e.target.value as RoleKey;
                setCreateRoleCode(nextRole);
                const allowed = ROLE_ALLOWED_SCOPES_MAP[nextRole] ?? ['ALL'];
                if (!allowed.includes(createScopeType)) {
                  setCreateScopeType(allowed[0]);
                }
              }}
              disabled={creating}
            >
              {OFFICIAL_ROLES.map((code) => (
                <option key={code} value={code}>{code} — {OFFICIAL_ROLE_NAMES[code]}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="create-scope-type">Authorized Scope Type *</label>
            <select
              id="create-scope-type"
              className="select"
              value={createScopeType}
              onChange={(e) => setCreateScopeType(e.target.value as DataScopeType)}
              disabled={creating}
            >
              {(ROLE_ALLOWED_SCOPES_MAP[createRoleCode] ?? ['ALL']).map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          {(createScopeType === 'DISTRICT' || createScopeType === 'SOCIETY' || createScopeType === 'PACS' || createScopeType === 'CUSTOM') && (
            <div className="form-field">
              <label className="form-label" htmlFor="create-district">
                District{createScopeType === 'DISTRICT' || createScopeType === 'SOCIETY' || createScopeType === 'PACS' ? ' *' : ''}
              </label>
              <select
                id="create-district"
                className="select"
                required={createScopeType === 'DISTRICT'}
                value={createDistrictId}
                onChange={(e) => {
                  setCreateDistrictId(e.target.value);
                  setCreateSocietyId('');
                  setCreatePacsId('');
                }}
                disabled={creating}
              >
                <option value="">
                  {!mastersLoaded
                    ? 'Loading districts...'
                    : masterDistricts.length === 0
                      ? 'No active districts — add in Settings > Master Registries'
                      : 'Select district...'}
                </option>
                {masterDistricts.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
          )}
          {(createScopeType === 'SOCIETY' || createScopeType === 'PACS' || createScopeType === 'CUSTOM') && (
            <div className="form-field">
              <label className="form-label" htmlFor="create-society">
                Society{createScopeType === 'SOCIETY' || createScopeType === 'PACS' ? ' *' : ''}
              </label>
              <select
                id="create-society"
                className="select"
                required={createScopeType === 'SOCIETY'}
                value={createSocietyId}
                onChange={(e) => {
                  setCreateSocietyId(e.target.value);
                  setCreatePacsId('');
                }}
                disabled={creating || (createScopeType === 'PACS' && !createDistrictId)}
              >
                <option value="">
                  {createScopeType === 'PACS' && !createDistrictId
                    ? 'Select district first...'
                    : masterSocieties.filter((s) => !createDistrictId || s.districtId === createDistrictId).length === 0
                      ? 'No active societies in selected district'
                      : 'Select society...'}
                </option>
                {masterSocieties
                  .filter((s) => !createDistrictId || s.districtId === createDistrictId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                  ))}
              </select>
            </div>
          )}
          {(createScopeType === 'PACS' || createScopeType === 'CUSTOM') && (
            <div className="form-field">
              <label className="form-label" htmlFor="create-pacs">
                PACS{createScopeType === 'PACS' ? ' *' : ''}
              </label>
              <select
                id="create-pacs"
                className="select"
                required={createScopeType === 'PACS'}
                value={createPacsId}
                onChange={(e) => setCreatePacsId(e.target.value)}
                disabled={creating || (createScopeType === 'PACS' && !createSocietyId)}
              >
                <option value="">
                  {createScopeType === 'PACS' && !createSocietyId
                    ? 'Select society first...'
                    : masterPacs.filter((p) => !createSocietyId || p.societyId === createSocietyId).length === 0
                      ? 'No active PACS in selected society'
                      : 'Select PACS...'}
                </option>
                {masterPacs
                  .filter((p) => !createSocietyId || p.societyId === createSocietyId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                  ))}
              </select>
            </div>
          )}
          {createScopeType === 'DEPARTMENT' && (
            <div className="form-field">
              <label className="form-label" htmlFor="create-dept">Department *</label>
              <select
                id="create-dept"
                className="select"
                required
                value={createDepartmentId}
                onChange={(e) => setCreateDepartmentId(e.target.value)}
                disabled={creating}
              >
                <option value="">
                  {masterDepartments.length === 0
                    ? 'No active departments — add in Settings > Master Registries'
                    : 'Select department...'}
                </option>
                {masterDepartments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
          )}
          {createScopeType === 'COURSE_ONLY' && (
            <div className="form-field full">
              <label className="form-label" htmlFor="create-courses">Assigned Course IDs (comma-separated ObjectIds) *</label>
              <input id="create-courses" className="input" required value={createCourseIds} onChange={(e) => setCreateCourseIds(e.target.value)} disabled={creating} />
            </div>
          )}
          <div className="form-field">
            <label className="form-label" htmlFor="create-password">Initial Password (10–128 chars) *</label>
            <input id="create-password" type="password" className="input" required minLength={10} maxLength={128} value={createPassword} onChange={(e) => setCreatePassword(e.target.value)} disabled={creating} autoComplete="new-password" />
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="create-confirm">Confirm Password *</label>
            <input id="create-confirm" type="password" className="input" required minLength={10} maxLength={128} value={createConfirmPassword} onChange={(e) => setCreateConfirmPassword(e.target.value)} disabled={creating} autoComplete="new-password" />
          </div>
          <div className="form-field full">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={createMustChangePassword} onChange={(e) => setCreateMustChangePassword(e.target.checked)} disabled={creating} />
              <span><strong>Require password change at first login</strong> (recommended; uncheck only if approved by provisioning policy)</span>
            </label>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(statusUser)}
        onClose={() => !updatingStatus && setStatusUser(null)}
        title={statusUser ? `Change Status — ${statusUser.loginId}` : 'Change Status'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setStatusUser(null)} disabled={updatingStatus}>
              Cancel
            </button>
            <button type="submit" form="status-user-form" className="btn btn-primary" disabled={updatingStatus}>
              {updatingStatus ? 'Updating...' : 'Confirm Status Change'}
            </button>
          </>
        }
      >
        {statusUser && (
          <form id="status-user-form" onSubmit={handleStatusSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {statusError && <Notice variant="danger">{statusError}</Notice>}
            <Notice variant="warning">
              Deactivating or locking an account immediately revokes all active sessions and increments <code>tokenVersion</code>.
            </Notice>
            <label className="form-field">
              <span className="form-label">New Status</span>
              <select className="select" value={nextStatus} onChange={(e) => setNextStatus(e.target.value as typeof nextStatus)} disabled={updatingStatus}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="DEACTIVATED">DEACTIVATED</option>
                <option value="LOCKED">LOCKED</option>
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Reason (recorded in audit log)</span>
              <input className="input" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} maxLength={300} placeholder="Optional administrative remark" disabled={updatingStatus} />
            </label>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title={deleteTarget ? `Soft-Delete User — ${deleteTarget.loginId}` : 'Delete User'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </button>
            <button
              type="submit"
              form="delete-user-form"
              className="btn btn-primary"
              style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
              disabled={deleting || deleteConfirmText.trim() !== (deleteTarget?.loginId ?? '')}
            >
              {deleting ? 'Deleting...' : 'Confirm Soft Delete'}
            </button>
          </>
        }
      >
        {deleteTarget && (
          <form id="delete-user-form" onSubmit={(e) => void handleConfirmDelete(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {deleteError && <Notice variant="danger">{deleteError}</Notice>}
            <Notice variant="warning">
              <div>
                <strong>Account to be soft-deleted:</strong> <code>{deleteTarget.loginId}</code> ({deleteTarget.roleCode})
                <p style={{ margin: '6px 0 0', fontSize: 12.5 }}>
                  This user will immediately lose access, all active sessions will be revoked, and the account will be hidden from User Management lists. Their immutable audit logs and historical references will be retained.
                </p>
              </div>
            </Notice>
            <label className="form-field">
              <span className="form-label">
                Type <code>{deleteTarget.loginId}</code> to confirm *
              </span>
              <input
                className="input"
                autoComplete="off"
                placeholder={deleteTarget.loginId}
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  setDeleteError(null);
                }}
                disabled={deleting}
              />
            </label>
          </form>
        )}
      </Modal>
    </>
  );
};

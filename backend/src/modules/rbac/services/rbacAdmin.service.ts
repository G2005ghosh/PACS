import { Types, type ClientSession, type Connection } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import {
  AppError,
  ConflictError,
  ErrorCode,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../../shared/errors.js';
import type { AuthenticatedPrincipal, OfficialRole, UserScope } from '../../../types/auth.js';
import type {
  PermissionDto,
  RbacContext,
  ResolvedUserScope,
  RoleDto,
  UserDirectoryDto,
} from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { SESSION_REVOKE_REASONS } from '../../auth/constants.js';
import { toUserScope, type UserRecord } from '../../auth/models/user.model.js';
import type {
  AppendAuthAuditInput,
  AuthAuditRepository,
} from '../../auth/repositories/authAudit.repository.js';
import type { SessionRepository } from '../../auth/repositories/session.repository.js';
import type { RbacCache } from '../cache/rbacCache.js';
import {
  DEFAULT_PAGE_SIZE,
  isKnownPermissionCode,
  isOfficialRole,
  isRoleScopeAllowed,
  isStrictObjectId,
  MAX_PAGE_SIZE,
  PERMISSION_CATALOG,
  RBAC_AUDIT_ACTIONS,
} from '../constants.js';
import { toPermissionDto, toRoleDto, type RbacConnectionProvider } from '../models/index.js';
import type { DepartmentRepository } from '../repositories/department.repository.js';
import type { PermissionRepository } from '../repositories/permission.repository.js';
import type { PolicyVersionRepository } from '../repositories/policyVersion.repository.js';
import type { RbacUserRepository } from '../repositories/rbacUser.repository.js';
import type { RoleRepository } from '../repositories/role.repository.js';
import { getUserDirectoryProjection } from '../scope/scopeFilterBuilder.js';
import type { ScopedModelLike, ScopeService } from '../scope/scopeService.js';
import type {
  CreateRoleBodyInput,
  ListPermissionsQueryInput,
  ListRolesQueryInput,
  ListUsersQueryInput,
  UpdateRoleBodyInput,
  UpdateUserRbacBodyInput,
} from '../validators/rbac.schemas.js';

export interface RbacRequestContext {
  requestId: string;
  ipAddress: string;
  userAgent: string;
}

export interface RbacAdminActorContext {
  actor: AuthenticatedPrincipal;
  actorRbac: RbacContext;
  actorScope: ResolvedUserScope;
  scopeFilter: Record<string, unknown>;
  requestContext: RbacRequestContext;
}

export interface RbacPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  [key: string]: unknown;
}

export interface ListRolesResult {
  roles: RoleDto[];
  meta: RbacPaginationMeta;
}

export interface ListUsersResult {
  users: UserDirectoryDto[];
  meta: RbacPaginationMeta;
}

export interface CreateRoleCommand extends RbacAdminActorContext {
  body: CreateRoleBodyInput;
}

export interface UpdateRoleCommand extends RbacAdminActorContext {
  roleId: string;
  body: UpdateRoleBodyInput & { code?: unknown };
  ifMatchHeader?: string | string[] | undefined;
}

export interface UpdateUserRoleAndScopeCommand extends RbacAdminActorContext {
  targetUserId: string;
  body: UpdateUserRbacBodyInput & { status?: unknown; roleId?: unknown };
  ifMatchHeader?: string | string[] | undefined;
}

export interface RbacAdminServiceDeps {
  permissionRepository: Pick<PermissionRepository, 'findAll' | 'findByCodes'>;
  roleRepository: Pick<
    RoleRepository,
    | 'findAll'
    | 'findById'
    | 'findByCode'
    | 'findActiveByCode'
    | 'createRole'
    | 'updateRoleWithVersion'
  >;
  departmentRepository: Pick<DepartmentRepository, 'findActiveById'>;
  rbacUserRepository: Pick<
    RbacUserRepository,
    'getUserModel' | 'findActiveById' | 'updateRoleAndScopeWithVersion'
  >;
  policyVersionRepository: Pick<PolicyVersionRepository, 'bumpPolicyVersion'>;
  sessionRepository: Pick<SessionRepository, 'revokeAllByUserId'>;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  scopeService: Pick<ScopeService, 'scopedFind' | 'scopedCount' | 'scopedFindByIdOrForbid'>;
  rbacCache?: Pick<RbacCache, 'bumpPolicyVersion' | 'invalidateUser'>;
  getDatabaseConnection?: RbacConnectionProvider;
  logger: AppLogger;
  now?: () => Date;
}

export interface RbacAdminService {
  listPermissions(query?: ListPermissionsQueryInput): Promise<PermissionDto[]>;
  listRoles(ctx: RbacAdminActorContext, query?: ListRolesQueryInput): Promise<ListRolesResult>;
  getRoleById(ctx: RbacAdminActorContext, roleId: string): Promise<RoleDto>;
  createRole(cmd: CreateRoleCommand): Promise<RoleDto>;
  updateRole(cmd: UpdateRoleCommand): Promise<RoleDto>;
  listUsers(ctx: RbacAdminActorContext, query?: ListUsersQueryInput): Promise<ListUsersResult>;
  getUserById(ctx: RbacAdminActorContext, targetUserId: string): Promise<UserDirectoryDto>;
  updateUserRoleAndScope(cmd: UpdateUserRoleAndScopeCommand): Promise<UserDirectoryDto>;
}

const IF_MATCH_VERSION_REGEX = /^(?:W\/)?"?(?:v)?([1-9]\d*)"?$/i;

function isUnsupportedTransactionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const candidate = err as { code?: unknown; codeName?: unknown; message?: unknown };
  if (candidate.code === 20 || candidate.codeName === 'IllegalOperation') {
    return true;
  }
  if (typeof candidate.message === 'string') {
    const msg = candidate.message.toLowerCase();
    return (
      msg.includes('transaction numbers are only allowed on a replica set') ||
      msg.includes('transactions are not supported')
    );
  }
  return false;
}

function wrapUnexpectedDbError(logger: AppLogger, operation: string, err: unknown): never {
  if (err instanceof AppError || isUnsupportedTransactionError(err)) {
    throw err;
  }
  logger.error(
    {
      operation,
      err: sanitizeErrorForLog(err),
    },
    'Database operation failed in RBAC admin service; failing closed',
  );
  throw new ServiceUnavailableError(
    'RBAC administration service is unavailable',
    ErrorCode.SERVICE_UNAVAILABLE,
  );
}

function parseIfMatchVersion(headerValue: string | string[] | undefined): number | undefined {
  if (headerValue === undefined) {
    return undefined;
  }
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw !== 'string') {
    throw new ValidationError('Invalid If-Match header format', [
      { field: 'If-Match', message: 'If-Match must be formatted as "v<version>" or "<version>"' },
    ]);
  }
  const trimmed = raw.trim();
  const match = IF_MATCH_VERSION_REGEX.exec(trimmed);
  if (match === null || match[1] === undefined) {
    throw new ValidationError('Invalid If-Match header format', [
      { field: 'If-Match', message: 'If-Match must be formatted as "v<version>" or "<version>"' },
    ]);
  }
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ValidationError('Invalid If-Match version number', [
      { field: 'If-Match', message: 'Version must be a positive integer' },
    ]);
  }
  return parsed;
}

function resolveExpectedVersion(
  bodyVersion: number | undefined,
  ifMatchHeader: string | string[] | undefined,
): number {
  const headerVersion = parseIfMatchVersion(ifMatchHeader);

  if (bodyVersion !== undefined && headerVersion !== undefined && bodyVersion !== headerVersion) {
    throw new ValidationError('Conflicting expectedVersion and If-Match header values', [
      {
        field: 'expectedVersion',
        message: 'expectedVersion does not match If-Match header',
      },
    ]);
  }

  const resolved = bodyVersion ?? headerVersion;
  if (resolved === undefined || !Number.isSafeInteger(resolved) || resolved < 1) {
    throw new ValidationError('Optimistic concurrency version is required', [
      {
        field: 'expectedVersion',
        message: 'Provide expectedVersion in request body or If-Match header',
      },
    ]);
  }

  return resolved;
}

function normalizePermissionList(permissions: readonly string[], fieldName: string): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();

  for (const rawCode of permissions) {
    if (typeof rawCode !== 'string') {
      throw new ValidationError(`Invalid permission entry in ${fieldName}`, [
        { field: fieldName, message: 'Permission code must be a string' },
      ]);
    }
    const code = rawCode.trim();
    if (!isKnownPermissionCode(code)) {
      throw new ValidationError(`Unknown or wildcard permission "${code}" in ${fieldName}`, [
        {
          field: fieldName,
          message: `Permission "${code}" is unknown or uses forbidden wildcard syntax`,
        },
      ]);
    }
    if (!seen.has(code)) {
      seen.add(code);
      normalized.push(code);
    }
  }

  return normalized;
}

function computeEffectivePermissions(
  rolePermissions: readonly string[],
  allowPermissions: readonly string[],
  denyPermissions: readonly string[],
): Set<string> {
  const denySet = new Set<string>(denyPermissions);
  const effective = new Set<string>();

  for (const code of rolePermissions) {
    if (isKnownPermissionCode(code) && !denySet.has(code)) {
      effective.add(code);
    }
  }

  for (const code of allowPermissions) {
    if (isKnownPermissionCode(code) && !denySet.has(code)) {
      effective.add(code);
    }
  }

  return effective;
}

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toIdString(value: Types.ObjectId | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value : value.toString();
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : value;
}

function toUserDirectoryDto(
  doc: Partial<UserRecord> & { _id: Types.ObjectId | string },
  actorRoleCode: OfficialRole,
): UserDirectoryDto {
  const scope = toUserScope(
    doc.scope ?? {
      type: 'SELF',
      districtId: null,
      societyId: null,
      pacsId: null,
      departmentId: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
  );

  const dto: UserDirectoryDto = {
    id: typeof doc._id === 'string' ? doc._id : doc._id.toString(),
    loginId: doc.loginId ?? '',
    fullName: doc.fullName ?? '',
    roleId: toIdString(doc.roleId) ?? '',
    roleCode: doc.roleCode as OfficialRole,
    scope,
    status: doc.status ?? 'ACTIVE',
    mustChangePassword: Boolean(doc.mustChangePassword),
    lastLoginAt: toIsoString(doc.lastLoginAt),
    version: typeof doc.version === 'number' ? doc.version : 1,
    createdAt: toIsoString(doc.createdAt) ?? new Date(0).toISOString(),
    updatedAt: toIsoString(doc.updatedAt) ?? new Date(0).toISOString(),
  };

  if (typeof doc.email === 'string' && doc.email.length > 0) {
    dto.email = doc.email;
  }
  if (typeof doc.mobile === 'string' && doc.mobile.length > 0) {
    dto.mobile = doc.mobile;
  }

  // PRM-07: Exclude allowPermissions and denyPermissions when CEO_DRC views user directory
  if (actorRoleCode !== 'CEO_DRC') {
    dto.allowPermissions = Array.isArray(doc.allowPermissions) ? [...doc.allowPermissions] : [];
    dto.denyPermissions = Array.isArray(doc.denyPermissions) ? [...doc.denyPermissions] : [];
  }

  return dto;
}

async function runWithOptionalTransaction<T>(
  getDatabaseConnection: RbacConnectionProvider | undefined,
  work: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> {
  const connection = getDatabaseConnection?.() ?? null;
  if (
    connection === null ||
    connection.readyState !== 1 ||
    typeof (connection as Partial<Connection>).startSession !== 'function'
  ) {
    return work(undefined);
  }

  let session: ClientSession | undefined;
  try {
    session = await (connection as Connection).startSession();
  } catch (err) {
    if (isUnsupportedTransactionError(err)) {
      return work(undefined);
    }
    throw err;
  }

  if (
    session === undefined ||
    typeof session.startTransaction !== 'function' ||
    typeof session.commitTransaction !== 'function' ||
    typeof session.abortTransaction !== 'function'
  ) {
    await session?.endSession().catch(() => undefined);
    return work(undefined);
  }

  try {
    session.startTransaction();
  } catch (err) {
    await session.endSession().catch(() => undefined);
    if (isUnsupportedTransactionError(err)) {
      return work(undefined);
    }
    throw err;
  }

  try {
    const result = await work(session);
    await session.commitTransaction();
    return result;
  } catch (err) {
    await session.abortTransaction().catch(() => undefined);
    if (isUnsupportedTransactionError(err)) {
      return work(undefined);
    }
    throw err;
  } finally {
    await session.endSession().catch(() => undefined);
  }
}

export function createRbacAdminService(deps: RbacAdminServiceDeps): RbacAdminService {
  const {
    permissionRepository,
    roleRepository,
    departmentRepository,
    rbacUserRepository,
    policyVersionRepository,
    sessionRepository,
    authAuditRepository,
    scopeService,
    rbacCache,
    getDatabaseConnection,
    logger,
    now = () => new Date(),
  } = deps;

  async function emitAccessDeniedBestEffort(
    ctx: RbacAdminActorContext,
    event: {
      module: string;
      recordRef: string;
      recordId?: string | null;
      reason: string;
    },
  ): Promise<void> {
    try {
      await authAuditRepository.append({
        actorUserId: ctx.actor.userId,
        actorLoginId: ctx.actor.loginId,
        actorRole: ctx.actor.roleCode,
        action: RBAC_AUDIT_ACTIONS.ACCESS_DENIED,
        module: event.module,
        recordRef: event.recordRef,
        recordId: event.recordId ?? null,
        districtId: ctx.actor.scope.districtId,
        societyId: ctx.actor.scope.societyId,
        pacsId: ctx.actor.scope.pacsId,
        outcome: 'DENIED',
        severity: 'HIGH',
        reason: event.reason,
        ipAddress: ctx.requestContext.ipAddress,
        userAgent: ctx.requestContext.userAgent,
        requestId: ctx.requestContext.requestId,
        createdAt: now(),
      });
    } catch (err) {
      logger.warn(
        {
          requestId: ctx.requestContext.requestId,
          reason: event.reason,
          err: sanitizeErrorForLog(err),
        },
        'Failed to record RBAC admin ACCESS_DENIED audit event',
      );
    }
  }

  function assertAllScopeForRoleAdmin(ctx: RbacAdminActorContext): void {
    if (ctx.actorScope.type !== 'ALL' || ctx.actor.roleCode !== 'CENTRAL_ADMIN') {
      throw new ForbiddenError(
        'Global ALL scope and CENTRAL_ADMIN role are required for role configuration',
        ErrorCode.FORBIDDEN,
      );
    }
  }

  async function assertPermissionsActiveInCatalog(
    permissionCodes: readonly string[],
    fieldName: string,
  ): Promise<void> {
    if (permissionCodes.length === 0) {
      return;
    }

    let dbDocs: Awaited<ReturnType<PermissionRepository['findByCodes']>>;
    try {
      dbDocs = await permissionRepository.findByCodes(permissionCodes);
    } catch (err) {
      wrapUnexpectedDbError(logger, 'findPermissionsByCodes', err);
    }

    for (const doc of dbDocs) {
      if (!doc.isActive || doc.isDeleted) {
        throw new ValidationError(`Permission "${doc.code}" is inactive`, [
          { field: fieldName, message: `Permission "${doc.code}" is inactive` },
        ]);
      }
    }
  }

  async function validateTargetScopeComplete(
    roleCode: OfficialRole,
    scope: UserScope,
  ): Promise<void> {
    if (!isRoleScopeAllowed(roleCode, scope.type)) {
      throw new ValidationError(
        `Scope type "${scope.type}" is not allowed for role "${roleCode}"`,
        [
          {
            field: 'scope.type',
            message: `Scope type "${scope.type}" is incompatible with role "${roleCode}"`,
          },
        ],
      );
    }

    switch (scope.type) {
      case 'ALL': {
        if (roleCode !== 'CENTRAL_ADMIN') {
          throw new ForbiddenError(
            'Global ALL scope is restricted to CENTRAL_ADMIN',
            ErrorCode.FORBIDDEN,
          );
        }
        return;
      }

      case 'DISTRICT': {
        if (!isStrictObjectId(scope.districtId)) {
          throw new ValidationError('DISTRICT scope requires a valid districtId', [
            { field: 'scope.districtId', message: 'districtId is required for DISTRICT scope' },
          ]);
        }
        return;
      }

      case 'SOCIETY': {
        if (!isStrictObjectId(scope.societyId)) {
          throw new ValidationError('SOCIETY scope requires a valid societyId', [
            { field: 'scope.societyId', message: 'societyId is required for SOCIETY scope' },
          ]);
        }
        return;
      }

      case 'PACS': {
        if (!isStrictObjectId(scope.pacsId)) {
          throw new ValidationError('PACS scope requires a valid pacsId', [
            { field: 'scope.pacsId', message: 'pacsId is required for PACS scope' },
          ]);
        }
        return;
      }

      case 'DEPARTMENT': {
        if (!isStrictObjectId(scope.departmentId)) {
          throw new ValidationError('DEPARTMENT scope requires a valid departmentId', [
            {
              field: 'scope.departmentId',
              message: 'departmentId is required for DEPARTMENT scope',
            },
          ]);
        }

        let department: Awaited<ReturnType<DepartmentRepository['findActiveById']>>;
        try {
          department = await departmentRepository.findActiveById(scope.departmentId);
        } catch (err) {
          wrapUnexpectedDbError(logger, 'findActiveDepartmentById', err);
        }

        if (department === null || department.status !== 'ACTIVE') {
          throw new ValidationError(
            'Assigned department is missing or inactive',
            [
              {
                field: 'scope.departmentId',
                message: 'Assigned department does not exist or is inactive',
              },
            ],
            422,
          );
        }

        if (department.level !== 'CENTRAL' && !isStrictObjectId(scope.districtId)) {
          throw new ValidationError('Non-central DEPARTMENT scope requires a valid districtId', [
            {
              field: 'scope.districtId',
              message: 'districtId is required for non-central department scope',
            },
          ]);
        }
        return;
      }

      case 'COURSE_ONLY': {
        if (
          scope.assignedCourseIds.length === 0 ||
          !scope.assignedCourseIds.every((id) => isStrictObjectId(id))
        ) {
          throw new ValidationError(
            'COURSE_ONLY scope requires a non-empty assignedCourseIds allowlist (SCOPE_EMPTY_DENIED)',
            [
              {
                field: 'scope.assignedCourseIds',
                message: 'assignedCourseIds must contain at least one valid ObjectId',
              },
            ],
          );
        }
        return;
      }

      case 'CUSTOM': {
        const hasAnyAllowlist =
          scope.districtIds.length > 0 || scope.societyIds.length > 0 || scope.pacsIds.length > 0;
        if (!hasAnyAllowlist) {
          throw new ValidationError(
            'CUSTOM scope requires at least one districtId, societyId, or pacsId (SCOPE_EMPTY_DENIED)',
            [
              {
                field: 'scope',
                message:
                  'CUSTOM scope cannot have empty districtIds, societyIds, and pacsIds allowlists',
              },
            ],
          );
        }
        return;
      }

      case 'SELF':
        return;
    }
  }

  async function isTargetScopeWithinActorScope(
    targetScope: UserScope,
    actorScope: ResolvedUserScope,
  ): Promise<boolean> {
    if (actorScope.type === 'ALL') {
      return true;
    }

    if (targetScope.type === 'ALL' || targetScope.type === 'COURSE_ONLY') {
      return false;
    }

    if (targetScope.type === 'SELF') {
      return true;
    }

    if (targetScope.type === 'DEPARTMENT') {
      if (!isStrictObjectId(targetScope.departmentId)) {
        return false;
      }
      let dept: Awaited<ReturnType<DepartmentRepository['findActiveById']>>;
      try {
        dept = await departmentRepository.findActiveById(targetScope.departmentId);
      } catch (err) {
        wrapUnexpectedDbError(logger, 'checkDepartmentLevelForEscalation', err);
      }
      if (dept === null || dept.level === 'CENTRAL') {
        return false;
      }
    }

    switch (actorScope.type) {
      case 'DISTRICT': {
        const actorDistrict = actorScope.districtId;
        if (actorDistrict === null) {
          return false;
        }
        if (
          targetScope.type === 'DISTRICT' ||
          targetScope.type === 'SOCIETY' ||
          targetScope.type === 'PACS' ||
          targetScope.type === 'DEPARTMENT'
        ) {
          return targetScope.districtId === actorDistrict;
        }
        if (targetScope.type === 'CUSTOM') {
          return (
            targetScope.districtIds.length > 0 &&
            targetScope.districtIds.every((id) => id === actorDistrict) &&
            targetScope.societyIds.length === 0 &&
            targetScope.pacsIds.length === 0
          );
        }
        return false;
      }

      case 'SOCIETY': {
        const actorSociety = actorScope.societyId;
        if (actorSociety === null) {
          return false;
        }
        if (
          targetScope.type === 'SOCIETY' ||
          targetScope.type === 'PACS' ||
          targetScope.type === 'DEPARTMENT'
        ) {
          const districtOk =
            actorScope.districtId === null ||
            targetScope.districtId === null ||
            targetScope.districtId === actorScope.districtId;
          return targetScope.societyId === actorSociety && districtOk;
        }
        if (targetScope.type === 'CUSTOM') {
          return (
            targetScope.societyIds.length > 0 &&
            targetScope.societyIds.every((id) => id === actorSociety) &&
            targetScope.districtIds.length === 0 &&
            targetScope.pacsIds.length === 0
          );
        }
        return false;
      }

      case 'PACS': {
        const actorPacs = actorScope.pacsId;
        if (actorPacs === null) {
          return false;
        }
        return targetScope.type === 'PACS' && targetScope.pacsId === actorPacs;
      }

      case 'DEPARTMENT': {
        if (targetScope.type !== 'DEPARTMENT') {
          return false;
        }
        if (targetScope.departmentId !== actorScope.departmentId) {
          return false;
        }
        if (actorScope.departmentLevel !== 'CENTRAL') {
          return targetScope.districtId === actorScope.districtId;
        }
        return true;
      }

      case 'CUSTOM': {
        const actorDistrictSet = new Set(actorScope.districtIds);
        const actorSocietySet = new Set(actorScope.societyIds);
        const actorPacsSet = new Set(actorScope.pacsIds);

        if (targetScope.type === 'DISTRICT') {
          return targetScope.districtId !== null && actorDistrictSet.has(targetScope.districtId);
        }
        if (targetScope.type === 'SOCIETY') {
          return (
            targetScope.societyId !== null &&
            (actorSocietySet.has(targetScope.societyId) ||
              (targetScope.districtId !== null && actorDistrictSet.has(targetScope.districtId)))
          );
        }
        if (targetScope.type === 'PACS') {
          return (
            targetScope.pacsId !== null &&
            (actorPacsSet.has(targetScope.pacsId) ||
              (targetScope.societyId !== null && actorSocietySet.has(targetScope.societyId)) ||
              (targetScope.districtId !== null && actorDistrictSet.has(targetScope.districtId)))
          );
        }
        if (targetScope.type === 'CUSTOM') {
          const hasAny =
            targetScope.districtIds.length > 0 ||
            targetScope.societyIds.length > 0 ||
            targetScope.pacsIds.length > 0;
          return (
            hasAny &&
            targetScope.districtIds.every((id) => actorDistrictSet.has(id)) &&
            targetScope.societyIds.every((id) => actorSocietySet.has(id)) &&
            targetScope.pacsIds.every((id) => actorPacsSet.has(id))
          );
        }
        return false;
      }

      case 'COURSE_ONLY':
      case 'SELF':
        return false;
    }
  }

  return {
    async listPermissions(query: ListPermissionsQueryInput = {}): Promise<PermissionDto[]> {
      let docs: Awaited<ReturnType<PermissionRepository['findAll']>>;
      try {
        docs = await permissionRepository.findAll({
          ...(query.module !== undefined ? { module: query.module } : {}),
          ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
        });
      } catch (err) {
        wrapUnexpectedDbError(logger, 'listPermissions', err);
      }

      if (docs.length > 0) {
        return docs.map((doc) => toPermissionDto(doc));
      }

      // Check whether the permissions collection is simply unseeded vs filtered to 0 matches
      let totalInCollection: Awaited<ReturnType<PermissionRepository['findAll']>>;
      try {
        totalInCollection = await permissionRepository.findAll({});
      } catch (err) {
        wrapUnexpectedDbError(logger, 'listPermissionsCountCheck', err);
      }

      if (totalInCollection.length > 0) {
        return [];
      }

      return PERMISSION_CATALOG.filter((entry) => {
        if (query.module !== undefined && entry.module !== query.module) {
          return false;
        }
        if (query.isActive === false) {
          return false;
        }
        return true;
      }).map((entry) =>
        toPermissionDto({
          code: entry.code,
          module: entry.module,
          action: entry.action,
          description: entry.description,
          isActive: true,
        }),
      );
    },

    async listRoles(
      ctx: RbacAdminActorContext,
      query: ListRolesQueryInput = { page: 1, limit: DEFAULT_PAGE_SIZE },
    ): Promise<ListRolesResult> {
      assertAllScopeForRoleAdmin(ctx);

      const page = Math.max(1, Math.trunc(query.page ?? 1));
      const limit = Math.min(
        Math.max(1, Math.trunc(query.limit ?? DEFAULT_PAGE_SIZE)),
        MAX_PAGE_SIZE,
      );

      let allMatching: Awaited<ReturnType<RoleRepository['findAll']>>;
      try {
        allMatching = await roleRepository.findAll({
          ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
        });
      } catch (err) {
        wrapUnexpectedDbError(logger, 'listRoles', err);
      }

      const total = allMatching.length;
      const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
      const start = (page - 1) * limit;
      const paged = allMatching.slice(start, start + limit).map((role) => toRoleDto(role));

      return {
        roles: paged,
        meta: {
          page,
          limit,
          total,
          totalPages,
        },
      };
    },

    async getRoleById(ctx: RbacAdminActorContext, roleId: string): Promise<RoleDto> {
      assertAllScopeForRoleAdmin(ctx);

      if (!isStrictObjectId(roleId) || !Types.ObjectId.isValid(roleId)) {
        throw new ValidationError('Invalid role identifier', [
          { field: 'id', message: 'id must be a valid 24-character hex ObjectId' },
        ]);
      }

      let role: Awaited<ReturnType<RoleRepository['findById']>>;
      try {
        role = await roleRepository.findById(roleId);
      } catch (err) {
        wrapUnexpectedDbError(logger, 'getRoleById', err);
      }

      if (role === null) {
        throw new NotFoundError('Role not found');
      }

      return toRoleDto(role);
    },

    async createRole(cmd: CreateRoleCommand): Promise<RoleDto> {
      assertAllScopeForRoleAdmin(cmd);

      const { body, actor, requestContext } = cmd;

      if (!isOfficialRole(body.code)) {
        throw new ValidationError('Invalid role code; only the 7 official SRS roles are allowed', [
          { field: 'code', message: `Unsupported role code "${String(body.code)}"` },
        ]);
      }

      const normalizedPermissions = normalizePermissionList(
        body.permissionCodes,
        'permissionCodes',
      );
      await assertPermissionsActiveInCatalog(normalizedPermissions, 'permissionCodes');

      if (body.code === 'CENTRAL_ADMIN' && body.defaultScopeType !== 'ALL') {
        throw new ValidationError('CENTRAL_ADMIN defaultScopeType must be ALL', [
          { field: 'defaultScopeType', message: 'CENTRAL_ADMIN must use scope type ALL' },
        ]);
      }

      if (!isRoleScopeAllowed(body.code, body.defaultScopeType)) {
        throw new ValidationError(
          `defaultScopeType "${body.defaultScopeType}" is not allowed for role "${body.code}"`,
          [
            {
              field: 'defaultScopeType',
              message: `Scope "${body.defaultScopeType}" is incompatible with "${body.code}"`,
            },
          ],
        );
      }

      if (body.code === 'CENTRAL_ADMIN') {
        if (!normalizedPermissions.includes('roles:configure')) {
          throw new ValidationError('CENTRAL_ADMIN must retain roles:configure permission', [
            { field: 'permissionCodes', message: 'roles:configure cannot be omitted' },
          ]);
        }
        if (body.isActive === false) {
          throw new ValidationError('CENTRAL_ADMIN role cannot be deactivated', [
            { field: 'isActive', message: 'CENTRAL_ADMIN must remain active' },
          ]);
        }
      }

      let existing: Awaited<ReturnType<RoleRepository['findByCode']>>;
      try {
        existing = await roleRepository.findByCode(body.code);
      } catch (err) {
        wrapUnexpectedDbError(logger, 'findRoleByCodeBeforeCreate', err);
      }

      if (existing !== null) {
        throw new ConflictError(
          `Role "${body.code}" already exists`,
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }

      const createdDto = await runWithOptionalTransaction(
        getDatabaseConnection,
        async (session) => {
          let created: Awaited<ReturnType<RoleRepository['createRole']>>;
          try {
            created = await roleRepository.createRole({
              code: body.code,
              name: body.name,
              description: body.description ?? '',
              permissionCodes: normalizedPermissions,
              defaultScopeType: body.defaultScopeType,
              isSystemRole: true,
              isActive: body.isActive ?? true,
              actorUserId: actor.userId,
              ...(session !== undefined ? { session } : {}),
            });
          } catch (err) {
            wrapUnexpectedDbError(logger, 'createRole', err);
          }

          const dto = toRoleDto(created);

          // Fail closed if administrative audit event cannot be written
          const auditInput: AppendAuthAuditInput = {
            actorUserId: actor.userId,
            actorLoginId: actor.loginId,
            actorRole: actor.roleCode,
            action: RBAC_AUDIT_ACTIONS.ROLE_CREATED,
            module: 'roles',
            recordRef: 'Role',
            recordId: dto.id,
            districtId: actor.scope.districtId,
            societyId: actor.scope.societyId,
            pacsId: actor.scope.pacsId,
            previousValue: null,
            updatedValue: {
              code: dto.code,
              name: dto.name,
              permissionCodes: dto.permissionCodes,
              defaultScopeType: dto.defaultScopeType,
              isActive: dto.isActive,
              version: dto.version,
            },
            outcome: 'SUCCESS',
            severity: 'HIGH',
            ipAddress: requestContext.ipAddress,
            userAgent: requestContext.userAgent,
            requestId: requestContext.requestId,
            createdAt: now(),
          };
          if (session !== undefined) {
            await authAuditRepository.append(auditInput, session);
          } else {
            await authAuditRepository.append(auditInput);
          }

          return dto;
        },
      );

      return createdDto;
    },

    async updateRole(cmd: UpdateRoleCommand): Promise<RoleDto> {
      assertAllScopeForRoleAdmin(cmd);

      const { roleId, body, ifMatchHeader, actor, requestContext } = cmd;

      if (!isStrictObjectId(roleId) || !Types.ObjectId.isValid(roleId)) {
        throw new ValidationError('Invalid role identifier', [
          { field: 'id', message: 'id must be a valid 24-character hex ObjectId' },
        ]);
      }

      if ('code' in body && body.code !== undefined) {
        throw new ValidationError('Role code is immutable and cannot be modified', [
          { field: 'code', message: 'Role.code is immutable' },
        ]);
      }

      const expectedVersion = resolveExpectedVersion(body.expectedVersion, ifMatchHeader);

      let existing: Awaited<ReturnType<RoleRepository['findById']>>;
      try {
        existing = await roleRepository.findById(roleId);
      } catch (err) {
        wrapUnexpectedDbError(logger, 'findRoleByIdForUpdate', err);
      }

      if (existing === null) {
        throw new NotFoundError('Role not found');
      }

      if (existing.version !== expectedVersion) {
        throw new ConflictError(
          'Role has been modified by another administrator; refresh and retry',
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }

      const nextPermissions =
        body.permissionCodes !== undefined
          ? normalizePermissionList(body.permissionCodes, 'permissionCodes')
          : undefined;

      if (nextPermissions !== undefined) {
        await assertPermissionsActiveInCatalog(nextPermissions, 'permissionCodes');
      }

      const effectiveScopeType = body.defaultScopeType ?? existing.defaultScopeType;
      const effectivePermissions = nextPermissions ?? existing.permissionCodes;
      const effectiveIsActive = body.isActive ?? existing.isActive;

      if (existing.code === 'CENTRAL_ADMIN') {
        if (effectiveScopeType !== 'ALL') {
          throw new ValidationError('CENTRAL_ADMIN defaultScopeType must remain ALL', [
            {
              field: 'defaultScopeType',
              message: 'CENTRAL_ADMIN defaultScopeType must remain ALL',
            },
          ]);
        }
        if (!effectivePermissions.includes('roles:configure')) {
          throw new ValidationError('Cannot remove roles:configure from CENTRAL_ADMIN', [
            {
              field: 'permissionCodes',
              message: 'CENTRAL_ADMIN must retain roles:configure permission',
            },
          ]);
        }
        if (effectiveIsActive === false) {
          throw new ValidationError('Cannot deactivate CENTRAL_ADMIN role', [
            { field: 'isActive', message: 'CENTRAL_ADMIN role cannot be deactivated' },
          ]);
        }
      }

      if (!isRoleScopeAllowed(existing.code, effectiveScopeType)) {
        throw new ValidationError(
          `defaultScopeType "${effectiveScopeType}" is not allowed for role "${existing.code}"`,
          [
            {
              field: 'defaultScopeType',
              message: `Scope "${effectiveScopeType}" is incompatible with "${existing.code}"`,
            },
          ],
        );
      }

      const { updatedDto, nextPolicyVersion } = await runWithOptionalTransaction(
        getDatabaseConnection,
        async (session) => {
          let updated: Awaited<ReturnType<RoleRepository['updateRoleWithVersion']>>;
          try {
            updated = await roleRepository.updateRoleWithVersion({
              roleId,
              expectedVersion,
              ...(body.name !== undefined ? { name: body.name } : {}),
              ...(body.description !== undefined ? { description: body.description } : {}),
              ...(nextPermissions !== undefined ? { permissionCodes: nextPermissions } : {}),
              ...(body.defaultScopeType !== undefined
                ? { defaultScopeType: body.defaultScopeType }
                : {}),
              ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
              actorUserId: actor.userId,
              ...(session !== undefined ? { session } : {}),
            });
          } catch (err) {
            wrapUnexpectedDbError(logger, 'updateRoleWithVersion', err);
          }

          if (updated === null) {
            const refetched = await roleRepository.findById(roleId).catch(() => null);
            if (refetched !== null) {
              throw new ConflictError(
                'Role has been modified by another administrator; refresh and retry',
                ErrorCode.CONFLICT_STALE_VERSION,
              );
            }
            throw new NotFoundError('Role not found');
          }

          let bumpedPolicyVersion: number;
          try {
            bumpedPolicyVersion =
              session !== undefined
                ? await policyVersionRepository.bumpPolicyVersion(actor.userId, session)
                : await policyVersionRepository.bumpPolicyVersion(actor.userId);
          } catch (err) {
            wrapUnexpectedDbError(logger, 'bumpPolicyVersionAfterRoleUpdate', err);
          }

          const dto = toRoleDto(updated);

          // Fail closed if administrative audit event cannot be written
          const auditInput: AppendAuthAuditInput = {
            actorUserId: actor.userId,
            actorLoginId: actor.loginId,
            actorRole: actor.roleCode,
            action: RBAC_AUDIT_ACTIONS.ROLE_PERMISSIONS_UPDATED,
            module: 'roles',
            recordRef: 'Role',
            recordId: dto.id,
            districtId: actor.scope.districtId,
            societyId: actor.scope.societyId,
            pacsId: actor.scope.pacsId,
            previousValue: {
              code: existing.code,
              name: existing.name,
              description: existing.description,
              permissionCodes: [...existing.permissionCodes],
              defaultScopeType: existing.defaultScopeType,
              isActive: existing.isActive,
              version: existing.version,
            },
            updatedValue: {
              code: dto.code,
              name: dto.name,
              description: dto.description,
              permissionCodes: dto.permissionCodes,
              defaultScopeType: dto.defaultScopeType,
              isActive: dto.isActive,
              version: dto.version,
              policyVersion: bumpedPolicyVersion,
            },
            outcome: 'SUCCESS',
            severity: 'HIGH',
            ipAddress: requestContext.ipAddress,
            userAgent: requestContext.userAgent,
            requestId: requestContext.requestId,
            createdAt: now(),
          };
          if (session !== undefined) {
            await authAuditRepository.append(auditInput, session);
          } else {
            await authAuditRepository.append(auditInput);
          }

          return { updatedDto: dto, nextPolicyVersion: bumpedPolicyVersion };
        },
      );

      // Mutate Redis cache only after database transaction commits
      if (rbacCache !== undefined) {
        await rbacCache.bumpPolicyVersion(nextPolicyVersion);
      }

      return updatedDto;
    },

    async listUsers(
      ctx: RbacAdminActorContext,
      query: ListUsersQueryInput = { page: 1, limit: DEFAULT_PAGE_SIZE },
    ): Promise<ListUsersResult> {
      const UserModel = rbacUserRepository.getUserModel() as unknown as Pick<
        ScopedModelLike<UserRecord>,
        'find' | 'countDocuments'
      >;

      const page = Math.max(1, Math.trunc(query.page ?? 1));
      const limit = Math.min(
        Math.max(1, Math.trunc(query.limit ?? DEFAULT_PAGE_SIZE)),
        MAX_PAGE_SIZE,
      );

      const userFilter: Record<string, unknown> = {};
      if (query.roleCode !== undefined) {
        userFilter['roleCode'] = query.roleCode;
      }
      if (query.status !== undefined) {
        userFilter['status'] = query.status;
      }
      if (query.districtId !== undefined) {
        userFilter['scope.districtId'] = new Types.ObjectId(query.districtId);
      }
      if (query.societyId !== undefined) {
        userFilter['scope.societyId'] = new Types.ObjectId(query.societyId);
      }
      if (query.pacsId !== undefined) {
        userFilter['scope.pacsId'] = new Types.ObjectId(query.pacsId);
      }
      if (query.departmentId !== undefined) {
        userFilter['scope.departmentId'] = new Types.ObjectId(query.departmentId);
      }
      if (query.search !== undefined && query.search.trim().length > 0) {
        const searchRegex = new RegExp(escapeRegexLiteral(query.search.trim()), 'i');
        userFilter['$or'] = [{ loginId: searchRegex }, { fullName: searchRegex }];
      }

      const projection = getUserDirectoryProjection(ctx.actor.roleCode);

      let docs: UserRecord[];
      let total: number;
      try {
        [docs, total] = await Promise.all([
          scopeService.scopedFind<UserRecord>(UserModel, ctx.scopeFilter, userFilter, {
            projection,
            sort: { createdAt: -1 },
            page,
            limit,
            lean: true,
          }),
          scopeService.scopedCount<UserRecord>(UserModel, ctx.scopeFilter, userFilter),
        ]);
      } catch (err) {
        wrapUnexpectedDbError(logger, 'listUsers', err);
      }

      const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

      return {
        users: docs.map((doc) => toUserDirectoryDto(doc, ctx.actor.roleCode)),
        meta: {
          page,
          limit,
          total,
          totalPages,
        },
      };
    },

    async getUserById(ctx: RbacAdminActorContext, targetUserId: string): Promise<UserDirectoryDto> {
      const UserModel = rbacUserRepository.getUserModel() as unknown as Pick<
        ScopedModelLike<UserRecord>,
        'modelName' | 'findOne'
      >;
      const projection = getUserDirectoryProjection(ctx.actor.roleCode);

      let user: UserRecord;
      try {
        user = await scopeService.scopedFindByIdOrForbid<UserRecord>(
          UserModel,
          ctx.scopeFilter,
          targetUserId,
          {
            projection,
            lean: true,
            principal: ctx.actor,
            auditContext: {
              requestId: ctx.requestContext.requestId,
              ipAddress: ctx.requestContext.ipAddress,
              userAgent: ctx.requestContext.userAgent,
              module: 'users',
              recordRef: 'User',
            },
          },
        );
      } catch (err) {
        wrapUnexpectedDbError(logger, 'getUserById', err);
      }

      return toUserDirectoryDto(user, ctx.actor.roleCode);
    },

    async updateUserRoleAndScope(cmd: UpdateUserRoleAndScopeCommand): Promise<UserDirectoryDto> {
      const { targetUserId, body, ifMatchHeader, actor, actorRbac, actorScope, scopeFilter } = cmd;

      // 1) Reject status and client roleId on this endpoint
      if ('status' in body && body.status !== undefined) {
        throw new ValidationError(
          'User status cannot be modified via this endpoint; use dedicated status workflow (users:change_status)',
          [{ field: 'status', message: 'status field is not allowed on PATCH /users/:id' }],
        );
      }
      if ('roleId' in body && body.roleId !== undefined) {
        throw new ValidationError('roleId cannot be supplied directly; provide roleCode instead', [
          { field: 'roleId', message: 'Server resolves roleId from roleCode' },
        ]);
      }

      const UserModel = rbacUserRepository.getUserModel() as unknown as Pick<
        ScopedModelLike<UserRecord>,
        'modelName' | 'findOne'
      >;

      // 2) Run scopedFindByIdOrForbid FIRST (403 IDOR + audit / 404 missing)
      let targetUser: UserRecord;
      try {
        targetUser = await scopeService.scopedFindByIdOrForbid<UserRecord>(
          UserModel,
          scopeFilter,
          targetUserId,
          {
            projection:
              '-passwordHash -passwordHistory -pepperVersion -failedLoginAttempts -lockUntil',
            lean: true,
            principal: actor,
            auditContext: {
              requestId: cmd.requestContext.requestId,
              ipAddress: cmd.requestContext.ipAddress,
              userAgent: cmd.requestContext.userAgent,
              module: 'users',
              recordRef: 'User',
            },
          },
        );
      } catch (err) {
        wrapUnexpectedDbError(logger, 'updateUserFindByIdOrForbid', err);
      }

      // 3) Validate expectedVersion / If-Match
      const expectedVersion = resolveExpectedVersion(body.expectedVersion, ifMatchHeader);
      if (targetUser.version !== expectedVersion) {
        throw new ConflictError(
          'User record has been modified by another administrator; refresh and retry',
          ErrorCode.CONFLICT_STALE_VERSION,
        );
      }

      // 4) Prevent self-escalation
      const resolvedTargetId = targetUser._id.toString();
      if (resolvedTargetId === actor.userId || targetUserId === actor.userId) {
        await emitAccessDeniedBestEffort(cmd, {
          module: 'users',
          recordRef: 'User',
          recordId: resolvedTargetId,
          reason: 'self_privilege_escalation_attempt',
        });
        throw new ForbiddenError(
          'Users cannot modify their own role, permissions, or scope',
          ErrorCode.FORBIDDEN,
        );
      }

      // 5) Validate permissions & resolve active Role
      const nextRoleCode = body.roleCode ?? targetUser.roleCode;
      if (!isOfficialRole(nextRoleCode)) {
        throw new ValidationError('Invalid roleCode; only the 7 official SRS roles are allowed', [
          { field: 'roleCode', message: `Unsupported roleCode "${String(nextRoleCode)}"` },
        ]);
      }

      const nextAllowPermissions =
        body.allowPermissions !== undefined
          ? normalizePermissionList(body.allowPermissions, 'allowPermissions')
          : [...targetUser.allowPermissions];
      const nextDenyPermissions =
        body.denyPermissions !== undefined
          ? normalizePermissionList(body.denyPermissions, 'denyPermissions')
          : [...targetUser.denyPermissions];

      if (body.allowPermissions !== undefined) {
        await assertPermissionsActiveInCatalog(nextAllowPermissions, 'allowPermissions');
      }

      const nextScope: UserScope =
        body.scope !== undefined
          ? {
              type: body.scope.type,
              districtId: body.scope.districtId ?? null,
              societyId: body.scope.societyId ?? null,
              pacsId: body.scope.pacsId ?? null,
              departmentId: body.scope.departmentId ?? null,
              districtIds: [...(body.scope.districtIds ?? [])],
              societyIds: [...(body.scope.societyIds ?? [])],
              pacsIds: [...(body.scope.pacsIds ?? [])],
              assignedCourseIds: [...(body.scope.assignedCourseIds ?? [])],
            }
          : toUserScope(targetUser.scope);

      let targetRole: Awaited<ReturnType<RoleRepository['findActiveByCode']>>;
      try {
        targetRole = await roleRepository.findActiveByCode(nextRoleCode);
      } catch (err) {
        wrapUnexpectedDbError(logger, 'findActiveRoleForUserUpdate', err);
      }

      if (targetRole === null || !targetRole.isActive || targetRole.isDeleted) {
        throw new ValidationError(
          `Assigned role "${nextRoleCode}" is missing or inactive`,
          [{ field: 'roleCode', message: `Active role "${nextRoleCode}" not found` }],
          422,
        );
      }

      // 6) Prevent cross-privilege escalation for non-CENTRAL_ADMIN actors
      if (actor.roleCode !== 'CENTRAL_ADMIN') {
        if (nextRoleCode === 'CENTRAL_ADMIN') {
          await emitAccessDeniedBestEffort(cmd, {
            module: 'users',
            recordRef: 'User',
            recordId: resolvedTargetId,
            reason: 'cross_privilege_escalation_central_admin',
          });
          throw new ForbiddenError(
            'Only CENTRAL_ADMIN can assign the CENTRAL_ADMIN role',
            ErrorCode.FORBIDDEN,
          );
        }

        if (nextScope.type === 'ALL') {
          await emitAccessDeniedBestEffort(cmd, {
            module: 'users',
            recordRef: 'User',
            recordId: resolvedTargetId,
            reason: 'cross_privilege_escalation_all_scope',
          });
          throw new ForbiddenError(
            'Only CENTRAL_ADMIN can assign global ALL scope',
            ErrorCode.FORBIDDEN,
          );
        }

        const actorEffectivePermSet = new Set<string>(actorRbac.effectivePermissions);
        if (body.allowPermissions !== undefined) {
          for (const perm of nextAllowPermissions) {
            if (!actorEffectivePermSet.has(perm)) {
              await emitAccessDeniedBestEffort(cmd, {
                module: 'users',
                recordRef: 'User',
                recordId: resolvedTargetId,
                reason: `cross_privilege_escalation_allow_permission:${perm}`,
              });
              throw new ForbiddenError(
                'Cannot grant permissions outside your own effective permissions',
                ErrorCode.FORBIDDEN,
              );
            }
          }
        }

        if (body.roleCode !== undefined) {
          for (const rolePerm of targetRole.permissionCodes) {
            if (!actorEffectivePermSet.has(rolePerm)) {
              await emitAccessDeniedBestEffort(cmd, {
                module: 'users',
                recordRef: 'User',
                recordId: resolvedTargetId,
                reason: `cross_privilege_escalation_role_permission:${rolePerm}`,
              });
              throw new ForbiddenError(
                'Cannot assign a role containing permissions outside your own effective permissions',
                ErrorCode.FORBIDDEN,
              );
            }
          }
        }

        let previousRolePermissions: readonly string[];
        if (nextRoleCode === targetUser.roleCode) {
          previousRolePermissions = targetRole.permissionCodes;
        } else {
          let previousRole: Awaited<ReturnType<RoleRepository['findByCode']>>;
          try {
            previousRole = await roleRepository.findByCode(targetUser.roleCode);
          } catch (err) {
            wrapUnexpectedDbError(logger, 'findPreviousRoleForUserUpdate', err);
          }
          previousRolePermissions = previousRole?.permissionCodes ?? [];
        }

        const previousEffectivePermissions = computeEffectivePermissions(
          previousRolePermissions,
          targetUser.allowPermissions,
          targetUser.denyPermissions,
        );
        const nextEffectivePermissions = computeEffectivePermissions(
          targetRole.permissionCodes,
          nextAllowPermissions,
          nextDenyPermissions,
        );

        for (const perm of nextEffectivePermissions) {
          if (!previousEffectivePermissions.has(perm) && !actorEffectivePermSet.has(perm)) {
            await emitAccessDeniedBestEffort(cmd, {
              module: 'users',
              recordRef: 'User',
              recordId: resolvedTargetId,
              reason: `cross_privilege_escalation_effective_permission:${perm}`,
            });
            throw new ForbiddenError(
              'Cannot grant or un-deny permissions outside your own effective permissions',
              ErrorCode.FORBIDDEN,
            );
          }
        }

        const withinActorScope = await isTargetScopeWithinActorScope(nextScope, actorScope);
        if (!withinActorScope) {
          await emitAccessDeniedBestEffort(cmd, {
            module: 'users',
            recordRef: 'User',
            recordId: resolvedTargetId,
            reason: 'cross_privilege_escalation_scope',
          });
          throw new ForbiddenError(
            'Cannot assign a scope outside your own authorized jurisdiction',
            ErrorCode.FORBIDDEN,
          );
        }
      }

      // 7) Validate role-to-scope compatibility, active department, and non-empty allowlists
      await validateTargetScopeComplete(nextRoleCode, nextScope);

      const previousValue = {
        roleId: toIdString(targetUser.roleId),
        roleCode: targetUser.roleCode,
        allowPermissions: [...targetUser.allowPermissions],
        denyPermissions: [...targetUser.denyPermissions],
        scope: toUserScope(targetUser.scope),
        version: targetUser.version,
        tokenVersion: targetUser.tokenVersion,
      };

      const timestamp = now();

      // 8) Atomic update + session revocation + Redis invalidation + fail-closed audit
      const updatedUser = await runWithOptionalTransaction(
        getDatabaseConnection,
        async (session) => {
          let saved: Awaited<ReturnType<RbacUserRepository['updateRoleAndScopeWithVersion']>>;
          try {
            saved = await rbacUserRepository.updateRoleAndScopeWithVersion({
              userId: resolvedTargetId,
              expectedVersion,
              ...(cmd.body.fullName !== undefined ? { fullName: cmd.body.fullName } : {}),
              ...(cmd.body.email !== undefined ? { email: cmd.body.email } : {}),
              ...(cmd.body.mobile !== undefined ? { mobile: cmd.body.mobile } : {}),
              roleId: targetRole._id.toString(),
              roleCode: nextRoleCode,
              allowPermissions: nextAllowPermissions,
              denyPermissions: nextDenyPermissions,
              scope: nextScope,
              bumpTokenVersion: true,
              actorUserId: actor.userId,
              ...(session !== undefined ? { session } : {}),
            });
          } catch (err) {
            wrapUnexpectedDbError(logger, 'updateUserRoleAndScopeWithVersion', err);
          }

          if (saved === null) {
            const stillExists = await rbacUserRepository
              .findActiveById(resolvedTargetId)
              .catch(() => null);
            if (stillExists !== null) {
              throw new ConflictError(
                'User record has been modified by another administrator; refresh and retry',
                ErrorCode.CONFLICT_STALE_VERSION,
              );
            }
            throw new NotFoundError('User not found');
          }

          if (session !== undefined) {
            await sessionRepository.revokeAllByUserId(
              resolvedTargetId,
              SESSION_REVOKE_REASONS.SESSION_REVOKED,
              timestamp,
              session,
            );
          } else {
            await sessionRepository.revokeAllByUserId(
              resolvedTargetId,
              SESSION_REVOKE_REASONS.SESSION_REVOKED,
              timestamp,
            );
          }

          // Fail closed if administrative audit event cannot be written
          const auditInput: AppendAuthAuditInput = {
            actorUserId: actor.userId,
            actorLoginId: actor.loginId,
            actorRole: actor.roleCode,
            action: RBAC_AUDIT_ACTIONS.USER_ROLE_SCOPE_UPDATED,
            module: 'users',
            recordRef: 'User',
            recordId: resolvedTargetId,
            districtId: nextScope.districtId,
            societyId: nextScope.societyId,
            pacsId: nextScope.pacsId,
            previousValue,
            updatedValue: {
              roleId: saved.roleId.toString(),
              roleCode: saved.roleCode,
              allowPermissions: [...saved.allowPermissions],
              denyPermissions: [...saved.denyPermissions],
              scope: toUserScope(saved.scope),
              version: saved.version,
              tokenVersion: saved.tokenVersion,
            },
            outcome: 'SUCCESS',
            severity: 'HIGH',
            ipAddress: cmd.requestContext.ipAddress,
            userAgent: cmd.requestContext.userAgent,
            requestId: cmd.requestContext.requestId,
            createdAt: timestamp,
          };
          if (session !== undefined) {
            await authAuditRepository.append(auditInput, session);
          } else {
            await authAuditRepository.append(auditInput);
          }

          return saved;
        },
      );

      // Invalidate Redis cache only after database transaction commits
      if (rbacCache !== undefined) {
        await rbacCache.invalidateUser(resolvedTargetId, undefined, targetUser.tokenVersion);
        if (updatedUser.tokenVersion !== targetUser.tokenVersion) {
          await rbacCache.invalidateUser(resolvedTargetId, undefined, updatedUser.tokenVersion);
        }
      }

      return toUserDirectoryDto(updatedUser, actor.roleCode);
    },
  };
}

import type { Connection } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import type { DatabaseConnectionLike } from '../../../database/mongoose.js';
import {
  AppError,
  ErrorCode,
  ForbiddenError,
  ServiceUnavailableError,
} from '../../../shared/errors.js';
import type { AuthenticatedPrincipal, UserScope } from '../../../types/auth.js';
import type { PermissionCode, RbacContext } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { toUserScope } from '../../auth/models/index.js';
import type { RbacCache } from '../cache/rbacCache.js';
import {
  isKnownPermissionCode,
  isOfficialRole,
  isStrictObjectId,
  OFFICIAL_ROLES,
  OFFICIAL_ROLE_NAMES,
  PERMISSION_CATALOG,
  ROLE_DEFAULT_SCOPE_MAP,
  ROLE_PERMISSION_MATRIX,
} from '../constants.js';
import {
  createPermissionRepository,
  type PermissionRepository,
} from '../repositories/permission.repository.js';
import {
  createPolicyVersionRepository,
  type PolicyVersionRepository,
} from '../repositories/policyVersion.repository.js';
import type { RbacUserRepository } from '../repositories/rbacUser.repository.js';
import { createRoleRepository, type RoleRepository } from '../repositories/role.repository.js';

export type PermissionCheckMode = 'ALL' | 'ANY';

export interface ResolvedUserAuthorization {
  rbacContext: RbacContext;
  scope: UserScope;
}

export interface SeedRbacMetadataOptions {
  overwriteExistingRoles?: boolean;
  actorUserId?: string | null;
  initialPolicyVersion?: number;
}

export interface SeedRbacMetadataResult {
  permissionsUpserted: number;
  rolesCreated: number;
  rolesUpdated: number;
  policyVersion: number;
}

export interface CreateRbacServiceDeps {
  rbacUserRepository: Pick<RbacUserRepository, 'findActiveById'>;
  roleRepository: Pick<RoleRepository, 'findActiveByIdAndCode' | 'findActiveByCode'>;
  permissionRepository?: Partial<Pick<PermissionRepository, 'findAllActive' | 'findAll'>>;
  policyVersionRepository: Pick<PolicyVersionRepository, 'getPolicyVersion'>;
  rbacCache?: Pick<
    RbacCache,
    'getPolicyVersion' | 'setPolicyVersion' | 'getUserAuthz' | 'setUserAuthz' | 'invalidateUser'
  >;
  logger: AppLogger;
  now?: () => Date;
}

export interface RbacService {
  authorize(
    principal: AuthenticatedPrincipal,
    requiredPermissions: PermissionCode | readonly PermissionCode[],
    mode?: PermissionCheckMode,
  ): Promise<RbacContext>;
  resolveUserAuthorization(principal: AuthenticatedPrincipal): Promise<ResolvedUserAuthorization>;
  seedRbacMetadata(
    connection: Connection | DatabaseConnectionLike,
    options?: SeedRbacMetadataOptions,
  ): Promise<SeedRbacMetadataResult>;
}

function wrapDbFailure(logger: AppLogger, operation: string, err: unknown): never {
  if (err instanceof AppError) {
    throw err;
  }
  logger.error(
    {
      operation,
      err: sanitizeErrorForLog(err),
    },
    'Authoritative MongoDB RBAC lookup failed; failing closed',
  );
  throw new ServiceUnavailableError(
    'Authorization service is unavailable',
    ErrorCode.SERVICE_UNAVAILABLE,
  );
}

function normalizeRequiredPermissions(
  requiredPermissions: PermissionCode | readonly string[],
): PermissionCode[] {
  const rawList = Array.isArray(requiredPermissions) ? requiredPermissions : [requiredPermissions];

  if (rawList.length === 0) {
    throw new ForbiddenError('At least one permission is required', ErrorCode.FORBIDDEN);
  }

  const normalized: PermissionCode[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'string' || !isKnownPermissionCode(entry)) {
      throw new ForbiddenError('Unknown or wildcard permission is forbidden', ErrorCode.FORBIDDEN);
    }
    normalized.push(entry);
  }

  return normalized;
}

export async function seedRbacMetadata(
  connection: Connection | DatabaseConnectionLike,
  options: SeedRbacMetadataOptions = {},
): Promise<SeedRbacMetadataResult> {
  if (connection === null || connection.readyState !== 1) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  const getConnection = () => connection;
  const permissionRepository = createPermissionRepository(getConnection);
  const roleRepository = createRoleRepository(getConnection);
  const policyVersionRepository = createPolicyVersionRepository(getConnection);

  const actorUserId = options.actorUserId ?? null;
  let permissionsUpserted = 0;

  for (const perm of PERMISSION_CATALOG) {
    await permissionRepository.upsertPermission({
      code: perm.code,
      module: perm.module,
      action: perm.action,
      description: perm.description,
      isActive: true,
      actorUserId,
    });
    permissionsUpserted += 1;
  }

  let rolesCreated = 0;
  let rolesUpdated = 0;

  for (const roleCode of OFFICIAL_ROLES) {
    const result = await roleRepository.upsertSystemRole({
      code: roleCode,
      name: OFFICIAL_ROLE_NAMES[roleCode],
      description: `${OFFICIAL_ROLE_NAMES[roleCode]} official system role`,
      permissionCodes: ROLE_PERMISSION_MATRIX[roleCode],
      defaultScopeType: ROLE_DEFAULT_SCOPE_MAP[roleCode],
      overwriteExisting: options.overwriteExistingRoles ?? false,
      actorUserId,
    });
    if (result.created) {
      rolesCreated += 1;
    } else if (result.updated) {
      rolesUpdated += 1;
    }
  }

  const policyVersion = await policyVersionRepository.ensureInitialPolicyVersion(
    options.initialPolicyVersion ?? 1,
  );

  return {
    permissionsUpserted,
    rolesCreated,
    rolesUpdated,
    policyVersion,
  };
}

export function createRbacService(deps: CreateRbacServiceDeps): RbacService {
  const {
    rbacUserRepository,
    roleRepository,
    permissionRepository,
    policyVersionRepository,
    rbacCache,
    logger,
    now = () => new Date(),
  } = deps;

  async function resolvePolicyVersion(): Promise<number> {
    if (rbacCache !== undefined) {
      const cachedVersion = await rbacCache.getPolicyVersion();
      if (cachedVersion !== null) {
        return cachedVersion;
      }
    }

    let dbVersion: number;
    try {
      dbVersion = await policyVersionRepository.getPolicyVersion();
    } catch (err) {
      wrapDbFailure(logger, 'getPolicyVersion', err);
    }

    if (rbacCache !== undefined) {
      await rbacCache.setPolicyVersion(dbVersion);
    }

    return dbVersion;
  }

  async function loadActivePermissionSet(): Promise<Set<PermissionCode> | null> {
    if (permissionRepository === undefined) {
      return null;
    }

    try {
      if (typeof permissionRepository.findAll === 'function') {
        const allPermissions = await permissionRepository.findAll();
        if (allPermissions.length === 0) {
          return null;
        }
        const activeSet = new Set<PermissionCode>();
        for (const perm of allPermissions) {
          if (perm.isActive && !perm.isDeleted && isKnownPermissionCode(perm.code)) {
            activeSet.add(perm.code);
          }
        }
        return activeSet;
      }

      if (typeof permissionRepository.findAllActive === 'function') {
        const activePermissions = await permissionRepository.findAllActive();
        if (activePermissions.length === 0) {
          return null;
        }
        const activeSet = new Set<PermissionCode>();
        for (const perm of activePermissions) {
          if (perm.isActive && !perm.isDeleted && isKnownPermissionCode(perm.code)) {
            activeSet.add(perm.code);
          }
        }
        return activeSet;
      }

      return null;
    } catch (err) {
      wrapDbFailure(logger, 'loadActivePermissions', err);
    }
  }

  async function resolveUserAuthorization(
    principal: AuthenticatedPrincipal,
  ): Promise<ResolvedUserAuthorization> {
    if (!isOfficialRole(principal.roleCode)) {
      throw new ForbiddenError('Unauthorized role', ErrorCode.FORBIDDEN);
    }

    if (!isStrictObjectId(principal.userId)) {
      throw new ForbiddenError('Invalid user principal', ErrorCode.FORBIDDEN);
    }

    if (principal.status !== 'ACTIVE') {
      throw new ForbiddenError('User account is not active', ErrorCode.FORBIDDEN);
    }

    const policyVersion = await resolvePolicyVersion();

    if (rbacCache !== undefined) {
      const cached = await rbacCache.getUserAuthz(
        policyVersion,
        principal.tokenVersion,
        principal.userId,
      );

      if (cached !== null) {
        const roleMatches = cached.roleCode === principal.roleCode && cached.roleActive === true;
        if (roleMatches) {
          return {
            rbacContext: {
              roleCode: cached.roleCode,
              roleId: principal.roleId,
              effectivePermissions: [...cached.effectivePermissions],
              policyVersion,
              source: 'cache',
            },
            scope: {
              ...cached.scope,
              districtIds: [...cached.scope.districtIds],
              societyIds: [...cached.scope.societyIds],
              pacsIds: [...cached.scope.pacsIds],
              assignedCourseIds: [...cached.scope.assignedCourseIds],
            },
          };
        }

        logger.warn(
          {
            userId: principal.userId,
            cachedRole: cached.roleCode,
            principalRole: principal.roleCode,
            cachedRoleActive: cached.roleActive,
          },
          'Detected mismatched or inactive RBAC cache entry; evicting stale key',
        );
        await rbacCache.invalidateUser(principal.userId, policyVersion, principal.tokenVersion);
      }
    }

    let user: Awaited<ReturnType<RbacUserRepository['findActiveById']>>;
    try {
      user = await rbacUserRepository.findActiveById(principal.userId);
    } catch (err) {
      wrapDbFailure(logger, 'findActiveUserById', err);
    }

    if (
      user === null ||
      user.isDeleted ||
      user.status !== 'ACTIVE' ||
      !isOfficialRole(user.roleCode) ||
      user.roleCode !== principal.roleCode
    ) {
      throw new ForbiddenError('User authorization state is invalid', ErrorCode.FORBIDDEN);
    }

    let role: Awaited<ReturnType<RoleRepository['findActiveByIdAndCode']>>;
    try {
      role = await roleRepository.findActiveByIdAndCode(user.roleId.toString(), user.roleCode);
    } catch (err) {
      wrapDbFailure(logger, 'findActiveRoleByIdAndCode', err);
    }

    if (role === null || !role.isActive || role.isDeleted || role.code !== user.roleCode) {
      throw new ForbiddenError('Assigned role is missing or inactive', ErrorCode.FORBIDDEN);
    }

    const activePermissionSet = await loadActivePermissionSet();
    const denySet = new Set<string>(user.denyPermissions);
    const effectiveSet = new Set<PermissionCode>();

    for (const code of role.permissionCodes) {
      if (
        isKnownPermissionCode(code) &&
        (activePermissionSet === null || activePermissionSet.has(code)) &&
        !denySet.has(code)
      ) {
        effectiveSet.add(code);
      }
    }

    for (const code of user.allowPermissions) {
      if (
        isKnownPermissionCode(code) &&
        (activePermissionSet === null || activePermissionSet.has(code)) &&
        !denySet.has(code)
      ) {
        effectiveSet.add(code);
      }
    }

    const effectivePermissions = Array.from(effectiveSet);
    const scope = toUserScope(user.scope);

    if (rbacCache !== undefined) {
      await rbacCache.setUserAuthz(policyVersion, user.tokenVersion, user._id.toString(), {
        roleCode: user.roleCode,
        roleActive: role.isActive,
        effectivePermissions,
        scope,
        cachedAt: now().toISOString(),
      });
    }

    return {
      rbacContext: {
        roleCode: user.roleCode,
        roleId: role._id.toString(),
        effectivePermissions,
        policyVersion,
        source: 'db',
      },
      scope,
    };
  }

  async function authorize(
    principal: AuthenticatedPrincipal,
    requiredPermissions: PermissionCode | readonly PermissionCode[],
    mode: PermissionCheckMode = 'ALL',
  ): Promise<RbacContext> {
    if (!isOfficialRole(principal.roleCode)) {
      throw new ForbiddenError('Unauthorized role', ErrorCode.FORBIDDEN);
    }

    const normalizedRequired = normalizeRequiredPermissions(requiredPermissions);

    if (mode !== 'ALL' && mode !== 'ANY') {
      throw new ForbiddenError('Invalid permission evaluation mode', ErrorCode.FORBIDDEN);
    }

    const { rbacContext } = await resolveUserAuthorization(principal);
    const effectiveSet = new Set<PermissionCode>(rbacContext.effectivePermissions);

    const granted =
      mode === 'ALL'
        ? normalizedRequired.every((perm) => effectiveSet.has(perm))
        : normalizedRequired.some((perm) => effectiveSet.has(perm));

    if (!granted) {
      throw new ForbiddenError('Insufficient permissions', ErrorCode.FORBIDDEN);
    }

    return rbacContext;
  }

  return {
    authorize,
    resolveUserAuthorization,
    seedRbacMetadata,
  };
}

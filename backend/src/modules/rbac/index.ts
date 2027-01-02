import type { RequestHandler, Router } from 'express';
import type { AppLogger } from '../../config/logger.js';
import {
  createApplyDataScopeMiddleware,
  type ScopeAuditRecorder,
} from '../../middleware/applyDataScope.js';
import {
  checkSessionActive,
  checkTokenVersion,
  createRequirePermissionMiddleware,
} from '../../middleware/requirePermission.js';
import type { RedisClientLike } from '../../redis/types.js';
import type { ApplyDataScopeOptions, PermissionCode } from '../../types/rbac.js';
import {
  createAuthAuditRepository,
  type AuthAuditRepository,
} from '../auth/repositories/authAudit.repository.js';
import type { PasswordHasher } from '../auth/crypto/password.js';
import {
  createSessionRepository,
  type SessionRepository,
} from '../auth/repositories/session.repository.js';
import { createRbacCache, type RbacCache, type SecurityRedisLike } from './cache/rbacCache.js';
import { createRbacController, type RbacController } from './controllers/rbac.controller.js';
import type { RbacConnectionProvider } from './models/index.js';
import {
  createDepartmentRepository,
  type DepartmentRepository,
} from './repositories/department.repository.js';
import {
  createPermissionRepository,
  type PermissionRepository,
} from './repositories/permission.repository.js';
import {
  createPolicyVersionRepository,
  type PolicyVersionRepository,
} from './repositories/policyVersion.repository.js';
import {
  createRbacUserRepository,
  type RbacUserRepository,
} from './repositories/rbacUser.repository.js';
import { createRoleRepository, type RoleRepository } from './repositories/role.repository.js';
import {
  createPermissionsRouter,
  createRolesRouter,
  createUsersRouter,
} from './routes/rbac.routes.js';
import {
  createScopeService,
  type ScopeService,
  type ScopeServiceAuditRecorder,
} from './scope/scopeService.js';
import { createRbacService, type RbacService } from './services/rbac.service.js';
import { createRbacAdminService, type RbacAdminService } from './services/rbacAdmin.service.js';
import {
  createUserManagementService,
  type UserManagementService,
} from './services/userManagement.service.js';

export interface CreateRbacModuleDeps {
  env: { REDIS_KEY_PREFIX: string };
  logger: AppLogger;
  getDatabaseConnection: RbacConnectionProvider;
  getRedisSecurityClient: () => SecurityRedisLike | RedisClientLike | null;
  authenticate: RequestHandler;
  sessionRepository?: Pick<SessionRepository, 'revokeAllByUserId'>;
  authAuditRepository?: Pick<AuthAuditRepository, 'append'>;
  permissionRepository?: PermissionRepository;
  roleRepository?: RoleRepository;
  departmentRepository?: DepartmentRepository;
  rbacUserRepository?: RbacUserRepository;
  policyVersionRepository?: PolicyVersionRepository;
  rbacCache?: RbacCache;
  rbacService?: RbacService;
  scopeService?: ScopeService;
  rbacAdminService?: RbacAdminService;
  passwordHasher?: Pick<PasswordHasher, 'hashPassword' | 'validatePasswordComplexity'>;
  userManagementService?: UserManagementService;
  now?: () => Date;
}

export interface RbacModule {
  permissionsRouter: Router;
  rolesRouter: Router;
  usersRouter: Router;
  permissionRepository: PermissionRepository;
  roleRepository: RoleRepository;
  departmentRepository: DepartmentRepository;
  rbacUserRepository: RbacUserRepository;
  policyVersionRepository: PolicyVersionRepository;
  rbacCache: RbacCache;
  rbacService: RbacService;
  scopeService: ScopeService;
  rbacAdminService: RbacAdminService;
  rbacController: RbacController;
  requirePermission: (permissions: PermissionCode | readonly PermissionCode[]) => RequestHandler;
  requireAnyPermission: (permissions: readonly PermissionCode[]) => RequestHandler;
  checkSessionActive: RequestHandler;
  checkTokenVersion: RequestHandler;
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export function createRbacModule(deps: CreateRbacModuleDeps): RbacModule {
  const { env, logger, getDatabaseConnection, getRedisSecurityClient, authenticate, now } = deps;

  const permissionRepository =
    deps.permissionRepository ?? createPermissionRepository(getDatabaseConnection);
  const roleRepository = deps.roleRepository ?? createRoleRepository(getDatabaseConnection);
  const departmentRepository =
    deps.departmentRepository ?? createDepartmentRepository(getDatabaseConnection);
  const rbacUserRepository =
    deps.rbacUserRepository ?? createRbacUserRepository(getDatabaseConnection);
  const policyVersionRepository =
    deps.policyVersionRepository ?? createPolicyVersionRepository(getDatabaseConnection);
  const sessionRepository =
    deps.sessionRepository ?? createSessionRepository(getDatabaseConnection);
  const authAuditRepository =
    deps.authAuditRepository ?? createAuthAuditRepository(getDatabaseConnection);

  const rbacCache =
    deps.rbacCache ??
    createRbacCache({
      env,
      getRedisSecurityClient,
      logger,
    });

  const auditRecorder: ScopeAuditRecorder & ScopeServiceAuditRecorder = {
    async record(event) {
      await authAuditRepository.append({
        actorUserId: event.actorUserId ?? null,
        actorLoginId: event.actorLoginId ?? null,
        actorRole: event.actorRole ?? 'ANONYMOUS',
        action: event.action,
        module: event.module,
        recordRef: event.recordRef ?? null,
        recordId: event.recordId ?? null,
        districtId: event.districtId ?? null,
        societyId: event.societyId ?? null,
        pacsId: event.pacsId ?? null,
        outcome: event.outcome,
        severity: event.severity,
        reason: event.reason ?? null,
        ipAddress: event.ipAddress,
        userAgent: event.userAgent,
        requestId: event.requestId,
      });
    },
  };

  const scopeService =
    deps.scopeService ??
    createScopeService({
      departmentLookup: {
        findActiveById: (departmentId) => departmentRepository.findActiveById(departmentId),
        getCachedDepartment: (departmentId) => rbacCache.getDepartment(departmentId),
        setCachedDepartment: (department) => rbacCache.setDepartment(department.id, department),
      },
      auditRecorder,
      logger,
    });

  const rbacService =
    deps.rbacService ??
    createRbacService({
      rbacUserRepository,
      roleRepository,
      permissionRepository,
      policyVersionRepository,
      rbacCache,
      logger,
      ...(now !== undefined ? { now } : {}),
    });

  const { requirePermission, requireAnyPermission } = createRequirePermissionMiddleware({
    rbacService,
    logger,
    authAuditRepository,
  });

  const applyDataScope = createApplyDataScopeMiddleware({
    scopeService,
    logger,
    auditRecorder,
  });

  const rbacAdminService =
    deps.rbacAdminService ??
    createRbacAdminService({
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
      ...(now !== undefined ? { now } : {}),
    });

  const userManagementService =
    deps.userManagementService ??
    (deps.passwordHasher !== undefined
      ? createUserManagementService({
          rbacUserRepository,
          roleRepository,
          departmentRepository,
          sessionRepository,
          authAuditRepository,
          passwordHasher: deps.passwordHasher,
          rbacCache,
          getDatabaseConnection,
          logger,
          ...(now !== undefined ? { now } : {}),
        })
      : undefined);

  const rbacController = createRbacController({
    rbacAdminService,
    ...(userManagementService !== undefined ? { userManagementService } : {}),
  });

  const permissionsRouter = createPermissionsRouter({
    controller: rbacController,
    authenticate,
    requirePermission,
    applyDataScope,
  });

  const rolesRouter = createRolesRouter({
    controller: rbacController,
    authenticate,
    requirePermission,
    applyDataScope,
  });

  const usersRouter = createUsersRouter({
    controller: rbacController,
    authenticate,
    requirePermission,
    applyDataScope,
  });

  return {
    permissionsRouter,
    rolesRouter,
    usersRouter,
    permissionRepository,
    roleRepository,
    departmentRepository,
    rbacUserRepository,
    policyVersionRepository,
    rbacCache,
    rbacService,
    scopeService,
    rbacAdminService,
    rbacController,
    requirePermission,
    requireAnyPermission,
    checkSessionActive,
    checkTokenVersion,
    applyDataScope,
  };
}

export * from './constants.js';
export * from './models/index.js';
export * from './repositories/department.repository.js';
export * from './repositories/permission.repository.js';
export * from './repositories/policyVersion.repository.js';
export * from './repositories/rbacUser.repository.js';
export * from './repositories/role.repository.js';
export * from './cache/rbacCache.js';
export * as filesPolicy from './scope/filesPolicy.js';
export {
  canAcknowledgeFile,
  canForwardFile,
  canReturnFile,
  type FileIdLike,
  type FilePolicyPrincipal,
  type FilePolicyRecord,
} from './scope/filesPolicy.js';
export * as scopeFilterBuilder from './scope/scopeFilterBuilder.js';
export {
  assertSafeFilterValue,
  authorizeBankSensitiveReveal,
  buildScopedAggregationPipeline,
  buildScopeFilter,
  getUserDirectoryProjection,
  isDocumentInScope,
  mergeScopeFilter,
  scopedLookupStage,
  validateBankAccountOwnerScope,
  type AuthorizeBankSensitiveRevealInput,
  type AuthorizeBankSensitiveRevealResult,
  type BankAccountOwnerScopeInput,
  type BankRevealAuditEventPayload,
  type ScopedAggregationOptions,
  type ValidatedBankAccountOwnerScope,
} from './scope/scopeFilterBuilder.js';
export * from './scope/scopeResolver.js';
export {
  createScopeService,
  type ScopeService,
  type ScopeServiceAuditEvent,
  type ScopeServiceAuditRecorder,
  type ScopeServiceDeps,
  type ScopedAggregateChain,
  type ScopedAggregateExecutionOptions,
  type ScopedBulkWriteOperation,
  type ScopedBulkWriteOptions,
  type ScopedCountOptions,
  type ScopedDeleteOptions,
  type ScopedExportOptions,
  type ScopedFindByIdOptions,
  type ScopedFindOneOptions,
  type ScopedFindOptions,
  type ScopedModelLike,
  type ScopedMutationOptions,
  type ScopedQueryChain,
  type ScopedSoftDeleteOptions,
  type ValidateRelatedRecordScopeInput,
} from './scope/scopeService.js';
export * from './services/rbac.service.js';
export * from './services/rbacAdmin.service.js';
export {
  createRbacController,
  type RbacController,
  type RbacControllerDeps,
} from './controllers/rbac.controller.js';
export {
  createPermissionsRouter,
  createRolesRouter,
  createUsersRouter,
  type CreateRbacRoutersDeps,
} from './routes/rbac.routes.js';
export * from './validators/rbac.schemas.js';
export {
  checkSessionActive,
  checkTokenVersion,
  createRequirePermissionMiddleware,
  type RbacAuditRecorder,
  type RequirePermissionMiddleware,
  type RequirePermissionMiddlewareDeps,
} from '../../middleware/requirePermission.js';
export {
  applyDataScope,
  createApplyDataScopeMiddleware,
  type ApplyDataScopeDeps,
  type ScopeAuditRecorder,
  type ScopeMiddlewareAuditEvent,
} from '../../middleware/applyDataScope.js';

import type { ClientSession, Connection } from 'mongoose';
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
import type { OfficialRole, UserScope } from '../../../types/auth.js';
import type { UserDirectoryDto } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { SESSION_REVOKE_REASONS } from '../../auth/constants.js';
import type { PasswordHasher } from '../../auth/crypto/password.js';
import { toUserScope, type UserRecord } from '../../auth/models/user.model.js';
import type { AuthAuditRepository } from '../../auth/repositories/authAudit.repository.js';
import type { SessionRepository } from '../../auth/repositories/session.repository.js';
import type { RbacCache } from '../cache/rbacCache.js';
import {
  isRoleScopeAllowed,
  isStrictObjectId,
  RBAC_AUDIT_ACTIONS,
} from '../constants.js';
import type { RbacConnectionProvider } from '../models/index.js';
import type { DepartmentRepository } from '../repositories/department.repository.js';
import type { RbacUserRepository } from '../repositories/rbacUser.repository.js';
import type { RoleRepository } from '../repositories/role.repository.js';
import type { RbacAdminActorContext } from './rbacAdmin.service.js';
import type {
  CreateUserBodyInput,
  UpdateUserStatusBodyInput,
} from '../validators/rbac.schemas.js';

export interface CreateUserCommand extends RbacAdminActorContext {
  body: CreateUserBodyInput;
}

export interface UpdateUserStatusCommand extends RbacAdminActorContext {
  targetUserId: string;
  body: UpdateUserStatusBodyInput;
  ifMatchHeader?: string | string[] | undefined;
}

export interface DeleteUserCommand extends RbacAdminActorContext {
  targetUserId: string;
  ifMatchHeader?: string | string[] | undefined;
}

export interface DeleteUserResult {
  deleted: true;
  id: string;
  loginId: string;
  deletedAt: string;
}

export interface UserManagementServiceDeps {
  rbacUserRepository: Pick<
    RbacUserRepository,
    | 'findActiveById'
    | 'findByLoginId'
    | 'createUser'
    | 'updateStatusWithVersion'
    | 'softDeleteWithVersion'
    | 'countActiveCentralAdmins'
  >;
  roleRepository: Pick<RoleRepository, 'findActiveByCode'>;
  departmentRepository: Pick<DepartmentRepository, 'findActiveById'>;
  sessionRepository: Pick<SessionRepository, 'revokeAllByUserId'>;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  passwordHasher: Pick<PasswordHasher, 'hashPassword' | 'validatePasswordComplexity'>;
  rbacCache?: Pick<RbacCache, 'invalidateUser'>;
  getDatabaseConnection?: RbacConnectionProvider;
  logger: AppLogger;
  now?: () => Date;
}

export interface UserManagementService {
  createUser(cmd: CreateUserCommand): Promise<UserDirectoryDto>;
  updateUserStatus(cmd: UpdateUserStatusCommand): Promise<UserDirectoryDto>;
  deleteUser(cmd: DeleteUserCommand): Promise<DeleteUserResult>;
}

const IF_MATCH_VERSION_REGEX = /^(?:W\/)?"?(?:v)?([1-9]\d*)"?$/i;

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

function isUnsupportedTransactionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const candidate = err as { code?: unknown; codeName?: unknown; message?: unknown };
  if (candidate.code === 20 || candidate.codeName === 'IllegalOperation') return true;
  if (typeof candidate.message === 'string') {
    const msg = candidate.message.toLowerCase();
    return (
      msg.includes('transaction numbers are only allowed on a replica set') ||
      msg.includes('transactions are not supported')
    );
  }
  return false;
}

function parseIfMatchVersion(headerValue: string | string[] | undefined): number | undefined {
  if (headerValue === undefined) return undefined;
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw !== 'string') {
    throw new ValidationError('Invalid If-Match header format', [
      { field: 'If-Match', message: 'If-Match must be formatted as "v<version>" or "<version>"' },
    ]);
  }
  const match = IF_MATCH_VERSION_REGEX.exec(raw.trim());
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
    throw new ConflictError(
      'Version mismatch between request body and If-Match header',
      ErrorCode.CONFLICT_STALE_VERSION,
    );
  }
  const resolved = bodyVersion ?? headerVersion;
  if (resolved === undefined) {
    throw new ValidationError('Version concurrency token is required', [
      { field: 'expectedVersion', message: 'Provide expectedVersion or If-Match header' },
    ]);
  }
  return resolved;
}

function normalizeScope(input: CreateUserBodyInput['scope']): UserScope {
  return {
    type: input.type,
    districtId: input.districtId ?? null,
    societyId: input.societyId ?? null,
    pacsId: input.pacsId ?? null,
    departmentId: input.departmentId ?? null,
    districtIds: [...(input.districtIds ?? [])],
    societyIds: [...(input.societyIds ?? [])],
    pacsIds: [...(input.pacsIds ?? [])],
    assignedCourseIds: [...(input.assignedCourseIds ?? [])],
  };
}

function toSafeUserDirectoryDto(user: UserRecord, actorRole: OfficialRole): UserDirectoryDto {
  const base: UserDirectoryDto = {
    id: user._id.toString(),
    loginId: user.loginId,
    fullName: user.fullName,
    ...(user.email !== undefined ? { email: user.email } : {}),
    ...(user.mobile !== undefined ? { mobile: user.mobile } : {}),
    roleId: user.roleId.toString(),
    roleCode: user.roleCode,
    scope: toUserScope(user.scope),
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt !== null ? user.lastLoginAt.toISOString() : null,
    version: user.version,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };

  if (actorRole !== 'CEO_DRC') {
    base.allowPermissions = [...user.allowPermissions];
    base.denyPermissions = [...user.denyPermissions];
  }
  return base;
}

async function runInTransaction<T>(
  getDatabaseConnection: RbacConnectionProvider | undefined,
  work: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> {
  const conn = getDatabaseConnection?.() as Connection | null | undefined;
  if (conn === null || conn === undefined || typeof conn.startSession !== 'function') {
    return work(undefined);
  }

  let session: ClientSession;
  try {
    session = await conn.startSession();
  } catch {
    return work(undefined);
  }

  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    if (isUnsupportedTransactionError(err)) {
      return work(undefined);
    }
    throw err;
  } finally {
    await session.endSession().catch(() => undefined);
  }
}

export function createUserManagementService(
  deps: UserManagementServiceDeps,
): UserManagementService {
  const {
    rbacUserRepository,
    roleRepository,
    departmentRepository,
    sessionRepository,
    authAuditRepository,
    passwordHasher,
    rbacCache,
    getDatabaseConnection,
    logger,
    now = () => new Date(),
  } = deps;

  return {
    async createUser(cmd: CreateUserCommand): Promise<UserDirectoryDto> {
      const { actor, body, requestContext } = cmd;

      // Only CENTRAL_ADMIN may provision CENTRAL_ADMIN accounts or global ALL scope
      if (
        (body.roleCode === 'CENTRAL_ADMIN' || body.scope.type === 'ALL') &&
        actor.roleCode !== 'CENTRAL_ADMIN'
      ) {
        throw new ForbiddenError(
          'Only a Central Administrator may assign the CENTRAL_ADMIN role or ALL scope',
          ErrorCode.FORBIDDEN,
        );
      }

      if (!isRoleScopeAllowed(body.roleCode, body.scope.type)) {
        throw new ValidationError('Invalid scope type for selected role', [
          {
            field: 'scope.type',
            message: `Scope "${body.scope.type}" is not permitted for role "${body.roleCode}"`,
          },
        ]);
      }

      // Enforce password policy without exposing password bytes
      passwordHasher.validatePasswordComplexity(body.password, body.loginId);

      const normalizedScope = normalizeScope(body.scope);
      if (normalizedScope.departmentId !== null) {
        const dept = await departmentRepository.findActiveById(normalizedScope.departmentId);
        if (dept === null) {
          throw new ValidationError('Referenced department does not exist or is inactive', [
            { field: 'scope.departmentId', message: 'Invalid or inactive departmentId' },
          ]);
        }
      }

      // Ensure non-CENTRAL_ADMIN creators cannot assign outside their own society/district scope
      if (actor.roleCode !== 'CENTRAL_ADMIN') {
        if (
          actor.scope.type === 'SOCIETY' &&
          normalizedScope.societyId !== actor.scope.societyId
        ) {
          throw new ForbiddenError(
            'Cannot create a user outside your assigned society scope',
            ErrorCode.FORBIDDEN,
          );
        }
        if (
          actor.scope.type === 'DISTRICT' &&
          normalizedScope.districtId !== actor.scope.districtId
        ) {
          throw new ForbiddenError(
            'Cannot create a user outside your assigned district scope',
            ErrorCode.FORBIDDEN,
          );
        }
      }

      try {
        const roleDoc = await roleRepository.findActiveByCode(body.roleCode);
        if (roleDoc === null) {
          throw new ValidationError('Selected role is not active or not configured', [
            { field: 'roleCode', message: `Active role "${body.roleCode}" not found` },
          ]);
        }

        const existing = await rbacUserRepository.findByLoginId(body.loginId);
        if (existing !== null) {
          throw new ConflictError(
            `Login ID "${body.loginId}" is already registered`,
            ErrorCode.CONFLICT_STALE_VERSION,
          );
        }

        const { hash: passwordHash, pepperVersion } = await passwordHasher.hashPassword(
          body.password,
        );
        const timestamp = now();

        const createdUser = await runInTransaction(getDatabaseConnection, async (session) => {
          const saved = await rbacUserRepository.createUser({
            loginId: body.loginId,
            fullName: body.fullName,
            ...(body.email !== undefined ? { email: body.email } : {}),
            ...(body.mobile !== undefined ? { mobile: body.mobile } : {}),
            passwordHash,
            pepperVersion,
            mustChangePassword: body.mustChangePassword ?? true,
            roleId: roleDoc._id.toString(),
            roleCode: body.roleCode,
            scope: normalizedScope,
            actorUserId: actor.userId,
            now: timestamp,
            ...(session !== undefined ? { session } : {}),
          });

          const auditPayload = {
            actorUserId: actor.userId,
            actorLoginId: actor.loginId,
            actorRole: actor.roleCode,
            action: RBAC_AUDIT_ACTIONS.USER_CREATED,
            module: 'users',
            recordRef: saved.loginId,
            recordId: saved._id.toString(),
            districtId: normalizedScope.districtId,
            societyId: normalizedScope.societyId,
            pacsId: normalizedScope.pacsId,
            previousValue: null,
            updatedValue: {
              loginId: saved.loginId,
              fullName: saved.fullName,
              roleCode: saved.roleCode,
              scope: normalizedScope,
              status: saved.status,
              mustChangePassword: saved.mustChangePassword,
              version: saved.version,
            },
            outcome: 'SUCCESS' as const,
            severity: 'HIGH' as const,
            ipAddress: requestContext.ipAddress,
            userAgent: requestContext.userAgent,
            requestId: requestContext.requestId,
            createdAt: timestamp,
          };

          if (session !== undefined) {
            await authAuditRepository.append(auditPayload, session);
          } else {
            await authAuditRepository.append(auditPayload);
          }

          return saved;
        });

        return toSafeUserDirectoryDto(createdUser, actor.roleCode);
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isDuplicateKeyError(err)) {
          throw new ConflictError(
            `Login ID "${body.loginId}" is already registered`,
            ErrorCode.CONFLICT_STALE_VERSION,
          );
        }
        logger.error(
          { operation: 'createUser', err: sanitizeErrorForLog(err) },
          'Failed to create user account',
        );
        throw new ServiceUnavailableError(
          'User creation service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },

    async updateUserStatus(cmd: UpdateUserStatusCommand): Promise<UserDirectoryDto> {
      const { actor, targetUserId, body, ifMatchHeader, requestContext } = cmd;

      if (!isStrictObjectId(targetUserId)) {
        throw new NotFoundError('User not found');
      }

      const expectedVersion = resolveExpectedVersion(body.expectedVersion, ifMatchHeader);

      if (actor.userId === targetUserId && body.status !== 'ACTIVE') {
        throw new ForbiddenError(
          'You cannot deactivate or lock your own active account',
          ErrorCode.FORBIDDEN,
        );
      }

      try {
        const targetUser = await rbacUserRepository.findActiveById(targetUserId);
        if (targetUser === null) {
          throw new NotFoundError('User not found');
        }

        if (targetUser.roleCode === 'CENTRAL_ADMIN' && actor.roleCode !== 'CENTRAL_ADMIN') {
          throw new ForbiddenError(
            'Only a Central Administrator may modify a CENTRAL_ADMIN account status',
            ErrorCode.FORBIDDEN,
          );
        }

        const shouldRevokeSessions = body.status !== 'ACTIVE';
        const timestamp = now();

        const updatedUser = await runInTransaction(getDatabaseConnection, async (session) => {
          if (
            targetUser.roleCode === 'CENTRAL_ADMIN' &&
            targetUser.status === 'ACTIVE' &&
            body.status !== 'ACTIVE'
          ) {
            const activeAdmins = await rbacUserRepository.countActiveCentralAdmins(session);
            if (activeAdmins <= 1) {
              throw new ConflictError(
                'Cannot deactivate or lock the last active Central Administrator',
                ErrorCode.CONFLICT_STALE_VERSION,
              );
            }
          }

          const saved = await rbacUserRepository.updateStatusWithVersion({
            userId: targetUserId,
            expectedVersion,
            status: body.status,
            bumpTokenVersion: shouldRevokeSessions,
            actorUserId: actor.userId,
            ...(session !== undefined ? { session } : {}),
          });

          if (saved === null) {
            const stillExists = await rbacUserRepository.findActiveById(targetUserId).catch(() => null);
            if (stillExists !== null) {
              throw new ConflictError(
                'User record has been modified by another administrator; refresh and retry',
                ErrorCode.CONFLICT_STALE_VERSION,
              );
            }
            throw new NotFoundError('User not found');
          }

          if (shouldRevokeSessions) {
            if (session !== undefined) {
              await sessionRepository.revokeAllByUserId(
                targetUserId,
                SESSION_REVOKE_REASONS.SESSION_REVOKED,
                timestamp,
                session,
              );
            } else {
              await sessionRepository.revokeAllByUserId(
                targetUserId,
                SESSION_REVOKE_REASONS.SESSION_REVOKED,
                timestamp,
              );
            }
          }

          const auditPayload = {
            actorUserId: actor.userId,
            actorLoginId: actor.loginId,
            actorRole: actor.roleCode,
            action: RBAC_AUDIT_ACTIONS.USER_STATUS_CHANGED,
            module: 'users',
            recordRef: saved.loginId,
            recordId: targetUserId,
            districtId: saved.scope.districtId ? saved.scope.districtId.toString() : null,
            societyId: saved.scope.societyId ? saved.scope.societyId.toString() : null,
            pacsId: saved.scope.pacsId ? saved.scope.pacsId.toString() : null,
            previousValue: { status: targetUser.status, version: targetUser.version },
            updatedValue: { status: saved.status, version: saved.version },
            reason: body.reason ?? null,
            outcome: 'SUCCESS' as const,
            severity: 'HIGH' as const,
            ipAddress: requestContext.ipAddress,
            userAgent: requestContext.userAgent,
            requestId: requestContext.requestId,
            createdAt: timestamp,
          };

          if (session !== undefined) {
            await authAuditRepository.append(auditPayload, session);
          } else {
            await authAuditRepository.append(auditPayload);
          }

          return saved;
        });

        if (rbacCache !== undefined) {
          await rbacCache.invalidateUser(targetUserId, undefined, targetUser.tokenVersion);
          if (updatedUser.tokenVersion !== targetUser.tokenVersion) {
            await rbacCache.invalidateUser(targetUserId, undefined, updatedUser.tokenVersion);
          }
        }

        return toSafeUserDirectoryDto(updatedUser, actor.roleCode);
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error(
          { operation: 'updateUserStatus', err: sanitizeErrorForLog(err) },
          'Failed to update user account status',
        );
        throw new ServiceUnavailableError(
          'User status update service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },

    async deleteUser(cmd: DeleteUserCommand): Promise<DeleteUserResult> {
      const { actor, targetUserId, ifMatchHeader, requestContext } = cmd;

      if (actor.roleCode !== 'CENTRAL_ADMIN') {
        throw new ForbiddenError(
          'Only a Central Administrator may delete user accounts',
          ErrorCode.FORBIDDEN,
        );
      }

      if (!isStrictObjectId(targetUserId)) {
        throw new NotFoundError('User not found');
      }

      if (actor.userId === targetUserId) {
        throw new ForbiddenError(
          'You cannot delete your own active Central Administrator account',
          ErrorCode.FORBIDDEN,
        );
      }

      const expectedVersion =
        ifMatchHeader !== undefined ? parseIfMatchVersion(ifMatchHeader) : undefined;

      try {
        const targetUser = await rbacUserRepository.findActiveById(targetUserId);
        if (targetUser === null) {
          throw new NotFoundError('User not found or already deleted');
        }

        const timestamp = now();

        const deletedUser = await runInTransaction(getDatabaseConnection, async (session) => {
          if (targetUser.roleCode === 'CENTRAL_ADMIN' && targetUser.status === 'ACTIVE') {
            const activeAdmins = await rbacUserRepository.countActiveCentralAdmins(session);
            if (activeAdmins <= 1) {
              throw new ConflictError(
                'Cannot delete the last active Central Administrator account',
                ErrorCode.CONFLICT_STALE_VERSION,
              );
            }
          }

          const saved = await rbacUserRepository.softDeleteWithVersion({
            userId: targetUserId,
            ...(expectedVersion !== undefined ? { expectedVersion } : {}),
            actorUserId: actor.userId,
            deletedAt: timestamp,
            ...(session !== undefined ? { session } : {}),
          });

          if (saved === null) {
            const stillExists = await rbacUserRepository.findActiveById(targetUserId).catch(() => null);
            if (stillExists !== null) {
              throw new ConflictError(
                'User record has been modified by another administrator; refresh and retry',
                ErrorCode.CONFLICT_STALE_VERSION,
              );
            }
            throw new NotFoundError('User not found or already deleted');
          }

          if (session !== undefined) {
            await sessionRepository.revokeAllByUserId(
              targetUserId,
              SESSION_REVOKE_REASONS.SESSION_REVOKED,
              timestamp,
              session,
            );
          } else {
            await sessionRepository.revokeAllByUserId(
              targetUserId,
              SESSION_REVOKE_REASONS.SESSION_REVOKED,
              timestamp,
            );
          }

          const auditPayload = {
            actorUserId: actor.userId,
            actorLoginId: actor.loginId,
            actorRole: actor.roleCode,
            action: RBAC_AUDIT_ACTIONS.USER_DELETED,
            module: 'users',
            recordRef: saved.loginId,
            recordId: targetUserId,
            districtId: saved.scope.districtId ? saved.scope.districtId.toString() : null,
            societyId: saved.scope.societyId ? saved.scope.societyId.toString() : null,
            pacsId: saved.scope.pacsId ? saved.scope.pacsId.toString() : null,
            previousValue: {
              loginId: targetUser.loginId,
              roleCode: targetUser.roleCode,
              status: targetUser.status,
              isDeleted: false,
              version: targetUser.version,
            },
            updatedValue: {
              loginId: saved.loginId,
              roleCode: saved.roleCode,
              status: saved.status,
              isDeleted: true,
              deletedAt: timestamp.toISOString(),
              version: saved.version,
            },
            reason: 'soft_delete_by_central_admin',
            outcome: 'SUCCESS' as const,
            severity: 'HIGH' as const,
            ipAddress: requestContext.ipAddress,
            userAgent: requestContext.userAgent,
            requestId: requestContext.requestId,
            createdAt: timestamp,
          };

          if (session !== undefined) {
            await authAuditRepository.append(auditPayload, session);
          } else {
            await authAuditRepository.append(auditPayload);
          }

          return saved;
        });

        if (rbacCache !== undefined) {
          await rbacCache.invalidateUser(targetUserId, undefined, targetUser.tokenVersion);
          if (deletedUser.tokenVersion !== targetUser.tokenVersion) {
            await rbacCache.invalidateUser(targetUserId, undefined, deletedUser.tokenVersion);
          }
        }

        return {
          deleted: true,
          id: deletedUser._id.toString(),
          loginId: deletedUser.loginId,
          deletedAt: timestamp.toISOString(),
        };
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error(
          { operation: 'deleteUser', err: sanitizeErrorForLog(err) },
          'Failed to soft-delete user account',
        );
        throw new ServiceUnavailableError(
          'User deletion service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },
  };
}

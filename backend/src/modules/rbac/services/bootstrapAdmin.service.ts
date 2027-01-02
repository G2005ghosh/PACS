import type { Connection } from 'mongoose';
import { z } from 'zod';
import type { AppLogger } from '../../../config/logger.js';
import type { DatabaseConnectionLike } from '../../../database/mongoose.js';
import {
  ConflictError,
  ErrorCode,
  ForbiddenError,
  ValidationError,
} from '../../../shared/errors.js';
import type { SafeUserDto } from '../../../types/auth.js';
import type { PasswordHasher } from '../../auth/crypto/password.js';
import { getAuthModels, toSafeUserDto } from '../../auth/models/index.js';
import { createAuthAuditRepository } from '../../auth/repositories/authAudit.repository.js';
import { getRbacModels } from '../models/index.js';
import { createPermissionRepository } from '../repositories/permission.repository.js';
import { createPolicyVersionRepository } from '../repositories/policyVersion.repository.js';
import { createRbacUserRepository } from '../repositories/rbacUser.repository.js';
import { createRoleRepository } from '../repositories/role.repository.js';
import { createRbacService } from './rbac.service.js';

export const BOOTSTRAP_ADMIN_ENV_VAR = 'ALLOW_INITIAL_ADMIN_BOOTSTRAP';
export const BOOTSTRAP_AUDIT_ACTION = 'INITIAL_ADMIN_BOOTSTRAPPED';

export const bootstrapAdminInputSchema = z
  .object({
    loginId: z
      .string()
      .trim()
      .toLowerCase()
      .min(3, 'Login ID must be at least 3 characters')
      .max(64, 'Login ID must not exceed 64 characters')
      .refine((value) => !/\s/.test(value), 'Login ID must not contain spaces'),
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(150, 'Full name must not exceed 150 characters'),
    email: z.string().trim().toLowerCase().email('Invalid email address').optional(),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    confirmPassword: z.string().min(1),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export type BootstrapAdminInput = z.infer<typeof bootstrapAdminInputSchema>;

export interface BootstrapAdminDeps {
  connection: Connection | DatabaseConnectionLike;
  passwordHasher: Pick<PasswordHasher, 'hashPassword' | 'validatePasswordComplexity'>;
  logger: AppLogger;
  envFlags: Record<string, string | undefined>;
  now?: () => Date;
}

export interface BootstrapAdminResult {
  user: SafeUserDto;
  permissionsSeeded: number;
  rolesCreated: number;
  auditEventId: string;
}

/**
 * Fails closed unless the operator explicitly opts in via
 * ALLOW_INITIAL_ADMIN_BOOTSTRAP=true.
 */
export function assertBootstrapAllowed(envFlags: Record<string, string | undefined>): void {
  if (envFlags[BOOTSTRAP_ADMIN_ENV_VAR] !== 'true') {
    throw new ForbiddenError(
      `Initial admin bootstrap is disabled. Set ${BOOTSTRAP_ADMIN_ENV_VAR}=true to run this one-time setup.`,
      ErrorCode.FORBIDDEN,
    );
  }
}

/**
 * Validates and normalizes initial administrator input without altering password bytes.
 * Throws ValidationError with field-level details (never including password values).
 */
export function validateBootstrapAdminInput(
  rawInput: BootstrapAdminInput,
  passwordHasher: Pick<PasswordHasher, 'validatePasswordComplexity'>,
): { loginId: string; fullName: string; email?: string; password: string } {
  const parsed = bootstrapAdminInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      'Invalid initial administrator input',
      parsed.error.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join('.') : 'input',
        message: issue.message,
      })),
    );
  }

  const { loginId, fullName, email, password } = parsed.data;
  passwordHasher.validatePasswordComplexity(password, loginId);

  return {
    loginId,
    fullName,
    ...(email !== undefined ? { email } : {}),
    password,
  };
}

/**
 * Provisions the single initial CENTRAL_ADMIN account with global (ALL) scope.
 * Refuses to execute if an active CENTRAL_ADMIN already exists or if the
 * explicit environment flag is absent.
 */
export async function bootstrapInitialCentralAdmin(
  deps: BootstrapAdminDeps,
  rawInput: BootstrapAdminInput,
): Promise<BootstrapAdminResult> {
  assertBootstrapAllowed(deps.envFlags);

  const { loginId, fullName, email, password } = validateBootstrapAdminInput(
    rawInput,
    deps.passwordHasher,
  );
  const now = (deps.now ?? (() => new Date()))();

  const conn = deps.connection as Connection;
  const { User } = getAuthModels(conn);
  const { Role } = getRbacModels(conn);

  // Enforce strict one-time bootstrap: refuse if any active CENTRAL_ADMIN exists
  const existingAdmin = await User.exists({
    roleCode: 'CENTRAL_ADMIN',
    status: 'ACTIVE',
    isDeleted: false,
  }).exec();

  if (existingAdmin !== null) {
    throw new ConflictError(
      'An active CENTRAL_ADMIN account already exists. Initial bootstrap can only be run once.',
    );
  }

  // Ensure RBAC metadata (7 official roles & 78 permissions) is present and valid
  const getConnection = () => deps.connection;
  const rbacService = createRbacService({
    rbacUserRepository: createRbacUserRepository(getConnection),
    roleRepository: createRoleRepository(getConnection),
    permissionRepository: createPermissionRepository(getConnection),
    policyVersionRepository: createPolicyVersionRepository(getConnection),
    logger: deps.logger,
    now: () => now,
  });

  const seedResult = await rbacService.seedRbacMetadata(deps.connection);
  const centralAdminRole = await Role.findOne({
    code: 'CENTRAL_ADMIN',
    isActive: true,
    isDeleted: false,
  }).exec();

  if (centralAdminRole === null) {
    throw new Error('Required CENTRAL_ADMIN role metadata could not be resolved after seeding');
  }

  const existingLogin = await User.exists({
    loginId,
    isDeleted: false,
  }).exec();

  if (existingLogin !== null) {
    throw new ConflictError(`An active account with loginId "${loginId}" already exists.`);
  }

  const hashed = await deps.passwordHasher.hashPassword(password);

  const createdUser = await User.create({
    loginId,
    fullName,
    ...(email !== undefined ? { email } : {}),
    passwordHash: hashed.hash,
    pepperVersion: hashed.pepperVersion,
    passwordHistory: [],
    passwordChangedAt: now,
    mustChangePassword: false,
    tokenVersion: 1,
    roleId: centralAdminRole._id,
    roleCode: 'CENTRAL_ADMIN',
    allowPermissions: [],
    denyPermissions: [],
    scope: {
      type: 'ALL',
      districtId: null,
      societyId: null,
      pacsId: null,
      departmentId: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    status: 'ACTIVE',
    failedLoginAttempts: 0,
    lockUntil: null,
    lastLoginAt: null,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    version: 1,
    schemaVersion: 1,
    createdBy: null,
    updatedBy: null,
  });

  const auditRepo = createAuthAuditRepository(getConnection);
  const auditEvent = await auditRepo.append({
    actorUserId: createdUser._id,
    actorLoginId: createdUser.loginId,
    actorRole: 'CENTRAL_ADMIN',
    action: BOOTSTRAP_AUDIT_ACTION,
    module: 'rbac',
    recordRef: 'User',
    recordId: createdUser._id,
    outcome: 'SUCCESS',
    severity: 'HIGH',
    reason: 'One-time initial CENTRAL_ADMIN CLI bootstrap',
    ipAddress: '127.0.0.1',
    userAgent: 'bfms-pacs-bootstrap-cli',
    requestId: `bootstrap-${now.getTime()}`,
    updatedValue: {
      loginId: createdUser.loginId,
      roleCode: 'CENTRAL_ADMIN',
      scopeType: 'ALL',
    },
    createdAt: now,
  });

  return {
    user: toSafeUserDto(createdUser),
    permissionsSeeded: seedResult.permissionsUpserted,
    rolesCreated: seedResult.rolesCreated,
    auditEventId: auditEvent._id.toString(),
  };
}

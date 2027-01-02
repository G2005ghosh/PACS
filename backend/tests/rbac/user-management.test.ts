import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { createUserManagementService } from '../../src/modules/rbac/services/userManagement.service.js';
import {
  createUserBodySchema,
  updateUserStatusBodySchema,
} from '../../src/modules/rbac/validators/rbac.schemas.js';
import { OFFICIAL_ROLES } from '../../src/modules/rbac/constants.js';
import type { RbacAdminActorContext } from '../../src/modules/rbac/services/rbacAdmin.service.js';

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as unknown as Parameters<typeof createUserManagementService>[0]['logger'];

function makeCentralAdminCtx(userId = new Types.ObjectId().toString()): RbacAdminActorContext {
  return {
    actor: {
      userId,
      loginId: 'admin',
      fullName: 'Central Admin',
      roleCode: 'CENTRAL_ADMIN',
      roleId: new Types.ObjectId().toString(),
      allowPermissions: [],
      denyPermissions: [],
      status: 'ACTIVE',
      mustChangePassword: false,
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
      tokenVersion: 1,
      sessionId: new Types.ObjectId().toString(),
      jti: 'jti-1',
    },
    actorRbac: {
      roleCode: 'CENTRAL_ADMIN',
      roleId: new Types.ObjectId().toString(),
      effectivePermissions: ['users:view', 'users:create', 'users:update', 'users:change_status'],
      policyVersion: 1,
      source: 'db',
    },
    actorScope: {
      type: 'ALL',
      userId,
      roleCode: 'CENTRAL_ADMIN',
      districtId: null,
      societyId: null,
      pacsId: null,
      departmentId: null,
      departmentLevel: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    scopeFilter: {},
    requestContext: {
      requestId: 'req-test-1',
      ipAddress: '127.0.0.1',
      userAgent: 'vitest',
    },
  };
}

describe('User Management validators & service', () => {
  it('accepts all 7 official roles and rejects OPERATOR_PREVIEW', () => {
    const scopeMap: Record<string, Record<string, unknown>> = {
      CENTRAL_ADMIN: { type: 'ALL' },
      SOCIETY_ADMIN: { type: 'SOCIETY', societyId: new Types.ObjectId().toString() },
      CEO_DRC: { type: 'DISTRICT', districtId: new Types.ObjectId().toString() },
      DISTRICT_USER: { type: 'DISTRICT', districtId: new Types.ObjectId().toString() },
      PACS_USER: { type: 'PACS', pacsId: new Types.ObjectId().toString() },
      ECOURSE_USER: { type: 'COURSE_ONLY', assignedCourseIds: [new Types.ObjectId().toString()] },
      OTHER_USER: { type: 'SELF' },
    };

    for (const roleCode of OFFICIAL_ROLES) {
      const parsed = createUserBodySchema.safeParse({
        loginId: `  User.${roleCode}  `,
        fullName: `Test ${roleCode}`,
        email: `${roleCode.toLowerCase()}@example.org`,
        roleCode,
        scope: scopeMap[roleCode],
        password: 'ValidLongPassword123',
        confirmPassword: 'ValidLongPassword123',
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.loginId).toBe(`user.${roleCode.toLowerCase()}`);
        expect(parsed.data.mustChangePassword).toBe(true);
      }
    }

    const badRole = createUserBodySchema.safeParse({
      loginId: 'operator1',
      fullName: 'Fake Operator',
      roleCode: 'OPERATOR_PREVIEW',
      scope: { type: 'DISTRICT' },
      password: 'ValidLongPassword123',
      confirmPassword: 'ValidLongPassword123',
    });
    expect(badRole.success).toBe(false);
  });

  it('rejects missing required scope IDs at creation time across scoped types', () => {
    const base = {
      loginId: 'scopeduser',
      fullName: 'Scoped User',
      password: 'ValidLongPassword123',
      confirmPassword: 'ValidLongPassword123',
    };
    expect(
      createUserBodySchema.safeParse({ ...base, roleCode: 'DISTRICT_USER', scope: { type: 'DISTRICT' } }).success,
    ).toBe(false);
    expect(
      createUserBodySchema.safeParse({ ...base, roleCode: 'SOCIETY_ADMIN', scope: { type: 'SOCIETY' } }).success,
    ).toBe(false);
    expect(
      createUserBodySchema.safeParse({ ...base, roleCode: 'PACS_USER', scope: { type: 'PACS' } }).success,
    ).toBe(false);
    expect(
      createUserBodySchema.safeParse({ ...base, roleCode: 'ECOURSE_USER', scope: { type: 'COURSE_ONLY' } }).success,
    ).toBe(false);
    expect(
      createUserBodySchema.safeParse({ ...base, roleCode: 'OTHER_USER', scope: { type: 'CUSTOM' } }).success,
    ).toBe(false);
  });

  it('rejects password confirmation mismatch and invalid role-scope combination', () => {
    const mismatch = createUserBodySchema.safeParse({
      loginId: 'testuser',
      fullName: 'Test User',
      roleCode: 'PACS_USER',
      scope: { type: 'PACS' },
      password: 'ValidLongPassword123',
      confirmPassword: 'DifferentPassword123',
    });
    expect(mismatch.success).toBe(false);

    const badScope = createUserBodySchema.safeParse({
      loginId: 'testuser2',
      fullName: 'Test User 2',
      roleCode: 'PACS_USER',
      scope: { type: 'ALL' },
      password: 'ValidLongPassword123',
      confirmPassword: 'ValidLongPassword123',
    });
    expect(badScope.success).toBe(false);
  });

  it('creates user with hashed password, never exposes hash, and appends audit event', async () => {
    const roleId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const now = new Date('2027-01-01T00:00:00.000Z');
    const appendAudit = vi.fn().mockResolvedValue({});
    const createUserRepo = vi.fn().mockImplementation(async (input) => ({
      _id: userId,
      loginId: input.loginId,
      fullName: input.fullName,
      email: input.email,
      roleId,
      roleCode: input.roleCode,
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: input.scope.type,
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
      mustChangePassword: input.mustChangePassword,
      lastLoginAt: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    }));

    const svc = createUserManagementService({
      rbacUserRepository: {
        findActiveById: vi.fn(),
        findByLoginId: vi.fn().mockResolvedValue(null),
        createUser: createUserRepo,
        updateStatusWithVersion: vi.fn(),
        softDeleteWithVersion: vi.fn(),
        countActiveCentralAdmins: vi.fn(),
      },
      roleRepository: {
        findActiveByCode: vi.fn().mockResolvedValue({ _id: roleId, code: 'DISTRICT_USER' }),
      },
      departmentRepository: { findActiveById: vi.fn() },
      sessionRepository: { revokeAllByUserId: vi.fn() },
      authAuditRepository: { append: appendAudit },
      passwordHasher: {
        validatePasswordComplexity: vi.fn(),
        hashPassword: vi.fn().mockResolvedValue({ hash: '$argon2id$hashed', pepperVersion: 1 }),
      },
      logger: mockLogger,
      now: () => now,
    });

    const ctx = makeCentralAdminCtx();
    const dto = await svc.createUser({
      ...ctx,
      body: {
        loginId: 'dist.user1',
        fullName: 'District Officer',
        email: 'dist1@example.org',
        roleCode: 'DISTRICT_USER',
        scope: {
          type: 'DISTRICT',
          districtId: new Types.ObjectId().toString(),
          societyId: null,
          pacsId: null,
          departmentId: null,
          districtIds: [],
          societyIds: [],
          pacsIds: [],
          assignedCourseIds: [],
        },
        password: 'ValidLongPassword123',
        confirmPassword: 'ValidLongPassword123',
        mustChangePassword: true,
      },
    });

    expect(dto.loginId).toBe('dist.user1');
    expect((dto as unknown as Record<string, unknown>)['passwordHash']).toBeUndefined();
    expect((dto as unknown as Record<string, unknown>)['password']).toBeUndefined();
    expect(createUserRepo).toHaveBeenCalledWith(
      expect.objectContaining({
        passwordHash: '$argon2id$hashed',
        pepperVersion: 1,
        mustChangePassword: true,
      }),
    );
    expect(appendAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_CREATED',
        outcome: 'SUCCESS',
      }),
    );
  });

  it('prevents duplicate loginId (409), self-deactivation (403), and last CENTRAL_ADMIN deactivation (409)', async () => {
    const adminId = new Types.ObjectId().toString();
    const otherAdminId = new Types.ObjectId();

    const svc = createUserManagementService({
      rbacUserRepository: {
        findActiveById: vi.fn().mockResolvedValue({
          _id: otherAdminId,
          loginId: 'admin2',
          roleCode: 'CENTRAL_ADMIN',
          status: 'ACTIVE',
          version: 1,
          tokenVersion: 1,
          scope: { districtId: null, societyId: null, pacsId: null },
        }),
        findByLoginId: vi.fn().mockResolvedValue({ _id: new Types.ObjectId() }),
        createUser: vi.fn(),
        updateStatusWithVersion: vi.fn(),
        softDeleteWithVersion: vi.fn(),
        countActiveCentralAdmins: vi.fn().mockResolvedValue(1),
      },
      roleRepository: {
        findActiveByCode: vi.fn().mockResolvedValue({ _id: new Types.ObjectId(), code: 'DISTRICT_USER' }),
      },
      departmentRepository: { findActiveById: vi.fn() },
      sessionRepository: { revokeAllByUserId: vi.fn() },
      authAuditRepository: { append: vi.fn() },
      passwordHasher: {
        validatePasswordComplexity: vi.fn(),
        hashPassword: vi.fn(),
      },
      logger: mockLogger,
    });

    const ctx = makeCentralAdminCtx(adminId);

    // Duplicate loginId
    await expect(
      svc.createUser({
        ...ctx,
        body: {
          loginId: 'existing',
          fullName: 'Existing User',
          roleCode: 'DISTRICT_USER',
          scope: {
            type: 'DISTRICT',
            districtId: new Types.ObjectId().toString(),
            societyId: null,
            pacsId: null,
            departmentId: null,
            districtIds: [],
            societyIds: [],
            pacsIds: [],
            assignedCourseIds: [],
          },
          password: 'ValidLongPassword123',
          confirmPassword: 'ValidLongPassword123',
          mustChangePassword: true,
        },
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Self-deactivation blocked
    await expect(
      svc.updateUserStatus({
        ...ctx,
        targetUserId: adminId,
        body: updateUserStatusBodySchema.parse({ status: 'DEACTIVATED', expectedVersion: 1 }),
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Last active CENTRAL_ADMIN blocked
    await expect(
      svc.updateUserStatus({
        ...ctx,
        targetUserId: otherAdminId.toString(),
        body: updateUserStatusBodySchema.parse({ status: 'DEACTIVATED', expectedVersion: 1 }),
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('soft-deletes user, revokes sessions, invalidates cache, records USER_DELETED audit, and enforces guards', async () => {
    const adminId = new Types.ObjectId().toString();
    const targetId = new Types.ObjectId();
    const now = new Date('2027-01-02T05:00:00.000Z');
    const revokeAllByUserId = vi.fn().mockResolvedValue(2);
    const appendAudit = vi.fn().mockResolvedValue({});
    const invalidateUser = vi.fn().mockResolvedValue(undefined);
    const softDeleteWithVersion = vi.fn().mockResolvedValue({
      _id: targetId,
      loginId: 'old.pacs.user',
      roleCode: 'PACS_USER',
      status: 'DEACTIVATED',
      tokenVersion: 2,
      version: 2,
      isDeleted: true,
      deletedAt: now,
      scope: { districtId: null, societyId: null, pacsId: null },
    });

    const svc = createUserManagementService({
      rbacUserRepository: {
        findActiveById: vi.fn().mockResolvedValue({
          _id: targetId,
          loginId: 'old.pacs.user',
          roleCode: 'PACS_USER',
          status: 'ACTIVE',
          version: 1,
          tokenVersion: 1,
          scope: { districtId: null, societyId: null, pacsId: null },
        }),
        findByLoginId: vi.fn(),
        createUser: vi.fn(),
        updateStatusWithVersion: vi.fn(),
        softDeleteWithVersion,
        countActiveCentralAdmins: vi.fn().mockResolvedValue(2),
      },
      roleRepository: { findActiveByCode: vi.fn() },
      departmentRepository: { findActiveById: vi.fn() },
      sessionRepository: { revokeAllByUserId },
      authAuditRepository: { append: appendAudit },
      passwordHasher: { validatePasswordComplexity: vi.fn(), hashPassword: vi.fn() },
      rbacCache: { invalidateUser },
      logger: mockLogger,
      now: () => now,
    });

    const ctx = makeCentralAdminCtx(adminId);

    // Non-CENTRAL_ADMIN rejected (403)
    const nonAdminCtx = makeCentralAdminCtx(adminId);
    nonAdminCtx.actor.roleCode = 'DISTRICT_USER';
    await expect(
      svc.deleteUser({ ...nonAdminCtx, targetUserId: targetId.toString() }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Self-delete rejected (403)
    await expect(
      svc.deleteUser({ ...ctx, targetUserId: adminId }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Successful soft delete
    const result = await svc.deleteUser({
      ...ctx,
      targetUserId: targetId.toString(),
      ifMatchHeader: '"v1"',
    });
    expect(result.deleted).toBe(true);
    expect(result.loginId).toBe('old.pacs.user');
    expect(softDeleteWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: targetId.toString(),
        expectedVersion: 1,
        actorUserId: adminId,
      }),
    );
    expect(revokeAllByUserId).toHaveBeenCalledTimes(1);
    expect(appendAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_DELETED',
        recordRef: 'old.pacs.user',
        outcome: 'SUCCESS',
      }),
    );
    expect(invalidateUser).toHaveBeenCalledTimes(2);
  });

  it('rejects deleting last active CENTRAL_ADMIN (409) and handles repeated delete safely (404)', async () => {
    const adminId = new Types.ObjectId().toString();
    const otherAdminId = new Types.ObjectId();

    const lastAdminSvc = createUserManagementService({
      rbacUserRepository: {
        findActiveById: vi.fn().mockResolvedValue({
          _id: otherAdminId,
          loginId: 'solo.admin',
          roleCode: 'CENTRAL_ADMIN',
          status: 'ACTIVE',
          version: 1,
          tokenVersion: 1,
          scope: { districtId: null, societyId: null, pacsId: null },
        }),
        findByLoginId: vi.fn(),
        createUser: vi.fn(),
        updateStatusWithVersion: vi.fn(),
        softDeleteWithVersion: vi.fn(),
        countActiveCentralAdmins: vi.fn().mockResolvedValue(1),
      },
      roleRepository: { findActiveByCode: vi.fn() },
      departmentRepository: { findActiveById: vi.fn() },
      sessionRepository: { revokeAllByUserId: vi.fn() },
      authAuditRepository: { append: vi.fn() },
      passwordHasher: { validatePasswordComplexity: vi.fn(), hashPassword: vi.fn() },
      logger: mockLogger,
    });

    const ctx = makeCentralAdminCtx(adminId);
    await expect(
      lastAdminSvc.deleteUser({ ...ctx, targetUserId: otherAdminId.toString() }),
    ).rejects.toMatchObject({ statusCode: 409 });

    const alreadyDeletedSvc = createUserManagementService({
      rbacUserRepository: {
        findActiveById: vi.fn().mockResolvedValue(null),
        findByLoginId: vi.fn(),
        createUser: vi.fn(),
        updateStatusWithVersion: vi.fn(),
        softDeleteWithVersion: vi.fn(),
        countActiveCentralAdmins: vi.fn(),
      },
      roleRepository: { findActiveByCode: vi.fn() },
      departmentRepository: { findActiveById: vi.fn() },
      sessionRepository: { revokeAllByUserId: vi.fn() },
      authAuditRepository: { append: vi.fn() },
      passwordHasher: { validatePasswordComplexity: vi.fn(), hashPassword: vi.fn() },
      logger: mockLogger,
    });
    await expect(
      alreadyDeletedSvc.deleteUser({ ...ctx, targetUserId: otherAdminId.toString() }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

/**
 * Black-box unit & middleware tests for Phase 3 Unified Data-Scope Engine:
 * `resolveUserScope`, `buildScopeFilter`, `isDocumentInScope`, `applyDataScope`,
 * `filesPolicy`, `validateBankAccountOwnerScope`, `authorizeBankSensitiveReveal`,
 * and `getUserDirectoryProjection`.
 *
 * Note: Uses in-memory principals, mocked DepartmentLookupPort, and Express/Supertest;
 * NOT a live MongoDB integration test.
 */
import express from 'express';
import { Types } from 'mongoose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/config/logger.js';
import { createApplyDataScopeMiddleware } from '../../src/middleware/applyDataScope.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';
import { createRequirePermissionMiddleware } from '../../src/middleware/requirePermission.js';
import {
  BANK_ACCOUNT_SAFE_PROJECTION,
  CEO_DRC_USER_EXCLUDED_FIELDS,
  RBAC_AUDIT_ACTIONS,
  authorizeBankSensitiveReveal,
  buildScopeFilter,
  canAcknowledgeFile,
  canForwardFile,
  canReturnFile,
  createRbacService,
  createScopeService,
  getUserDirectoryProjection,
  isDocumentInScope,
  resolveUserScope,
  validateBankAccountOwnerScope,
  type DepartmentRecordLike,
} from '../../src/modules/rbac/index.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type { AuthenticatedPrincipal, OfficialRole, UserScope } from '../../src/types/auth.js';
import type { ScopedResourceType } from '../../src/types/rbac.js';

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

const ID_USER_1 = new Types.ObjectId('650000000000000000000001').toString();
const ID_USER_2 = new Types.ObjectId('650000000000000000000002').toString();
const ID_DIST_1 = new Types.ObjectId('650000000000000000000101').toString();
const ID_DIST_2 = new Types.ObjectId('650000000000000000000102').toString();
const ID_SOC_1 = new Types.ObjectId('650000000000000000000201').toString();
const ID_SOC_2 = new Types.ObjectId('650000000000000000000202').toString();
const ID_PACS_1 = new Types.ObjectId('650000000000000000000301').toString();
const ID_PACS_2 = new Types.ObjectId('650000000000000000000302').toString();
const ID_DEPT_CENTRAL = new Types.ObjectId('650000000000000000000401').toString();
const ID_DEPT_DIST = new Types.ObjectId('650000000000000000000402').toString();
const ID_DEPT_INACTIVE = new Types.ObjectId('650000000000000000000403').toString();
const ID_COURSE_1 = new Types.ObjectId('650000000000000000000501').toString();
const ID_COURSE_2 = new Types.ObjectId('650000000000000000000502').toString();

function makeScope(overrides: Partial<UserScope> = {}): UserScope {
  return {
    type: 'PACS',
    districtId: ID_DIST_1,
    societyId: ID_SOC_1,
    pacsId: ID_PACS_1,
    departmentId: null,
    districtIds: [],
    societyIds: [],
    pacsIds: [],
    assignedCourseIds: [],
    ...overrides,
  };
}

function makePrincipal(overrides: Partial<AuthenticatedPrincipal> = {}): AuthenticatedPrincipal {
  return {
    userId: ID_USER_1,
    loginId: 'scope.tester',
    fullName: 'Scope Tester',
    roleId: new Types.ObjectId().toString(),
    roleCode: 'PACS_USER',
    allowPermissions: [],
    denyPermissions: [],
    scope: makeScope(),
    status: 'ACTIVE',
    tokenVersion: 1,
    sessionId: new Types.ObjectId().toString(),
    jti: 'jti-scope-1',
    mustChangePassword: false,
    ...overrides,
  };
}

const deptMap = new Map<string, DepartmentRecordLike>([
  [
    ID_DEPT_CENTRAL,
    {
      id: ID_DEPT_CENTRAL,
      level: 'CENTRAL',
      districtId: null,
      societyId: null,
      pacsId: null,
      status: 'ACTIVE',
    },
  ],
  [
    ID_DEPT_DIST,
    {
      id: ID_DEPT_DIST,
      level: 'DISTRICT',
      districtId: ID_DIST_1,
      societyId: null,
      pacsId: null,
      status: 'ACTIVE',
    },
  ],
  [
    ID_DEPT_INACTIVE,
    {
      id: ID_DEPT_INACTIVE,
      level: 'DISTRICT',
      districtId: ID_DIST_1,
      societyId: null,
      pacsId: null,
      status: 'INACTIVE',
    },
  ],
]);

const departmentLookup = {
  findActiveById: vi.fn(async (id: string) => {
    const dept = deptMap.get(id);
    if (dept === undefined || dept.status !== 'ACTIVE') {
      return null;
    }
    return dept;
  }),
};

describe('resolveUserScope & fail-closed boundaries', () => {
  it('enforces mandatory scope identifiers, rejects ALL for non-CENTRAL_ADMIN, and rejects empty CUSTOM / COURSE_ONLY with SCOPE_EMPTY_DENIED', async () => {
    // Non-CENTRAL_ADMIN with ALL scope -> 403 FORBIDDEN
    await expect(
      resolveUserScope(makePrincipal({ roleCode: 'CEO_DRC', scope: makeScope({ type: 'ALL' }) }), {
        departmentLookup,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Missing required scope IDs -> 403 FORBIDDEN
    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'DISTRICT_USER',
          scope: makeScope({ type: 'DISTRICT', districtId: null }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'SOCIETY_ADMIN',
          scope: makeScope({ type: 'SOCIETY', societyId: null }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    await expect(
      resolveUserScope(
        makePrincipal({ roleCode: 'PACS_USER', scope: makeScope({ type: 'PACS', pacsId: null }) }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Non-central DEPARTMENT without districtId -> 403 FORBIDDEN (PRM-02)
    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'DISTRICT_USER',
          scope: makeScope({
            type: 'DEPARTMENT',
            departmentId: ID_DEPT_DIST,
            districtId: null,
          }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Inactive / missing department -> 403 FORBIDDEN
    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'DISTRICT_USER',
          scope: makeScope({
            type: 'DEPARTMENT',
            departmentId: ID_DEPT_INACTIVE,
            districtId: ID_DIST_1,
          }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Empty CUSTOM & COURSE_ONLY allowlists -> 403 SCOPE_EMPTY_DENIED (PRM-03)
    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'OTHER_USER',
          scope: makeScope({
            type: 'CUSTOM',
            districtIds: [],
            societyIds: [],
            pacsIds: [],
          }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.SCOPE_EMPTY_DENIED });

    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'ECOURSE_USER',
          scope: makeScope({
            type: 'COURSE_ONLY',
            assignedCourseIds: [],
          }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.SCOPE_EMPTY_DENIED });

    // OPERATOR_PREVIEW role rejected even with valid scope
    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'OPERATOR_PREVIEW' as unknown as OfficialRole,
          scope: makeScope({ type: 'SELF' }),
        }),
        { departmentLookup },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
  });

  it('resolves CENTRAL vs non-central DEPARTMENT scope (PRM-02) and fails closed 503 on DB error', async () => {
    const centralResolved = await resolveUserScope(
      makePrincipal({
        roleCode: 'OTHER_USER',
        scope: makeScope({
          type: 'DEPARTMENT',
          departmentId: ID_DEPT_CENTRAL,
          districtId: null,
        }),
      }),
      { departmentLookup },
    );
    expect(centralResolved.departmentLevel).toBe('CENTRAL');
    expect(buildScopeFilter(centralResolved, 'default')).toEqual({
      departmentId: new Types.ObjectId(ID_DEPT_CENTRAL),
    });

    const districtDeptResolved = await resolveUserScope(
      makePrincipal({
        roleCode: 'DISTRICT_USER',
        scope: makeScope({
          type: 'DEPARTMENT',
          departmentId: ID_DEPT_DIST,
          districtId: ID_DIST_1,
          societyId: null,
          pacsId: null,
        }),
      }),
      { departmentLookup },
    );
    expect(districtDeptResolved.departmentLevel).toBe('DISTRICT');
    expect(buildScopeFilter(districtDeptResolved, 'default')).toEqual({
      $and: [
        { departmentId: new Types.ObjectId(ID_DEPT_DIST) },
        { districtId: new Types.ObjectId(ID_DIST_1) },
      ],
    });

    // DB lookup error -> 503 SERVICE_UNAVAILABLE
    await expect(
      resolveUserScope(
        makePrincipal({
          roleCode: 'DISTRICT_USER',
          scope: makeScope({
            type: 'DEPARTMENT',
            departmentId: ID_DEPT_DIST,
            districtId: ID_DIST_1,
          }),
        }),
        {
          departmentLookup: {
            findActiveById: vi.fn(async () => {
              throw new Error('MongoDB socket closed');
            }),
          },
        },
      ),
    ).rejects.toMatchObject({ statusCode: 503, code: ErrorCode.SERVICE_UNAVAILABLE });
  });
});

describe('All 11 ScopedResourceType Mappings, Cross-Tenant Isolation & Special Policies', () => {
  it('enforces cross-district, cross-society, cross-PACS, ECOURSE_USER operational, and SELF notification isolation across all 11 resources', async () => {
    const centralAdmin = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_1,
        roleCode: 'CENTRAL_ADMIN',
        scope: makeScope({ type: 'ALL', districtId: null, societyId: null, pacsId: null }),
      }),
      { departmentLookup },
    );
    const districtUser = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_1,
        roleCode: 'DISTRICT_USER',
        scope: makeScope({
          type: 'DISTRICT',
          districtId: ID_DIST_1,
          societyId: null,
          pacsId: null,
        }),
      }),
      { departmentLookup },
    );
    const societyAdmin = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_1,
        roleCode: 'SOCIETY_ADMIN',
        scope: makeScope({
          type: 'SOCIETY',
          districtId: ID_DIST_1,
          societyId: ID_SOC_1,
          pacsId: null,
        }),
      }),
      { departmentLookup },
    );
    const pacsUser = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_1,
        roleCode: 'PACS_USER',
        scope: makeScope({
          type: 'PACS',
          districtId: ID_DIST_1,
          societyId: ID_SOC_1,
          pacsId: ID_PACS_1,
        }),
      }),
      { departmentLookup },
    );
    const ecourseUser = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_1,
        roleCode: 'ECOURSE_USER',
        scope: makeScope({
          type: 'COURSE_ONLY',
          districtId: null,
          societyId: null,
          pacsId: null,
          assignedCourseIds: [ID_COURSE_1],
        }),
      }),
      { departmentLookup },
    );

    // 1. PRM-06: notifications strictly SELF-scoped EVEN for CENTRAL_ADMIN
    expect(buildScopeFilter(centralAdmin, 'notifications')).toEqual({
      recipientUserId: new Types.ObjectId(ID_USER_1),
    });
    expect(isDocumentInScope({ recipientUserId: ID_USER_1 }, centralAdmin, 'notifications')).toBe(
      true,
    );
    expect(isDocumentInScope({ recipientUserId: ID_USER_2 }, centralAdmin, 'notifications')).toBe(
      false,
    );

    // 2. Cross-district, cross-society, cross-PACS isolation on default operational records
    const docDist1Pacs1 = { districtId: ID_DIST_1, societyId: ID_SOC_1, pacsId: ID_PACS_1 };
    const docDist2Pacs2 = { districtId: ID_DIST_2, societyId: ID_SOC_2, pacsId: ID_PACS_2 };
    const docDist1Pacs2 = { districtId: ID_DIST_1, societyId: ID_SOC_1, pacsId: ID_PACS_2 };

    expect(isDocumentInScope(docDist1Pacs1, districtUser, 'default')).toBe(true);
    expect(isDocumentInScope(docDist2Pacs2, districtUser, 'default')).toBe(false);

    expect(isDocumentInScope(docDist1Pacs1, societyAdmin, 'default')).toBe(true);
    expect(
      isDocumentInScope(
        { districtId: ID_DIST_1, societyId: ID_SOC_2, pacsId: ID_PACS_2 },
        societyAdmin,
        'default',
      ),
    ).toBe(false);

    expect(isDocumentInScope(docDist1Pacs1, pacsUser, 'default')).toBe(true);
    expect(isDocumentInScope(docDist1Pacs2, pacsUser, 'default')).toBe(false);

    // 3. ECOURSE_USER operational isolation across resources
    expect(isDocumentInScope({ _id: ID_COURSE_1, isDeleted: false }, ecourseUser, 'courses')).toBe(
      true,
    );
    expect(isDocumentInScope({ _id: ID_COURSE_2, isDeleted: false }, ecourseUser, 'courses')).toBe(
      false,
    );
    expect(isDocumentInScope({ courseId: ID_COURSE_1 }, ecourseUser, 'default')).toBe(true);
    expect(isDocumentInScope({ districtId: ID_DIST_1 }, ecourseUser, 'default')).toBe(false);

    const operationalFailClosedResources: ScopedResourceType[] = [
      'files',
      'bank_accounts',
      'roles',
      'districts',
      'societies',
      'pacs',
      'departments',
    ];
    for (const res of operationalFailClosedResources) {
      expect(buildScopeFilter(ecourseUser, res)).toEqual({ _id: { $in: [] } });
      expect(
        isDocumentInScope(
          { _id: ID_DIST_1, districtId: ID_DIST_1, pacsId: ID_PACS_1, isDeleted: false },
          ecourseUser,
          res,
        ),
      ).toBe(false);
    }

    // 4. Master resources: districts, societies, pacs, departments, roles, users
    expect(isDocumentInScope({ _id: ID_DIST_1, isDeleted: false }, districtUser, 'districts')).toBe(
      true,
    );
    expect(isDocumentInScope({ _id: ID_DIST_2, isDeleted: false }, districtUser, 'districts')).toBe(
      false,
    );

    expect(
      isDocumentInScope(
        { _id: ID_SOC_1, districtId: ID_DIST_1, isDeleted: false },
        societyAdmin,
        'societies',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { _id: ID_SOC_2, districtId: ID_DIST_1, isDeleted: false },
        societyAdmin,
        'societies',
      ),
    ).toBe(false);

    expect(
      isDocumentInScope(
        { _id: ID_PACS_1, societyId: ID_SOC_1, districtId: ID_DIST_1, isDeleted: false },
        pacsUser,
        'pacs',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { _id: ID_PACS_2, societyId: ID_SOC_1, districtId: ID_DIST_1, isDeleted: false },
        pacsUser,
        'pacs',
      ),
    ).toBe(false);

    expect(
      isDocumentInScope({ districtId: ID_DIST_1, isDeleted: false }, districtUser, 'departments'),
    ).toBe(true);
    expect(
      isDocumentInScope({ districtId: ID_DIST_2, isDeleted: false }, districtUser, 'departments'),
    ).toBe(false);

    expect(buildScopeFilter(centralAdmin, 'roles')).toEqual({ isDeleted: false });
    expect(buildScopeFilter(districtUser, 'roles')).toEqual({ _id: { $in: [] } });

    expect(
      isDocumentInScope(
        { scope: { districtId: ID_DIST_1 }, isDeleted: false },
        districtUser,
        'users',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { scope: { districtId: ID_DIST_2 }, isDeleted: false },
        districtUser,
        'users',
      ),
    ).toBe(false);
  });

  it('enforces PRM-01 files dual-scope and filesPolicy (canForwardFile, canAcknowledgeFile, canReturnFile)', async () => {
    const districtDeptScope = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_1,
        roleCode: 'DISTRICT_USER',
        scope: makeScope({
          type: 'DEPARTMENT',
          departmentId: ID_DEPT_DIST,
          districtId: ID_DIST_1,
          societyId: null,
          pacsId: null,
        }),
      }),
      { departmentLookup },
    );

    const centralDeptScope = await resolveUserScope(
      makePrincipal({
        userId: ID_USER_2,
        roleCode: 'OTHER_USER',
        scope: makeScope({
          type: 'DEPARTMENT',
          departmentId: ID_DEPT_CENTRAL,
          districtId: null,
          societyId: null,
          pacsId: null,
        }),
      }),
      { departmentLookup },
    );

    // File originated in DIST_2, currently held in DIST_1 / DEPT_DIST -> visible to districtDeptScope!
    const crossDistrictHeldFile = {
      originDistrictId: ID_DIST_2,
      currentDistrictId: ID_DIST_1,
      currentDepartmentId: ID_DEPT_DIST,
      currentHolderUserId: ID_USER_2,
      participantUserIds: [ID_USER_2],
    };
    expect(isDocumentInScope(crossDistrictHeldFile, districtDeptScope, 'files')).toBe(true);

    // File in DIST_2 with same departmentId (ID_DEPT_DIST) -> NOT visible to DIST_1 non-central dept user
    const otherDistrictSameDeptFile = {
      originDistrictId: ID_DIST_2,
      currentDistrictId: ID_DIST_2,
      currentDepartmentId: ID_DEPT_DIST,
      currentHolderUserId: ID_USER_2,
    };
    expect(isDocumentInScope(otherDistrictSameDeptFile, districtDeptScope, 'files')).toBe(false);

    // Participant / pending receiver visibility across districts
    expect(
      isDocumentInScope(
        {
          originDistrictId: ID_DIST_2,
          currentDistrictId: ID_DIST_2,
          participantUserIds: [ID_USER_1],
        },
        districtDeptScope,
        'files',
      ),
    ).toBe(true);

    expect(
      isDocumentInScope(
        {
          originDistrictId: ID_DIST_2,
          currentDistrictId: ID_DIST_2,
          pendingReceiverDepartmentId: ID_DEPT_CENTRAL,
        },
        centralDeptScope,
        'files',
      ),
    ).toBe(true);

    // filesPolicy helper checks
    const holderPrincipal = makePrincipal({ userId: ID_USER_1, roleCode: 'DISTRICT_USER' });
    const otherPrincipal = makePrincipal({ userId: ID_USER_2, roleCode: 'DISTRICT_USER' });
    const centralAdmin = makePrincipal({ userId: ID_USER_2, roleCode: 'CENTRAL_ADMIN' });

    const heldFile = {
      currentHolderUserId: ID_USER_1,
      pendingReceiverUserId: ID_USER_2,
      pendingReceiverDepartmentId: ID_DEPT_DIST,
      pendingReceiverDistrictId: ID_DIST_1,
    };

    expect(canForwardFile(heldFile, holderPrincipal)).toBe(true);
    expect(canForwardFile(heldFile, otherPrincipal)).toBe(false);
    expect(canForwardFile(heldFile, centralAdmin)).toBe(true);

    expect(canReturnFile(heldFile, holderPrincipal)).toBe(true);
    expect(canReturnFile(heldFile, otherPrincipal)).toBe(false);

    expect(canAcknowledgeFile(heldFile, otherPrincipal)).toBe(true);
    expect(canAcknowledgeFile(heldFile, holderPrincipal)).toBe(false);

    const deptReceiver = makePrincipal({
      userId: new Types.ObjectId().toString(),
      roleCode: 'DISTRICT_USER',
      scope: makeScope({ type: 'DEPARTMENT', departmentId: ID_DEPT_DIST, districtId: ID_DIST_1 }),
    });
    const wrongDistDeptReceiver = makePrincipal({
      userId: new Types.ObjectId().toString(),
      roleCode: 'DISTRICT_USER',
      scope: makeScope({ type: 'DEPARTMENT', departmentId: ID_DEPT_DIST, districtId: ID_DIST_2 }),
    });
    expect(canAcknowledgeFile(heldFile, deptReceiver, 'DISTRICT')).toBe(true);
    expect(canAcknowledgeFile(heldFile, wrongDistDeptReceiver, 'DISTRICT')).toBe(false);
  });

  it('enforces PRM-04 bank_accounts rules, SEC-07 sensitive reveal (step-up MFA & Cache-Control), and PRM-07 CEO_DRC projection', async () => {
    const pacsScope = await resolveUserScope(
      makePrincipal({
        roleCode: 'PACS_USER',
        scope: makeScope({
          type: 'PACS',
          districtId: ID_DIST_1,
          societyId: ID_SOC_1,
          pacsId: ID_PACS_1,
        }),
      }),
      { departmentLookup },
    );
    const societyScope = await resolveUserScope(
      makePrincipal({
        roleCode: 'SOCIETY_ADMIN',
        scope: makeScope({
          type: 'SOCIETY',
          districtId: ID_DIST_1,
          societyId: ID_SOC_1,
          pacsId: null,
        }),
      }),
      { departmentLookup },
    );
    const centralScope = await resolveUserScope(
      makePrincipal({
        roleCode: 'CENTRAL_ADMIN',
        scope: makeScope({ type: 'ALL', districtId: null, societyId: null, pacsId: null }),
      }),
      { departmentLookup },
    );

    // PACS sees only ownerType='PACS' with matching pacsId (not SOCIETY or OTHER accounts)
    expect(
      isDocumentInScope(
        { ownerType: 'PACS', pacsId: ID_PACS_1, societyId: ID_SOC_1, districtId: ID_DIST_1 },
        pacsScope,
        'bank_accounts',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { ownerType: 'SOCIETY', pacsId: null, societyId: ID_SOC_1, districtId: ID_DIST_1 },
        pacsScope,
        'bank_accounts',
      ),
    ).toBe(false);

    // SOCIETY sees PACS & SOCIETY under its societyId, NEVER OTHER
    expect(
      isDocumentInScope(
        { ownerType: 'SOCIETY', societyId: ID_SOC_1, districtId: ID_DIST_1 },
        societyScope,
        'bank_accounts',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { ownerType: 'PACS', societyId: ID_SOC_1, pacsId: ID_PACS_1, districtId: ID_DIST_1 },
        societyScope,
        'bank_accounts',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { ownerType: 'OTHER', societyId: ID_SOC_1, districtId: ID_DIST_1 },
        societyScope,
        'bank_accounts',
      ),
    ).toBe(false);

    // validateBankAccountOwnerScope requires non-null owner hierarchy IDs
    expect(
      validateBankAccountOwnerScope({
        ownerType: 'PACS',
        districtId: ID_DIST_1,
        societyId: ID_SOC_1,
        pacsId: ID_PACS_1,
      }).ownerType,
    ).toBe('PACS');
    expect(() =>
      validateBankAccountOwnerScope({
        ownerType: 'PACS',
        districtId: ID_DIST_1,
        societyId: ID_SOC_1,
        pacsId: null,
      }),
    ).toThrow();
    expect(() =>
      validateBankAccountOwnerScope({
        ownerType: 'SOCIETY',
        districtId: ID_DIST_1,
        societyId: null,
      }),
    ).toThrow();
    expect(() => validateBankAccountOwnerScope({ ownerType: 'OTHER', districtId: null })).toThrow();

    // Masked default projection excludes accountNumberEncrypted
    expect(BANK_ACCOUNT_SAFE_PROJECTION).toEqual({ accountNumberEncrypted: 0 });

    // SEC-07 authorizeBankSensitiveReveal
    const bankRecord = {
      _id: new Types.ObjectId(),
      ownerType: 'PACS',
      districtId: ID_DIST_1,
      societyId: ID_SOC_1,
      pacsId: ID_PACS_1,
      accountNumberEncrypted: 'enc:123456789012',
    };
    const centralPrincipal = makePrincipal({
      roleCode: 'CENTRAL_ADMIN',
      scope: makeScope({ type: 'ALL' }),
    });

    // Missing reveal permission -> 403
    expect(() =>
      authorizeBankSensitiveReveal({
        principal: centralPrincipal,
        effectivePermissions: ['bank_accounts:view'],
        bankAccountRecord: bankRecord,
        scopeContext: centralScope,
        reason: 'Audit verification for account reconciliation',
      }),
    ).toThrow(/Missing required permissions/);

    // Short reason -> 400
    expect(() =>
      authorizeBankSensitiveReveal({
        principal: centralPrincipal,
        effectivePermissions: ['bank_accounts:view', 'bank_accounts:reveal_sensitive'],
        bankAccountRecord: bankRecord,
        scopeContext: centralScope,
        reason: 'short',
      }),
    ).toThrow(/at least 10 characters/);

    // Step-up MFA required when requireStepUpMfa=true and mfaVerified !== true -> 403
    expect(() =>
      authorizeBankSensitiveReveal({
        principal: centralPrincipal,
        effectivePermissions: ['bank_accounts:view', 'bank_accounts:reveal_sensitive'],
        bankAccountRecord: bankRecord,
        scopeContext: centralScope,
        reason: 'Audit verification for account reconciliation',
        requireStepUpMfa: true,
        mfaVerified: false,
      }),
    ).toThrow(/Step-up MFA/);

    // Valid reveal -> Cache-Control: no-store + BANK_ACCOUNT_REVEALED audit event without account digits
    const revealResult = authorizeBankSensitiveReveal({
      principal: centralPrincipal,
      effectivePermissions: ['bank_accounts:view', 'bank_accounts:reveal_sensitive'],
      bankAccountRecord: bankRecord,
      scopeContext: centralScope,
      reason: 'Quarterly audit verification of PACS bank mandate',
      requireStepUpMfa: true,
      mfaVerified: true,
    });
    expect(revealResult.authorized).toBe(true);
    expect(revealResult.requiredHeaders).toEqual({
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    });
    expect(revealResult.auditEvent.action).toBe(RBAC_AUDIT_ACTIONS.BANK_ACCOUNT_REVEALED);
    expect(JSON.stringify(revealResult.auditEvent)).not.toContain('123456789012');

    // PRM-07 CEO_DRC directory projection exclusion
    expect(getUserDirectoryProjection('CEO_DRC')).toBe(CEO_DRC_USER_EXCLUDED_FIELDS);
    expect(CEO_DRC_USER_EXCLUDED_FIELDS).toContain('-allowPermissions');
    expect(CEO_DRC_USER_EXCLUDED_FIELDS).toContain('-denyPermissions');
    expect(getUserDirectoryProjection('CENTRAL_ADMIN')).not.toContain('-allowPermissions');
  });
});

describe('applyDataScope middleware integration (permission vs scope, client-override immunity)', () => {
  it('denies permission-without-scope and scope-without-permission with 403, ignores client scope headers/query/body, and emits ACCESS_DENIED audit', async () => {
    const audits: Record<string, unknown>[] = [];
    const roleId = new Types.ObjectId();

    const makeScenarioApp = (principal: AuthenticatedPrincipal) => {
      const rbacService = createRbacService({
        rbacUserRepository: {
          findActiveById: vi.fn(async () => ({
            _id: new Types.ObjectId(principal.userId),
            roleId,
            roleCode: principal.roleCode,
            allowPermissions: principal.allowPermissions,
            denyPermissions: principal.denyPermissions,
            scope: principal.scope,
            status: 'ACTIVE',
            tokenVersion: 1,
            isDeleted: false,
          })) as never,
        },
        roleRepository: {
          findActiveByIdAndCode: vi.fn(async () => ({
            _id: roleId,
            code: principal.roleCode,
            permissionCodes: ['complaints:view'],
            isActive: true,
            isDeleted: false,
          })) as never,
          findActiveByCode: vi.fn(async () => null),
        },
        policyVersionRepository: { getPolicyVersion: vi.fn(async () => 1) },
        logger: silentLogger,
      });

      const scopeService = createScopeService({
        departmentLookup,
        auditRecorder: {
          async record(evt) {
            audits.push(evt as unknown as Record<string, unknown>);
          },
        },
        logger: silentLogger,
      });

      const { requirePermission } = createRequirePermissionMiddleware({
        rbacService,
        logger: silentLogger,
        auditRecorder: {
          async record(evt) {
            audits.push(evt as unknown as Record<string, unknown>);
          },
        },
      });

      const applyDataScope = createApplyDataScopeMiddleware({
        scopeService,
        logger: silentLogger,
        auditRecorder: {
          async record(evt) {
            audits.push(evt as unknown as Record<string, unknown>);
          },
        },
      });

      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        req.requestId = 'req-scope-mw';
        req.auth = principal;
        next();
      });
      app.post(
        '/complaints',
        requirePermission('complaints:view'),
        applyDataScope({ resource: 'default' }),
        (req, res) => {
          res.status(200).json({
            scopeContext: req.scopeContext,
            scopeFilter: req.scopeFilter,
          });
        },
      );
      app.post(
        '/admin-only',
        requirePermission('roles:configure'),
        applyDataScope({ resource: 'roles' }),
        (_req, res) => {
          res.status(200).json({ ok: true });
        },
      );
      app.use(createErrorHandler(silentLogger));
      return app;
    };

    // 1. Permission WITHOUT valid scope (CUSTOM empty allowlist) -> 403 SCOPE_EMPTY_DENIED
    const permNoScopeApp = makeScenarioApp(
      makePrincipal({
        roleCode: 'OTHER_USER',
        scope: makeScope({
          type: 'CUSTOM',
          districtId: null,
          societyId: null,
          pacsId: null,
          districtIds: [],
          societyIds: [],
          pacsIds: [],
        }),
      }),
    );
    const noScopeRes = await request(permNoScopeApp).post('/complaints').send({}).expect(403);
    expect(noScopeRes.body.error.code).toBe(ErrorCode.SCOPE_EMPTY_DENIED);

    // 2. Scope WITHOUT permission (valid DISTRICT scope, missing roles:configure) -> 403 FORBIDDEN
    const scopeNoPermApp = makeScenarioApp(
      makePrincipal({
        roleCode: 'DISTRICT_USER',
        scope: makeScope({ type: 'DISTRICT', districtId: ID_DIST_1 }),
      }),
    );
    const noPermRes = await request(scopeNoPermApp).post('/admin-only').send({}).expect(403);
    expect(noPermRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // 3. Valid permission + valid scope ignores attacker-supplied districtId/pacsId in headers/query/body
    const okRes = await request(scopeNoPermApp)
      .post(`/complaints?districtId=${ID_DIST_2}`)
      .set('x-district-id', ID_DIST_2)
      .set('x-pacs-id', ID_PACS_2)
      .send({ districtId: ID_DIST_2, pacsId: ID_PACS_2 })
      .expect(200);

    expect(okRes.body.scopeContext.districtId).toBe(ID_DIST_1);
    expect(okRes.body.scopeFilter.districtId).toBe(ID_DIST_1);
    expect(JSON.stringify(okRes.body.scopeFilter)).not.toContain(ID_DIST_2);

    expect(audits.length).toBeGreaterThanOrEqual(2);
    expect(audits.every((a) => a['action'] === RBAC_AUDIT_ACTIONS.ACCESS_DENIED)).toBe(true);
  });
});

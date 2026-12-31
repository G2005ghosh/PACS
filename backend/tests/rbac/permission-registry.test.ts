/**
 * Black-box unit & middleware tests for Phase 3 centralized Permission Registry,
 * 7 official SRS roles, idempotent RBAC metadata seeding, Mongoose schema constraints,
 * and `requirePermission` / `requireAnyPermission` / `checkSessionActive` / `checkTokenVersion`.
 *
 * Note: Uses isolated Mongoose connections (`mongoose.createConnection()`) and mocked
 * repositories/caches; NOT a live MongoDB or live Redis integration test.
 */
import express from 'express';
import mongoose, { Types, type Connection } from 'mongoose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/config/logger.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';
import {
  checkSessionActive,
  checkTokenVersion,
  createRequirePermissionMiddleware,
} from '../../src/middleware/requirePermission.js';
import {
  DepartmentSchema,
  OFFICIAL_ROLES,
  PERMISSION_CATALOG,
  PERMISSION_CODES,
  PERMISSION_REGISTRY,
  PermissionSchema,
  RBAC_AUDIT_ACTIONS,
  ROLE_ALLOWED_SCOPES_MAP,
  ROLE_DEFAULT_SCOPE_MAP,
  ROLE_PERMISSION_MATRIX,
  RoleSchema,
  createRbacService,
  getRbacModels,
  isKnownPermissionCode,
  isOfficialRole,
  seedRbacMetadata,
  type PermissionRecord,
  type RoleRecord,
} from '../../src/modules/rbac/index.js';
import { ErrorCode, ServiceUnavailableError } from '../../src/shared/errors.js';
import type { AuthenticatedPrincipal, OfficialRole } from '../../src/types/auth.js';
import type { PermissionCode } from '../../src/types/rbac.js';

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

function makePrincipal(overrides: Partial<AuthenticatedPrincipal> = {}): AuthenticatedPrincipal {
  return {
    userId: new Types.ObjectId().toString(),
    loginId: 'rbac.tester',
    fullName: 'RBAC Tester',
    roleId: new Types.ObjectId().toString(),
    roleCode: 'PACS_USER',
    allowPermissions: [],
    denyPermissions: [],
    scope: {
      type: 'PACS',
      districtId: new Types.ObjectId().toString(),
      societyId: null,
      pacsId: new Types.ObjectId().toString(),
      departmentId: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    status: 'ACTIVE',
    tokenVersion: 1,
    sessionId: new Types.ObjectId().toString(),
    jti: 'jti-rbac-test-1',
    mustChangePassword: false,
    ...overrides,
  };
}

describe('RBAC Permission Registry & 7 Official SRS Roles', () => {
  it('defines strictly the 7 official SRS roles and excludes OPERATOR_PREVIEW', () => {
    expect(OFFICIAL_ROLES).toEqual([
      'CENTRAL_ADMIN',
      'SOCIETY_ADMIN',
      'CEO_DRC',
      'DISTRICT_USER',
      'PACS_USER',
      'ECOURSE_USER',
      'OTHER_USER',
    ]);
    expect(OFFICIAL_ROLES).toHaveLength(7);
    expect(OFFICIAL_ROLES).not.toContain('OPERATOR_PREVIEW');

    expect(isOfficialRole('CENTRAL_ADMIN')).toBe(true);
    expect(isOfficialRole('OPERATOR_PREVIEW')).toBe(false);
    expect(isOfficialRole('SUPER_ADMIN')).toBe(false);
    expect(isOfficialRole('')).toBe(false);

    expect(ROLE_DEFAULT_SCOPE_MAP).toEqual({
      CENTRAL_ADMIN: 'ALL',
      SOCIETY_ADMIN: 'SOCIETY',
      CEO_DRC: 'DISTRICT',
      DISTRICT_USER: 'DISTRICT',
      PACS_USER: 'PACS',
      ECOURSE_USER: 'COURSE_ONLY',
      OTHER_USER: 'CUSTOM',
    });

    expect(ROLE_ALLOWED_SCOPES_MAP.CENTRAL_ADMIN).toEqual(['ALL']);
    expect(ROLE_ALLOWED_SCOPES_MAP.PACS_USER).toEqual(['PACS']);
    expect(ROLE_ALLOWED_SCOPES_MAP.ECOURSE_USER).toEqual(['COURSE_ONLY']);
    expect(ROLE_ALLOWED_SCOPES_MAP.CEO_DRC).not.toContain('ALL');
  });

  it('contains exact 78 module:action permissions and rejects wildcards and unknown codes', () => {
    expect(PERMISSION_CODES).toHaveLength(78);
    expect(PERMISSION_CATALOG).toHaveLength(78);
    expect(new Set(PERMISSION_CODES).size).toBe(78);

    for (const code of PERMISSION_CODES) {
      expect(code).toMatch(/^[a-z_]+:[a-z_]+$/);
      expect(isKnownPermissionCode(code)).toBe(true);
      expect(PERMISSION_REGISTRY[code].code).toBe(code);
    }

    const forbiddenCodes = [
      '*',
      '*:*',
      'users:*',
      'files:*',
      '*:view',
      'unknown:action',
      'users:delete',
      'roles:delete',
      '',
    ];
    for (const bad of forbiddenCodes) {
      expect(isKnownPermissionCode(bad)).toBe(false);
    }
  });

  it('enforces the authoritative 7-role matrix with default-deny on ambiguous/provisional privileges', () => {
    // CENTRAL_ADMIN has all 78 explicit permissions (no wildcards)
    expect(new Set(ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN)).toEqual(new Set(PERMISSION_CODES));
    expect(ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN).toContain('bank_accounts:reveal_sensitive');
    expect(ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN).toContain('roles:configure');
    expect(ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN).toContain('assets:dispose');
    expect(ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN).toContain('pacs:change_status');

    // Non-CENTRAL_ADMIN roles never get sensitive admin/reveal/dispose/approve/close defaults
    const nonCentralRoles: OfficialRole[] = [
      'SOCIETY_ADMIN',
      'CEO_DRC',
      'DISTRICT_USER',
      'PACS_USER',
      'ECOURSE_USER',
      'OTHER_USER',
    ];
    const centralOnlyDefaults: PermissionCode[] = [
      'dashboard:view_central',
      'users:create',
      'users:update',
      'users:change_status',
      'roles:configure',
      'masters:create',
      'masters:update',
      'masters:delete',
      'masters:configure',
      'pacs:update_profile',
      'pacs:change_status',
      'assets:dispose',
      'files:approve',
      'files:close',
      'bank_accounts:create',
      'bank_accounts:update',
      'bank_accounts:delete',
      'bank_accounts:reveal_sensitive',
      'pacs_bank_status:compare',
      'audit:view',
      'audit:export',
      'settings:configure',
    ];

    for (const role of nonCentralRoles) {
      const perms = new Set(ROLE_PERMISSION_MATRIX[role]);
      for (const restricted of centralOnlyDefaults) {
        expect(perms.has(restricted)).toBe(false);
      }
    }

    // Specific role matrix boundaries from docs/02 & SPEC §2.2 & §3.3
    expect(ROLE_PERMISSION_MATRIX.CEO_DRC).toContain('users:view');
    expect(ROLE_PERMISSION_MATRIX.CEO_DRC).toContain('pacs_bank_status:verify');
    expect(ROLE_PERMISSION_MATRIX.CEO_DRC).not.toContain('uploads:update');
    expect(ROLE_PERMISSION_MATRIX.CEO_DRC).not.toContain('complaints:create');

    expect(ROLE_PERMISSION_MATRIX.SOCIETY_ADMIN).not.toContain('users:view');
    expect(ROLE_PERMISSION_MATRIX.SOCIETY_ADMIN).not.toContain('pacs_bank_status:verify');
    expect(ROLE_PERMISSION_MATRIX.DISTRICT_USER).not.toContain('users:view');
    expect(ROLE_PERMISSION_MATRIX.DISTRICT_USER).not.toContain('pacs_bank_status:verify');

    expect(ROLE_PERMISSION_MATRIX.PACS_USER).toContain('complaints:update');
    expect(ROLE_PERMISSION_MATRIX.PACS_USER).toContain('assets:update');
    expect(ROLE_PERMISSION_MATRIX.PACS_USER).not.toContain('complaints:assign');
    expect(ROLE_PERMISSION_MATRIX.PACS_USER).not.toContain('assets:forward');

    expect(ROLE_PERMISSION_MATRIX.ECOURSE_USER).toEqual(['dashboard:view', 'notifications:view']);
    expect(ROLE_PERMISSION_MATRIX.OTHER_USER).toEqual(['dashboard:view', 'notifications:view']);
  });
});

describe('RBAC Mongoose Schemas, Indexes & seedRbacMetadata', () => {
  const conn = mongoose.createConnection();
  const models = getRbacModels(conn as unknown as Connection);

  it('rejects OPERATOR_PREVIEW and unknown 8th roles on RoleSchema and validates partial unique indexes', async () => {
    const validRole = new models.Role({
      code: 'PACS_USER',
      name: 'PACS User',
      permissionCodes: ['dashboard:view'],
      defaultScopeType: 'PACS',
    });
    await expect(validRole.validate()).resolves.toBeUndefined();

    for (const badCode of ['OPERATOR_PREVIEW', 'CUSTOM_EIGHTH_ROLE', 'SUPERADMIN']) {
      const invalidRole = new models.Role({
        code: badCode,
        name: 'Invalid Role',
        permissionCodes: [],
        defaultScopeType: 'SELF',
      });
      await expect(invalidRole.validate()).rejects.toMatchObject({
        errors: { code: expect.anything() },
      });
    }

    expect(PermissionSchema.indexes()).toEqual(
      expect.arrayContaining([
        [
          { code: 1 },
          expect.objectContaining({ unique: true, partialFilterExpression: { isDeleted: false } }),
        ],
        [{ module: 1, isActive: 1 }, expect.any(Object)],
      ]),
    );
    expect(RoleSchema.indexes()).toEqual(
      expect.arrayContaining([
        [
          { code: 1 },
          expect.objectContaining({ unique: true, partialFilterExpression: { isDeleted: false } }),
        ],
        [{ isActive: 1 }, expect.any(Object)],
      ]),
    );
    expect(DepartmentSchema.indexes()).toEqual(
      expect.arrayContaining([
        [
          { code: 1 },
          expect.objectContaining({ unique: true, partialFilterExpression: { isDeleted: false } }),
        ],
        [{ level: 1, districtId: 1, status: 1 }, expect.any(Object)],
        [{ societyId: 1, status: 1 }, expect.any(Object)],
      ]),
    );
  });

  it('enforces DepartmentSchema level-specific parent ID invariants', async () => {
    const centralDept = new models.Department({
      code: 'CENTRAL_AUDIT',
      name: 'Central Audit',
      level: 'CENTRAL',
    });
    await expect(centralDept.validate()).resolves.toBeUndefined();

    const missingDistrict = new models.Department({
      code: 'DIST_OPS',
      name: 'District Ops',
      level: 'DISTRICT',
    });
    await expect(missingDistrict.validate()).rejects.toMatchObject({
      errors: { districtId: expect.anything() },
    });

    const missingSociety = new models.Department({
      code: 'SOC_OPS',
      name: 'Society Ops',
      level: 'SOCIETY',
    });
    await expect(missingSociety.validate()).rejects.toMatchObject({
      errors: { societyId: expect.anything() },
    });

    const missingPacs = new models.Department({
      code: 'PACS_OPS',
      name: 'PACS Ops',
      level: 'PACS',
    });
    await expect(missingPacs.validate()).rejects.toMatchObject({
      errors: { pacsId: expect.anything() },
    });
  });

  it('seeds 78 permissions + 7 roles + policyVersion=1 idempotently without seeding org master data', async () => {
    const permStore = new Map<string, PermissionRecord>();
    const roleStore = new Map<string, RoleRecord>();
    const settingsStore = new Map<string, Record<string, unknown>>();
    const touchedCollections = new Set<string>();

    const permissionModelMock = {
      findOneAndUpdate(
        filter: { code: string },
        update: { $set: Partial<PermissionRecord>; $setOnInsert: Partial<PermissionRecord> },
      ) {
        return {
          exec: async () => {
            const existing = permStore.get(filter.code);
            if (existing !== undefined) {
              Object.assign(existing, update.$set);
              return existing;
            }
            const created = {
              _id: new Types.ObjectId(),
              ...update.$setOnInsert,
              ...update.$set,
            } as PermissionRecord;
            permStore.set(filter.code, created);
            return created;
          },
        };
      },
    };

    const roleModelMock = {
      findOne(filter: { code: OfficialRole }) {
        return {
          exec: async () => roleStore.get(filter.code) ?? null,
        };
      },
      async create(doc: Partial<RoleRecord>) {
        const created = {
          _id: new Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...doc,
        } as RoleRecord;
        roleStore.set(created.code, created);
        return created;
      },
      findOneAndUpdate(
        filter: { _id: Types.ObjectId },
        update: { $set: Partial<RoleRecord> },
      ) {
        return {
          exec: async () => {
            for (const role of roleStore.values()) {
              if (role._id.equals(filter._id)) {
                Object.assign(role, update.$set);
                role.version += 1;
                return role;
              }
            }
            return null;
          },
        };
      },
    };

    const mockConn = {
      readyState: 1,
      model: vi.fn(),
      models: {
        Permission: permissionModelMock,
        Role: roleModelMock,
        Department: {},
        User: {},
      },
      db: {
        collection(name: string) {
          touchedCollections.add(name);
          return {
            async findOne(filter: { key: string }) {
              return settingsStore.get(filter.key) ?? null;
            },
            async findOneAndUpdate(
              filter: { key: string },
              update: { $setOnInsert?: Record<string, unknown> },
            ) {
              const existing = settingsStore.get(filter.key);
              if (existing !== undefined) {
                return existing;
              }
              const inserted = { ...(update.$setOnInsert ?? {}) };
              settingsStore.set(filter.key, inserted);
              return inserted;
            },
          };
        },
      },
    } as unknown as Connection;

    const first = await seedRbacMetadata(mockConn);
    expect(first).toEqual({
      permissionsUpserted: 78,
      rolesCreated: 7,
      rolesUpdated: 0,
      policyVersion: 1,
    });
    expect(permStore.size).toBe(78);
    expect(roleStore.size).toBe(7);
    expect(Array.from(roleStore.keys()).sort()).toEqual([...OFFICIAL_ROLES].sort());

    // Second run is strictly idempotent
    const second = await seedRbacMetadata(mockConn);
    expect(second).toEqual({
      permissionsUpserted: 78,
      rolesCreated: 0,
      rolesUpdated: 0,
      policyVersion: 1,
    });
    expect(permStore.size).toBe(78);
    expect(roleStore.size).toBe(7);

    // Zero organizational master data collections touched
    expect(Array.from(touchedCollections)).toEqual(['system_settings']);

    // Fails closed with 503 on disconnected DB
    await expect(seedRbacMetadata({ readyState: 0 } as Connection)).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  });
});

describe('rbacService.authorize & requirePermission / checkSessionActive / checkTokenVersion', () => {
  function buildRbacServiceHarness(options?: {
    roleCode?: OfficialRole;
    roleActive?: boolean;
    rolePermissions?: string[];
    allowPermissions?: string[];
    denyPermissions?: string[];
  }) {
    const roleId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const roleCode = options?.roleCode ?? 'PACS_USER';

    const rbacService = createRbacService({
      rbacUserRepository: {
        findActiveById: vi.fn(async () => ({
          _id: userId,
          roleId,
          roleCode,
          allowPermissions: options?.allowPermissions ?? [],
          denyPermissions: options?.denyPermissions ?? [],
          scope: {
            type: ROLE_DEFAULT_SCOPE_MAP[roleCode],
            districtId: new Types.ObjectId(),
            societyId: null,
            pacsId: new Types.ObjectId(),
            departmentId: null,
            districtIds: [],
            societyIds: [],
            pacsIds: [],
            assignedCourseIds: [],
          },
          status: 'ACTIVE',
          tokenVersion: 1,
          isDeleted: false,
        })) as never,
      },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () =>
          options?.roleActive === false
            ? null
            : ({
                _id: roleId,
                code: roleCode,
                permissionCodes: options?.rolePermissions ?? [...ROLE_PERMISSION_MATRIX[roleCode]],
                isActive: true,
                isDeleted: false,
              } as never),
        ),
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: {
        getPolicyVersion: vi.fn(async () => 1),
      },
      logger: silentLogger,
    });

    return {
      rbacService,
      principal: makePrincipal({
        userId: userId.toString(),
        roleId: roleId.toString(),
        roleCode,
      }),
    };
  }

  it('evaluates allowPermissions, enforces denyPermissions override over role & allow, and rejects unknown/wildcard permissions', async () => {
    const { rbacService, principal } = buildRbacServiceHarness({
      roleCode: 'PACS_USER',
      rolePermissions: ['dashboard:view', 'complaints:view', 'users:view'],
      allowPermissions: ['reports:export', 'unknown:perm', 'files:*'],
      denyPermissions: ['complaints:view', 'reports:export'],
    });

    // Role permission kept
    const ok = await rbacService.authorize(principal, 'dashboard:view');
    expect(ok.effectivePermissions).toContain('dashboard:view');
    expect(ok.effectivePermissions).toContain('users:view');

    // denyPermissions overrides BOTH role grant (complaints:view) and allowPermissions (reports:export)
    await expect(rbacService.authorize(principal, 'complaints:view')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });
    await expect(rbacService.authorize(principal, 'reports:export')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });

    // Unknown & wildcard permissions rejected even if stored on user
    for (const badPerm of ['*', 'files:*', 'unknown:perm'] as unknown as PermissionCode[]) {
      await expect(rbacService.authorize(principal, badPerm)).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCode.FORBIDDEN,
      });
    }

    // ANY mode grants if at least one listed permission is effective
    const anyOk = await rbacService.authorize(
      principal,
      ['complaints:view', 'dashboard:view'],
      'ANY',
    );
    expect(anyOk.roleCode).toBe('PACS_USER');
  });

  it('rejects OPERATOR_PREVIEW and inactive/missing roles fail-closed with 403', async () => {
    const { rbacService, principal } = buildRbacServiceHarness({ roleActive: false });
    await expect(rbacService.authorize(principal, 'dashboard:view')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });

    const previewPrincipal = makePrincipal({
      roleCode: 'OPERATOR_PREVIEW' as unknown as OfficialRole,
    });
    await expect(rbacService.authorize(previewPrincipal, 'dashboard:view')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });
  });

  it('enforces middleware chain: 401 on missing/inactive principal or bad tokenVersion, 403 + ACCESS_DENIED audit on forbidden/empty/wildcard, 503 on DB outage', async () => {
    const audits: Record<string, unknown>[] = [];
    let dbDown = false;

    const { rbacService, principal } = buildRbacServiceHarness({ roleCode: 'ECOURSE_USER' });
    const wrappedRbacService = {
      async authorize(
        p: AuthenticatedPrincipal,
        perms: PermissionCode | readonly PermissionCode[],
        mode?: 'ALL' | 'ANY',
      ) {
        if (dbDown) {
          throw new ServiceUnavailableError('MongoDB down', ErrorCode.SERVICE_UNAVAILABLE);
        }
        return rbacService.authorize(p, perms, mode);
      },
    };

    const { requirePermission, requireAnyPermission } = createRequirePermissionMiddleware({
      rbacService: wrappedRbacService,
      logger: silentLogger,
      auditRecorder: {
        async record(event) {
          audits.push(event as unknown as Record<string, unknown>);
        },
      },
    });

    let activePrincipal: AuthenticatedPrincipal | undefined = principal;
    const app = express();
    app.use((req, _res, next) => {
      req.requestId = 'req-perm-test';
      req.auth = activePrincipal;
      next();
    });

    app.get(
      '/allowed',
      checkSessionActive,
      checkTokenVersion,
      requirePermission('dashboard:view'),
      (req, res) => {
        res.status(200).json({ rbac: req.rbac });
      },
    );
    app.get(
      '/forbidden',
      checkSessionActive,
      checkTokenVersion,
      requirePermission('roles:configure'),
      (_req, res) => {
        res.status(200).json({ ok: true });
      },
    );
    app.get(
      '/empty-perms',
      checkSessionActive,
      checkTokenVersion,
      requirePermission([]),
      (_req, res) => {
        res.status(200).json({ ok: true });
      },
    );
    app.get(
      '/wildcard',
      checkSessionActive,
      checkTokenVersion,
      requirePermission('*' as unknown as PermissionCode),
      (_req, res) => {
        res.status(200).json({ ok: true });
      },
    );
    app.get(
      '/any-check',
      checkSessionActive,
      checkTokenVersion,
      requireAnyPermission(['roles:configure', 'notifications:view']),
      (_req, res) => {
        res.status(200).json({ ok: true });
      },
    );
    app.use(createErrorHandler(silentLogger));

    // 1. Authorized
    const okRes = await request(app).get('/allowed').expect(200);
    expect(okRes.body.rbac.roleCode).toBe('ECOURSE_USER');

    const anyRes = await request(app).get('/any-check').expect(200);
    expect(anyRes.body.ok).toBe(true);

    // 2. Missing permission -> 403 + ACCESS_DENIED audit
    const forbiddenRes = await request(app).get('/forbidden').expect(403);
    expect(forbiddenRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // 3. Empty & wildcard -> 403 + ACCESS_DENIED audit
    await request(app).get('/empty-perms').expect(403);
    await request(app).get('/wildcard').expect(403);

    expect(audits.length).toBe(3);
    for (const entry of audits) {
      expect(entry['action']).toBe(RBAC_AUDIT_ACTIONS.ACCESS_DENIED);
      expect(entry['outcome']).toBe('DENIED');
    }

    // 4. Unauthenticated / inactive session / invalid tokenVersion -> 401 AUTH_SESSION_EXPIRED
    activePrincipal = undefined;
    const unauthRes = await request(app).get('/allowed').expect(401);
    expect(unauthRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    activePrincipal = makePrincipal({ status: 'LOCKED' });
    const lockedRes = await request(app).get('/allowed').expect(401);
    expect(lockedRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    activePrincipal = makePrincipal({ tokenVersion: 0 });
    const badTvRes = await request(app).get('/allowed').expect(401);
    expect(badTvRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    // 5. DB outage -> 503 SERVICE_UNAVAILABLE (fails closed)
    activePrincipal = principal;
    dbDown = true;
    const outageRes = await request(app).get('/allowed').expect(503);
    expect(outageRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
  });
});

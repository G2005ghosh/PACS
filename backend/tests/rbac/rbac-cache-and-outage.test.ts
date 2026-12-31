/**
 * Black-box tests for Phase 3 Security Redis RBAC Cache (`EX 60` TTL, key format,
 * roleCode mismatch defense-in-depth, invalidation on policyVersion/user/department),
 * Redis outage MongoDB fallback, and MongoDB outage fail-closed `503`.
 *
 * Note: Uses an in-memory SecurityRedisLike mock and mocked repositories/connections;
 * NOT a live Redis or live MongoDB integration test.
 */
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/config/logger.js';
import {
  RBAC_CACHE_TTL_SECONDS,
  createRbacCache,
  createRbacService,
  createScopeService,
  type SecurityRedisLike,
} from '../../src/modules/rbac/index.js';
import { ErrorCode, ServiceUnavailableError } from '../../src/shared/errors.js';
import type { AuthenticatedPrincipal, OfficialRole } from '../../src/types/auth.js';

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

class MockRbacSecurityRedis implements SecurityRedisLike {
  status = 'ready';
  throwOnGet = false;
  throwOnSet = false;
  throwOnDel = false;
  throwOnScan = false;

  readonly store = new Map<string, { value: string; ttlSeconds: number }>();
  readonly setCalls: { key: string; value: string; mode: string; seconds: number }[] = [];
  readonly delCalls: string[][] = [];

  async get(key: string): Promise<string | null> {
    if (this.throwOnGet) {
      throw new Error('Redis security client GET timeout');
    }
    return this.store.get(key)?.value ?? null;
  }

  async set(key: string, value: string | number, mode: 'EX', seconds: number): Promise<'OK'> {
    if (this.throwOnSet) {
      throw new Error('Redis security client SET timeout');
    }
    const strVal = String(value);
    this.store.set(key, { value: strVal, ttlSeconds: seconds });
    this.setCalls.push({ key, value: strVal, mode, seconds });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    if (this.throwOnDel) {
      throw new Error('Redis security client DEL timeout');
    }
    this.delCalls.push(keys);
    let count = 0;
    for (const key of keys) {
      if (this.store.delete(key)) {
        count += 1;
      }
    }
    return count;
  }

  async scan(cursor: string | number, ...args: (string | number)[]): Promise<[string, string[]]> {
    if (this.throwOnScan) {
      throw new Error('Redis security client SCAN timeout');
    }
    void cursor;
    const matchIndex = args.indexOf('MATCH');
    const pattern = matchIndex >= 0 ? String(args[matchIndex + 1]) : '*';
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    const matched = Array.from(this.store.keys()).filter((k) => regex.test(k));
    return ['0', matched];
  }
}

function makePrincipal(
  userId: string,
  roleId: string,
  roleCode: OfficialRole = 'DISTRICT_USER',
  tokenVersion = 1,
): AuthenticatedPrincipal {
  return {
    userId,
    loginId: 'cache.tester',
    fullName: 'Cache Tester',
    roleId,
    roleCode,
    allowPermissions: [],
    denyPermissions: [],
    scope: {
      type: 'DISTRICT',
      districtId: new Types.ObjectId('652000000000000000000101').toString(),
      societyId: null,
      pacsId: null,
      departmentId: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    status: 'ACTIVE',
    tokenVersion,
    sessionId: new Types.ObjectId().toString(),
    jti: 'jti-cache-1',
    mustChangePassword: false,
  };
}

describe('RBAC Security Redis Cache & Invalidation', () => {
  it('stores policy_version, authz, and dept keys with EX 60 TTL and zero secrets, and serves cache hits', async () => {
    const redis = new MockRbacSecurityRedis();
    const userId = new Types.ObjectId('652000000000000000000001').toString();
    const roleId = new Types.ObjectId('652000000000000000000011').toString();
    const deptId = new Types.ObjectId('652000000000000000000021').toString();
    const distId = new Types.ObjectId('652000000000000000000101');

    const rbacCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:test' },
      getRedisSecurityClient: () => redis,
      logger: silentLogger,
    });

    const findUserSpy = vi.fn(async () => ({
      _id: new Types.ObjectId(userId),
      roleId: new Types.ObjectId(roleId),
      roleCode: 'DISTRICT_USER' as const,
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: 'DISTRICT' as const,
        districtId: distId,
        societyId: null,
        pacsId: null,
        departmentId: null,
        districtIds: [],
        societyIds: [],
        pacsIds: [],
        assignedCourseIds: [],
      },
      status: 'ACTIVE' as const,
      tokenVersion: 1,
      isDeleted: false,
    }));

    const findRoleSpy = vi.fn(async () => ({
      _id: new Types.ObjectId(roleId),
      code: 'DISTRICT_USER' as const,
      permissionCodes: ['dashboard:view', 'complaints:view'],
      isActive: true,
      isDeleted: false,
    }));

    const rbacService = createRbacService({
      rbacUserRepository: { findActiveById: findUserSpy as never },
      roleRepository: {
        findActiveByIdAndCode: findRoleSpy as never,
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: { getPolicyVersion: vi.fn(async () => 1) },
      rbacCache,
      logger: silentLogger,
    });

    const principal = makePrincipal(userId, roleId);

    // 1. First call -> DB miss, populates cache with EX 60
    const first = await rbacService.authorize(principal, 'complaints:view');
    expect(first.source).toBe('db');
    expect(findUserSpy).toHaveBeenCalledTimes(1);
    expect(findRoleSpy).toHaveBeenCalledTimes(1);

    const pvKey = 'bfms:test:rbac:policy_version';
    const authzKey = `bfms:test:rbac:authz:pv1:tv1:${userId}`;
    expect(redis.store.get(pvKey)).toEqual({ value: '1', ttlSeconds: RBAC_CACHE_TTL_SECONDS });
    expect(redis.store.get(authzKey)?.ttlSeconds).toBe(60);

    const serializedCache = redis.store.get(authzKey)?.value ?? '';
    expect(serializedCache).not.toContain('passwordHash');
    expect(serializedCache).not.toContain('refreshToken');

    // 2. Second call -> served from Redis cache without hitting MongoDB
    const second = await rbacService.authorize(principal, 'dashboard:view');
    expect(second.source).toBe('cache');
    expect(findUserSpy).toHaveBeenCalledTimes(1);
    expect(findRoleSpy).toHaveBeenCalledTimes(1);

    // 3. Department cache uses EX 60 and invalidateDepartment clears it
    const findDeptSpy = vi.fn(async () => ({
      id: deptId,
      level: 'DISTRICT' as const,
      districtId: distId,
      societyId: null,
      pacsId: null,
      status: 'ACTIVE' as const,
    }));
    const scopeService = createScopeService({
      departmentLookup: {
        findActiveById: findDeptSpy,
        getCachedDepartment: (id) => rbacCache.getDepartment(id),
        setCachedDepartment: (d) => rbacCache.setDepartment(d.id, d),
      },
      logger: silentLogger,
    });

    const deptPrincipal = {
      ...principal,
      scope: { ...principal.scope, type: 'DEPARTMENT' as const, departmentId: deptId },
    };
    await scopeService.resolveAndBuildFilter(deptPrincipal, 'default');
    expect(redis.store.get(`bfms:test:rbac:dept:${deptId}`)?.ttlSeconds).toBe(60);

    await scopeService.resolveAndBuildFilter(deptPrincipal, 'default');
    expect(findDeptSpy).toHaveBeenCalledTimes(1);

    await rbacCache.invalidateDepartment(deptId);
    expect(redis.store.has(`bfms:test:rbac:dept:${deptId}`)).toBe(false);
  });

  it('evicts stale/mismatched cached roleCode or inactive role and falls back to MongoDB', async () => {
    const redis = new MockRbacSecurityRedis();
    const userId = new Types.ObjectId('652000000000000000000002').toString();
    const roleId = new Types.ObjectId('652000000000000000000012').toString();

    const rbacCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:test' },
      getRedisSecurityClient: () => redis,
      logger: silentLogger,
    });

    // Poison cache with higher roleCode ('CENTRAL_ADMIN') for a DISTRICT_USER principal
    await rbacCache.setPolicyVersion(1);
    await rbacCache.setUserAuthz(1, 1, userId, {
      roleCode: 'CENTRAL_ADMIN',
      roleActive: true,
      effectivePermissions: ['roles:configure', 'dashboard:view'],
      scope: makePrincipal(userId, roleId).scope,
      cachedAt: new Date().toISOString(),
    });

    const rbacService = createRbacService({
      rbacUserRepository: {
        findActiveById: vi.fn(async () => ({
          _id: new Types.ObjectId(userId),
          roleId: new Types.ObjectId(roleId),
          roleCode: 'DISTRICT_USER',
          allowPermissions: [],
          denyPermissions: [],
          scope: makePrincipal(userId, roleId).scope,
          status: 'ACTIVE',
          tokenVersion: 1,
          isDeleted: false,
        })) as never,
      },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => ({
          _id: new Types.ObjectId(roleId),
          code: 'DISTRICT_USER',
          permissionCodes: ['dashboard:view'],
          isActive: true,
          isDeleted: false,
        })) as never,
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: { getPolicyVersion: vi.fn(async () => 1) },
      rbacCache,
      logger: silentLogger,
    });

    // Mismatched cached CENTRAL_ADMIN must be evicted and roles:configure denied!
    await expect(
      rbacService.authorize(makePrincipal(userId, roleId, 'DISTRICT_USER'), 'roles:configure'),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Re-populated cache now reflects authoritative DISTRICT_USER
    const ok = await rbacService.authorize(
      makePrincipal(userId, roleId, 'DISTRICT_USER'),
      'dashboard:view',
    );
    expect(ok.source).toBe('cache');
    expect(ok.roleCode).toBe('DISTRICT_USER');
  });

  it('invalidates cached permissions immediately via bumpPolicyVersion and invalidateUser', async () => {
    const redis = new MockRbacSecurityRedis();
    const userId = new Types.ObjectId('652000000000000000000003').toString();
    const roleId = new Types.ObjectId('652000000000000000000013').toString();

    const rbacCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:test' },
      getRedisSecurityClient: () => redis,
      logger: silentLogger,
    });

    let currentPolicyVersion = 1;
    let rolePerms = ['dashboard:view', 'complaints:assign'];

    const rbacService = createRbacService({
      rbacUserRepository: {
        findActiveById: vi.fn(async () => ({
          _id: new Types.ObjectId(userId),
          roleId: new Types.ObjectId(roleId),
          roleCode: 'DISTRICT_USER',
          allowPermissions: [],
          denyPermissions: [],
          scope: makePrincipal(userId, roleId).scope,
          status: 'ACTIVE',
          tokenVersion: 1,
          isDeleted: false,
        })) as never,
      },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => ({
          _id: new Types.ObjectId(roleId),
          code: 'DISTRICT_USER',
          permissionCodes: rolePerms,
          isActive: true,
          isDeleted: false,
        })) as never,
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: {
        getPolicyVersion: vi.fn(async () => currentPolicyVersion),
      },
      rbacCache,
      logger: silentLogger,
    });

    const principal = makePrincipal(userId, roleId);

    // Warm cache with complaints:assign
    expect((await rbacService.authorize(principal, 'complaints:assign')).source).toBe('db');
    expect((await rbacService.authorize(principal, 'complaints:assign')).source).toBe('cache');

    // Role permission revoked -> bump policyVersion in DB + cache
    rolePerms = ['dashboard:view'];
    currentPolicyVersion = 2;
    await rbacCache.bumpPolicyVersion(2);

    // Immediately denied on next request (does not wait 60s!)
    await expect(rbacService.authorize(principal, 'complaints:assign')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });

    // invalidateUser via scan fallback removes keys when tokenVersion not passed
    await rbacCache.invalidateUser(userId);
    const remainingUserKeys = Array.from(redis.store.keys()).filter((k) =>
      k.endsWith(`:${userId}`),
    );
    expect(remainingUserKeys).toEqual([]);
  });
});

describe('Redis Outage Fallback & MongoDB Outage Fail-Closed', () => {
  it('falls back transparently to MongoDB when Redis is null, not ready, or throws', async () => {
    const userId = new Types.ObjectId('652000000000000000000004').toString();
    const roleId = new Types.ObjectId('652000000000000000000014').toString();
    const redis = new MockRbacSecurityRedis();
    let redisClient: SecurityRedisLike | null = null;

    const rbacCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:test' },
      getRedisSecurityClient: () => redisClient,
      logger: silentLogger,
    });

    const rbacService = createRbacService({
      rbacUserRepository: {
        findActiveById: vi.fn(async () => ({
          _id: new Types.ObjectId(userId),
          roleId: new Types.ObjectId(roleId),
          roleCode: 'PACS_USER',
          allowPermissions: [],
          denyPermissions: [],
          scope: makePrincipal(userId, roleId, 'PACS_USER').scope,
          status: 'ACTIVE',
          tokenVersion: 1,
          isDeleted: false,
        })) as never,
      },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => ({
          _id: new Types.ObjectId(roleId),
          code: 'PACS_USER',
          permissionCodes: ['dashboard:view'],
          isActive: true,
          isDeleted: false,
        })) as never,
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: { getPolicyVersion: vi.fn(async () => 1) },
      rbacCache,
      logger: silentLogger,
    });

    const principal = makePrincipal(userId, roleId, 'PACS_USER');

    // 1. Redis client is null -> MongoDB fallback works
    redisClient = null;
    expect((await rbacService.authorize(principal, 'dashboard:view')).source).toBe('db');

    // 2. Redis client status is 'reconnecting' -> MongoDB fallback works
    redisClient = redis;
    redis.status = 'reconnecting';
    expect((await rbacService.authorize(principal, 'dashboard:view')).source).toBe('db');

    // 3. Redis client throws on get/set -> MongoDB fallback still works and still denies unauthorized perms
    redis.status = 'ready';
    redis.throwOnGet = true;
    redis.throwOnSet = true;
    expect((await rbacService.authorize(principal, 'dashboard:view')).source).toBe('db');
    await expect(rbacService.authorize(principal, 'roles:configure')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });
  });

  it('fails closed 503 SERVICE_UNAVAILABLE when MongoDB fails (even if Redis is healthy)', async () => {
    const redis = new MockRbacSecurityRedis();
    const userId = new Types.ObjectId('652000000000000000000005').toString();
    const roleId = new Types.ObjectId('652000000000000000000015').toString();

    const rbacCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:test' },
      getRedisSecurityClient: () => redis,
      logger: silentLogger,
    });

    const rbacService = createRbacService({
      rbacUserRepository: {
        findActiveById: vi.fn(async () => {
          throw new ServiceUnavailableError('MongoDB disconnected', ErrorCode.SERVICE_UNAVAILABLE);
        }),
      },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => null),
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: {
        getPolicyVersion: vi.fn(async () => 1),
      },
      rbacCache,
      logger: silentLogger,
    });

    await expect(
      rbacService.authorize(makePrincipal(userId, roleId), 'dashboard:view'),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });

    // If policyVersionRepository itself fails while Redis cache misses -> 503
    const freshRedis = new MockRbacSecurityRedis();
    const pvFailCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:test' },
      getRedisSecurityClient: () => freshRedis,
      logger: silentLogger,
    });
    const pvFailService = createRbacService({
      rbacUserRepository: { findActiveById: vi.fn(async () => null) },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => null),
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: {
        getPolicyVersion: vi.fn(async () => {
          throw new Error('MongoDB read error');
        }),
      },
      rbacCache: pvFailCache,
      logger: silentLogger,
    });

    await expect(
      pvFailService.authorize(makePrincipal(userId, roleId), 'dashboard:view'),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  });
});

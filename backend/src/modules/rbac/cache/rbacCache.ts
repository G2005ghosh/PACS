import type { AppLogger } from '../../../config/logger.js';
import type { RedisClientLike, RedisConnectionStatus } from '../../../redis/types.js';
import type { OfficialRole, ScopeType, UserScope } from '../../../types/auth.js';
import type { CachedDepartmentMeta, CachedUserAuthz, PermissionCode } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import {
  DEPARTMENT_LEVELS,
  DEPARTMENT_STATUSES,
  isKnownPermissionCode,
  isOfficialRole,
  isValidScopeType,
  RBAC_CACHE_TTL_SECONDS,
} from '../constants.js';

const POSITIVE_INTEGER_REGEX = /^[1-9]\d*$/;
const SAFE_CACHE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_SCAN_ITERATIONS = 100;

export interface SecurityRedisLike {
  readonly status: RedisConnectionStatus | string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string | number, mode: 'EX', seconds: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  scan?(cursor: string | number, ...args: (string | number)[]): Promise<[string, string[]]>;
}

export interface CreateRbacCacheDeps {
  env: { REDIS_KEY_PREFIX: string };
  getRedisSecurityClient: () => SecurityRedisLike | RedisClientLike | null;
  logger: AppLogger;
}

export interface InvalidateUserCacheOptions {
  policyVersion?: number;
  tokenVersion?: number;
}

export interface RbacCache {
  getPolicyVersion(): Promise<number | null>;
  setPolicyVersion(version: number): Promise<void>;
  bumpPolicyVersion(nextVersion?: number): Promise<void>;
  getUserAuthz(
    policyVersion: number,
    tokenVersion: number,
    userId: string,
  ): Promise<CachedUserAuthz | null>;
  setUserAuthz(
    policyVersion: number,
    tokenVersion: number,
    userId: string,
    payload: CachedUserAuthz,
  ): Promise<void>;
  invalidateUser(
    userId: string,
    policyVersionOrOptions?: number | InvalidateUserCacheOptions,
    tokenVersion?: number,
  ): Promise<void>;
  getDepartment(departmentId: string): Promise<CachedDepartmentMeta | null>;
  setDepartment(departmentId: string, payload: CachedDepartmentMeta): Promise<void>;
  invalidateDepartment(departmentId: string): Promise<void>;
}

function asSecurityRedis(
  client: SecurityRedisLike | RedisClientLike | null,
): SecurityRedisLike | null {
  if (client === null) {
    return null;
  }
  const candidate = client as unknown as Record<string, unknown>;
  if (
    typeof candidate['get'] !== 'function' ||
    typeof candidate['set'] !== 'function' ||
    typeof candidate['del'] !== 'function'
  ) {
    return null;
  }
  return client as SecurityRedisLike;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.length > 0);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function sanitizeUserScope(raw: unknown): UserScope | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const rawType = raw['type'];
  if (typeof rawType !== 'string' || !isValidScopeType(rawType)) {
    return null;
  }
  if (
    !isNullableString(raw['districtId']) ||
    !isNullableString(raw['societyId']) ||
    !isNullableString(raw['pacsId']) ||
    !isNullableString(raw['departmentId']) ||
    !isStringArray(raw['districtIds']) ||
    !isStringArray(raw['societyIds']) ||
    !isStringArray(raw['pacsIds']) ||
    !isStringArray(raw['assignedCourseIds'])
  ) {
    return null;
  }

  return {
    type: rawType as ScopeType,
    districtId: raw['districtId'],
    societyId: raw['societyId'],
    pacsId: raw['pacsId'],
    departmentId: raw['departmentId'],
    districtIds: [...raw['districtIds']],
    societyIds: [...raw['societyIds']],
    pacsIds: [...raw['pacsIds']],
    assignedCourseIds: [...raw['assignedCourseIds']],
  };
}

function sanitizeCachedUserAuthz(raw: unknown): CachedUserAuthz | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const roleCode = raw['roleCode'];
  const roleActive = raw['roleActive'];
  const effectivePermissionsRaw = raw['effectivePermissions'];
  const cachedAt = raw['cachedAt'];

  if (typeof roleCode !== 'string' || !isOfficialRole(roleCode)) {
    return null;
  }
  if (typeof roleActive !== 'boolean') {
    return null;
  }
  if (!Array.isArray(effectivePermissionsRaw)) {
    return null;
  }
  if (typeof cachedAt !== 'string' || cachedAt.length === 0) {
    return null;
  }

  const effectivePermissions: PermissionCode[] = [];
  for (const code of effectivePermissionsRaw) {
    if (typeof code !== 'string' || !isKnownPermissionCode(code)) {
      return null;
    }
    effectivePermissions.push(code);
  }

  const scope = sanitizeUserScope(raw['scope']);
  if (scope === null) {
    return null;
  }

  return {
    roleCode: roleCode as OfficialRole,
    roleActive,
    effectivePermissions,
    scope,
    cachedAt,
  };
}

function sanitizeCachedDepartmentMeta(raw: unknown): CachedDepartmentMeta | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const id = raw['id'];
  const level = raw['level'];
  const status = raw['status'];

  if (typeof id !== 'string' || id.length === 0) {
    return null;
  }
  if (typeof level !== 'string' || !(DEPARTMENT_LEVELS as readonly string[]).includes(level)) {
    return null;
  }
  if (typeof status !== 'string' || !(DEPARTMENT_STATUSES as readonly string[]).includes(status)) {
    return null;
  }
  if (
    !isNullableString(raw['districtId']) ||
    !isNullableString(raw['societyId']) ||
    !isNullableString(raw['pacsId'])
  ) {
    return null;
  }

  return {
    id,
    level: level as CachedDepartmentMeta['level'],
    districtId: raw['districtId'],
    societyId: raw['societyId'],
    pacsId: raw['pacsId'],
    status: status as CachedDepartmentMeta['status'],
  };
}

function isValidVersionNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

export function createRbacCache(deps: CreateRbacCacheDeps): RbacCache {
  const { env, getRedisSecurityClient, logger } = deps;
  const rbacPrefix = `${env.REDIS_KEY_PREFIX}:rbac`;

  function buildPolicyVersionKey(): string {
    return `${rbacPrefix}:policy_version`;
  }

  function buildUserAuthzKey(policyVersion: number, tokenVersion: number, userId: string): string {
    return `${rbacPrefix}:authz:pv${policyVersion}:tv${tokenVersion}:${userId}`;
  }

  function buildDepartmentKey(departmentId: string): string {
    return `${rbacPrefix}:dept:${departmentId}`;
  }

  function getReadyClient(operation: string): SecurityRedisLike | null {
    const client = asSecurityRedis(getRedisSecurityClient());
    if (client === null || client.status !== 'ready') {
      logger.warn(
        { operation },
        'Redis security client unavailable for RBAC cache; falling back to MongoDB',
      );
      return null;
    }
    return client;
  }

  async function safeDeleteKey(client: SecurityRedisLike, key: string): Promise<void> {
    try {
      await client.del(key);
    } catch (err) {
      logger.warn(
        { err: sanitizeErrorForLog(err) },
        'Failed to delete stale RBAC cache key from Redis',
      );
    }
  }

  return {
    async getPolicyVersion(): Promise<number | null> {
      const client = getReadyClient('getPolicyVersion');
      if (client === null) {
        return null;
      }

      const key = buildPolicyVersionKey();
      try {
        const raw = await client.get(key);
        if (raw === null) {
          return null;
        }
        if (!POSITIVE_INTEGER_REGEX.test(raw)) {
          await safeDeleteKey(client, key);
          return null;
        }
        const parsed = Number.parseInt(raw, 10);
        if (!isValidVersionNumber(parsed)) {
          await safeDeleteKey(client, key);
          return null;
        }
        return parsed;
      } catch (err) {
        logger.warn(
          { operation: 'getPolicyVersion', err: sanitizeErrorForLog(err) },
          'Failed to read RBAC policy version from Redis; falling back to MongoDB',
        );
        return null;
      }
    },

    async setPolicyVersion(version: number): Promise<void> {
      if (!isValidVersionNumber(version)) {
        return;
      }
      const client = getReadyClient('setPolicyVersion');
      if (client === null) {
        return;
      }

      try {
        await client.set(buildPolicyVersionKey(), String(version), 'EX', RBAC_CACHE_TTL_SECONDS);
      } catch (err) {
        logger.warn(
          { operation: 'setPolicyVersion', err: sanitizeErrorForLog(err) },
          'Failed to write RBAC policy version to Redis',
        );
      }
    },

    async bumpPolicyVersion(nextVersion?: number): Promise<void> {
      const client = getReadyClient('bumpPolicyVersion');
      if (client === null) {
        return;
      }

      const key = buildPolicyVersionKey();
      try {
        if (isValidVersionNumber(nextVersion)) {
          await client.set(key, String(nextVersion), 'EX', RBAC_CACHE_TTL_SECONDS);
          return;
        }
        await client.del(key);
      } catch (err) {
        logger.warn(
          { operation: 'bumpPolicyVersion', err: sanitizeErrorForLog(err) },
          'Failed to bump/refresh RBAC policy version in Redis',
        );
      }
    },

    async getUserAuthz(
      policyVersion: number,
      tokenVersion: number,
      userId: string,
    ): Promise<CachedUserAuthz | null> {
      if (
        !isValidVersionNumber(policyVersion) ||
        !isValidVersionNumber(tokenVersion) ||
        !SAFE_CACHE_ID_REGEX.test(userId)
      ) {
        return null;
      }

      const client = getReadyClient('getUserAuthz');
      if (client === null) {
        return null;
      }

      const key = buildUserAuthzKey(policyVersion, tokenVersion, userId);
      try {
        const raw = await client.get(key);
        if (raw === null) {
          return null;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          await safeDeleteKey(client, key);
          return null;
        }

        const sanitized = sanitizeCachedUserAuthz(parsed);
        if (sanitized === null) {
          await safeDeleteKey(client, key);
          return null;
        }

        return sanitized;
      } catch (err) {
        logger.warn(
          { operation: 'getUserAuthz', err: sanitizeErrorForLog(err) },
          'Failed to read RBAC user authorization from Redis; falling back to MongoDB',
        );
        return null;
      }
    },

    async setUserAuthz(
      policyVersion: number,
      tokenVersion: number,
      userId: string,
      payload: CachedUserAuthz,
    ): Promise<void> {
      if (
        !isValidVersionNumber(policyVersion) ||
        !isValidVersionNumber(tokenVersion) ||
        !SAFE_CACHE_ID_REGEX.test(userId)
      ) {
        return;
      }

      const sanitized = sanitizeCachedUserAuthz(payload);
      if (sanitized === null) {
        return;
      }

      const client = getReadyClient('setUserAuthz');
      if (client === null) {
        return;
      }

      try {
        await client.set(
          buildUserAuthzKey(policyVersion, tokenVersion, userId),
          JSON.stringify(sanitized),
          'EX',
          RBAC_CACHE_TTL_SECONDS,
        );
      } catch (err) {
        logger.warn(
          { operation: 'setUserAuthz', err: sanitizeErrorForLog(err) },
          'Failed to write RBAC user authorization to Redis',
        );
      }
    },

    async invalidateUser(
      userId: string,
      policyVersionOrOptions?: number | InvalidateUserCacheOptions,
      tokenVersionArg?: number,
    ): Promise<void> {
      if (!SAFE_CACHE_ID_REGEX.test(userId)) {
        return;
      }

      const client = getReadyClient('invalidateUser');
      if (client === null) {
        return;
      }

      let policyVersion: number | undefined;
      let tokenVersion: number | undefined;

      if (typeof policyVersionOrOptions === 'number') {
        policyVersion = policyVersionOrOptions;
        tokenVersion = tokenVersionArg;
      } else if (isPlainRecord(policyVersionOrOptions)) {
        if (typeof policyVersionOrOptions['policyVersion'] === 'number') {
          policyVersion = policyVersionOrOptions['policyVersion'];
        }
        if (typeof policyVersionOrOptions['tokenVersion'] === 'number') {
          tokenVersion = policyVersionOrOptions['tokenVersion'];
        }
      }

      try {
        if (isValidVersionNumber(tokenVersion)) {
          let resolvedPolicyVersion = isValidVersionNumber(policyVersion) ? policyVersion : null;
          if (resolvedPolicyVersion === null) {
            const rawPv = await client.get(buildPolicyVersionKey());
            if (rawPv !== null && POSITIVE_INTEGER_REGEX.test(rawPv)) {
              const parsedPv = Number.parseInt(rawPv, 10);
              if (isValidVersionNumber(parsedPv)) {
                resolvedPolicyVersion = parsedPv;
              }
            }
          }

          if (resolvedPolicyVersion !== null) {
            await client.del(buildUserAuthzKey(resolvedPolicyVersion, tokenVersion, userId));
            return;
          }
        }

        if (typeof client.scan === 'function') {
          const pattern = `${rbacPrefix}:authz:*:${userId}`;
          let cursor = '0';
          for (let iteration = 0; iteration < MAX_SCAN_ITERATIONS; iteration += 1) {
            const [nextCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
            if (Array.isArray(keys) && keys.length > 0) {
              await client.del(...keys);
            }
            cursor = String(nextCursor);
            if (cursor === '0') {
              break;
            }
          }
        }
      } catch (err) {
        logger.warn(
          { operation: 'invalidateUser', err: sanitizeErrorForLog(err) },
          'Failed to invalidate RBAC user authorization cache in Redis',
        );
      }
    },

    async getDepartment(departmentId: string): Promise<CachedDepartmentMeta | null> {
      if (!SAFE_CACHE_ID_REGEX.test(departmentId)) {
        return null;
      }

      const client = getReadyClient('getDepartment');
      if (client === null) {
        return null;
      }

      const key = buildDepartmentKey(departmentId);
      try {
        const raw = await client.get(key);
        if (raw === null) {
          return null;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          await safeDeleteKey(client, key);
          return null;
        }

        const sanitized = sanitizeCachedDepartmentMeta(parsed);
        if (sanitized === null) {
          await safeDeleteKey(client, key);
          return null;
        }

        return sanitized;
      } catch (err) {
        logger.warn(
          { operation: 'getDepartment', err: sanitizeErrorForLog(err) },
          'Failed to read department metadata from Redis; falling back to MongoDB',
        );
        return null;
      }
    },

    async setDepartment(departmentId: string, payload: CachedDepartmentMeta): Promise<void> {
      if (!SAFE_CACHE_ID_REGEX.test(departmentId)) {
        return;
      }

      const sanitized = sanitizeCachedDepartmentMeta(payload);
      if (sanitized === null) {
        return;
      }

      const client = getReadyClient('setDepartment');
      if (client === null) {
        return;
      }

      try {
        await client.set(
          buildDepartmentKey(departmentId),
          JSON.stringify(sanitized),
          'EX',
          RBAC_CACHE_TTL_SECONDS,
        );
      } catch (err) {
        logger.warn(
          { operation: 'setDepartment', err: sanitizeErrorForLog(err) },
          'Failed to write department metadata to Redis',
        );
      }
    },

    async invalidateDepartment(departmentId: string): Promise<void> {
      if (!SAFE_CACHE_ID_REGEX.test(departmentId)) {
        return;
      }

      const client = getReadyClient('invalidateDepartment');
      if (client === null) {
        return;
      }

      try {
        await client.del(buildDepartmentKey(departmentId));
      } catch (err) {
        logger.warn(
          { operation: 'invalidateDepartment', err: sanitizeErrorForLog(err) },
          'Failed to invalidate department metadata cache in Redis',
        );
      }
    },
  };
}

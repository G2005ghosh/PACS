/**
 * Gate 2 Adversarial Challenger Regression Suite for Phase 3 RBAC & Data-Scope Authorization.
 *
 * Probes high-risk edges:
 * 1. Privilege escalation & role/scope spoofing (header/query/body spoofing, denyPermissions un-denial,
 *    cross-privilege escalation, OPERATOR_PREVIEW / 8th role rejection, wildcard permission denial).
 * 2. Fail-closed audit & post-commit cache safety (transaction abort on audit throw, no premature cache bump/invalidation).
 * 3. Database query / aggregation / bulk / export bypasses (nested $or/$and/$nor injection, upsert/pipeline/$unset/$rename/$setOnInsert,
 *    nested $facet with unscoped $lookup/$graphLookup/$unionWith/$out/$merge/$documents/$collStats, invalid export projections, 12-byte non-hex ObjectId).
 * 4. Special policies & cache staleness (PRM-01 files, PRM-04/SEC-07 bank_accounts, PRM-06 notifications,
 *    Redis mismatched roleCode / roleActive:false eviction, rapid policyVersion + tokenVersion invalidation).
 */
import { generateKeyPairSync } from 'node:crypto';
import { Writable } from 'node:stream';
import express from 'express';
import mongoose, { Types, type Connection } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { LOG_REDACTION_PATHS, type AppLogger } from '../../src/config/logger.js';
import type { DatabaseConnectionLike } from '../../src/database/mongoose.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';
import { createRequirePermissionMiddleware } from '../../src/middleware/requirePermission.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import { createAuthModule, type SecurityRedisCommands } from '../../src/modules/auth/index.js';
import {
  RBAC_AUDIT_ACTIONS,
  RoleSchema,
  authorizeBankSensitiveReveal,
  buildScopeFilter,
  canAcknowledgeFile,
  canForwardFile,
  canReturnFile,
  createRbacAdminService,
  createRbacCache,
  createRbacModule,
  createRbacService,
  createScopeService,
  getRbacModels,
  isDocumentInScope,
  seedRbacMetadata,
  type PermissionCode,
  type ScopedModelLike,
  type ScopedQueryChain,
  type SecurityRedisLike,
} from '../../src/modules/rbac/index.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type { AuthenticatedPrincipal, OfficialRole, UserScope } from '../../src/types/auth.js';
import type { EnvConfig } from '../../src/types/env.js';
import type { ResolvedUserScope } from '../../src/types/rbac.js';
import { sanitizeErrorForLog } from '../../src/utils/redact.js';

const PEPPER_V1 = 'challenger-rbac-pepper-v1-secret-32b';
const TEST_PASS = 'Challenger#Rbac123!';
const ALLOWED_ORIGIN = 'https://pacs.example.org';

const rsaKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

let prehashedPassword = '';

beforeAll(async () => {
  const hasher = createPasswordHasher({
    AUTH_PEPPER_CURRENT_VERSION: 1,
    AUTH_PEPPERS: { 1: PEPPER_V1 },
    AUTH_ARGON2_SALT_LENGTH: 16,
  });
  prehashedPassword = (await hasher.hashPassword(TEST_PASS)).hash;
});

function createCapturingLogger(): { logger: AppLogger; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const logger = pino(
    {
      level: 'debug',
      base: { service: 'bfms-pacs-backend', env: 'test' },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: [...LOG_REDACTION_PATHS], censor: '[REDACTED]' },
      serializers: {
        err: (err: unknown) => sanitizeErrorForLog(err),
        error: (err: unknown) => sanitizeErrorForLog(err),
      },
    },
    stream,
  );
  return { logger, lines };
}

class MockSecurityRedis implements SecurityRedisCommands, SecurityRedisLike {
  status = 'ready';
  readonly store = new Map<string, { value: string; expiresAtMs: number | null }>();
  private readonly sets = new Map<string, { members: Set<string>; expiresAtMs: number | null }>();
  readonly delCalls: string[][] = [];

  private getString(key: string) {
    const entry = this.store.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  async eval(_script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown> {
    if (numkeys === 1) {
      const key = String(args[0]);
      const windowMs = Number(args[1]);
      const existing = this.getString(key);
      if (existing === undefined) {
        this.store.set(key, { value: '1', expiresAtMs: Date.now() + windowMs });
        return [1, windowMs];
      }
      const next = Number(existing.value) + 1;
      existing.value = String(next);
      return [
        next,
        existing.expiresAtMs === null ? windowMs : Math.max(1, existing.expiresAtMs - Date.now()),
      ];
    }
    if (numkeys === 2) {
      const failKey = String(args[0]);
      const lockKey = String(args[1]);
      const windowMs = Number(args[2]);
      const threshold = Number(args[3]);
      const lockMs = Number(args[4]);
      const lockVal = String(args[5]);
      const existing = this.getString(failKey);
      const failures = existing === undefined ? 1 : Number(existing.value) + 1;
      this.store.set(failKey, {
        value: String(failures),
        expiresAtMs: existing?.expiresAtMs ?? Date.now() + windowMs,
      });
      if (failures >= threshold) {
        this.store.set(lockKey, { value: lockVal, expiresAtMs: Date.now() + lockMs });
        return [failures, lockMs];
      }
      return [failures, 0];
    }
    return [1, 1000];
  }

  async get(key: string): Promise<string | null> {
    return this.getString(key)?.value ?? null;
  }

  async set(
    key: string,
    value: string | number,
    mode?: 'EX' | 'PX',
    duration?: number,
  ): Promise<'OK'> {
    let expiresAtMs: number | null = null;
    if (mode === 'EX' && duration !== undefined) expiresAtMs = Date.now() + duration * 1000;
    if (mode === 'PX' && duration !== undefined) expiresAtMs = Date.now() + duration;
    this.store.set(key, { value: String(value), expiresAtMs });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    this.delCalls.push(keys);
    let count = 0;
    for (const key of keys) {
      if (this.store.delete(key)) count += 1;
      if (this.sets.delete(key)) count += 1;
    }
    return count;
  }

  async scan(cursor: string | number, ...args: (string | number)[]): Promise<[string, string[]]> {
    void cursor;
    const matchIndex = args.indexOf('MATCH');
    const pattern = matchIndex >= 0 ? String(args[matchIndex + 1]) : '*';
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    return ['0', Array.from(this.store.keys()).filter((k) => regex.test(k))];
  }

  async sadd(key: string, ...members: (string | number)[]): Promise<number> {
    let entry = this.sets.get(key);
    if (entry === undefined) {
      entry = { members: new Set(), expiresAtMs: null };
      this.sets.set(key, entry);
    }
    let added = 0;
    for (const m of members) {
      if (!entry.members.has(String(m))) {
        entry.members.add(String(m));
        added += 1;
      }
    }
    return added;
  }

  async scard(key: string): Promise<number> {
    return this.sets.get(key)?.members.size ?? 0;
  }

  async pexpire(key: string, ms: number): Promise<number> {
    const entry = this.getString(key);
    if (entry !== undefined) {
      entry.expiresAtMs = Date.now() + ms;
      return 1;
    }
    return 0;
  }
}

function getDotPath(obj: Record<string, unknown>, path: string): unknown {
  let cur: unknown = obj;
  for (const seg of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function normVal(v: unknown): unknown {
  return v instanceof Types.ObjectId ? v.toString() : v;
}

function matchesFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(cond)) {
      if (!cond.every((c) => matchesFilter(doc, c as Record<string, unknown>))) return false;
      continue;
    }
    if (key === '$or' && Array.isArray(cond)) {
      if (!cond.some((c) => matchesFilter(doc, c as Record<string, unknown>))) return false;
      continue;
    }
    const actual = getDotPath(doc, key);
    if (cond instanceof RegExp) {
      if (typeof actual !== 'string' || !cond.test(actual)) return false;
      continue;
    }
    if (
      cond !== null &&
      typeof cond === 'object' &&
      !Array.isArray(cond) &&
      !(cond instanceof Types.ObjectId) &&
      !(cond instanceof Date)
    ) {
      const ops = cond as Record<string, unknown>;
      if ('$in' in ops && Array.isArray(ops['$in'])) {
        const set = new Set(ops['$in'].map(normVal));
        if (!set.has(normVal(actual))) return false;
      }
      if ('$gt' in ops && ops['$gt'] instanceof Date) {
        if (!(actual instanceof Date) || actual.getTime() <= ops['$gt'].getTime()) return false;
      }
      continue;
    }
    if (normVal(actual) !== normVal(cond)) return false;
  }
  return true;
}

function applyProjection(
  doc: Record<string, unknown>,
  projection?: unknown,
): Record<string, unknown> {
  if (typeof projection !== 'string' || projection.trim().length === 0) {
    return { ...doc };
  }
  const clone = { ...doc };
  for (const token of projection.trim().split(/\s+/)) {
    if (token.startsWith('-')) {
      delete clone[token.slice(1)];
    }
  }
  return clone;
}

function createInMemoryModel(modelName: string, defaults: Record<string, unknown> = {}) {
  const store = new Map<string, Record<string, unknown>>();

  function makeChain<T>(
    execFn: (state: { projection?: unknown; skip?: number; limit?: number }) => Promise<T>,
  ) {
    const state: { projection?: unknown; skip?: number; limit?: number } = {};
    const chain = {
      select(p: unknown) {
        state.projection = p;
        return chain;
      },
      sort() {
        return chain;
      },
      skip(n: number) {
        state.skip = n;
        return chain;
      },
      limit(n: number) {
        state.limit = n;
        return chain;
      },
      session() {
        return chain;
      },
      lean() {
        return chain;
      },
      exec: () => execFn(state),
    };
    return chain;
  }

  function applyUpdate(doc: Record<string, unknown>, update: Record<string, unknown>) {
    const now = new Date();
    if ('$set' in update && typeof update['$set'] === 'object' && update['$set'] !== null) {
      Object.assign(doc, update['$set']);
    }
    if ('$inc' in update && typeof update['$inc'] === 'object' && update['$inc'] !== null) {
      for (const [k, delta] of Object.entries(update['$inc'] as Record<string, number>)) {
        doc[k] = Number(doc[k] ?? 0) + delta;
      }
    }
    doc['updatedAt'] = now;
  }

  return {
    modelName,
    store,
    async create(doc: Record<string, unknown> | Record<string, unknown>[]) {
      const items = Array.isArray(doc) ? doc : [doc];
      const created: Record<string, unknown>[] = [];
      for (const item of items) {
        const id = (item['_id'] as Types.ObjectId | undefined) ?? new Types.ObjectId();
        const now = new Date();
        const full: Record<string, unknown> = {
          createdAt: now,
          updatedAt: now,
          version: 1,
          ...defaults,
          ...item,
          _id: id,
        };
        store.set(id.toString(), full);
        created.push({ ...full });
      }
      return Array.isArray(doc) ? created : created[0];
    },
    find(filter: Record<string, unknown>) {
      return makeChain(async (state) => {
        let items = Array.from(store.values())
          .filter((d) => matchesFilter(d, filter))
          .map((d) => applyProjection(d, state.projection));
        if (state.skip !== undefined) items = items.slice(state.skip);
        if (state.limit !== undefined) items = items.slice(0, state.limit);
        return items;
      });
    },
    findOne(filter: Record<string, unknown>) {
      return makeChain(async (state) => {
        const found = Array.from(store.values()).find((d) => matchesFilter(d, filter));
        return found ? applyProjection(found, state.projection) : null;
      });
    },
    findById(id: string) {
      return makeChain(async (state) => {
        const found = store.get(id);
        return found ? applyProjection(found, state.projection) : null;
      });
    },
    countDocuments(filter: Record<string, unknown>) {
      return makeChain(
        async () => Array.from(store.values()).filter((d) => matchesFilter(d, filter)).length,
      );
    },
    updateOne(filter: Record<string, unknown>, update: Record<string, unknown>) {
      return makeChain(async () => {
        for (const doc of store.values()) {
          if (matchesFilter(doc, filter)) {
            applyUpdate(doc, update);
            return { matchedCount: 1, modifiedCount: 1 };
          }
        }
        return { matchedCount: 0, modifiedCount: 0 };
      });
    },
    updateMany(filter: Record<string, unknown>, update: Record<string, unknown>) {
      return makeChain(async () => {
        let count = 0;
        for (const doc of store.values()) {
          if (matchesFilter(doc, filter)) {
            applyUpdate(doc, update);
            count += 1;
          }
        }
        return { matchedCount: count, modifiedCount: count };
      });
    },
    findOneAndUpdate(
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options?: { upsert?: boolean },
    ) {
      return makeChain(async (state) => {
        const existing = Array.from(store.values()).find((d) => matchesFilter(d, filter));
        if (existing) {
          applyUpdate(existing, update);
          return applyProjection(existing, state.projection);
        }
        if (options?.upsert === true) {
          const id = new Types.ObjectId();
          const now = new Date();
          const created: Record<string, unknown> = {
            _id: id,
            createdAt: now,
            updatedAt: now,
            ...(update['$setOnInsert'] as Record<string, unknown> | undefined),
          };
          applyUpdate(created, update);
          store.set(id.toString(), created);
          return applyProjection(created, state.projection);
        }
        return null;
      });
    },
  };
}

function makeTestEnv(): EnvConfig {
  return parseEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_test',
    REDIS_QUEUE_URL: 'redis://localhost:6379/0',
    REDIS_SECURITY_URL: 'redis://localhost:6379/1',
    CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    TRUST_PROXY: 'false',
    REQUEST_BODY_LIMIT: '1mb',
    LOG_LEVEL: 'debug',
    AUTH_PEPPER_CURRENT_VERSION: '1',
    AUTH_PEPPER_V1: PEPPER_V1,
    JWT_ALGORITHM: 'RS256',
    JWT_ACTIVE_KID: 'challenger-kid-1',
    JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'challenger-kid-1': rsaKeys.publicKey }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    SESSION_ABSOLUTE_TTL: '8h',
    SESSION_INACTIVITY_TIMEOUT_MINUTES: '30',
    COOKIE_SECURE: 'true',
  });
}

async function createChallengerAppHarness() {
  const env = makeTestEnv();
  const { logger } = createCapturingLogger();
  const redis = new MockSecurityRedis();

  const DIST_1 = new Types.ObjectId('659000000000000000000101');
  const DIST_2 = new Types.ObjectId('659000000000000000000102');
  const SOC_1 = new Types.ObjectId('659000000000000000000201');
  const PACS_1 = new Types.ObjectId('659000000000000000000301');

  const PermissionModel = createInMemoryModel('Permission');
  const RoleModel = createInMemoryModel('Role');
  const DepartmentModel = createInMemoryModel('Department');
  const UserModel = createInMemoryModel('User');
  const SessionModel = createInMemoryModel('Session', {
    revokedAt: null,
    revokedReason: null,
    replacedBySessionId: null,
  });
  const PasswordResetTokenModel = createInMemoryModel('PasswordResetToken');

  const auditControl = { throwOnAppend: false };
  const auditDocs: Record<string, unknown>[] = [];
  const AuthAuditEventModel = {
    async create(doc: Record<string, unknown> | Record<string, unknown>[]) {
      if (auditControl.throwOnAppend) {
        throw new Error('Simulated audit append failure');
      }
      const items = Array.isArray(doc) ? doc : [doc];
      const saved: Record<string, unknown>[] = [];
      for (const item of items) {
        const entry = { _id: new Types.ObjectId(), ...item };
        auditDocs.push(entry);
        saved.push(entry);
      }
      return Array.isArray(doc) ? saved : saved[0];
    },
    find() {
      return {
        sort() {
          return this;
        },
        limit() {
          return this;
        },
        async exec() {
          return auditDocs;
        },
      };
    },
  };

  const settingsStore = new Map<string, Record<string, unknown>>();
  const conn = {
    readyState: 1,
    model: vi.fn((name: string) => (conn.models as Record<string, unknown>)[name]),
    models: {
      Permission: PermissionModel,
      Role: RoleModel,
      Department: DepartmentModel,
      User: UserModel,
      Session: SessionModel,
      PasswordResetToken: PasswordResetTokenModel,
      AuthAuditEvent: AuthAuditEventModel,
    },
    db: {
      collection(name: string) {
        if (name === 'system_settings') {
          return {
            async findOne(filter: { key: string }) {
              return settingsStore.get(filter.key) ?? null;
            },
            async findOneAndUpdate(
              filter: { key: string },
              update: {
                $setOnInsert?: Record<string, unknown>;
                $inc?: { value?: number };
                $set?: Record<string, unknown>;
              },
              options?: { upsert?: boolean },
            ) {
              const existing = settingsStore.get(filter.key);
              if (existing !== undefined) {
                if (update.$inc?.value !== undefined) {
                  existing['value'] = Number(existing['value'] ?? 1) + update.$inc.value;
                }
                if (update.$set !== undefined) {
                  Object.assign(existing, update.$set);
                }
                return existing;
              }
              if (options?.upsert === true) {
                const inserted = { ...(update.$setOnInsert ?? {}) };
                settingsStore.set(filter.key, inserted);
                return inserted;
              }
              return null;
            },
          };
        }
        return { findOne: async () => null };
      },
    },
  } as unknown as Connection;

  await seedRbacMetadata(conn);

  const getRoleId = (roleCode: OfficialRole) => {
    for (const r of RoleModel.store.values()) {
      if (r['code'] === roleCode) {
        return r['_id'] as Types.ObjectId;
      }
    }
    throw new Error(`Missing seeded role ${roleCode}`);
  };

  async function seedUser(opts: {
    loginId: string;
    roleCode: OfficialRole;
    scope: Partial<UserScope>;
    allowPermissions?: string[];
    denyPermissions?: string[];
  }) {
    const id = new Types.ObjectId();
    const roleId = getRoleId(opts.roleCode);
    await UserModel.create({
      _id: id,
      loginId: opts.loginId,
      fullName: `Challenger ${opts.loginId}`,
      email: `${opts.loginId}@pacs.example.org`,
      passwordHash: prehashedPassword,
      pepperVersion: 1,
      passwordHistory: [],
      passwordChangedAt: null,
      mustChangePassword: false,
      tokenVersion: 1,
      roleId,
      roleCode: opts.roleCode,
      allowPermissions: opts.allowPermissions ?? [],
      denyPermissions: opts.denyPermissions ?? [],
      scope: {
        type: opts.scope.type ?? 'PACS',
        districtId: opts.scope.districtId ? new Types.ObjectId(opts.scope.districtId) : null,
        societyId: opts.scope.societyId ? new Types.ObjectId(opts.scope.societyId) : null,
        pacsId: opts.scope.pacsId ? new Types.ObjectId(opts.scope.pacsId) : null,
        departmentId: opts.scope.departmentId ? new Types.ObjectId(opts.scope.departmentId) : null,
        districtIds: (opts.scope.districtIds ?? []).map((x) => new Types.ObjectId(x)),
        societyIds: (opts.scope.societyIds ?? []).map((x) => new Types.ObjectId(x)),
        pacsIds: (opts.scope.pacsIds ?? []).map((x) => new Types.ObjectId(x)),
        assignedCourseIds: (opts.scope.assignedCourseIds ?? []).map((x) => new Types.ObjectId(x)),
      },
      status: 'ACTIVE',
      failedLoginAttempts: 0,
      lockUntil: null,
      lastLoginAt: null,
      isDeleted: false,
      version: 1,
    });
    return id.toString();
  }

  const getDb = () => conn as unknown as DatabaseConnectionLike;
  const authModule = createAuthModule({
    env,
    logger,
    getDatabaseConnection: getDb,
    getRedisSecurityClient: () => redis,
  });
  const rbacModule = createRbacModule({
    env,
    logger,
    getDatabaseConnection: getDb,
    getRedisSecurityClient: () => redis,
    authenticate: authModule.authenticate,
    sessionRepository: authModule.sessionRepository,
    authAuditRepository: authModule.authAuditRepository,
  });

  const app = createApp({
    env,
    logger,
    getDatabaseHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getRedisSecurityHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getDatabaseConnection: getDb,
    getRedisSecurityClient: () => redis,
    authModule,
    rbacModule,
  });

  async function loginAs(loginId: string): Promise<string> {
    const csrfRes = await request(app).get('/api/v1/auth/csrf').expect(200);
    const csrfToken = csrfRes.body.data.csrfToken as string;
    const found = await UserModel.findOne({ loginId: loginId.trim().toLowerCase() }).exec();
    const roleCode = found?.roleCode ?? 'CENTRAL_ADMIN';
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [`csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId, password: TEST_PASS, roleCode })
      .expect(200);
    return loginRes.body.data.accessToken as string;
  }

  return {
    app,
    env,
    conn,
    redis,
    RoleModel,
    UserModel,
    settingsStore,
    auditDocs,
    auditControl,
    rbacModule,
    DIST_1,
    DIST_2,
    SOC_1,
    PACS_1,
    getRoleId,
    seedUser,
    loginAs,
  };
}

function makePrincipal(overrides: Partial<AuthenticatedPrincipal> = {}): AuthenticatedPrincipal {
  return {
    userId: new Types.ObjectId('65a000000000000000000001').toString(),
    loginId: 'challenger.principal',
    fullName: 'Challenger Principal',
    roleId: new Types.ObjectId('65a000000000000000000011').toString(),
    roleCode: 'DISTRICT_USER',
    allowPermissions: [],
    denyPermissions: [],
    scope: {
      type: 'DISTRICT',
      districtId: new Types.ObjectId('65a000000000000000000101').toString(),
      societyId: null,
      pacsId: null,
      departmentId: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    status: 'ACTIVE',
    tokenVersion: 1,
    sessionId: new Types.ObjectId('65a000000000000000000021').toString(),
    jti: 'challenger-jti-1',
    mustChangePassword: false,
    ...overrides,
  };
}

function makeResolvedScope(overrides: Partial<ResolvedUserScope> = {}): ResolvedUserScope {
  return {
    type: 'DISTRICT',
    userId: new Types.ObjectId('65a000000000000000000001').toString(),
    roleCode: 'DISTRICT_USER',
    districtId: new Types.ObjectId('65a000000000000000000101').toString(),
    societyId: null,
    pacsId: null,
    departmentId: null,
    departmentLevel: null,
    districtIds: [],
    societyIds: [],
    pacsIds: [],
    assignedCourseIds: [],
    ...overrides,
  };
}

function createProbeModel(): ScopedModelLike<Record<string, unknown>> {
  const makeChain = <T>(val: T): ScopedQueryChain<T> => ({
    select() {
      return this;
    },
    sort() {
      return this;
    },
    skip() {
      return this;
    },
    limit() {
      return this;
    },
    session() {
      return this;
    },
    lean() {
      return this;
    },
    async exec() {
      return val;
    },
  });

  return {
    modelName: 'ProbeRecord',
    find: () => makeChain([]),
    findOne: () => makeChain(null),
    countDocuments: () => makeChain(0),
    updateOne: () => makeChain({ matchedCount: 0, modifiedCount: 0 }),
    updateMany: () => makeChain({ matchedCount: 0, modifiedCount: 0 }),
    findOneAndUpdate: () => makeChain(null),
    deleteOne: () => makeChain({ deletedCount: 0 }),
    deleteMany: () => makeChain({ deletedCount: 0 }),
    bulkWrite: vi.fn(async () => ({ ok: 1 })),
    aggregate: () => ({
      session() {
        return this;
      },
      async exec() {
        return [];
      },
    }),
  };
}

describe('Challenger Probe 1: Privilege Escalation & Role/Scope Spoofing', () => {
  it('completely ignores client-supplied x-role, x-district-id, roleCode, and scope overrides across routes', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'pacs.spoof',
      roleCode: 'PACS_USER',
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
      },
    });
    const dist1UserId = await h.seedUser({
      loginId: 'dist1.target',
      roleCode: 'DISTRICT_USER',
      scope: { type: 'DISTRICT', districtId: h.DIST_1.toString() },
    });
    const dist2UserId = await h.seedUser({
      loginId: 'dist2.target',
      roleCode: 'DISTRICT_USER',
      scope: { type: 'DISTRICT', districtId: h.DIST_2.toString() },
    });
    await h.seedUser({
      loginId: 'dist1.viewer',
      roleCode: 'DISTRICT_USER',
      allowPermissions: ['users:view'],
      scope: { type: 'DISTRICT', districtId: h.DIST_1.toString() },
    });

    const pacsToken = await h.loginAs('pacs.spoof');
    const dist1ViewerToken = await h.loginAs('dist1.viewer');

    // Spoofing x-role: CENTRAL_ADMIN and x-district-id on /permissions and /roles is completely ignored -> 403
    const permSpoofRes = await request(h.app)
      .get('/api/v1/permissions')
      .set('Authorization', `Bearer ${pacsToken}`)
      .set('x-role', 'CENTRAL_ADMIN')
      .set('x-district-id', h.DIST_2.toString());
    expect(permSpoofRes.status).toBe(403);
    expect(permSpoofRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

    const roleSpoofRes = await request(h.app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${pacsToken}`)
      .set('x-role', 'CENTRAL_ADMIN')
      .send({
        code: 'PACS_USER',
        name: 'Spoofed Role',
        permissionCodes: ['roles:configure'],
        defaultScopeType: 'ALL',
      });
    expect(roleSpoofRes.status).toBe(403);

    // Spoofing x-district-id / districtId query / x-role on /users cannot cross district boundary
    const listSpoofRes = await request(h.app)
      .get(`/api/v1/users?districtId=${h.DIST_2.toString()}&roleCode=CENTRAL_ADMIN`)
      .set('Authorization', `Bearer ${dist1ViewerToken}`)
      .set('x-role', 'CENTRAL_ADMIN')
      .set('x-district-id', h.DIST_2.toString())
      .expect(200);
    expect(listSpoofRes.body.data.users).toHaveLength(0);

    // Direct IDOR with spoofed x-district-id / x-role -> 403 FORBIDDEN
    const idorRes = await request(h.app)
      .get(`/api/v1/users/${dist2UserId}`)
      .set('Authorization', `Bearer ${dist1ViewerToken}`)
      .set('x-role', 'CENTRAL_ADMIN')
      .set('x-district-id', h.DIST_2.toString());
    expect(idorRes.status).toBe(403);
    expect(idorRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // Unknown query parameter ?scope=... is rejected by strict query validation
    const badQueryRes = await request(h.app)
      .get('/api/v1/users?scope=ALL')
      .set('Authorization', `Bearer ${dist1ViewerToken}`);
    expect(badQueryRes.status).toBe(400);

    // Valid in-scope read still works
    const inScopeRes = await request(h.app)
      .get(`/api/v1/users/${dist1UserId}`)
      .set('Authorization', `Bearer ${dist1ViewerToken}`)
      .expect(200);
    expect(inScopeRes.body.data.user.id).toBe(dist1UserId);
  });

  it('denies non-CENTRAL_ADMIN actor with users:update from removing denyPermissions to gain an unheld permission (even without changing roleCode)', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'dist.delegated.admin',
      roleCode: 'DISTRICT_USER',
      allowPermissions: ['users:view', 'users:update'],
      scope: { type: 'DISTRICT', districtId: h.DIST_1.toString() },
    });
    const targetId = await h.seedUser({
      loginId: 'dist.denied.target',
      roleCode: 'DISTRICT_USER',
      // Target was explicitly given audit:view in allowPermissions, suppressed by denyPermissions
      allowPermissions: ['audit:view'],
      denyPermissions: ['audit:view'],
      scope: { type: 'DISTRICT', districtId: h.DIST_1.toString() },
    });

    const actorToken = await h.loginAs('dist.delegated.admin');
    const beforeAuditCount = h.auditDocs.length;

    // Actor keeps roleCode unchanged and removes 'audit:view' from denyPermissions
    const res = await request(h.app)
      .patch(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${actorToken}`)
      .send({
        denyPermissions: [],
        expectedVersion: 1,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // Verify ACCESS_DENIED audit event recorded and target user remained untouched
    const newAudits = h.auditDocs.slice(beforeAuditCount);
    expect(
      newAudits.some(
        (a) =>
          a['action'] === RBAC_AUDIT_ACTIONS.ACCESS_DENIED &&
          a['outcome'] === 'DENIED' &&
          String(a['reason']).includes(
            'cross_privilege_escalation_effective_permission:audit:view',
          ),
      ),
    ).toBe(true);

    const targetAfter = h.UserModel.store.get(targetId);
    expect(targetAfter?.['denyPermissions']).toEqual(['audit:view']);
    expect(targetAfter?.['version']).toBe(1);
  });

  it('blocks non-CENTRAL_ADMIN from assigning CENTRAL_ADMIN, ALL scope, out-of-scope CUSTOM allowlists, or unheld allowPermissions', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'dist1.manager',
      roleCode: 'DISTRICT_USER',
      allowPermissions: ['users:view', 'users:update'],
      scope: { type: 'DISTRICT', districtId: h.DIST_1.toString() },
    });
    const pacsTargetId = await h.seedUser({
      loginId: 'dist1.pacs.target',
      roleCode: 'PACS_USER',
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
      },
    });

    const token = await h.loginAs('dist1.manager');

    // 1. Assign CENTRAL_ADMIN -> 403
    const assignCentral = await request(h.app)
      .patch(`/api/v1/users/${pacsTargetId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ roleCode: 'CENTRAL_ADMIN', expectedVersion: 1 });
    expect(assignCentral.status).toBe(403);
    expect(assignCentral.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // 2. Assign scope.type: 'ALL' -> 403
    const assignAllScope = await request(h.app)
      .patch(`/api/v1/users/${pacsTargetId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        scope: { type: 'ALL' },
        expectedVersion: 1,
      });
    expect(assignAllScope.status).toBe(403);
    expect(assignAllScope.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // 3. Assign out-of-scope CUSTOM allowlist (includes DIST_2) -> 403
    const assignOutOfScopeCustom = await request(h.app)
      .patch(`/api/v1/users/${pacsTargetId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        roleCode: 'DISTRICT_USER',
        scope: {
          type: 'CUSTOM',
          districtIds: [h.DIST_1.toString(), h.DIST_2.toString()],
        },
        expectedVersion: 1,
      });
    expect(assignOutOfScopeCustom.status).toBe(403);
    expect(assignOutOfScopeCustom.body.error.code).toBe(ErrorCode.FORBIDDEN);

    // 4. Grant allowPermissions outside actor's effective permissions -> 403
    const assignUnheldPerm = await request(h.app)
      .patch(`/api/v1/users/${pacsTargetId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        allowPermissions: ['roles:configure'],
        expectedVersion: 1,
      });
    expect(assignUnheldPerm.status).toBe(403);
    expect(assignUnheldPerm.body.error.code).toBe(ErrorCode.FORBIDDEN);
  });

  it('rejects OPERATOR_PREVIEW and any 8th role across RoleSchema, POST /roles, PATCH /users/:id, and runtime requirePermission', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'central.admin.roles',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    const pacsTargetId = await h.seedUser({
      loginId: 'pacs.for.role.check',
      roleCode: 'PACS_USER',
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
      },
    });
    const centralToken = await h.loginAs('central.admin.roles');

    // 1. RoleSchema validation rejects OPERATOR_PREVIEW and 8th role
    const conn = mongoose.createConnection();
    const { Role } = getRbacModels(conn as unknown as Connection);
    for (const badRole of ['OPERATOR_PREVIEW', 'EIGHTH_ROLE']) {
      const doc = new Role({
        code: badRole,
        name: 'Invalid Role',
        permissionCodes: ['dashboard:view'],
        defaultScopeType: 'SELF',
      });
      await expect(doc.validate()).rejects.toMatchObject({ errors: { code: expect.anything() } });
    }
    expect(RoleSchema.path('code').options.enum).toHaveLength(7);

    // 2. POST /api/v1/roles rejects OPERATOR_PREVIEW and 8th role -> 400
    for (const badRole of ['OPERATOR_PREVIEW', 'EIGHTH_ROLE']) {
      const res = await request(h.app)
        .post('/api/v1/roles')
        .set('Authorization', `Bearer ${centralToken}`)
        .send({
          code: badRole,
          name: 'Blocked Role',
          permissionCodes: ['dashboard:view'],
          defaultScopeType: 'SELF',
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    }

    // 3. PATCH /api/v1/users/:id rejects OPERATOR_PREVIEW and 8th role -> 400
    for (const badRole of ['OPERATOR_PREVIEW', 'EIGHTH_ROLE']) {
      const res = await request(h.app)
        .patch(`/api/v1/users/${pacsTargetId}`)
        .set('Authorization', `Bearer ${centralToken}`)
        .send({
          roleCode: badRole,
          expectedVersion: 1,
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    }

    // 4. Runtime requirePermission denies OPERATOR_PREVIEW and 8th role -> 403
    const { logger } = createCapturingLogger();
    const rbacService = createRbacService({
      rbacUserRepository: { findActiveById: vi.fn(async () => null) },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => null),
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: { getPolicyVersion: vi.fn(async () => 1) },
      logger,
    });
    const { requirePermission } = createRequirePermissionMiddleware({ rbacService, logger });
    const miniApp = express();
    for (const badRole of ['OPERATOR_PREVIEW', 'EIGHTH_ROLE']) {
      miniApp.get(
        `/probe/${badRole}`,
        (req, _res, next) => {
          req.auth = makePrincipal({ roleCode: badRole as unknown as OfficialRole });
          next();
        },
        requirePermission('dashboard:view'),
        (_req, res) => res.json({ ok: true }),
      );
    }
    miniApp.use(createErrorHandler(logger));

    for (const badRole of ['OPERATOR_PREVIEW', 'EIGHTH_ROLE']) {
      const res = await request(miniApp).get(`/probe/${badRole}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(ErrorCode.FORBIDDEN);
    }
  });

  it('rejects wildcard permissions (*, users:*, files:*) in requirePermission, POST /roles, PATCH /roles/:id, and PATCH /users/:id', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'central.admin.wildcards',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    const pacsTargetId = await h.seedUser({
      loginId: 'pacs.wildcard.target',
      roleCode: 'PACS_USER',
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
      },
    });
    const pacsRoleId = h.getRoleId('PACS_USER').toString();
    const centralToken = await h.loginAs('central.admin.wildcards');

    const wildcards = ['*', 'users:*', 'files:*'];

    // 1. Admin HTTP endpoints reject wildcards with 400 VALIDATION_ERROR
    for (const wc of wildcards) {
      const createRes = await request(h.app)
        .post('/api/v1/roles')
        .set('Authorization', `Bearer ${centralToken}`)
        .send({
          code: 'OTHER_USER',
          name: 'Wildcard Attempt',
          permissionCodes: [wc],
          defaultScopeType: 'CUSTOM',
        });
      expect(createRes.status).toBe(400);
      expect(createRes.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);

      const updateRoleRes = await request(h.app)
        .patch(`/api/v1/roles/${pacsRoleId}`)
        .set('Authorization', `Bearer ${centralToken}`)
        .send({
          permissionCodes: [wc],
          expectedVersion: 1,
        });
      expect(updateRoleRes.status).toBe(400);
      expect(updateRoleRes.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);

      const updateUserRes = await request(h.app)
        .patch(`/api/v1/users/${pacsTargetId}`)
        .set('Authorization', `Bearer ${centralToken}`)
        .send({
          allowPermissions: [wc],
          expectedVersion: 1,
        });
      expect(updateUserRes.status).toBe(400);
      expect(updateUserRes.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    }

    // 2. Runtime requirePermission & requireAnyPermission reject wildcards with 403 FORBIDDEN even for CENTRAL_ADMIN
    const { logger } = createCapturingLogger();
    const authorizeSpy = vi.fn();
    const { requirePermission, requireAnyPermission } = createRequirePermissionMiddleware({
      rbacService: { authorize: authorizeSpy },
      logger,
    });
    const miniApp = express();
    for (const [idx, wc] of wildcards.entries()) {
      miniApp.get(
        `/wc-all/${idx}`,
        (req, _res, next) => {
          req.auth = makePrincipal({
            roleCode: 'CENTRAL_ADMIN',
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
          });
          next();
        },
        requirePermission(wc as unknown as PermissionCode),
        (_req, res) => res.json({ ok: true }),
      );
      miniApp.get(
        `/wc-any/${idx}`,
        (req, _res, next) => {
          req.auth = makePrincipal({
            roleCode: 'CENTRAL_ADMIN',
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
          });
          next();
        },
        requireAnyPermission([wc as unknown as PermissionCode]),
        (_req, res) => res.json({ ok: true }),
      );
    }
    miniApp.use(createErrorHandler(logger));

    for (let idx = 0; idx < wildcards.length; idx += 1) {
      const r1 = await request(miniApp).get(`/wc-all/${idx}`);
      expect(r1.status).toBe(403);
      expect(r1.body.error.code).toBe(ErrorCode.FORBIDDEN);

      const r2 = await request(miniApp).get(`/wc-any/${idx}`);
      expect(r2.status).toBe(403);
      expect(r2.body.error.code).toBe(ErrorCode.FORBIDDEN);
    }
    expect(authorizeSpy).not.toHaveBeenCalled();
  });
});

describe('Challenger Probe 2: Fail-Closed Audit & Post-Commit Cache Safety', () => {
  it('aborts active transaction, returns 500, and does NOT invoke rbacCache.bumpPolicyVersion / invalidateUser when authAuditRepository.append throws', async () => {
    const { logger } = createCapturingLogger();
    const roleId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const actorId = new Types.ObjectId();

    const makeActorCtx = () => ({
      actor: makePrincipal({
        userId: actorId.toString(),
        roleCode: 'CENTRAL_ADMIN',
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
      }),
      actorRbac: {
        roleCode: 'CENTRAL_ADMIN' as const,
        roleId: roleId.toString(),
        effectivePermissions: ['roles:configure', 'users:update'] as PermissionCode[],
        policyVersion: 1,
        source: 'db' as const,
      },
      actorScope: makeResolvedScope({
        type: 'ALL',
        userId: actorId.toString(),
        roleCode: 'CENTRAL_ADMIN',
        districtId: null,
      }),
      scopeFilter: {},
      requestContext: {
        requestId: 'req-audit-fail-1',
        ipAddress: '127.0.0.1',
        userAgent: 'vitest',
      },
    });

    function createMockSessionConnection() {
      const session = {
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(async () => undefined),
        abortTransaction: vi.fn(async () => undefined),
        endSession: vi.fn(async () => undefined),
      };
      const conn = {
        readyState: 1,
        startSession: vi.fn(async () => session),
      } as unknown as Connection;
      return { conn, session };
    }

    const baseRoleDoc = {
      _id: roleId,
      code: 'PACS_USER' as const,
      name: 'PACS User',
      description: '',
      permissionCodes: ['dashboard:view'],
      defaultScopeType: 'PACS' as const,
      isSystemRole: true,
      isActive: true,
      isDeleted: false,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const baseUserDoc = {
      _id: userId,
      loginId: 'target.audit.fail',
      fullName: 'Target Audit Fail',
      roleId,
      roleCode: 'PACS_USER' as const,
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: 'PACS' as const,
        districtId: new Types.ObjectId(),
        societyId: new Types.ObjectId(),
        pacsId: new Types.ObjectId(),
        departmentId: null,
        districtIds: [],
        societyIds: [],
        pacsIds: [],
        assignedCourseIds: [],
      },
      status: 'ACTIVE' as const,
      tokenVersion: 1,
      mustChangePassword: false,
      lastLoginAt: null,
      version: 1,
      isDeleted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const failingAuditRepo = {
      append: vi.fn(async () => {
        throw new Error('Immutable audit log write failed');
      }),
    };

    // 1. createRole fails closed and aborts transaction
    {
      const { conn, session } = createMockSessionConnection();
      const rbacCache = {
        bumpPolicyVersion: vi.fn(async () => undefined),
        invalidateUser: vi.fn(async () => undefined),
      };
      const adminSvc = createRbacAdminService({
        permissionRepository: {
          findAll: vi.fn(async () => []),
          findByCodes: vi.fn(async () => []),
        },
        roleRepository: {
          findAll: vi.fn(async () => []),
          findById: vi.fn(async () => null),
          findByCode: vi.fn(async () => null),
          findActiveByCode: vi.fn(async () => baseRoleDoc as never),
          createRole: vi.fn(async () => baseRoleDoc as never),
          updateRoleWithVersion: vi.fn(async () => baseRoleDoc as never),
        },
        departmentRepository: { findActiveById: vi.fn(async () => null) },
        rbacUserRepository: {
          getUserModel: vi.fn(() => ({ modelName: 'User', findOne: vi.fn() }) as never),
          findActiveById: vi.fn(async () => null),
          updateRoleAndScopeWithVersion: vi.fn(async () => null),
        },
        policyVersionRepository: { bumpPolicyVersion: vi.fn(async () => 2) },
        sessionRepository: { revokeAllByUserId: vi.fn(async () => 0) },
        authAuditRepository: failingAuditRepo,
        scopeService: {
          scopedFind: vi.fn(async () => []),
          scopedCount: vi.fn(async () => 0),
          scopedFindByIdOrForbid: vi.fn(async () => baseUserDoc as never),
        },
        rbacCache,
        getDatabaseConnection: () => conn as unknown as DatabaseConnectionLike,
        logger,
      });

      await expect(
        adminSvc.createRole({
          ...makeActorCtx(),
          body: {
            code: 'PACS_USER',
            name: 'PACS User',
            description: '',
            permissionCodes: ['dashboard:view'],
            defaultScopeType: 'PACS',
            isActive: true,
          },
        }),
      ).rejects.toThrow('Immutable audit log write failed');

      expect(session.startTransaction).toHaveBeenCalledTimes(1);
      expect(session.abortTransaction).toHaveBeenCalledTimes(1);
      expect(session.commitTransaction).not.toHaveBeenCalled();
      expect(session.endSession).toHaveBeenCalledTimes(1);
      expect(rbacCache.bumpPolicyVersion).not.toHaveBeenCalled();
      expect(rbacCache.invalidateUser).not.toHaveBeenCalled();
    }

    // 2. updateRole fails closed, aborts transaction, and NEVER calls rbacCache.bumpPolicyVersion
    {
      const { conn, session } = createMockSessionConnection();
      const rbacCache = {
        bumpPolicyVersion: vi.fn(async () => undefined),
        invalidateUser: vi.fn(async () => undefined),
      };
      const adminSvc = createRbacAdminService({
        permissionRepository: {
          findAll: vi.fn(async () => []),
          findByCodes: vi.fn(async () => []),
        },
        roleRepository: {
          findAll: vi.fn(async () => [baseRoleDoc as never]),
          findById: vi.fn(async () => baseRoleDoc as never),
          findByCode: vi.fn(async () => baseRoleDoc as never),
          findActiveByCode: vi.fn(async () => baseRoleDoc as never),
          createRole: vi.fn(async () => baseRoleDoc as never),
          updateRoleWithVersion: vi.fn(async () => ({ ...baseRoleDoc, version: 2 }) as never),
        },
        departmentRepository: { findActiveById: vi.fn(async () => null) },
        rbacUserRepository: {
          getUserModel: vi.fn(() => ({ modelName: 'User', findOne: vi.fn() }) as never),
          findActiveById: vi.fn(async () => null),
          updateRoleAndScopeWithVersion: vi.fn(async () => null),
        },
        policyVersionRepository: { bumpPolicyVersion: vi.fn(async () => 2) },
        sessionRepository: { revokeAllByUserId: vi.fn(async () => 0) },
        authAuditRepository: failingAuditRepo,
        scopeService: {
          scopedFind: vi.fn(async () => []),
          scopedCount: vi.fn(async () => 0),
          scopedFindByIdOrForbid: vi.fn(async () => baseUserDoc as never),
        },
        rbacCache,
        getDatabaseConnection: () => conn as unknown as DatabaseConnectionLike,
        logger,
      });

      await expect(
        adminSvc.updateRole({
          ...makeActorCtx(),
          roleId: roleId.toString(),
          body: { permissionCodes: ['dashboard:view', 'reports:view'], expectedVersion: 1 },
        }),
      ).rejects.toThrow('Immutable audit log write failed');

      expect(session.startTransaction).toHaveBeenCalledTimes(1);
      expect(session.abortTransaction).toHaveBeenCalledTimes(1);
      expect(session.commitTransaction).not.toHaveBeenCalled();
      expect(rbacCache.bumpPolicyVersion).not.toHaveBeenCalled();
    }

    // 3. updateUserRoleAndScope fails closed, aborts transaction, and NEVER calls rbacCache.invalidateUser
    {
      const { conn, session } = createMockSessionConnection();
      const rbacCache = {
        bumpPolicyVersion: vi.fn(async () => undefined),
        invalidateUser: vi.fn(async () => undefined),
      };
      const adminSvc = createRbacAdminService({
        permissionRepository: {
          findAll: vi.fn(async () => []),
          findByCodes: vi.fn(async () => []),
        },
        roleRepository: {
          findAll: vi.fn(async () => [baseRoleDoc as never]),
          findById: vi.fn(async () => baseRoleDoc as never),
          findByCode: vi.fn(async () => baseRoleDoc as never),
          findActiveByCode: vi.fn(async () => baseRoleDoc as never),
          createRole: vi.fn(async () => baseRoleDoc as never),
          updateRoleWithVersion: vi.fn(async () => baseRoleDoc as never),
        },
        departmentRepository: { findActiveById: vi.fn(async () => null) },
        rbacUserRepository: {
          getUserModel: vi.fn(() => ({ modelName: 'User', findOne: vi.fn() }) as never),
          findActiveById: vi.fn(async () => baseUserDoc as never),
          updateRoleAndScopeWithVersion: vi.fn(
            async () => ({ ...baseUserDoc, version: 2, tokenVersion: 2 }) as never,
          ),
        },
        policyVersionRepository: { bumpPolicyVersion: vi.fn(async () => 2) },
        sessionRepository: { revokeAllByUserId: vi.fn(async () => 1) },
        authAuditRepository: failingAuditRepo,
        scopeService: {
          scopedFind: vi.fn(async () => []),
          scopedCount: vi.fn(async () => 0),
          scopedFindByIdOrForbid: vi.fn(async () => baseUserDoc as never),
        },
        rbacCache,
        getDatabaseConnection: () => conn as unknown as DatabaseConnectionLike,
        logger,
      });

      await expect(
        adminSvc.updateUserRoleAndScope({
          ...makeActorCtx(),
          targetUserId: userId.toString(),
          body: { allowPermissions: ['reports:view'], expectedVersion: 1 },
        }),
      ).rejects.toThrow('Immutable audit log write failed');

      expect(session.startTransaction).toHaveBeenCalledTimes(1);
      expect(session.abortTransaction).toHaveBeenCalledTimes(1);
      expect(session.commitTransaction).not.toHaveBeenCalled();
      expect(rbacCache.invalidateUser).not.toHaveBeenCalled();
    }
  });

  it('returns HTTP 500 and leaves Redis policy_version and authz keys untouched when audit append throws on PATCH /roles/:id and PATCH /users/:id', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'central.audit.http',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    const targetId = await h.seedUser({
      loginId: 'pacs.audit.http',
      roleCode: 'PACS_USER',
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
      },
    });
    const pacsRoleId = h.getRoleId('PACS_USER').toString();
    const centralToken = await h.loginAs('central.audit.http');

    // Warm policy_version and target user authz cache in Redis
    await h.rbacModule.rbacCache.setPolicyVersion(1);
    const pvKey = `${h.env.REDIS_KEY_PREFIX}:rbac:policy_version`;
    const targetAuthzKey = `${h.env.REDIS_KEY_PREFIX}:rbac:authz:pv1:tv1:${targetId}`;
    await h.rbacModule.rbacCache.setUserAuthz(1, 1, targetId, {
      roleCode: 'PACS_USER',
      roleActive: true,
      effectivePermissions: ['dashboard:view'],
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
        departmentId: null,
        districtIds: [],
        societyIds: [],
        pacsIds: [],
        assignedCourseIds: [],
      },
      cachedAt: new Date().toISOString(),
    });

    h.auditControl.throwOnAppend = true;

    const patchRoleRes = await request(h.app)
      .patch(`/api/v1/roles/${pacsRoleId}`)
      .set('Authorization', `Bearer ${centralToken}`)
      .send({ name: 'Should Fail Closed', expectedVersion: 1 });
    expect(patchRoleRes.status).toBe(500);
    expect(patchRoleRes.body.error.code).toBe(ErrorCode.INTERNAL_SERVER_ERROR);
    expect(await h.redis.get(pvKey)).toBe('1');

    const patchUserRes = await request(h.app)
      .patch(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${centralToken}`)
      .send({ allowPermissions: ['reports:view'], expectedVersion: 1 });
    expect(patchUserRes.status).toBe(500);
    expect(patchUserRes.body.error.code).toBe(ErrorCode.INTERNAL_SERVER_ERROR);
    expect(await h.redis.get(targetAuthzKey)).not.toBeNull();
  });
});

describe('Challenger Probe 3: Database Query / Aggregation / Bulk / Export Bypass Probes', () => {
  const { logger } = createCapturingLogger();
  const scopeService = createScopeService({
    departmentLookup: { findActiveById: async () => null },
    logger,
  });
  const distScope = makeResolvedScope();
  const distFilter = { districtId: new Types.ObjectId(distScope.districtId!) };

  it('rejects nested $or / $and / $nor containing $where, $function, $accumulator, __proto__, or constructor with 400', async () => {
    const model = createProbeModel();

    const makeProtoPayload = () =>
      JSON.parse('{"$or":[{"$and":[{"__proto__":{"isAdmin":true}}]}]}') as Record<string, unknown>;

    const maliciousFilters: Record<string, unknown>[] = [
      { $or: [{ status: 'OPEN' }, { $and: [{ $where: 'this.a == 1' }] }] },
      {
        $and: [
          { $nor: [{ $function: { body: 'function(){return true}', args: [], lang: 'js' } }] },
        ],
      },
      { $nor: [{ $or: [{ $accumulator: { init: 'function(){}', accumulate: 'function(){}' } }] }] },
      makeProtoPayload(),
      { $and: [{ $or: [{ constructor: { prototype: { polluted: true } } }] }] },
    ];

    for (const badFilter of maliciousFilters) {
      await expect(scopeService.scopedFind(model, distFilter, badFilter)).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCode.VALIDATION_ERROR,
      });
      await expect(scopeService.scopedCount(model, distFilter, badFilter)).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCode.VALIDATION_ERROR,
      });
    }
  });

  it('blocks upsert, pipeline updates, $unset/$rename/$setOnInsert scope tampering, and out-of-scope bulkWrite insertOne/replaceOne', async () => {
    const model = createProbeModel();

    // 1. upsert: true rejected across update helpers
    await expect(
      scopeService.scopedUpdateOne(
        model,
        distFilter,
        { _id: new Types.ObjectId() },
        { $set: { title: 'x' } },
        { upsert: true },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
    await expect(
      scopeService.scopedUpdateMany(
        model,
        distFilter,
        {},
        { $set: { title: 'x' } },
        { upsert: true },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
    await expect(
      scopeService.scopedFindOneAndUpdate(
        model,
        distFilter,
        {},
        { $set: { title: 'x' } },
        { upsert: true },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    // 2. Aggregation pipeline updates rejected
    for (const fn of [
      () => scopeService.scopedUpdateOne(model, distFilter, {}, [{ $set: { title: 'p' } }]),
      () => scopeService.scopedUpdateMany(model, distFilter, {}, [{ $set: { title: 'p' } }]),
      () => scopeService.scopedFindOneAndUpdate(model, distFilter, {}, [{ $set: { title: 'p' } }]),
    ]) {
      await expect(fn()).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCode.VALIDATION_ERROR,
      });
    }

    // 3. $unset / $rename / $setOnInsert tampering on protected scope fields rejected with 403 FORBIDDEN
    const badUpdates: Record<string, unknown>[] = [
      { $unset: { districtId: '' } },
      { $rename: { pacsId: 'other' } },
      { $rename: { note: 'districtId' } },
      { $setOnInsert: { districtId: new Types.ObjectId() } },
    ];
    for (const upd of badUpdates) {
      await expect(scopeService.scopedUpdateOne(model, distFilter, {}, upd)).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCode.FORBIDDEN,
      });
      await expect(scopeService.scopedUpdateMany(model, distFilter, {}, upd)).rejects.toMatchObject(
        {
          statusCode: 403,
          code: ErrorCode.FORBIDDEN,
        },
      );
      await expect(
        scopeService.scopedFindOneAndUpdate(model, distFilter, {}, upd),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCode.FORBIDDEN,
      });
    }

    // 4. scopedBulkWrite probes
    const otherDistrict = new Types.ObjectId('65a000000000000000000999');
    await expect(
      scopeService.scopedBulkWrite(model, distFilter, distScope, [
        { updateOne: { filter: {}, update: { $set: { title: 'x' } }, upsert: true } },
      ]),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    await expect(
      scopeService.scopedBulkWrite(model, distFilter, distScope, [
        { updateMany: { filter: {}, update: [{ $set: { title: 'x' } }] } },
      ]),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    await expect(
      scopeService.scopedBulkWrite(model, distFilter, distScope, [
        { updateOne: { filter: {}, update: { $unset: { districtId: '' } } } },
      ]),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    await expect(
      scopeService.scopedBulkWrite(model, distFilter, distScope, [
        { insertOne: { document: { title: 'spoof', districtId: otherDistrict } } },
      ]),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    await expect(
      scopeService.scopedBulkWrite(model, distFilter, distScope, [
        {
          replaceOne: {
            filter: { _id: new Types.ObjectId() },
            replacement: { title: 'missing-district' },
          },
        },
      ]),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
  });

  it('blocks scopedAggregate with nested $facet containing unscoped $lookup, $graphLookup without restrictSearchWithMatch, $unionWith, $out, $merge, $documents, or $collStats', async () => {
    const model = createProbeModel();

    const badPipelines: Record<string, unknown>[][] = [
      [
        {
          $facet: {
            nested: [
              {
                $facet: {
                  deep: [
                    { $lookup: { from: 'users', localField: 'u', foreignField: '_id', as: 'u' } },
                  ],
                },
              },
            ],
          },
        },
      ],
      [
        {
          $facet: {
            graph: [
              {
                $graphLookup: {
                  from: 'departments',
                  startWith: '$parentId',
                  connectFromField: 'parentId',
                  connectToField: '_id',
                  as: 'tree',
                },
              },
            ],
          },
        },
      ],
      [{ $facet: { branch: [{ $unionWith: 'audit_logs' }] } }],
      [{ $facet: { branch: [{ $out: 'leaked' }] } }],
      [{ $facet: { branch: [{ $merge: { into: 'leaked' } }] } }],
      [{ $facet: { branch: [{ $documents: [{ leaked: true }] }] } }],
      [{ $facet: { branch: [{ $collStats: { count: {} } }] } }],
    ];

    for (const pipeline of badPipelines) {
      await expect(
        scopeService.scopedAggregate(model, distFilter, distScope, pipeline),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCode.FORBIDDEN,
      });
    }
  });

  it('rejects scopedExportQuery with empty {}, exclusion { passwordHash: 0 }, or { accountNumberEncrypted: 1 }', async () => {
    const model = createProbeModel();

    await expect(scopeService.scopedExportQuery(model, distFilter, {}, {})).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });

    await expect(
      scopeService.scopedExportQuery(model, distFilter, {}, { passwordHash: 0 }),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    await expect(
      scopeService.scopedExportQuery(model, distFilter, {}, { title: 0 }),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    await expect(
      scopeService.scopedExportQuery(model, distFilter, {}, { accountNumberEncrypted: 1 }),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
  });

  it('rejects 12-byte non-hex ObjectId ("123456789012") with 400 VALIDATION_ERROR in scopedFindByIdOrForbid and HTTP routes', async () => {
    const model = createProbeModel();
    await expect(
      scopeService.scopedFindByIdOrForbid(model, distFilter, '123456789012'),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });

    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'central.id.check',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    const token = await h.loginAs('central.id.check');

    for (const reqPromise of [
      request(h.app).get('/api/v1/roles/123456789012').set('Authorization', `Bearer ${token}`),
      request(h.app).get('/api/v1/users/123456789012').set('Authorization', `Bearer ${token}`),
      request(h.app)
        .patch('/api/v1/users/123456789012')
        .set('Authorization', `Bearer ${token}`)
        .send({ allowPermissions: ['reports:view'], expectedVersion: 1 }),
    ]) {
      const res = await reqPromise;
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    }
  });
});

describe('Challenger Probe 4: Special Policies & Cache Staleness Probes', () => {
  it('enforces PRM-01 files pending-receiver / participant / department-district boundaries and filesPolicy helpers', () => {
    const user1 = new Types.ObjectId('65b000000000000000000001').toString();
    const user2 = new Types.ObjectId('65b000000000000000000002').toString();
    const dist1 = new Types.ObjectId('65b000000000000000000101').toString();
    const dist2 = new Types.ObjectId('65b000000000000000000102').toString();
    const deptDist = new Types.ObjectId('65b000000000000000000401').toString();
    const deptCentral = new Types.ObjectId('65b000000000000000000402').toString();

    const distDeptScope = makeResolvedScope({
      type: 'DEPARTMENT',
      userId: user1,
      districtId: dist1,
      departmentId: deptDist,
      departmentLevel: 'DISTRICT',
    });
    const centralDeptScope = makeResolvedScope({
      type: 'DEPARTMENT',
      userId: user1,
      districtId: null,
      departmentId: deptCentral,
      departmentLevel: 'CENTRAL',
    });

    // Cross-district file pending for same department ID in dist2 must be excluded from dist1 department scope
    const filePendingDist2 = {
      originDistrictId: new Types.ObjectId(dist2),
      currentDistrictId: new Types.ObjectId(dist2),
      currentHolderUserId: new Types.ObjectId(user2),
      pendingReceiverDepartmentId: new Types.ObjectId(deptDist),
      pendingReceiverDistrictId: new Types.ObjectId(dist2),
      participantUserIds: [],
    };
    expect(isDocumentInScope(filePendingDist2, distDeptScope, 'files')).toBe(false);

    // Same file but pendingReceiverDistrictId matches dist1 -> in scope and acknowledgeable
    const filePendingDist1 = {
      ...filePendingDist2,
      pendingReceiverDistrictId: new Types.ObjectId(dist1),
    };
    expect(isDocumentInScope(filePendingDist1, distDeptScope, 'files')).toBe(true);

    // Participant in cross-district file -> in scope via participantUserIds
    const fileParticipant = {
      originDistrictId: new Types.ObjectId(dist2),
      currentDistrictId: new Types.ObjectId(dist2),
      currentHolderUserId: new Types.ObjectId(user2),
      participantUserIds: [new Types.ObjectId(user1)],
    };
    expect(isDocumentInScope(fileParticipant, distDeptScope, 'files')).toBe(true);

    // Central department pending receiver -> in scope regardless of district
    const filePendingCentral = {
      originDistrictId: new Types.ObjectId(dist2),
      currentDistrictId: new Types.ObjectId(dist2),
      pendingReceiverDepartmentId: new Types.ObjectId(deptCentral),
    };
    expect(isDocumentInScope(filePendingCentral, centralDeptScope, 'files')).toBe(true);

    // filesPolicy helper checks
    const deptPrincipal = makePrincipal({
      userId: user1,
      roleCode: 'DISTRICT_USER',
      scope: {
        type: 'DEPARTMENT',
        districtId: dist1,
        societyId: null,
        pacsId: null,
        departmentId: deptDist,
        districtIds: [],
        societyIds: [],
        pacsIds: [],
        assignedCourseIds: [],
      },
    });
    const centralAdminPrincipal = makePrincipal({ userId: user1, roleCode: 'CENTRAL_ADMIN' });

    expect(canAcknowledgeFile(filePendingDist2, deptPrincipal, 'DISTRICT')).toBe(false);
    expect(canAcknowledgeFile(filePendingDist1, deptPrincipal, 'DISTRICT')).toBe(true);
    expect(
      canAcknowledgeFile(
        { pendingReceiverDepartmentId: deptCentral, currentDistrictId: dist2 },
        makePrincipal({
          userId: user1,
          roleCode: 'OTHER_USER',
          scope: { ...deptPrincipal.scope, departmentId: deptCentral, districtId: null },
        }),
        'CENTRAL',
      ),
    ).toBe(true);

    expect(canForwardFile({ currentHolderUserId: user2 }, deptPrincipal)).toBe(false);
    expect(canForwardFile({ currentHolderUserId: user1 }, deptPrincipal)).toBe(true);
    expect(canForwardFile({ currentHolderUserId: user2 }, centralAdminPrincipal)).toBe(true);

    expect(canReturnFile({ currentHolderUserId: user2 }, deptPrincipal)).toBe(false);
    expect(canReturnFile({ currentHolderUserId: user1 }, deptPrincipal)).toBe(true);
    expect(canReturnFile({ currentHolderUserId: user2 }, centralAdminPrincipal)).toBe(false);
  });

  it('enforces PRM-04 & SEC-07 bank_accounts SOCIETY exclusion of OTHER ownerType and authorizeBankSensitiveReveal controls', () => {
    const soc1 = new Types.ObjectId('65c000000000000000000201');
    const dist1 = new Types.ObjectId('65c000000000000000000101');
    const pacs1 = new Types.ObjectId('65c000000000000000000301');

    const societyScope = makeResolvedScope({
      type: 'SOCIETY',
      roleCode: 'SOCIETY_ADMIN',
      districtId: dist1.toString(),
      societyId: soc1.toString(),
    });

    const societyFilter = buildScopeFilter(societyScope, 'bank_accounts');
    expect(societyFilter).toEqual({
      societyId: soc1,
      ownerType: { $in: ['PACS', 'SOCIETY'] },
    });

    expect(
      isDocumentInScope(
        { ownerType: 'OTHER', societyId: soc1, districtId: dist1 },
        societyScope,
        'bank_accounts',
      ),
    ).toBe(false);
    expect(
      isDocumentInScope(
        { ownerType: 'SOCIETY', societyId: soc1, districtId: dist1 },
        societyScope,
        'bank_accounts',
      ),
    ).toBe(true);
    expect(
      isDocumentInScope(
        { ownerType: 'PACS', societyId: soc1, pacsId: pacs1, districtId: dist1 },
        societyScope,
        'bank_accounts',
      ),
    ).toBe(true);

    const centralScope = makeResolvedScope({
      type: 'ALL',
      roleCode: 'CENTRAL_ADMIN',
      districtId: null,
    });
    const centralPrincipal = makePrincipal({ roleCode: 'CENTRAL_ADMIN' });
    const record = {
      _id: new Types.ObjectId(),
      ownerType: 'PACS',
      districtId: dist1,
      societyId: soc1,
      pacsId: pacs1,
    };

    // Short reason -> 400 VALIDATION_ERROR
    expect(() =>
      authorizeBankSensitiveReveal({
        principal: centralPrincipal,
        effectivePermissions: ['bank_accounts:view', 'bank_accounts:reveal_sensitive'],
        bankAccountRecord: record,
        scopeContext: centralScope,
        reason: '  short  ',
      }),
    ).toThrowError(expect.objectContaining({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR }));

    // requireStepUpMfa: true with mfaVerified: false -> 403 FORBIDDEN
    expect(() =>
      authorizeBankSensitiveReveal({
        principal: centralPrincipal,
        effectivePermissions: ['bank_accounts:view', 'bank_accounts:reveal_sensitive'],
        bankAccountRecord: record,
        scopeContext: centralScope,
        reason: 'Auditor verification of disputed settlement',
        requireStepUpMfa: true,
        mfaVerified: false,
      }),
    ).toThrowError(expect.objectContaining({ statusCode: 403, code: ErrorCode.FORBIDDEN }));

    // Valid reveal -> authorized with Cache-Control: no-store and BANK_ACCOUNT_REVEALED audit
    const revealed = authorizeBankSensitiveReveal({
      principal: centralPrincipal,
      effectivePermissions: ['bank_accounts:view', 'bank_accounts:reveal_sensitive'],
      bankAccountRecord: record,
      scopeContext: centralScope,
      reason: 'Auditor verification of disputed settlement',
      requireStepUpMfa: true,
      mfaVerified: true,
    });
    expect(revealed.authorized).toBe(true);
    expect(revealed.requiredHeaders['Cache-Control']).toBe('no-store');
    expect(revealed.auditEvent.action).toBe(RBAC_AUDIT_ACTIONS.BANK_ACCOUNT_REVEALED);
  });

  it('enforces PRM-06 notifications SELF isolation even for CENTRAL_ADMIN (never {})', () => {
    const adminUserId = new Types.ObjectId('65d000000000000000000001');
    const centralAllScope = makeResolvedScope({
      type: 'ALL',
      userId: adminUserId.toString(),
      roleCode: 'CENTRAL_ADMIN',
      districtId: null,
    });

    const filter = buildScopeFilter(centralAllScope, 'notifications');
    expect(filter).toEqual({ recipientUserId: adminUserId });
    expect(filter).not.toEqual({});
  });

  it('evicts Redis cache entries with mismatched roleCode or roleActive: false and falls back to authoritative MongoDB', async () => {
    const { logger } = createCapturingLogger();
    const redis = new MockSecurityRedis();
    const rbacCache = createRbacCache({
      env: { REDIS_KEY_PREFIX: 'bfms:challenger' },
      getRedisSecurityClient: () => redis,
      logger,
    });

    const userId = new Types.ObjectId('65e000000000000000000001');
    const roleId = new Types.ObjectId('65e000000000000000000011');
    const distId = new Types.ObjectId('65e000000000000000000101');
    const principal = makePrincipal({
      userId: userId.toString(),
      roleId: roleId.toString(),
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const rbacService = createRbacService({
      rbacUserRepository: {
        findActiveById: vi.fn(async () => ({
          _id: userId,
          roleId,
          roleCode: 'PACS_USER' as const,
          allowPermissions: [],
          denyPermissions: [],
          scope: {
            type: 'PACS' as const,
            districtId: distId,
            societyId: null,
            pacsId: new Types.ObjectId(),
            departmentId: null,
            districtIds: [],
            societyIds: [],
            pacsIds: [],
            assignedCourseIds: [],
          },
          status: 'ACTIVE' as const,
          tokenVersion: 1,
          isDeleted: false,
        })) as never,
      },
      roleRepository: {
        findActiveByIdAndCode: vi.fn(async () => ({
          _id: roleId,
          code: 'PACS_USER' as const,
          permissionCodes: ['dashboard:view'],
          isActive: true,
          isDeleted: false,
        })) as never,
        findActiveByCode: vi.fn(async () => null),
      },
      policyVersionRepository: { getPolicyVersion: vi.fn(async () => 1) },
      rbacCache,
      logger,
    });

    const cacheKey = `bfms:challenger:rbac:authz:pv1:tv1:${userId.toString()}`;

    // Case A: Poisoned cache with mismatched roleCode ('CENTRAL_ADMIN')
    await rbacCache.setPolicyVersion(1);
    await rbacCache.setUserAuthz(1, 1, userId.toString(), {
      roleCode: 'CENTRAL_ADMIN',
      roleActive: true,
      effectivePermissions: ['roles:configure', 'dashboard:view'],
      scope: principal.scope,
      cachedAt: new Date().toISOString(),
    });
    await expect(rbacService.authorize(principal, 'roles:configure')).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });
    expect(redis.delCalls.some((keys) => keys.includes(cacheKey))).toBe(true);

    // Case B: Cache with roleActive: false
    await rbacCache.setUserAuthz(1, 1, userId.toString(), {
      roleCode: 'PACS_USER',
      roleActive: false,
      effectivePermissions: ['dashboard:view'],
      scope: principal.scope,
      cachedAt: new Date().toISOString(),
    });
    const resolved = await rbacService.authorize(principal, 'dashboard:view');
    expect(resolved.source).toBe('db');
    expect(redis.delCalls.filter((keys) => keys.includes(cacheKey)).length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('immediately misses stale cached permissions on concurrent/rapid policyVersion bump + user tokenVersion increment', async () => {
    const h = await createChallengerAppHarness();
    await h.seedUser({
      loginId: 'central.rapid',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    const targetId = await h.seedUser({
      loginId: 'pacs.rapid',
      roleCode: 'PACS_USER',
      scope: {
        type: 'PACS',
        districtId: h.DIST_1.toString(),
        societyId: h.SOC_1.toString(),
        pacsId: h.PACS_1.toString(),
      },
    });
    const pacsRoleId = h.getRoleId('PACS_USER').toString();

    const centralToken = await h.loginAs('central.rapid');
    const pacsToken1 = await h.loginAs('pacs.rapid');

    // Warm Redis cache for pacs.rapid at pv=1, tv=1
    await h.rbacModule.rbacService.authorize(
      makePrincipal({
        userId: targetId,
        roleId: pacsRoleId,
        roleCode: 'PACS_USER',
        tokenVersion: 1,
      }),
      'dashboard:view',
    );
    expect(
      await h.redis.get(`${h.env.REDIS_KEY_PREFIX}:rbac:authz:pv1:tv1:${targetId}`),
    ).not.toBeNull();

    // 1. Admin removes 'reports:view' from PACS_USER role -> policyVersion bumps to 2
    const roleRes = await request(h.app)
      .patch(`/api/v1/roles/${pacsRoleId}`)
      .set('Authorization', `Bearer ${centralToken}`)
      .send({
        permissionCodes: ['dashboard:view', 'notifications:view'],
        expectedVersion: 1,
      })
      .expect(200);
    expect(roleRes.body.data.role.version).toBe(2);
    expect(await h.redis.get(`${h.env.REDIS_KEY_PREFIX}:rbac:policy_version`)).toBe('2');

    // Existing principal (still tv=1) immediately misses pv1 cache and is denied 'reports:view'
    await expect(
      h.rbacModule.rbacService.authorize(
        makePrincipal({
          userId: targetId,
          roleId: pacsRoleId,
          roleCode: 'PACS_USER',
          tokenVersion: 1,
        }),
        'reports:view',
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // 2. Admin updates target user (role/allowPermissions/scope) -> tokenVersion increments to 2 & sessions revoked
    const userUpdateRes = await request(h.app)
      .patch(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${centralToken}`)
      .send({
        roleCode: 'DISTRICT_USER',
        scope: { type: 'DISTRICT', districtId: h.DIST_1.toString() },
        expectedVersion: 1,
      })
      .expect(200);
    expect(userUpdateRes.body.data.user.version).toBe(2);
    expect(userUpdateRes.body.data.user.roleCode).toBe('DISTRICT_USER');

    // Old JWT token (tv=1, revoked session) is rejected at HTTP layer
    const staleTokenRes = await request(h.app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${pacsToken1}`);
    expect(staleTokenRes.status).toBe(401);

    // Re-login gets tv=2 and sees updated DISTRICT_USER permissions without stale pv1/tv1 cache bleed
    const pacsToken2 = await h.loginAs('pacs.rapid');
    const authMeRes = await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${pacsToken2}`)
      .expect(200);
    expect(authMeRes.body.data.user.roleCode).toBe('DISTRICT_USER');

    const distRoleId = h.getRoleId('DISTRICT_USER').toString();
    const freshAuthz = await h.rbacModule.rbacService.authorize(
      makePrincipal({
        userId: targetId,
        roleId: distRoleId,
        roleCode: 'DISTRICT_USER',
        tokenVersion: 2,
      }),
      'reports:view',
    );
    expect(freshAuthz.policyVersion).toBe(2);
    expect(freshAuthz.roleCode).toBe('DISTRICT_USER');
    expect(freshAuthz.effectivePermissions).toContain('reports:view');
  });
});

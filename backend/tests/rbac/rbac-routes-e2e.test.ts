/**
 * End-to-end black-box Supertest HTTP tests for Phase 3 RBAC & Data-Scope routes via `createApp(...)`:
 * `/api/v1/permissions`, `/api/v1/roles`, `/api/v1/roles/:id`, `/api/v1/users`, `/api/v1/users/:id`,
 * plus full pipeline `authenticate -> checkSessionActive -> checkTokenVersion -> requirePermission -> applyDataScope`.
 *
 * Note: Uses an in-memory Mongoose-compatible Connection/Model store and an in-memory
 * MockSecurityRedis wired into the REAL `createAuthModule`, `createRbacModule`, `seedRbacMetadata`,
 * and `createApp`; NOT a live MongoDB or live Redis integration test.
 */
import { generateKeyPairSync } from 'node:crypto';
import { Writable } from 'node:stream';
import { Types, type Connection } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { LOG_REDACTION_PATHS, type AppLogger } from '../../src/config/logger.js';
import type { DatabaseConnectionLike } from '../../src/database/mongoose.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import { createAuthModule, type SecurityRedisCommands } from '../../src/modules/auth/index.js';
import {
  RBAC_AUDIT_ACTIONS,
  createRbacModule,
  seedRbacMetadata,
  type SecurityRedisLike,
} from '../../src/modules/rbac/index.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type { OfficialRole, UserScope, UserStatus } from '../../src/types/auth.js';
import type { EnvConfig } from '../../src/types/env.js';
import { sanitizeErrorForLog } from '../../src/utils/redact.js';

const PEPPER_V1 = 'e2e-rbac-test-pepper-v1-secret-material-32b';
const TEST_PASS = 'RbacE2E#Pass123!';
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
  private readonly strings = new Map<string, { value: string; expiresAtMs: number | null }>();
  private readonly sets = new Map<string, { members: Set<string>; expiresAtMs: number | null }>();

  private getString(key: string) {
    const entry = this.strings.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
      this.strings.delete(key);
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
        this.strings.set(key, { value: '1', expiresAtMs: Date.now() + windowMs });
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
      this.strings.set(failKey, {
        value: String(failures),
        expiresAtMs: existing?.expiresAtMs ?? Date.now() + windowMs,
      });
      if (failures >= threshold) {
        this.strings.set(lockKey, { value: lockVal, expiresAtMs: Date.now() + lockMs });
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
    this.strings.set(key, { value: String(value), expiresAtMs });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let c = 0;
    for (const k of keys) {
      if (this.strings.delete(k)) c += 1;
      if (this.sets.delete(k)) c += 1;
    }
    return c;
  }

  async scan(cursor: string | number, ...args: (string | number)[]): Promise<[string, string[]]> {
    void cursor;
    const matchIndex = args.indexOf('MATCH');
    const pattern = matchIndex >= 0 ? String(args[matchIndex + 1]) : '*';
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    return ['0', Array.from(this.storeKeys()).filter((k) => regex.test(k))];
  }

  private storeKeys(): Iterable<string> {
    return this.strings.keys();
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
    const s = this.getString(key);
    if (s !== undefined) {
      s.expiresAtMs = Date.now() + ms;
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
    execFn: (state: {
      projection?: unknown;
      skip?: number;
      limit?: number;
      sort?: unknown;
    }) => Promise<T>,
  ) {
    const state: { projection?: unknown; skip?: number; limit?: number; sort?: unknown } = {};
    const chain = {
      select(p: unknown) {
        state.projection = p;
        return chain;
      },
      sort(s: unknown) {
        state.sort = s;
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
    async create(doc: Record<string, unknown>) {
      const id = (doc['_id'] as Types.ObjectId | undefined) ?? new Types.ObjectId();
      const now = new Date();
      const full: Record<string, unknown> = {
        createdAt: now,
        updatedAt: now,
        version: 1,
        ...defaults,
        ...doc,
        _id: id,
      };
      store.set(id.toString(), full);
      return { ...full };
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
    deleteOne(filter: Record<string, unknown>) {
      return makeChain(async () => {
        for (const [k, doc] of store.entries()) {
          if (matchesFilter(doc, filter)) {
            store.delete(k);
            return { deletedCount: 1 };
          }
        }
        return { deletedCount: 0 };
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
    JWT_ACTIVE_KID: 'e2e-kid-1',
    JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'e2e-kid-1': rsaKeys.publicKey }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    SESSION_ABSOLUTE_TTL: '8h',
    SESSION_INACTIVITY_TIMEOUT_MINUTES: '30',
    COOKIE_SECURE: 'true',
  });
}

async function createE2EHarness() {
  const env = makeTestEnv();
  const { logger, lines } = createCapturingLogger();
  const redis = new MockSecurityRedis();

  const DIST_1 = new Types.ObjectId('653000000000000000000101');
  const DIST_2 = new Types.ObjectId('653000000000000000000102');
  const SOC_1 = new Types.ObjectId('653000000000000000000201');
  const PACS_1 = new Types.ObjectId('653000000000000000000301');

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

  let throwOnAuditAppend = false;
  const auditDocs: Record<string, unknown>[] = [];
  const AuthAuditEventModel = {
    async create(doc: Record<string, unknown>) {
      if (throwOnAuditAppend) {
        throw new Error('Audit write failure');
      }
      const entry = { _id: new Types.ObjectId(), ...doc };
      auditDocs.push(entry);
      return entry;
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
    status?: UserStatus;
  }) {
    const id = new Types.ObjectId();
    const roleId = getRoleId(opts.roleCode);
    await UserModel.create({
      _id: id,
      loginId: opts.loginId,
      fullName: `Test ${opts.loginId}`,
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
      status: opts.status ?? 'ACTIVE',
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
    conn,
    redis,
    RoleModel,
    UserModel,
    SessionModel,
    auditDocs,
    logLines: lines,
    DIST_1: DIST_1.toString(),
    DIST_2: DIST_2.toString(),
    SOC_1: SOC_1.toString(),
    PACS_1: PACS_1.toString(),
    seedUser,
    loginAs,
    setThrowOnAuditAppend(val: boolean) {
      throwOnAuditAppend = val;
    },
  };
}

describe('RBAC & Data-Scope E2E HTTP Routes (/api/v1/permissions, /roles, /users)', () => {
  it('preserves GET /api/v1 contract and enforces 401/403 across all 7 roles on /permissions & /roles', async () => {
    const h = await createE2EHarness();

    const rootRes = await request(h.app).get('/api/v1').expect(200);
    expect(rootRes.body.data).toEqual({
      service: 'bfms-pacs-api',
      version: 'v1',
      phase: 'foundation',
    });

    // Unauthenticated -> 401
    expect((await request(h.app).get('/api/v1/permissions')).status).toBe(401);
    expect((await request(h.app).get('/api/v1/roles')).status).toBe(401);
    expect((await request(h.app).get('/api/v1/users')).status).toBe(401);

    // Non-CENTRAL_ADMIN roles -> 403 on /permissions and /roles
    await h.seedUser({
      loginId: 'central.admin',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    await h.seedUser({
      loginId: 'society.admin',
      roleCode: 'SOCIETY_ADMIN',
      scope: { type: 'SOCIETY', districtId: h.DIST_1, societyId: h.SOC_1 },
    });
    await h.seedUser({
      loginId: 'ceo.drc',
      roleCode: 'CEO_DRC',
      scope: { type: 'DISTRICT', districtId: h.DIST_1 },
    });
    await h.seedUser({
      loginId: 'dist.user',
      roleCode: 'DISTRICT_USER',
      scope: { type: 'DISTRICT', districtId: h.DIST_1 },
    });
    await h.seedUser({
      loginId: 'pacs.user',
      roleCode: 'PACS_USER',
      scope: { type: 'PACS', districtId: h.DIST_1, pacsId: h.PACS_1 },
    });
    await h.seedUser({
      loginId: 'ecourse.user',
      roleCode: 'ECOURSE_USER',
      scope: { type: 'COURSE_ONLY', assignedCourseIds: [new Types.ObjectId().toString()] },
    });
    await h.seedUser({ loginId: 'other.user', roleCode: 'OTHER_USER', scope: { type: 'SELF' } });

    for (const loginId of [
      'society.admin',
      'ceo.drc',
      'dist.user',
      'pacs.user',
      'ecourse.user',
      'other.user',
    ]) {
      const token = await h.loginAs(loginId);
      const permRes = await request(h.app)
        .get('/api/v1/permissions')
        .set('Authorization', `Bearer ${token}`);
      expect(permRes.status).toBe(403);
      expect(permRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

      const rolesRes = await request(h.app)
        .get('/api/v1/roles')
        .set('Authorization', `Bearer ${token}`);
      expect(rolesRes.status).toBe(403);
    }

    // CENTRAL_ADMIN -> 200 with Cache-Control: no-store
    const adminToken = await h.loginAs('central.admin');
    const permsOk = await request(h.app)
      .get('/api/v1/permissions?module=bank_accounts')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(permsOk.headers['cache-control']).toBe('no-store');
    expect(permsOk.body.data.permissions.length).toBe(6);

    const rolesOk = await request(h.app)
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(rolesOk.body.data.roles).toHaveLength(7);
  });

  it('enforces Role.code immutability, OPERATOR_PREVIEW/8th role rejection, CENTRAL_ADMIN lock guard, ETag/If-Match, and immediate policyVersion cache invalidation', async () => {
    const h = await createE2EHarness();
    await h.seedUser({
      loginId: 'central.admin',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    await h.seedUser({
      loginId: 'dist.officer',
      roleCode: 'DISTRICT_USER',
      scope: { type: 'DISTRICT', districtId: h.DIST_1 },
    });

    const adminToken = await h.loginAs('central.admin');
    const distToken = await h.loginAs('dist.officer');

    // Warm Redis cache for dist.officer using users:view? Wait: DISTRICT_USER has complaints:view
    const rolesRes = await request(h.app)
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const roles = rolesRes.body.data.roles as {
      id: string;
      code: OfficialRole;
      version: number;
      permissionCodes: string[];
    }[];
    const centralRole = roles.find((r) => r.code === 'CENTRAL_ADMIN')!;
    const distRole = roles.find((r) => r.code === 'DISTRICT_USER')!;

    // 1. POST /roles rejects OPERATOR_PREVIEW, 8th role, wildcards, and duplicate official role (409)
    await request(h.app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'OPERATOR_PREVIEW',
        name: 'Preview',
        permissionCodes: ['dashboard:view'],
        defaultScopeType: 'SELF',
      })
      .expect(400);

    await request(h.app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'EIGHTH_ROLE',
        name: 'Eighth',
        permissionCodes: ['dashboard:view'],
        defaultScopeType: 'SELF',
      })
      .expect(400);

    await request(h.app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'PACS_USER',
        name: 'Duplicate PACS',
        permissionCodes: ['dashboard:view'],
        defaultScopeType: 'PACS',
      })
      .expect(409);

    // 2. PATCH /roles/:id enforces CENTRAL_ADMIN lock guard & Role.code immutability
    await request(h.app)
      .patch(`/api/v1/roles/${centralRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"v${centralRole.version}"`)
      .send({ code: 'SOCIETY_ADMIN', name: 'Renamed' })
      .expect(400);

    await request(h.app)
      .patch(`/api/v1/roles/${centralRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"v${centralRole.version}"`)
      .send({ defaultScopeType: 'DISTRICT' })
      .expect(400);

    await request(h.app)
      .patch(`/api/v1/roles/${centralRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"v${centralRole.version}"`)
      .send({ permissionCodes: ['dashboard:view'] })
      .expect(400);

    // 3. Stale If-Match -> 409 CONFLICT_STALE_VERSION; missing version -> 400
    await request(h.app)
      .patch(`/api/v1/roles/${distRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: 'Missing version' })
      .expect(400);

    const staleRes = await request(h.app)
      .patch(`/api/v1/roles/${distRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"v999"')
      .send({ description: 'Stale update' })
      .expect(409);
    expect(staleRes.body.error.code).toBe(ErrorCode.CONFLICT_STALE_VERSION);

    // 4. Grant users:view to DISTRICT_USER, verify dist.officer can list users, then revoke & confirm immediate cache invalidation!
    const grantRes = await request(h.app)
      .patch(`/api/v1/roles/${distRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"v${distRole.version}"`)
      .send({ permissionCodes: [...distRole.permissionCodes, 'users:view'] })
      .expect(200);
    expect(grantRes.headers['etag']).toBe(`"v${distRole.version + 1}"`);

    await request(h.app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    // Revoke users:view from DISTRICT_USER -> bumps policyVersion -> immediate 403 on next request
    await request(h.app)
      .patch(`/api/v1/roles/${distRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"v${distRole.version + 1}"`)
      .send({ permissionCodes: distRole.permissionCodes })
      .expect(200);

    await request(h.app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(403);

    // 5. Audit fail-closed on admin role mutation
    h.setThrowOnAuditAppend(true);
    const auditFailRes = await request(h.app)
      .patch(`/api/v1/roles/${distRole.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"v${distRole.version + 2}"`)
      .send({ description: 'Should fail closed when audit fails' });
    expect(auditFailRes.status).toBeGreaterThanOrEqual(500);
    expect(auditFailRes.body.success).toBe(false);
    h.setThrowOnAuditAppend(false);

    // Verify ROLE_PERMISSIONS_UPDATED audits recorded
    const roleAudits = h.auditDocs.filter(
      (a) => a['action'] === RBAC_AUDIT_ACTIONS.ROLE_PERMISSIONS_UPDATED,
    );
    expect(roleAudits.length).toBe(2);
  });

  it('enforces CEO_DRC PRM-07 directory projection, cross-district IDOR 403 vs 404, and PATCH /users/:id anti-escalation + session revocation', async () => {
    const h = await createE2EHarness();
    await h.seedUser({
      loginId: 'central.admin',
      roleCode: 'CENTRAL_ADMIN',
      scope: { type: 'ALL' },
    });
    const ceoDist1Id = await h.seedUser({
      loginId: 'ceo.dist1',
      roleCode: 'CEO_DRC',
      scope: { type: 'DISTRICT', districtId: h.DIST_1 },
    });
    const pacsDist1Id = await h.seedUser({
      loginId: 'pacs.dist1',
      roleCode: 'PACS_USER',
      scope: { type: 'PACS', districtId: h.DIST_1, societyId: h.SOC_1, pacsId: h.PACS_1 },
      allowPermissions: ['reports:export'],
      denyPermissions: ['assets:update'],
    });
    const pacsDist2Id = await h.seedUser({
      loginId: 'pacs.dist2',
      roleCode: 'PACS_USER',
      scope: { type: 'PACS', districtId: h.DIST_2, pacsId: new Types.ObjectId().toString() },
    });
    const distMgrId = await h.seedUser({
      loginId: 'dist.mgr',
      roleCode: 'DISTRICT_USER',
      scope: { type: 'DISTRICT', districtId: h.DIST_1 },
      allowPermissions: ['users:view', 'users:update'],
    });

    const adminToken = await h.loginAs('central.admin');
    const ceoToken = await h.loginAs('ceo.dist1');
    const pacs1Token = await h.loginAs('pacs.dist1');
    const distMgrToken = await h.loginAs('dist.mgr');

    // 1. CEO_DRC GET /users returns only DIST_1 users and omits allowPermissions/denyPermissions (PRM-07)
    const ceoListRes = await request(h.app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${ceoToken}`)
      .expect(200);
    const listedUsers = ceoListRes.body.data.users as Record<string, unknown>[];
    expect(listedUsers.some((u) => u['id'] === pacsDist2Id)).toBe(false);
    expect(listedUsers.some((u) => u['id'] === pacsDist1Id)).toBe(true);
    for (const u of listedUsers) {
      expect(u['allowPermissions']).toBeUndefined();
      expect(u['denyPermissions']).toBeUndefined();
      expect(u['passwordHash']).toBeUndefined();
    }

    // 2. CEO_DRC GET /users/:id cross-district IDOR -> 403 FORBIDDEN; nonexistent -> 404 NOT_FOUND
    const idorRes = await request(h.app)
      .get(`/api/v1/users/${pacsDist2Id}`)
      .set('Authorization', `Bearer ${ceoToken}`)
      .expect(403);
    expect(idorRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

    await request(h.app)
      .get(`/api/v1/users/${new Types.ObjectId().toString()}`)
      .set('Authorization', `Bearer ${ceoToken}`)
      .expect(404);

    // 3. PATCH /users/:id rejects status and roleId
    await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"v1"')
      .send({ status: 'LOCKED', roleCode: 'PACS_USER' })
      .expect(400);

    await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"v1"')
      .send({ roleId: new Types.ObjectId().toString(), roleCode: 'PACS_USER' })
      .expect(400);

    // 4. 403 -> 404 -> 409 ordering on PATCH /users/:id
    // Out-of-scope target with STALE version must still return 403 BEFORE 409!
    await request(h.app)
      .patch(`/api/v1/users/${pacsDist2Id}`)
      .set('Authorization', `Bearer ${distMgrToken}`)
      .set('If-Match', '"v999"')
      .send({ allowPermissions: ['dashboard:view'] })
      .expect(403);

    // Nonexistent target -> 404
    await request(h.app)
      .patch(`/api/v1/users/${new Types.ObjectId().toString()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"v1"')
      .send({ allowPermissions: ['dashboard:view'] })
      .expect(404);

    // In-scope target with stale version -> 409
    await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"v99"')
      .send({ allowPermissions: ['dashboard:view'] })
      .expect(409);

    // 5. Anti-self-escalation blocked (403 + ACCESS_DENIED audit)
    await request(h.app)
      .patch(`/api/v1/users/${distMgrId}`)
      .set('Authorization', `Bearer ${distMgrToken}`)
      .set('If-Match', '"v1"')
      .send({ allowPermissions: ['complaints:view'] })
      .expect(403);

    // 6. Cross-privilege escalation blocked for distMgr
    // 6a. Assigning CENTRAL_ADMIN role
    await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${distMgrToken}`)
      .set('If-Match', '"v1"')
      .send({ roleCode: 'CENTRAL_ADMIN', scope: { type: 'ALL' } })
      .expect(403);

    // 6b. Granting allowPermissions outside actor's own effectivePermissions
    await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${distMgrToken}`)
      .set('If-Match', '"v1"')
      .send({ allowPermissions: ['bank_accounts:reveal_sensitive'] })
      .expect(403);

    // 6c. Assigning scope outside actor's own jurisdiction
    await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${distMgrToken}`)
      .set('If-Match', '"v1"')
      .send({ scope: { type: 'DISTRICT', districtId: h.DIST_2 } })
      .expect(403);

    // 7. Successful PATCH /users/:id by CENTRAL_ADMIN: syncs roleId + roleCode, bumps tokenVersion, revokes target sessions!
    // Verify pacs.dist1 access token works BEFORE update
    await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${pacs1Token}`)
      .expect(200);

    const updateRes = await request(h.app)
      .patch(`/api/v1/users/${pacsDist1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"v1"')
      .send({
        roleCode: 'DISTRICT_USER',
        scope: { type: 'DISTRICT', districtId: h.DIST_1 },
        allowPermissions: ['reports:export'],
        denyPermissions: [],
      })
      .expect(200);

    expect(updateRes.headers['etag']).toBe('"v2"');
    expect(updateRes.body.data.user.roleCode).toBe('DISTRICT_USER');
    expect(updateRes.body.data.user.version).toBe(2);

    // Verify roleId was synchronized to DISTRICT_USER role _id in DB
    const updatedUserDoc = h.UserModel.store.get(pacsDist1Id)!;
    const distRoleDoc = Array.from(h.RoleModel.store.values()).find(
      (r) => r['code'] === 'DISTRICT_USER',
    )!;
    expect(
      (updatedUserDoc['roleId'] as Types.ObjectId).equals(distRoleDoc['_id'] as Types.ObjectId),
    ).toBe(true);
    expect(updatedUserDoc['tokenVersion']).toBe(2);

    // Previously valid access token for pacs.dist1 MUST immediately fail with 401 AUTH_SESSION_EXPIRED
    const postUpdateAuthRes = await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${pacs1Token}`)
      .expect(401);
    expect(postUpdateAuthRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    // Verify audit logs contain USER_ROLE_SCOPE_UPDATED and ACCESS_DENIED and ZERO secrets/tokens
    expect(
      h.auditDocs.some(
        (a) =>
          a['action'] === RBAC_AUDIT_ACTIONS.USER_ROLE_SCOPE_UPDATED &&
          String(a['recordId']) === pacsDist1Id,
      ),
    ).toBe(true);
    expect(h.auditDocs.some((a) => a['action'] === RBAC_AUDIT_ACTIONS.ACCESS_DENIED)).toBe(true);

    const allAuditsSerialized = JSON.stringify(h.auditDocs);
    const allLogsSerialized = h.logLines.join('\n');
    for (const secret of [
      TEST_PASS,
      PEPPER_V1,
      adminToken,
      ceoToken,
      pacs1Token,
      distMgrToken,
      rsaKeys.privateKey.split('\n')[1]!,
    ]) {
      expect(allAuditsSerialized).not.toContain(secret);
      expect(allLogsSerialized).not.toContain(secret);
    }

    // Silence unused var check if any
    expect(ceoDist1Id).toBeTruthy();
  });
});

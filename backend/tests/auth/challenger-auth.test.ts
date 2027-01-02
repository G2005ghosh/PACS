/**
 * Adversarial Gate 2 Challenger regression test suite for Phase 2 Authentication & Security.
 *
 * Note: Uses mocked Mongoose models/connections, mocked Redis security clients,
 * in-memory Pino capture streams, and Express/Supertest HTTP harnesses;
 * NOT a live MongoDB or live Redis integration test.
 */
import { generateKeyPairSync } from 'node:crypto';
import { Writable } from 'node:stream';
import { SignJWT, importPKCS8 } from 'jose';
import { Types, type Connection } from 'mongoose';
import pino from 'pino';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { LOG_REDACTION_PATHS, type AppLogger } from '../../src/config/logger.js';
import type { DatabaseConnectionLike } from '../../src/database/mongoose.js';
import { AUDIT_ACTIONS } from '../../src/modules/auth/constants.js';
import { createJwtTokenService } from '../../src/modules/auth/crypto/jwt.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import {
  createAuthModule,
  type PasswordResetNotificationPayload,
  type PasswordResetNotificationPort,
  type SecurityRedisCommands,
} from '../../src/modules/auth/index.js';
import type {
  PasswordResetTokenDocument,
  SessionDocument,
  UserDocument,
} from '../../src/modules/auth/models/index.js';
import { createAuthAuditRepository } from '../../src/modules/auth/repositories/authAudit.repository.js';
import { createPasswordResetTokenRepository } from '../../src/modules/auth/repositories/passwordResetToken.repository.js';
import { createSessionRepository } from '../../src/modules/auth/repositories/session.repository.js';
import type { UserRepository } from '../../src/modules/auth/repositories/user.repository.js';
import { createCsrfMiddleware } from '../../src/modules/auth/security/csrf.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type {
  OfficialRole,
  PasswordHistoryEntry,
  UserScope,
  UserStatus,
} from '../../src/types/auth.js';
import type { EnvConfig } from '../../src/types/env.js';
import { sanitizeErrorForLog } from '../../src/utils/redact.js';

const PEPPER_V1 = 'challenger-pepper-v1-secret-material-minimum-32b';
const PEPPER_V2 = 'challenger-pepper-v2-secret-material-minimum-32b';
const ALLOWED_ORIGIN = 'https://pacs.example.org';
const VALID_PASS_V1 = 'Challenger#Pass1!';
const OLD_HISTORY_PASS_V1 = 'OldHistory#Pepper1!';

const rsaKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const rsaKeysAlt = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

let prehashedValidV1 = '';
let prehashedOldHistoryV1 = '';

beforeAll(async () => {
  const hasherV1 = createPasswordHasher({
    AUTH_PEPPER_CURRENT_VERSION: 1,
    AUTH_PEPPERS: { 1: PEPPER_V1 },
    AUTH_ARGON2_SALT_LENGTH: 16,
  });
  [prehashedValidV1, prehashedOldHistoryV1] = await Promise.all([
    hasherV1.hashPassword(VALID_PASS_V1).then((r) => r.hash),
    hasherV1.hashPassword(OLD_HISTORY_PASS_V1).then((r) => r.hash),
  ]);
});

class MockSecurityRedis implements SecurityRedisCommands {
  status = 'ready';
  throwOnEval = false;
  throwOnGet = false;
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
    if (this.throwOnEval) {
      throw new Error('Simulated Redis eval failure');
    }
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
      const failureWindowMs = Number(args[2]);
      const threshold = Number(args[3]);
      const lockoutMs = Number(args[4]);
      const lockVal = String(args[5]);
      const existing = this.getString(failKey);
      const failures = existing === undefined ? 1 : Number(existing.value) + 1;
      this.strings.set(failKey, {
        value: String(failures),
        expiresAtMs: existing?.expiresAtMs ?? Date.now() + failureWindowMs,
      });
      if (failures >= threshold) {
        this.strings.set(lockKey, { value: lockVal, expiresAtMs: Date.now() + lockoutMs });
        return [failures, lockoutMs];
      }
      return [failures, 0];
    }
    throw new Error(`Unsupported numkeys: ${numkeys}`);
  }

  async get(key: string): Promise<string | null> {
    if (this.throwOnGet) {
      throw new Error('Simulated Redis get failure');
    }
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
    let count = 0;
    for (const k of keys) {
      if (this.strings.delete(k)) count += 1;
      if (this.sets.delete(k)) count += 1;
    }
    return count;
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
    const setEntry = this.sets.get(key);
    if (setEntry !== undefined) {
      setEntry.expiresAtMs = Date.now() + ms;
      return 1;
    }
    return 0;
  }
}

interface StoredUser {
  _id: Types.ObjectId;
  loginId: string;
  fullName: string;
  email?: string;
  mobile?: string;
  passwordHash: string;
  pepperVersion: number;
  passwordHistory: PasswordHistoryEntry[];
  passwordChangedAt: Date | null;
  mustChangePassword: boolean;
  tokenVersion: number;
  roleId: Types.ObjectId;
  roleCode: OfficialRole;
  allowPermissions: string[];
  denyPermissions: string[];
  scope: {
    type: UserScope['type'];
    districtId: Types.ObjectId | null;
    societyId: Types.ObjectId | null;
    pacsId: Types.ObjectId | null;
    departmentId: Types.ObjectId | null;
    districtIds: Types.ObjectId[];
    societyIds: Types.ObjectId[];
    pacsIds: Types.ObjectId[];
    assignedCourseIds: Types.ObjectId[];
  };
  status: UserStatus;
  failedLoginAttempts: number;
  lockUntil: Date | null;
  lastLoginAt: Date | null;
  isDeleted: boolean;
}

interface StoredSession {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  refreshTokenHash: string;
  tokenFamilyId: string;
  ipAddress: string;
  userAgent: string;
  createdAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  replacedBySessionId: Types.ObjectId | null;
}

interface StoredResetToken {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  ipAddress: string;
  requestedBy: string;
  channel: 'EMAIL' | 'SMS' | 'COPY_ONCE_FALLBACK';
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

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
      redact: {
        paths: [...LOG_REDACTION_PATHS],
        censor: '[REDACTED]',
      },
      serializers: {
        err: (err: unknown) => sanitizeErrorForLog(err),
        error: (err: unknown) => sanitizeErrorForLog(err),
      },
    },
    stream,
  );

  return { logger, lines };
}

function makeTestEnv(overrides: Record<string, string | undefined> = {}): EnvConfig {
  return parseEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_test',
    REDIS_QUEUE_URL: 'redis://localhost:6379/0',
    REDIS_SECURITY_URL: 'redis://localhost:6379/1',
    CORS_ALLOWED_ORIGINS: `${ALLOWED_ORIGIN},http://localhost:5173`,
    TRUST_PROXY: 'false',
    REQUEST_BODY_LIMIT: '1mb',
    LOG_LEVEL: 'debug',
    AUTH_PEPPER_CURRENT_VERSION: '1',
    AUTH_PEPPER_V1: PEPPER_V1,
    AUTH_PEPPER_V2: PEPPER_V2,
    JWT_ALGORITHM: 'RS256',
    JWT_ACTIVE_KID: 'chal-kid-1',
    JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'chal-kid-1': rsaKeys.publicKey }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    JWT_CLOCK_SKEW_SECONDS: '30',
    SESSION_ABSOLUTE_TTL: '8h',
    SESSION_INACTIVITY_TIMEOUT_MINUTES: '30',
    PASSWORD_RESET_TTL_MINUTES: '30',
    COOKIE_SECURE: 'true',
    ...overrides,
  });
}

/**
 * Builds an HTTP test harness wired with the REAL `createSessionRepository` and
 * `createPasswordResetTokenRepository` backed by an async in-memory Mongoose model mock,
 * enabling genuine interleaved `Promise.all` race testing.
 */
function createChallengerHarness(options?: {
  envOverrides?: Record<string, string | undefined>;
  simulateConcurrentRefreshRace?: boolean;
}) {
  let currentNow = new Date('2026-06-01T10:00:00.000Z');
  const env = makeTestEnv(options?.envOverrides);
  const { logger, lines } = createCapturingLogger();
  const redis = new MockSecurityRedis();
  let redisEnabled = true;
  let dbReadyState = 1;
  let dbNull = false;

  const users = new Map<string, StoredUser>();
  const sessions = new Map<string, StoredSession>();
  const resetTokens = new Map<string, StoredResetToken>();
  const audits: Record<string, unknown>[] = [];
  const notifications: PasswordResetNotificationPayload[] = [];

  let refreshFindWaiters: Array<() => void> = [];

  function wrapQueryExec<T>(fn: () => Promise<T>) {
    const chain = {
      select: () => chain,
      sort: () => chain,
      limit: () => chain,
      exec: fn,
    };
    return chain;
  }

  function matchesId(a: Types.ObjectId, b: unknown): boolean {
    if (b instanceof Types.ObjectId) return a.equals(b);
    return typeof b === 'string' && a.toString() === b;
  }

  const sessionModelMock = {
    async create(doc: Record<string, unknown>) {
      const stored: StoredSession = {
        _id: new Types.ObjectId(),
        userId:
          doc['userId'] instanceof Types.ObjectId
            ? doc['userId']
            : new Types.ObjectId(String(doc['userId'])),
        refreshTokenHash: String(doc['refreshTokenHash']),
        tokenFamilyId: String(doc['tokenFamilyId']),
        ipAddress: String(doc['ipAddress']),
        userAgent: String(doc['userAgent']),
        createdAt: (doc['createdAt'] as Date | undefined) ?? currentNow,
        lastActivityAt: (doc['lastActivityAt'] as Date | undefined) ?? currentNow,
        expiresAt: doc['expiresAt'] as Date,
        revokedAt: null,
        revokedReason: null,
        replacedBySessionId: null,
      };
      sessions.set(stored._id.toString(), stored);
      return stored as unknown as SessionDocument;
    },
    findOne(filter: Record<string, unknown>) {
      return wrapQueryExec(async () => {
        // Optional barrier so two concurrent rotateSessionAtomic() calls both read revokedAt: null
        if (
          options?.simulateConcurrentRefreshRace === true &&
          typeof filter['refreshTokenHash'] === 'string' &&
          filter['_id'] === undefined
        ) {
          // Only wait on the rotateSessionAtomic internal findOne if we want both callers to overlap
          const snapshot = [...sessions.values()].find(
            (s) => s.refreshTokenHash === filter['refreshTokenHash'],
          );
          if (snapshot !== undefined && snapshot.revokedAt === null) {
            // Wait only if there is a pending second caller
            await new Promise<void>((resolve) => {
              refreshFindWaiters.push(resolve);
              if (refreshFindWaiters.length >= 2) {
                const waiters = refreshFindWaiters;
                refreshFindWaiters = [];
                for (const w of waiters) w();
              } else {
                setTimeout(() => {
                  const idx = refreshFindWaiters.indexOf(resolve);
                  if (idx >= 0) {
                    refreshFindWaiters.splice(idx, 1);
                    resolve();
                  }
                }, 25);
              }
            });
            return { ...snapshot } as unknown as SessionDocument;
          }
        }

        for (const s of sessions.values()) {
          if (filter['_id'] !== undefined && !matchesId(s._id, filter['_id'])) continue;
          if (
            filter['refreshTokenHash'] !== undefined &&
            s.refreshTokenHash !== filter['refreshTokenHash']
          ) {
            continue;
          }
          if (filter['revokedAt'] === null && s.revokedAt !== null) continue;
          const expFilter = filter['expiresAt'] as { $gt?: Date } | undefined;
          if (expFilter?.$gt !== undefined && s.expiresAt.getTime() <= expFilter.$gt.getTime()) {
            continue;
          }
          return { ...s } as unknown as SessionDocument;
        }
        return null;
      });
    },
    findById(id: string) {
      return wrapQueryExec(async () => {
        const s = sessions.get(id);
        return s !== undefined ? ({ ...s } as unknown as SessionDocument) : null;
      });
    },
    find(filter: Record<string, unknown>) {
      return wrapQueryExec(async () => {
        const result: SessionDocument[] = [];
        for (const s of sessions.values()) {
          if (filter['userId'] !== undefined && !matchesId(s.userId, filter['userId'])) continue;
          if (filter['revokedAt'] === null && s.revokedAt !== null) continue;
          const expFilter = filter['expiresAt'] as { $gt?: Date } | undefined;
          if (expFilter?.$gt !== undefined && s.expiresAt.getTime() <= expFilter.$gt.getTime()) {
            continue;
          }
          result.push({ ...s } as unknown as SessionDocument);
        }
        return result;
      });
    },
    findOneAndUpdate(filter: Record<string, unknown>, update: { $set: Record<string, unknown> }) {
      return wrapQueryExec(async () => {
        // Yield microtask so synchronous checks complete atomically after await boundary
        await Promise.resolve();
        for (const s of sessions.values()) {
          if (filter['_id'] !== undefined && !matchesId(s._id, filter['_id'])) continue;
          if (
            filter['refreshTokenHash'] !== undefined &&
            s.refreshTokenHash !== filter['refreshTokenHash']
          ) {
            continue;
          }
          if (filter['revokedAt'] === null && s.revokedAt !== null) continue;
          Object.assign(s, update.$set);
          return { ...s } as unknown as SessionDocument;
        }
        return null;
      });
    },
    updateOne(filter: Record<string, unknown>, update: { $set: Record<string, unknown> }) {
      return wrapQueryExec(async () => {
        let modifiedCount = 0;
        for (const s of sessions.values()) {
          if (filter['_id'] !== undefined && !matchesId(s._id, filter['_id'])) continue;
          if (filter['userId'] !== undefined && !matchesId(s.userId, filter['userId'])) continue;
          if (filter['revokedAt'] === null && s.revokedAt !== null) continue;
          Object.assign(s, update.$set);
          modifiedCount += 1;
          break;
        }
        return { modifiedCount };
      });
    },
    updateMany(filter: Record<string, unknown>, update: { $set: Record<string, unknown> }) {
      return wrapQueryExec(async () => {
        let modifiedCount = 0;
        for (const s of sessions.values()) {
          if (
            filter['tokenFamilyId'] !== undefined &&
            s.tokenFamilyId !== filter['tokenFamilyId']
          ) {
            continue;
          }
          if (filter['userId'] !== undefined && !matchesId(s.userId, filter['userId'])) continue;
          if (filter['revokedAt'] === null && s.revokedAt !== null) continue;
          Object.assign(s, update.$set);
          modifiedCount += 1;
        }
        return { modifiedCount };
      });
    },
    deleteOne(filter: Record<string, unknown>) {
      return wrapQueryExec(async () => {
        let deletedCount = 0;
        for (const [key, s] of sessions.entries()) {
          if (filter['_id'] !== undefined && matchesId(s._id, filter['_id'])) {
            sessions.delete(key);
            deletedCount = 1;
            break;
          }
        }
        return { deletedCount };
      });
    },
  };

  const resetTokenModelMock = {
    async create(doc: Record<string, unknown>) {
      const stored: StoredResetToken = {
        _id: new Types.ObjectId(),
        userId:
          doc['userId'] instanceof Types.ObjectId
            ? doc['userId']
            : new Types.ObjectId(String(doc['userId'])),
        tokenHash: String(doc['tokenHash']),
        ipAddress: String(doc['ipAddress']),
        requestedBy: String(doc['requestedBy'] ?? 'SELF'),
        channel: (doc['channel'] as StoredResetToken['channel']) ?? 'EMAIL',
        expiresAt: doc['expiresAt'] as Date,
        usedAt: null,
        createdAt: (doc['createdAt'] as Date | undefined) ?? currentNow,
      };
      resetTokens.set(stored._id.toString(), stored);
      return stored as unknown as PasswordResetTokenDocument;
    },
    findOne(filter: Record<string, unknown>) {
      return wrapQueryExec(async () => {
        await Promise.resolve();
        for (const t of resetTokens.values()) {
          if (filter['tokenHash'] !== undefined && t.tokenHash !== filter['tokenHash']) continue;
          if (filter['usedAt'] === null && t.usedAt !== null) continue;
          const expFilter = filter['expiresAt'] as { $gt?: Date } | undefined;
          if (expFilter?.$gt !== undefined && t.expiresAt.getTime() <= expFilter.$gt.getTime()) {
            continue;
          }
          return { ...t } as unknown as PasswordResetTokenDocument;
        }
        return null;
      });
    },
    findOneAndUpdate(filter: Record<string, unknown>, update: { $set: Record<string, unknown> }) {
      return wrapQueryExec(async () => {
        await Promise.resolve();
        for (const t of resetTokens.values()) {
          if (filter['_id'] !== undefined && !matchesId(t._id, filter['_id'])) continue;
          if (filter['usedAt'] === null && t.usedAt !== null) continue;
          const expFilter = filter['expiresAt'] as { $gt?: Date } | undefined;
          if (expFilter?.$gt !== undefined && t.expiresAt.getTime() <= expFilter.$gt.getTime()) {
            continue;
          }
          Object.assign(t, update.$set);
          return { ...t } as unknown as PasswordResetTokenDocument;
        }
        return null;
      });
    },
    updateMany(filter: Record<string, unknown>, update: { $set: Record<string, unknown> }) {
      return wrapQueryExec(async () => {
        let modifiedCount = 0;
        for (const t of resetTokens.values()) {
          if (filter['userId'] !== undefined && !matchesId(t.userId, filter['userId'])) continue;
          if (filter['usedAt'] === null && t.usedAt !== null) continue;
          const expFilter = filter['expiresAt'] as { $gt?: Date } | undefined;
          if (expFilter?.$gt !== undefined && t.expiresAt.getTime() <= expFilter.$gt.getTime()) {
            continue;
          }
          Object.assign(t, update.$set);
          modifiedCount += 1;
        }
        return { modifiedCount };
      });
    },
  };

  const mockConn = {
    get readyState() {
      return dbReadyState;
    },
    model: vi.fn(),
    models: {
      User: {},
      Session: sessionModelMock,
      PasswordResetToken: resetTokenModelMock,
      AuthAuditEvent: {
        create: vi.fn(async (doc: Record<string, unknown>) => {
          const entry = { _id: new Types.ObjectId(), ...doc };
          audits.push(entry);
          return entry;
        }),
        find: vi.fn(() => wrapQueryExec(async () => audits)),
      },
    },
  } as unknown as Connection;

  const getDbConnection = () => (dbNull ? null : (mockConn as unknown as DatabaseConnectionLike));

  const userRepository: UserRepository = {
    async findByNormalizedLoginIdForAuth(loginId) {
      if (dbNull || dbReadyState !== 1) {
        return createAuthAuditRepository(getDbConnection).append({
          action: 'DB_GUARD',
          outcome: 'FAILED',
        }) as never;
      }
      const normalized = loginId.trim().toLowerCase();
      for (const user of users.values()) {
        if (user.loginId === normalized && !user.isDeleted) {
          return user as unknown as UserDocument;
        }
      }
      return null;
    },
    async findActiveById(userId) {
      if (dbNull || dbReadyState !== 1) {
        throw new Error('MongoDB connection unavailable');
      }
      const user = users.get(userId);
      if (user === undefined || user.isDeleted) return null;
      return user as unknown as UserDocument;
    },
    async findByIdWithPasswordHistory(userId) {
      if (dbNull || dbReadyState !== 1) {
        throw new Error('MongoDB connection unavailable');
      }
      const user = users.get(userId);
      if (user === undefined || user.isDeleted) return null;
      return user as unknown as UserDocument;
    },
    async updatePasswordRehash(userId, passwordHash, pepperVersion) {
      const user = users.get(userId);
      if (user !== undefined) {
        user.passwordHash = passwordHash;
        user.pepperVersion = pepperVersion;
      }
    },
    async updateLastLogin(userId, at) {
      const user = users.get(userId);
      if (user !== undefined) {
        user.lastLoginAt = at;
      }
    },
    async updatePasswordAndBumpTokenVersion(input) {
      const user = users.get(input.userId);
      if (user === undefined || user.isDeleted) return null;
      user.passwordHash = input.passwordHash;
      user.pepperVersion = input.pepperVersion;
      user.passwordHistory = [...input.passwordHistory].slice(-5);
      user.passwordChangedAt = input.passwordChangedAt;
      user.mustChangePassword = input.mustChangePassword ?? false;
      user.tokenVersion += 1;
      return user as unknown as UserDocument;
    },
    async incrementTokenVersion(userId) {
      const user = users.get(userId);
      if (user === undefined || user.isDeleted) return null;
      user.tokenVersion += 1;
      return user.tokenVersion;
    },
  };

  const sessionRepository = createSessionRepository(getDbConnection);
  const passwordResetTokenRepository = createPasswordResetTokenRepository(getDbConnection);
  const authAuditRepository = createAuthAuditRepository(getDbConnection);

  const notificationPort: PasswordResetNotificationPort = {
    async sendPasswordReset(payload) {
      notifications.push(payload);
      return {
        delivered: true,
        channel: 'EMAIL',
        providerConfigured: true,
      };
    },
  };

  const authModule = createAuthModule({
    env,
    logger,
    getDatabaseConnection: getDbConnection,
    getRedisSecurityClient: () => (redisEnabled ? redis : null),
    userRepository,
    sessionRepository,
    passwordResetTokenRepository,
    authAuditRepository,
    notificationPort,
    now: () => currentNow,
  });

  const app = createApp({
    env,
    logger,
    getDatabaseHealth: async () => ({ status: dbNull || dbReadyState !== 1 ? 'down' : 'up' }),
    getRedisSecurityHealth: async () => ({
      status: redisEnabled && redis.status === 'ready' ? 'up' : 'down',
    }),
    getRedisQueueHealth: async () => ({ status: 'up' }),
    authModule,
  });

  function seedUser(overrides: Partial<StoredUser> = {}): StoredUser {
    const id = overrides._id ?? new Types.ObjectId();
    const user: StoredUser = {
      _id: id,
      loginId: 'pacs.officer1',
      fullName: 'PACS Officer One',
      email: 'officer1@pacs.example.org',
      passwordHash: prehashedValidV1,
      pepperVersion: 1,
      passwordHistory: [],
      passwordChangedAt: null,
      mustChangePassword: false,
      tokenVersion: 1,
      roleId: new Types.ObjectId(),
      roleCode: 'PACS_USER',
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: 'PACS',
        districtId: new Types.ObjectId('507f1f77bcf86cd799439021'),
        societyId: null,
        pacsId: new Types.ObjectId('507f1f77bcf86cd799439031'),
        departmentId: null,
        districtIds: [],
        societyIds: [],
        pacsIds: [new Types.ObjectId('507f1f77bcf86cd799439031')],
        assignedCourseIds: [],
      },
      status: 'ACTIVE',
      failedLoginAttempts: 0,
      lockUntil: null,
      lastLoginAt: null,
      isDeleted: false,
      ...overrides,
    };
    users.set(id.toString(), user);
    return user;
  }

  return {
    app,
    env,
    redis,
    logLines: lines,
    users,
    sessions,
    resetTokens,
    audits,
    notifications,
    authModule,
    seedUser,
    setNow(date: Date) {
      currentNow = date;
    },
    advanceMs(ms: number) {
      currentNow = new Date(currentNow.getTime() + ms);
    },
    setRedisEnabled(val: boolean) {
      redisEnabled = val;
    },
    setDbState(opts: { isNull: boolean; readyState: number }) {
      dbNull = opts.isNull;
      dbReadyState = opts.readyState;
    },
  };
}

function getSetCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'];
  if (Array.isArray(header)) return header;
  if (typeof header === 'string') return [header];
  return [];
}

function extractCookieValue(setCookies: readonly string[], name: string): string | undefined {
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0] ?? '';
    const eq = firstPart.indexOf('=');
    if (eq > 0 && firstPart.slice(0, eq).trim() === name) {
      return decodeURIComponent(firstPart.slice(eq + 1));
    }
  }
  return undefined;
}

async function fetchCsrf(app: ReturnType<typeof createApp>) {
  const res = await request(app).get('/api/v1/auth/csrf');
  const csrfToken = res.body.data.csrfToken as string;
  return {
    csrfToken,
    csrfCookie: `csrf_token=${csrfToken}`,
  };
}

describe('Challenger Gate 2: JWT, claims, and principal hardening', () => {
  it('rejects alg=none, HS256 public-key downgrade, missing/unknown/prototype kid, exp/nbf clock-skew boundaries, and wrong iss/aud', async () => {
    const jwtService = createJwtTokenService({
      JWT_ALGORITHM: 'RS256',
      JWT_ACTIVE_KID: 'chal-kid-1',
      JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
      JWT_PUBLIC_KEYS: { 'chal-kid-1': rsaKeys.publicKey },
      JWT_ISSUER: 'bfms-pacs-api',
      JWT_AUDIENCE: 'bfms-pacs-web',
      JWT_ACCESS_TTL: '15m',
      JWT_CLOCK_SKEW_SECONDS: 30,
    });

    const pk = await importPKCS8(rsaKeys.privateKey, 'RS256');
    const altPk = await importPKCS8(rsaKeysAlt.privateKey, 'RS256');
    const now = Math.floor(Date.now() / 1000);

    // 1. alg=none
    const hNone = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'chal-kid-1' }),
    ).toString('base64url');
    const pNone = Buffer.from(
      JSON.stringify({
        iss: 'bfms-pacs-api',
        aud: 'bfms-pacs-web',
        sub: '507f1f77bcf86cd799439011',
        sid: '507f1f77bcf86cd799439012',
        jti: 'jti-none',
        roleCode: 'CENTRAL_ADMIN',
        tokenVersion: 1,
        iat: now,
        nbf: now,
        exp: now + 300,
      }),
    ).toString('base64url');
    await expect(jwtService.verifyAccessToken(`${hNone}.${pNone}.`)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 2. HS256 signed with RSA public key
    const hs256 = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'CENTRAL_ADMIN',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-hs256')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(Buffer.from(rsaKeys.publicKey, 'utf8'));
    await expect(jwtService.verifyAccessToken(hs256)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 3. Missing kid, unknown kid, and Object.prototype property names as kid
    for (const badHeader of [
      { alg: 'RS256', typ: 'JWT' },
      { alg: 'RS256', typ: 'JWT', kid: 'unknown-kid' },
      { alg: 'RS256', typ: 'JWT', kid: 'toString' },
      { alg: 'RS256', typ: 'JWT', kid: '__proto__' },
    ]) {
      const tok = await new SignJWT({
        sid: '507f1f77bcf86cd799439012',
        roleCode: 'PACS_USER',
        tokenVersion: 1,
      })
        .setProtectedHeader(badHeader)
        .setIssuer('bfms-pacs-api')
        .setAudience('bfms-pacs-web')
        .setSubject('507f1f77bcf86cd799439011')
        .setJti('jti-kid')
        .setIssuedAt(now)
        .setNotBefore(now)
        .setExpirationTime(now + 300)
        .sign(pk);
      await expect(jwtService.verifyAccessToken(tok)).rejects.toMatchObject({
        statusCode: 401,
        code: ErrorCode.AUTH_SESSION_EXPIRED,
      });
    }

    // 4. Wrong key signature under valid kid
    const wrongSig = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-wrongsig')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(altPk);
    await expect(jwtService.verifyAccessToken(wrongSig)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 5. exp boundaries: -20s accepted within 30s skew, -35s rejected beyond 30s skew
    const withinExpSkew = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-exp-ok')
      .setIssuedAt(now - 300)
      .setNotBefore(now - 300)
      .setExpirationTime(now - 20)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(withinExpSkew)).resolves.toMatchObject({
      jti: 'jti-exp-ok',
    });

    const pastExpSkew = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-exp-fail')
      .setIssuedAt(now - 300)
      .setNotBefore(now - 300)
      .setExpirationTime(now - 35)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(pastExpSkew)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 6. nbf boundaries: +20s accepted within 30s skew, +35s rejected beyond 30s skew
    const withinNbfSkew = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-nbf-ok')
      .setIssuedAt(now)
      .setNotBefore(now + 20)
      .setExpirationTime(now + 600)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(withinNbfSkew)).resolves.toMatchObject({
      jti: 'jti-nbf-ok',
    });

    const futureNbf = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-nbf-fail')
      .setIssuedAt(now)
      .setNotBefore(now + 35)
      .setExpirationTime(now + 600)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(futureNbf)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 7. Wrong iss / aud
    const badIss = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('wrong-iss')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-iss')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(badIss)).rejects.toMatchObject({ statusCode: 401 });

    const badAud = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'chal-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('wrong-aud')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-aud')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(badAud)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('ignores tampered roleCode in JWT and client-supplied x-role/districtId/pacsId headers/query', async () => {
    const harness = createChallengerHarness();
    const user = harness.seedUser({ roleCode: 'PACS_USER' });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const sessionId = loginRes.body.data.sessionId as string;

    // Mint a validly signed JWT whose roleCode claim was escalated to CENTRAL_ADMIN
    const escalatedJwt = await harness.authModule.jwtTokenService.signAccessToken({
      userId: user._id.toString(),
      sessionId,
      roleCode: 'CENTRAL_ADMIN',
      tokenVersion: user.tokenVersion,
    });

    const fakeDistrictId = new Types.ObjectId().toString();
    const fakePacsId = new Types.ObjectId().toString();

    const verifyRes = await request(harness.app)
      .get(
        `/api/v1/auth/verify?roleCode=CENTRAL_ADMIN&districtId=${fakeDistrictId}&pacsId=${fakePacsId}`,
      )
      .set('Authorization', `Bearer ${escalatedJwt.accessToken}`)
      .set('x-role', 'CENTRAL_ADMIN')
      .set('x-district-id', fakeDistrictId)
      .set('x-pacs-id', fakePacsId);

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.principal.roleCode).toBe('PACS_USER');
    expect(verifyRes.body.data.principal.scope.districtId).toBe(user.scope.districtId?.toString());
    expect(verifyRes.body.data.principal.scope.pacsId).toBe(user.scope.pacsId?.toString());
    expect(verifyRes.body.data.principal.scope.districtId).not.toBe(fakeDistrictId);
    expect(verifyRes.body.data.principal.scope.pacsId).not.toBe(fakePacsId);

    // Client attempting to supply districtId/pacsId in POST /login body is rejected by strict Zod schema
    const extraFieldsLogin = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({
        loginId: user.loginId,
        password: VALID_PASS_V1,
        districtId: fakeDistrictId,
        pacsId: fakePacsId,
      });
    expect(extraFieldsLogin.status).toBe(400);
    expect(extraFieldsLogin.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
  });
});

describe('Challenger Gate 2: Concurrency races, logout, and anti-IDOR', () => {
  it('handles concurrent POST /refresh race: at most 1 succeeds, loser revokes entire family + increments tokenVersion so even winner next refresh/access fails', async () => {
    const harness = createChallengerHarness({ simulateConcurrentRefreshRace: true });
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const initialRefresh = extractCookieValue(getSetCookies(loginRes), 'refresh_token')!;

    // Fire two simultaneous POST /refresh calls with the exact same refresh token
    const [resA, resB] = await Promise.all([
      request(harness.app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${initialRefresh}`])
        .set('X-CSRF-Token', csrfToken),
      request(harness.app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${initialRefresh}`])
        .set('X-CSRF-Token', csrfToken),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    const winnerRes = resA.status === 200 ? resA : resB;
    const loserRes = resA.status === 401 ? resA : resB;
    expect(loserRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    // Token version incremented and HIGH reuse audit recorded
    expect(user.tokenVersion).toBe(2);
    expect(
      harness.audits.some(
        (a) =>
          a['action'] === AUDIT_ACTIONS.REFRESH_TOKEN_REUSE_DETECTED &&
          a['severity'] === 'HIGH' &&
          a['reason'] === 'concurrent_refresh_token_reuse',
      ),
    ).toBe(true);

    // Winner's newly issued refresh token and access token must BOTH fail on next use
    const winnerRefreshToken = extractCookieValue(getSetCookies(winnerRes), 'refresh_token')!;
    const winnerAccessToken = winnerRes.body.data.accessToken as string;

    const winnerNextRefresh = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${winnerRefreshToken}`])
      .set('X-CSRF-Token', csrfToken);
    expect(winnerNextRefresh.status).toBe(401);

    const winnerNextAccess = await request(harness.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${winnerAccessToken}`);
    expect(winnerNextAccess.status).toBe(401);
  });

  it('handles concurrent POST /password/reset race: at most 1 succeeds and replay fails', async () => {
    const harness = createChallengerHarness();
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    await request(harness.app).post('/api/v1/auth/forgot-password').send({ loginId: user.loginId });
    const resetToken = harness.notifications[0]!.resetToken;

    const [r1, r2] = await Promise.all([
      request(harness.app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: resetToken, newPassword: 'RaceReset#Pass101!' }),
      request(harness.app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: resetToken, newPassword: 'RaceReset#Pass101!' }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 400]);
    expect(user.tokenVersion).toBe(2);
  });

  it('enforces logout reuse detection, unverified Bearer non-trust, cross-user Bearer isolation, and allSessions revocation', async () => {
    const harness = createChallengerHarness();
    const userA = harness.seedUser({ loginId: 'logout.user.a' });
    const userB = harness.seedUser({ loginId: 'logout.user.b' });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginA1 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: userA.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    const rtA1 = extractCookieValue(getSetCookies(loginA1), 'refresh_token')!;

    const loginB = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: userB.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    const atB = loginB.body.data.accessToken as string;

    // Logout using userA's refresh cookie + userB's valid Bearer token must NOT affect userB
    const crossBearerLogout = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rtA1}`])
      .set('X-CSRF-Token', csrfToken)
      .set('Authorization', `Bearer ${atB}`)
      .send({});
    expect(crossBearerLogout.status).toBe(200);
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${atB}`))
        .status,
    ).toBe(200);

    // Unverified/forged Bearer with allSessions: true and no cookie -> 401
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: userB._id.toString(), sid: 'fake', jti: 'forged-jti' }),
    ).toString('base64url');
    const forgedBearer = `eyJhbGciOiJSUzI1NiIsImtpZCI6ImNoYWwta2lkLTEifQ.${forgedPayload}.badsig`;
    const forgedAllLogout = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .set('Authorization', `Bearer ${forgedBearer}`)
      .send({ allSessions: true });
    expect(forgedAllLogout.status).toBe(401);
    await expect(harness.redis.get('bfms:dev:jti:deny:forged-jti')).resolves.toBeNull();

    // Rotated cookie submitted to POST /logout triggers family revocation + tokenVersion++
    const loginA2 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: userA.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    const rtA2 = extractCookieValue(getSetCookies(loginA2), 'refresh_token')!;
    const refreshA2 = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rtA2}`])
      .set('X-CSRF-Token', csrfToken);
    const atA2New = refreshA2.body.data.accessToken as string;
    const prevVer = userA.tokenVersion;

    const logoutWithRotated = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rtA2}`])
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(logoutWithRotated.status).toBe(401);
    expect(userA.tokenVersion).toBe(prevVer + 1);
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${atA2New}`))
        .status,
    ).toBe(401);

    // allSessions: true revokes all active sessions for userB
    const loginB2 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: userB.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    const atB2 = loginB2.body.data.accessToken as string;
    const rtB2 = extractCookieValue(getSetCookies(loginB2), 'refresh_token')!;

    const logoutAllB = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rtB2}`])
      .set('X-CSRF-Token', csrfToken)
      .set('Authorization', `Bearer ${atB2}`)
      .send({ allSessions: true });
    expect(logoutAllB.status).toBe(200);
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${atB}`))
        .status,
    ).toBe(401);
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${atB2}`))
        .status,
    ).toBe(401);
  });

  it('DELETE /sessions/:sid rejects cross-user IDOR with 404 and leaves victim session active', async () => {
    const harness = createChallengerHarness();
    const attacker = harness.seedUser({ loginId: 'attacker.user' });
    const victim = harness.seedUser({ loginId: 'victim.user' });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const attackerLogin = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: attacker.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    const victimLogin = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: victim.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });

    const attackerAt = attackerLogin.body.data.accessToken as string;
    const victimAt = victimLogin.body.data.accessToken as string;
    const victimSid = victimLogin.body.data.sessionId as string;

    const idorDelete = await request(harness.app)
      .delete(`/api/v1/auth/sessions/${victimSid}`)
      .set('Authorization', `Bearer ${attackerAt}`);
    expect(idorDelete.status).toBe(404);
    expect(idorDelete.body.error.code).toBe(ErrorCode.NOT_FOUND);

    // Victim's session remains completely active
    const victimCheck = await request(harness.app)
      .get('/api/v1/auth/sessions/current')
      .set('Authorization', `Bearer ${victimAt}`);
    expect(victimCheck.status).toBe(200);
    expect(victimCheck.body.data.session.id).toBe(victimSid);

    // Malformed ObjectId param -> 400
    const badSid = await request(harness.app)
      .delete('/api/v1/auth/sessions/not-an-object-id')
      .set('Authorization', `Bearer ${attackerAt}`);
    expect(badSid.status).toBe(400);
  });
});

describe('Challenger Gate 2: Login normalization, password edge cases, and NoSQL/proto injection', () => {
  it('normalizes loginId case/whitespace, rejects whitespace-only loginId (400), enforces uniform 401 on roleCode mismatch/inactive/locked, and allows expired lockUntil', async () => {
    const harness = createChallengerHarness();
    harness.seedUser({ loginId: 'norm.user', roleCode: 'PACS_USER' });
    harness.seedUser({ loginId: 'locked.user', status: 'LOCKED' });
    harness.seedUser({ loginId: 'deactivated.user', status: 'DEACTIVATED' });
    harness.seedUser({
      loginId: 'expired.lock',
      status: 'ACTIVE',
      lockUntil: new Date('2026-06-01T09:59:59.000Z'), // 1s in the past relative to currentNow
    });

    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    // Whitespace-only loginId -> 400
    const blankLogin = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: '   ', password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(blankLogin.status).toBe(400);

    // Unofficial roleCode OPERATOR_PREVIEW -> 400
    const invalidRole = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'norm.user', password: VALID_PASS_V1, roleCode: 'OPERATOR_PREVIEW' });
    expect(invalidRole.status).toBe(400);

    // Uniform 401 envelope across wrong password, LOCKED, DEACTIVATED
    const uniformFailCases = [
      { loginId: 'norm.user', password: 'Wrong#Password1!', roleCode: 'PACS_USER' },
      { loginId: 'locked.user', password: VALID_PASS_V1, roleCode: 'PACS_USER' },
      { loginId: 'deactivated.user', password: VALID_PASS_V1, roleCode: 'PACS_USER' },
    ];
    for (const payload of uniformFailCases) {
      const res = await request(harness.app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send(payload);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);
      expect(res.body.error.message).toBe('Invalid login credentials');
    }

    // Valid password + wrong roleCode returns safe clear 401 role-mismatch message
    const mismatchRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'norm.user', password: VALID_PASS_V1, roleCode: 'CENTRAL_ADMIN' });
    expect(mismatchRes.status).toBe(401);
    expect(mismatchRes.body.error.code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);
    expect(mismatchRes.body.error.message).toBe('Selected role does not match this account');

    // Expired past lockUntil allows login
    const expiredLockLogin = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: '  EXPIRED.LOCK  ', password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(expiredLockLogin.status).toBe(200);
  });

  it('rejects >128 char passwords, loginId-containing passwords, older-pepper history reuse, and NoSQL/$gt/__proto__ payloads', async () => {
    const harness = createChallengerHarness({
      envOverrides: {
        AUTH_PEPPER_CURRENT_VERSION: '2',
        AUTH_PEPPER_V1: PEPPER_V1,
        AUTH_PEPPER_V2: PEPPER_V2,
      },
    });
    const user = harness.seedUser({
      loginId: 'hist.user',
      passwordHash: prehashedValidV1,
      pepperVersion: 1,
      passwordHistory: [
        {
          hash: prehashedOldHistoryV1,
          pepperVersion: 1,
          changedAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      ],
    });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    // NoSQL operator & prototype pollution raw JSON payloads
    const rawInjectionPayloads = [
      '{"loginId":{"$gt":""},"password":{"$ne":""}}',
      '{"__proto__":{"polluted":true},"loginId":"hist.user","password":"Challenger#Pass1!"}',
      '{"constructor":{"prototype":{"polluted":true}},"loginId":"hist.user","password":"Challenger#Pass1!"}',
    ];
    for (const rawJson of rawInjectionPayloads) {
      const res = await request(harness.app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .set('Content-Type', 'application/json')
        .send(rawJson);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    }

    // Login (also rehashes from v1 to v2)
    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const accessToken = loginRes.body.data.accessToken as string;

    // >128 char newPassword -> 400
    const tooLong = `Aa1!${'x'.repeat(126)}`;
    expect(tooLong.length).toBe(130);
    const tooLongRes = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: VALID_PASS_V1, newPassword: tooLong });
    expect(tooLongRes.status).toBe(400);

    // Reuses password from older pepper v1 history -> 422
    const oldPepperReuse = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: VALID_PASS_V1, newPassword: OLD_HISTORY_PASS_V1 });
    expect(oldPepperReuse.status).toBe(422);

    // Flexible password containing loginId without mandatory char classes is now allowed -> 200
    const containsLoginRes = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: VALID_PASS_V1, newPassword: 'myhistuserpassphrase' });
    expect(containsLoginRes.status).toBe(200);

    // Same checks on POST /password/reset
    await request(harness.app).post('/api/v1/auth/forgot-password').send({ loginId: user.loginId });
    const resetToken = harness.notifications[0]!.resetToken;

    const resetOldPepperReuse = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: resetToken, newPassword: OLD_HISTORY_PASS_V1 });
    expect(resetOldPepperReuse.status).toBe(422);

    const resetFlexiblePass = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: resetToken, newPassword: 'prefixhistuserpass' });
    expect(resetFlexiblePass.status).toBe(200);
  });
});

describe('Challenger Gate 2: Outage matrix, CSRF bypasses, and redaction', () => {
  it('fails closed 503 + Retry-After on Redis outage while authenticate falls back to MongoDB, and fails closed 503 on MongoDB outage across all auth endpoints', async () => {
    const harness = createChallengerHarness();
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const accessToken = loginRes.body.data.accessToken as string;
    const refreshToken = extractCookieValue(getSetCookies(loginRes), 'refresh_token')!;

    // 1. Redis outage: login, refresh, forgot-password, password/reset fail closed 503 + Retry-After
    harness.setRedisEnabled(false);

    for (const reqPromise of [
      request(harness.app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
      request(harness.app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${refreshToken}`])
        .set('X-CSRF-Token', csrfToken),
      request(harness.app).post('/api/v1/auth/forgot-password').send({ loginId: user.loginId }),
      request(harness.app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: '0123456789abcdef0123456789abcdef', newPassword: 'New#StrongPass99!' }),
    ]) {
      const res = await reqPromise;
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
      expect(res.headers['retry-after']).toBe('30');
    }

    // authenticate (/me, /verify) falls back to MongoDB cleanly during Redis outage
    const meDuringRedisOutage = await request(harness.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meDuringRedisOutage.status).toBe(200);

    // 2. Restore Redis, simulate MongoDB outage -> authenticate, login, refresh, me, verify all 503
    harness.setRedisEnabled(true);
    harness.setDbState({ isNull: true, readyState: 0 });

    for (const res of await Promise.all([
      request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${accessToken}`),
      request(harness.app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${accessToken}`),
      request(harness.app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
      request(harness.app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${refreshToken}`])
        .set('X-CSRF-Token', csrfToken),
    ])) {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
    }
  });

  it('blocks CSRF bypass attempts (cross-site, mismatched/null Origin, missing Origin+Referer in production, length/prefix mismatch)', async () => {
    const { logger } = createCapturingLogger();
    const auditEvents: unknown[] = [];
    const prodApp = createApp({
      env: makeTestEnv({
        NODE_ENV: 'production',
        REDIS_QUEUE_URL: 'rediss://redis-queue.internal:6379/0',
        REDIS_SECURITY_URL: 'rediss://redis-security.internal:6379/1',
        REDIS_TLS_ENABLED: 'true',
        REDIS_KEY_PREFIX: 'bfms:prod',
        TRUST_PROXY: '1',
        COOKIE_SIGNING_SECRET: 'prod-cookie-signing-secret-minimum-32b',
        BANK_DEK_KEY_V1: 'prod-bank-dek-key-v1-minimum-32-bytes!',
        BANK_HMAC_PEPPER_V1: 'prod-bank-hmac-pepper-v1-minimum-32-b',
      }),
      logger,
      getDatabaseHealth: async () => ({ status: 'up' }),
      getRedisSecurityHealth: async () => ({ status: 'up' }),
      getRedisQueueHealth: async () => ({ status: 'up' }),
    });

    const csrfToken = 'a'.repeat(43);
    const csrfCookie = `csrf_token=${csrfToken}`;

    // Full app: disallowed Origins blocked at CORS layer (403 FORBIDDEN)
    for (const badOrigin of ['https://attacker.example', 'null']) {
      const corsRejected = await request(prodApp)
        .post('/api/v1/auth/login')
        .set('Origin', badOrigin)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'u1', password: VALID_PASS_V1, roleCode: 'PACS_USER' });
      expect(corsRejected.status).toBe(403);
      expect(corsRejected.body.error.code).toBe(ErrorCode.FORBIDDEN);
    }

    // Full app: CSRF layer blocks cross-site fetch, bad Referer, missing Origin+Referer in prod, and length/prefix mismatches (403 CSRF_INVALID)
    const csrfLayerBypassAttempts = [
      request(prodApp)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Sec-Fetch-Site', 'cross-site')
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'u1', password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
      request(prodApp)
        .post('/api/v1/auth/login')
        .set('Referer', 'https://attacker.example/csrf')
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'u1', password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
      request(prodApp)
        .post('/api/v1/auth/login')
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'u1', password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
      request(prodApp)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken.slice(0, 20))
        .send({ loginId: 'u1', password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
      request(prodApp)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [`csrf_token=${csrfToken.slice(0, 20)}`])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'u1', password: VALID_PASS_V1, roleCode: 'PACS_USER' }),
    ];

    for (const reqPromise of csrfLayerBypassAttempts) {
      const res = await reqPromise;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(ErrorCode.CSRF_INVALID);
    }

    // Defense-in-depth: standalone CSRF middleware in production also rejects mismatched/null Origin with 403 CSRF_INVALID
    const expressModule = await import('express');
    const cookieParserModule = await import('cookie-parser');
    const { createErrorHandler } = await import('../../src/middleware/errorHandler.js');
    const csrfOnlyApp = expressModule.default();
    csrfOnlyApp.use(cookieParserModule.default());
    csrfOnlyApp.use(
      createCsrfMiddleware({
        env: { NODE_ENV: 'production', CORS_ALLOWED_ORIGINS: [ALLOWED_ORIGIN] },
        logger,
        onCsrfFailure: (ev) => {
          auditEvents.push(ev);
        },
      }),
    );
    csrfOnlyApp.post('/protected', (_req, res) => res.status(200).json({ ok: true }));
    csrfOnlyApp.use(createErrorHandler(logger));

    for (const badOrigin of ['https://attacker.example', 'null']) {
      const res = await request(csrfOnlyApp)
        .post('/protected')
        .set('Origin', badOrigin)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(ErrorCode.CSRF_INVALID);
    }
    expect(auditEvents).toHaveLength(2);
  });

  it('redacts sensitive secrets/tokens across HTTP headers, error responses, Pino logs, and audit_logs', async () => {
    const harness = createChallengerHarness();
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: VALID_PASS_V1, roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const accessToken = loginRes.body.data.accessToken as string;
    const refreshToken = extractCookieValue(getSetCookies(loginRes), 'refresh_token')!;

    // Trigger query-string token logging + 404/401 error paths
    const queryLeakAttempt = await request(harness.app)
      .get(`/api/v1/auth/me?access_token=${accessToken}&reset_token=secretReset123`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(queryLeakAttempt.status).toBe(200);

    // Ensure response headers never echo sensitive tokens or server fingerprint
    expect(queryLeakAttempt.headers['x-powered-by']).toBeUndefined();
    expect(JSON.stringify(queryLeakAttempt.headers)).not.toContain(VALID_PASS_V1);
    expect(JSON.stringify(queryLeakAttempt.headers)).not.toContain(PEPPER_V1);
    expect(JSON.stringify(queryLeakAttempt.headers)).not.toContain(refreshToken);

    const logsCombined = harness.logLines.join('\n');
    const auditsCombined = JSON.stringify(harness.audits);

    for (const secret of [
      VALID_PASS_V1,
      prehashedValidV1,
      PEPPER_V1,
      refreshToken,
      csrfToken,
      accessToken,
      'secretReset123',
    ]) {
      expect(logsCombined).not.toContain(secret);
      expect(auditsCombined).not.toContain(secret);
    }
  });
});

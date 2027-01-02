/**
 * Supertest HTTP black-box acceptance tests for `/api/v1/auth/*` routes via `createApp(...)`.
 *
 * Note: Uses in-memory mocked Mongoose repositories and an in-memory mocked Redis client;
 * NOT a live MongoDB or live Redis integration test.
 */
import { generateKeyPairSync } from 'node:crypto';
import { Types, type Connection } from 'mongoose';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { createLogger } from '../../src/config/logger.js';
import { AUDIT_ACTIONS, SESSION_REVOKE_REASONS } from '../../src/modules/auth/constants.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import { hashOpaqueToken } from '../../src/modules/auth/crypto/tokens.js';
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
import type { PasswordResetTokenRepository } from '../../src/modules/auth/repositories/passwordResetToken.repository.js';
import type {
  RotateSessionResult,
  SessionRepository,
} from '../../src/modules/auth/repositories/session.repository.js';
import type { UserRepository } from '../../src/modules/auth/repositories/user.repository.js';
import { createApp } from '../../src/app.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type {
  OfficialRole,
  PasswordHistoryEntry,
  UserScope,
  UserStatus,
} from '../../src/types/auth.js';
import type { EnvConfig } from '../../src/types/env.js';

const PEPPER_V1 = 'pacs-route-test-pepper-v1-secret-material-32-bytes';
const PEPPER_V2 = 'pacs-route-test-pepper-v2-secret-material-32-bytes';
const ALLOWED_ORIGIN = 'https://pacs.example.org';

const rsaKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

let prehashedV1 = '';
let prehashedOldHistory = '';

beforeAll(async () => {
  const hasherV1 = createPasswordHasher({
    AUTH_PEPPER_CURRENT_VERSION: 1,
    AUTH_PEPPERS: { 1: PEPPER_V1 },
    AUTH_ARGON2_SALT_LENGTH: 16,
  });
  [prehashedV1, prehashedOldHistory] = await Promise.all([
    hasherV1.hashPassword('Valid#PacsPass1!').then((r) => r.hash),
    hasherV1.hashPassword('OldHist#Pass99!').then((r) => r.hash),
  ]);
});

class MockSecurityRedis implements SecurityRedisCommands {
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
    throw new Error('Unsupported numkeys');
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
    LOG_LEVEL: 'silent',
    AUTH_PEPPER_CURRENT_VERSION: '1',
    AUTH_PEPPER_V1: PEPPER_V1,
    AUTH_PEPPER_V2: PEPPER_V2,
    JWT_ALGORITHM: 'RS256',
    JWT_ACTIVE_KID: 'route-kid-1',
    JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'route-kid-1': rsaKeys.publicKey }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    SESSION_ABSOLUTE_TTL: '8h',
    SESSION_INACTIVITY_TIMEOUT_MINUTES: '30',
    PASSWORD_RESET_TTL_MINUTES: '30',
    COOKIE_SECURE: 'true',
    ...overrides,
  });
}

function createAuthRoutesHarness(envOverrides: Record<string, string | undefined> = {}) {
  let currentNow = new Date('2026-06-01T10:00:00.000Z');
  const env = makeTestEnv(envOverrides);
  const redis = new MockSecurityRedis();

  const users = new Map<string, StoredUser>();
  const sessions = new Map<string, StoredSession>();
  const resetTokens = new Map<string, StoredResetToken>();
  const audits: Record<string, unknown>[] = [];
  const deliveredNotifications: PasswordResetNotificationPayload[] = [];
  let notificationShouldThrow = false;

  const auditConn = {
    readyState: 1,
    model: vi.fn(),
    models: {
      User: {},
      Session: {},
      PasswordResetToken: {},
      AuthAuditEvent: {
        create: vi.fn(async (doc: Record<string, unknown>) => {
          const entry = { _id: new Types.ObjectId(), ...doc };
          audits.push(entry);
          return entry;
        }),
        find: vi.fn(() => {
          const chain = {
            sort: () => chain,
            limit: () => chain,
            exec: async () => audits,
          };
          return chain;
        }),
      },
    },
  } as unknown as Connection;

  const authAuditRepository = createAuthAuditRepository(() => auditConn);

  const userRepository: UserRepository = {
    async findByNormalizedLoginIdForAuth(loginId) {
      const normalized = loginId.trim().toLowerCase();
      for (const user of users.values()) {
        if (user.loginId === normalized && !user.isDeleted) {
          return user as unknown as UserDocument;
        }
      }
      return null;
    },
    async findActiveById(userId) {
      const user = users.get(userId);
      if (user === undefined || user.isDeleted) return null;
      return user as unknown as UserDocument;
    },
    async findByIdWithPasswordHistory(userId) {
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

  const sessionRepository: SessionRepository = {
    async createSession(input) {
      const doc: StoredSession = {
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(input.userId),
        refreshTokenHash: input.refreshTokenHash,
        tokenFamilyId: input.tokenFamilyId,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        createdAt: input.now ?? currentNow,
        lastActivityAt: input.now ?? currentNow,
        expiresAt: input.expiresAt,
        revokedAt: null,
        revokedReason: null,
        replacedBySessionId: null,
      };
      sessions.set(doc._id.toString(), doc);
      return doc as unknown as SessionDocument;
    },
    async findByRefreshTokenHash(hash) {
      for (const s of sessions.values()) {
        if (s.refreshTokenHash === hash) return s as unknown as SessionDocument;
      }
      return null;
    },
    async findById(sessionId) {
      return (sessions.get(sessionId) ?? null) as unknown as SessionDocument | null;
    },
    async findActiveById(sessionId, now = currentNow) {
      const s = sessions.get(sessionId);
      if (s === undefined || s.revokedAt !== null || s.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      return s as unknown as SessionDocument;
    },
    async listActiveByUserId(userId, now, currentSessionId) {
      return [...sessions.values()]
        .filter(
          (s) =>
            s.userId.toString() === userId &&
            s.revokedAt === null &&
            s.expiresAt.getTime() > now.getTime(),
        )
        .map((s) => ({
          id: s._id.toString(),
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          createdAt: s.createdAt.toISOString(),
          lastActivityAt: s.lastActivityAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          isCurrent: currentSessionId !== undefined && s._id.toString() === currentSessionId,
        }));
    },
    async rotateSessionAtomic(input): Promise<RotateSessionResult> {
      let parent: StoredSession | undefined;
      for (const s of sessions.values()) {
        if (s.refreshTokenHash === input.parentRefreshTokenHash) {
          parent = s;
          break;
        }
      }
      if (parent === undefined) return { status: 'NOT_FOUND' };
      if (parent.revokedAt !== null) {
        for (const s of sessions.values()) {
          if (s.tokenFamilyId === parent.tokenFamilyId && s.revokedAt === null) {
            s.revokedAt = input.now;
            s.revokedReason = SESSION_REVOKE_REASONS.TOKEN_REUSE_DETECTED;
          }
        }
        return {
          status: 'REUSE_DETECTED',
          reason: 'ALREADY_REVOKED',
          session: parent as unknown as SessionDocument,
          tokenFamilyId: parent.tokenFamilyId,
          userId: parent.userId.toString(),
        };
      }
      if (parent.expiresAt.getTime() <= input.now.getTime()) {
        parent.revokedAt = input.now;
        parent.revokedReason = SESSION_REVOKE_REASONS.SESSION_EXPIRED;
        return { status: 'EXPIRED', session: parent as unknown as SessionDocument };
      }
      const child: StoredSession = {
        _id: new Types.ObjectId(),
        userId: parent.userId,
        refreshTokenHash: input.newRefreshTokenHash,
        tokenFamilyId: parent.tokenFamilyId,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        createdAt: input.now,
        lastActivityAt: input.now,
        expiresAt: parent.expiresAt,
        revokedAt: null,
        revokedReason: null,
        replacedBySessionId: null,
      };
      sessions.set(child._id.toString(), child);
      parent.revokedAt = input.now;
      parent.revokedReason = SESSION_REVOKE_REASONS.ROTATED;
      parent.replacedBySessionId = child._id;
      return {
        status: 'ROTATED',
        parentSession: parent as unknown as SessionDocument,
        newSession: child as unknown as SessionDocument,
      };
    },
    async revokeById(sessionId, reason, now) {
      const s = sessions.get(sessionId);
      if (s === undefined || s.revokedAt !== null) return false;
      s.revokedAt = now;
      s.revokedReason = reason;
      return true;
    },
    async revokeOwnedById(sessionId, userId, reason, now) {
      const s = sessions.get(sessionId);
      if (s === undefined || s.userId.toString() !== userId || s.revokedAt !== null) return false;
      s.revokedAt = now;
      s.revokedReason = reason;
      return true;
    },
    async revokeFamily(tokenFamilyId, reason, now) {
      let count = 0;
      for (const s of sessions.values()) {
        if (s.tokenFamilyId === tokenFamilyId && s.revokedAt === null) {
          s.revokedAt = now;
          s.revokedReason = reason;
          count += 1;
        }
      }
      return count;
    },
    async revokeAllByUserId(userId, reason, now) {
      let count = 0;
      for (const s of sessions.values()) {
        if (s.userId.toString() === userId && s.revokedAt === null) {
          s.revokedAt = now;
          s.revokedReason = reason;
          count += 1;
        }
      }
      return count;
    },
    async touchLastActivity(sessionId, at) {
      const s = sessions.get(sessionId);
      if (s !== undefined && s.revokedAt === null) {
        s.lastActivityAt = at;
      }
    },
  };

  const passwordResetTokenRepository: PasswordResetTokenRepository = {
    async invalidateUnusedForUser(userId, now) {
      let count = 0;
      for (const t of resetTokens.values()) {
        if (t.userId.toString() === userId && t.usedAt === null && t.expiresAt > now) {
          t.expiresAt = now;
          count += 1;
        }
      }
      return count;
    },
    async createToken(input) {
      const doc: StoredResetToken = {
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(input.userId),
        tokenHash: input.tokenHash,
        ipAddress: input.ipAddress,
        requestedBy: input.requestedBy ?? 'SELF',
        channel: input.channel ?? 'EMAIL',
        expiresAt: input.expiresAt,
        usedAt: null,
        createdAt: input.createdAt ?? currentNow,
      };
      resetTokens.set(doc._id.toString(), doc);
      return doc as unknown as PasswordResetTokenDocument;
    },
    async findActiveByTokenHash(tokenHash, now) {
      for (const t of resetTokens.values()) {
        if (t.tokenHash === tokenHash && t.usedAt === null && t.expiresAt > now) {
          return t as unknown as PasswordResetTokenDocument;
        }
      }
      return null;
    },
    async consumeSingleUseAtomic(tokenId, now) {
      const t = resetTokens.get(tokenId);
      if (t === undefined || t.usedAt !== null || t.expiresAt <= now) {
        return null;
      }
      t.usedAt = now;
      return t as unknown as PasswordResetTokenDocument;
    },
  };

  const notificationPort: PasswordResetNotificationPort = {
    async sendPasswordReset(payload) {
      if (notificationShouldThrow) {
        throw new Error('SMTP provider timeout');
      }
      deliveredNotifications.push(payload);
      return {
        delivered: payload.email !== undefined,
        channel: payload.email !== undefined ? 'EMAIL' : 'COPY_ONCE_FALLBACK',
        providerConfigured: payload.email !== undefined,
      };
    },
  };

  const authModule = createAuthModule({
    env,
    logger: silentLogger,
    getDatabaseConnection: () => auditConn,
    getRedisSecurityClient: () => redis,
    userRepository,
    sessionRepository,
    passwordResetTokenRepository,
    authAuditRepository,
    notificationPort,
    now: () => currentNow,
  });

  const app = createApp({
    env,
    logger: silentLogger,
    getDatabaseHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getRedisSecurityHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
    authModule,
  });

  function seedUser(overrides: Partial<StoredUser> = {}): StoredUser {
    const id = overrides._id ?? new Types.ObjectId();
    const user: StoredUser = {
      _id: id,
      loginId: 'pacs.officer1',
      fullName: 'PACS Officer One',
      email: 'officer1@pacs.example.org',
      passwordHash: prehashedV1,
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
    redis,
    users,
    sessions,
    resetTokens,
    audits,
    deliveredNotifications,
    setNow(date: Date) {
      currentNow = date;
    },
    advanceMs(ms: number) {
      currentNow = new Date(currentNow.getTime() + ms);
    },
    setNotificationShouldThrow(val: boolean) {
      notificationShouldThrow = val;
    },
    seedUser,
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

function findCookieLine(setCookies: readonly string[], name: string): string | undefined {
  return setCookies.find((line) => line.startsWith(`${name}=`));
}

async function fetchCsrf(app: ReturnType<typeof createApp>) {
  const res = await request(app).get('/api/v1/auth/csrf');
  const setCookies = getSetCookies(res);
  const csrfToken = res.body.data.csrfToken as string;
  return {
    res,
    csrfToken,
    csrfCookie: `csrf_token=${csrfToken}`,
    setCookies,
  };
}

describe('HTTP /api/v1/auth/* routes (black-box Supertest)', () => {
  it('GET /csrf issues HttpOnly Strict Secure cookie and cache-control no-store', async () => {
    const { app } = createAuthRoutesHarness();
    const { res, csrfToken, setCookies } = await fetchCsrf(app);

    expect(res.status).toBe(200);
    expect(csrfToken.length).toBeGreaterThanOrEqual(32);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['pragma']).toBe('no-cache');

    const csrfCookieLine = findCookieLine(setCookies, 'csrf_token');
    expect(csrfCookieLine).toBeDefined();
    expect(csrfCookieLine).toContain('HttpOnly');
    expect(csrfCookieLine).toContain('SameSite=Strict');
    expect(csrfCookieLine).toContain('Secure');
    expect(csrfCookieLine).toContain('Path=/');
  });

  it('POST /login normalizes loginId, sets 8h refresh cookie, redacts user fields, and returns uniform 401 on invalid/inactive/role-mismatch without mutating User lock fields', async () => {
    const harness = createAuthRoutesHarness();
    const activeUser = harness.seedUser();
    const lockedUser = harness.seedUser({
      loginId: 'locked.user',
      status: 'LOCKED',
    });
    const deactivatedUser = harness.seedUser({
      loginId: 'deactivated.user',
      status: 'DEACTIVATED',
    });
    const timedLockUser = harness.seedUser({
      loginId: 'timelocked.user',
      lockUntil: new Date('2026-06-01T12:00:00.000Z'),
    });
    const deletedUser = harness.seedUser({
      loginId: 'deleted.user',
      isDeleted: true,
    });

    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    // Missing roleCode must be rejected with 400 VALIDATION_ERROR
    const missingRoleRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'pacs.officer1', password: 'Valid#PacsPass1!' });
    expect(missingRoleRes.status).toBe(400);
    expect(missingRoleRes.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);

    // Negative cases: wrong password, unknown loginId, LOCKED, DEACTIVATED, lockUntil>now, deleted, roleCode mismatch
    const negativePayloads = [
      { loginId: 'pacs.officer1', password: 'Wrong#Password1!', roleCode: 'PACS_USER' },
      { loginId: 'nonexistent.user', password: 'Wrong#Password1!', roleCode: 'PACS_USER' },
      { loginId: lockedUser.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' },
      { loginId: deactivatedUser.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' },
      { loginId: timedLockUser.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' },
      { loginId: deletedUser.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' },
      { loginId: activeUser.loginId, password: 'Valid#PacsPass1!', roleCode: 'CENTRAL_ADMIN' },
    ];

    for (const payload of negativePayloads) {
      const failRes = await request(harness.app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send(payload);
      expect(failRes.status).toBe(401);
      expect(failRes.body.error.code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }

    // Verify User.failedLoginAttempts and User.lockUntil were NEVER mutated on failed logins
    expect(activeUser.failedLoginAttempts).toBe(0);
    expect(activeUser.lockUntil).toBeNull();

    // Valid login with mixed-case/whitespace loginId + matching optional roleCode
    const okRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({
        loginId: '  PACS.Officer1 ',
        password: 'Valid#PacsPass1!',
        roleCode: 'PACS_USER',
      });

    expect(okRes.status).toBe(200);
    expect(okRes.headers['cache-control']).toBe('no-store');
    expect(okRes.body.data.tokenType).toBe('Bearer');
    expect(okRes.body.data.expiresIn).toBe(900);
    expect(typeof okRes.body.data.accessToken).toBe('string');
    expect(typeof okRes.body.data.sessionId).toBe('string');
    expect(okRes.body.data.user).toMatchObject({
      loginId: 'pacs.officer1',
      roleCode: 'PACS_USER',
      status: 'ACTIVE',
    });
    expect(okRes.body.data.user.passwordHash).toBeUndefined();
    expect(okRes.body.data.user.passwordHistory).toBeUndefined();
    expect(okRes.body.data.user.pepperVersion).toBeUndefined();
    expect(okRes.body.data.user.failedLoginAttempts).toBeUndefined();
    expect(okRes.body.data.user.lockUntil).toBeUndefined();

    const refreshLine = findCookieLine(getSetCookies(okRes), 'refresh_token');
    expect(refreshLine).toBeDefined();
    expect(refreshLine).toContain('HttpOnly');
    expect(refreshLine).toContain('SameSite=Strict');
    expect(refreshLine).toContain('Secure');
    expect(refreshLine).toContain('Path=/api/v1/auth');
    expect(refreshLine).toContain('Max-Age=28800');
  });

  it('POST /login transparently rehashes older pepperVersion and records PASSWORD_REHASHED audit', async () => {
    const harness = createAuthRoutesHarness({
      AUTH_PEPPER_CURRENT_VERSION: '2',
      AUTH_PEPPER_V1: PEPPER_V1,
      AUTH_PEPPER_V2: PEPPER_V2,
    });
    const user = harness.seedUser({ passwordHash: prehashedV1, pepperVersion: 1 });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const res = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });

    expect(res.status).toBe(200);
    expect(user.pepperVersion).toBe(2);
    expect(user.passwordHash).not.toBe(prehashedV1);
    expect(harness.audits.some((a) => a['action'] === AUDIT_ACTIONS.PASSWORD_REHASHED)).toBe(true);
  });

  it('POST /login enforces CSRF 403 and Redis (loginId, IP) 423 lockout after 5 failures', async () => {
    const harness = createAuthRoutesHarness();
    harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    // Missing CSRF -> 403
    const noCsrf = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .send({ loginId: 'pacs.officer1', password: 'Wrong#Password1!', roleCode: 'PACS_USER' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    // 5 failed logins -> 6th blocked with 423 ACCOUNT_LOCKED
    for (let i = 0; i < 5; i += 1) {
      const fail = await request(harness.app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'pacs.officer1', password: 'Wrong#Password1!', roleCode: 'PACS_USER' });
      expect(fail.status).toBe(401);
    }

    const locked = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'pacs.officer1', password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe(ErrorCode.ACCOUNT_LOCKED);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('POST /refresh rotates token with remaining Max-Age, detects reuse -> revokes family + bumps tokenVersion + HIGH audit, and enforces 8h/30m limits', async () => {
    const harness = createAuthRoutesHarness();
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const firstRefreshToken = extractCookieValue(getSetCookies(loginRes), 'refresh_token')!;

    // Advance 20 minutes (within 30m inactivity and 8h cap)
    harness.advanceMs(20 * 60 * 1000);
    const refreshRes = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${firstRefreshToken}`])
      .set('X-CSRF-Token', csrfToken);

    expect(refreshRes.status).toBe(200);
    const secondRefreshToken = extractCookieValue(getSetCookies(refreshRes), 'refresh_token')!;
    expect(secondRefreshToken).not.toBe(firstRefreshToken);

    // Remaining Max-Age must be ~ (8h - 20m) = 27600s, NOT a fresh 28800s
    const rotatedCookieLine = findCookieLine(getSetCookies(refreshRes), 'refresh_token')!;
    expect(rotatedCookieLine).toContain('Max-Age=27600');

    // Replay of firstRefreshToken triggers reuse detection -> revokes entire family + tokenVersion++
    const replayRes = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${firstRefreshToken}`])
      .set('X-CSRF-Token', csrfToken);

    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);
    expect(user.tokenVersion).toBe(2);
    expect(
      harness.audits.some(
        (a) =>
          a['action'] === AUDIT_ACTIONS.REFRESH_TOKEN_REUSE_DETECTED && a['severity'] === 'HIGH',
      ),
    ).toBe(true);

    // Even the rotated secondRefreshToken is now dead because the family was revoked
    const afterReuseRes = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${secondRefreshToken}`])
      .set('X-CSRF-Token', csrfToken);
    expect(afterReuseRes.status).toBe(401);

    // New login -> check 30m inactivity expiry on refresh
    const login2 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const rt2 = extractCookieValue(getSetCookies(login2), 'refresh_token')!;
    harness.advanceMs(31 * 60 * 1000);
    const inactiveRefresh = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rt2}`])
      .set('X-CSRF-Token', csrfToken);
    expect(inactiveRefresh.status).toBe(401);

    // New login -> check 8h absolute cap (touching activity every 20m cannot extend past 8h)
    const login3 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const rt3 = extractCookieValue(getSetCookies(login3), 'refresh_token')!;
    for (const s of harness.sessions.values()) {
      s.lastActivityAt = new Date(s.expiresAt.getTime());
    }
    harness.advanceMs(8 * 3600 * 1000 + 1000);
    const expiredAbsolute = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rt3}`])
      .set('X-CSRF-Token', csrfToken);
    expect(expiredAbsolute.status).toBe(401);
  });

  it('POST /logout handles single-session + jti denylist, rejects forged Bearer jti, detects rotated cookie reuse, and supports allSessions', async () => {
    const harness = createAuthRoutesHarness();
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    // 1. Missing cookie & no Bearer -> idempotent 200
    const idempotentRes = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(idempotentRes.status).toBe(200);
    expect(idempotentRes.body.data).toEqual({ loggedOut: true });

    // 2. allSessions: true when unidentifiable -> 401
    const unidentifiableAll = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ allSessions: true });
    expect(unidentifiableAll.status).toBe(401);

    // 3. Login -> forged Bearer header on logout must NOT write forged jti to Redis
    const login1 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const rt1 = extractCookieValue(getSetCookies(login1), 'refresh_token')!;
    const at1 = login1.body.data.accessToken as string;

    const forgedHeaderPayload = Buffer.from(
      JSON.stringify({ sub: user._id.toString(), jti: 'forged-jti-999' }),
    ).toString('base64url');
    const forgedJwt = `eyJhbGciOiJSUzI1NiJ9.${forgedHeaderPayload}.invalidsig`;

    const logoutWithForged = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rt1}`])
      .set('X-CSRF-Token', csrfToken)
      .set('Authorization', `Bearer ${forgedJwt}`)
      .send({});
    expect(logoutWithForged.status).toBe(200);
    await expect(harness.redis.get('bfms:pacs:test:jti:deny:forged-jti-999')).resolves.toBeNull();
    // Session revoked -> access token rejected
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${at1}`))
        .status,
    ).toBe(401);

    // 4. Real verified Bearer jti IS denylisted on logout, and rotated cookie replay on logout revokes family
    const login2 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const rt2 = extractCookieValue(getSetCookies(login2), 'refresh_token')!;
    const refresh2 = await request(harness.app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rt2}`])
      .set('X-CSRF-Token', csrfToken);
    const rt2New = extractCookieValue(getSetCookies(refresh2), 'refresh_token')!;
    const at2New = refresh2.body.data.accessToken as string;

    // Logout with rotated old rt2 triggers reuse detection -> 401 and revokes rt2New family
    const replayLogout = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rt2}`])
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(replayLogout.status).toBe(401);
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${at2New}`))
        .status,
    ).toBe(401);
    expect(rt2New).toBeTruthy();

    // 5. Login twice -> logout allSessions: true revokes all sessions & bumps tokenVersion
    const loginA = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const loginB = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });

    const rtA = extractCookieValue(getSetCookies(loginA), 'refresh_token')!;
    const atA = loginA.body.data.accessToken as string;
    const atB = loginB.body.data.accessToken as string;
    const prevVersion = user.tokenVersion;

    const logoutAll = await request(harness.app)
      .post('/api/v1/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie, `refresh_token=${rtA}`])
      .set('X-CSRF-Token', csrfToken)
      .set('Authorization', `Bearer ${atA}`)
      .send({ allSessions: true });
    expect(logoutAll.status).toBe(200);
    expect(user.tokenVersion).toBe(prevVersion + 1);
    expect(
      (await request(harness.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${atB}`))
        .status,
    ).toBe(401);
  });

  it('GET /me, /verify, /sessions, /sessions/current and DELETE /sessions/:sid enforce ownership (anti-IDOR)', async () => {
    const harness = createAuthRoutesHarness();
    const user1 = harness.seedUser({ loginId: 'user.one' });
    const user2 = harness.seedUser({ loginId: 'user.two', passwordHash: prehashedV1 });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const login1a = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user1.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const login1b = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user1.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const login2 = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user2.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });

    const at1a = login1a.body.data.accessToken as string;
    const sid1a = login1a.body.data.sessionId as string;
    const sid1b = login1b.body.data.sessionId as string;
    const sid2 = login2.body.data.sessionId as string;

    const meRes = await request(harness.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${at1a}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.loginId).toBe('user.one');
    expect(meRes.body.data.sessionId).toBe(sid1a);

    const verifyRes = await request(harness.app)
      .get('/api/v1/auth/verify')
      .set('Authorization', `Bearer ${at1a}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.valid).toBe(true);
    expect(verifyRes.body.data.principal.userId).toBe(user1._id.toString());

    const listRes = await request(harness.app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${at1a}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.sessions).toHaveLength(2);
    for (const s of listRes.body.data.sessions as Array<Record<string, unknown>>) {
      expect(s['refreshTokenHash']).toBeUndefined();
      expect(s['tokenFamilyId']).toBeUndefined();
    }

    const currRes = await request(harness.app)
      .get('/api/v1/auth/sessions/current')
      .set('Authorization', `Bearer ${at1a}`);
    expect(currRes.status).toBe(200);
    expect(currRes.body.data.session).toMatchObject({ id: sid1a, isCurrent: true });

    // Cross-user IDOR delete rejected with 404
    const idorRes = await request(harness.app)
      .delete(`/api/v1/auth/sessions/${sid2}`)
      .set('Authorization', `Bearer ${at1a}`);
    expect(idorRes.status).toBe(404);
    expect(idorRes.body.error.code).toBe(ErrorCode.NOT_FOUND);

    // Revoking non-current own session succeeds without clearing cookie
    const revokeOther = await request(harness.app)
      .delete(`/api/v1/auth/sessions/${sid1b}`)
      .set('Authorization', `Bearer ${at1a}`);
    expect(revokeOther.status).toBe(200);
    expect(findCookieLine(getSetCookies(revokeOther), 'refresh_token')).toBeUndefined();

    // Revoking current session clears refresh_token cookie
    const revokeSelf = await request(harness.app)
      .delete(`/api/v1/auth/sessions/${sid1a}`)
      .set('Authorization', `Bearer ${at1a}`);
    expect(revokeSelf.status).toBe(200);
    expect(findCookieLine(getSetCookies(revokeSelf), 'refresh_token')).toBeDefined();
  });

  it('POST /password/change validates current password, complexity/history (422), bumps tokenVersion, and revokes all sessions', async () => {
    const harness = createAuthRoutesHarness();
    const user = harness.seedUser({
      mustChangePassword: true,
      passwordHistory: [
        { hash: prehashedOldHistory, pepperVersion: 1, changedAt: new Date('2026-01-01') },
      ],
    });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);
    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    const accessToken = loginRes.body.data.accessToken as string;

    // Wrong current password -> 401 + PASSWORD_CHANGE_FAILED
    const wrongCurrent = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: 'Wrong#Password1!', newPassword: 'BrandNew#Pass99!' });
    expect(wrongCurrent.status).toBe(401);
    expect(harness.audits.some((a) => a['action'] === AUDIT_ACTIONS.PASSWORD_CHANGE_FAILED)).toBe(
      true,
    );

    // Weak password -> 422
    const weakRes = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: 'Valid#PacsPass1!', newPassword: 'weak' });
    expect(weakRes.status).toBe(422);

    // Reused history password -> 422
    const reusedRes = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: 'Valid#PacsPass1!', newPassword: 'OldHist#Pass99!' });
    expect(reusedRes.status).toBe(422);

    // Valid password change
    const changeRes = await request(harness.app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword: 'Valid#PacsPass1!', newPassword: 'Fresh#Strong902!' });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data).toEqual({ passwordChanged: true });
    expect(user.mustChangePassword).toBe(false);
    expect(user.passwordChangedAt).not.toBeNull();
    expect(user.tokenVersion).toBe(2);
    expect(user.passwordHistory).toHaveLength(2);
    expect(findCookieLine(getSetCookies(changeRes), 'refresh_token')).toBeDefined();
    expect(
      (
        await request(harness.app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${accessToken}`)
      ).status,
    ).toBe(401);
  });

  it('POST /forgot-password & /password/forgot & /password/reset handle non-enumeration, notification resilience, SHA-256 hashing, 30m expiry, and single-use concurrency', async () => {
    const harness = createAuthRoutesHarness();
    const user = harness.seedUser();
    harness.seedUser({ loginId: 'inactive.user', status: 'LOCKED' });
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    // Uniform 200 for unknown, inactive, and active users (zero enumeration)
    const unknownForgot = await request(harness.app)
      .post('/api/v1/auth/forgot-password')
      .send({ loginId: 'no.such.user' });
    const inactiveForgot = await request(harness.app)
      .post('/api/v1/auth/password/forgot')
      .send({ loginId: 'inactive.user' });
    const activeForgot = await request(harness.app)
      .post('/api/v1/auth/forgot-password')
      .send({ loginId: user.loginId });

    expect(unknownForgot.status).toBe(200);
    expect(inactiveForgot.status).toBe(200);
    expect(activeForgot.status).toBe(200);
    expect(unknownForgot.body.data).toEqual(inactiveForgot.body.data);
    expect(activeForgot.body.data).toEqual(unknownForgot.body.data);
    expect(harness.deliveredNotifications).toHaveLength(1);
    const firstResetToken = harness.deliveredNotifications[0]!.resetToken;
    expect(JSON.stringify(activeForgot.body)).not.toContain(firstResetToken);

    // Verify stored token is SHA-256 hash only with DB-10 metadata
    const storedFirst = [...harness.resetTokens.values()][0]!;
    expect(storedFirst.tokenHash).toBe(hashOpaqueToken(firstResetToken));
    expect(storedFirst.requestedBy).toBe('SELF');
    expect(storedFirst.channel).toBe('EMAIL');
    expect(storedFirst.ipAddress).toBeTruthy();

    // Notification provider error is caught cleanly without returning 500/503 or leaking token
    harness.setNotificationShouldThrow(true);
    const resilientForgot = await request(harness.app)
      .post('/api/v1/auth/password/forgot')
      .send({ loginId: user.loginId });
    expect(resilientForgot.status).toBe(200);
    harness.setNotificationShouldThrow(false);

    // Prior unused token was invalidated when second forgot-password ran
    const expiredPriorReset = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: firstResetToken, newPassword: 'Reset#Strong801!' });
    expect(expiredPriorReset.status).toBe(400);

    // Issue fresh reset token
    await request(harness.app).post('/api/v1/auth/forgot-password').send({ loginId: user.loginId });
    const activeResetToken = harness.deliveredNotifications[1]!.resetToken;

    // Last-5 reuse rejected with 422
    const reuseReset = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: activeResetToken, newPassword: 'Valid#PacsPass1!' });
    expect(reuseReset.status).toBe(422);

    // Concurrent single-use race: only 1 succeeds (200), other gets 400
    const [raceA, raceB] = await Promise.all([
      request(harness.app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: activeResetToken, newPassword: 'Reset#Strong802!' }),
      request(harness.app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: activeResetToken, newPassword: 'Reset#Strong802!' }),
    ]);

    expect([raceA.status, raceB.status].sort()).toEqual([200, 400]);
    expect(user.tokenVersion).toBe(2);

    // Replay after consumption -> 400
    const replayReset = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: activeResetToken, newPassword: 'Reset#Strong803!' });
    expect(replayReset.status).toBe(400);
  });

  it('POST /password/reset enforces 30m TTL expiry and revokes active sessions upon reset', async () => {
    const harness = createAuthRoutesHarness();
    const user = harness.seedUser();
    const { csrfToken, csrfCookie } = await fetchCsrf(harness.app);

    const loginRes = await request(harness.app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: user.loginId, password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const activeAccessToken = loginRes.body.data.accessToken as string;
    const activeRefreshToken = extractCookieValue(getSetCookies(loginRes), 'refresh_token')!;

    await request(harness.app).post('/api/v1/auth/forgot-password').send({ loginId: user.loginId });
    const expiringResetToken = harness.deliveredNotifications[0]!.resetToken;

    // Advance past 30-minute PASSWORD_RESET_TTL_MINUTES
    harness.advanceMs(31 * 60 * 1000);
    const expiredByTtl = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: expiringResetToken, newPassword: 'Reset#Strong804!' });
    expect(expiredByTtl.status).toBe(400);

    // Issue another token, reset password, and confirm active sessions are revoked
    await request(harness.app).post('/api/v1/auth/forgot-password').send({ loginId: user.loginId });
    const finalResetToken = harness.deliveredNotifications[1]!.resetToken;
    const finalResetRes = await request(harness.app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: finalResetToken, newPassword: 'Reset#Strong805!' });
    expect(finalResetRes.status).toBe(200);
    expect(
      (
        await request(harness.app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${activeAccessToken}`)
      ).status,
    ).toBe(401);
    expect(
      (
        await request(harness.app)
          .post('/api/v1/auth/refresh')
          .set('Origin', ALLOWED_ORIGIN)
          .set('Cookie', [csrfCookie, `refresh_token=${activeRefreshToken}`])
          .set('X-CSRF-Token', csrfToken)
      ).status,
    ).toBe(401);
  });

  it('enforces CSRF 403 on POST /refresh, POST /logout, and POST /password/reset', async () => {
    const { app } = createAuthRoutesHarness();

    for (const path of [
      '/api/v1/auth/refresh',
      '/api/v1/auth/logout',
      '/api/v1/auth/password/reset',
    ]) {
      const res = await request(app).post(path).set('Origin', ALLOWED_ORIGIN).send({});
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(ErrorCode.CSRF_INVALID);
    }
  });

  it('disables public registration (404) and enforces credentialed CORS allowlist', async () => {
    const { app } = createAuthRoutesHarness();

    const registerRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ loginId: 'hacker', password: 'Valid#PacsPass1!', roleCode: 'PACS_USER' });
    expect(registerRes.status).toBe(404);

    const allowedPreflight = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type,Authorization,X-CSRF-Token');
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(allowedPreflight.headers['access-control-allow-credentials']).toBe('true');
    expect(allowedPreflight.headers['access-control-allow-headers']).toContain('X-CSRF-Token');
    expect(allowedPreflight.headers['access-control-allow-headers']).toContain('Authorization');

    const disallowedCors = await request(app)
      .get('/api/v1/auth/csrf')
      .set('Origin', 'https://evil.attacker.example');
    expect(disallowedCors.status).toBe(403);
    expect(disallowedCors.body.error.code).toBe(ErrorCode.FORBIDDEN);
  });
});

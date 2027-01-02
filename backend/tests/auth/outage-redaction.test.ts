/**
 * Mocked outage resilience and secret-redaction tests across Redis outages,
 * MongoDB outages, Pino log streams, HTTP error responses, and AuthAuditRepository.
 *
 * Note: Uses mocked Mongoose connections/repositories, mocked Redis clients,
 * and an in-memory Pino Writable stream; NOT a live MongoDB or live Redis integration test.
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
import { AUDIT_ACTIONS } from '../../src/modules/auth/constants.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import { hashOpaqueToken } from '../../src/modules/auth/crypto/tokens.js';
import {
  createAuthModule,
  type PasswordResetNotificationPayload,
  type SecurityRedisCommands,
} from '../../src/modules/auth/index.js';
import type { SessionDocument, UserDocument } from '../../src/modules/auth/models/index.js';
import { createUnconfiguredPasswordResetNotifier } from '../../src/modules/auth/ports/notification.port.js';
import { createAuthAuditRepository } from '../../src/modules/auth/repositories/authAudit.repository.js';
import type { SessionRepository } from '../../src/modules/auth/repositories/session.repository.js';
import type { UserRepository } from '../../src/modules/auth/repositories/user.repository.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type { EnvConfig } from '../../src/types/env.js';
import { sanitizeErrorForLog } from '../../src/utils/redact.js';

const PEPPER_V1 = 'outage-redaction-test-pepper-v1-32-bytes-minimum';
const ALLOWED_ORIGIN = 'https://pacs.example.org';
const TEST_PLAINTEXT_PASSWORD = 'Secret#OutagePass99!';
const TEST_NEW_PASSWORD = 'Rotated#OutagePass100!';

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
  prehashedPassword = (await hasher.hashPassword(TEST_PLAINTEXT_PASSWORD)).hash;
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
    CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    TRUST_PROXY: 'false',
    REQUEST_BODY_LIMIT: '1mb',
    LOG_LEVEL: 'debug',
    AUTH_PEPPER_CURRENT_VERSION: '1',
    AUTH_PEPPER_V1: PEPPER_V1,
    JWT_ALGORITHM: 'RS256',
    JWT_ACTIVE_KID: 'outage-kid-1',
    JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'outage-kid-1': rsaKeys.publicKey }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    ...overrides,
  });
}

function createReadyRedis(): SecurityRedisCommands & {
  status: string;
  throwOnEval: boolean;
  throwOnGet: boolean;
} {
  const strings = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  return {
    status: 'ready',
    throwOnEval: false,
    throwOnGet: false,
    async eval(_script, numkeys, ...args) {
      if (this.throwOnEval) throw new Error('Redis eval outage');
      if (numkeys === 1) {
        const key = String(args[0]);
        const next = Number(strings.get(key) ?? '0') + 1;
        strings.set(key, String(next));
        return [next, Number(args[1])];
      }
      if (numkeys === 2) {
        const failKey = String(args[0]);
        const next = Number(strings.get(failKey) ?? '0') + 1;
        strings.set(failKey, String(next));
        return [next, 0];
      }
      return [1, 1000];
    },
    async get(key) {
      if (this.throwOnGet) throw new Error('Redis get outage');
      return strings.get(key) ?? null;
    },
    async set(key, value) {
      strings.set(key, String(value));
      return 'OK';
    },
    async del(...keys) {
      let c = 0;
      for (const k of keys) if (strings.delete(k)) c += 1;
      return c;
    },
    async sadd(key, ...members) {
      const s = sets.get(key) ?? new Set<string>();
      sets.set(key, s);
      let added = 0;
      for (const m of members) {
        if (!s.has(String(m))) {
          s.add(String(m));
          added += 1;
        }
      }
      return added;
    },
    async scard(key) {
      return sets.get(key)?.size ?? 0;
    },
    async pexpire() {
      return 1;
    },
  };
}

describe('Redis & MongoDB outage fail-closed matrix', () => {
  it('fails closed 503 on Redis outage for login/refresh/forgot/reset while authenticate falls back to MongoDB', async () => {
    const { logger } = createCapturingLogger();
    const env = makeTestEnv();
    const redis = createReadyRedis();
    let redisAvailable = true;

    const userId = new Types.ObjectId();
    const sessionId = new Types.ObjectId();
    let sessionRevokedAt: Date | null = null;

    const userDoc = {
      _id: userId,
      loginId: 'outage.user',
      fullName: 'Outage User',
      roleId: new Types.ObjectId(),
      roleCode: 'PACS_USER',
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: 'PACS',
        districtId: null,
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
      mustChangePassword: false,
      passwordHash: prehashedPassword,
      pepperVersion: 1,
      passwordHistory: [],
      isDeleted: false,
      lockUntil: null,
    } as unknown as UserDocument;

    const sessionDoc = {
      _id: sessionId,
      userId,
      refreshTokenHash: hashOpaqueToken('seed-refresh-token-value-123456'),
      tokenFamilyId: 'fam-1',
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
      createdAt: new Date(),
      lastActivityAt: new Date(),
      expiresAt: new Date(Date.now() + 8 * 3600_000),
      get revokedAt() {
        return sessionRevokedAt;
      },
      revokedReason: null,
    } as unknown as SessionDocument;

    const userRepository: UserRepository = {
      findByNormalizedLoginIdForAuth: vi.fn(async () => userDoc),
      findActiveById: vi.fn(async () => userDoc),
      findByIdWithPasswordHistory: vi.fn(async () => userDoc),
      updatePasswordRehash: vi.fn(async () => undefined),
      updateLastLogin: vi.fn(async () => undefined),
      updatePasswordAndBumpTokenVersion: vi.fn(async () => userDoc),
      incrementTokenVersion: vi.fn(async () => 2),
    };

    const sessionRepository: SessionRepository = {
      createSession: vi.fn(async () => sessionDoc),
      findByRefreshTokenHash: vi.fn(async () => sessionDoc),
      findById: vi.fn(async () => sessionDoc),
      findActiveById: vi.fn(async () => (sessionRevokedAt === null ? sessionDoc : null)),
      listActiveByUserId: vi.fn(async () => []),
      rotateSessionAtomic: vi.fn(async () => ({ status: 'NOT_FOUND' as const })),
      revokeById: vi.fn(async () => true),
      revokeOwnedById: vi.fn(async () => true),
      revokeFamily: vi.fn(async () => 1),
      revokeAllByUserId: vi.fn(async () => 1),
      touchLastActivity: vi.fn(async () => undefined),
    };

    const authModule = createAuthModule({
      env,
      logger,
      getDatabaseConnection: () => ({ readyState: 1 }) as unknown as DatabaseConnectionLike,
      getRedisSecurityClient: () => (redisAvailable ? redis : null),
      userRepository,
      sessionRepository,
      passwordResetTokenRepository: {
        invalidateUnusedForUser: vi.fn(async () => 0),
        createToken: vi.fn(async () => ({ _id: new Types.ObjectId() }) as never),
        findActiveByTokenHash: vi.fn(async () => null),
        consumeSingleUseAtomic: vi.fn(async () => null),
      },
      authAuditRepository: {
        append: vi.fn(async () => ({ _id: new Types.ObjectId() }) as never),
        findByActorUserId: vi.fn(async () => []),
        findRecent: vi.fn(async () => []),
      },
    });

    const app = createApp({
      env,
      logger,
      getDatabaseHealth: async () => ({ status: 'up', latencyMs: 1 }),
      getRedisSecurityHealth: async () => ({
        status: redisAvailable ? 'up' : 'down',
        latencyMs: 1,
      }),
      getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
      authModule,
    });

    // Issue CSRF & valid access token while Redis is up
    const csrfRes = await request(app).get('/api/v1/auth/csrf');
    const csrfToken = csrfRes.body.data.csrfToken as string;
    const csrfCookie = `csrf_token=${csrfToken}`;
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'outage.user', password: TEST_PLAINTEXT_PASSWORD, roleCode: 'PACS_USER' });
    expect(loginRes.status).toBe(200);
    const accessToken = loginRes.body.data.accessToken as string;

    // Simulate Redis outage (null client, then throwing eval/get)
    for (const mode of ['null', 'throwing'] as const) {
      if (mode === 'null') {
        redisAvailable = false;
      } else {
        redisAvailable = true;
        redis.throwOnEval = true;
        redis.throwOnGet = true;
      }

      const loginOutage = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'outage.user', password: TEST_PLAINTEXT_PASSWORD, roleCode: 'PACS_USER' });
      expect(loginOutage.status).toBe(503);
      expect(loginOutage.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
      expect(loginOutage.headers['retry-after']).toBe('30');

      const refreshOutage = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, 'refresh_token=any-token'])
        .set('X-CSRF-Token', csrfToken);
      expect(refreshOutage.status).toBe(503);
      expect(refreshOutage.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const forgotOutage = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ loginId: 'outage.user' });
      expect(forgotOutage.status).toBe(503);
      expect(forgotOutage.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const forgotAliasOutage = await request(app)
        .post('/api/v1/auth/password/forgot')
        .send({ loginId: 'outage.user' });
      expect(forgotAliasOutage.status).toBe(503);

      const resetOutage = await request(app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: '0123456789abcdef0123456789abcdef', newPassword: TEST_NEW_PASSWORD });
      expect(resetOutage.status).toBe(503);
      expect(resetOutage.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      // authenticate falls back to authoritative MongoDB during Redis outage
      sessionRevokedAt = null;
      const meDuringRedisOutage = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meDuringRedisOutage.status).toBe(200);

      const verifyDuringRedisOutage = await request(app)
        .get('/api/v1/auth/verify')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(verifyDuringRedisOutage.status).toBe(200);

      // Revoked session in MongoDB is STILL rejected during Redis outage
      sessionRevokedAt = new Date();
      const revokedDuringRedisOutage = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(revokedDuringRedisOutage.status).toBe(401);
      expect(revokedDuringRedisOutage.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);
    }
  });

  it('fails closed 503 across authenticate, login, refresh, forgot-password, and reset on MongoDB outage', async () => {
    const { logger } = createCapturingLogger();
    const env = makeTestEnv();
    const redis = createReadyRedis();

    let dbConnection: DatabaseConnectionLike | null = null;

    // Wire real Mongoose repositories backed by disconnected/null connection
    const authModule = createAuthModule({
      env,
      logger,
      getDatabaseConnection: () => dbConnection,
      getRedisSecurityClient: () => redis,
    });

    const app = createApp({
      env,
      logger,
      getDatabaseHealth: async () => ({ status: 'down', latencyMs: 1 }),
      getRedisSecurityHealth: async () => ({ status: 'up', latencyMs: 1 }),
      getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
      authModule,
    });

    const validJwt = await authModule.jwtTokenService.signAccessToken({
      userId: new Types.ObjectId().toString(),
      sessionId: new Types.ObjectId().toString(),
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const csrfRes = await request(app).get('/api/v1/auth/csrf');
    const csrfToken = csrfRes.body.data.csrfToken as string;
    const csrfCookie = `csrf_token=${csrfToken}`;

    for (const connState of [
      null,
      {
        readyState: 0,
        openUri: vi.fn(async () => undefined),
        close: vi.fn(async () => undefined),
        on: vi.fn(),
      },
    ] as Array<DatabaseConnectionLike | null>) {
      dbConnection = connState;

      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${validJwt.accessToken}`);
      expect(meRes.status).toBe(503);
      expect(meRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const verifyRes = await request(app)
        .get('/api/v1/auth/verify')
        .set('Authorization', `Bearer ${validJwt.accessToken}`);
      expect(verifyRes.status).toBe(503);
      expect(verifyRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: 'outage.user', password: TEST_PLAINTEXT_PASSWORD, roleCode: 'PACS_USER' });
      expect(loginRes.status).toBe(503);
      expect(loginRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, 'refresh_token=opaque-refresh-token-123456'])
        .set('X-CSRF-Token', csrfToken);
      expect(refreshRes.status).toBe(503);
      expect(refreshRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const forgotRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ loginId: 'outage.user' });
      expect(forgotRes.status).toBe(503);
      expect(forgotRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const resetRes = await request(app)
        .post('/api/v1/auth/password/reset')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ token: '0123456789abcdef0123456789abcdef', newPassword: TEST_NEW_PASSWORD });
      expect(resetRes.status).toBe(503);
      expect(resetRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
    }
  });
});

describe('Secret redaction across Pino logs, HTTP responses, and audit_logs', () => {
  it('never leaks passwords, hashes, peppers, refresh/reset/csrf/access tokens, or private keys', async () => {
    const { logger, lines } = createCapturingLogger();
    const env = makeTestEnv();
    const redis = createReadyRedis();
    const audits: Record<string, unknown>[] = [];
    const capturedResetPayloads: PasswordResetNotificationPayload[] = [];

    const userId = new Types.ObjectId();
    const sessionId = new Types.ObjectId();
    let storedRefreshHash = '';
    let storedResetHash = '';

    const userDoc = {
      _id: userId,
      loginId: 'redact.user',
      fullName: 'Redact User',
      email: undefined,
      mobile: undefined,
      passwordHash: prehashedPassword,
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
        districtId: null,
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
    } as unknown as UserDocument;

    const auditConn = {
      readyState: 1,
      model: vi.fn(),
      models: {
        User: {},
        Session: {},
        PasswordResetToken: {},
        AuthAuditEvent: {
          create: vi.fn(async (doc: Record<string, unknown>) => {
            audits.push(doc);
            return { _id: new Types.ObjectId(), ...doc };
          }),
          find: vi.fn(() => ({
            sort: () => ({ limit: () => ({ exec: async () => audits }) }),
          })),
        },
      },
    } as unknown as Connection;

    const authAuditRepository = createAuthAuditRepository(() => auditConn);
    const fallbackNotifier = createUnconfiguredPasswordResetNotifier(logger);

    const authModule = createAuthModule({
      env,
      logger,
      getDatabaseConnection: () => auditConn,
      getRedisSecurityClient: () => redis,
      authAuditRepository,
      notificationPort: {
        async sendPasswordReset(payload) {
          capturedResetPayloads.push(payload);
          return fallbackNotifier.sendPasswordReset(payload);
        },
      },
      userRepository: {
        findByNormalizedLoginIdForAuth: async () => userDoc,
        findActiveById: async () => userDoc,
        findByIdWithPasswordHistory: async () => userDoc,
        updatePasswordRehash: async () => undefined,
        updateLastLogin: async () => undefined,
        updatePasswordAndBumpTokenVersion: async (input) => {
          userDoc.passwordHash = input.passwordHash;
          userDoc.tokenVersion += 1;
          return userDoc;
        },
        incrementTokenVersion: async () => {
          userDoc.tokenVersion += 1;
          return userDoc.tokenVersion;
        },
      },
      sessionRepository: {
        createSession: async (input) => {
          storedRefreshHash = input.refreshTokenHash;
          return {
            _id: sessionId,
            userId,
            refreshTokenHash: storedRefreshHash,
            tokenFamilyId: input.tokenFamilyId,
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            createdAt: new Date(),
            lastActivityAt: new Date(),
            expiresAt: input.expiresAt,
            revokedAt: null,
            revokedReason: null,
          } as unknown as SessionDocument;
        },
        findByRefreshTokenHash: async () => null,
        findById: async () =>
          ({
            _id: sessionId,
            userId,
            expiresAt: new Date(Date.now() + 8 * 3600_000),
            lastActivityAt: new Date(),
            revokedAt: null,
            revokedReason: null,
          }) as unknown as SessionDocument,
        findActiveById: async () => null,
        listActiveByUserId: async () => [],
        rotateSessionAtomic: async () => ({ status: 'NOT_FOUND' as const }),
        revokeById: async () => true,
        revokeOwnedById: async () => true,
        revokeFamily: async () => 1,
        revokeAllByUserId: async () => 1,
        touchLastActivity: async () => undefined,
      },
      passwordResetTokenRepository: {
        invalidateUnusedForUser: async () => 0,
        createToken: async (input) => {
          storedResetHash = input.tokenHash;
          return { _id: new Types.ObjectId(), ...input } as never;
        },
        findActiveByTokenHash: async (hash) =>
          hash === storedResetHash
            ? ({
                _id: new Types.ObjectId(),
                userId,
                tokenHash: storedResetHash,
                expiresAt: new Date(Date.now() + 1800_000),
                usedAt: null,
              } as never)
            : null,
        consumeSingleUseAtomic: async () => ({ _id: new Types.ObjectId() }) as never,
      },
    });

    const app = createApp({
      env,
      logger,
      getDatabaseHealth: async () => ({ status: 'up', latencyMs: 1 }),
      getRedisSecurityHealth: async () => ({ status: 'up', latencyMs: 1 }),
      getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
      authModule,
    });

    // 1. CSRF bootstrap
    const csrfRes = await request(app).get('/api/v1/auth/csrf');
    const csrfToken = csrfRes.body.data.csrfToken as string;
    const csrfCookie = `csrf_token=${csrfToken}`;

    // 2. Failed login + CSRF failure + successful login
    const badLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'redact.user', password: 'Wrong#SecretInput1!', roleCode: 'PACS_USER' });
    expect(badLoginRes.status).toBe(401);

    const csrfFailRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', 'wrong-csrf-attempt-token')
      .send({ loginId: 'redact.user', password: TEST_PLAINTEXT_PASSWORD, roleCode: 'PACS_USER' });
    expect(csrfFailRes.status).toBe(403);

    const okLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ loginId: 'redact.user', password: TEST_PLAINTEXT_PASSWORD, roleCode: 'PACS_USER' });
    expect(okLoginRes.status).toBe(200);
    const accessToken = okLoginRes.body.data.accessToken as string;
    const setCookies = okLoginRes.headers['set-cookie'] as unknown as string[];
    const refreshCookieLine = setCookies.find((c) => c.startsWith('refresh_token='))!;
    const refreshToken = decodeURIComponent(refreshCookieLine.split(';')[0]!.split('=')[1]!);

    // 3. Forgot password (triggers COPY_ONCE_FALLBACK via UnconfiguredPasswordResetNotifier)
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ loginId: 'redact.user' });
    expect(forgotRes.status).toBe(200);
    const resetToken = capturedResetPayloads[0]!.resetToken;

    // 4. Password reset
    const resetRes = await request(app)
      .post('/api/v1/auth/password/reset')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', csrfToken)
      .send({ token: resetToken, newPassword: TEST_NEW_PASSWORD });
    expect(resetRes.status).toBe(200);

    // 5. Log sensitive payload shape & error containing secrets through Pino redaction
    logger.error(
      {
        password: TEST_PLAINTEXT_PASSWORD,
        newPassword: TEST_NEW_PASSWORD,
        currentPassword: TEST_PLAINTEXT_PASSWORD,
        passwordHash: prehashedPassword,
        pepper: PEPPER_V1,
        refreshToken,
        resetToken,
        csrfToken,
        accessToken,
        privateKey: rsaKeys.privateKey,
        err: new Error(`Bearer ${accessToken} failed with pepper=${PEPPER_V1}`),
      },
      'Simulated error with secret fields',
    );

    // 6. Append audit event with sensitive fields to verify deep redaction
    await authAuditRepository.append({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      outcome: 'FAILED',
      previousValue: {
        password: TEST_PLAINTEXT_PASSWORD,
        passwordHash: prehashedPassword,
        pepper: PEPPER_V1,
        refreshToken,
        resetToken,
        csrfToken,
        accessToken,
        privateKey: rsaKeys.privateKey,
      },
      reason: `Token Bearer ${accessToken} and ${rsaKeys.privateKey}`,
    });

    const allLogs = lines.join('\n');
    const allAudits = JSON.stringify(audits);
    const errorResponses = JSON.stringify([
      badLoginRes.body,
      csrfFailRes.body,
      forgotRes.body,
      resetRes.body,
    ]);

    const forbiddenSecrets = [
      TEST_PLAINTEXT_PASSWORD,
      TEST_NEW_PASSWORD,
      'Wrong#SecretInput1!',
      prehashedPassword,
      PEPPER_V1,
      refreshToken,
      resetToken,
      'wrong-csrf-attempt-token',
      rsaKeys.privateKey.split('\n')[1]!,
    ];

    for (const secret of forbiddenSecrets) {
      expect(allLogs).not.toContain(secret);
      expect(allAudits).not.toContain(secret);
      expect(errorResponses).not.toContain(secret);
    }

    // AccessToken and csrfToken must not appear in Pino logs or audit records
    expect(allLogs).not.toContain(accessToken);
    expect(allLogs).not.toContain(csrfToken);
    expect(allAudits).not.toContain(accessToken);
    expect(allAudits).not.toContain(csrfToken);
    expect(allLogs).not.toContain('$argon2id$');
    expect(allAudits).not.toContain('$argon2id$');
  });
});

/**
 * Unit and mocked HTTP tests for `authenticate` / `requireAuth` middleware,
 * Redis JTI denylist + MongoDB fallback, MongoDB outage fail-closed 503,
 * authoritative DB principal loading, and `SessionPolicyProvider` inactivity timeout.
 *
 * Note: Uses mocked AuthSessionStore, AuthUserStore, Redis JTI client, and
 * SessionPolicyConnectionLike via Express/Supertest; NOT a live MongoDB/Redis integration test.
 */
import { generateKeyPairSync } from 'node:crypto';
import express from 'express';
import { SignJWT, importPKCS8 } from 'jose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/config/logger.js';
import {
  createAuthenticateMiddleware,
  requireAuth,
  type AuthAuditRecorder,
  type AuthSessionRecord,
  type AuthSessionStore,
  type AuthUserRecord,
  type AuthUserStore,
} from '../../src/middleware/authenticate.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';
import { AUDIT_ACTIONS, SESSION_REVOKE_REASONS } from '../../src/modules/auth/constants.js';
import { createJwtTokenService } from '../../src/modules/auth/crypto/jwt.js';
import {
  createEnvSessionPolicyProvider,
  createMongoSessionPolicyProvider,
  SESSION_INACTIVITY_SETTING_KEY,
  SYSTEM_SETTINGS_COLLECTION,
} from '../../src/modules/auth/ports/sessionPolicy.port.js';
import { createJtiDenylist } from '../../src/modules/auth/security/jtiDenylist.js';
import type { SecurityRedisCommands } from '../../src/modules/auth/security/rateLimiter.js';
import { ErrorCode, ServiceUnavailableError } from '../../src/shared/errors.js';

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
const rsaKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function makeJwtService() {
  return createJwtTokenService({
    JWT_ALGORITHM: 'RS256',
    JWT_ACTIVE_KID: 'mw-kid-1',
    JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
    JWT_PUBLIC_KEYS: { 'mw-kid-1': rsaKeys.publicKey },
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    JWT_CLOCK_SKEW_SECONDS: 30,
  });
}

function makeRedisMock(initialDeniedJtis: string[] = []): SecurityRedisCommands & {
  throwOnGet: boolean;
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  for (const jti of initialDeniedJtis) {
    store.set(`bfms:pacs:test:jti:deny:${jti}`, '1');
  }
  return {
    status: 'ready',
    throwOnGet: false,
    store,
    eval: vi.fn(async () => [1, 1000]),
    get: vi.fn(async function (this: { throwOnGet: boolean }, key: string) {
      if (this.throwOnGet) {
        throw new Error('Redis get failure');
      }
      return store.get(key) ?? null;
    }),
    set: vi.fn(async (key: string, value: string | number) => {
      store.set(key, String(value));
      return 'OK';
    }),
    del: vi.fn(async () => 0),
    sadd: vi.fn(async () => 0),
    scard: vi.fn(async () => 0),
    pexpire: vi.fn(async () => 1),
  };
}

function makeBaseUser(overrides: Partial<AuthUserRecord> = {}): AuthUserRecord {
  return {
    id: '507f1f77bcf86cd799439011',
    loginId: 'pacs.officer',
    fullName: 'PACS Officer',
    roleId: '507f1f77bcf86cd799439099',
    roleCode: 'PACS_USER',
    allowPermissions: ['pacs:read'],
    denyPermissions: [],
    scope: {
      type: 'PACS',
      districtId: '507f1f77bcf86cd799439021',
      societyId: null,
      pacsId: '507f1f77bcf86cd799439031',
      departmentId: null,
      districtIds: [],
      societyIds: [],
      pacsIds: ['507f1f77bcf86cd799439031'],
      assignedCourseIds: [],
    },
    status: 'ACTIVE',
    tokenVersion: 1,
    mustChangePassword: false,
    ...overrides,
  };
}

function makeBaseSession(now: Date, overrides: Partial<AuthSessionRecord> = {}): AuthSessionRecord {
  return {
    id: '507f1f77bcf86cd799439012',
    userId: '507f1f77bcf86cd799439011',
    expiresAt: new Date(now.getTime() + 8 * 3600_000),
    lastActivityAt: new Date(now.getTime() - 10_000),
    revokedAt: null,
    revokedReason: null,
    ...overrides,
  };
}

function buildProtectedApp(middleware: ReturnType<typeof createAuthenticateMiddleware>) {
  const app = express();
  app.use(express.json());
  app.post('/protected', middleware, (req, res) => {
    res.status(200).json({ principal: req.auth });
  });
  app.get('/protected', middleware, (req, res) => {
    res.status(200).json({ principal: req.auth });
  });
  app.use(createErrorHandler(silentLogger));
  return app;
}

describe('middleware/authenticate (requireAuth)', () => {
  it('attaches principal from authoritative MongoDB user and never trusts JWT roleCode or client headers/body', async () => {
    const now = new Date();
    const jwtService = makeJwtService();
    const redis = makeRedisMock();
    const jtiDenylist = createJtiDenylist({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });

    // JWT claims carry stale/lower roleCode 'PACS_USER', whereas MongoDB has authoritative 'CENTRAL_ADMIN'
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 2,
    });

    const authoritativeUser = makeBaseUser({
      roleCode: 'CENTRAL_ADMIN',
      tokenVersion: 2,
      allowPermissions: ['audit:read', 'users:read'],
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
    const session = makeBaseSession(now, {
      lastActivityAt: new Date(now.getTime() - 120_000), // >= 60s triggers touchLastActivity
    });

    const sessionStore: AuthSessionStore = {
      findById: vi.fn(async () => session),
      revokeSessionById: vi.fn(async () => undefined),
      touchLastActivity: vi.fn(async () => undefined),
    };
    const userStore: AuthUserStore = {
      findById: vi.fn(async () => authoritativeUser),
    };

    const middleware = requireAuth({
      jwtService,
      jtiDenylist,
      sessionStore,
      userStore,
      sessionPolicyProvider: createEnvSessionPolicyProvider({
        SESSION_INACTIVITY_TIMEOUT_MINUTES: 30,
      }),
      logger: silentLogger,
      now: () => now,
    });

    const app = buildProtectedApp(middleware);
    const res = await request(app)
      .post('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`)
      .set('x-user-role', 'OTHER_USER')
      .set('x-user-id', 'attacker-id')
      .send({ roleCode: 'ECOURSE_USER', userId: 'attacker-id' });

    expect(res.status).toBe(200);
    expect(res.body.principal).toMatchObject({
      userId: '507f1f77bcf86cd799439011',
      loginId: 'pacs.officer',
      roleCode: 'CENTRAL_ADMIN',
      allowPermissions: ['audit:read', 'users:read'],
      scope: { type: 'ALL' },
      sessionId: '507f1f77bcf86cd799439012',
      jti: signed.jti,
      tokenVersion: 2,
    });
    expect(sessionStore.touchLastActivity).toHaveBeenCalledWith('507f1f77bcf86cd799439012', now);
  });

  it('rejects missing/malformed Bearer token and denylisted jti with 401 AUTH_SESSION_EXPIRED', async () => {
    const now = new Date();
    const jwtService = makeJwtService();
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const redis = makeRedisMock([signed.jti]);
    const jtiDenylist = createJtiDenylist({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });
    const auditRecorder: AuthAuditRecorder = {
      record: vi.fn(async () => undefined),
    };
    const sessionStore: AuthSessionStore = {
      findById: vi.fn(async () => makeBaseSession(now)),
      revokeSessionById: vi.fn(async () => undefined),
      touchLastActivity: vi.fn(async () => undefined),
    };
    const userStore: AuthUserStore = {
      findById: vi.fn(async () => makeBaseUser()),
    };

    const app = buildProtectedApp(
      createAuthenticateMiddleware({
        jwtService,
        jtiDenylist,
        sessionStore,
        userStore,
        sessionPolicyProvider: createEnvSessionPolicyProvider({
          SESSION_INACTIVITY_TIMEOUT_MINUTES: 30,
        }),
        logger: silentLogger,
        auditRecorder,
        now: () => now,
      }),
    );

    const noHeader = await request(app).get('/protected');
    expect(noHeader.status).toBe(401);
    expect(noHeader.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    const basicHeader = await request(app).get('/protected').set('Authorization', 'Basic abc');
    expect(basicHeader.status).toBe(401);
    expect(basicHeader.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

    const deniedRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`);
    expect(deniedRes.status).toBe(401);
    expect(deniedRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);
    expect(sessionStore.findById).not.toHaveBeenCalled();
    expect(auditRecorder.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
        reason: 'jti_denylisted',
      }),
    );

    const epochNow = Math.floor(Date.now() / 1000);
    const pk = await importPKCS8(rsaKeys.privateKey, 'RS256');
    const expiredJwt = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'mw-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-expired-mw')
      .setIssuedAt(epochNow - 600)
      .setNotBefore(epochNow - 600)
      .setExpirationTime(epochNow - 120)
      .sign(pk);

    const expiredRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${expiredJwt}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);
    expect(sessionStore.findById).not.toHaveBeenCalled();
  });

  it('falls back to authoritative MongoDB on Redis jti outage (allows active session, rejects revoked session)', async () => {
    const now = new Date();
    const jwtService = makeJwtService();
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const redis = makeRedisMock();
    redis.throwOnGet = true; // Simulate Redis outage during jti read
    const jtiDenylist = createJtiDenylist({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });

    const session = makeBaseSession(now);
    const sessionStore: AuthSessionStore = {
      findById: vi.fn(async () => session),
      revokeSessionById: vi.fn(async () => undefined),
      touchLastActivity: vi.fn(async () => undefined),
    };
    const userStore: AuthUserStore = {
      findById: vi.fn(async () => makeBaseUser()),
    };

    const app = buildProtectedApp(
      createAuthenticateMiddleware({
        jwtService,
        jtiDenylist,
        sessionStore,
        userStore,
        sessionPolicyProvider: createEnvSessionPolicyProvider({
          SESSION_INACTIVITY_TIMEOUT_MINUTES: 30,
        }),
        logger: silentLogger,
        now: () => now,
      }),
    );

    // Active MongoDB session still passes when Redis JTI lookup errors
    const activeRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`);
    expect(activeRes.status).toBe(200);
    expect(sessionStore.findById).toHaveBeenCalledTimes(1);

    // Revoked MongoDB session is still rejected during Redis outage (never fails open)
    session.revokedAt = new Date(now.getTime() - 1000);
    const revokedRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`);
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);
  });

  it('fails closed with 503 SERVICE_UNAVAILABLE when authoritative MongoDB lookup throws', async () => {
    const now = new Date();
    const jwtService = makeJwtService();
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const jtiDenylist = createJtiDenylist({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => makeRedisMock(),
      logger: silentLogger,
    });

    const app = buildProtectedApp(
      createAuthenticateMiddleware({
        jwtService,
        jtiDenylist,
        sessionStore: {
          findById: vi.fn(async () => {
            throw new ServiceUnavailableError('DB down', ErrorCode.SERVICE_UNAVAILABLE);
          }),
          revokeSessionById: vi.fn(async () => undefined),
          touchLastActivity: vi.fn(async () => undefined),
        },
        userStore: {
          findById: vi.fn(async () => makeBaseUser()),
        },
        sessionPolicyProvider: createEnvSessionPolicyProvider({
          SESSION_INACTIVITY_TIMEOUT_MINUTES: 30,
        }),
        logger: silentLogger,
        now: () => now,
      }),
    );

    const res = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
  });

  it('rejects tokenVersion mismatch, inactive/locked/deactivated user, and missing/expired sessions', async () => {
    const now = new Date();
    const jwtService = makeJwtService();
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const jtiDenylist = createJtiDenylist({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => makeRedisMock(),
      logger: silentLogger,
    });

    let currentSession: AuthSessionRecord | null = makeBaseSession(now);
    let currentUser: AuthUserRecord | null = makeBaseUser();

    const app = buildProtectedApp(
      createAuthenticateMiddleware({
        jwtService,
        jtiDenylist,
        sessionStore: {
          findById: vi.fn(async () => currentSession),
          revokeSessionById: vi.fn(async () => undefined),
          touchLastActivity: vi.fn(async () => undefined),
        },
        userStore: {
          findById: vi.fn(async () => currentUser),
        },
        sessionPolicyProvider: createEnvSessionPolicyProvider({
          SESSION_INACTIVITY_TIMEOUT_MINUTES: 30,
        }),
        logger: silentLogger,
        now: () => now,
      }),
    );

    // 1. tokenVersion mismatch
    currentUser = makeBaseUser({ tokenVersion: 2 });
    expect(
      (await request(app).get('/protected').set('Authorization', `Bearer ${signed.accessToken}`))
        .status,
    ).toBe(401);

    // 2. LOCKED user
    currentUser = makeBaseUser({ status: 'LOCKED' });
    expect(
      (await request(app).get('/protected').set('Authorization', `Bearer ${signed.accessToken}`))
        .status,
    ).toBe(401);

    // 3. DEACTIVATED user
    currentUser = makeBaseUser({ status: 'DEACTIVATED' });
    expect(
      (await request(app).get('/protected').set('Authorization', `Bearer ${signed.accessToken}`))
        .status,
    ).toBe(401);

    // 4. Expired session
    currentUser = makeBaseUser();
    currentSession = makeBaseSession(now, { expiresAt: new Date(now.getTime() - 1000) });
    expect(
      (await request(app).get('/protected').set('Authorization', `Bearer ${signed.accessToken}`))
        .status,
    ).toBe(401);

    // 5. Missing session
    currentSession = null;
    expect(
      (await request(app).get('/protected').set('Authorization', `Bearer ${signed.accessToken}`))
        .status,
    ).toBe(401);
  });

  it('enforces inactivity timeout from MongoSessionPolicyProvider (system_settings override + env fallback)', async () => {
    const now = new Date();
    const jwtService = makeJwtService();
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });

    const jtiDenylist = createJtiDenylist({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => makeRedisMock(),
      logger: silentLogger,
    });

    let configuredSetting: Record<string, unknown> | null = {
      key: SESSION_INACTIVITY_SETTING_KEY,
      value: 10, // 10 minutes override in system_settings
    };

    const policyProvider = createMongoSessionPolicyProvider(
      () => ({
        readyState: 1,
        db: {
          collection: (name: string) => {
            expect(name).toBe(SYSTEM_SETTINGS_COLLECTION);
            return {
              findOne: vi.fn(async () => configuredSetting),
            };
          },
        },
      }),
      30,
      silentLogger,
    );

    // 11 minutes idle exceeds 10-minute system_settings override
    const idleSession = makeBaseSession(now, {
      lastActivityAt: new Date(now.getTime() - 11 * 60 * 1000),
    });
    const revokeSessionById = vi.fn(async () => undefined);
    const auditRecorder: AuthAuditRecorder = {
      record: vi.fn(async () => undefined),
    };

    const app = buildProtectedApp(
      createAuthenticateMiddleware({
        jwtService,
        jtiDenylist,
        sessionStore: {
          findById: vi.fn(async () => idleSession),
          revokeSessionById,
          touchLastActivity: vi.fn(async () => undefined),
        },
        userStore: {
          findById: vi.fn(async () => makeBaseUser()),
        },
        sessionPolicyProvider: policyProvider,
        logger: silentLogger,
        auditRecorder,
        now: () => now,
      }),
    );

    const timedOutRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`);
    expect(timedOutRes.status).toBe(401);
    expect(timedOutRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);
    expect(revokeSessionById).toHaveBeenCalledWith(
      '507f1f77bcf86cd799439012',
      SESSION_REVOKE_REASONS.INACTIVITY_TIMEOUT,
      now,
    );
    expect(auditRecorder.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SESSION_EXPIRED_INACTIVITY,
        reason: SESSION_REVOKE_REASONS.INACTIVITY_TIMEOUT,
      }),
    );

    // When system_settings value is invalid or missing, falls back to 30 minutes (11m idle passes)
    configuredSetting = { key: SESSION_INACTIVITY_SETTING_KEY, value: 99999 };
    const fallbackRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${signed.accessToken}`);
    expect(fallbackRes.status).toBe(200);
  });
});

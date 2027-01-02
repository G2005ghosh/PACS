/**
 * Live HTTP + MongoDB + Redis Authentication Lifecycle Integration Tests (R3)
 * ---------------------------------------------------------------------------
 * Exercises the full 11-step R3 auth lifecycle through `createApp(...)` against
 * live MongoDB (`INTEGRATION_MONGODB_URI` — NEVER `bfms_pacs_dev` or `admin`)
 * and live Security/Queue Redis instances.
 */
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Connection } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { parseEnv } from '../../src/config/env.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import { getAuthModels } from '../../src/modules/auth/models/index.js';
import { getRbacModels } from '../../src/modules/rbac/models/index.js';
import { seedRbacMetadata } from '../../src/modules/rbac/services/rbac.service.js';
import { createDatabaseManager, type DatabaseManager } from '../../src/database/mongoose.js';
import { createRedisManager, type RedisManager } from '../../src/redis/index.js';
import { ErrorCode } from '../../src/shared/errors.js';
import { redactUri } from '../../src/utils/redact.js';
import {
  assertSafeIntegrationMongoTarget,
  createSilentLogger,
  getIntegrationEnv,
  isTcpReachable,
} from './helpers.js';

const envConfig = getIntegrationEnv();
assertSafeIntegrationMongoTarget(envConfig.mongoUri, envConfig.mongoDatabaseName);

const [mongoReachable, securityReachable, queueReachable] = await Promise.all([
  isTcpReachable(envConfig.mongoUri, 1500),
  isTcpReachable(envConfig.redisSecurityUrl, 1500),
  isTcpReachable(envConfig.redisQueueUrl, 1500),
]);

if (!mongoReachable && envConfig.requireLiveMongo) {
  throw new Error(
    `INTEGRATION_REQUIRE_MONGO=true but MongoDB is unreachable at ${redactUri(envConfig.mongoUri)}`,
  );
}
if ((!securityReachable || !queueReachable) && envConfig.requireLiveRedis) {
  throw new Error(
    `INTEGRATION_REQUIRE_REDIS=true but Redis is unreachable (security=${String(securityReachable)}, queue=${String(queueReachable)})`,
  );
}

const allDepsReachable = mongoReachable && securityReachable && queueReachable;

const ALLOWED_ORIGIN = 'http://localhost:5173';
const TEST_PEPPER_V1 = 'live-auth-int-test-pepper-material-at-least-32-chars!';
const TEST_COOKIE_SECRET = 'live-auth-int-test-cookie-secret-at-least-32-chars!';
const TEST_BANK_DEK = 'live-auth-int-test-bank-dek-secret-at-least-32-ch!';
const TEST_BANK_HMAC = 'live-auth-int-test-bank-hmac-secret-at-least-32-c!';
const EPHEMERAL_LOGIN_ID = 'int_ephemeral_central_admin';
const EPHEMERAL_PASSWORD = `Int#Auth!${randomBytes(8).toString('hex')}`;

const rsaKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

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

describe.skipIf(!allDepsReachable)(
  `Live HTTP + MongoDB + Redis Auth Lifecycle [${envConfig.target}]`,
  () => {
    const logger = createSilentLogger();
    let dbManager: DatabaseManager;
    let redisManager: RedisManager;
    let connection: Connection;
    let app: ReturnType<typeof createApp>;

    beforeAll(async () => {
      assertSafeIntegrationMongoTarget(envConfig.mongoUri, envConfig.mongoDatabaseName);

      dbManager = createDatabaseManager({
        env: {
          MONGODB_URI: envConfig.mongoUri,
          MONGODB_DATABASE_NAME: envConfig.mongoDatabaseName,
          NODE_ENV: 'development',
        },
        logger,
      });
      await dbManager.connect();

      const rawConn = dbManager.getConnection();
      if (rawConn === null || rawConn.readyState !== 1) {
        throw new Error('Failed to establish live MongoDB connection for auth integration');
      }
      assertSafeIntegrationMongoTarget(envConfig.mongoUri, rawConn.db?.databaseName);
      connection = rawConn as unknown as Connection;

      redisManager = createRedisManager({
        env: {
          REDIS_SECURITY_URL: envConfig.redisSecurityUrl,
          REDIS_QUEUE_URL: envConfig.redisQueueUrl,
          REDIS_TLS_ENABLED: envConfig.redisTlsEnabled,
        },
        logger,
      });
      await redisManager.connectAll();

      const authModels = getAuthModels(connection);
      const rbacModels = getRbacModels(connection);
      await Promise.all([
        authModels.User.syncIndexes(),
        authModels.Session.syncIndexes(),
        authModels.PasswordResetToken.syncIndexes(),
        authModels.AuthAuditEvent.syncIndexes(),
        rbacModels.Permission.syncIndexes(),
        rbacModels.Role.syncIndexes(),
        rbacModels.Department.syncIndexes(),
      ]);

      const appEnv = parseEnv({
        NODE_ENV: 'test',
        PORT: '4000',
        MONGODB_URI: envConfig.mongoUri,
        ...(envConfig.mongoDatabaseName !== undefined
          ? { MONGODB_DATABASE_NAME: envConfig.mongoDatabaseName }
          : {}),
        REDIS_QUEUE_URL: envConfig.redisQueueUrl,
        REDIS_SECURITY_URL: envConfig.redisSecurityUrl,
        REDIS_TLS_ENABLED: String(envConfig.redisTlsEnabled),
        REDIS_KEY_PREFIX: envConfig.keyPrefix,
        CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
        TRUST_PROXY: 'false',
        REQUEST_BODY_LIMIT: '1mb',
        LOG_LEVEL: 'silent',
        AUTH_PEPPER_CURRENT_VERSION: '1',
        AUTH_PEPPER_V1: TEST_PEPPER_V1,
        AUTH_ARGON2_SALT_LENGTH: '16',
        JWT_ALGORITHM: 'RS256',
        JWT_ACTIVE_KID: 'int-auth-kid-1',
        JWT_PRIVATE_KEY_CURRENT: rsaKeys.privateKey,
        JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'int-auth-kid-1': rsaKeys.publicKey }),
        JWT_ISSUER: 'bfms-pacs-api',
        JWT_AUDIENCE: 'bfms-pacs-web',
        JWT_ACCESS_TTL: '15m',
        SESSION_ABSOLUTE_TTL: '8h',
        SESSION_INACTIVITY_TIMEOUT_MINUTES: '30',
        PASSWORD_RESET_TTL_MINUTES: '30',
        COOKIE_SIGNING_SECRET: TEST_COOKIE_SECRET,
        BANK_DEK_KEY_V1: TEST_BANK_DEK,
        BANK_HMAC_PEPPER_V1: TEST_BANK_HMAC,
        COOKIE_SECURE: 'false',
      });

      app = createApp({
        env: appEnv,
        logger,
        getDatabaseHealth: () => dbManager.getHealth(),
        getRedisSecurityHealth: () => redisManager.securityClient.getHealth(),
        getRedisQueueHealth: () => redisManager.queueClient.getHealth(),
        getDatabaseConnection: () => dbManager.getConnection(),
        getRedisSecurityClient: () => redisManager.securityClient.client,
      });
    });

    beforeEach(async () => {
      assertSafeIntegrationMongoTarget(envConfig.mongoUri, connection.db?.databaseName);

      const collections = await connection.db!.listCollections().toArray();
      for (const col of collections) {
        if (!col.name.startsWith('system.')) {
          await connection.db!.collection(col.name).deleteMany({});
        }
      }

      const sec = redisManager.securityClient.client as unknown as Redis;
      const que = redisManager.queueClient.client as unknown as Redis;
      for (const client of [sec, que]) {
        const keys = await client.keys(`${envConfig.keyPrefix}:*`);
        if (keys.length > 0) {
          await client.del(...keys);
        }
      }

      await seedRbacMetadata(connection);
      const { Role } = getRbacModels(connection);
      const { User } = getAuthModels(connection);
      const centralAdminRole = await Role.findOne({
        code: 'CENTRAL_ADMIN',
        isDeleted: false,
      }).exec();
      if (centralAdminRole === null) {
        throw new Error('Expected CENTRAL_ADMIN role to be seeded');
      }

      const hasher = createPasswordHasher({
        AUTH_PEPPER_CURRENT_VERSION: 1,
        AUTH_PEPPERS: { 1: TEST_PEPPER_V1 },
        AUTH_ARGON2_SALT_LENGTH: 16,
      });
      const hashed = await hasher.hashPassword(EPHEMERAL_PASSWORD);

      await User.create({
        loginId: EPHEMERAL_LOGIN_ID,
        fullName: 'Integration Central Admin',
        roleId: centralAdminRole._id,
        roleCode: 'CENTRAL_ADMIN',
        status: 'ACTIVE',
        mustChangePassword: false,
        passwordHash: hashed.hash,
        pepperVersion: 1,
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
    });

    afterAll(async () => {
      await Promise.allSettled([
        redisManager !== undefined ? redisManager.disconnectAll() : Promise.resolve(),
        dbManager !== undefined ? dbManager.disconnect() : Promise.resolve(),
      ]);
    });

    async function fetchCsrf() {
      const res = await request(app).get('/api/v1/auth/csrf');
      expect(res.status).toBe(200);
      const csrfToken = res.body.data.csrfToken as string;
      const cookieVal = extractCookieValue(getSetCookies(res), 'csrf_token');
      expect(csrfToken).toBeTruthy();
      expect(cookieVal).toBe(csrfToken);
      return { csrfToken, csrfCookie: `csrf_token=${csrfToken}` };
    }

    it('completes the full 11-step R3 live HTTP+Mongo+Redis auth lifecycle and rejects replay of rotated or logged-out refresh tokens', async () => {
      // 1-2. Readiness probe confirms MongoDB, Security Redis, and Queue Redis are all up
      const readyRes = await request(app).get('/health/ready');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body.data).toMatchObject({
        status: 'ready',
        application: 'up',
        dependencies: {
          database: { status: 'up' },
          redisSecurity: { status: 'up' },
          redisQueue: { status: 'up' },
        },
      });

      // 3. CSRF bootstrap + unauthenticated/invalid-credential negative checks
      const { csrfToken, csrfCookie } = await fetchCsrf();

      const unauthMe = await request(app).get('/api/v1/auth/me');
      expect(unauthMe.status).toBe(401);

      const badLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({ loginId: EPHEMERAL_LOGIN_ID, password: 'Wrong!Password#999' });
      expect(badLogin.status).toBe(401);
      expect(badLogin.body.error.code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);

      // 4. Login with ephemeral CENTRAL_ADMIN user
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie])
        .set('X-CSRF-Token', csrfToken)
        .send({
          loginId: EPHEMERAL_LOGIN_ID,
          password: EPHEMERAL_PASSWORD,
          roleCode: 'CENTRAL_ADMIN',
        });

      expect(loginRes.status).toBe(200);
      const accessToken1 = loginRes.body.data.accessToken as string;
      const sessionId1 = loginRes.body.data.sessionId as string;
      expect(loginRes.body.data.tokenType).toBe('Bearer');
      expect(typeof accessToken1).toBe('string');
      expect(typeof sessionId1).toBe('string');
      expect(loginRes.body.data.user).toMatchObject({
        loginId: EPHEMERAL_LOGIN_ID,
        roleCode: 'CENTRAL_ADMIN',
        status: 'ACTIVE',
        scope: { type: 'ALL' },
      });
      expect(loginRes.body.data.user.passwordHash).toBeUndefined();

      const refreshToken1 = extractCookieValue(getSetCookies(loginRes), 'refresh_token');
      expect(refreshToken1).toBeTruthy();

      // 5-7. GET /api/v1/auth/me confirms user, CENTRAL_ADMIN role, and ALL scope
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken1}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.sessionId).toBe(sessionId1);
      expect(meRes.body.data.user).toMatchObject({
        loginId: EPHEMERAL_LOGIN_ID,
        roleCode: 'CENTRAL_ADMIN',
        status: 'ACTIVE',
        scope: { type: 'ALL' },
      });

      // 8. GET /api/v1/auth/verify validates access token & authoritative principal
      const verifyRes = await request(app)
        .get('/api/v1/auth/verify')
        .set('Authorization', `Bearer ${accessToken1}`);
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.valid).toBe(true);
      expect(verifyRes.body.data.principal).toMatchObject({
        loginId: EPHEMERAL_LOGIN_ID,
        roleCode: 'CENTRAL_ADMIN',
        sessionId: sessionId1,
        scope: { type: 'ALL' },
      });

      // 9. Refresh-token rotation issues new accessToken, new sessionId, and new refresh_token cookie
      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${refreshToken1!}`])
        .set('X-CSRF-Token', csrfToken);

      expect(refreshRes.status).toBe(200);
      const accessToken2 = refreshRes.body.data.accessToken as string;
      const sessionId2 = refreshRes.body.data.sessionId as string;
      expect(accessToken2).toBeTruthy();
      expect(accessToken2).not.toBe(accessToken1);
      expect(sessionId2).toBeTruthy();
      expect(sessionId2).not.toBe(sessionId1);

      const refreshToken2 = extractCookieValue(getSetCookies(refreshRes), 'refresh_token');
      expect(refreshToken2).toBeTruthy();
      expect(refreshToken2).not.toBe(refreshToken1);

      const meAfterRefresh = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken2}`);
      expect(meAfterRefresh.status).toBe(200);
      expect(meAfterRefresh.body.data.sessionId).toBe(sessionId2);

      // Replay of rotated refreshToken1 must return 401 AUTH_SESSION_EXPIRED and revoke the family
      const replayRotatedRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${refreshToken1!}`])
        .set('X-CSRF-Token', csrfToken);
      expect(replayRotatedRes.status).toBe(401);
      expect(replayRotatedRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

      // Child refreshToken2 must also now be revoked due to family revocation
      const childAfterReuseRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie, `refresh_token=${refreshToken2!}`])
        .set('X-CSRF-Token', csrfToken);
      expect(childAfterReuseRes.status).toBe(401);
      expect(childAfterReuseRes.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

      // 10. Fresh login -> Logout revokes session and denies JTI in Redis
      const { csrfToken: csrf2, csrfCookie: csrfCookie2 } = await fetchCsrf();
      const login2Res = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie2])
        .set('X-CSRF-Token', csrf2)
        .send({ loginId: EPHEMERAL_LOGIN_ID, password: EPHEMERAL_PASSWORD });
      expect(login2Res.status).toBe(200);
      const accessToken3 = login2Res.body.data.accessToken as string;
      const refreshToken3 = extractCookieValue(getSetCookies(login2Res), 'refresh_token');
      expect(refreshToken3).toBeTruthy();

      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Authorization', `Bearer ${accessToken3}`)
        .set('Cookie', [csrfCookie2, `refresh_token=${refreshToken3!}`])
        .set('X-CSRF-Token', csrf2)
        .send({});
      expect(logoutRes.status).toBe(200);

      // Logged-out access token JTI is denied by Security Redis
      const meAfterLogout = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken3}`);
      expect(meAfterLogout.status).toBe(401);

      // 11. Reuse of revoked (logged-out) refresh token is rejected with 401 AUTH_SESSION_EXPIRED
      const replayLogoutRefresh = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', [csrfCookie2, `refresh_token=${refreshToken3!}`])
        .set('X-CSRF-Token', csrf2);
      expect(replayLogoutRefresh.status).toBe(401);
      expect(replayLogoutRefresh.body.error.code).toBe(ErrorCode.AUTH_SESSION_EXPIRED);

      // Verify immutable audit logs were persisted in MongoDB without leaking secrets
      const { AuthAuditEvent } = getAuthModels(connection);
      const auditEvents = await AuthAuditEvent.find({ actorLoginId: EPHEMERAL_LOGIN_ID })
        .sort({ createdAt: 1 })
        .lean()
        .exec();
      expect(auditEvents.length).toBeGreaterThanOrEqual(4);
      const serializedAudits = JSON.stringify(auditEvents);
      expect(serializedAudits).not.toContain(EPHEMERAL_PASSWORD);
      expect(serializedAudits).not.toContain(refreshToken1!);
      expect(serializedAudits).not.toContain(refreshToken3!);
    });
  },
);

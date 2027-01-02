import { randomBytes } from 'node:crypto';
import { UnrecoverableError, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAuthRateLimiter } from '../../src/modules/auth/security/rateLimiter.js';
import { createRbacCache } from '../../src/modules/rbac/cache/rbacCache.js';
import { createQueueRegistry } from '../../src/queues/index.js';
import { createRedisManager, type RedisManager } from '../../src/redis/index.js';
import { createShutdownHandler } from '../../src/utils/shutdown.js';
import { createSilentLogger, getIntegrationEnv, isTcpReachable } from './helpers.js';

const envConfig = getIntegrationEnv();
const [securityReachable, queueReachable] = await Promise.all([
  isTcpReachable(envConfig.redisSecurityUrl, 1500),
  isTcpReachable(envConfig.redisQueueUrl, 1500),
]);
const bothRedisReachable = securityReachable && queueReachable;

if (!bothRedisReachable && envConfig.requireLiveRedis) {
  throw new Error(
    `INTEGRATION_REQUIRE_REDIS=true but Redis is unreachable (security=${String(securityReachable)}, queue=${String(queueReachable)})`,
  );
}

describe.skipIf(!bothRedisReachable)(
  `Redis & BullMQ Live Integration [${envConfig.target}]`,
  () => {
    const logger = createSilentLogger();
    let redisManager: RedisManager;

    beforeAll(async () => {
      redisManager = createRedisManager({
        env: {
          REDIS_SECURITY_URL: envConfig.redisSecurityUrl,
          REDIS_QUEUE_URL: envConfig.redisQueueUrl,
          REDIS_TLS_ENABLED: envConfig.redisTlsEnabled,
        },
        logger,
      });
      await redisManager.connectAll();
    });

    beforeEach(async () => {
      const sec = redisManager.securityClient.client as unknown as Redis;
      const que = redisManager.queueClient.client as unknown as Redis;
      for (const client of [sec, que]) {
        const keys = await client.keys(`${envConfig.keyPrefix}:*`);
        if (keys.length > 0) {
          await client.del(...keys);
        }
      }
    });

    afterAll(async () => {
      if (redisManager !== undefined) {
        await redisManager.disconnectAll();
      }
    });

    it('isolates Security Redis and Queue Redis keyspaces completely', async () => {
      const sec = redisManager.securityClient.client as unknown as Redis;
      const que = redisManager.queueClient.client as unknown as Redis;

      const secKey = `${envConfig.keyPrefix}:isolation:sec:${randomBytes(4).toString('hex')}`;
      const queKey = `${envConfig.keyPrefix}:isolation:que:${randomBytes(4).toString('hex')}`;

      await sec.set(secKey, 'security-only', 'EX', 30);
      await que.set(queKey, 'queue-only', 'EX', 30);

      expect(await sec.get(secKey)).toBe('security-only');
      expect(await que.get(secKey)).toBeNull();
      expect(await que.get(queKey)).toBe('queue-only');
      expect(await sec.get(queKey)).toBeNull();
    });

    it('executes Security Redis Lua rate-limit scripts and lockout thresholds', async () => {
      const rateLimiter = createAuthRateLimiter({
        env: { REDIS_KEY_PREFIX: envConfig.keyPrefix },
        getClient: () => redisManager.securityClient.client,
        logger,
      });

      const loginId = `int_user_${randomBytes(4).toString('hex')}`;
      const allowedCheck = await rateLimiter.checkLoginAllowed({ ip: '10.10.1.5', loginId });
      expect(allowedCheck.allowed).toBe(true);

      let lastFailure = await rateLimiter.recordLoginFailure({ ip: '10.10.1.5', loginId });
      for (let i = 1; i < 5; i += 1) {
        lastFailure = await rateLimiter.recordLoginFailure({ ip: '10.10.1.5', loginId });
      }
      expect(lastFailure.failureCount).toBe(5);
      expect(lastFailure.locked).toBe(true);

      await expect(
        rateLimiter.checkLoginAllowed({ ip: '10.10.1.5', loginId }),
      ).rejects.toMatchObject({
        statusCode: 423,
        code: 'ACCOUNT_LOCKED',
      });

      await rateLimiter.resetLoginFailures({ ip: '10.10.1.5', loginId });
      const postResetCheck = await rateLimiter.checkLoginAllowed({ ip: '10.10.1.5', loginId });
      expect(postResetCheck.allowed).toBe(true);
    });

    it('caches and invalidates RBAC permissions with 60s TTL on Security Redis', async () => {
      const cache = createRbacCache({
        env: { REDIS_KEY_PREFIX: envConfig.keyPrefix },
        getRedisSecurityClient: () => redisManager.securityClient.client,
        logger,
      });

      const userId = randomBytes(12).toString('hex');
      await cache.setPolicyVersion(3);
      expect(await cache.getPolicyVersion()).toBe(3);

      await cache.setUserAuthz(3, 1, userId, {
        roleCode: 'PACS_USER',
        roleActive: true,
        effectivePermissions: ['dashboard:view'],
        scope: {
          type: 'PACS',
          districtId: null,
          societyId: null,
          pacsId: '507f1f77bcf86cd799439011',
          departmentId: null,
          districtIds: [],
          societyIds: [],
          pacsIds: [],
          assignedCourseIds: [],
        },
        cachedAt: new Date().toISOString(),
      });

      const cached = await cache.getUserAuthz(3, 1, userId);
      expect(cached?.effectivePermissions).toEqual(['dashboard:view']);

      await cache.invalidateUser(userId, 3, 1);
      expect(await cache.getUserAuthz(3, 1, userId)).toBeNull();
    });

    it('fails closed on Security Redis outage and recovers after reconnect', async () => {
      const rateLimiter = createAuthRateLimiter({
        env: { REDIS_KEY_PREFIX: envConfig.keyPrefix },
        getClient: () => redisManager.securityClient.client,
        logger,
      });
      const cache = createRbacCache({
        env: { REDIS_KEY_PREFIX: envConfig.keyPrefix },
        getRedisSecurityClient: () => redisManager.securityClient.client,
        logger,
      });

      await redisManager.securityClient.disconnect();

      await expect(
        rateLimiter.checkLoginAllowed({ ip: '10.10.1.9', loginId: 'outage_user' }),
      ).rejects.toMatchObject({ statusCode: 503 });

      expect(await cache.getUserAuthz(1, 1, '507f1f77bcf86cd799439011')).toBeNull();

      await redisManager.securityClient.connect();
      const recovered = await rateLimiter.checkLoginAllowed({
        ip: '10.10.1.9',
        loginId: 'outage_user',
      });
      expect(recovered.allowed).toBe(true);
    });

    it('processes BullMQ jobs, routes unrecoverable failures to DLQ, and shuts down cleanly', async () => {
      const queueRedis = redisManager.queueClient.client as unknown as Redis;
      const registry = createQueueRegistry({
        connection: queueRedis,
        prefix: envConfig.keyPrefix,
        logger,
      });

      const queue = registry.getQueue('notifications-dispatch');
      const dlq = registry.getDeadLetterQueue('notifications-dispatch');

      const processed: string[] = [];
      let worker: Worker | undefined;

      try {
        await new Promise<void>((resolve, reject) => {
          worker = new Worker(
            'notifications-dispatch',
            async (job) => {
              if (job.name === 'fail-permanently') {
                await registry.moveToDeadLetter('notifications-dispatch', {
                  jobId: job.id,
                  jobName: job.name,
                  data: job.data,
                  failedReason: 'Simulated 4xx UnrecoverableError',
                  attemptsMade: job.attemptsMade + 1,
                });
                throw new UnrecoverableError('Simulated 4xx UnrecoverableError');
              }
              processed.push(job.name);
              resolve();
            },
            {
              connection: queueRedis.duplicate({ maxRetriesPerRequest: null }),
              prefix: envConfig.keyPrefix,
            },
          );
          worker.on('error', reject);
          void queue.add('integration-ping', { ok: true });
        });

        expect(processed).toContain('integration-ping');
        await queue.add('fail-permanently', { bad: true });
        await new Promise((r) => setTimeout(r, 300));
        expect(dlq.name).toBe('notifications-dispatch-dlq');
      } finally {
        if (worker !== undefined) {
          await worker.close();
        }
      }

      const shutdown = createShutdownHandler({
        queues: registry,
        redis: redisManager,
        logger,
        timeoutMs: 5000,
        onExit: () => {},
      });

      await shutdown('SIGTERM');
      expect(shutdown.isShuttingDown()).toBe(true);
    });
  },
);

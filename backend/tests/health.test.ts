/**
 * Mocked HTTP unit tests for /health, /health/live, /health/ready and /api/v1/health/*
 * (`src/routes/health.routes.ts`).
 *
 * NOTE: Pure Supertest HTTP tests using mocked dependency health callbacks.
 * They do NOT connect to any live MongoDB or Redis infrastructure.
 */

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { ErrorCode } from '../src/shared/errors.js';
import type { DependencyHealth } from '../src/types/health.js';

interface HealthMocks {
  db?: () => Promise<DependencyHealth>;
  redisSecurity?: () => Promise<DependencyHealth>;
  redisQueue?: () => Promise<DependencyHealth>;
}

function buildHealthTestApp(mocks: HealthMocks = {}) {
  const env = parseEnv({
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_test',
    REDIS_QUEUE_URL: 'redis://localhost:6379/0',
    REDIS_SECURITY_URL: 'redis://localhost:6379/1',
    LOG_LEVEL: 'silent',
  });
  const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

  return createApp({
    env,
    logger,
    getDatabaseHealth: mocks.db ?? (async () => ({ status: 'up', latencyMs: 2 })),
    getRedisSecurityHealth: mocks.redisSecurity ?? (async () => ({ status: 'up', latencyMs: 1 })),
    getRedisQueueHealth: mocks.redisQueue ?? (async () => ({ status: 'up', latencyMs: 1 })),
    getUptimeSeconds: () => 42,
  });
}

describe('Health endpoints — /health/live, /health/ready, /health', () => {
  it.each(['/health/live', '/api/v1/health/live'])(
    '%s always returns 200 live with Cache-Control: no-store even when all dependencies are down',
    async (endpoint) => {
      const app = buildHealthTestApp({
        db: async () => ({ status: 'down', message: 'Unavailable' }),
        redisSecurity: async () => ({ status: 'down', message: 'Unavailable' }),
        redisQueue: async () => ({ status: 'down', message: 'Unavailable' }),
      });

      const res = await request(app).get(endpoint).set('X-Request-Id', 'live-req-1').expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        success: true,
        data: {
          status: 'live',
          application: 'up',
          uptimeSeconds: 42,
        },
        requestId: 'live-req-1',
      });
      expect(typeof res.body.data.timestamp).toBe('string');
    },
  );

  it.each(['/health/ready', '/api/v1/health/ready'])(
    '%s returns 200 ready only when database, redisSecurity, and redisQueue are all up',
    async (endpoint) => {
      const app = buildHealthTestApp();
      const res = await request(app).get(endpoint).set('X-Request-Id', 'ready-req-1').expect(200);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        success: true,
        data: {
          status: 'ready',
          application: 'up',
          dependencies: {
            database: { status: 'up', latencyMs: 2 },
            redisSecurity: { status: 'up', latencyMs: 1 },
            redisQueue: { status: 'up', latencyMs: 1 },
          },
        },
        requestId: 'ready-req-1',
      });
    },
  );

  it.each([
    [
      'database down',
      { db: async (): Promise<DependencyHealth> => ({ status: 'down', message: 'secret leak' }) },
    ],
    [
      'redisSecurity down',
      {
        redisSecurity: async (): Promise<DependencyHealth> => ({
          status: 'down',
          message: 'redis://pass@host',
        }),
      },
    ],
    [
      'redisQueue down',
      {
        redisQueue: async (): Promise<DependencyHealth> => ({
          status: 'down',
          message: 'raw driver msg',
        }),
      },
    ],
  ])(
    '/health/ready and /api/v1/health/ready return 503 SERVICE_UNAVAILABLE when %s',
    async (_label, mocks) => {
      const app = buildHealthTestApp(mocks);

      for (const endpoint of ['/health/ready', '/api/v1/health/ready']) {
        const res = await request(app).get(endpoint).expect(503);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toMatchObject({
          success: false,
          data: {
            status: 'not_ready',
            application: 'up',
          },
          error: {
            code: ErrorCode.SERVICE_UNAVAILABLE,
            message: 'Required dependencies are unavailable',
            details: [],
          },
        });
        const serialized = JSON.stringify(res.body);
        expect(serialized).not.toContain('secret leak');
        expect(serialized).not.toContain('redis://pass@host');
        expect(serialized).not.toContain('raw driver msg');
      }
    },
  );

  it.each(['/health', '/api/v1/health'])(
    '%s returns 200 healthy when all dependencies are up',
    async (endpoint) => {
      const app = buildHealthTestApp();
      const res = await request(app).get(endpoint).expect(200);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        success: true,
        data: {
          status: 'healthy',
          application: 'up',
          dependencies: {
            database: { status: 'up', latencyMs: 2 },
            redisSecurity: { status: 'up', latencyMs: 1 },
            redisQueue: { status: 'up', latencyMs: 1 },
          },
        },
      });
    },
  );

  it('returns 503 degraded without leaking URIs/passwords when any health probe rejects unexpectedly', async () => {
    const app = buildHealthTestApp({
      db: async () => {
        throw new Error('mongodb+srv://admin:TopSecretMongoPass@cluster0.internal/bfms failed');
      },
      redisSecurity: async () => {
        throw new Error('rediss://default:TopSecretRedisPass@sec.internal:6380 ECONNREFUSED');
      },
      redisQueue: async () => ({ status: 'up', latencyMs: 3 }),
    });

    for (const endpoint of ['/health', '/api/v1/health', '/health/ready']) {
      const res = await request(app).get(endpoint).expect(503);
      expect(res.body.success).toBe(false);
      expect(res.body.data.application).toBe('up');
      expect(res.body.data.dependencies.database).toEqual({
        status: 'down',
        message: 'Unavailable',
      });
      expect(res.body.data.dependencies.redisSecurity).toEqual({
        status: 'down',
        message: 'Unavailable',
      });
      expect(res.body.data.dependencies.redisQueue).toEqual({
        status: 'up',
        latencyMs: 3,
      });
      expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('TopSecretMongoPass');
      expect(serialized).not.toContain('TopSecretRedisPass');
      expect(serialized).not.toContain('mongodb+srv://');
      expect(serialized).not.toContain('rediss://');
      expect(serialized).not.toContain('ECONNREFUSED');
    }
  });
});

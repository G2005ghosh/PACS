/**
 * Gate 2 Challenger regression tests covering boundary, security, concurrency,
 * and timeout edge cases across env, middleware, database, queues, and shutdown.
 *
 * NOTE: Pure in-memory unit/HTTP tests using mocked factories where external
 * infrastructure is involved (no live MongoDB or Redis required).
 */

import { EventEmitter } from 'node:events';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { parseTrustProxy } from '../src/config/security.js';
import { createDatabaseManager, type DatabaseConnectionLike } from '../src/database/mongoose.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware, resolveRequestId } from '../src/middleware/requestId.js';
import { validateRequest } from '../src/middleware/validate.js';
import { classifyQueueError, toUnrecoverableIf4xx } from '../src/queues/errors.js';
import { buildDeterministicJobId } from '../src/queues/jobIds.js';
import { ErrorCode } from '../src/shared/errors.js';
import { redactSecretsInText } from '../src/utils/redact.js';
import { createShutdownHandler, type ShutdownServerLike } from '../src/utils/shutdown.js';

function makeBaseDevEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_dev',
    REDIS_QUEUE_URL: 'redis://localhost:6379',
    REDIS_SECURITY_URL: 'redis://localhost:6380',
    ...overrides,
  };
}

describe('Challenger boundary probes — Env & TRUST_PROXY', () => {
  it.each([
    '0:0:0:0:0:0:0:0/0',
    '0.0.0.0/00',
    '-1',
    '1.5',
    '+1',
    '1e2',
    '10.0.0.1/33',
    '2001:db8::/129',
    'loopback,',
    '   ',
  ])('rejects invalid TRUST_PROXY edge case %j', (value) => {
    expect(() => parseTrustProxy(value)).toThrow();
  });

  it('normalizes whitespace around comma-separated TRUST_PROXY presets and IPs', () => {
    expect(parseTrustProxy('  loopback ,  uniquelocal  ')).toEqual(['loopback', 'uniquelocal']);
    expect(parseTrustProxy('  127.0.0.1 , ::1  ')).toEqual(['127.0.0.1', '::1']);
  });

  it.each([
    ['credentials vs plain', 'redis://user:pass@localhost:6379', 'redis://localhost:6379'],
    ['uppercase host', 'redis://LOCALHOST:6379', 'redis://localhost:6379'],
    [':6379 vs omitted port', 'redis://localhost:6379', 'redis://localhost'],
    ['trailing slash', 'redis://localhost:6379/', 'redis://localhost:6379'],
    ['/0 vs omitted DB', 'redis://localhost:6379/0', 'redis://localhost:6379'],
    ['IPv6 host', 'redis://[::1]:6379', 'redis://[::1]/0'],
    ['IPv6 expanded vs compressed', 'redis://[0:0:0:0:0:0:0:1]:6379', 'redis://[::1]:6379'],
    ['query params', 'redis://localhost:6379?family=4', 'redis://localhost:6379/0'],
  ])('rejects equivalent normalized Redis targets (%s)', (_label, qUrl, sUrl) => {
    expect(() =>
      parseEnv(makeBaseDevEnv({ REDIS_QUEUE_URL: qUrl, REDIS_SECURITY_URL: sUrl })),
    ).toThrow(/REDIS_SECURITY_URL/);
  });

  it('rejects AUTH_PEPPER_CURRENT_VERSION=2 in production when only AUTH_PEPPER_V1 is provided', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://cluster.example.internal/bfms_pacs_prod',
        REDIS_QUEUE_URL: 'rediss://queue.internal:6379',
        REDIS_SECURITY_URL: 'rediss://security.internal:6380',
        REDIS_TLS_ENABLED: 'true',
        REDIS_KEY_PREFIX: 'bfms:prod',
        CORS_ALLOWED_ORIGINS: 'https://pacs.example.org',
        TRUST_PROXY: '1',
        AUTH_PEPPER_CURRENT_VERSION: '2',
        AUTH_PEPPER_V1: 'a'.repeat(32),
        JWT_ACTIVE_KID: 'prod-key-1',
        JWT_PRIVATE_KEY_CURRENT: 'kms://key',
        JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'prod-key-1': 'pub' }),
        COOKIE_SIGNING_SECRET: 'b'.repeat(32),
        BANK_DEK_KEY_V1: 'c'.repeat(32),
        BANK_HMAC_PEPPER_V1: 'd'.repeat(32),
      }),
    ).toThrow(/AUTH_PEPPER_V2/);
  });
});

describe('Challenger boundary probes — Middleware, CORS, Request ID & Validation', () => {
  it('blocks nested arrays with $ operators/dotted keys, top-level arrays, urlencoded dots, and strict JSON primitives', async () => {
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    const app = express();
    app.use(requestIdMiddleware);
    app.use(express.json({ limit: '1kb', strict: true }));
    app.use(express.urlencoded({ extended: false, limit: '1kb' }));
    app.post(
      '/items',
      validateRequest({
        query: z.record(z.string(), z.unknown()).optional(),
        body: z.any(),
      }),
      (req, res) => {
        res.json({ ok: true, body: req.body });
      },
    );
    app.use(createErrorHandler(logger));

    const nestedArrayDollar = await request(app)
      .post('/items')
      .send({ items: [{ $gt: 1 }] })
      .expect(400);
    expect(nestedArrayDollar.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(nestedArrayDollar.body.error.details[0]?.path).toBe('body.items[0].$gt');

    const nestedArrayDot = await request(app)
      .post('/items')
      .send({ nested: { arr: [{ 'a.b': 1 }] } })
      .expect(400);
    expect(nestedArrayDot.body.error.details[0]?.path).toBe('body.nested.arr[0].a.b');

    const topLevelArrayWhere = await request(app)
      .post('/items')
      .send([{ $where: '1==1' }])
      .expect(400);
    expect(topLevelArrayWhere.body.error.details[0]?.path).toBe('body[0].$where');

    const queryNestedDollar = await request(app)
      .post('/items?items[0][$gt]=1')
      .send({})
      .expect(400);
    expect(queryNestedDollar.body.error.details[0]?.path).toBe('query.items[0].$gt');

    const urlencodedDot = await request(app).post('/items').type('form').send('a.b=1').expect(400);
    expect(urlencodedDot.body.error.details[0]?.path).toBe('body.a.b');

    const primitiveJson = await request(app)
      .post('/items')
      .set('Content-Type', 'application/json')
      .send('"primitive-string"')
      .expect(400);
    expect(primitiveJson.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
  });

  it('handles CORS preflight OPTIONS, rejects literal "null" Origin, and sanitizes X-Request-Id injection/length', async () => {
    const env = parseEnv(
      makeBaseDevEnv({
        NODE_ENV: 'test',
        REDIS_QUEUE_URL: 'redis://localhost:6379/0',
        REDIS_SECURITY_URL: 'redis://localhost:6379/1',
        LOG_LEVEL: 'silent',
      }),
    );
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    const app = createApp({
      env,
      logger,
      getDatabaseHealth: async () => ({ status: 'up', latencyMs: 1 }),
      getRedisSecurityHealth: async () => ({ status: 'up', latencyMs: 1 }),
      getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
    });

    const preflightAllowed = await request(app)
      .options('/api/v1')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(preflightAllowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const preflightNull = await request(app)
      .options('/api/v1')
      .set('Origin', 'null')
      .set('Access-Control-Request-Method', 'GET')
      .expect(403);
    expect(preflightNull.body.error.code).toBe(ErrorCode.FORBIDDEN);

    const getNullOrigin = await request(app).get('/api/v1').set('Origin', 'null').expect(403);
    expect(getNullOrigin.body.error.code).toBe(ErrorCode.FORBIDDEN);

    const exactMax = 'a'.repeat(128);
    const accepted = await request(app)
      .get('/health/live')
      .set('X-Request-Id', exactMax)
      .expect(200);
    expect(accepted.headers['x-request-id']).toBe(exactMax);

    const tooLong = 'a'.repeat(129);
    const replaced = await request(app)
      .get('/health/live')
      .set('X-Request-Id', tooLong)
      .expect(200);
    expect(replaced.headers['x-request-id']).not.toBe(tooLong);
    expect(replaced.headers['x-request-id']).toHaveLength(36);

    // Header injection with CRLF is rejected by resolveRequestId
    const injected = resolveRequestId('req-1\r\nX-Injected: evil');
    expect(injected).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });
});

describe('Challenger concurrency, timeout, queue & shutdown probes', () => {
  it('coalesces concurrent database.connect() calls to a single openUri', async () => {
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    let createCalls = 0;
    let openCalls = 0;

    const manager = createDatabaseManager({
      env: { MONGODB_URI: 'mongodb://localhost:27017/bfms_test', NODE_ENV: 'test' },
      logger,
      createConnection: () => {
        createCalls += 1;
        const emitter = new EventEmitter();
        let readyState = 0;
        const conn = Object.assign(emitter, {
          openUri: async () => {
            openCalls += 1;
            await new Promise((resolve) => setTimeout(resolve, 25));
            readyState = 1;
            emitter.emit('connected');
          },
          close: async () => {
            readyState = 0;
          },
        }) as unknown as DatabaseConnectionLike;
        Object.defineProperty(conn, 'readyState', { get: () => readyState });
        Object.defineProperty(conn, 'db', {
          get: () => ({ admin: () => ({ ping: async () => ({ ok: 1 }) }) }),
        });
        return conn;
      },
    });

    await Promise.all([manager.connect(), manager.connect(), manager.connect()]);
    expect(createCalls).toBe(1);
    expect(openCalls).toBe(1);
    await manager.disconnect();
  });

  it('bounds default database ping() timeout to 1500ms', async () => {
    vi.useFakeTimers();
    try {
      const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
      const manager = createDatabaseManager({
        env: { MONGODB_URI: 'mongodb://localhost:27017/bfms_test', NODE_ENV: 'test' },
        logger,
        createConnection: () => {
          const emitter = new EventEmitter();
          const conn = Object.assign(emitter, {
            openUri: async () => {},
            close: async () => {},
          }) as unknown as DatabaseConnectionLike;
          Object.defineProperty(conn, 'readyState', { get: () => 1 });
          Object.defineProperty(conn, 'db', {
            get: () => ({ admin: () => ({ ping: () => new Promise(() => {}) }) }),
          });
          return conn;
        },
      });

      await manager.connect();
      const healthPromise = manager.getHealth();
      await vi.advanceTimersByTimeAsync(1500);
      const health = await healthPromise;
      expect(health).toMatchObject({ status: 'down', message: 'Unavailable' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('classifies Axios response.status, statusCode, status, 408, 429, and special jobId characters', () => {
    const axios400 = Object.assign(new Error('Request failed'), { response: { status: 400 } });
    const statusCode422 = { statusCode: 422, message: 'Unprocessable' };
    const status404 = { status: 404, message: 'Not Found' };
    const status408 = { status: 408, message: 'Timeout' };
    const axios429 = { response: { status: 429 }, message: 'Too Many Requests' };

    expect(classifyQueueError(axios400).recoverable).toBe(false);
    expect(toUnrecoverableIf4xx(axios400).name).toBe('UnrecoverableError');
    expect(classifyQueueError(statusCode422).recoverable).toBe(false);
    expect(classifyQueueError(status404).recoverable).toBe(false);
    expect(classifyQueueError(status408).recoverable).toBe(true);
    expect(classifyQueueError(axios429).recoverable).toBe(true);
    expect(toUnrecoverableIf4xx(axios429).name).not.toBe('UnrecoverableError');

    expect(buildDeterministicJobId(['  hello world! ', 'foo/bar:baz@1'])).toBe(
      'hello-world__foo-bar-baz-1',
    );
    expect(() => buildDeterministicJobId([':::/!@#'])).toThrow();
  });

  it('handles duplicate signals and slow drain exceeding timeoutMs via single forced exit', async () => {
    vi.useFakeTimers();
    try {
      const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
      const emitter = new EventEmitter();
      const onExit = vi.fn();

      const server: ShutdownServerLike = {
        listening: true,
        close(cb) {
          setTimeout(() => cb(), 20);
        },
      };

      const shutdown = createShutdownHandler({
        server,
        queues: {
          closeAll: () => new Promise(() => {}),
        },
        logger,
        timeoutMs: 100,
        onExit,
      });

      const unregister = shutdown.registerSignals(emitter);
      emitter.emit('SIGTERM');
      emitter.emit('SIGINT');

      await vi.advanceTimersByTimeAsync(100);
      expect(onExit).toHaveBeenCalledTimes(1);
      expect(onExit).toHaveBeenCalledWith(1);
      unregister();
    } finally {
      vi.useRealTimers();
    }
  });

  it('redacts mixed-case Basic credentials and quoted/JSON key-value secrets in redactSecretsInText', () => {
    const mixedBasic = redactSecretsInText('Authorization: BaSiC dXNlcjpwYXNz');
    expect(mixedBasic).not.toContain('dXNlcjpwYXNz');

    const quotedSecrets = redactSecretsInText(
      'Config failed: password="MySecret123" token=\'MyTok456\'',
    );
    expect(quotedSecrets).not.toContain('MySecret123');
    expect(quotedSecrets).not.toContain('MyTok456');

    const jsonSecrets = redactSecretsInText(
      'Upstream error: {"password":"jsonSecret","access_token":"jsonTok"}',
    );
    expect(jsonSecrets).not.toContain('jsonSecret');
    expect(jsonSecrets).not.toContain('jsonTok');
  });
});

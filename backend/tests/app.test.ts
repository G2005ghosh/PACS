/**
 * Mocked HTTP integration/unit tests for Express app initialization, security headers,
 * CORS allowlist, Request ID, 404, validateRequest, and errorHandler (`src/app.ts`, `src/middleware/*`).
 *
 * NOTE: Pure in-memory Supertest HTTP tests with mocked health providers (no live DB/Redis).
 */

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { notFoundHandler } from '../src/middleware/notFound.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { validateRequest } from '../src/middleware/validate.js';
import { ConflictError, ErrorCode, ForbiddenError, RateLimitError } from '../src/shared/errors.js';
import { sendSuccess } from '../src/shared/httpResponse.js';
import type { EnvConfig } from '../src/types/env.js';

function makeTestEnv(overrides: Record<string, string | undefined> = {}): EnvConfig {
  return parseEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_test',
    REDIS_QUEUE_URL: 'redis://localhost:6379/0',
    REDIS_SECURITY_URL: 'redis://localhost:6379/1',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173,https://pacs.example.org',
    TRUST_PROXY: 'false',
    REQUEST_BODY_LIMIT: '1mb',
    LOG_LEVEL: 'silent',
    ...overrides,
  });
}

function makeTestApp(envOverrides: Record<string, string | undefined> = {}) {
  const env = makeTestEnv(envOverrides);
  const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: env.NODE_ENV });
  return createApp({
    env,
    logger,
    getDatabaseHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getRedisSecurityHealth: async () => ({ status: 'up', latencyMs: 1 }),
    getRedisQueueHealth: async () => ({ status: 'up', latencyMs: 1 }),
  });
}

describe('createApp — initialization, Helmet, CORS, Request ID, /api/v1 & 404', () => {
  it('configures trust proxy safely and disables x-powered-by', () => {
    const appFalse = makeTestApp({ TRUST_PROXY: 'false' });
    expect(appFalse.get('x-powered-by')).toBe(false);
    expect(appFalse.get('trust proxy')).toBe(false);

    const appHops = makeTestApp({ TRUST_PROXY: '1' });
    expect(appHops.get('trust proxy')).toBe(1);

    const appSubnets = makeTestApp({ TRUST_PROXY: 'loopback, uniquelocal' });
    expect(appSubnets.get('trust proxy')).toEqual(['loopback', 'uniquelocal']);
  });

  it('sets strict Helmet security headers and exposes /api/v1 foundation status', async () => {
    const app = makeTestApp();
    const res = await request(app).get('/api/v1').expect(200);

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');

    expect(res.body).toMatchObject({
      success: true,
      data: {
        service: 'bfms-pacs-api',
        version: 'v1',
        phase: 'foundation',
      },
    });
    expect(typeof res.body.requestId).toBe('string');
    expect(res.headers['x-request-id']).toBe(res.body.requestId);
  });

  it('enforces explicit CORS allowlist: allows listed origin and no-Origin, rejects unlisted with 403 FORBIDDEN', async () => {
    const app = makeTestApp();

    // No Origin header -> allowed
    const noOriginRes = await request(app).get('/api/v1').expect(200);
    expect(noOriginRes.headers['access-control-allow-origin']).toBeUndefined();

    // Listed Origin -> allowed with credentials, no wildcard
    const allowedRes = await request(app)
      .get('/api/v1')
      .set('Origin', 'https://pacs.example.org')
      .expect(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('https://pacs.example.org');
    expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

    // Unlisted Origin -> 403 FORBIDDEN canonical error, no reflection or '*'
    const rejectedRes = await request(app)
      .get('/api/v1')
      .set('Origin', 'https://evil.example.com')
      .expect(403);
    expect(rejectedRes.headers['access-control-allow-origin']).toBeUndefined();
    expect(rejectedRes.body).toMatchObject({
      success: false,
      error: {
        code: ErrorCode.FORBIDDEN,
        message: 'Origin not allowed by CORS policy',
      },
    });
  });

  it('propagates valid X-Request-Id and regenerates when missing or invalid', async () => {
    const app = makeTestApp();

    const validId = 'req-trace_12345';
    const propagated = await request(app).get('/api/v1').set('X-Request-Id', validId).expect(200);
    expect(propagated.headers['x-request-id']).toBe(validId);
    expect(propagated.body.requestId).toBe(validId);

    const invalidId = 'bad request id with spaces!';
    const regenerated = await request(app)
      .get('/api/v1')
      .set('X-Request-Id', invalidId)
      .expect(200);
    expect(regenerated.headers['x-request-id']).not.toBe(invalidId);
    expect(regenerated.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(regenerated.body.requestId).toBe(regenerated.headers['x-request-id']);
  });

  it('returns canonical 404 NOT_FOUND for unmatched routes', async () => {
    const app = makeTestApp();

    for (const path of ['/non-existent', '/api/v1/non-existent']) {
      const res = await request(app).get(path).set('X-Request-Id', 'req-404').expect(404);
      expect(res.body).toEqual({
        success: false,
        error: {
          code: ErrorCode.NOT_FOUND,
          message: 'Route not found',
          details: [],
        },
        requestId: 'req-404',
      });
    }
  });
});

describe('validateRequest & errorHandler middleware', () => {
  function buildMiddlewareHarnessApp(bodyLimit = '1kb') {
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    const app = express();
    app.use(requestIdMiddleware);
    app.use(express.json({ limit: bodyLimit, strict: true }));

    app.post(
      '/test/items/:itemId',
      validateRequest({
        params: z.object({ itemId: z.string().regex(/^[a-z0-9-]+$/) }),
        query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
        body: z.object({
          name: z.string().min(2),
          meta: z.record(z.string(), z.unknown()).optional(),
        }),
      }),
      (req, res) => {
        sendSuccess(
          res,
          200,
          {
            params: req.params,
            validatedQuery: req.validatedQuery,
            body: req.body,
          },
          req.requestId ?? 'unknown',
        );
      },
    );

    app.get('/test/app-error/forbidden', () => {
      throw new ForbiddenError('Scope empty', ErrorCode.SCOPE_EMPTY_DENIED);
    });

    app.get('/test/app-error/conflict', () => {
      throw new ConflictError('Stale version');
    });

    app.get('/test/app-error/rate-limit', () => {
      throw new RateLimitError('Slow down');
    });

    app.get('/test/zod-error', () => {
      z.object({ count: z.number() }).parse({ count: 'not-a-number' });
    });

    app.get('/test/unknown-error', () => {
      throw new Error('Internal DB password=superSecretValue failed at line 42');
    });

    app.use(notFoundHandler);
    app.use(createErrorHandler(logger));
    return app;
  }

  it('validates params, query, and body and populates req.validatedQuery', async () => {
    const app = buildMiddlewareHarnessApp();
    const res = await request(app)
      .post('/test/items/pacs-01?page=3')
      .send({ name: 'Coop Society' })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      params: { itemId: 'pacs-01' },
      validatedQuery: { page: 3 },
      body: { name: 'Coop Society' },
    });
  });

  it('returns 400 VALIDATION_ERROR with field details on Zod schema failure', async () => {
    const app = buildMiddlewareHarnessApp();

    const badBody = await request(app).post('/test/items/pacs-01').send({ name: 'x' }).expect(400);
    expect(badBody.body.success).toBe(false);
    expect(badBody.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(badBody.body.error.details[0]?.path).toBe('body.name');

    const badParams = await request(app)
      .post('/test/items/INVALID!')
      .send({ name: 'Valid Name' })
      .expect(400);
    expect(badParams.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(badParams.body.error.details[0]?.path).toBe('params.itemId');

    const badQuery = await request(app)
      .post('/test/items/pacs-01?page=0')
      .send({ name: 'Valid Name' })
      .expect(400);
    expect(badQuery.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(badQuery.body.error.details[0]?.path).toBe('query.page');
  });

  it('rejects NoSQL operator keys ($, .) and prototype-pollution keys with 400 VALIDATION_ERROR', async () => {
    const app = buildMiddlewareHarnessApp();

    // $ operator key in JSON body
    const dollarBody = await request(app)
      .post('/test/items/pacs-01')
      .send({ name: 'Valid', meta: { $ne: '' } })
      .expect(400);
    expect(dollarBody.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(dollarBody.body.error.details[0]?.path).toBe('body.meta.$ne');

    // Dotted key in JSON body
    const dottedBody = await request(app)
      .post('/test/items/pacs-01')
      .send({ name: 'Valid', meta: { 'user.role': 'admin' } })
      .expect(400);
    expect(dottedBody.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(dottedBody.body.error.details[0]?.path).toBe('body.meta.user.role');

    // $ operator in query string
    const dollarQuery = await request(app)
      .post('/test/items/pacs-01?$gt=1')
      .send({ name: 'Valid' })
      .expect(400);
    expect(dollarQuery.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);

    // Prototype pollution keys via raw JSON string
    for (const protoPayload of [
      '{"name":"Valid","meta":{"__proto__":{"polluted":true}}}',
      '{"name":"Valid","meta":{"constructor":{"polluted":true}}}',
      '{"name":"Valid","meta":{"prototype":{"polluted":true}}}',
    ]) {
      const protoRes = await request(app)
        .post('/test/items/pacs-01')
        .set('Content-Type', 'application/json')
        .send(protoPayload)
        .expect(400);
      expect(protoRes.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    }
  });

  it('maps AppError, ZodError, malformed JSON, oversized body, and unknown errors canonically', async () => {
    const app = buildMiddlewareHarnessApp('1kb');

    const forbidden = await request(app).get('/test/app-error/forbidden').expect(403);
    expect(forbidden.body.error.code).toBe(ErrorCode.SCOPE_EMPTY_DENIED);

    const conflict = await request(app).get('/test/app-error/conflict').expect(409);
    expect(conflict.body.error.code).toBe(ErrorCode.CONFLICT_STALE_VERSION);

    const rateLimit = await request(app).get('/test/app-error/rate-limit').expect(429);
    expect(rateLimit.body.error.code).toBe(ErrorCode.RATE_LIMITED);

    const zodErr = await request(app).get('/test/zod-error').expect(400);
    expect(zodErr.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(zodErr.body.error.details[0]?.path).toBe('count');

    const malformedJson = await request(app)
      .post('/test/items/pacs-01')
      .set('Content-Type', 'application/json')
      .send('{"name": ')
      .expect(400);
    expect(malformedJson.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(malformedJson.body.error.message).toBe('Malformed JSON request body');

    const oversized = await request(app)
      .post('/test/items/pacs-01')
      .send({ name: 'x'.repeat(2048) })
      .expect(413);
    expect(oversized.body.error.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);

    const unknown = await request(app).get('/test/unknown-error').expect(500);
    expect(unknown.body).toMatchObject({
      success: false,
      error: {
        code: ErrorCode.INTERNAL_SERVER_ERROR,
        message: 'An unexpected internal error occurred',
        details: [],
      },
    });
    const serialized = JSON.stringify(unknown.body);
    expect(serialized).not.toContain('superSecretValue');
    expect(serialized).not.toContain('stack');
    expect(serialized).not.toContain('line 42');
  });
});

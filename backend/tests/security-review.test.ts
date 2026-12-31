/**
 * Phase 1 security review & remediation regression tests (R4-F1, R4-F2, R4-F3).
 *
 * NOTE: Pure in-memory unit and Supertest HTTP tests using synthetic fixtures
 * and writable Pino streams (no live MongoDB or Redis required).
 */

import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';
import { createLogger, LOG_REDACTION_PATHS } from '../src/config/logger.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { createRequestLoggerMiddleware } from '../src/middleware/requestLogger.js';
import { buildQueueRedisOptions } from '../src/redis/queueClient.js';
import { buildSecurityRedisOptions } from '../src/redis/securityClient.js';
import { AppError, ErrorCode } from '../src/shared/errors.js';
import { redactQueryForLog, redactSecretsInText, redactUrlForLog } from '../src/utils/redact.js';

function makeValidDevEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_dev',
    REDIS_QUEUE_URL: 'redis://localhost:6379/0',
    REDIS_SECURITY_URL: 'redis://localhost:6379/1',
    ...overrides,
  };
}

function makeValidProdEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    PORT: '4000',
    MONGODB_URI: 'mongodb+srv://cluster.example.internal/bfms_pacs_prod',
    REDIS_QUEUE_URL: 'rediss://queue-redis.internal:6379',
    REDIS_SECURITY_URL: 'rediss://security-redis.internal:6380',
    REDIS_TLS_ENABLED: 'true',
    REDIS_KEY_PREFIX: 'bfms:prod',
    CORS_ALLOWED_ORIGINS: 'https://pacs.example.org',
    LOG_LEVEL: 'info',
    LOG_PRETTY: 'false',
    TRUST_PROXY: '1',
    REQUEST_BODY_LIMIT: '1mb',
    SHUTDOWN_TIMEOUT_MS: '30000',
    AUTH_PEPPER_CURRENT_VERSION: '1',
    AUTH_PEPPER_V1: 'a'.repeat(32),
    AUTH_ARGON2_SALT_LENGTH: '16',
    JWT_ACTIVE_KID: 'prod-key-1',
    JWT_PRIVATE_KEY_CURRENT: 'kms://projects/bfms/locations/asia-south1/keyRings/jwt/keys/1',
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'prod-key-1': 'PUBLIC-KEY-PLACEHOLDER' }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    COOKIE_SIGNING_SECRET: 'b'.repeat(32),
    BANK_DEK_KEY_V1: 'c'.repeat(32),
    BANK_HMAC_PEPPER_V1: 'd'.repeat(32),
    ...overrides,
  };
}

function createCapturingLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });

  const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' });
  (logger as unknown as Record<symbol, unknown>)[pino.symbols.streamSym] = stream;

  const parseRecords = (): Array<Record<string, unknown>> =>
    lines
      .join('')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  return { logger, parseRecords };
}

describe('R4-F1 — Production REDIS_TLS_ENABLED enforcement & boolean Zod v4 handling', () => {
  it.each([
    ['omitted', undefined],
    ['empty string', '   '],
    ['explicit false', 'false'],
  ])('rejects %s REDIS_TLS_ENABLED in NODE_ENV=production', (_label, value) => {
    expect(() =>
      parseEnv(
        makeValidProdEnv({
          REDIS_TLS_ENABLED: value,
        }),
      ),
    ).toThrow(/REDIS_TLS_ENABLED: REDIS_TLS_ENABLED must be "true" in production/);
  });

  it('rejects plain redis:// URLs when NODE_ENV=production', () => {
    expect(() =>
      parseEnv(
        makeValidProdEnv({
          REDIS_QUEUE_URL: 'redis://queue-redis.internal:6379',
          REDIS_SECURITY_URL: 'redis://security-redis.internal:6380',
        }),
      ),
    ).toThrow(/REDIS_QUEUE_URL must use rediss:\/\/[\s\S]*REDIS_SECURITY_URL must use rediss:\/\//);
  });

  it('emits only the boolean format error for REDIS_TLS_ENABLED="invalid" in production without duplicate prod TLS or rediss:// errors', () => {
    let caughtMessage = '';
    try {
      parseEnv(
        makeValidProdEnv({
          REDIS_TLS_ENABLED: 'invalid',
          REDIS_QUEUE_URL: 'redis://queue-redis.internal:6379',
        }),
      );
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : String(err);
    }

    expect(caughtMessage).toContain(
      'REDIS_TLS_ENABLED: REDIS_TLS_ENABLED must be "true" or "false"',
    );
    expect(caughtMessage).not.toContain('REDIS_TLS_ENABLED must be "true" in production');
    expect(caughtMessage).not.toContain('must use rediss://');
  });

  it('emits only the boolean format error for LOG_PRETTY="invalid" in production without Zod v4 z.NEVER truthiness false positives', () => {
    let caughtMessage = '';
    try {
      parseEnv(
        makeValidProdEnv({
          LOG_PRETTY: 'invalid',
        }),
      );
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : String(err);
    }

    expect(caughtMessage).toContain('LOG_PRETTY: LOG_PRETTY must be "true" or "false"');
    expect(caughtMessage).not.toContain('LOG_PRETTY must be false in production');
  });

  it.each(['development', 'test'] as const)(
    'preserves REDIS_TLS_ENABLED=false default in %s environment',
    (nodeEnv) => {
      const parsed = parseEnv(
        makeValidDevEnv({
          NODE_ENV: nodeEnv,
          REDIS_TLS_ENABLED: undefined,
        }),
      );
      expect(parsed.NODE_ENV).toBe(nodeEnv);
      expect(parsed.REDIS_TLS_ENABLED).toBe(false);
    },
  );
});

describe('R4-F2 — Redis client fail-closed & timeout options', () => {
  it.each([false, true])(
    'configures buildSecurityRedisOptions to fail closed (TLS=%s)',
    (tlsEnabled) => {
      const opts = buildSecurityRedisOptions({ REDIS_TLS_ENABLED: tlsEnabled });
      expect(opts.enableOfflineQueue).toBe(false);
      expect(opts.maxRetriesPerRequest).toBe(2);
      expect(opts.enableReadyCheck).toBe(true);
      expect(opts.connectTimeout).toBe(5000);
      expect(opts.commandTimeout).toBe(3000);
      expect(opts.lazyConnect).toBe(true);
      if (tlsEnabled) {
        expect(opts.tls).toEqual({});
      } else {
        expect(opts.tls).toBeUndefined();
      }
    },
  );

  it.each([false, true])(
    'configures buildQueueRedisOptions with connectTimeout=5000 without commandTimeout or disabling offline queue (TLS=%s)',
    (tlsEnabled) => {
      const opts = buildQueueRedisOptions({ REDIS_TLS_ENABLED: tlsEnabled });
      expect(opts.connectTimeout).toBe(5000);
      expect(opts.commandTimeout).toBeUndefined();
      expect(opts.enableOfflineQueue).not.toBe(false);
      expect(opts.maxRetriesPerRequest).toBeNull();
      expect(opts.enableReadyCheck).toBe(false);
      expect(opts.lazyConnect).toBe(true);
      if (tlsEnabled) {
        expect(opts.tls).toEqual({});
      } else {
        expect(opts.tls).toBeUndefined();
      }
    },
  );
});

describe('R4-F3 — Hardened log redaction (utils, logger, errorHandler, requestLogger)', () => {
  it('redacts Basic and Bearer tokens in redactSecretsInText', () => {
    const sample = 'Header Bearer eyJhbGciOiJSUzI1NiJ9.payload.sig; Proxy Basic dXNlcjpzZWNyZXQ=';
    const redacted = redactSecretsInText(sample);

    expect(redacted).not.toContain('eyJhbGciOiJSUzI1NiJ9');
    expect(redacted).not.toContain('dXNlcjpzZWNyZXQ=');
    expect(redacted).toContain('Bearer [REDACTED]');
    expect(redacted).toContain('Basic [REDACTED]');

    const authHeaderSample = 'Authorization: Basic c2VjcmV0OnBhc3M= and Bearer raw-jwt-token';
    const authHeaderRedacted = redactSecretsInText(authHeaderSample);
    expect(authHeaderRedacted).not.toContain('c2VjcmV0OnBhc3M=');
    expect(authHeaderRedacted).not.toContain('raw-jwt-token');
    expect(authHeaderRedacted).toContain('Bearer [REDACTED]');
  });

  it('redacts sensitive query keys in redactUrlForLog while preserving safe query keys', () => {
    const redactedRelative = redactUrlForLog(
      '/api/v1/studies?page=2&token=super-secret-jwt&password=Pass123!&secret=s3cr3t&api_key=k999&limit=25',
    );
    expect(redactedRelative).toContain('/api/v1/studies?');
    expect(redactedRelative).toContain('page=2');
    expect(redactedRelative).toContain('limit=25');
    expect(redactedRelative).not.toContain('super-secret-jwt');
    expect(redactedRelative).not.toContain('Pass123!');
    expect(redactedRelative).not.toContain('s3cr3t');
    expect(redactedRelative).not.toContain('k999');

    const parsedRelative = new URL(redactedRelative, 'https://placeholder.local');
    expect(parsedRelative.searchParams.get('page')).toBe('2');
    expect(parsedRelative.searchParams.get('limit')).toBe('25');
    expect(parsedRelative.searchParams.get('token')).toBe('[REDACTED]');
    expect(parsedRelative.searchParams.get('password')).toBe('[REDACTED]');
    expect(parsedRelative.searchParams.get('secret')).toBe('[REDACTED]');
    expect(parsedRelative.searchParams.get('api_key')).toBe('[REDACTED]');

    const redactedAbsolute = redactUrlForLog(
      'https://svc:RawPass@pacs.internal/callback?accessToken=tok123&page=1',
    );
    expect(redactedAbsolute).not.toContain('RawPass');
    expect(redactedAbsolute).not.toContain('tok123');
    expect(redactedAbsolute).toContain('https://***:***@pacs.internal/callback');
    expect(redactedAbsolute).toContain('page=1');
  });

  it('redacts sensitive keys (including nested objects/arrays) in redactQueryForLog without mutating source', () => {
    const sourceQuery = {
      page: '1',
      limit: '20',
      token: 'raw-token',
      API_KEY: 'raw-api-key',
      nested: {
        password: 'raw-password',
        filter: 'active',
        items: [{ secret: 'raw-secret', code: 'A1' }],
      },
      tags: ['safe', 'Bearer tok-in-array'],
    };

    const snapshot = structuredClone(sourceQuery);
    const redacted = redactQueryForLog(sourceQuery) as typeof sourceQuery;

    expect(sourceQuery).toEqual(snapshot);
    expect(redacted).not.toBe(sourceQuery);
    expect(redacted.page).toBe('1');
    expect(redacted.limit).toBe('20');
    expect(redacted.token).toBe('[REDACTED]');
    expect(redacted.API_KEY).toBe('[REDACTED]');
    expect(redacted.nested.password).toBe('[REDACTED]');
    expect(redacted.nested.filter).toBe('active');
    expect(redacted.nested.items[0]).toEqual({ secret: '[REDACTED]', code: 'A1' });
    expect(redacted.tags).toEqual(['safe', 'Bearer [REDACTED]']);
  });

  it('includes proxy-authorization paths in LOG_REDACTION_PATHS and redacts them in Pino output', () => {
    expect(LOG_REDACTION_PATHS).toContain('req.headers["proxy-authorization"]');
    expect(LOG_REDACTION_PATHS).toContain('headers["proxy-authorization"]');

    const { logger, parseRecords } = createCapturingLogger();
    logger.info(
      {
        req: {
          headers: { 'proxy-authorization': 'Basic topsecret1', authorization: 'Bearer tok1' },
        },
        headers: { 'proxy-authorization': 'Basic topsecret2' },
      },
      'proxy header check',
    );

    const records = parseRecords();
    expect(records).toHaveLength(1);
    const serialized = JSON.stringify(records[0]);
    expect(serialized).not.toContain('topsecret1');
    expect(serialized).not.toContain('topsecret2');
    expect(serialized).not.toContain('tok1');

    const reqObj = records[0]?.['req'] as { headers?: Record<string, unknown> } | undefined;
    const headersObj = records[0]?.['headers'] as Record<string, unknown> | undefined;
    expect(reqObj?.headers?.['proxy-authorization']).toBe('[REDACTED]');
    expect(headersObj?.['proxy-authorization']).toBe('[REDACTED]');
  });

  it('redacts sensitive query tokens in errorHandler logged path via Pino stream', async () => {
    const { logger, parseRecords } = createCapturingLogger();
    const app = express();
    app.use(requestIdMiddleware);
    app.get('/err-operational', () => {
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503, 'Downstream timeout');
    });
    app.get('/err-unhandled', () => {
      throw new Error('Unexpected failure');
    });
    app.use(createErrorHandler(logger));

    await request(app)
      .get('/err-operational?page=3&token=SecretOpToken&api_key=SecretOpKey')
      .expect(503);
    await request(app).get('/err-unhandled?limit=10&password=SecretUnhandledPass').expect(500);

    const records = parseRecords();
    expect(records).toHaveLength(2);

    const serializedAll = JSON.stringify(records);
    expect(serializedAll).not.toContain('SecretOpToken');
    expect(serializedAll).not.toContain('SecretOpKey');
    expect(serializedAll).not.toContain('SecretUnhandledPass');

    expect(typeof records[0]?.['path']).toBe('string');
    expect(records[0]?.['path']).toContain('page=3');
    expect(records[0]?.['path']).toContain('token=%5BREDACTED%5D');
    expect(records[0]?.['path']).toContain('api_key=%5BREDACTED%5D');

    expect(typeof records[1]?.['path']).toBe('string');
    expect(records[1]?.['path']).toContain('limit=10');
    expect(records[1]?.['path']).toContain('password=%5BREDACTED%5D');
  });

  it('preserves remoteAddress/remotePort and redacts req.url & req.query in requestLogger without mutating Express req.query', async () => {
    const { logger, parseRecords } = createCapturingLogger();
    let observedHandlerQuery: unknown;

    const app = express();
    app.use(requestIdMiddleware);
    app.use(createRequestLoggerMiddleware(logger));
    app.get('/audit-probe', (req, res) => {
      observedHandlerQuery = structuredClone(req.query);
      res.status(200).json({ ok: true });
    });

    await request(app)
      .get('/audit-probe?page=4&token=ReqSecretToken&secret=ReqSecretVal&api_key=ReqApiKey')
      .expect(200);

    // Express req.query received by route handler must remain unmutated
    expect(observedHandlerQuery).toEqual({
      page: '4',
      token: 'ReqSecretToken',
      secret: 'ReqSecretVal',
      api_key: 'ReqApiKey',
    });

    const records = parseRecords();
    expect(records).toHaveLength(1);

    const serialized = JSON.stringify(records[0]);
    expect(serialized).not.toContain('ReqSecretToken');
    expect(serialized).not.toContain('ReqSecretVal');
    expect(serialized).not.toContain('ReqApiKey');

    const loggedReq = records[0]?.['req'] as {
      url?: string;
      query?: Record<string, unknown>;
      remoteAddress?: unknown;
      remotePort?: unknown;
    };

    expect(loggedReq).toBeDefined();
    expect(typeof loggedReq.remoteAddress).toBe('string');
    expect(typeof loggedReq.remotePort).toBe('number');
    expect(loggedReq.url).toContain('page=4');
    expect(loggedReq.url).toContain('token=%5BREDACTED%5D');
    expect(loggedReq.query).toEqual({
      page: '4',
      token: '[REDACTED]',
      secret: '[REDACTED]',
      api_key: '[REDACTED]',
    });
  });
});

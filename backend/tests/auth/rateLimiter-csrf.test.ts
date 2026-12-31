/**
 * Unit and mocked HTTP tests for Redis-backed rate limiting, (loginId, IP) lockout,
 * distributed attack detection, TRUST_PROXY IP extraction, Redis outage fail-closed 503,
 * and CSRF double-submit + Origin/Referer/Sec-Fetch-Site validation.
 *
 * Note: Uses an in-memory mock SecurityRedisCommands implementation and Express/Supertest
 * harness; NOT a live Redis integration test.
 */
import cookieParser from 'cookie-parser';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/config/logger.js';
import { createErrorHandler } from '../../src/middleware/errorHandler.js';
import { createCsrfMiddleware } from '../../src/modules/auth/security/csrf.js';
import {
  createAuthRateLimiter,
  extractClientIp,
  type SecurityRedisCommands,
} from '../../src/modules/auth/security/rateLimiter.js';
import { ErrorCode } from '../../src/shared/errors.js';

class MockSecurityRedis implements SecurityRedisCommands {
  status = 'ready';
  private readonly strings = new Map<string, { value: string; expiresAtMs: number | null }>();
  private readonly sets = new Map<string, { members: Set<string>; expiresAtMs: number | null }>();
  throwOnEval = false;
  throwOnGet = false;

  private isExpired(expiresAtMs: number | null): boolean {
    return expiresAtMs !== null && Date.now() >= expiresAtMs;
  }

  private getStringEntry(key: string) {
    const entry = this.strings.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (this.isExpired(entry.expiresAtMs)) {
      this.strings.delete(key);
      return undefined;
    }
    return entry;
  }

  private getSetEntry(key: string) {
    const entry = this.sets.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (this.isExpired(entry.expiresAtMs)) {
      this.sets.delete(key);
      return undefined;
    }
    return entry;
  }

  async eval(_script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown> {
    if (this.throwOnEval) {
      throw new Error('Redis eval connection reset');
    }

    if (numkeys === 1) {
      const key = String(args[0]);
      const windowMs = Number(args[1]);
      const existing = this.getStringEntry(key);
      if (existing === undefined) {
        this.strings.set(key, { value: '1', expiresAtMs: Date.now() + windowMs });
        return [1, windowMs];
      }
      const next = Number(existing.value) + 1;
      existing.value = String(next);
      const ttlMs =
        existing.expiresAtMs === null ? windowMs : Math.max(1, existing.expiresAtMs - Date.now());
      return [next, ttlMs];
    }

    if (numkeys === 2) {
      const failKey = String(args[0]);
      const lockKey = String(args[1]);
      const failureWindowMs = Number(args[2]);
      const threshold = Number(args[3]);
      const lockoutMs = Number(args[4]);
      const lockValue = String(args[5]);

      const existing = this.getStringEntry(failKey);
      const failures = existing === undefined ? 1 : Number(existing.value) + 1;
      const expiresAtMs = existing?.expiresAtMs ?? Date.now() + failureWindowMs;
      this.strings.set(failKey, { value: String(failures), expiresAtMs });

      if (failures >= threshold) {
        this.strings.set(lockKey, { value: lockValue, expiresAtMs: Date.now() + lockoutMs });
        return [failures, lockoutMs];
      }
      return [failures, 0];
    }

    throw new Error(`Unsupported numkeys: ${numkeys}`);
  }

  async get(key: string): Promise<string | null> {
    if (this.throwOnGet) {
      throw new Error('Redis get timeout');
    }
    return this.getStringEntry(key)?.value ?? null;
  }

  async set(
    key: string,
    value: string | number,
    mode?: 'EX' | 'PX',
    duration?: number,
  ): Promise<'OK'> {
    let expiresAtMs: number | null = null;
    if (mode === 'EX' && duration !== undefined) {
      expiresAtMs = Date.now() + duration * 1000;
    } else if (mode === 'PX' && duration !== undefined) {
      expiresAtMs = Date.now() + duration;
    }
    this.strings.set(key, { value: String(value), expiresAtMs });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.strings.delete(key)) {
        removed += 1;
      }
      if (this.sets.delete(key)) {
        removed += 1;
      }
    }
    return removed;
  }

  async sadd(key: string, ...members: (string | number)[]): Promise<number> {
    let entry = this.getSetEntry(key);
    if (entry === undefined) {
      entry = { members: new Set(), expiresAtMs: null };
      this.sets.set(key, entry);
    }
    let added = 0;
    for (const m of members) {
      const s = String(m);
      if (!entry.members.has(s)) {
        entry.members.add(s);
        added += 1;
      }
    }
    return added;
  }

  async scard(key: string): Promise<number> {
    return this.getSetEntry(key)?.members.size ?? 0;
  }

  async pexpire(key: string, milliseconds: number): Promise<number> {
    const str = this.getStringEntry(key);
    if (str !== undefined) {
      str.expiresAtMs = Date.now() + milliseconds;
      return 1;
    }
    const setEntry = this.getSetEntry(key);
    if (setEntry !== undefined) {
      setEntry.expiresAtMs = Date.now() + milliseconds;
      return 1;
    }
    return 0;
  }

  async pttl(key: string): Promise<number> {
    const str = this.getStringEntry(key);
    if (str !== undefined) {
      return str.expiresAtMs === null ? -1 : Math.max(1, str.expiresAtMs - Date.now());
    }
    const setEntry = this.getSetEntry(key);
    if (setEntry !== undefined) {
      return setEntry.expiresAtMs === null ? -1 : Math.max(1, setEntry.expiresAtMs - Date.now());
    }
    return -2;
  }
}

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

function buildRateLimitApp(middleware: RequestHandler, trustProxy: boolean | number = false) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(express.json());
  app.post('/test', middleware, (req, res) => {
    res.status(200).json({ ok: true, ip: extractClientIp(req) });
  });
  app.use(createErrorHandler(silentLogger));
  return app;
}

describe('auth/security/rateLimiter', () => {
  it('enforces 10/15m (loginId, IP) limit with RateLimit-* and Retry-After headers', async () => {
    const redis = new MockSecurityRedis();
    const limiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });

    const app = buildRateLimitApp(limiter.loginMiddleware);

    for (let i = 1; i <= 10; i += 1) {
      const res = await request(app).post('/test').send({ loginId: 'PACS.User1' });
      expect(res.status).toBe(200);
      expect(res.headers['ratelimit-limit']).toBe('10');
      expect(res.headers['ratelimit-remaining']).toBe(String(10 - i));
      expect(Number(res.headers['ratelimit-reset'])).toBeGreaterThan(0);
    }

    const blocked = await request(app).post('/test').send({ loginId: '  pacs.user1 ' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe(ErrorCode.RATE_LIMITED);
    expect(blocked.headers['ratelimit-remaining']).toBe('0');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Different loginId from same IP still allowed under 30/15m IP tier
    const otherLogin = await request(app).post('/test').send({ loginId: 'pacs.user2' });
    expect(otherLogin.status).toBe(200);
  });

  it('enforces 30/15m per-IP login limit across distinct loginIds', async () => {
    const redis = new MockSecurityRedis();
    const limiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });
    const app = buildRateLimitApp(limiter.loginMiddleware);

    for (let i = 1; i <= 30; i += 1) {
      const res = await request(app)
        .post('/test')
        .send({ loginId: `user.${i}` });
      expect(res.status).toBe(200);
    }

    const blocked = await request(app).post('/test').send({ loginId: 'user.31' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe(ErrorCode.RATE_LIMITED);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('locks (loginId, IP) after 5 failures without locking other IPs, and clears on reset', async () => {
    const redis = new MockSecurityRedis();
    const onAccountLocked = vi.fn();
    const limiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
      onAccountLocked,
    });

    for (let i = 1; i <= 4; i += 1) {
      const res = await limiter.recordLoginFailure({
        ip: '203.0.113.10',
        loginId: 'Admin.User',
        requestId: `req-${i}`,
      });
      expect(res.locked).toBe(false);
      expect(res.failureCount).toBe(i);
    }

    const fifth = await limiter.recordLoginFailure({
      ip: '203.0.113.10',
      loginId: 'admin.user',
      requestId: 'req-5',
    });
    expect(fifth.locked).toBe(true);
    expect(fifth.failureCount).toBe(5);
    expect(fifth.lockoutSeconds).toBe(900);
    expect(onAccountLocked).toHaveBeenCalledTimes(1);

    const app = buildRateLimitApp(limiter.loginMiddleware, true);

    // Locked (loginId, IP1) returns 423 ACCOUNT_LOCKED + Retry-After
    const lockedRes = await request(app)
      .post('/test')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ loginId: 'ADMIN.USER' });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.error.code).toBe(ErrorCode.ACCOUNT_LOCKED);
    expect(Number(lockedRes.headers['retry-after'])).toBeGreaterThan(0);

    // Same loginId from IP2 is unaffected (prevents single-IP global lockout DoS)
    const otherIpRes = await request(app)
      .post('/test')
      .set('X-Forwarded-For', '203.0.113.99')
      .send({ loginId: 'ADMIN.USER' });
    expect(otherIpRes.status).toBe(200);

    // Resetting failures unlocks (loginId, IP1)
    await limiter.resetLoginFailures({ ip: '203.0.113.10', loginId: 'admin.user' });
    const unlockedRes = await request(app)
      .post('/test')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ loginId: 'admin.user' });
    expect(unlockedRes.status).toBe(200);
  });

  it('fires onDistributedLoginAttack when >= 20 distinct IPs fail on the same loginId', async () => {
    const redis = new MockSecurityRedis();
    const onDistributedLoginAttack = vi.fn();
    const limiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
      onDistributedLoginAttack,
    });

    for (let i = 1; i <= 19; i += 1) {
      const result = await limiter.recordLoginFailure({
        ip: `198.51.100.${i}`,
        loginId: 'target.user',
      });
      expect(result.distributedAttackDetected).toBe(false);
    }
    expect(onDistributedLoginAttack).not.toHaveBeenCalled();

    const twentieth = await limiter.recordLoginFailure({
      ip: '198.51.100.20',
      loginId: 'target.user',
      requestId: 'req-20',
    });
    expect(twentieth.distributedAttackDetected).toBe(true);
    expect(twentieth.distinctFailureIps).toBe(20);
    expect(onDistributedLoginAttack).toHaveBeenCalledTimes(1);
    expect(onDistributedLoginAttack).toHaveBeenCalledWith(
      expect.objectContaining({
        normalizedLoginId: 'target.user',
        distinctIpCount: 20,
      }),
    );
  });

  it('enforces forgot-password, password-reset, and refresh limits', async () => {
    const redis = new MockSecurityRedis();
    const limiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });

    // Forgot password: 5/1h per (loginId, IP)
    const forgotApp = buildRateLimitApp(limiter.forgotPasswordMiddleware);
    for (let i = 0; i < 5; i += 1) {
      expect((await request(forgotApp).post('/test').send({ loginId: 'u1' })).status).toBe(200);
    }
    expect((await request(forgotApp).post('/test').send({ loginId: 'u1' })).status).toBe(429);

    // Password reset: 5/1h per IP
    const resetApp = buildRateLimitApp(limiter.passwordResetMiddleware);
    for (let i = 0; i < 5; i += 1) {
      expect((await request(resetApp).post('/test').send({})).status).toBe(200);
    }
    expect((await request(resetApp).post('/test').send({})).status).toBe(429);

    // Refresh: 30/15m per IP
    const refreshApp = buildRateLimitApp(limiter.refreshMiddleware);
    for (let i = 0; i < 30; i += 1) {
      expect((await request(refreshApp).post('/test').send({})).status).toBe(200);
    }
    expect((await request(refreshApp).post('/test').send({})).status).toBe(429);
  });

  it('respects TRUST_PROXY for client IP extraction and ignores spoofed X-Forwarded-For when untrusted', async () => {
    const redis = new MockSecurityRedis();
    const limiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => redis,
      logger: silentLogger,
    });

    const untrustedApp = buildRateLimitApp(limiter.refreshMiddleware, false);
    const untrustedRes = await request(untrustedApp)
      .post('/test')
      .set('X-Forwarded-For', '198.51.100.77');
    expect(untrustedRes.status).toBe(200);
    expect(untrustedRes.body.ip).not.toBe('198.51.100.77');

    const trustedApp = buildRateLimitApp(limiter.refreshMiddleware, 1);
    const trustedRes = await request(trustedApp)
      .post('/test')
      .set('X-Forwarded-For', '198.51.100.77');
    expect(trustedRes.status).toBe(200);
    expect(trustedRes.body.ip).toBe('198.51.100.77');

    expect(extractClientIp({ ip: '::ffff:10.20.30.40' })).toBe('10.20.30.40');
    expect(extractClientIp({ ip: undefined })).toBe('unknown');
  });

  it('fails closed with 503 SERVICE_UNAVAILABLE and Retry-After: 30 on Redis outage (zero in-memory fallback)', async () => {
    // 1. Null Redis client
    const nullLimiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => null,
      logger: silentLogger,
    });
    for (const mw of [
      nullLimiter.loginMiddleware,
      nullLimiter.forgotPasswordMiddleware,
      nullLimiter.passwordResetMiddleware,
      nullLimiter.refreshMiddleware,
    ]) {
      const res = await request(buildRateLimitApp(mw)).post('/test').send({ loginId: 'u1' });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
      expect(res.headers['retry-after']).toBe('30');
    }

    // 2. Client not ready ('reconnecting')
    const reconnectingRedis = new MockSecurityRedis();
    reconnectingRedis.status = 'reconnecting';
    const reconnectingLimiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => reconnectingRedis,
      logger: silentLogger,
    });
    const reconnectingRes = await request(buildRateLimitApp(reconnectingLimiter.loginMiddleware))
      .post('/test')
      .send({ loginId: 'u1' });
    expect(reconnectingRes.status).toBe(503);
    expect(reconnectingRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

    // 3. Redis eval throws mid-request
    const throwingRedis = new MockSecurityRedis();
    throwingRedis.throwOnEval = true;
    const throwingLimiter = createAuthRateLimiter({
      env: { REDIS_KEY_PREFIX: 'bfms:pacs:test' },
      getClient: () => throwingRedis,
      logger: silentLogger,
    });
    const evalFailRes = await request(buildRateLimitApp(throwingLimiter.loginMiddleware))
      .post('/test')
      .send({ loginId: 'u1' });
    expect(evalFailRes.status).toBe(503);
    expect(evalFailRes.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);

    await expect(
      throwingLimiter.recordLoginFailure({ ip: '10.0.0.1', loginId: 'u1' }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  });
});

describe('auth/security/csrf', () => {
  function buildCsrfApp(
    nodeEnv: 'test' | 'production' = 'test',
    onCsrfFailure?: (event: unknown) => void,
  ) {
    const app = express();
    app.use(cookieParser());
    app.use(
      createCsrfMiddleware({
        env: {
          NODE_ENV: nodeEnv,
          CORS_ALLOWED_ORIGINS: ['https://pacs.example.org', 'http://localhost:5173'],
        },
        logger: silentLogger,
        onCsrfFailure,
      }),
    );
    app.post('/protected', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(createErrorHandler(silentLogger));
    return app;
  }

  it('allows valid double-submit CSRF token with allowed Origin or Referer', async () => {
    const app = buildCsrfApp('production');

    const byOrigin = await request(app)
      .post('/protected')
      .set('Origin', 'https://pacs.example.org')
      .set('Cookie', ['csrf_token=csrf-secret-value-123'])
      .set('X-CSRF-Token', 'csrf-secret-value-123');
    expect(byOrigin.status).toBe(200);

    const byReferer = await request(app)
      .post('/protected')
      .set('Referer', 'http://localhost:5173/login?next=/dashboard')
      .set('Sec-Fetch-Site', 'same-origin')
      .set('Cookie', ['csrf_token=csrf-secret-value-123'])
      .set('X-CSRF-Token', 'csrf-secret-value-123');
    expect(byReferer.status).toBe(200);
  });

  it('rejects missing/mismatched tokens, cross-site fetch, and disallowed Origin/Referer with 403 CSRF_INVALID', async () => {
    const onCsrfFailure = vi.fn();
    const prodApp = buildCsrfApp('production', onCsrfFailure);

    // Missing header
    const missingHeader = await request(prodApp)
      .post('/protected')
      .set('Origin', 'https://pacs.example.org')
      .set('Cookie', ['csrf_token=tok1']);
    expect(missingHeader.status).toBe(403);
    expect(missingHeader.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    // Missing cookie
    const missingCookie = await request(prodApp)
      .post('/protected')
      .set('Origin', 'https://pacs.example.org')
      .set('X-CSRF-Token', 'tok1');
    expect(missingCookie.status).toBe(403);
    expect(missingCookie.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    // Mismatched token (different length & content)
    const mismatch = await request(prodApp)
      .post('/protected')
      .set('Origin', 'https://pacs.example.org')
      .set('Cookie', ['csrf_token=tok1-secret-value'])
      .set('X-CSRF-Token', 'tok2-wrong');
    expect(mismatch.status).toBe(403);
    expect(mismatch.body.error.code).toBe(ErrorCode.CSRF_INVALID);
    expect(JSON.stringify(mismatch.body)).not.toContain('tok1-secret-value');

    // Disallowed Origin
    const badOrigin = await request(prodApp)
      .post('/protected')
      .set('Origin', 'https://evil.example.net')
      .set('Cookie', ['csrf_token=tok1'])
      .set('X-CSRF-Token', 'tok1');
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    // Disallowed Referer
    const badReferer = await request(prodApp)
      .post('/protected')
      .set('Referer', 'https://evil.example.net/attack')
      .set('Cookie', ['csrf_token=tok1'])
      .set('X-CSRF-Token', 'tok1');
    expect(badReferer.status).toBe(403);
    expect(badReferer.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    // Sec-Fetch-Site: cross-site
    const crossSite = await request(prodApp)
      .post('/protected')
      .set('Origin', 'https://pacs.example.org')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Cookie', ['csrf_token=tok1'])
      .set('X-CSRF-Token', 'tok1');
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    // Missing both Origin and Referer in production
    const missingOriginAndReferer = await request(prodApp)
      .post('/protected')
      .set('Cookie', ['csrf_token=tok1'])
      .set('X-CSRF-Token', 'tok1');
    expect(missingOriginAndReferer.status).toBe(403);
    expect(missingOriginAndReferer.body.error.code).toBe(ErrorCode.CSRF_INVALID);

    expect(onCsrfFailure).toHaveBeenCalledTimes(7);
  });
});

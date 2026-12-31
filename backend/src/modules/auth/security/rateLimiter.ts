import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppLogger } from '../../../config/logger.js';
import type { RedisClientLike, RedisConnectionStatus } from '../../../redis/types.js';
import {
  AppError,
  ErrorCode,
  RateLimitError,
  ServiceUnavailableError,
} from '../../../shared/errors.js';
import type { EnvConfig } from '../../../types/env.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LOGIN_ID_LIMIT = 10;
const LOGIN_IP_LIMIT = 30;

const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAILURE_LOCKOUT_THRESHOLD = 5;
const LOGIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const DISTRIBUTED_ATTACK_DISTINCT_IP_THRESHOLD = 20;

const FORGOT_PASSWORD_WINDOW_MS = 60 * 60 * 1000;
const FORGOT_PASSWORD_IP_LOGIN_ID_LIMIT = 5;
const FORGOT_PASSWORD_IP_LIMIT = 15;

const PASSWORD_RESET_WINDOW_MS = 60 * 60 * 1000;
const PASSWORD_RESET_IP_LIMIT = 5;

const REFRESH_WINDOW_MS = 15 * 60 * 1000;
const REFRESH_IP_LIMIT = 30;

const REDIS_OUTAGE_RETRY_AFTER_SECONDS = 30;

const INCREMENT_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`.trim();

const RECORD_FAILURE_LUA = `
local failures = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if failures == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
end
if failures >= tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], ARGV[4], 'PX', tonumber(ARGV[3]))
  return { failures, tonumber(ARGV[3]) }
end
return { failures, 0 }
`.trim();

export interface SecurityRedisCommands {
  readonly status: RedisConnectionStatus | string;
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string | number): Promise<unknown>;
  set(key: string, value: string | number, mode: 'EX', seconds: number): Promise<unknown>;
  set(key: string, value: string | number, mode: 'PX', milliseconds: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  sadd(key: string, ...members: (string | number)[]): Promise<number>;
  scard(key: string): Promise<number>;
  pexpire(key: string, milliseconds: number): Promise<number>;
  pttl?(key: string): Promise<number>;
}

export interface RateLimitTierHeaders {
  limit: number;
  remaining: number;
  resetSeconds: number;
}

export interface RateLimitCheckResult extends RateLimitTierHeaders {
  allowed: boolean;
  retryAfterSeconds?: number;
}

export interface LoginFailureResult {
  locked: boolean;
  failureCount: number;
  lockoutSeconds: number;
  distinctFailureIps: number;
  distributedAttackDetected: boolean;
}

export interface DistributedAttackEvent {
  normalizedLoginId: string;
  ip: string;
  distinctIpCount: number;
  requestId?: string;
}

export interface AccountLockedEvent {
  normalizedLoginId: string;
  ip: string;
  failureCount: number;
  lockoutSeconds: number;
  requestId?: string;
}

export interface AuthRateLimiterDeps {
  env: Pick<EnvConfig, 'REDIS_KEY_PREFIX'>;
  getClient: () => SecurityRedisCommands | RedisClientLike | null;
  logger: AppLogger;
  onDistributedLoginAttack?: (event: DistributedAttackEvent) => void | Promise<void>;
  onAccountLocked?: (event: AccountLockedEvent) => void | Promise<void>;
}

export interface AuthRateLimiter {
  readonly loginMiddleware: RequestHandler;
  readonly forgotPasswordMiddleware: RequestHandler;
  readonly passwordResetMiddleware: RequestHandler;
  readonly refreshMiddleware: RequestHandler;
  checkLoginAllowed(input: { ip: string; loginId?: string }): Promise<RateLimitCheckResult>;
  recordLoginFailure(input: {
    ip: string;
    loginId: string;
    requestId?: string;
  }): Promise<LoginFailureResult>;
  resetLoginFailures(input: { ip: string; loginId: string }): Promise<void>;
  checkForgotPasswordAllowed(input: {
    ip: string;
    loginId?: string;
  }): Promise<RateLimitCheckResult>;
  checkPasswordResetAllowed(input: { ip: string }): Promise<RateLimitCheckResult>;
  checkRefreshAllowed(input: { ip: string }): Promise<RateLimitCheckResult>;
}

interface TierSpec {
  key: string;
  limit: number;
  windowMs: number;
}

interface EvaluatedTier extends RateLimitTierHeaders {
  blocked: boolean;
}

class SecurityControlHttpError extends AppError {
  readonly retryAfterSeconds: number;
  readonly rateLimitHeaders?: RateLimitTierHeaders;

  constructor(error: AppError, retryAfterSeconds: number, rateLimitHeaders?: RateLimitTierHeaders) {
    super(error.code, error.statusCode, error.message, error.details, error.isOperational);
    this.retryAfterSeconds = retryAfterSeconds;
    this.rateLimitHeaders = rateLimitHeaders;
  }
}

export function extractClientIp(req: Pick<Request, 'ip'>): string {
  const rawIp = req.ip;
  if (typeof rawIp !== 'string') {
    return 'unknown';
  }
  const trimmed = rawIp.trim();
  if (trimmed.length === 0) {
    return 'unknown';
  }
  const stripped = trimmed.replace(/^::ffff:/i, '');
  return stripped.length > 0 ? stripped : 'unknown';
}

function normalizeLoginId(loginId: string): string {
  return loginId.trim().toLowerCase();
}

function extractOptionalNormalizedLoginId(req: Request): string | undefined {
  if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
    return undefined;
  }
  const rawLoginId = (req.body as Record<string, unknown>)['loginId'];
  if (typeof rawLoginId !== 'string') {
    return undefined;
  }
  const normalized = normalizeLoginId(rawLoginId);
  return normalized.length > 0 ? normalized : undefined;
}

function hashKeyComponent(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 32);
}

function isSecurityRedisCommands(
  client: SecurityRedisCommands | RedisClientLike | null,
): client is SecurityRedisCommands {
  if (client === null) {
    return false;
  }
  const candidate = client as unknown as Record<string, unknown>;
  return (
    typeof candidate['eval'] === 'function' &&
    typeof candidate['get'] === 'function' &&
    typeof candidate['set'] === 'function' &&
    typeof candidate['del'] === 'function' &&
    typeof candidate['sadd'] === 'function' &&
    typeof candidate['scard'] === 'function' &&
    typeof candidate['pexpire'] === 'function'
  );
}

function parseLuaPair(result: unknown, fallbackTtlMs: number): { count: number; ttlMs: number } {
  if (!Array.isArray(result) || result.length < 2) {
    throw new Error('Unexpected Redis Lua script response');
  }
  const rawCount = Number(result[0]);
  const rawTtl = Number(result[1]);
  if (!Number.isFinite(rawCount) || rawCount < 0) {
    throw new Error('Invalid Redis Lua counter response');
  }
  const ttlMs = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : fallbackTtlMs;
  return { count: rawCount, ttlMs };
}

function selectMostRestrictiveTier(tiers: readonly EvaluatedTier[]): EvaluatedTier {
  let selected = tiers[0];
  if (selected === undefined) {
    throw new Error('At least one rate-limit tier is required');
  }

  for (let i = 1; i < tiers.length; i += 1) {
    const candidate = tiers[i];
    if (candidate === undefined) {
      continue;
    }

    if (candidate.blocked && !selected.blocked) {
      selected = candidate;
      continue;
    }
    if (candidate.blocked && selected.blocked) {
      if (
        candidate.resetSeconds > selected.resetSeconds ||
        (candidate.resetSeconds === selected.resetSeconds && candidate.limit < selected.limit)
      ) {
        selected = candidate;
      }
      continue;
    }
    if (!candidate.blocked && !selected.blocked) {
      if (
        candidate.remaining < selected.remaining ||
        (candidate.remaining === selected.remaining && candidate.limit < selected.limit)
      ) {
        selected = candidate;
      }
    }
  }

  return selected;
}

function setRateLimitHeaders(res: Response, headers: RateLimitTierHeaders): void {
  res.setHeader('RateLimit-Limit', String(headers.limit));
  res.setHeader('RateLimit-Remaining', String(headers.remaining));
  res.setHeader('RateLimit-Reset', String(headers.resetSeconds));
}

function normalizeRateLimitError(err: unknown): AppError {
  if (err instanceof SecurityControlHttpError) {
    return err;
  }
  if (err instanceof AppError) {
    return err;
  }
  return new ServiceUnavailableError(
    'Security rate-limit service is unavailable',
    ErrorCode.SERVICE_UNAVAILABLE,
  );
}

export function createAuthRateLimiter(deps: AuthRateLimiterDeps): AuthRateLimiter {
  const { env, getClient, logger, onDistributedLoginAttack, onAccountLocked } = deps;
  const keyPrefix = `${env.REDIS_KEY_PREFIX}:rl`;

  function requireReadyRedis(): SecurityRedisCommands {
    const client = getClient();
    if (!isSecurityRedisCommands(client) || client.status !== 'ready') {
      throw new SecurityControlHttpError(
        new ServiceUnavailableError(
          'Security rate-limit service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        ),
        REDIS_OUTAGE_RETRY_AFTER_SECONDS,
      );
    }
    return client;
  }

  function failClosedOnRedisError(operation: string, err: unknown): never {
    if (err instanceof SecurityControlHttpError) {
      throw err;
    }
    logger.error(
      {
        operation,
        err: sanitizeErrorForLog(err),
      },
      'Security Redis operation failed; failing closed',
    );
    throw new SecurityControlHttpError(
      new ServiceUnavailableError(
        'Security rate-limit service is unavailable',
        ErrorCode.SERVICE_UNAVAILABLE,
      ),
      REDIS_OUTAGE_RETRY_AFTER_SECONDS,
    );
  }

  async function evaluateTiers(tiers: readonly TierSpec[]): Promise<EvaluatedTier> {
    const redis = requireReadyRedis();

    try {
      const evaluated = await Promise.all(
        tiers.map(async (tier): Promise<EvaluatedTier> => {
          const rawResult = await redis.eval(INCREMENT_WINDOW_LUA, 1, tier.key, tier.windowMs);
          const { count, ttlMs } = parseLuaPair(rawResult, tier.windowMs);
          const resetSeconds = Math.max(1, Math.ceil(ttlMs / 1000));
          const remaining = Math.max(0, tier.limit - count);
          return {
            limit: tier.limit,
            remaining,
            resetSeconds,
            blocked: count > tier.limit,
          };
        }),
      );

      return selectMostRestrictiveTier(evaluated);
    } catch (err) {
      return failClosedOnRedisError('evaluateTiers', err);
    }
  }

  async function assertNotLockedOut(ip: string, normalizedLoginId: string): Promise<void> {
    const redis = requireReadyRedis();
    const lockKey = `${keyPrefix}:lock:${hashKeyComponent(normalizedLoginId)}:${hashKeyComponent(ip)}`;

    try {
      const lockValue = await redis.get(lockKey);
      if (lockValue === null) {
        return;
      }

      let remainingSeconds = Math.ceil(LOGIN_LOCKOUT_DURATION_MS / 1000);
      const parsedExpiryMs = Number(lockValue);
      if (Number.isFinite(parsedExpiryMs) && parsedExpiryMs > Date.now()) {
        remainingSeconds = Math.max(1, Math.ceil((parsedExpiryMs - Date.now()) / 1000));
      } else if (typeof redis.pttl === 'function') {
        const pttlMs = await redis.pttl(lockKey);
        if (Number.isFinite(pttlMs) && pttlMs > 0) {
          remainingSeconds = Math.max(1, Math.ceil(pttlMs / 1000));
        }
      }

      throw new SecurityControlHttpError(
        new AppError(
          ErrorCode.ACCOUNT_LOCKED,
          423,
          'Too many failed login attempts. Please try again later.',
        ),
        remainingSeconds,
      );
    } catch (err) {
      if (err instanceof SecurityControlHttpError) {
        throw err;
      }
      failClosedOnRedisError('assertNotLockedOut', err);
    }
  }

  async function enforceTiers(tiers: readonly TierSpec[]): Promise<RateLimitCheckResult> {
    const selected = await evaluateTiers(tiers);
    const headers: RateLimitTierHeaders = {
      limit: selected.limit,
      remaining: selected.remaining,
      resetSeconds: selected.resetSeconds,
    };

    if (selected.blocked) {
      throw new SecurityControlHttpError(
        new RateLimitError('Too many requests. Please try again later.'),
        selected.resetSeconds,
        headers,
      );
    }

    return {
      allowed: true,
      ...headers,
    };
  }

  async function checkLoginAllowed(input: {
    ip: string;
    loginId?: string;
  }): Promise<RateLimitCheckResult> {
    const ip = input.ip.trim().length > 0 ? input.ip.trim() : 'unknown';
    const ipHash = hashKeyComponent(ip);
    const normalizedLoginId =
      typeof input.loginId === 'string' && input.loginId.trim().length > 0
        ? normalizeLoginId(input.loginId)
        : undefined;

    if (normalizedLoginId !== undefined) {
      await assertNotLockedOut(ip, normalizedLoginId);
    }

    const tiers: TierSpec[] = [
      {
        key: `${keyPrefix}:login:ip:${ipHash}`,
        limit: LOGIN_IP_LIMIT,
        windowMs: LOGIN_WINDOW_MS,
      },
    ];

    if (normalizedLoginId !== undefined) {
      tiers.unshift({
        key: `${keyPrefix}:login:pair:${hashKeyComponent(normalizedLoginId)}:${ipHash}`,
        limit: LOGIN_IP_LOGIN_ID_LIMIT,
        windowMs: LOGIN_WINDOW_MS,
      });
    }

    return enforceTiers(tiers);
  }

  async function recordLoginFailure(input: {
    ip: string;
    loginId: string;
    requestId?: string;
  }): Promise<LoginFailureResult> {
    const redis = requireReadyRedis();
    const ip = input.ip.trim().length > 0 ? input.ip.trim() : 'unknown';
    const normalizedLoginId = normalizeLoginId(input.loginId);
    const loginHash = hashKeyComponent(normalizedLoginId);
    const ipHash = hashKeyComponent(ip);

    const failKey = `${keyPrefix}:fail:${loginHash}:${ipHash}`;
    const lockKey = `${keyPrefix}:lock:${loginHash}:${ipHash}`;
    const distKey = `${keyPrefix}:dist:${loginHash}`;
    const lockExpiresAtMs = Date.now() + LOGIN_LOCKOUT_DURATION_MS;

    try {
      const luaResult = await redis.eval(
        RECORD_FAILURE_LUA,
        2,
        failKey,
        lockKey,
        LOGIN_FAILURE_WINDOW_MS,
        LOGIN_FAILURE_LOCKOUT_THRESHOLD,
        LOGIN_LOCKOUT_DURATION_MS,
        String(lockExpiresAtMs),
      );

      if (!Array.isArray(luaResult) || luaResult.length < 2) {
        throw new Error('Unexpected Redis Lua login failure response');
      }

      const failureCount = Number(luaResult[0]);
      const lockoutMs = Number(luaResult[1]);
      if (!Number.isFinite(failureCount) || !Number.isFinite(lockoutMs)) {
        throw new Error('Invalid Redis Lua login failure numbers');
      }

      const locked = lockoutMs > 0;
      const lockoutSeconds = locked ? Math.max(1, Math.ceil(lockoutMs / 1000)) : 0;

      const added = await redis.sadd(distKey, ip);
      const distinctFailureIps = await redis.scard(distKey);
      if (
        distinctFailureIps === 1 ||
        (typeof redis.pttl === 'function' && (await redis.pttl(distKey)) < 0)
      ) {
        await redis.pexpire(distKey, LOGIN_FAILURE_WINDOW_MS);
      }

      const distributedAttackDetected =
        distinctFailureIps >= DISTRIBUTED_ATTACK_DISTINCT_IP_THRESHOLD;

      if (locked && onAccountLocked !== undefined) {
        try {
          await onAccountLocked({
            normalizedLoginId,
            ip,
            failureCount,
            lockoutSeconds,
            ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
          });
        } catch (callbackErr) {
          logger.warn({ err: sanitizeErrorForLog(callbackErr) }, 'onAccountLocked callback failed');
        }
      }

      if (distributedAttackDetected && added === 1 && onDistributedLoginAttack !== undefined) {
        try {
          await onDistributedLoginAttack({
            normalizedLoginId,
            ip,
            distinctIpCount: distinctFailureIps,
            ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
          });
        } catch (callbackErr) {
          logger.warn(
            { err: sanitizeErrorForLog(callbackErr) },
            'onDistributedLoginAttack callback failed',
          );
        }
      }

      return {
        locked,
        failureCount,
        lockoutSeconds,
        distinctFailureIps,
        distributedAttackDetected,
      };
    } catch (err) {
      return failClosedOnRedisError('recordLoginFailure', err);
    }
  }

  async function resetLoginFailures(input: { ip: string; loginId: string }): Promise<void> {
    const redis = requireReadyRedis();
    const ip = input.ip.trim().length > 0 ? input.ip.trim() : 'unknown';
    const normalizedLoginId = normalizeLoginId(input.loginId);
    const loginHash = hashKeyComponent(normalizedLoginId);
    const ipHash = hashKeyComponent(ip);

    const failKey = `${keyPrefix}:fail:${loginHash}:${ipHash}`;
    const lockKey = `${keyPrefix}:lock:${loginHash}:${ipHash}`;

    try {
      await redis.del(failKey, lockKey);
    } catch (err) {
      failClosedOnRedisError('resetLoginFailures', err);
    }
  }

  async function checkForgotPasswordAllowed(input: {
    ip: string;
    loginId?: string;
  }): Promise<RateLimitCheckResult> {
    const ip = input.ip.trim().length > 0 ? input.ip.trim() : 'unknown';
    const ipHash = hashKeyComponent(ip);
    const normalizedLoginId =
      typeof input.loginId === 'string' && input.loginId.trim().length > 0
        ? normalizeLoginId(input.loginId)
        : undefined;

    const tiers: TierSpec[] = [
      {
        key: `${keyPrefix}:forgot:ip:${ipHash}`,
        limit: FORGOT_PASSWORD_IP_LIMIT,
        windowMs: FORGOT_PASSWORD_WINDOW_MS,
      },
    ];

    if (normalizedLoginId !== undefined) {
      tiers.unshift({
        key: `${keyPrefix}:forgot:pair:${hashKeyComponent(normalizedLoginId)}:${ipHash}`,
        limit: FORGOT_PASSWORD_IP_LOGIN_ID_LIMIT,
        windowMs: FORGOT_PASSWORD_WINDOW_MS,
      });
    }

    return enforceTiers(tiers);
  }

  async function checkPasswordResetAllowed(input: { ip: string }): Promise<RateLimitCheckResult> {
    const ip = input.ip.trim().length > 0 ? input.ip.trim() : 'unknown';
    const ipHash = hashKeyComponent(ip);

    return enforceTiers([
      {
        key: `${keyPrefix}:reset:ip:${ipHash}`,
        limit: PASSWORD_RESET_IP_LIMIT,
        windowMs: PASSWORD_RESET_WINDOW_MS,
      },
    ]);
  }

  async function checkRefreshAllowed(input: { ip: string }): Promise<RateLimitCheckResult> {
    const ip = input.ip.trim().length > 0 ? input.ip.trim() : 'unknown';
    const ipHash = hashKeyComponent(ip);

    return enforceTiers([
      {
        key: `${keyPrefix}:refresh:ip:${ipHash}`,
        limit: REFRESH_IP_LIMIT,
        windowMs: REFRESH_WINDOW_MS,
      },
    ]);
  }

  function wrapMiddleware(
    handler: (req: Request) => Promise<RateLimitCheckResult>,
  ): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
      void handler(req).then(
        (result) => {
          setRateLimitHeaders(res, result);
          next();
        },
        (err: unknown) => {
          if (err instanceof SecurityControlHttpError) {
            if (err.rateLimitHeaders !== undefined) {
              setRateLimitHeaders(res, err.rateLimitHeaders);
            }
            res.setHeader('Retry-After', String(err.retryAfterSeconds));
            next(
              new AppError(err.code, err.statusCode, err.message, err.details, err.isOperational),
            );
            return;
          }
          const normalizedErr = normalizeRateLimitError(err);
          if (normalizedErr instanceof ServiceUnavailableError) {
            res.setHeader('Retry-After', String(REDIS_OUTAGE_RETRY_AFTER_SECONDS));
          }
          next(normalizedErr);
        },
      );
    };
  }

  return {
    loginMiddleware: wrapMiddleware((req) =>
      checkLoginAllowed({
        ip: extractClientIp(req),
        loginId: extractOptionalNormalizedLoginId(req),
      }),
    ),
    forgotPasswordMiddleware: wrapMiddleware((req) =>
      checkForgotPasswordAllowed({
        ip: extractClientIp(req),
        loginId: extractOptionalNormalizedLoginId(req),
      }),
    ),
    passwordResetMiddleware: wrapMiddleware((req) =>
      checkPasswordResetAllowed({
        ip: extractClientIp(req),
      }),
    ),
    refreshMiddleware: wrapMiddleware((req) =>
      checkRefreshAllowed({
        ip: extractClientIp(req),
      }),
    ),
    checkLoginAllowed,
    recordLoginFailure,
    resetLoginFailures,
    checkForgotPasswordAllowed,
    checkPasswordResetAllowed,
    checkRefreshAllowed,
  };
}

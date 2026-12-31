/**
 * Unit tests for shared ErrorCode catalog, AppError hierarchy, HTTP response envelopes,
 * asyncHandler, and logger redaction configuration.
 *
 * NOTE: Pure in-memory unit tests using test fixtures only (no external infrastructure).
 */

import { Writable } from 'node:stream';
import type { NextFunction, Request, Response } from 'express';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createLogger, LOG_REDACTION_PATHS } from '../src/config/logger.js';
import { asyncHandler } from '../src/shared/asyncHandler.js';
import {
  AppError,
  ConflictError,
  ErrorCode,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '../src/shared/errors.js';
import {
  buildErrorResponse,
  buildSuccessResponse,
  sendError,
  sendSuccess,
} from '../src/shared/httpResponse.js';
import { sanitizeErrorForLog } from '../src/utils/redact.js';

describe('ErrorCode catalog & AppError hierarchy', () => {
  it('defines all canonical Phase 1 ErrorCode constants', () => {
    expect(Object.values(ErrorCode).sort()).toEqual(
      [
        'ACCOUNT_LOCKED',
        'AUTH_INVALID_CREDENTIALS',
        'AUTH_SESSION_EXPIRED',
        'CONFLICT_STALE_VERSION',
        'CSRF_INVALID',
        'EXTERNAL_API_UNAVAILABLE',
        'FORBIDDEN',
        'INTERNAL_SERVER_ERROR',
        'LOCKED_SCAN_PENDING',
        'MASTER_HAS_ACTIVE_REFERENCES',
        'NOT_FOUND',
        'PAYLOAD_TOO_LARGE',
        'RATE_LIMITED',
        'SCOPE_EMPTY_DENIED',
        'SERVICE_UNAVAILABLE',
        'UNSUPPORTED_MEDIA_TYPE',
        'VALIDATION_ERROR',
      ].sort(),
    );
  });

  it('constructs specialized AppError subclasses with expected HTTP statuses and codes', () => {
    const details = [{ field: 'name', message: 'Required' }];

    const validation = new ValidationError('Invalid payload', details);
    expect(validation).toBeInstanceOf(AppError);
    expect(validation.statusCode).toBe(400);
    expect(validation.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(validation.details).toEqual(details);
    expect(validation.isOperational).toBe(true);

    const unauthorized = new UnauthorizedError();
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);

    const forbidden = new ForbiddenError('Denied', ErrorCode.SCOPE_EMPTY_DENIED);
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.code).toBe(ErrorCode.SCOPE_EMPTY_DENIED);

    const notFound = new NotFoundError();
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBe(ErrorCode.NOT_FOUND);

    const conflict = new ConflictError('Ref exists', ErrorCode.MASTER_HAS_ACTIVE_REFERENCES);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.code).toBe(ErrorCode.MASTER_HAS_ACTIVE_REFERENCES);

    const rateLimit = new RateLimitError();
    expect(rateLimit.statusCode).toBe(429);
    expect(rateLimit.code).toBe(ErrorCode.RATE_LIMITED);

    const unavailable = new ServiceUnavailableError();
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
  });
});

describe('HTTP response envelopes', () => {
  it('builds and sends success envelopes with optional meta', () => {
    expect(buildSuccessResponse({ ok: true }, 'req-1')).toEqual({
      success: true,
      data: { ok: true },
      requestId: 'req-1',
    });

    expect(buildSuccessResponse(['a'], 'req-2', { page: 1, total: 1 })).toEqual({
      success: true,
      data: ['a'],
      meta: { page: 1, total: 1 },
      requestId: 'req-2',
    });

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const mockRes = { status } as unknown as Response;

    sendSuccess(mockRes, 200, { status: 'live' }, 'req-3');
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({
      success: true,
      data: { status: 'live' },
      requestId: 'req-3',
    });
  });

  it('builds and sends error envelopes with optional data', () => {
    expect(buildErrorResponse(ErrorCode.NOT_FOUND, 'Missing', 'req-4')).toEqual({
      success: false,
      error: {
        code: ErrorCode.NOT_FOUND,
        message: 'Missing',
        details: [],
      },
      requestId: 'req-4',
    });

    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const mockRes = { status } as unknown as Response;

    sendError(
      mockRes,
      503,
      ErrorCode.SERVICE_UNAVAILABLE,
      'Unavailable',
      'req-5',
      [{ message: 'db down' }],
      { status: 'not_ready' },
    );

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith({
      success: false,
      data: { status: 'not_ready' },
      error: {
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Unavailable',
        details: [{ message: 'db down' }],
      },
      requestId: 'req-5',
    });
  });
});

describe('asyncHandler', () => {
  it('forwards rejected async handler errors to next()', async () => {
    const boom = new Error('async failure');
    const handler = asyncHandler(async () => {
      throw boom;
    });

    const next = vi.fn() as unknown as NextFunction;
    handler({} as Request, {} as Response, next);

    await Promise.resolve();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(boom);
  });

  it('does not call next() when async handler resolves normally', async () => {
    const handler = asyncHandler(async (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const json = vi.fn();
    const res = { status: vi.fn().mockReturnValue({ json }) } as unknown as Response;
    const next = vi.fn() as unknown as NextFunction;

    handler({} as Request, res, next);
    await Promise.resolve();
    expect(json).toHaveBeenCalledWith({ ok: true });
    expect(next).not.toHaveBeenCalled();
  });
});

describe('createLogger & sanitizeErrorForLog', () => {
  it('configures redaction paths and returns a working Pino logger', () => {
    expect(LOG_REDACTION_PATHS).toContain('req.headers.authorization');
    expect(LOG_REDACTION_PATHS).toContain('req.headers.cookie');
    expect(LOG_REDACTION_PATHS).toContain('res.headers["set-cookie"]');
    expect(LOG_REDACTION_PATHS).toContain('password');
    expect(LOG_REDACTION_PATHS).toContain('pepper');

    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    expect(logger.level).toBe('silent');
  });

  it('preserves SanitizedError-shaped plain objects while still redacting secrets', () => {
    const preSanitized = {
      name: 'MongoServerError',
      message: 'Failed on mongodb://user:RawPass99@host:27017/db token=abcSecret',
      code: 'ECONNREFUSED',
      statusCode: 503,
      stack: 'Error: failed\n    at connect (redis://admin:RedisPass88@cache:6379/0)',
    };

    const result = sanitizeErrorForLog(preSanitized);
    expect(result.name).toBe('MongoServerError');
    expect(result.code).toBe('ECONNREFUSED');
    expect(result.statusCode).toBe(503);
    expect(result.message).not.toBe('Non-Error value thrown');
    expect(result.message).not.toContain('RawPass99');
    expect(result.message).not.toContain('abcSecret');
    expect(result.message).toContain('mongodb://***:***@host:27017/db');
    expect(result.stack).not.toContain('RedisPass88');
    expect(result.stack).toContain('redis://***:***@cache:6379/0');
  });

  it('logs { err: sanitizeErrorForLog(new Error(...)) } through createLogger into a writable stream without double-serialization', () => {
    const chunks: string[] = [];
    const writable = new Writable({
      write(chunk: Buffer | string, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });

    const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' });
    (logger as unknown as Record<symbol, unknown>)[pino.symbols.streamSym] = writable;

    const rawError = Object.assign(
      new Error('Connection failed for mongodb://admin:SuperSecretPass@mongo:27017/bfms'),
      { code: 'ETIMEDOUT', statusCode: 503 },
    );

    logger.error({ err: sanitizeErrorForLog(rawError) }, 'Database unavailable');

    expect(chunks.length).toBeGreaterThanOrEqual(1);
    const parsed = JSON.parse(chunks.join('')) as {
      err?: { name?: string; message?: string; code?: string; statusCode?: number };
      msg?: string;
    };

    expect(parsed.msg).toBe('Database unavailable');
    expect(parsed.err?.name).toBe('Error');
    expect(parsed.err?.code).toBe('ETIMEDOUT');
    expect(parsed.err?.statusCode).toBe(503);
    expect(parsed.err?.message).not.toBe('Non-Error value thrown');
    expect(parsed.err?.message).not.toContain('SuperSecretPass');
    expect(parsed.err?.message).toContain('mongodb://***:***@mongo:27017/bfms');
  });
});

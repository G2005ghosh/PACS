import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppLogger } from '../../../config/logger.js';
import { ErrorCode, ForbiddenError } from '../../../shared/errors.js';
import type { EnvConfig } from '../../../types/env.js';
import { redactUrlForLog, sanitizeErrorForLog } from '../../../utils/redact.js';
import { AUTH_COOKIE_NAMES } from '../constants.js';
import { constantTimeEquals } from '../crypto/tokens.js';
import { extractClientIp } from './rateLimiter.js';

export interface CsrfFailureEvent {
  reason: string;
  ip: string;
  userAgent: string;
  requestId: string;
  path: string;
  method: string;
}

export interface CreateCsrfMiddlewareDeps {
  env: Pick<EnvConfig, 'NODE_ENV' | 'CORS_ALLOWED_ORIGINS'>;
  logger?: AppLogger;
  onCsrfFailure?: (event: CsrfFailureEvent) => void | Promise<void>;
}

function getSingleHeader(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  if (typeof value === 'string') {
    return value;
  }
  return undefined;
}

function validateOriginHeaders(
  req: Request,
  allowedOrigins: ReadonlySet<string>,
  isProduction: boolean,
): string | null {
  const rawSecFetchSiteHeader = req.headers['sec-fetch-site'];
  if (rawSecFetchSiteHeader !== undefined) {
    if (typeof rawSecFetchSiteHeader !== 'string') {
      return 'invalid_sec_fetch_site';
    }
    if (rawSecFetchSiteHeader.trim().toLowerCase() === 'cross-site') {
      return 'cross_site_fetch_rejected';
    }
  }

  const rawOriginHeader = req.headers['origin'];
  if (rawOriginHeader !== undefined) {
    if (typeof rawOriginHeader !== 'string') {
      return 'origin_not_allowed';
    }
    const trimmedOrigin = rawOriginHeader.trim();
    if (trimmedOrigin.length === 0 || !allowedOrigins.has(trimmedOrigin)) {
      return 'origin_not_allowed';
    }
    return null;
  }

  const rawRefererHeader = req.headers['referer'];
  if (rawRefererHeader !== undefined) {
    if (typeof rawRefererHeader !== 'string') {
      return 'invalid_referer';
    }
    try {
      const refererOrigin = new URL(rawRefererHeader.trim()).origin;
      if (!allowedOrigins.has(refererOrigin)) {
        return 'referer_not_allowed';
      }
      return null;
    } catch {
      return 'invalid_referer';
    }
  }

  if (isProduction) {
    return 'missing_origin_and_referer';
  }

  return null;
}

function validateDoubleSubmitTokens(req: Request): string | null {
  const headerToken = getSingleHeader(req, 'x-csrf-token');
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const cookieToken =
    cookies !== undefined && typeof cookies[AUTH_COOKIE_NAMES.CSRF_TOKEN] === 'string'
      ? cookies[AUTH_COOKIE_NAMES.CSRF_TOKEN]
      : undefined;

  if (
    typeof headerToken !== 'string' ||
    headerToken.trim().length === 0 ||
    typeof cookieToken !== 'string' ||
    cookieToken.trim().length === 0
  ) {
    return 'missing_csrf_token';
  }

  if (!constantTimeEquals(headerToken, cookieToken)) {
    return 'csrf_token_mismatch';
  }

  return null;
}

export function createCsrfMiddleware(deps: CreateCsrfMiddlewareDeps): RequestHandler {
  const { env, logger, onCsrfFailure } = deps;
  const allowedOrigins = new Set(env.CORS_ALLOWED_ORIGINS);
  const isProduction = env.NODE_ENV === 'production';

  return (req: Request, _res: Response, next: NextFunction): void => {
    const originFailure = validateOriginHeaders(req, allowedOrigins, isProduction);
    const tokenFailure = originFailure === null ? validateDoubleSubmitTokens(req) : null;
    const failureReason = originFailure ?? tokenFailure;

    if (failureReason === null) {
      next();
      return;
    }

    const requestId =
      typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';
    const ip = extractClientIp(req);
    const userAgent =
      typeof req.headers['user-agent'] === 'string' && req.headers['user-agent'].trim().length > 0
        ? req.headers['user-agent'].slice(0, 512)
        : 'unknown';
    const path = redactUrlForLog(req.originalUrl || req.url || '');

    logger?.warn(
      {
        requestId,
        method: req.method,
        path,
        ip,
        reason: failureReason,
      },
      'CSRF validation failed',
    );

    const failureError = new ForbiddenError('CSRF validation failed', ErrorCode.CSRF_INVALID);

    if (onCsrfFailure !== undefined) {
      void Promise.resolve(
        onCsrfFailure({
          reason: failureReason,
          ip,
          userAgent,
          requestId,
          path,
          method: req.method,
        }),
      )
        .catch((callbackErr: unknown) => {
          logger?.warn(
            {
              requestId,
              err: sanitizeErrorForLog(callbackErr),
            },
            'CSRF failure audit callback failed',
          );
        })
        .finally(() => {
          next(failureError);
        });
      return;
    }

    next(failureError);
  };
}

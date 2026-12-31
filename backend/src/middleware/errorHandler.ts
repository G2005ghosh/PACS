import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { AppLogger } from '../config/logger.js';
import { AppError, ErrorCode, type ErrorDetail } from '../shared/errors.js';
import { sendError } from '../shared/httpResponse.js';
import { redactUrlForLog, sanitizeErrorForLog } from '../utils/redact.js';
import { REQUEST_ID_HEADER } from './requestId.js';

interface HttpBodyParserError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

function isMalformedJsonSyntaxError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const parserErr = err as HttpBodyParserError;
  return (
    parserErr.type === 'entity.parse.failed' ||
    ((parserErr.status === 400 || parserErr.statusCode === 400) && 'body' in parserErr)
  );
}

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const parserErr = err as HttpBodyParserError;
  return (
    parserErr.type === 'entity.too.large' ||
    parserErr.status === 413 ||
    parserErr.statusCode === 413
  );
}

export function createErrorHandler(logger: AppLogger): ErrorRequestHandler {
  return (err: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(err);
      return;
    }

    const requestId =
      typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';

    if (!res.hasHeader(REQUEST_ID_HEADER)) {
      res.setHeader(REQUEST_ID_HEADER, requestId);
    }

    if (err instanceof AppError) {
      if (err.statusCode >= 500 || !err.isOperational) {
        logger.error(
          {
            requestId,
            method: req.method,
            path: redactUrlForLog(req.originalUrl),
            err: sanitizeErrorForLog(err),
          },
          'Operational application error',
        );
      }

      sendError(res, err.statusCode, err.code, err.message, requestId, err.details);
      return;
    }

    if (err instanceof ZodError) {
      const details: ErrorDetail[] = err.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.map(String).join('.') : 'root',
        message: issue.message,
      }));

      sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Validation failed', requestId, details);
      return;
    }

    if (isMalformedJsonSyntaxError(err)) {
      sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Malformed JSON request body', requestId, []);
      return;
    }

    if (isPayloadTooLargeError(err)) {
      sendError(
        res,
        413,
        ErrorCode.PAYLOAD_TOO_LARGE,
        'Request payload exceeds allowed size limit',
        requestId,
        [],
      );
      return;
    }

    logger.error(
      {
        requestId,
        method: req.method,
        path: redactUrlForLog(req.originalUrl),
        err: sanitizeErrorForLog(err),
      },
      'Unhandled internal server error',
    );

    sendError(
      res,
      500,
      ErrorCode.INTERNAL_SERVER_ERROR,
      'An unexpected internal error occurred',
      requestId,
      [],
    );
  };
}

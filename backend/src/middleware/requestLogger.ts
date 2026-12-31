import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RequestHandler } from 'express';
import { pinoHttp } from 'pino-http';
import type { AppLogger } from '../config/logger.js';
import { redactQueryForLog, redactUrlForLog, sanitizeErrorForLog } from '../utils/redact.js';

interface RequestWithId extends IncomingMessage {
  requestId?: string;
}

function getRequestId(req: IncomingMessage): string {
  const reqWithId = req as RequestWithId;
  return typeof reqWithId.requestId === 'string' && reqWithId.requestId.length > 0
    ? reqWithId.requestId
    : 'unknown';
}

export function createRequestLoggerMiddleware(logger: AppLogger): RequestHandler {
  const httpLogger = pinoHttp({
    logger,
    genReqId: (req: IncomingMessage) => getRequestId(req),
    customProps: (req: IncomingMessage) => ({
      requestId: getRequestId(req),
    }),
    customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) => {
      if (err !== undefined || res.statusCode >= 500) {
        return 'error';
      }
      if (res.statusCode >= 400) {
        return 'warn';
      }
      return 'info';
    },
    serializers: {
      err: (err: unknown) => sanitizeErrorForLog(err),
      req: (serializedReq: unknown) => {
        if (typeof serializedReq !== 'object' || serializedReq === null) {
          return serializedReq;
        }
        const record = serializedReq as Record<string, unknown>;
        return {
          ...record,
          ...(typeof record['url'] === 'string' ? { url: redactUrlForLog(record['url']) } : {}),
          ...(record['query'] !== undefined ? { query: redactQueryForLog(record['query']) } : {}),
        };
      },
    },
  });

  return httpLogger as unknown as RequestHandler;
}

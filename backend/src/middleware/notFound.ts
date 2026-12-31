import type { Request, Response } from 'express';
import { ErrorCode } from '../shared/errors.js';
import { sendError } from '../shared/httpResponse.js';

export function notFoundHandler(req: Request, res: Response): void {
  const requestId =
    typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';

  sendError(res, 404, ErrorCode.NOT_FOUND, 'Route not found', requestId, []);
}

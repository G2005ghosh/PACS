import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';
export const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function resolveRequestId(rawHeader: string | undefined): string {
  if (rawHeader !== undefined && REQUEST_ID_PATTERN.test(rawHeader)) {
    return rawHeader;
  }
  return randomUUID();
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId = resolveRequestId(incoming);

  req.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);
  next();
}

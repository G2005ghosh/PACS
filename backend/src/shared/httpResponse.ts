import type { Response } from 'express';
import type { ErrorCode, ErrorDetail } from './errors.js';

export interface ResponseMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: ResponseMeta;
  requestId: string;
}

export interface ErrorBody {
  code: ErrorCode;
  message: string;
  details: readonly ErrorDetail[];
}

export interface ErrorEnvelope<TData = undefined> {
  success: false;
  data?: TData;
  error: ErrorBody;
  requestId: string;
}

export function buildSuccessResponse<T>(
  data: T,
  requestId: string,
  meta?: ResponseMeta,
): SuccessEnvelope<T> {
  if (meta !== undefined) {
    return {
      success: true,
      data,
      meta,
      requestId,
    };
  }

  return {
    success: true,
    data,
    requestId,
  };
}

export function buildErrorResponse<TData = undefined>(
  code: ErrorCode,
  message: string,
  requestId: string,
  details: readonly ErrorDetail[] = [],
  data?: TData,
): ErrorEnvelope<TData> {
  if (data !== undefined) {
    return {
      success: false,
      data,
      error: {
        code,
        message,
        details,
      },
      requestId,
    };
  }

  return {
    success: false,
    error: {
      code,
      message,
      details,
    },
    requestId,
  };
}

export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  data: T,
  requestId: string,
  meta?: ResponseMeta,
): void {
  res.status(statusCode).json(buildSuccessResponse(data, requestId, meta));
}

export function sendError<TData = undefined>(
  res: Response,
  statusCode: number,
  code: ErrorCode,
  message: string,
  requestId: string,
  details: readonly ErrorDetail[] = [],
  data?: TData,
): void {
  res.status(statusCode).json(buildErrorResponse(code, message, requestId, details, data));
}

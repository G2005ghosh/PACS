import { UnrecoverableError } from 'bullmq';
import { ZodError } from 'zod';
import { AppError } from '../shared/errors.js';
import { redactSecretsInText } from '../utils/redact.js';

export interface ClassifiedQueueError {
  recoverable: boolean;
  error: Error;
  statusCode?: number;
}

function extractHttpStatusCode(err: unknown): number | undefined {
  if (err instanceof AppError) {
    return err.statusCode;
  }

  if (err instanceof ZodError) {
    return 400;
  }

  if (typeof err !== 'object' || err === null) {
    return undefined;
  }

  const record = err as Record<string, unknown>;
  if (typeof record['statusCode'] === 'number' && Number.isFinite(record['statusCode'])) {
    return record['statusCode'];
  }
  if (typeof record['status'] === 'number' && Number.isFinite(record['status'])) {
    return record['status'];
  }

  const response = record['response'];
  if (typeof response === 'object' && response !== null) {
    const respRecord = response as Record<string, unknown>;
    if (typeof respRecord['status'] === 'number' && Number.isFinite(respRecord['status'])) {
      return respRecord['status'];
    }
    if (typeof respRecord['statusCode'] === 'number' && Number.isFinite(respRecord['statusCode'])) {
      return respRecord['statusCode'];
    }
  }

  return undefined;
}

export function isPermanent4xxStatus(statusCode: number | undefined): boolean {
  if (statusCode === undefined) {
    return false;
  }
  // 408 Request Timeout and 429 Too Many Requests are transient and eligible for retry.
  if (statusCode === 408 || statusCode === 429) {
    return false;
  }
  return statusCode >= 400 && statusCode < 500;
}

export function classifyQueueError(err: unknown): ClassifiedQueueError {
  if (err instanceof UnrecoverableError) {
    return {
      recoverable: false,
      error: err,
    };
  }

  const statusCode = extractHttpStatusCode(err);
  const safeMessage =
    err instanceof Error
      ? redactSecretsInText(err.message || err.name || 'Queue job failed')
      : typeof err === 'string'
        ? redactSecretsInText(err)
        : 'Queue job failed';

  if (err instanceof ZodError || isPermanent4xxStatus(statusCode)) {
    const effectiveStatus = err instanceof ZodError ? 400 : statusCode;
    return {
      recoverable: false,
      error: new UnrecoverableError(safeMessage || 'Permanent client error'),
      ...(effectiveStatus !== undefined ? { statusCode: effectiveStatus } : {}),
    };
  }

  const baseError = err instanceof Error ? err : new Error(safeMessage);
  return {
    recoverable: true,
    error: baseError,
    ...(statusCode !== undefined ? { statusCode } : {}),
  };
}

export function toUnrecoverableIf4xx(err: unknown): Error {
  return classifyQueueError(err).error;
}

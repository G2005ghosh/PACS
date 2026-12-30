import type { AppError } from '../types/index.ts';

const DISALLOWED_RETURN_PREFIXES = [
  '/login',
  '/logout',
  '/forgot-password',
  '/reset-password',
  '/session-expired',
  '/403',
  '/404',
  '/500',
  '/conflict',
  '/locked',
  '/network-error',
  '/states/',
];

export function createCorrelationId(prefix = 'req-demo-500'): string {
  const suffix = Math.random().toString(16).slice(2, 6);
  return `${prefix}-${suffix}`;
}

/**
 * Validates that a returnUrl is a safe internal relative path and not an auth/error loop route.
 */
export function validateSafeReturnUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '/dashboard';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/dashboard';
  }
  // Reject control characters, percent-encoded slashes/backslashes (%2f, %5c), or embedded schemes
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return '/dashboard';
  if (/%(?:25)*(?:2f|5c)/i.test(trimmed)) return '/dashboard';

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return '/dashboard';
  }
  if (
    !decoded.startsWith('/') ||
    decoded.startsWith('//') ||
    decoded.startsWith('/\\') ||
    /[\x00-\x1f\x7f]/.test(decoded)
  ) {
    return '/dashboard';
  }

  const pathOnly = decoded.split('?')[0].split('#')[0].toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:/i.test(pathOnly)) return '/dashboard';
  if (
    DISALLOWED_RETURN_PREFIXES.some((prefix) =>
      prefix.endsWith('/') ? pathOnly.startsWith(prefix) : pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
    )
  ) {
    return '/dashboard';
  }
  return trimmed;
}

/**
 * Distinguishes offline / network transport failures from server HTTP 500 responses.
 */
export function isNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }
  const maybe = err as Partial<AppError> & { name?: string; message?: string };
  if (maybe.statusCode === 0 || maybe.errorType === 'NETWORK_ERROR') {
    return true;
  }
  if (maybe.name === 'TypeError' && typeof maybe.message === 'string') {
    return /network|fetch|offline|connection/i.test(maybe.message);
  }
  return false;
}

/**
 * Extracts normalized field-level validation errors from an object, array, or AppError payload.
 */
export function extractFieldErrors(errors: unknown): Record<string, string> {
  if (!errors || typeof errors !== 'object') return {};

  const maybeAppError = errors as Partial<AppError>;
  if (maybeAppError.details?.fieldErrors && typeof maybeAppError.details.fieldErrors === 'object') {
    return { ...maybeAppError.details.fieldErrors };
  }

  if (Array.isArray(errors)) {
    const out: Record<string, string> = {};
    for (const item of errors) {
      if (item && typeof item === 'object') {
        const rec = item as { field?: string; path?: string; message?: string; msg?: string };
        const key = rec.field || rec.path;
        const msg = rec.message || rec.msg;
        if (key && msg) out[key] = msg;
      }
    }
    return out;
  }

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(errors as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v;
    } else if (Array.isArray(v) && typeof v[0] === 'string') {
      out[k] = v[0];
    }
  }
  return out;
}

export interface HttpErrorPayload {
  code?: string;
  message?: string;
  requestId?: string;
  details?: AppError['details'];
}

/**
 * Cleanly maps future Express API HTTP status codes (plus status 0 network errors)
 * into a structured AppError without exposing stack traces to the browser.
 */
export function mapHttpStatusToAppError(status: number, payload: HttpErrorPayload = {}): AppError {
  switch (status) {
    case 0:
      return {
        statusCode: 0,
        errorType: 'NETWORK_ERROR',
        code: payload.code || 'NETWORK_UNREACHABLE',
        userMessage:
          payload.message ||
          'Unable to reach the service endpoint. Check your network connectivity and retry.',
        recoveryAction: 'RETRY',
        details: payload.details,
      };
    case 400:
      return {
        statusCode: 400,
        errorType: 'VALIDATION_ERROR',
        code: payload.code || 'VALIDATION_FAILED',
        userMessage: payload.message || 'Please review the highlighted fields and correct validation errors.',
        recoveryAction: 'RETRY',
        requestId: payload.requestId,
        details: payload.details,
      };
    case 401:
      return {
        statusCode: 401,
        errorType: 'AUTH_SESSION_EXPIRED',
        code: payload.code || 'SESSION_EXPIRED',
        userMessage:
          payload.message ||
          'Your demonstration session has expired or was revoked. Please sign in again to continue.',
        recoveryAction: 'REAUTHENTICATE',
        requestId: payload.requestId,
        details: payload.details,
      };
    case 403:
      return {
        statusCode: 403,
        errorType: 'FORBIDDEN',
        code: payload.code || 'FORBIDDEN_OUT_OF_SCOPE',
        userMessage:
          payload.message ||
          'You do not have permission or organizational jurisdiction to access this resource.',
        recoveryAction: 'GO_DASHBOARD',
        requestId: payload.requestId,
        details: payload.details,
      };
    case 404:
      return {
        statusCode: 404,
        errorType: 'NOT_FOUND',
        code: payload.code || 'RESOURCE_NOT_FOUND',
        userMessage:
          payload.message || 'The requested screen or demonstration record could not be located.',
        recoveryAction: 'GO_DASHBOARD',
        requestId: payload.requestId,
        details: payload.details,
      };
    case 409:
      return {
        statusCode: 409,
        errorType: 'CONFLICT',
        code: payload.code || 'CONFLICT_STALE_VERSION',
        userMessage:
          payload.message ||
          'This record was modified by another officer after you opened it. Reload the latest version before saving.',
        recoveryAction: 'RELOAD_LATEST',
        requestId: payload.requestId,
        details: payload.details,
      };
    case 423:
      return {
        statusCode: 423,
        errorType: 'LOCKED_SCAN_PENDING',
        code: payload.code || 'ATTACHMENT_SCAN_PENDING',
        userMessage:
          payload.message ||
          'This attachment is temporarily locked while awaiting automated security scanning.',
        recoveryAction: 'CHECK_SCAN_STATUS',
        requestId: payload.requestId,
        details: payload.details,
      };
    default:
      return {
        statusCode: 500,
        errorType: 'INTERNAL_SERVER_ERROR',
        code: payload.code || 'INTERNAL_ERROR',
        userMessage:
          payload.message ||
          'An unexpected application error occurred. Technical diagnostics are withheld from the browser.',
        recoveryAction: 'RETRY',
        requestId: payload.requestId || createCorrelationId(),
        details: payload.details,
      };
  }
}

export function createNetworkOfflineError(targetPath?: string): AppError {
  return mapHttpStatusToAppError(0, { details: { targetPath } });
}

export function createConflictError(
  recordRef: string,
  previousVersion: number | string = 3,
  currentVersion: number | string = 4,
): AppError {
  return mapHttpStatusToAppError(409, {
    details: { recordRef, previousVersion, currentVersion },
  });
}

export function createLockedScanError(
  recordRef: string,
  scanStatus: 'PENDING' | 'SCANNING' | 'CLEAN' | 'INFECTED' = 'PENDING',
): AppError {
  return mapHttpStatusToAppError(423, {
    details: { recordRef, scanStatus },
  });
}

export function createServerError(targetPath?: string): AppError {
  return mapHttpStatusToAppError(500, {
    requestId: createCorrelationId(),
    details: { targetPath },
  });
}

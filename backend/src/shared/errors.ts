export const ErrorCode = {
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_SESSION_EXPIRED: 'AUTH_SESSION_EXPIRED',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  CSRF_INVALID: 'CSRF_INVALID',
  SCOPE_EMPTY_DENIED: 'SCOPE_EMPTY_DENIED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT_STALE_VERSION: 'CONFLICT_STALE_VERSION',
  MASTER_HAS_ACTIVE_REFERENCES: 'MASTER_HAS_ACTIVE_REFERENCES',
  LOCKED_SCAN_PENDING: 'LOCKED_SCAN_PENDING',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  RATE_LIMITED: 'RATE_LIMITED',
  EXTERNAL_API_UNAVAILABLE: 'EXTERNAL_API_UNAVAILABLE',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ErrorDetail {
  field?: string;
  path?: string;
  message: string;
  code?: string;
}

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details: readonly ErrorDetail[];
  readonly isOperational: boolean;

  constructor(
    code: ErrorCode,
    statusCode: number,
    message: string,
    details: readonly ErrorDetail[] = [],
    isOperational = true,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(
    message = 'Validation failed',
    details: readonly ErrorDetail[] = [],
    statusCode = 400,
  ) {
    super(ErrorCode.VALIDATION_ERROR, statusCode, message, details, true);
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    message = 'Authentication required',
    code: ErrorCode = ErrorCode.AUTH_INVALID_CREDENTIALS,
    details: readonly ErrorDetail[] = [],
  ) {
    super(code, 401, message, details, true);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = 'Access forbidden',
    code: ErrorCode = ErrorCode.FORBIDDEN,
    details: readonly ErrorDetail[] = [],
  ) {
    super(code, 403, message, details, true);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', details: readonly ErrorDetail[] = []) {
    super(ErrorCode.NOT_FOUND, 404, message, details, true);
  }
}

export class ConflictError extends AppError {
  constructor(
    message = 'Resource state conflict',
    code: ErrorCode = ErrorCode.CONFLICT_STALE_VERSION,
    details: readonly ErrorDetail[] = [],
  ) {
    super(code, 409, message, details, true);
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests', details: readonly ErrorDetail[] = []) {
    super(ErrorCode.RATE_LIMITED, 429, message, details, true);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = 'Required service is unavailable',
    code: ErrorCode = ErrorCode.SERVICE_UNAVAILABLE,
    details: readonly ErrorDetail[] = [],
  ) {
    super(code, 503, message, details, true);
  }
}

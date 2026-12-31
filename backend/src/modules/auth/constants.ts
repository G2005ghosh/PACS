export const OFFICIAL_ROLES = [
  'CENTRAL_ADMIN',
  'SOCIETY_ADMIN',
  'CEO_DRC',
  'DISTRICT_USER',
  'PACS_USER',
  'ECOURSE_USER',
  'OTHER_USER',
] as const;

export const USER_STATUSES = ['ACTIVE', 'LOCKED', 'DEACTIVATED'] as const;

export const SCOPE_TYPES = [
  'ALL',
  'SOCIETY',
  'DISTRICT',
  'PACS',
  'DEPARTMENT',
  'COURSE_ONLY',
  'SELF',
  'CUSTOM',
] as const;

export const PASSWORD_RESET_CHANNELS = ['EMAIL', 'SMS', 'COPY_ONCE_FALLBACK'] as const;

export const AUDIT_OUTCOMES = ['SUCCESS', 'DENIED', 'FAILED'] as const;

export const AUDIT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;

export const SESSION_REVOKE_REASONS = {
  ROTATED: 'ROTATED',
  TOKEN_REUSE_DETECTED: 'TOKEN_REUSE_DETECTED',
  LOGOUT: 'LOGOUT',
  LOGOUT_ALL: 'LOGOUT_ALL',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  PASSWORD_RESET: 'PASSWORD_RESET',
  INACTIVITY_TIMEOUT: 'INACTIVITY_TIMEOUT',
  SESSION_REVOKED: 'SESSION_REVOKED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
} as const;

export const AUDIT_ACTIONS = {
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  PASSWORD_REHASHED: 'PASSWORD_REHASHED',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  DISTRIBUTED_LOGIN_ATTACK: 'DISTRIBUTED_LOGIN_ATTACK',
  TOKEN_REFRESHED: 'TOKEN_REFRESHED',
  REFRESH_TOKEN_REUSE_DETECTED: 'REFRESH_TOKEN_REUSE_DETECTED',
  LOGOUT: 'LOGOUT',
  LOGOUT_ALL: 'LOGOUT_ALL',
  SESSION_REVOKED: 'SESSION_REVOKED',
  SESSION_EXPIRED_INACTIVITY: 'SESSION_EXPIRED_INACTIVITY',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  PASSWORD_CHANGE_FAILED: 'PASSWORD_CHANGE_FAILED',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED: 'PASSWORD_RESET_COMPLETED',
  PASSWORD_RESET_FAILED: 'PASSWORD_RESET_FAILED',
  CSRF_VALIDATION_FAILED: 'CSRF_VALIDATION_FAILED',
  AUTH_TOKEN_REJECTED: 'AUTH_TOKEN_REJECTED',
} as const;

export const ARGON2_PRODUCTION_PARAMS = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32,
  minSaltLength: 16,
  minPepperLength: 32,
} as const;

export const PASSWORD_POLICY_LIMITS = {
  minLength: 10,
  maxLength: 128,
  historyCount: 5,
} as const;

export const AUTH_COOKIE_NAMES = {
  REFRESH_TOKEN: 'refresh_token',
  CSRF_TOKEN: 'csrf_token',
} as const;

export function parseDurationToSeconds(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match) {
    throw new Error(`Invalid duration string: "${duration}"`);
  }
  const amount = Number.parseInt(match[1] ?? '0', 10);
  const unit = match[2];
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`Invalid duration amount in: "${duration}"`);
  }
  switch (unit) {
    case 's':
      return amount;
    case 'm':
      return amount * 60;
    case 'h':
      return amount * 3600;
    case 'd':
      return amount * 86400;
    default:
      throw new Error(`Unsupported duration unit in: "${duration}"`);
  }
}

export function parseDurationToMs(duration: string): number {
  return parseDurationToSeconds(duration) * 1000;
}

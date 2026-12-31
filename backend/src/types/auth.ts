import type {
  AUDIT_ACTIONS,
  AUDIT_OUTCOMES,
  AUDIT_SEVERITIES,
  OFFICIAL_ROLES,
  PASSWORD_RESET_CHANNELS,
  SCOPE_TYPES,
  SESSION_REVOKE_REASONS,
  USER_STATUSES,
} from '../modules/auth/constants.js';

export type OfficialRole = (typeof OFFICIAL_ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];
export type ScopeType = (typeof SCOPE_TYPES)[number];
export type PasswordResetChannel = (typeof PASSWORD_RESET_CHANNELS)[number];
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];
export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];
export type SessionRevokeReason =
  (typeof SESSION_REVOKE_REASONS)[keyof typeof SESSION_REVOKE_REASONS];

export interface UserScope {
  type: ScopeType;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  departmentId: string | null;
  districtIds: readonly string[];
  societyIds: readonly string[];
  pacsIds: readonly string[];
  assignedCourseIds: readonly string[];
}

export interface AuthenticatedPrincipal {
  userId: string;
  loginId: string;
  fullName: string;
  roleId: string;
  roleCode: OfficialRole;
  allowPermissions: readonly string[];
  denyPermissions: readonly string[];
  scope: UserScope;
  status: UserStatus;
  tokenVersion: number;
  sessionId: string;
  jti: string;
  mustChangePassword: boolean;
}

export interface SafeUserDto {
  id: string;
  loginId: string;
  fullName: string;
  email?: string;
  roleCode: OfficialRole;
  scope: UserScope;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

export interface AuthTokenClaims {
  iss: string;
  aud: string | readonly string[];
  sub: string;
  sid: string;
  jti: string;
  roleCode: OfficialRole;
  tokenVersion: number;
  iat: number;
  nbf: number;
  exp: number;
}

export interface PasswordHistoryEntry {
  hash: string;
  pepperVersion: number;
  changedAt: Date;
}

export interface AuthSessionDto {
  id: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

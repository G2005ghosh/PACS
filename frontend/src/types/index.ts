/// <reference types="vite/client" />

export type RoleKey =
  | 'CENTRAL_ADMIN'
  | 'SOCIETY_ADMIN'
  | 'CEO_DRC'
  | 'DISTRICT_USER'
  | 'PACS_USER'
  | 'ECOURSE_USER'
  | 'OTHER_USER';

export type NavKey =
  | 'dashboard'
  | 'users'
  | 'uploads'
  | 'complaints'
  | 'solutions'
  | 'notifications'
  | 'reports'
  | 'attendance'
  | 'pacs-bank-status'
  | 'loans-banks'
  | 'assets'
  | 'files'
  | 'settings'
  | 'audit-logs';

export type AppErrorType =
  | 'NETWORK_ERROR'
  | 'AUTH_SESSION_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'LOCKED_SCAN_PENDING'
  | 'VALIDATION_ERROR'
  | 'INTERNAL_SERVER_ERROR';

export interface AppError {
  statusCode: 0 | 400 | 401 | 403 | 404 | 409 | 423 | 500;
  errorType: AppErrorType;
  code: string;
  userMessage: string;
  recoveryAction:
    | 'RETRY'
    | 'REAUTHENTICATE'
    | 'GO_DASHBOARD'
    | 'GO_BACK'
    | 'RELOAD_LATEST'
    | 'CHECK_SCAN_STATUS';
  requestId?: string;
  details?: {
    targetPath?: string;
    previousVersion?: number | string;
    currentVersion?: number | string;
    recordRef?: string;
    scanStatus?: 'PENDING' | 'SCANNING' | 'CLEAN' | 'INFECTED';
    fieldErrors?: Record<string, string>;
  };
}

export type DataScopeType =
  | 'ALL'
  | 'SOCIETY'
  | 'DISTRICT'
  | 'PACS'
  | 'DEPARTMENT'
  | 'COURSE_ONLY'
  | 'SELF'
  | 'CUSTOM';

export interface DataScope {
  type: DataScopeType;
  district?: string;
  society?: string;
  pacs?: string;
  department?: string;
  departmentLevel?: 'CENTRAL' | 'DISTRICT';
  userFullName?: string;
  loginId?: string;
  districtIds?: string[];
  societyIds?: string[];
  pacsIds?: string[];
  assignedCourseIds?: string[];
}

export type ScopedModuleName =
  | 'dashboard'
  | 'users'
  | 'uploads'
  | 'complaints'
  | 'solutions'
  | 'notifications'
  | 'reports'
  | 'attendance'
  | 'pacs_bank_status'
  | 'bank_accounts'
  | 'loan_types'
  | 'assets'
  | 'files'
  | 'settings'
  | 'audit_logs'
  | 'ecourse';

export interface ScopedResource {
  module?: ScopedModuleName | string;
  district?: string;
  society?: string;
  pacs?: string;
  pacsCode?: string;
  jurisdiction?: string;
  department?: string;
  ownerType?: 'PACS' | 'SOCIETY' | 'OTHER';
  ownerName?: string;
  originDistrict?: string;
  originPacs?: string;
  currentHolder?: string;
  currentDepartment?: string;
  movements?: { from?: string; to?: string }[];
  userId?: string;
  loginId?: string;
  courseId?: string;
}

export interface ScopeEvaluationResult {
  allowed: boolean;
  reason: string;
}

export interface RoleProfile {
  key: RoleKey;
  label: string;
  shortLabel: string;
  scopeBadge: string;
  description: string;
  scope: DataScope;
  allowedNav: NavKey[];
  permissions: string[];
}

export interface AuthSession {
  userId?: string;
  loginId: string;
  fullName: string;
  roleKey: RoleKey;
  scope?: DataScope;
  authenticatedAt: string;
  authenticatedAtMs?: number;
  sessionRef?: string;
}

export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'ROLE_MISMATCH'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_LOCKED'
  | 'TEMP_FAILURE'
  | 'NETWORK_FAILURE';

export type AuthResult =
  | { ok: true; session: AuthSession }
  | { ok: false; code: AuthErrorCode; message: string };

export interface BackendConnectionState {
  status: 'checking' | 'ready' | 'degraded' | 'offline';
  database?: 'up' | 'down';
  redisSecurity?: 'up' | 'down';
  redisQueue?: 'up' | 'down';
  checkedAt?: string;
  message?: string;
}

export type ModuleApiStatus = 'LIVE' | 'API PENDING' | 'QUERY API PENDING' | 'UNAVAILABLE' | 'EMPTY';

export type AuditEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'SESSION_EXPIRED'
  | 'ACCOUNT_LOCKED'
  | 'ACCESS_DENIED'
  | 'PASSWORD_CHANGE'
  | 'PASSWORD_RESET'
  | 'SYSTEM_ACTION';

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILED';
export type AuditStreamStatus = 'LIVE' | 'DISCONNECTED' | 'ERROR';

export interface AuditLogEntry {
  id: string;
  at?: string;
  occurredAt?: string;
  timestampMs?: number;
  actor: string;
  role: string;
  module: string;
  action: string;
  recordRef: string;
  outcome: AuditOutcome;
  previousValue: string;
  updatedValue: string;
  eventType?: AuditEventType;
  actorUserId?: string;
  loginId?: string;
  scopeLabel?: string;
  date?: string;
  exactTime?: string;
  sessionRef?: string;
  requestId?: string;
  source?: 'BACKEND_API' | 'CLIENT_MEMORY';
}

export type DemoAuditLog = AuditLogEntry;

export interface AuditLogFilter {
  search?: string;
  role?: string;
  eventType?: string;
  module?: string;
  outcome?: AuditOutcome | 'ALL';
  actorLoginId?: string;
  dateFrom?: string;
  dateTo?: string;
}

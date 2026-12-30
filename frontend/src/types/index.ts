/// <reference types="vite/client" />

export type RoleKey =
  | 'CENTRAL_ADMIN'
  | 'SOCIETY_ADMIN'
  | 'CEO_DRC'
  | 'DISTRICT_USER'
  | 'PACS_USER'
  | 'ECOURSE_USER'
  | 'OTHER_USER'
  | 'OPERATOR_PREVIEW';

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
  isProvisional?: boolean;
  scope: DataScope;
  allowedNav: NavKey[];
  permissions: string[];
}

export interface DemoPacsMaster {
  id: string;
  code: string;
  name: string;
  district: string;
  society: string;
  registrationNo: string;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  updatedAt: string;
}

export interface DemoUser {
  id: string;
  loginId: string;
  fullName: string;
  email: string;
  mobile: string;
  role: string;
  roleCode: Exclude<RoleKey, 'OPERATOR_PREVIEW'>;
  scopeLabel: string;
  district: string;
  society?: string;
  pacs?: string;
  department?: string;
  scope?: DataScope;
  status: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  lastLogin: string;
  pendingItems: { complaints: number; files: number; assets: number };
  accountHistory?: { at: string; actor: string; action: string; remarks: string }[];
}

export interface DemoUploadAttachment {
  id: string;
  fileName: string;
  sizeLabel: string;
  scanStatus: 'PENDING' | 'SCANNING' | 'CLEAN' | 'INFECTED';
  scannedAt?: string;
}

export interface DemoUpload {
  id: string;
  ref: string;
  fileName: string;
  entityType: string;
  uploadedBy: string;
  jurisdiction: string;
  uploadedAt: string;
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'VALIDATING';
  totalRows: number;
  successRows: number;
  rejectedRows: number;
  duplicateRows: number;
  failedRows: number;
  attachments?: DemoUploadAttachment[];
}

export interface DemoUploadRow {
  rowNumber: number;
  entityRef: string;
  district: string;
  status: 'VALID' | 'REJECTED' | 'DUPLICATE' | 'FAILED' | 'IMPORTED';
  errors: string[];
}

export interface DemoComplaint {
  id: string;
  ref: string;
  title: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  district: string;
  society: string;
  pacs: string;
  submittedBy: string;
  assignedTo: string;
  status:
    | 'REGISTERED'
    | 'ASSIGNED'
    | 'UNDER_PROCESS'
    | 'SOLUTION_SUBMITTED'
    | 'VERIFIED'
    | 'REJECTED_REWORK'
    | 'CLOSED'
    | 'ESCALATED';
  version?: number;
  overdue: boolean;
  dueDate: string;
  createdAt: string;
  description: string;
  history: { at: string; actor: string; action: string; remarks: string }[];
  assignmentHistory?: { at: string; from: string; to: string; by: string; remarks: string }[];
  escalationHistory?: { at: string; level: string; reason: string; by: string }[];
}

export interface DemoSolution {
  id: string;
  complaintRef: string;
  complaintTitle: string;
  version: number;
  officer: string;
  date: string;
  description: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  verifiedBy?: string;
  remarks?: string;
}

export interface DemoNotification {
  id: string;
  title: string;
  message: string;
  module: string;
  ref: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  createdAt: string;
  read: boolean;
  severity: 'info' | 'warning' | 'danger' | 'success';
}

export interface DemoAttendance {
  id: string;
  date: string;
  district: string;
  society: string;
  pacs: string;
  present: number | null;
  absent: number | null;
  status: 'PRESENT' | 'MISSING' | 'INCOMPLETE' | 'DELAYED' | 'API_UNAVAILABLE';
  syncedAt: string;
}

export interface DemoPacsBankStatus {
  id: string;
  pacsCode: string;
  pacsName: string;
  district: string;
  society: string;
  bankName: string;
  accountMasked: string;
  pacsStatus: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  bankStatus: 'ACTIVE' | 'INACTIVE' | 'FROZEN' | 'NOT_FOUND';
  result: 'MATCHED' | 'MISMATCH' | 'MISSING_BANK_RECORD';
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'NEEDS_ACTION';
  remarks: string;
  verifiedAt?: string;
  verificationHistory?: { at: string; actor: string; status: string; remarks: string }[];
}

export interface DemoLoanType {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
  accountCount: number;
}

export interface DemoBankAccount {
  id: string;
  ownerType: 'PACS' | 'SOCIETY' | 'OTHER';
  ownerName: string;
  district: string;
  society: string;
  bankName: string;
  branchName: string;
  ifsc: string;
  accountMasked: string;
  loanType: string;
  status: 'ACTIVE' | 'INACTIVE' | 'FROZEN' | 'CLOSED';
  source: 'MANUAL' | 'UPLOAD' | 'API';
  verificationStatus?: 'VERIFIED' | 'PENDING' | 'NEEDS_ACTION';
  verifiedAt?: string;
  history?: { at: string; actor: string; action: string; remarks: string }[];
}

export interface DemoAsset {
  id: string;
  assetId: string;
  name: string;
  category: string;
  quantity: number;
  location: string;
  district: string;
  society: string;
  pacs: string;
  assignedTo: string;
  purchaseDate: string;
  status: 'ACTIVE' | 'ALLOCATED' | 'TRANSFERRED' | 'DAMAGED' | 'DISPOSED';
  remarks: string;
  movements: { at: string; type: string; from: string; to: string; by: string; remarks: string }[];
}

export interface DemoFileRecord {
  id: string;
  fileNumber: string;
  subject: string;
  category: string;
  originDistrict: string;
  originPacs: string;
  currentHolder: string;
  currentDepartment: string;
  currentLocation: string;
  status: 'REGISTERED' | 'FORWARDED' | 'RECEIVED' | 'IN_PROCESS' | 'RETURNED' | 'APPROVED' | 'CLOSED';
  overdue: boolean;
  dueDate: string;
  movements: { at: string; action: string; from: string; to: string; remarks: string }[];
}

export type AuditEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'SESSION_EXPIRED'
  | 'ACCOUNT_LOCKED'
  | 'ACCESS_DENIED'
  | 'PASSWORD_CHANGE'
  | 'PASSWORD_RESET'
  | 'PREVIEW_ENTER'
  | 'PREVIEW_EXIT'
  | 'SYSTEM_ACTION';

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILED';
export type AuditStreamStatus = 'LIVE' | 'DISCONNECTED' | 'ERROR';

export interface DemoAuditLog {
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
  source?: 'PROTOTYPE_LOCAL' | 'BACKEND_API';
}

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

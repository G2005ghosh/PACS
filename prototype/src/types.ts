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

export interface RoleProfile {
  key: RoleKey;
  label: string;
  shortLabel: string;
  scopeBadge: string;
  description: string;
  isProvisional?: boolean;
  allowedNav: NavKey[];
  permissions: string[];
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
  status: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  lastLogin: string;
  pendingItems: { complaints: number; files: number; assets: number };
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
  overdue: boolean;
  dueDate: string;
  createdAt: string;
  description: string;
  history: { at: string; actor: string; action: string; remarks: string }[];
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
  status: 'ACTIVE' | 'TRANSFERRED' | 'DAMAGED' | 'DISPOSED';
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

export interface DemoAuditLog {
  id: string;
  at: string;
  actor: string;
  role: string;
  module: string;
  action: string;
  recordRef: string;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
  previousValue: string;
  updatedValue: string;
}

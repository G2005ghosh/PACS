/**
 * TEST-ONLY FIXTURES — NEVER IMPORT INTO `frontend/src/**` OR PRODUCTION BUNDLE.
 * Extracted from legacy prototype datasets strictly for isolated RBAC, scoping,
 * audit-redaction, and error-handler regression unit tests.
 */
import type {
  DataScope,
  DemoAsset,
  DemoAttendance,
  DemoAuditLog,
  DemoBankAccount,
  DemoComplaint,
  DemoFileRecord,
  DemoNotification,
  DemoPacsBankStatus,
  DemoPacsMaster,
  DemoUpload,
  DemoUser,
  NavKey,
  RoleProfile,
} from '../../src/types/index.ts';

export type TestRoleKey =
  | 'CENTRAL_ADMIN'
  | 'SOCIETY_ADMIN'
  | 'CEO_DRC'
  | 'DISTRICT_USER'
  | 'PACS_USER'
  | 'ECOURSE_USER'
  | 'OTHER_USER'
  | 'OPERATOR_PREVIEW';

export interface TestRoleProfile extends Omit<RoleProfile, 'key'> {
  key: TestRoleKey;
  isProvisional?: boolean;
  scope: DataScope;
  allowedNav: NavKey[];
  permissions: string[];
}

export const TEST_ROLE_PROFILES: Record<TestRoleKey, TestRoleProfile> = {
  CENTRAL_ADMIN: {
    key: 'CENTRAL_ADMIN',
    label: 'Central / System Administrator',
    shortLabel: 'Central Admin',
    scopeBadge: 'Global Scope · All Districts',
    description: 'Full system monitoring, master configuration, RBAC, and read-only audit logs.',
    scope: {
      type: 'ALL',
      userFullName: 'Arjun Deshmukh (Demo)',
      loginId: 'admin.demo',
    },
    allowedNav: [
      'dashboard', 'users', 'uploads', 'complaints', 'solutions', 'notifications',
      'reports', 'attendance', 'pacs-bank-status', 'loans-banks', 'assets', 'files',
      'settings', 'audit-logs',
    ],
    permissions: [
      'users:view', 'users:create', 'users:update', 'roles:configure', 'masters:configure',
      'pacs:update_profile', 'pacs:change_status', 'uploads:upload', 'uploads:reupload',
      'complaints:assign', 'complaints:escalate', 'complaints:close', 'solutions:verify',
      'notifications:configure', 'reports:export', 'attendance:sync',
      'pacs_bank_status:compare', 'pacs_bank_status:verify', 'bank_accounts:reveal_sensitive',
      'assets:forward', 'assets:update', 'assets:dispose', 'files:forward', 'files:acknowledge',
      'files:return', 'files:approve', 'files:close', 'settings:configure', 'audit:view',
    ],
  },
  SOCIETY_ADMIN: {
    key: 'SOCIETY_ADMIN',
    label: 'Society Administrator (SA)',
    shortLabel: 'Society Admin',
    scopeBadge: 'Society · North Valley Coop',
    description: 'Manages assigned society and linked PACS records within society jurisdiction.',
    scope: {
      type: 'SOCIETY',
      district: 'Eastport',
      society: 'North Valley Coop',
      userFullName: 'Meera Kulkarni (Demo)',
      loginId: 'sa.northvalley',
    },
    allowedNav: [
      'dashboard', 'users', 'uploads', 'complaints', 'solutions', 'notifications',
      'reports', 'attendance', 'pacs-bank-status', 'loans-banks', 'assets', 'files',
    ],
    permissions: [
      'users:view', 'uploads:upload', 'uploads:reupload', 'complaints:assign',
      'solutions:verify', 'reports:export', 'pacs_bank_status:verify',
      'assets:forward', 'assets:update', 'files:forward', 'files:acknowledge', 'files:return',
    ],
  },
  CEO_DRC: {
    key: 'CEO_DRC',
    label: 'CEO / DRCs [Scope Pending UQ-01]',
    shortLabel: 'CEO / DRC',
    scopeBadge: 'Jurisdiction [PENDING UQ-01]',
    description: 'Oversight of escalated complaints, verifications, files & reports. Audit Log visibility pending UQ-01.',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      userFullName: 'Ramesh Nair (Demo)',
      loginId: 'ceo.demo',
    },
    allowedNav: [
      'dashboard', 'users', 'uploads', 'complaints', 'solutions', 'notifications',
      'reports', 'attendance', 'pacs-bank-status', 'loans-banks', 'assets', 'files',
    ],
    permissions: [
      'users:view', 'complaints:assign', 'complaints:escalate', 'solutions:verify',
      'reports:export', 'pacs_bank_status:verify', 'files:forward', 'files:acknowledge',
      'files:return', 'files:approve', 'files:close',
    ],
  },
  DISTRICT_USER: {
    key: 'DISTRICT_USER',
    label: 'District User',
    shortLabel: 'District User',
    scopeBadge: 'District · Eastport (DEMO)',
    description: 'District-wise monitoring, uploads, complaint assignment, attendance, assets & files.',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      department: 'District Monitoring Cell',
      departmentLevel: 'DISTRICT',
      userFullName: 'Kavita Sharma (Demo)',
      loginId: 'du.eastport',
    },
    allowedNav: [
      'dashboard', 'uploads', 'complaints', 'solutions', 'notifications', 'reports',
      'attendance', 'pacs-bank-status', 'loans-banks', 'assets', 'files',
    ],
    permissions: [
      'uploads:upload', 'uploads:reupload', 'complaints:assign', 'solutions:verify',
      'reports:export', 'assets:forward', 'assets:update',
      'files:forward', 'files:acknowledge', 'files:return',
    ],
  },
  PACS_USER: {
    key: 'PACS_USER',
    label: 'PACS User',
    shortLabel: 'PACS User',
    scopeBadge: 'PACS · Greenfield PACS-101',
    description: 'Own PACS operational data, complaints, masked bank accounts, assets & files.',
    scope: {
      type: 'PACS',
      district: 'Eastport',
      society: 'North Valley Coop',
      pacs: 'Greenfield PACS-101',
      userFullName: 'Suresh Verma (Demo)',
      loginId: 'pacs.101',
    },
    allowedNav: [
      'dashboard', 'uploads', 'complaints', 'solutions', 'notifications', 'reports',
      'attendance', 'pacs-bank-status', 'loans-banks', 'assets', 'files',
    ],
    permissions: [
      'uploads:upload', 'uploads:reupload', 'assets:update',
      'files:forward', 'files:acknowledge',
    ],
  },
  ECOURSE_USER: {
    key: 'ECOURSE_USER',
    label: 'e-Course User [Module Pending UQ-02]',
    shortLabel: 'e-Course User',
    scopeBadge: 'Courses Only · No PACS Access',
    description: 'Restricted strictly to assigned courses. Zero access to operational PACS or banking modules.',
    scope: {
      type: 'COURSE_ONLY',
      district: 'Westridge',
      assignedCourseIds: ['COURSE-PACS-101'],
      userFullName: 'Priya Iyer (Demo)',
      loginId: 'ecourse.01',
    },
    allowedNav: ['dashboard', 'notifications'],
    permissions: [],
  },
  OTHER_USER: {
    key: 'OTHER_USER',
    label: 'Other Authorized Users',
    shortLabel: 'Other User',
    scopeBadge: 'Custom · Assets & Files Only',
    description: 'Dynamic module access driven strictly by assigned permissions and fail-closed scope.',
    scope: {
      type: 'CUSTOM',
      districtIds: ['Riverdale'],
      department: 'Asset Management Cell',
      userFullName: 'Vikram Rao (Demo)',
      loginId: 'asset.clerk',
    },
    allowedNav: ['dashboard', 'notifications', 'assets', 'files'],
    permissions: ['assets:forward', 'assets:update', 'files:forward', 'files:acknowledge'],
  },
  OPERATOR_PREVIEW: {
    key: 'OPERATOR_PREVIEW',
    label: 'Operator Preview [PROVISIONAL — NOT A ROLE]',
    shortLabel: 'Operator (Prov.)',
    scopeBadge: 'Eastport · North Valley Coop · Greenfield PACS-101 · District Monitoring Cell [PROVISIONAL]',
    description:
      'Review-only preview combining operational dashboard widgets. Do NOT treat as a permanent SRS role until mapped to an approved role.',
    isProvisional: true,
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      society: 'North Valley Coop',
      pacs: 'Greenfield PACS-101',
      department: 'District Monitoring Cell',
      departmentLevel: 'DISTRICT',
    },
    allowedNav: [
      'dashboard', 'uploads', 'complaints', 'solutions', 'notifications', 'reports',
      'attendance', 'pacs-bank-status', 'assets', 'files',
    ],
    permissions: [
      'uploads:upload', 'uploads:reupload', 'complaints:assign', 'assets:update',
      'files:forward', 'files:acknowledge',
    ],
  },
};

export const TEST_USERS: DemoUser[] = [
  {
    id: 'u1', loginId: 'admin.demo', fullName: 'Arjun Deshmukh (Demo)', email: 'admin.demo@example.invalid',
    mobile: '90000-00101', role: 'Central Administrator', roleCode: 'CENTRAL_ADMIN',
    scopeLabel: 'All Districts', district: 'All',
    scope: { type: 'ALL', userFullName: 'Arjun Deshmukh (Demo)', loginId: 'admin.demo' },
    status: 'ACTIVE', lastLogin: '2026-12-28 09:12',
    pendingItems: { complaints: 2, files: 1, assets: 0 },
  },
  {
    id: 'u2', loginId: 'sa.northvalley', fullName: 'Meera Kulkarni (Demo)', email: 'sa.nv@example.invalid',
    mobile: '90000-00102', role: 'Society Administrator', roleCode: 'SOCIETY_ADMIN',
    scopeLabel: 'North Valley Coop', district: 'Eastport', society: 'North Valley Coop',
    scope: { type: 'SOCIETY', district: 'Eastport', society: 'North Valley Coop', userFullName: 'Meera Kulkarni (Demo)', loginId: 'sa.northvalley' },
    status: 'ACTIVE', lastLogin: '2026-12-28 08:45',
    pendingItems: { complaints: 4, files: 3, assets: 2 },
  },
  {
    id: 'u3', loginId: 'ceo.demo', fullName: 'Ramesh Nair (Demo)', email: 'ceo.demo@example.invalid',
    mobile: '90000-00103', role: 'CEO / DRC', roleCode: 'CEO_DRC',
    scopeLabel: 'Pending [UQ-01]', district: 'Eastport',
    scope: { type: 'DISTRICT', district: 'Eastport', userFullName: 'Ramesh Nair (Demo)', loginId: 'ceo.demo' },
    status: 'ACTIVE', lastLogin: '2026-12-27 17:30',
    pendingItems: { complaints: 5, files: 4, assets: 0 },
  },
  {
    id: 'u4', loginId: 'du.eastport', fullName: 'Kavita Sharma (Demo)', email: 'du.ep@example.invalid',
    mobile: '90000-00104', role: 'District User', roleCode: 'DISTRICT_USER',
    scopeLabel: 'Eastport District', district: 'Eastport', department: 'District Monitoring',
    scope: { type: 'DISTRICT', district: 'Eastport', department: 'District Monitoring Cell', departmentLevel: 'DISTRICT', userFullName: 'Kavita Sharma (Demo)', loginId: 'du.eastport' },
    status: 'ACTIVE', lastLogin: '2026-12-28 10:02',
    pendingItems: { complaints: 6, files: 2, assets: 1 },
  },
  {
    id: 'u5', loginId: 'pacs.101', fullName: 'Suresh Verma (Demo)', email: 'pacs101@example.invalid',
    mobile: '90000-00105', role: 'PACS User', roleCode: 'PACS_USER',
    scopeLabel: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101',
    scope: { type: 'PACS', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101', userFullName: 'Suresh Verma (Demo)', loginId: 'pacs.101' },
    status: 'ACTIVE', lastLogin: '2026-12-28 09:40',
    pendingItems: { complaints: 1, files: 1, assets: 0 },
  },
  {
    id: 'u6', loginId: 'ecourse.01', fullName: 'Priya Iyer (Demo)', email: 'ecourse01@example.invalid',
    mobile: '90000-00106', role: 'e-Course User', roleCode: 'ECOURSE_USER',
    scopeLabel: 'Assigned Courses Only', district: 'Westridge',
    scope: { type: 'COURSE_ONLY', district: 'Westridge', assignedCourseIds: ['COURSE-PACS-101'], userFullName: 'Priya Iyer (Demo)', loginId: 'ecourse.01' },
    status: 'ACTIVE', lastLogin: '2026-12-26 14:15',
    pendingItems: { complaints: 0, files: 0, assets: 0 },
  },
  {
    id: 'u7', loginId: 'asset.clerk', fullName: 'Vikram Rao (Demo)', email: 'asset.clerk@example.invalid',
    mobile: '90000-00107', role: 'Other Authorized User', roleCode: 'OTHER_USER',
    scopeLabel: 'Custom: Assets & Files', district: 'Riverdale', department: 'Asset Cell',
    scope: { type: 'CUSTOM', districtIds: ['Riverdale'], department: 'Asset Management Cell', userFullName: 'Vikram Rao (Demo)', loginId: 'asset.clerk' },
    status: 'LOCKED', lastLogin: '2026-12-25 11:20',
    pendingItems: { complaints: 0, files: 2, assets: 3 },
  },
];

export const TEST_PACS: DemoPacsMaster[] = [
  { id: 'pacs1', code: 'PACS-101', name: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop (Demo)', registrationNo: 'REG-EP-101', status: 'ACTIVE', updatedAt: '2026-12-26' },
  { id: 'pacs2', code: 'PACS-105', name: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop (Demo)', registrationNo: 'REG-EP-105', status: 'ACTIVE', updatedAt: '2026-12-24' },
  { id: 'pacs3', code: 'PACS-204', name: 'Hilltop PACS-204', district: 'Westridge', society: 'Sunhill Farmers Society (Demo)', registrationNo: 'REG-WR-204', status: 'INACTIVE', updatedAt: '2026-12-20' },
  { id: 'pacs4', code: 'PACS-302', name: 'Rivermouth PACS-302', district: 'Riverdale', society: 'Lakeview Agro Coop (Demo)', registrationNo: 'REG-RD-302', status: 'ACTIVE', updatedAt: '2026-12-22' },
];

export const TEST_UPLOADS: DemoUpload[] = [
  {
    id: 'up1', ref: 'UPL-2026-0041', fileName: 'eastport_pacs_q4_demo.xlsx', entityType: 'PACS Activity Data [Template UQ-06]',
    uploadedBy: 'Kavita Sharma (Demo)', jurisdiction: 'Eastport', uploadedAt: '2026-12-28 09:20',
    status: 'PARTIAL', totalRows: 120, successRows: 102, rejectedRows: 10, duplicateRows: 6, failedRows: 2,
  },
  {
    id: 'up2', ref: 'UPL-2026-0040', fileName: 'westridge_bank_refs_demo.csv', entityType: 'Bank Status Import [Fallback UQ-08]',
    uploadedBy: 'Arjun Deshmukh (Demo)', jurisdiction: 'Westridge', uploadedAt: '2026-12-27 16:40',
    status: 'COMPLETED', totalRows: 85, successRows: 85, rejectedRows: 0, duplicateRows: 0, failedRows: 0,
  },
  {
    id: 'up3', ref: 'UPL-2026-0039', fileName: 'riverdale_assets_demo.xlsx', entityType: 'Asset Register [Template UQ-06]',
    uploadedBy: 'Vikram Rao (Demo)', jurisdiction: 'Riverdale', uploadedAt: '2026-12-27 11:05',
    status: 'FAILED', totalRows: 40, successRows: 0, rejectedRows: 28, duplicateRows: 8, failedRows: 4,
  },
  {
    id: 'up4', ref: 'UPL-2026-0038', fileName: 'greenfield_update_demo.csv', entityType: 'PACS Master Update',
    uploadedBy: 'Suresh Verma (Demo)', jurisdiction: 'Greenfield PACS-101', uploadedAt: '2026-12-26 15:10',
    status: 'COMPLETED', totalRows: 30, successRows: 30, rejectedRows: 0, duplicateRows: 0, failedRows: 0,
  },
];

export const TEST_COMPLAINTS: DemoComplaint[] = [
  {
    id: 'c1', ref: 'CMP-2026-000142', title: 'Mismatch in PACS account status reflection', category: 'Bank Monitoring',
    priority: 'HIGH', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101',
    submittedBy: 'Suresh Verma (Demo)', assignedTo: 'Kavita Sharma (Demo)', status: 'UNDER_PROCESS', version: 3,
    overdue: true, dueDate: '2026-12-25', createdAt: '2026-12-18',
    description: 'Fixture complaint describing a status discrepancy.',
    history: [],
  },
  {
    id: 'c2', ref: 'CMP-2026-000141', title: 'Delayed attendance sync for Westridge units', category: 'Attendance API',
    priority: 'CRITICAL', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204',
    submittedBy: 'Ramesh Nair (Demo)', assignedTo: 'Arjun Deshmukh (Demo)', status: 'ESCALATED', version: 4,
    overdue: true, dueDate: '2026-12-24', createdAt: '2026-12-17',
    description: 'Fixture complaint for Westridge.',
    history: [],
  },
  {
    id: 'c3', ref: 'CMP-2026-000140', title: 'Rejected CSV row clarification request', category: 'Data Upload',
    priority: 'MEDIUM', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105',
    submittedBy: 'Suresh Verma (Demo)', assignedTo: 'Kavita Sharma (Demo)', status: 'SOLUTION_SUBMITTED', version: 2,
    overdue: false, dueDate: '2026-12-30', createdAt: '2026-12-21',
    description: 'Fixture complaint for Oakwood.',
    history: [],
  },
  {
    id: 'c4', ref: 'CMP-2026-000139', title: 'Asset scanner replacement needed', category: 'Assets',
    priority: 'LOW', district: 'Riverdale', society: 'Lakeview Agro Coop', pacs: 'Rivermouth PACS-302',
    submittedBy: 'Vikram Rao (Demo)', assignedTo: 'Meera Kulkarni (Demo)', status: 'CLOSED', version: 3,
    overdue: false, dueDate: '2026-12-20', createdAt: '2026-12-10',
    description: 'Fixture complaint for Riverdale.',
    history: [],
  },
];

export const TEST_NOTIFICATIONS: DemoNotification[] = [
  { id: 'n1', title: 'Overdue Complaint Escalated', message: 'CMP-2026-000141 crossed SLA threshold.', module: 'Complaints', ref: 'CMP-2026-000141', channel: 'IN_APP', createdAt: '2026-12-28 09:05', read: false, severity: 'danger' },
  { id: 'n2', title: 'Upload Requires Correction', message: 'UPL-2026-0041 has 10 rejected rows.', module: 'Data Upload', ref: 'UPL-2026-0041', channel: 'IN_APP', createdAt: '2026-12-28 09:22', read: false, severity: 'warning' },
];

export const TEST_ATTENDANCE: DemoAttendance[] = [
  { id: 'at1', date: '2026-12-28', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101', present: 12, absent: 1, status: 'PRESENT', syncedAt: 'Snapshot' },
  { id: 'at2', date: '2026-12-28', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105', present: null, absent: null, status: 'MISSING', syncedAt: 'Not received' },
  { id: 'at3', date: '2026-12-28', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204', present: null, absent: null, status: 'API_UNAVAILABLE', syncedAt: 'Unavailable' },
  { id: 'at4', date: '2026-12-28', district: 'Riverdale', society: 'Lakeview Agro Coop', pacs: 'Rivermouth PACS-302', present: 8, absent: 2, status: 'DELAYED', syncedAt: 'Delayed 4h' },
];

export const TEST_PACS_BANK: DemoPacsBankStatus[] = [
  {
    id: 'pb1', pacsCode: 'PACS-101', pacsName: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Test Coop Bank', accountMasked: 'XXXX-XXXX-4821', pacsStatus: 'ACTIVE', bankStatus: 'ACTIVE',
    result: 'MATCHED', verificationStatus: 'VERIFIED', remarks: 'Confirmed active.',
  },
  {
    id: 'pb2', pacsCode: 'PACS-105', pacsName: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Test Coop Bank', accountMasked: 'XXXX-XXXX-7104', pacsStatus: 'ACTIVE', bankStatus: 'INACTIVE',
    result: 'MISMATCH', verificationStatus: 'PENDING', remarks: 'Flagged for manual verification.',
  },
  {
    id: 'pb3', pacsCode: 'PACS-204', pacsName: 'Hilltop PACS-204', district: 'Westridge', society: 'Sunhill Farmers Society',
    bankName: 'Test State Bank', accountMasked: 'XXXX-XXXX-1938', pacsStatus: 'INACTIVE', bankStatus: 'ACTIVE',
    result: 'MISMATCH', verificationStatus: 'NEEDS_ACTION', remarks: 'Awaiting district clarification.',
  },
  {
    id: 'pb4', pacsCode: 'PACS-302', pacsName: 'Rivermouth PACS-302', district: 'Riverdale', society: 'Lakeview Agro Coop',
    bankName: '—', accountMasked: 'Not linked', pacsStatus: 'ACTIVE', bankStatus: 'NOT_FOUND',
    result: 'MISSING_BANK_RECORD', verificationStatus: 'PENDING', remarks: 'Bank record missing.',
  },
];

export const TEST_BANK_ACCOUNTS: DemoBankAccount[] = [
  {
    id: 'ba1', ownerType: 'PACS', ownerName: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Test Coop Bank', branchName: 'Eastport Main', ifsc: 'TEST0001001', accountMasked: 'XXXX-XXXX-4821',
    loanType: 'Short-Term Crop Loan', status: 'ACTIVE', source: 'MANUAL', verificationStatus: 'VERIFIED',
  },
  {
    id: 'ba2', ownerType: 'PACS', ownerName: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Test Coop Bank', branchName: 'Oakwood Branch', ifsc: 'TEST0001005', accountMasked: 'XXXX-XXXX-7104',
    loanType: 'Farm Equipment Loan', status: 'INACTIVE', source: 'UPLOAD', verificationStatus: 'NEEDS_ACTION',
  },
  {
    id: 'ba3', ownerType: 'SOCIETY', ownerName: 'North Valley Coop', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Test State Bank', branchName: 'Central Plaza', ifsc: 'TEST0002010', accountMasked: 'XXXX-XXXX-9012',
    loanType: 'Storage Facility Loan', status: 'ACTIVE', source: 'MANUAL', verificationStatus: 'PENDING',
  },
];

export const TEST_ASSETS: DemoAsset[] = [
  {
    id: 'a1', assetId: 'AST-2026-000311', name: 'Desktop Workstation', category: 'IT Equipment',
    quantity: 4, location: 'Eastport Monitoring Office', district: 'Eastport', society: 'North Valley Coop',
    pacs: 'Greenfield PACS-101', assignedTo: 'Kavita Sharma (Demo)', purchaseDate: '2025-06-15',
    status: 'ACTIVE', remarks: 'In regular use.', movements: [],
  },
  {
    id: 'a2', assetId: 'AST-2026-000312', name: 'Thermal Receipt Printer', category: 'IT Equipment',
    quantity: 2, location: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop',
    pacs: 'Oakwood PACS-105', assignedTo: 'Suresh Verma (Demo)', purchaseDate: '2024-03-10',
    status: 'DAMAGED', remarks: 'Pending repair.', movements: [],
  },
  {
    id: 'a3', assetId: 'AST-2026-000313', name: 'Steel Storage Cabinet', category: 'Furniture',
    quantity: 1, location: 'Westridge District Office', district: 'Westridge', society: 'Sunhill Farmers Society',
    pacs: 'Hilltop PACS-204', assignedTo: 'District Admin (Demo)', purchaseDate: '2022-01-20',
    status: 'TRANSFERRED', remarks: 'Moved to record room.', movements: [],
  },
  {
    id: 'a4', assetId: 'AST-2026-000314', name: 'Biometric Attendance Terminal', category: 'Hardware',
    quantity: 3, location: 'Rivermouth PACS-302', district: 'Riverdale', society: 'Lakeview Agro Coop',
    pacs: 'Rivermouth PACS-302', assignedTo: 'Vikram Rao (Demo)', purchaseDate: '2026-10-08',
    status: 'ALLOCATED', remarks: 'Allocated.', movements: [],
  },
];

export const TEST_FILES: DemoFileRecord[] = [
  {
    id: 'f1', fileNumber: 'FIL-2026-000089', subject: 'Q4 Reconciliation Verification Dossier', category: 'Banking Review',
    originDistrict: 'Eastport', originPacs: 'Greenfield PACS-101', currentHolder: 'Kavita Sharma (Demo)',
    currentDepartment: 'District Monitoring Cell', currentLocation: 'Eastport District Office',
    status: 'FORWARDED', overdue: true, dueDate: '2026-12-24',
    movements: [
      { at: '2026-12-15 10:00', action: 'REGISTERED', from: 'Greenfield PACS-101', to: 'Greenfield PACS-101', remarks: 'File opened.' },
      { at: '2026-12-18 14:20', action: 'FORWARDED', from: 'Suresh Verma (Demo)', to: 'Kavita Sharma (Demo)', remarks: 'Sent for verification.' },
    ],
  },
  {
    id: 'f2', fileNumber: 'FIL-2026-000090', subject: 'Asset Transfer Approval Note', category: 'Assets',
    originDistrict: 'Riverdale', originPacs: 'Rivermouth PACS-302', currentHolder: 'Vikram Rao (Demo)',
    currentDepartment: 'Asset Management Cell', currentLocation: 'Central Asset Desk',
    status: 'IN_PROCESS', overdue: false, dueDate: '2027-01-04',
    movements: [],
  },
  {
    id: 'f3', fileNumber: 'FIL-2026-000087', subject: 'Annual Society Compliance File', category: 'Compliance',
    originDistrict: 'Westridge', originPacs: 'Hilltop PACS-204', currentHolder: 'Ramesh Nair (Demo)',
    currentDepartment: 'Audit & Verification Wing', currentLocation: 'HQ Office',
    status: 'CLOSED', overdue: false, dueDate: '2026-12-20',
    movements: [],
  },
];

export const TEST_AUDIT_LOGS: DemoAuditLog[] = [];

import type {
  DemoAsset,
  DemoAttendance,
  DemoAuditLog,
  DemoBankAccount,
  DemoComplaint,
  DemoFileRecord,
  DemoLoanType,
  DemoNotification,
  DemoPacsBankStatus,
  DemoPacsMaster,
  DemoSolution,
  DemoUpload,
  DemoUploadRow,
  DemoUser,
  RoleKey,
  RoleProfile,
} from '../types/index.ts';

export const ROLE_PROFILES: Record<RoleKey, RoleProfile> = {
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

export const DEMO_USERS: DemoUser[] = [
  {
    id: 'u1', loginId: 'admin.demo', fullName: 'Arjun Deshmukh (Demo)', email: 'admin.demo@example.invalid',
    mobile: '90000-00101', role: 'Central Administrator', roleCode: 'CENTRAL_ADMIN',
    scopeLabel: 'All Districts', district: 'All',
    scope: { type: 'ALL', userFullName: 'Arjun Deshmukh (Demo)', loginId: 'admin.demo' },
    status: 'ACTIVE', lastLogin: '2026-12-28 09:12',
    pendingItems: { complaints: 2, files: 1, assets: 0 },
    accountHistory: [
      { at: '2026-12-28 09:12', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'Authenticated from Eastport HQ terminal.' },
      { at: '2026-11-10 11:00', actor: 'System Setup', action: 'ROLE_ASSIGNED', remarks: 'Provisioned CENTRAL_ADMIN global scope.' },
    ],
  },
  {
    id: 'u2', loginId: 'sa.northvalley', fullName: 'Meera Kulkarni (Demo)', email: 'sa.nv@example.invalid',
    mobile: '90000-00102', role: 'Society Administrator', roleCode: 'SOCIETY_ADMIN',
    scopeLabel: 'North Valley Coop', district: 'Eastport', society: 'North Valley Coop',
    scope: { type: 'SOCIETY', district: 'Eastport', society: 'North Valley Coop', userFullName: 'Meera Kulkarni (Demo)', loginId: 'sa.northvalley' },
    status: 'ACTIVE',
    lastLogin: '2026-12-28 08:45', pendingItems: { complaints: 4, files: 3, assets: 2 },
    accountHistory: [
      { at: '2026-12-28 08:45', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'Session started for North Valley Coop scope.' },
      { at: '2026-12-01 10:15', actor: 'Arjun Deshmukh (Demo)', action: 'SCOPE_VERIFIED', remarks: 'Linked 14 PACS under North Valley Coop.' },
    ],
  },
  {
    id: 'u3', loginId: 'ceo.demo', fullName: 'Ramesh Nair (Demo)', email: 'ceo.demo@example.invalid',
    mobile: '90000-00103', role: 'CEO / DRC', roleCode: 'CEO_DRC',
    scopeLabel: 'Pending [UQ-01]', district: 'Eastport',
    scope: { type: 'DISTRICT', district: 'Eastport', userFullName: 'Ramesh Nair (Demo)', loginId: 'ceo.demo' },
    status: 'ACTIVE',
    lastLogin: '2026-12-27 17:30', pendingItems: { complaints: 5, files: 4, assets: 0 },
    accountHistory: [
      { at: '2026-12-27 17:30', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'Reviewed escalated SLA queue.' },
    ],
  },
  {
    id: 'u4', loginId: 'du.eastport', fullName: 'Kavita Sharma (Demo)', email: 'du.ep@example.invalid',
    mobile: '90000-00104', role: 'District User', roleCode: 'DISTRICT_USER',
    scopeLabel: 'Eastport District', district: 'Eastport', department: 'District Monitoring',
    scope: { type: 'DISTRICT', district: 'Eastport', department: 'District Monitoring Cell', departmentLevel: 'DISTRICT', userFullName: 'Kavita Sharma (Demo)', loginId: 'du.eastport' },
    status: 'ACTIVE',
    lastLogin: '2026-12-28 10:02', pendingItems: { complaints: 6, files: 2, assets: 1 },
    accountHistory: [
      { at: '2026-12-28 10:02', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'District Monitoring Cell login.' },
      { at: '2026-12-15 14:10', actor: 'Arjun Deshmukh (Demo)', action: 'DEPT_UPDATED', remarks: 'Assigned to District Monitoring Cell.' },
    ],
  },
  {
    id: 'u5', loginId: 'pacs.101', fullName: 'Suresh Verma (Demo)', email: 'pacs101@example.invalid',
    mobile: '90000-00105', role: 'PACS User', roleCode: 'PACS_USER',
    scopeLabel: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101',
    scope: { type: 'PACS', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101', userFullName: 'Suresh Verma (Demo)', loginId: 'pacs.101' },
    status: 'ACTIVE', lastLogin: '2026-12-28 09:40', pendingItems: { complaints: 1, files: 1, assets: 0 },
    accountHistory: [
      { at: '2026-12-28 09:40', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'Greenfield PACS-101 operator desk.' },
    ],
  },
  {
    id: 'u6', loginId: 'ecourse.01', fullName: 'Priya Iyer (Demo)', email: 'ecourse01@example.invalid',
    mobile: '90000-00106', role: 'e-Course User', roleCode: 'ECOURSE_USER',
    scopeLabel: 'Assigned Courses Only', district: 'Westridge',
    scope: { type: 'COURSE_ONLY', district: 'Westridge', assignedCourseIds: ['COURSE-PACS-101'], userFullName: 'Priya Iyer (Demo)', loginId: 'ecourse.01' },
    status: 'ACTIVE',
    lastLogin: '2026-12-26 14:15', pendingItems: { complaints: 0, files: 0, assets: 0 },
    accountHistory: [
      { at: '2026-12-26 14:15', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'Course portal session [Pending UQ-02].' },
    ],
  },
  {
    id: 'u7', loginId: 'asset.clerk', fullName: 'Vikram Rao (Demo)', email: 'asset.clerk@example.invalid',
    mobile: '90000-00107', role: 'Other Authorized User', roleCode: 'OTHER_USER',
    scopeLabel: 'Custom: Assets & Files', district: 'Riverdale', department: 'Asset Cell',
    scope: { type: 'CUSTOM', districtIds: ['Riverdale'], department: 'Asset Management Cell', userFullName: 'Vikram Rao (Demo)', loginId: 'asset.clerk' },
    status: 'LOCKED', lastLogin: '2026-12-25 11:20', pendingItems: { complaints: 0, files: 2, assets: 3 },
    accountHistory: [
      { at: '2026-12-26 11:02', actor: 'Arjun Deshmukh (Demo)', action: 'USER_LOCKED', remarks: 'Temporary lock pending asset handover verification.' },
      { at: '2026-12-25 11:20', actor: 'System (Demo)', action: 'LOGIN_SUCCESS', remarks: 'Riverdale Asset Cell login.' },
    ],
  },
];

export const DEMO_DISTRICTS = [
  { id: 'd1', code: 'EASTP', name: 'Eastport (Demo)', stateCode: 'ST-01', societies: 8, pacs: 42, status: 'ACTIVE' },
  { id: 'd2', code: 'WESTR', name: 'Westridge (Demo)', stateCode: 'ST-01', societies: 6, pacs: 31, status: 'ACTIVE' },
  { id: 'd3', code: 'RIVER', name: 'Riverdale (Demo)', stateCode: 'ST-01', societies: 5, pacs: 27, status: 'ACTIVE' },
];

export const DEMO_SOCIETIES = [
  { id: 's1', code: 'SOC-NV', name: 'North Valley Coop (Demo)', district: 'Eastport', pacsCount: 14, status: 'ACTIVE' },
  { id: 's2', code: 'SOC-SH', name: 'Sunhill Farmers Society (Demo)', district: 'Westridge', pacsCount: 11, status: 'ACTIVE' },
  { id: 's3', code: 'SOC-LM', name: 'Lakeview Agro Coop (Demo)', district: 'Riverdale', pacsCount: 9, status: 'INACTIVE' },
];

export const DEMO_PACS: DemoPacsMaster[] = [
  { id: 'pacs1', code: 'PACS-101', name: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop (Demo)', registrationNo: 'REG-EP-101', status: 'ACTIVE', updatedAt: '2026-12-26' },
  { id: 'pacs2', code: 'PACS-105', name: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop (Demo)', registrationNo: 'REG-EP-105', status: 'ACTIVE', updatedAt: '2026-12-24' },
  { id: 'pacs3', code: 'PACS-204', name: 'Hilltop PACS-204', district: 'Westridge', society: 'Sunhill Farmers Society (Demo)', registrationNo: 'REG-WR-204', status: 'INACTIVE', updatedAt: '2026-12-20' },
  { id: 'pacs4', code: 'PACS-302', name: 'Rivermouth PACS-302', district: 'Riverdale', society: 'Lakeview Agro Coop (Demo)', registrationNo: 'REG-RD-302', status: 'ACTIVE', updatedAt: '2026-12-22' },
];

export const DEMO_DEPARTMENTS = [
  { id: 'dep1', code: 'DEPT-MON', name: 'District Monitoring Cell', level: 'DISTRICT', district: 'Eastport', status: 'ACTIVE' },
  { id: 'dep2', code: 'DEPT-AST', name: 'Asset Management Cell', level: 'CENTRAL', district: 'All', status: 'ACTIVE' },
  { id: 'dep3', code: 'DEPT-AUD', name: 'Audit & Verification Wing', level: 'CENTRAL', district: 'All', status: 'ACTIVE' },
  { id: 'dep4', code: 'DEPT-BNK', name: 'Banking Reconciliation Desk', level: 'DISTRICT', district: 'Westridge', status: 'ACTIVE' },
];

export const DEMO_UPLOADS: DemoUpload[] = [
  {
    id: 'up1', ref: 'UPL-2026-0041', fileName: 'eastport_pacs_q4_demo.xlsx', entityType: 'PACS Activity Data [Template UQ-06]',
    uploadedBy: 'Kavita Sharma (Demo)', jurisdiction: 'Eastport', uploadedAt: '2026-12-28 09:20',
    status: 'PARTIAL', totalRows: 120, successRows: 102, rejectedRows: 10, duplicateRows: 6, failedRows: 2,
    attachments: [
      { id: 'att1', fileName: 'eastport_pacs_q4_demo.xlsx', sizeLabel: '428 KB', scanStatus: 'PENDING' },
      { id: 'att2', fileName: 'eastport_signoff_sheet.pdf', sizeLabel: '185 KB', scanStatus: 'CLEAN', scannedAt: '2026-12-28 09:21' },
    ],
  },
  {
    id: 'up2', ref: 'UPL-2026-0040', fileName: 'westridge_bank_refs_demo.csv', entityType: 'Bank Status Import [Fallback UQ-08]',
    uploadedBy: 'Arjun Deshmukh (Demo)', jurisdiction: 'Westridge', uploadedAt: '2026-12-27 16:40',
    status: 'COMPLETED', totalRows: 85, successRows: 85, rejectedRows: 0, duplicateRows: 0, failedRows: 0,
    attachments: [
      { id: 'att3', fileName: 'westridge_bank_refs_demo.csv', sizeLabel: '142 KB', scanStatus: 'CLEAN', scannedAt: '2026-12-27 16:41' },
    ],
  },
  {
    id: 'up3', ref: 'UPL-2026-0039', fileName: 'riverdale_assets_demo.xlsx', entityType: 'Asset Register [Template UQ-06]',
    uploadedBy: 'Vikram Rao (Demo)', jurisdiction: 'Riverdale', uploadedAt: '2026-12-27 11:05',
    status: 'FAILED', totalRows: 40, successRows: 0, rejectedRows: 28, duplicateRows: 8, failedRows: 4,
    attachments: [
      { id: 'att4', fileName: 'riverdale_assets_demo.xlsx', sizeLabel: '310 KB', scanStatus: 'SCANNING' },
    ],
  },
  {
    id: 'up4', ref: 'UPL-2026-0038', fileName: 'greenfield_update_demo.csv', entityType: 'PACS Master Update',
    uploadedBy: 'Suresh Verma (Demo)', jurisdiction: 'Greenfield PACS-101', uploadedAt: '2026-12-26 15:10',
    status: 'COMPLETED', totalRows: 30, successRows: 30, rejectedRows: 0, duplicateRows: 0, failedRows: 0,
    attachments: [
      { id: 'att5', fileName: 'greenfield_update_demo.csv', sizeLabel: '76 KB', scanStatus: 'CLEAN', scannedAt: '2026-12-26 15:11' },
    ],
  },
];

export const DEMO_UPLOAD_ROWS: DemoUploadRow[] = [
  { rowNumber: 12, entityRef: 'PACS-104', district: 'Eastport', status: 'REJECTED', errors: ['Missing mandatory contact email'] },
  { rowNumber: 19, entityRef: 'PACS-101', district: 'Eastport', status: 'DUPLICATE', errors: ['Duplicate PACS code in batch'] },
  { rowNumber: 24, entityRef: 'PACS-112', district: 'Eastport', status: 'FAILED', errors: ['Invalid date format in reportingPeriod'] },
  { rowNumber: 3, entityRef: 'PACS-102', district: 'Eastport', status: 'IMPORTED', errors: [] },
  { rowNumber: 4, entityRef: 'PACS-103', district: 'Eastport', status: 'VALID', errors: [] },
];

export const DEMO_COMPLAINTS: DemoComplaint[] = [
  {
    id: 'c1', ref: 'CMP-2026-000142', title: 'Mismatch in PACS account status reflection', category: 'Bank Monitoring',
    priority: 'HIGH', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101',
    submittedBy: 'Suresh Verma (Demo)', assignedTo: 'Kavita Sharma (Demo)', status: 'UNDER_PROCESS', version: 3,
    overdue: true, dueDate: '2026-12-25', createdAt: '2026-12-18',
    description: 'Demo complaint describing a status discrepancy flagged during reconciliation review.',
    history: [
      { at: '2026-12-18 10:15', actor: 'Suresh Verma (Demo)', action: 'CREATED', remarks: 'Initial complaint registered with demo attachment.' },
      { at: '2026-12-19 11:00', actor: 'Meera Kulkarni (Demo)', action: 'ASSIGNED', remarks: 'Assigned to District Monitoring Cell.' },
      { at: '2026-12-22 14:30', actor: 'Kavita Sharma (Demo)', action: 'STATUS_CHANGED', remarks: 'Under review; awaiting bank confirmation note.' },
    ],
    assignmentHistory: [
      { at: '2026-12-19 11:00', from: 'Unassigned Intake', to: 'Kavita Sharma (Demo)', by: 'Meera Kulkarni (Demo)', remarks: 'Routed to Eastport District Monitoring Cell.' },
    ],
    escalationHistory: [],
  },
  {
    id: 'c2', ref: 'CMP-2026-000141', title: 'Delayed attendance sync for Westridge units', category: 'Attendance API',
    priority: 'CRITICAL', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204',
    submittedBy: 'Ramesh Nair (Demo)', assignedTo: 'Arjun Deshmukh (Demo)', status: 'ESCALATED', version: 4,
    overdue: true, dueDate: '2026-12-24', createdAt: '2026-12-17',
    description: 'External attendance feed returned delayed payload for 48 hours (demo record).',
    history: [
      { at: '2026-12-17 09:00', actor: 'Ramesh Nair (Demo)', action: 'CREATED', remarks: 'Flagged missing attendance window.' },
      { at: '2026-12-25 09:05', actor: 'System (Demo SLA)', action: 'ESCALATED', remarks: 'Escalated — threshold rule [PENDING UQ-04/UQ-05].' },
    ],
    assignmentHistory: [
      { at: '2026-12-17 09:30', from: 'Unassigned Intake', to: 'Westridge Desk', by: 'Ramesh Nair (Demo)', remarks: 'Initial triage.' },
      { at: '2026-12-25 09:05', from: 'Westridge Desk', to: 'Arjun Deshmukh (Demo)', by: 'System (Demo SLA)', remarks: 'Auto-reassigned on SLA breach.' },
    ],
    escalationHistory: [
      { at: '2026-12-25 09:05', level: 'Level 2 — Central Admin', reason: '48h SLA breach [Pending UQ-04/UQ-05]', by: 'System (Demo SLA)' },
    ],
  },
  {
    id: 'c3', ref: 'CMP-2026-000140', title: 'Rejected CSV row clarification request', category: 'Data Upload',
    priority: 'MEDIUM', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105',
    submittedBy: 'Suresh Verma (Demo)', assignedTo: 'Kavita Sharma (Demo)', status: 'SOLUTION_SUBMITTED', version: 2,
    overdue: false, dueDate: '2026-12-30', createdAt: '2026-12-21',
    description: 'Clarification on mandatory column mapping in quarterly upload file (demo).',
    history: [
      { at: '2026-12-21 15:20', actor: 'Suresh Verma (Demo)', action: 'CREATED', remarks: 'Submitted with error screenshot.' },
      { at: '2026-12-26 12:10', actor: 'Kavita Sharma (Demo)', action: 'SOLUTION_SUBMITTED', remarks: 'Provided corrected column guidance.' },
    ],
    assignmentHistory: [
      { at: '2026-12-21 15:45', from: 'Unassigned Intake', to: 'Kavita Sharma (Demo)', by: 'Meera Kulkarni (Demo)', remarks: 'Assigned for upload template guidance.' },
    ],
    escalationHistory: [],
  },
  {
    id: 'c4', ref: 'CMP-2026-000139', title: 'Asset scanner replacement needed', category: 'Assets',
    priority: 'LOW', district: 'Riverdale', society: 'Lakeview Agro Coop', pacs: 'Rivermouth PACS-302',
    submittedBy: 'Vikram Rao (Demo)', assignedTo: 'Meera Kulkarni (Demo)', status: 'CLOSED', version: 3,
    overdue: false, dueDate: '2026-12-20', createdAt: '2026-12-10',
    description: 'Damaged barcode scanner reported and replaced (demo).',
    history: [
      { at: '2026-12-10 10:00', actor: 'Vikram Rao (Demo)', action: 'CREATED', remarks: 'Device damaged during inspection.' },
      { at: '2026-12-19 16:00', actor: 'Arjun Deshmukh (Demo)', action: 'CLOSED', remarks: 'Verified replacement and closed.' },
    ],
    assignmentHistory: [
      { at: '2026-12-10 11:00', from: 'Unassigned Intake', to: 'Meera Kulkarni (Demo)', by: 'Arjun Deshmukh (Demo)', remarks: 'Assigned to Society Admin for replacement check.' },
    ],
    escalationHistory: [],
  },
];

export const DEMO_SOLUTIONS: DemoSolution[] = [
  {
    id: 'sol1', complaintRef: 'CMP-2026-000140', complaintTitle: 'Rejected CSV row clarification request',
    version: 1, officer: 'Kavita Sharma (Demo)', date: '2026-12-26',
    description: 'Shared updated validation checklist explaining mandatory field rules and duplicate detection key.',
    verificationStatus: 'PENDING',
  },
  {
    id: 'sol2', complaintRef: 'CMP-2026-000139', complaintTitle: 'Asset scanner replacement needed',
    version: 1, officer: 'Meera Kulkarni (Demo)', date: '2026-12-18',
    description: 'Issued replacement unit AST-2026-000315 and logged damaged unit separately.',
    verificationStatus: 'VERIFIED', verifiedBy: 'Arjun Deshmukh (Demo)', remarks: 'Verified with receipt attachment.',
  },
  {
    id: 'sol3', complaintRef: 'CMP-2026-000142', complaintTitle: 'Mismatch in PACS account status reflection',
    version: 1, officer: 'Kavita Sharma (Demo)', date: '2026-12-23',
    description: 'Initial status check submitted without bank reference letter.',
    verificationStatus: 'REJECTED', verifiedBy: 'Ramesh Nair (Demo)', remarks: 'Supporting verification remark required before closure.',
  },
];

export const DEMO_NOTIFICATIONS: DemoNotification[] = [
  { id: 'n1', title: 'Overdue Complaint Escalated', message: 'CMP-2026-000141 crossed demo SLA threshold.', module: 'Complaints', ref: 'CMP-2026-000141', channel: 'IN_APP', createdAt: '2026-12-28 09:05', read: false, severity: 'danger' },
  { id: 'n2', title: 'Upload Requires Correction', message: 'UPL-2026-0041 has 10 rejected and 6 duplicate rows.', module: 'Data Upload', ref: 'UPL-2026-0041', channel: 'IN_APP', createdAt: '2026-12-28 09:22', read: false, severity: 'warning' },
  { id: 'n3', title: 'Solution Pending Verification', message: 'Solution v1 for CMP-2026-000140 awaits authorized review.', module: 'Solutions', ref: 'CMP-2026-000140', channel: 'IN_APP', createdAt: '2026-12-27 17:10', read: false, severity: 'info' },
  { id: 'n4', title: 'File Forwarded to Your Desk', message: 'FIL-2026-000089 awaits receipt acknowledgment.', module: 'File Movement', ref: 'FIL-2026-000089', channel: 'IN_APP', createdAt: '2026-12-27 14:40', read: true, severity: 'info' },
  { id: 'n5', title: 'Attendance API Not Configured', message: 'Live attendance sync paused pending UQ-07 API documentation.', module: 'Attendance', ref: 'SYNC-CONFIG', channel: 'IN_APP', createdAt: '2026-12-26 08:00', read: true, severity: 'warning' },
];

export const DEMO_ATTENDANCE: DemoAttendance[] = [
  { id: 'at1', date: '2026-12-28', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101', present: 12, absent: 1, status: 'PRESENT', syncedAt: 'Demo Snapshot' },
  { id: 'at2', date: '2026-12-28', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105', present: null, absent: null, status: 'MISSING', syncedAt: 'Not received' },
  { id: 'at3', date: '2026-12-28', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204', present: null, absent: null, status: 'API_UNAVAILABLE', syncedAt: 'API Pending UQ-07' },
  { id: 'at4', date: '2026-12-28', district: 'Riverdale', society: 'Lakeview Agro Coop', pacs: 'Rivermouth PACS-302', present: 8, absent: 2, status: 'DELAYED', syncedAt: 'Delayed 4h' },
];

export const DEMO_PACS_BANK: DemoPacsBankStatus[] = [
  {
    id: 'pb1', pacsCode: 'PACS-101', pacsName: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Demo Coop Bank', accountMasked: 'XXXX-XXXX-4821', pacsStatus: 'ACTIVE', bankStatus: 'ACTIVE',
    result: 'MATCHED', verificationStatus: 'VERIFIED', remarks: 'Confirmed active.', verifiedAt: '2026-12-26',
    verificationHistory: [
      { at: '2026-12-26 11:30', actor: 'Arjun Deshmukh (Demo)', status: 'VERIFIED', remarks: 'Bank confirmation slip verified; no status mutation needed.' },
    ],
  },
  {
    id: 'pb2', pacsCode: 'PACS-105', pacsName: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Demo Coop Bank', accountMasked: 'XXXX-XXXX-7104', pacsStatus: 'ACTIVE', bankStatus: 'INACTIVE',
    result: 'MISMATCH', verificationStatus: 'PENDING', remarks: 'Flagged for manual verification — status NOT auto-changed.',
    verificationHistory: [
      { at: '2026-12-27 15:10', actor: 'System Comparison', status: 'PENDING', remarks: 'Detected PACS ACTIVE vs Bank INACTIVE mismatch; queued for officer review.' },
    ],
  },
  {
    id: 'pb3', pacsCode: 'PACS-204', pacsName: 'Hilltop PACS-204', district: 'Westridge', society: 'Sunhill Farmers Society',
    bankName: 'Demo State Bank', accountMasked: 'XXXX-XXXX-1938', pacsStatus: 'INACTIVE', bankStatus: 'ACTIVE',
    result: 'MISMATCH', verificationStatus: 'NEEDS_ACTION', remarks: 'Awaiting district clarification.',
    verificationHistory: [
      { at: '2026-12-25 10:20', actor: 'Ramesh Nair (Demo)', status: 'NEEDS_ACTION', remarks: 'Requested district branch memo before any manual PACS status review.' },
    ],
  },
  {
    id: 'pb4', pacsCode: 'PACS-302', pacsName: 'Rivermouth PACS-302', district: 'Riverdale', society: 'Lakeview Agro Coop',
    bankName: '—', accountMasked: 'Not linked', pacsStatus: 'ACTIVE', bankStatus: 'NOT_FOUND',
    result: 'MISSING_BANK_RECORD', verificationStatus: 'PENDING', remarks: 'Bank record missing.',
    verificationHistory: [
      { at: '2026-12-24 09:00', actor: 'System Comparison', status: 'PENDING', remarks: 'No linked bank record found in uploaded snapshot.' },
    ],
  },
];

export const DEMO_LOAN_TYPES: DemoLoanType[] = [
  { id: 'lt1', code: 'LT-CROP', name: 'Short-Term Crop Loan (Demo)', category: 'Agricultural', description: 'Configurable seasonal crop loan category.', status: 'ACTIVE', accountCount: 48 },
  { id: 'lt2', code: 'LT-EQUIP', name: 'Farm Equipment Loan (Demo)', category: 'Medium-Term', description: 'Configurable equipment financing category.', status: 'ACTIVE', accountCount: 22 },
  { id: 'lt3', code: 'LT-STOR', name: 'Storage Facility Loan (Demo)', category: 'Infrastructure', description: 'Warehouse and cold-storage category.', status: 'ACTIVE', accountCount: 11 },
];

export const DEMO_BANK_ACCOUNTS: DemoBankAccount[] = [
  {
    id: 'ba1', ownerType: 'PACS', ownerName: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Demo Coop Bank', branchName: 'Eastport Main', ifsc: 'DEMO0001001', accountMasked: 'XXXX-XXXX-4821',
    loanType: 'Short-Term Crop Loan (Demo)', status: 'ACTIVE', source: 'MANUAL',
    verificationStatus: 'VERIFIED', verifiedAt: '2026-12-26',
    history: [
      { at: '2026-12-26 11:30', actor: 'Arjun Deshmukh (Demo)', action: 'ACCOUNT_VERIFIED', remarks: 'Masked bank details matched quarterly statement.' },
    ],
  },
  {
    id: 'ba2', ownerType: 'PACS', ownerName: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Demo Coop Bank', branchName: 'Oakwood Branch', ifsc: 'DEMO0001005', accountMasked: 'XXXX-XXXX-7104',
    loanType: 'Farm Equipment Loan (Demo)', status: 'INACTIVE', source: 'UPLOAD',
    verificationStatus: 'NEEDS_ACTION',
    history: [
      { at: '2026-12-27 16:40', actor: 'Upload UPL-2026-0040', action: 'IMPORTED_MASKED', remarks: 'Imported with masked account identifier; pending branch status check.' },
    ],
  },
  {
    id: 'ba3', ownerType: 'SOCIETY', ownerName: 'North Valley Coop', district: 'Eastport', society: 'North Valley Coop',
    bankName: 'Demo State Bank', branchName: 'Central Plaza', ifsc: 'DEMO0002010', accountMasked: 'XXXX-XXXX-9012',
    loanType: 'Storage Facility Loan (Demo)', status: 'ACTIVE', source: 'MANUAL',
    verificationStatus: 'PENDING',
    history: [
      { at: '2026-12-20 10:00', actor: 'Meera Kulkarni (Demo)', action: 'REGISTERED', remarks: 'Registered storage facility disbursement account.' },
    ],
  },
];

export const DEMO_ASSETS: DemoAsset[] = [
  {
    id: 'a1', assetId: 'AST-2026-000311', name: 'Desktop Workstation (Demo)', category: 'IT Equipment',
    quantity: 4, location: 'Eastport Monitoring Office', district: 'Eastport', society: 'North Valley Coop',
    pacs: 'Greenfield PACS-101', assignedTo: 'Kavita Sharma (Demo)', purchaseDate: '2025-06-15',
    status: 'ACTIVE', remarks: 'In regular use.',
    movements: [
      { at: '2025-06-15', type: 'ALLOCATION', from: 'Central Store', to: 'Eastport Monitoring Office', by: 'Arjun Deshmukh (Demo)', remarks: 'Initial allocation.' },
    ],
  },
  {
    id: 'a2', assetId: 'AST-2026-000312', name: 'Thermal Receipt Printer (Demo)', category: 'IT Equipment',
    quantity: 2, location: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop',
    pacs: 'Oakwood PACS-105', assignedTo: 'Suresh Verma (Demo)', purchaseDate: '2024-03-10',
    status: 'DAMAGED', remarks: 'Paper feed assembly broken — pending repair.',
    movements: [
      { at: '2024-03-10', type: 'ALLOCATION', from: 'District Store', to: 'Oakwood PACS-105', by: 'Meera Kulkarni (Demo)', remarks: 'Issued.' },
      { at: '2026-12-12', type: 'STATUS_CHANGE', from: 'ACTIVE', to: 'DAMAGED', by: 'Suresh Verma (Demo)', remarks: 'Reported defective.' },
    ],
  },
  {
    id: 'a3', assetId: 'AST-2026-000313', name: 'Steel Storage Cabinet (Demo)', category: 'Furniture',
    quantity: 1, location: 'Westridge District Office', district: 'Westridge', society: 'Sunhill Farmers Society',
    pacs: 'Hilltop PACS-204', assignedTo: 'District Admin (Demo)', purchaseDate: '2022-01-20',
    status: 'TRANSFERRED', remarks: 'Moved to record room.',
    movements: [
      { at: '2026-11-05', type: 'TRANSFER', from: 'Hilltop PACS-204', to: 'Westridge District Office', by: 'Ramesh Nair (Demo)', remarks: 'Space reallocation.' },
    ],
  },
  {
    id: 'a4', assetId: 'AST-2026-000314', name: 'Biometric Attendance Terminal (Demo)', category: 'Hardware',
    quantity: 3, location: 'Rivermouth PACS-302', district: 'Riverdale', society: 'Lakeview Agro Coop',
    pacs: 'Rivermouth PACS-302', assignedTo: 'Vikram Rao (Demo)', purchaseDate: '2026-10-08',
    status: 'ALLOCATED', remarks: 'Allocated to Rivermouth PACS-302 reception desk.',
    movements: [
      { at: '2026-10-08', type: 'ALLOCATION', from: 'Central Store', to: 'Rivermouth PACS-302', by: 'Arjun Deshmukh (Demo)', remarks: 'Allocated for attendance capture.' },
    ],
  },
];

export const DEMO_FILES: DemoFileRecord[] = [
  {
    id: 'f1', fileNumber: 'FIL-2026-000089', subject: 'Q4 Reconciliation Verification Dossier (Demo)', category: 'Banking Review',
    originDistrict: 'Eastport', originPacs: 'Greenfield PACS-101', currentHolder: 'Kavita Sharma (Demo)',
    currentDepartment: 'District Monitoring Cell', currentLocation: 'Eastport District Office',
    status: 'FORWARDED', overdue: true, dueDate: '2026-12-24',
    movements: [
      { at: '2026-12-15 10:00', action: 'REGISTERED', from: 'Greenfield PACS-101', to: 'Greenfield PACS-101', remarks: 'File opened.' },
      { at: '2026-12-18 14:20', action: 'FORWARDED', from: 'Suresh Verma (Demo)', to: 'Kavita Sharma (Demo)', remarks: 'Sent for verification.' },
    ],
  },
  {
    id: 'f2', fileNumber: 'FIL-2026-000090', subject: 'Asset Transfer Approval Note (Demo)', category: 'Assets',
    originDistrict: 'Riverdale', originPacs: 'Rivermouth PACS-302', currentHolder: 'Vikram Rao (Demo)',
    currentDepartment: 'Asset Management Cell', currentLocation: 'Central Asset Desk',
    status: 'IN_PROCESS', overdue: false, dueDate: '2027-01-04',
    movements: [
      { at: '2026-12-22 11:10', action: 'REGISTERED', from: 'Rivermouth PACS-302', to: 'Asset Management Cell', remarks: 'Submitted for transfer review.' },
      { at: '2026-12-23 09:30', action: 'RECEIVED_ACK', from: 'Rivermouth PACS-302', to: 'Vikram Rao (Demo)', remarks: 'Acknowledged receipt.' },
    ],
  },
  {
    id: 'f3', fileNumber: 'FIL-2026-000087', subject: 'Annual Society Compliance File (Demo)', category: 'Compliance',
    originDistrict: 'Westridge', originPacs: 'Hilltop PACS-204', currentHolder: 'Ramesh Nair (Demo)',
    currentDepartment: 'Audit & Verification Wing', currentLocation: 'HQ Office',
    status: 'CLOSED', overdue: false, dueDate: '2026-12-20',
    movements: [
      { at: '2026-12-01 09:00', action: 'REGISTERED', from: 'Hilltop PACS-204', to: 'Sunhill Farmers Society', remarks: 'Annual submission.' },
      { at: '2026-12-19 16:45', action: 'CLOSED', from: 'Audit & Verification Wing', to: 'Archive', remarks: 'Approved and closed.' },
    ],
  },
];

export const DEMO_AUDIT_LOGS: DemoAuditLog[] = [];

export const CHART_DISTRICT_DATA = [
  { district: 'Eastport', resolved: 34, pending: 12, mismatches: 4, attendancePct: 86 },
  { district: 'Westridge', resolved: 25, pending: 9, mismatches: 3, attendancePct: 68 },
  { district: 'Riverdale', resolved: 21, pending: 6, mismatches: 2, attendancePct: 79 },
];

export const CHART_COMPLAINT_TREND = [
  { period: 'Jul', opened: 18, resolved: 14 },
  { period: 'Aug', opened: 22, resolved: 19 },
  { period: 'Sep', opened: 16, resolved: 17 },
  { period: 'Oct', opened: 25, resolved: 20 },
  { period: 'Nov', opened: 21, resolved: 22 },
  { period: 'Dec', opened: 19, resolved: 16 },
];

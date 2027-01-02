import { OFFICIAL_ROLES, SCOPE_TYPES } from '../auth/constants.js';
import type { OfficialRole, ScopeType } from '../../types/auth.js';

export { OFFICIAL_ROLES, SCOPE_TYPES };

export const OBJECT_ID_HEX_REGEX = /^[0-9a-fA-F]{24}$/;

export function isStrictObjectId(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_ID_HEX_REGEX.test(value);
}

export const OFFICIAL_ROLE_NAMES: Readonly<Record<OfficialRole, string>> = {
  CENTRAL_ADMIN: 'Central / System Administrator',
  SOCIETY_ADMIN: 'Society Administrator (SA)',
  CEO_DRC: 'CEO / DRCs',
  DISTRICT_USER: 'District User',
  PACS_USER: 'PACS User',
  ECOURSE_USER: 'e-Course User',
  OTHER_USER: 'Other Authorized Users',
};

export const ROLE_DEFAULT_SCOPE_MAP: Readonly<Record<OfficialRole, ScopeType>> = {
  CENTRAL_ADMIN: 'ALL',
  SOCIETY_ADMIN: 'SOCIETY',
  CEO_DRC: 'DISTRICT',
  DISTRICT_USER: 'DISTRICT',
  PACS_USER: 'PACS',
  ECOURSE_USER: 'COURSE_ONLY',
  OTHER_USER: 'CUSTOM',
};

export const ROLE_ALLOWED_SCOPES_MAP: Readonly<Record<OfficialRole, readonly ScopeType[]>> = {
  CENTRAL_ADMIN: ['ALL'],
  SOCIETY_ADMIN: ['SOCIETY', 'DEPARTMENT', 'CUSTOM'],
  CEO_DRC: ['DISTRICT', 'SOCIETY', 'DEPARTMENT', 'CUSTOM'],
  DISTRICT_USER: ['DISTRICT', 'DEPARTMENT', 'CUSTOM'],
  PACS_USER: ['PACS'],
  ECOURSE_USER: ['COURSE_ONLY'],
  OTHER_USER: ['CUSTOM', 'DEPARTMENT', 'SELF'],
};

export const DEPARTMENT_LEVELS = ['CENTRAL', 'DISTRICT', 'SOCIETY', 'PACS', 'OTHER'] as const;
export const DEPARTMENT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

export const SCOPED_RESOURCE_TYPES = [
  'default',
  'files',
  'bank_accounts',
  'notifications',
  'users',
  'roles',
  'districts',
  'societies',
  'pacs',
  'departments',
  'courses',
  'audit_logs',
] as const;

export const RBAC_POLICY_VERSION_SETTING_KEY = 'rbac.policyVersion';
export const RBAC_SYSTEM_SETTINGS_COLLECTION = 'system_settings';
export const RBAC_CACHE_TTL_SECONDS = 60;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const RBAC_AUDIT_ACTIONS = {
  ACCESS_DENIED: 'ACCESS_DENIED',
  ROLE_CREATED: 'ROLE_CREATED',
  ROLE_PERMISSIONS_UPDATED: 'ROLE_PERMISSIONS_UPDATED',
  USER_CREATED: 'USER_CREATED',
  USER_PROFILE_UPDATED: 'USER_PROFILE_UPDATED',
  USER_ROLE_SCOPE_UPDATED: 'USER_ROLE_SCOPE_UPDATED',
  USER_STATUS_CHANGED: 'USER_STATUS_CHANGED',
  USER_DELETED: 'USER_DELETED',
  BANK_ACCOUNT_REVEALED: 'BANK_ACCOUNT_REVEALED',
} as const;

export const CEO_DRC_USER_EXCLUDED_FIELDS =
  '-passwordHash -passwordHistory -pepperVersion -failedLoginAttempts -lockUntil -allowPermissions -denyPermissions';

export const BANK_ACCOUNT_SAFE_PROJECTION = {
  accountNumberEncrypted: 0,
} as const;

export const SENSITIVE_EXPORT_FORBIDDEN_FIELDS = [
  'passwordHash',
  'passwordHistory',
  'tokenHash',
  'accountNumberEncrypted',
  'pepperVersion',
] as const;

export const SCOPE_IMMUTABLE_MUTATION_FIELDS = [
  '_id',
  'districtId',
  'societyId',
  'pacsId',
  'departmentId',
  'ownerType',
  'recipientUserId',
  'originDistrictId',
  'originSocietyId',
  'originPacsId',
  'createdBy',
] as const;

export const PERMISSION_MODULES = [
  'dashboard',
  'users',
  'roles',
  'masters',
  'pacs',
  'uploads',
  'complaints',
  'solutions',
  'notifications',
  'reports',
  'attendance',
  'pacs_bank_status',
  'loan_types',
  'bank_accounts',
  'assets',
  'files',
  'audit',
  'settings',
] as const;

export const PERMISSION_CODES = [
  // dashboard (2)
  'dashboard:view',
  'dashboard:view_central',
  // users (4)
  'users:view',
  'users:create',
  'users:update',
  'users:change_status',
  // roles (1)
  'roles:configure',
  // masters (5)
  'masters:view',
  'masters:create',
  'masters:update',
  'masters:delete',
  'masters:configure',
  // pacs (2)
  'pacs:update_profile',
  'pacs:change_status',
  // uploads (7)
  'uploads:view',
  'uploads:create',
  'uploads:upload',
  'uploads:reupload',
  'uploads:update',
  'uploads:delete',
  'uploads:export',
  // complaints (9)
  'complaints:view',
  'complaints:create',
  'complaints:update',
  'complaints:delete',
  'complaints:assign',
  'complaints:escalate',
  'complaints:verify',
  'complaints:close',
  'complaints:export',
  // solutions (6)
  'solutions:view',
  'solutions:create',
  'solutions:update',
  'solutions:delete',
  'solutions:verify',
  'solutions:export',
  // notifications (2)
  'notifications:view',
  'notifications:configure',
  // reports (2)
  'reports:view',
  'reports:export',
  // attendance (3)
  'attendance:view',
  'attendance:export',
  'attendance:sync',
  // pacs_bank_status (4)
  'pacs_bank_status:view',
  'pacs_bank_status:compare',
  'pacs_bank_status:verify',
  'pacs_bank_status:export',
  // loan_types (5)
  'loan_types:view',
  'loan_types:create',
  'loan_types:update',
  'loan_types:delete',
  'loan_types:export',
  // bank_accounts (6)
  'bank_accounts:view',
  'bank_accounts:create',
  'bank_accounts:update',
  'bank_accounts:delete',
  'bank_accounts:export',
  'bank_accounts:reveal_sensitive',
  // assets (7)
  'assets:view',
  'assets:create',
  'assets:update',
  'assets:delete',
  'assets:forward',
  'assets:dispose',
  'assets:export',
  // files (10)
  'files:view',
  'files:create',
  'files:update',
  'files:delete',
  'files:forward',
  'files:acknowledge',
  'files:return',
  'files:approve',
  'files:close',
  'files:export',
  // audit (2)
  'audit:view',
  'audit:export',
  // settings (1)
  'settings:configure',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];
export type PermissionModule = (typeof PERMISSION_MODULES)[number];

export interface PermissionCatalogEntry {
  code: PermissionCode;
  module: PermissionModule;
  action: string;
  description: string;
}

const PERMISSION_DESCRIPTIONS: Readonly<Record<PermissionCode, string>> = {
  'dashboard:view': 'View role-scoped dashboard summary and operational widgets',
  'dashboard:view_central': 'View central cross-district executive dashboard',
  'users:view': 'View user accounts and directory within authorized scope',
  'users:create': 'Create new user accounts within authorized scope',
  'users:update': 'Update user role, permissions, and scope within authorized boundaries',
  'users:change_status': 'Activate, lock, or deactivate user accounts',
  'roles:configure': 'View and configure official role permissions',
  'masters:view': 'View organizational master records (districts, societies, PACS, departments)',
  'masters:create': 'Create organizational master records',
  'masters:update': 'Update organizational master records',
  'masters:delete': 'Soft-delete organizational master records without active references',
  'masters:configure': 'Configure master data settings and templates',
  'pacs:update_profile': 'Update PACS profile details (excluding operational status)',
  'pacs:change_status': 'Change PACS operational status',
  'uploads:view': 'View data upload batches and validation rows',
  'uploads:create': 'Create data upload jobs',
  'uploads:upload': 'Upload files to data upload jobs',
  'uploads:reupload': 'Re-upload corrected rows for rejected or partial batches',
  'uploads:update': 'Update editable upload batch metadata or rejected row values',
  'uploads:delete': 'Delete draft or erroneous upload jobs',
  'uploads:export': 'Export upload status and validation summaries',
  'complaints:view': 'View complaints within authorized data scope',
  'complaints:create': 'Register new complaints',
  'complaints:update': 'Update complaint details within authorized state',
  'complaints:delete': 'Soft-delete complaints',
  'complaints:assign': 'Assign complaints to responsible officers or departments',
  'complaints:escalate': 'Escalate overdue or critical complaints',
  'complaints:verify': 'Verify complaint resolution',
  'complaints:close': 'Close verified complaints',
  'complaints:export': 'Export scoped complaints data',
  'solutions:view': 'View complaint solutions within authorized scope',
  'solutions:create': 'Submit solutions for assigned complaints',
  'solutions:update': 'Update unverified solutions',
  'solutions:delete': 'Soft-delete solutions',
  'solutions:verify': 'Verify or reject submitted solutions',
  'solutions:export': 'Export scoped solutions data',
  'notifications:view': 'View personal notifications (strictly SELF-scoped)',
  'notifications:configure': 'Configure system notification rules and templates',
  'reports:view': 'View scoped analytics and operational reports',
  'reports:export': 'Generate and download scoped report exports',
  'attendance:view': 'View attendance records within authorized scope',
  'attendance:export': 'Export scoped attendance records',
  'attendance:sync': 'Trigger manual attendance API synchronization',
  'pacs_bank_status:view': 'View PACS vs Bank status comparison records',
  'pacs_bank_status:compare': 'Execute PACS vs Bank status comparison runs',
  'pacs_bank_status:verify': 'Manually verify or flag PACS vs Bank comparison results',
  'pacs_bank_status:export': 'Export scoped PACS vs Bank status comparison records',
  'loan_types:view': 'View loan type master records',
  'loan_types:create': 'Create loan type master records',
  'loan_types:update': 'Update loan type master records',
  'loan_types:delete': 'Soft-delete loan type master records',
  'loan_types:export': 'Export loan type master records',
  'bank_accounts:view': 'View masked bank account records within authorized scope',
  'bank_accounts:create': 'Create bank account records',
  'bank_accounts:update': 'Update bank account records',
  'bank_accounts:delete': 'Soft-delete bank account records',
  'bank_accounts:export': 'Export masked bank account records',
  'bank_accounts:reveal_sensitive': 'Audited reveal of full decrypted bank account number',
  'assets:view': 'View asset register records within authorized scope',
  'assets:create': 'Create asset register records',
  'assets:update': 'Update asset details (excluding disposal)',
  'assets:delete': 'Soft-delete asset records',
  'assets:forward': 'Transfer or forward assets between holders or locations',
  'assets:dispose': 'Dispose assets via dedicated disposal workflow',
  'assets:export': 'Export scoped asset register records',
  'files:view': 'View official files within dual origin/holder/participant scope',
  'files:create': 'Register new official files',
  'files:update': 'Update official file metadata',
  'files:delete': 'Soft-delete official files',
  'files:forward': 'Forward held official files to next receiver',
  'files:acknowledge': 'Acknowledge receipt of pending official files',
  'files:return': 'Return held official files to sender or origin',
  'files:approve': 'Approve official files',
  'files:close': 'Close official files',
  'files:export': 'Export scoped official files metadata',
  'audit:view': 'View immutable audit logs',
  'audit:export': 'Export immutable audit logs',
  'settings:configure': 'Configure global system settings and timeouts',
};

function buildPermissionRegistry(): Readonly<Record<PermissionCode, PermissionCatalogEntry>> {
  const entries = {} as Record<PermissionCode, PermissionCatalogEntry>;
  for (const code of PERMISSION_CODES) {
    const colonIndex = code.indexOf(':');
    const module = code.slice(0, colonIndex) as PermissionModule;
    const action = code.slice(colonIndex + 1);
    entries[code] = {
      code,
      module,
      action,
      description: PERMISSION_DESCRIPTIONS[code],
    };
  }
  return entries;
}

export const PERMISSION_REGISTRY: Readonly<Record<PermissionCode, PermissionCatalogEntry>> =
  buildPermissionRegistry();

export const PERMISSION_CATALOG: readonly PermissionCatalogEntry[] = PERMISSION_CODES.map(
  (code) => PERMISSION_REGISTRY[code],
);

const PERMISSION_CODE_SET = new Set<string>(PERMISSION_CODES);

export function isKnownPermissionCode(code: string): code is PermissionCode {
  if (code.includes('*')) {
    return false;
  }
  return PERMISSION_CODE_SET.has(code);
}

export function isOfficialRole(role: string): role is OfficialRole {
  return (OFFICIAL_ROLES as readonly string[]).includes(role);
}

export function isValidScopeType(scopeType: string): scopeType is ScopeType {
  return (SCOPE_TYPES as readonly string[]).includes(scopeType);
}

export function isRoleScopeAllowed(roleCode: OfficialRole, scopeType: ScopeType): boolean {
  return ROLE_ALLOWED_SCOPES_MAP[roleCode].includes(scopeType);
}

export const ROLE_PERMISSION_MATRIX: Readonly<Record<OfficialRole, readonly PermissionCode[]>> = {
  CENTRAL_ADMIN: [...PERMISSION_CODES],
  SOCIETY_ADMIN: [
    'dashboard:view',
    'masters:view',
    'uploads:view',
    'uploads:create',
    'uploads:upload',
    'uploads:reupload',
    'uploads:update',
    'uploads:export',
    'complaints:view',
    'complaints:create',
    'complaints:assign',
    'complaints:escalate',
    'complaints:export',
    'solutions:view',
    'solutions:create',
    'solutions:verify',
    'solutions:export',
    'notifications:view',
    'reports:view',
    'reports:export',
    'attendance:view',
    'attendance:export',
    'pacs_bank_status:view',
    'pacs_bank_status:export',
    'loan_types:view',
    'loan_types:export',
    'bank_accounts:view',
    'bank_accounts:export',
    'assets:view',
    'assets:create',
    'assets:update',
    'assets:forward',
    'assets:export',
    'files:view',
    'files:create',
    'files:forward',
    'files:acknowledge',
    'files:return',
    'files:export',
  ],
  CEO_DRC: [
    'dashboard:view',
    'users:view',
    'masters:view',
    'uploads:view',
    'uploads:export',
    'complaints:view',
    'complaints:assign',
    'complaints:escalate',
    'complaints:verify',
    'complaints:export',
    'solutions:view',
    'solutions:verify',
    'solutions:export',
    'notifications:view',
    'reports:view',
    'reports:export',
    'attendance:view',
    'attendance:export',
    'pacs_bank_status:view',
    'pacs_bank_status:verify',
    'pacs_bank_status:export',
    'loan_types:view',
    'loan_types:export',
    'bank_accounts:view',
    'bank_accounts:export',
    'assets:view',
    'assets:export',
    'files:view',
    'files:forward',
    'files:acknowledge',
    'files:return',
    'files:export',
  ],
  DISTRICT_USER: [
    'dashboard:view',
    'masters:view',
    'uploads:view',
    'uploads:create',
    'uploads:upload',
    'uploads:reupload',
    'uploads:update',
    'uploads:export',
    'complaints:view',
    'complaints:create',
    'complaints:assign',
    'complaints:escalate',
    'complaints:export',
    'solutions:view',
    'solutions:create',
    'solutions:verify',
    'solutions:export',
    'notifications:view',
    'reports:view',
    'reports:export',
    'attendance:view',
    'attendance:export',
    'pacs_bank_status:view',
    'pacs_bank_status:export',
    'loan_types:view',
    'loan_types:export',
    'bank_accounts:view',
    'bank_accounts:export',
    'assets:view',
    'assets:create',
    'assets:update',
    'assets:forward',
    'assets:export',
    'files:view',
    'files:create',
    'files:forward',
    'files:acknowledge',
    'files:return',
    'files:export',
  ],
  PACS_USER: [
    'dashboard:view',
    'masters:view',
    'uploads:view',
    'uploads:create',
    'uploads:upload',
    'uploads:reupload',
    'uploads:update',
    'complaints:view',
    'complaints:create',
    'complaints:update',
    'solutions:view',
    'notifications:view',
    'reports:view',
    'reports:export',
    'attendance:view',
    'pacs_bank_status:view',
    'loan_types:view',
    'bank_accounts:view',
    'assets:view',
    'assets:create',
    'assets:update',
    'files:view',
    'files:create',
    'files:forward',
    'files:acknowledge',
  ],
  ECOURSE_USER: ['dashboard:view', 'notifications:view'],
  OTHER_USER: ['dashboard:view', 'notifications:view'],
};

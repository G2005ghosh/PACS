import type { DataScope, NavKey, RoleKey, RoleProfile } from '../types/index.ts';

export const OFFICIAL_ROLES: readonly RoleKey[] = [
  'CENTRAL_ADMIN',
  'SOCIETY_ADMIN',
  'CEO_DRC',
  'DISTRICT_USER',
  'PACS_USER',
  'ECOURSE_USER',
  'OTHER_USER',
] as const;

export const OFFICIAL_ROLE_NAMES: Readonly<Record<RoleKey, string>> = {
  CENTRAL_ADMIN: 'Central / System Administrator',
  SOCIETY_ADMIN: 'Society Administrator (SA)',
  CEO_DRC: 'CEO / DRCs',
  DISTRICT_USER: 'District User',
  PACS_USER: 'PACS User',
  ECOURSE_USER: 'e-Course User',
  OTHER_USER: 'Other Authorized Users',
};

export const ROLE_DASHBOARD_ROUTES: Readonly<Record<RoleKey, string>> = {
  CENTRAL_ADMIN: '/dashboard/central-admin',
  SOCIETY_ADMIN: '/dashboard/society-admin',
  CEO_DRC: '/dashboard/ceo-drc',
  DISTRICT_USER: '/dashboard/district',
  PACS_USER: '/dashboard/pacs',
  ECOURSE_USER: '/dashboard/ecourse',
  OTHER_USER: '/dashboard/authorized',
};

export function getDashboardRouteForRole(roleKey?: RoleKey | null): string {
  if (roleKey && roleKey in ROLE_DASHBOARD_ROUTES) {
    return ROLE_DASHBOARD_ROUTES[roleKey];
  }
  return '/dashboard';
}

export const ROLE_ALLOWED_SCOPES_MAP: Readonly<Record<RoleKey, readonly DataScope['type'][]>> = {
  CENTRAL_ADMIN: ['ALL'],
  SOCIETY_ADMIN: ['SOCIETY', 'DEPARTMENT', 'CUSTOM'],
  CEO_DRC: ['DISTRICT', 'SOCIETY', 'DEPARTMENT', 'CUSTOM'],
  DISTRICT_USER: ['DISTRICT', 'DEPARTMENT', 'CUSTOM'],
  PACS_USER: ['PACS'],
  ECOURSE_USER: ['COURSE_ONLY'],
  OTHER_USER: ['CUSTOM', 'DEPARTMENT', 'SELF'],
};

export const LOGIN_ROLE_OPTIONS: ReadonlyArray<{ value: RoleKey; label: string }> = [
  { value: 'CENTRAL_ADMIN', label: 'CENTRAL_ADMIN — Central / System Administrator' },
  { value: 'SOCIETY_ADMIN', label: 'SOCIETY_ADMIN — Society Administrator' },
  { value: 'CEO_DRC', label: 'CEO_DRC — CEO / DRCs' },
  { value: 'DISTRICT_USER', label: 'DISTRICT_USER — District User' },
  { value: 'PACS_USER', label: 'PACS_USER — PACS User' },
  { value: 'ECOURSE_USER', label: 'ECOURSE_USER — e-Course User' },
  { value: 'OTHER_USER', label: 'OTHER_USER — Other Authorized Users' },
];

export const ALL_PERMISSION_CODES = [
  'dashboard:view',
  'dashboard:view_central',
  'users:view',
  'users:create',
  'users:update',
  'users:change_status',
  'roles:configure',
  'masters:view',
  'masters:create',
  'masters:update',
  'masters:delete',
  'masters:configure',
  'pacs:update_profile',
  'pacs:change_status',
  'uploads:view',
  'uploads:create',
  'uploads:upload',
  'uploads:reupload',
  'uploads:update',
  'uploads:delete',
  'uploads:export',
  'complaints:view',
  'complaints:create',
  'complaints:update',
  'complaints:delete',
  'complaints:assign',
  'complaints:escalate',
  'complaints:verify',
  'complaints:close',
  'complaints:export',
  'solutions:view',
  'solutions:create',
  'solutions:update',
  'solutions:delete',
  'solutions:verify',
  'solutions:export',
  'notifications:view',
  'notifications:configure',
  'reports:view',
  'reports:export',
  'attendance:view',
  'attendance:export',
  'attendance:sync',
  'pacs_bank_status:view',
  'pacs_bank_status:compare',
  'pacs_bank_status:verify',
  'pacs_bank_status:export',
  'loan_types:view',
  'loan_types:create',
  'loan_types:update',
  'loan_types:delete',
  'loan_types:export',
  'bank_accounts:view',
  'bank_accounts:create',
  'bank_accounts:update',
  'bank_accounts:delete',
  'bank_accounts:export',
  'bank_accounts:reveal_sensitive',
  'assets:view',
  'assets:create',
  'assets:update',
  'assets:delete',
  'assets:forward',
  'assets:dispose',
  'assets:export',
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
  'audit:view',
  'audit:export',
  'settings:configure',
] as const;

export const ROLE_PERMISSION_MATRIX: Readonly<Record<RoleKey, readonly string[]>> = {
  CENTRAL_ADMIN: [...ALL_PERMISSION_CODES],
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

export function deriveAllowedNavFromPermissions(
  roleCode: RoleKey,
  permissions: readonly string[],
): NavKey[] {
  const permSet = new Set(permissions);
  const nav: NavKey[] = [];

  if (permSet.has('dashboard:view') || permSet.has('dashboard:view_central')) {
    nav.push('dashboard');
  }

  if (roleCode === 'ECOURSE_USER') {
    if (permSet.has('notifications:view')) nav.push('notifications');
    return nav;
  }

  if (permSet.has('users:view')) nav.push('users');
  if (permSet.has('uploads:view')) nav.push('uploads');
  if (permSet.has('complaints:view')) nav.push('complaints');
  if (permSet.has('solutions:view')) nav.push('solutions');
  if (permSet.has('notifications:view')) nav.push('notifications');
  if (permSet.has('reports:view')) nav.push('reports');
  if (permSet.has('attendance:view')) nav.push('attendance');
  if (permSet.has('pacs_bank_status:view')) nav.push('pacs-bank-status');
  if (permSet.has('loan_types:view') || permSet.has('bank_accounts:view')) nav.push('loans-banks');
  if (permSet.has('assets:view')) nav.push('assets');
  if (permSet.has('files:view')) nav.push('files');
  if (permSet.has('settings:configure') || permSet.has('roles:configure')) nav.push('settings');
  if (permSet.has('audit:view')) nav.push('audit-logs');

  return nav;
}

export function formatScopeBadge(scope?: DataScope | null): string {
  if (!scope || !scope.type) return 'Scope Unassigned';
  switch (scope.type) {
    case 'ALL':
      return 'Global Scope · All Jurisdictions';
    case 'SOCIETY':
      return scope.society ? `Society · ${scope.society}` : 'Society Scope';
    case 'DISTRICT':
      return scope.district ? `District · ${scope.district}` : 'District Scope';
    case 'PACS':
      return scope.pacs ? `PACS · ${scope.pacs}` : 'PACS Scope';
    case 'DEPARTMENT':
      return scope.department ? `Department · ${scope.department}` : 'Department Scope';
    case 'COURSE_ONLY':
      return scope.assignedCourseIds?.length
        ? `Courses Only (${scope.assignedCourseIds.length})`
        : 'Courses Only';
    case 'SELF':
      return scope.loginId ? `Self · ${scope.loginId}` : 'Self Scope';
    case 'CUSTOM': {
      const count =
        (scope.districtIds?.length ?? 0) +
        (scope.societyIds?.length ?? 0) +
        (scope.pacsIds?.length ?? 0);
      return count > 0 ? `Custom Scope (${count} entities)` : 'Custom Scope (Unassigned)';
    }
    default:
      return 'Scope Unassigned';
  }
}

export const ROLE_PROFILES: Record<RoleKey, RoleProfile> = {
  CENTRAL_ADMIN: {
    key: 'CENTRAL_ADMIN',
    label: 'Central / System Administrator',
    shortLabel: 'Central Admin',
    scopeBadge: 'Global Scope · All Jurisdictions',
    description: 'System-wide monitoring, RBAC administration, user directory, and security governance.',
    scope: { type: 'ALL' },
    allowedNav: deriveAllowedNavFromPermissions('CENTRAL_ADMIN', ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN),
    permissions: [...ROLE_PERMISSION_MATRIX.CENTRAL_ADMIN],
  },
  SOCIETY_ADMIN: {
    key: 'SOCIETY_ADMIN',
    label: 'Society Administrator (SA)',
    shortLabel: 'Society Admin',
    scopeBadge: 'Society Scope',
    description: 'Manages assigned society and linked PACS operations within society jurisdiction.',
    scope: { type: 'SOCIETY' },
    allowedNav: deriveAllowedNavFromPermissions('SOCIETY_ADMIN', ROLE_PERMISSION_MATRIX.SOCIETY_ADMIN),
    permissions: [...ROLE_PERMISSION_MATRIX.SOCIETY_ADMIN],
  },
  CEO_DRC: {
    key: 'CEO_DRC',
    label: 'CEO / DRCs',
    shortLabel: 'CEO / DRC',
    scopeBadge: 'Jurisdiction Oversight',
    description: 'Jurisdiction oversight of escalated complaints, verifications, files, reports, and directory.',
    scope: { type: 'DISTRICT' },
    allowedNav: deriveAllowedNavFromPermissions('CEO_DRC', ROLE_PERMISSION_MATRIX.CEO_DRC),
    permissions: [...ROLE_PERMISSION_MATRIX.CEO_DRC],
  },
  DISTRICT_USER: {
    key: 'DISTRICT_USER',
    label: 'District User',
    shortLabel: 'District User',
    scopeBadge: 'District Scope',
    description: 'District-wise monitoring, uploads, complaint assignment, attendance, assets, and files.',
    scope: { type: 'DISTRICT' },
    allowedNav: deriveAllowedNavFromPermissions('DISTRICT_USER', ROLE_PERMISSION_MATRIX.DISTRICT_USER),
    permissions: [...ROLE_PERMISSION_MATRIX.DISTRICT_USER],
  },
  PACS_USER: {
    key: 'PACS_USER',
    label: 'PACS User',
    shortLabel: 'PACS User',
    scopeBadge: 'PACS Scope',
    description: 'Single-PACS operational workspace strictly isolated to the assigned PACS.',
    scope: { type: 'PACS' },
    allowedNav: deriveAllowedNavFromPermissions('PACS_USER', ROLE_PERMISSION_MATRIX.PACS_USER),
    permissions: [...ROLE_PERMISSION_MATRIX.PACS_USER],
  },
  ECOURSE_USER: {
    key: 'ECOURSE_USER',
    label: 'e-Course User',
    shortLabel: 'e-Course User',
    scopeBadge: 'Courses Only · Isolated',
    description: 'Restricted strictly to assigned courses and self notifications.',
    scope: { type: 'COURSE_ONLY', assignedCourseIds: [] },
    allowedNav: deriveAllowedNavFromPermissions('ECOURSE_USER', ROLE_PERMISSION_MATRIX.ECOURSE_USER),
    permissions: [...ROLE_PERMISSION_MATRIX.ECOURSE_USER],
  },
  OTHER_USER: {
    key: 'OTHER_USER',
    label: 'Other Authorized Users',
    shortLabel: 'Other User',
    scopeBadge: 'Custom / Assigned Scope',
    description: 'Dynamic module workspace driven strictly by backend-assigned permissions and scope.',
    scope: { type: 'CUSTOM', districtIds: [], societyIds: [], pacsIds: [] },
    allowedNav: deriveAllowedNavFromPermissions('OTHER_USER', ROLE_PERMISSION_MATRIX.OTHER_USER),
    permissions: [...ROLE_PERMISSION_MATRIX.OTHER_USER],
  },
};

export function buildEffectiveRoleProfile(
  roleCode: RoleKey,
  scope: DataScope,
  allowPermissions: readonly string[] = [],
  denyPermissions: readonly string[] = [],
): RoleProfile {
  const base = ROLE_PROFILES[roleCode];
  const denySet = new Set(denyPermissions);
  const combined = new Set<string>();

  for (const perm of base.permissions) {
    if (!denySet.has(perm)) combined.add(perm);
  }
  for (const perm of allowPermissions) {
    if (!denySet.has(perm)) combined.add(perm);
  }

  const effectivePermissions = Array.from(combined);
  return {
    ...base,
    scope,
    scopeBadge: formatScopeBadge(scope),
    permissions: effectivePermissions,
    allowedNav: deriveAllowedNavFromPermissions(roleCode, effectivePermissions),
  };
}

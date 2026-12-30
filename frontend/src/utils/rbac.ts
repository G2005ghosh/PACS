import type {
  DataScope,
  NavKey,
  RoleKey,
  RoleProfile,
  ScopeEvaluationResult,
  ScopedResource,
} from '../types/index.ts';

const OPERATIONAL_PACS_NAVS: ReadonlySet<NavKey> = new Set([
  'users',
  'uploads',
  'complaints',
  'solutions',
  'reports',
  'attendance',
  'pacs-bank-status',
  'loans-banks',
  'assets',
  'files',
  'settings',
  'audit-logs',
]);

const OPERATOR_FORBIDDEN_NAVS: ReadonlySet<NavKey> = new Set([
  'users',
  'settings',
  'audit-logs',
]);

export function normalizeOrgName(value?: string | null): string {
  if (!value || typeof value !== 'string') return '';
  return value
    .replace(/\s*\(demo\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function matchesOrgValue(a?: string | null, b?: string | null): boolean {
  const na = normalizeOrgName(a);
  const nb = normalizeOrgName(b);
  return Boolean(na && nb && na === nb);
}

function matchesPacsValue(scopePacs?: string | null, resource?: ScopedResource): boolean {
  if (!scopePacs || !resource) return false;
  const candidates = [
    resource.pacs,
    resource.pacsCode,
    resource.originPacs,
    resource.jurisdiction,
    resource.ownerName,
  ];
  const normScope = normalizeOrgName(scopePacs);
  if (!normScope) return false;
  for (const candidate of candidates) {
    const normCand = normalizeOrgName(candidate);
    if (!normCand) continue;
    if (normScope === normCand) return true;
    // Allow matching PACS code (e.g. "PACS-101") against full name ("Greenfield PACS-101") on word/space boundary
    if (normScope.endsWith(` ${normCand}`) || normCand.endsWith(` ${normScope}`)) {
      return true;
    }
  }
  return false;
}

function matchesList(list: string[] | undefined, value?: string | null): boolean {
  if (!Array.isArray(list) || list.length === 0 || !value) return false;
  return list.some((item) => matchesOrgValue(item, value));
}

function matchesPacsList(list: string[] | undefined, resource: ScopedResource): boolean {
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.some((item) => matchesPacsValue(item, resource));
}

/**
 * Fail-closed check ensuring organizational scopes are never silently treated as unrestricted.
 */
export function isScopeEmpty(scope?: DataScope | null): boolean {
  if (!scope || !scope.type) return true;

  switch (scope.type) {
    case 'ALL':
      return false;
    case 'DISTRICT':
      return !normalizeOrgName(scope.district);
    case 'SOCIETY':
      return !normalizeOrgName(scope.society);
    case 'PACS':
      return !normalizeOrgName(scope.pacs);
    case 'DEPARTMENT':
      if (!normalizeOrgName(scope.department)) return true;
      if (scope.departmentLevel !== 'CENTRAL' && !normalizeOrgName(scope.district)) return true;
      return false;
    case 'COURSE_ONLY':
      return (
        !Array.isArray(scope.assignedCourseIds) ||
        scope.assignedCourseIds.every((id) => !normalizeOrgName(id))
      );
    case 'SELF':
      return !normalizeOrgName(scope.loginId) && !normalizeOrgName(scope.userFullName);
    case 'CUSTOM': {
      const hasDistricts =
        Array.isArray(scope.districtIds) && scope.districtIds.some((id) => Boolean(normalizeOrgName(id)));
      const hasSocieties =
        Array.isArray(scope.societyIds) && scope.societyIds.some((id) => Boolean(normalizeOrgName(id)));
      const hasPacs =
        Array.isArray(scope.pacsIds) && scope.pacsIds.some((id) => Boolean(normalizeOrgName(id)));
      return !(hasDistricts || hasSocieties || hasPacs);
    }
    default:
      return true;
  }
}

/**
 * Default-deny permission evaluator. Empty permission allow-lists or empty scopes always fail closed.
 */
export function hasPermission(
  role: RoleProfile | null | undefined,
  perm: string,
  scope?: DataScope | null,
): boolean {
  if (!role || !perm || typeof perm !== 'string' || !perm.trim()) return false;
  if (!Array.isArray(role.permissions) || role.permissions.length === 0) return false;

  const effectiveScope = scope === undefined ? role.scope : scope;
  if (effectiveScope !== undefined && isScopeEmpty(effectiveScope)) {
    return false;
  }

  return role.permissions.includes(perm);
}

/**
 * Default-deny navigation evaluator enforcing role nav allow-list, e-Course isolation,
 * operator preview restrictions, and fail-closed empty scope guards.
 */
export function canAccessNav(
  role: RoleProfile | null | undefined,
  navKey: NavKey,
  scope?: DataScope | null,
): boolean {
  if (!role || !navKey) return false;
  if (!Array.isArray(role.allowedNav) || !role.allowedNav.includes(navKey)) return false;

  const effectiveScope = scope === undefined ? role.scope : scope;
  if (effectiveScope !== undefined && isScopeEmpty(effectiveScope)) {
    return false;
  }

  if (role.key === 'OPERATOR_PREVIEW' && OPERATOR_FORBIDDEN_NAVS.has(navKey)) {
    return false;
  }

  if (role.key === 'ECOURSE_USER' || effectiveScope?.type === 'COURSE_ONLY') {
    if (OPERATIONAL_PACS_NAVS.has(navKey)) return false;
    return navKey === 'dashboard' || navKey === 'notifications';
  }

  return true;
}

function evaluateStandardScope(scope: DataScope, resource: ScopedResource): ScopeEvaluationResult {
  switch (scope.type) {
    case 'ALL':
      return { allowed: true, reason: 'ALLOWED_ALL_SCOPE' };

    case 'DISTRICT': {
      const targetDistrict = resource.district || resource.originDistrict || resource.jurisdiction;
      return matchesOrgValue(scope.district, targetDistrict)
        ? { allowed: true, reason: 'ALLOWED_DISTRICT_SCOPE' }
        : { allowed: false, reason: 'DENIED_DISTRICT_MISMATCH' };
    }

    case 'SOCIETY': {
      const targetSociety =
        resource.society || (resource.ownerType === 'SOCIETY' ? resource.ownerName : undefined);
      return matchesOrgValue(scope.society, targetSociety)
        ? { allowed: true, reason: 'ALLOWED_SOCIETY_SCOPE' }
        : { allowed: false, reason: 'DENIED_SOCIETY_MISMATCH' };
    }

    case 'PACS':
      return matchesPacsValue(scope.pacs, resource)
        ? { allowed: true, reason: 'ALLOWED_PACS_SCOPE' }
        : { allowed: false, reason: 'DENIED_PACS_MISMATCH' };

    case 'DEPARTMENT': {
      const targetDept = resource.department || resource.currentDepartment;
      if (!matchesOrgValue(scope.department, targetDept)) {
        return { allowed: false, reason: 'DENIED_DEPARTMENT_MISMATCH' };
      }
      if (scope.departmentLevel !== 'CENTRAL') {
        const targetDistrict = resource.district || resource.originDistrict || resource.jurisdiction;
        if (!matchesOrgValue(scope.district, targetDistrict)) {
          return { allowed: false, reason: 'DENIED_DEPARTMENT_DISTRICT_MISMATCH' };
        }
      }
      return { allowed: true, reason: 'ALLOWED_DEPARTMENT_SCOPE' };
    }

    case 'CUSTOM': {
      const districtMatch = matchesList(
        scope.districtIds,
        resource.district || resource.originDistrict || resource.jurisdiction,
      );
      const societyMatch = matchesList(scope.societyIds, resource.society);
      const pacsMatch = matchesPacsList(scope.pacsIds, resource);
      if (districtMatch || societyMatch || pacsMatch) {
        return { allowed: true, reason: 'ALLOWED_CUSTOM_SCOPE' };
      }
      return { allowed: false, reason: 'DENIED_CUSTOM_SCOPE_MISMATCH' };
    }

    case 'SELF': {
      const loginMatch = Boolean(scope.loginId && matchesOrgValue(scope.loginId, resource.loginId));
      const nameMatch = Boolean(
        scope.userFullName &&
          (matchesOrgValue(scope.userFullName, resource.currentHolder) ||
            matchesOrgValue(scope.userFullName, resource.ownerName)),
      );
      return loginMatch || nameMatch
        ? { allowed: true, reason: 'ALLOWED_SELF_SCOPE' }
        : { allowed: false, reason: 'DENIED_SELF_MISMATCH' };
    }

    default:
      return { allowed: false, reason: 'SCOPE_EMPTY_DENIED' };
  }
}

/**
 * Evaluates organizational data scope isolation including:
 * - Fail-closed empty CUSTOM / COURSE_ONLY allow-lists
 * - Strict ECOURSE_USER isolation from operational PACS modules
 * - PRM-01 dual-scope for File Movement (origin OR currentHolder / currentDepartment / participant)
 * - PRM-04 non-null ownerType scoping for Bank Accounts
 * - PRM-06 SELF scoping for Notifications
 */
export function evaluateDataScope(
  subject: { roleKey: RoleKey; scope?: DataScope | null; permissions?: string[] },
  resource: ScopedResource,
): ScopeEvaluationResult {
  if (!subject || !resource) {
    return { allowed: false, reason: 'INVALID_SUBJECT_OR_RESOURCE' };
  }

  const scope = subject.scope;
  const isCourseOnly = subject.roleKey === 'ECOURSE_USER' || scope?.type === 'COURSE_ONLY';

  if (isCourseOnly) {
    if (isScopeEmpty(scope)) {
      return { allowed: false, reason: 'SCOPE_EMPTY_DENIED' };
    }
    if (resource.module === 'ecourse') {
      if (resource.courseId && matchesList(scope?.assignedCourseIds, resource.courseId)) {
        return { allowed: true, reason: 'ALLOWED_COURSE_SCOPE' };
      }
      return { allowed: false, reason: 'DENIED_UNASSIGNED_COURSE' };
    }
    if (resource.module === 'notifications') {
      if (!resource.loginId && !resource.userId) {
        return { allowed: true, reason: 'ALLOWED_SELF_NOTIFICATION' };
      }
      const selfMatches = Boolean(
        (scope?.loginId && matchesOrgValue(scope.loginId, resource.loginId)) ||
          (scope?.userFullName && matchesOrgValue(scope.userFullName, resource.userId)),
      );
      return selfMatches
        ? { allowed: true, reason: 'ALLOWED_SELF_NOTIFICATION' }
        : { allowed: false, reason: 'DENIED_NOTIFICATION_MISMATCH' };
    }
    return { allowed: false, reason: 'DENIED_COURSE_ONLY_ISOLATION' };
  }

  if (isScopeEmpty(scope)) {
    return { allowed: false, reason: 'SCOPE_EMPTY_DENIED' };
  }

  const activeScope = scope!;

  // PRM-06: Notifications are SELF-scoped
  if (resource.module === 'notifications') {
    if (activeScope.type === 'ALL') {
      return { allowed: true, reason: 'ALLOWED_ALL_SCOPE' };
    }
    if (!resource.loginId && !resource.userId) {
      return { allowed: true, reason: 'ALLOWED_SELF_NOTIFICATION' };
    }
    const selfMatches = Boolean(
      (activeScope.loginId && matchesOrgValue(activeScope.loginId, resource.loginId)) ||
        (activeScope.userFullName && matchesOrgValue(activeScope.userFullName, resource.userId)),
    );
    return selfMatches
      ? { allowed: true, reason: 'ALLOWED_SELF_NOTIFICATION' }
      : { allowed: false, reason: 'DENIED_NOTIFICATION_MISMATCH' };
  }

  // PRM-04: bank_accounts require non-null ownerType matching subject jurisdiction
  if (resource.module === 'bank_accounts') {
    if (activeScope.type === 'ALL') {
      return { allowed: true, reason: 'ALLOWED_ALL_SCOPE' };
    }
    if (!resource.ownerType) {
      return { allowed: false, reason: 'DENIED_MISSING_OWNER_TYPE' };
    }
    if (activeScope.type === 'PACS') {
      if (resource.ownerType !== 'PACS') {
        return { allowed: false, reason: 'DENIED_BANK_OWNER_TYPE_MISMATCH' };
      }
      return matchesPacsValue(activeScope.pacs, resource)
        ? { allowed: true, reason: 'ALLOWED_BANK_PACS_OWNER' }
        : { allowed: false, reason: 'DENIED_BANK_PACS_MISMATCH' };
    }
    if (activeScope.type === 'SOCIETY') {
      if (resource.ownerType !== 'PACS' && resource.ownerType !== 'SOCIETY') {
        return { allowed: false, reason: 'DENIED_BANK_OWNER_TYPE_MISMATCH' };
      }
      const targetSociety =
        resource.society || (resource.ownerType === 'SOCIETY' ? resource.ownerName : undefined);
      return matchesOrgValue(activeScope.society, targetSociety)
        ? { allowed: true, reason: 'ALLOWED_BANK_SOCIETY_OWNER' }
        : { allowed: false, reason: 'DENIED_BANK_SOCIETY_MISMATCH' };
    }
    if (activeScope.type === 'DISTRICT') {
      return matchesOrgValue(activeScope.district, resource.district)
        ? { allowed: true, reason: 'ALLOWED_BANK_DISTRICT_OWNER' }
        : { allowed: false, reason: 'DENIED_BANK_DISTRICT_MISMATCH' };
    }
    if (activeScope.type === 'CUSTOM') {
      return evaluateStandardScope(activeScope, resource);
    }
    return { allowed: false, reason: 'DENIED_BANK_SCOPE_UNSUPPORTED' };
  }

  // PRM-01: File Movement Dual-Scope (origin OR currentHolder / currentDepartment / participant)
  if (resource.module === 'files') {
    if (activeScope.type === 'ALL') {
      return { allowed: true, reason: 'ALLOWED_ALL_SCOPE' };
    }
    const originCheck = evaluateStandardScope(activeScope, resource);
    if (originCheck.allowed) {
      return { allowed: true, reason: 'ALLOWED_FILE_DUAL_SCOPE_ORIGIN' };
    }
    const holderMatch = Boolean(
      activeScope.userFullName && matchesOrgValue(activeScope.userFullName, resource.currentHolder),
    );
    const deptMatch = Boolean(
      activeScope.department && matchesOrgValue(activeScope.department, resource.currentDepartment),
    );
    const participantMatch = Boolean(
      activeScope.userFullName &&
        Array.isArray(resource.movements) &&
        resource.movements.some(
          (m) =>
            matchesOrgValue(activeScope.userFullName, m.from) ||
            matchesOrgValue(activeScope.userFullName, m.to),
        ),
    );
    if (holderMatch || deptMatch || participantMatch) {
      return { allowed: true, reason: 'ALLOWED_FILE_DUAL_SCOPE_HOLDER' };
    }
    return { allowed: false, reason: 'DENIED_FILE_OUT_OF_SCOPE' };
  }

  return evaluateStandardScope(activeScope, resource);
}

export function filterRecordsByScope<T>(
  subject: { roleKey: RoleKey; scope?: DataScope | null; permissions?: string[] },
  records: T[],
  extractor: (record: T) => ScopedResource,
): T[] {
  if (!subject || !Array.isArray(records) || isScopeEmpty(subject.scope)) {
    return [];
  }
  return records.filter((rec) => evaluateDataScope(subject, extractor(rec)).allowed);
}

/**
 * Separation of Duties: Verifier != Submitter on complaint solutions.
 */
export function canVerifySolution(
  verifierFullName: string | undefined,
  submitterName: string,
): boolean {
  const v = normalizeOrgName(verifierFullName);
  const s = normalizeOrgName(submitterName);
  if (!v || !s) return false;
  return v !== s;
}

/**
 * Only CENTRAL_ADMIN accounts may enter read-only role dashboard preview mode.
 */
export function canPreviewRole(sessionRoleKey: RoleKey | undefined): boolean {
  return sessionRoleKey === 'CENTRAL_ADMIN';
}

/**
 * Client state must never allow self-role escalation.
 */
export function canEscalateOwnRole(): false {
  return false;
}

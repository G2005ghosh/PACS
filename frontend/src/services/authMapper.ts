import type { AuthSession, DataScope } from '../types/index.ts';
import type { BackendSafeUser, BackendUserScope } from './authApi.ts';

/**
 * Pure mapper converting backend SafeUserDto + UserScope into the frontend
 * session and DataScope types without granting any client-side authority.
 */
export function mapBackendScopeToDataScope(
  scope: BackendUserScope,
  user: Pick<BackendSafeUser, 'loginId' | 'fullName'>,
): DataScope {
  const base: DataScope = {
    type: scope.type,
    loginId: user.loginId,
    userFullName: user.fullName,
  };

  if (scope.districtId) base.district = scope.districtId;
  if (scope.societyId) base.society = scope.societyId;
  if (scope.pacsId) base.pacs = scope.pacsId;
  if (scope.departmentId) base.department = scope.departmentId;
  if (scope.districtIds.length > 0) base.districtIds = [...scope.districtIds];
  if (scope.societyIds.length > 0) base.societyIds = [...scope.societyIds];
  if (scope.pacsIds.length > 0) base.pacsIds = [...scope.pacsIds];
  if (scope.assignedCourseIds.length > 0) base.assignedCourseIds = [...scope.assignedCourseIds];

  return base;
}

export function mapBackendUserToSession(
  user: BackendSafeUser,
  sessionId: string,
  authenticatedAtIso?: string,
): AuthSession {
  const iso = authenticatedAtIso ?? user.lastLoginAt ?? new Date().toISOString();
  const parsedMs = Date.parse(iso);
  return {
    userId: user.id,
    loginId: user.loginId,
    fullName: user.fullName,
    roleKey: user.roleCode,
    scope: mapBackendScopeToDataScope(user.scope, user),
    authenticatedAt: iso,
    authenticatedAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
    sessionRef: sessionId,
  };
}

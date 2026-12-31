import type { OfficialRole, ScopeType, UserScope, UserStatus } from './auth.js';
import type {
  DEPARTMENT_LEVELS,
  DEPARTMENT_STATUSES,
  PermissionCode,
  PermissionModule,
  RBAC_AUDIT_ACTIONS,
  SCOPED_RESOURCE_TYPES,
} from '../modules/rbac/constants.js';

export type { PermissionCode, PermissionModule };

export type DepartmentLevel = (typeof DEPARTMENT_LEVELS)[number];
export type DepartmentStatus = (typeof DEPARTMENT_STATUSES)[number];
export type ScopedResourceType = (typeof SCOPED_RESOURCE_TYPES)[number];
export type RbacAuditAction = (typeof RBAC_AUDIT_ACTIONS)[keyof typeof RBAC_AUDIT_ACTIONS];

export interface RbacContext {
  roleCode: OfficialRole;
  roleId: string;
  effectivePermissions: readonly PermissionCode[];
  policyVersion: number;
  source: 'cache' | 'db';
}

export interface ResolvedUserScope {
  type: ScopeType;
  userId: string;
  roleCode: OfficialRole;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  departmentId: string | null;
  departmentLevel: DepartmentLevel | null;
  districtIds: readonly string[];
  societyIds: readonly string[];
  pacsIds: readonly string[];
  assignedCourseIds: readonly string[];
}

export interface ApplyDataScopeOptions {
  resource?: ScopedResourceType;
}

export interface CachedUserAuthz {
  roleCode: OfficialRole;
  roleActive: boolean;
  effectivePermissions: readonly PermissionCode[];
  scope: UserScope;
  cachedAt: string;
}

export interface CachedDepartmentMeta {
  id: string;
  level: DepartmentLevel;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  status: DepartmentStatus;
}

export interface PermissionDto {
  id?: string;
  code: PermissionCode;
  module: PermissionModule;
  action: string;
  description: string;
  isActive: boolean;
}

export interface RoleDto {
  id: string;
  code: OfficialRole;
  name: string;
  description: string;
  permissionCodes: readonly PermissionCode[];
  defaultScopeType: ScopeType;
  isSystemRole: boolean;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentDto {
  id: string;
  code: string;
  name: string;
  description: string;
  level: DepartmentLevel;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  parentDepartmentId: string | null;
  status: DepartmentStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserDirectoryDto {
  id: string;
  loginId: string;
  fullName: string;
  email?: string;
  mobile?: string;
  roleId: string;
  roleCode: OfficialRole;
  allowPermissions?: readonly string[];
  denyPermissions?: readonly string[];
  scope: UserScope;
  status: UserStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type BankAccountOwnerType = 'PACS' | 'SOCIETY' | 'OTHER';

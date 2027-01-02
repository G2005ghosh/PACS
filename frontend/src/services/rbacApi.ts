import { apiRequest, type ApiPaginationMeta } from './apiClient.ts';
import type { BackendUserScope } from './authApi.ts';
import type { RoleKey } from '../types/index.ts';

export interface BackendPermissionDto {
  id?: string;
  code: string;
  module: string;
  action: string;
  description: string;
  isActive: boolean;
}

export interface BackendRoleDto {
  id: string;
  code: RoleKey;
  name: string;
  description: string;
  permissionCodes: string[];
  defaultScopeType: BackendUserScope['type'];
  isSystemRole: boolean;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BackendUserDirectoryDto {
  id: string;
  loginId: string;
  fullName: string;
  email?: string;
  mobile?: string;
  roleId: string;
  roleCode: RoleKey;
  allowPermissions?: string[];
  denyPermissions?: string[];
  scope: BackendUserScope;
  status: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ListUsersParams {
  page?: number;
  limit?: number;
  roleCode?: RoleKey;
  status?: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  search?: string;
}

export interface CreateUserPayload {
  loginId: string;
  fullName: string;
  email?: string;
  mobile?: string;
  roleCode: RoleKey;
  scope: {
    type: BackendUserScope['type'];
    districtId?: string | null;
    societyId?: string | null;
    pacsId?: string | null;
    departmentId?: string | null;
    districtIds?: string[];
    societyIds?: string[];
    pacsIds?: string[];
    assignedCourseIds?: string[];
  };
  password: string;
  confirmPassword: string;
  mustChangePassword?: boolean;
}

export interface UpdateUserStatusPayload {
  status: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  reason?: string;
  expectedVersion: number;
}

export interface UpdateUserRbacPayload {
  fullName?: string;
  email?: string | null;
  mobile?: string | null;
  roleCode?: RoleKey;
  allowPermissions?: string[];
  denyPermissions?: string[];
  scope?: {
    type: BackendUserScope['type'];
    districtId?: string | null;
    societyId?: string | null;
    pacsId?: string | null;
    departmentId?: string | null;
    districtIds?: string[];
    societyIds?: string[];
    pacsIds?: string[];
    assignedCourseIds?: string[];
  };
  expectedVersion: number;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const rbacApi = {
  async listUsers(params: ListUsersParams = {}): Promise<{
    users: BackendUserDirectoryDto[];
    meta: ApiPaginationMeta;
  }> {
    const query = buildQuery({
      page: params.page,
      limit: params.limit,
      roleCode: params.roleCode,
      status: params.status,
      search: params.search?.trim() || undefined,
    });
    const res = await apiRequest<{ users: BackendUserDirectoryDto[] }>(`/users${query}`, {
      method: 'GET',
      requiresAuth: true,
    });
    return {
      users: res.data?.users ?? [],
      meta: res.meta ?? {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        total: res.data?.users?.length ?? 0,
        totalPages: 1,
      },
    };
  },

  async getUserById(userId: string): Promise<BackendUserDirectoryDto> {
    const res = await apiRequest<{ user: BackendUserDirectoryDto }>(
      `/users/${encodeURIComponent(userId)}`,
      {
        method: 'GET',
        requiresAuth: true,
      },
    );
    if (!res.data?.user) {
      throw new Error('Malformed user detail response from server.');
    }
    return res.data.user;
  },

  async createUser(payload: CreateUserPayload): Promise<BackendUserDirectoryDto> {
    const res = await apiRequest<{ user: BackendUserDirectoryDto }>('/users', {
      method: 'POST',
      body: payload,
      requiresAuth: true,
    });
    if (!res.data?.user) {
      throw new Error('Malformed user creation response from server.');
    }
    return res.data.user;
  },

  async updateUserRbac(
    userId: string,
    payload: UpdateUserRbacPayload,
  ): Promise<BackendUserDirectoryDto> {
    const { expectedVersion, ...rest } = payload;
    const body: Record<string, unknown> = { expectedVersion };
    if (rest.fullName !== undefined) body.fullName = rest.fullName;
    if (rest.email !== undefined) body.email = rest.email;
    if (rest.mobile !== undefined) body.mobile = rest.mobile;
    if (rest.roleCode !== undefined) body.roleCode = rest.roleCode;
    if (rest.allowPermissions !== undefined) body.allowPermissions = rest.allowPermissions;
    if (rest.denyPermissions !== undefined) body.denyPermissions = rest.denyPermissions;
    if (rest.scope !== undefined) body.scope = rest.scope;

    const res = await apiRequest<{ user: BackendUserDirectoryDto }>(
      `/users/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body,
        headers: {
          'If-Match': `"v${expectedVersion}"`,
        },
        requiresAuth: true,
      },
    );
    if (!res.data?.user) {
      throw new Error('Malformed user update response from server.');
    }
    return res.data.user;
  },

  async updateUserStatus(
    userId: string,
    payload: UpdateUserStatusPayload,
  ): Promise<BackendUserDirectoryDto> {
    const { expectedVersion, status, reason } = payload;
    const body: Record<string, unknown> = { status, expectedVersion };
    if (reason !== undefined && reason.trim() !== '') {
      body.reason = reason.trim();
    }
    const res = await apiRequest<{ user: BackendUserDirectoryDto }>(
      `/users/${encodeURIComponent(userId)}/status`,
      {
        method: 'PATCH',
        body,
        headers: {
          'If-Match': `"v${expectedVersion}"`,
        },
        requiresAuth: true,
      },
    );
    if (!res.data?.user) {
      throw new Error('Malformed user status update response from server.');
    }
    return res.data.user;
  },

  async deleteUser(
    userId: string,
    expectedVersion?: number,
  ): Promise<{ deleted: true; id: string; loginId: string; deletedAt: string }> {
    const res = await apiRequest<{
      deleted: true;
      id: string;
      loginId: string;
      deletedAt: string;
    }>(`/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers:
        expectedVersion !== undefined ? { 'If-Match': `"v${expectedVersion}"` } : undefined,
      requiresAuth: true,
    });
    if (!res.data?.deleted) {
      throw new Error('Malformed user deletion response from server.');
    }
    return res.data;
  },

  async listRoles(params: { page?: number; limit?: number; isActive?: boolean } = {}): Promise<{
    roles: BackendRoleDto[];
    meta: ApiPaginationMeta;
  }> {
    const query = buildQuery({
      page: params.page,
      limit: params.limit,
      isActive: params.isActive,
    });
    const res = await apiRequest<{ roles: BackendRoleDto[] }>(`/roles${query}`, {
      method: 'GET',
      requiresAuth: true,
    });
    return {
      roles: res.data?.roles ?? [],
      meta: res.meta ?? {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        total: res.data?.roles?.length ?? 0,
        totalPages: 1,
      },
    };
  },

  async listPermissions(params: { module?: string; isActive?: boolean } = {}): Promise<BackendPermissionDto[]> {
    const query = buildQuery({
      module: params.module,
      isActive: params.isActive,
    });
    const res = await apiRequest<{ permissions: BackendPermissionDto[] }>(`/permissions${query}`, {
      method: 'GET',
      requiresAuth: true,
    });
    return res.data?.permissions ?? [];
  },
};

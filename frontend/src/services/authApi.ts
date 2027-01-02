import {
  apiRequest,
  clearAuthTokens,
  ensureCsrfToken,
  refreshAccessTokenSingleFlight,
  setAccessToken,
} from './apiClient.ts';
import type { RoleKey } from '../types/index.ts';

export type OfficialRoleCode = RoleKey;

export interface BackendUserScope {
  type:
    | 'ALL'
    | 'SOCIETY'
    | 'DISTRICT'
    | 'PACS'
    | 'DEPARTMENT'
    | 'COURSE_ONLY'
    | 'SELF'
    | 'CUSTOM';
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  departmentId: string | null;
  districtIds: string[];
  societyIds: string[];
  pacsIds: string[];
  assignedCourseIds: string[];
}

export interface BackendSafeUser {
  id: string;
  loginId: string;
  fullName: string;
  email?: string;
  roleCode: OfficialRoleCode;
  scope: BackendUserScope;
  status: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

export interface BackendLoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionId: string;
  user: BackendSafeUser;
}

export interface BackendMeResponse {
  user: BackendSafeUser;
  sessionId: string;
}

export interface BackendVerifyPrincipal {
  userId: string;
  loginId: string;
  fullName: string;
  roleId: string;
  roleCode: OfficialRoleCode;
  allowPermissions: string[];
  denyPermissions: string[];
  scope: BackendUserScope;
  status: 'ACTIVE' | 'LOCKED' | 'DEACTIVATED';
  tokenVersion: number;
  sessionId: string;
  jti: string;
  mustChangePassword: boolean;
}

export interface BackendVerifyResponse {
  valid: boolean;
  principal: BackendVerifyPrincipal;
}

export interface BackendSessionDto {
  id: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export const authApi = {
  async fetchCsrf(forceRefresh = false): Promise<string> {
    return ensureCsrfToken(forceRefresh);
  },

  async login(input: {
    loginId: string;
    password: string;
    roleCode: OfficialRoleCode;
  }): Promise<BackendLoginResponse> {
    const body: Record<string, string> = {
      loginId: input.loginId.trim(),
      password: input.password,
      roleCode: input.roleCode,
    };

    const res = await apiRequest<BackendLoginResponse>('/auth/login', {
      method: 'POST',
      body,
      requiresCsrf: true,
      skipRefreshOn401: true,
    });

    if (!res.data?.accessToken || !res.data?.user) {
      throw new Error('Malformed login response from server.');
    }
    setAccessToken(res.data.accessToken);
    return res.data;
  },

  async refresh(): Promise<boolean> {
    return refreshAccessTokenSingleFlight();
  },

  async logout(allSessions = false): Promise<void> {
    try {
      await apiRequest<{ loggedOut: boolean }>('/auth/logout', {
        method: 'POST',
        body: allSessions ? { allSessions: true } : {},
        requiresAuth: true,
        requiresCsrf: true,
        skipRefreshOn401: true,
      });
    } finally {
      clearAuthTokens();
    }
  },

  async getMe(): Promise<BackendMeResponse> {
    const res = await apiRequest<BackendMeResponse>('/auth/me', {
      method: 'GET',
      requiresAuth: true,
    });
    if (!res.data?.user) {
      throw new Error('Malformed /auth/me response from server.');
    }
    return res.data;
  },

  async verify(): Promise<BackendVerifyResponse> {
    const res = await apiRequest<BackendVerifyResponse>('/auth/verify', {
      method: 'GET',
      requiresAuth: true,
    });
    if (!res.data?.principal) {
      throw new Error('Malformed /auth/verify response from server.');
    }
    return res.data;
  },

  async listSessions(): Promise<BackendSessionDto[]> {
    const res = await apiRequest<{ sessions: BackendSessionDto[] }>('/auth/sessions', {
      method: 'GET',
      requiresAuth: true,
    });
    return res.data?.sessions ?? [];
  },

  async revokeSession(sessionId: string): Promise<void> {
    await apiRequest<{ revoked: boolean; sessionId: string }>(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      requiresAuth: true,
    });
  },

  async changePassword(input: { currentPassword: string; newPassword: string }): Promise<void> {
    await apiRequest<{ passwordChanged: boolean }>('/auth/password/change', {
      method: 'POST',
      body: input,
      requiresAuth: true,
      skipRefreshOn401: true,
    });
    clearAuthTokens();
  },

  async forgotPassword(loginId: string): Promise<{ message?: string }> {
    const res = await apiRequest<{ message?: string }>('/auth/forgot-password', {
      method: 'POST',
      body: { loginId: loginId.trim() },
      skipRefreshOn401: true,
    });
    return res.data ?? {};
  },

  async resetPassword(input: { token: string; newPassword: string }): Promise<void> {
    await apiRequest<{ passwordReset: boolean }>('/auth/password/reset', {
      method: 'POST',
      body: input,
      requiresCsrf: true,
      skipRefreshOn401: true,
    });
    clearAuthTokens();
  },
};

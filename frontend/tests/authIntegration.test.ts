/**
 * MOCKED Frontend Authentication & API Client Integration Tests
 * -------------------------------------------------------------
 * All HTTP calls in this file use an injected mock fetch() adapter.
 * For real HTTP/MongoDB/Redis verification, see the live E2E test report.
 */
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  ApiClientError,
  apiRequest,
  configureApiClient,
  ensureCsrfToken,
  getAccessToken,
  getCsrfToken,
  resetApiClientStateForTest,
  setAccessToken,
} from '../src/services/apiClient.ts';
import { authApi, type BackendSafeUser } from '../src/services/authApi.ts';
import { mapBackendScopeToDataScope, mapBackendUserToSession } from '../src/services/authMapper.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const SAMPLE_USER: BackendSafeUser = {
  id: '507f1f77bcf86cd799439011',
  loginId: 'admin.test',
  fullName: 'Central Admin Tester',
  roleCode: 'CENTRAL_ADMIN',
  scope: {
    type: 'ALL',
    districtId: null,
    societyId: null,
    pacsId: null,
    departmentId: null,
    districtIds: [],
    societyIds: [],
    pacsIds: [],
    assignedCourseIds: [],
  },
  status: 'ACTIVE',
  mustChangePassword: false,
  lastLoginAt: '2026-12-31T10:00:00.000Z',
};

describe('Frontend API Client & Auth Integration (MOCKED fetch)', () => {
  beforeEach(() => {
    resetApiClientStateForTest();
  });

  it('fetches CSRF token with credentials: include and attaches X-CSRF-Token on login', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    configureApiClient({
      baseUrl: '/api/v1',
      fetchFn: async (input, init) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.endsWith('/auth/csrf')) {
          return jsonResponse({ success: true, data: { csrfToken: 'csrf-abc-123' } });
        }
        if (url.endsWith('/auth/login')) {
          return jsonResponse({
            success: true,
            data: {
              accessToken: 'jwt-access-1',
              tokenType: 'Bearer',
              expiresIn: 900,
              sessionId: 'sess-1',
              user: SAMPLE_USER,
            },
          });
        }
        return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      },
    });

    const csrf = await ensureCsrfToken();
    assert.equal(csrf, 'csrf-abc-123');
    assert.equal(getCsrfToken(), 'csrf-abc-123');

    const loginRes = await authApi.login({
      loginId: ' admin.test ',
      password: 'Str0ng!Pass#2026',
      roleCode: 'CENTRAL_ADMIN',
    });

    assert.equal(loginRes.user.roleCode, 'CENTRAL_ADMIN');
    assert.equal(getAccessToken(), 'jwt-access-1');
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.init?.credentials, 'include');
    assert.equal(calls[1]!.init?.credentials, 'include');
    const loginHeaders = calls[1]!.init?.headers as Record<string, string>;
    assert.equal(loginHeaders['X-CSRF-Token'], 'csrf-abc-123');
    assert.equal(JSON.parse(String(calls[1]!.init?.body)).loginId, 'admin.test');
  });

  it('deduplicates concurrent 401 responses via single-flight refresh and retries once', async () => {
    let refreshCount = 0;
    let meCalls = 0;

    setAccessToken('expired-token');
    configureApiClient({
      baseUrl: '/api/v1',
      fetchFn: async (input, init) => {
        const url = String(input);
        const headers = (init?.headers ?? {}) as Record<string, string>;

        if (url.endsWith('/auth/csrf')) {
          return jsonResponse({ success: true, data: { csrfToken: 'csrf-xyz' } });
        }

        if (url.endsWith('/auth/refresh')) {
          refreshCount += 1;
          await new Promise((r) => setTimeout(r, 25));
          return jsonResponse({
            success: true,
            data: {
              accessToken: 'fresh-token-2',
              tokenType: 'Bearer',
              expiresIn: 900,
              sessionId: 'sess-2',
            },
          });
        }

        if (url.endsWith('/auth/me')) {
          meCalls += 1;
          if (headers['Authorization'] !== 'Bearer fresh-token-2') {
            return jsonResponse({ success: false, error: { code: 'AUTH_SESSION_EXPIRED', message: 'Expired' } }, 401);
          }
          return jsonResponse({ success: true, data: { user: SAMPLE_USER, sessionId: 'sess-2' } });
        }

        return jsonResponse({ success: false }, 404);
      },
    });

    const results = await Promise.all([authApi.getMe(), authApi.getMe(), authApi.getMe()]);
    assert.equal(results.length, 3);
    assert.equal(refreshCount, 1);
    assert.equal(meCalls, 6);
    assert.equal(getAccessToken(), 'fresh-token-2');
  });

  it('prevents infinite refresh loops and notifies session-expired on refresh 401', async () => {
    let refreshCount = 0;
    let expiredCalled = 0;

    setAccessToken('stale-token');
    configureApiClient({
      baseUrl: '/api/v1',
      onSessionExpired: () => {
        expiredCalled += 1;
      },
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/csrf')) {
          return jsonResponse({ success: true, data: { csrfToken: 'csrf-1' } });
        }
        if (url.endsWith('/auth/refresh')) {
          refreshCount += 1;
          return jsonResponse({ success: false, error: { code: 'AUTH_SESSION_EXPIRED', message: 'Revoked' } }, 401);
        }
        return jsonResponse({ success: false, error: { code: 'AUTH_SESSION_EXPIRED', message: 'Expired' } }, 401);
      },
    });

    await assert.rejects(
      () => apiRequest('/auth/me', { method: 'GET', requiresAuth: true }),
      (err: unknown) => err instanceof ApiClientError && err.status === 401,
    );
    assert.equal(refreshCount, 1);
    assert.equal(expiredCalled, 1);
    assert.equal(getAccessToken(), null);
  });

  it('maps 423 account lockout and 503 backend outage accurately', async () => {
    configureApiClient({
      baseUrl: '/api/v1',
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/csrf')) {
          return jsonResponse({ success: true, data: { csrfToken: 'csrf-1' } });
        }
        if (url.endsWith('/auth/login')) {
          return jsonResponse({ success: false, error: { code: 'ACCOUNT_LOCKED', message: 'Locked' } }, 423);
        }
        return jsonResponse({ success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Down' } }, 503);
      },
    });

    await assert.rejects(
      () => authApi.login({ loginId: 'u', password: 'p', roleCode: 'DISTRICT_USER' }),
      (err: unknown) => err instanceof ApiClientError && err.status === 423 && err.code === 'ACCOUNT_LOCKED',
    );
    await assert.rejects(
      () => apiRequest('/auth/verify', { method: 'GET', requiresAuth: true, skipRefreshOn401: true }),
      (err: unknown) => err instanceof ApiClientError && err.status === 503 && err.code === 'SERVICE_UNAVAILABLE',
    );
  });

  it('clears access token on logout even if backend returns 401', async () => {
    setAccessToken('live-token');
    configureApiClient({
      baseUrl: '/api/v1',
      fetchFn: async (input) => {
        if (String(input).endsWith('/auth/csrf')) {
          return jsonResponse({ success: true, data: { csrfToken: 'csrf-1' } });
        }
        return jsonResponse({ success: false, error: { code: 'AUTH_SESSION_EXPIRED', message: 'Gone' } }, 401);
      },
    });

    await assert.rejects(() => authApi.logout(false));
    assert.equal(getAccessToken(), null);
  });

  it('maps all 7 official backend roles and scopes cleanly without inventing roles', () => {
    const roles: BackendSafeUser['roleCode'][] = [
      'CENTRAL_ADMIN',
      'SOCIETY_ADMIN',
      'CEO_DRC',
      'DISTRICT_USER',
      'PACS_USER',
      'ECOURSE_USER',
      'OTHER_USER',
    ];

    for (const roleCode of roles) {
      const user: BackendSafeUser = {
        ...SAMPLE_USER,
        roleCode,
        scope: {
          ...SAMPLE_USER.scope,
          type: roleCode === 'CENTRAL_ADMIN' ? 'ALL' : roleCode === 'ECOURSE_USER' ? 'COURSE_ONLY' : 'DISTRICT',
          districtId: 'dist-101',
          assignedCourseIds: roleCode === 'ECOURSE_USER' ? ['course-1'] : [],
        },
      };
      const session = mapBackendUserToSession(user, 'sid-123');
      assert.equal(session.roleKey, roleCode);
      assert.equal(session.sessionRef, 'sid-123');
      const mappedScope = mapBackendScopeToDataScope(user.scope, user);
      assert.equal(mappedScope.type, user.scope.type);
    }
  });

  it('deduplicates concurrent ensureCsrfToken() calls via single-flight mutex (prevents reload CSRF race)', async () => {
    let csrfCalls = 0;
    configureApiClient({
      baseUrl: '/api/v1',
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/csrf')) {
          csrfCalls += 1;
          await new Promise((r) => setTimeout(r, 25));
          return jsonResponse({ success: true, data: { csrfToken: 'csrf-shared-1' } });
        }
        return jsonResponse({ success: false }, 404);
      },
    });

    const [t1, t2, t3] = await Promise.all([
      ensureCsrfToken(),
      ensureCsrfToken(),
      ensureCsrfToken(),
    ]);
    assert.equal(csrfCalls, 1);
    assert.equal(t1, 'csrf-shared-1');
    assert.equal(t2, 'csrf-shared-1');
    assert.equal(t3, 'csrf-shared-1');
  });

  it('never triggers refresh or session expiry on HTTP 403 responses', async () => {
    let refreshCalls = 0;
    let expiredCalled = false;
    setAccessToken('valid-access-token');

    configureApiClient({
      baseUrl: '/api/v1',
      onSessionExpired: () => {
        expiredCalled = true;
      },
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          return jsonResponse({ success: false }, 401);
        }
        return jsonResponse(
          { success: false, error: { code: 'FORBIDDEN', message: 'Out of jurisdiction' } },
          403,
        );
      },
    });

    await assert.rejects(
      () => apiRequest('/audit-logs', { method: 'GET', requiresAuth: true }),
      (err: unknown) => err instanceof ApiClientError && err.status === 403,
    );
    assert.equal(refreshCalls, 0);
    assert.equal(expiredCalled, false);
    assert.equal(getAccessToken(), 'valid-access-token');
  });
});

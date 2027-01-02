/**
 * Centralized HTTP API client with in-memory-only access & CSRF token storage,
 * credentialed cookie support, and single-flight refresh-token rotation mutex.
 *
 * SECURITY INVARIANTS:
 * - JWT access tokens and CSRF tokens are NEVER stored in localStorage or sessionStorage.
 * - Refresh tokens are HttpOnly cookies managed exclusively by the backend.
 * - Tokens, passwords, and CSRF values are NEVER logged.
 */

export interface ApiErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

export interface ApiPaginationMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  meta?: ApiPaginationMeta;
  error?: ApiErrorPayload;
  requestId?: string;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  requiresAuth?: boolean;
  requiresCsrf?: boolean;
  skipRefreshOn401?: boolean;
  signal?: AbortSignal;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const NO_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/csrf',
  '/auth/forgot-password',
  '/auth/password/forgot',
  '/auth/password/reset',
]);

// Strictly in-memory token storage (cleared on tab reload or logout)
let accessToken: string | null = null;
let csrfToken: string | null = null;
let inFlightCsrf: Promise<string> | null = null;
let inFlightRefresh: Promise<boolean> | null = null;
let fetchImpl: FetchLike | null = null;
let configuredBaseUrl: string | null = null;
let onSessionExpiredHandler: (() => void) | null = null;

function resolveDefaultBaseUrl(): string {
  try {
    const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
    const raw = meta.env?.VITE_API_BASE_URL?.trim();
    if (raw && raw.length > 0) {
      return raw.replace(/\/+$/, '');
    }
  } catch {
    // Non-Vite Node test runtime fallback
  }
  return '/api/v1';
}

export function getApiBaseUrl(): string {
  return configuredBaseUrl ?? resolveDefaultBaseUrl();
}

export function configureApiClient(options: {
  baseUrl?: string | null;
  fetchFn?: FetchLike | null;
  onSessionExpired?: (() => void) | null;
}): void {
  if (options.baseUrl !== undefined) {
    configuredBaseUrl = options.baseUrl ? options.baseUrl.replace(/\/+$/, '') : null;
  }
  if (options.fetchFn !== undefined) {
    fetchImpl = options.fetchFn;
  }
  if (options.onSessionExpired !== undefined) {
    onSessionExpiredHandler = options.onSessionExpired;
  }
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token && token.trim().length > 0 ? token : null;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

export function setCsrfToken(token: string | null): void {
  csrfToken = token && token.trim().length > 0 ? token : null;
}

export function clearAuthTokens(): void {
  accessToken = null;
}

export function resetApiClientStateForTest(): void {
  accessToken = null;
  csrfToken = null;
  inFlightCsrf = null;
  inFlightRefresh = null;
  fetchImpl = null;
  configuredBaseUrl = null;
  onSessionExpiredHandler = null;
}

function getFetch(): FetchLike {
  if (fetchImpl) {
    return fetchImpl;
  }
  return globalThis.fetch.bind(globalThis);
}

function buildUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalizedPath}`;
}

async function parseEnvelope<T>(res: Response): Promise<ApiEnvelope<T> | null> {
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  try {
    return (await res.json()) as ApiEnvelope<T>;
  } catch {
    return null;
  }
}

export async function ensureCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && csrfToken) {
    return csrfToken;
  }
  if (!forceRefresh && inFlightCsrf) {
    return inFlightCsrf;
  }

  inFlightCsrf = (async () => {
    try {
      const res = await getFetch()(buildUrl('/auth/csrf'), {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const envelope = await parseEnvelope<{ csrfToken: string }>(res);
      if (!res.ok || !envelope?.success || !envelope.data?.csrfToken) {
        throw new ApiClientError(
          res.status || 503,
          envelope?.error?.code ?? 'CSRF_FETCH_FAILED',
          envelope?.error?.message ?? 'Unable to initialize security token. Please try again.',
          envelope?.requestId,
        );
      }
      csrfToken = envelope.data.csrfToken;
      return csrfToken;
    } finally {
      inFlightCsrf = null;
    }
  })();

  return inFlightCsrf;
}

/**
 * Single-flight refresh mutex: prevents concurrent 401 responses from triggering
 * multiple simultaneous refresh-token rotations (which would trigger reuse detection).
 */
export async function refreshAccessTokenSingleFlight(): Promise<boolean> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const token = await ensureCsrfToken();
      const res = await getFetch()(buildUrl('/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': token,
        },
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          clearAuthTokens();
          onSessionExpiredHandler?.();
        }
        return false;
      }

      const envelope = await parseEnvelope<{
        accessToken: string;
        tokenType: string;
        expiresIn: number;
        sessionId: string;
      }>(res);

      if (!envelope?.success || !envelope.data?.accessToken) {
        clearAuthTokens();
        return false;
      }

      setAccessToken(envelope.data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiEnvelope<T>> {
  const {
    method = 'GET',
    body,
    headers: extraHeaders,
    requiresAuth = false,
    requiresCsrf = false,
    skipRefreshOn401 = false,
    signal,
  } = options;

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const isNoRefreshPath = NO_REFRESH_PATHS.has(normalizedPath);

  const execute = async (): Promise<Response> => {
    const reqHeaders: Record<string, string> = {
      Accept: 'application/json',
      ...extraHeaders,
    };

    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }

    if (requiresCsrf) {
      const activeCsrf = await ensureCsrfToken();
      reqHeaders['X-CSRF-Token'] = activeCsrf;
    }

    if (requiresAuth && accessToken) {
      reqHeaders['Authorization'] = `Bearer ${accessToken}`;
    }

    return getFetch()(buildUrl(normalizedPath), {
      method,
      credentials: 'include',
      headers: reqHeaders,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
  };

  let res: Response;
  try {
    res = await execute();
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the authentication server. Check your connection and try again.',
    );
  }

  // Retry once after single-flight refresh on eligible 401 responses
  if (
    res.status === 401 &&
    requiresAuth &&
    !skipRefreshOn401 &&
    !isNoRefreshPath
  ) {
    const refreshed = await refreshAccessTokenSingleFlight();
    if (refreshed) {
      try {
        res = await execute();
      } catch (err) {
        if (err instanceof ApiClientError) {
          throw err;
        }
        throw new ApiClientError(
          0,
          'NETWORK_ERROR',
          'Unable to reach the authentication server. Check your connection and try again.',
        );
      }
    }
  }

  const envelope = await parseEnvelope<T>(res);

  if (!res.ok || envelope?.success === false) {
    const status = res.status;
    const code =
      envelope?.error?.code ??
      (status === 401
        ? 'AUTH_SESSION_EXPIRED'
        : status === 502 || status === 504
          ? 'BACKEND_UNREACHABLE'
          : status === 404
            ? 'NOT_FOUND'
            : status >= 500
              ? 'SERVER_ERROR'
              : 'REQUEST_FAILED');
    const message =
      envelope?.error?.message ??
      (status === 502 || status === 504
        ? 'Backend server is unreachable or restarting. Verify port 4000 is running and try again.'
        : status === 503
          ? 'Service is temporarily unavailable. Please try again later.'
          : status === 500
            ? 'Backend server encountered an internal error. Check server logs and try again.'
            : status === 423
              ? 'Resource is locked or too many failed attempts occurred. Please try again later.'
              : status === 404
                ? 'Requested API endpoint was not found.'
                : status === 403
                  ? 'You do not have permission to perform this action.'
                  : 'Request failed. Please try again.');
    throw new ApiClientError(status, code, message, envelope?.requestId, envelope?.error?.details);
  }

  if (!envelope) {
    throw new ApiClientError(res.status, 'INVALID_RESPONSE', 'Unexpected server response format.');
  }

  return envelope;
}

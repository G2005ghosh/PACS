import {
  ApiClientError,
  apiRequest,
  getAccessToken,
  getApiBaseUrl,
  refreshAccessTokenSingleFlight,
  type ApiPaginationMeta,
} from './apiClient.ts';

export type AuditOutcomeDto = 'SUCCESS' | 'DENIED' | 'FAILED';
export type AuditSeverityDto = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface BackendAuditLogDto {
  id: string;
  actorUserId: string | null;
  actorLoginId: string | null;
  actorRole: string;
  action: string;
  module: string;
  recordRef: string | null;
  recordId: string | null;
  districtId: string | null;
  societyId: string | null;
  pacsId: string | null;
  previousValue: unknown;
  updatedValue: unknown;
  outcome: AuditOutcomeDto;
  severity: AuditSeverityDto;
  reason: string | null;
  requestId: string;
  createdAt: string;
}

export interface BackendAuditSummaryDto {
  totalEvents: number;
  authSuccessCount: number;
  deniedOrFailedCount: number;
  immutability: 'APPEND_ONLY';
}

export interface AuditActivityTrendPoint {
  date: string;
  total: number;
  success: number;
  failedOrDenied: number;
}

export interface AuditAuthTrendPoint {
  date: string;
  success: number;
  failed: number;
}

export interface AuditModuleCountPoint {
  module: string;
  count: number;
}

export interface AuditDeniedBreakdownPoint {
  module: string;
  action: string;
  count: number;
}

export interface BackendAuditAnalyticsDto {
  dateWindow: {
    dateFrom: string;
    dateTo: string;
    days: number;
    timezone: 'Asia/Kolkata';
  };
  activityTrend: AuditActivityTrendPoint[];
  authTrend: AuditAuthTrendPoint[];
  byModule: AuditModuleCountPoint[];
  deniedByModuleAction: AuditDeniedBreakdownPoint[];
}

export interface ListAuditLogsParams {
  page?: number;
  limit?: number;
  dateFrom?: string;
  dateTo?: string;
  eventType?: string;
  action?: string;
  module?: string;
  actorRole?: string;
  actorLoginId?: string;
  outcome?: AuditOutcomeDto;
  recordRef?: string;
  search?: string;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') {
      qs.set(key, String(val));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const auditApi = {
  async listAuditLogs(params: ListAuditLogsParams = {}): Promise<{
    logs: BackendAuditLogDto[];
    meta: ApiPaginationMeta;
  }> {
    const query = buildQuery({
      page: params.page,
      limit: params.limit,
      dateFrom: params.dateFrom || undefined,
      dateTo: params.dateTo || undefined,
      eventType: params.eventType || undefined,
      action: params.action || undefined,
      module: params.module || undefined,
      actorRole: params.actorRole || undefined,
      actorLoginId: params.actorLoginId || undefined,
      outcome: params.outcome,
      recordRef: params.recordRef || undefined,
      search: params.search?.trim() || undefined,
    });
    const res = await apiRequest<{ logs: BackendAuditLogDto[] }>(`/audit-logs${query}`, {
      method: 'GET',
      requiresAuth: true,
    });
    return {
      logs: res.data?.logs ?? [],
      meta: res.meta ?? {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        total: res.data?.logs?.length ?? 0,
        totalPages: 1,
      },
    };
  },

  async getSummary(params: { dateFrom?: string; dateTo?: string } = {}): Promise<BackendAuditSummaryDto> {
    const query = buildQuery({
      dateFrom: params.dateFrom || undefined,
      dateTo: params.dateTo || undefined,
    });
    const res = await apiRequest<{ summary: BackendAuditSummaryDto }>(
      `/audit-logs/summary${query}`,
      {
        method: 'GET',
        requiresAuth: true,
      },
    );
    if (!res.data?.summary) {
      throw new ApiClientError(500, 'INTERNAL_SERVER_ERROR', 'Malformed audit summary response.');
    }
    return res.data.summary;
  },

  async getAnalytics(params: {
    days?: number;
    dateFrom?: string;
    dateTo?: string;
    module?: string;
    actorRole?: string;
    outcome?: AuditOutcomeDto;
  } = {}): Promise<BackendAuditAnalyticsDto> {
    const query = buildQuery({
      days: params.days,
      dateFrom: params.dateFrom || undefined,
      dateTo: params.dateTo || undefined,
      module: params.module || undefined,
      actorRole: params.actorRole || undefined,
      outcome: params.outcome,
    });
    const res = await apiRequest<{ analytics: BackendAuditAnalyticsDto }>(
      `/audit-logs/analytics${query}`,
      {
        method: 'GET',
        requiresAuth: true,
      },
    );
    if (!res.data?.analytics) {
      throw new ApiClientError(500, 'INTERNAL_SERVER_ERROR', 'Malformed audit analytics response.');
    }
    return res.data.analytics;
  },

  async exportCsv(params: ListAuditLogsParams = {}): Promise<{ blob: Blob; filename: string }> {
    const query = buildQuery({
      limit: params.limit ?? 1000,
      dateFrom: params.dateFrom || undefined,
      dateTo: params.dateTo || undefined,
      eventType: params.eventType || undefined,
      action: params.action || undefined,
      module: params.module || undefined,
      actorRole: params.actorRole || undefined,
      actorLoginId: params.actorLoginId || undefined,
      outcome: params.outcome,
      recordRef: params.recordRef || undefined,
      search: params.search?.trim() || undefined,
    });

    const executeFetch = async (): Promise<Response> => {
      const token = getAccessToken();
      const headers: Record<string, string> = { Accept: 'text/csv' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      return fetch(`${getApiBaseUrl()}/audit-logs/export${query}`, {
        method: 'GET',
        credentials: 'include',
        headers,
      });
    };

    let res = await executeFetch();
    if (res.status === 401) {
      const refreshed = await refreshAccessTokenSingleFlight();
      if (refreshed) {
        res = await executeFetch();
      }
    }

    if (!res.ok) {
      throw new ApiClientError(
        res.status,
        res.status === 403 ? 'FORBIDDEN' : 'EXPORT_FAILED',
        res.status === 403
          ? 'You are not authorized to export audit logs.'
          : 'Failed to export audit logs CSV.',
      );
    }

    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] ?? 'audit-logs.csv';
    const blob = await res.blob();
    return { blob, filename };
  },
};

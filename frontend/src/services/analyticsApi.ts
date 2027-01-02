import { ApiClientError, apiRequest } from './apiClient.ts';

export interface RoleCountPoint {
  roleCode: string;
  count: number;
}

export interface StatusCountPoint {
  status: string;
  count: number;
}

export interface DateCountPoint {
  date: string;
  count: number;
}

export interface SessionSummaryDto {
  activeSessions: number;
  revokedSessions: number;
  expiredSessions: number;
  totalSessions: number;
}

export interface AnalyticsOverviewDto {
  dateWindow: {
    dateFrom: string;
    dateTo: string;
    days: number;
    timezone: 'Asia/Kolkata';
  };
  users: {
    totalUsers: number;
    activeUsers: number;
    inactiveOrLockedUsers: number;
    byRole: RoleCountPoint[];
    byStatus: StatusCountPoint[];
    creationTrend: DateCountPoint[];
  };
  sessions: SessionSummaryDto;
}

export interface AnalyticsQueryParams {
  days?: number;
  dateFrom?: string;
  dateTo?: string;
}

function buildQuery(params: AnalyticsQueryParams): string {
  const qs = new URLSearchParams();
  if (params.days !== undefined) qs.set('days', String(params.days));
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const analyticsApi = {
  async getOverview(params: AnalyticsQueryParams = {}): Promise<AnalyticsOverviewDto> {
    const res = await apiRequest<{ overview: AnalyticsOverviewDto }>(
      `/analytics/overview${buildQuery(params)}`,
      {
        method: 'GET',
        requiresAuth: true,
      },
    );
    if (!res.data?.overview) {
      throw new ApiClientError(500, 'INTERNAL_SERVER_ERROR', 'Malformed analytics overview response.');
    }
    return res.data.overview;
  },
};

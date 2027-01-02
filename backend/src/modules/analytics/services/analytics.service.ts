import { Types } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import { ErrorCode, ServiceUnavailableError } from '../../../shared/errors.js';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { requireAuthModels, type AuthConnectionProvider } from '../../auth/models/index.js';
import type { AnalyticsOverviewQueryInput } from '../validators/analytics.schemas.js';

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

export interface AnalyticsServiceDeps {
  getDatabaseConnection: AuthConnectionProvider;
  logger: AppLogger;
  now?: () => Date;
}

export interface AnalyticsService {
  getOverview(
    scope: ResolvedUserScope,
    query: AnalyticsOverviewQueryInput,
  ): Promise<AnalyticsOverviewDto>;
}

function buildUserScopeMatch(scope: ResolvedUserScope): Record<string, unknown> {
  const base: Record<string, unknown> = { isDeleted: false };
  if (scope.type === 'ALL' && scope.roleCode === 'CENTRAL_ADMIN') {
    return base;
  }
  if (scope.type === 'DISTRICT' && scope.districtId !== null && Types.ObjectId.isValid(scope.districtId)) {
    base['scope.districtId'] = new Types.ObjectId(scope.districtId);
    return base;
  }
  if (scope.type === 'SOCIETY' && scope.societyId !== null && Types.ObjectId.isValid(scope.societyId)) {
    base['scope.societyId'] = new Types.ObjectId(scope.societyId);
    return base;
  }
  if (scope.type === 'PACS' && scope.pacsId !== null && Types.ObjectId.isValid(scope.pacsId)) {
    base['scope.pacsId'] = new Types.ObjectId(scope.pacsId);
    return base;
  }
  if (Types.ObjectId.isValid(scope.userId)) {
    base['_id'] = new Types.ObjectId(scope.userId);
    return base;
  }
  return { _id: { $exists: false } };
}

function resolveDateWindow(
  query: AnalyticsOverviewQueryInput,
  nowDate: Date,
): { start: Date; end: Date; days: number } {
  const days = query.days ?? 14;
  const end = query.dateTo ? new Date(query.dateTo) : new Date(nowDate);
  if (query.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo)) {
    end.setUTCHours(23, 59, 59, 999);
  }
  const start = query.dateFrom
    ? new Date(query.dateFrom)
    : new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  if (query.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom)) {
    start.setUTCHours(0, 0, 0, 0);
  }
  return { start, end, days };
}

export function createAnalyticsService(deps: AnalyticsServiceDeps): AnalyticsService {
  const { getDatabaseConnection, logger, now = () => new Date() } = deps;

  return {
    async getOverview(
      scope: ResolvedUserScope,
      query: AnalyticsOverviewQueryInput,
    ): Promise<AnalyticsOverviewDto> {
      try {
        const { User, Session } = requireAuthModels(getDatabaseConnection);
        const nowDate = now();
        const { start, end, days } = resolveDateWindow(query, nowDate);
        const userMatch = buildUserScopeMatch(scope);

        const [userFacet] = await User.aggregate<{
          byRole: { _id: string; count: number }[];
          byStatus: { _id: string; count: number }[];
          creationTrend: { _id: string; count: number }[];
          total: { count: number }[];
          active: { count: number }[];
        }>([
          { $match: userMatch },
          {
            $facet: {
              total: [{ $count: 'count' }],
              active: [{ $match: { status: 'ACTIVE' } }, { $count: 'count' }],
              byRole: [
                { $group: { _id: '$roleCode', count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } },
              ],
              byStatus: [
                { $group: { _id: '$status', count: { $sum: 1 } } },
                { $sort: { _id: 1 } },
              ],
              creationTrend: [
                { $match: { createdAt: { $gte: start, $lte: end } } },
                {
                  $group: {
                    _id: {
                      $dateToString: {
                        format: '%Y-%m-%d',
                        date: '$createdAt',
                        timezone: 'Asia/Kolkata',
                      },
                    },
                    count: { $sum: 1 },
                  },
                },
                { $sort: { _id: 1 } },
                { $limit: 90 },
              ],
            },
          },
        ]).exec();

        const totalUsers = userFacet?.total[0]?.count ?? 0;
        const activeUsers = userFacet?.active[0]?.count ?? 0;

        let sessionMatch: Record<string, unknown> = {};
        if (!(scope.type === 'ALL' && scope.roleCode === 'CENTRAL_ADMIN')) {
          const scopedUserIds = await User.find(userMatch)
            .select('_id')
            .limit(5000)
            .lean<{ _id: Types.ObjectId }[]>()
            .exec();
          sessionMatch = { userId: { $in: scopedUserIds.map((u) => u._id) } };
        }

        const [sessionFacet] = await Session.aggregate<{
          active: { count: number }[];
          revoked: { count: number }[];
          expired: { count: number }[];
          total: { count: number }[];
        }>([
          { $match: sessionMatch },
          {
            $facet: {
              total: [{ $count: 'count' }],
              active: [
                { $match: { revokedAt: null, expiresAt: { $gt: nowDate } } },
                { $count: 'count' },
              ],
              revoked: [{ $match: { revokedAt: { $ne: null } } }, { $count: 'count' }],
              expired: [
                { $match: { revokedAt: null, expiresAt: { $lte: nowDate } } },
                { $count: 'count' },
              ],
            },
          },
        ]).exec();

        return {
          dateWindow: {
            dateFrom: start.toISOString(),
            dateTo: end.toISOString(),
            days,
            timezone: 'Asia/Kolkata',
          },
          users: {
            totalUsers,
            activeUsers,
            inactiveOrLockedUsers: Math.max(0, totalUsers - activeUsers),
            byRole: (userFacet?.byRole ?? []).map((p) => ({ roleCode: p._id, count: p.count })),
            byStatus: (userFacet?.byStatus ?? []).map((p) => ({ status: p._id, count: p.count })),
            creationTrend: (userFacet?.creationTrend ?? []).map((p) => ({
              date: p._id,
              count: p.count,
            })),
          },
          sessions: {
            activeSessions: sessionFacet?.active[0]?.count ?? 0,
            revokedSessions: sessionFacet?.revoked[0]?.count ?? 0,
            expiredSessions: sessionFacet?.expired[0]?.count ?? 0,
            totalSessions: sessionFacet?.total[0]?.count ?? 0,
          },
        };
      } catch (err) {
        logger.error(
          { operation: 'getAnalyticsOverview', err: sanitizeErrorForLog(err) },
          'Failed to aggregate dashboard analytics overview',
        );
        throw new ServiceUnavailableError(
          'Dashboard analytics service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },
  };
}

import { Types } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import {
  ErrorCode,
  ServiceUnavailableError,
} from '../../../shared/errors.js';
import type { AuditOutcome, AuditSeverity } from '../../../types/auth.js';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import { redactSecretsInText, sanitizeErrorForLog } from '../../../utils/redact.js';
import {
  requireAuthModels,
  type AuthAuditEventRecord,
  type AuthConnectionProvider,
} from '../../auth/models/index.js';
import type {
  AuditAnalyticsQueryInput,
  AuditSummaryQueryInput,
  ExportAuditLogsQueryInput,
  ListAuditLogsQueryInput,
} from '../validators/audit.schemas.js';

export interface AuditLogDto {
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
  outcome: AuditOutcome;
  severity: AuditSeverity;
  reason: string | null;
  requestId: string;
  createdAt: string;
}

export interface AuditSummaryDto {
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

export interface AuditAnalyticsDto {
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

export interface AuditPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  [key: string]: unknown;
}

export interface ListAuditLogsResult {
  logs: AuditLogDto[];
  meta: AuditPaginationMeta;
}

export interface AuditQueryServiceDeps {
  getDatabaseConnection: AuthConnectionProvider;
  logger: AppLogger;
}

export interface AuditQueryService {
  listLogs(
    scope: ResolvedUserScope,
    query: ListAuditLogsQueryInput,
  ): Promise<ListAuditLogsResult>;
  getSummary(
    scope: ResolvedUserScope,
    query: AuditSummaryQueryInput,
  ): Promise<AuditSummaryDto>;
  getAnalytics(
    scope: ResolvedUserScope,
    query: AuditAnalyticsQueryInput,
  ): Promise<AuditAnalyticsDto>;
  exportCsv(
    scope: ResolvedUserScope,
    query: ExportAuditLogsQueryInput,
  ): Promise<string>;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'newpassword',
  'currentpassword',
  'passwordhash',
  'passwordhistory',
  'pepper',
  'pepperversion',
  'secret',
  'token',
  'accesstoken',
  'refreshtoken',
  'refreshtokenhash',
  'resettoken',
  'tokenhash',
  'csrftoken',
  'privatekey',
  'salt',
  'hash',
  'apikey',
  'authorization',
  'cookie',
  'setcookie',
  'accountnumberencrypted',
]);

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactText(input: string): string {
  return redactSecretsInText(input)
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
      '[REDACTED_PRIVATE_KEY]',
    )
    .replace(/\$argon2(?:id|i|d)\$[^\s,;'"`]+/gi, '[REDACTED_HASH]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
    .replace(/\b(?:\d{4}[-\s]){2,3}\d{4,6}\b/g, (m) => `XXXX-XXXX-${m.replace(/[-\s]/g, '').slice(-4)}`)
    .replace(/\b(?<!\d)(\d{9,18})(?!\d)\b/g, (m) => `XXXX-XXXX-${m.slice(-4)}`);
}

function deepRedact(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Types.ObjectId) return value.toString();
  if (seen.has(value)) return '[Circular]';

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => deepRedact(item, seen));
    }
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      sanitized[key] = SENSITIVE_KEYS.has(normalized) ? '[REDACTED]' : deepRedact(entry, seen);
    }
    return sanitized;
  } finally {
    seen.delete(value);
  }
}

export function neutralizeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : redactText(String(raw));
  const needsFormulaEscape = /^[=+\-@\t\r]/.test(str);
  const safe = needsFormulaEscape ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildScopeCondition(scope: ResolvedUserScope): Record<string, unknown> {
  if (scope.type === 'ALL' && scope.roleCode === 'CENTRAL_ADMIN') {
    return {};
  }
  if (scope.type === 'DISTRICT' && scope.districtId !== null && Types.ObjectId.isValid(scope.districtId)) {
    return { districtId: new Types.ObjectId(scope.districtId) };
  }
  if (scope.type === 'SOCIETY' && scope.societyId !== null && Types.ObjectId.isValid(scope.societyId)) {
    return { societyId: new Types.ObjectId(scope.societyId) };
  }
  if (scope.type === 'PACS' && scope.pacsId !== null && Types.ObjectId.isValid(scope.pacsId)) {
    return { pacsId: new Types.ObjectId(scope.pacsId) };
  }
  if (Types.ObjectId.isValid(scope.userId)) {
    return { actorUserId: new Types.ObjectId(scope.userId) };
  }
  // Fail closed
  return { _id: { $exists: false } };
}

function buildDateFilter(dateFrom?: string, dateTo?: string): Record<string, Date> | null {
  const range: Record<string, Date> = {};
  if (dateFrom !== undefined) {
    range['$gte'] = new Date(dateFrom);
  }
  if (dateTo !== undefined) {
    const parsed = new Date(dateTo);
    // Treat YYYY-MM-DD end date as inclusive end-of-day UTC
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      parsed.setUTCHours(23, 59, 59, 999);
    }
    range['$lte'] = parsed;
  }
  return Object.keys(range).length > 0 ? range : null;
}

function buildFilter(
  scope: ResolvedUserScope,
  query: Partial<ListAuditLogsQueryInput>,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    ...buildScopeCondition(scope),
  };

  const dateRange = buildDateFilter(query.dateFrom, query.dateTo);
  if (dateRange !== null) {
    filter['createdAt'] = dateRange;
  }

  if (query.eventType !== undefined) {
    filter['action'] = { $regex: escapeRegex(query.eventType), $options: 'i' };
  } else if (query.action !== undefined) {
    filter['action'] = { $regex: escapeRegex(query.action), $options: 'i' };
  }

  if (query.module !== undefined) {
    filter['module'] = { $regex: `^${escapeRegex(query.module)}$`, $options: 'i' };
  }

  if (query.actorRole !== undefined) {
    filter['actorRole'] = query.actorRole.toUpperCase();
  }

  if (query.actorLoginId !== undefined) {
    filter['actorLoginId'] = { $regex: escapeRegex(query.actorLoginId), $options: 'i' };
  }

  if (query.outcome !== undefined) {
    filter['outcome'] = query.outcome;
  }

  if (query.recordRef !== undefined) {
    filter['recordRef'] = { $regex: escapeRegex(query.recordRef), $options: 'i' };
  }

  if (query.search !== undefined) {
    const pattern = escapeRegex(query.search);
    filter['$or'] = [
      { actorLoginId: { $regex: pattern, $options: 'i' } },
      { actorRole: { $regex: pattern, $options: 'i' } },
      { action: { $regex: pattern, $options: 'i' } },
      { module: { $regex: pattern, $options: 'i' } },
      { recordRef: { $regex: pattern, $options: 'i' } },
      { reason: { $regex: pattern, $options: 'i' } },
      { requestId: { $regex: pattern, $options: 'i' } },
    ];
  }

  return filter;
}

function toAuditLogDto(doc: AuthAuditEventRecord): AuditLogDto {
  return {
    id: doc._id.toString(),
    actorUserId: doc.actorUserId ? doc.actorUserId.toString() : null,
    actorLoginId: doc.actorLoginId ?? null,
    actorRole: doc.actorRole,
    action: doc.action,
    module: doc.module,
    recordRef: doc.recordRef ?? null,
    recordId: doc.recordId ? doc.recordId.toString() : null,
    districtId: doc.districtId ? doc.districtId.toString() : null,
    societyId: doc.societyId ? doc.societyId.toString() : null,
    pacsId: doc.pacsId ? doc.pacsId.toString() : null,
    previousValue: deepRedact(doc.previousValue),
    updatedValue: deepRedact(doc.updatedValue),
    outcome: doc.outcome,
    severity: doc.severity,
    reason: doc.reason ? redactText(doc.reason) : null,
    requestId: doc.requestId,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function createAuditQueryService(deps: AuditQueryServiceDeps): AuditQueryService {
  const { getDatabaseConnection, logger } = deps;

  function getModel() {
    return requireAuthModels(getDatabaseConnection).AuthAuditEvent;
  }

  return {
    async listLogs(
      scope: ResolvedUserScope,
      query: ListAuditLogsQueryInput,
    ): Promise<ListAuditLogsResult> {
      try {
        const Model = getModel();
        const filter = buildFilter(scope, query);
        const skip = (query.page - 1) * query.limit;

        const [docs, total] = await Promise.all([
          Model.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(query.limit)
            .lean<AuthAuditEventRecord[]>()
            .exec(),
          Model.countDocuments(filter).exec(),
        ]);

        return {
          logs: docs.map(toAuditLogDto),
          meta: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / query.limit)),
          },
        };
      } catch (err) {
        logger.error(
          { operation: 'listAuditLogs', err: sanitizeErrorForLog(err) },
          'Failed to query audit logs',
        );
        throw new ServiceUnavailableError(
          'Audit log query service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },

    async getSummary(
      scope: ResolvedUserScope,
      query: AuditSummaryQueryInput,
    ): Promise<AuditSummaryDto> {
      try {
        const Model = getModel();
        const filter = buildFilter(scope, query);

        const [result] = await Model.aggregate<{
          total: { count: number }[];
          authSuccess: { count: number }[];
          deniedOrFailed: { count: number }[];
        }>([
          { $match: filter },
          {
            $facet: {
              total: [{ $count: 'count' }],
              authSuccess: [
                {
                  $match: {
                    outcome: 'SUCCESS',
                    action: { $regex: 'LOGIN|REFRESH|LOGOUT|PASSWORD', $options: 'i' },
                  },
                },
                { $count: 'count' },
              ],
              deniedOrFailed: [
                { $match: { outcome: { $in: ['DENIED', 'FAILED'] } } },
                { $count: 'count' },
              ],
            },
          },
        ]).exec();

        return {
          totalEvents: result?.total[0]?.count ?? 0,
          authSuccessCount: result?.authSuccess[0]?.count ?? 0,
          deniedOrFailedCount: result?.deniedOrFailed[0]?.count ?? 0,
          immutability: 'APPEND_ONLY',
        };
      } catch (err) {
        logger.error(
          { operation: 'getAuditSummary', err: sanitizeErrorForLog(err) },
          'Failed to aggregate audit log summary',
        );
        throw new ServiceUnavailableError(
          'Audit log summary service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },

    async getAnalytics(
      scope: ResolvedUserScope,
      query: AuditAnalyticsQueryInput,
    ): Promise<AuditAnalyticsDto> {
      try {
        const Model = getModel();
        const days = query.days ?? 14;
        const end = query.dateTo ? new Date(query.dateTo) : new Date();
        if (query.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo)) {
          end.setUTCHours(23, 59, 59, 999);
        }
        const start = query.dateFrom
          ? new Date(query.dateFrom)
          : new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
        if (query.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom)) {
          start.setUTCHours(0, 0, 0, 0);
        }

        const filter = buildFilter(scope, {
          dateFrom: start.toISOString(),
          dateTo: end.toISOString(),
          ...(query.module !== undefined ? { module: query.module } : {}),
          ...(query.actorRole !== undefined ? { actorRole: query.actorRole } : {}),
          ...(query.outcome !== undefined ? { outcome: query.outcome } : {}),
        });

        const [result] = await Model.aggregate<{
          activityTrend: { _id: string; total: number; success: number; failedOrDenied: number }[];
          authTrend: { _id: string; success: number; failed: number }[];
          byModule: { _id: string; count: number }[];
          deniedByModuleAction: { _id: { module: string; action: string }; count: number }[];
        }>([
          { $match: filter },
          {
            $facet: {
              activityTrend: [
                {
                  $group: {
                    _id: {
                      $dateToString: {
                        format: '%Y-%m-%d',
                        date: '$createdAt',
                        timezone: 'Asia/Kolkata',
                      },
                    },
                    total: { $sum: 1 },
                    success: { $sum: { $cond: [{ $eq: ['$outcome', 'SUCCESS'] }, 1, 0] } },
                    failedOrDenied: {
                      $sum: { $cond: [{ $in: ['$outcome', ['DENIED', 'FAILED']] }, 1, 0] },
                    },
                  },
                },
                { $sort: { _id: 1 } },
                { $limit: 90 },
              ],
              authTrend: [
                { $match: { action: { $regex: 'LOGIN|LOGOUT|REFRESH|PASSWORD', $options: 'i' } } },
                {
                  $group: {
                    _id: {
                      $dateToString: {
                        format: '%Y-%m-%d',
                        date: '$createdAt',
                        timezone: 'Asia/Kolkata',
                      },
                    },
                    success: { $sum: { $cond: [{ $eq: ['$outcome', 'SUCCESS'] }, 1, 0] } },
                    failed: {
                      $sum: { $cond: [{ $in: ['$outcome', ['DENIED', 'FAILED']] }, 1, 0] },
                    },
                  },
                },
                { $sort: { _id: 1 } },
                { $limit: 90 },
              ],
              byModule: [
                { $group: { _id: '$module', count: { $sum: 1 } } },
                { $sort: { count: -1, _id: 1 } },
                { $limit: 12 },
              ],
              deniedByModuleAction: [
                { $match: { outcome: { $in: ['DENIED', 'FAILED'] } } },
                {
                  $group: {
                    _id: { module: '$module', action: '$action' },
                    count: { $sum: 1 },
                  },
                },
                { $sort: { count: -1 } },
                { $limit: 12 },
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
          activityTrend: (result?.activityTrend ?? []).map((p) => ({
            date: p._id,
            total: p.total,
            success: p.success,
            failedOrDenied: p.failedOrDenied,
          })),
          authTrend: (result?.authTrend ?? []).map((p) => ({
            date: p._id,
            success: p.success,
            failed: p.failed,
          })),
          byModule: (result?.byModule ?? []).map((p) => ({ module: p._id, count: p.count })),
          deniedByModuleAction: (result?.deniedByModuleAction ?? []).map((p) => ({
            module: p._id.module,
            action: p._id.action,
            count: p.count,
          })),
        };
      } catch (err) {
        logger.error(
          { operation: 'getAuditAnalytics', err: sanitizeErrorForLog(err) },
          'Failed to aggregate audit analytics',
        );
        throw new ServiceUnavailableError(
          'Audit analytics service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },

    async exportCsv(
      scope: ResolvedUserScope,
      query: ExportAuditLogsQueryInput,
    ): Promise<string> {
      try {
        const Model = getModel();
        const filter = buildFilter(scope, query);
        const docs = await Model.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .limit(query.limit)
          .lean<AuthAuditEventRecord[]>()
          .exec();

        const headers = [
          'Event ID',
          'Timestamp (UTC ISO-8601)',
          'Action',
          'Module',
          'Actor Login ID',
          'Actor Role',
          'Record Ref',
          'Outcome',
          'Severity',
          'Reason',
          'Request ID',
        ];

        const lines = [headers.map(neutralizeCsvCell).join(',')];
        for (const doc of docs) {
          lines.push(
            [
              doc._id.toString(),
              doc.createdAt.toISOString(),
              doc.action,
              doc.module,
              doc.actorLoginId ?? '',
              doc.actorRole,
              doc.recordRef ?? '',
              doc.outcome,
              doc.severity,
              doc.reason ?? '',
              doc.requestId,
            ]
              .map(neutralizeCsvCell)
              .join(','),
          );
        }

        return lines.join('\r\n');
      } catch (err) {
        logger.error(
          { operation: 'exportAuditLogsCsv', err: sanitizeErrorForLog(err) },
          'Failed to export audit logs CSV',
        );
        throw new ServiceUnavailableError(
          'Audit log export service is unavailable',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }
    },
  };
}

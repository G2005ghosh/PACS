import type { Request, Response } from 'express';
import { ErrorCode, ForbiddenError, UnauthorizedError } from '../../../shared/errors.js';
import { sendSuccess } from '../../../shared/httpResponse.js';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import type { AuditQueryService } from '../services/auditQuery.service.js';
import type {
  AuditAnalyticsQueryInput,
  AuditSummaryQueryInput,
  ExportAuditLogsQueryInput,
  ListAuditLogsQueryInput,
} from '../validators/audit.schemas.js';

export interface AuditController {
  listLogs(req: Request, res: Response): Promise<void>;
  getSummary(req: Request, res: Response): Promise<void>;
  getAnalytics(req: Request, res: Response): Promise<void>;
  exportCsv(req: Request, res: Response): Promise<void>;
}

function getRequestId(req: Request): string {
  return typeof req.requestId === 'string' && req.requestId.length > 0
    ? req.requestId
    : 'unknown';
}

function requireScope(req: Request): ResolvedUserScope {
  if (req.auth === undefined) {
    throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  }
  if (req.scopeContext === undefined) {
    throw new ForbiddenError('Authorization scope context is missing', ErrorCode.FORBIDDEN);
  }
  return req.scopeContext;
}

function getIstDateStamp(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function createAuditController(auditQueryService: AuditQueryService): AuditController {
  return {
    async listLogs(req: Request, res: Response): Promise<void> {
      const scope = requireScope(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as ListAuditLogsQueryInput;
      const result = await auditQueryService.listLogs(scope, query);
      sendSuccess(res, 200, { logs: result.logs }, getRequestId(req), result.meta);
    },

    async getSummary(req: Request, res: Response): Promise<void> {
      const scope = requireScope(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as AuditSummaryQueryInput;
      const summary = await auditQueryService.getSummary(scope, query);
      sendSuccess(res, 200, { summary }, getRequestId(req));
    },

    async getAnalytics(req: Request, res: Response): Promise<void> {
      const scope = requireScope(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as AuditAnalyticsQueryInput;
      const analytics = await auditQueryService.getAnalytics(scope, query);
      sendSuccess(res, 200, { analytics }, getRequestId(req));
    },

    async exportCsv(req: Request, res: Response): Promise<void> {
      const scope = requireScope(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as ExportAuditLogsQueryInput;
      const csv = await auditQueryService.exportCsv(scope, query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="audit-logs-${getIstDateStamp()}.csv"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(csv);
    },
  };
}

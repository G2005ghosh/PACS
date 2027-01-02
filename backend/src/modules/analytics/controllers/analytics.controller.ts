import type { Request, Response } from 'express';
import { ErrorCode, ForbiddenError, UnauthorizedError } from '../../../shared/errors.js';
import { sendSuccess } from '../../../shared/httpResponse.js';
import type { ResolvedUserScope } from '../../../types/rbac.js';
import type { AnalyticsService } from '../services/analytics.service.js';
import type { AnalyticsOverviewQueryInput } from '../validators/analytics.schemas.js';

export interface AnalyticsController {
  getOverview(req: Request, res: Response): Promise<void>;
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

export function createAnalyticsController(analyticsService: AnalyticsService): AnalyticsController {
  return {
    async getOverview(req: Request, res: Response): Promise<void> {
      const scope = requireScope(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as AnalyticsOverviewQueryInput;
      const overview = await analyticsService.getOverview(scope, query);
      sendSuccess(res, 200, { overview }, getRequestId(req));
    },
  };
}

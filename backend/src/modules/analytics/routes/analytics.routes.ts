import { Router, type RequestHandler } from 'express';
import {
  checkSessionActive,
  checkTokenVersion,
  type RequirePermissionMiddleware,
} from '../../../middleware/requirePermission.js';
import { validateRequest } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../shared/asyncHandler.js';
import type { ApplyDataScopeOptions } from '../../../types/rbac.js';
import type { AnalyticsController } from '../controllers/analytics.controller.js';
import { analyticsOverviewQuerySchema } from '../validators/analytics.schemas.js';

export interface CreateAnalyticsRouterDeps {
  controller: AnalyticsController;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export function createAnalyticsRouter(deps: CreateAnalyticsRouterDeps): Router {
  const { controller, authenticate, requirePermission, applyDataScope } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get(
    '/overview',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('dashboard:view'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ query: analyticsOverviewQuerySchema }),
    asyncHandler((req, res) => controller.getOverview(req, res)),
  );

  return router;
}

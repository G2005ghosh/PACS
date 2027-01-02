import { Router, type RequestHandler } from 'express';
import {
  checkSessionActive,
  checkTokenVersion,
  type RequirePermissionMiddleware,
} from '../../../middleware/requirePermission.js';
import { validateRequest } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../shared/asyncHandler.js';
import type { ApplyDataScopeOptions } from '../../../types/rbac.js';
import type { AuditController } from '../controllers/audit.controller.js';
import {
  auditAnalyticsQuerySchema,
  auditSummaryQuerySchema,
  exportAuditLogsQuerySchema,
  listAuditLogsQuerySchema,
} from '../validators/audit.schemas.js';

export interface CreateAuditRouterDeps {
  controller: AuditController;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

/**
 * Strictly read-only audit log routes.
 * No POST, PUT, PATCH, or DELETE routes are registered.
 */
export function createAuditRouter(deps: CreateAuditRouterDeps): Router {
  const { controller, authenticate, requirePermission, applyDataScope } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get(
    '/',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('audit:view'),
    applyDataScope({ resource: 'audit_logs' }),
    validateRequest({ query: listAuditLogsQuerySchema }),
    asyncHandler((req, res) => controller.listLogs(req, res)),
  );

  router.get(
    '/summary',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('audit:view'),
    applyDataScope({ resource: 'audit_logs' }),
    validateRequest({ query: auditSummaryQuerySchema }),
    asyncHandler((req, res) => controller.getSummary(req, res)),
  );

  router.get(
    '/analytics',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('audit:view'),
    applyDataScope({ resource: 'audit_logs' }),
    validateRequest({ query: auditAnalyticsQuerySchema }),
    asyncHandler((req, res) => controller.getAnalytics(req, res)),
  );

  router.get(
    '/export',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('audit:export'),
    applyDataScope({ resource: 'audit_logs' }),
    validateRequest({ query: exportAuditLogsQuerySchema }),
    asyncHandler((req, res) => controller.exportCsv(req, res)),
  );

  return router;
}

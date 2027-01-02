import type { RequestHandler, Router } from 'express';
import type { AppLogger } from '../../config/logger.js';
import type { RequirePermissionMiddleware } from '../../middleware/requirePermission.js';
import type { ApplyDataScopeOptions } from '../../types/rbac.js';
import type { AuthConnectionProvider } from '../auth/models/index.js';
import { createAuditController, type AuditController } from './controllers/audit.controller.js';
import { createAuditRouter } from './routes/audit.routes.js';
import {
  createAuditQueryService,
  type AuditQueryService,
} from './services/auditQuery.service.js';

export interface CreateAuditModuleDeps {
  logger: AppLogger;
  getDatabaseConnection: AuthConnectionProvider;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export interface AuditModule {
  auditRouter: Router;
  auditQueryService: AuditQueryService;
  auditController: AuditController;
}

export function createAuditModule(deps: CreateAuditModuleDeps): AuditModule {
  const auditQueryService = createAuditQueryService({
    getDatabaseConnection: deps.getDatabaseConnection,
    logger: deps.logger,
  });
  const auditController = createAuditController(auditQueryService);
  const auditRouter = createAuditRouter({
    controller: auditController,
    authenticate: deps.authenticate,
    requirePermission: deps.requirePermission,
    applyDataScope: deps.applyDataScope,
  });

  return { auditRouter, auditQueryService, auditController };
}

export {
  createAuditQueryService,
  neutralizeCsvCell,
  type AuditAnalyticsDto,
  type AuditLogDto,
  type AuditQueryService,
  type AuditSummaryDto,
} from './services/auditQuery.service.js';

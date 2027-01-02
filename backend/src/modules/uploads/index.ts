import type { RequestHandler, Router } from 'express';
import type { AppLogger } from '../../config/logger.js';
import type { RequirePermissionMiddleware } from '../../middleware/requirePermission.js';
import type { ApplyDataScopeOptions } from '../../types/rbac.js';
import type { AuthConnectionProvider } from '../auth/models/index.js';
import type { AuthAuditRepository } from '../auth/repositories/authAudit.repository.js';
import { createUploadsController } from './controllers/uploads.controller.js';
import { createUploadsRouter } from './routes/uploads.routes.js';
import { createUploadsService, type UploadsService } from './services/uploads.service.js';

export interface CreateUploadsModuleDeps {
  logger: AppLogger;
  getDatabaseConnection: AuthConnectionProvider;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export interface UploadsModule {
  uploadsService: UploadsService;
  uploadsRouter: Router;
}

export function createUploadsModule(deps: CreateUploadsModuleDeps): UploadsModule {
  const uploadsService = createUploadsService({
    getDatabaseConnection: deps.getDatabaseConnection,
    authAuditRepository: deps.authAuditRepository,
    logger: deps.logger,
  });
  const controller = createUploadsController(uploadsService);
  const uploadsRouter = createUploadsRouter({
    controller,
    authenticate: deps.authenticate,
    requirePermission: deps.requirePermission,
    applyDataScope: deps.applyDataScope,
  });
  return { uploadsService, uploadsRouter };
}

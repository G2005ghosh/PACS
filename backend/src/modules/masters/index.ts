import type { RequestHandler, Router } from 'express';
import type { AppLogger } from '../../config/logger.js';
import type { RequirePermissionMiddleware } from '../../middleware/requirePermission.js';
import type { ApplyDataScopeOptions } from '../../types/rbac.js';
import type { AuthConnectionProvider } from '../auth/models/index.js';
import type { AuthAuditRepository } from '../auth/repositories/authAudit.repository.js';
import { createMastersController, type MastersController } from './controllers/masters.controller.js';
import { createMastersRouter } from './routes/masters.routes.js';
import { createMastersService, type MastersService } from './services/masters.service.js';

export interface CreateMastersModuleDeps {
  logger: AppLogger;
  getDatabaseConnection: AuthConnectionProvider;
  authAuditRepository: Pick<AuthAuditRepository, 'append'>;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export interface MastersModule {
  mastersRouter: Router;
  mastersService: MastersService;
  mastersController: MastersController;
}

export function createMastersModule(deps: CreateMastersModuleDeps): MastersModule {
  const mastersService = createMastersService({
    getDatabaseConnection: deps.getDatabaseConnection,
    authAuditRepository: deps.authAuditRepository,
    logger: deps.logger,
  });
  const mastersController = createMastersController(mastersService);
  const mastersRouter = createMastersRouter({
    controller: mastersController,
    authenticate: deps.authenticate,
    requirePermission: deps.requirePermission,
    applyDataScope: deps.applyDataScope,
  });
  return { mastersRouter, mastersService, mastersController };
}

export { createMastersService, type MastersService } from './services/masters.service.js';

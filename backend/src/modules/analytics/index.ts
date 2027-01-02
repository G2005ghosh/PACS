import type { RequestHandler, Router } from 'express';
import type { AppLogger } from '../../config/logger.js';
import type { RequirePermissionMiddleware } from '../../middleware/requirePermission.js';
import type { ApplyDataScopeOptions } from '../../types/rbac.js';
import type { AuthConnectionProvider } from '../auth/models/index.js';
import {
  createAnalyticsController,
  type AnalyticsController,
} from './controllers/analytics.controller.js';
import { createAnalyticsRouter } from './routes/analytics.routes.js';
import {
  createAnalyticsService,
  type AnalyticsService,
} from './services/analytics.service.js';

export interface CreateAnalyticsModuleDeps {
  logger: AppLogger;
  getDatabaseConnection: AuthConnectionProvider;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
  now?: () => Date;
}

export interface AnalyticsModule {
  analyticsRouter: Router;
  analyticsService: AnalyticsService;
  analyticsController: AnalyticsController;
}

export function createAnalyticsModule(deps: CreateAnalyticsModuleDeps): AnalyticsModule {
  const analyticsService = createAnalyticsService({
    getDatabaseConnection: deps.getDatabaseConnection,
    logger: deps.logger,
    ...(deps.now !== undefined ? { now: deps.now } : {}),
  });
  const analyticsController = createAnalyticsController(analyticsService);
  const analyticsRouter = createAnalyticsRouter({
    controller: analyticsController,
    authenticate: deps.authenticate,
    requirePermission: deps.requirePermission,
    applyDataScope: deps.applyDataScope,
  });

  return { analyticsRouter, analyticsService, analyticsController };
}

export {
  createAnalyticsService,
  type AnalyticsOverviewDto,
  type AnalyticsService,
} from './services/analytics.service.js';

import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import type { AppLogger } from './config/logger.js';
import { buildCorsOptions, buildHelmetOptions, parseTrustProxy } from './config/security.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createRequestLoggerMiddleware } from './middleware/requestLogger.js';
import {
  createAuthModule,
  type AuthConnectionProvider,
  type AuthModule,
  type PasswordResetNotificationPort,
  type SecurityRedisCommands,
  type SessionPolicyProvider,
} from './modules/auth/index.js';
import { createAnalyticsModule, type AnalyticsModule } from './modules/analytics/index.js';
import { createAuditModule, type AuditModule } from './modules/audit/index.js';
import { createMastersModule, type MastersModule } from './modules/masters/index.js';
import { createUploadsModule, type UploadsModule } from './modules/uploads/index.js';
import { createRbacModule, type RbacModule } from './modules/rbac/index.js';
import type { RedisClientLike } from './redis/types.js';
import { createHealthRouter, type HealthRouterDependencies } from './routes/health.routes.js';
import { createApiV1Router } from './routes/index.js';
import type { EnvConfig } from './types/env.js';

export interface CreateAppDependencies extends HealthRouterDependencies {
  env: EnvConfig;
  logger: AppLogger;
  getDatabaseConnection?: AuthConnectionProvider;
  getRedisSecurityClient?: () => SecurityRedisCommands | RedisClientLike | null;
  authModule?: AuthModule;
  authRouter?: Router;
  rbacModule?: RbacModule;
  rolesRouter?: Router;
  permissionsRouter?: Router;
  usersRouter?: Router;
  auditModule?: AuditModule;
  auditRouter?: Router;
  analyticsModule?: AnalyticsModule;
  analyticsRouter?: Router;
  mastersModule?: MastersModule;
  mastersRouter?: Router;
  uploadsModule?: UploadsModule;
  uploadsRouter?: Router;
  notificationPort?: PasswordResetNotificationPort;
  sessionPolicyProvider?: SessionPolicyProvider;
}

export function createApp(deps: CreateAppDependencies): Express {
  const {
    env,
    logger,
    getDatabaseHealth,
    getRedisSecurityHealth,
    getRedisQueueHealth,
    getUptimeSeconds,
    getDatabaseConnection,
    getRedisSecurityClient,
    authModule,
    authRouter,
    rbacModule,
    rolesRouter,
    permissionsRouter,
    usersRouter,
    auditModule,
    auditRouter,
    analyticsModule,
    analyticsRouter,
    mastersModule,
    mastersRouter,
    uploadsModule,
    uploadsRouter,
    notificationPort,
    sessionPolicyProvider,
  } = deps;

  const app = express();

  // 1. Disable x-powered-by and configure topology-specific trust proxy (never true)
  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

  // 2. Request ID propagation / generation
  app.use(requestIdMiddleware);

  // 3. Security HTTP headers
  app.use(helmet(buildHelmetOptions(env)));

  // 4. Explicit environment-based CORS origin allowlist
  app.use(cors(buildCorsOptions(env)));

  // 5. Structured HTTP request logging bound to requestId
  app.use(createRequestLoggerMiddleware(logger));

  // 6. Safe JSON, URL-encoded, and unsigned cookie parsers with size limits
  // Skip global JSON limit only for /api/v1/uploads which applies its own route-scoped 8mb parser.
  const globalJsonParser = express.json({ limit: env.REQUEST_BODY_LIMIT, strict: true });
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/v1/uploads')) {
      next();
      return;
    }
    globalJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: false, limit: env.REQUEST_BODY_LIMIT }));
  app.use(cookieParser());

  // 7. Root health routes (/health, /health/live, /health/ready)
  const healthRouter = createHealthRouter({
    getDatabaseHealth,
    getRedisSecurityHealth,
    getRedisQueueHealth,
    ...(getUptimeSeconds !== undefined ? { getUptimeSeconds } : {}),
  });
  app.use('/health', healthRouter);

  // 8. Centralized API v1 router (/api/v1, /api/v1/health/*, /api/v1/auth/*, /api/v1/roles/*, /api/v1/permissions, /api/v1/users/*)
  const needsDefaultAuthModule =
    authModule === undefined &&
    (authRouter === undefined ||
      (rbacModule === undefined &&
        (rolesRouter === undefined ||
          permissionsRouter === undefined ||
          usersRouter === undefined)));

  const resolvedAuthModule =
    authModule ??
    (needsDefaultAuthModule
      ? createAuthModule({
          env,
          logger,
          getDatabaseConnection: getDatabaseConnection ?? (() => null),
          getRedisSecurityClient: getRedisSecurityClient ?? (() => null),
          ...(notificationPort !== undefined ? { notificationPort } : {}),
          ...(sessionPolicyProvider !== undefined ? { sessionPolicyProvider } : {}),
        })
      : undefined);

  const resolvedAuthRouter = authRouter ?? resolvedAuthModule?.authRouter;

  const needsDefaultRbacModule =
    rbacModule === undefined &&
    (rolesRouter === undefined || permissionsRouter === undefined || usersRouter === undefined);

  const resolvedRbacModule =
    rbacModule ??
    (needsDefaultRbacModule && resolvedAuthModule !== undefined
      ? createRbacModule({
          env,
          logger,
          getDatabaseConnection: getDatabaseConnection ?? (() => null),
          getRedisSecurityClient: getRedisSecurityClient ?? (() => null),
          authenticate: resolvedAuthModule.authenticate,
          sessionRepository: resolvedAuthModule.sessionRepository,
          authAuditRepository: resolvedAuthModule.authAuditRepository,
          passwordHasher: resolvedAuthModule.passwordHasher,
        })
      : undefined);

  const resolvedAuditModule =
    auditModule ??
    (auditRouter === undefined &&
    resolvedAuthModule !== undefined &&
    resolvedRbacModule !== undefined
      ? createAuditModule({
          logger,
          getDatabaseConnection: getDatabaseConnection ?? (() => null),
          authenticate: resolvedAuthModule.authenticate,
          requirePermission: resolvedRbacModule.requirePermission,
          applyDataScope: resolvedRbacModule.applyDataScope,
        })
      : undefined);

  const resolvedAnalyticsModule =
    analyticsModule ??
    (analyticsRouter === undefined &&
    resolvedAuthModule !== undefined &&
    resolvedRbacModule !== undefined
      ? createAnalyticsModule({
          logger,
          getDatabaseConnection: getDatabaseConnection ?? (() => null),
          authenticate: resolvedAuthModule.authenticate,
          requirePermission: resolvedRbacModule.requirePermission,
          applyDataScope: resolvedRbacModule.applyDataScope,
        })
      : undefined);

  const resolvedMastersModule =
    mastersModule ??
    (mastersRouter === undefined &&
    resolvedAuthModule !== undefined &&
    resolvedRbacModule !== undefined
      ? createMastersModule({
          logger,
          getDatabaseConnection: getDatabaseConnection ?? (() => null),
          authAuditRepository: resolvedAuthModule.authAuditRepository,
          authenticate: resolvedAuthModule.authenticate,
          requirePermission: resolvedRbacModule.requirePermission,
          applyDataScope: resolvedRbacModule.applyDataScope,
        })
      : undefined);

  const resolvedUploadsModule =
    uploadsModule ??
    (uploadsRouter === undefined &&
    resolvedAuthModule !== undefined &&
    resolvedRbacModule !== undefined
      ? createUploadsModule({
          env,
          logger,
          getDatabaseConnection: getDatabaseConnection ?? (() => null),
          authAuditRepository: resolvedAuthModule.authAuditRepository,
          authenticate: resolvedAuthModule.authenticate,
          requirePermission: resolvedRbacModule.requirePermission,
          applyDataScope: resolvedRbacModule.applyDataScope,
        })
      : undefined);

  const apiV1Router = createApiV1Router({
    healthRouter,
    ...(resolvedAuthRouter !== undefined ? { authRouter: resolvedAuthRouter } : {}),
    ...((rolesRouter ?? resolvedRbacModule?.rolesRouter) !== undefined
      ? { rolesRouter: rolesRouter ?? resolvedRbacModule?.rolesRouter }
      : {}),
    ...((permissionsRouter ?? resolvedRbacModule?.permissionsRouter) !== undefined
      ? { permissionsRouter: permissionsRouter ?? resolvedRbacModule?.permissionsRouter }
      : {}),
    ...((usersRouter ?? resolvedRbacModule?.usersRouter) !== undefined
      ? { usersRouter: usersRouter ?? resolvedRbacModule?.usersRouter }
      : {}),
    ...((auditRouter ?? resolvedAuditModule?.auditRouter) !== undefined
      ? { auditRouter: auditRouter ?? resolvedAuditModule?.auditRouter }
      : {}),
    ...((analyticsRouter ?? resolvedAnalyticsModule?.analyticsRouter) !== undefined
      ? { analyticsRouter: analyticsRouter ?? resolvedAnalyticsModule?.analyticsRouter }
      : {}),
    ...((mastersRouter ?? resolvedMastersModule?.mastersRouter) !== undefined
      ? { mastersRouter: mastersRouter ?? resolvedMastersModule?.mastersRouter }
      : {}),
    ...((uploadsRouter ?? resolvedUploadsModule?.uploadsRouter) !== undefined
      ? { uploadsRouter: uploadsRouter ?? resolvedUploadsModule?.uploadsRouter }
      : {}),
  });
  app.use('/api/v1', apiV1Router);

  // 9. Canonical 404 handler
  app.use(notFoundHandler);

  // 10. Canonical API-04 error handler
  app.use(createErrorHandler(logger));

  return app;
}

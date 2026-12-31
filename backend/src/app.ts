import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { AppLogger } from './config/logger.js';
import { buildCorsOptions, buildHelmetOptions, parseTrustProxy } from './config/security.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createRequestLoggerMiddleware } from './middleware/requestLogger.js';
import { createHealthRouter, type HealthRouterDependencies } from './routes/health.routes.js';
import { createApiV1Router } from './routes/index.js';
import type { EnvConfig } from './types/env.js';

export interface CreateAppDependencies extends HealthRouterDependencies {
  env: EnvConfig;
  logger: AppLogger;
}

export function createApp(deps: CreateAppDependencies): Express {
  const {
    env,
    logger,
    getDatabaseHealth,
    getRedisSecurityHealth,
    getRedisQueueHealth,
    getUptimeSeconds,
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

  // 6. Safe JSON and URL-encoded body parsers with size limits
  app.use(express.json({ limit: env.REQUEST_BODY_LIMIT, strict: true }));
  app.use(express.urlencoded({ extended: false, limit: env.REQUEST_BODY_LIMIT }));

  // 7. Root health routes (/health, /health/live, /health/ready)
  const healthRouter = createHealthRouter({
    getDatabaseHealth,
    getRedisSecurityHealth,
    getRedisQueueHealth,
    ...(getUptimeSeconds !== undefined ? { getUptimeSeconds } : {}),
  });
  app.use('/health', healthRouter);

  // 8. Centralized API v1 router (/api/v1 and /api/v1/health/*)
  const apiV1Router = createApiV1Router({ healthRouter });
  app.use('/api/v1', apiV1Router);

  // 9. Canonical 404 handler
  app.use(notFoundHandler);

  // 10. Canonical API-04 error handler
  app.use(createErrorHandler(logger));

  return app;
}

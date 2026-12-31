import { Router, type Request, type Response } from 'express';
import { asyncHandler } from '../shared/asyncHandler.js';
import { ErrorCode } from '../shared/errors.js';
import { sendError, sendSuccess } from '../shared/httpResponse.js';
import type {
  CombinedHealthData,
  DependencyHealth,
  HealthDependencies,
  LiveHealthData,
  ReadyHealthData,
} from '../types/health.js';

export interface HealthRouterDependencies {
  getDatabaseHealth: () => Promise<DependencyHealth>;
  getRedisSecurityHealth: () => Promise<DependencyHealth>;
  getRedisQueueHealth: () => Promise<DependencyHealth>;
  getUptimeSeconds?: () => number;
}

function getRequestId(req: Request): string {
  return typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';
}

function sanitizeDependencyHealth(health: DependencyHealth): DependencyHealth {
  const latencyMs =
    typeof health.latencyMs === 'number' &&
    Number.isFinite(health.latencyMs) &&
    health.latencyMs >= 0
      ? health.latencyMs
      : undefined;

  if (health.status === 'up') {
    return latencyMs !== undefined ? { status: 'up', latencyMs } : { status: 'up' };
  }

  return latencyMs !== undefined
    ? { status: 'down', latencyMs, message: 'Unavailable' }
    : { status: 'down', message: 'Unavailable' };
}

async function probeDependency(check: () => Promise<DependencyHealth>): Promise<DependencyHealth> {
  try {
    const result = await check();
    return sanitizeDependencyHealth(result);
  } catch {
    return { status: 'down', message: 'Unavailable' };
  }
}

async function collectDependencyHealth(
  deps: HealthRouterDependencies,
): Promise<HealthDependencies> {
  const [database, redisSecurity, redisQueue] = await Promise.all([
    probeDependency(deps.getDatabaseHealth),
    probeDependency(deps.getRedisSecurityHealth),
    probeDependency(deps.getRedisQueueHealth),
  ]);

  return {
    database,
    redisSecurity,
    redisQueue,
  };
}

function areAllDependenciesUp(dependencies: HealthDependencies): boolean {
  return (
    dependencies.database.status === 'up' &&
    dependencies.redisSecurity.status === 'up' &&
    dependencies.redisQueue.status === 'up'
  );
}

export function createHealthRouter(deps: HealthRouterDependencies): Router {
  const router = Router();
  const getUptimeSeconds = deps.getUptimeSeconds ?? (() => Math.floor(process.uptime()));

  router.get('/live', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const data: LiveHealthData = {
      status: 'live',
      application: 'up',
      uptimeSeconds: getUptimeSeconds(),
      timestamp: new Date().toISOString(),
    };
    sendSuccess(res, 200, data, getRequestId(req));
  });

  router.get(
    '/ready',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const requestId = getRequestId(req);
      const dependencies = await collectDependencyHealth(deps);
      const timestamp = new Date().toISOString();

      if (areAllDependenciesUp(dependencies)) {
        const data: ReadyHealthData = {
          status: 'ready',
          application: 'up',
          dependencies,
          timestamp,
        };
        sendSuccess(res, 200, data, requestId);
        return;
      }

      const data: ReadyHealthData = {
        status: 'not_ready',
        application: 'up',
        dependencies,
        timestamp,
      };
      sendError(
        res,
        503,
        ErrorCode.SERVICE_UNAVAILABLE,
        'Required dependencies are unavailable',
        requestId,
        [],
        data,
      );
    }),
  );

  router.get(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const requestId = getRequestId(req);
      const dependencies = await collectDependencyHealth(deps);
      const timestamp = new Date().toISOString();

      if (areAllDependenciesUp(dependencies)) {
        const data: CombinedHealthData = {
          status: 'healthy',
          application: 'up',
          dependencies,
          timestamp,
        };
        sendSuccess(res, 200, data, requestId);
        return;
      }

      const data: CombinedHealthData = {
        status: 'degraded',
        application: 'up',
        dependencies,
        timestamp,
      };
      sendError(
        res,
        503,
        ErrorCode.SERVICE_UNAVAILABLE,
        'One or more required dependencies are degraded or unavailable',
        requestId,
        [],
        data,
      );
    }),
  );

  return router;
}

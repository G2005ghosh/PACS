import { Router, type Request, type Response } from 'express';
import { sendSuccess } from '../shared/httpResponse.js';

export interface ApiV1RouterDependencies {
  healthRouter: Router;
  authRouter?: Router;
  rolesRouter?: Router;
  permissionsRouter?: Router;
  usersRouter?: Router;
  auditRouter?: Router;
  analyticsRouter?: Router;
  mastersRouter?: Router;
  uploadsRouter?: Router;
}

export function createApiV1Router(deps: ApiV1RouterDependencies): Router {
  const router = Router();

  router.get('/', (req: Request, res: Response) => {
    const requestId =
      typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';

    sendSuccess(
      res,
      200,
      {
        service: 'bfms-pacs-api',
        version: 'v1',
        phase: 'foundation',
      },
      requestId,
    );
  });

  router.use('/health', deps.healthRouter);

  if (deps.authRouter !== undefined) {
    router.use('/auth', deps.authRouter);
  }

  if (deps.rolesRouter !== undefined) {
    router.use('/roles', deps.rolesRouter);
  }

  if (deps.permissionsRouter !== undefined) {
    router.use('/permissions', deps.permissionsRouter);
  }

  if (deps.usersRouter !== undefined) {
    router.use('/users', deps.usersRouter);
  }

  if (deps.auditRouter !== undefined) {
    router.use('/audit-logs', deps.auditRouter);
  }

  if (deps.analyticsRouter !== undefined) {
    router.use('/analytics', deps.analyticsRouter);
  }

  if (deps.mastersRouter !== undefined) {
    router.use('/masters', deps.mastersRouter);
  }

  if (deps.uploadsRouter !== undefined) {
    router.use('/uploads', deps.uploadsRouter);
  }

  return router;
}

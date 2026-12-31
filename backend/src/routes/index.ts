import { Router, type Request, type Response } from 'express';
import { sendSuccess } from '../shared/httpResponse.js';

export interface ApiV1RouterDependencies {
  healthRouter: Router;
  authRouter?: Router;
  rolesRouter?: Router;
  permissionsRouter?: Router;
  usersRouter?: Router;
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

  return router;
}

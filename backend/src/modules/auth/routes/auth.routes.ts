import { Router, type RequestHandler } from 'express';
import { validateRequest } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../shared/asyncHandler.js';
import type { AuthController } from '../controllers/auth.controller.js';
import type { AuthRateLimiter } from '../security/rateLimiter.js';
import {
  changePasswordBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  logoutBodySchema,
  resetPasswordBodySchema,
  sessionParamsSchema,
} from '../validators/auth.schemas.js';

export interface CreateAuthRouterDeps {
  controller: AuthController;
  authenticate: RequestHandler;
  csrfMiddleware: RequestHandler;
  rateLimiter: Pick<
    AuthRateLimiter,
    'loginMiddleware' | 'refreshMiddleware' | 'forgotPasswordMiddleware' | 'passwordResetMiddleware'
  >;
}

export function createAuthRouter(deps: CreateAuthRouterDeps): Router {
  const { controller, authenticate, csrfMiddleware, rateLimiter } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get('/csrf', (req, res) => {
    controller.getCsrf(req, res);
  });

  router.post(
    '/login',
    csrfMiddleware,
    rateLimiter.loginMiddleware,
    validateRequest({ body: loginBodySchema }),
    asyncHandler((req, res) => controller.login(req, res)),
  );

  router.post(
    '/refresh',
    csrfMiddleware,
    rateLimiter.refreshMiddleware,
    asyncHandler((req, res) => controller.refresh(req, res)),
  );

  router.post(
    '/logout',
    csrfMiddleware,
    validateRequest({ body: logoutBodySchema }),
    asyncHandler((req, res) => controller.logout(req, res)),
  );

  router.get(
    '/me',
    authenticate,
    asyncHandler((req, res) => controller.getMe(req, res)),
  );

  router.get('/verify', authenticate, (req, res) => {
    controller.verify(req, res);
  });

  router.get(
    '/sessions',
    authenticate,
    asyncHandler((req, res) => controller.listSessions(req, res)),
  );

  router.get(
    '/sessions/current',
    authenticate,
    asyncHandler((req, res) => controller.getCurrentSession(req, res)),
  );

  router.delete(
    '/sessions/:sid',
    authenticate,
    validateRequest({ params: sessionParamsSchema }),
    asyncHandler((req, res) => controller.revokeSession(req, res)),
  );

  router.post(
    '/password/change',
    authenticate,
    validateRequest({ body: changePasswordBodySchema }),
    asyncHandler((req, res) => controller.changePassword(req, res)),
  );

  router.post(
    '/forgot-password',
    rateLimiter.forgotPasswordMiddleware,
    validateRequest({ body: forgotPasswordBodySchema }),
    asyncHandler((req, res) => controller.forgotPassword(req, res)),
  );

  router.post(
    '/password/forgot',
    rateLimiter.forgotPasswordMiddleware,
    validateRequest({ body: forgotPasswordBodySchema }),
    asyncHandler((req, res) => controller.forgotPassword(req, res)),
  );

  router.post(
    '/password/reset',
    csrfMiddleware,
    rateLimiter.passwordResetMiddleware,
    validateRequest({ body: resetPasswordBodySchema }),
    asyncHandler((req, res) => controller.resetPassword(req, res)),
  );

  return router;
}

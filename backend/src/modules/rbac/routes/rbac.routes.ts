import { Router, type RequestHandler } from 'express';
import {
  checkSessionActive,
  checkTokenVersion,
  type RequirePermissionMiddleware,
} from '../../../middleware/requirePermission.js';
import { validateRequest } from '../../../middleware/validate.js';
import { asyncHandler } from '../../../shared/asyncHandler.js';
import type { ApplyDataScopeOptions } from '../../../types/rbac.js';
import type { RbacController } from '../controllers/rbac.controller.js';
import {
  createRoleBodySchema,
  createUserBodySchema,
  listPermissionsQuerySchema,
  listRolesQuerySchema,
  listUsersQuerySchema,
  objectIdParamsSchema,
  updateRoleBodySchema,
  updateUserRbacBodySchema,
  updateUserStatusBodySchema,
} from '../validators/rbac.schemas.js';

export interface CreateRbacRoutersDeps {
  controller: RbacController;
  authenticate: RequestHandler;
  requirePermission: RequirePermissionMiddleware['requirePermission'];
  applyDataScope: (options?: ApplyDataScopeOptions) => RequestHandler;
}

export function createPermissionsRouter(deps: CreateRbacRoutersDeps): Router {
  const { controller, authenticate, requirePermission } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get(
    '/',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('roles:configure'),
    validateRequest({ query: listPermissionsQuerySchema }),
    asyncHandler((req, res) => controller.listPermissions(req, res)),
  );

  return router;
}

export function createRolesRouter(deps: CreateRbacRoutersDeps): Router {
  const { controller, authenticate, requirePermission, applyDataScope } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get(
    '/',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('roles:configure'),
    applyDataScope({ resource: 'roles' }),
    validateRequest({ query: listRolesQuerySchema }),
    asyncHandler((req, res) => controller.listRoles(req, res)),
  );

  router.get(
    '/:id',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('roles:configure'),
    applyDataScope({ resource: 'roles' }),
    validateRequest({ params: objectIdParamsSchema }),
    asyncHandler((req, res) => controller.getRoleById(req, res)),
  );

  router.post(
    '/',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('roles:configure'),
    applyDataScope({ resource: 'roles' }),
    validateRequest({ body: createRoleBodySchema }),
    asyncHandler((req, res) => controller.createRole(req, res)),
  );

  router.patch(
    '/:id',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('roles:configure'),
    applyDataScope({ resource: 'roles' }),
    validateRequest({ params: objectIdParamsSchema, body: updateRoleBodySchema }),
    asyncHandler((req, res) => controller.updateRole(req, res)),
  );

  return router;
}

export function createUsersRouter(deps: CreateRbacRoutersDeps): Router {
  const { controller, authenticate, requirePermission, applyDataScope } = deps;
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.get(
    '/',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('users:view'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ query: listUsersQuerySchema }),
    asyncHandler((req, res) => controller.listUsers(req, res)),
  );

  router.post(
    '/',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('users:create'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ body: createUserBodySchema }),
    asyncHandler((req, res) => controller.createUser(req, res)),
  );

  router.get(
    '/:id',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('users:view'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ params: objectIdParamsSchema }),
    asyncHandler((req, res) => controller.getUserById(req, res)),
  );

  router.patch(
    '/:id',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('users:update'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ params: objectIdParamsSchema, body: updateUserRbacBodySchema }),
    asyncHandler((req, res) => controller.updateUserRoleAndScope(req, res)),
  );

  router.patch(
    '/:id/status',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('users:change_status'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ params: objectIdParamsSchema, body: updateUserStatusBodySchema }),
    asyncHandler((req, res) => controller.updateUserStatus(req, res)),
  );

  router.delete(
    '/:id',
    authenticate,
    checkSessionActive,
    checkTokenVersion,
    requirePermission('users:change_status'),
    applyDataScope({ resource: 'users' }),
    validateRequest({ params: objectIdParamsSchema }),
    asyncHandler((req, res) => controller.deleteUser(req, res)),
  );

  return router;
}

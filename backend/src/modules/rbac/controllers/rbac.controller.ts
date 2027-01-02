import type { Request, Response } from 'express';
import { ErrorCode, ForbiddenError, UnauthorizedError } from '../../../shared/errors.js';
import { sendSuccess } from '../../../shared/httpResponse.js';
import { extractClientIp } from '../../auth/security/rateLimiter.js';
import type { RbacAdminActorContext, RbacAdminService } from '../services/rbacAdmin.service.js';
import type { UserManagementService } from '../services/userManagement.service.js';
import type {
  CreateRoleBodyInput,
  CreateUserBodyInput,
  ListPermissionsQueryInput,
  ListRolesQueryInput,
  ListUsersQueryInput,
  ObjectIdParamsInput,
  UpdateRoleBodyInput,
  UpdateUserRbacBodyInput,
  UpdateUserStatusBodyInput,
} from '../validators/rbac.schemas.js';

export interface RbacControllerDeps {
  rbacAdminService: RbacAdminService;
  userManagementService?: UserManagementService;
}

export interface RbacController {
  listPermissions(req: Request, res: Response): Promise<void>;
  listRoles(req: Request, res: Response): Promise<void>;
  getRoleById(req: Request, res: Response): Promise<void>;
  createRole(req: Request, res: Response): Promise<void>;
  updateRole(req: Request, res: Response): Promise<void>;
  listUsers(req: Request, res: Response): Promise<void>;
  getUserById(req: Request, res: Response): Promise<void>;
  createUser(req: Request, res: Response): Promise<void>;
  updateUserRoleAndScope(req: Request, res: Response): Promise<void>;
  updateUserStatus(req: Request, res: Response): Promise<void>;
  deleteUser(req: Request, res: Response): Promise<void>;
}

function getRequestMetadata(req: Request): {
  requestId: string;
  ipAddress: string;
  userAgent: string;
} {
  const requestId =
    typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';
  const ipAddress = extractClientIp(req);
  const rawUserAgent = req.headers['user-agent'];
  const userAgent =
    typeof rawUserAgent === 'string' && rawUserAgent.trim().length > 0
      ? rawUserAgent.slice(0, 512)
      : 'unknown';

  return { requestId, ipAddress, userAgent };
}

function requireActorContext(req: Request): RbacAdminActorContext {
  if (req.auth === undefined) {
    throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  }
  if (req.rbac === undefined || req.scopeContext === undefined || req.scopeFilter === undefined) {
    throw new ForbiddenError('Authorization context is missing', ErrorCode.FORBIDDEN);
  }

  return {
    actor: req.auth,
    actorRbac: req.rbac,
    actorScope: req.scopeContext,
    scopeFilter: req.scopeFilter,
    requestContext: getRequestMetadata(req),
  };
}

function setVersionETag(res: Response, version: number): void {
  res.setHeader('ETag', `"v${version}"`);
}

export function createRbacController(deps: RbacControllerDeps): RbacController {
  const { rbacAdminService, userManagementService } = deps;

  return {
    async listPermissions(req: Request, res: Response): Promise<void> {
      const { requestId } = getRequestMetadata(req);
      if (req.auth === undefined) {
        throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
      }
      if (req.rbac === undefined) {
        throw new ForbiddenError('Authorization context is missing', ErrorCode.FORBIDDEN);
      }

      const query = (req.validatedQuery ?? req.query ?? {}) as ListPermissionsQueryInput;
      const permissions = await rbacAdminService.listPermissions(query);
      sendSuccess(res, 200, { permissions }, requestId);
    },

    async listRoles(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as ListRolesQueryInput;
      const result = await rbacAdminService.listRoles(ctx, query);
      sendSuccess(res, 200, { roles: result.roles }, ctx.requestContext.requestId, result.meta);
    },

    async getRoleById(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const params = req.params as unknown as ObjectIdParamsInput;
      const role = await rbacAdminService.getRoleById(ctx, params.id);
      setVersionETag(res, role.version);
      sendSuccess(res, 200, { role }, ctx.requestContext.requestId);
    },

    async createRole(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const body = req.body as CreateRoleBodyInput;
      const role = await rbacAdminService.createRole({
        ...ctx,
        body,
      });
      setVersionETag(res, role.version);
      sendSuccess(res, 201, { role }, ctx.requestContext.requestId);
    },

    async updateRole(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const params = req.params as unknown as ObjectIdParamsInput;
      const body = req.body as UpdateRoleBodyInput & { code?: unknown };
      const role = await rbacAdminService.updateRole({
        ...ctx,
        roleId: params.id,
        body,
        ifMatchHeader: req.headers['if-match'],
      });
      setVersionETag(res, role.version);
      sendSuccess(res, 200, { role }, ctx.requestContext.requestId);
    },

    async listUsers(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const query = (req.validatedQuery ?? req.query ?? {}) as ListUsersQueryInput;
      const result = await rbacAdminService.listUsers(ctx, query);
      sendSuccess(res, 200, { users: result.users }, ctx.requestContext.requestId, result.meta);
    },

    async getUserById(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const params = req.params as unknown as ObjectIdParamsInput;
      const user = await rbacAdminService.getUserById(ctx, params.id);
      setVersionETag(res, user.version);
      sendSuccess(res, 200, { user }, ctx.requestContext.requestId);
    },

    async createUser(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      if (userManagementService === undefined) {
        throw new ForbiddenError('User creation service is not configured', ErrorCode.FORBIDDEN);
      }
      const body = req.body as CreateUserBodyInput;
      const user = await userManagementService.createUser({
        ...ctx,
        body,
      });
      setVersionETag(res, user.version);
      sendSuccess(res, 201, { user }, ctx.requestContext.requestId);
    },

    async updateUserRoleAndScope(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      const params = req.params as unknown as ObjectIdParamsInput;
      const body = req.body as UpdateUserRbacBodyInput & { status?: unknown; roleId?: unknown };
      const user = await rbacAdminService.updateUserRoleAndScope({
        ...ctx,
        targetUserId: params.id,
        body,
        ifMatchHeader: req.headers['if-match'],
      });
      setVersionETag(res, user.version);
      sendSuccess(res, 200, { user }, ctx.requestContext.requestId);
    },

    async updateUserStatus(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      if (userManagementService === undefined) {
        throw new ForbiddenError('User status service is not configured', ErrorCode.FORBIDDEN);
      }
      const params = req.params as unknown as ObjectIdParamsInput;
      const body = req.body as UpdateUserStatusBodyInput;
      const user = await userManagementService.updateUserStatus({
        ...ctx,
        targetUserId: params.id,
        body,
        ifMatchHeader: req.headers['if-match'],
      });
      setVersionETag(res, user.version);
      sendSuccess(res, 200, { user }, ctx.requestContext.requestId);
    },

    async deleteUser(req: Request, res: Response): Promise<void> {
      const ctx = requireActorContext(req);
      if (userManagementService === undefined) {
        throw new ForbiddenError('User deletion service is not configured', ErrorCode.FORBIDDEN);
      }
      const params = req.params as unknown as ObjectIdParamsInput;
      const result = await userManagementService.deleteUser({
        ...ctx,
        targetUserId: params.id,
        ifMatchHeader: req.headers['if-match'],
      });
      sendSuccess(res, 200, result, ctx.requestContext.requestId);
    },
  };
}

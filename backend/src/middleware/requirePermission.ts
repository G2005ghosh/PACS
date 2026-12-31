import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppLogger } from '../config/logger.js';
import type {
  AppendAuthAuditInput,
  AuthAuditRepository,
} from '../modules/auth/repositories/authAudit.repository.js';
import { extractClientIp } from '../modules/auth/security/rateLimiter.js';
import { isKnownPermissionCode, RBAC_AUDIT_ACTIONS } from '../modules/rbac/constants.js';
import type { PermissionCheckMode, RbacService } from '../modules/rbac/services/rbac.service.js';
import {
  ErrorCode,
  ForbiddenError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../shared/errors.js';
import type { AuthenticatedPrincipal } from '../types/auth.js';
import type { PermissionCode } from '../types/rbac.js';
import { redactSecretsInText, sanitizeErrorForLog } from '../utils/redact.js';

export interface RbacAuditRecorder {
  record(event: AppendAuthAuditInput): Promise<void>;
}

export interface RequirePermissionMiddlewareDeps {
  rbacService: Pick<RbacService, 'authorize'>;
  logger: AppLogger;
  authAuditRepository?: Pick<AuthAuditRepository, 'append'>;
  auditRecorder?: RbacAuditRecorder;
}

export interface RequirePermissionMiddleware {
  requirePermission(permissions: PermissionCode | readonly PermissionCode[]): RequestHandler;
  requireAnyPermission(permissions: readonly PermissionCode[]): RequestHandler;
}

function isActiveAuthenticatedPrincipal(
  auth: AuthenticatedPrincipal | undefined,
): auth is AuthenticatedPrincipal {
  return (
    auth !== undefined &&
    typeof auth.sessionId === 'string' &&
    auth.sessionId.trim().length > 0 &&
    auth.status === 'ACTIVE'
  );
}

function hasValidTokenVersion(
  auth: AuthenticatedPrincipal | undefined,
): auth is AuthenticatedPrincipal {
  return auth !== undefined && Number.isInteger(auth.tokenVersion) && auth.tokenVersion >= 1;
}

export const checkSessionActive: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!isActiveAuthenticatedPrincipal(req.auth)) {
    next(
      new UnauthorizedError(
        'Active authenticated session required',
        ErrorCode.AUTH_SESSION_EXPIRED,
      ),
    );
    return;
  }
  next();
};

export const checkTokenVersion: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!hasValidTokenVersion(req.auth)) {
    next(
      new UnauthorizedError('Valid session token version required', ErrorCode.AUTH_SESSION_EXPIRED),
    );
    return;
  }
  next();
};

function getRequestAuditMetadata(req: Request): {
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

async function emitAccessDeniedAuditBestEffort(
  deps: RequirePermissionMiddlewareDeps,
  req: Request,
  principal: AuthenticatedPrincipal,
  reason: string,
): Promise<void> {
  const context = getRequestAuditMetadata(req);
  const safeReason = redactSecretsInText(reason).slice(0, 500);
  const event: AppendAuthAuditInput = {
    actorUserId: principal.userId,
    actorLoginId: principal.loginId,
    actorRole: principal.roleCode,
    action: RBAC_AUDIT_ACTIONS.ACCESS_DENIED,
    module: 'rbac',
    recordRef: 'Permission',
    districtId: principal.scope.districtId,
    societyId: principal.scope.societyId,
    pacsId: principal.scope.pacsId,
    outcome: 'DENIED',
    severity: 'MEDIUM',
    reason: safeReason,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    requestId: context.requestId,
  };

  try {
    if (deps.auditRecorder !== undefined) {
      await deps.auditRecorder.record(event);
      return;
    }
    if (deps.authAuditRepository !== undefined) {
      await deps.authAuditRepository.append(event);
    }
  } catch (err) {
    deps.logger.warn(
      {
        requestId: context.requestId,
        action: RBAC_AUDIT_ACTIONS.ACCESS_DENIED,
        module: 'rbac',
        err: sanitizeErrorForLog(err),
      },
      'Failed to append RBAC access denied audit event',
    );
  }
}

export function createRequirePermissionMiddleware(
  deps: RequirePermissionMiddlewareDeps,
): RequirePermissionMiddleware {
  function buildMiddleware(
    permissions: PermissionCode | readonly PermissionCode[],
    mode: PermissionCheckMode,
  ): RequestHandler {
    const rawList: readonly unknown[] = Array.isArray(permissions) ? permissions : [permissions];

    return (req: Request, _res: Response, next: NextFunction): void => {
      const principal = req.auth;
      if (!isActiveAuthenticatedPrincipal(principal) || !hasValidTokenVersion(principal)) {
        next(new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED));
        return;
      }

      if (rawList.length === 0) {
        void emitAccessDeniedAuditBestEffort(
          deps,
          req,
          principal,
          'empty_required_permissions',
        ).finally(() => {
          next(new ForbiddenError('Insufficient permissions', ErrorCode.FORBIDDEN));
        });
        return;
      }

      const validatedPermissions: PermissionCode[] = [];
      for (const entry of rawList) {
        if (typeof entry !== 'string' || !isKnownPermissionCode(entry)) {
          void emitAccessDeniedAuditBestEffort(
            deps,
            req,
            principal,
            'unknown_or_wildcard_permission',
          ).finally(() => {
            next(new ForbiddenError('Insufficient permissions', ErrorCode.FORBIDDEN));
          });
          return;
        }
        validatedPermissions.push(entry);
      }

      void deps.rbacService
        .authorize(principal, validatedPermissions, mode)
        .then((rbacContext) => {
          req.rbac = rbacContext;
          next();
        })
        .catch((err: unknown) => {
          if (err instanceof ForbiddenError) {
            const denialReason = `${
              mode === 'ALL' ? 'missing_all_permissions' : 'missing_any_permission'
            }:${validatedPermissions.join(',')}`;
            void emitAccessDeniedAuditBestEffort(deps, req, principal, denialReason).finally(() => {
              next(err);
            });
            return;
          }

          if (err instanceof ServiceUnavailableError) {
            next(err);
            return;
          }

          deps.logger.error(
            {
              requestId:
                typeof req.requestId === 'string' && req.requestId.length > 0
                  ? req.requestId
                  : 'unknown',
              err: sanitizeErrorForLog(err),
            },
            'Unexpected RBAC authorization failure; failing closed',
          );
          next(
            new ServiceUnavailableError(
              'Authorization service is unavailable',
              ErrorCode.SERVICE_UNAVAILABLE,
            ),
          );
        });
    };
  }

  return {
    requirePermission(permissions: PermissionCode | readonly PermissionCode[]): RequestHandler {
      return buildMiddleware(permissions, 'ALL');
    },
    requireAnyPermission(permissions: readonly PermissionCode[]): RequestHandler {
      return buildMiddleware(permissions, 'ANY');
    },
  };
}

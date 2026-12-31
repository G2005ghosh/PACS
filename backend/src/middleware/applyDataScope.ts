import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppLogger } from '../config/logger.js';
import { extractClientIp } from '../modules/auth/security/rateLimiter.js';
import { RBAC_AUDIT_ACTIONS } from '../modules/rbac/constants.js';
import type { ScopeService } from '../modules/rbac/scope/scopeService.js';
import {
  AppError,
  ErrorCode,
  ForbiddenError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../shared/errors.js';
import type { AuditOutcome, AuditSeverity, AuthenticatedPrincipal } from '../types/auth.js';
import type { ApplyDataScopeOptions } from '../types/rbac.js';
import { sanitizeErrorForLog } from '../utils/redact.js';

export interface ScopeMiddlewareAuditEvent {
  action: string;
  module: string;
  actorUserId?: string | null;
  actorLoginId?: string | null;
  actorRole?: string;
  recordRef?: string | null;
  recordId?: string | null;
  districtId?: string | null;
  societyId?: string | null;
  pacsId?: string | null;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  reason?: string | null;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface ScopeAuditRecorder {
  record(event: ScopeMiddlewareAuditEvent): Promise<void>;
}

export interface ApplyDataScopeDeps {
  scopeService: Pick<ScopeService, 'resolveAndBuildFilter'>;
  logger: AppLogger;
  auditRecorder?: ScopeAuditRecorder;
}

function getRequestAuditContext(req: Request): {
  ipAddress: string;
  userAgent: string;
  requestId: string;
} {
  const requestId =
    typeof req.requestId === 'string' && req.requestId.length > 0 ? req.requestId : 'unknown';
  const ipAddress = extractClientIp(req);
  const rawUserAgent = req.headers['user-agent'];
  const userAgent =
    typeof rawUserAgent === 'string' && rawUserAgent.trim().length > 0
      ? rawUserAgent.slice(0, 512)
      : 'unknown';

  return { ipAddress, userAgent, requestId };
}

async function emitScopeDeniedAuditBestEffort(
  deps: ApplyDataScopeDeps,
  req: Request,
  principal: AuthenticatedPrincipal,
  error: ForbiddenError,
  resource: string,
): Promise<void> {
  if (deps.auditRecorder === undefined) {
    return;
  }

  const context = getRequestAuditContext(req);
  try {
    await deps.auditRecorder.record({
      action: RBAC_AUDIT_ACTIONS.ACCESS_DENIED,
      module: 'scope',
      actorUserId: principal.userId,
      actorLoginId: principal.loginId,
      actorRole: principal.roleCode,
      recordRef: resource,
      recordId: null,
      districtId: principal.scope.districtId,
      societyId: principal.scope.societyId,
      pacsId: principal.scope.pacsId,
      outcome: 'DENIED',
      severity: 'MEDIUM',
      reason:
        error.code === ErrorCode.SCOPE_EMPTY_DENIED
          ? `scope_empty_denied:${resource}`
          : `scope_denied:${error.message}`,
      ...context,
    });
  } catch (auditErr) {
    deps.logger.warn(
      {
        requestId: context.requestId,
        userId: principal.userId,
        resource,
        err: sanitizeErrorForLog(auditErr),
      },
      'Failed to record data-scope ACCESS_DENIED audit event',
    );
  }
}

async function applyDataScopeToRequest(
  req: Request,
  deps: ApplyDataScopeDeps,
  options?: ApplyDataScopeOptions,
): Promise<void> {
  const principal = req.auth;
  if (
    principal === undefined ||
    principal === null ||
    principal.status !== 'ACTIVE' ||
    typeof principal.sessionId !== 'string' ||
    principal.sessionId.length === 0
  ) {
    throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  }

  const resource = options?.resource ?? 'default';

  try {
    const { scopeContext, scopeFilter } = await deps.scopeService.resolveAndBuildFilter(
      principal,
      resource,
    );
    req.scopeContext = scopeContext;
    req.scopeFilter = scopeFilter;
  } catch (err) {
    if (err instanceof ForbiddenError) {
      await emitScopeDeniedAuditBestEffort(deps, req, principal, err, resource);
      throw err;
    }
    if (err instanceof ServiceUnavailableError) {
      throw err;
    }
    if (err instanceof AppError) {
      throw err;
    }
    deps.logger.error(
      {
        requestId: typeof req.requestId === 'string' ? req.requestId : 'unknown',
        userId: principal.userId,
        resource,
        err: sanitizeErrorForLog(err),
      },
      'Unexpected failure during data-scope resolution; failing closed',
    );
    throw new ServiceUnavailableError(
      'Data-scope authorization service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }
}

export function applyDataScope(
  deps: ApplyDataScopeDeps,
  options?: ApplyDataScopeOptions,
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    void applyDataScopeToRequest(req, deps, options).then(
      () => next(),
      (err: unknown) => next(err),
    );
  };
}

export function createApplyDataScopeMiddleware(
  deps: ApplyDataScopeDeps,
): (options?: ApplyDataScopeOptions) => RequestHandler {
  return (options?: ApplyDataScopeOptions): RequestHandler => applyDataScope(deps, options);
}

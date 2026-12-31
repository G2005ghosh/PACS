import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppLogger } from '../config/logger.js';
import { AUDIT_ACTIONS, SESSION_REVOKE_REASONS } from '../modules/auth/constants.js';
import type { JwtTokenService } from '../modules/auth/crypto/jwt.js';
import type { SessionPolicyProvider } from '../modules/auth/ports/sessionPolicy.port.js';
import type { JtiDenylist } from '../modules/auth/security/jtiDenylist.js';
import { extractClientIp } from '../modules/auth/security/rateLimiter.js';
import { ErrorCode, ServiceUnavailableError, UnauthorizedError } from '../shared/errors.js';
import type {
  AuditAction,
  AuditOutcome,
  AuditSeverity,
  AuthenticatedPrincipal,
  OfficialRole,
  SessionRevokeReason,
  UserScope,
  UserStatus,
} from '../types/auth.js';
import { sanitizeErrorForLog } from '../utils/redact.js';

const DEFAULT_ACTIVITY_REFRESH_INTERVAL_MS = 60 * 1000;

export interface AuthSessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
  lastActivityAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
}

export interface AuthUserRecord {
  id: string;
  loginId: string;
  fullName: string;
  roleId: string;
  roleCode: OfficialRole;
  allowPermissions: readonly string[];
  denyPermissions: readonly string[];
  scope: UserScope;
  status: UserStatus;
  tokenVersion: number;
  mustChangePassword: boolean;
}

export interface AuthSessionStore {
  findById(sessionId: string): Promise<AuthSessionRecord | null>;
  revokeSessionById(sessionId: string, reason: SessionRevokeReason, revokedAt: Date): Promise<void>;
  touchLastActivity(sessionId: string, lastActivityAt: Date): Promise<void>;
}

export interface AuthUserStore {
  findById(userId: string): Promise<AuthUserRecord | null>;
}

export interface AuthMiddlewareAuditEvent {
  action: AuditAction;
  actorUserId?: string | null;
  actorLoginId?: string | null;
  actorRole?: string;
  recordRef?: string | null;
  recordId?: string | null;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  reason?: string | null;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface AuthAuditRecorder {
  record(event: AuthMiddlewareAuditEvent): Promise<void>;
}

export interface AuthenticateMiddlewareDeps {
  jwtService: Pick<JwtTokenService, 'verifyAccessToken'>;
  jtiDenylist: Pick<JtiDenylist, 'isJtiDenied'>;
  sessionStore: AuthSessionStore;
  userStore: AuthUserStore;
  sessionPolicyProvider: SessionPolicyProvider;
  logger: AppLogger;
  auditRecorder?: AuthAuditRecorder;
  now?: () => Date;
  activityRefreshIntervalMs?: number;
}

function extractBearerToken(authorizationHeader: unknown): string | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return null;
  }
  const token = match[1];
  return typeof token === 'string' && token.length > 0 ? token : null;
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

async function emitAuditBestEffort(
  deps: AuthenticateMiddlewareDeps,
  req: Request,
  event: Omit<AuthMiddlewareAuditEvent, 'ipAddress' | 'userAgent' | 'requestId'>,
): Promise<void> {
  if (deps.auditRecorder === undefined) {
    return;
  }
  const context = getRequestAuditContext(req);
  try {
    await deps.auditRecorder.record({
      ...event,
      ...context,
    });
  } catch (err) {
    deps.logger.warn(
      {
        requestId: context.requestId,
        action: event.action,
        err: sanitizeErrorForLog(err),
      },
      'Failed to record authentication middleware audit event',
    );
  }
}

function wrapDbFailure(logger: AppLogger, req: Request, operation: string, err: unknown): never {
  if (err instanceof ServiceUnavailableError) {
    throw err;
  }
  logger.error(
    {
      requestId: typeof req.requestId === 'string' ? req.requestId : 'unknown',
      operation,
      err: sanitizeErrorForLog(err),
    },
    'Authoritative MongoDB authentication check failed; failing closed',
  );
  throw new ServiceUnavailableError(
    'Authentication service is unavailable',
    ErrorCode.SERVICE_UNAVAILABLE,
  );
}

async function authenticateRequest(req: Request, deps: AuthenticateMiddlewareDeps): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (token === null) {
    await emitAuditBestEffort(deps, req, {
      action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
      outcome: 'DENIED',
      severity: 'LOW',
      reason: 'missing_or_malformed_bearer_token',
    });
    throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  }

  let claims: Awaited<ReturnType<JwtTokenService['verifyAccessToken']>>;
  try {
    claims = await deps.jwtService.verifyAccessToken(token);
  } catch (err) {
    await emitAuditBestEffort(deps, req, {
      action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
      outcome: 'DENIED',
      severity: 'MEDIUM',
      reason: 'jwt_verification_failed',
    });
    throw err;
  }

  const denied = await deps.jtiDenylist.isJtiDenied(claims.jti);
  if (denied) {
    await emitAuditBestEffort(deps, req, {
      action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
      actorUserId: claims.sub,
      recordRef: 'Session',
      recordId: claims.sid,
      outcome: 'DENIED',
      severity: 'MEDIUM',
      reason: 'jti_denylisted',
    });
    throw new UnauthorizedError('Access token has been revoked', ErrorCode.AUTH_SESSION_EXPIRED);
  }

  let session: AuthSessionRecord | null;
  let user: AuthUserRecord | null;
  try {
    [session, user] = await Promise.all([
      deps.sessionStore.findById(claims.sid),
      deps.userStore.findById(claims.sub),
    ]);
  } catch (err) {
    wrapDbFailure(deps.logger, req, 'loadSessionAndUser', err);
  }

  const now = (deps.now ?? (() => new Date()))();
  const nowMs = now.getTime();

  if (
    session === null ||
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= nowMs ||
    user === null ||
    session.userId !== user.id ||
    claims.sub !== user.id ||
    claims.sid !== session.id
  ) {
    await emitAuditBestEffort(deps, req, {
      action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
      actorUserId: user?.id ?? claims.sub,
      actorLoginId: user?.loginId ?? null,
      actorRole: user?.roleCode ?? 'ANONYMOUS',
      recordRef: 'Session',
      recordId: claims.sid,
      outcome: 'DENIED',
      severity: 'MEDIUM',
      reason: 'session_missing_revoked_or_expired',
    });
    throw new UnauthorizedError(
      'Access token is invalid or expired',
      ErrorCode.AUTH_SESSION_EXPIRED,
    );
  }

  if (user.status !== 'ACTIVE' || user.tokenVersion !== claims.tokenVersion) {
    await emitAuditBestEffort(deps, req, {
      action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
      actorUserId: user.id,
      actorLoginId: user.loginId,
      actorRole: user.roleCode,
      recordRef: 'User',
      recordId: user.id,
      outcome: 'DENIED',
      severity: 'MEDIUM',
      reason: user.status !== 'ACTIVE' ? 'user_not_active' : 'token_version_mismatch',
    });
    throw new UnauthorizedError(
      'Access token is invalid or expired',
      ErrorCode.AUTH_SESSION_EXPIRED,
    );
  }

  const inactivityTimeoutMinutes = await deps.sessionPolicyProvider.getInactivityTimeoutMinutes();
  const inactivityTimeoutMs = inactivityTimeoutMinutes * 60 * 1000;
  const idleMs = nowMs - session.lastActivityAt.getTime();

  if (idleMs > inactivityTimeoutMs) {
    try {
      await deps.sessionStore.revokeSessionById(
        session.id,
        SESSION_REVOKE_REASONS.INACTIVITY_TIMEOUT,
        now,
      );
    } catch (err) {
      wrapDbFailure(deps.logger, req, 'revokeInactiveSession', err);
    }

    await emitAuditBestEffort(deps, req, {
      action: AUDIT_ACTIONS.SESSION_EXPIRED_INACTIVITY,
      actorUserId: user.id,
      actorLoginId: user.loginId,
      actorRole: user.roleCode,
      recordRef: 'Session',
      recordId: session.id,
      outcome: 'DENIED',
      severity: 'LOW',
      reason: SESSION_REVOKE_REASONS.INACTIVITY_TIMEOUT,
    });

    throw new UnauthorizedError(
      'Session expired due to inactivity',
      ErrorCode.AUTH_SESSION_EXPIRED,
    );
  }

  const activityRefreshIntervalMs =
    deps.activityRefreshIntervalMs ?? DEFAULT_ACTIVITY_REFRESH_INTERVAL_MS;
  if (idleMs >= activityRefreshIntervalMs) {
    try {
      await deps.sessionStore.touchLastActivity(session.id, now);
    } catch (err) {
      wrapDbFailure(deps.logger, req, 'touchLastActivity', err);
    }
  }

  const principal: AuthenticatedPrincipal = {
    userId: user.id,
    loginId: user.loginId,
    fullName: user.fullName,
    roleId: user.roleId,
    roleCode: user.roleCode,
    allowPermissions: [...user.allowPermissions],
    denyPermissions: [...user.denyPermissions],
    scope: {
      ...user.scope,
      districtIds: [...user.scope.districtIds],
      societyIds: [...user.scope.societyIds],
      pacsIds: [...user.scope.pacsIds],
      assignedCourseIds: [...user.scope.assignedCourseIds],
    },
    status: user.status,
    tokenVersion: user.tokenVersion,
    sessionId: session.id,
    jti: claims.jti,
    mustChangePassword: user.mustChangePassword,
  };

  req.auth = principal;
}

export function createAuthenticateMiddleware(deps: AuthenticateMiddlewareDeps): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    void authenticateRequest(req, deps).then(
      () => next(),
      (err: unknown) => next(err),
    );
  };
}

export const requireAuth = createAuthenticateMiddleware;

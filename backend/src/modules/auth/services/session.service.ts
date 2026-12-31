import type { AppLogger } from '../../../config/logger.js';
import { ErrorCode, NotFoundError, UnauthorizedError } from '../../../shared/errors.js';
import type { AuthSessionDto, AuthTokenClaims } from '../../../types/auth.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { AUDIT_ACTIONS, SESSION_REVOKE_REASONS } from '../constants.js';
import type { JwtTokenService } from '../crypto/jwt.js';
import { generateOpaqueToken, hashOpaqueToken } from '../crypto/tokens.js';
import { toAuthSessionDto } from '../models/index.js';
import type { SessionPolicyProvider } from '../ports/sessionPolicy.port.js';
import type {
  AppendAuthAuditInput,
  AuthAuditRepository,
} from '../repositories/authAudit.repository.js';
import type { SessionRepository } from '../repositories/session.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';
import type { JtiDenylist } from '../security/jtiDenylist.js';

export interface SessionServiceDeps {
  userRepository: UserRepository;
  sessionRepository: SessionRepository;
  authAuditRepository: AuthAuditRepository;
  jwtTokenService: JwtTokenService;
  sessionPolicyProvider: SessionPolicyProvider;
  jtiDenylist: Pick<JtiDenylist, 'denyJti'>;
  logger: AppLogger;
  now?: () => Date;
}

export interface RefreshSessionInput {
  refreshToken: string | undefined;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface RefreshSessionResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionId: string;
  refreshToken: string;
  refreshCookieMaxAgeSeconds: number;
}

export interface LogoutInput {
  refreshToken: string | undefined;
  authorizationHeader: string | undefined;
  allSessions?: boolean;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface LogoutResult {
  loggedOut: true;
}

export interface RevokeOwnedSessionInput {
  userId: string;
  actorLoginId: string;
  actorRole: string;
  currentSessionId: string;
  targetSessionId: string;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface RevokeOwnedSessionResult {
  revoked: true;
  isCurrentSession: boolean;
}

export interface SessionService {
  refreshSession(input: RefreshSessionInput): Promise<RefreshSessionResult>;
  logout(input: LogoutInput): Promise<LogoutResult>;
  listSessions(userId: string, currentSessionId: string): Promise<AuthSessionDto[]>;
  getCurrentSession(userId: string, sessionId: string): Promise<AuthSessionDto>;
  revokeOwnedSession(input: RevokeOwnedSessionInput): Promise<RevokeOwnedSessionResult>;
}

function extractBearerToken(authorizationHeader: string | undefined): string | null {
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

export function createSessionService(deps: SessionServiceDeps): SessionService {
  const {
    userRepository,
    sessionRepository,
    authAuditRepository,
    jwtTokenService,
    sessionPolicyProvider,
    jtiDenylist,
    logger,
    now: getNow = () => new Date(),
  } = deps;

  async function recordAuditSafe(input: AppendAuthAuditInput): Promise<void> {
    try {
      await authAuditRepository.append(input);
    } catch (err) {
      logger.warn(
        {
          requestId: input.requestId,
          action: input.action,
          err: sanitizeErrorForLog(err),
        },
        'Failed to append session audit event',
      );
    }
  }

  async function verifyOptionalBearer(
    authorizationHeader: string | undefined,
  ): Promise<AuthTokenClaims | null> {
    const token = extractBearerToken(authorizationHeader);
    if (token === null) {
      return null;
    }
    try {
      return await jwtTokenService.verifyAccessToken(token);
    } catch {
      return null;
    }
  }

  async function denyClaimsJti(claims: AuthTokenClaims, now: Date): Promise<void> {
    const remainingSeconds = Math.ceil((claims.exp * 1000 - now.getTime()) / 1000);
    if (remainingSeconds > 0) {
      await jtiDenylist.denyJti(claims.jti, remainingSeconds);
    }
  }

  return {
    async refreshSession(input: RefreshSessionInput): Promise<RefreshSessionResult> {
      const now = getNow();
      const nowMs = now.getTime();

      if (typeof input.refreshToken !== 'string' || input.refreshToken.trim().length === 0) {
        await recordAuditSafe({
          action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
          outcome: 'DENIED',
          severity: 'LOW',
          reason: 'missing_refresh_token',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const tokenHash = hashOpaqueToken(input.refreshToken);
      const existingSession = await sessionRepository.findByRefreshTokenHash(tokenHash);

      if (existingSession === null) {
        await recordAuditSafe({
          action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
          outcome: 'DENIED',
          severity: 'MEDIUM',
          reason: 'unknown_refresh_token',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      if (existingSession.revokedAt !== null) {
        await sessionRepository.revokeFamily(
          existingSession.tokenFamilyId,
          SESSION_REVOKE_REASONS.TOKEN_REUSE_DETECTED,
          now,
        );
        await userRepository.incrementTokenVersion(existingSession.userId.toString());

        await recordAuditSafe({
          actorUserId: existingSession.userId,
          action: AUDIT_ACTIONS.REFRESH_TOKEN_REUSE_DETECTED,
          recordRef: 'Session',
          recordId: existingSession._id,
          outcome: 'DENIED',
          severity: 'HIGH',
          reason: 'revoked_refresh_token_replayed',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });

        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      if (existingSession.expiresAt.getTime() <= nowMs) {
        await sessionRepository.revokeById(
          existingSession._id.toString(),
          SESSION_REVOKE_REASONS.SESSION_EXPIRED,
          now,
        );
        await recordAuditSafe({
          actorUserId: existingSession.userId,
          action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
          recordRef: 'Session',
          recordId: existingSession._id,
          outcome: 'DENIED',
          severity: 'LOW',
          reason: 'session_absolute_expiry',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const inactivityTimeoutMinutes = await sessionPolicyProvider.getInactivityTimeoutMinutes();
      const inactivityTimeoutMs = inactivityTimeoutMinutes * 60 * 1000;
      if (nowMs - existingSession.lastActivityAt.getTime() > inactivityTimeoutMs) {
        await sessionRepository.revokeById(
          existingSession._id.toString(),
          SESSION_REVOKE_REASONS.INACTIVITY_TIMEOUT,
          now,
        );
        await recordAuditSafe({
          actorUserId: existingSession.userId,
          action: AUDIT_ACTIONS.SESSION_EXPIRED_INACTIVITY,
          recordRef: 'Session',
          recordId: existingSession._id,
          outcome: 'DENIED',
          severity: 'LOW',
          reason: SESSION_REVOKE_REASONS.INACTIVITY_TIMEOUT,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new UnauthorizedError(
          'Session expired due to inactivity',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const user = await userRepository.findActiveById(existingSession.userId.toString());
      if (user === null || user.isDeleted || user.status !== 'ACTIVE') {
        await sessionRepository.revokeFamily(
          existingSession.tokenFamilyId,
          SESSION_REVOKE_REASONS.SESSION_REVOKED,
          now,
        );
        await recordAuditSafe({
          actorUserId: user !== null ? user._id : existingSession.userId,
          actorLoginId: user?.loginId ?? null,
          actorRole: user?.roleCode ?? 'ANONYMOUS',
          action: AUDIT_ACTIONS.AUTH_TOKEN_REJECTED,
          recordRef: 'Session',
          recordId: existingSession._id,
          outcome: 'DENIED',
          severity: 'MEDIUM',
          reason: 'user_not_active',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const newRefreshToken = generateOpaqueToken(32);
      const newRefreshTokenHash = hashOpaqueToken(newRefreshToken);
      const rotateResult = await sessionRepository.rotateSessionAtomic({
        parentRefreshTokenHash: tokenHash,
        newRefreshTokenHash,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        now,
      });

      if (rotateResult.status === 'REUSE_DETECTED') {
        await userRepository.incrementTokenVersion(rotateResult.userId);
        await recordAuditSafe({
          actorUserId: user._id,
          actorLoginId: user.loginId,
          actorRole: user.roleCode,
          action: AUDIT_ACTIONS.REFRESH_TOKEN_REUSE_DETECTED,
          recordRef: 'Session',
          recordId: rotateResult.session._id,
          districtId: user.scope.districtId,
          societyId: user.scope.societyId,
          pacsId: user.scope.pacsId,
          outcome: 'DENIED',
          severity: 'HIGH',
          reason:
            rotateResult.reason === 'CONCURRENT_RACE'
              ? 'concurrent_refresh_token_reuse'
              : 'revoked_refresh_token_replayed',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      if (rotateResult.status !== 'ROTATED') {
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const signedToken = await jwtTokenService.signAccessToken({
        userId: user._id.toString(),
        sessionId: rotateResult.newSession._id.toString(),
        roleCode: user.roleCode,
        tokenVersion: user.tokenVersion,
      });

      const refreshCookieMaxAgeSeconds = Math.max(
        0,
        Math.floor((rotateResult.newSession.expiresAt.getTime() - nowMs) / 1000),
      );

      await recordAuditSafe({
        actorUserId: user._id,
        actorLoginId: user.loginId,
        actorRole: user.roleCode,
        action: AUDIT_ACTIONS.TOKEN_REFRESHED,
        recordRef: 'Session',
        recordId: rotateResult.newSession._id,
        districtId: user.scope.districtId,
        societyId: user.scope.societyId,
        pacsId: user.scope.pacsId,
        outcome: 'SUCCESS',
        severity: 'LOW',
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
        createdAt: now,
      });

      return {
        accessToken: signedToken.accessToken,
        tokenType: 'Bearer',
        expiresIn: signedToken.expiresIn,
        sessionId: rotateResult.newSession._id.toString(),
        refreshToken: newRefreshToken,
        refreshCookieMaxAgeSeconds,
      };
    },

    async logout(input: LogoutInput): Promise<LogoutResult> {
      const now = getNow();
      const verifiedClaims = await verifyOptionalBearer(input.authorizationHeader);

      const hasCookieToken =
        typeof input.refreshToken === 'string' && input.refreshToken.trim().length > 0;
      const cookieSession = hasCookieToken
        ? await sessionRepository.findByRefreshTokenHash(hashOpaqueToken(input.refreshToken!))
        : null;

      if (
        cookieSession !== null &&
        cookieSession.revokedReason === SESSION_REVOKE_REASONS.ROTATED
      ) {
        await sessionRepository.revokeFamily(
          cookieSession.tokenFamilyId,
          SESSION_REVOKE_REASONS.TOKEN_REUSE_DETECTED,
          now,
        );
        await userRepository.incrementTokenVersion(cookieSession.userId.toString());

        await recordAuditSafe({
          actorUserId: cookieSession.userId,
          action: AUDIT_ACTIONS.REFRESH_TOKEN_REUSE_DETECTED,
          recordRef: 'Session',
          recordId: cookieSession._id,
          outcome: 'DENIED',
          severity: 'HIGH',
          reason: 'rotated_refresh_token_used_on_logout',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });

        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      if (input.allSessions === true) {
        let targetUserId: string | null = null;
        if (cookieSession !== null && cookieSession.revokedAt === null) {
          targetUserId = cookieSession.userId.toString();
        } else if (verifiedClaims !== null) {
          const [bearerSession, bearerUser] = await Promise.all([
            sessionRepository.findActiveById(verifiedClaims.sid, now),
            userRepository.findActiveById(verifiedClaims.sub),
          ]);
          if (
            bearerSession !== null &&
            bearerUser !== null &&
            !bearerUser.isDeleted &&
            bearerUser.status === 'ACTIVE' &&
            bearerUser.tokenVersion === verifiedClaims.tokenVersion &&
            bearerSession.userId.toString() === bearerUser._id.toString()
          ) {
            targetUserId = bearerUser._id.toString();
          }
        }

        if (targetUserId === null) {
          throw new UnauthorizedError(
            'Authentication required to log out of all sessions',
            ErrorCode.AUTH_SESSION_EXPIRED,
          );
        }

        await sessionRepository.revokeAllByUserId(
          targetUserId,
          SESSION_REVOKE_REASONS.LOGOUT_ALL,
          now,
        );
        await userRepository.incrementTokenVersion(targetUserId);

        if (verifiedClaims !== null && verifiedClaims.sub === targetUserId) {
          await denyClaimsJti(verifiedClaims, now);
        }

        await recordAuditSafe({
          actorUserId: targetUserId,
          action: AUDIT_ACTIONS.LOGOUT_ALL,
          recordRef: 'User',
          recordId: targetUserId,
          outcome: 'SUCCESS',
          severity: 'LOW',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });

        return { loggedOut: true };
      }

      if (cookieSession !== null && cookieSession.revokedAt === null) {
        await sessionRepository.revokeById(
          cookieSession._id.toString(),
          SESSION_REVOKE_REASONS.LOGOUT,
          now,
        );

        if (
          verifiedClaims !== null &&
          verifiedClaims.sub === cookieSession.userId.toString() &&
          verifiedClaims.sid === cookieSession._id.toString()
        ) {
          await denyClaimsJti(verifiedClaims, now);
        }

        await recordAuditSafe({
          actorUserId: cookieSession.userId,
          action: AUDIT_ACTIONS.LOGOUT,
          recordRef: 'Session',
          recordId: cookieSession._id,
          outcome: 'SUCCESS',
          severity: 'LOW',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
      } else if (verifiedClaims !== null) {
        const bearerSession = await sessionRepository.findById(verifiedClaims.sid);
        if (
          bearerSession !== null &&
          bearerSession.userId.toString() === verifiedClaims.sub &&
          bearerSession.revokedAt === null
        ) {
          await sessionRepository.revokeById(
            bearerSession._id.toString(),
            SESSION_REVOKE_REASONS.LOGOUT,
            now,
          );
          await denyClaimsJti(verifiedClaims, now);

          await recordAuditSafe({
            actorUserId: bearerSession.userId,
            action: AUDIT_ACTIONS.LOGOUT,
            recordRef: 'Session',
            recordId: bearerSession._id,
            outcome: 'SUCCESS',
            severity: 'LOW',
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            requestId: input.requestId,
            createdAt: now,
          });
        }
      }

      return { loggedOut: true };
    },

    async listSessions(userId: string, currentSessionId: string): Promise<AuthSessionDto[]> {
      return sessionRepository.listActiveByUserId(userId, getNow(), currentSessionId);
    },

    async getCurrentSession(userId: string, sessionId: string): Promise<AuthSessionDto> {
      const session = await sessionRepository.findActiveById(sessionId, getNow());
      if (session === null || session.userId.toString() !== userId) {
        throw new UnauthorizedError(
          'Session is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }
      return toAuthSessionDto(session, sessionId);
    },

    async revokeOwnedSession(input: RevokeOwnedSessionInput): Promise<RevokeOwnedSessionResult> {
      const now = getNow();
      const revoked = await sessionRepository.revokeOwnedById(
        input.targetSessionId,
        input.userId,
        SESSION_REVOKE_REASONS.SESSION_REVOKED,
        now,
      );

      if (!revoked) {
        throw new NotFoundError('Session not found');
      }

      await recordAuditSafe({
        actorUserId: input.userId,
        actorLoginId: input.actorLoginId,
        actorRole: input.actorRole,
        action: AUDIT_ACTIONS.SESSION_REVOKED,
        recordRef: 'Session',
        recordId: input.targetSessionId,
        outcome: 'SUCCESS',
        severity: 'LOW',
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
        createdAt: now,
      });

      return {
        revoked: true,
        isCurrentSession: input.targetSessionId === input.currentSessionId,
      };
    },
  };
}

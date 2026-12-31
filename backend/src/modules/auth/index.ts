import type { RequestHandler, Router } from 'express';
import type { AppLogger } from '../../config/logger.js';
import { getAuthSecurityConfig, type AuthSecurityConfig } from '../../config/security.js';
import { createAuthenticateMiddleware } from '../../middleware/authenticate.js';
import type { RedisClientLike } from '../../redis/types.js';
import type { EnvConfig } from '../../types/env.js';
import { sanitizeErrorForLog } from '../../utils/redact.js';
import { AUDIT_ACTIONS } from './constants.js';
import { createAuthController, type AuthController } from './controllers/auth.controller.js';
import { createJwtTokenService, type JwtTokenService } from './crypto/jwt.js';
import { createPasswordHasher, type PasswordHasher } from './crypto/password.js';
import { toUserScope, type AuthConnectionProvider } from './models/index.js';
import {
  createUnconfiguredPasswordResetNotifier,
  type PasswordResetNotificationPort,
} from './ports/notification.port.js';
import {
  createMongoSessionPolicyProvider,
  type SessionPolicyProvider,
} from './ports/sessionPolicy.port.js';
import {
  createAuthAuditRepository,
  type AppendAuthAuditInput,
  type AuthAuditRepository,
} from './repositories/authAudit.repository.js';
import {
  createPasswordResetTokenRepository,
  type PasswordResetTokenRepository,
} from './repositories/passwordResetToken.repository.js';
import {
  createSessionRepository,
  type SessionRepository,
} from './repositories/session.repository.js';
import { createUserRepository, type UserRepository } from './repositories/user.repository.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCsrfMiddleware } from './security/csrf.js';
import { createJtiDenylist, type JtiDenylist } from './security/jtiDenylist.js';
import {
  createAuthRateLimiter,
  type AuthRateLimiter,
  type SecurityRedisCommands,
} from './security/rateLimiter.js';
import { createAuthService, type AuthService } from './services/auth.service.js';
import {
  createPasswordResetService,
  type PasswordResetService,
} from './services/passwordReset.service.js';
import { createSessionService, type SessionService } from './services/session.service.js';

export interface CreateAuthModuleDeps {
  env: EnvConfig;
  logger: AppLogger;
  getDatabaseConnection: AuthConnectionProvider;
  getRedisSecurityClient: () => SecurityRedisCommands | RedisClientLike | null;
  notificationPort?: PasswordResetNotificationPort;
  sessionPolicyProvider?: SessionPolicyProvider;
  userRepository?: UserRepository;
  sessionRepository?: SessionRepository;
  passwordResetTokenRepository?: PasswordResetTokenRepository;
  authAuditRepository?: AuthAuditRepository;
  passwordHasher?: PasswordHasher;
  jwtTokenService?: JwtTokenService;
  jtiDenylist?: JtiDenylist;
  rateLimiter?: AuthRateLimiter;
  csrfMiddleware?: RequestHandler;
  now?: () => Date;
}

export interface AuthModule {
  authRouter: Router;
  authenticate: RequestHandler;
  authConfig: AuthSecurityConfig;
  passwordHasher: PasswordHasher;
  jwtTokenService: JwtTokenService;
  userRepository: UserRepository;
  sessionRepository: SessionRepository;
  passwordResetTokenRepository: PasswordResetTokenRepository;
  authAuditRepository: AuthAuditRepository;
  rateLimiter: AuthRateLimiter;
  csrfMiddleware: RequestHandler;
  jtiDenylist: JtiDenylist;
  authService: AuthService;
  sessionService: SessionService;
  passwordResetService: PasswordResetService;
  controller: AuthController;
}

export function createAuthModule(deps: CreateAuthModuleDeps): AuthModule {
  const { env, logger, getDatabaseConnection, getRedisSecurityClient, now } = deps;

  const authConfig = getAuthSecurityConfig(env);
  const passwordHasher = deps.passwordHasher ?? createPasswordHasher(env);
  const jwtTokenService = deps.jwtTokenService ?? createJwtTokenService(env);

  const userRepository = deps.userRepository ?? createUserRepository(getDatabaseConnection);
  const sessionRepository =
    deps.sessionRepository ?? createSessionRepository(getDatabaseConnection);
  const passwordResetTokenRepository =
    deps.passwordResetTokenRepository ?? createPasswordResetTokenRepository(getDatabaseConnection);
  const authAuditRepository =
    deps.authAuditRepository ?? createAuthAuditRepository(getDatabaseConnection);

  async function recordCallbackAuditSafe(input: AppendAuthAuditInput): Promise<void> {
    try {
      await authAuditRepository.append(input);
    } catch (err) {
      logger.warn(
        {
          requestId: input.requestId,
          action: input.action,
          err: sanitizeErrorForLog(err),
        },
        'Failed to append security callback audit event',
      );
    }
  }

  const jtiDenylist =
    deps.jtiDenylist ??
    createJtiDenylist({
      env,
      getClient: getRedisSecurityClient,
      logger,
    });

  const rateLimiter =
    deps.rateLimiter ??
    createAuthRateLimiter({
      env,
      getClient: getRedisSecurityClient,
      logger,
      onAccountLocked: async (event) => {
        await recordCallbackAuditSafe({
          actorLoginId: event.normalizedLoginId,
          actorRole: 'ANONYMOUS',
          action: AUDIT_ACTIONS.ACCOUNT_LOCKED,
          outcome: 'DENIED',
          severity: 'MEDIUM',
          reason: `rate_limit_pair_lockout_${event.failureCount}_failures`,
          ipAddress: event.ip,
          requestId: event.requestId ?? 'unknown',
        });
      },
      onDistributedLoginAttack: async (event) => {
        await recordCallbackAuditSafe({
          actorLoginId: event.normalizedLoginId,
          actorRole: 'ANONYMOUS',
          action: AUDIT_ACTIONS.DISTRIBUTED_LOGIN_ATTACK,
          outcome: 'DENIED',
          severity: 'HIGH',
          reason: `distributed_failures_${event.distinctIpCount}_distinct_ips`,
          ipAddress: event.ip,
          requestId: event.requestId ?? 'unknown',
        });
      },
    });

  const csrfMiddleware =
    deps.csrfMiddleware ??
    createCsrfMiddleware({
      env,
      logger,
      onCsrfFailure: async (event) => {
        await recordCallbackAuditSafe({
          actorRole: 'ANONYMOUS',
          action: AUDIT_ACTIONS.CSRF_VALIDATION_FAILED,
          outcome: 'DENIED',
          severity: 'MEDIUM',
          reason: event.reason,
          ipAddress: event.ip,
          userAgent: event.userAgent,
          requestId: event.requestId,
        });
      },
    });

  const sessionPolicyProvider =
    deps.sessionPolicyProvider ??
    createMongoSessionPolicyProvider(
      getDatabaseConnection,
      env.SESSION_INACTIVITY_TIMEOUT_MINUTES,
      logger,
    );

  const notificationPort = deps.notificationPort ?? createUnconfiguredPasswordResetNotifier(logger);

  const authenticate = createAuthenticateMiddleware({
    jwtService: jwtTokenService,
    jtiDenylist,
    sessionStore: {
      async findById(sessionId) {
        const doc = await sessionRepository.findById(sessionId);
        if (doc === null) {
          return null;
        }
        return {
          id: doc._id.toString(),
          userId: doc.userId.toString(),
          expiresAt: doc.expiresAt,
          lastActivityAt: doc.lastActivityAt,
          revokedAt: doc.revokedAt,
          revokedReason: doc.revokedReason,
        };
      },
      async revokeSessionById(sessionId, reason, revokedAt) {
        await sessionRepository.revokeById(sessionId, reason, revokedAt);
      },
      async touchLastActivity(sessionId, lastActivityAt) {
        await sessionRepository.touchLastActivity(sessionId, lastActivityAt);
      },
    },
    userStore: {
      async findById(userId) {
        const doc = await userRepository.findActiveById(userId);
        if (doc === null) {
          return null;
        }
        return {
          id: doc._id.toString(),
          loginId: doc.loginId,
          fullName: doc.fullName,
          roleId: doc.roleId.toString(),
          roleCode: doc.roleCode,
          allowPermissions: doc.allowPermissions,
          denyPermissions: doc.denyPermissions,
          scope: toUserScope(doc.scope),
          status: doc.status,
          tokenVersion: doc.tokenVersion,
          mustChangePassword: doc.mustChangePassword,
        };
      },
    },
    sessionPolicyProvider,
    logger,
    auditRecorder: {
      async record(event) {
        await authAuditRepository.append({
          actorUserId: event.actorUserId ?? null,
          actorLoginId: event.actorLoginId ?? null,
          actorRole: event.actorRole ?? 'ANONYMOUS',
          action: event.action,
          recordRef: event.recordRef ?? null,
          recordId: event.recordId ?? null,
          outcome: event.outcome,
          severity: event.severity,
          reason: event.reason ?? null,
          ipAddress: event.ipAddress,
          userAgent: event.userAgent,
          requestId: event.requestId,
        });
      },
    },
    ...(now !== undefined ? { now } : {}),
  });

  const authService = createAuthService({
    userRepository,
    sessionRepository,
    authAuditRepository,
    passwordHasher,
    jwtTokenService,
    rateLimiter,
    jtiDenylist,
    authConfig,
    logger,
    ...(now !== undefined ? { now } : {}),
  });

  const sessionService = createSessionService({
    userRepository,
    sessionRepository,
    authAuditRepository,
    jwtTokenService,
    sessionPolicyProvider,
    jtiDenylist,
    logger,
    ...(now !== undefined ? { now } : {}),
  });

  const passwordResetService = createPasswordResetService({
    userRepository,
    sessionRepository,
    passwordResetTokenRepository,
    authAuditRepository,
    passwordHasher,
    notificationPort,
    authConfig,
    logger,
    ...(now !== undefined ? { now } : {}),
  });

  const controller = createAuthController({
    authService,
    sessionService,
    passwordResetService,
    authConfig,
  });

  const authRouter = createAuthRouter({
    controller,
    authenticate,
    csrfMiddleware,
    rateLimiter,
  });

  return {
    authRouter,
    authenticate,
    authConfig,
    passwordHasher,
    jwtTokenService,
    userRepository,
    sessionRepository,
    passwordResetTokenRepository,
    authAuditRepository,
    rateLimiter,
    csrfMiddleware,
    jtiDenylist,
    authService,
    sessionService,
    passwordResetService,
    controller,
  };
}

export * from './constants.js';
export { createAuthController, type AuthController } from './controllers/auth.controller.js';
export { createJwtTokenService, type JwtTokenService } from './crypto/jwt.js';
export { createPasswordHasher, type PasswordHasher } from './crypto/password.js';
export { constantTimeEquals, generateOpaqueToken, hashOpaqueToken } from './crypto/tokens.js';
export * from './models/index.js';
export * from './ports/notification.port.js';
export * from './ports/sessionPolicy.port.js';
export * from './repositories/authAudit.repository.js';
export * from './repositories/passwordResetToken.repository.js';
export * from './repositories/session.repository.js';
export * from './repositories/user.repository.js';
export { createAuthRouter, type CreateAuthRouterDeps } from './routes/auth.routes.js';
export * from './security/csrf.js';
export * from './security/jtiDenylist.js';
export * from './security/rateLimiter.js';
export * from './services/auth.service.js';
export * from './services/passwordReset.service.js';
export * from './services/session.service.js';
export * from './validators/auth.schemas.js';

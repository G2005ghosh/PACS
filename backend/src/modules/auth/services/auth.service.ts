import { randomUUID } from 'node:crypto';
import type { AppLogger } from '../../../config/logger.js';
import type { AuthSecurityConfig } from '../../../config/security.js';
import { ErrorCode, UnauthorizedError } from '../../../shared/errors.js';
import type { SafeUserDto } from '../../../types/auth.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { AUDIT_ACTIONS, parseDurationToMs, SESSION_REVOKE_REASONS } from '../constants.js';
import type { JwtTokenService } from '../crypto/jwt.js';
import type { PasswordHasher } from '../crypto/password.js';
import { generateOpaqueToken, hashOpaqueToken } from '../crypto/tokens.js';
import { toSafeUserDto } from '../models/index.js';
import type {
  AppendAuthAuditInput,
  AuthAuditRepository,
} from '../repositories/authAudit.repository.js';
import type { SessionRepository } from '../repositories/session.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';
import type { JtiDenylist } from '../security/jtiDenylist.js';
import type { AuthRateLimiter } from '../security/rateLimiter.js';

export interface AuthServiceDeps {
  userRepository: UserRepository;
  sessionRepository: SessionRepository;
  authAuditRepository: AuthAuditRepository;
  passwordHasher: PasswordHasher;
  jwtTokenService: JwtTokenService;
  rateLimiter: Pick<AuthRateLimiter, 'recordLoginFailure' | 'resetLoginFailures'>;
  jtiDenylist: Pick<JtiDenylist, 'denyJti'>;
  authConfig: Pick<AuthSecurityConfig, 'sessionAbsoluteTtl'>;
  logger: AppLogger;
  now?: () => Date;
}

export interface LoginServiceInput {
  loginId: string;
  password: string;
  roleCode: SafeUserDto['roleCode'];
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface LoginServiceResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  sessionId: string;
  user: SafeUserDto;
  refreshToken: string;
  refreshCookieMaxAgeSeconds: number;
}

export interface ChangePasswordServiceInput {
  userId: string;
  sessionId: string;
  currentJti?: string;
  currentPassword: string;
  newPassword: string;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface ChangePasswordServiceResult {
  passwordChanged: true;
}

export interface GetMeServiceResult {
  user: SafeUserDto;
  sessionId: string;
}

export interface AuthService {
  login(input: LoginServiceInput): Promise<LoginServiceResult>;
  changePassword(input: ChangePasswordServiceInput): Promise<ChangePasswordServiceResult>;
  getMe(userId: string, sessionId: string): Promise<GetMeServiceResult>;
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const {
    userRepository,
    sessionRepository,
    authAuditRepository,
    passwordHasher,
    jwtTokenService,
    rateLimiter,
    jtiDenylist,
    authConfig,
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
        'Failed to append authentication audit event',
      );
    }
  }

  return {
    async login(input: LoginServiceInput): Promise<LoginServiceResult> {
      const now = getNow();
      const normalizedLoginId = input.loginId.trim().toLowerCase();
      const user = await userRepository.findByNormalizedLoginIdForAuth(normalizedLoginId);

      const isLockUntilActive =
        user?.lockUntil !== null &&
        user?.lockUntil !== undefined &&
        user.lockUntil.getTime() > now.getTime();

      if (user === null || user.isDeleted || user.status !== 'ACTIVE' || isLockUntilActive) {
        await passwordHasher.verifyAgainstDummyHash(input.password);
        await rateLimiter.recordLoginFailure({
          ip: input.ipAddress,
          loginId: normalizedLoginId,
          requestId: input.requestId,
        });

        await recordAuditSafe({
          actorUserId: user !== null ? user._id : null,
          actorLoginId: normalizedLoginId,
          actorRole: user !== null ? user.roleCode : 'ANONYMOUS',
          action: AUDIT_ACTIONS.LOGIN_FAILED,
          recordRef: user !== null ? 'User' : null,
          recordId: user !== null ? user._id : null,
          districtId: user !== null ? user.scope.districtId : null,
          societyId: user !== null ? user.scope.societyId : null,
          pacsId: user !== null ? user.scope.pacsId : null,
          outcome: 'FAILED',
          severity: 'LOW',
          reason:
            user === null
              ? 'unknown_account'
              : user.status !== 'ACTIVE'
                ? 'account_inactive'
                : 'account_locked',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });

        throw new UnauthorizedError(
          'Invalid login credentials',
          ErrorCode.AUTH_INVALID_CREDENTIALS,
        );
      }

      const passwordValid = await passwordHasher.verifyPassword(
        input.password,
        user.passwordHash,
        user.pepperVersion,
      );
      const roleMismatch = input.roleCode !== user.roleCode;

      if (!passwordValid || roleMismatch) {
        await rateLimiter.recordLoginFailure({
          ip: input.ipAddress,
          loginId: normalizedLoginId,
          requestId: input.requestId,
        });

        await recordAuditSafe({
          actorUserId: user._id,
          actorLoginId: user.loginId,
          actorRole: user.roleCode,
          action: AUDIT_ACTIONS.LOGIN_FAILED,
          recordRef: 'User',
          recordId: user._id,
          districtId: user.scope.districtId,
          societyId: user.scope.societyId,
          pacsId: user.scope.pacsId,
          outcome: 'FAILED',
          severity: 'LOW',
          reason: !passwordValid ? 'invalid_password' : 'role_mismatch',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });

        throw new UnauthorizedError(
          !passwordValid ? 'Invalid login credentials' : 'Selected role does not match this account',
          ErrorCode.AUTH_INVALID_CREDENTIALS,
        );
      }

      if (passwordHasher.needsRehash(user.pepperVersion, user.passwordHash)) {
        const rehashed = await passwordHasher.hashPassword(input.password);
        await userRepository.updatePasswordRehash(
          user._id.toString(),
          rehashed.hash,
          rehashed.pepperVersion,
        );

        await recordAuditSafe({
          actorUserId: user._id,
          actorLoginId: user.loginId,
          actorRole: user.roleCode,
          action: AUDIT_ACTIONS.PASSWORD_REHASHED,
          recordRef: 'User',
          recordId: user._id,
          districtId: user.scope.districtId,
          societyId: user.scope.societyId,
          pacsId: user.scope.pacsId,
          outcome: 'SUCCESS',
          severity: 'LOW',
          reason: 'pepper_or_argon2_upgrade',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
      }

      await rateLimiter.resetLoginFailures({
        ip: input.ipAddress,
        loginId: normalizedLoginId,
      });

      const refreshToken = generateOpaqueToken(32);
      const refreshTokenHash = hashOpaqueToken(refreshToken);
      const tokenFamilyId = randomUUID();
      const sessionAbsoluteTtlMs = parseDurationToMs(authConfig.sessionAbsoluteTtl);
      const expiresAt = new Date(now.getTime() + sessionAbsoluteTtlMs);

      const session = await sessionRepository.createSession({
        userId: user._id.toString(),
        refreshTokenHash,
        tokenFamilyId,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        expiresAt,
        now,
      });

      await userRepository.updateLastLogin(user._id.toString(), now);

      const signedToken = await jwtTokenService.signAccessToken({
        userId: user._id.toString(),
        sessionId: session._id.toString(),
        roleCode: user.roleCode,
        tokenVersion: user.tokenVersion,
      });

      await recordAuditSafe({
        actorUserId: user._id,
        actorLoginId: user.loginId,
        actorRole: user.roleCode,
        action: AUDIT_ACTIONS.LOGIN_SUCCESS,
        recordRef: 'Session',
        recordId: session._id,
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
        sessionId: session._id.toString(),
        user: toSafeUserDto({
          _id: user._id,
          loginId: user.loginId,
          fullName: user.fullName,
          ...(user.email !== undefined ? { email: user.email } : {}),
          roleCode: user.roleCode,
          scope: user.scope,
          status: user.status,
          mustChangePassword: user.mustChangePassword,
          lastLoginAt: now,
        }),
        refreshToken,
        refreshCookieMaxAgeSeconds: Math.max(0, Math.floor(sessionAbsoluteTtlMs / 1000)),
      };
    },

    async changePassword(input: ChangePasswordServiceInput): Promise<ChangePasswordServiceResult> {
      const now = getNow();
      const user = await userRepository.findByIdWithPasswordHistory(input.userId);
      if (user === null || user.isDeleted || user.status !== 'ACTIVE') {
        throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
      }

      const currentPasswordValid = await passwordHasher.verifyPassword(
        input.currentPassword,
        user.passwordHash,
        user.pepperVersion,
      );

      if (!currentPasswordValid) {
        await recordAuditSafe({
          actorUserId: user._id,
          actorLoginId: user.loginId,
          actorRole: user.roleCode,
          action: AUDIT_ACTIONS.PASSWORD_CHANGE_FAILED,
          recordRef: 'User',
          recordId: user._id,
          districtId: user.scope.districtId,
          societyId: user.scope.societyId,
          pacsId: user.scope.pacsId,
          outcome: 'FAILED',
          severity: 'MEDIUM',
          reason: 'invalid_current_password',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });

        throw new UnauthorizedError(
          'Current password is incorrect',
          ErrorCode.AUTH_INVALID_CREDENTIALS,
        );
      }

      passwordHasher.validatePasswordComplexity(input.newPassword, user.loginId);
      await passwordHasher.assertNotInPasswordHistory(
        input.newPassword,
        { hash: user.passwordHash, pepperVersion: user.pepperVersion },
        user.passwordHistory,
      );

      const rehashed = await passwordHasher.hashPassword(input.newPassword);
      const updatedHistory = passwordHasher.appendPasswordHistory(user.passwordHistory, {
        hash: user.passwordHash,
        pepperVersion: user.pepperVersion,
        changedAt: now,
      });

      await userRepository.updatePasswordAndBumpTokenVersion({
        userId: user._id.toString(),
        passwordHash: rehashed.hash,
        pepperVersion: rehashed.pepperVersion,
        passwordHistory: updatedHistory,
        passwordChangedAt: now,
        mustChangePassword: false,
      });

      await sessionRepository.revokeAllByUserId(
        user._id.toString(),
        SESSION_REVOKE_REASONS.PASSWORD_CHANGED,
        now,
      );

      if (typeof input.currentJti === 'string' && input.currentJti.length > 0) {
        await jtiDenylist.denyJti(input.currentJti, jwtTokenService.accessTtlSeconds);
      }

      await recordAuditSafe({
        actorUserId: user._id,
        actorLoginId: user.loginId,
        actorRole: user.roleCode,
        action: AUDIT_ACTIONS.PASSWORD_CHANGED,
        recordRef: 'User',
        recordId: user._id,
        districtId: user.scope.districtId,
        societyId: user.scope.societyId,
        pacsId: user.scope.pacsId,
        outcome: 'SUCCESS',
        severity: 'MEDIUM',
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
        createdAt: now,
      });

      return { passwordChanged: true };
    },

    async getMe(userId: string, sessionId: string): Promise<GetMeServiceResult> {
      const user = await userRepository.findActiveById(userId);
      if (user === null || user.isDeleted || user.status !== 'ACTIVE') {
        throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
      }

      return {
        user: toSafeUserDto(user),
        sessionId,
      };
    },
  };
}

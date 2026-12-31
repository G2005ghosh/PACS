import type { AppLogger } from '../../../config/logger.js';
import type { AuthSecurityConfig } from '../../../config/security.js';
import { ValidationError } from '../../../shared/errors.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import { AUDIT_ACTIONS, SESSION_REVOKE_REASONS } from '../constants.js';
import type { PasswordHasher } from '../crypto/password.js';
import { generateOpaqueToken, hashOpaqueToken } from '../crypto/tokens.js';
import type { PasswordResetNotificationPort } from '../ports/notification.port.js';
import type {
  AppendAuthAuditInput,
  AuthAuditRepository,
} from '../repositories/authAudit.repository.js';
import type { PasswordResetTokenRepository } from '../repositories/passwordResetToken.repository.js';
import type { SessionRepository } from '../repositories/session.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';

export const UNIFORM_FORGOT_PASSWORD_MESSAGE =
  'If an eligible account exists, password reset instructions have been issued.';

export interface PasswordResetServiceDeps {
  userRepository: UserRepository;
  sessionRepository: SessionRepository;
  passwordResetTokenRepository: PasswordResetTokenRepository;
  authAuditRepository: AuthAuditRepository;
  passwordHasher: PasswordHasher;
  notificationPort: PasswordResetNotificationPort;
  authConfig: Pick<AuthSecurityConfig, 'passwordResetTtlMinutes'>;
  logger: AppLogger;
  now?: () => Date;
}

export interface RequestPasswordResetInput {
  loginId: string;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface RequestPasswordResetResult {
  message: string;
}

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface ResetPasswordResult {
  passwordReset: true;
}

export interface PasswordResetService {
  requestPasswordReset(input: RequestPasswordResetInput): Promise<RequestPasswordResetResult>;
  resetPassword(input: ResetPasswordInput): Promise<ResetPasswordResult>;
}

export function createPasswordResetService(deps: PasswordResetServiceDeps): PasswordResetService {
  const {
    userRepository,
    sessionRepository,
    passwordResetTokenRepository,
    authAuditRepository,
    passwordHasher,
    notificationPort,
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
        'Failed to append password reset audit event',
      );
    }
  }

  return {
    async requestPasswordReset(
      input: RequestPasswordResetInput,
    ): Promise<RequestPasswordResetResult> {
      const now = getNow();
      const normalizedLoginId = input.loginId.trim().toLowerCase();
      const user = await userRepository.findByNormalizedLoginIdForAuth(normalizedLoginId);

      if (user !== null && !user.isDeleted && user.status === 'ACTIVE') {
        await passwordResetTokenRepository.invalidateUnusedForUser(user._id.toString(), now);

        const rawToken = generateOpaqueToken(32);
        const tokenHash = hashOpaqueToken(rawToken);
        const expiresAt = new Date(now.getTime() + authConfig.passwordResetTtlMinutes * 60 * 1000);
        const preferredChannel =
          typeof user.email === 'string' && user.email.trim().length > 0
            ? 'EMAIL'
            : typeof user.mobile === 'string' && user.mobile.trim().length > 0
              ? 'SMS'
              : 'COPY_ONCE_FALLBACK';

        const createdToken = await passwordResetTokenRepository.createToken({
          userId: user._id.toString(),
          tokenHash,
          ipAddress: input.ipAddress,
          requestedBy: 'SELF',
          channel: preferredChannel,
          expiresAt,
          createdAt: now,
        });

        try {
          await notificationPort.sendPasswordReset({
            userId: user._id.toString(),
            loginId: user.loginId,
            ...(typeof user.email === 'string' && user.email.length > 0
              ? { email: user.email }
              : {}),
            ...(typeof user.mobile === 'string' && user.mobile.length > 0
              ? { mobile: user.mobile }
              : {}),
            resetToken: rawToken,
            expiresAt,
            requestId: input.requestId,
          });
        } catch (err) {
          logger.warn(
            {
              requestId: input.requestId,
              userId: user._id.toString(),
              err: sanitizeErrorForLog(err),
            },
            'Password reset notification port threw an error; returning generic response',
          );
        }

        await recordAuditSafe({
          actorUserId: user._id,
          actorLoginId: user.loginId,
          actorRole: user.roleCode,
          action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
          recordRef: 'PasswordResetToken',
          recordId: createdToken._id,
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
      }

      return {
        message: UNIFORM_FORGOT_PASSWORD_MESSAGE,
      };
    },

    async resetPassword(input: ResetPasswordInput): Promise<ResetPasswordResult> {
      const now = getNow();
      passwordHasher.validatePasswordComplexity(input.newPassword);

      const tokenHash = hashOpaqueToken(input.token.trim());
      const tokenDoc = await passwordResetTokenRepository.findActiveByTokenHash(tokenHash, now);

      if (tokenDoc === null) {
        await recordAuditSafe({
          action: AUDIT_ACTIONS.PASSWORD_RESET_FAILED,
          outcome: 'FAILED',
          severity: 'MEDIUM',
          reason: 'invalid_or_expired_reset_token',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new ValidationError('Password reset token is invalid or has expired', [], 400);
      }

      const user = await userRepository.findByIdWithPasswordHistory(tokenDoc.userId.toString());
      if (user === null || user.isDeleted || user.status !== 'ACTIVE') {
        await recordAuditSafe({
          actorUserId: tokenDoc.userId,
          action: AUDIT_ACTIONS.PASSWORD_RESET_FAILED,
          recordRef: 'PasswordResetToken',
          recordId: tokenDoc._id,
          outcome: 'FAILED',
          severity: 'MEDIUM',
          reason: 'user_not_active',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new ValidationError('Password reset token is invalid or has expired', [], 400);
      }

      passwordHasher.validatePasswordComplexity(input.newPassword, user.loginId);
      await passwordHasher.assertNotInPasswordHistory(
        input.newPassword,
        { hash: user.passwordHash, pepperVersion: user.pepperVersion },
        user.passwordHistory,
      );

      const consumedToken = await passwordResetTokenRepository.consumeSingleUseAtomic(
        tokenDoc._id.toString(),
        now,
      );
      if (consumedToken === null) {
        await recordAuditSafe({
          actorUserId: user._id,
          actorLoginId: user.loginId,
          actorRole: user.roleCode,
          action: AUDIT_ACTIONS.PASSWORD_RESET_FAILED,
          recordRef: 'PasswordResetToken',
          recordId: tokenDoc._id,
          districtId: user.scope.districtId,
          societyId: user.scope.societyId,
          pacsId: user.scope.pacsId,
          outcome: 'FAILED',
          severity: 'MEDIUM',
          reason: 'reset_token_already_consumed',
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          requestId: input.requestId,
          createdAt: now,
        });
        throw new ValidationError('Password reset token is invalid or has expired', [], 400);
      }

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
        SESSION_REVOKE_REASONS.PASSWORD_RESET,
        now,
      );

      await recordAuditSafe({
        actorUserId: user._id,
        actorLoginId: user.loginId,
        actorRole: user.roleCode,
        action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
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

      return { passwordReset: true };
    },
  };
}

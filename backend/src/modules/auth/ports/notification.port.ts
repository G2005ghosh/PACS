import type { AppLogger } from '../../../config/logger.js';
import type { PasswordResetChannel } from '../../../types/auth.js';

export interface PasswordResetNotificationPayload {
  userId: string;
  loginId: string;
  email?: string;
  mobile?: string;
  /**
   * Delivered only to an approved external notification provider boundary.
   * Must NEVER be logged, persisted in plaintext, or returned in any HTTP response.
   */
  resetToken: string;
  expiresAt: Date;
  requestId: string;
}

export interface PasswordResetNotificationResult {
  delivered: boolean;
  channel: PasswordResetChannel;
  providerConfigured: boolean;
}

export interface PasswordResetNotificationPort {
  sendPasswordReset(
    payload: PasswordResetNotificationPayload,
  ): Promise<PasswordResetNotificationResult>;
}

/**
 * Safe default adapter when external Email/SMS provider (UQ-09) is not configured.
 * Logs only non-sensitive metadata and never exposes resetToken, raw email, or raw mobile.
 */
export class UnconfiguredPasswordResetNotifier implements PasswordResetNotificationPort {
  private readonly logger: AppLogger;

  constructor(logger: AppLogger) {
    this.logger = logger;
  }

  async sendPasswordReset(
    payload: PasswordResetNotificationPayload,
  ): Promise<PasswordResetNotificationResult> {
    this.logger.warn(
      {
        requestId: payload.requestId,
        userId: payload.userId,
        hasEmail: typeof payload.email === 'string' && payload.email.trim().length > 0,
        hasMobile: typeof payload.mobile === 'string' && payload.mobile.trim().length > 0,
        expiresAt: payload.expiresAt.toISOString(),
        channel: 'COPY_ONCE_FALLBACK',
        providerConfigured: false,
      },
      'Password reset notification provider is not configured (UQ-09); falling back without external delivery',
    );

    return {
      delivered: false,
      channel: 'COPY_ONCE_FALLBACK',
      providerConfigured: false,
    };
  }
}

export function createUnconfiguredPasswordResetNotifier(
  logger: AppLogger,
): PasswordResetNotificationPort {
  return new UnconfiguredPasswordResetNotifier(logger);
}

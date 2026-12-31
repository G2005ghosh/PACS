import type { CookieOptions, Request, Response } from 'express';
import type { AuthSecurityConfig } from '../../../config/security.js';
import { ErrorCode, UnauthorizedError } from '../../../shared/errors.js';
import { sendSuccess } from '../../../shared/httpResponse.js';
import { generateOpaqueToken } from '../crypto/tokens.js';
import { extractClientIp } from '../security/rateLimiter.js';
import type { AuthService } from '../services/auth.service.js';
import type { PasswordResetService } from '../services/passwordReset.service.js';
import type { SessionService } from '../services/session.service.js';
import type {
  ChangePasswordBodyInput,
  ForgotPasswordBodyInput,
  LoginBodyInput,
  LogoutBodyInput,
  ResetPasswordBodyInput,
  SessionParamsInput,
} from '../validators/auth.schemas.js';

export interface AuthControllerDeps {
  authService: AuthService;
  sessionService: SessionService;
  passwordResetService: PasswordResetService;
  authConfig: Pick<
    AuthSecurityConfig,
    | 'csrfCookieName'
    | 'csrfCookiePath'
    | 'refreshCookieName'
    | 'refreshCookiePath'
    | 'cookieSecure'
    | 'sameSite'
  >;
}

export interface AuthController {
  getCsrf(req: Request, res: Response): void;
  login(req: Request, res: Response): Promise<void>;
  refresh(req: Request, res: Response): Promise<void>;
  logout(req: Request, res: Response): Promise<void>;
  getMe(req: Request, res: Response): Promise<void>;
  verify(req: Request, res: Response): void;
  listSessions(req: Request, res: Response): Promise<void>;
  getCurrentSession(req: Request, res: Response): Promise<void>;
  revokeSession(req: Request, res: Response): Promise<void>;
  changePassword(req: Request, res: Response): Promise<void>;
  forgotPassword(req: Request, res: Response): Promise<void>;
  resetPassword(req: Request, res: Response): Promise<void>;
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

function readCookieString(req: Request, cookieName: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  if (cookies === undefined) {
    return undefined;
  }
  const value = cookies[cookieName];
  return typeof value === 'string' ? value : undefined;
}

function requireAuthenticatedPrincipal(req: Request) {
  if (req.auth === undefined) {
    throw new UnauthorizedError('Authentication required', ErrorCode.AUTH_SESSION_EXPIRED);
  }
  return req.auth;
}

export function createAuthController(deps: AuthControllerDeps): AuthController {
  const { authService, sessionService, passwordResetService, authConfig } = deps;

  const csrfCookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: authConfig.sameSite,
    secure: authConfig.cookieSecure,
    path: authConfig.csrfCookiePath,
  };

  const refreshCookieBaseOptions: CookieOptions = {
    httpOnly: true,
    sameSite: authConfig.sameSite,
    secure: authConfig.cookieSecure,
    path: authConfig.refreshCookiePath,
  };

  function clearRefreshCookie(res: Response): void {
    res.clearCookie(authConfig.refreshCookieName, refreshCookieBaseOptions);
  }

  return {
    getCsrf(req: Request, res: Response): void {
      const { requestId } = getRequestMetadata(req);
      const csrfToken = generateOpaqueToken(32);
      res.cookie(authConfig.csrfCookieName, csrfToken, csrfCookieOptions);
      sendSuccess(res, 200, { csrfToken }, requestId);
    },

    async login(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const body = req.body as LoginBodyInput;

      const result = await authService.login({
        loginId: body.loginId,
        password: body.password,
        ...(body.roleCode !== undefined ? { roleCode: body.roleCode } : {}),
        ipAddress,
        userAgent,
        requestId,
      });

      res.cookie(authConfig.refreshCookieName, result.refreshToken, {
        ...refreshCookieBaseOptions,
        maxAge: result.refreshCookieMaxAgeSeconds * 1000,
      });

      sendSuccess(
        res,
        200,
        {
          accessToken: result.accessToken,
          tokenType: result.tokenType,
          expiresIn: result.expiresIn,
          sessionId: result.sessionId,
          user: result.user,
        },
        requestId,
      );
    },

    async refresh(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const refreshToken = readCookieString(req, authConfig.refreshCookieName);

      try {
        const result = await sessionService.refreshSession({
          refreshToken,
          ipAddress,
          userAgent,
          requestId,
        });

        res.cookie(authConfig.refreshCookieName, result.refreshToken, {
          ...refreshCookieBaseOptions,
          maxAge: result.refreshCookieMaxAgeSeconds * 1000,
        });

        sendSuccess(
          res,
          200,
          {
            accessToken: result.accessToken,
            tokenType: result.tokenType,
            expiresIn: result.expiresIn,
            sessionId: result.sessionId,
          },
          requestId,
        );
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          clearRefreshCookie(res);
        }
        throw err;
      }
    },

    async logout(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const refreshToken = readCookieString(req, authConfig.refreshCookieName);
      const body = (req.body ?? {}) as LogoutBodyInput;

      try {
        const result = await sessionService.logout({
          refreshToken,
          authorizationHeader: req.headers.authorization,
          ...(body.allSessions !== undefined ? { allSessions: body.allSessions } : {}),
          ipAddress,
          userAgent,
          requestId,
        });

        clearRefreshCookie(res);
        sendSuccess(res, 200, result, requestId);
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          clearRefreshCookie(res);
        }
        throw err;
      }
    },

    async getMe(req: Request, res: Response): Promise<void> {
      const { requestId } = getRequestMetadata(req);
      const principal = requireAuthenticatedPrincipal(req);
      const result = await authService.getMe(principal.userId, principal.sessionId);
      sendSuccess(res, 200, result, requestId);
    },

    verify(req: Request, res: Response): void {
      const { requestId } = getRequestMetadata(req);
      const principal = requireAuthenticatedPrincipal(req);
      sendSuccess(res, 200, { valid: true, principal }, requestId);
    },

    async listSessions(req: Request, res: Response): Promise<void> {
      const { requestId } = getRequestMetadata(req);
      const principal = requireAuthenticatedPrincipal(req);
      const sessions = await sessionService.listSessions(principal.userId, principal.sessionId);
      sendSuccess(res, 200, { sessions }, requestId);
    },

    async getCurrentSession(req: Request, res: Response): Promise<void> {
      const { requestId } = getRequestMetadata(req);
      const principal = requireAuthenticatedPrincipal(req);
      const session = await sessionService.getCurrentSession(principal.userId, principal.sessionId);
      sendSuccess(res, 200, { session }, requestId);
    },

    async revokeSession(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const principal = requireAuthenticatedPrincipal(req);
      const params = req.params as SessionParamsInput;

      const result = await sessionService.revokeOwnedSession({
        userId: principal.userId,
        actorLoginId: principal.loginId,
        actorRole: principal.roleCode,
        currentSessionId: principal.sessionId,
        targetSessionId: params.sid,
        ipAddress,
        userAgent,
        requestId,
      });

      if (result.isCurrentSession) {
        clearRefreshCookie(res);
      }

      sendSuccess(res, 200, { revoked: true, sessionId: params.sid }, requestId);
    },

    async changePassword(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const principal = requireAuthenticatedPrincipal(req);
      const body = req.body as ChangePasswordBodyInput;

      const result = await authService.changePassword({
        userId: principal.userId,
        sessionId: principal.sessionId,
        currentJti: principal.jti,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        ipAddress,
        userAgent,
        requestId,
      });

      clearRefreshCookie(res);
      sendSuccess(res, 200, result, requestId);
    },

    async forgotPassword(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const body = req.body as ForgotPasswordBodyInput;

      const result = await passwordResetService.requestPasswordReset({
        loginId: body.loginId,
        ipAddress,
        userAgent,
        requestId,
      });

      sendSuccess(res, 200, result, requestId);
    },

    async resetPassword(req: Request, res: Response): Promise<void> {
      const { requestId, ipAddress, userAgent } = getRequestMetadata(req);
      const body = req.body as ResetPasswordBodyInput;

      const result = await passwordResetService.resetPassword({
        token: body.token,
        newPassword: body.newPassword,
        ipAddress,
        userAgent,
        requestId,
      });

      clearRefreshCookie(res);
      sendSuccess(res, 200, result, requestId);
    },
  };
}

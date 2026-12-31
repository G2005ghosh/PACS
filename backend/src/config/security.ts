import { isIP } from 'node:net';
import type { CorsOptions } from 'cors';
import type { HelmetOptions } from 'helmet';
import { AppError, ErrorCode } from '../shared/errors.js';
import type { EnvConfig, JwtAlgorithm, NodeEnv } from '../types/env.js';

const EXPRESS_NAMED_PROXY_SUBNETS = new Set(['loopback', 'linklocal', 'uniquelocal']);
const FORBIDDEN_TRUST_PROXY_TOKENS = new Set(['true', 'all', '0.0.0.0/0', '::/0']);

export type TrustProxySetting = false | number | string[];

export interface SecurityConfigSummary {
  environment: NodeEnv;
  trustProxy: TrustProxySetting;
  corsAllowedOriginsCount: number;
  hstsEnabled: boolean;
  redisTlsEnabled: boolean;
  authPepperVersion: number;
  hasActiveAuthPepper: boolean;
  argon2SaltLengthBytes: number;
  jwtActiveKid: string;
  jwtIssuer: string;
  jwtAudience: string;
  jwtAccessTtl: string;
  hasJwtPrivateKey: boolean;
  jwtPublicKeyIds: readonly string[];
  hasCookieSigningSecret: boolean;
  hasBankDekKeyV1: boolean;
  hasBankHmacPepperV1: boolean;
}

export interface AuthSecurityConfig {
  refreshCookieName: 'refresh_token';
  csrfCookieName: 'csrf_token';
  refreshCookiePath: '/api/v1/auth';
  csrfCookiePath: '/';
  cookieSecure: boolean;
  sameSite: 'strict';
  sessionAbsoluteTtl: string;
  sessionInactivityTimeoutMinutes: number;
  passwordResetTtlMinutes: number;
  jwtAlgorithm: JwtAlgorithm;
  jwtActiveKid: string;
  jwtIssuer: string;
  jwtAudience: string;
  jwtAccessTtl: string;
  jwtClockSkewSeconds: number;
  authPepperCurrentVersion: number;
  availablePepperVersions: readonly number[];
  argon2SaltLengthBytes: number;
}

function isValidCidr(token: string): boolean {
  const slashIndex = token.indexOf('/');
  if (slashIndex <= 0 || slashIndex !== token.lastIndexOf('/')) {
    return false;
  }

  const ipPart = token.slice(0, slashIndex);
  const prefixPart = token.slice(slashIndex + 1);

  if (!/^\d+$/.test(prefixPart)) {
    return false;
  }

  const ipVersion = isIP(ipPart);
  if (ipVersion === 0) {
    return false;
  }

  const prefix = Number.parseInt(prefixPart, 10);
  if (prefix <= 0) {
    // Reject /0 wildcards such as 0.0.0.0/0 or ::/0
    return false;
  }

  return ipVersion === 4 ? prefix <= 32 : prefix <= 128;
}

export function parseTrustProxy(value: string): TrustProxySetting {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error('TRUST_PROXY must not be empty');
  }

  const lowered = trimmed.toLowerCase();
  if (FORBIDDEN_TRUST_PROXY_TOKENS.has(lowered)) {
    throw new Error(
      'TRUST_PROXY must not be permissive ("true", "all", "0.0.0.0/0", or "::/0" are forbidden)',
    );
  }

  if (lowered === 'false') {
    return false;
  }

  if (/^\d+$/.test(trimmed)) {
    const hopCount = Number.parseInt(trimmed, 10);
    if (!Number.isSafeInteger(hopCount) || hopCount < 0) {
      throw new Error('TRUST_PROXY hop count must be a non-negative integer');
    }
    return hopCount;
  }

  const tokens = trimmed.split(',').map((token) => token.trim());
  if (tokens.some((token) => token.length === 0)) {
    throw new Error('TRUST_PROXY must not contain empty subnet entries');
  }

  const normalizedTokens: string[] = [];
  for (const token of tokens) {
    const tokenLower = token.toLowerCase();
    if (FORBIDDEN_TRUST_PROXY_TOKENS.has(tokenLower) || tokenLower === 'false') {
      throw new Error(`TRUST_PROXY contains forbidden token "${tokenLower}"`);
    }

    if (EXPRESS_NAMED_PROXY_SUBNETS.has(tokenLower)) {
      normalizedTokens.push(tokenLower);
      continue;
    }

    if (isIP(token) !== 0 || isValidCidr(token)) {
      normalizedTokens.push(token);
      continue;
    }

    throw new Error(
      'TRUST_PROXY must be "false", a non-negative integer hop count, or comma-separated valid IPs/CIDRs/Express presets (loopback, linklocal, uniquelocal)',
    );
  }

  return normalizedTokens;
}

export function buildCorsOptions(env: Pick<EnvConfig, 'CORS_ALLOWED_ORIGINS'>): CorsOptions {
  const allowlist = new Set(env.CORS_ALLOWED_ORIGINS);

  return {
    origin(requestOrigin, callback) {
      if (!requestOrigin) {
        callback(null, true);
        return;
      }

      if (allowlist.has(requestOrigin)) {
        callback(null, true);
        return;
      }

      callback(new AppError(ErrorCode.FORBIDDEN, 403, 'Origin not allowed by CORS policy'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-CSRF-Token', 'If-Match'],
    exposedHeaders: [
      'X-Request-Id',
      'ETag',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
    ],
    maxAge: 600,
    optionsSuccessStatus: 204,
  };
}

export function buildHelmetOptions(env: Pick<EnvConfig, 'NODE_ENV'>): HelmetOptions {
  return {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    hsts:
      env.NODE_ENV === 'production'
        ? {
            maxAge: 31536000,
            includeSubDomains: true,
          }
        : false,
  };
}

export function getSecurityConfigSummary(env: EnvConfig): SecurityConfigSummary {
  return {
    environment: env.NODE_ENV,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    corsAllowedOriginsCount: env.CORS_ALLOWED_ORIGINS.length,
    hstsEnabled: env.NODE_ENV === 'production',
    redisTlsEnabled: env.REDIS_TLS_ENABLED,
    authPepperVersion: env.AUTH_PEPPER_CURRENT_VERSION,
    hasActiveAuthPepper: Boolean(env.AUTH_PEPPER_ACTIVE),
    argon2SaltLengthBytes: env.AUTH_ARGON2_SALT_LENGTH,
    jwtActiveKid: env.JWT_ACTIVE_KID,
    jwtIssuer: env.JWT_ISSUER,
    jwtAudience: env.JWT_AUDIENCE,
    jwtAccessTtl: env.JWT_ACCESS_TTL,
    hasJwtPrivateKey: Boolean(env.JWT_PRIVATE_KEY_CURRENT),
    jwtPublicKeyIds: env.JWT_PUBLIC_KEYS ? Object.keys(env.JWT_PUBLIC_KEYS) : [],
    hasCookieSigningSecret: Boolean(env.COOKIE_SIGNING_SECRET),
    hasBankDekKeyV1: Boolean(env.BANK_DEK_KEY_V1),
    hasBankHmacPepperV1: Boolean(env.BANK_HMAC_PEPPER_V1),
  };
}

export function getAuthSecurityConfig(env: EnvConfig): AuthSecurityConfig {
  return {
    refreshCookieName: 'refresh_token',
    csrfCookieName: 'csrf_token',
    refreshCookiePath: '/api/v1/auth',
    csrfCookiePath: '/',
    cookieSecure: env.COOKIE_SECURE,
    sameSite: 'strict',
    sessionAbsoluteTtl: env.SESSION_ABSOLUTE_TTL,
    sessionInactivityTimeoutMinutes: env.SESSION_INACTIVITY_TIMEOUT_MINUTES,
    passwordResetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
    jwtAlgorithm: env.JWT_ALGORITHM,
    jwtActiveKid: env.JWT_ACTIVE_KID,
    jwtIssuer: env.JWT_ISSUER,
    jwtAudience: env.JWT_AUDIENCE,
    jwtAccessTtl: env.JWT_ACCESS_TTL,
    jwtClockSkewSeconds: env.JWT_CLOCK_SKEW_SECONDS,
    authPepperCurrentVersion: env.AUTH_PEPPER_CURRENT_VERSION,
    availablePepperVersions: Object.keys(env.AUTH_PEPPERS)
      .map((version) => Number.parseInt(version, 10))
      .filter((version) => Number.isSafeInteger(version))
      .sort((a, b) => a - b),
    argon2SaltLengthBytes: env.AUTH_ARGON2_SALT_LENGTH,
  };
}

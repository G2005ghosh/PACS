import { z } from 'zod';
import type { EnvConfig } from '../types/env.js';
import { parseTrustProxy } from './security.js';

const NODE_ENV_VALUES = ['development', 'test', 'production'] as const;
const LOG_LEVEL_VALUES = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function parseBooleanString(
  raw: string | undefined,
  defaultValue: boolean,
  fieldName: string,
  ctx: z.RefinementCtx,
): boolean {
  const normalized = emptyToUndefined(raw);
  if (normalized === undefined) {
    return defaultValue;
  }
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: [fieldName],
    message: `${fieldName} must be "true" or "false"`,
  });
  return z.NEVER;
}

function parseIntegerString(
  raw: string | undefined,
  defaultValue: number,
  fieldName: string,
  min: number,
  max: number,
  ctx: z.RefinementCtx,
): number {
  const normalized = emptyToUndefined(raw);
  if (normalized === undefined) {
    return defaultValue;
  }
  if (!/^\d+$/.test(normalized)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: `${fieldName} must be an integer`,
    });
    return z.NEVER;
  }
  const parsed = Number.parseInt(normalized, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: `${fieldName} must be between ${min} and ${max}`,
    });
    return z.NEVER;
  }
  return parsed;
}

function validateUriWithProtocols(
  raw: string | undefined,
  allowedProtocols: readonly string[],
  fieldName: string,
  ctx: z.RefinementCtx,
): string {
  const normalized = emptyToUndefined(raw);
  if (normalized === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: `${fieldName} is required`,
    });
    return z.NEVER;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: `${fieldName} must be a valid URI`,
    });
    return z.NEVER;
  }

  if (!allowedProtocols.includes(parsed.protocol) || parsed.hostname.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: `${fieldName} must use an allowed scheme (${allowedProtocols.join(', ')}) and include a host`,
    });
    return z.NEVER;
  }

  return normalized;
}

function normalizeRedisTarget(rawUri: string): string {
  const parsed = new URL(rawUri);
  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  const port = parsed.port.length > 0 ? parsed.port : '6379';
  const strippedPath = parsed.pathname.replace(/\/+$/, '');
  let dbPath = '/0';
  if (strippedPath.length > 0) {
    const dbMatch = /^\/(\d+)$/.exec(strippedPath);
    dbPath = dbMatch ? `/${Number.parseInt(dbMatch[1] ?? '0', 10)}` : strippedPath;
  }
  return `${protocol}//${hostname}:${port}${dbPath}`;
}

function parseCorsOrigins(
  raw: string | undefined,
  isProduction: boolean,
  ctx: z.RefinementCtx,
): string[] {
  const normalized = emptyToUndefined(raw);
  if (normalized === undefined) {
    if (isProduction) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'CORS_ALLOWED_ORIGINS is required in production',
      });
      return z.NEVER;
    }
    return ['http://localhost:5173'];
  }

  const parts = normalized.split(',').map((item) => item.trim());
  if (parts.length === 0 || parts.some((item) => item.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['CORS_ALLOWED_ORIGINS'],
      message: 'CORS_ALLOWED_ORIGINS must not contain empty entries',
    });
    return z.NEVER;
  }

  const origins: string[] = [];
  for (const item of parts) {
    if (item === '*') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'CORS_ALLOWED_ORIGINS must never contain wildcard "*"',
      });
      return z.NEVER;
    }

    let parsed: URL;
    try {
      parsed = new URL(item);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'CORS_ALLOWED_ORIGINS must contain valid http(s):// origins',
      });
      return z.NEVER;
    }

    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.pathname !== '/' ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0 ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ALLOWED_ORIGINS'],
        message:
          'CORS_ALLOWED_ORIGINS entries must be exact http(s):// origins without paths or credentials',
      });
      return z.NEVER;
    }

    origins.push(parsed.origin);
  }

  return Array.from(new Set(origins));
}

function parseOptionalSecret(
  raw: string | undefined,
  fieldName: string,
  minLength: number,
  isProduction: boolean,
  ctx: z.RefinementCtx,
): string | undefined {
  const normalized = emptyToUndefined(raw);
  if (normalized === undefined) {
    if (isProduction) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [fieldName],
        message: `${fieldName} is required in production`,
      });
    }
    return undefined;
  }

  if (normalized.length < minLength) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [fieldName],
      message: `${fieldName} must be at least ${minLength} characters`,
    });
    return undefined;
  }

  return normalized;
}

function parsePublicKeysJson(
  raw: string | undefined,
  isProduction: boolean,
  ctx: z.RefinementCtx,
): Record<string, string> | undefined {
  const normalized = emptyToUndefined(raw);
  if (normalized === undefined) {
    if (isProduction) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_PUBLIC_KEYS_JSON'],
        message: 'JWT_PUBLIC_KEYS_JSON is required in production',
      });
    }
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_PUBLIC_KEYS_JSON'],
      message: 'JWT_PUBLIC_KEYS_JSON must be valid JSON',
    });
    return undefined;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_PUBLIC_KEYS_JSON'],
      message: 'JWT_PUBLIC_KEYS_JSON must be a JSON object mapping kid to public key',
    });
    return undefined;
  }

  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_PUBLIC_KEYS_JSON'],
      message: 'JWT_PUBLIC_KEYS_JSON must contain at least one key entry',
    });
    return undefined;
  }

  const keyMap: Record<string, string> = {};
  for (const [kid, keyValue] of entries) {
    if (kid.trim().length === 0 || typeof keyValue !== 'string' || keyValue.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_PUBLIC_KEYS_JSON'],
        message: 'JWT_PUBLIC_KEYS_JSON entries must map non-empty key IDs to non-empty key strings',
      });
      return undefined;
    }
    keyMap[kid] = keyValue;
  }

  return keyMap;
}

const rawEnvSchema = z
  .record(z.string(), z.string().optional())
  .superRefine((raw, ctx) => {
    if (emptyToUndefined(raw['JWT_ACCESS_SECRET']) !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message:
          'JWT_ACCESS_SECRET is retired and must not be configured; use asymmetric JWT_PRIVATE_KEY_CURRENT and JWT_PUBLIC_KEYS_JSON',
      });
    }
  })
  .transform((raw, ctx): EnvConfig => {
    const rawNodeEnv = emptyToUndefined(raw['NODE_ENV']) ?? 'development';
    const nodeEnvParsed = z.enum(NODE_ENV_VALUES).safeParse(rawNodeEnv);
    if (!nodeEnvParsed.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['NODE_ENV'],
        message: `NODE_ENV must be one of: ${NODE_ENV_VALUES.join(', ')}`,
      });
    }
    const nodeEnv = nodeEnvParsed.success ? nodeEnvParsed.data : 'development';
    const isProduction = nodeEnv === 'production';

    const port = parseIntegerString(raw['PORT'], 4000, 'PORT', 1, 65535, ctx);

    const mongodbUri = validateUriWithProtocols(
      raw['MONGODB_URI'],
      ['mongodb:', 'mongodb+srv:'],
      'MONGODB_URI',
      ctx,
    );

    const redisQueueUrl = validateUriWithProtocols(
      raw['REDIS_QUEUE_URL'],
      ['redis:', 'rediss:'],
      'REDIS_QUEUE_URL',
      ctx,
    );

    const redisSecurityUrl = validateUriWithProtocols(
      raw['REDIS_SECURITY_URL'],
      ['redis:', 'rediss:'],
      'REDIS_SECURITY_URL',
      ctx,
    );

    const redisTlsEnabled = parseBooleanString(
      raw['REDIS_TLS_ENABLED'],
      false,
      'REDIS_TLS_ENABLED',
      ctx,
    );

    if (
      isProduction &&
      (emptyToUndefined(raw['REDIS_TLS_ENABLED']) === undefined || redisTlsEnabled === false)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_TLS_ENABLED'],
        message: 'REDIS_TLS_ENABLED must be "true" in production',
      });
    }

    if (
      typeof redisQueueUrl === 'string' &&
      typeof redisSecurityUrl === 'string' &&
      redisQueueUrl.length > 0 &&
      redisSecurityUrl.length > 0
    ) {
      if (redisTlsEnabled === true) {
        if (!redisQueueUrl.toLowerCase().startsWith('rediss://')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['REDIS_QUEUE_URL'],
            message: 'REDIS_QUEUE_URL must use rediss:// when REDIS_TLS_ENABLED is true',
          });
        }
        if (!redisSecurityUrl.toLowerCase().startsWith('rediss://')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['REDIS_SECURITY_URL'],
            message: 'REDIS_SECURITY_URL must use rediss:// when REDIS_TLS_ENABLED is true',
          });
        }
      }

      if (normalizeRedisTarget(redisQueueUrl) === normalizeRedisTarget(redisSecurityUrl)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_SECURITY_URL'],
          message:
            'REDIS_QUEUE_URL and REDIS_SECURITY_URL must resolve to distinct isolated Redis targets',
        });
      }
    }

    const rawPrefix = emptyToUndefined(raw['REDIS_KEY_PREFIX']);
    let redisKeyPrefix = rawPrefix ?? (isProduction ? '' : 'bfms:dev');
    if (redisKeyPrefix.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_KEY_PREFIX'],
        message: 'REDIS_KEY_PREFIX is required in production',
      });
      redisKeyPrefix = 'bfms:prod';
    } else if (!/^[a-zA-Z0-9:_-]+$/.test(redisKeyPrefix)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_KEY_PREFIX'],
        message: 'REDIS_KEY_PREFIX may only contain alphanumeric characters, ":", "_", and "-"',
      });
    }

    const corsAllowedOrigins = parseCorsOrigins(raw['CORS_ALLOWED_ORIGINS'], isProduction, ctx);

    const rawLogLevel = emptyToUndefined(raw['LOG_LEVEL']) ?? 'info';
    const logLevelParsed = z.enum(LOG_LEVEL_VALUES).safeParse(rawLogLevel);
    if (!logLevelParsed.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['LOG_LEVEL'],
        message: `LOG_LEVEL must be one of: ${LOG_LEVEL_VALUES.join(', ')}`,
      });
    }
    const logLevel = logLevelParsed.success ? logLevelParsed.data : 'info';

    const logPretty = parseBooleanString(raw['LOG_PRETTY'], false, 'LOG_PRETTY', ctx);
    if (isProduction && logPretty === true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['LOG_PRETTY'],
        message: 'LOG_PRETTY must be false in production',
      });
    }

    const rawTrustProxy = emptyToUndefined(raw['TRUST_PROXY']);
    const trustProxy = rawTrustProxy ?? 'false';
    if (isProduction && rawTrustProxy === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TRUST_PROXY'],
        message: 'TRUST_PROXY is required in production',
      });
    } else {
      try {
        parseTrustProxy(trustProxy);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TRUST_PROXY'],
          message: err instanceof Error ? err.message : 'TRUST_PROXY is invalid',
        });
      }
    }

    const requestBodyLimit = emptyToUndefined(raw['REQUEST_BODY_LIMIT']) ?? '1mb';
    const limitMatch = /^(\d+)(b|kb|mb)$/i.exec(requestBodyLimit);
    if (!limitMatch || Number.parseInt(limitMatch[1] ?? '0', 10) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REQUEST_BODY_LIMIT'],
        message: 'REQUEST_BODY_LIMIT must be a positive size string matching <number>(b|kb|mb)',
      });
    }

    const shutdownTimeoutMs = parseIntegerString(
      raw['SHUTDOWN_TIMEOUT_MS'],
      30000,
      'SHUTDOWN_TIMEOUT_MS',
      1000,
      120000,
      ctx,
    );

    const authPepperCurrentVersion = parseIntegerString(
      raw['AUTH_PEPPER_CURRENT_VERSION'],
      1,
      'AUTH_PEPPER_CURRENT_VERSION',
      1,
      1000,
      ctx,
    );

    const activePepperKey = `AUTH_PEPPER_V${typeof authPepperCurrentVersion === 'number' ? authPepperCurrentVersion : 1}`;
    const authPepperActive = parseOptionalSecret(
      raw[activePepperKey],
      activePepperKey,
      32,
      isProduction,
      ctx,
    );

    const authArgon2SaltLength = parseIntegerString(
      raw['AUTH_ARGON2_SALT_LENGTH'],
      16,
      'AUTH_ARGON2_SALT_LENGTH',
      16,
      128,
      ctx,
    );

    const rawJwtKid = emptyToUndefined(raw['JWT_ACTIVE_KID']);
    const jwtActiveKid = rawJwtKid ?? (isProduction ? '' : 'dev-key-1');
    if (jwtActiveKid.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACTIVE_KID'],
        message: 'JWT_ACTIVE_KID is required in production',
      });
    }

    const jwtPrivateKeyCurrent = emptyToUndefined(raw['JWT_PRIVATE_KEY_CURRENT']);
    if (isProduction && jwtPrivateKeyCurrent === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_PRIVATE_KEY_CURRENT'],
        message: 'JWT_PRIVATE_KEY_CURRENT is required in production',
      });
    }

    const jwtIssuer = emptyToUndefined(raw['JWT_ISSUER']) ?? 'bfms-pacs-api';
    const jwtAudience = emptyToUndefined(raw['JWT_AUDIENCE']) ?? 'bfms-pacs-web';

    const jwtAccessTtl = emptyToUndefined(raw['JWT_ACCESS_TTL']) ?? '15m';
    const ttlMatch = /^(\d+)[smhd]$/.exec(jwtAccessTtl);
    if (!ttlMatch || Number.parseInt(ttlMatch[1] ?? '0', 10) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_TTL'],
        message: 'JWT_ACCESS_TTL must be a positive duration matching <number>(s|m|h|d)',
      });
    }

    const jwtPublicKeys = parsePublicKeysJson(raw['JWT_PUBLIC_KEYS_JSON'], isProduction, ctx);
    const cookieSigningSecret = parseOptionalSecret(
      raw['COOKIE_SIGNING_SECRET'],
      'COOKIE_SIGNING_SECRET',
      32,
      isProduction,
      ctx,
    );
    const bankDekKeyV1 = parseOptionalSecret(
      raw['BANK_DEK_KEY_V1'],
      'BANK_DEK_KEY_V1',
      32,
      isProduction,
      ctx,
    );
    const bankHmacPepperV1 = parseOptionalSecret(
      raw['BANK_HMAC_PEPPER_V1'],
      'BANK_HMAC_PEPPER_V1',
      32,
      isProduction,
      ctx,
    );

    return {
      NODE_ENV: nodeEnv,
      PORT: port,
      MONGODB_URI: mongodbUri,
      REDIS_QUEUE_URL: redisQueueUrl,
      REDIS_SECURITY_URL: redisSecurityUrl,
      REDIS_TLS_ENABLED: redisTlsEnabled,
      REDIS_KEY_PREFIX: redisKeyPrefix,
      CORS_ALLOWED_ORIGINS: corsAllowedOrigins,
      LOG_LEVEL: logLevel,
      LOG_PRETTY: logPretty,
      TRUST_PROXY: trustProxy,
      REQUEST_BODY_LIMIT: requestBodyLimit,
      SHUTDOWN_TIMEOUT_MS: shutdownTimeoutMs,
      AUTH_PEPPER_CURRENT_VERSION: authPepperCurrentVersion,
      AUTH_PEPPER_ACTIVE: authPepperActive,
      AUTH_ARGON2_SALT_LENGTH: authArgon2SaltLength,
      JWT_ACTIVE_KID: jwtActiveKid,
      JWT_PRIVATE_KEY_CURRENT: jwtPrivateKeyCurrent,
      JWT_ISSUER: jwtIssuer,
      JWT_AUDIENCE: jwtAudience,
      JWT_ACCESS_TTL: jwtAccessTtl,
      JWT_PUBLIC_KEYS: jwtPublicKeys,
      COOKIE_SIGNING_SECRET: cookieSigningSecret,
      BANK_DEK_KEY_V1: bankDekKeyV1,
      BANK_HMAC_PEPPER_V1: bankHmacPepperV1,
    };
  });

export function parseEnv(rawEnv: Record<string, string | undefined>): EnvConfig {
  const result = rawEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const messages = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
      return `${path}: ${issue.message}`;
    });
    const uniqueMessages = Array.from(new Set(messages));
    throw new Error(`Invalid environment configuration:\n- ${uniqueMessages.join('\n- ')}`);
  }
  return result.data;
}

export function loadEnv(): EnvConfig {
  return parseEnv(process.env);
}

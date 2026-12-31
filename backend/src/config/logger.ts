import pino, { type Logger } from 'pino';
import type { EnvConfig } from '../types/env.js';
import { sanitizeErrorForLog } from '../utils/redact.js';

export const LOG_REDACTION_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers["proxy-authorization"]',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers["proxy-authorization"]',
  'headers.cookie',
  'headers["set-cookie"]',
  'authorization',
  'cookie',
  'setCookie',
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'passwordHistory',
  '*.passwordHistory',
  'newPassword',
  '*.newPassword',
  'currentPassword',
  '*.currentPassword',
  'pepper',
  '*.pepper',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'csrfToken',
  '*.csrfToken',
  'resetToken',
  '*.resetToken',
  'secret',
  '*.secret',
  'privateKey',
  '*.privateKey',
  'cookieSigningSecret',
  '*.cookieSigningSecret',
  'bankAccountNumber',
  '*.bankAccountNumber',
  'ifsc',
  '*.ifsc',
];

export type AppLogger = Logger;

export function createLogger(
  env: Pick<EnvConfig, 'LOG_LEVEL' | 'NODE_ENV'> & { LOG_PRETTY?: boolean },
): AppLogger {
  return pino({
    level: env.LOG_LEVEL,
    base: {
      service: 'bfms-pacs-backend',
      env: env.NODE_ENV,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [...LOG_REDACTION_PATHS],
      censor: '[REDACTED]',
    },
    serializers: {
      err: (err: unknown) => sanitizeErrorForLog(err),
      error: (err: unknown) => sanitizeErrorForLog(err),
    },
  });
}

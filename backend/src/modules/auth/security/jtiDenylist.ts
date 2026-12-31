import type { AppLogger } from '../../../config/logger.js';
import type { RedisClientLike } from '../../../redis/types.js';
import type { EnvConfig } from '../../../types/env.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import type { SecurityRedisCommands } from './rateLimiter.js';

export interface CreateJtiDenylistDeps {
  env: Pick<EnvConfig, 'REDIS_KEY_PREFIX'>;
  getClient: () => SecurityRedisCommands | RedisClientLike | null;
  logger: AppLogger;
}

export interface JtiDenylist {
  denyJti(jti: string, ttlSeconds: number): Promise<void>;
  isJtiDenied(jti: string): Promise<boolean>;
}

function asJtiRedisCommands(
  client: SecurityRedisCommands | RedisClientLike | null,
): Pick<SecurityRedisCommands, 'status' | 'get' | 'set'> | null {
  if (client === null) {
    return null;
  }
  const candidate = client as unknown as Record<string, unknown>;
  if (typeof candidate['get'] !== 'function' || typeof candidate['set'] !== 'function') {
    return null;
  }
  return client as SecurityRedisCommands;
}

export function createJtiDenylist(deps: CreateJtiDenylistDeps): JtiDenylist {
  const { env, getClient, logger } = deps;
  const keyPrefix = `${env.REDIS_KEY_PREFIX}:jti:deny`;

  function buildKey(jti: string): string {
    return `${keyPrefix}:${jti}`;
  }

  return {
    async denyJti(jti: string, ttlSeconds: number): Promise<void> {
      if (typeof jti !== 'string' || jti.trim().length === 0) {
        return;
      }
      if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
        return;
      }

      const client = asJtiRedisCommands(getClient());
      if (client === null || client.status !== 'ready') {
        logger.warn(
          { jti },
          'Redis security client unavailable for JTI denylist write; relying on authoritative MongoDB revocation',
        );
        return;
      }

      const effectiveTtlSeconds = Math.max(1, Math.ceil(ttlSeconds));
      try {
        await client.set(buildKey(jti), '1', 'EX', effectiveTtlSeconds);
      } catch (err) {
        logger.warn(
          {
            jti,
            err: sanitizeErrorForLog(err),
          },
          'Failed to write JTI denylist entry to Redis; relying on authoritative MongoDB revocation',
        );
      }
    },

    async isJtiDenied(jti: string): Promise<boolean> {
      if (typeof jti !== 'string' || jti.trim().length === 0) {
        return false;
      }

      const client = asJtiRedisCommands(getClient());
      if (client === null || client.status !== 'ready') {
        logger.warn(
          { jti },
          'Redis security client unavailable for JTI denylist read; falling through to MongoDB session check',
        );
        return false;
      }

      try {
        const value = await client.get(buildKey(jti));
        return value === '1';
      } catch (err) {
        logger.warn(
          {
            jti,
            err: sanitizeErrorForLog(err),
          },
          'Failed to read JTI denylist entry from Redis; falling through to MongoDB session check',
        );
        return false;
      }
    },
  };
}

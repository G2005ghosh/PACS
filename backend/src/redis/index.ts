import type { AppLogger } from '../config/logger.js';
import type { EnvConfig } from '../types/env.js';
import { createQueueRedisClient } from './queueClient.js';
import { createSecurityRedisClient } from './securityClient.js';
import type {
  ManagedRedisClient,
  RedisClientFactory,
  RedisHealthReport,
  RedisManager,
} from './types.js';

export type {
  ManagedRedisClient,
  RedisClientFactory,
  RedisClientLike,
  RedisConnectionStatus,
  RedisHealthReport,
  RedisManager,
  RedisRole,
} from './types.js';
export { buildQueueRedisOptions, createQueueRedisClient } from './queueClient.js';
export { buildSecurityRedisOptions, createSecurityRedisClient } from './securityClient.js';

export interface CreateRedisManagerOptions {
  env: Pick<EnvConfig, 'REDIS_QUEUE_URL' | 'REDIS_SECURITY_URL' | 'REDIS_TLS_ENABLED'>;
  logger: AppLogger;
  createRedisClient?: RedisClientFactory;
  createQueueClient?: (opts: {
    env: Pick<EnvConfig, 'REDIS_QUEUE_URL' | 'REDIS_TLS_ENABLED'>;
    logger: AppLogger;
    createRedisClient?: RedisClientFactory;
  }) => ManagedRedisClient;
  createSecurityClient?: (opts: {
    env: Pick<EnvConfig, 'REDIS_SECURITY_URL' | 'REDIS_TLS_ENABLED'>;
    logger: AppLogger;
    createRedisClient?: RedisClientFactory;
  }) => ManagedRedisClient;
}

export function createRedisManager(options: CreateRedisManagerOptions): RedisManager {
  const {
    env,
    logger,
    createRedisClient,
    createQueueClient = createQueueRedisClient,
    createSecurityClient = createSecurityRedisClient,
  } = options;

  const queueClient = createQueueClient({
    env,
    logger,
    ...(createRedisClient ? { createRedisClient } : {}),
  });

  const securityClient = createSecurityClient({
    env,
    logger,
    ...(createRedisClient ? { createRedisClient } : {}),
  });

  async function connectAll(): Promise<void> {
    const results = await Promise.allSettled([queueClient.connect(), securityClient.connect()]);
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length > 0) {
      const reasons = failures
        .map((failure) =>
          failure.reason instanceof Error ? failure.reason.message : 'Redis connection failed',
        )
        .join('; ');
      throw new Error(reasons);
    }
  }

  async function disconnectAll(): Promise<void> {
    const results = await Promise.allSettled([
      queueClient.disconnect(),
      securityClient.disconnect(),
    ]);
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length > 0) {
      const reasons = failures
        .map((failure) =>
          failure.reason instanceof Error ? failure.reason.message : 'Redis disconnect failed',
        )
        .join('; ');
      throw new Error(reasons);
    }
  }

  async function getHealth(): Promise<RedisHealthReport> {
    const [security, queue] = await Promise.all([
      securityClient.getHealth(),
      queueClient.getHealth(),
    ]);
    return { security, queue };
  }

  return {
    queueClient,
    securityClient,
    connectAll,
    disconnectAll,
    getHealth,
  };
}

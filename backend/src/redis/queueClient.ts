import { Redis, type RedisOptions } from 'ioredis';
import type { AppLogger } from '../config/logger.js';
import type { EnvConfig } from '../types/env.js';
import type { DependencyHealth } from '../types/health.js';
import { redactSecretsInText, redactUri, sanitizeErrorForLog } from '../utils/redact.js';
import {
  createExponentialJitterRetryStrategy,
  type ManagedRedisClient,
  type RedisClientFactory,
  type RedisClientLike,
} from './types.js';

const HEALTH_PING_TIMEOUT_MS = 1500;
const QUIT_TIMEOUT_MS = 2000;

export interface CreateQueueRedisClientOptions {
  env: Pick<EnvConfig, 'REDIS_QUEUE_URL' | 'REDIS_TLS_ENABLED'>;
  logger: AppLogger;
  createRedisClient?: RedisClientFactory;
  healthPingTimeoutMs?: number;
}

export function buildQueueRedisOptions(env: Pick<EnvConfig, 'REDIS_TLS_ENABLED'>): RedisOptions {
  return {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 5000,
    lazyConnect: true,
    retryStrategy: createExponentialJitterRetryStrategy(200, 5000),
    ...(env.REDIS_TLS_ENABLED ? { tls: {} } : {}),
  };
}

async function runWithTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(timeoutMessage));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function createQueueRedisClient(options: CreateQueueRedisClientOptions): ManagedRedisClient {
  const {
    env,
    logger,
    createRedisClient = (url, redisOpts) => new Redis(url, redisOpts) as unknown as RedisClientLike,
    healthPingTimeoutMs = HEALTH_PING_TIMEOUT_MS,
  } = options;

  const redactedTarget = redactUri(env.REDIS_QUEUE_URL);
  const redisOptions = buildQueueRedisOptions(env);
  const client = createRedisClient(env.REDIS_QUEUE_URL, redisOptions);

  client.on('ready', () => {
    logger.info({ role: 'queue', target: redactedTarget }, 'Redis queue client ready');
  });

  client.on('close', () => {
    logger.warn({ role: 'queue', target: redactedTarget }, 'Redis queue client closed');
  });

  client.on('reconnecting', (delayMs: unknown) => {
    logger.warn(
      {
        role: 'queue',
        target: redactedTarget,
        delayMs: typeof delayMs === 'number' ? delayMs : undefined,
      },
      'Redis queue client reconnecting',
    );
  });

  client.on('error', (err: unknown) => {
    logger.error(
      {
        role: 'queue',
        target: redactedTarget,
        err: sanitizeErrorForLog(err),
      },
      'Redis queue client error',
    );
  });

  let connectPromise: Promise<void> | null = null;

  function waitForInFlightConnection(): Promise<void> {
    if (client.status === 'ready') {
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const cleanup = (): void => {
        client.off?.('ready', onReady);
        client.off?.('error', onError);
        client.off?.('end', onEnd);
        if (client.off === undefined && client.removeListener !== undefined) {
          client.removeListener('ready', onReady);
          client.removeListener('error', onError);
          client.removeListener('end', onEnd);
        }
      };

      const onReady = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve();
      };

      const onError = (err: unknown): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        const safeMessage =
          err instanceof Error
            ? redactSecretsInText(err.message)
            : 'Redis queue client connection failed';
        reject(new Error(safeMessage || 'Redis queue client connection failed'));
      };

      const onEnd = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(new Error('Redis queue client connection closed before ready'));
      };

      client.on('ready', onReady);
      client.on('error', onError);
      client.on('end', onEnd);

      if (client.status === 'ready') {
        onReady();
      } else if (client.status === 'end') {
        onEnd();
      }
    });
  }

  async function connect(): Promise<void> {
    if (client.status === 'ready') {
      return;
    }

    if (connectPromise !== null) {
      return connectPromise;
    }

    connectPromise = (async () => {
      try {
        if (client.status === 'ready') {
          return;
        }
        if (client.status === 'connecting' || client.status === 'connect') {
          await waitForInFlightConnection();
          return;
        }
        await client.connect();
      } catch (err) {
        logger.error(
          {
            role: 'queue',
            target: redactedTarget,
            err: sanitizeErrorForLog(err),
          },
          'Failed to connect Redis queue client',
        );
        const safeMessage =
          err instanceof Error
            ? redactSecretsInText(err.message)
            : 'Redis queue client connection failed';
        throw new Error(safeMessage || 'Redis queue client connection failed');
      }
    })();

    try {
      await connectPromise;
    } finally {
      connectPromise = null;
    }
  }

  async function disconnect(): Promise<void> {
    if (client.status === 'wait' || client.status === 'end') {
      client.disconnect(false);
      return;
    }

    try {
      await runWithTimeout(
        () => client.quit(),
        QUIT_TIMEOUT_MS,
        `Redis queue quit timed out after ${QUIT_TIMEOUT_MS}ms`,
      );
    } catch (err) {
      logger.warn(
        {
          role: 'queue',
          target: redactedTarget,
          err: sanitizeErrorForLog(err),
        },
        'Redis queue client quit failed; forcing disconnect',
      );
      client.disconnect(false);
    }
  }

  async function getHealth(): Promise<DependencyHealth> {
    const startedAt = Date.now();
    if (client.status !== 'ready') {
      return {
        status: 'down',
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'Unavailable',
      };
    }

    try {
      const pong = await runWithTimeout(
        () => client.ping(),
        healthPingTimeoutMs,
        `Redis queue ping timed out after ${healthPingTimeoutMs}ms`,
      );
      if (typeof pong !== 'string' || pong.toUpperCase() !== 'PONG') {
        throw new Error('Unexpected Redis ping response');
      }
      return {
        status: 'up',
        latencyMs: Math.max(0, Date.now() - startedAt),
      };
    } catch (err) {
      logger.warn(
        {
          role: 'queue',
          target: redactedTarget,
          err: sanitizeErrorForLog(err),
        },
        'Redis queue health check failed',
      );
      return {
        status: 'down',
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'Unavailable',
      };
    }
  }

  return {
    role: 'queue',
    client,
    options: { ...redisOptions },
    connect,
    disconnect,
    getHealth,
  };
}

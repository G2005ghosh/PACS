/**
 * Mocked unit tests for isolated dual Redis clients (`src/redis/*`).
 *
 * NOTE: These are mocked unit tests using an injected fake RedisClientLike factory.
 * They do NOT connect to any live Redis server.
 */

import { EventEmitter } from 'node:events';
import type { RedisOptions } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/config/logger.js';
import {
  buildQueueRedisOptions,
  buildSecurityRedisOptions,
  createRedisManager,
} from '../src/redis/index.js';
import {
  createExponentialJitterRetryStrategy,
  type RedisClientLike,
  type RedisConnectionStatus,
} from '../src/redis/types.js';

interface FakeRedisInstance {
  url: string;
  options: RedisOptions;
  client: RedisClientLike & EventEmitter;
  connectSpy: ReturnType<typeof vi.fn>;
  pingSpy: ReturnType<typeof vi.fn>;
  quitSpy: ReturnType<typeof vi.fn>;
  disconnectSpy: ReturnType<typeof vi.fn>;
  setStatus: (status: RedisConnectionStatus) => void;
}

function createFakeRedisFactory() {
  const instances: FakeRedisInstance[] = [];

  const factory = (url: string, options: RedisOptions): RedisClientLike => {
    const emitter = new EventEmitter();
    let status: RedisConnectionStatus = 'wait';

    const connectSpy = vi.fn(async () => {
      status = 'ready';
      emitter.emit('ready');
    });

    const pingSpy = vi.fn(async () => 'PONG');

    const quitSpy = vi.fn(async () => {
      status = 'end';
      emitter.emit('close');
      return 'OK';
    });

    const disconnectSpy = vi.fn(() => {
      status = 'end';
    });

    const client = Object.assign(emitter, {
      connect: connectSpy,
      ping: pingSpy,
      quit: quitSpy,
      disconnect: disconnectSpy,
    }) as unknown as RedisClientLike & EventEmitter;

    Object.defineProperty(client, 'status', {
      get: () => status,
      enumerable: true,
    });

    instances.push({
      url,
      options,
      client,
      connectSpy,
      pingSpy,
      quitSpy,
      disconnectSpy,
      setStatus: (next: RedisConnectionStatus) => {
        status = next;
      },
    });

    return client;
  };

  return { factory, instances };
}

function createSpyLogger() {
  const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
  const infoSpy = vi.spyOn(logger, 'info');
  const warnSpy = vi.spyOn(logger, 'warn');
  const errorSpy = vi.spyOn(logger, 'error');
  return { logger, infoSpy, warnSpy, errorSpy };
}

describe('Redis client options & retry strategy', () => {
  it('configures distinct queue and security options and enables TLS when requested', () => {
    const queueOptsNoTls = buildQueueRedisOptions({ REDIS_TLS_ENABLED: false });
    expect(queueOptsNoTls.maxRetriesPerRequest).toBeNull();
    expect(queueOptsNoTls.enableReadyCheck).toBe(false);
    expect(queueOptsNoTls.lazyConnect).toBe(true);
    expect(queueOptsNoTls.tls).toBeUndefined();

    const securityOptsNoTls = buildSecurityRedisOptions({ REDIS_TLS_ENABLED: false });
    expect(securityOptsNoTls.maxRetriesPerRequest).toBe(2);
    expect(securityOptsNoTls.enableReadyCheck).toBe(true);
    expect(securityOptsNoTls.connectTimeout).toBe(5000);
    expect(securityOptsNoTls.commandTimeout).toBe(3000);
    expect(securityOptsNoTls.lazyConnect).toBe(true);
    expect(securityOptsNoTls.tls).toBeUndefined();

    expect(buildQueueRedisOptions({ REDIS_TLS_ENABLED: true }).tls).toEqual({});
    expect(buildSecurityRedisOptions({ REDIS_TLS_ENABLED: true }).tls).toEqual({});
  });

  it('bounds exponential jitter retry delays within [50, maxDelayMs]', () => {
    const strategy = createExponentialJitterRetryStrategy(200, 5000);
    for (let attempt = 1; attempt <= 15; attempt += 1) {
      const delay = strategy(attempt);
      expect(delay).toBeGreaterThanOrEqual(50);
      expect(delay).toBeLessThanOrEqual(5000);
    }
  });
});

describe('createRedisManager — dual isolated clients & fail-closed behavior', () => {
  const queueUrl = 'rediss://default:QueueSecretPass11@queue-redis.internal:6379/0';
  const securityUrl = 'rediss://default:SecuritySecretPass22@security-redis.internal:6380/0';

  it('creates strictly isolated queue and security clients with expected URLs and options', async () => {
    const { factory, instances } = createFakeRedisFactory();
    const { logger } = createSpyLogger();

    const manager = createRedisManager({
      env: {
        REDIS_QUEUE_URL: queueUrl,
        REDIS_SECURITY_URL: securityUrl,
        REDIS_TLS_ENABLED: true,
      },
      logger,
      createRedisClient: factory,
    });

    expect(instances).toHaveLength(2);
    const queueInstance = instances[0];
    const securityInstance = instances[1];
    expect(queueInstance?.url).toBe(queueUrl);
    expect(securityInstance?.url).toBe(securityUrl);
    expect(queueInstance?.options.maxRetriesPerRequest).toBeNull();
    expect(queueInstance?.options.enableReadyCheck).toBe(false);
    expect(securityInstance?.options.maxRetriesPerRequest).toBe(2);
    expect(securityInstance?.options.enableReadyCheck).toBe(true);
    expect(securityInstance?.options.connectTimeout).toBe(5000);
    expect(securityInstance?.options.commandTimeout).toBe(3000);

    // Security client has no unsafe in-memory fallback store methods
    const securityObj = manager.securityClient as unknown as Record<string, unknown>;
    expect(securityObj['fallbackStore']).toBeUndefined();
    expect(securityObj['inMemoryFallback']).toBeUndefined();

    await manager.connectAll();
    const health = await manager.getHealth();
    expect(health.queue.status).toBe('up');
    expect(health.security.status).toBe('up');
  });

  it('fails closed on ping failure, timeout, or non-ready status without leaking raw error or URLs', async () => {
    const { factory, instances } = createFakeRedisFactory();
    const { logger, warnSpy } = createSpyLogger();

    const manager = createRedisManager({
      env: {
        REDIS_QUEUE_URL: queueUrl,
        REDIS_SECURITY_URL: securityUrl,
        REDIS_TLS_ENABLED: true,
      },
      logger,
      createRedisClient: factory,
    });

    // Before connect (status === 'wait') -> both down
    const preConnectHealth = await manager.getHealth();
    expect(preConnectHealth.queue).toMatchObject({ status: 'down', message: 'Unavailable' });
    expect(preConnectHealth.security).toMatchObject({ status: 'down', message: 'Unavailable' });

    await manager.connectAll();

    // Queue ping throws secret-bearing error; security returns unexpected PONG response
    instances[0]?.pingSpy.mockRejectedValueOnce(new Error(`ECONNRESET on ${queueUrl}`));
    instances[1]?.pingSpy.mockResolvedValueOnce('NOT_PONG');

    const degradedHealth = await manager.getHealth();
    expect(degradedHealth.queue).toMatchObject({ status: 'down', message: 'Unavailable' });
    expect(degradedHealth.security).toMatchObject({ status: 'down', message: 'Unavailable' });

    const serialized = JSON.stringify(degradedHealth);
    expect(serialized).not.toContain('QueueSecretPass11');
    expect(serialized).not.toContain('SecuritySecretPass22');
    expect(serialized).not.toContain('ECONNRESET');
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('QueueSecretPass11');
  });

  it('handles error/close/reconnecting events safely without unhandled error crashes', async () => {
    const { factory, instances } = createFakeRedisFactory();
    const { logger, warnSpy, errorSpy } = createSpyLogger();

    createRedisManager({
      env: {
        REDIS_QUEUE_URL: queueUrl,
        REDIS_SECURITY_URL: securityUrl,
        REDIS_TLS_ENABLED: true,
      },
      logger,
      createRedisClient: factory,
    });

    // Emit 'error' on both clients; listener must prevent unhandled EventEmitter crash
    instances[0]?.client.emit('error', new Error(`connect failure ${queueUrl}`));
    instances[1]?.client.emit('error', new Error(`connect failure ${securityUrl}`));
    instances[0]?.client.emit('reconnecting', 400);
    instances[1]?.client.emit('close');

    expect(errorSpy).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalled();

    const allLogs = JSON.stringify([errorSpy.mock.calls, warnSpy.mock.calls]);
    expect(allLogs).not.toContain('QueueSecretPass11');
    expect(allLogs).not.toContain('SecuritySecretPass22');
  });

  it('handles connectAll failure aggregation and disconnectAll lifecycle (quit vs forced disconnect)', async () => {
    const { factory, instances } = createFakeRedisFactory();
    const { logger } = createSpyLogger();

    const manager = createRedisManager({
      env: {
        REDIS_QUEUE_URL: queueUrl,
        REDIS_SECURITY_URL: securityUrl,
        REDIS_TLS_ENABLED: false,
      },
      logger,
      createRedisClient: factory,
    });

    // Simulate queue connect rejection with secret password in driver message
    instances[0]?.connectSpy.mockRejectedValueOnce(new Error(`NOAUTH failed for ${queueUrl}`));

    let connectErr: Error | undefined;
    try {
      await manager.connectAll();
    } catch (err) {
      connectErr = err as Error;
    }
    expect(connectErr).toBeInstanceOf(Error);
    expect(connectErr?.message).not.toContain('QueueSecretPass11');

    // Ready queue quits cleanly; waiting security client calls disconnect(false); quit failure falls back to disconnect(false)
    instances[0]?.setStatus('ready');
    instances[0]?.quitSpy.mockRejectedValueOnce(new Error('quit failed'));
    instances[1]?.setStatus('wait');

    await manager.disconnectAll();
    expect(instances[0]?.quitSpy).toHaveBeenCalledTimes(1);
    expect(instances[0]?.disconnectSpy).toHaveBeenCalledWith(false);
    expect(instances[1]?.quitSpy).not.toHaveBeenCalled();
    expect(instances[1]?.disconnectSpy).toHaveBeenCalledWith(false);
  });

  it('deduplicates concurrent connect() calls and awaits ready/error when status is already connecting', async () => {
    const { factory, instances } = createFakeRedisFactory();
    const { logger } = createSpyLogger();

    const manager = createRedisManager({
      env: {
        REDIS_QUEUE_URL: queueUrl,
        REDIS_SECURITY_URL: securityUrl,
        REDIS_TLS_ENABLED: false,
      },
      logger,
      createRedisClient: factory,
    });

    const queueInst = instances[0]!;
    const securityInst = instances[1]!;

    // 1. Concurrent connect() calls on queueClient deduplicate to a single client.connect()
    let resolveQueueConnect: (() => void) | undefined;
    queueInst.connectSpy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          queueInst.setStatus('connecting');
          resolveQueueConnect = () => {
            queueInst.setStatus('ready');
            queueInst.client.emit('ready');
            resolve();
          };
        }),
    );

    const q1 = manager.queueClient.connect();
    const q2 = manager.queueClient.connect();
    expect(queueInst.connectSpy).toHaveBeenCalledTimes(1);
    resolveQueueConnect?.();
    await Promise.all([q1, q2]);
    expect(queueInst.connectSpy).toHaveBeenCalledTimes(1);

    // 2. Calling connect() when status is already 'connecting' awaits 'ready' without calling client.connect()
    securityInst.setStatus('connecting');
    const secConnectPromise = manager.securityClient.connect();
    expect(securityInst.connectSpy).not.toHaveBeenCalled();
    securityInst.setStatus('ready');
    securityInst.client.emit('ready');
    await secConnectPromise;
    expect(securityInst.connectSpy).not.toHaveBeenCalled();

    // 3. Calling connect() when status is 'connecting' and 'error' fires rejects with redacted message
    securityInst.setStatus('connecting');
    const secErrPromise = manager.securityClient.connect();
    expect(securityInst.connectSpy).not.toHaveBeenCalled();
    securityInst.client.emit('error', new Error(`Handshake failed for ${securityUrl}`));
    let caughtSecErr: Error | undefined;
    try {
      await secErrPromise;
    } catch (err) {
      caughtSecErr = err as Error;
    }
    expect(caughtSecErr).toBeInstanceOf(Error);
    expect(caughtSecErr?.message).not.toContain('SecuritySecretPass22');
  });
});

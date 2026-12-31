/**
 * Mocked unit tests for graceful shutdown orchestration (`src/utils/shutdown.ts`).
 *
 * NOTE: Pure unit tests using fake servers/queues/redis/database/signal targets.
 * No live network sockets, processes, MongoDB, or Redis instances are used.
 */

import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/config/logger.js';
import { createShutdownHandler, type ShutdownServerLike } from '../src/utils/shutdown.js';

afterEach(() => {
  vi.useRealTimers();
});

function makeSilentLogger() {
  return createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
}

describe('createShutdownHandler', () => {
  it('executes shutdown steps in strict order and invokes onExit(0)', async () => {
    const order: string[] = [];

    const server: ShutdownServerLike = {
      listening: true,
      close(cb) {
        order.push('server.close');
        cb();
      },
      closeIdleConnections() {
        order.push('server.closeIdleConnections');
      },
    };

    const queues = {
      closeAll: vi.fn(async (timeoutMs?: number) => {
        order.push(`queues.closeAll(${timeoutMs})`);
      }),
    };

    const redis = {
      disconnectAll: vi.fn(async () => {
        order.push('redis.disconnectAll');
      }),
    };

    const database = {
      disconnect: vi.fn(async () => {
        order.push('database.disconnect');
      }),
    };

    const onExit = vi.fn(() => {
      order.push('onExit(0)');
    });

    const shutdown = createShutdownHandler({
      server,
      queues,
      redis,
      database,
      logger: makeSilentLogger(),
      timeoutMs: 30000,
      onExit,
    });

    expect(shutdown.isShuttingDown()).toBe(false);
    await shutdown('SIGTERM');

    expect(shutdown.isShuttingDown()).toBe(true);
    expect(order).toEqual([
      'server.close',
      'server.closeIdleConnections',
      'queues.closeAll(30000)',
      'redis.disconnectAll',
      'database.disconnect',
      'onExit(0)',
    ]);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(0);
  });

  it('is idempotent on duplicate SIGTERM/SIGINT signals and cleans up signal listeners', async () => {
    const emitter = new EventEmitter();
    let resolveServerClose: (() => void) | undefined;

    const server: ShutdownServerLike = {
      listening: true,
      close(cb) {
        resolveServerClose = () => cb();
      },
      closeIdleConnections: vi.fn(),
    };
    const queues = { closeAll: vi.fn(async () => {}) };
    const redis = { disconnectAll: vi.fn(async () => {}) };
    const database = { disconnect: vi.fn(async () => {}) };
    const onExit = vi.fn();

    const shutdown = createShutdownHandler({
      server,
      queues,
      redis,
      database,
      logger: makeSilentLogger(),
      onExit,
    });

    const unregister = shutdown.registerSignals(emitter);
    expect(emitter.listenerCount('SIGTERM')).toBe(1);
    expect(emitter.listenerCount('SIGINT')).toBe(1);

    // Emit duplicate signals while first shutdown is still waiting on server.close
    emitter.emit('SIGTERM');
    emitter.emit('SIGINT');
    const p1 = shutdown('SIGTERM');
    const p2 = shutdown('SIGINT');

    expect(p1).toBe(p2);
    expect(shutdown.isShuttingDown()).toBe(true);

    resolveServerClose?.();
    await p1;

    expect(queues.closeAll).toHaveBeenCalledTimes(1);
    expect(redis.disconnectAll).toHaveBeenCalledTimes(1);
    expect(database.disconnect).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(0);

    unregister();
    expect(emitter.listenerCount('SIGTERM')).toBe(0);
    expect(emitter.listenerCount('SIGINT')).toBe(0);
  });

  it('treats non-listening or ERR_SERVER_NOT_RUNNING server as clean and exits 1 when a dependency fails', async () => {
    const serverNotRunningErr = Object.assign(new Error('Not running'), {
      code: 'ERR_SERVER_NOT_RUNNING',
    });

    const server: ShutdownServerLike = {
      listening: true,
      close(cb) {
        cb(serverNotRunningErr);
      },
    };
    const queues = {
      closeAll: vi.fn(async () => {
        throw new Error('Queue drain error');
      }),
    };
    const redis = { disconnectAll: vi.fn(async () => {}) };
    const database = { disconnect: vi.fn(async () => {}) };
    const onExit = vi.fn();

    const shutdown = createShutdownHandler({
      server,
      queues,
      redis,
      database,
      logger: makeSilentLogger(),
      onExit,
    });

    await shutdown('SIGTERM');

    // Subsequent dependencies still get closed even when queues.closeAll throws
    expect(redis.disconnectAll).toHaveBeenCalledTimes(1);
    expect(database.disconnect).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1);
  });

  it('forces exit with code 1 when bounded shutdown timeout elapses without hanging', async () => {
    vi.useFakeTimers();

    const server: ShutdownServerLike = {
      listening: false,
      close(cb) {
        cb();
      },
    };

    let releaseQueue: (() => void) | undefined;
    const queues = {
      closeAll: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            releaseQueue = resolve;
          }),
      ),
    };
    const onExit = vi.fn();

    const shutdown = createShutdownHandler({
      server,
      queues,
      logger: makeSilentLogger(),
      timeoutMs: 30000,
      onExit,
    });

    const shutdownPromise = shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(30000);

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1);

    // Even if stalled promise resolves later, onExit is not called a second time
    releaseQueue?.();
    await shutdownPromise;
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

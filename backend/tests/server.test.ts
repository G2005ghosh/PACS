/**
 * Mocked unit tests for `startServer()` initialization, fail-fast env checks,
 * unprovisioned dependency resilience, and shutdown signal registration (`src/server.ts`).
 *
 * NOTE: Uses mocked database, redis, queue registry, Express app listen, and shutdown modules.
 * Does NOT open live TCP sockets or connect to MongoDB/Redis.
 */

import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const callOrder: string[] = [];
  const dotenvConfig = vi.fn();
  const dbConnect = vi.fn(async () => {
    callOrder.push('database.connect');
  });
  const dbDisconnect = vi.fn(async () => {});
  const dbGetHealth = vi.fn(async () => ({ status: 'up' as const }));

  const redisConnectAll = vi.fn(async () => {
    callOrder.push('redis.connectAll');
  });
  const redisDisconnectAll = vi.fn(async () => {});
  const redisSecurityHealth = vi.fn(async () => ({ status: 'up' as const }));
  const redisQueueHealth = vi.fn(async () => ({ status: 'up' as const }));

  const queuesCloseAll = vi.fn(async () => {});
  const createQueueRegistryMock = vi.fn(() => {
    callOrder.push('createQueueRegistry');
    return {
      getQueue: vi.fn(),
      getDeadLetterQueue: vi.fn(),
      getQueueNames: () => [],
      getAllQueues: () => [],
      moveToDeadLetter: vi.fn(),
      closeAll: mocks.queuesCloseAll,
    };
  });
  const registerSignals = vi.fn(() => vi.fn());
  const shutdownFn = vi.fn(async () => {});

  const serverListeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const addServerListener = (event: string, cb: (...args: unknown[]) => void) => {
    const list = serverListeners.get(event) ?? [];
    list.push(cb);
    serverListeners.set(event, list);
  };

  const fakeServer = {
    listening: true,
    close: vi.fn((cb: (err?: Error) => void) => cb()),
    closeIdleConnections: vi.fn(),
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      addServerListener(event, cb);
      return fakeServer;
    }),
    once: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      const wrapped = (...args: unknown[]) => {
        const list = serverListeners.get(event) ?? [];
        serverListeners.set(
          event,
          list.filter((fn) => fn !== wrapped),
        );
        cb(...args);
      };
      addServerListener(event, wrapped);
      return fakeServer;
    }),
    emit: (event: string, ...args: unknown[]) => {
      const list = [...(serverListeners.get(event) ?? [])];
      for (const fn of list) {
        fn(...args);
      }
      return list.length > 0;
    },
    removeAllListeners: () => {
      serverListeners.clear();
      return fakeServer;
    },
  } as unknown as Server & {
    emit: (event: string, ...args: unknown[]) => boolean;
    removeAllListeners: () => unknown;
  };

  const listenSpy = vi.fn((_port: number, cb: () => void) => {
    queueMicrotask(() => cb());
    return fakeServer;
  });

  const createAppMock = vi.fn(() => ({
    listen: listenSpy,
  }));

  const createShutdownHandlerMock = vi.fn(() =>
    Object.assign(shutdownFn, {
      shutdown: shutdownFn,
      isShuttingDown: () => false,
      registerSignals,
    }),
  );

  return {
    callOrder,
    dotenvConfig,
    dbConnect,
    dbDisconnect,
    dbGetHealth,
    redisConnectAll,
    redisDisconnectAll,
    redisSecurityHealth,
    redisQueueHealth,
    queuesCloseAll,
    createQueueRegistryMock,
    registerSignals,
    shutdownFn,
    fakeServer,
    listenSpy,
    createAppMock,
    createShutdownHandlerMock,
  };
});

vi.mock('dotenv', () => ({
  default: { config: mocks.dotenvConfig },
}));

vi.mock('../src/database/mongoose.js', () => ({
  createDatabaseManager: vi.fn(() => ({
    connect: mocks.dbConnect,
    disconnect: mocks.dbDisconnect,
    getHealth: mocks.dbGetHealth,
    getConnection: () => null,
    getConnectOptions: () => ({}),
  })),
}));

vi.mock('../src/redis/index.js', () => ({
  createRedisManager: vi.fn(() => ({
    queueClient: {
      role: 'queue',
      client: {},
      options: {},
      connect: vi.fn(async () => {}),
      disconnect: vi.fn(async () => {}),
      getHealth: mocks.redisQueueHealth,
    },
    securityClient: {
      role: 'security',
      client: {},
      options: {},
      connect: vi.fn(async () => {}),
      disconnect: vi.fn(async () => {}),
      getHealth: mocks.redisSecurityHealth,
    },
    connectAll: mocks.redisConnectAll,
    disconnectAll: mocks.redisDisconnectAll,
    getHealth: vi.fn(async () => ({
      security: await mocks.redisSecurityHealth(),
      queue: await mocks.redisQueueHealth(),
    })),
  })),
}));

vi.mock('../src/queues/index.js', () => ({
  createQueueRegistry: mocks.createQueueRegistryMock,
}));

vi.mock('../src/app.js', () => ({
  createApp: mocks.createAppMock,
}));

vi.mock('../src/utils/shutdown.js', () => ({
  createShutdownHandler: mocks.createShutdownHandlerMock,
}));

import { startServer } from '../src/server.js';

describe('startServer — mocked startup & failure resilience', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.callOrder.length = 0;
    mocks.fakeServer.removeAllListeners();
    mocks.listenSpy.mockImplementation((_port: number, cb: () => void) => {
      queueMicrotask(() => cb());
      return mocks.fakeServer;
    });
    process.env = {
      ...originalEnv,
      NODE_ENV: 'test',
      PORT: '4050',
      MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_test',
      REDIS_QUEUE_URL: 'redis://localhost:6379/0',
      REDIS_SECURITY_URL: 'redis://localhost:6379/1',
      LOG_LEVEL: 'silent',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('fails fast on invalid environment without connecting dependencies or binding HTTP server', async () => {
    delete process.env['MONGODB_URI'];
    process.env['TRUST_PROXY'] = 'true';

    await expect(startServer()).rejects.toThrow(/Invalid environment configuration/);
    expect(mocks.dbConnect).not.toHaveBeenCalled();
    expect(mocks.redisConnectAll).not.toHaveBeenCalled();
    expect(mocks.listenSpy).not.toHaveBeenCalled();
  });

  it('starts HTTP server and registers shutdown signals even when MongoDB and Redis fail at startup', async () => {
    mocks.dbConnect.mockRejectedValueOnce(new Error('mongodb://user:pass@mongo/db unreachable'));
    mocks.redisConnectAll.mockRejectedValueOnce(new Error('redis://user:pass@redis/0 unreachable'));

    const ctx = await startServer();

    expect(mocks.dotenvConfig).toHaveBeenCalledTimes(1);
    expect(mocks.dbConnect).toHaveBeenCalledTimes(1);
    expect(mocks.redisConnectAll).toHaveBeenCalledTimes(1);
    expect(mocks.listenSpy).toHaveBeenCalledWith(4050, expect.any(Function));
    expect(mocks.createShutdownHandlerMock).toHaveBeenCalledTimes(1);
    expect(mocks.registerSignals).toHaveBeenCalledTimes(1);
    expect(ctx.server).toBe(mocks.fakeServer);

    await ctx.shutdownHandler('SIGTERM');
    expect(mocks.shutdownFn).toHaveBeenCalledWith('SIGTERM');
  });

  it('cleans up queues, redis, and database when HTTP server listen emits an error', async () => {
    const listenErr = new Error('EADDRINUSE');
    mocks.listenSpy.mockImplementationOnce(() => {
      queueMicrotask(() => {
        mocks.fakeServer.emit('error', listenErr);
      });
      return mocks.fakeServer;
    });

    await expect(startServer()).rejects.toThrow('EADDRINUSE');
    expect(mocks.queuesCloseAll).toHaveBeenCalledTimes(1);
    expect(mocks.redisDisconnectAll).toHaveBeenCalledTimes(1);
    expect(mocks.dbDisconnect).toHaveBeenCalledTimes(1);
    expect(mocks.registerSignals).not.toHaveBeenCalled();
  });

  it('calls database.connect() and redis.connectAll() strictly before createQueueRegistry and cleans up if createQueueRegistry throws', async () => {
    const ctx = await startServer();
    expect(mocks.callOrder).toEqual([
      'database.connect',
      'redis.connectAll',
      'createQueueRegistry',
    ]);
    await ctx.shutdownHandler('SIGTERM');

    vi.clearAllMocks();
    mocks.callOrder.length = 0;
    mocks.createQueueRegistryMock.mockImplementationOnce(() => {
      throw new Error('Queue registry initialization failed');
    });

    await expect(startServer()).rejects.toThrow('Queue registry initialization failed');
    expect(mocks.dbConnect).toHaveBeenCalledTimes(1);
    expect(mocks.redisConnectAll).toHaveBeenCalledTimes(1);
    expect(mocks.redisDisconnectAll).toHaveBeenCalledTimes(1);
    expect(mocks.dbDisconnect).toHaveBeenCalledTimes(1);
    expect(mocks.queuesCloseAll).not.toHaveBeenCalled();
    expect(mocks.listenSpy).not.toHaveBeenCalled();
  });
});

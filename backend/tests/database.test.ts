/**
 * Mocked unit tests for the Mongoose database connection manager (`src/database/mongoose.ts`).
 *
 * NOTE: These are mocked unit tests using an injected fake DatabaseConnectionLike factory.
 * They do NOT connect to any live MongoDB or MongoDB Atlas infrastructure.
 */

import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/config/logger.js';
import {
  buildMongooseConnectOptions,
  createDatabaseManager,
  type DatabaseConnectionLike,
  type DatabaseHandleLike,
} from '../src/database/mongoose.js';

interface FakeConnectionState {
  connection: DatabaseConnectionLike & EventEmitter;
  openUriSpy: ReturnType<typeof vi.fn>;
  closeSpy: ReturnType<typeof vi.fn>;
  pingSpy: ReturnType<typeof vi.fn>;
  setReadyState: (state: number) => void;
  setDb: (db: DatabaseHandleLike | undefined) => void;
}

function createFakeConnection(initialReadyState = 0): FakeConnectionState {
  const emitter = new EventEmitter();
  let readyState = initialReadyState;

  const pingSpy = vi.fn(async () => ({ ok: 1 }));
  let dbHandle: DatabaseHandleLike | undefined = {
    admin: () => ({ ping: pingSpy }),
  };

  const openUriSpy = vi.fn(async () => {
    readyState = 1;
    emitter.emit('connected');
  });

  const closeSpy = vi.fn(async () => {
    readyState = 0;
    emitter.emit('disconnected');
  });

  const connection = Object.assign(emitter, {
    openUri: openUriSpy,
    close: closeSpy,
  }) as unknown as DatabaseConnectionLike & EventEmitter;

  Object.defineProperties(connection, {
    readyState: {
      get: () => readyState,
      enumerable: true,
    },
    db: {
      get: () => dbHandle,
      enumerable: true,
    },
  });

  return {
    connection,
    openUriSpy,
    closeSpy,
    pingSpy,
    setReadyState: (state: number) => {
      readyState = state;
    },
    setDb: (db: DatabaseHandleLike | undefined) => {
      dbHandle = db;
    },
  };
}

function createSpyLogger() {
  const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
  const infoSpy = vi.spyOn(logger, 'info');
  const warnSpy = vi.spyOn(logger, 'warn');
  const errorSpy = vi.spyOn(logger, 'error');
  return { logger, infoSpy, warnSpy, errorSpy };
}

describe('buildMongooseConnectOptions', () => {
  it('enables autoIndex in development/test and disables it in production with bounded timeouts', () => {
    expect(buildMongooseConnectOptions({ NODE_ENV: 'development' })).toEqual({
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 0,
      autoIndex: true,
    });

    expect(buildMongooseConnectOptions({ NODE_ENV: 'test' }).autoIndex).toBe(true);
    expect(buildMongooseConnectOptions({ NODE_ENV: 'production' }).autoIndex).toBe(false);
  });
});

describe('createDatabaseManager — mocked lifecycle and health', () => {
  const secretUri = 'mongodb://dbuser:SuperSecretDbPass99@cluster.internal:27017/bfms_pacs';

  it('connects cleanly, avoids duplicate connects when ready, and reports up on healthy ping', async () => {
    const fake = createFakeConnection(0);
    const { logger, infoSpy } = createSpyLogger();

    const manager = createDatabaseManager({
      env: { MONGODB_URI: secretUri, NODE_ENV: 'production' },
      logger,
      createConnection: () => fake.connection,
    });

    await manager.connect();
    expect(fake.openUriSpy).toHaveBeenCalledTimes(1);
    expect(fake.openUriSpy).toHaveBeenCalledWith(secretUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 0,
      autoIndex: false,
    });
    expect(manager.getConnection()).toBe(fake.connection);

    // Second connect while readyState === 1 should be a no-op
    await manager.connect();
    expect(fake.openUriSpy).toHaveBeenCalledTimes(1);

    const health = await manager.getHealth();
    expect(health.status).toBe('up');
    expect(typeof health.latencyMs).toBe('number');
    expect(fake.pingSpy).toHaveBeenCalledTimes(1);

    // Verify logged target redacts credentials
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain('SuperSecretDbPass99');
  });

  it('rejects cleanly on connection failure, forces close, and redacts MONGODB_URI credentials', async () => {
    const fake = createFakeConnection(0);
    fake.openUriSpy.mockRejectedValueOnce(new Error(`Authentication failed for ${secretUri}`));
    const { logger, errorSpy } = createSpyLogger();

    const manager = createDatabaseManager({
      env: { MONGODB_URI: secretUri, NODE_ENV: 'development' },
      logger,
      createConnection: () => fake.connection,
    });

    let caught: Error | undefined;
    try {
      await manager.connect();
    } catch (err) {
      caught = err as Error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught?.message).not.toContain('SuperSecretDbPass99');
    expect(fake.closeSpy).toHaveBeenCalledWith(true);
    expect(manager.getConnection()).toBeNull();
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('SuperSecretDbPass99');

    const health = await manager.getHealth();
    expect(health.status).toBe('down');
    expect(health.message).toBe('Unavailable');
  });

  it('reports down without exposing raw driver error or URI when readyState !== 1 or ping fails/times out', async () => {
    const fake = createFakeConnection(0);
    const { logger, warnSpy } = createSpyLogger();

    const manager = createDatabaseManager({
      env: { MONGODB_URI: secretUri, NODE_ENV: 'test' },
      logger,
      createConnection: () => fake.connection,
      healthPingTimeoutMs: 25,
    });

    // Before connect
    expect(await manager.getHealth()).toMatchObject({ status: 'down', message: 'Unavailable' });

    await manager.connect();

    // Case 1: readyState drops from 1 to 2 (connecting/stale)
    fake.setReadyState(2);
    expect(await manager.getHealth()).toMatchObject({ status: 'down', message: 'Unavailable' });

    // Case 2: readyState === 1 but db handle missing
    fake.setReadyState(1);
    fake.setDb(undefined);
    expect(await manager.getHealth()).toMatchObject({ status: 'down', message: 'Unavailable' });

    // Case 3: ping throws error containing sensitive URI/password
    fake.setDb({ admin: () => ({ ping: fake.pingSpy }) });
    fake.pingSpy.mockRejectedValueOnce(new Error(`Topology closed for ${secretUri}`));
    const failedHealth = await manager.getHealth();
    expect(failedHealth).toMatchObject({ status: 'down', message: 'Unavailable' });
    expect(JSON.stringify(failedHealth)).not.toContain('Topology closed');
    expect(JSON.stringify(failedHealth)).not.toContain('SuperSecretDbPass99');

    // Case 4: ping hangs past healthPingTimeoutMs
    fake.pingSpy.mockImplementationOnce(() => new Promise(() => {}));
    const timedOutHealth = await manager.getHealth();
    expect(timedOutHealth).toMatchObject({ status: 'down', message: 'Unavailable' });
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('SuperSecretDbPass99');
  });

  it('handles connection events safely without crashing or leaking credentials', async () => {
    const fake = createFakeConnection(0);
    const { logger, infoSpy, warnSpy, errorSpy } = createSpyLogger();

    const manager = createDatabaseManager({
      env: { MONGODB_URI: secretUri, NODE_ENV: 'development' },
      logger,
      createConnection: () => fake.connection,
    });

    await manager.connect();

    fake.connection.emit('disconnected');
    fake.connection.emit('reconnected');
    fake.connection.emit('error', new Error(`Socket error on ${secretUri}`));

    expect(warnSpy).toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    const allLogs = JSON.stringify([infoSpy.mock.calls, warnSpy.mock.calls, errorSpy.mock.calls]);
    expect(allLogs).not.toContain('SuperSecretDbPass99');
  });

  it('disconnects cleanly and treats disconnect when already closed as a no-op', async () => {
    const fake = createFakeConnection(0);
    const { logger } = createSpyLogger();

    const manager = createDatabaseManager({
      env: { MONGODB_URI: secretUri, NODE_ENV: 'development' },
      logger,
      createConnection: () => fake.connection,
    });

    // No-op before connect
    await manager.disconnect();
    expect(fake.closeSpy).not.toHaveBeenCalled();

    await manager.connect();
    await manager.disconnect();
    expect(fake.closeSpy).toHaveBeenCalledTimes(1);
    expect(manager.getConnection()).toBeNull();
  });
});

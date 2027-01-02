/**
 * Mocked unit tests for the Mongoose database connection manager (`src/database/mongoose.ts`).
 *
 * NOTE: These are mocked unit tests using an injected fake DatabaseConnectionLike factory.
 * They do NOT connect to any live MongoDB or MongoDB Atlas infrastructure.
 */

import { EventEmitter } from 'node:events';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { createLogger } from '../src/config/logger.js';
import {
  buildMongooseConnectOptions,
  createDatabaseManager,
  type DatabaseConnectionLike,
  type DatabaseHandleLike,
} from '../src/database/mongoose.js';
import { assertSafeIntegrationMongoTarget, isTcpReachable } from './integration/helpers.js';

interface FakeConnectionState {
  connection: DatabaseConnectionLike & EventEmitter;
  openUriSpy: Mock;
  closeSpy: Mock;
  pingSpy: Mock<() => Promise<unknown>>;
  setReadyState: (state: number) => void;
  setDb: (db: DatabaseHandleLike | undefined) => void;
}

function createFakeConnection(
  initialReadyState = 0,
  initialDatabaseName?: string,
): FakeConnectionState {
  const emitter = new EventEmitter();
  let readyState = initialReadyState;

  const pingSpy = vi.fn(async () => ({ ok: 1 }));
  let dbHandle: DatabaseHandleLike | undefined = {
    databaseName: initialDatabaseName,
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

  it('includes dbName when MONGODB_DATABASE_NAME is configured and omits it when undefined', () => {
    const withoutDbName = buildMongooseConnectOptions({
      NODE_ENV: 'development',
      MONGODB_DATABASE_NAME: undefined,
    });
    expect('dbName' in withoutDbName).toBe(false);

    const withDbName = buildMongooseConnectOptions({
      NODE_ENV: 'production',
      MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
    });
    expect(withDbName).toEqual({
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 0,
      autoIndex: false,
      dbName: 'bfms_pacs_dev',
    });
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

describe('createDatabaseManager — R4 canonical host & database enforcement', () => {
  const secretPass = 'AtlasRuntimeSecret987!';

  it.each([
    [
      'host mismatch against MONGODB_EXPECTED_HOST',
      {
        MONGODB_URI: `mongodb+srv://user:${secretPass}@wrong.uuq1zx3.mongodb.net/bfms_pacs_dev`,
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /does not match MONGODB_EXPECTED_HOST/,
    ],
    [
      'local host when MONGODB_EXPECTED_HOST is set',
      {
        MONGODB_URI: `mongodb://user:${secretPass}@127.0.0.1:27018/bfms_pacs_dev`,
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /must not target local or loopback hosts/,
    ],
    [
      'missing MONGODB_DATABASE_NAME when URI path is empty',
      {
        MONGODB_URI: `mongodb+srv://user:${secretPass}@cluster0.uuq1zx3.mongodb.net/`,
        MONGODB_DATABASE_NAME: undefined,
        MONGODB_EXPECTED_HOST: undefined,
      },
      /MONGODB_DATABASE_NAME must be configured/,
    ],
    [
      'missing MONGODB_DATABASE_NAME when MONGODB_EXPECTED_HOST is set',
      {
        MONGODB_URI: `mongodb+srv://user:${secretPass}@cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev`,
        MONGODB_DATABASE_NAME: undefined,
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /MONGODB_DATABASE_NAME is required/,
    ],
    [
      'URI path database mismatch with MONGODB_DATABASE_NAME',
      {
        MONGODB_URI: `mongodb+srv://user:${secretPass}@cluster0.uuq1zx3.mongodb.net/pacs`,
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /must match MONGODB_URI database/,
    ],
  ])(
    'rejects pre-connect (%s) without calling conn.openUri or leaking credentials',
    async (_label, mongoEnv, pattern) => {
      const fake = createFakeConnection(0, 'bfms_pacs_dev');
      const createConnectionSpy = vi.fn(() => fake.connection);
      const { logger, errorSpy } = createSpyLogger();

      const manager = createDatabaseManager({
        env: {
          NODE_ENV: 'development',
          ...mongoEnv,
        },
        logger,
        createConnection: createConnectionSpy,
      });

      let caught: Error | undefined;
      try {
        await manager.connect();
      } catch (err) {
        caught = err as Error;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).toMatch(pattern);
      expect(caught?.message).not.toContain(secretPass);
      expect(createConnectionSpy).not.toHaveBeenCalled();
      expect(fake.openUriSpy).not.toHaveBeenCalled();
      expect(manager.getConnection()).toBeNull();
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(secretPass);
    },
  );

  it('connects cleanly when host and post-connect conn.db.databaseName match MONGODB_DATABASE_NAME', async () => {
    const fake = createFakeConnection(0, 'bfms_pacs_dev');
    const { logger } = createSpyLogger();
    const uri = `mongodb+srv://runtime:${secretPass}@Cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev?retryWrites=true`;

    const manager = createDatabaseManager({
      env: {
        NODE_ENV: 'production',
        MONGODB_URI: uri,
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      logger,
      createConnection: () => fake.connection,
    });

    await manager.connect();
    expect(fake.openUriSpy).toHaveBeenCalledWith(uri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 0,
      autoIndex: false,
      dbName: 'bfms_pacs_dev',
    });
    expect(manager.getConnection()).toBe(fake.connection);
    expect((await manager.getHealth()).status).toBe('up');
  });

  it.each([
    ['undefined conn.db', undefined, /unexpected database "unknown" instead of "bfms_pacs_dev"/],
    [
      'undefined conn.db.databaseName',
      { databaseName: undefined, admin: () => ({ ping: async () => ({ ok: 1 }) }) },
      /unexpected database "unknown" instead of "bfms_pacs_dev"/,
    ],
    [
      'mismatched conn.db.databaseName ("pacs")',
      { databaseName: 'pacs', admin: () => ({ ping: async () => ({ ok: 1 }) }) },
      /unexpected database "pacs" instead of "bfms_pacs_dev"/,
    ],
  ])(
    'fails closed post-connect when %s, closes connection, and clears handle',
    async (_label, dbHandle, pattern) => {
      const fake = createFakeConnection(0, 'bfms_pacs_dev');
      fake.setDb(dbHandle);
      const { logger, errorSpy } = createSpyLogger();

      const manager = createDatabaseManager({
        env: {
          NODE_ENV: 'development',
          MONGODB_URI: `mongodb+srv://runtime:${secretPass}@cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev`,
          MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
          MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
        },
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
      expect(caught?.message).toMatch(pattern);
      expect(caught?.message).not.toContain(secretPass);
      expect(fake.openUriSpy).toHaveBeenCalledTimes(1);
      expect(fake.closeSpy).toHaveBeenCalledWith(true);
      expect(manager.getConnection()).toBeNull();
      expect((await manager.getHealth()).status).toBe('down');
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(secretPass);
    },
  );
});

describe('integration harness safety helpers', () => {
  it('assertSafeIntegrationMongoTarget fails closed for bfms_pacs_dev without leaking credentials', () => {
    const secretPass = 'IntegrationGuardSecret99!';

    let pathErr: Error | undefined;
    try {
      assertSafeIntegrationMongoTarget(
        `mongodb+srv://user:${secretPass}@cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev`,
      );
    } catch (err) {
      pathErr = err as Error;
    }
    expect(pathErr).toBeInstanceOf(Error);
    expect(pathErr?.message).toMatch(/bfms_pacs_dev/);
    expect(pathErr?.message).not.toContain(secretPass);

    expect(() =>
      assertSafeIntegrationMongoTarget(
        `mongodb+srv://user:${secretPass}@cluster0.uuq1zx3.mongodb.net/bfms_pacs_integration`,
        'bfms_pacs_dev',
      ),
    ).toThrow(/bfms_pacs_dev/);

    expect(() =>
      assertSafeIntegrationMongoTarget(
        `mongodb+srv://user:${secretPass}@cluster0.uuq1zx3.mongodb.net/bfms_pacs_integration`,
        'bfms_pacs_integration',
      ),
    ).not.toThrow();

    // Malformed/unparseable URIs hitting the catch fallback must still block bfms_pacs_dev
    for (const malformedUri of [
      `mongodb://user:${secretPass}@bad host:27017/bfms_pacs_dev/?replicaSet=rs0`,
      `mongodb://user:${secretPass}@bad host:27017/bfms_pacs_dev/#frag`,
      `mongodb://user:${secretPass}@bad host:27017/bfms_pacs_dev/`,
      `mongodb://user:${secretPass}@bad host:27017/bfms_pacs_dev`,
    ]) {
      let malformedErr: Error | undefined;
      try {
        assertSafeIntegrationMongoTarget(malformedUri);
      } catch (err) {
        malformedErr = err as Error;
      }
      expect(malformedErr, `Expected ${malformedUri} to be rejected`).toBeInstanceOf(Error);
      expect(malformedErr?.message).toMatch(/bfms_pacs_dev/);
      expect(malformedErr?.message).not.toContain(secretPass);
    }
  });

  it('isTcpReachable tests multi-host mongodb:// seedlists with per-host ports', async () => {
    const checkTcp = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const reachable = await isTcpReachable(
      'mongodb://user:pass@shard-a.internal:27017,shard-b.internal:27018/bfms_pacs_integration?replicaSet=rs0',
      400,
      { checkTcp },
    );

    expect(reachable).toBe(true);
    expect(checkTcp).toHaveBeenNthCalledWith(1, 'shard-a.internal', 27017, 400);
    expect(checkTcp).toHaveBeenNthCalledWith(2, 'shard-b.internal', 27018, 400);
  });

  it('isTcpReachable resolves _mongodb._tcp SRV records with transient retry and tests resolved targets', async () => {
    const resolveSrv = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('querySrv ENOTFOUND'), { code: 'ENOTFOUND' }))
      .mockResolvedValueOnce([
        { name: 'shard-01.uuq1zx3.mongodb.net', port: 27017, priority: 10, weight: 0 },
        { name: 'shard-00.uuq1zx3.mongodb.net', port: 27017, priority: 0, weight: 0 },
      ]);

    const checkTcp = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const reachable = await isTcpReachable(
      'mongodb+srv://user:pass@cluster0.uuq1zx3.mongodb.net/bfms_pacs_integration',
      500,
      { resolveSrv, checkTcp, maxSrvAttempts: 3, retryDelayMs: 0 },
    );

    expect(reachable).toBe(true);
    expect(resolveSrv).toHaveBeenCalledTimes(2);
    expect(resolveSrv).toHaveBeenCalledWith('_mongodb._tcp.cluster0.uuq1zx3.mongodb.net');
    expect(checkTcp).toHaveBeenNthCalledWith(1, 'shard-00.uuq1zx3.mongodb.net', 27017, 500);
    expect(checkTcp).toHaveBeenNthCalledWith(2, 'shard-01.uuq1zx3.mongodb.net', 27017, 500);
  });

  it('isTcpReachable returns false cleanly when SRV resolution or TCP connectivity fails', async () => {
    const failingResolveSrv = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('querySrv EAI_AGAIN'), { code: 'EAI_AGAIN' }));
    const checkTcp = vi.fn().mockResolvedValue(false);

    expect(
      await isTcpReachable(
        'mongodb+srv://user:pass@cluster0.uuq1zx3.mongodb.net/bfms_pacs_integration',
        500,
        { resolveSrv: failingResolveSrv, checkTcp, maxSrvAttempts: 2, retryDelayMs: 0 },
      ),
    ).toBe(false);
    expect(failingResolveSrv).toHaveBeenCalledTimes(2);
    expect(checkTcp).not.toHaveBeenCalled();

    const emptyResolveSrv = vi.fn().mockResolvedValue([]);
    expect(
      await isTcpReachable(
        'mongodb+srv://user:pass@cluster0.uuq1zx3.mongodb.net/bfms_pacs_integration',
        500,
        { resolveSrv: emptyResolveSrv, checkTcp, maxSrvAttempts: 2, retryDelayMs: 0 },
      ),
    ).toBe(false);

    expect(await isTcpReachable('redis://127.0.0.1:6380', 250, { checkTcp })).toBe(false);
    expect(checkTcp).toHaveBeenCalledWith('127.0.0.1', 6380, 250);
  });
});

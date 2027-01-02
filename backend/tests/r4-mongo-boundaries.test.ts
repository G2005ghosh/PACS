/**
 * Gate 2 empirical boundary & regression tests for R4 canonical MongoDB configuration
 * and destructive integration test target guards.
 *
 * Pure in-memory unit tests — no live MongoDB/Redis connections.
 */

import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { assertCanonicalMongoConfig, parseEnv, parseMongoTarget } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDatabaseManager, type DatabaseConnectionLike } from '../src/database/mongoose.js';
import { assertSafeIntegrationMongoTarget } from './integration/helpers.js';

function makeValidAtlasDevEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb+srv://user:SecretPass123@cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
    MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
    MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
    REDIS_QUEUE_URL: 'redis://localhost:6379',
    REDIS_SECURITY_URL: 'redis://localhost:6380',
    ...overrides,
  };
}

describe('R4 canonical MongoDB boundary probes & regressions', () => {
  it('accepts mixed-case MONGODB_EXPECTED_HOST, trailing slash, and query params on mongodb+srv URI', () => {
    const parsed = parseEnv(
      makeValidAtlasDevEnv({
        MONGODB_URI:
          'mongodb+srv://user:SecretPass123@Cluster0.UUQ1ZX3.MongoDB.Net/bfms_pacs_dev/?retryWrites=true&w=majority',
        MONGODB_EXPECTED_HOST: '  CLUSTER0.UUQ1ZX3.MONGODB.NET  ',
      }),
    );
    expect(parsed.MONGODB_DATABASE_NAME).toBe('bfms_pacs_dev');

    expect(
      assertCanonicalMongoConfig({
        MONGODB_URI:
          'mongodb+srv://user:SecretPass123@Cluster0.uuq1zx3.mongodb.net/?retryWrites=true',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'CLUSTER0.UUQ1ZX3.MONGODB.NET',
      }),
    ).toEqual({
      protocol: 'mongodb+srv:',
      hosts: ['cluster0.uuq1zx3.mongodb.net'],
      databaseName: 'bfms_pacs_dev',
      expectedHost: 'cluster0.uuq1zx3.mongodb.net',
    });
  });

  it('rejects local/loopback fallback attempts including trailing dot and 127.x variants without leaking secrets', () => {
    for (const uri of [
      'mongodb://user:SecretPass123@localhost.:27017/bfms_pacs_dev',
      'mongodb://user:SecretPass123@127.0.0.1:27018/bfms_pacs_dev?replicaSet=rs0',
      'mongodb://user:SecretPass123@127.0.0.2:27017/bfms_pacs_dev',
      'mongodb://user:SecretPass123@[::1]:27017/bfms_pacs_dev',
    ]) {
      let caught: Error | undefined;
      try {
        parseEnv(makeValidAtlasDevEnv({ MONGODB_URI: uri }));
      } catch (err) {
        caught = err as Error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).toMatch(/local or loopback/);
      expect(caught?.message).not.toContain('SecretPass123');
    }
  });

  it('parses standard multi-host MongoDB replica set seedlist URIs with per-host ports', () => {
    const seedlistUri =
      'mongodb://user:SecretPass123@ac-g2z18kl-shard-00-00.uuq1zx3.mongodb.net:27017,ac-g2z18kl-shard-00-01.uuq1zx3.mongodb.net:27017/bfms_pacs_dev?ssl=true&replicaSet=atlas-1knsl9-shard-0';

    expect(parseMongoTarget(seedlistUri)).toEqual({
      protocol: 'mongodb:',
      hosts: [
        'ac-g2z18kl-shard-00-00.uuq1zx3.mongodb.net',
        'ac-g2z18kl-shard-00-01.uuq1zx3.mongodb.net',
      ],
      databaseName: 'bfms_pacs_dev',
    });

    const parsed = parseEnv(
      makeValidAtlasDevEnv({
        MONGODB_URI: seedlistUri,
        MONGODB_EXPECTED_HOST: undefined,
      }),
    );
    expect(parsed.MONGODB_DATABASE_NAME).toBe('bfms_pacs_dev');
  });

  it('assertSafeIntegrationMongoTarget blocks bfms_pacs_dev even on multi-host URIs with per-host ports and trailing slashes', () => {
    const secretPass = 'MultiHostGuardSecret99!';
    const dangerousTargets = [
      `mongodb://user:${secretPass}@host1:27017,host2:27017/bfms_pacs_dev/?replicaSet=rs0`,
      `mongodb://user:${secretPass}@host1:27017,host2:27017/BFMS_PACS_DEV/?replicaSet=rs0`,
      `mongodb://user:${secretPass}@host1:27017,host2:27017/bfms_pacs_dev/`,
    ];

    for (const uri of dangerousTargets) {
      let caught: Error | undefined;
      try {
        assertSafeIntegrationMongoTarget(uri);
      } catch (err) {
        caught = err as Error;
      }
      expect(caught, `Expected ${uri} to be rejected`).toBeInstanceOf(Error);
      expect(caught?.message).toMatch(/bfms_pacs_dev/);
      expect(caught?.message).not.toContain(secretPass);
    }
  });

  it('createDatabaseManager rejects post-connect DB mismatch, forces close, and clears connection handle', async () => {
    const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
    const closeSpy = vi.fn(async () => {});
    const fakeConn = Object.assign(new EventEmitter(), {
      readyState: 1,
      db: { databaseName: 'pacs', admin: () => ({ ping: async () => ({ ok: 1 }) }) },
      openUri: async () => {},
      close: closeSpy,
    }) as unknown as DatabaseConnectionLike;

    const manager = createDatabaseManager({
      env: {
        NODE_ENV: 'development',
        MONGODB_URI: 'mongodb+srv://user:SecretPass123@cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      logger,
      createConnection: () => fakeConn,
    });

    await expect(manager.connect()).rejects.toThrow(/unexpected database "pacs"/);
    expect(closeSpy).toHaveBeenCalledWith(true);
    expect(manager.getConnection()).toBeNull();
  });
});

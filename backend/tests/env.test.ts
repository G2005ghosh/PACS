/**
 * Unit tests for environment parsing, security configuration, redaction, and `.env.example`.
 *
 * NOTE: These are pure in-memory unit tests using synthetic test fixtures only.
 * They do NOT connect to any live MongoDB, Redis, or external infrastructure.
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertCanonicalMongoConfig,
  loadEnv,
  parseEnv,
  parseMongoTarget,
} from '../src/config/env.js';
import {
  buildCorsOptions,
  buildHelmetOptions,
  getSecurityConfigSummary,
  parseTrustProxy,
} from '../src/config/security.js';
import { AppError, ErrorCode } from '../src/shared/errors.js';
import {
  redactSecret,
  redactSecretsInText,
  redactUri,
  sanitizeErrorForLog,
} from '../src/utils/redact.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const BACKEND_ROOT = resolve(__dirname, '..');

function makeValidDevEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'development',
    MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_dev',
    REDIS_QUEUE_URL: 'redis://localhost:6379',
    REDIS_SECURITY_URL: 'redis://localhost:6380',
    ...overrides,
  };
}

function makeValidProdEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    PORT: '4000',
    MONGODB_URI: 'mongodb+srv://cluster.example.internal/bfms_pacs_prod',
    REDIS_QUEUE_URL: 'rediss://queue-redis.internal:6379',
    REDIS_SECURITY_URL: 'rediss://security-redis.internal:6380',
    REDIS_TLS_ENABLED: 'true',
    REDIS_KEY_PREFIX: 'bfms:prod',
    CORS_ALLOWED_ORIGINS: 'https://pacs.example.org,https://admin.example.org',
    LOG_LEVEL: 'info',
    LOG_PRETTY: 'false',
    TRUST_PROXY: '1',
    REQUEST_BODY_LIMIT: '1mb',
    SHUTDOWN_TIMEOUT_MS: '30000',
    AUTH_PEPPER_CURRENT_VERSION: '1',
    AUTH_PEPPER_V1: 'a'.repeat(32),
    AUTH_ARGON2_SALT_LENGTH: '16',
    JWT_ACTIVE_KID: 'prod-key-1',
    JWT_PRIVATE_KEY_CURRENT: 'kms://projects/bfms/locations/asia-south1/keyRings/jwt/keys/1',
    JWT_PUBLIC_KEYS_JSON: JSON.stringify({ 'prod-key-1': 'PUBLIC-KEY-PLACEHOLDER' }),
    JWT_ISSUER: 'bfms-pacs-api',
    JWT_AUDIENCE: 'bfms-pacs-web',
    JWT_ACCESS_TTL: '15m',
    COOKIE_SIGNING_SECRET: 'b'.repeat(32),
    BANK_DEK_KEY_V1: 'c'.repeat(32),
    BANK_HMAC_PEPPER_V1: 'd'.repeat(32),
    ...overrides,
  };
}

describe('parseEnv — development & test defaults and coercion', () => {
  it('applies safe development defaults and coerces numeric/boolean values', () => {
    const parsed = parseEnv(
      makeValidDevEnv({
        PORT: undefined,
        SHUTDOWN_TIMEOUT_MS: undefined,
        AUTH_ARGON2_SALT_LENGTH: undefined,
        LOG_PRETTY: undefined,
        REDIS_TLS_ENABLED: undefined,
      }),
    );

    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.PORT).toBe(4000);
    expect(parsed.SHUTDOWN_TIMEOUT_MS).toBe(30000);
    expect(parsed.AUTH_ARGON2_SALT_LENGTH).toBe(16);
    expect(parsed.LOG_PRETTY).toBe(false);
    expect(parsed.REDIS_TLS_ENABLED).toBe(false);
    expect(parsed.REDIS_KEY_PREFIX).toBe('bfms:dev');
    expect(parsed.CORS_ALLOWED_ORIGINS).toEqual(['http://localhost:5173']);
    expect(parsed.TRUST_PROXY).toBe('false');
    expect(parsed.REQUEST_BODY_LIMIT).toBe('1mb');
    expect(parsed.AUTH_PEPPER_CURRENT_VERSION).toBe(1);
    expect(parsed.AUTH_PEPPER_ACTIVE).toBeUndefined();
    expect(parsed.JWT_ACTIVE_KID).toBe('dev-key-1');
    expect(parsed.JWT_ISSUER).toBe('bfms-pacs-api');
    expect(parsed.JWT_AUDIENCE).toBe('bfms-pacs-web');
    expect(parsed.JWT_ACCESS_TTL).toBe('15m');
  });

  it('coerces explicit string values in test environment', () => {
    const parsed = parseEnv(
      makeValidDevEnv({
        NODE_ENV: 'test',
        PORT: '8080',
        SHUTDOWN_TIMEOUT_MS: '15000',
        AUTH_ARGON2_SALT_LENGTH: '32',
        LOG_PRETTY: 'true',
        REDIS_TLS_ENABLED: 'true',
        REDIS_QUEUE_URL: 'rediss://localhost:6379',
        REDIS_SECURITY_URL: 'rediss://localhost:6380',
      }),
    );

    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.PORT).toBe(8080);
    expect(parsed.SHUTDOWN_TIMEOUT_MS).toBe(15000);
    expect(parsed.AUTH_ARGON2_SALT_LENGTH).toBe(32);
    expect(parsed.LOG_PRETTY).toBe(true);
    expect(parsed.REDIS_TLS_ENABLED).toBe(true);
  });

  it('rejects out-of-range or non-integer coerced values', () => {
    expect(() => parseEnv(makeValidDevEnv({ PORT: '0' }))).toThrow(/PORT/);
    expect(() => parseEnv(makeValidDevEnv({ PORT: '65536' }))).toThrow(/PORT/);
    expect(() => parseEnv(makeValidDevEnv({ PORT: 'abc' }))).toThrow(/PORT/);
    expect(() => parseEnv(makeValidDevEnv({ SHUTDOWN_TIMEOUT_MS: '500' }))).toThrow(
      /SHUTDOWN_TIMEOUT_MS/,
    );
    expect(() => parseEnv(makeValidDevEnv({ AUTH_ARGON2_SALT_LENGTH: '15' }))).toThrow(
      /AUTH_ARGON2_SALT_LENGTH/,
    );
    expect(() => parseEnv(makeValidDevEnv({ LOG_PRETTY: 'yes' }))).toThrow(/LOG_PRETTY/);
    expect(() => parseEnv(makeValidDevEnv({ REDIS_TLS_ENABLED: '1' }))).toThrow(
      /REDIS_TLS_ENABLED/,
    );
  });
});

describe('parseEnv — URI & CORS validation', () => {
  it.each([
    ['missing MONGODB_URI', { MONGODB_URI: undefined }, /MONGODB_URI/],
    ['empty MONGODB_URI', { MONGODB_URI: '   ' }, /MONGODB_URI/],
    ['wrong scheme MONGODB_URI', { MONGODB_URI: 'http://localhost:27017/db' }, /MONGODB_URI/],
    ['invalid URI MONGODB_URI', { MONGODB_URI: 'not-a-uri' }, /MONGODB_URI/],
    ['missing REDIS_QUEUE_URL', { REDIS_QUEUE_URL: undefined }, /REDIS_QUEUE_URL/],
    [
      'wrong scheme REDIS_QUEUE_URL',
      { REDIS_QUEUE_URL: 'http://localhost:6379' },
      /REDIS_QUEUE_URL/,
    ],
    ['missing REDIS_SECURITY_URL', { REDIS_SECURITY_URL: undefined }, /REDIS_SECURITY_URL/],
    [
      'wrong scheme REDIS_SECURITY_URL',
      { REDIS_SECURITY_URL: 'mongodb://localhost:6380' },
      /REDIS_SECURITY_URL/,
    ],
  ])('rejects %s', (_label, overrides, pattern) => {
    expect(() => parseEnv(makeValidDevEnv(overrides))).toThrow(pattern);
  });

  it.each([
    ['wildcard "*" in dev', 'development', '*'],
    ['wildcard "*" in list in dev', 'development', 'http://localhost:5173,*'],
    ['wildcard "*" in prod', 'production', '*'],
    ['origin with path', 'development', 'http://localhost:5173/app'],
    ['origin with query', 'development', 'http://localhost:5173?foo=bar'],
    ['origin with credentials', 'development', 'http://user:pass@localhost:5173'],
    ['non-http scheme', 'development', 'ftp://localhost:5173'],
    ['empty list item', 'development', 'http://localhost:5173, '],
    ['malformed origin', 'development', 'localhost:5173'],
  ])('rejects invalid CORS_ALLOWED_ORIGINS (%s)', (_label, nodeEnv, corsValue) => {
    const raw =
      nodeEnv === 'production'
        ? makeValidProdEnv({ CORS_ALLOWED_ORIGINS: corsValue })
        : makeValidDevEnv({ CORS_ALLOWED_ORIGINS: corsValue });
    expect(() => parseEnv(raw)).toThrow(/CORS_ALLOWED_ORIGINS/);
  });

  it('deduplicates and normalizes valid CORS_ALLOWED_ORIGINS', () => {
    const parsed = parseEnv(
      makeValidDevEnv({
        CORS_ALLOWED_ORIGINS:
          'http://localhost:5173, https://app.example.org, http://localhost:5173',
      }),
    );
    expect(parsed.CORS_ALLOWED_ORIGINS).toEqual([
      'http://localhost:5173',
      'https://app.example.org',
    ]);
  });
});

describe('parseEnv — Redis queue vs security isolation & TLS', () => {
  it.each(['development', 'test', 'production'] as const)(
    'rejects identical normalized Redis targets in %s',
    (nodeEnv) => {
      const base =
        nodeEnv === 'production' ? makeValidProdEnv() : makeValidDevEnv({ NODE_ENV: nodeEnv });
      const queueUrl =
        nodeEnv === 'production' ? 'rediss://RedisHost.Internal' : 'redis://localhost:6379';
      const securityUrl =
        nodeEnv === 'production'
          ? 'rediss://redishost.internal:6379/0/'
          : 'redis://LOCALHOST:6379/0';

      expect(() =>
        parseEnv({
          ...base,
          REDIS_QUEUE_URL: queueUrl,
          REDIS_SECURITY_URL: securityUrl,
        }),
      ).toThrow(/REDIS_SECURITY_URL.*distinct isolated Redis targets/);
    },
  );

  it('rejects leading-zero Redis DB index equivalence such as /00 vs /0', () => {
    expect(() =>
      parseEnv(
        makeValidDevEnv({
          REDIS_QUEUE_URL: 'redis://localhost:6379/00',
          REDIS_SECURITY_URL: 'redis://localhost:6379/0',
        }),
      ),
    ).toThrow(/REDIS_SECURITY_URL.*distinct isolated Redis targets/);

    expect(() =>
      parseEnv(
        makeValidDevEnv({
          REDIS_QUEUE_URL: 'redis://localhost:6379/01',
          REDIS_SECURITY_URL: 'redis://localhost:6379/1',
        }),
      ),
    ).toThrow(/REDIS_SECURITY_URL.*distinct isolated Redis targets/);
  });

  it.each(['development', 'test'] as const)(
    'permits distinct DB indexes (/0 vs /1) on the same host in %s',
    (nodeEnv) => {
      const parsed = parseEnv(
        makeValidDevEnv({
          NODE_ENV: nodeEnv,
          REDIS_QUEUE_URL: 'redis://localhost:6379/0',
          REDIS_SECURITY_URL: 'redis://localhost:6379/1',
        }),
      );
      expect(parsed.REDIS_QUEUE_URL).toBe('redis://localhost:6379/0');
      expect(parsed.REDIS_SECURITY_URL).toBe('redis://localhost:6379/1');
    },
  );

  it.each(['development', 'test', 'production'] as const)(
    'enforces rediss:// for both Redis URLs when REDIS_TLS_ENABLED=true in %s',
    (nodeEnv) => {
      const base =
        nodeEnv === 'production' ? makeValidProdEnv() : makeValidDevEnv({ NODE_ENV: nodeEnv });

      expect(() =>
        parseEnv({
          ...base,
          REDIS_TLS_ENABLED: 'true',
          REDIS_QUEUE_URL: 'redis://queue.internal:6379',
          REDIS_SECURITY_URL: 'rediss://security.internal:6380',
        }),
      ).toThrow(/REDIS_QUEUE_URL.*rediss:\/\//);

      expect(() =>
        parseEnv({
          ...base,
          REDIS_TLS_ENABLED: 'true',
          REDIS_QUEUE_URL: 'rediss://queue.internal:6379',
          REDIS_SECURITY_URL: 'redis://security.internal:6380',
        }),
      ).toThrow(/REDIS_SECURITY_URL.*rediss:\/\//);
    },
  );
});

describe('TRUST_PROXY strict validation', () => {
  it.each([
    'true',
    'TRUE',
    'True',
    'all',
    'ALL',
    '0.0.0.0/0',
    '::/0',
    'loopback, true',
    'loopback, all',
    'loopback, 0.0.0.0/0',
    'loopback, ::/0',
    'loopback, false',
    '10.0.0.0/0',
    'fc00::/0',
    '10.0.0.1/33',
    '2001:db8::1/129',
    '10.0.0.1/abc',
    'not-an-ip-or-preset',
    'loopback,',
    '',
    '   ',
  ])(
    'rejects invalid or permissive TRUST_PROXY value %j across parseTrustProxy and parseEnv',
    (value) => {
      expect(() => parseTrustProxy(value)).toThrow();
      if (value.trim().length > 0) {
        expect(() => parseEnv(makeValidDevEnv({ TRUST_PROXY: value }))).toThrow(/TRUST_PROXY/);
        expect(() => parseEnv(makeValidProdEnv({ TRUST_PROXY: value }))).toThrow(/TRUST_PROXY/);
      }
    },
  );

  it.each([
    ['false', false],
    ['FALSE', false],
    ['0', 0],
    ['1', 1],
    ['2', 2],
    ['loopback', ['loopback']],
    ['LinkLocal, UniqueLocal', ['linklocal', 'uniquelocal']],
    ['127.0.0.1', ['127.0.0.1']],
    ['10.0.0.0/8, 192.168.1.10', ['10.0.0.0/8', '192.168.1.10']],
    ['::1, 2001:db8::/32', ['::1', '2001:db8::/32']],
  ])('accepts strict TRUST_PROXY %j and returns %j', (raw, expected) => {
    expect(parseTrustProxy(raw)).toEqual(expected);
    const parsed = parseEnv(makeValidDevEnv({ TRUST_PROXY: raw }));
    expect(parsed.TRUST_PROXY).toBe(raw);
  });
});

describe('parseEnv — production fail-fast & retired secret checks', () => {
  it('accepts a complete valid production configuration', () => {
    const parsed = parseEnv(makeValidProdEnv());
    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.REDIS_TLS_ENABLED).toBe(true);
    expect(parsed.LOG_PRETTY).toBe(false);
    expect(parsed.AUTH_PEPPER_ACTIVE).toBe('a'.repeat(32));
    expect(parsed.JWT_PUBLIC_KEYS).toEqual({ 'prod-key-1': 'PUBLIC-KEY-PLACEHOLDER' });
  });

  it('dynamically validates AUTH_PEPPER_V<AUTH_PEPPER_CURRENT_VERSION> when rotated to V2', () => {
    expect(() =>
      parseEnv(
        makeValidProdEnv({
          AUTH_PEPPER_CURRENT_VERSION: '2',
          AUTH_PEPPER_V2: undefined,
        }),
      ),
    ).toThrow(/AUTH_PEPPER_V2/);

    expect(() =>
      parseEnv(
        makeValidProdEnv({
          AUTH_PEPPER_CURRENT_VERSION: '2',
          AUTH_PEPPER_V2: 'too-short',
        }),
      ),
    ).toThrow(/AUTH_PEPPER_V2/);

    const validRotated = parseEnv(
      makeValidProdEnv({
        AUTH_PEPPER_CURRENT_VERSION: '2',
        AUTH_PEPPER_V1: undefined,
        AUTH_PEPPER_V2: 'e'.repeat(32),
      }),
    );
    expect(validRotated.AUTH_PEPPER_CURRENT_VERSION).toBe(2);
    expect(validRotated.AUTH_PEPPER_ACTIVE).toBe('e'.repeat(32));
  });

  it.each([
    ['missing AUTH_PEPPER_V1', { AUTH_PEPPER_V1: undefined }, /AUTH_PEPPER_V1/],
    ['short AUTH_PEPPER_V1', { AUTH_PEPPER_V1: 'short' }, /AUTH_PEPPER_V1/],
    [
      'missing JWT_PRIVATE_KEY_CURRENT',
      { JWT_PRIVATE_KEY_CURRENT: undefined },
      /JWT_PRIVATE_KEY_CURRENT/,
    ],
    ['missing JWT_PUBLIC_KEYS_JSON', { JWT_PUBLIC_KEYS_JSON: undefined }, /JWT_PUBLIC_KEYS_JSON/],
    ['invalid JWT_PUBLIC_KEYS_JSON', { JWT_PUBLIC_KEYS_JSON: '{bad-json' }, /JWT_PUBLIC_KEYS_JSON/],
    ['empty JWT_PUBLIC_KEYS_JSON', { JWT_PUBLIC_KEYS_JSON: '{}' }, /JWT_PUBLIC_KEYS_JSON/],
    [
      'missing COOKIE_SIGNING_SECRET',
      { COOKIE_SIGNING_SECRET: undefined },
      /COOKIE_SIGNING_SECRET/,
    ],
    ['short COOKIE_SIGNING_SECRET', { COOKIE_SIGNING_SECRET: 'short' }, /COOKIE_SIGNING_SECRET/],
    ['missing BANK_DEK_KEY_V1', { BANK_DEK_KEY_V1: undefined }, /BANK_DEK_KEY_V1/],
    ['short BANK_DEK_KEY_V1', { BANK_DEK_KEY_V1: 'short' }, /BANK_DEK_KEY_V1/],
    ['missing BANK_HMAC_PEPPER_V1', { BANK_HMAC_PEPPER_V1: undefined }, /BANK_HMAC_PEPPER_V1/],
    ['short BANK_HMAC_PEPPER_V1', { BANK_HMAC_PEPPER_V1: 'short' }, /BANK_HMAC_PEPPER_V1/],
    ['LOG_PRETTY=true', { LOG_PRETTY: 'true' }, /LOG_PRETTY/],
    ['missing CORS_ALLOWED_ORIGINS', { CORS_ALLOWED_ORIGINS: undefined }, /CORS_ALLOWED_ORIGINS/],
    ['missing TRUST_PROXY', { TRUST_PROXY: undefined }, /TRUST_PROXY/],
    ['missing REDIS_KEY_PREFIX', { REDIS_KEY_PREFIX: undefined }, /REDIS_KEY_PREFIX/],
    ['missing JWT_ACTIVE_KID', { JWT_ACTIVE_KID: undefined }, /JWT_ACTIVE_KID/],
  ])('fails fast in production on %s', (_label, overrides, pattern) => {
    expect(() => parseEnv(makeValidProdEnv(overrides))).toThrow(pattern);
  });

  it.each(['development', 'test', 'production'] as const)(
    'rejects retired JWT_ACCESS_SECRET in %s',
    (nodeEnv) => {
      const base =
        nodeEnv === 'production' ? makeValidProdEnv() : makeValidDevEnv({ NODE_ENV: nodeEnv });
      expect(() =>
        parseEnv({
          ...base,
          JWT_ACCESS_SECRET: 'legacy-hs256-secret-sentinel',
        }),
      ).toThrow(/JWT_ACCESS_SECRET is retired/);
    },
  );

  it('never leaks raw secret values in validation error messages', () => {
    const sentinels = {
      pepper: 'SECRET_PEPPER_SENTINEL_123',
      cookie: 'SECRET_COOKIE_SENTINEL_456',
      dek: 'SECRET_DEK_SENTINEL_789',
      hmac: 'SECRET_HMAC_SENTINEL_012',
      legacy: 'SECRET_LEGACY_JWT_SENTINEL',
      uriPass: 'SUPER_SECRET_DB_PASS_999',
    };

    let caughtError: Error | undefined;
    try {
      parseEnv(
        makeValidProdEnv({
          MONGODB_URI: `mongodb://admin:${sentinels.uriPass}@db.internal:27017/app`,
          AUTH_PEPPER_V1: sentinels.pepper,
          COOKIE_SIGNING_SECRET: sentinels.cookie,
          BANK_DEK_KEY_V1: sentinels.dek,
          BANK_HMAC_PEPPER_V1: sentinels.hmac,
          JWT_ACCESS_SECRET: sentinels.legacy,
        }),
      );
    } catch (err) {
      caughtError = err as Error;
    }

    expect(caughtError).toBeInstanceOf(Error);
    const message = caughtError?.message ?? '';
    for (const secretValue of Object.values(sentinels)) {
      expect(message).not.toContain(secretValue);
    }
  });
});

describe('.env.example placeholder & key verification', () => {
  it('contains all expected configuration keys with placeholder values only', () => {
    const content = readFileSync(resolve(BACKEND_ROOT, '.env.example'), 'utf8');
    const lines = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));

    const envMap: Record<string, string> = {};
    for (const line of lines) {
      const eqIndex = line.indexOf('=');
      expect(eqIndex).toBeGreaterThan(0);
      const key = line.slice(0, eqIndex).trim();
      const val = line.slice(eqIndex + 1).trim();
      envMap[key] = val;
    }

    const expectedKeys = [
      'NODE_ENV',
      'PORT',
      'CORS_ALLOWED_ORIGINS',
      'TRUST_PROXY',
      'REQUEST_BODY_LIMIT',
      'SHUTDOWN_TIMEOUT_MS',
      'LOG_LEVEL',
      'LOG_PRETTY',
      'MONGODB_URI',
      'MONGODB_DATABASE_NAME',
      'MONGODB_EXPECTED_HOST',
      'REDIS_QUEUE_URL',
      'REDIS_SECURITY_URL',
      'REDIS_TLS_ENABLED',
      'REDIS_KEY_PREFIX',
      'AUTH_PEPPER_CURRENT_VERSION',
      'AUTH_PEPPER_V1',
      'AUTH_ARGON2_SALT_LENGTH',
      'JWT_ACTIVE_KID',
      'JWT_PRIVATE_KEY_CURRENT',
      'JWT_PUBLIC_KEYS_JSON',
      'JWT_ISSUER',
      'JWT_AUDIENCE',
      'JWT_ACCESS_TTL',
      'COOKIE_SIGNING_SECRET',
      'BANK_DEK_KEY_V1',
      'BANK_HMAC_PEPPER_V1',
    ];

    for (const key of expectedKeys) {
      expect(envMap[key]).toBeDefined();
    }

    // Must not define retired legacy secret
    expect(envMap['JWT_ACCESS_SECRET']).toBeUndefined();

    // Must not contain real PEM private keys or production Atlas credentials
    expect(content).not.toMatch(/BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/);
    expect(content).not.toMatch(/mongodb\+srv:\/\/[^:]+:[^@]+@/);

    // Secret placeholders must explicitly contain "replace_with_"
    expect(envMap['AUTH_PEPPER_V1']).toContain('replace_with_');
    expect(envMap['JWT_PRIVATE_KEY_CURRENT']).toContain('replace_with_');
    expect(envMap['COOKIE_SIGNING_SECRET']).toContain('replace_with_');
    expect(envMap['BANK_DEK_KEY_V1']).toContain('replace_with_');
    expect(envMap['BANK_HMAC_PEPPER_V1']).toContain('replace_with_');

    // Validated by parseEnv as a development template
    const parsed = parseEnv(envMap);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.MONGODB_DATABASE_NAME).toBe('bfms_pacs_dev');
    expect(parsed.MONGODB_EXPECTED_HOST).toBeUndefined();
  });
});

describe('R4 canonical MongoDB configuration contracts', () => {
  it('parseMongoTarget parses single-host, SRV, seedlist, and optional DB names while rejecting malformed targets', () => {
    expect(parseMongoTarget('mongodb://localhost:27017/bfms_pacs_dev')).toEqual({
      protocol: 'mongodb:',
      hosts: ['localhost'],
      databaseName: 'bfms_pacs_dev',
    });

    expect(
      parseMongoTarget('mongodb+srv://user:secret@Cluster0.UUQ1ZX3.mongodb.net/bfms_pacs_dev/'),
    ).toEqual({
      protocol: 'mongodb+srv:',
      hosts: ['cluster0.uuq1zx3.mongodb.net'],
      databaseName: 'bfms_pacs_dev',
    });

    expect(parseMongoTarget('mongodb://host1,host2:27017/?replicaSet=rs0')).toEqual({
      protocol: 'mongodb:',
      hosts: ['host1', 'host2'],
      databaseName: undefined,
    });

    expect(() => parseMongoTarget('https://cluster0.example.net/bfms_pacs_dev')).toThrow(
      /allowed scheme/,
    );
    expect(() =>
      parseMongoTarget('mongodb+srv://a.example.net,b.example.net/bfms_pacs_dev'),
    ).toThrow(/single SRV hostname/);
    expect(() => parseMongoTarget('mongodb://localhost:27017/a/b')).toThrow(
      /single database name segment/,
    );
    expect(() => parseMongoTarget('mongodb://localhost:27017/bad.db$name')).toThrow(
      /database name must match/,
    );
  });

  it.each([
    [
      'empty URI DB path when MONGODB_DATABASE_NAME is omitted',
      { MONGODB_URI: 'mongodb://localhost:27017', MONGODB_DATABASE_NAME: undefined },
      /MONGODB_DATABASE_NAME must be configured/,
    ],
    [
      'trailing-slash-only URI DB path when MONGODB_DATABASE_NAME is omitted',
      { MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/?retryWrites=true' },
      /MONGODB_DATABASE_NAME must be configured/,
    ],
    [
      'multi-segment URI path (/a/b)',
      { MONGODB_URI: 'mongodb://localhost:27017/a/b', MONGODB_DATABASE_NAME: undefined },
      /single database name segment/,
    ],
    [
      'invalid URI DB name characters',
      { MONGODB_URI: 'mongodb://localhost:27017/invalid.db', MONGODB_DATABASE_NAME: undefined },
      /database name must match/,
    ],
    [
      'invalid MONGODB_DATABASE_NAME characters',
      { MONGODB_URI: 'mongodb://localhost:27017', MONGODB_DATABASE_NAME: 'bad$db' },
      /MONGODB_DATABASE_NAME must match/,
    ],
    [
      'MONGODB_DATABASE_NAME mismatch against URI path DB',
      {
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/pacs',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
      },
      /must match MONGODB_URI database/,
    ],
  ])(
    'rejects invalid Mongo DB target (%s) in parseEnv and assertCanonicalMongoConfig',
    (_label, overrides, pattern) => {
      const raw = makeValidDevEnv(overrides);
      expect(() => parseEnv(raw)).toThrow(pattern);
      expect(() =>
        assertCanonicalMongoConfig({
          MONGODB_URI: raw['MONGODB_URI'] ?? '',
          MONGODB_DATABASE_NAME: raw['MONGODB_DATABASE_NAME'],
          MONGODB_EXPECTED_HOST: raw['MONGODB_EXPECTED_HOST'],
        }),
      ).toThrow(pattern);
    },
  );

  it('accepts matching MONGODB_DATABASE_NAME + URI path DB or MONGODB_DATABASE_NAME with empty URI path', () => {
    const matching = parseEnv(
      makeValidDevEnv({
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev?retryWrites=true',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
      }),
    );
    expect(matching.MONGODB_DATABASE_NAME).toBe('bfms_pacs_dev');

    const emptyPath = parseEnv(
      makeValidDevEnv({
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/?retryWrites=true',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
      }),
    );
    expect(emptyPath.MONGODB_DATABASE_NAME).toBe('bfms_pacs_dev');

    expect(
      assertCanonicalMongoConfig({
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
      }),
    ).toEqual({
      protocol: 'mongodb+srv:',
      hosts: ['cluster0.uuq1zx3.mongodb.net'],
      databaseName: 'bfms_pacs_dev',
      expectedHost: undefined,
    });
  });

  it.each([
    [
      'missing MONGODB_DATABASE_NAME when MONGODB_EXPECTED_HOST is set',
      {
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: undefined,
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /MONGODB_DATABASE_NAME is required/,
    ],
    [
      'mismatched URI host',
      {
        MONGODB_URI: 'mongodb+srv://other-cluster.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /does not match MONGODB_EXPECTED_HOST/,
    ],
    [
      'multi-host seedlist containing unexpected host',
      {
        MONGODB_URI: 'mongodb://cluster0.uuq1zx3.mongodb.net,rogue.example.net:27017/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /does not match MONGODB_EXPECTED_HOST/,
    ],
    [
      'localhost in MONGODB_URI when MONGODB_EXPECTED_HOST is set',
      {
        MONGODB_URI: 'mongodb://localhost:27017/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /must not target local or loopback hosts/,
    ],
    [
      '127.0.0.1 in MONGODB_URI when MONGODB_EXPECTED_HOST is set',
      {
        MONGODB_URI: 'mongodb://127.0.0.1:27018/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /must not target local or loopback hosts/,
    ],
    [
      '::1 in MONGODB_URI when MONGODB_EXPECTED_HOST is set',
      {
        MONGODB_URI: 'mongodb://[::1]:27017/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      },
      /must not target local or loopback hosts/,
    ],
    [
      'localhost in MONGODB_EXPECTED_HOST',
      {
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'localhost',
      },
      /MONGODB_EXPECTED_HOST must not be a local or loopback host/,
    ],
    [
      '127.0.0.1 in MONGODB_EXPECTED_HOST',
      {
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: '127.0.0.1',
      },
      /MONGODB_EXPECTED_HOST must not be a local or loopback host/,
    ],
    [
      '::1 in MONGODB_EXPECTED_HOST',
      {
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: '::1',
      },
      /MONGODB_EXPECTED_HOST must not be a local or loopback host/,
    ],
    [
      '[::1] in MONGODB_EXPECTED_HOST',
      {
        MONGODB_URI: 'mongodb+srv://cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: '[::1]',
      },
      /MONGODB_EXPECTED_HOST must not be a local or loopback host/,
    ],
  ])('enforces MONGODB_EXPECTED_HOST validation (%s)', (_label, overrides, pattern) => {
    const raw = makeValidDevEnv(overrides);
    expect(() => parseEnv(raw)).toThrow(pattern);
    expect(() =>
      assertCanonicalMongoConfig({
        MONGODB_URI: raw['MONGODB_URI'] ?? '',
        MONGODB_DATABASE_NAME: raw['MONGODB_DATABASE_NAME'],
        MONGODB_EXPECTED_HOST: raw['MONGODB_EXPECTED_HOST'],
      }),
    ).toThrow(pattern);
  });

  it('accepts case-insensitive exact Atlas SRV host match', () => {
    const parsed = parseEnv(
      makeValidDevEnv({
        MONGODB_URI:
          'mongodb+srv://runtime_user:Pass123@Cluster0.UUQ1ZX3.MongoDB.Net/bfms_pacs_dev?retryWrites=true',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
      }),
    );

    expect(parsed.MONGODB_DATABASE_NAME).toBe('bfms_pacs_dev');
    expect(parsed.MONGODB_EXPECTED_HOST).toBe('cluster0.uuq1zx3.mongodb.net');

    expect(
      assertCanonicalMongoConfig({
        MONGODB_URI:
          'mongodb+srv://runtime_user:Pass123@CLUSTER0.UUQ1ZX3.MONGODB.NET/bfms_pacs_dev',
        MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
        MONGODB_EXPECTED_HOST: 'Cluster0.uuq1zx3.mongodb.net',
      }),
    ).toEqual({
      protocol: 'mongodb+srv:',
      hosts: ['cluster0.uuq1zx3.mongodb.net'],
      databaseName: 'bfms_pacs_dev',
      expectedHost: 'cluster0.uuq1zx3.mongodb.net',
    });
  });

  it('never leaks URI passwords in parseEnv, parseMongoTarget, or assertCanonicalMongoConfig errors', () => {
    const secretPass = 'CANONICAL_MONGO_SECRET_PASS_777';
    const cases: Array<() => unknown> = [
      () =>
        parseEnv(
          makeValidDevEnv({
            MONGODB_URI: `mongodb+srv://atlasUser:${secretPass}@wrong.uuq1zx3.mongodb.net/pacs`,
            MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
            MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
          }),
        ),
      () =>
        assertCanonicalMongoConfig({
          MONGODB_URI: `mongodb+srv://atlasUser:${secretPass}@localhost/pacs`,
          MONGODB_DATABASE_NAME: 'bfms_pacs_dev',
          MONGODB_EXPECTED_HOST: 'cluster0.uuq1zx3.mongodb.net',
        }),
      () => parseMongoTarget(`mongodb://atlasUser:${secretPass}@localhost:27017/a/b`),
    ];

    for (const run of cases) {
      let caught: Error | undefined;
      try {
        run();
      } catch (err) {
        caught = err as Error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).not.toContain(secretPass);
    }
  });
});

describe('redaction & CORS / security helpers', () => {
  it('redactUri masks credentials and sensitive query parameters while preserving host/path', () => {
    expect(
      redactUri(
        'mongodb+srv://dbuser:SuperSecret123@cluster0.example.net/bfms?retryWrites=true&password=abc&token=xyz',
      ),
    ).toBe(
      'mongodb+srv://***:***@cluster0.example.net/bfms?retryWrites=true&password=%5BREDACTED%5D&token=%5BREDACTED%5D',
    );

    expect(redactUri('redis://:redispass@queue.internal:6379/0')).toBe(
      'redis://***:***@queue.internal:6379/0',
    );
    expect(redactUri('   ')).toBe('');
    expect(redactUri('not a valid uri redis://user:pass@host/0')).toBe(
      'not a valid uri redis://***:***@host/0',
    );
  });

  it('redactSecretsInText strips embedded URI credentials, Bearer tokens, and key=value secrets', () => {
    const raw =
      'Failed connecting to mongodb://user:topsecret@mongo:27017/db using Bearer eyJhbGciOi.payload.sig and pepper=myPepperValue';
    const redacted = redactSecretsInText(raw);

    expect(redacted).not.toContain('topsecret');
    expect(redacted).not.toContain('eyJhbGciOi');
    expect(redacted).not.toContain('myPepperValue');
    expect(redacted).toContain('mongodb://***:***@mongo:27017/db');
    expect(redacted).toContain('Bearer [REDACTED]');
    expect(redacted).toContain('pepper=[REDACTED]');

    const authHeaderRedacted = redactSecretsInText('Authorization: Bearer secretJwt123');
    expect(authHeaderRedacted).not.toContain('secretJwt123');
    expect(authHeaderRedacted).toContain('[REDACTED]');
  });

  it('redactSecret and sanitizeErrorForLog handle unset, string, and Error inputs safely', () => {
    expect(redactSecret(undefined)).toBe('[UNSET]');
    expect(redactSecret('')).toBe('[UNSET]');
    expect(redactSecret('value')).toBe('[REDACTED]');

    const err = Object.assign(new Error('redis://user:pass123@cache:6379 failed token=abc123'), {
      code: 'ECONNREFUSED',
      statusCode: 503,
    });
    const sanitized = sanitizeErrorForLog(err);
    expect(sanitized.code).toBe('ECONNREFUSED');
    expect(sanitized.statusCode).toBe(503);
    expect(sanitized.message).not.toContain('pass123');
    expect(sanitized.message).not.toContain('abc123');
    expect(sanitizeErrorForLog('password=secret99').message).not.toContain('secret99');
    expect(sanitizeErrorForLog(42).message).toBe('Non-Error value thrown');
  });

  it('buildCorsOptions allows listed origins and requests without Origin, and rejects unlisted origins with 403 AppError', () => {
    const corsOptions = buildCorsOptions({
      CORS_ALLOWED_ORIGINS: ['http://localhost:5173', 'https://pacs.example.org'],
    });
    expect(corsOptions.credentials).toBe(true);

    const originFn = corsOptions.origin;
    expect(typeof originFn).toBe('function');
    if (typeof originFn !== 'function') {
      return;
    }

    // No Origin header (e.g., server-to-server / curl / health probes)
    originFn(undefined, (err, allow) => {
      expect(err).toBeNull();
      expect(allow).toBe(true);
    });

    // Listed origin
    originFn('https://pacs.example.org', (err, allow) => {
      expect(err).toBeNull();
      expect(allow).toBe(true);
    });

    // Unlisted origin -> 403 FORBIDDEN AppError
    originFn('https://evil.example.com', (err, allow) => {
      expect(allow).toBeUndefined();
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(403);
      expect(appErr.code).toBe(ErrorCode.FORBIDDEN);
    });
  });

  it('buildHelmetOptions and getSecurityConfigSummary omit raw secrets while surfacing posture', () => {
    const devHelmet = buildHelmetOptions({ NODE_ENV: 'development' });
    const prodHelmet = buildHelmetOptions({ NODE_ENV: 'production' });
    expect(devHelmet.hsts).toBe(false);
    expect(prodHelmet.hsts).toEqual({ maxAge: 31536000, includeSubDomains: true });

    const env = parseEnv(makeValidProdEnv());
    const summary = getSecurityConfigSummary(env);
    expect(summary).toEqual({
      environment: 'production',
      trustProxy: 1,
      corsAllowedOriginsCount: 2,
      hstsEnabled: true,
      redisTlsEnabled: true,
      authPepperVersion: 1,
      hasActiveAuthPepper: true,
      argon2SaltLengthBytes: 16,
      jwtActiveKid: 'prod-key-1',
      jwtIssuer: 'bfms-pacs-api',
      jwtAudience: 'bfms-pacs-web',
      jwtAccessTtl: '15m',
      hasJwtPrivateKey: true,
      jwtPublicKeyIds: ['prod-key-1'],
      hasCookieSigningSecret: true,
      hasBankDekKeyV1: true,
      hasBankHmacPepperV1: true,
    });
    expect(JSON.stringify(summary)).not.toContain('a'.repeat(32));
    expect(JSON.stringify(summary)).not.toContain('b'.repeat(32));
  });

  it('accepts Node process.env via loadEnv() and parseEnv() under Zod v4', () => {
    const saved = {
      NODE_ENV: process.env['NODE_ENV'],
      MONGODB_URI: process.env['MONGODB_URI'],
      REDIS_QUEUE_URL: process.env['REDIS_QUEUE_URL'],
      REDIS_SECURITY_URL: process.env['REDIS_SECURITY_URL'],
    };

    try {
      process.env['NODE_ENV'] = 'development';
      process.env['MONGODB_URI'] = 'mongodb://127.0.0.1:27017/bfms_pacs_env_test';
      process.env['REDIS_QUEUE_URL'] = 'redis://127.0.0.1:6379';
      process.env['REDIS_SECURITY_URL'] = 'redis://127.0.0.1:6380';

      const parsed = loadEnv();
      expect(parsed.NODE_ENV).toBe('development');
      expect(parsed.MONGODB_URI).toBe('mongodb://127.0.0.1:27017/bfms_pacs_env_test');
      expect(parseEnv(process.env).REDIS_SECURITY_URL).toBe('redis://127.0.0.1:6380');
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('still rejects invalid non-object inputs to parseEnv()', () => {
    expect(() => parseEnv(null as never)).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv([] as never)).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv('invalid' as never)).toThrow(/Invalid environment configuration/);
  });
});

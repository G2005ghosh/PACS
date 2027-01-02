/**
 * Unit tests for Phase 2 authentication cryptography primitives:
 * Argon2id password hashing, versioned peppers, password complexity/history,
 * CSPRNG opaque token hashing, and RS256/EdDSA JWT signing/verification.
 *
 * Note: Pure unit tests using in-memory configuration and ephemeral test keypairs;
 * NOT a live MongoDB or Redis integration test.
 */
import { generateKeyPairSync } from 'node:crypto';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  ARGON2_PRODUCTION_PARAMS,
  PASSWORD_POLICY_LIMITS,
} from '../../src/modules/auth/constants.js';
import { createJwtTokenService, type JwtServiceEnv } from '../../src/modules/auth/crypto/jwt.js';
import {
  createPasswordHasher,
  type PasswordHasherEnv,
} from '../../src/modules/auth/crypto/password.js';
import {
  constantTimeEquals,
  generateOpaqueToken,
  hashOpaqueToken,
} from '../../src/modules/auth/crypto/tokens.js';
import {
  ErrorCode,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '../../src/shared/errors.js';

const PEPPER_V1 = 'pacs-auth-pepper-v1-secret-material-32-bytes-minimum';
const PEPPER_V2 = 'pacs-auth-pepper-v2-rotated-secret-material-32-bytes';

function createHasherEnv(overrides: Partial<PasswordHasherEnv> = {}): PasswordHasherEnv {
  return {
    AUTH_PEPPER_CURRENT_VERSION: 1,
    AUTH_PEPPERS: {
      1: PEPPER_V1,
    },
    AUTH_ARGON2_SALT_LENGTH: 16,
    ...overrides,
  };
}

function generateRsaPemPair() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function generateEd25519PemPair() {
  return generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function base64UrlToSegment(value: string): Buffer {
  return Buffer.from(value, 'base64');
}

describe('auth/crypto/password (Argon2id + versioned peppers + policy)', () => {
  it('hashes with exact Argon2id production parameters (m=65536, t=3, p=1, 32B hash, >=16B unique salt)', async () => {
    const hasher = createPasswordHasher(createHasherEnv());
    const first = await hasher.hashPassword('Strong@Pass123!');
    const second = await hasher.hashPassword('Strong@Pass123!');

    expect(first.pepperVersion).toBe(1);
    expect(second.pepperVersion).toBe(1);
    expect(first.hash).not.toBe(second.hash);

    // PHC format: $argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>
    const parts = first.hash.split('$');
    expect(parts[1]).toBe('argon2id');
    expect(parts[2]).toBe('v=19');
    expect(parts[3]).toBe(
      `m=${ARGON2_PRODUCTION_PARAMS.memoryCost},t=${ARGON2_PRODUCTION_PARAMS.timeCost},p=${ARGON2_PRODUCTION_PARAMS.parallelism}`,
    );

    const decodedSalt = base64UrlToSegment(parts[4] ?? '');
    const decodedDigest = base64UrlToSegment(parts[5] ?? '');
    expect(decodedSalt.length).toBeGreaterThanOrEqual(ARGON2_PRODUCTION_PARAMS.minSaltLength);
    expect(decodedDigest.length).toBe(ARGON2_PRODUCTION_PARAMS.hashLength);

    await expect(hasher.verifyPassword('Strong@Pass123!', first.hash, 1)).resolves.toBe(true);
    await expect(hasher.verifyPassword('Wrong@Pass123!', first.hash, 1)).resolves.toBe(false);
    await expect(hasher.verifyPassword('', first.hash, 1)).resolves.toBe(false);
    await expect(hasher.verifyPassword('Strong@Pass123!', '', 1)).resolves.toBe(false);
    await expect(hasher.verifyAgainstDummyHash('AnyCandidate@123')).resolves.toBe(false);
  }, 15_000);

  it('enforces minimum 16-byte salt length even if configured lower, and honors larger salt lengths', async () => {
    const clampedHasher = createPasswordHasher(createHasherEnv({ AUTH_ARGON2_SALT_LENGTH: 8 }));
    expect(clampedHasher.saltLength).toBe(16);

    const largeSaltHasher = createPasswordHasher(createHasherEnv({ AUTH_ARGON2_SALT_LENGTH: 24 }));
    expect(largeSaltHasher.saltLength).toBe(24);
    const result = await largeSaltHasher.hashPassword('Strong@Pass123!');
    const saltB64 = result.hash.split('$')[4] ?? '';
    expect(base64UrlToSegment(saltB64).length).toBe(24);
  });

  it('supports pepper version rotation, transparent rehash detection, and rejects mismatched pepper', async () => {
    const v1Hasher = createPasswordHasher(createHasherEnv());
    const v1Result = await v1Hasher.hashPassword('Rotate@Pass987!');

    const v2Hasher = createPasswordHasher(
      createHasherEnv({
        AUTH_PEPPER_CURRENT_VERSION: 2,
        AUTH_PEPPERS: {
          1: PEPPER_V1,
          2: PEPPER_V2,
        },
      }),
    );

    // Still verifies v1 hash using v1 pepper, and flags rehash needed
    await expect(v2Hasher.verifyPassword('Rotate@Pass987!', v1Result.hash, 1)).resolves.toBe(true);
    // Attempting verification against wrong pepper version fails
    await expect(v2Hasher.verifyPassword('Rotate@Pass987!', v1Result.hash, 2)).resolves.toBe(false);
    expect(v2Hasher.needsRehash(1, v1Result.hash)).toBe(true);

    const v2Result = await v2Hasher.hashPassword('Rotate@Pass987!');
    expect(v2Result.pepperVersion).toBe(2);
    expect(v2Hasher.needsRehash(2, v2Result.hash)).toBe(false);
    await expect(v2Hasher.verifyPassword('Rotate@Pass987!', v2Result.hash, 2)).resolves.toBe(true);
  });

  it('fails closed when active or historical pepper is missing or shorter than 32 chars', async () => {
    const missingPepperHasher = createPasswordHasher({
      AUTH_PEPPER_CURRENT_VERSION: 1,
      AUTH_PEPPERS: {},
      AUTH_ARGON2_SALT_LENGTH: 16,
    });

    await expect(missingPepperHasher.hashPassword('Strong@Pass123!')).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
    await expect(
      missingPepperHasher.verifyAgainstDummyHash('Strong@Pass123!'),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);

    const shortPepperHasher = createPasswordHasher({
      AUTH_PEPPER_CURRENT_VERSION: 1,
      AUTH_PEPPERS: { 1: 'too-short-pepper' },
      AUTH_ARGON2_SALT_LENGTH: 16,
    });

    await expect(shortPepperHasher.hashPassword('Strong@Pass123!')).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });

    const v1Hasher = createPasswordHasher(createHasherEnv());
    const v1Hash = await v1Hasher.hashPassword('Strong@Pass123!');

    const v2WithoutV1 = createPasswordHasher({
      AUTH_PEPPER_CURRENT_VERSION: 2,
      AUTH_PEPPERS: { 2: PEPPER_V2 },
      AUTH_ARGON2_SALT_LENGTH: 16,
    });

    await expect(
      v2WithoutV1.verifyPassword('Strong@Pass123!', v1Hash.hash, 1),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });

    await expect(v1Hasher.hashPassword('')).rejects.toBeInstanceOf(ValidationError);
  });

  it('enforces 10-128 char length and rejects common weak passwords while allowing flexible character sets', () => {
    const hasher = createPasswordHasher(createHasherEnv());

    const validCases: Array<[string, string | undefined]> = [
      ['Valid#Pacs901!', 'pacs.officer'],
      ['lowercaseonlypassword', 'admin'],
      ['UPPERCASEONLYPASSWORD', 'admin'],
      ['NoDigitsHereAtAll', undefined],
      ['NoSpecialChar1234', undefined],
      ['MyPacs.Officer#123', 'PACS.Officer'],
    ];

    for (const [candidate, loginId] of validCases) {
      expect(() => hasher.validatePasswordComplexity(candidate, loginId)).not.toThrow();
    }

    const invalidCases: Array<[string, string | undefined]> = [
      ['Short#1', undefined],
      [`${'A'.repeat(120)}a1!234567`, undefined],
      ['Password@123', undefined],
      ['Admin@1234', undefined],
    ];

    for (const [candidate, loginId] of invalidCases) {
      let caught: unknown;
      try {
        hasher.validatePasswordComplexity(candidate, loginId);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).statusCode).toBe(422);
    }
  });

  it('blocks reuse of current password and last 5 history entries across pepper versions', async () => {
    const v1Hasher = createPasswordHasher(createHasherEnv());
    const p1 = await v1Hasher.hashPassword('First#Pass101!');
    const p2 = await v1Hasher.hashPassword('Second#Pass202!');

    const v2Hasher = createPasswordHasher(
      createHasherEnv({
        AUTH_PEPPER_CURRENT_VERSION: 2,
        AUTH_PEPPERS: { 1: PEPPER_V1, 2: PEPPER_V2 },
      }),
    );
    const p3 = await v2Hasher.hashPassword('Third#Pass303!');
    const p4 = await v2Hasher.hashPassword('Fourth#Pass404!');
    const p5 = await v2Hasher.hashPassword('Fifth#Pass505!');
    const current = await v2Hasher.hashPassword('Current#Pass606!');

    const now = new Date();
    const history = [
      { hash: p1.hash, pepperVersion: p1.pepperVersion, changedAt: now },
      { hash: p2.hash, pepperVersion: p2.pepperVersion, changedAt: now },
      { hash: p3.hash, pepperVersion: p3.pepperVersion, changedAt: now },
      { hash: p4.hash, pepperVersion: p4.pepperVersion, changedAt: now },
      { hash: p5.hash, pepperVersion: p5.pepperVersion, changedAt: now },
    ];

    // Current password (v2) rejected
    await expect(
      v2Hasher.assertNotInPasswordHistory('Current#Pass606!', current, history),
    ).rejects.toMatchObject({ statusCode: 422, code: ErrorCode.VALIDATION_ERROR });

    // Oldest v1 entry in last-5 history rejected across pepper version
    await expect(
      v2Hasher.assertNotInPasswordHistory('First#Pass101!', current, history),
    ).rejects.toMatchObject({ statusCode: 422, code: ErrorCode.VALIDATION_ERROR });

    // Distinct new password succeeds
    await expect(
      v2Hasher.assertNotInPasswordHistory('BrandNew#Pass707!', current, history),
    ).resolves.toBeUndefined();

    // Appending a 6th entry caps history at PASSWORD_POLICY_LIMITS.historyCount (5)
    const trimmed = v2Hasher.appendPasswordHistory(history, {
      hash: current.hash,
      pepperVersion: current.pepperVersion,
      changedAt: now,
    });
    expect(trimmed).toHaveLength(PASSWORD_POLICY_LIMITS.historyCount);
    expect(trimmed[0]?.hash).toBe(p2.hash);
    expect(trimmed[4]?.hash).toBe(current.hash);
  }, 15_000);
});

describe('auth/crypto/tokens (opaque CSPRNG + SHA-256 + constantTimeEquals)', () => {
  it('generates 256-bit base64url tokens, SHA-256 hex hashes, and constant-time comparisons', () => {
    const t1 = generateOpaqueToken();
    const t2 = generateOpaqueToken();

    expect(t1).not.toBe(t2);
    expect(t1.length).toBe(43); // 32 bytes base64url unpadded
    expect(() => generateOpaqueToken(15)).toThrow();

    const h1 = hashOpaqueToken(t1);
    const h1Repeat = hashOpaqueToken(t1);
    const h2 = hashOpaqueToken(t2);
    expect(h1).toBe(h1Repeat);
    expect(h1).not.toBe(h2);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(() => hashOpaqueToken('')).toThrow();

    expect(constantTimeEquals('abc123', 'abc123')).toBe(true);
    expect(constantTimeEquals('abc123', 'abc124')).toBe(false);
    expect(constantTimeEquals('abc123', 'abc1234')).toBe(false);
    expect(constantTimeEquals('', '')).toBe(true);
  });
});

describe('auth/crypto/jwt (RS256/EdDSA + kid rotation + claim/alg hardening)', () => {
  const rsa1 = generateRsaPemPair();
  const rsa2 = generateRsaPemPair();
  const ed1 = generateEd25519PemPair();

  function createRsaEnv(overrides: Partial<JwtServiceEnv> = {}): JwtServiceEnv {
    return {
      JWT_ALGORITHM: 'RS256',
      JWT_ACTIVE_KID: 'rsa-kid-1',
      JWT_PRIVATE_KEY_CURRENT: rsa1.privateKey,
      JWT_PUBLIC_KEYS: {
        'rsa-kid-1': rsa1.publicKey,
      },
      JWT_ISSUER: 'bfms-pacs-api',
      JWT_AUDIENCE: 'bfms-pacs-web',
      JWT_ACCESS_TTL: '15m',
      JWT_CLOCK_SKEW_SECONDS: 30,
      ...overrides,
    };
  }

  it('signs and verifies RS256 access tokens with required claims and header kid', async () => {
    const jwtService = createJwtTokenService(createRsaEnv());
    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 3,
    });

    expect(signed.expiresIn).toBe(900);
    expect(signed.jti.length).toBeGreaterThan(0);

    const claims = await jwtService.verifyAccessToken(signed.accessToken);
    expect(claims.iss).toBe('bfms-pacs-api');
    expect(claims.aud).toBe('bfms-pacs-web');
    expect(claims.sub).toBe('507f1f77bcf86cd799439011');
    expect(claims.sid).toBe('507f1f77bcf86cd799439012');
    expect(claims.jti).toBe(signed.jti);
    expect(claims.roleCode).toBe('PACS_USER');
    expect(claims.tokenVersion).toBe(3);
  });

  it('signs and verifies EdDSA (Ed25519) access tokens', async () => {
    const jwtService = createJwtTokenService(
      createRsaEnv({
        JWT_ALGORITHM: 'EdDSA',
        JWT_ACTIVE_KID: 'ed-kid-1',
        JWT_PRIVATE_KEY_CURRENT: ed1.privateKey,
        JWT_PUBLIC_KEYS: { 'ed-kid-1': ed1.publicKey },
      }),
    );

    const signed = await jwtService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'CENTRAL_ADMIN',
      tokenVersion: 1,
    });

    const claims = await jwtService.verifyAccessToken(signed.accessToken);
    expect(claims.roleCode).toBe('CENTRAL_ADMIN');
    expect(claims.sub).toBe('507f1f77bcf86cd799439011');
  });

  it('supports kid rotation overlap window and rejects retired unknown kid', async () => {
    const oldSigner = createJwtTokenService(createRsaEnv());
    const tokenFromKid1 = await oldSigner.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'DISTRICT_USER',
      tokenVersion: 1,
    });

    const rotatedVerifier = createJwtTokenService(
      createRsaEnv({
        JWT_ACTIVE_KID: 'rsa-kid-2',
        JWT_PRIVATE_KEY_CURRENT: rsa2.privateKey,
        JWT_PUBLIC_KEYS: {
          'rsa-kid-1': rsa1.publicKey,
          'rsa-kid-2': rsa2.publicKey,
        },
      }),
    );

    const tokenFromKid2 = await rotatedVerifier.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439013',
      roleCode: 'DISTRICT_USER',
      tokenVersion: 1,
    });

    // Both kid-1 and kid-2 verify during rotation overlap
    await expect(
      rotatedVerifier.verifyAccessToken(tokenFromKid1.accessToken),
    ).resolves.toMatchObject({ sid: '507f1f77bcf86cd799439012' });
    await expect(
      rotatedVerifier.verifyAccessToken(tokenFromKid2.accessToken),
    ).resolves.toMatchObject({ sid: '507f1f77bcf86cd799439013' });

    // After kid-1 retirement, kid-1 tokens are rejected
    const retiredVerifier = createJwtTokenService(
      createRsaEnv({
        JWT_ACTIVE_KID: 'rsa-kid-2',
        JWT_PRIVATE_KEY_CURRENT: rsa2.privateKey,
        JWT_PUBLIC_KEYS: {
          'rsa-kid-2': rsa2.publicKey,
        },
      }),
    );

    await expect(
      retiredVerifier.verifyAccessToken(tokenFromKid1.accessToken),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });
  });

  it('rejects alg=none, HS256 downgrade, missing kid, wrong claims, expired/nbf, and invalid roleCode', async () => {
    const jwtService = createJwtTokenService(createRsaEnv());
    const now = Math.floor(Date.now() / 1000);

    // 1. alg=none unsigned token
    const algNoneHeader = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'rsa-kid-1' }),
    ).toString('base64url');
    const algNonePayload = Buffer.from(
      JSON.stringify({
        iss: 'bfms-pacs-api',
        aud: 'bfms-pacs-web',
        sub: '507f1f77bcf86cd799439011',
        sid: '507f1f77bcf86cd799439012',
        jti: 'jti-1',
        roleCode: 'CENTRAL_ADMIN',
        tokenVersion: 1,
        iat: now,
        nbf: now,
        exp: now + 300,
      }),
    ).toString('base64url');
    await expect(
      jwtService.verifyAccessToken(`${algNoneHeader}.${algNonePayload}.`),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    // 2. HS256 symmetric algorithm downgrade signed with public key PEM
    const hs256Token = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'CENTRAL_ADMIN',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT', kid: 'rsa-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-hs256')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(Buffer.from(rsa1.publicKey, 'utf8'));

    await expect(jwtService.verifyAccessToken(hs256Token)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 3. Wrong issuer / audience
    const wrongIssService = createJwtTokenService(createRsaEnv({ JWT_ISSUER: 'evil-issuer' }));
    const wrongIssToken = await wrongIssService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });
    await expect(jwtService.verifyAccessToken(wrongIssToken.accessToken)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    const wrongAudService = createJwtTokenService(createRsaEnv({ JWT_AUDIENCE: 'other-app' }));
    const wrongAudToken = await wrongAudService.signAccessToken({
      userId: '507f1f77bcf86cd799439011',
      sessionId: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    });
    await expect(jwtService.verifyAccessToken(wrongAudToken.accessToken)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 4. Expired token beyond clock skew
    const { importPKCS8 } = await import('jose');
    const pk = await importPKCS8(rsa1.privateKey, 'RS256');
    const expiredToken = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'rsa-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-expired')
      .setIssuedAt(now - 600)
      .setNotBefore(now - 600)
      .setExpirationTime(now - 120)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(expiredToken)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 5. Missing kid
    const noKidToken = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'PACS_USER',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-nokid')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(noKidToken)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });

    // 6. Disallowed roleCode (OPERATOR_PREVIEW)
    const badRoleToken = await new SignJWT({
      sid: '507f1f77bcf86cd799439012',
      roleCode: 'OPERATOR_PREVIEW',
      tokenVersion: 1,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'rsa-kid-1' })
      .setIssuer('bfms-pacs-api')
      .setAudience('bfms-pacs-web')
      .setSubject('507f1f77bcf86cd799439011')
      .setJti('jti-badrole')
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 300)
      .sign(pk);
    await expect(jwtService.verifyAccessToken(badRoleToken)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.AUTH_SESSION_EXPIRED,
    });
  });

  it('fails closed lazily with 503 SERVICE_UNAVAILABLE when signing key is missing or placeholder', async () => {
    const unconfiguredSigner = createJwtTokenService(
      createRsaEnv({
        JWT_PRIVATE_KEY_CURRENT: 'REPLACE_ME_PRIVATE_KEY',
      }),
    );

    await expect(
      unconfiguredSigner.signAccessToken({
        userId: '507f1f77bcf86cd799439011',
        sessionId: '507f1f77bcf86cd799439012',
        roleCode: 'PACS_USER',
        tokenVersion: 1,
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  });
});

import { randomUUID } from 'node:crypto';
import {
  SignJWT,
  decodeProtectedHeader,
  importJWK,
  importPKCS8,
  importSPKI,
  jwtVerify,
  type CryptoKey,
  type JWK,
} from 'jose';
import { ErrorCode, ServiceUnavailableError, UnauthorizedError } from '../../../shared/errors.js';
import type { AuthTokenClaims, OfficialRole } from '../../../types/auth.js';
import type { EnvConfig, JwtAlgorithm } from '../../../types/env.js';
import { OFFICIAL_ROLES, parseDurationToSeconds } from '../constants.js';

const ALLOWED_JWT_ALGORITHMS = new Set<JwtAlgorithm>(['RS256', 'EdDSA']);
const OFFICIAL_ROLE_SET = new Set<string>(OFFICIAL_ROLES);

export type JwtServiceEnv = Pick<
  EnvConfig,
  | 'JWT_ALGORITHM'
  | 'JWT_ACTIVE_KID'
  | 'JWT_PRIVATE_KEY_CURRENT'
  | 'JWT_PUBLIC_KEYS'
  | 'JWT_ISSUER'
  | 'JWT_AUDIENCE'
  | 'JWT_ACCESS_TTL'
  | 'JWT_CLOCK_SKEW_SECONDS'
>;

export interface SignAccessTokenInput {
  userId: string;
  sessionId: string;
  roleCode: OfficialRole;
  tokenVersion: number;
  jti?: string;
}

export interface SignedAccessTokenResult {
  accessToken: string;
  jti: string;
  expiresIn: number;
  expiresAt: Date;
}

export interface JwtTokenService {
  readonly algorithm: JwtAlgorithm;
  readonly activeKid: string;
  readonly issuer: string;
  readonly audience: string;
  readonly accessTtlSeconds: number;
  signAccessToken(input: SignAccessTokenInput): Promise<SignedAccessTokenResult>;
  verifyAccessToken(token: string): Promise<AuthTokenClaims>;
}

function normalizePem(rawKey: string): string {
  return rawKey
    .trim()
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n');
}

async function importSigningKey(rawKey: string, alg: JwtAlgorithm): Promise<CryptoKey> {
  const trimmed = rawKey.trim();
  if (trimmed.startsWith('{')) {
    const jwk = JSON.parse(trimmed) as JWK;
    const imported = await importJWK(jwk, alg);
    if (imported instanceof Uint8Array) {
      throw new Error('Symmetric JWK is not permitted for asymmetric JWT signing');
    }
    return imported;
  }
  return importPKCS8(normalizePem(trimmed), alg);
}

async function importVerificationKey(rawKey: string, alg: JwtAlgorithm): Promise<CryptoKey> {
  const trimmed = rawKey.trim();
  if (trimmed.startsWith('{')) {
    const jwk = JSON.parse(trimmed) as JWK;
    const imported = await importJWK(jwk, alg);
    if (imported instanceof Uint8Array) {
      throw new Error('Symmetric JWK is not permitted for asymmetric JWT verification');
    }
    return imported;
  }
  return importSPKI(normalizePem(trimmed), alg);
}

export function createJwtTokenService(env: JwtServiceEnv): JwtTokenService {
  if (!ALLOWED_JWT_ALGORITHMS.has(env.JWT_ALGORITHM)) {
    throw new Error(`Unsupported JWT_ALGORITHM "${String(env.JWT_ALGORITHM)}"`);
  }

  const algorithm: JwtAlgorithm = env.JWT_ALGORITHM;
  const activeKid = env.JWT_ACTIVE_KID;
  const issuer = env.JWT_ISSUER;
  const audience = env.JWT_AUDIENCE;
  const accessTtlSeconds = parseDurationToSeconds(env.JWT_ACCESS_TTL);
  const clockSkewSeconds = env.JWT_CLOCK_SKEW_SECONDS;

  let cachedPrivateKeyPromise: Promise<CryptoKey> | undefined;
  const cachedPublicKeyPromises = new Map<string, Promise<CryptoKey>>();

  async function getPrivateKey(): Promise<CryptoKey> {
    const rawPrivateKey = env.JWT_PRIVATE_KEY_CURRENT;
    if (typeof rawPrivateKey !== 'string' || rawPrivateKey.trim().length === 0) {
      throw new ServiceUnavailableError(
        'JWT signing key is not configured',
        ErrorCode.SERVICE_UNAVAILABLE,
      );
    }

    if (cachedPrivateKeyPromise === undefined) {
      cachedPrivateKeyPromise = importSigningKey(rawPrivateKey, algorithm).catch((err: unknown) => {
        cachedPrivateKeyPromise = undefined;
        throw err;
      });
    }

    try {
      return await cachedPrivateKeyPromise;
    } catch {
      throw new ServiceUnavailableError(
        'JWT signing key configuration is invalid',
        ErrorCode.SERVICE_UNAVAILABLE,
      );
    }
  }

  async function getPublicKey(kid: string): Promise<CryptoKey> {
    const rawPublicKey = env.JWT_PUBLIC_KEYS?.[kid];
    if (typeof rawPublicKey !== 'string' || rawPublicKey.trim().length === 0) {
      throw new UnauthorizedError(
        'Access token is invalid or expired',
        ErrorCode.AUTH_SESSION_EXPIRED,
      );
    }

    const cacheKey = `${algorithm}:${kid}:${rawPublicKey}`;
    let keyPromise = cachedPublicKeyPromises.get(cacheKey);
    if (keyPromise === undefined) {
      keyPromise = importVerificationKey(rawPublicKey, algorithm).catch((err: unknown) => {
        cachedPublicKeyPromises.delete(cacheKey);
        throw err;
      });
      cachedPublicKeyPromises.set(cacheKey, keyPromise);
    }

    try {
      return await keyPromise;
    } catch {
      throw new UnauthorizedError(
        'Access token is invalid or expired',
        ErrorCode.AUTH_SESSION_EXPIRED,
      );
    }
  }

  return {
    algorithm,
    activeKid,
    issuer,
    audience,
    accessTtlSeconds,

    async signAccessToken(input: SignAccessTokenInput): Promise<SignedAccessTokenResult> {
      const privateKey = await getPrivateKey();
      const jti = input.jti ?? randomUUID();
      const nowSeconds = Math.floor(Date.now() / 1000);
      const expSeconds = nowSeconds + accessTtlSeconds;

      const accessToken = await new SignJWT({
        sid: input.sessionId,
        roleCode: input.roleCode,
        tokenVersion: input.tokenVersion,
      })
        .setProtectedHeader({
          alg: algorithm,
          typ: 'JWT',
          kid: activeKid,
        })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(input.userId)
        .setJti(jti)
        .setIssuedAt(nowSeconds)
        .setNotBefore(nowSeconds)
        .setExpirationTime(expSeconds)
        .sign(privateKey);

      return {
        accessToken,
        jti,
        expiresIn: accessTtlSeconds,
        expiresAt: new Date(expSeconds * 1000),
      };
    },

    async verifyAccessToken(token: string): Promise<AuthTokenClaims> {
      if (typeof token !== 'string' || token.trim().length === 0) {
        throw new UnauthorizedError(
          'Access token is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      let header: ReturnType<typeof decodeProtectedHeader>;
      try {
        header = decodeProtectedHeader(token);
      } catch {
        throw new UnauthorizedError(
          'Access token is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      if (
        header.alg !== algorithm ||
        !ALLOWED_JWT_ALGORITHMS.has(header.alg as JwtAlgorithm) ||
        typeof header.kid !== 'string' ||
        header.kid.trim().length === 0
      ) {
        throw new UnauthorizedError(
          'Access token is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const publicKey = await getPublicKey(header.kid);

      let payload: Awaited<ReturnType<typeof jwtVerify>>['payload'];
      try {
        const verified = await jwtVerify(token, publicKey, {
          issuer,
          audience,
          algorithms: [algorithm],
          clockTolerance: clockSkewSeconds,
          requiredClaims: ['iss', 'aud', 'sub', 'sid', 'jti', 'tokenVersion', 'iat', 'nbf', 'exp'],
        });
        payload = verified.payload;
      } catch {
        throw new UnauthorizedError(
          'Access token is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      const sub = payload.sub;
      const sid = payload['sid'];
      const jti = payload.jti;
      const roleCode = payload['roleCode'];
      const tokenVersion = payload['tokenVersion'];
      const iss = payload.iss;
      const aud = payload.aud;
      const iat = payload.iat;
      const nbf = payload.nbf;
      const exp = payload.exp;

      if (
        typeof sub !== 'string' ||
        sub.trim().length === 0 ||
        typeof sid !== 'string' ||
        sid.trim().length === 0 ||
        typeof jti !== 'string' ||
        jti.trim().length === 0 ||
        typeof roleCode !== 'string' ||
        !OFFICIAL_ROLE_SET.has(roleCode) ||
        typeof tokenVersion !== 'number' ||
        !Number.isSafeInteger(tokenVersion) ||
        tokenVersion < 1 ||
        typeof iss !== 'string' ||
        (typeof aud !== 'string' && !Array.isArray(aud)) ||
        typeof iat !== 'number' ||
        !Number.isFinite(iat) ||
        typeof nbf !== 'number' ||
        !Number.isFinite(nbf) ||
        typeof exp !== 'number' ||
        !Number.isFinite(exp)
      ) {
        throw new UnauthorizedError(
          'Access token is invalid or expired',
          ErrorCode.AUTH_SESSION_EXPIRED,
        );
      }

      return {
        iss,
        aud,
        sub,
        sid,
        jti,
        roleCode: roleCode as OfficialRole,
        tokenVersion,
        iat,
        nbf,
        exp,
      };
    },
  };
}

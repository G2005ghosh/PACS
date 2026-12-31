import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import {
  ErrorCode,
  ServiceUnavailableError,
  ValidationError,
  type ErrorDetail,
} from '../../../shared/errors.js';
import type { PasswordHistoryEntry } from '../../../types/auth.js';
import type { EnvConfig } from '../../../types/env.js';
import { ARGON2_PRODUCTION_PARAMS, PASSWORD_POLICY_LIMITS } from '../constants.js';

const COMMON_WEAK_PASSWORDS = new Set([
  'password@123',
  'password@1234',
  'admin@1234',
  'admin@12345',
  'welcome@123',
  'welcome@1234',
  'pacs@1234',
  'pacs@12345',
  'changeme@123',
  'qwerty@1234',
  'letmein@123',
]);

export type PasswordHasherEnv = Pick<
  EnvConfig,
  'AUTH_PEPPER_CURRENT_VERSION' | 'AUTH_PEPPERS' | 'AUTH_ARGON2_SALT_LENGTH'
>;

export interface HashedPasswordResult {
  hash: string;
  pepperVersion: number;
}

export interface PasswordVersionEntry {
  hash: string;
  pepperVersion: number;
}

export interface PasswordHasher {
  readonly currentPepperVersion: number;
  readonly saltLength: number;
  hashPassword(plainPassword: string): Promise<HashedPasswordResult>;
  verifyPassword(
    plainPassword: string,
    storedHash: string,
    pepperVersion: number,
  ): Promise<boolean>;
  verifyAgainstDummyHash(candidatePassword: string): Promise<boolean>;
  needsRehash(pepperVersion: number, storedHash?: string): boolean;
  validatePasswordComplexity(password: string, loginId?: string): void;
  assertNotInPasswordHistory(
    candidatePassword: string,
    currentEntry: PasswordVersionEntry | null,
    history: readonly PasswordHistoryEntry[],
  ): Promise<void>;
  appendPasswordHistory(
    history: readonly PasswordHistoryEntry[],
    previousEntry: PasswordHistoryEntry,
  ): PasswordHistoryEntry[];
}

export function validatePasswordComplexity(password: string, loginId?: string): void {
  const details: ErrorDetail[] = [];

  if (
    password.length < PASSWORD_POLICY_LIMITS.minLength ||
    password.length > PASSWORD_POLICY_LIMITS.maxLength
  ) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: `Password must be between ${PASSWORD_POLICY_LIMITS.minLength} and ${PASSWORD_POLICY_LIMITS.maxLength} characters`,
    });
  }

  if (!/[A-Z]/.test(password)) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: 'Password must contain at least one uppercase letter',
    });
  }

  if (!/[a-z]/.test(password)) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: 'Password must contain at least one lowercase letter',
    });
  }

  if (!/[0-9]/.test(password)) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: 'Password must contain at least one digit',
    });
  }

  if (!/[^A-Za-z0-9]/.test(password)) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: 'Password must contain at least one special character',
    });
  }

  const normalizedLogin = loginId?.trim().toLowerCase();
  if (
    normalizedLogin !== undefined &&
    normalizedLogin.length > 0 &&
    password.toLowerCase().includes(normalizedLogin)
  ) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: 'Password must not contain your login identifier',
    });
  }

  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    details.push({
      field: 'newPassword',
      path: 'newPassword',
      message: 'Password is too common and cannot be used',
    });
  }

  if (details.length > 0) {
    throw new ValidationError(
      'Password does not meet security complexity requirements',
      details,
      422,
    );
  }
}

export function appendPasswordHistory(
  history: readonly PasswordHistoryEntry[],
  previousEntry: PasswordHistoryEntry,
): PasswordHistoryEntry[] {
  return [...history, previousEntry].slice(-PASSWORD_POLICY_LIMITS.historyCount);
}

export function createPasswordHasher(env: PasswordHasherEnv): PasswordHasher {
  const currentPepperVersion = env.AUTH_PEPPER_CURRENT_VERSION;
  const peppers = env.AUTH_PEPPERS;
  const saltLength = Math.max(env.AUTH_ARGON2_SALT_LENGTH, ARGON2_PRODUCTION_PARAMS.minSaltLength);

  let dummyHashPromise: Promise<string> | undefined;

  function getRequiredPepper(version: number): string {
    const pepper = peppers[version];
    if (typeof pepper !== 'string' || pepper.length < ARGON2_PRODUCTION_PARAMS.minPepperLength) {
      throw new ServiceUnavailableError(
        'Password hashing pepper configuration is unavailable',
        ErrorCode.SERVICE_UNAVAILABLE,
      );
    }
    return pepper;
  }

  async function hashWithPepper(plainPassword: string, pepper: string): Promise<string> {
    const salt = randomBytes(saltLength);
    return argon2.hash(plainPassword, {
      type: argon2.argon2id,
      memoryCost: ARGON2_PRODUCTION_PARAMS.memoryCost,
      timeCost: ARGON2_PRODUCTION_PARAMS.timeCost,
      parallelism: ARGON2_PRODUCTION_PARAMS.parallelism,
      hashLength: ARGON2_PRODUCTION_PARAMS.hashLength,
      salt,
      secret: Buffer.from(pepper, 'utf8'),
    });
  }

  async function getOrCreateDummyHash(): Promise<string> {
    const activePepper = getRequiredPepper(currentPepperVersion);
    if (dummyHashPromise === undefined) {
      const dummySecret = randomBytes(32).toString('base64url');
      dummyHashPromise = hashWithPepper(dummySecret, activePepper).catch((err: unknown) => {
        dummyHashPromise = undefined;
        throw err;
      });
    }
    return dummyHashPromise;
  }

  async function verifyPassword(
    plainPassword: string,
    storedHash: string,
    pepperVersion: number,
  ): Promise<boolean> {
    const pepper = getRequiredPepper(pepperVersion);
    if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
      return false;
    }
    if (typeof storedHash !== 'string' || storedHash.length === 0) {
      return false;
    }
    try {
      return await argon2.verify(storedHash, plainPassword, {
        secret: Buffer.from(pepper, 'utf8'),
      });
    } catch {
      return false;
    }
  }

  return {
    currentPepperVersion,
    saltLength,

    async hashPassword(plainPassword: string): Promise<HashedPasswordResult> {
      if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
        throw new ValidationError(
          'Password must be a non-empty string',
          [{ field: 'password', path: 'password', message: 'Password is required' }],
          422,
        );
      }
      const pepper = getRequiredPepper(currentPepperVersion);
      const hash = await hashWithPepper(plainPassword, pepper);
      return {
        hash,
        pepperVersion: currentPepperVersion,
      };
    },

    verifyPassword,

    async verifyAgainstDummyHash(candidatePassword: string): Promise<boolean> {
      const dummyHash = await getOrCreateDummyHash();
      const activePepper = getRequiredPepper(currentPepperVersion);
      try {
        await argon2.verify(dummyHash, candidatePassword, {
          secret: Buffer.from(activePepper, 'utf8'),
        });
      } catch {
        // Ignore verify errors after timing-equalizing Argon2id work
      }
      return false;
    },

    needsRehash(pepperVersion: number, storedHash?: string): boolean {
      if (pepperVersion !== currentPepperVersion) {
        return true;
      }
      if (storedHash !== undefined) {
        try {
          return argon2.needsRehash(storedHash, {
            memoryCost: ARGON2_PRODUCTION_PARAMS.memoryCost,
            timeCost: ARGON2_PRODUCTION_PARAMS.timeCost,
            parallelism: ARGON2_PRODUCTION_PARAMS.parallelism,
          });
        } catch {
          return true;
        }
      }
      return false;
    },

    validatePasswordComplexity,

    async assertNotInPasswordHistory(
      candidatePassword: string,
      currentEntry: PasswordVersionEntry | null,
      history: readonly PasswordHistoryEntry[],
    ): Promise<void> {
      const entriesToCheck: PasswordVersionEntry[] = [
        ...(currentEntry !== null ? [currentEntry] : []),
        ...history.slice(-PASSWORD_POLICY_LIMITS.historyCount),
      ];

      for (const entry of entriesToCheck) {
        const matches = await verifyPassword(candidatePassword, entry.hash, entry.pepperVersion);
        if (matches) {
          throw new ValidationError(
            `Password must not reuse any of the last ${PASSWORD_POLICY_LIMITS.historyCount} passwords`,
            [
              {
                field: 'newPassword',
                path: 'newPassword',
                message: `Password must not reuse any of the last ${PASSWORD_POLICY_LIMITS.historyCount} passwords`,
              },
            ],
            422,
          );
        }
      }
    },

    appendPasswordHistory,
  };
}

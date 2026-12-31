import type { Connection } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import type { DatabaseConnectionLike } from '../../../database/mongoose.js';
import type { EnvConfig } from '../../../types/env.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';

export const SESSION_INACTIVITY_SETTING_KEY = 'session.inactivityTimeoutMinutes';
export const SYSTEM_SETTINGS_COLLECTION = 'system_settings';
export const MIN_INACTIVITY_TIMEOUT_MINUTES = 1;
export const MAX_INACTIVITY_TIMEOUT_MINUTES = 1440;
export const DEFAULT_INACTIVITY_TIMEOUT_MINUTES = 30;

export interface SessionPolicyProvider {
  getInactivityTimeoutMinutes(): Promise<number>;
}

export interface SystemSettingsCollectionLike {
  findOne(
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null>;
}

export interface SessionPolicyDbLike {
  collection(name: string): SystemSettingsCollectionLike;
}

export interface SessionPolicyConnectionLike {
  readonly readyState: number;
  readonly db?: SessionPolicyDbLike | undefined;
  collection?(name: string): SystemSettingsCollectionLike;
}

export type GetSessionPolicyConnection = () =>
  Connection | DatabaseConnectionLike | SessionPolicyConnectionLike | null;

function isValidInactivityMinutes(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= MIN_INACTIVITY_TIMEOUT_MINUTES &&
    value <= MAX_INACTIVITY_TIMEOUT_MINUTES
  );
}

function normalizeFallbackMinutes(fallbackMinutes: number): number {
  if (isValidInactivityMinutes(fallbackMinutes)) {
    return fallbackMinutes;
  }
  return DEFAULT_INACTIVITY_TIMEOUT_MINUTES;
}

function resolveSystemSettingsCollection(
  connection: Connection | DatabaseConnectionLike | SessionPolicyConnectionLike | null,
): SystemSettingsCollectionLike | null {
  if (connection === null || connection.readyState !== 1) {
    return null;
  }

  const candidate = connection as {
    db?: { collection?: unknown } | undefined;
    collection?: unknown;
  };

  if (candidate.db !== undefined && typeof candidate.db.collection === 'function') {
    return (candidate.db as SessionPolicyDbLike).collection(SYSTEM_SETTINGS_COLLECTION);
  }

  if (typeof candidate.collection === 'function') {
    return (candidate as Required<Pick<SessionPolicyConnectionLike, 'collection'>>).collection(
      SYSTEM_SETTINGS_COLLECTION,
    );
  }

  return null;
}

export class EnvSessionPolicyProvider implements SessionPolicyProvider {
  private readonly timeoutMinutes: number;

  constructor(env: Pick<EnvConfig, 'SESSION_INACTIVITY_TIMEOUT_MINUTES'>) {
    this.timeoutMinutes = normalizeFallbackMinutes(env.SESSION_INACTIVITY_TIMEOUT_MINUTES);
  }

  async getInactivityTimeoutMinutes(): Promise<number> {
    return this.timeoutMinutes;
  }
}

export class MongoSessionPolicyProvider implements SessionPolicyProvider {
  private readonly getConnection: GetSessionPolicyConnection;
  private readonly fallbackMinutes: number;
  private readonly logger: AppLogger;

  constructor(
    getConnection: GetSessionPolicyConnection,
    fallbackMinutes: number,
    logger: AppLogger,
  ) {
    this.getConnection = getConnection;
    this.fallbackMinutes = normalizeFallbackMinutes(fallbackMinutes);
    this.logger = logger;
  }

  async getInactivityTimeoutMinutes(): Promise<number> {
    try {
      const connection = this.getConnection();
      const collection = resolveSystemSettingsCollection(connection);
      if (collection === null) {
        return this.fallbackMinutes;
      }

      const settingDoc = await collection.findOne({ key: SESSION_INACTIVITY_SETTING_KEY });
      if (settingDoc === null || settingDoc === undefined) {
        return this.fallbackMinutes;
      }

      const configuredValue = settingDoc['value'];
      if (!isValidInactivityMinutes(configuredValue)) {
        this.logger.warn(
          {
            key: SESSION_INACTIVITY_SETTING_KEY,
            fallbackMinutes: this.fallbackMinutes,
          },
          'Invalid session inactivity timeout setting in MongoDB; using fallback',
        );
        return this.fallbackMinutes;
      }

      return configuredValue;
    } catch (err) {
      this.logger.warn(
        {
          key: SESSION_INACTIVITY_SETTING_KEY,
          fallbackMinutes: this.fallbackMinutes,
          err: sanitizeErrorForLog(err),
        },
        'Failed to read session inactivity timeout policy from MongoDB; using fallback',
      );
      return this.fallbackMinutes;
    }
  }
}

export function createEnvSessionPolicyProvider(
  env: Pick<EnvConfig, 'SESSION_INACTIVITY_TIMEOUT_MINUTES'>,
): SessionPolicyProvider {
  return new EnvSessionPolicyProvider(env);
}

export function createMongoSessionPolicyProvider(
  getConnection: GetSessionPolicyConnection,
  fallbackMinutes: number,
  logger: AppLogger,
): SessionPolicyProvider {
  return new MongoSessionPolicyProvider(getConnection, fallbackMinutes, logger);
}

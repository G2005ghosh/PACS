import type { ClientSession, Connection } from 'mongoose';
import type { DatabaseConnectionLike } from '../../../database/mongoose.js';
import { ErrorCode, ServiceUnavailableError } from '../../../shared/errors.js';
import { RBAC_POLICY_VERSION_SETTING_KEY, RBAC_SYSTEM_SETTINGS_COLLECTION } from '../constants.js';
import type { RbacConnectionProvider } from '../models/index.js';

export interface PolicySettingsCollectionLike {
  findOne(
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null>;
  findOneAndUpdate?(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null>;
  updateOne?(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
}

interface PolicySettingsDbLike {
  collection(name: string): PolicySettingsCollectionLike;
}

interface PolicySettingsConnectionLike {
  readonly readyState: number;
  readonly db?: PolicySettingsDbLike | undefined;
  collection?(name: string): PolicySettingsCollectionLike;
}

export type PolicyVersionConnectionProvider =
  | RbacConnectionProvider
  | (() => Connection | DatabaseConnectionLike | PolicySettingsConnectionLike | null);

export interface PolicyVersionRepository {
  getPolicyVersion(): Promise<number>;
  ensureInitialPolicyVersion(initialVersion?: number): Promise<number>;
  bumpPolicyVersion(
    updatedByOrSession?: string | null | ClientSession,
    session?: ClientSession,
  ): Promise<number>;
}

function isValidPolicyVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function unwrapFindOneAndUpdateDoc(result: unknown): Record<string, unknown> | null {
  if (result === null || result === undefined || typeof result !== 'object') {
    return null;
  }
  const record = result as Record<string, unknown>;
  if ('value' in record && typeof record['value'] === 'object' && record['value'] !== null) {
    // Support older MongoDB driver ModifyResult<{ value: doc }> shape if encountered in mocks
    const nested = record['value'] as Record<string, unknown>;
    if ('key' in nested || 'value' in nested) {
      return nested;
    }
  }
  return record;
}

function resolveSystemSettingsCollection(
  connection: Connection | DatabaseConnectionLike | PolicySettingsConnectionLike | null,
): PolicySettingsCollectionLike {
  if (connection === null || connection.readyState !== 1) {
    throw new ServiceUnavailableError(
      'Database service is unavailable',
      ErrorCode.SERVICE_UNAVAILABLE,
    );
  }

  const candidate = connection as {
    db?: { collection?: unknown } | undefined;
    collection?: unknown;
  };

  if (candidate.db !== undefined && typeof candidate.db.collection === 'function') {
    return (candidate.db as PolicySettingsDbLike).collection(RBAC_SYSTEM_SETTINGS_COLLECTION);
  }

  if (typeof candidate.collection === 'function') {
    return (candidate as Required<Pick<PolicySettingsConnectionLike, 'collection'>>).collection(
      RBAC_SYSTEM_SETTINGS_COLLECTION,
    );
  }

  throw new ServiceUnavailableError(
    'Database service is unavailable',
    ErrorCode.SERVICE_UNAVAILABLE,
  );
}

export function createPolicyVersionRepository(
  getConnection: PolicyVersionConnectionProvider,
): PolicyVersionRepository {
  function getCollection(): PolicySettingsCollectionLike {
    return resolveSystemSettingsCollection(getConnection());
  }

  return {
    async getPolicyVersion(): Promise<number> {
      const collection = getCollection();
      const doc = await collection.findOne({ key: RBAC_POLICY_VERSION_SETTING_KEY });
      if (doc === null || doc === undefined) {
        return 1;
      }

      const rawValue = doc['value'];
      if (!isValidPolicyVersion(rawValue)) {
        throw new ServiceUnavailableError(
          'RBAC policy version setting is invalid',
          ErrorCode.SERVICE_UNAVAILABLE,
        );
      }

      return rawValue;
    },

    async ensureInitialPolicyVersion(initialVersion = 1): Promise<number> {
      const safeInitial = isValidPolicyVersion(initialVersion) ? initialVersion : 1;
      const collection = getCollection();

      if (typeof collection.findOneAndUpdate === 'function') {
        const result = await collection.findOneAndUpdate(
          { key: RBAC_POLICY_VERSION_SETTING_KEY },
          {
            $setOnInsert: {
              key: RBAC_POLICY_VERSION_SETTING_KEY,
              value: safeInitial,
              description: 'Monotonic RBAC policy version for security cache invalidation',
              isPublic: false,
              updatedAt: new Date(),
            },
          },
          { upsert: true, returnDocument: 'after' },
        );

        const doc = unwrapFindOneAndUpdateDoc(result);
        const value = doc?.['value'];
        if (isValidPolicyVersion(value)) {
          return value;
        }
      }

      if (typeof collection.updateOne === 'function') {
        await collection.updateOne(
          { key: RBAC_POLICY_VERSION_SETTING_KEY },
          {
            $setOnInsert: {
              key: RBAC_POLICY_VERSION_SETTING_KEY,
              value: safeInitial,
              description: 'Monotonic RBAC policy version for security cache invalidation',
              isPublic: false,
              updatedAt: new Date(),
            },
          },
          { upsert: true },
        );
      }

      return this.getPolicyVersion();
    },

    async bumpPolicyVersion(
      updatedByOrSession?: string | null | ClientSession,
      maybeSession?: ClientSession,
    ): Promise<number> {
      const updatedBy = typeof updatedByOrSession === 'string' ? updatedByOrSession : undefined;
      const session =
        maybeSession ??
        (typeof updatedByOrSession === 'object' && updatedByOrSession !== null
          ? updatedByOrSession
          : undefined);
      const collection = getCollection();
      const now = new Date();
      const setPayload: Record<string, unknown> = {
        updatedAt: now,
      };
      if (typeof updatedBy === 'string' && updatedBy.trim().length > 0) {
        setPayload['updatedBy'] = updatedBy.trim();
      }

      if (typeof collection.findOneAndUpdate === 'function') {
        const existingIncrement = unwrapFindOneAndUpdateDoc(
          await collection.findOneAndUpdate(
            { key: RBAC_POLICY_VERSION_SETTING_KEY },
            {
              $inc: { value: 1 },
              $set: setPayload,
            },
            {
              returnDocument: 'after',
              ...(session !== undefined ? { session } : {}),
            },
          ),
        );

        const incrementedValue = existingIncrement?.['value'];
        if (isValidPolicyVersion(incrementedValue)) {
          return incrementedValue;
        }

        const inserted = unwrapFindOneAndUpdateDoc(
          await collection.findOneAndUpdate(
            { key: RBAC_POLICY_VERSION_SETTING_KEY },
            {
              $setOnInsert: {
                key: RBAC_POLICY_VERSION_SETTING_KEY,
                value: 2,
                description: 'Monotonic RBAC policy version for security cache invalidation',
                isPublic: false,
                updatedAt: now,
                ...(typeof updatedBy === 'string' && updatedBy.trim().length > 0
                  ? { updatedBy: updatedBy.trim() }
                  : {}),
              },
            },
            {
              upsert: true,
              returnDocument: 'after',
              ...(session !== undefined ? { session } : {}),
            },
          ),
        );

        const insertedValue = inserted?.['value'];
        if (isValidPolicyVersion(insertedValue)) {
          return insertedValue;
        }
      } else if (typeof collection.updateOne === 'function') {
        const existing = await collection.findOne(
          { key: RBAC_POLICY_VERSION_SETTING_KEY },
          session !== undefined ? { session } : undefined,
        );
        if (existing === null || existing === undefined) {
          await collection.updateOne(
            { key: RBAC_POLICY_VERSION_SETTING_KEY },
            {
              $setOnInsert: {
                key: RBAC_POLICY_VERSION_SETTING_KEY,
                value: 2,
                description: 'Monotonic RBAC policy version for security cache invalidation',
                isPublic: false,
                updatedAt: now,
                ...(typeof updatedBy === 'string' && updatedBy.trim().length > 0
                  ? { updatedBy: updatedBy.trim() }
                  : {}),
              },
            },
            {
              upsert: true,
              ...(session !== undefined ? { session } : {}),
            },
          );
          return 2;
        }

        await collection.updateOne(
          { key: RBAC_POLICY_VERSION_SETTING_KEY },
          {
            $inc: { value: 1 },
            $set: setPayload,
          },
          session !== undefined ? { session } : undefined,
        );
        if (session !== undefined) {
          const updatedDoc = await collection.findOne(
            { key: RBAC_POLICY_VERSION_SETTING_KEY },
            { session },
          );
          const updatedVal = updatedDoc?.['value'];
          if (isValidPolicyVersion(updatedVal)) {
            return updatedVal;
          }
        }
        return this.getPolicyVersion();
      }

      throw new ServiceUnavailableError(
        'Failed to increment RBAC policy version',
        ErrorCode.SERVICE_UNAVAILABLE,
      );
    },
  };
}

import { Types, type ClientSession } from 'mongoose';
import type { AppLogger } from '../../../config/logger.js';
import {
  ErrorCode,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../shared/errors.js';
import type { AuditOutcome, AuditSeverity, AuthenticatedPrincipal } from '../../../types/auth.js';
import type { ResolvedUserScope, ScopedResourceType } from '../../../types/rbac.js';
import { sanitizeErrorForLog } from '../../../utils/redact.js';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  RBAC_AUDIT_ACTIONS,
  SCOPE_IMMUTABLE_MUTATION_FIELDS,
  SENSITIVE_EXPORT_FORBIDDEN_FIELDS,
  isStrictObjectId,
} from '../constants.js';
import {
  assertSafeFilterValue,
  buildScopeFilter,
  buildScopedAggregationPipeline,
  isDocumentInScope,
  mergeScopeFilter,
  type ScopedAggregationOptions,
} from './scopeFilterBuilder.js';
import { resolveUserScope, type DepartmentLookupPort } from './scopeResolver.js';

export { isDocumentInScope };

const DEFAULT_EXPORT_LIMIT = 1000;
const MAX_EXPORT_LIMIT = 5000;

const SENSITIVE_EXPORT_FORBIDDEN_SET = new Set<string>(
  SENSITIVE_EXPORT_FORBIDDEN_FIELDS.map((f) => f.toLowerCase()),
);

export interface ScopeServiceAuditEvent {
  action: string;
  module: string;
  actorUserId?: string | null;
  actorLoginId?: string | null;
  actorRole?: string;
  recordRef?: string | null;
  recordId?: string | null;
  districtId?: string | null;
  societyId?: string | null;
  pacsId?: string | null;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  reason?: string | null;
  ipAddress: string;
  userAgent: string;
  requestId: string;
}

export interface ScopeServiceAuditRecorder {
  record(event: ScopeServiceAuditEvent): Promise<void>;
}

export interface ScopeServiceDeps {
  departmentLookup: DepartmentLookupPort;
  auditRecorder?: ScopeServiceAuditRecorder;
  logger?: AppLogger;
}

export interface ScopedQueryChain<TResult> {
  select?(projection: unknown): ScopedQueryChain<TResult>;
  sort?(sort: unknown): ScopedQueryChain<TResult>;
  skip?(skip: number): ScopedQueryChain<TResult>;
  limit?(limit: number): ScopedQueryChain<TResult>;
  session?(session: ClientSession | null): ScopedQueryChain<TResult>;
  lean?(lean?: boolean): ScopedQueryChain<TResult>;
  exec(): Promise<TResult>;
}

export interface ScopedAggregateChain<TResult> {
  session?(session: ClientSession | null): ScopedAggregateChain<TResult>;
  exec(): Promise<TResult>;
}

export interface ScopedModelLike<TDoc = Record<string, unknown>> {
  readonly modelName?: string;
  find(filter: Record<string, unknown>): ScopedQueryChain<TDoc[]>;
  findOne(filter: Record<string, unknown>): ScopedQueryChain<TDoc | null>;
  countDocuments(filter: Record<string, unknown>): ScopedQueryChain<number>;
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): ScopedQueryChain<unknown>;
  updateMany(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): ScopedQueryChain<unknown>;
  findOneAndUpdate(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): ScopedQueryChain<TDoc | null>;
  deleteOne(
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): ScopedQueryChain<unknown>;
  deleteMany(
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): ScopedQueryChain<unknown>;
  bulkWrite(
    operations: Record<string, unknown>[],
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  aggregate(pipeline: Record<string, unknown>[]): ScopedAggregateChain<Record<string, unknown>[]>;
}

export interface ScopedFindOptions {
  projection?: string | Record<string, 0 | 1 | boolean>;
  sort?: string | Record<string, 1 | -1 | 'asc' | 'desc'>;
  skip?: number;
  page?: number;
  limit?: number;
  session?: ClientSession;
  lean?: boolean;
}

export interface ScopedFindOneOptions {
  projection?: string | Record<string, 0 | 1 | boolean>;
  sort?: string | Record<string, 1 | -1 | 'asc' | 'desc'>;
  session?: ClientSession;
  lean?: boolean;
}

export interface ScopedFindByIdOptions extends ScopedFindOneOptions {
  principal?: AuthenticatedPrincipal;
  auditContext?: {
    requestId?: string;
    ipAddress?: string;
    userAgent?: string;
    module?: string;
    recordRef?: string;
  };
}

export interface ScopedCountOptions {
  session?: ClientSession;
}

export interface ScopedMutationOptions {
  upsert?: boolean;
  session?: ClientSession;
  runValidators?: boolean;
  new?: boolean;
  projection?: string | Record<string, 0 | 1 | boolean>;
  lean?: boolean;
  allowedScopeFields?: readonly string[];
}

export interface ScopedDeleteOptions {
  session?: ClientSession;
}

export interface ScopedSoftDeleteOptions {
  session?: ClientSession;
  now?: Date;
}

export type ScopedBulkWriteOperation =
  | { insertOne: { document: Record<string, unknown> } }
  | {
      updateOne: {
        filter: Record<string, unknown>;
        update: Record<string, unknown> | readonly Record<string, unknown>[];
        upsert?: boolean;
        arrayFilters?: readonly Record<string, unknown>[];
      };
    }
  | {
      updateMany: {
        filter: Record<string, unknown>;
        update: Record<string, unknown> | readonly Record<string, unknown>[];
        upsert?: boolean;
        arrayFilters?: readonly Record<string, unknown>[];
      };
    }
  | { deleteOne: { filter: Record<string, unknown> } }
  | { deleteMany: { filter: Record<string, unknown> } }
  | {
      replaceOne: {
        filter: Record<string, unknown>;
        replacement: Record<string, unknown>;
        upsert?: boolean;
      };
    };

export interface ScopedBulkWriteOptions {
  resource?: ScopedResourceType;
  session?: ClientSession;
  ordered?: boolean;
  allowedScopeFields?: readonly string[];
}

export interface ScopedExportOptions {
  sort?: string | Record<string, 1 | -1 | 'asc' | 'desc'>;
  skip?: number;
  limit?: number;
  maxLimit?: number;
  session?: ClientSession;
  lean?: boolean;
}

export interface ScopedAggregateExecutionOptions extends ScopedAggregationOptions {
  session?: ClientSession;
}

export interface ValidateRelatedRecordScopeInput<TDoc = Record<string, unknown>> {
  model: Pick<ScopedModelLike<TDoc>, 'modelName' | 'findOne'>;
  id: string;
  scopeFilter: Record<string, unknown>;
  resourceName: string;
  expectedParentFields?: Readonly<Record<string, string | Types.ObjectId | null>>;
  session?: ClientSession;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function isProtectedField(fieldPath: string, allowedScopeFields?: readonly string[]): boolean {
  const allowed = new Set(allowedScopeFields ?? []);
  for (const protectedField of SCOPE_IMMUTABLE_MUTATION_FIELDS) {
    if (allowed.has(protectedField)) {
      continue;
    }
    if (fieldPath === protectedField || fieldPath.startsWith(`${protectedField}.`)) {
      return true;
    }
  }
  return false;
}

function validateUpdatePayload(
  update: unknown,
  allowedScopeFields?: readonly string[],
): asserts update is Record<string, unknown> {
  if (Array.isArray(update)) {
    throw new ValidationError('Aggregation pipeline updates are forbidden on scoped mutations', [
      { field: 'update', message: 'Pipeline updates are not permitted' },
    ]);
  }
  if (!isPlainObject(update)) {
    throw new ValidationError('Update payload must be a plain object');
  }

  assertSafeFilterValue(update, 'update payload');

  for (const [key, value] of Object.entries(update)) {
    if (key.startsWith('$')) {
      if (!isPlainObject(value)) {
        throw new ValidationError(`Update operator "${key}" value must be a plain object`);
      }

      for (const [targetField, targetValue] of Object.entries(value)) {
        if (isProtectedField(targetField, allowedScopeFields)) {
          throw new ForbiddenError(
            `Cannot mutate protected scope or immutable field "${targetField}" via "${key}"`,
            ErrorCode.FORBIDDEN,
          );
        }

        if (key === '$rename' && typeof targetValue === 'string') {
          if (isProtectedField(targetValue, allowedScopeFields)) {
            throw new ForbiddenError(
              `Cannot rename field into protected scope or immutable field "${targetValue}"`,
              ErrorCode.FORBIDDEN,
            );
          }
        }
      }
    } else if (isProtectedField(key, allowedScopeFields)) {
      throw new ForbiddenError(
        `Cannot mutate protected scope or immutable field "${key}"`,
        ErrorCode.FORBIDDEN,
      );
    }
  }
}

function assertValidExportProjection(
  allowListedProjection: Record<string, unknown>,
): Record<string, 1> {
  if (!isPlainObject(allowListedProjection)) {
    throw new ValidationError('Export requires an inclusion-only allowListedProjection object');
  }

  const entries = Object.entries(allowListedProjection);
  if (entries.length === 0) {
    throw new ValidationError('Export allowListedProjection must be non-empty');
  }

  const sanitized: Record<string, 1> = {};
  for (const [field, flag] of entries) {
    const rootSegment = field.split('.')[0]?.toLowerCase() ?? '';
    if (
      SENSITIVE_EXPORT_FORBIDDEN_SET.has(field.toLowerCase()) ||
      SENSITIVE_EXPORT_FORBIDDEN_SET.has(rootSegment)
    ) {
      throw new ForbiddenError(
        `Export projection cannot include forbidden sensitive field "${field}"`,
        ErrorCode.FORBIDDEN,
      );
    }

    if (flag !== 1 && flag !== true) {
      throw new ValidationError(
        `Export projection must be inclusion-only (field "${field}" must be 1 or true)`,
      );
    }

    sanitized[field] = 1;
  }

  return sanitized;
}

function normalizeIdForComparison(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Types.ObjectId) {
    return value.toString();
  }
  if (typeof value === 'string') {
    return value;
  }
  if (
    typeof value === 'object' &&
    typeof (value as { _bsontype?: unknown })._bsontype === 'string' &&
    typeof (value as { toString?: () => string }).toString === 'function'
  ) {
    return (value as { toString: () => string }).toString();
  }
  return null;
}

function applyQueryModifiers<T>(
  query: ScopedQueryChain<T>,
  options: {
    projection?: unknown;
    sort?: unknown;
    skip?: number;
    limit?: number;
    session?: ClientSession;
    lean?: boolean;
  },
): ScopedQueryChain<T> {
  let current = query;
  if (options.projection !== undefined && typeof current.select === 'function') {
    current = current.select(options.projection);
  }
  if (options.sort !== undefined && typeof current.sort === 'function') {
    current = current.sort(options.sort);
  }
  if (options.skip !== undefined && typeof current.skip === 'function') {
    current = current.skip(options.skip);
  }
  if (options.limit !== undefined && typeof current.limit === 'function') {
    current = current.limit(options.limit);
  }
  if (options.session !== undefined && typeof current.session === 'function') {
    current = current.session(options.session);
  }
  if (options.lean === true && typeof current.lean === 'function') {
    current = current.lean();
  }
  return current;
}

function resolvePagination(options?: { skip?: number; page?: number; limit?: number }): {
  skip: number;
  limit: number;
} {
  let limit = DEFAULT_PAGE_SIZE;
  if (options?.limit !== undefined) {
    if (!Number.isFinite(options.limit) || options.limit < 1) {
      throw new ValidationError('Pagination limit must be a positive integer', [
        { field: 'limit', message: 'limit must be >= 1' },
      ]);
    }
    limit = Math.min(Math.trunc(options.limit), MAX_PAGE_SIZE);
  }

  let skip = 0;
  if (options?.skip !== undefined) {
    if (!Number.isFinite(options.skip) || options.skip < 0) {
      throw new ValidationError('Pagination skip must be a non-negative integer', [
        { field: 'skip', message: 'skip must be >= 0' },
      ]);
    }
    skip = Math.trunc(options.skip);
  } else if (options?.page !== undefined) {
    if (!Number.isFinite(options.page) || options.page < 1) {
      throw new ValidationError('Pagination page must be a positive integer', [
        { field: 'page', message: 'page must be >= 1' },
      ]);
    }
    skip = (Math.trunc(options.page) - 1) * limit;
  }

  return { skip, limit };
}

export interface ScopeService {
  resolveAndBuildFilter(
    principal: AuthenticatedPrincipal,
    resource?: ScopedResourceType,
  ): Promise<{ scopeContext: ResolvedUserScope; scopeFilter: Record<string, unknown> }>;

  scopedFind<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'find'>,
    scopeFilter: Record<string, unknown>,
    userFilter?: Record<string, unknown>,
    options?: ScopedFindOptions,
  ): Promise<TDoc[]>;

  scopedFindOne<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'findOne'>,
    scopeFilter: Record<string, unknown>,
    userFilter?: Record<string, unknown>,
    options?: ScopedFindOneOptions,
  ): Promise<TDoc | null>;

  scopedFindByIdOrForbid<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'modelName' | 'findOne'>,
    scopeFilter: Record<string, unknown>,
    id: string,
    options?: ScopedFindByIdOptions,
  ): Promise<TDoc>;

  scopedCount<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'countDocuments'>,
    scopeFilter: Record<string, unknown>,
    userFilter?: Record<string, unknown>,
    options?: ScopedCountOptions,
  ): Promise<number>;

  scopedUpdateOne<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'updateOne'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    update: Record<string, unknown> | readonly Record<string, unknown>[],
    options?: ScopedMutationOptions,
  ): Promise<unknown>;

  scopedUpdateMany<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'updateMany'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    update: Record<string, unknown> | readonly Record<string, unknown>[],
    options?: ScopedMutationOptions,
  ): Promise<unknown>;

  scopedFindOneAndUpdate<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'findOneAndUpdate'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    update: Record<string, unknown> | readonly Record<string, unknown>[],
    options?: ScopedMutationOptions,
  ): Promise<TDoc | null>;

  scopedDeleteOne<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'deleteOne'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    options?: ScopedDeleteOptions,
  ): Promise<unknown>;

  scopedDeleteMany<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'deleteMany'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    options?: ScopedDeleteOptions,
  ): Promise<unknown>;

  scopedSoftDelete<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'updateOne'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    actorUserId: string,
    options?: ScopedSoftDeleteOptions,
  ): Promise<unknown>;

  scopedSoftDeleteMany<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'updateMany'>,
    scopeFilter: Record<string, unknown>,
    filter: Record<string, unknown>,
    actorUserId: string,
    options?: ScopedSoftDeleteOptions,
  ): Promise<unknown>;

  scopedBulkWrite<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'bulkWrite'>,
    scopeFilter: Record<string, unknown>,
    scopeContext: ResolvedUserScope,
    operations: readonly ScopedBulkWriteOperation[],
    options?: ScopedBulkWriteOptions,
  ): Promise<unknown>;

  scopedExportQuery<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'find'>,
    scopeFilter: Record<string, unknown>,
    userFilter: Record<string, unknown>,
    allowListedProjection: Record<string, unknown>,
    options?: ScopedExportOptions,
  ): Promise<TDoc[]>;

  scopedAggregate<TDoc = Record<string, unknown>>(
    model: Pick<ScopedModelLike<TDoc>, 'aggregate'>,
    scopeFilter: Record<string, unknown>,
    scopeContext: ResolvedUserScope,
    pipeline: readonly Record<string, unknown>[],
    options?: ScopedAggregateExecutionOptions,
  ): Promise<Record<string, unknown>[]>;

  validateRelatedRecordScope<TDoc = Record<string, unknown>>(
    input: ValidateRelatedRecordScopeInput<TDoc>,
  ): Promise<TDoc>;
}

export function createScopeService(deps: ScopeServiceDeps): ScopeService {
  async function emitAccessDeniedBestEffort(
    id: string,
    modelName: string | undefined,
    options?: ScopedFindByIdOptions,
  ): Promise<void> {
    if (deps.auditRecorder === undefined) {
      return;
    }

    const principal = options?.principal;
    const ctx = options?.auditContext;

    try {
      await deps.auditRecorder.record({
        action: RBAC_AUDIT_ACTIONS.ACCESS_DENIED,
        module: ctx?.module ?? 'scope',
        actorUserId: principal?.userId ?? null,
        actorLoginId: principal?.loginId ?? null,
        actorRole: principal?.roleCode ?? 'ANONYMOUS',
        recordRef: ctx?.recordRef ?? modelName ?? null,
        recordId: id,
        districtId: principal?.scope.districtId ?? null,
        societyId: principal?.scope.societyId ?? null,
        pacsId: principal?.scope.pacsId ?? null,
        outcome: 'DENIED',
        severity: 'MEDIUM',
        reason: 'IDOR_OUT_OF_SCOPE',
        ipAddress: ctx?.ipAddress ?? 'unknown',
        userAgent: ctx?.userAgent ?? 'unknown',
        requestId: ctx?.requestId ?? 'unknown',
      });
    } catch (err) {
      deps.logger?.warn(
        {
          requestId: ctx?.requestId ?? 'unknown',
          recordId: id,
          err: sanitizeErrorForLog(err),
        },
        'Failed to record IDOR ACCESS_DENIED audit event',
      );
    }
  }

  return {
    async resolveAndBuildFilter(
      principal: AuthenticatedPrincipal,
      resource: ScopedResourceType = 'default',
    ) {
      const scopeContext = await resolveUserScope(principal, {
        departmentLookup: deps.departmentLookup,
        logger: deps.logger,
      });
      const scopeFilter = buildScopeFilter(scopeContext, resource);
      return { scopeContext, scopeFilter };
    },

    async scopedFind<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'find'>,
      scopeFilter: Record<string, unknown>,
      userFilter: Record<string, unknown> = {},
      options: ScopedFindOptions = {},
    ): Promise<TDoc[]> {
      const mergedFilter = mergeScopeFilter(scopeFilter, userFilter);
      const { skip, limit } = resolvePagination(options);

      const query = applyQueryModifiers(model.find(mergedFilter), {
        projection: options.projection,
        sort: options.sort,
        skip,
        limit,
        session: options.session,
        lean: options.lean,
      });

      return query.exec();
    },

    async scopedFindOne<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'findOne'>,
      scopeFilter: Record<string, unknown>,
      userFilter: Record<string, unknown> = {},
      options: ScopedFindOneOptions = {},
    ): Promise<TDoc | null> {
      const mergedFilter = mergeScopeFilter(scopeFilter, userFilter);
      const query = applyQueryModifiers(model.findOne(mergedFilter), {
        projection: options.projection,
        sort: options.sort,
        session: options.session,
        lean: options.lean,
      });

      return query.exec();
    },

    async scopedFindByIdOrForbid<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'modelName' | 'findOne'>,
      scopeFilter: Record<string, unknown>,
      id: string,
      options: ScopedFindByIdOptions = {},
    ): Promise<TDoc> {
      if (!isStrictObjectId(id) || !Types.ObjectId.isValid(id)) {
        throw new ValidationError('Invalid resource identifier', [
          { field: 'id', message: 'id must be a valid 24-character hex ObjectId' },
        ]);
      }

      const objectId = new Types.ObjectId(id);
      const mergedFilter = mergeScopeFilter(scopeFilter, { _id: objectId });

      const scopedQuery = applyQueryModifiers(model.findOne(mergedFilter), {
        projection: options.projection,
        session: options.session,
        lean: options.lean,
      });

      const found = await scopedQuery.exec();
      if (found !== null && found !== undefined) {
        return found;
      }

      const existsQuery = applyQueryModifiers(model.findOne({ _id: objectId }), {
        projection: '_id',
        session: options.session,
        lean: true,
      });
      const existing = await existsQuery.exec();

      if (existing !== null && existing !== undefined) {
        await emitAccessDeniedBestEffort(id, model.modelName, options);
        throw new ForbiddenError(
          'Access denied: resource is outside your authorized scope',
          ErrorCode.FORBIDDEN,
        );
      }

      throw new NotFoundError('Resource not found');
    },

    async scopedCount<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'countDocuments'>,
      scopeFilter: Record<string, unknown>,
      userFilter: Record<string, unknown> = {},
      options: ScopedCountOptions = {},
    ): Promise<number> {
      const mergedFilter = mergeScopeFilter(scopeFilter, userFilter);
      const query = applyQueryModifiers(model.countDocuments(mergedFilter), {
        session: options.session,
      });
      return query.exec();
    },

    async scopedUpdateOne<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'updateOne'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      update: Record<string, unknown> | readonly Record<string, unknown>[],
      options: ScopedMutationOptions = {},
    ): Promise<unknown> {
      if (options.upsert === true) {
        throw new ValidationError('Upsert is forbidden on scoped updateOne');
      }
      validateUpdatePayload(update, options.allowedScopeFields);

      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        upsert: false,
        runValidators: options.runValidators ?? true,
        ...(options.session !== undefined ? { session: options.session } : {}),
      };

      return model.updateOne(mergedFilter, update, mongoOptions).exec();
    },

    async scopedUpdateMany<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'updateMany'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      update: Record<string, unknown> | readonly Record<string, unknown>[],
      options: ScopedMutationOptions = {},
    ): Promise<unknown> {
      if (options.upsert === true) {
        throw new ValidationError('Upsert is forbidden on scoped updateMany');
      }
      validateUpdatePayload(update, options.allowedScopeFields);

      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        upsert: false,
        runValidators: options.runValidators ?? true,
        ...(options.session !== undefined ? { session: options.session } : {}),
      };

      return model.updateMany(mergedFilter, update, mongoOptions).exec();
    },

    async scopedFindOneAndUpdate<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'findOneAndUpdate'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      update: Record<string, unknown> | readonly Record<string, unknown>[],
      options: ScopedMutationOptions = {},
    ): Promise<TDoc | null> {
      if (options.upsert === true) {
        throw new ValidationError('Upsert is forbidden on scoped findOneAndUpdate');
      }
      validateUpdatePayload(update, options.allowedScopeFields);

      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        upsert: false,
        new: options.new ?? true,
        runValidators: options.runValidators ?? true,
        ...(options.session !== undefined ? { session: options.session } : {}),
      };

      const query = applyQueryModifiers(
        model.findOneAndUpdate(mergedFilter, update, mongoOptions),
        {
          projection: options.projection,
          lean: options.lean,
        },
      );
      return query.exec();
    },

    async scopedDeleteOne<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'deleteOne'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      options: ScopedDeleteOptions = {},
    ): Promise<unknown> {
      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        ...(options.session !== undefined ? { session: options.session } : {}),
      };
      return model.deleteOne(mergedFilter, mongoOptions).exec();
    },

    async scopedDeleteMany<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'deleteMany'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      options: ScopedDeleteOptions = {},
    ): Promise<unknown> {
      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        ...(options.session !== undefined ? { session: options.session } : {}),
      };
      return model.deleteMany(mergedFilter, mongoOptions).exec();
    },

    async scopedSoftDelete<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'updateOne'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      actorUserId: string,
      options: ScopedSoftDeleteOptions = {},
    ): Promise<unknown> {
      if (!isStrictObjectId(actorUserId) || !Types.ObjectId.isValid(actorUserId)) {
        throw new ValidationError('Invalid actorUserId for scopedSoftDelete', [
          { field: 'actorUserId', message: 'actorUserId must be a valid 24-hex ObjectId' },
        ]);
      }

      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        upsert: false,
        ...(options.session !== undefined ? { session: options.session } : {}),
      };

      return model
        .updateOne(
          mergedFilter,
          {
            $set: {
              isDeleted: true,
              deletedAt: options.now ?? new Date(),
              deletedBy: new Types.ObjectId(actorUserId),
            },
          },
          mongoOptions,
        )
        .exec();
    },

    async scopedSoftDeleteMany<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'updateMany'>,
      scopeFilter: Record<string, unknown>,
      filter: Record<string, unknown>,
      actorUserId: string,
      options: ScopedSoftDeleteOptions = {},
    ): Promise<unknown> {
      if (!isStrictObjectId(actorUserId) || !Types.ObjectId.isValid(actorUserId)) {
        throw new ValidationError('Invalid actorUserId for scopedSoftDeleteMany', [
          { field: 'actorUserId', message: 'actorUserId must be a valid 24-hex ObjectId' },
        ]);
      }

      const mergedFilter = mergeScopeFilter(scopeFilter, filter);
      const mongoOptions: Record<string, unknown> = {
        upsert: false,
        ...(options.session !== undefined ? { session: options.session } : {}),
      };

      return model
        .updateMany(
          mergedFilter,
          {
            $set: {
              isDeleted: true,
              deletedAt: options.now ?? new Date(),
              deletedBy: new Types.ObjectId(actorUserId),
            },
          },
          mongoOptions,
        )
        .exec();
    },

    async scopedBulkWrite<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'bulkWrite'>,
      scopeFilter: Record<string, unknown>,
      scopeContext: ResolvedUserScope,
      operations: readonly ScopedBulkWriteOperation[],
      options: ScopedBulkWriteOptions = {},
    ): Promise<unknown> {
      if (!Array.isArray(operations)) {
        throw new ValidationError('Bulk write operations must be an array');
      }

      const resource = options.resource ?? 'default';
      const rewrittenOps: Record<string, unknown>[] = [];

      for (const op of operations) {
        if (!isPlainObject(op)) {
          throw new ValidationError('Each bulk write operation must be a plain object');
        }

        const keys = Object.keys(op);
        if (keys.length !== 1) {
          throw new ValidationError('Each bulk write operation must specify exactly one action');
        }

        if ('insertOne' in op) {
          const spec = op.insertOne;
          if (!isPlainObject(spec) || !isPlainObject(spec['document'])) {
            throw new ValidationError('Invalid insertOne bulk operation');
          }
          assertSafeFilterValue(spec['document'], 'bulkWrite insertOne document');
          if (!isDocumentInScope(spec['document'], scopeContext, resource)) {
            throw new ForbiddenError(
              'Bulk insertOne document is outside authorized data scope',
              ErrorCode.FORBIDDEN,
            );
          }
          rewrittenOps.push({ insertOne: { document: spec['document'] } });
          continue;
        }

        if ('updateOne' in op) {
          const spec = op.updateOne;
          if (!isPlainObject(spec) || !isPlainObject(spec['filter'])) {
            throw new ValidationError('Invalid updateOne bulk operation');
          }
          if (spec['upsert'] === true) {
            throw new ValidationError('Upsert is forbidden on scoped bulkWrite updateOne');
          }
          validateUpdatePayload(spec['update'], options.allowedScopeFields);
          const mergedFilter = mergeScopeFilter(scopeFilter, spec['filter']);
          rewrittenOps.push({
            updateOne: {
              ...spec,
              filter: mergedFilter,
              upsert: false,
            },
          });
          continue;
        }

        if ('updateMany' in op) {
          const spec = op.updateMany;
          if (!isPlainObject(spec) || !isPlainObject(spec['filter'])) {
            throw new ValidationError('Invalid updateMany bulk operation');
          }
          if (spec['upsert'] === true) {
            throw new ValidationError('Upsert is forbidden on scoped bulkWrite updateMany');
          }
          validateUpdatePayload(spec['update'], options.allowedScopeFields);
          const mergedFilter = mergeScopeFilter(scopeFilter, spec['filter']);
          rewrittenOps.push({
            updateMany: {
              ...spec,
              filter: mergedFilter,
              upsert: false,
            },
          });
          continue;
        }

        if ('deleteOne' in op) {
          const spec = op.deleteOne;
          if (!isPlainObject(spec) || !isPlainObject(spec['filter'])) {
            throw new ValidationError('Invalid deleteOne bulk operation');
          }
          const mergedFilter = mergeScopeFilter(scopeFilter, spec['filter']);
          rewrittenOps.push({
            deleteOne: {
              ...spec,
              filter: mergedFilter,
            },
          });
          continue;
        }

        if ('deleteMany' in op) {
          const spec = op.deleteMany;
          if (!isPlainObject(spec) || !isPlainObject(spec['filter'])) {
            throw new ValidationError('Invalid deleteMany bulk operation');
          }
          const mergedFilter = mergeScopeFilter(scopeFilter, spec['filter']);
          rewrittenOps.push({
            deleteMany: {
              ...spec,
              filter: mergedFilter,
            },
          });
          continue;
        }

        if ('replaceOne' in op) {
          const spec = op.replaceOne;
          if (
            !isPlainObject(spec) ||
            !isPlainObject(spec['filter']) ||
            !isPlainObject(spec['replacement'])
          ) {
            throw new ValidationError('Invalid replaceOne bulk operation');
          }
          if (spec['upsert'] === true) {
            throw new ValidationError('Upsert is forbidden on scoped bulkWrite replaceOne');
          }
          const replacement = spec['replacement'];
          assertSafeFilterValue(replacement, 'bulkWrite replaceOne replacement');
          for (const key of Object.keys(replacement)) {
            if (key.startsWith('$')) {
              throw new ValidationError('replaceOne replacement cannot contain update operators');
            }
          }
          if (!isDocumentInScope(replacement, scopeContext, resource)) {
            throw new ForbiddenError(
              'Bulk replaceOne document is outside authorized data scope',
              ErrorCode.FORBIDDEN,
            );
          }
          const mergedFilter = mergeScopeFilter(scopeFilter, spec['filter']);
          rewrittenOps.push({
            replaceOne: {
              ...spec,
              filter: mergedFilter,
              upsert: false,
            },
          });
          continue;
        }

        throw new ValidationError('Unsupported bulkWrite operation');
      }

      const mongoOptions: Record<string, unknown> = {
        ...(options.session !== undefined ? { session: options.session } : {}),
        ...(options.ordered !== undefined ? { ordered: options.ordered } : {}),
      };

      return model.bulkWrite(rewrittenOps, mongoOptions);
    },

    async scopedExportQuery<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'find'>,
      scopeFilter: Record<string, unknown>,
      userFilter: Record<string, unknown>,
      allowListedProjection: Record<string, unknown>,
      options: ScopedExportOptions = {},
    ): Promise<TDoc[]> {
      const safeProjection = assertValidExportProjection(allowListedProjection);
      const mergedFilter = mergeScopeFilter(scopeFilter, userFilter);

      const maxAllowed =
        options.maxLimit !== undefined && Number.isFinite(options.maxLimit) && options.maxLimit >= 1
          ? Math.min(Math.trunc(options.maxLimit), MAX_EXPORT_LIMIT)
          : MAX_EXPORT_LIMIT;

      let limit = Math.min(DEFAULT_EXPORT_LIMIT, maxAllowed);
      if (options.limit !== undefined) {
        if (!Number.isFinite(options.limit) || options.limit < 1) {
          throw new ValidationError('Export limit must be a positive integer');
        }
        limit = Math.min(Math.trunc(options.limit), maxAllowed);
      }

      let skip = 0;
      if (options.skip !== undefined) {
        if (!Number.isFinite(options.skip) || options.skip < 0) {
          throw new ValidationError('Export skip must be a non-negative integer');
        }
        skip = Math.trunc(options.skip);
      }

      const query = applyQueryModifiers(model.find(mergedFilter), {
        projection: safeProjection,
        sort: options.sort,
        skip,
        limit,
        session: options.session,
        lean: options.lean ?? true,
      });

      return query.exec();
    },

    async scopedAggregate<TDoc = Record<string, unknown>>(
      model: Pick<ScopedModelLike<TDoc>, 'aggregate'>,
      scopeFilter: Record<string, unknown>,
      scopeContext: ResolvedUserScope,
      pipeline: readonly Record<string, unknown>[],
      options: ScopedAggregateExecutionOptions = {},
    ): Promise<Record<string, unknown>[]> {
      const safePipeline = buildScopedAggregationPipeline(
        scopeFilter,
        scopeContext,
        pipeline,
        options,
      );

      let agg = model.aggregate(safePipeline);
      if (options.session !== undefined && typeof agg.session === 'function') {
        agg = agg.session(options.session);
      }
      return agg.exec();
    },

    async validateRelatedRecordScope<TDoc = Record<string, unknown>>(
      input: ValidateRelatedRecordScopeInput<TDoc>,
    ): Promise<TDoc> {
      const { model, id, scopeFilter, resourceName, expectedParentFields, session } = input;

      if (!isStrictObjectId(id) || !Types.ObjectId.isValid(id)) {
        throw new ValidationError(`Invalid ${resourceName} identifier`, [
          {
            field: resourceName,
            message: `${resourceName} ID must be a valid 24-character hex ObjectId`,
          },
        ]);
      }

      const objectId = new Types.ObjectId(id);
      const mergedFilter = mergeScopeFilter(scopeFilter, { _id: objectId });

      const scopedDoc = await applyQueryModifiers(model.findOne(mergedFilter), {
        session,
        lean: true,
      }).exec();

      if (scopedDoc === null || scopedDoc === undefined) {
        const existingDoc = await applyQueryModifiers(model.findOne({ _id: objectId }), {
          projection: '_id isDeleted',
          session,
          lean: true,
        }).exec();

        const existingRecord = existingDoc as Record<string, unknown> | null;
        if (existingRecord !== null && existingRecord['isDeleted'] !== true) {
          throw new ForbiddenError(
            `${resourceName} is outside your authorized data scope`,
            ErrorCode.FORBIDDEN,
          );
        }

        throw new NotFoundError(`${resourceName} not found`);
      }

      const docRecord = scopedDoc as unknown as Record<string, unknown>;
      if (docRecord['isDeleted'] === true) {
        throw new NotFoundError(`${resourceName} not found`);
      }

      if (expectedParentFields !== undefined) {
        for (const [field, expectedValue] of Object.entries(expectedParentFields)) {
          const actualNormalized = normalizeIdForComparison(docRecord[field]);
          const expectedNormalized = normalizeIdForComparison(expectedValue);
          if (actualNormalized !== expectedNormalized) {
            throw new ValidationError(`${resourceName} does not match expected ${field}`, [
              {
                field,
                message: `Related ${resourceName} hierarchy mismatch on ${field}`,
              },
            ]);
          }
        }
      }

      return scopedDoc;
    },
  };
}

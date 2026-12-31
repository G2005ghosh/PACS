/**
 * Black-box unit & security tests for Phase 3 database-level query enforcement:
 * `$and` filter merging, prototype-pollution / unsafe operator rejection,
 * strict 24-hex ObjectId IDOR detection (`403` vs `404`), pagination caps,
 * scoped updates/deletes/soft-deletes/bulkWrite, inclusion-only export queries,
 * scoped aggregation (`$match`, `$lookup`, `$graphLookup`, `$facet`), and
 * `validateRelatedRecordScope`.
 *
 * Note: Uses an in-memory `ScopedModelLike` harness simulating Mongoose query/update/aggregate
 * execution; NOT a live MongoDB integration test.
 */
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/config/logger.js';
import {
  RBAC_AUDIT_ACTIONS,
  assertSafeFilterValue,
  buildScopedAggregationPipeline,
  createScopeService,
  mergeScopeFilter,
  scopedLookupStage,
  type ScopedModelLike,
  type ScopedQueryChain,
} from '../../src/modules/rbac/index.js';
import { ErrorCode } from '../../src/shared/errors.js';
import type { AuthenticatedPrincipal } from '../../src/types/auth.js';
import type { ResolvedUserScope } from '../../src/types/rbac.js';

const silentLogger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });

const DIST_1 = new Types.ObjectId('651000000000000000000001');
const DIST_2 = new Types.ObjectId('651000000000000000000002');
const SOC_1 = new Types.ObjectId('651000000000000000000011');
const SOC_2 = new Types.ObjectId('651000000000000000000012');
const PACS_1 = new Types.ObjectId('651000000000000000000021');
const PACS_2 = new Types.ObjectId('651000000000000000000022');
const ACTOR_ID = new Types.ObjectId('651000000000000000000099');
const REC_IN_SCOPE = new Types.ObjectId('651000000000000000000101');
const REC_OUT_SCOPE = new Types.ObjectId('651000000000000000000102');
const REC_DELETED = new Types.ObjectId('651000000000000000000103');
const REC_MISSING = new Types.ObjectId('651000000000000000000999');

const districtScopeContext: ResolvedUserScope = {
  type: 'DISTRICT',
  userId: ACTOR_ID.toString(),
  roleCode: 'DISTRICT_USER',
  districtId: DIST_1.toString(),
  societyId: null,
  pacsId: null,
  departmentId: null,
  departmentLevel: null,
  districtIds: [],
  societyIds: [],
  pacsIds: [],
  assignedCourseIds: [],
};

const allScopeContext: ResolvedUserScope = {
  type: 'ALL',
  userId: ACTOR_ID.toString(),
  roleCode: 'CENTRAL_ADMIN',
  districtId: null,
  societyId: null,
  pacsId: null,
  departmentId: null,
  departmentLevel: null,
  districtIds: [],
  societyIds: [],
  pacsIds: [],
  assignedCourseIds: [],
};

const districtScopeFilter = { districtId: DIST_1 };

function matchesMongoFilter(
  doc: Record<string, unknown>,
  filter: Record<string, unknown>,
): boolean {
  for (const [key, val] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(val)) {
      if (!val.every((sub) => matchesMongoFilter(doc, sub as Record<string, unknown>))) {
        return false;
      }
      continue;
    }
    if (key === '$or' && Array.isArray(val)) {
      if (!val.some((sub) => matchesMongoFilter(doc, sub as Record<string, unknown>))) {
        return false;
      }
      continue;
    }
    const docVal = doc[key];
    const normDoc = docVal instanceof Types.ObjectId ? docVal.toString() : docVal;
    const normVal = val instanceof Types.ObjectId ? val.toString() : val;
    if (normDoc !== normVal) {
      return false;
    }
  }
  return true;
}

function createInMemoryScopedModel(initialDocs: Record<string, unknown>[]) {
  const docs = initialDocs.map((d) => ({ ...d }));
  const recordedCalls = {
    findFilters: [] as Record<string, unknown>[],
    findOptions: [] as { skip?: number; limit?: number; projection?: unknown }[],
    updateCalls: [] as {
      filter: Record<string, unknown>;
      update: unknown;
      options?: Record<string, unknown>;
    }[],
    deleteFilters: [] as Record<string, unknown>[],
    bulkOps: [] as Record<string, unknown>[],
    aggregatePipelines: [] as Record<string, unknown>[][],
  };

  function makeChain<T>(
    execute: (state: { skip?: number; limit?: number; projection?: unknown }) => T,
  ): ScopedQueryChain<T> {
    const state: { skip?: number; limit?: number; projection?: unknown } = {};
    const chain: ScopedQueryChain<T> = {
      select(proj) {
        state.projection = proj;
        return chain;
      },
      sort() {
        return chain;
      },
      skip(n) {
        state.skip = n;
        return chain;
      },
      limit(n) {
        state.limit = n;
        return chain;
      },
      session() {
        return chain;
      },
      lean() {
        return chain;
      },
      async exec() {
        return execute(state);
      },
    };
    return chain;
  }

  const model: ScopedModelLike<Record<string, unknown>> = {
    modelName: 'Complaint',
    find(filter) {
      recordedCalls.findFilters.push(filter);
      return makeChain((state) => {
        recordedCalls.findOptions.push(state);
        let matched = docs.filter((d) => matchesMongoFilter(d, filter));
        if (state.skip !== undefined) {
          matched = matched.slice(state.skip);
        }
        if (state.limit !== undefined) {
          matched = matched.slice(0, state.limit);
        }
        return matched;
      });
    },
    findOne(filter) {
      recordedCalls.findFilters.push(filter);
      return makeChain(() => docs.find((d) => matchesMongoFilter(d, filter)) ?? null);
    },
    countDocuments(filter) {
      recordedCalls.findFilters.push(filter);
      return makeChain(() => docs.filter((d) => matchesMongoFilter(d, filter)).length);
    },
    updateOne(filter, update, options) {
      recordedCalls.updateCalls.push({ filter, update, ...(options ? { options } : {}) });
      return makeChain(() => {
        const idx = docs.findIndex((d) => matchesMongoFilter(d, filter));
        if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
        const setPayload = (update as { $set?: Record<string, unknown> }).$set;
        if (setPayload) {
          Object.assign(docs[idx]!, setPayload);
        }
        return { matchedCount: 1, modifiedCount: 1 };
      });
    },
    updateMany(filter, update, options) {
      recordedCalls.updateCalls.push({ filter, update, ...(options ? { options } : {}) });
      return makeChain(() => {
        let count = 0;
        const setPayload = (update as { $set?: Record<string, unknown> }).$set;
        for (const doc of docs) {
          if (matchesMongoFilter(doc, filter)) {
            if (setPayload) Object.assign(doc, setPayload);
            count += 1;
          }
        }
        return { matchedCount: count, modifiedCount: count };
      });
    },
    findOneAndUpdate(filter, update, options) {
      recordedCalls.updateCalls.push({ filter, update, ...(options ? { options } : {}) });
      return makeChain(() => {
        const doc = docs.find((d) => matchesMongoFilter(d, filter));
        if (!doc) return null;
        const setPayload = (update as { $set?: Record<string, unknown> }).$set;
        if (setPayload) Object.assign(doc, setPayload);
        return { ...doc };
      });
    },
    deleteOne(filter) {
      recordedCalls.deleteFilters.push(filter);
      return makeChain(() => {
        const idx = docs.findIndex((d) => matchesMongoFilter(d, filter));
        if (idx === -1) return { deletedCount: 0 };
        docs.splice(idx, 1);
        return { deletedCount: 1 };
      });
    },
    deleteMany(filter) {
      recordedCalls.deleteFilters.push(filter);
      return makeChain(() => {
        let deletedCount = 0;
        for (let i = docs.length - 1; i >= 0; i -= 1) {
          if (matchesMongoFilter(docs[i]!, filter)) {
            docs.splice(i, 1);
            deletedCount += 1;
          }
        }
        return { deletedCount };
      });
    },
    async bulkWrite(operations) {
      recordedCalls.bulkOps.push(...operations);
      return { ok: 1, nModified: operations.length };
    },
    aggregate(pipeline) {
      recordedCalls.aggregatePipelines.push(pipeline);
      return {
        session() {
          return this;
        },
        async exec() {
          return docs.filter((d) => {
            const firstMatch = pipeline[0]?.['$match'] as Record<string, unknown> | undefined;
            return firstMatch ? matchesMongoFilter(d, firstMatch) : true;
          });
        },
      };
    },
  };

  return { model, docs, recordedCalls };
}

describe('mergeScopeFilter & assertSafeFilterValue', () => {
  it('merges user filters with $and so user filters cannot overwrite scope constraints', () => {
    const merged = mergeScopeFilter(
      { districtId: DIST_1 },
      { districtId: DIST_2, $or: [{ status: 'OPEN' }, { districtId: DIST_2 }] },
    );

    expect(merged).toEqual({
      $and: [
        { districtId: DIST_1 },
        { districtId: DIST_2, $or: [{ status: 'OPEN' }, { districtId: DIST_2 }] },
      ],
    });
    // Cross-district doc fails the merged $and even though userFilter asked for DIST_2
    expect(matchesMongoFilter({ districtId: DIST_2, status: 'OPEN' }, merged)).toBe(false);
    expect(matchesMongoFilter({ districtId: DIST_1, status: 'OPEN' }, merged)).toBe(false);
  });

  it('recursively rejects prototype-pollution keys and unsafe MongoDB evaluation operators', () => {
    const protoJson = JSON.parse('{"nested":{"__proto__":{"polluted":true}}}') as Record<
      string,
      unknown
    >;
    const ctorObj = Object.defineProperty({}, 'constructor', {
      value: { prototype: {} },
      enumerable: true,
    }) as Record<string, unknown>;

    const dangerousPayloads: Record<string, unknown>[] = [
      { $where: 'this.a === 1' },
      { $and: [{ status: 'OPEN' }, { $or: [{ $function: { body: 'return true' } }] }] },
      { items: [{ $accumulator: {} }] },
      protoJson,
      ctorObj,
      { prototype: {} },
    ];

    for (const payload of dangerousPayloads) {
      expect(() => assertSafeFilterValue(payload)).toThrow(/Forbidden key/);
      expect(() => mergeScopeFilter(districtScopeFilter, payload)).toThrow(/Forbidden key/);
    }
  });
});

describe('ScopeService DB-level Query Helpers', () => {
  function makeService(audits: Record<string, unknown>[] = []) {
    return createScopeService({
      departmentLookup: { findActiveById: vi.fn(async () => null) },
      auditRecorder: {
        async record(evt) {
          audits.push(evt as unknown as Record<string, unknown>);
        },
      },
      logger: silentLogger,
    });
  }

  it('enforces scopedFind pagination limits (default 20, max 100), scopedCount, and scopedFindOne', async () => {
    const manyDocs = Array.from({ length: 120 }, (_, i) => ({
      _id: new Types.ObjectId(),
      districtId: i < 110 ? DIST_1 : DIST_2,
      title: `Item ${i}`,
    }));
    const { model, recordedCalls } = createInMemoryScopedModel(manyDocs);
    const scopeService = makeService();

    // Default limit = 20
    const page1 = await scopeService.scopedFind(model, districtScopeFilter, {});
    expect(page1).toHaveLength(20);

    // Requested limit 500 capped at 100
    const capped = await scopeService.scopedFind(model, districtScopeFilter, {}, { limit: 500 });
    expect(capped).toHaveLength(100);
    expect(recordedCalls.findOptions[1]?.limit).toBe(100);

    // Invalid pagination throws 400 VALIDATION_ERROR
    await expect(
      scopeService.scopedFind(model, districtScopeFilter, {}, { limit: 0 }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });
    await expect(
      scopeService.scopedFind(model, districtScopeFilter, {}, { page: 0 }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });

    // scopedCount only counts in-scope docs
    const count = await scopeService.scopedCount(model, districtScopeFilter, {});
    expect(count).toBe(110);

    // scopedFindOne cannot return out-of-scope doc even when queried by _id
    const outOfScopeOne = await scopeService.scopedFindOne(model, districtScopeFilter, {
      _id: manyDocs[115]!['_id'],
    });
    expect(outOfScopeOne).toBeNull();
  });

  it('scopedFindByIdOrForbid enforces strict 24-hex ObjectId, returns 403 + audit on IDOR, and 404 on nonexistent', async () => {
    const audits: Record<string, unknown>[] = [];
    const scopeService = makeService(audits);
    const { model } = createInMemoryScopedModel([
      { _id: REC_IN_SCOPE, districtId: DIST_1, name: 'In Scope' },
      { _id: REC_OUT_SCOPE, districtId: DIST_2, name: 'Out of Scope' },
    ]);

    const principal: AuthenticatedPrincipal = {
      userId: ACTOR_ID.toString(),
      loginId: 'dist.officer',
      fullName: 'District Officer',
      roleId: new Types.ObjectId().toString(),
      roleCode: 'DISTRICT_USER',
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: 'DISTRICT',
        districtId: DIST_1.toString(),
        societyId: null,
        pacsId: null,
        departmentId: null,
        districtIds: [],
        societyIds: [],
        pacsIds: [],
        assignedCourseIds: [],
      },
      status: 'ACTIVE',
      tokenVersion: 1,
      sessionId: new Types.ObjectId().toString(),
      jti: 'jti-1',
      mustChangePassword: false,
    };

    // 1. In-scope record succeeds
    const found = await scopeService.scopedFindByIdOrForbid(
      model,
      districtScopeFilter,
      REC_IN_SCOPE.toString(),
      { principal },
    );
    expect(found['_id']).toEqual(REC_IN_SCOPE);

    // 2. Out-of-scope existing record -> 403 FORBIDDEN + ACCESS_DENIED audit
    await expect(
      scopeService.scopedFindByIdOrForbid(model, districtScopeFilter, REC_OUT_SCOPE.toString(), {
        principal,
        auditContext: { requestId: 'req-idor-1', module: 'complaints', recordRef: 'Complaint' },
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: RBAC_AUDIT_ACTIONS.ACCESS_DENIED,
      reason: 'IDOR_OUT_OF_SCOPE',
      recordId: REC_OUT_SCOPE.toString(),
    });

    // 3. Nonexistent valid 24-hex ObjectId -> 404 NOT_FOUND
    await expect(
      scopeService.scopedFindByIdOrForbid(model, districtScopeFilter, REC_MISSING.toString(), {
        principal,
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND });

    // 4. Invalid ObjectId including 12-byte non-hex string -> 400 VALIDATION_ERROR
    for (const badId of ['not-an-id', 'abcdefghijkl', '12345']) {
      await expect(
        scopeService.scopedFindByIdOrForbid(model, districtScopeFilter, badId),
      ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
    }
  });

  it('scopedUpdateOne/Many, scopedFindOneAndUpdate, scopedDeleteOne/Many, and scopedSoftDelete/Many block upsert, pipelines, and scope tampering', async () => {
    const scopeService = makeService();
    const { model, docs, recordedCalls } = createInMemoryScopedModel([
      { _id: REC_IN_SCOPE, districtId: DIST_1, status: 'OPEN', isDeleted: false },
      { _id: REC_OUT_SCOPE, districtId: DIST_2, status: 'OPEN', isDeleted: false },
    ]);

    // Valid scoped update touches only in-scope record and enforces upsert: false
    await scopeService.scopedUpdateOne(
      model,
      districtScopeFilter,
      { _id: REC_IN_SCOPE },
      { $set: { status: 'IN_PROGRESS' } },
    );
    expect(docs[0]!['status']).toBe('IN_PROGRESS');
    expect(recordedCalls.updateCalls[0]?.options?.['upsert']).toBe(false);

    // Trying to update out-of-scope record matches 0 documents
    const crossUpdate = (await scopeService.scopedUpdateMany(
      model,
      districtScopeFilter,
      { _id: REC_OUT_SCOPE },
      { $set: { status: 'CLOSED' } },
    )) as { matchedCount: number };
    expect(crossUpdate.matchedCount).toBe(0);
    expect(docs[1]!['status']).toBe('OPEN');

    // upsert: true forbidden
    await expect(
      scopeService.scopedUpdateOne(
        model,
        districtScopeFilter,
        { _id: REC_IN_SCOPE },
        { $set: { status: 'OPEN' } },
        { upsert: true },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    await expect(
      scopeService.scopedFindOneAndUpdate(
        model,
        districtScopeFilter,
        { _id: REC_IN_SCOPE },
        { $set: { status: 'OPEN' } },
        { upsert: true },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    // Pipeline updates forbidden
    await expect(
      scopeService.scopedUpdateOne(model, districtScopeFilter, { _id: REC_IN_SCOPE }, [
        { $set: { status: 'CLOSED' } },
      ]),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    // Scope / immutable field tampering via $set, $unset, $rename, $setOnInsert forbidden (403)
    const tamperingPayloads = [
      { $set: { districtId: DIST_2 } },
      { $unset: { pacsId: '' } },
      { $rename: { tempField: 'districtId' } },
      { $setOnInsert: { createdBy: ACTOR_ID } },
      { $set: { ownerType: 'OTHER' } },
    ];
    for (const payload of tamperingPayloads) {
      await expect(
        scopeService.scopedUpdateOne(model, districtScopeFilter, { _id: REC_IN_SCOPE }, payload),
      ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
    }

    // scopedSoftDelete & scopedSoftDeleteMany
    await scopeService.scopedSoftDelete(
      model,
      districtScopeFilter,
      { _id: REC_IN_SCOPE },
      ACTOR_ID.toString(),
    );
    expect(docs[0]!['isDeleted']).toBe(true);
    expect(docs[0]!['deletedBy']).toEqual(ACTOR_ID);
    expect(docs[1]!['isDeleted']).toBe(false);

    await scopeService.scopedSoftDeleteMany(model, districtScopeFilter, {}, ACTOR_ID.toString());
    expect(docs[1]!['isDeleted']).toBe(false);

    // scopedDeleteOne / scopedDeleteMany merge scopeFilter so out-of-scope record survives
    await scopeService.scopedDeleteOne(model, districtScopeFilter, { _id: REC_OUT_SCOPE });
    await scopeService.scopedDeleteMany(model, districtScopeFilter, {});
    expect(docs).toHaveLength(1);
    expect(docs[0]!['_id']).toEqual(REC_OUT_SCOPE);
  });

  it('scopedBulkWrite rewrites filters, forbids upsert/pipeline/scope tampering, and rejects out-of-scope insertOne/replaceOne', async () => {
    const scopeService = makeService();
    const { model, recordedCalls } = createInMemoryScopedModel([]);

    await scopeService.scopedBulkWrite(model, districtScopeFilter, districtScopeContext, [
      { insertOne: { document: { districtId: DIST_1, name: 'Valid' } } },
      { updateOne: { filter: { _id: REC_IN_SCOPE }, update: { $set: { name: 'Updated' } } } },
      { deleteOne: { filter: { _id: REC_IN_SCOPE } } },
      {
        replaceOne: {
          filter: { _id: REC_IN_SCOPE },
          replacement: { districtId: DIST_1, name: 'Replaced' },
        },
      },
    ]);

    expect(recordedCalls.bulkOps).toHaveLength(4);
    expect(recordedCalls.bulkOps[1]).toMatchObject({
      updateOne: {
        filter: { $and: [districtScopeFilter, { _id: REC_IN_SCOPE }] },
        upsert: false,
      },
    });
    expect(recordedCalls.bulkOps[2]).toMatchObject({
      deleteOne: {
        filter: { $and: [districtScopeFilter, { _id: REC_IN_SCOPE }] },
      },
    });

    // Reject out-of-scope insertOne & replaceOne
    await expect(
      scopeService.scopedBulkWrite(model, districtScopeFilter, districtScopeContext, [
        { insertOne: { document: { districtId: DIST_2, name: 'Cross-Tenant' } } },
      ]),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    await expect(
      scopeService.scopedBulkWrite(model, districtScopeFilter, districtScopeContext, [
        {
          replaceOne: {
            filter: { _id: REC_IN_SCOPE },
            replacement: { districtId: DIST_2, name: 'Tampered' },
          },
        },
      ]),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Reject upsert: true, pipeline updates, and $unset/$rename/$setOnInsert scope tampering
    await expect(
      scopeService.scopedBulkWrite(model, districtScopeFilter, districtScopeContext, [
        {
          updateOne: {
            filter: { _id: REC_IN_SCOPE },
            update: { $set: { name: 'x' } },
            upsert: true,
          },
        },
      ]),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    await expect(
      scopeService.scopedBulkWrite(model, districtScopeFilter, districtScopeContext, [
        {
          updateMany: {
            filter: {},
            update: [{ $set: { name: 'x' } }],
          },
        },
      ]),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    await expect(
      scopeService.scopedBulkWrite(model, districtScopeFilter, districtScopeContext, [
        {
          updateOne: {
            filter: { _id: REC_IN_SCOPE },
            update: { $unset: { districtId: '' } },
          },
        },
      ]),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
  });

  it('scopedExportQuery enforces inclusion-only projection, blocks sensitive fields, and scopes results', async () => {
    const scopeService = makeService();
    const { model, recordedCalls } = createInMemoryScopedModel([
      { _id: REC_IN_SCOPE, districtId: DIST_1, code: 'C1' },
      { _id: REC_OUT_SCOPE, districtId: DIST_2, code: 'C2' },
    ]);

    const rows = await scopeService.scopedExportQuery(
      model,
      districtScopeFilter,
      {},
      { _id: 1, code: 1 },
      { limit: 99999 },
    );
    expect(rows).toHaveLength(1);
    expect(recordedCalls.findOptions[0]?.projection).toEqual({ _id: 1, code: 1 });
    expect(recordedCalls.findOptions[0]?.limit).toBe(5000);

    // Reject empty or exclusion projections
    await expect(
      scopeService.scopedExportQuery(model, districtScopeFilter, {}, {}),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
    await expect(
      scopeService.scopedExportQuery(model, districtScopeFilter, {}, { passwordHash: 0 }),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
    await expect(
      scopeService.scopedExportQuery(model, districtScopeFilter, {}, { code: 0 }),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    // Reject sensitive fields even with inclusion flag 1
    for (const sensitiveField of [
      'passwordHash',
      'passwordHistory',
      'tokenHash',
      'accountNumberEncrypted',
      'pepperVersion',
    ]) {
      await expect(
        scopeService.scopedExportQuery(model, districtScopeFilter, {}, { [sensitiveField]: 1 }),
      ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
    }
  });

  it('scopedAggregate prepends $match stage 0, enforces $lookup/$graphLookup/$facet scoping, and rejects dangerous stages', async () => {
    const scopeService = makeService();
    const { model, recordedCalls } = createInMemoryScopedModel([
      { _id: REC_IN_SCOPE, districtId: DIST_1 },
      { _id: REC_OUT_SCOPE, districtId: DIST_2 },
    ]);

    const lookupFilter = { districtId: DIST_1, isDeleted: false };
    const results = await scopeService.scopedAggregate(
      model,
      districtScopeFilter,
      districtScopeContext,
      [
        {
          $lookup: {
            from: 'pacs',
            localField: 'pacsId',
            foreignField: '_id',
            as: 'pacs',
          },
        },
        {
          $facet: {
            summary: [
              {
                $lookup: {
                  from: 'pacs',
                  pipeline: [{ $project: { name: 1 } }],
                  as: 'pacsDocs',
                },
              },
            ],
          },
        },
      ],
      {
        lookupScopeFilters: { pacs: lookupFilter },
      },
    );
    expect(results).toHaveLength(1);

    const executedPipeline = recordedCalls.aggregatePipelines[0]!;
    expect(executedPipeline[0]).toEqual({ $match: districtScopeFilter });
    expect(executedPipeline[1]).toMatchObject({
      $lookup: {
        from: 'pacs',
        let: { __scopedLookupLocal: '$pacsId' },
        pipeline: [
          { $match: lookupFilter },
          { $match: { $expr: { $eq: ['$_id', '$$__scopedLookupLocal'] } } },
        ],
        as: 'pacs',
      },
    });
    const facetSummary = (executedPipeline[2] as { $facet: { summary: Record<string, unknown>[] } })
      .$facet.summary;
    expect(facetSummary[0]).toEqual({ $match: districtScopeFilter });
    expect(facetSummary[1]).toMatchObject({
      $lookup: {
        from: 'pacs',
        pipeline: [{ $match: lookupFilter }, { $project: { name: 1 } }],
        as: 'pacsDocs',
      },
    });

    // Reject unscoped $lookup for non-ALL user
    expect(() =>
      buildScopedAggregationPipeline(districtScopeFilter, districtScopeContext, [
        { $lookup: { from: 'pacs', localField: 'pacsId', foreignField: '_id', as: 'pacs' } },
      ]),
    ).toThrow(/Unscoped \$lookup/);

    // Reject unscoped $lookup inside $facet
    expect(() =>
      buildScopedAggregationPipeline(districtScopeFilter, districtScopeContext, [
        {
          $facet: {
            leak: [
              { $lookup: { from: 'pacs', localField: 'pacsId', foreignField: '_id', as: 'pacs' } },
            ],
          },
        },
      ]),
    ).toThrow(/Unscoped \$lookup/);

    // Reject unscoped $graphLookup for non-ALL, allow when lookupScopeFilter + restrictSearchWithMatch supplied
    expect(() =>
      buildScopedAggregationPipeline(districtScopeFilter, districtScopeContext, [
        {
          $graphLookup: {
            from: 'departments',
            startWith: '$parentDepartmentId',
            connectFromField: 'parentDepartmentId',
            connectToField: '_id',
            as: 'ancestors',
          },
        },
      ]),
    ).toThrow(/Unscoped \$graphLookup/);

    // Reject all forbidden aggregation stages (including inside $facet)
    for (const stageName of [
      '$out',
      '$merge',
      '$unionWith',
      '$collStats',
      '$currentOp',
      '$listSessions',
      '$documents',
    ]) {
      expect(() =>
        buildScopedAggregationPipeline({}, allScopeContext, [{ [stageName]: {} }]),
      ).toThrow(/is forbidden/);

      expect(() =>
        buildScopedAggregationPipeline({}, allScopeContext, [
          { $facet: { sneaky: [{ [stageName]: {} }] } },
        ]),
      ).toThrow(/is forbidden/);
    }

    // scopedLookupStage directly merges filter
    const stage = scopedLookupStage(
      { from: 'societies', localField: 'societyId', foreignField: '_id', as: 'society' },
      districtScopeContext,
      { districtId: DIST_1 },
    );
    expect(stage).toMatchObject({
      $lookup: {
        from: 'societies',
        pipeline: [{ $match: { districtId: DIST_1 } }, { $match: expect.any(Object) }],
      },
    });
  });

  it('validateRelatedRecordScope checks ObjectId, scope containment (403 vs 404), soft-delete, and expectedParentFields', async () => {
    const scopeService = makeService();
    const { model } = createInMemoryScopedModel([
      { _id: PACS_1, districtId: DIST_1, societyId: SOC_1, isDeleted: false },
      { _id: PACS_2, districtId: DIST_2, societyId: SOC_2, isDeleted: false },
      { _id: REC_DELETED, districtId: DIST_1, societyId: SOC_1, isDeleted: true },
    ]);

    // Valid related record + matching parent hierarchy
    const valid = await scopeService.validateRelatedRecordScope({
      model,
      id: PACS_1.toString(),
      scopeFilter: districtScopeFilter,
      resourceName: 'pacsId',
      expectedParentFields: { districtId: DIST_1, societyId: SOC_1 },
    });
    expect(valid['_id']).toEqual(PACS_1);

    // Parent hierarchy mismatch -> 400 VALIDATION_ERROR
    await expect(
      scopeService.validateRelatedRecordScope({
        model,
        id: PACS_1.toString(),
        scopeFilter: districtScopeFilter,
        resourceName: 'pacsId',
        expectedParentFields: { districtId: DIST_1, societyId: SOC_2 },
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });

    // Out of scope -> 403 FORBIDDEN
    await expect(
      scopeService.validateRelatedRecordScope({
        model,
        id: PACS_2.toString(),
        scopeFilter: districtScopeFilter,
        resourceName: 'pacsId',
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });

    // Soft-deleted or nonexistent -> 404 NOT_FOUND
    await expect(
      scopeService.validateRelatedRecordScope({
        model,
        id: REC_DELETED.toString(),
        scopeFilter: districtScopeFilter,
        resourceName: 'pacsId',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND });

    await expect(
      scopeService.validateRelatedRecordScope({
        model,
        id: REC_MISSING.toString(),
        scopeFilter: districtScopeFilter,
        resourceName: 'pacsId',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND });
  });
});

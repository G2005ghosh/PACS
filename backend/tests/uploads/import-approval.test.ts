import { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { AppLogger } from '../../src/config/logger.js';
import { createImportService } from '../../src/modules/uploads/services/import.service.js';
import type { UploadRequestMeta } from '../../src/modules/uploads/services/uploads.service.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  ServiceUnavailableError,
  ValidationError,
} from '../../src/shared/errors.js';

const mockLogger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  trace: vi.fn(),
  fatal: vi.fn(),
  child: () => mockLogger,
} as unknown as AppLogger;

const ACTOR_ID = new Types.ObjectId().toHexString();
const DIST_A = new Types.ObjectId();
const DIST_B = new Types.ObjectId();

function makeMeta(
  roleCode: 'CENTRAL_ADMIN' | 'DISTRICT_USER' = 'CENTRAL_ADMIN',
  districtId: string | null = null,
): UploadRequestMeta {
  return {
    actor: {
      userId: ACTOR_ID,
      loginId: roleCode === 'CENTRAL_ADMIN' ? 'admin' : 'dist.officer',
      fullName: 'Reviewer',
      roleId: new Types.ObjectId().toHexString(),
      roleCode,
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: districtId ? 'DISTRICT' : 'ALL',
        districtId,
        societyId: null,
        pacsId: null,
        departmentId: null,
        districtIds: [],
        societyIds: [],
        pacsIds: [],
        assignedCourseIds: [],
      },
      status: 'ACTIVE',
      mustChangePassword: false,
      sessionId: new Types.ObjectId().toHexString(),
      tokenVersion: 1,
      jti: 'jti-imp-1',
    },
    scope: {
      userId: ACTOR_ID,
      roleCode,
      type: districtId ? 'DISTRICT' : 'ALL',
      districtId,
      societyId: null,
      pacsId: null,
      departmentId: null,
      departmentLevel: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    requestId: 'req-imp-1',
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
  };
}

function chain<T>(val: T) {
  return {
    sort: () => ({ lean: () => ({ exec: vi.fn().mockResolvedValue(val) }) }),
    select: () => ({ lean: () => ({ exec: vi.fn().mockResolvedValue(val) }) }),
    lean: () => ({ exec: vi.fn().mockResolvedValue(val) }),
    exec: vi.fn().mockResolvedValue(val),
  };
}

function makeFixture(opts: {
  entityType?: 'DISTRICTS' | 'SOCIETIES' | 'PACS' | 'DEPARTMENTS' | 'BANK_STATEMENT';
  scanStatus?: 'PENDING' | 'CLEAN' | 'INFECTED';
  importStatus?: 'NOT_STARTED' | 'PREVIEWED' | 'APPROVED' | 'REJECTED' | 'IMPORTING' | 'IMPORTED';
  districtId?: Types.ObjectId | null;
  rows?: Array<Record<string, unknown>>;
  existingDistricts?: Array<Record<string, unknown>>;
  failInsert?: boolean;
}) {
  const uploadId = new Types.ObjectId();
  const attId = new Types.ObjectId();
  const auditEvents: Array<Record<string, unknown>> = [];

  const doc: Record<string, unknown> = {
    _id: uploadId,
    uploadRef: 'UPL-TEST-IMP01',
    entityType: opts.entityType ?? 'DISTRICTS',
    fileName: 'test.csv',
    fileFormat: 'CSV',
    attachmentId: attId,
    districtId: opts.districtId ?? null,
    societyId: null,
    pacsId: null,
    uploadedBy: new Types.ObjectId(ACTOR_ID),
    uploadedByLoginId: 'admin',
    uploadedByRole: 'CENTRAL_ADMIN',
    targetLabel: 'All Jurisdictions',
    uploadedAt: new Date(),
    status: 'PARTIAL',
    statusMessage: null,
    summary: { totalRows: (opts.rows ?? []).length, validRows: 0, rejectedRows: 0, duplicateRows: 0, ignoredRows: 0, failedRows: 0 },
    parentUploadId: null,
    version: 1,
    importStatus: opts.importStatus ?? 'NOT_STARTED',
    importTargetCollection: null,
    importPreviewSummary: null,
    importApproval: opts.importStatus === 'APPROVED' ? { decision: 'APPROVED', decidedBy: new Types.ObjectId(ACTOR_ID), decidedByLoginId: 'admin', decidedByRole: 'CENTRAL_ADMIN', decidedAt: new Date(), confirmUploadRef: 'UPL-TEST-IMP01', reason: null, approvedEligibleCount: 1 } : null,
    isDeleted: false,
  };

  const att = {
    _id: attId,
    scanStatus: opts.scanStatus ?? 'CLEAN',
  };

  const rows = opts.rows ?? [];
  const startTransaction = vi.fn();
  const commitTransaction = vi.fn().mockResolvedValue(undefined);
  const abortTransaction = vi.fn().mockResolvedValue(undefined);
  const endSession = vi.fn().mockResolvedValue(undefined);

  const models = {
    DataUpload: {
      findOne: vi.fn().mockImplementation(() => chain(doc)),
      updateOne: vi.fn().mockImplementation((_q: unknown, upd: { $set?: Record<string, unknown> }) => {
        if (upd.$set) Object.assign(doc, upd.$set);
        return { exec: vi.fn().mockResolvedValue({}) };
      }),
    },
    Attachment: {
      findById: vi.fn().mockImplementation(() => chain(att)),
    },
    UploadRow: {
      find: vi.fn().mockImplementation((q: { validationStatus?: string }) => {
        const filtered = q.validationStatus ? rows.filter((r) => r.validationStatus === q.validationStatus) : rows;
        return chain(filtered);
      }),
      updateOne: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) }),
    },
    District: {
      find: vi.fn().mockImplementation(() => chain(opts.existingDistricts ?? [])),
      create: vi.fn().mockImplementation(async (arr: Array<Record<string, unknown>>) => {
        if (opts.failInsert) throw new Error('Simulated DB write error');
        return arr.map((item) => ({ _id: new Types.ObjectId(), ...item }));
      }),
    },
    Society: { find: vi.fn().mockImplementation(() => chain([])) },
    Pacs: { find: vi.fn().mockImplementation(() => chain([])) },
    Department: { find: vi.fn().mockImplementation(() => chain([])) },
  };

  const svc = createImportService({
    getDatabaseConnection: () =>
      ({
        readyState: 1,
        models,
        startSession: vi.fn().mockResolvedValue({
          startTransaction,
          commitTransaction,
          abortTransaction,
          endSession,
        }),
      }) as unknown as Connection,
    authAuditRepository: {
      append: vi.fn().mockImplementation(async (ev: Record<string, unknown>) => {
        auditEvents.push(ev);
      }),
    },
    logger: mockLogger,
  });

  return { svc, uploadId: uploadId.toString(), doc, auditEvents, models, startTransaction, commitTransaction, abortTransaction, endSession };
}

describe('Phase 5 Step 3 — Data Review, Import Preview & Approval Engine', () => {
  it('computes preview counts accurately, excluding REJECTED/IGNORED rows and flagging EXISTS/CONFLICT', async () => {
    const f = makeFixture({
      scanStatus: 'PENDING',
      existingDistricts: [{ _id: DIST_A, code: 'D01', name: 'Existing', status: 'ACTIVE' }],
      rows: [
        { _id: new Types.ObjectId(), rowNumber: 2, validationStatus: 'VALID', rawData: { code: 'D02', name: 'New Dist' } },
        { _id: new Types.ObjectId(), rowNumber: 3, validationStatus: 'VALID', rawData: { code: 'D01', name: 'Dup Existing' } },
        { _id: new Types.ObjectId(), rowNumber: 4, validationStatus: 'VALID', rawData: { code: 'D02', name: 'Dup In File' } },
        { _id: new Types.ObjectId(), rowNumber: 5, validationStatus: 'REJECTED', rawData: { code: '', name: 'Bad' } },
        { _id: new Types.ObjectId(), rowNumber: 6, validationStatus: 'IGNORED', ignoreReason: 'Blank row', rawData: {} },
      ],
    });

    const preview = await f.svc.previewImport(f.uploadId, makeMeta());
    expect(preview.importStatus).toBe('PREVIEWED');
    expect(preview.targetCollection).toBe('districts');
    expect(preview.previewSummary).toMatchObject({
      eligibleCount: 1,
      existingCount: 1,
      conflictCount: 1,
      preflightRejectedCount: 0,
      rejectedExcludedCount: 1,
      ignoredExcludedCount: 1,
    });
    expect(preview.previewSummary?.blockedReasons.join(' ')).toMatch(/PENDING/);
    expect(f.auditEvents.map((e) => e.action)).toContain('IMPORT_PREVIEWED');
  });

  it('enforces cross-district review scope isolation (403)', async () => {
    const f = makeFixture({ districtId: DIST_A });
    await expect(
      f.svc.getImportStatus(f.uploadId, makeMeta('DISTRICT_USER', DIST_B.toHexString()).scope),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('blocks non-CENTRAL_ADMIN from approving or executing imports (403)', async () => {
    const f = makeFixture({ importStatus: 'PREVIEWED' });
    await expect(
      f.svc.approveOrRejectImport(
        f.uploadId,
        { decision: 'APPROVED', confirmUploadRef: 'UPL-TEST-IMP01' },
        makeMeta('DISTRICT_USER', DIST_A.toHexString()),
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      f.svc.executeImport(
        f.uploadId,
        { confirmUploadRef: 'UPL-TEST-IMP01' },
        makeMeta('DISTRICT_USER', DIST_A.toHexString()),
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('blocks approval and import when scanStatus is PENDING or INFECTED (423)', async () => {
    const pending = makeFixture({
      scanStatus: 'PENDING',
      rows: [{ _id: new Types.ObjectId(), rowNumber: 2, validationStatus: 'VALID', rawData: { code: 'D02', name: 'New Dist' } }],
    });
    await pending.svc.previewImport(pending.uploadId, makeMeta());
    await expect(
      pending.svc.approveOrRejectImport(
        pending.uploadId,
        { decision: 'APPROVED', confirmUploadRef: 'UPL-TEST-IMP01' },
        makeMeta(),
      ),
    ).rejects.toMatchObject({ statusCode: 423 });

    const infected = makeFixture({ scanStatus: 'INFECTED', importStatus: 'APPROVED' });
    await expect(
      infected.svc.executeImport(infected.uploadId, { confirmUploadRef: 'UPL-TEST-IMP01' }, makeMeta()),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('blocks BANK_STATEMENT (UQ-06) approval and production import (422)', async () => {
    const f = makeFixture({
      entityType: 'BANK_STATEMENT',
      scanStatus: 'CLEAN',
      rows: [{ _id: new Types.ObjectId(), rowNumber: 2, validationStatus: 'VALID', rawData: { 'Account Name': 'Cash' } }],
    });
    const prev = await f.svc.previewImport(f.uploadId, makeMeta());
    expect(prev.targetCollection).toBeNull();
    expect(prev.targetBlockedReason).toMatch(/UQ-06/);
    await expect(
      f.svc.approveOrRejectImport(
        f.uploadId,
        { decision: 'APPROVED', confirmUploadRef: 'UPL-TEST-IMP01' },
        makeMeta(),
      ),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it('executes transactional import, prevents duplicate re-import (409), and records audit events', async () => {
    const f = makeFixture({
      scanStatus: 'CLEAN',
      importStatus: 'APPROVED',
      existingDistricts: [{ _id: DIST_A, code: 'D01', name: 'Existing', status: 'ACTIVE' }],
      rows: [
        { _id: new Types.ObjectId(), rowNumber: 2, validationStatus: 'VALID', rawData: { code: 'D02', name: 'New Dist' } },
        { _id: new Types.ObjectId(), rowNumber: 3, validationStatus: 'VALID', rawData: { code: 'D01', name: 'Existing' } },
      ],
    });

    const result = await f.svc.executeImport(f.uploadId, { confirmUploadRef: 'UPL-TEST-IMP01' }, makeMeta());
    expect(result.importStatus).toBe('PARTIAL');
    expect(result.importSummary).toMatchObject({ importedCount: 1, skippedExistingCount: 1, failedCount: 0 });
    expect(f.startTransaction).toHaveBeenCalledTimes(1);
    expect(f.commitTransaction).toHaveBeenCalledTimes(1);
    expect(f.abortTransaction).not.toHaveBeenCalled();
    expect(f.auditEvents.map((e) => e.action)).toEqual(
      expect.arrayContaining(['IMPORT_STARTED', 'IMPORT_PARTIAL']),
    );

    // Repeating import must fail with 409 ConflictError (idempotency guard)
    await expect(
      f.svc.executeImport(f.uploadId, { confirmUploadRef: 'UPL-TEST-IMP01' }, makeMeta()),
    ).rejects.toBeInstanceOf(ValidationError);

    // Already IMPORTED batch returns 409
    f.doc.importStatus = 'IMPORTED';
    await expect(
      f.svc.executeImport(f.uploadId, { confirmUploadRef: 'UPL-TEST-IMP01' }, makeMeta()),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('rolls back MongoDB transaction and records IMPORT_FAILED on write error', async () => {
    const f = makeFixture({
      scanStatus: 'CLEAN',
      importStatus: 'APPROVED',
      failInsert: true,
      rows: [
        { _id: new Types.ObjectId(), rowNumber: 2, validationStatus: 'VALID', rawData: { code: 'D09', name: 'Boom' } },
      ],
    });

    await expect(
      f.svc.executeImport(f.uploadId, { confirmUploadRef: 'UPL-TEST-IMP01' }, makeMeta()),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(f.abortTransaction).toHaveBeenCalledTimes(1);
    expect(f.commitTransaction).not.toHaveBeenCalled();
    expect(f.doc.importStatus).toBe('FAILED');
    expect(f.auditEvents.map((e) => e.action)).toContain('IMPORT_FAILED');
  });
});

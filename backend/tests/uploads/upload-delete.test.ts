import { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { AppLogger } from '../../src/config/logger.js';
import {
  createUploadsService,
  type UploadRequestMeta,
} from '../../src/modules/uploads/services/uploads.service.js';
import { ErrorCode, ServiceUnavailableError } from '../../src/shared/errors.js';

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
const UPL_ID = new Types.ObjectId();
const ATT_ID = new Types.ObjectId();

function makeMeta(roleCode: 'CENTRAL_ADMIN' | 'DISTRICT_USER' = 'CENTRAL_ADMIN'): UploadRequestMeta {
  return {
    actor: {
      userId: ACTOR_ID,
      loginId: roleCode === 'CENTRAL_ADMIN' ? 'admin' : 'district.user',
      fullName: 'Test Actor',
      roleId: new Types.ObjectId().toHexString(),
      roleCode,
      allowPermissions: [],
      denyPermissions: [],
      scope: {
        type: 'ALL',
        districtId: null,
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
      jti: 'jti-perm-del',
    },
    scope: {
      userId: ACTOR_ID,
      roleCode,
      type: 'ALL',
      districtId: null,
      societyId: null,
      pacsId: null,
      departmentId: null,
      departmentLevel: null,
      districtIds: [],
      societyIds: [],
      pacsIds: [],
      assignedCourseIds: [],
    },
    requestId: 'req-perm-del',
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
  };
}

function queryChain<T>(result: T) {
  return {
    lean: () => ({ exec: vi.fn().mockResolvedValue(result) }),
    exec: vi.fn().mockResolvedValue(result),
  };
}

describe('Upload batch permanent deletion (Task 2)', () => {
  it('blocks non-CENTRAL_ADMIN users with 403 Forbidden', async () => {
    const svc = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models: {} }) as unknown as Connection,
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });

    await expect(
      svc.deleteUpload(UPL_ID.toHexString(), '"v1"', 'UPL-TEST', makeMeta('DISTRICT_USER')),
    ).rejects.toMatchObject({ statusCode: 403, code: ErrorCode.FORBIDDEN });
  });

  it('blocks deletion while actively VALIDATING (409) and rejects wrong confirmation ref (400)', async () => {
    const models = {
      DataUpload: {
        findOne: vi
          .fn()
          .mockReturnValueOnce(
            queryChain({
              _id: UPL_ID,
              uploadRef: 'UPL-20270102-DEL001',
              status: 'VALIDATING',
              version: 1,
            }),
          )
          .mockReturnValueOnce(
            queryChain({
              _id: UPL_ID,
              uploadRef: 'UPL-20270102-DEL001',
              status: 'PARTIAL',
              version: 2,
            }),
          )
          .mockReturnValueOnce(
            queryChain({
              _id: UPL_ID,
              uploadRef: 'UPL-20270102-DEL001',
              status: 'PARTIAL',
              version: 1,
            }),
          ),
      },
      Attachment: {},
      UploadRow: {},
      District: {},
      Society: {},
      Pacs: {},
      Department: {},
    };

    const svc = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });

    // Processing batch blocked
    await expect(
      svc.deleteUpload(UPL_ID.toHexString(), '"v1"', 'UPL-20270102-DEL001', makeMeta()),
    ).rejects.toMatchObject({ statusCode: 409, code: ErrorCode.CONFLICT_STALE_VERSION });

    // Stale version blocked
    await expect(
      svc.deleteUpload(UPL_ID.toHexString(), '"v1"', 'UPL-20270102-DEL001', makeMeta()),
    ).rejects.toMatchObject({ statusCode: 409, code: ErrorCode.CONFLICT_STALE_VERSION });

    // Incorrect confirmation reference rejected
    await expect(
      svc.deleteUpload(UPL_ID.toHexString(), '"v1"', 'WRONG-REF', makeMeta()),
    ).rejects.toMatchObject({ statusCode: 400, code: ErrorCode.VALIDATION_ERROR });
  });

  it('preserves DB metadata and logs UPLOAD_PERMANENT_DELETE_FAILED when Cloudinary deletion fails', async () => {
    const append = vi.fn().mockResolvedValue(undefined);
    const deleteMany = vi.fn();
    const deleteOneAtt = vi.fn();
    const deleteOneUpl = vi.fn();
    const updateOneAtt = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) });

    const models = {
      DataUpload: {
        findOne: vi.fn().mockReturnValue(
          queryChain({
            _id: UPL_ID,
            uploadRef: 'UPL-20270102-CLDFAIL',
            fileName: 'fail.csv',
            entityType: 'DISTRICTS',
            attachmentId: ATT_ID,
            status: 'COMPLETED',
            version: 1,
            districtId: null,
            societyId: null,
            pacsId: null,
          }),
        ),
        deleteOne: deleteOneUpl,
      },
      Attachment: {
        findById: vi.fn().mockReturnValue(
          queryChain({
            _id: ATT_ID,
            storageProvider: 'cloudinary',
            storageKey: '550e8400-e29b-41d4-a716-446655440000.csv',
            cloudinaryPublicId: 'bfms_pacs_private/550e8400-e29b-41d4-a716-446655440000',
            resourceType: 'raw',
          }),
        ),
        updateOne: updateOneAtt,
        deleteOne: deleteOneAtt,
      },
      UploadRow: { deleteMany },
      District: {},
      Society: {},
      Pacs: {},
      Department: {},
    };

    const svc = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      logger: mockLogger,
      storageProvider: {
        name: 'cloudinary',
        store: vi.fn(),
        delete: vi.fn(),
        deletePermanent: vi
          .fn()
          .mockRejectedValue(new ServiceUnavailableError('Cloudinary error', ErrorCode.EXTERNAL_API_UNAVAILABLE)),
      },
    });

    await expect(
      svc.deleteUpload(UPL_ID.toHexString(), '"v1"', 'UPL-20270102-CLDFAIL', makeMeta()),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);

    expect(deleteMany).not.toHaveBeenCalled();
    expect(deleteOneAtt).not.toHaveBeenCalled();
    expect(deleteOneUpl).not.toHaveBeenCalled();
    expect(updateOneAtt).toHaveBeenCalledWith(
      { _id: ATT_ID },
      { $set: { storageStatus: 'FAILED' } },
    );
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPLOAD_PERMANENT_DELETE_FAILED',
        outcome: 'FAILED',
      }),
    );
  });

  it('permanently deletes storage, rows, attachment, and batch while preserving audit logs (and 404 on repeat)', async () => {
    const append = vi.fn().mockResolvedValue(undefined);
    const deletePermanent = vi.fn().mockResolvedValue({ removed: true });
    const deleteMany = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({ deletedCount: 23 }) });
    const deleteOneAtt = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({ deletedCount: 1 }) });
    const deleteOneUpl = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({ deletedCount: 1 }) });

    const models = {
      DataUpload: {
        findOne: vi
          .fn()
          .mockReturnValueOnce(
            queryChain({
              _id: UPL_ID,
              uploadRef: 'UPL-20270102-PERM01',
              fileName: 'sample.xlsx',
              entityType: 'BANK_STATEMENT',
              attachmentId: ATT_ID,
              status: 'PARTIAL',
              version: 1,
              districtId: null,
              societyId: null,
              pacsId: null,
            }),
          )
          .mockReturnValueOnce(queryChain(null)),
        deleteOne: deleteOneUpl,
      },
      Attachment: {
        findById: vi.fn().mockReturnValue(
          queryChain({
            _id: ATT_ID,
            storageProvider: 'cloudinary',
            storageKey: '550e8400-e29b-41d4-a716-446655440099.xlsx',
            cloudinaryPublicId: 'bfms_pacs_private/550e8400-e29b-41d4-a716-446655440099',
            resourceType: 'raw',
          }),
        ),
        deleteOne: deleteOneAtt,
      },
      UploadRow: { deleteMany },
      District: {},
      Society: {},
      Pacs: {},
      Department: {},
    };

    const svc = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      logger: mockLogger,
      storageProvider: {
        name: 'cloudinary',
        store: vi.fn(),
        delete: vi.fn(),
        deletePermanent,
      },
    });

    const res = await svc.deleteUpload(
      UPL_ID.toHexString(),
      '"v1"',
      'UPL-20270102-PERM01',
      makeMeta(),
    );
    expect(res).toMatchObject({
      deleted: true,
      permanent: true,
      uploadRef: 'UPL-20270102-PERM01',
      deletedRowsCount: 23,
      storageRemoved: true,
    });
    expect(deletePermanent).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledWith({ uploadId: UPL_ID });
    expect(deleteOneAtt).toHaveBeenCalledWith({ _id: ATT_ID });
    expect(deleteOneUpl).toHaveBeenCalledWith({ _id: UPL_ID });
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPLOAD_PERMANENTLY_DELETED',
        outcome: 'SUCCESS',
      }),
    );

    // Repeat delete returns 404 (idempotent)
    await expect(
      svc.deleteUpload(UPL_ID.toHexString(), undefined, 'UPL-20270102-PERM01', makeMeta()),
    ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND });
  });
});

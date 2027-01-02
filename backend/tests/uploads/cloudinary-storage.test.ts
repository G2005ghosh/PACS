import { Writable } from 'node:stream';
import { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import type { AppLogger } from '../../src/config/logger.js';
import {
  createCloudinaryStorageProvider,
  createStorageProviderFromEnv,
  type CloudinaryClientLike,
} from '../../src/modules/uploads/storage/index.js';
import {
  createUploadsService,
  type UploadRequestMeta,
} from '../../src/modules/uploads/services/uploads.service.js';
import { ErrorCode, ForbiddenError, ServiceUnavailableError } from '../../src/shared/errors.js';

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

function makeMeta(scopeOverrides: Partial<UploadRequestMeta['scope']> = {}): UploadRequestMeta {
  return {
    actor: {
      userId: ACTOR_ID,
      loginId: 'admin',
      fullName: 'Central Admin',
      roleId: new Types.ObjectId().toHexString(),
      roleCode: scopeOverrides.type && scopeOverrides.type !== 'ALL' ? 'DISTRICT_USER' : 'CENTRAL_ADMIN',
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
      jti: 'jti-cld-1',
    },
    scope: {
      userId: ACTOR_ID,
      roleCode: 'CENTRAL_ADMIN',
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
      ...scopeOverrides,
    },
    requestId: 'req-cld-1',
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
  };
}

function queryChain<T>(result: T) {
  return {
    select: () => ({
      lean: () => ({ exec: vi.fn().mockResolvedValue(result) }),
      exec: vi.fn().mockResolvedValue(result),
    }),
    lean: () => ({ exec: vi.fn().mockResolvedValue(result) }),
    exec: vi.fn().mockResolvedValue(result),
  };
}

function makeMockCloudinary(opts: {
  failTimes?: number;
  alwaysFail?: boolean;
  secret?: string;
} = {}) {
  let uploadCalls = 0;
  const destroy = vi.fn().mockResolvedValue({ result: 'ok' });
  const config = vi.fn();
  const privateDownloadUrl = vi.fn().mockImplementation((publicId: string, format: string, o: Record<string, unknown>) => {
    return `https://api.cloudinary.com/v1_1/test-cloud/raw/download?public_id=${encodeURIComponent(publicId)}&format=${format}&expires_at=${String(o['expires_at'])}`;
  });

  const client: CloudinaryClientLike = {
    config,
    uploader: {
      upload_stream: (uploadOpts, cb) => {
        uploadCalls += 1;
        const callNum = uploadCalls;
        return new Writable({
          write(_chunk, _enc, done) {
            done();
          },
          final(done) {
            done();
            if (opts.alwaysFail || (opts.failTimes !== undefined && callNum <= opts.failTimes)) {
              cb(new Error(`Simulated Cloudinary failure (secret=${opts.secret ?? 'none'})`));
              return;
            }
            cb(null, {
              public_id: `bfms_pacs_private/${String(uploadOpts['public_id'])}`,
              asset_id: 'cld-asset-12345',
              resource_type: 'raw',
              format: String(uploadOpts['format']),
            });
          },
        });
      },
      destroy,
    },
    utils: {
      private_download_url: privateDownloadUrl,
    },
  };

  return {
    client,
    getUploadCalls: () => uploadCalls,
    destroy,
    config,
    privateDownloadUrl,
  };
}

const BASE_TEST_ENV: Record<string, string | undefined> = {
  NODE_ENV: 'test',
  PORT: '4000',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/bfms_pacs_test',
  REDIS_QUEUE_URL: 'redis://127.0.0.1:6379',
  REDIS_SECURITY_URL: 'redis://127.0.0.1:6380',
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
};

describe('Cloudinary storage configuration & provider (MOCKED SDK)', () => {
  it('fails fast when UPLOAD_STORAGE_PROVIDER=cloudinary and credentials are missing', () => {
    expect(() =>
      parseEnv({
        ...BASE_TEST_ENV,
        UPLOAD_STORAGE_PROVIDER: 'cloudinary',
      }),
    ).toThrow(/CLOUDINARY_CLOUD_NAME.*CLOUDINARY_API_KEY.*CLOUDINARY_API_SECRET/s);

    expect(() =>
      createStorageProviderFromEnv({
        UPLOAD_STORAGE_PROVIDER: 'cloudinary',
        CLOUDINARY_CLOUD_NAME: 'demo',
      }),
    ).toThrow(/CLOUDINARY_API_KEY/);
  });

  it('uploads privately (authenticated) with UUID public_id and retries transient failures', async () => {
    const mock = makeMockCloudinary({ failTimes: 1 });
    const provider = createCloudinaryStorageProvider({
      cloudName: 'test-cloud',
      apiKey: 'test-key',
      apiSecret: 'super-secret-value-never-leak',
      maxRetries: 2,
      client: mock.client,
    });

    const storageKey = '550e8400-e29b-41d4-a716-446655440000.csv';
    const result = await provider.store({
      storageKey,
      extension: '.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('code,name\nD01,District One\n', 'utf8'),
    });

    expect(mock.getUploadCalls()).toBe(2); // 1 failure + 1 retry success
    expect(result).toMatchObject({
      storageProvider: 'cloudinary',
      storageKey,
      cloudinaryAssetId: 'cld-asset-12345',
      cloudinaryPublicId: 'bfms_pacs_private/550e8400-e29b-41d4-a716-446655440000',
      resourceType: 'raw',
      format: 'csv',
    });
  });

  it('throws redacted ServiceUnavailableError after exhausting retries (never leaks API secret)', async () => {
    const secret = 'TOP_SECRET_CLOUDINARY_KEY_XYZ';
    const mock = makeMockCloudinary({ alwaysFail: true, secret });
    const provider = createCloudinaryStorageProvider({
      cloudName: 'test-cloud',
      apiKey: 'test-key',
      apiSecret: secret,
      maxRetries: 1,
      client: mock.client,
    });

    let caught: unknown;
    try {
      await provider.store({
        storageKey: '550e8400-e29b-41d4-a716-446655440001.csv',
        extension: '.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('code,name\nD01,District One\n', 'utf8'),
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ServiceUnavailableError);
    expect((caught as Error).message).not.toContain(secret);
    expect((caught as ServiceUnavailableError).code).toBe(ErrorCode.EXTERNAL_API_UNAVAILABLE);
    expect(mock.getUploadCalls()).toBe(2);
  });

  it('persists Cloudinary metadata in Attachment, cleans up orphan asset on DB failure, and gates downloads', async () => {
    const mock = makeMockCloudinary();
    const provider = createCloudinaryStorageProvider({
      cloudName: 'test-cloud',
      apiKey: 'test-key',
      apiSecret: 'secret-never-in-url',
      client: mock.client,
    });

    const attId = new Types.ObjectId();
    const uplId = new Types.ObjectId();
    let savedAttachment: Record<string, unknown> | null = null;
    const append = vi.fn().mockResolvedValue(undefined);

    const models = {
      Attachment: {
        create: vi.fn().mockImplementation(async (doc: Record<string, unknown>) => {
          savedAttachment = doc;
          return { _id: attId, ...doc };
        }),
        updateOne: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) }),
        findById: vi.fn().mockReturnValue(
          queryChain({
            _id: attId,
            storageProvider: 'cloudinary',
            storageStatus: 'STORED',
            storageKey: '550e8400-e29b-41d4-a716-446655440002.csv',
            cloudinaryPublicId: 'bfms_pacs_private/550e8400-e29b-41d4-a716-446655440002',
            resourceType: 'raw',
            originalName: 'districts.csv',
            mimeType: 'text/csv',
            scanStatus: 'CLEAN',
          }),
        ),
      },
      DataUpload: {
        create: vi.fn().mockImplementation(async (doc) => ({ _id: uplId, ...doc })),
        findOne: vi.fn().mockReturnValue(
          queryChain({
            _id: uplId,
            uploadRef: 'UPL-20270102-CLD001',
            entityType: 'DISTRICTS',
            fileName: 'districts.csv',
            fileFormat: 'CSV',
            attachmentId: attId,
            districtId: DIST_A,
            societyId: null,
            pacsId: null,
            uploadedBy: new Types.ObjectId(),
            uploadedByLoginId: 'admin',
            uploadedAt: new Date(),
            status: 'COMPLETED',
            summary: { totalRows: 1, validRows: 1, rejectedRows: 0, duplicateRows: 0, failedRows: 0 },
          }),
        ),
      },
      UploadRow: { insertMany: vi.fn().mockResolvedValue([]) },
      District: { find: vi.fn().mockReturnValue(queryChain([])) },
      Society: { find: vi.fn().mockReturnValue(queryChain([])) },
      Pacs: { find: vi.fn().mockReturnValue(queryChain([])) },
      Department: { find: vi.fn().mockReturnValue(queryChain([])) },
    };

    const service = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      logger: mockLogger,
      storageProvider: provider,
    });

    const batch = await service.createUpload(
      {
        entityType: 'DISTRICTS',
        fileName: 'districts.csv',
        contentBase64: Buffer.from('code,name\nD01,District One\n', 'utf8').toString('base64'),
      },
      makeMeta(),
    );

    expect(batch.storageProvider).toBe('cloudinary');
    expect(batch.scanStatus).toBe('PENDING');
    expect(savedAttachment).toMatchObject({
      storageProvider: 'cloudinary',
      storageStatus: 'STORED',
      cloudinaryAssetId: 'cld-asset-12345',
      scanStatus: 'PENDING',
    });

    // Clean Cloudinary asset returns short-lived signed URL without exposing secret
    const dl = await service.downloadUpload(uplId.toHexString(), makeMeta());
    expect(dl.mode).toBe('signed_url');
    if (dl.mode === 'signed_url') {
      expect(dl.downloadUrl).toContain('expires_at=');
      expect(dl.downloadUrl).not.toContain('secret-never-in-url');
      expect(dl.expiresInSeconds).toBe(300);
    }

    // Cross-district download blocked (403)
    const crossMeta = makeMeta({ type: 'DISTRICT', districtId: DIST_B.toHexString() });
    await expect(service.downloadUpload(uplId.toHexString(), crossMeta)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    // Orphan cleanup when DB write fails after Cloudinary upload succeeds
    models.Attachment.create.mockRejectedValueOnce(new Error('DB write failed'));
    await expect(
      service.createUpload(
        {
          entityType: 'DISTRICTS',
          fileName: 'orphan_test.csv',
          contentBase64: Buffer.from('code,name\nD02,District Two\n', 'utf8').toString('base64'),
        },
        makeMeta(),
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(mock.destroy).toHaveBeenCalledTimes(1);
  });
});

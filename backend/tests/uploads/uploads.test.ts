import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { AppLogger } from '../../src/config/logger.js';
import {
  parseCsvBuffer,
  sanitizeCsvCell,
  sanitizeOriginalFileName,
  validateAndDecodeUpload,
} from '../../src/modules/uploads/security/fileValidation.js';
import {
  createUploadsService,
  type UploadRequestMeta,
} from '../../src/modules/uploads/services/uploads.service.js';
import { ErrorCode, ForbiddenError, ValidationError } from '../../src/shared/errors.js';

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
const SOC_B = new Types.ObjectId();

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
      jti: 'jti-upl-1',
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
    requestId: 'req-upl-1',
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

describe('uploads file validation & security', () => {
  it('blocks path traversal and unsafe filename characters', () => {
    expect(() => sanitizeOriginalFileName('../secret.csv')).toThrow(ValidationError);
    expect(() => sanitizeOriginalFileName('dir/file.csv')).toThrow(ValidationError);
    expect(() => sanitizeOriginalFileName('file\0name.csv')).toThrow(ValidationError);
    expect(sanitizeOriginalFileName('districts_2027.csv')).toBe('districts_2027.csv');
  });

  it('rejects executable/script/HTML/SVG files and double extensions', () => {
    expect(() =>
      validateAndDecodeUpload({
        fileName: 'report.csv.exe',
        contentBase64: Buffer.from('MZfake').toString('base64'),
      }),
    ).toThrow(ValidationError);

    expect(() =>
      validateAndDecodeUpload({
        fileName: 'evil.csv',
        contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      }),
    ).toThrow(ValidationError);

    expect(() =>
      validateAndDecodeUpload({
        fileName: 'spoof.xlsx',
        contentBase64: Buffer.from('not-a-zip-file').toString('base64'),
      }),
    ).toThrow(/magic bytes/i);

    expect(() =>
      validateAndDecodeUpload({
        fileName: 'nullbyte.csv',
        contentBase64: Buffer.from([0x61, 0x00, 0x62]).toString('base64'),
      }),
    ).toThrow(/null bytes/i);
  });

  it('rejects ZIP archives containing macros (vbaProject.bin) or ZIP-bomb compression ratio', () => {
    // Minimal local file header with filename xl/vbaProject.bin
    const name = Buffer.from('xl/vbaProject.bin', 'utf8');
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt32LE(10, 18); // compressed
    header.writeUInt32LE(20, 22); // uncompressed
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28);
    const macroZip = Buffer.concat([header, name, Buffer.alloc(10)]);

    expect(() =>
      validateAndDecodeUpload({
        fileName: 'macro.xlsx',
        contentBase64: macroZip.toString('base64'),
      }),
    ).toThrow(/macro/i);

    // ZIP-bomb ratio > 100
    const bombName = Buffer.from('xl/sheet1.xml', 'utf8');
    const bombHeader = Buffer.alloc(30);
    bombHeader.writeUInt32LE(0x04034b50, 0);
    bombHeader.writeUInt32LE(10, 18); // compressed
    bombHeader.writeUInt32LE(50000, 22); // uncompressed (5000x ratio)
    bombHeader.writeUInt16LE(bombName.length, 26);
    const bombZip = Buffer.concat([bombHeader, bombName, Buffer.alloc(10)]);

    expect(() =>
      validateAndDecodeUpload({
        fileName: 'bomb.xlsx',
        contentBase64: bombZip.toString('base64'),
      }),
    ).toThrow(/zip-bomb/i);
  });

  it('parses RFC 4180 CSV with BOM, quotes, and rejects malformed quotes', () => {
    const csv = '\uFEFFcode,name,stateCode\r\n"D01","District, One","WB"\r\nD02,"District ""Two""",WB\n';
    const parsed = parseCsvBuffer(Buffer.from(csv, 'utf8'));
    expect(parsed.headers).toEqual(['code', 'name', 'stateCode']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]?.data['name']).toBe('District, One');
    expect(parsed.rows[1]?.data['name']).toBe('District "Two"');

    expect(() => parseCsvBuffer(Buffer.from('code,name\n"unterminated,abc', 'utf8'))).toThrow(/unterminated/i);
  });

  it('neutralizes CSV formula injection cells (SEC-04)', () => {
    expect(sanitizeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(sanitizeCsvCell('+1+1')).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(sanitizeCsvCell('Normal Text')).toBe(`"Normal Text"`);
  });
});

describe('uploads service validation, SEC-03 gate & RBAC', () => {
  it('validates PACS CSV against masters, detects duplicates & parent-child mismatch, and records audit', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bfms-upl-test-'));
    const attId = new Types.ObjectId();
    const uplId = new Types.ObjectId();
    const insertedRows: Array<Record<string, unknown>> = [];
    const append = vi.fn().mockResolvedValue(undefined);

    const models = {
      Attachment: {
        create: vi.fn().mockImplementation(async (doc) => ({ _id: attId, ...doc })),
        updateOne: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) }),
      },
      DataUpload: {
        create: vi.fn().mockImplementation(async (doc) => ({ _id: uplId, ...doc })),
      },
      UploadRow: {
        insertMany: vi.fn().mockImplementation(async (rows) => {
          insertedRows.push(...rows);
        }),
      },
      District: {
        find: vi.fn().mockReturnValue(queryChain([{ _id: DIST_A, code: 'DA', status: 'ACTIVE' }])),
      },
      Society: {
        find: vi.fn().mockReturnValue(
          queryChain([{ _id: SOC_B, code: 'SB', districtId: DIST_B, status: 'ACTIVE' }]),
        ),
      },
      Pacs: {
        find: vi.fn().mockReturnValue(
          queryChain([{ _id: new Types.ObjectId(), code: 'P_EXIST', societyId: SOC_B, districtId: DIST_B, status: 'ACTIVE' }]),
        ),
      },
      Department: {
        find: vi.fn().mockReturnValue(queryChain([])),
      },
    };

    const service = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      logger: mockLogger,
      storageDir: tmpDir,
    });

    const csv = [
      'code,name,districtCode,societyCode',
      'P_EXIST,Duplicate Existing,DA,SB',
      'P_BAD,Mismatch Parent,DA,SB',
      'P_MISS,,DA,SB',
    ].join('\n');

    const batch = await service.createUpload(
      {
        entityType: 'PACS',
        fileName: 'pacs_check.csv',
        contentBase64: Buffer.from(csv, 'utf8').toString('base64'),
      },
      makeMeta(),
    );

    expect(batch.status).toBe('FAILED');
    expect(batch.scanStatus).toBe('PENDING');
    expect(batch.summary).toEqual({
      totalRows: 3,
      validRows: 0,
      rejectedRows: 2,
      duplicateRows: 1,
      ignoredRows: 0,
      failedRows: 0,
    });
    expect(insertedRows).toHaveLength(3);
    expect(append).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPLOAD_CREATED' }));
    expect(append).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPLOAD_VALIDATED' }));

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('blocks download with HTTP 423 when scanStatus !== CLEAN (SEC-03) and blocks cross-district access (403)', async () => {
    const uplId = new Types.ObjectId();
    const attId = new Types.ObjectId();
    const append = vi.fn().mockResolvedValue(undefined);

    const models = {
      DataUpload: {
        findOne: vi.fn().mockReturnValue(
          queryChain({
            _id: uplId,
            uploadRef: 'UPL-20270102-AAA111',
            entityType: 'DISTRICTS',
            fileName: 'test.csv',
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
      Attachment: {
        findById: vi.fn().mockReturnValue(
          queryChain({
            _id: attId,
            storageKey: 'abc.csv',
            originalName: 'test.csv',
            mimeType: 'text/csv',
            scanStatus: 'PENDING',
          }),
        ),
      },
      UploadRow: {},
      District: {},
      Society: {},
      Pacs: {},
      Department: {},
    };

    const service = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append },
      logger: mockLogger,
    });

    await expect(service.downloadUpload(uplId.toHexString(), makeMeta())).rejects.toMatchObject({
      statusCode: 423,
      code: ErrorCode.LOCKED_SCAN_PENDING,
    });
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'UPLOAD_DOWNLOAD_BLOCKED', outcome: 'DENIED' }),
    );

    const crossDistrictMeta = makeMeta({ type: 'DISTRICT', districtId: DIST_B.toHexString() });
    await expect(service.getUploadById(uplId.toHexString(), crossDistrictMeta.scope)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

import { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { AppLogger } from '../../src/config/logger.js';
import {
  classifyIgnoredRow,
  detectSchemaFromHeaders,
} from '../../src/modules/uploads/security/schemaDetector.js';
import { createUploadBodySchema } from '../../src/modules/uploads/validators/uploads.schemas.js';
import {
  createUploadsService,
  type UploadRequestMeta,
} from '../../src/modules/uploads/services/uploads.service.js';
import { ValidationError } from '../../src/shared/errors.js';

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
      fullName: 'Test User',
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
      jti: 'jti-smart-1',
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
    requestId: 'req-smart-1',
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

describe('Smart schema auto-detection & row classification', () => {
  it('auto-detects all 5 registered schemas from actual headers (not filename)', () => {
    expect(detectSchemaFromHeaders(['code', 'name', 'stateCode']).detectedType).toBe('DISTRICTS');
    expect(detectSchemaFromHeaders(['code', 'name', 'districtCode']).detectedType).toBe('SOCIETIES');
    expect(detectSchemaFromHeaders(['code', 'name', 'districtCode', 'societyCode']).detectedType).toBe('PACS');
    expect(detectSchemaFromHeaders(['code', 'name', 'level']).detectedType).toBe('DEPARTMENTS');
    expect(
      detectSchemaFromHeaders(['Number', 'Opening', 'Debit', 'Credit', 'Closing', 'Account Name']).detectedType,
    ).toBe('BANK_STATEMENT');
  });

  it('flags ambiguous and unsupported header sets accurately', () => {
    const amb = detectSchemaFromHeaders(['code', 'name', 'level', 'Account Name', 'Opening', 'Debit', 'Credit', 'Closing']);
    expect(amb.status).toBe('AMBIGUOUS');
    expect(amb.candidates).toEqual(expect.arrayContaining(['DEPARTMENTS', 'BANK_STATEMENT']));

    const unsup = detectSchemaFromHeaders(['foo', 'bar', 'baz']);
    expect(unsup.status).toBe('UNSUPPORTED');
    expect(unsup.detectedType).toBeNull();
  });

  it('classifies only blank, TOTAL summary, and disclaimer rows as IGNORED (never business rows)', () => {
    expect(classifyIgnoredRow('BANK_STATEMENT', { Number: '', 'Account Name': '', Opening: '' })).toMatch(/blank/i);
    expect(classifyIgnoredRow('BANK_STATEMENT', { Number: 'TOTAL', 'Account Name': '', Opening: '100' })).toMatch(/summary/i);
    expect(
      classifyIgnoredRow('BANK_STATEMENT', {
        Number: 'DEMO DATA ONLY — illustrative',
        'Account Name': '',
        Opening: '',
      }),
    ).toMatch(/disclaimer/i);
    // Real business row missing Account Name must NOT be ignored — must be REJECTED
    expect(
      classifyIgnoredRow('BANK_STATEMENT', {
        Number: '5',
        'Account Name': '',
        Opening: '500',
        Debit: '10',
        Credit: '0',
        Closing: '510',
      }),
    ).toBeNull();
  });

  it('rejects client-supplied roleCode in createUploadBodySchema (.strict())', () => {
    const parsed = createUploadBodySchema.safeParse({
      fileName: 'districts.csv',
      contentBase64: Buffer.from('code,name\nD01,District One\n').toString('base64'),
      roleCode: 'CENTRAL_ADMIN',
    });
    expect(parsed.success).toBe(false);
  });

  it('derives role & locks scope server-side, rejects cross-district rows, and skips production writes', async () => {
    const insertedRows: Array<Record<string, unknown>> = [];
    let createdUpload: Record<string, unknown> | null = null;
    const attId = new Types.ObjectId();
    const uplId = new Types.ObjectId();

    const models = {
      Attachment: {
        create: vi.fn().mockImplementation(async (doc) => ({ _id: attId, ...doc })),
        updateOne: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) }),
      },
      DataUpload: {
        create: vi.fn().mockImplementation(async (doc: Record<string, unknown>) => {
          createdUpload = doc;
          return { _id: uplId, ...doc };
        }),
      },
      UploadRow: {
        insertMany: vi.fn().mockImplementation(async (rows) => {
          insertedRows.push(...rows);
        }),
      },
      District: {
        find: vi.fn().mockReturnValue(
          queryChain([
            { _id: DIST_A, code: 'DA', status: 'ACTIVE' },
            { _id: DIST_B, code: 'DB', status: 'ACTIVE' },
          ]),
        ),
        create: vi.fn(),
        insertMany: vi.fn(),
      },
      Society: { find: vi.fn().mockReturnValue(queryChain([])), create: vi.fn() },
      Pacs: { find: vi.fn().mockReturnValue(queryChain([])), create: vi.fn() },
      Department: { find: vi.fn().mockReturnValue(queryChain([])), create: vi.fn() },
    };

    const svc = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append: vi.fn().mockResolvedValue(undefined) },
      logger: mockLogger,
      storageProvider: {
        name: 'local',
        store: vi.fn().mockResolvedValue({
          storageProvider: 'local',
          storageKey: '550e8400-e29b-41d4-a716-446655440000.csv',
          cloudinaryAssetId: null,
          cloudinaryPublicId: null,
          resourceType: null,
          format: 'csv',
        }),
        delete: vi.fn().mockResolvedValue(undefined),
      },
    });

    const csv = [
      'code,name,districtCode',
      'SOC_OK,Valid Society,DA',
      'SOC_CROSS,Cross District Society,DB',
    ].join('\n');

    const batch = await svc.createUpload(
      {
        // Deliberately misleading filename & attempted scope override to DIST_B
        fileName: 'totally_unrelated_name.csv',
        contentBase64: Buffer.from(csv, 'utf8').toString('base64'),
        districtId: DIST_B.toHexString(),
      },
      makeMeta('DISTRICT_USER', DIST_A.toHexString()),
    );

    expect(batch.entityType).toBe('SOCIETIES');
    expect(batch.uploadedByRole).toBe('DISTRICT_USER');
    expect(batch.districtId).toBe(DIST_A.toHexString()); // server locked to DIST_A, ignored DIST_B
    expect(batch.status).toBe('PARTIAL');
    expect(batch.summary).toMatchObject({ totalRows: 2, validRows: 1, rejectedRows: 1, ignoredRows: 0 });
    expect(createdUpload).toMatchObject({ uploadedByRole: 'DISTRICT_USER' });
    expect(models.District.create).not.toHaveBeenCalled();
    expect(models.Society.create).not.toHaveBeenCalled();
    expect(insertedRows[1]?.validationStatus).toBe('REJECTED');
  });

  it('rejects PDF files from automatic structured data detection', async () => {
    const models = {
      Attachment: {},
      DataUpload: {},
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

    await expect(
      svc.createUpload(
        {
          fileName: 'statement.pdf',
          contentBase64: Buffer.from('%PDF-1.4\nsample').toString('base64'),
        },
        makeMeta(),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('validates Central Admin target District -> Society -> PACS hierarchy and records readable targetLabel', async () => {
    const socA = new Types.ObjectId();
    const socB = new Types.ObjectId();
    const pacsA = new Types.ObjectId();
    const attId = new Types.ObjectId();
    const uplId = new Types.ObjectId();

    const distDocs = [
      { _id: DIST_A, code: 'DA', name: 'District Alpha', status: 'ACTIVE' },
      { _id: DIST_B, code: 'DB', name: 'District Beta', status: 'ACTIVE' },
    ];
    const socDocs = [
      { _id: socA, code: 'SOCA', name: 'Society Alpha', districtId: DIST_A, status: 'ACTIVE' },
      { _id: socB, code: 'SOCB', name: 'Society Beta', districtId: DIST_B, status: 'ACTIVE' },
    ];
    const pacsDocs = [
      { _id: pacsA, code: 'PACSA', name: 'PACS Alpha', districtId: DIST_A, societyId: socA, status: 'ACTIVE' },
    ];

    const findByFilter = <T extends { _id: Types.ObjectId }>(list: T[]) =>
      vi.fn().mockImplementation((filter: { _id?: string }) =>
        queryChain(list.find((d) => d._id.toString() === String(filter._id)) ?? null),
      );

    const models = {
      Attachment: {
        create: vi.fn().mockImplementation(async (doc) => ({ _id: attId, ...doc })),
        updateOne: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({}) }),
      },
      DataUpload: {
        create: vi.fn().mockImplementation(async (doc) => ({ _id: uplId, ...doc })),
      },
      UploadRow: { insertMany: vi.fn().mockResolvedValue([]) },
      District: {
        find: vi.fn().mockReturnValue(queryChain(distDocs)),
        findOne: findByFilter(distDocs),
      },
      Society: {
        find: vi.fn().mockReturnValue(queryChain(socDocs)),
        findOne: findByFilter(socDocs),
      },
      Pacs: {
        find: vi.fn().mockReturnValue(queryChain(pacsDocs)),
        findOne: findByFilter(pacsDocs),
      },
      Department: { find: vi.fn().mockReturnValue(queryChain([])) },
    };

    const svc = createUploadsService({
      getDatabaseConnection: () => ({ readyState: 1, models }) as unknown as Connection,
      authAuditRepository: { append: vi.fn().mockResolvedValue(undefined) },
      logger: mockLogger,
      storageProvider: {
        name: 'local',
        store: vi.fn().mockResolvedValue({
          storageProvider: 'local',
          storageKey: '550e8400-e29b-41d4-a716-446655440001.csv',
          cloudinaryAssetId: null,
          cloudinaryPublicId: null,
          resourceType: null,
          format: 'csv',
        }),
        delete: vi.fn().mockResolvedValue(undefined),
      },
    });

    const csv = Buffer.from('code,name\nDIST_NEW,New District\n', 'utf8').toString('base64');

    // Valid District -> Society -> PACS chain
    const ok = await svc.createUpload(
      {
        fileName: 'valid.csv',
        contentBase64: csv,
        districtId: DIST_A.toHexString(),
        societyId: socA.toHexString(),
        pacsId: pacsA.toHexString(),
      },
      makeMeta('CENTRAL_ADMIN', null),
    );
    expect(ok.districtId).toBe(DIST_A.toHexString());
    expect(ok.societyId).toBe(socA.toHexString());
    expect(ok.pacsId).toBe(pacsA.toHexString());
    expect(ok.targetLabel).toBe('DA → SOCA → PACSA (PACS Alpha)');

    // Mismatched Society (belongs to DIST_B) under DIST_A must be rejected
    await expect(
      svc.createUpload(
        {
          fileName: 'mismatch.csv',
          contentBase64: csv,
          districtId: DIST_A.toHexString(),
          societyId: socB.toHexString(),
        },
        makeMeta('CENTRAL_ADMIN', null),
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    // Missing/inactive District must be rejected
    await expect(
      svc.createUpload(
        {
          fileName: 'missing.csv',
          contentBase64: csv,
          districtId: new Types.ObjectId().toHexString(),
        },
        makeMeta('CENTRAL_ADMIN', null),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

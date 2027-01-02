import { describe, expect, it, vi } from 'vitest';
import { Types, type Connection } from 'mongoose';
import {
  createDistrictBodySchema,
  createPacsBodySchema,
  createSocietyBodySchema,
  updateMasterStatusBodySchema,
  updatePacsProfileBodySchema,
} from '../../src/modules/masters/validators/masters.schemas.js';
import {
  createMastersService,
  type MasterRequestMeta,
} from '../../src/modules/masters/services/masters.service.js';
import { ConflictError, ErrorCode, ValidationError } from '../../src/shared/errors.js';
import type { AppLogger } from '../../src/config/logger.js';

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
const DISTRICT_ID = new Types.ObjectId();
const OTHER_DISTRICT_ID = new Types.ObjectId();
const SOCIETY_ID = new Types.ObjectId();
const PACS_ID = new Types.ObjectId();

const adminMeta: MasterRequestMeta = {
  actor: {
    userId: ACTOR_ID,
    loginId: 'admin',
    fullName: 'Central Admin',
    roleId: new Types.ObjectId().toHexString(),
    roleCode: 'CENTRAL_ADMIN',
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
    jti: 'jti-masters-test',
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
  },
  requestId: 'req-masters-1',
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
};

function queryChain<T>(result: T) {
  return {
    lean: () => ({
      exec: vi.fn().mockResolvedValue(result),
    }),
    exec: vi.fn().mockResolvedValue(result),
  };
}

function makeFakeConnection(models: Record<string, unknown>): () => Connection {
  return () => ({ readyState: 1, models }) as unknown as Connection;
}

describe('masters validation schemas', () => {
  it('normalizes district code to uppercase and trims whitespace', () => {
    const parsed = createDistrictBodySchema.parse({
      code: '  dist-01  ',
      name: '  Example District  ',
      stateCode: '  wb ',
    });
    expect(parsed).toEqual({
      code: 'DIST-01',
      name: 'Example District',
      stateCode: 'WB',
    });
  });

  it('rejects status field on updatePacsProfileBodySchema (strict separation)', () => {
    const result = updatePacsProfileBodySchema.safeParse({
      name: 'Renamed PACS',
      status: 'INACTIVE',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid ObjectIds on createSocietyBodySchema and createPacsBodySchema', () => {
    expect(
      createSocietyBodySchema.safeParse({
        code: 'SOC-1',
        name: 'Society One',
        districtId: 'not-an-object-id',
      }).success,
    ).toBe(false);

    expect(
      createPacsBodySchema.safeParse({
        code: 'PACS-1',
        name: 'PACS One',
        districtId: DISTRICT_ID.toHexString(),
        societyId: 'invalid',
      }).success,
    ).toBe(false);
  });

  it('accepts ACTIVE/INACTIVE status change payload', () => {
    expect(
      updateMasterStatusBodySchema.parse({
        status: 'INACTIVE',
        reason: 'Merged',
        expectedVersion: 1,
      }).status,
    ).toBe('INACTIVE');
  });
});

describe('masters service integrity & audit', () => {
  it('creates a district and records DISTRICT_CREATED audit event', async () => {
    const now = new Date('2027-01-01T00:00:00.000Z');
    const append = vi.fn().mockResolvedValue(undefined);
    const models = {
      District: {
        findOne: vi.fn().mockReturnValue(queryChain(null)),
        create: vi.fn().mockResolvedValue({
          _id: DISTRICT_ID,
          code: 'D01',
          name: 'District One',
          stateCode: 'WB',
          status: 'ACTIVE',
          version: 1,
          createdAt: now,
          updatedAt: now,
        }),
      },
      Society: {},
      Pacs: {},
      Department: {},
      User: {},
    };

    const service = createMastersService({
      getDatabaseConnection: makeFakeConnection(models),
      authAuditRepository: { append },
      logger: mockLogger,
    });

    const dto = await service.createDistrict({ code: 'D01', name: 'District One', stateCode: 'WB' }, adminMeta);
    expect(dto.code).toBe('D01');
    expect(dto.status).toBe('ACTIVE');
    expect(append).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DISTRICT_CREATED',
        module: 'masters',
        recordRef: 'D01',
      }),
    );
  });

  it('rejects duplicate district code with 409 ConflictError', async () => {
    const models = {
      District: {
        findOne: vi.fn().mockReturnValue(queryChain({ _id: DISTRICT_ID, code: 'D01' })),
      },
      Society: {},
      Pacs: {},
      Department: {},
      User: {},
    };

    const service = createMastersService({
      getDatabaseConnection: makeFakeConnection(models),
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });

    await expect(
      service.createDistrict({ code: 'D01', name: 'District One' }, adminMeta),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('rejects society creation when referenced district is missing or inactive', async () => {
    const models = {
      District: {
        findOne: vi.fn().mockReturnValue(queryChain(null)),
      },
      Society: {},
      Pacs: {},
      Department: {},
      User: {},
    };

    const service = createMastersService({
      getDatabaseConnection: makeFakeConnection(models),
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });

    await expect(
      service.createSociety(
        { code: 'SOC01', name: 'Society One', districtId: DISTRICT_ID.toHexString() },
        adminMeta,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects PACS creation when society belongs to a different district', async () => {
    const models = {
      District: {
        findOne: vi.fn().mockReturnValue(queryChain({ _id: DISTRICT_ID, status: 'ACTIVE' })),
      },
      Society: {
        findOne: vi.fn().mockReturnValue(
          queryChain({ _id: SOCIETY_ID, districtId: OTHER_DISTRICT_ID, status: 'ACTIVE' }),
        ),
      },
      Pacs: {},
      Department: {},
      User: {},
    };

    const service = createMastersService({
      getDatabaseConnection: makeFakeConnection(models),
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });

    await expect(
      service.createPacs(
        {
          code: 'PACS01',
          name: 'PACS One',
          districtId: DISTRICT_ID.toHexString(),
          societyId: SOCIETY_ID.toHexString(),
        },
        adminMeta,
      ),
    ).rejects.toThrow(/does not belong to the selected district/i);
  });

  it('blocks district deactivation with MASTER_HAS_ACTIVE_REFERENCES when active children exist', async () => {
    const models = {
      District: {
        findOne: vi.fn().mockReturnValue(queryChain({ _id: DISTRICT_ID, code: 'D01', status: 'ACTIVE', version: 1 })),
        findOneAndUpdate: vi.fn(),
      },
      Society: { countDocuments: vi.fn().mockReturnValue(queryChain(2)) },
      Pacs: { countDocuments: vi.fn().mockReturnValue(queryChain(0)) },
      Department: { countDocuments: vi.fn().mockReturnValue(queryChain(0)) },
      User: { countDocuments: vi.fn().mockReturnValue(queryChain(1)) },
    };

    const service = createMastersService({
      getDatabaseConnection: makeFakeConnection(models),
      authAuditRepository: { append: vi.fn() },
      logger: mockLogger,
    });

    await expect(
      service.updateDistrictStatus(
        DISTRICT_ID.toHexString(),
        { status: 'INACTIVE', expectedVersion: 1 },
        undefined,
        adminMeta,
      ),
    ).rejects.toMatchObject({ code: ErrorCode.MASTER_HAS_ACTIVE_REFERENCES });
    expect(models.District.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('updates PACS status and emits PACS_STATUS_CHANGED when no active users exist', async () => {
    const now = new Date('2027-01-01T00:00:00.000Z');
    const append = vi.fn().mockResolvedValue(undefined);
    const models = {
      District: {},
      Society: {},
      Pacs: {
        findOne: vi.fn().mockReturnValue(queryChain({ _id: PACS_ID, code: 'P01', status: 'ACTIVE', version: 1 })),
        findOneAndUpdate: vi.fn().mockReturnValue(
          queryChain({
            _id: PACS_ID,
            code: 'P01',
            name: 'PACS One',
            registrationNumber: null,
            districtId: DISTRICT_ID,
            societyId: SOCIETY_ID,
            status: 'INACTIVE',
            version: 2,
            createdAt: now,
            updatedAt: now,
          }),
        ),
      },
      Department: {},
      User: { countDocuments: vi.fn().mockReturnValue(queryChain(0)) },
    };

    const service = createMastersService({
      getDatabaseConnection: makeFakeConnection(models),
      authAuditRepository: { append },
      logger: mockLogger,
    });

    const dto = await service.updatePacsStatus(
      PACS_ID.toHexString(),
      { status: 'INACTIVE', reason: 'Seasonal closure', expectedVersion: 1 },
      undefined,
      adminMeta,
    );
    expect(dto.status).toBe('INACTIVE');
    expect(dto.version).toBe(2);
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PACS_STATUS_CHANGED',
        recordRef: 'P01',
        reason: 'Seasonal closure',
      }),
    );
  });
});

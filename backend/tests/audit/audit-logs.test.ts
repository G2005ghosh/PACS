import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import {
  createAuditQueryService,
  neutralizeCsvCell,
} from '../../src/modules/audit/services/auditQuery.service.js';
import { listAuditLogsQuerySchema } from '../../src/modules/audit/validators/audit.schemas.js';
import type { ResolvedUserScope } from '../../src/types/rbac.js';

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as unknown as Parameters<typeof createAuditQueryService>[0]['logger'];

const adminScope: ResolvedUserScope = {
  type: 'ALL',
  userId: new Types.ObjectId().toString(),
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

describe('Audit Logs read-only query, redaction & CSV safety', () => {
  it('neutralizes spreadsheet formula injection characters in CSV cells', () => {
    expect(neutralizeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(neutralizeCsvCell('+1+1')).toBe("'+1+1");
    expect(neutralizeCsvCell('-100')).toBe("'-100");
    expect(neutralizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(neutralizeCsvCell('normal text')).toBe('normal text');
  });

  it('redacts sensitive secrets, argon2 hashes, and JWTs inside exported CSV', () => {
    expect(neutralizeCsvCell('hash=$argon2id$v=19$m=65536,t=3,p=1$abc$xyz')).toContain(
      '[REDACTED_HASH]',
    );
    expect(neutralizeCsvCell('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.signaturepart')).toBe(
      '[REDACTED_JWT]',
    );
  });

  it('validates listAuditLogsQuerySchema bounds and rejects unknown keys', () => {
    const ok = listAuditLogsQuerySchema.safeParse({
      page: '2',
      limit: '50',
      outcome: 'DENIED',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
    });
    expect(ok.success).toBe(true);

    const tooLarge = listAuditLogsQuerySchema.safeParse({ limit: '500' });
    expect(tooLarge.success).toBe(false);

    const badDate = listAuditLogsQuerySchema.safeParse({ dateFrom: 'not-a-date' });
    expect(badDate.success).toBe(false);

    const extraKey = listAuditLogsQuerySchema.safeParse({ unknownField: 'x' });
    expect(extraKey.success).toBe(false);
  });

  it('redacts previousValue/updatedValue on listLogs and builds accurate summary counts', async () => {
    const id = new Types.ObjectId();
    const createdAt = new Date('2026-12-31T16:00:00.000Z');
    const mockModel = {
      find: vi.fn().mockReturnValue({
        sort: vi.fn().mockReturnValue({
          skip: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              lean: vi.fn().mockReturnValue({
                exec: vi.fn().mockResolvedValue([
                  {
                    _id: id,
                    actorUserId: null,
                    actorLoginId: 'admin',
                    actorRole: 'CENTRAL_ADMIN',
                    action: 'LOGIN_SUCCESS',
                    module: 'auth',
                    recordRef: 'admin',
                    recordId: null,
                    districtId: null,
                    societyId: null,
                    pacsId: null,
                    previousValue: { passwordHash: 'secret-hash', note: 'ok' },
                    updatedValue: { refreshToken: 'secret-tok', status: 'ACTIVE' },
                    outcome: 'SUCCESS',
                    severity: 'LOW',
                    reason: null,
                    requestId: 'req-1',
                    createdAt,
                  },
                ]),
              }),
            }),
          }),
        }),
      }),
      countDocuments: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(1) }),
      aggregate: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          {
            total: [{ count: 10 }],
            authSuccess: [{ count: 7 }],
            deniedOrFailed: [{ count: 2 }],
          },
        ]),
      }),
    };

    const fakeConn = {
      readyState: 1,
      models: {
        User: {},
        Session: {},
        PasswordResetToken: {},
        AuthAuditEvent: mockModel,
      },
      model: vi.fn(),
    } as unknown as Parameters<typeof createAuditQueryService>[0]['getDatabaseConnection'];

    const svc = createAuditQueryService({
      getDatabaseConnection: () => fakeConn as never,
      logger: mockLogger,
    });

    const listRes = await svc.listLogs(adminScope, { page: 1, limit: 20 });
    expect(listRes.logs).toHaveLength(1);
    expect((listRes.logs[0]?.previousValue as Record<string, unknown>)['passwordHash']).toBe(
      '[REDACTED]',
    );
    expect((listRes.logs[0]?.updatedValue as Record<string, unknown>)['refreshToken']).toBe(
      '[REDACTED]',
    );

    const summary = await svc.getSummary(adminScope, {});
    expect(summary).toEqual({
      totalEvents: 10,
      authSuccessCount: 7,
      deniedOrFailedCount: 2,
      immutability: 'APPEND_ONLY',
    });
  });
});

import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { createAnalyticsService } from '../../src/modules/analytics/services/analytics.service.js';
import { analyticsOverviewQuerySchema } from '../../src/modules/analytics/validators/analytics.schemas.js';
import type { ResolvedUserScope } from '../../src/types/rbac.js';

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as unknown as Parameters<typeof createAnalyticsService>[0]['logger'];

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

describe('Dashboard Analytics Service & Validator', () => {
  it('validates days bounds and rejects unknown query parameters', () => {
    expect(analyticsOverviewQuerySchema.safeParse({ days: '30' }).success).toBe(true);
    expect(analyticsOverviewQuerySchema.safeParse({ days: '0' }).success).toBe(false);
    expect(analyticsOverviewQuerySchema.safeParse({ days: '120' }).success).toBe(false);
    expect(analyticsOverviewQuerySchema.safeParse({ extra: '1' }).success).toBe(false);
  });

  it('returns accurate global user & session analytics for CENTRAL_ADMIN', async () => {
    const mockUserModel = {
      aggregate: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          {
            total: [{ count: 4 }],
            active: [{ count: 3 }],
            byRole: [
              { _id: 'DISTRICT_USER', count: 2 },
              { _id: 'CENTRAL_ADMIN', count: 1 },
              { _id: 'PACS_USER', count: 1 },
            ],
            byStatus: [
              { _id: 'ACTIVE', count: 3 },
              { _id: 'DEACTIVATED', count: 1 },
            ],
            creationTrend: [{ _id: '2026-12-31', count: 2 }],
          },
        ]),
      }),
      find: vi.fn(),
    };
    const mockSessionModel = {
      aggregate: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          {
            total: [{ count: 12 }],
            active: [{ count: 2 }],
            revoked: [{ count: 9 }],
            expired: [{ count: 1 }],
          },
        ]),
      }),
    };

    const fakeConn = {
      readyState: 1,
      models: {
        User: mockUserModel,
        Session: mockSessionModel,
        PasswordResetToken: {},
        AuthAuditEvent: {},
      },
      model: vi.fn(),
    } as unknown as Parameters<typeof createAnalyticsService>[0]['getDatabaseConnection'];

    const svc = createAnalyticsService({
      getDatabaseConnection: () => fakeConn as never,
      logger: mockLogger,
      now: () => new Date('2027-01-01T00:00:00.000Z'),
    });

    const overview = await svc.getOverview(adminScope, { days: 14 });
    expect(overview.users.totalUsers).toBe(4);
    expect(overview.users.activeUsers).toBe(3);
    expect(overview.users.inactiveOrLockedUsers).toBe(1);
    expect(overview.users.byRole).toHaveLength(3);
    expect(overview.sessions).toEqual({
      activeSessions: 2,
      revokedSessions: 9,
      expiredSessions: 1,
      totalSessions: 12,
    });
    expect(overview.dateWindow.timezone).toBe('Asia/Kolkata');
    expect(mockUserModel.find).not.toHaveBeenCalled();
  });

  it('scopes non-ALL roles by district and limits session aggregation to scoped user IDs', async () => {
    const districtId = new Types.ObjectId();
    const scopedUserId = new Types.ObjectId();
    const districtScope: ResolvedUserScope = {
      ...adminScope,
      type: 'DISTRICT',
      roleCode: 'DISTRICT_USER',
      districtId: districtId.toString(),
    };

    const mockUserModel = {
      aggregate: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          { total: [], active: [], byRole: [], byStatus: [], creationTrend: [] },
        ]),
      }),
      find: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            lean: vi.fn().mockReturnValue({
              exec: vi.fn().mockResolvedValue([{ _id: scopedUserId }]),
            }),
          }),
        }),
      }),
    };
    const mockSessionModel = {
      aggregate: vi.fn().mockReturnValue({
        exec: vi.fn().mockResolvedValue([
          { total: [], active: [], revoked: [], expired: [] },
        ]),
      }),
    };

    const fakeConn = {
      readyState: 1,
      models: {
        User: mockUserModel,
        Session: mockSessionModel,
        PasswordResetToken: {},
        AuthAuditEvent: {},
      },
      model: vi.fn(),
    } as unknown as Parameters<typeof createAnalyticsService>[0]['getDatabaseConnection'];

    const svc = createAnalyticsService({
      getDatabaseConnection: () => fakeConn as never,
      logger: mockLogger,
    });

    const overview = await svc.getOverview(districtScope, { days: 7 });
    expect(overview.users.totalUsers).toBe(0);
    expect(overview.sessions.totalSessions).toBe(0);
    expect(mockUserModel.find).toHaveBeenCalledWith(
      expect.objectContaining({ 'scope.districtId': districtId }),
    );
    expect(mockSessionModel.aggregate).toHaveBeenCalledWith(
      expect.arrayContaining([
        { $match: { userId: { $in: [scopedUserId] } } },
      ]),
    );
  });
});

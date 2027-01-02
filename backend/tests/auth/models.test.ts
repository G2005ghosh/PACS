/**
 * Unit tests for Phase 2 Mongoose auth schemas, redaction transforms, indexes,
 * append-only audit immutability, fail-closed DB readiness guards, and repository
 * atomic state transitions.
 *
 * Note: Uses disconnected Mongoose schema instances and mocked Mongoose models/connections;
 * NOT a live MongoDB integration test.
 */
import mongoose, { Types, type Connection } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import {
  AUDIT_ACTIONS,
  OFFICIAL_ROLES,
  SESSION_REVOKE_REASONS,
  USER_STATUSES,
} from '../../src/modules/auth/constants.js';
import {
  AuthAuditEventSchema,
  PasswordResetTokenSchema,
  SessionSchema,
  UserSchema,
  getAuthModels,
  requireAuthModels,
  toAuthSessionDto,
  toSafeUserDto,
} from '../../src/modules/auth/models/index.js';
import { createAuthAuditRepository } from '../../src/modules/auth/repositories/authAudit.repository.js';
import { createPasswordResetTokenRepository } from '../../src/modules/auth/repositories/passwordResetToken.repository.js';
import { createSessionRepository } from '../../src/modules/auth/repositories/session.repository.js';
import { createUserRepository } from '../../src/modules/auth/repositories/user.repository.js';
import type { DatabaseConnectionLike } from '../../src/database/mongoose.js';
import { ErrorCode, ServiceUnavailableError } from '../../src/shared/errors.js';

function makeDisconnectedConn(readyState: number): DatabaseConnectionLike {
  return {
    readyState,
    openUri: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    on: vi.fn(),
  };
}

function createIsolatedSchemaModels() {
  const conn = mongoose.createConnection();
  return getAuthModels(conn as unknown as Connection);
}

interface ChainableExec<T> {
  select: () => ChainableExec<T>;
  sort: () => ChainableExec<T>;
  limit: () => ChainableExec<T>;
  exec: () => Promise<T>;
}

function makeChainableExec<T = unknown>(value: T): ChainableExec<T> {
  const exec = vi.fn(async () => value);
  const chain: ChainableExec<T> = {
    select: vi.fn(() => chain),
    sort: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    exec,
  };
  return chain;
}

describe('auth/models schemas (roles, statuses, redaction, indexes, immutability)', () => {
  const isolatedModels = createIsolatedSchemaModels();

  it('enforces exact 7 official SRS roles and rejects OPERATOR_PREVIEW', async () => {
    expect(OFFICIAL_ROLES).toEqual([
      'CENTRAL_ADMIN',
      'SOCIETY_ADMIN',
      'CEO_DRC',
      'DISTRICT_USER',
      'PACS_USER',
      'ECOURSE_USER',
      'OTHER_USER',
    ]);
    expect(OFFICIAL_ROLES).not.toContain('OPERATOR_PREVIEW');

    for (const roleCode of OFFICIAL_ROLES) {
      const doc = new isolatedModels.User({
        loginId: `user.${roleCode.toLowerCase()}`,
        fullName: 'Test Official User',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHRzYWx0$hash',
        roleId: new Types.ObjectId(),
        roleCode,
        scope: { type: 'ALL' },
      });
      await expect(doc.validate()).resolves.toBeUndefined();
    }

    const rejectedRoleDoc = new isolatedModels.User({
      loginId: 'preview.user',
      fullName: 'Preview User',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHRzYWx0$hash',
      roleId: new Types.ObjectId(),
      roleCode: 'OPERATOR_PREVIEW',
      scope: { type: 'SELF' },
    });
    await expect(rejectedRoleDoc.validate()).rejects.toMatchObject({
      errors: {
        roleCode: expect.anything(),
      },
    });
  });

  it('enforces valid user statuses and rejects invalid statuses', async () => {
    expect(USER_STATUSES).toEqual(['ACTIVE', 'LOCKED', 'DEACTIVATED']);

    for (const status of USER_STATUSES) {
      const doc = new isolatedModels.User({
        loginId: 'status.check',
        fullName: 'Status Check',
        passwordHash: 'hashed',
        roleId: new Types.ObjectId(),
        roleCode: 'PACS_USER',
        scope: { type: 'PACS', pacsId: new Types.ObjectId() },
        status,
      });
      await expect(doc.validate()).resolves.toBeUndefined();
    }

    const invalidStatusDoc = new isolatedModels.User({
      loginId: 'status.bad',
      fullName: 'Status Bad',
      passwordHash: 'hashed',
      roleId: new Types.ObjectId(),
      roleCode: 'PACS_USER',
      scope: { type: 'PACS' },
      status: 'SUSPENDED',
    });
    await expect(invalidStatusDoc.validate()).rejects.toMatchObject({
      errors: {
        status: expect.anything(),
      },
    });
  });

  it('marks sensitive fields select: false and redacts secrets in toJSON/toObject/DTOs', () => {
    expect(UserSchema.path('passwordHash').options.select).toBe(false);
    expect(UserSchema.path('passwordHistory').options.select).toBe(false);
    expect(UserSchema.path('failedLoginAttempts').options.select).toBe(false);
    expect(UserSchema.path('lockUntil').options.select).toBe(false);
    expect(SessionSchema.path('refreshTokenHash').options.select).toBe(false);
    expect(PasswordResetTokenSchema.path('tokenHash').options.select).toBe(false);

    const userDoc = new isolatedModels.User({
      loginId: '  PACS.User1  ',
      fullName: 'PACS Officer',
      email: '  Officer@Example.ORG ',
      passwordHash: '$argon2id$secret-hash',
      pepperVersion: 2,
      passwordHistory: [{ hash: '$argon2id$old', pepperVersion: 1, changedAt: new Date() }],
      failedLoginAttempts: 3,
      lockUntil: new Date(Date.now() + 60_000),
      roleId: new Types.ObjectId(),
      roleCode: 'PACS_USER',
      allowPermissions: ['pacs:read'],
      denyPermissions: ['pacs:delete'],
      scope: { type: 'PACS', pacsId: new Types.ObjectId() },
      status: 'ACTIVE',
      isDeleted: false,
    });

    expect(userDoc.loginId).toBe('pacs.user1');
    expect(userDoc.email).toBe('officer@example.org');

    const userJson = userDoc.toJSON() as unknown as Record<string, unknown>;
    const userObj = userDoc.toObject() as unknown as Record<string, unknown>;
    for (const serialized of [userJson, userObj]) {
      expect(serialized['passwordHash']).toBeUndefined();
      expect(serialized['passwordHistory']).toBeUndefined();
      expect(serialized['pepperVersion']).toBeUndefined();
      expect(serialized['failedLoginAttempts']).toBeUndefined();
      expect(serialized['lockUntil']).toBeUndefined();
      expect(serialized['isDeleted']).toBeUndefined();
      expect(serialized['deletedAt']).toBeUndefined();
      expect(serialized['deletedBy']).toBeUndefined();
      expect(serialized['__v']).toBeUndefined();
    }

    const safeDto = toSafeUserDto(userDoc);
    expect(safeDto).toMatchObject({
      loginId: 'pacs.user1',
      fullName: 'PACS Officer',
      email: 'officer@example.org',
      roleCode: 'PACS_USER',
      status: 'ACTIVE',
      mustChangePassword: false,
      lastLoginAt: null,
    });
    expect(Object.keys(safeDto).sort()).toEqual(
      [
        'email',
        'fullName',
        'id',
        'lastLoginAt',
        'loginId',
        'mustChangePassword',
        'roleCode',
        'scope',
        'status',
      ].sort(),
    );

    const sessionDoc = new isolatedModels.Session({
      userId: userDoc._id,
      refreshTokenHash: 'a'.repeat(64),
      tokenFamilyId: 'family-1',
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const sessionJson = sessionDoc.toJSON() as unknown as Record<string, unknown>;
    expect(sessionJson['refreshTokenHash']).toBeUndefined();
    expect(sessionJson['__v']).toBeUndefined();

    const sessionDto = toAuthSessionDto(sessionDoc, sessionDoc._id.toString());
    expect(sessionDto.isCurrent).toBe(true);
    expect((sessionDto as unknown as Record<string, unknown>)['refreshTokenHash']).toBeUndefined();
    expect((sessionDto as unknown as Record<string, unknown>)['tokenFamilyId']).toBeUndefined();

    const resetDoc = new isolatedModels.PasswordResetToken({
      userId: userDoc._id,
      tokenHash: 'b'.repeat(64),
      ipAddress: '127.0.0.1',
      expiresAt: new Date(Date.now() + 1800_000),
    });
    const resetJson = resetDoc.toJSON() as unknown as Record<string, unknown>;
    expect(resetJson['tokenHash']).toBeUndefined();
    expect(resetJson['__v']).toBeUndefined();
  });

  it('defines partial unique indexes and TTL indexes on User, Session, and PasswordResetToken', () => {
    const userIndexes = UserSchema.indexes();
    expect(userIndexes).toEqual(
      expect.arrayContaining([
        [
          { loginId: 1 },
          expect.objectContaining({
            unique: true,
            partialFilterExpression: { isDeleted: false },
          }),
        ],
        [
          { email: 1 },
          expect.objectContaining({
            unique: true,
            partialFilterExpression: { isDeleted: false, email: { $type: 'string' } },
          }),
        ],
        [{ roleCode: 1, status: 1 }, expect.any(Object)],
      ]),
    );

    const sessionIndexes = SessionSchema.indexes();
    expect(sessionIndexes).toEqual(
      expect.arrayContaining([
        [{ refreshTokenHash: 1 }, expect.objectContaining({ unique: true })],
        [{ expiresAt: 1 }, expect.objectContaining({ expireAfterSeconds: 0 })],
      ]),
    );

    const resetIndexes = PasswordResetTokenSchema.indexes();
    expect(resetIndexes).toEqual(
      expect.arrayContaining([
        [{ tokenHash: 1 }, expect.objectContaining({ unique: true })],
        [{ expiresAt: 1 }, expect.objectContaining({ expireAfterSeconds: 0 })],
      ]),
    );
  });

  it('blocks updates and deletes on AuthAuditEvent at model and repository layers', async () => {
    const AuditModel = isolatedModels.AuthAuditEvent;

    const queryCalls = [
      () => AuditModel.updateOne({}, { reason: 'tampered' }).exec(),
      () => AuditModel.updateMany({}, { reason: 'tampered' }).exec(),
      () => AuditModel.findOneAndUpdate({}, { reason: 'tampered' }).exec(),
      () => AuditModel.replaceOne({}, { action: 'TAMPER' }).exec(),
      () => AuditModel.findOneAndReplace({}, { action: 'TAMPER' }).exec(),
      () => AuditModel.deleteOne({}).exec(),
      () => AuditModel.deleteMany({}).exec(),
      () => AuditModel.findOneAndDelete({}).exec(),
    ];

    for (const runQuery of queryCalls) {
      await expect(runQuery()).rejects.toThrow('audit_logs is append-only and immutable');
    }

    const existingDoc = new AuditModel({
      action: AUDIT_ACTIONS.LOGIN_SUCCESS,
      outcome: 'SUCCESS',
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
      requestId: 'req-1',
    });
    existingDoc.isNew = false;

    await expect(existingDoc.save()).rejects.toThrow('audit_logs is append-only and immutable');
    await expect(existingDoc.updateOne({ reason: 'tamper' }).exec()).rejects.toThrow(
      'audit_logs is append-only and immutable',
    );
    await expect(existingDoc.deleteOne().exec()).rejects.toThrow(
      'audit_logs is append-only and immutable',
    );

    // Ensure createdAt path itself is immutable
    expect(AuthAuditEventSchema.path('createdAt').options.immutable).toBe(true);
  });
});

describe('auth/repositories (fail-closed DB outage, redaction, atomic rotation & reset)', () => {
  it('fails closed with 503 SERVICE_UNAVAILABLE when connection is null or readyState !== 1', async () => {
    expect(() => requireAuthModels(() => null)).toThrow(ServiceUnavailableError);

    for (const readyState of [0, 2, 3]) {
      let caught: unknown;
      try {
        requireAuthModels(() => makeDisconnectedConn(readyState));
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ServiceUnavailableError);
      expect((caught as ServiceUnavailableError).statusCode).toBe(503);
      expect((caught as ServiceUnavailableError).code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
    }

    const userRepo = createUserRepository(() => null);
    const sessionRepo = createSessionRepository(() => makeDisconnectedConn(0));
    const resetRepo = createPasswordResetTokenRepository(() => makeDisconnectedConn(2));
    const auditRepo = createAuthAuditRepository(() => null);

    await expect(userRepo.findByNormalizedLoginIdForAuth('admin')).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
    await expect(sessionRepo.findById(new Types.ObjectId().toString())).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
    await expect(resetRepo.findActiveByTokenHash('abc', new Date())).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
    await expect(
      auditRepo.append({ action: AUDIT_ACTIONS.LOGIN_FAILED, outcome: 'FAILED' }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
  });

  it('AuthAuditRepository exposes only append/read methods and deep-redacts secrets before write', async () => {
    const createMock = vi.fn(async (doc: Record<string, unknown>) => doc);
    const mockConn = {
      readyState: 1,
      model: vi.fn(),
      models: {
        User: {},
        Session: {},
        PasswordResetToken: {},
        AuthAuditEvent: {
          create: createMock,
          find: vi.fn(() => makeChainableExec([])),
        },
      },
    } as unknown as Connection;

    const auditRepo = createAuthAuditRepository(() => mockConn);
    expect(Object.keys(auditRepo).sort()).toEqual(['append', 'findByActorUserId', 'findRecent']);

    await auditRepo.append({
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      outcome: 'SUCCESS',
      previousValue: {
        password: 'PlainPassword@123',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$abc$xyz',
        nested: {
          refreshToken: 'raw-refresh',
          resetToken: 'raw-reset',
          csrfToken: 'raw-csrf',
          pepper: 'secret-pepper',
          safeField: 'kept',
        },
      },
      updatedValue: {
        privateKey: '-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----',
        jwt: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123',
      },
      reason: 'Bearer top-secret-token and $argon2id$v=19$m=65536,t=3,p=1$salt$hash',
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const written = createMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(written['previousValue']).toEqual({
      password: '[REDACTED]',
      passwordHash: '[REDACTED]',
      nested: {
        refreshToken: '[REDACTED]',
        resetToken: '[REDACTED]',
        csrfToken: '[REDACTED]',
        pepper: '[REDACTED]',
        safeField: 'kept',
      },
    });
    expect(written['updatedValue']).toEqual({
      privateKey: '[REDACTED]',
      jwt: '[REDACTED_JWT]',
    });
    expect(String(written['reason'])).not.toContain('top-secret-token');
    expect(String(written['reason'])).not.toContain('$argon2id$');
  });

  it('SessionRepository.rotateSessionAtomic creates child, links parent, and detects reuse/races', async () => {
    const userId = new Types.ObjectId();
    const parentId = new Types.ObjectId();
    const childId = new Types.ObjectId();
    const originalExpiresAt = new Date(Date.now() + 8 * 3600_000);
    const now = new Date();

    const activeParent = {
      _id: parentId,
      userId,
      refreshTokenHash: 'parent-hash',
      tokenFamilyId: 'family-abc',
      expiresAt: originalExpiresAt,
      revokedAt: null,
    };

    const childDoc = {
      _id: childId,
      userId,
      refreshTokenHash: 'child-hash',
      tokenFamilyId: 'family-abc',
      expiresAt: originalExpiresAt,
      revokedAt: null,
    };

    const sessionModelMock = {
      findOne: vi.fn<() => ChainableExec<unknown>>(() => makeChainableExec<unknown>(activeParent)),
      create: vi.fn(async () => childDoc),
      findOneAndUpdate: vi.fn<() => ChainableExec<unknown>>(() =>
        makeChainableExec<unknown>({
          ...activeParent,
          revokedAt: now,
          revokedReason: SESSION_REVOKE_REASONS.ROTATED,
          replacedBySessionId: childId,
        }),
      ),
      updateMany: vi.fn(() => makeChainableExec({ modifiedCount: 1 })),
      updateOne: vi.fn(() => makeChainableExec({ modifiedCount: 1 })),
      deleteOne: vi.fn(() => makeChainableExec({ deletedCount: 1 })),
    };

    const mockConn = {
      readyState: 1,
      model: vi.fn(),
      models: {
        User: {},
        Session: sessionModelMock,
        PasswordResetToken: {},
        AuthAuditEvent: {},
      },
    } as unknown as Connection;

    const sessionRepo = createSessionRepository(() => mockConn);

    // 1. Normal atomic rotation preserves original expiresAt & tokenFamilyId
    const rotated = await sessionRepo.rotateSessionAtomic({
      parentRefreshTokenHash: 'parent-hash',
      newRefreshTokenHash: 'child-hash',
      ipAddress: '10.0.0.1',
      userAgent: 'Vitest',
      now,
    });
    expect(rotated.status).toBe('ROTATED');
    expect(sessionModelMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenFamilyId: 'family-abc',
        expiresAt: originalExpiresAt,
        refreshTokenHash: 'child-hash',
      }),
    );
    expect(sessionModelMock.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: parentId, refreshTokenHash: 'parent-hash', revokedAt: null },
      {
        $set: {
          revokedAt: now,
          revokedReason: SESSION_REVOKE_REASONS.ROTATED,
          replacedBySessionId: childId,
        },
      },
      { returnDocument: 'after' },
    );

    // 2. Concurrent race: findOneAndUpdate returns null -> deletes orphaned child & revokes family
    sessionModelMock.findOne.mockImplementationOnce(() => makeChainableExec(activeParent));
    sessionModelMock.findOneAndUpdate.mockImplementationOnce(() => makeChainableExec(null));

    const raceResult = await sessionRepo.rotateSessionAtomic({
      parentRefreshTokenHash: 'parent-hash',
      newRefreshTokenHash: 'child-hash-2',
      ipAddress: '10.0.0.2',
      userAgent: 'Vitest',
      now,
    });
    expect(raceResult).toMatchObject({
      status: 'REUSE_DETECTED',
      reason: 'CONCURRENT_RACE',
      tokenFamilyId: 'family-abc',
      userId: userId.toString(),
    });
    expect(sessionModelMock.deleteOne).toHaveBeenCalledWith({ _id: childId });
    expect(sessionModelMock.updateMany).toHaveBeenCalledWith(
      { tokenFamilyId: 'family-abc', revokedAt: null },
      {
        $set: {
          revokedAt: now,
          revokedReason: SESSION_REVOKE_REASONS.TOKEN_REUSE_DETECTED,
        },
      },
    );

    // 3. Replay on already-revoked parent -> revokes family & returns ALREADY_REVOKED
    sessionModelMock.findOne.mockImplementationOnce(() =>
      makeChainableExec({
        ...activeParent,
        revokedAt: new Date(now.getTime() - 1000),
        revokedReason: SESSION_REVOKE_REASONS.ROTATED,
      }),
    );

    const replayResult = await sessionRepo.rotateSessionAtomic({
      parentRefreshTokenHash: 'parent-hash',
      newRefreshTokenHash: 'child-hash-3',
      ipAddress: '10.0.0.3',
      userAgent: 'Vitest',
      now,
    });
    expect(replayResult).toMatchObject({
      status: 'REUSE_DETECTED',
      reason: 'ALREADY_REVOKED',
      tokenFamilyId: 'family-abc',
    });
  });

  it('PasswordResetTokenRepository.consumeSingleUseAtomic enforces atomic single-use consumption', async () => {
    const tokenId = new Types.ObjectId();
    const now = new Date();
    let consumed = false;

    const resetModelMock = {
      findOne: vi.fn(() => makeChainableExec({ _id: tokenId, usedAt: null })),
      findOneAndUpdate: vi.fn((filter: Record<string, unknown>) => {
        expect(filter).toEqual({
          _id: tokenId.toString(),
          usedAt: null,
          expiresAt: { $gt: now },
        });
        if (!consumed) {
          consumed = true;
          return makeChainableExec({ _id: tokenId, usedAt: now });
        }
        return makeChainableExec(null);
      }),
    };

    const mockConn = {
      readyState: 1,
      model: vi.fn(),
      models: {
        User: {},
        Session: {},
        PasswordResetToken: resetModelMock,
        AuthAuditEvent: {},
      },
    } as unknown as Connection;

    const resetRepo = createPasswordResetTokenRepository(() => mockConn);

    const [first, second] = await Promise.all([
      resetRepo.consumeSingleUseAtomic(tokenId.toString(), now),
      resetRepo.consumeSingleUseAtomic(tokenId.toString(), now),
    ]);

    expect(first).not.toBeNull();
    expect(second).toBeNull();
  });
});

import { randomBytes } from 'node:crypto';
import mongoose, { Schema, Types, type Connection } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseManager, type DatabaseManager } from '../../src/database/mongoose.js';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import { hashOpaqueToken } from '../../src/modules/auth/crypto/tokens.js';
import { getAuthModels, type AuthConnectionProvider } from '../../src/modules/auth/models/index.js';
import { createAuthAuditRepository } from '../../src/modules/auth/repositories/authAudit.repository.js';
import { createSessionRepository } from '../../src/modules/auth/repositories/session.repository.js';
import { getRbacModels } from '../../src/modules/rbac/models/index.js';
import { createDepartmentRepository } from '../../src/modules/rbac/repositories/department.repository.js';
import { createPermissionRepository } from '../../src/modules/rbac/repositories/permission.repository.js';
import { createPolicyVersionRepository } from '../../src/modules/rbac/repositories/policyVersion.repository.js';
import { createRbacUserRepository } from '../../src/modules/rbac/repositories/rbacUser.repository.js';
import { createRoleRepository } from '../../src/modules/rbac/repositories/role.repository.js';
import { createScopeService } from '../../src/modules/rbac/scope/scopeService.js';
import { createRbacService } from '../../src/modules/rbac/services/rbac.service.js';
import type { AuthenticatedPrincipal } from '../../src/types/auth.js';
import { redactUri } from '../../src/utils/redact.js';
import {
  assertSafeIntegrationMongoTarget,
  createSilentLogger,
  getIntegrationEnv,
  isTcpReachable,
} from './helpers.js';

const envConfig = getIntegrationEnv();
assertSafeIntegrationMongoTarget(envConfig.mongoUri, envConfig.mongoDatabaseName);

const mongoReachable = await isTcpReachable(envConfig.mongoUri, 1500);

if (!mongoReachable && envConfig.requireLiveMongo) {
  throw new Error(
    `INTEGRATION_REQUIRE_MONGO=true but MongoDB is unreachable at ${redactUri(envConfig.mongoUri)}`,
  );
}

const TEST_PEPPER_V1 = 'integration-test-pepper-secret-at-least-32-chars!!';

describe.skipIf(!mongoReachable)(
  `MongoDB Live Replica-Set Integration [${envConfig.target}]`,
  () => {
    const logger = createSilentLogger();
    let dbManager: DatabaseManager;
    let connection: Connection;
    let getConnection: AuthConnectionProvider;

    beforeAll(async () => {
      assertSafeIntegrationMongoTarget(envConfig.mongoUri, envConfig.mongoDatabaseName);
      dbManager = createDatabaseManager({
        env: {
          MONGODB_URI: envConfig.mongoUri,
          MONGODB_DATABASE_NAME: envConfig.mongoDatabaseName,
          NODE_ENV: 'development',
        },
        logger,
      });
      await dbManager.connect();
      const rawConn = dbManager.getConnection();
      if (rawConn === null || rawConn.readyState !== 1) {
        throw new Error('Failed to establish live MongoDB connection');
      }
      assertSafeIntegrationMongoTarget(envConfig.mongoUri, rawConn.db?.databaseName);
      connection = rawConn as unknown as Connection;
      getConnection = () => dbManager.getConnection();

      // Ensure all schema indexes exist before running index/constraint assertions
      const authModels = getAuthModels(connection);
      const rbacModels = getRbacModels(connection);
      await Promise.all([
        authModels.User.syncIndexes(),
        authModels.Session.syncIndexes(),
        authModels.PasswordResetToken.syncIndexes(),
        authModels.AuthAuditEvent.syncIndexes(),
        rbacModels.Permission.syncIndexes(),
        rbacModels.Role.syncIndexes(),
        rbacModels.Department.syncIndexes(),
      ]);
    });

    beforeEach(async () => {
      assertSafeIntegrationMongoTarget(envConfig.mongoUri, connection.db?.databaseName);
      const collections = await connection.db!.listCollections().toArray();
      for (const col of collections) {
        if (!col.name.startsWith('system.')) {
          await connection.db!.collection(col.name).deleteMany({});
        }
      }
    });

    afterAll(async () => {
      if (dbManager !== undefined) {
        await dbManager.disconnect();
      }
    });

    it('connects to a writable MongoDB Replica Set and reports healthy', async () => {
      const hello = (await connection.db!.admin().command({ hello: 1 })) as {
        setName?: string;
        isWritablePrimary?: boolean;
      };
      expect(typeof hello.setName).toBe('string');
      expect(hello.setName!.length).toBeGreaterThan(0);
      expect(hello.isWritablePrimary).toBe(true);

      const health = await dbManager.getHealth();
      expect(health.status).toBe('up');
    });

    it('commits and rolls back multi-document ACID transactions', async () => {
      const { User, AuthAuditEvent } = getAuthModels(connection);
      const roleId = new Types.ObjectId();
      const passwordHasher = createPasswordHasher({
        AUTH_PEPPER_CURRENT_VERSION: 1,
        AUTH_PEPPERS: { 1: TEST_PEPPER_V1 },
        AUTH_ARGON2_SALT_LENGTH: 16,
      });
      const password = await passwordHasher.hashPassword('Str0ng!Pass#2026');

      // Rollback scenario
      const rollbackSession = await connection.startSession();
      try {
        await expect(
          rollbackSession.withTransaction(async () => {
            await User.create(
              [
                {
                  loginId: 'tx_rollback_user',
                  fullName: 'Rollback User',
                  roleId,
                  roleCode: 'PACS_USER',
                  status: 'ACTIVE',
                  passwordHash: password.hash,
                  pepperVersion: 1,
                  scope: { type: 'PACS', pacsId: new Types.ObjectId() },
                },
              ],
              { session: rollbackSession },
            );
            throw new Error('Simulated mid-transaction abort');
          }),
        ).rejects.toThrow('Simulated mid-transaction abort');
      } finally {
        await rollbackSession.endSession();
      }

      const abortedUser = await User.findOne({ loginId: 'tx_rollback_user' }).exec();
      expect(abortedUser).toBeNull();

      // Commit scenario
      const commitSession = await connection.startSession();
      try {
        await commitSession.withTransaction(async () => {
          const [created] = await User.create(
            [
              {
                loginId: 'tx_commit_user',
                fullName: 'Commit User',
                roleId,
                roleCode: 'PACS_USER',
                status: 'ACTIVE',
                passwordHash: password.hash,
                pepperVersion: 1,
                scope: { type: 'PACS', pacsId: new Types.ObjectId() },
              },
            ],
            { session: commitSession },
          );
          await AuthAuditEvent.create(
            [
              {
                actorUserId: created!._id,
                actorLoginId: 'tx_commit_user',
                actorRole: 'PACS_USER',
                action: 'USER_CREATED',
                module: 'rbac',
                outcome: 'SUCCESS',
                severity: 'LOW',
                ipAddress: '127.0.0.1',
                userAgent: 'integration-test',
                requestId: 'req-tx-1',
              },
            ],
            { session: commitSession },
          );
        });
      } finally {
        await commitSession.endSession();
      }

      const committedUser = await User.findOne({ loginId: 'tx_commit_user' }).exec();
      const committedAudit = await AuthAuditEvent.findOne({
        actorLoginId: 'tx_commit_user',
      }).exec();
      expect(committedUser).not.toBeNull();
      expect(committedAudit).not.toBeNull();
    });

    it('rotates sessions atomically and detects refresh-token reuse', async () => {
      const { User, Session } = getAuthModels(connection);
      const user = await User.create({
        loginId: 'session_user',
        fullName: 'Session User',
        roleId: new Types.ObjectId(),
        roleCode: 'DISTRICT_USER',
        status: 'ACTIVE',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHNhbHRzYWx0c2FsdA$hash',
        pepperVersion: 1,
        scope: { type: 'DISTRICT', districtId: new Types.ObjectId() },
      });

      const sessionRepo = createSessionRepository(getConnection);
      const token1Hash = hashOpaqueToken(randomBytes(32).toString('hex'));
      const token2Hash = hashOpaqueToken(randomBytes(32).toString('hex'));
      const token3Hash = hashOpaqueToken(randomBytes(32).toString('hex'));
      const familyId = randomBytes(16).toString('hex');
      const now = new Date();

      const created = await sessionRepo.createSession({
        userId: user._id.toString(),
        refreshTokenHash: token1Hash,
        tokenFamilyId: familyId,
        ipAddress: '127.0.0.1',
        userAgent: 'vitest-int',
        expiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),
        now,
      });

      const rotated = await sessionRepo.rotateSessionAtomic({
        parentRefreshTokenHash: token1Hash,
        newRefreshTokenHash: token2Hash,
        ipAddress: '127.0.0.1',
        userAgent: 'vitest-int',
        now: new Date(now.getTime() + 1000),
      });
      expect(rotated.status).toBe('ROTATED');
      if (rotated.status === 'ROTATED') {
        expect(rotated.parentSession._id.toString()).toBe(created._id.toString());
        expect(rotated.newSession.tokenFamilyId).toBe(familyId);
      }

      // Replay parent token -> REUSE_DETECTED
      const replay = await sessionRepo.rotateSessionAtomic({
        parentRefreshTokenHash: token1Hash,
        newRefreshTokenHash: token3Hash,
        ipAddress: '127.0.0.1',
        userAgent: 'vitest-int',
        now: new Date(now.getTime() + 2000),
      });
      expect(replay.status).toBe('REUSE_DETECTED');

      const remainingActive = await Session.countDocuments({
        tokenFamilyId: familyId,
        revokedAt: null,
      }).exec();
      expect(remainingActive).toBe(0);

      const childAfterReplay = await Session.findOne({
        tokenFamilyId: familyId,
        revokedReason: 'TOKEN_REUSE_DETECTED',
      }).exec();
      expect(childAfterReplay).not.toBeNull();
    });

    it('enforces unique, partial-unique, and TTL indexes plus schema validation', async () => {
      const { User, Session, PasswordResetToken } = getAuthModels(connection);
      const { Role, Permission } = getRbacModels(connection);
      const roleId = new Types.ObjectId();

      // Partial unique loginId: allows re-using loginId if prior record is soft-deleted
      await User.create({
        loginId: 'dup_login',
        fullName: 'Deleted User',
        roleId,
        roleCode: 'PACS_USER',
        status: 'DEACTIVATED',
        isDeleted: true,
        passwordHash: 'hash1',
        pepperVersion: 1,
        scope: { type: 'PACS', pacsId: new Types.ObjectId() },
      });

      const activeUser = await User.create({
        loginId: 'dup_login',
        fullName: 'Active User',
        roleId,
        roleCode: 'PACS_USER',
        status: 'ACTIVE',
        isDeleted: false,
        passwordHash: 'hash2',
        pepperVersion: 1,
        scope: { type: 'PACS', pacsId: new Types.ObjectId() },
      });
      expect(activeUser.loginId).toBe('dup_login');

      // Duplicate active loginId must fail with E11000
      await expect(
        User.create({
          loginId: 'dup_login',
          fullName: 'Duplicate Active User',
          roleId,
          roleCode: 'PACS_USER',
          status: 'ACTIVE',
          isDeleted: false,
          passwordHash: 'hash3',
          pepperVersion: 1,
          scope: { type: 'PACS', pacsId: new Types.ObjectId() },
        }),
      ).rejects.toMatchObject({ code: 11000 });

      // Invalid role OPERATOR_PREVIEW rejected by Mongoose schema
      await expect(
        User.create({
          loginId: 'op_preview_user',
          fullName: 'Invalid Role',
          roleId,
          roleCode: 'OPERATOR_PREVIEW' as never,
          status: 'ACTIVE',
          passwordHash: 'hash4',
          pepperVersion: 1,
          scope: { type: 'ALL' },
        }),
      ).rejects.toThrow();

      // Verify TTL indexes on sessions and password_reset_tokens
      const sessionIndexes = await Session.collection.listIndexes().toArray();
      const sessionTtl = sessionIndexes.find(
        (idx) =>
          (idx['key'] as Record<string, unknown> | undefined)?.['expiresAt'] === 1 &&
          idx['expireAfterSeconds'] === 0,
      );
      expect(sessionTtl).toBeDefined();

      const resetIndexes = await PasswordResetToken.collection.listIndexes().toArray();
      const resetTtl = resetIndexes.find(
        (idx) =>
          (idx['key'] as Record<string, unknown> | undefined)?.['expiresAt'] === 1 &&
          idx['expireAfterSeconds'] === 0,
      );
      expect(resetTtl).toBeDefined();

      const roleIndexes = await Role.collection.listIndexes().toArray();
      expect(roleIndexes.some((idx) => idx['unique'] === true)).toBe(true);

      const permIndexes = await Permission.collection.listIndexes().toArray();
      expect(permIndexes.some((idx) => idx['unique'] === true)).toBe(true);
    });

    it('enforces append-only immutability on audit_logs', async () => {
      const { AuthAuditEvent } = getAuthModels(connection);
      const auditRepo = createAuthAuditRepository(getConnection);

      const appended = await auditRepo.append({
        actorLoginId: 'audit_tester',
        actorRole: 'CENTRAL_ADMIN',
        action: 'LOGIN_SUCCESS',
        module: 'auth',
        outcome: 'SUCCESS',
        severity: 'LOW',
        ipAddress: '127.0.0.1',
        userAgent: 'vitest',
        requestId: 'req-audit-1',
        previousValue: { password: 'secret-should-redact' },
      });

      expect(appended.previousValue).toEqual({ password: '[REDACTED]' });

      await expect(
        AuthAuditEvent.updateOne({ _id: appended._id }, { $set: { outcome: 'FAILURE' } }).exec(),
      ).rejects.toThrow(/immutable/i);

      await expect(AuthAuditEvent.deleteOne({ _id: appended._id }).exec()).rejects.toThrow(
        /immutable/i,
      );

      await expect(
        AuthAuditEvent.findOneAndUpdate(
          { _id: appended._id },
          { $set: { reason: 'tamper' } },
        ).exec(),
      ).rejects.toThrow(/immutable/i);
    });

    it('seeds RBAC metadata idempotently and enforces cross-scope database queries', async () => {
      const rbacService = createRbacService({
        rbacUserRepository: createRbacUserRepository(getConnection),
        roleRepository: createRoleRepository(getConnection),
        permissionRepository: createPermissionRepository(getConnection),
        policyVersionRepository: createPolicyVersionRepository(getConnection),
        logger,
      });

      const firstSeed = await rbacService.seedRbacMetadata(connection);
      const secondSeed = await rbacService.seedRbacMetadata(connection);
      expect(firstSeed.permissionsUpserted).toBe(78);
      expect(firstSeed.rolesCreated).toBe(7);
      expect(secondSeed.rolesCreated).toBe(0);
      expect(secondSeed.permissionsUpserted).toBe(78);

      const { Role, Permission } = getRbacModels(connection);
      expect(await Role.countDocuments({ isDeleted: false }).exec()).toBe(7);
      expect(await Permission.countDocuments({ isDeleted: false }).exec()).toBe(78);

      // Register a temporary scoped collection to test real MongoDB $and scoped queries
      const scopedModelName = 'IntegrationScopedRecord';
      const existingModel = connection.models[scopedModelName];
      const ScopedRecord =
        existingModel ??
        connection.model(
          scopedModelName,
          new Schema({
            title: { type: String, required: true },
            districtId: { type: Schema.Types.ObjectId, required: true },
            isDeleted: { type: Boolean, default: false },
          }),
        );

      const districtA = new Types.ObjectId();
      const districtB = new Types.ObjectId();
      const [recA, recB] = await ScopedRecord.insertMany([
        { title: 'District A Item', districtId: districtA, isDeleted: false },
        { title: 'District B Item', districtId: districtB, isDeleted: false },
      ]);

      const deptRepo = createDepartmentRepository(getConnection);
      const scopeService = createScopeService({
        departmentLookup: {
          findActiveById: (id) => deptRepo.findActiveById(id),
        },
        logger,
      });

      const districtUserPrincipal: AuthenticatedPrincipal = {
        userId: new Types.ObjectId().toString(),
        loginId: 'dist_user_a',
        fullName: 'District User A',
        roleCode: 'DISTRICT_USER',
        roleId: new Types.ObjectId().toString(),
        status: 'ACTIVE',
        mustChangePassword: false,
        allowPermissions: [],
        denyPermissions: [],
        sessionId: new Types.ObjectId().toString(),
        jti: randomBytes(16).toString('hex'),
        tokenVersion: 1,
        scope: {
          type: 'DISTRICT',
          districtId: districtA.toString(),
          societyId: null,
          pacsId: null,
          departmentId: null,
          districtIds: [],
          societyIds: [],
          pacsIds: [],
          assignedCourseIds: [],
        },
      };

      const { scopeFilter } = await scopeService.resolveAndBuildFilter(districtUserPrincipal);
      const rows = await scopeService.scopedFind(ScopedRecord as never, scopeFilter, {
        isDeleted: false,
      });
      expect(rows).toHaveLength(1);
      expect((rows[0] as Record<string, unknown>)['title']).toBe('District A Item');

      // Cross-district IDOR attempt using recB ObjectId must fail closed (403)
      await expect(
        scopeService.scopedFindByIdOrForbid(
          ScopedRecord as never,
          scopeFilter,
          recB!._id.toString(),
        ),
      ).rejects.toMatchObject({ statusCode: 403 });

      const allowedDoc = await scopeService.scopedFindByIdOrForbid(
        ScopedRecord as never,
        scopeFilter,
        recA!._id.toString(),
      );
      expect((allowedDoc as Record<string, unknown>)['title']).toBe('District A Item');
    });

    it('handles unreachable MongoDB connection failures gracefully without crashing', async () => {
      const badDb = createDatabaseManager({
        env: {
          MONGODB_URI: 'mongodb://127.0.0.1:27999/unreachable_db?serverSelectionTimeoutMS=500',
          NODE_ENV: 'development',
        },
        logger,
        createConnection: () => {
          const conn = mongoose.createConnection();
          // Override short timeout for deterministic fast failure check
          const origOpen = conn.openUri.bind(conn);
          conn.openUri = (uri: string, opts?: mongoose.ConnectOptions) =>
            origOpen(uri, { ...opts, serverSelectionTimeoutMS: 500, connectTimeoutMS: 500 });
          return conn as unknown as ReturnType<
            NonNullable<Parameters<typeof createDatabaseManager>[0]['createConnection']>
          >;
        },
      });

      await expect(badDb.connect()).rejects.toThrow();
      const health = await badDb.getHealth();
      expect(health.status).toBe('down');
      await badDb.disconnect();
    });
  },
);

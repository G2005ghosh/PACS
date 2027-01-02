import { Types } from 'mongoose';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createPasswordHasher } from '../../src/modules/auth/crypto/password.js';
import {
  assertBootstrapAllowed,
  BOOTSTRAP_ADMIN_ENV_VAR,
  BOOTSTRAP_AUDIT_ACTION,
  bootstrapInitialCentralAdmin,
  validateBootstrapAdminInput,
} from '../../src/modules/rbac/services/bootstrapAdmin.service.js';
import {
  formatBootstrapCliError,
  stripTerminalEscapeSequences,
} from '../../src/scripts/bootstrapAdmin.js';

const TEST_PEPPER = 'bootstrap-unit-test-pepper-at-least-32-bytes!!';

function createMockConnection(options: { hasExistingAdmin?: boolean; hasExistingLogin?: boolean }) {
  const roleId = new Types.ObjectId();
  const createdUsers: Record<string, unknown>[] = [];
  const auditEvents: Record<string, unknown>[] = [];

  const mockUserModel = {
    exists: vi.fn((query: Record<string, unknown>) => ({
      exec: async () => {
        if (query['roleCode'] === 'CENTRAL_ADMIN' && options.hasExistingAdmin) {
          return { _id: new Types.ObjectId() };
        }
        if (typeof query['loginId'] === 'string' && options.hasExistingLogin) {
          return { _id: new Types.ObjectId() };
        }
        return null;
      },
    })),
    create: vi.fn(async (doc: Record<string, unknown>) => {
      const saved = {
        _id: new Types.ObjectId(),
        ...doc,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      createdUsers.push(saved);
      return saved;
    }),
  };

  const mockRoleModel = {
    findOne: vi.fn(() => ({
      exec: async () => ({
        _id: roleId,
        code: 'CENTRAL_ADMIN',
        isActive: true,
        isDeleted: false,
      }),
    })),
    findOneAndUpdate: vi.fn(() => ({
      exec: async () => ({ _id: roleId, code: 'CENTRAL_ADMIN', isActive: true, isDeleted: false }),
    })),
  };

  const mockPermissionModel = {
    findOneAndUpdate: vi.fn(() => ({
      exec: async () => ({ _id: new Types.ObjectId(), isActive: true, isDeleted: false }),
    })),
  };

  const mockAuditModel = {
    create: vi.fn(async (doc: Record<string, unknown>) => {
      const saved = { _id: new Types.ObjectId(), ...doc, createdAt: new Date() };
      auditEvents.push(saved);
      return saved;
    }),
  };

  const mockSettingsCollection = {
    findOne: vi.fn(async () => ({ key: 'rbac.policyVersion', value: 1 })),
    updateOne: vi.fn(async () => ({ acknowledged: true })),
  };

  const conn = {
    readyState: 1,
    db: {
      collection: vi.fn(() => mockSettingsCollection),
    },
    models: {
      User: mockUserModel,
      Role: mockRoleModel,
      Permission: mockPermissionModel,
      AuthAuditEvent: mockAuditModel,
    },
    model: vi.fn((name: string) => conn.models[name as keyof typeof conn.models]),
  };

  return { conn, roleId, createdUsers, auditEvents, mockUserModel };
}

describe('Initial CENTRAL_ADMIN Bootstrap Service (MOCKED MongoDB, REAL Argon2id)', () => {
  const logger = pino({ level: 'silent' });
  const passwordHasher = createPasswordHasher({
    AUTH_PEPPER_CURRENT_VERSION: 1,
    AUTH_PEPPERS: { 1: TEST_PEPPER },
    AUTH_ARGON2_SALT_LENGTH: 16,
  });

  it('fails closed when ALLOW_INITIAL_ADMIN_BOOTSTRAP is not "true"', () => {
    expect(() => assertBootstrapAllowed({})).toThrow(/disabled/i);
    expect(() => assertBootstrapAllowed({ [BOOTSTRAP_ADMIN_ENV_VAR]: 'false' })).toThrow(
      /disabled/i,
    );
    expect(() => assertBootstrapAllowed({ [BOOTSTRAP_ADMIN_ENV_VAR]: '1' })).toThrow(/disabled/i);
    expect(() => assertBootstrapAllowed({ [BOOTSTRAP_ADMIN_ENV_VAR]: 'true' })).not.toThrow();
  });

  it('refuses repeated bootstrap when an active CENTRAL_ADMIN already exists', async () => {
    const { conn, mockUserModel } = createMockConnection({ hasExistingAdmin: true });

    await expect(
      bootstrapInitialCentralAdmin(
        {
          connection: conn as never,
          passwordHasher,
          logger,
          envFlags: { [BOOTSTRAP_ADMIN_ENV_VAR]: 'true' },
        },
        {
          loginId: 'second.admin',
          fullName: 'Second Admin',
          password: 'Str0ng!Password#2026',
          confirmPassword: 'Str0ng!Password#2026',
        },
      ),
    ).rejects.toThrow(/already exists/i);

    expect(mockUserModel.create).not.toHaveBeenCalled();
  });

  it('rejects mismatched or weak passwords without creating any user', async () => {
    const { conn, mockUserModel } = createMockConnection({});

    await expect(
      bootstrapInitialCentralAdmin(
        {
          connection: conn as never,
          passwordHasher,
          logger,
          envFlags: { [BOOTSTRAP_ADMIN_ENV_VAR]: 'true' },
        },
        {
          loginId: 'init.admin',
          fullName: 'Initial Admin',
          password: 'Str0ng!Password#2026',
          confirmPassword: 'Different!Password#2026',
        },
      ),
    ).rejects.toThrow(/invalid/i);

    await expect(
      bootstrapInitialCentralAdmin(
        {
          connection: conn as never,
          passwordHasher,
          logger,
          envFlags: { [BOOTSTRAP_ADMIN_ENV_VAR]: 'true' },
        },
        {
          loginId: 'init.admin',
          fullName: 'Initial Admin',
          password: 'short',
          confirmPassword: 'short',
        },
      ),
    ).rejects.toThrow();

    expect(mockUserModel.create).not.toHaveBeenCalled();
  });

  it('allows flexible Login IDs and passwords without mandatory character classes (10-128 chars)', () => {
    for (const loginId of ['admin', 'soubhadra', 'admin@pacs', 'AdminUser']) {
      const pw = `my${loginId}simplepass`;
      const result = validateBootstrapAdminInput(
        {
          loginId,
          fullName: 'Project Owner',
          password: pw,
          confirmPassword: pw,
        },
        passwordHasher,
      );
      expect(result.loginId).toBe(loginId.trim().toLowerCase());
      expect(result.password).toBe(pw);
    }

    expect(() =>
      validateBootstrapAdminInput(
        {
          loginId: 'admin',
          fullName: 'Project Owner',
          password: 'a'.repeat(129),
          confirmPassword: 'a'.repeat(129),
        },
        passwordHasher,
      ),
    ).toThrow();
  });

  it('creates initial CENTRAL_ADMIN with real Argon2id+pepper hash, ALL scope, and secret-free audit log', async () => {
    const { conn, roleId, createdUsers, auditEvents } = createMockConnection({});
    const plainPassword = 'Unique!InitAdmin#2026';

    const result = await bootstrapInitialCentralAdmin(
      {
        connection: conn as never,
        passwordHasher,
        logger,
        envFlags: { [BOOTSTRAP_ADMIN_ENV_VAR]: 'true' },
      },
      {
        loginId: '  Init.Admin  ',
        fullName: 'Initial System Administrator',
        email: 'admin@example.org',
        password: plainPassword,
        confirmPassword: plainPassword,
      },
    );

    expect(result.user.loginId).toBe('init.admin');
    expect(result.user.roleCode).toBe('CENTRAL_ADMIN');
    expect(result.user.scope.type).toBe('ALL');
    expect(result.user.status).toBe('ACTIVE');
    expect(createdUsers).toHaveLength(1);

    const saved = createdUsers[0]!;
    expect(saved['roleId']).toEqual(roleId);
    expect(saved['passwordHash']).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(saved['passwordHash']).not.toContain(plainPassword);
    expect(saved['pepperVersion']).toBe(1);

    const verified = await passwordHasher.verifyPassword(
      plainPassword,
      String(saved['passwordHash']),
      1,
    );
    expect(verified).toBe(true);

    expect(auditEvents).toHaveLength(1);
    const auditSerialized = JSON.stringify(auditEvents[0]);
    expect(auditEvents[0]!['action']).toBe(BOOTSTRAP_AUDIT_ACTION);
    expect(auditSerialized).not.toContain(plainPassword);
    expect(auditSerialized).not.toContain(String(saved['passwordHash']));
  });

  it('reports exact field-level validation failures without leaking password values', () => {
    const secretAttempt = 'BadPass123';
    let caught: unknown;
    try {
      validateBootstrapAdminInput(
        {
          loginId: 'a!',
          fullName: 'X',
          email: 'not-an-email',
          password: secretAttempt,
          confirmPassword: `${secretAttempt}X`,
        },
        passwordHasher,
      );
    } catch (err) {
      caught = err;
    }

    const formatted = formatBootstrapCliError(caught);
    expect(formatted).toContain('loginId');
    expect(formatted).toContain('fullName');
    expect(formatted).toContain('email');
    expect(formatted).toContain('confirmPassword');
    expect(formatted).not.toContain(secretAttempt);
  });

  it('normalizes loginId/fullName/email without altering password bytes and strips terminal escapes', () => {
    const passwordWithSpace = '  Str0ng!Pass#2026  ';
    const validated = validateBootstrapAdminInput(
      {
        loginId: '  Sys.Admin_01  ',
        fullName: '  System Admin  ',
        email: '  ADMIN@EXAMPLE.ORG  ',
        password: passwordWithSpace,
        confirmPassword: passwordWithSpace,
      },
      passwordHasher,
    );

    expect(validated.loginId).toBe('sys.admin_01');
    expect(validated.fullName).toBe('System Admin');
    expect(validated.email).toBe('admin@example.org');
    expect(validated.password).toBe(passwordWithSpace);

    expect(stripTerminalEscapeSequences('\u001b[200~My!Pass#1234\u001b[201~')).toBe('My!Pass#1234');
    expect(stripTerminalEscapeSequences('My!\u001b[A\u001b[BPass#1234')).toBe('My!Pass#1234');
  });
});

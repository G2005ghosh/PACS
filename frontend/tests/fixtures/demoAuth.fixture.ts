/**
 * TEST-ONLY AUTHENTICATION FIXTURES — NEVER IMPORT INTO `frontend/src/**`.
 * Isolated unit-test fixtures for timestamp/audit-pipeline and error-handler checks.
 */
import type { DataScope, RoleKey } from '../../src/types/index.ts';
import { createCanonicalTimestamp } from '../../src/utils/dateTime.ts';

export type TestOfficialRoleKey = Exclude<RoleKey, 'OPERATOR_PREVIEW'>;

export interface TestAuthAccount {
  loginId: string;
  testPasscode: string;
  fullName: string;
  roleKey: TestOfficialRoleKey;
  roleLabel: string;
  scope: DataScope;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface TestAuthSession {
  userId?: string;
  loginId: string;
  fullName: string;
  roleKey: TestOfficialRoleKey;
  scope?: DataScope;
  authenticatedAt: string;
  authenticatedAtMs?: number;
  sessionRef?: string;
}

export const TEST_LOGIN_ROLE_OPTIONS: { value: TestOfficialRoleKey; label: string }[] = [
  { value: 'CENTRAL_ADMIN', label: 'CENTRAL_ADMIN — Central / System Administrator' },
  { value: 'SOCIETY_ADMIN', label: 'SOCIETY_ADMIN — Society Administrator' },
  { value: 'CEO_DRC', label: 'CEO_DRC — CEO / DRCs' },
  { value: 'DISTRICT_USER', label: 'DISTRICT_USER — District User' },
  { value: 'PACS_USER', label: 'PACS_USER — PACS User' },
  { value: 'ECOURSE_USER', label: 'E_COURSE_USER — e-Course User' },
  { value: 'OTHER_USER', label: 'OTHER_USER — Other Authorized Users' },
];

export const TEST_AUTH_ACCOUNTS: TestAuthAccount[] = [
  {
    loginId: 'admin.fixture',
    testPasscode: 'Fixture@Admin1',
    fullName: 'Test Central Admin',
    roleKey: 'CENTRAL_ADMIN',
    roleLabel: 'CENTRAL_ADMIN',
    scope: { type: 'ALL', userFullName: 'Test Central Admin', loginId: 'admin.fixture' },
    status: 'ACTIVE',
  },
  {
    loginId: 'sa.fixture',
    testPasscode: 'Fixture@Society1',
    fullName: 'Test Society Admin',
    roleKey: 'SOCIETY_ADMIN',
    roleLabel: 'SOCIETY_ADMIN',
    scope: {
      type: 'SOCIETY',
      district: 'Eastport',
      society: 'North Valley Coop',
      userFullName: 'Test Society Admin',
      loginId: 'sa.fixture',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'ceo.fixture',
    testPasscode: 'Fixture@Ceo1',
    fullName: 'Test CEO DRC',
    roleKey: 'CEO_DRC',
    roleLabel: 'CEO_DRC',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      userFullName: 'Test CEO DRC',
      loginId: 'ceo.fixture',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'du.fixture',
    testPasscode: 'Fixture@District1',
    fullName: 'Test District User',
    roleKey: 'DISTRICT_USER',
    roleLabel: 'DISTRICT_USER',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      department: 'District Monitoring Cell',
      departmentLevel: 'DISTRICT',
      userFullName: 'Test District User',
      loginId: 'du.fixture',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'pacs.fixture',
    testPasscode: 'Fixture@Pacs1',
    fullName: 'Test PACS User',
    roleKey: 'PACS_USER',
    roleLabel: 'PACS_USER',
    scope: {
      type: 'PACS',
      district: 'Eastport',
      society: 'North Valley Coop',
      pacs: 'Greenfield PACS-101',
      userFullName: 'Test PACS User',
      loginId: 'pacs.fixture',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'ecourse.fixture',
    testPasscode: 'Fixture@Course1',
    fullName: 'Test e-Course User',
    roleKey: 'ECOURSE_USER',
    roleLabel: 'E_COURSE_USER',
    scope: {
      type: 'COURSE_ONLY',
      district: 'Westridge',
      assignedCourseIds: ['COURSE-PACS-101'],
      userFullName: 'Test e-Course User',
      loginId: 'ecourse.fixture',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'other.fixture',
    testPasscode: 'Fixture@Other1',
    fullName: 'Test Other User',
    roleKey: 'OTHER_USER',
    roleLabel: 'OTHER_USER',
    scope: {
      type: 'CUSTOM',
      districtIds: ['Riverdale'],
      department: 'Asset Management Cell',
      userFullName: 'Test Other User',
      loginId: 'other.fixture',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'inactive.fixture',
    testPasscode: 'Fixture@Inactive1',
    fullName: 'Disabled Fixture Account',
    roleKey: 'DISTRICT_USER',
    roleLabel: 'DISTRICT_USER (Inactive)',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      userFullName: 'Disabled Fixture Account',
      loginId: 'inactive.fixture',
    },
    status: 'INACTIVE',
  },
];

export function authenticateTestFixtureUser(
  rawLoginId: string,
  rawPassword: string,
  selectedRole: TestOfficialRoleKey,
):
  | { ok: true; session: TestAuthSession }
  | { ok: false; code: 'INVALID_CREDENTIALS' | 'ACCOUNT_INACTIVE' | 'ROLE_MISMATCH'; message: string } {
  const loginId = rawLoginId.trim().toLowerCase();
  const matched = TEST_AUTH_ACCOUNTS.find((a) => a.loginId.toLowerCase() === loginId);
  if (!matched || matched.testPasscode !== rawPassword) {
    return {
      ok: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid Login ID or Password.',
    };
  }
  if (matched.status !== 'ACTIVE') {
    return {
      ok: false,
      code: 'ACCOUNT_INACTIVE',
      message: 'Account inactive.',
    };
  }
  if (matched.roleKey !== selectedRole) {
    return {
      ok: false,
      code: 'ROLE_MISMATCH',
      message: 'Selected role mismatch.',
    };
  }
  const { occurredAt, timestampMs } = createCanonicalTimestamp();
  return {
    ok: true,
    session: {
      userId: matched.loginId,
      loginId: matched.loginId,
      fullName: matched.fullName,
      roleKey: matched.roleKey,
      scope: { ...matched.scope },
      authenticatedAt: occurredAt,
      authenticatedAtMs: timestampMs,
    },
  };
}

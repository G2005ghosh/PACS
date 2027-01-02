import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  canAccessNav,
  canEscalateOwnRole,
  canPreviewRole,
  canVerifySolution,
  evaluateDataScope,
  filterRecordsByScope,
  hasPermission,
  isScopeEmpty,
} from '../src/utils/rbac.ts';
import {
  TEST_ASSETS as DEMO_ASSETS,
  TEST_ATTENDANCE as DEMO_ATTENDANCE,
  TEST_BANK_ACCOUNTS as DEMO_BANK_ACCOUNTS,
  TEST_COMPLAINTS as DEMO_COMPLAINTS,
  TEST_FILES as DEMO_FILES,
  TEST_PACS_BANK as DEMO_PACS_BANK,
  TEST_UPLOADS as DEMO_UPLOADS,
  TEST_USERS as DEMO_USERS,
  TEST_ROLE_PROFILES as ROLE_PROFILES,
} from './fixtures/demoData.fixture.ts';
import {
  TEST_AUTH_ACCOUNTS as DEMO_AUTH_ACCOUNTS,
  TEST_LOGIN_ROLE_OPTIONS as LOGIN_ROLE_OPTIONS,
} from './fixtures/demoAuth.fixture.ts';
import type { DataScope, NavKey, RoleKey, RoleProfile, ScopedResource } from '../src/types/index.ts';

function getById<T extends { id: string }>(items: T[], id: string): T {
  const found = items.find((item) => item.id === id);
  assert.ok(found, `Expected demo fixture with id "${id}" to exist`);
  return found;
}

describe('RBAC & Organizational-Scope Isolation', () => {
  it('District A vs District B: DISTRICT_USER (Eastport) denied Westridge/Riverdale and allowed Eastport', () => {
    const du = ROLE_PROFILES.DISTRICT_USER;
    const subject = { roleKey: du.key, scope: du.scope, permissions: du.permissions };

    // Complaints
    const eastportComplaint = getById(DEMO_COMPLAINTS, 'c1');
    const westridgeComplaint = getById(DEMO_COMPLAINTS, 'c2');
    const riverdaleComplaint = getById(DEMO_COMPLAINTS, 'c4');
    assert.equal(evaluateDataScope(subject, { module: 'complaints', district: eastportComplaint.district, society: eastportComplaint.society, pacs: eastportComplaint.pacs }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'complaints', district: westridgeComplaint.district, society: westridgeComplaint.society, pacs: westridgeComplaint.pacs }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'complaints', district: riverdaleComplaint.district, society: riverdaleComplaint.society, pacs: riverdaleComplaint.pacs }).allowed, false);

    // Uploads
    const eastportUpload = getById(DEMO_UPLOADS, 'up1');
    const westridgeUpload = getById(DEMO_UPLOADS, 'up2');
    const riverdaleUpload = getById(DEMO_UPLOADS, 'up3');
    assert.equal(evaluateDataScope(subject, { module: 'uploads', district: eastportUpload.jurisdiction }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'uploads', district: westridgeUpload.jurisdiction }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'uploads', district: riverdaleUpload.jurisdiction }).allowed, false);

    // PACS-Bank comparison
    const eastportPb = getById(DEMO_PACS_BANK, 'pb1');
    const westridgePb = getById(DEMO_PACS_BANK, 'pb3');
    const riverdalePb = getById(DEMO_PACS_BANK, 'pb4');
    assert.equal(evaluateDataScope(subject, { module: 'pacs_bank_status', district: eastportPb.district, society: eastportPb.society, pacs: eastportPb.pacsName }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'pacs_bank_status', district: westridgePb.district, society: westridgePb.society, pacs: westridgePb.pacsName }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'pacs_bank_status', district: riverdalePb.district, society: riverdalePb.society, pacs: riverdalePb.pacsName }).allowed, false);

    // Assets
    const eastportAsset = getById(DEMO_ASSETS, 'a1');
    const westridgeAsset = getById(DEMO_ASSETS, 'a3');
    const riverdaleAsset = getById(DEMO_ASSETS, 'a4');
    assert.equal(evaluateDataScope(subject, { module: 'assets', district: eastportAsset.district, society: eastportAsset.society, pacs: eastportAsset.pacs }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'assets', district: westridgeAsset.district, society: westridgeAsset.society, pacs: westridgeAsset.pacs }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'assets', district: riverdaleAsset.district, society: riverdaleAsset.society, pacs: riverdaleAsset.pacs }).allowed, false);

    // Users
    const eastportUser = getById(DEMO_USERS, 'u4');
    const westridgeUser = getById(DEMO_USERS, 'u6');
    const riverdaleUser = getById(DEMO_USERS, 'u7');
    assert.equal(evaluateDataScope(subject, { module: 'users', district: eastportUser.district }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'users', district: westridgeUser.district }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'users', district: riverdaleUser.district }).allowed, false);

    // Bulk filtering
    const scopedComplaints = filterRecordsByScope(subject, DEMO_COMPLAINTS, (c) => ({
      module: 'complaints',
      district: c.district,
      society: c.society,
      pacs: c.pacs,
    }));
    assert.deepEqual(scopedComplaints.map((c) => c.id), ['c1', 'c3']);
  });

  it('PACS A vs PACS B: PACS_USER (Greenfield PACS-101) denied Oakwood PACS-105 / Hilltop PACS-204 and allowed Greenfield PACS-101', () => {
    const pacsUser = ROLE_PROFILES.PACS_USER;
    const subject = { roleKey: pacsUser.key, scope: pacsUser.scope, permissions: pacsUser.permissions };

    const greenfieldCases: ScopedResource[] = [
      { module: 'complaints', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101' },
      { module: 'uploads', jurisdiction: 'Greenfield PACS-101' },
      { module: 'pacs_bank_status', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101', pacsCode: 'PACS-101' },
      { module: 'assets', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101' },
      { module: 'bank_accounts', ownerType: 'PACS', ownerName: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop' },
    ];
    for (const res of greenfieldCases) {
      assert.equal(evaluateDataScope(subject, res).allowed, true, `Expected Greenfield PACS-101 access for ${res.module}`);
    }

    const otherPacsCases: ScopedResource[] = [
      { module: 'complaints', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105' },
      { module: 'complaints', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204' },
      { module: 'pacs_bank_status', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105', pacsCode: 'PACS-105' },
      { module: 'pacs_bank_status', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204', pacsCode: 'PACS-204' },
      { module: 'assets', district: 'Eastport', society: 'North Valley Coop', pacs: 'Oakwood PACS-105' },
      { module: 'assets', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204' },
      { module: 'bank_accounts', ownerType: 'PACS', ownerName: 'Oakwood PACS-105', district: 'Eastport', society: 'North Valley Coop' },
      { module: 'bank_accounts', ownerType: 'SOCIETY', ownerName: 'North Valley Coop', district: 'Eastport', society: 'North Valley Coop' },
    ];
    for (const res of otherPacsCases) {
      assert.equal(evaluateDataScope(subject, res).allowed, false, `Expected denial for ${res.module} (${res.pacs || res.ownerName})`);
    }
  });

  it('Society A vs Society B & PRM-04: SOCIETY_ADMIN (North Valley Coop) denied other societies and ownerType OTHER', () => {
    const sa = ROLE_PROFILES.SOCIETY_ADMIN;
    const subject = { roleKey: sa.key, scope: sa.scope, permissions: sa.permissions };

    // Allowed within North Valley Coop (with or without "(Demo)" suffix)
    assert.equal(evaluateDataScope(subject, { module: 'complaints', district: 'Eastport', society: 'North Valley Coop', pacs: 'Greenfield PACS-101' }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'assets', district: 'Eastport', society: 'North Valley Coop (Demo)', pacs: 'Oakwood PACS-105' }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'bank_accounts', ownerType: 'PACS', ownerName: 'Greenfield PACS-101', district: 'Eastport', society: 'North Valley Coop' }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'bank_accounts', ownerType: 'SOCIETY', ownerName: 'North Valley Coop', district: 'Eastport', society: 'North Valley Coop' }).allowed, true);

    // Denied for Sunhill Farmers Society & Lakeview Agro Coop
    assert.equal(evaluateDataScope(subject, { module: 'complaints', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204' }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'complaints', district: 'Riverdale', society: 'Lakeview Agro Coop', pacs: 'Rivermouth PACS-302' }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'pacs_bank_status', district: 'Westridge', society: 'Sunhill Farmers Society', pacs: 'Hilltop PACS-204' }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'assets', district: 'Riverdale', society: 'Lakeview Agro Coop', pacs: 'Rivermouth PACS-302' }).allowed, false);

    // PRM-04: bank_accounts ownerType 'OTHER' or missing ownerType denied
    const otherOwnerBank = evaluateDataScope(subject, {
      module: 'bank_accounts',
      ownerType: 'OTHER',
      ownerName: 'North Valley Coop',
      district: 'Eastport',
      society: 'North Valley Coop',
    });
    assert.equal(otherOwnerBank.allowed, false);
    assert.equal(otherOwnerBank.reason, 'DENIED_BANK_OWNER_TYPE_MISMATCH');

    const missingOwnerType = evaluateDataScope(subject, {
      module: 'bank_accounts',
      ownerName: 'North Valley Coop',
      district: 'Eastport',
      society: 'North Valley Coop',
    });
    assert.equal(missingOwnerType.allowed, false);
    assert.equal(missingOwnerType.reason, 'DENIED_MISSING_OWNER_TYPE');
  });

  it('e-Course User Isolation: ECOURSE_USER denied all operational PACS navs and records', () => {
    const ec = ROLE_PROFILES.ECOURSE_USER;
    const subject = { roleKey: ec.key, scope: ec.scope, permissions: ec.permissions };

    const forbiddenNavs: NavKey[] = [
      'uploads',
      'complaints',
      'solutions',
      'attendance',
      'pacs-bank-status',
      'loans-banks',
      'assets',
      'files',
      'reports',
      'users',
      'settings',
      'audit-logs',
    ];
    for (const nav of forbiddenNavs) {
      assert.equal(canAccessNav(ec, nav), false, `ECOURSE_USER must be denied nav "${nav}"`);
    }
    assert.equal(canAccessNav(ec, 'dashboard'), true);
    assert.equal(canAccessNav(ec, 'notifications'), true);

    const operationalRecords: ScopedResource[] = [
      { module: 'complaints', district: 'Westridge', pacs: 'Hilltop PACS-204' },
      { module: 'uploads', district: 'Westridge', jurisdiction: 'Westridge' },
      { module: 'attendance', district: 'Westridge', pacs: 'Hilltop PACS-204' },
      { module: 'pacs_bank_status', district: 'Westridge', pacs: 'Hilltop PACS-204' },
      { module: 'bank_accounts', ownerType: 'PACS', district: 'Westridge', ownerName: 'Hilltop PACS-204' },
      { module: 'assets', district: 'Westridge', pacs: 'Hilltop PACS-204' },
      { module: 'files', originDistrict: 'Westridge', originPacs: 'Hilltop PACS-204' },
      { module: 'users', district: 'Westridge' },
    ];
    for (const rec of operationalRecords) {
      const res = evaluateDataScope(subject, rec);
      assert.equal(res.allowed, false);
      assert.equal(res.reason, 'DENIED_COURSE_ONLY_ISOLATION');
    }

    assert.equal(evaluateDataScope(subject, { module: 'ecourse', courseId: 'COURSE-PACS-101' }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'ecourse', courseId: 'COURSE-OTHER-999' }).allowed, false);
    assert.equal(
      filterRecordsByScope(subject, DEMO_ATTENDANCE, (a) => ({
        module: 'attendance',
        district: a.district,
        society: a.society,
        pacs: a.pacs,
      })).length,
      0,
    );
  });

  it('Fail-Closed CUSTOM & COURSE_ONLY: empty permissions or empty/missing scopes fail closed', () => {
    const emptyPermCustom: RoleProfile = {
      ...ROLE_PROFILES.OTHER_USER,
      permissions: [],
    };
    assert.equal(hasPermission(emptyPermCustom, 'assets:update'), false);
    assert.equal(hasPermission(emptyPermCustom, 'files:forward'), false);

    const emptyCustomScopes: DataScope[] = [
      { type: 'CUSTOM', districtIds: [], societyIds: [], pacsIds: [] },
      { type: 'CUSTOM' },
      { type: 'CUSTOM', districtIds: ['   '], societyIds: [], pacsIds: [] },
    ];

    for (const emptyScope of emptyCustomScopes) {
      assert.equal(isScopeEmpty(emptyScope), true);
      assert.equal(hasPermission(ROLE_PROFILES.OTHER_USER, 'assets:update', emptyScope), false);
      assert.equal(canAccessNav(ROLE_PROFILES.OTHER_USER, 'assets', emptyScope), false);
      assert.equal(canAccessNav(ROLE_PROFILES.OTHER_USER, 'files', emptyScope), false);

      const evalRes = evaluateDataScope(
        { roleKey: 'OTHER_USER', scope: emptyScope, permissions: ROLE_PROFILES.OTHER_USER.permissions },
        { module: 'assets', district: 'Riverdale', pacs: 'Rivermouth PACS-302' },
      );
      assert.equal(evalRes.allowed, false);
      assert.equal(evalRes.reason, 'SCOPE_EMPTY_DENIED');

      const filtered = filterRecordsByScope(
        { roleKey: 'OTHER_USER', scope: emptyScope, permissions: ROLE_PROFILES.OTHER_USER.permissions },
        DEMO_ASSETS,
        (a) => ({ module: 'assets', district: a.district, society: a.society, pacs: a.pacs }),
      );
      assert.deepEqual(filtered, []);
    }

    const emptyCourseScopes: DataScope[] = [
      { type: 'COURSE_ONLY', assignedCourseIds: [] },
      { type: 'COURSE_ONLY' },
    ];
    for (const emptyCourseScope of emptyCourseScopes) {
      assert.equal(isScopeEmpty(emptyCourseScope), true);
      assert.equal(hasPermission(ROLE_PROFILES.ECOURSE_USER, 'courses:view', emptyCourseScope), false);
      assert.equal(canAccessNav(ROLE_PROFILES.ECOURSE_USER, 'dashboard', emptyCourseScope), false);
      const evalRes = evaluateDataScope(
        { roleKey: 'ECOURSE_USER', scope: emptyCourseScope, permissions: [] },
        { module: 'ecourse', courseId: 'COURSE-PACS-101' },
      );
      assert.equal(evalRes.allowed, false);
      assert.equal(evalRes.reason, 'SCOPE_EMPTY_DENIED');
    }

    assert.equal(isScopeEmpty(null), true);
    assert.equal(isScopeEmpty(undefined), true);
  });

  it('File Movement Dual-Scope (PRM-01): allows origin OR currentHolder/currentDepartment/participant, denies unrelated', () => {
    const du = ROLE_PROFILES.DISTRICT_USER;
    const subject = { roleKey: du.key, scope: du.scope, permissions: du.permissions };

    // Origin in scope (Eastport)
    const eastportFile = getById(DEMO_FILES, 'f1');
    assert.equal(
      evaluateDataScope(subject, {
        module: 'files',
        originDistrict: eastportFile.originDistrict,
        originPacs: eastportFile.originPacs,
        currentHolder: eastportFile.currentHolder,
        currentDepartment: eastportFile.currentDepartment,
        movements: eastportFile.movements,
      }).allowed,
      true,
    );

    // Out-of-scope origin (Riverdale), but currentHolder matches Kavita Sharma (Demo)
    assert.equal(
      evaluateDataScope(subject, {
        module: 'files',
        originDistrict: 'Riverdale',
        originPacs: 'Rivermouth PACS-302',
        currentHolder: 'Kavita Sharma (Demo)',
        currentDepartment: 'Audit & Verification Wing',
      }).allowed,
      true,
    );

    // Out-of-scope origin (Riverdale), but currentDepartment matches District Monitoring Cell
    assert.equal(
      evaluateDataScope(subject, {
        module: 'files',
        originDistrict: 'Riverdale',
        originPacs: 'Rivermouth PACS-302',
        currentHolder: 'Other Officer (Demo)',
        currentDepartment: 'District Monitoring Cell',
      }).allowed,
      true,
    );

    // Out-of-scope origin (Riverdale), user is movement participant
    assert.equal(
      evaluateDataScope(subject, {
        module: 'files',
        originDistrict: 'Riverdale',
        originPacs: 'Rivermouth PACS-302',
        currentHolder: 'Other Officer (Demo)',
        currentDepartment: 'HQ Office',
        movements: [{ from: 'Kavita Sharma (Demo)', to: 'Other Officer (Demo)' }],
      }).allowed,
      true,
    );

    // Unrelated Westridge / HQ Office file denied
    const westridgeFile = getById(DEMO_FILES, 'f3');
    const unrelatedRes = evaluateDataScope(subject, {
      module: 'files',
      originDistrict: westridgeFile.originDistrict,
      originPacs: westridgeFile.originPacs,
      currentHolder: westridgeFile.currentHolder,
      currentDepartment: westridgeFile.currentDepartment,
      movements: westridgeFile.movements,
    });
    assert.equal(unrelatedRes.allowed, false);
    assert.equal(unrelatedRes.reason, 'DENIED_FILE_OUT_OF_SCOPE');
  });

  it('Separation of Duties & Governance: Verifier != Submitter, Preview/Escalation locks, OPERATOR_PREVIEW limits', () => {
    // Verifier != Submitter
    assert.equal(canVerifySolution('Kavita Sharma (Demo)', 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution('Kavita Sharma', 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution('Ramesh Nair (Demo)', 'Kavita Sharma (Demo)'), true);
    assert.equal(canVerifySolution(undefined, 'Kavita Sharma (Demo)'), false);

    // Preview & self-escalation
    const allRoles: RoleKey[] = [
      'CENTRAL_ADMIN',
      'SOCIETY_ADMIN',
      'CEO_DRC',
      'DISTRICT_USER',
      'PACS_USER',
      'ECOURSE_USER',
      'OTHER_USER',
      'OPERATOR_PREVIEW',
    ];
    for (const r of allRoles) {
      assert.equal(canPreviewRole(r), r === 'CENTRAL_ADMIN');
    }
    assert.equal(canPreviewRole(undefined), false);
    assert.equal(canEscalateOwnRole(), false);

    // OPERATOR_PREVIEW governance & privilege boundaries
    const op = ROLE_PROFILES.OPERATOR_PREVIEW;
    assert.equal(op.isProvisional, true);
    assert.match(op.scopeBadge, /\[PROVISIONAL\]/);
    assert.equal(LOGIN_ROLE_OPTIONS.some((opt) => (opt.value as string) === 'OPERATOR_PREVIEW'), false);
    assert.equal(DEMO_AUTH_ACCOUNTS.some((acc) => (acc.roleKey as string) === 'OPERATOR_PREVIEW'), false);

    const forbiddenPerms = [
      'users:view',
      'roles:configure',
      'settings:configure',
      'audit:view',
      'assets:dispose',
      'pacs:change_status',
      'bank_accounts:reveal_sensitive',
    ];
    for (const perm of forbiddenPerms) {
      assert.equal(hasPermission(op, perm), false, `OPERATOR_PREVIEW must be denied "${perm}"`);
    }

    assert.equal(canAccessNav(op, 'users'), false);
    assert.equal(canAccessNav(op, 'settings'), false);
    assert.equal(canAccessNav(op, 'audit-logs'), false);
    assert.equal(canAccessNav(op, 'loans-banks'), false);

    // Bank accounts list stays non-empty and scoped checks still apply
    assert.ok(DEMO_BANK_ACCOUNTS.length >= 3);
  });
});

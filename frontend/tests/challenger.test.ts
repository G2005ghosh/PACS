import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canAccessNav,
  canVerifySolution,
  evaluateDataScope,
  filterRecordsByScope,
  hasPermission,
  isScopeEmpty,
  normalizeOrgName,
} from '../src/utils/rbac.ts';
import { validateSafeReturnUrl } from '../src/utils/errorHandler.ts';
import { redactAuditText } from '../src/services/auditService.ts';
import {
  TEST_ASSETS as DEMO_ASSETS,
  TEST_ATTENDANCE as DEMO_ATTENDANCE,
  TEST_BANK_ACCOUNTS as DEMO_BANK_ACCOUNTS,
  TEST_COMPLAINTS as DEMO_COMPLAINTS,
  TEST_FILES as DEMO_FILES,
  TEST_NOTIFICATIONS as DEMO_NOTIFICATIONS,
  TEST_PACS as DEMO_PACS,
  TEST_PACS_BANK as DEMO_PACS_BANK,
  TEST_UPLOADS as DEMO_UPLOADS,
  TEST_USERS as DEMO_USERS,
  TEST_ROLE_PROFILES as ROLE_PROFILES,
} from './fixtures/demoData.fixture.ts';
import type { DataScope, NavKey } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

describe('Gate 2 Challenger — Boundary & Security Probes', () => {
  it('CUSTOM with empty/whitespace/demo-only districtIds fails closed', () => {
    const scopes: DataScope[] = [
      { type: 'CUSTOM', districtIds: [''] },
      { type: 'CUSTOM', districtIds: ['   '] },
      { type: 'CUSTOM', districtIds: ['\t\n'] },
      { type: 'CUSTOM', districtIds: ['(Demo)'] },
      { type: 'CUSTOM', societyIds: ['  '], pacsIds: [''] },
    ];

    for (const s of scopes) {
      assert.equal(isScopeEmpty(s), true, `Expected isScopeEmpty=true for ${JSON.stringify(s)}`);
      assert.equal(hasPermission(ROLE_PROFILES.OTHER_USER, 'assets:update', s), false);
      assert.equal(canAccessNav(ROLE_PROFILES.OTHER_USER, 'assets', s), false);
      const res = evaluateDataScope(
        { roleKey: 'OTHER_USER', scope: s, permissions: ROLE_PROFILES.OTHER_USER.permissions },
        { module: 'assets', district: 'Riverdale', pacs: 'Rivermouth PACS-302' },
      );
      assert.equal(res.allowed, false);
      assert.equal(res.reason, 'SCOPE_EMPTY_DENIED');
    }
  });

  it('canAccessNav fails closed when scope is explicitly null (must match isScopeEmpty/hasPermission)', () => {
    assert.equal(isScopeEmpty(null), true);
    assert.equal(hasPermission(ROLE_PROFILES.OTHER_USER, 'assets:update', null), false);
    assert.equal(canAccessNav(ROLE_PROFILES.OTHER_USER, 'assets', null), false);
    assert.equal(canAccessNav(ROLE_PROFILES.DISTRICT_USER, 'complaints', null), false);
  });

  it('COURSE_ONLY with empty/whitespace assignedCourseIds fails closed & ECOURSE_USER denied reports/users/cross-user notifications', () => {
    const emptyCourseScopes: DataScope[] = [
      { type: 'COURSE_ONLY', assignedCourseIds: [''] },
      { type: 'COURSE_ONLY', assignedCourseIds: ['   '] },
    ];
    for (const s of emptyCourseScopes) {
      assert.equal(isScopeEmpty(s), true);
      assert.equal(hasPermission(ROLE_PROFILES.ECOURSE_USER, 'courses:view', s), false);
      assert.equal(canAccessNav(ROLE_PROFILES.ECOURSE_USER, 'dashboard', s), false);
      assert.equal(canAccessNav(ROLE_PROFILES.ECOURSE_USER, 'notifications', s), false);
    }

    const ec = ROLE_PROFILES.ECOURSE_USER;
    const subject = { roleKey: ec.key, scope: ec.scope, permissions: ec.permissions };

    assert.equal(evaluateDataScope(subject, { module: 'reports', district: 'Westridge' }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'reports', district: 'Westridge' }).reason, 'DENIED_COURSE_ONLY_ISOLATION');
    assert.equal(evaluateDataScope(subject, { module: 'users', district: 'Westridge' }).allowed, false);
    assert.equal(evaluateDataScope(subject, { module: 'users', district: 'Westridge' }).reason, 'DENIED_COURSE_ONLY_ISOLATION');

    // Notifications: self-scoped allowed, other user denied
    assert.equal(evaluateDataScope(subject, { module: 'notifications', loginId: 'ecourse.01' }).allowed, true);
    assert.equal(evaluateDataScope(subject, { module: 'notifications', loginId: 'du.eastport' }).allowed, false);
  });

  it('OPERATOR_PREVIEW and DISTRICT_USER fail closed when resource district is undefined or empty', () => {
    for (const roleKey of ['OPERATOR_PREVIEW', 'DISTRICT_USER'] as const) {
      const prof = ROLE_PROFILES[roleKey];
      const subject = { roleKey: prof.key, scope: prof.scope, permissions: prof.permissions };

      for (const districtVal of [undefined, '', '   ']) {
        for (const mod of ['complaints', 'uploads', 'pacs_bank_status', 'assets', 'attendance'] as const) {
          const res = evaluateDataScope(subject, { module: mod, district: districtVal });
          assert.equal(res.allowed, false, `${roleKey} must deny ${mod} with district=${String(districtVal)}`);
        }
        const bankRes = evaluateDataScope(subject, {
          module: 'bank_accounts',
          ownerType: 'PACS',
          ownerName: 'Greenfield PACS-101',
          district: districtVal,
        });
        assert.equal(bankRes.allowed, false, `${roleKey} must deny bank_accounts with district=${String(districtVal)}`);
      }
    }
  });

  it('PRM-01 (files): empty/undefined or partial substring currentHolder does not match; exact canonical name matches', () => {
    const du = ROLE_PROFILES.DISTRICT_USER;
    const subject = { roleKey: du.key, scope: du.scope, permissions: du.permissions };

    // Out-of-scope origin + empty/undefined/partial currentHolder -> denied
    for (const holder of [undefined, '', '   ', 'Kavita', 'Sharma', 'Kavita S']) {
      const res = evaluateDataScope(subject, {
        module: 'files',
        originDistrict: 'Riverdale',
        originPacs: 'Rivermouth PACS-302',
        currentHolder: holder,
        currentDepartment: 'HQ Office',
      });
      assert.equal(res.allowed, false, `Partial/empty holder "${String(holder)}" must not match`);
    }

    // Canonical match (case/whitespace/(Demo) normalized) -> allowed
    const exactRes = evaluateDataScope(subject, {
      module: 'files',
      originDistrict: 'Riverdale',
      originPacs: 'Rivermouth PACS-302',
      currentHolder: '  kavita   sharma ',
      currentDepartment: 'HQ Office',
    });
    assert.equal(exactRes.allowed, true);
  });

  it('PRM-04 (bank_accounts): ownerType OTHER/missing denied; PACS_USER denied SOCIETY-owned account in same society', () => {
    const pacsUser = ROLE_PROFILES.PACS_USER;
    const pacsSubject = { roleKey: pacsUser.key, scope: pacsUser.scope, permissions: pacsUser.permissions };

    // PACS_USER in Greenfield PACS-101 (North Valley Coop) cannot read SOCIETY-owned account ba3 in North Valley Coop
    const socBank = DEMO_BANK_ACCOUNTS.find((b) => b.id === 'ba3')!;
    const pacsReadingSoc = evaluateDataScope(pacsSubject, {
      module: 'bank_accounts',
      ownerType: socBank.ownerType,
      ownerName: socBank.ownerName,
      district: socBank.district,
      society: socBank.society,
    });
    assert.equal(pacsReadingSoc.allowed, false);
    assert.equal(pacsReadingSoc.reason, 'DENIED_BANK_OWNER_TYPE_MISMATCH');

    // OTHER or missing ownerType denied for PACS_USER, SOCIETY_ADMIN, DISTRICT_USER
    for (const roleKey of ['PACS_USER', 'SOCIETY_ADMIN', 'DISTRICT_USER'] as const) {
      const prof = ROLE_PROFILES[roleKey];
      const subject = { roleKey: prof.key, scope: prof.scope, permissions: prof.permissions };
      const missingRes = evaluateDataScope(subject, {
        module: 'bank_accounts',
        ownerName: 'Greenfield PACS-101',
        district: 'Eastport',
        society: 'North Valley Coop',
        pacs: 'Greenfield PACS-101',
      });
      assert.equal(missingRes.allowed, false);
      assert.equal(missingRes.reason, 'DENIED_MISSING_OWNER_TYPE');

      if (roleKey !== 'DISTRICT_USER') {
        const otherRes = evaluateDataScope(subject, {
          module: 'bank_accounts',
          ownerType: 'OTHER',
          ownerName: 'Greenfield PACS-101',
          district: 'Eastport',
          society: 'North Valley Coop',
          pacs: 'Greenfield PACS-101',
        });
        assert.equal(otherRes.allowed, false);
        assert.equal(otherRes.reason, 'DENIED_BANK_OWNER_TYPE_MISMATCH');
      }
    }
  });

  it('canVerifySolution blocks case/whitespace variants of submitter and empty/undefined verifiers', () => {
    assert.equal(canVerifySolution('kavita sharma (demo)', 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution('  KAVITA   SHARMA  ', 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution(undefined, 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution('', 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution('   ', 'Kavita Sharma (Demo)'), false);
    assert.equal(canVerifySolution('Meera Kulkarni (Demo)', 'Kavita Sharma (Demo)'), true);
  });

  it('validateSafeReturnUrl rejects mixed-case schemes, CRLF, backslashes, double slashes, and URL-encoded slash/backslash bypasses', () => {
    const unsafe = [
      'JavaScript:alert(1)',
      'jAvAsCrIpT:alert(document.domain)',
      '//evil.com',
      '///evil.com',
      '/\\evil.com',
      '/dashboard\r\nSet-Cookie:a=b',
      '/%2f/evil.com',
      '/%2Fevil.com',
      '/%252f/evil.com',
      '/%5cevil.com',
      '/%2flogin',
      '/%6cogin',
      '/%E0%A4%A',
    ];
    for (const candidate of unsafe) {
      assert.equal(
        validateSafeReturnUrl(candidate),
        '/dashboard',
        `Expected unsafe returnUrl "${candidate}" to sanitize to /dashboard`,
      );
    }
  });

  it('OPERATOR_PREVIEW dataset consistency: non-empty Eastport widgets and zero Westridge/Riverdale leaks', () => {
    const op = ROLE_PROFILES.OPERATOR_PREVIEW;
    const subject = { roleKey: op.key, scope: op.scope, permissions: op.permissions };

    const pb = filterRecordsByScope(subject, DEMO_PACS_BANK, (r) => ({
      module: 'pacs_bank_status',
      district: r.district,
      society: r.society,
      pacs: r.pacsName,
      pacsCode: r.pacsCode,
    }));
    assert.deepEqual(pb.map((r) => r.id), ['pb1', 'pb2']);

    const cmps = filterRecordsByScope(subject, DEMO_COMPLAINTS, (c) => ({
      module: 'complaints',
      district: c.district,
      society: c.society,
      pacs: c.pacs,
    }));
    assert.deepEqual(cmps.map((c) => c.id), ['c1', 'c3']);

    const ups = filterRecordsByScope(subject, DEMO_UPLOADS, (u) => {
      const normJur = normalizeOrgName(u.jurisdiction);
      const pacsMatch = DEMO_PACS.find(
        (p) => normalizeOrgName(p.name) === normJur || normalizeOrgName(p.code) === normJur,
      );
      return pacsMatch
        ? { module: 'uploads', district: pacsMatch.district, pacs: pacsMatch.name, jurisdiction: u.jurisdiction }
        : { module: 'uploads', district: u.jurisdiction, jurisdiction: u.jurisdiction };
    });
    assert.deepEqual(ups.map((u) => u.id), ['up1', 'up4']);

    const asts = filterRecordsByScope(subject, DEMO_ASSETS, (a) => ({
      module: 'assets',
      district: a.district,
      society: a.society,
      pacs: a.pacs,
    }));
    assert.deepEqual(asts.map((a) => a.id), ['a1', 'a2']);

    const fls = filterRecordsByScope(subject, DEMO_FILES, (f) => ({
      module: 'files',
      originDistrict: f.originDistrict,
      originPacs: f.originPacs,
      currentHolder: f.currentHolder,
      currentDepartment: f.currentDepartment,
      movements: f.movements,
    }));
    assert.deepEqual(fls.map((f) => f.id), ['f1']);

    const usrs = filterRecordsByScope(subject, DEMO_USERS, (u) => ({
      module: 'users',
      district: u.district,
      society: u.society,
      pacs: u.pacs,
      department: u.department,
      loginId: u.loginId,
    }));
    assert.deepEqual(usrs.map((u) => u.id), ['u2', 'u3', 'u4', 'u5']);

    const atts = filterRecordsByScope(subject, DEMO_ATTENDANCE, (a) => ({
      module: 'attendance',
      district: a.district,
      society: a.society,
      pacs: a.pacs,
    }));
    assert.deepEqual(atts.map((a) => a.id), ['at1', 'at2']);
    assert.ok(atts.some((a) => a.present === null && a.status === 'MISSING'));

    const banks = filterRecordsByScope(subject, DEMO_BANK_ACCOUNTS, (b) => ({
      module: 'bank_accounts',
      ownerType: b.ownerType,
      ownerName: b.ownerName,
      district: b.district,
      society: b.society,
      pacs: b.ownerType === 'PACS' ? b.ownerName : undefined,
    }));
    assert.deepEqual(banks.map((b) => b.id), ['ba1', 'ba2', 'ba3']);

    // Verify NotificationsPage / AppContext do not leak Westridge notification n1 (CMP-2026-000141)
    const n1 = DEMO_NOTIFICATIONS.find((n) => n.id === 'n1')!;
    const linkedWestridgeComplaint = DEMO_COMPLAINTS.find((c) => c.ref === n1.ref)!;
    assert.equal(linkedWestridgeComplaint.district, 'Westridge');
    const notificationsPageSource = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src/features/notifications/NotificationsPage.tsx'),
      'utf8',
    );
    const appContextSource = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src/AppContext.tsx'),
      'utf8',
    );
    assert.match(
      notificationsPageSource,
      /scopedComplaintRefs|knownComplaintRefs|DEMO_COMPLAINTS/,
      'NotificationsPage must filter out notifications linked to out-of-scope complaints/uploads/files (e.g. n1 CMP-2026-000141 Westridge)',
    );
    assert.equal(
      /const unreadCount = useMemo\(\(\) => notifications\.filter\(\(n\) => !n\.read\)\.length, \[notifications\]\);/.test(
        appContextSource,
      ),
      false,
      'AppContext unreadCount must respect effectiveScope rather than counting out-of-scope Westridge alerts (n1)',
    );
  });

  it('Zero legacy Teal/Emerald hexes, zero dangerouslySetInnerHTML, zero localStorage/sessionStorage secret keys', () => {
    const legacyHexes = ['#173D49', '#197D8A', '#158F76', '#101D25', '#132B34', '#55B9BA', '#DCEEF0', '#F5F7F7'];
    const targetFiles = [
      ...walkFiles(path.join(FRONTEND_DIR, 'src')),
      path.join(FRONTEND_DIR, 'index.html'),
    ];

    for (const filePath of targetFiles) {
      const text = fs.readFileSync(filePath, 'utf8');
      for (const hex of legacyHexes) {
        assert.equal(
          text.toLowerCase().includes(hex.toLowerCase()),
          false,
          `Legacy hex ${hex} found in ${filePath}`,
        );
      }
      assert.equal(
        text.includes('dangerouslySetInnerHTML'),
        false,
        `dangerouslySetInnerHTML found in ${filePath}`,
      );

      const storageMatches = text.match(/(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\([^)]*\)/g) ?? [];
      for (const call of storageMatches) {
        assert.doesNotMatch(
          call,
          /\b(token|password|secret|jwt|credential)\b/i,
          `Sensitive storage key reference in ${filePath}: ${call}`,
        );
      }
    }
  });

  it('redactAuditText scrubs Argon2 PHC hashes with commas, JSON-quoted secrets, snake-case secrets, and 16-digit 4-group formatted bank accounts', () => {
    const argonInput = 'hash=$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA';
    const argonOut = redactAuditText(argonInput);
    assert.equal(argonOut.includes('c2FsdA'), false, `Argon2 salt leaked: ${argonOut}`);
    assert.equal(argonOut.includes('aGFzaA'), false, `Argon2 digest leaked: ${argonOut}`);
    assert.equal(argonOut.includes(',t=3,p=4'), false, `Argon2 parameters leaked: ${argonOut}`);
    assert.match(argonOut, /\[REDACTED_HASH\]/);

    const jsonInput = '{"password":"JsonSecret99!","csrfSecret":"CsrfJson88"}';
    const jsonOut = redactAuditText(jsonInput);
    assert.equal(jsonOut.includes('JsonSecret99!'), false, `JSON password leaked: ${jsonOut}`);
    assert.equal(jsonOut.includes('CsrfJson88'), false, `JSON csrfSecret leaked: ${jsonOut}`);

    const snakeInput =
      'access_token=at_12345 csrf_token=ct_67890 api_key=ak_secret private_key=pk_secret encryption_key=ek_secret';
    const snakeOut = redactAuditText(snakeInput);
    for (const secret of ['at_12345', 'ct_67890', 'ak_secret', 'pk_secret', 'ek_secret']) {
      assert.equal(snakeOut.includes(secret), false, `Snake-case secret leaked (${secret}): ${snakeOut}`);
    }

    for (const acct of ['1234-5678-9012-3456', '1234 5678 9012 3456']) {
      const masked = redactAuditText(`acct=${acct}`);
      assert.equal(masked.includes('9012'), false, `Middle group exposed for ${acct}: ${masked}`);
      assert.match(masked, /XXXX-XXXX-3456/, `Expected XXXX-XXXX-3456 for ${acct}: ${masked}`);
    }
  });

  it('DashboardPage scopedNotifications enforces NOTIFICATION_MODULE_TO_NAV, COURSE_ONLY exclusion & DEMO_PACS lookup on scopedFiles', () => {
    const dashSrc = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src/features/dashboard/DashboardPage.tsx'),
      'utf8',
    );

    const filesIdx = dashSrc.indexOf('const scopedFiles = useMemo(');
    assert.ok(filesIdx > 0);
    const filesSlice = dashSrc.slice(filesIdx, filesIdx + 700);
    assert.match(filesSlice, /DEMO_PACS\.find/, 'DashboardPage scopedFiles must resolve society via DEMO_PACS');
    assert.match(filesSlice, /society:\s*pacsMatch\?\.society/);

    const notifIdx = dashSrc.indexOf('const scopedNotifications = useMemo(');
    assert.ok(notifIdx > 0);
    const notifSlice = dashSrc.slice(notifIdx, notifIdx + 2400);
    assert.match(notifSlice, /NOTIFICATION_MODULE_TO_NAV/);
    assert.match(notifSlice, /COURSE_ONLY/);
    assert.match(notifSlice, /canAccessNav\(/);
    assert.match(notifSlice, /DEMO_PACS\.find/);
  });

  it('SystemStatePages SessionExpiredPage & UploadsPage ?record= use StrictMode-safe deduplication refs', () => {
    const sysSrc = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src/features/system/SystemStatePages.tsx'),
      'utf8',
    );
    const sessIdx = sysSrc.indexOf('export const SessionExpiredPage');
    assert.ok(sessIdx > 0);
    const sessSlice = sysSrc.slice(sessIdx, sessIdx + 800);
    assert.match(sessSlice, /expiredLoggedRef\s*=\s*useRef/);
    assert.match(sessSlice, /expiredLoggedRef\.current\s*===\s*dedupKey/);
    assert.match(sessSlice, /expireSessionDemo\(true\)/);

    const uploadsSrc = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src/features/uploads/UploadsPage.tsx'),
      'utf8',
    );
    assert.match(uploadsSrc, /loggedBlockedRef\s*=\s*useRef/);
    assert.match(uploadsSrc, /searchParams\.get\('record'\)/);
    assert.match(uploadsSrc, /eventType:\s*'ACCESS_DENIED'/);
    assert.match(uploadsSrc, /action:\s*'DEMO_UNAUTHORIZED_RECORD'/);
    assert.match(uploadsSrc, /NotFoundPage/);
    assert.match(uploadsSrc, /ForbiddenPage/);
  });
});

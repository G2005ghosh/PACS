import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROTOTYPE_AUDIT_BANNER,
  PROTOTYPE_AUDIT_STORAGE_KEY,
  createPrototypeLocalAuditRepository,
  createSessionRef,
  inferAuditEventType,
  redactAuditText,
  type AuditStorageAdapter,
} from '../src/services/auditService.ts';
import {
  LOCKOUT_DURATION_MS,
  LOCKOUT_STORAGE_KEY,
  MAX_LOCKOUT_ATTEMPTS,
  authenticateDemoUser,
  clearAccountLockout,
  clearPrototypePasscodeOverrides,
  getAccountLockoutState,
  recordFailedLoginAttempt,
  resetPrototypeLockouts,
  setPrototypePasscodeOverride,
  verifyDemoPasscode,
  type LockoutStorageAdapter,
} from '../src/data/demoAuth.ts';
import { DEMO_AUDIT_LOGS } from '../src/data/demoData.ts';

function createMemoryStorage(initial: Record<string, string> = {}): AuditStorageAdapter & LockoutStorageAdapter {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

describe('Live Prototype-Local Audit Service', () => {
  it('starts strictly empty with zero hardcoded rows and emits zero init events', () => {
    const repo = createPrototypeLocalAuditRepository();
    assert.equal(repo.source, 'PROTOTYPE_LOCAL');
    assert.deepEqual(repo.listEvents(), []);
    assert.equal(repo.isConnected(), false);
    assert.match(PROTOTYPE_AUDIT_BANNER, /PROTOTYPE AUDIT DATA — BROWSER LOCAL/);
  });

  it('publishes real events live via subscription in newest-first order', () => {
    const repo = createPrototypeLocalAuditRepository();
    const seenCounts: number[] = [];
    const unsubscribe = repo.subscribe((events) => {
      seenCounts.push(events.length);
    });

    assert.equal(repo.isConnected(), true);
    const sessionRef = createSessionRef();
    assert.match(sessionRef, /^SES-[0-9A-F]{8}$/);

    repo.appendEvent({
      actor: 'Arjun Deshmukh (Demo)',
      actorUserId: 'admin.demo',
      loginId: 'admin.demo',
      role: 'CENTRAL_ADMIN',
      scopeLabel: 'Global Scope (ALL)',
      module: 'Auth',
      action: 'DEMO_LOGIN_SUCCESS',
      eventType: 'LOGIN_SUCCESS',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      sessionRef,
      previousValue: 'signed_out',
      updatedValue: 'role=CENTRAL_ADMIN',
    });

    repo.appendEvent({
      actor: 'Arjun Deshmukh (Demo)',
      actorUserId: 'admin.demo',
      loginId: 'admin.demo',
      role: 'CENTRAL_ADMIN',
      scopeLabel: 'Global Scope (ALL)',
      module: 'Auth',
      action: 'DEMO_LOGOUT',
      eventType: 'LOGOUT',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      sessionRef,
      previousValue: 'active_session',
      updatedValue: 'signed_out',
    });

    assert.deepEqual(seenCounts, [1, 2]);
    const list = repo.listEvents();
    assert.equal(list.length, 2);
    assert.equal(list[0].eventType, 'LOGOUT');
    assert.equal(list[1].eventType, 'LOGIN_SUCCESS');
    assert.equal(list[0].sessionRef, sessionRef);
    assert.equal(list[0].source, 'PROTOTYPE_LOCAL');
    assert.match(list[0].id, /^AUD-/);
    assert.match(list[0].requestId ?? '', /^REQ-/);
    assert.match(list[0].date ?? '', /^\d{4}-\d{2}-\d{2}$/);
    assert.match(list[0].exactTime ?? '', /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
    assert.match(list[0].occurredAt ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    unsubscribe();
    assert.equal(repo.isConnected(), false);
  });

  it('infers all required auth and security event types accurately', () => {
    assert.equal(inferAuditEventType('DEMO_LOGIN_SUCCESS'), 'LOGIN_SUCCESS');
    assert.equal(inferAuditEventType('DEMO_LOGIN_FAILED'), 'LOGIN_FAILED');
    assert.equal(inferAuditEventType('DEMO_ROLE_MISMATCH'), 'LOGIN_FAILED');
    assert.equal(inferAuditEventType('DEMO_ACCOUNT_INACTIVE'), 'LOGIN_FAILED');
    assert.equal(inferAuditEventType('DEMO_LOGOUT'), 'LOGOUT');
    assert.equal(inferAuditEventType('DEMO_SESSION_EXPIRED'), 'SESSION_EXPIRED');
    assert.equal(inferAuditEventType('DEMO_ACCOUNT_LOCKED'), 'ACCOUNT_LOCKED');
    assert.equal(inferAuditEventType('DEMO_UNAUTHORIZED_ROUTE'), 'ACCESS_DENIED');
    assert.equal(inferAuditEventType('DEMO_UNAUTHORIZED_RECORD'), 'ACCESS_DENIED');
    assert.equal(inferAuditEventType('DEMO_PASSWORD_CHANGE'), 'PASSWORD_CHANGE');
    assert.equal(inferAuditEventType('DEMO_PASSWORD_RESET'), 'PASSWORD_RESET');
  });

  it('redacts passwords, hashes, JWTs, bearer tokens, cookies, CSRF secrets, keys, and full bank accounts', () => {
    const sample =
      'password=SuperSecret123! Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.sig123456 ' +
      '$argon2id$v=19$m=65536,t=3,p=4$salt$hash csrf=xyz987 cookie=sid=abc123 ' +
      'encryptionKey=mykey999 acct=12345678901234';
    const redacted = redactAuditText(sample);

    assert.equal(redacted.includes('SuperSecret123!'), false);
    assert.equal(redacted.includes('eyJhbGciOiJIUzI1NiJ9'), false);
    assert.equal(redacted.includes('$argon2id$'), false);
    assert.equal(redacted.includes('xyz987'), false);
    assert.equal(redacted.includes('mykey999'), false);
    assert.equal(redacted.includes('12345678901234'), false);
    assert.match(redacted, /XXXX-XXXX-1234/);
    assert.match(redacted, /\[REDACTED/);
  });

  it('confirms AppContext uses auditService (no DEMO_AUDIT_LOGS) and emits LOGOUT before clearing session', () => {
    const appCtxPath = path.resolve(import.meta.dirname, '..', 'src', 'AppContext.tsx');
    const src = fs.readFileSync(appCtxPath, 'utf8');

    assert.equal(src.includes('DEMO_AUDIT_LOGS'), false);
    assert.match(src, /auditService\.listEvents\(\)/);
    assert.match(src, /auditService\.subscribe/);
    assert.match(src, /ACCOUNT_LOCKED/);

    const logoutFnIdx = src.indexOf('const logoutDemo = useCallback(');
    assert.ok(logoutFnIdx > 0);
    const logoutSlice = src.slice(logoutFnIdx, logoutFnIdx + 800);
    const emitIdx = logoutSlice.indexOf("eventType: 'LOGOUT'");
    const clearIdx = logoutSlice.indexOf('setSession(null)');
    assert.ok(emitIdx > 0 && clearIdx > emitIdx, 'LOGOUT must be emitted before setSession(null)');
  });

  it('redacts formatted bank account numbers and extra secret keys (csrfSecret, clientSecret, secretKey, xsrfToken, sessionCookie, authCookie)', () => {
    const sample =
      'primary=1234-5678-9012 secondary="1234 5678 901234" ' +
      'csrfSecret=csVal1 clientSecret=clVal2 secretKey=skVal3 ' +
      'xsrfToken=xsVal4 sessionCookie=scVal5 authCookie=acVal6';
    const redacted = redactAuditText(sample);

    assert.equal(redacted.includes('1234-5678-9012'), false);
    assert.equal(redacted.includes('1234 5678 901234'), false);
    assert.match(redacted, /XXXX-XXXX-9012/);
    assert.match(redacted, /XXXX-XXXX-1234/);

    for (const secretVal of ['csVal1', 'clVal2', 'skVal3', 'xsVal4', 'scVal5', 'acVal6']) {
      assert.equal(redacted.includes(secretVal), false, `Secret value ${secretVal} leaked`);
    }
    for (const key of ['csrfSecret', 'clientSecret', 'secretKey', 'xsrfToken', 'sessionCookie', 'authCookie']) {
      assert.ok(redacted.includes(`${key}=[REDACTED]`), `Expected ${key}=[REDACTED]`);
    }
  });

  it('sorts events deterministically by occurredAt newest-first, supports all AuditLogFilter fields, and resolves getEventById(id)', () => {
    const seeded = [
      {
        id: 'AUD-OLD',
        at: '2026-12-28 08:00:00',
        occurredAt: '2026-12-28T08:00:00.000Z',
        date: '2026-12-28',
        exactTime: '08:00:00.000',
        actor: 'Suresh Verma (Demo)',
        actorUserId: 'pacs.101',
        loginId: 'pacs.101',
        role: 'PACS_USER',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        eventType: 'LOGIN_SUCCESS',
        recordRef: 'pacs.101',
        outcome: 'SUCCESS',
        previousValue: 'signed_out',
        updatedValue: 'role=PACS_USER',
      },
      {
        id: 'AUD-NEW',
        at: '2026-12-30 14:30:00',
        occurredAt: '2026-12-30T14:30:00.000Z',
        date: '2026-12-30',
        exactTime: '14:30:00.000',
        actor: 'Arjun Deshmukh (Demo)',
        actorUserId: 'admin.demo',
        loginId: 'admin.demo',
        role: 'CENTRAL_ADMIN',
        module: 'Route Guard',
        action: 'DEMO_UNAUTHORIZED_ROUTE',
        eventType: 'ACCESS_DENIED',
        recordRef: '/settings',
        outcome: 'DENIED',
        previousValue: 'authorized_only',
        updatedValue: '403_FORBIDDEN',
      },
      {
        id: 'AUD-MID',
        at: '2026-12-29 10:15:00',
        occurredAt: '2026-12-29T10:15:00.000Z',
        date: '2026-12-29',
        exactTime: '10:15:00.000',
        actor: 'Kavita Sharma (Demo)',
        actorUserId: 'du.eastport',
        loginId: 'du.eastport',
        role: 'DISTRICT_USER',
        module: 'Complaints',
        action: 'COMPLAINT_ASSIGNED',
        eventType: 'SYSTEM_ACTION',
        recordRef: 'CMP-2026-000142',
        outcome: 'SUCCESS',
        previousValue: 'REGISTERED',
        updatedValue: 'ASSIGNED',
      },
    ];
    const storage = createMemoryStorage({
      [PROTOTYPE_AUDIT_STORAGE_KEY]: JSON.stringify(seeded),
    });
    const repo = createPrototypeLocalAuditRepository(storage);

    const all = repo.listEvents();
    assert.deepEqual(
      all.map((e) => e.id),
      ['AUD-NEW', 'AUD-MID', 'AUD-OLD'],
    );

    assert.equal(repo.getEventById('AUD-MID')?.recordRef, 'CMP-2026-000142');
    assert.equal(repo.getEventById('AUD-MISSING'), null);

    assert.deepEqual(
      repo.listEvents({ search: 'CMP-2026-000142' }).map((e) => e.id),
      ['AUD-MID'],
    );
    assert.deepEqual(
      repo.listEvents({ role: 'PACS_USER' }).map((e) => e.id),
      ['AUD-OLD'],
    );
    assert.deepEqual(
      repo.listEvents({ eventType: 'ACCESS_DENIED' }).map((e) => e.id),
      ['AUD-NEW'],
    );
    assert.deepEqual(
      repo.listEvents({ module: 'Complaints' }).map((e) => e.id),
      ['AUD-MID'],
    );
    assert.deepEqual(
      repo.listEvents({ outcome: 'DENIED' }).map((e) => e.id),
      ['AUD-NEW'],
    );
    assert.deepEqual(
      repo.listEvents({ actorLoginId: 'pacs.101' }).map((e) => e.id),
      ['AUD-OLD'],
    );
    assert.deepEqual(
      repo.listEvents({ dateFrom: '2026-12-29', dateTo: '2026-12-29' }).map((e) => e.id),
      ['AUD-MID'],
    );
    assert.deepEqual(
      repo.listEvents({ dateFrom: '2026-12-29', role: 'CENTRAL_ADMIN', outcome: 'DENIED' }).map((e) => e.id),
      ['AUD-NEW'],
    );
  });

  it('reports getStreamStatus() accurately for DISCONNECTED, LIVE, and ERROR states', () => {
    const okStorage = createMemoryStorage();
    const repo = createPrototypeLocalAuditRepository(okStorage);
    assert.equal(repo.getStreamStatus(), 'DISCONNECTED');
    assert.equal(repo.isConnected(), false);

    const statuses: string[] = [];
    const unsubscribe = repo.subscribe((_events, status) => {
      statuses.push(status);
    });
    assert.equal(repo.getStreamStatus(), 'LIVE');
    assert.equal(repo.isConnected(), true);

    repo.appendEvent({
      actor: 'Arjun Deshmukh (Demo)',
      loginId: 'admin.demo',
      role: 'CENTRAL_ADMIN',
      module: 'Auth',
      action: 'DEMO_LOGIN_SUCCESS',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      previousValue: 'signed_out',
      updatedValue: 'signed_in',
    });
    assert.deepEqual(statuses, ['LIVE']);

    unsubscribe();
    assert.equal(repo.getStreamStatus(), 'DISCONNECTED');
    assert.equal(repo.isConnected(), false);

    // Corrupted JSON read -> ERROR
    const corruptRepo = createPrototypeLocalAuditRepository(
      createMemoryStorage({ [PROTOTYPE_AUDIT_STORAGE_KEY]: '{not-valid-json' }),
    );
    assert.equal(corruptRepo.getStreamStatus(), 'ERROR');
    assert.equal(corruptRepo.isConnected(), false);

    // Broken storage adapter throwing on setItem -> ERROR
    const brokenWriteRepo = createPrototypeLocalAuditRepository({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    assert.equal(brokenWriteRepo.getStreamStatus(), 'DISCONNECTED');
    const seenErrorStatuses: string[] = [];
    const unsubBroken = brokenWriteRepo.subscribe((_ev, status) => {
      seenErrorStatuses.push(status);
    });
    assert.equal(brokenWriteRepo.getStreamStatus(), 'LIVE');
    brokenWriteRepo.appendEvent({
      actor: 'Arjun Deshmukh (Demo)',
      loginId: 'admin.demo',
      role: 'CENTRAL_ADMIN',
      module: 'Auth',
      action: 'DEMO_LOGIN_SUCCESS',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      previousValue: 'signed_out',
      updatedValue: 'signed_in',
    });
    assert.equal(brokenWriteRepo.getStreamStatus(), 'ERROR');
    assert.equal(brokenWriteRepo.isConnected(), false);
    assert.deepEqual(seenErrorStatuses, ['ERROR']);
    unsubBroken();
  });

  it('enforces 15-minute persisted lockout after 5 failed attempts and supports in-memory passcode overrides', () => {
    assert.equal(MAX_LOCKOUT_ATTEMPTS, 5);
    assert.equal(LOCKOUT_DURATION_MS, 15 * 60 * 1000);
    assert.equal(LOCKOUT_STORAGE_KEY, 'bfms_pacs_prototype_lockouts');

    const storage = createMemoryStorage();
    const t0 = 1_700_000_000_000;
    const loginId = 'pacs.101';

    for (let i = 1; i <= 4; i++) {
      const state = recordFailedLoginAttempt(loginId, storage, t0 + i * 1000);
      assert.equal(state.isLocked, false);
      assert.equal(state.justLocked, false);
      assert.equal(state.attempts, i);
    }

    const fifth = recordFailedLoginAttempt(loginId, storage, t0 + 5000);
    assert.equal(fifth.isLocked, true);
    assert.equal(fifth.justLocked, true);
    assert.equal(fifth.attempts, 5);
    assert.equal(fifth.remainingMs, LOCKOUT_DURATION_MS);

    // Persisted under bfms_pacs_prototype_lockouts and survives fresh reads
    const persistedRaw = storage.getItem(LOCKOUT_STORAGE_KEY);
    assert.ok(persistedRaw && persistedRaw.includes('pacs.101'));
    const midLock = getAccountLockoutState(loginId, storage, t0 + 5000 + 14 * 60 * 1000);
    assert.equal(midLock.isLocked, true);
    assert.ok(midLock.remainingSeconds > 0 && midLock.remainingSeconds <= 60);

    // Expires after 15 minutes
    const afterExpiry = getAccountLockoutState(loginId, storage, t0 + 5000 + LOCKOUT_DURATION_MS + 1);
    assert.equal(afterExpiry.isLocked, false);
    assert.equal(afterExpiry.attempts, 0);

    // Re-lock and verify clearAccountLockout + resetPrototypeLockouts
    for (let i = 0; i < 5; i++) recordFailedLoginAttempt(loginId, storage, t0);
    assert.equal(getAccountLockoutState(loginId, storage, t0 + 10).isLocked, true);
    clearAccountLockout(loginId, storage);
    assert.equal(getAccountLockoutState(loginId, storage, t0 + 10).isLocked, false);

    recordFailedLoginAttempt('du.eastport', storage, t0);
    resetPrototypeLockouts(storage);
    assert.equal(getAccountLockoutState('du.eastport', storage, t0 + 10).attempts, 0);

    // In-memory passcode overrides (never persisted)
    clearPrototypePasscodeOverrides();
    try {
      assert.equal(verifyDemoPasscode('pacs.101', 'Demo@Pacs1'), true);
      assert.equal(verifyDemoPasscode('pacs.101', 'WrongPass!9'), false);
      assert.equal(setPrototypePasscodeOverride('pacs.101', 'NewStrong@2026'), true);
      assert.equal(verifyDemoPasscode('pacs.101', 'Demo@Pacs1'), false);
      assert.equal(verifyDemoPasscode('pacs.101', 'NewStrong@2026'), true);

      const failOld = authenticateDemoUser('pacs.101', 'Demo@Pacs1', 'PACS_USER');
      assert.equal(failOld.ok, false);
      const okNew = authenticateDemoUser('pacs.101', 'NewStrong@2026', 'PACS_USER');
      assert.equal(okNew.ok, true);
    } finally {
      clearPrototypePasscodeOverrides();
    }
    assert.equal(verifyDemoPasscode('pacs.101', 'Demo@Pacs1'), true);
  });

  it('confirms DEMO_AUDIT_LOGS is strictly [] in demoData.ts and SettingsPages.tsx does not export AuditLogsPage', () => {
    assert.deepEqual(DEMO_AUDIT_LOGS, []);

    const demoDataPath = path.resolve(import.meta.dirname, '..', 'src', 'data', 'demoData.ts');
    const demoDataSrc = fs.readFileSync(demoDataPath, 'utf8');
    assert.match(demoDataSrc, /export const DEMO_AUDIT_LOGS:\s*DemoAuditLog\[\]\s*=\s*\[\];/);

    const settingsPath = path.resolve(import.meta.dirname, '..', 'src', 'features', 'settings', 'SettingsPages.tsx');
    const settingsSrc = fs.readFileSync(settingsPath, 'utf8');
    assert.equal(settingsSrc.includes('AuditLogsPage'), false);

    const auditPagePath = path.resolve(import.meta.dirname, '..', 'src', 'features', 'audit', 'AuditLogsPage.tsx');
    const auditPageSrc = fs.readFileSync(auditPagePath, 'utf8');
    assert.match(auditPageSrc, /export const AuditLogsPage/);
  });

  it('confirms AppContext implements real inactivity timeout (SESSION_EXPIRED before clear), verified changePasswordDemo, and target-tracked resetPasswordDemo', () => {
    const appCtxPath = path.resolve(import.meta.dirname, '..', 'src', 'AppContext.tsx');
    const src = fs.readFileSync(appCtxPath, 'utf8');

    // Inactivity timeout & bfms_pacs_last_activity
    assert.match(src, /LAST_ACTIVITY_STORAGE_KEY\s*=\s*'bfms_pacs_last_activity'/);
    assert.match(src, /sessionTimeoutMinutes/);
    assert.match(src, /readLastActivity\(\)/);
    assert.match(src, /writeLastActivity\(/);

    // SESSION_EXPIRED emitted before setSession(null)
    const expireIdx = src.indexOf('const expireSessionDemo = useCallback(');
    assert.ok(expireIdx > 0);
    const expireSlice = src.slice(expireIdx, expireIdx + 900);
    const expEmitIdx = expireSlice.indexOf("eventType: 'SESSION_EXPIRED'");
    const expClearIdx = expireSlice.indexOf('setSession(null)');
    assert.ok(expEmitIdx > 0 && expClearIdx > expEmitIdx, 'SESSION_EXPIRED must be emitted before setSession(null)');

    // Verified changePasswordDemo (FAILED + SUCCESS)
    const changePwIdx = src.indexOf('const changePasswordDemo = useCallback(');
    assert.ok(changePwIdx > 0);
    const resetPwIdx = src.indexOf('const resetPasswordDemo = useCallback(');
    assert.ok(resetPwIdx > changePwIdx);
    const changePwSlice = src.slice(changePwIdx, resetPwIdx);
    assert.match(changePwSlice, /verifyDemoPasscode\(/);
    assert.match(changePwSlice, /eventType:\s*'PASSWORD_CHANGE'/);
    assert.match(changePwSlice, /outcome:\s*'FAILED'/);
    assert.match(changePwSlice, /outcome:\s*'SUCCESS'/);
    assert.match(changePwSlice, /setPrototypePasscodeOverride\(/);

    // Target-tracked resetPasswordDemo
    const resetPwSlice = src.slice(resetPwIdx, resetPwIdx + 1400);
    assert.match(resetPwSlice, /eventType:\s*'PASSWORD_RESET'/);
    assert.match(resetPwSlice, /loginId:\s*targetId/);
    assert.match(resetPwSlice, /recordRef:\s*targetId/);
  });
});

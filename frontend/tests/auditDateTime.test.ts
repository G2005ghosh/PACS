import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  IST_LOCALE,
  IST_TIMEZONE,
  compareAuditTimestamps,
  createCanonicalTimestamp,
  escapeCsvCell,
  exportAuditLogsToCsv,
  formatAuditTimestampDisplay,
  formatDateIST,
  formatDateTimeIST,
  formatExactTimeIST,
  formatTimeIST,
  getISTDateKey,
  getISTMinuteKey,
  getISTSecondKey,
  getISTTime24Ms,
  isValidEpochMs,
  matchesISTDateRange,
  parseAuditTimestamp,
} from '../src/utils/dateTime.ts';
import {
  PROTOTYPE_AUDIT_STORAGE_KEY,
  createPrototypeLocalAuditRepository,
  createSessionRef,
  formatAuditTimestampIST,
  getAuditDateKeyIST,
  getAuditDateTimeKeyIST,
  getAuditSortEpochMs,
  matchesAuditDateRangeIST,
  parseCanonicalAuditTimestamp,
  sanitizeAuditEvent,
  type AuditStorageAdapter,
} from '../src/services/auditService.ts';
import { authenticateDemoUser } from '../src/data/demoAuth.ts';
import type { DemoAuditLog } from '../src/types/index.ts';

function createMemoryStorage(initial: Record<string, string> = {}): AuditStorageAdapter {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function readSrc(...segments: string[]): string {
  return fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', ...segments), 'utf8');
}

describe('Audit Log Date & IST (Asia/Kolkata) Timezone Accuracy', () => {
  it('converts UTC instants to IST (+05:30) using Intl.DateTimeFormat without manual offset arithmetic', () => {
    assert.equal(IST_LOCALE, 'en-IN');
    assert.equal(IST_TIMEZONE, 'Asia/Kolkata');

    const midnightUtc = new Date('2026-12-30T00:00:00.000Z');
    assert.equal(formatDateTimeIST(midnightUtc), '30 Dec 2026, 5:30:00 am');
    assert.equal(formatDateIST(midnightUtc), '30 Dec 2026');
    assert.equal(formatTimeIST(midnightUtc), '5:30:00 am');
    assert.equal(formatExactTimeIST(midnightUtc), '05:30:00.000 am IST');

    const morningUtc = new Date('2026-12-30T04:00:00.456Z');
    assert.equal(formatDateTimeIST(morningUtc), '30 Dec 2026, 9:30:00 am');
    assert.equal(formatDateIST(morningUtc), '30 Dec 2026');
    assert.equal(formatTimeIST(morningUtc), '9:30:00 am');
    assert.equal(formatExactTimeIST(morningUtc), '09:30:00.456 am IST');

    // Static check: zero manual +5.5 / 19800000 / 330 offset arithmetic in dateTime.ts or auditService.ts
    const dateTimeSrc = readSrc('utils', 'dateTime.ts');
    const auditServiceSrc = readSrc('services', 'auditService.ts');
    for (const [label, src] of [
      ['src/utils/dateTime.ts', dateTimeSrc],
      ['src/services/auditService.ts', auditServiceSrc],
    ] as const) {
      assert.equal(/19800000|19_800_000|330\s*\*\s*60|5\.5\s*\*\s*3600|5\.5\s*\*\s*60|330000/.test(src), false, `Manual offset arithmetic found in ${label}`);
    }
    assert.match(dateTimeSrc, /new Intl\.DateTimeFormat\(IST_LOCALE/);
    assert.match(dateTimeSrc, /timeZone:\s*IST_TIMEZONE/);
  });

  it('handles IST midnight rollover and year rollover boundaries accurately', () => {
    // 18:29:59.999Z -> 2026-12-30 23:59:59.999 IST
    const beforeMidnight = '2026-12-30T18:29:59.999Z';
    assert.equal(getISTDateKey(beforeMidnight), '2026-12-30');
    assert.equal(getISTMinuteKey(beforeMidnight), '2026-12-30T23:59');
    assert.equal(getISTSecondKey(beforeMidnight), '2026-12-30T23:59:59');
    assert.equal(getISTTime24Ms(beforeMidnight), '23:59:59.999');
    assert.equal(formatDateTimeIST(beforeMidnight), '30 Dec 2026, 11:59:59 pm');
    assert.equal(formatExactTimeIST(beforeMidnight), '11:59:59.999 pm IST');

    // 18:30:00.000Z -> 2026-12-31 00:00:00.000 IST (hourCycle h23 must yield '00', never '24')
    const exactMidnight = '2026-12-30T18:30:00.000Z';
    assert.equal(getISTDateKey(exactMidnight), '2026-12-31');
    assert.equal(getISTMinuteKey(exactMidnight), '2026-12-31T00:00');
    assert.equal(getISTSecondKey(exactMidnight), '2026-12-31T00:00:00');
    assert.equal(getISTTime24Ms(exactMidnight), '00:00:00.000');
    assert.equal(formatDateTimeIST(exactMidnight), '31 Dec 2026, 12:00:00 am');
    assert.equal(formatExactTimeIST(exactMidnight), '12:00:00.000 am IST');

    // 2026-12-31T18:30:00.000Z -> 1 Jan 2027, 12:00:00 am IST (year rollover)
    const yearRollover = '2026-12-31T18:30:00.000Z';
    assert.equal(getISTDateKey(yearRollover), '2027-01-01');
    assert.equal(formatDateIST(yearRollover), '1 Jan 2027');
    assert.equal(formatDateTimeIST(yearRollover), '1 Jan 2027, 12:00:00 am');
  });

  it('maintains login, logout, failed login, session-expired, and access-denied timestamp accuracy and parity', () => {
    const authRes = authenticateDemoUser('admin.demo', 'Demo@Admin1', 'CENTRAL_ADMIN');
    assert.equal(authRes.ok, true);
    if (!authRes.ok) return;

    assert.match(authRes.session.authenticatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(authRes.session.authenticatedAtMs, Date.parse(authRes.session.authenticatedAt));

    const storage = createMemoryStorage();
    const repo = createPrototypeLocalAuditRepository(storage);
    const sessionRef = createSessionRef();

    // AppContext forwards nextSession.authenticatedAt; authMapper populates authenticatedAtMs
    const appCtxSrc = readSrc('AppContext.tsx');
    const authMapperSrc = readSrc('services/authMapper.ts');
    assert.match(appCtxSrc, /occurredAt:\s*nextSession\.authenticatedAt/);
    assert.match(authMapperSrc, /authenticatedAtMs/);

    const loginEv = repo.appendEvent({
      actor: authRes.session.fullName,
      actorUserId: authRes.session.loginId,
      loginId: authRes.session.loginId,
      role: authRes.session.roleKey,
      module: 'Auth',
      action: 'DEMO_LOGIN_SUCCESS',
      eventType: 'LOGIN_SUCCESS',
      recordRef: authRes.session.loginId,
      outcome: 'SUCCESS',
      sessionRef,
      occurredAt: authRes.session.authenticatedAt,
      previousValue: 'signed_out',
      updatedValue: `role=${authRes.session.roleKey}`,
    });

    assert.equal(loginEv.occurredAt, authRes.session.authenticatedAt);
    assert.equal(loginEv.timestampMs, authRes.session.authenticatedAtMs);
    assert.equal(
      formatAuditTimestampDisplay(loginEv).displayDateTime,
      formatAuditTimestampDisplay(authRes.session.authenticatedAt).displayDateTime,
    );

    // Check LOGIN_FAILED, LOGOUT, SESSION_EXPIRED, and ACCESS_DENIED across an IST midnight rollover instant
    const instants = [
      { action: 'DEMO_LOGIN_FAILED', eventType: 'LOGIN_FAILED' as const, outcome: 'FAILED' as const, iso: '2026-12-30T18:35:01.111Z' },
      { action: 'DEMO_UNAUTHORIZED_ROUTE', eventType: 'ACCESS_DENIED' as const, outcome: 'DENIED' as const, iso: '2026-12-30T18:40:02.222Z' },
      { action: 'DEMO_SESSION_EXPIRED', eventType: 'SESSION_EXPIRED' as const, outcome: 'SUCCESS' as const, iso: '2026-12-30T18:45:09.123Z' },
      { action: 'DEMO_LOGOUT', eventType: 'LOGOUT' as const, outcome: 'SUCCESS' as const, iso: '2026-12-30T18:50:15.456Z' },
    ];

    for (const item of instants) {
      const ev = sanitizeAuditEvent({
        actor: authRes.session.fullName,
        loginId: authRes.session.loginId,
        role: authRes.session.roleKey,
        module: item.eventType === 'ACCESS_DENIED' ? 'Route Guard' : 'Auth',
        action: item.action,
        eventType: item.eventType,
        recordRef: authRes.session.loginId,
        outcome: item.outcome,
        sessionRef,
        occurredAt: item.iso,
        previousValue: 'prev',
        updatedValue: 'next',
      });

      assert.equal(ev.occurredAt, item.iso);
      assert.equal(ev.timestampMs, Date.parse(item.iso));
      assert.equal(ev.date, '2026-12-31');
      assert.match(ev.exactTime ?? '', /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
      assert.equal(ev.at, formatDateTimeIST(item.iso));
      assert.equal(formatAuditTimestampIST(ev), formatDateTimeIST(item.iso));
      assert.equal(getAuditDateKeyIST(ev), '2026-12-31');
    }
  });

  it('sorts events chronologically via canonical epochMs despite mixed offsets, sub-second ms, stale at strings, and non-canonical records', () => {
    const seeded: Array<Partial<DemoAuditLog>> = [
      {
        id: 'AUD-LEGACY',
        at: '2099-12-31 23:59:59',
        actor: 'Legacy User',
        role: 'PACS_USER',
        module: 'Auth',
        action: 'LEGACY_ACTION',
        recordRef: 'legacy',
        outcome: 'SUCCESS',
        previousValue: 'a',
        updatedValue: 'b',
      },
      {
        id: 'AUD-STALE-AT-OLD',
        // Misleading future `at` string; canonical occurredAt is older (2026-12-28T10:00:00.000Z)
        at: '31 Dec 2099, 11:59:59 pm',
        occurredAt: '2026-12-28T10:00:00.000Z',
        actor: 'Old Event',
        role: 'PACS_USER',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        recordRef: 'pacs.101',
        outcome: 'SUCCESS',
        previousValue: 'a',
        updatedValue: 'b',
      },
      {
        id: 'AUD-SUBSEC-EARLY',
        at: 'stale',
        occurredAt: '2026-12-30T18:45:00.100Z',
        actor: 'Subsec Early',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        recordRef: 'admin.demo',
        outcome: 'SUCCESS',
        previousValue: 'a',
        updatedValue: 'b',
      },
      {
        id: 'AUD-INVALID',
        at: 'not-a-valid-timestamp',
        actor: 'Invalid User',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'BAD_EVENT',
        recordRef: 'bad',
        outcome: 'FAILED',
        previousValue: 'a',
        updatedValue: 'b',
      },
      {
        id: 'AUD-OFFSET-NEWEST',
        // 2026-12-31T00:16:00.000+05:30 === 2026-12-30T18:46:00.000Z (newest)
        at: 'stale',
        occurredAt: '2026-12-31T00:16:00.000+05:30',
        actor: 'Offset Newest',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGOUT',
        recordRef: 'admin.demo',
        outcome: 'SUCCESS',
        previousValue: 'a',
        updatedValue: 'b',
      },
      {
        id: 'AUD-MISSING',
        actor: 'Missing Ts',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'MISSING_TS',
        recordRef: 'miss',
        outcome: 'SUCCESS',
        previousValue: 'a',
        updatedValue: 'b',
      },
      {
        id: 'AUD-SUBSEC-LATE',
        at: 'stale',
        occurredAt: '2026-12-30T18:45:00.900Z',
        actor: 'Subsec Late',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_SESSION_EXPIRED',
        recordRef: 'admin.demo',
        outcome: 'SUCCESS',
        previousValue: 'a',
        updatedValue: 'b',
      },
    ];

    const storage = createMemoryStorage({
      [PROTOTYPE_AUDIT_STORAGE_KEY]: JSON.stringify(seeded),
    });
    const repo = createPrototypeLocalAuditRepository(storage);
    const listed = repo.listEvents();

    // Canonical records sorted newest-first strictly by epochMs, followed by non-canonical in original relative order
    assert.deepEqual(
      listed.map((e) => e.id),
      [
        'AUD-OFFSET-NEWEST',
        'AUD-SUBSEC-LATE',
        'AUD-SUBSEC-EARLY',
        'AUD-STALE-AT-OLD',
        'AUD-LEGACY',
        'AUD-INVALID',
        'AUD-MISSING',
      ],
    );

    // Ascending canonical comparator check
    assert.ok(compareAuditTimestamps(listed[1], listed[0], 'asc') < 0);
    assert.ok(compareAuditTimestamps(listed[0], listed[1], 'desc') < 0);
    assert.equal(compareAuditTimestamps(listed[4], listed[5], 'desc'), 0);
    assert.equal(getAuditSortEpochMs(listed[0]), Date.parse('2026-12-30T18:46:00.000Z'));
    assert.equal(getAuditSortEpochMs(listed[4]), Number.NEGATIVE_INFINITY);
  });

  it('filters IST dates and datetime-local ranges accurately across midnight boundaries', () => {
    const afterIstMidnight = {
      id: 'AUD-IST-DEC31',
      occurredAt: '2026-12-30T18:45:00.000Z', // 2026-12-31 00:15 IST
      at: '2026-12-30 18:45:00',
      actor: 'Midnight Event',
      role: 'CENTRAL_ADMIN',
      module: 'Auth',
      action: 'DEMO_LOGIN_SUCCESS',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      previousValue: 'a',
      updatedValue: 'b',
    };
    const beforeIstMidnight = {
      id: 'AUD-IST-DEC30',
      occurredAt: '2026-12-30T18:15:00.000Z', // 2026-12-30 23:45 IST
      at: '2026-12-30 18:15:00',
      actor: 'Before Midnight Event',
      role: 'CENTRAL_ADMIN',
      module: 'Auth',
      action: 'DEMO_LOGOUT',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      previousValue: 'a',
      updatedValue: 'b',
    };
    const legacyEvent = {
      id: 'AUD-LEGACY-FILTER',
      at: '2026-12-30 23:50:00',
      actor: 'Legacy Filter',
      role: 'CENTRAL_ADMIN',
      module: 'Auth',
      action: 'LEGACY',
      recordRef: 'legacy',
      outcome: 'SUCCESS',
      previousValue: 'a',
      updatedValue: 'b',
    };

    // Direct helper checks
    assert.equal(matchesISTDateRange(afterIstMidnight, '2026-12-31', '2026-12-31'), true);
    assert.equal(matchesISTDateRange(afterIstMidnight, '2026-12-31T00:00', '2026-12-31T00:30'), true);
    assert.equal(matchesISTDateRange(afterIstMidnight, '2026-12-31T00:15', '2026-12-31T00:15'), true);
    assert.equal(matchesISTDateRange(afterIstMidnight, '2026-12-30', '2026-12-30'), false);
    assert.equal(matchesISTDateRange(afterIstMidnight, '2026-12-30T18:00', '2026-12-30T23:59'), false);

    assert.equal(matchesISTDateRange(beforeIstMidnight, '2026-12-30', '2026-12-30'), true);
    assert.equal(matchesISTDateRange(beforeIstMidnight, '2026-12-30T23:30', '2026-12-30T23:59'), true);
    assert.equal(matchesISTDateRange(beforeIstMidnight, '2026-12-31', '2026-12-31'), false);

    // Non-canonical records stay visible when unfiltered, excluded when date filter is active
    assert.equal(matchesISTDateRange(legacyEvent, '', ''), true);
    assert.equal(matchesISTDateRange(legacyEvent, '2026-12-30', '2026-12-30'), false);

    // Invalid filter bound fails safely without throwing
    assert.equal(matchesISTDateRange(afterIstMidnight, 'not-a-date', ''), false);
    assert.equal(matchesAuditDateRangeIST(afterIstMidnight, '2026-12-31', '2026-12-31'), true);
    assert.equal(getAuditDateTimeKeyIST(afterIstMidnight), '2026-12-31T00:15');

    // Repository integration
    const storage = createMemoryStorage({
      [PROTOTYPE_AUDIT_STORAGE_KEY]: JSON.stringify([afterIstMidnight, beforeIstMidnight, legacyEvent]),
    });
    const repo = createPrototypeLocalAuditRepository(storage);
    assert.equal(repo.listEvents().length, 3);
    assert.deepEqual(
      repo.listEvents({ dateFrom: '2026-12-31', dateTo: '2026-12-31' }).map((e) => e.id),
      ['AUD-IST-DEC31'],
    );
    assert.deepEqual(
      repo.listEvents({ dateFrom: '2026-12-31T00:00', dateTo: '2026-12-31T00:30' }).map((e) => e.id),
      ['AUD-IST-DEC31'],
    );
    assert.deepEqual(
      repo.listEvents({ dateFrom: '2026-12-30', dateTo: '2026-12-30' }).map((e) => e.id),
      ['AUD-IST-DEC30'],
    );
  });

  it('maintains table/drawer/export/UI parity and formula-safe CSV escaping across all audit views', () => {
    const canonicalEv = sanitizeAuditEvent(
      {
        actor: '=CMD("calc")',
        actorUserId: 'admin.demo',
        loginId: 'admin.demo',
        role: 'CENTRAL_ADMIN',
        scopeLabel: 'Global Scope (ALL)',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        eventType: 'LOGIN_SUCCESS',
        recordRef: '+admin.demo',
        outcome: 'SUCCESS',
        previousValue: '-signed_out',
        updatedValue: '@role=CENTRAL_ADMIN',
        sessionRef: 'SES-1234ABCD',
        occurredAt: '2026-12-30T18:45:09.123Z',
      },
    );
    const legacyEv = {
      id: 'AUD-CSV-LEG',
      at: '2026-12-28 09:12:00',
      actor: 'Legacy, "Operator"',
      role: 'PACS_USER',
      module: 'Auth',
      action: 'LEGACY_EVENT',
      recordRef: 'pacs.101',
      outcome: 'SUCCESS',
      previousValue: 'a',
      updatedValue: 'b',
    } as DemoAuditLog;

    const canonicalDisplay = formatAuditTimestampDisplay(canonicalEv);
    assert.equal(canonicalDisplay.status, 'CANONICAL');
    assert.equal(canonicalDisplay.isCanonical, true);
    assert.equal(canonicalDisplay.displayDate, '31 Dec 2026');
    assert.equal(canonicalDisplay.displayTime, '12:15:09 am');
    assert.equal(canonicalDisplay.displayExactTime, '12:15:09.123 am IST');
    assert.equal(canonicalDisplay.displayDateTime, '31 Dec 2026, 12:15:09 am');
    assert.equal(canonicalDisplay.canonicalUtcIso, '2026-12-30T18:45:09.123Z');

    const legacyDisplay = formatAuditTimestampDisplay(legacyEv);
    assert.equal(legacyDisplay.status, 'LEGACY_LOCAL');
    assert.equal(legacyDisplay.statusLabel, 'Legacy Local Time (TZ Unverified)');

    // Formula-injection CSV escaping checks
    assert.equal(escapeCsvCell('=1+1'), "'=1+1");
    assert.equal(escapeCsvCell('  +SUM(A1)'), "'  +SUM(A1)");
    assert.equal(escapeCsvCell('-cmd'), "'-cmd");
    assert.equal(escapeCsvCell('@evil'), "'@evil");
    assert.equal(escapeCsvCell('hello, "world"'), '"hello, ""world"""');

    const csv = exportAuditLogsToCsv([canonicalEv, legacyEv]);
    const lines = csv.split('\r\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[0].includes('Event Date (IST)'));
    assert.ok(lines[0].includes('Exact Event Time (IST)'));
    assert.ok(lines[0].includes('Display Timestamp (IST)'));
    assert.ok(lines[0].includes('Canonical Timestamp (UTC ISO-8601)'));
    assert.ok(lines[0].includes('Timestamp Status'));

    // Canonical row contains exact same IST display strings as table/drawer & formula-safe values
    assert.ok(lines[1].includes(canonicalDisplay.displayDate));
    assert.ok(lines[1].includes(canonicalDisplay.displayExactTime));
    assert.ok(lines[1].includes(`"${canonicalDisplay.displayDateTime}"`));
    assert.ok(lines[1].includes('2026-12-30T18:45:09.123Z'));
    assert.ok(lines[1].includes('CANONICAL'));
    assert.ok(lines[1].includes("'=CMD"));
    assert.ok(lines[1].includes("'+admin.demo"));
    assert.ok(lines[1].includes("'-signed_out"));
    assert.ok(lines[1].includes("'@role=CENTRAL_ADMIN"));

    // Legacy row identifies LEGACY_LOCAL cleanly
    assert.ok(lines[2].includes('2026-12-28 09:12:00'));
    assert.ok(lines[2].includes('LEGACY_LOCAL'));

    // UI source consistency checks: IST helpers wired and (UTC) audit display labels removed
    const auditPageSrc = readSrc('features', 'audit', 'AuditLogsPage.tsx');
    assert.match(auditPageSrc, /formatAuditTimestampDisplay/);
    assert.match(auditPageSrc, /matchesISTDateRange/);
    assert.match(auditPageSrc, /compareAuditTimestamps/);
    assert.match(auditPageSrc, /exportAuditLogsToCsv/);
    assert.match(auditPageSrc, /Timestamp \(IST\)/);
    assert.match(auditPageSrc, /Event Date \(IST\)/);
    assert.match(auditPageSrc, /Exact Event Time \(IST\)/);
    assert.match(auditPageSrc, /Canonical Timestamp \(UTC\)/);
    assert.equal(/(?<!Canonical )Timestamp \(UTC\)|Date \(UTC\)|Exact Time \(UTC\)|date\/time \(UTC\)|\.at\}\s*UTC/.test(auditPageSrc), false);

    const adminPageSrc = readSrc('features', 'admin', 'AdminControlCenterPage.tsx');
    assert.match(adminPageSrc, /formatAuditTimestampDisplay/);
    assert.match(adminPageSrc, /Timestamp \(IST\)/);
    assert.equal(/Timestamp \(UTC\)|l\.at\}\s*UTC/.test(adminPageSrc), false);

    const dashboardSrc = readSrc('features', 'dashboard', 'DashboardPage.tsx');
    assert.match(dashboardSrc, /formatAuditTimestampDisplay/);
    assert.match(dashboardSrc, /Timestamp \(IST\)/);

    const authPagesSrc = readSrc('features', 'auth', 'AuthPages.tsx');
    assert.match(authPagesSrc, /formatAuditTimestampDisplay/);
    assert.match(authPagesSrc, /Login Time \(IST\)/);
    assert.match(authPagesSrc, /Last Activity \/ Session Expiry Reference \(IST\)/);

    const systemStateSrc = readSrc('features', 'system', 'SystemStatePages.tsx');
    assert.match(systemStateSrc, /formatAuditTimestampDisplay/);
    assert.match(systemStateSrc, /Latest Recorded Session Expiration \(IST\)/);

    const usersPageSrc = readSrc('features', 'users', 'UsersPage.tsx');
    assert.match(usersPageSrc, /createCanonicalTimestamp/);
    assert.match(usersPageSrc, /formatAuditTimestampDisplay/);
    assert.match(usersPageSrc, /Last Login \(IST\)/);
    assert.match(usersPageSrc, /Account Activity &amp; Audit History/);

    const settingsSrc = readSrc('features', 'settings', 'SettingsPages.tsx');
    assert.match(settingsSrc, /getISTDateKey/);
  });

  it('preserves stored records without mutation and classifies legacy, invalid, zero-epoch, and missing timestamps without RangeError', () => {
    // Pre-fix canonical record with stale UTC strings in at/date/exactTime alongside valid occurredAt
    const preFixCanonical = {
      id: 'AUD-PREFIX',
      at: '2026-12-30 18:45:00',
      date: '2026-12-30',
      exactTime: '18:45:00.000',
      occurredAt: '2026-12-30T18:45:00.000Z',
      actor: 'Pre-Fix User',
      role: 'CENTRAL_ADMIN',
      module: 'Auth',
      action: 'DEMO_LOGIN_SUCCESS',
      recordRef: 'admin.demo',
      outcome: 'SUCCESS',
      previousValue: 'a',
      updatedValue: 'b',
    };
    const legacyRecord = {
      id: 'AUD-OLD-LOCAL',
      at: '2026-12-28 09:12:00',
      actor: 'Old Local',
      role: 'PACS_USER',
      module: 'Auth',
      action: 'OLD_EVENT',
      recordRef: 'pacs.101',
      outcome: 'SUCCESS',
      previousValue: 'a',
      updatedValue: 'b',
    };
    const nonStringAtRecord = {
      id: 'AUD-NONSTR-AT',
      at: 123,
      actor: 'Corrupt At',
      role: 'PACS_USER',
      module: 'Auth',
      action: 'CORRUPT',
      recordRef: 'bad',
      outcome: 'FAILED',
      previousValue: 'a',
      updatedValue: 'b',
    };
    const rawJson = JSON.stringify([preFixCanonical, legacyRecord, nonStringAtRecord]);
    const storage = createMemoryStorage({ [PROTOTYPE_AUDIT_STORAGE_KEY]: rawJson });
    const repo = createPrototypeLocalAuditRepository(storage);

    const events = repo.listEvents();
    assert.equal(events.length, 3);
    // Storage must NEVER be deleted, cleared, or mutated
    assert.equal(storage.getItem(PROTOTYPE_AUDIT_STORAGE_KEY), rawJson);

    // Pre-fix canonical record displays & filters in IST based on occurredAt
    const preFixDisplay = formatAuditTimestampDisplay(events[0]);
    assert.equal(preFixDisplay.status, 'CANONICAL');
    assert.equal(preFixDisplay.displayDateTime, '31 Dec 2026, 12:15:00 am');
    assert.equal(matchesISTDateRange(events[0], '2026-12-31', '2026-12-31'), true);

    // Legacy local record is NOT guessed as UTC or IST
    const legacyParsed = parseCanonicalAuditTimestamp(legacyRecord);
    assert.equal(legacyParsed.isLegacyUnverified, true);
    assert.equal(legacyParsed.epochMs, null);
    assert.equal(legacyParsed.iso, null);
    assert.equal(formatAuditTimestampDisplay(legacyRecord).statusLabel, 'Legacy Local Time (TZ Unverified)');
    assert.equal(formatAuditTimestampDisplay('2026-12-28 09:12').status, 'LEGACY_LOCAL');
    assert.equal(formatAuditTimestampDisplay('28/12/2026, 09:12 am').status, 'LEGACY_LOCAL');

    // Non-string at: 123 is INVALID, not MISSING
    const nonStrDisplay = formatAuditTimestampDisplay(events.find((e) => e.id === 'AUD-NONSTR-AT'));
    assert.equal(nonStrDisplay.status, 'INVALID');
    assert.equal(nonStrDisplay.rawValue, '123');

    // Epoch 0 is CANONICAL
    assert.equal(isValidEpochMs(0), true);
    assert.equal(parseAuditTimestamp(0).status, 'CANONICAL');
    assert.equal(parseAuditTimestamp(0).canonicalIso, '1970-01-01T00:00:00.000Z');
    assert.equal(parseAuditTimestamp({ timestampMs: 0 }).status, 'CANONICAL');

    // Out-of-range, NaN, malformed TZ, calendar-rollover, and conflicting occurredAt/timestampMs never throw RangeError
    const invalidCases: unknown[] = [
      1e20,
      -1e20,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      new Date(Number.NaN),
      '2026-12-30T10:00:00+25:00',
      '2026-12-30T10:00:00+05:99',
      '2026-02-30T10:00:00Z',
      '2026-13-01T00:00:00Z',
      'not-a-timestamp',
      { occurredAt: '2026-12-30T10:00:00.000Z', timestampMs: 12345 },
      { occurredAt: '2026-12-30T10:00:00.000Z', timestampMs: 1e20 },
      { occurredAt: '2026-12-30T10:00:00', timestampMs: Date.parse('2026-12-30T10:00:00.000Z') },
      { occurredAt: 12345 },
      { timestampMs: 1e20 },
      { timestampMs: Number.NaN },
      { at: 123 },
    ];

    for (const c of invalidCases) {
      const parsed = parseAuditTimestamp(c);
      assert.notEqual(parsed.status, 'CANONICAL', `Expected non-canonical for ${JSON.stringify(c)}`);
      if (
        typeof c === 'object' &&
        c !== null &&
        'occurredAt' in c &&
        (c as { occurredAt?: unknown }).occurredAt === '2026-12-30T10:00:00'
      ) {
        assert.equal(parsed.status, 'LEGACY_LOCAL');
      } else {
        assert.equal(parsed.status, 'INVALID');
      }
      const formatted = formatAuditTimestampDisplay(c);
      assert.equal(formatted.isCanonical, false);
    }

    assert.throws(() => createCanonicalTimestamp('2026-02-30T10:00:00Z'), RangeError);
    assert.throws(() => createCanonicalTimestamp(1e20), RangeError);

    // MISSING cases
    for (const m of [null, undefined, '', '   ', '—', { id: 'AUD-M', action: 'X', outcome: 'SUCCESS' }]) {
      const parsed = parseAuditTimestamp(m);
      assert.equal(parsed.status, 'MISSING');
      assert.equal(formatAuditTimestampDisplay(m).displayDateTime, 'Timestamp missing');
    }
  });
});

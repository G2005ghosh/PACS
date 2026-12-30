import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_LOCALE,
  AUDIT_TIMEZONE,
  createPrototypeLocalAuditRepository,
  formatAuditDateIST,
  formatAuditTimeIST,
  formatAuditTimestampIST,
  getAuditDateKeyIST,
  getAuditDateTimeKeyIST,
  getAuditSortEpochMs,
  matchesAuditDateRangeIST,
  parseCanonicalAuditTimestamp,
  sanitizeAuditEvent,
} from '../src/services/auditService.ts';
import type { DemoAuditLog } from '../src/types/index.ts';

describe('Audit Log Date & IST (Asia/Kolkata, UTC+05:30) Timezone Accuracy', () => {
  it('1. converts canonical UTC ISO-8601 timestamps to IST (+05:30) using en-IN Intl.DateTimeFormat', () => {
    assert.equal(AUDIT_TIMEZONE, 'Asia/Kolkata');
    assert.equal(AUDIT_LOCALE, 'en-IN');

    // 2026-12-30T09:50:06.000Z === 30 Dec 2026, 3:20:06 pm IST (+05:30)
    const utcInstant = new Date('2026-12-30T09:50:06.000Z');
    const ev = sanitizeAuditEvent(
      {
        actor: 'Test Admin',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        eventType: 'LOGIN_SUCCESS',
        recordRef: 'admin.demo',
        outcome: 'SUCCESS',
        previousValue: 'signed_out',
        updatedValue: 'role=CENTRAL_ADMIN',
      },
      utcInstant,
    );

    assert.equal(ev.occurredAt, '2026-12-30T09:50:06.000Z');
    assert.equal(getAuditDateKeyIST(ev), '2026-12-30');
    assert.equal(getAuditDateTimeKeyIST(ev), '2026-12-30T15:20');

    const formatted = formatAuditTimestampIST(ev);
    assert.match(formatted, /30 Dec 2026/i);
    assert.match(formatted, /3:20:06\s*pm/i);
    // Exact consistency with stored pre-formatted display string
    assert.equal(ev.at, formatted);
  });

  it('2. converts dates accurately across UTC/IST midnight boundary', () => {
    // 18:29:59Z -> still 30 Dec 2026, 11:59:59 pm IST
    const beforeMidnight = { occurredAt: '2026-12-30T18:29:59.000Z' };
    assert.equal(getAuditDateKeyIST(beforeMidnight), '2026-12-30');
    assert.match(formatAuditDateIST(beforeMidnight), /30 Dec 2026/i);
    assert.match(formatAuditTimeIST(beforeMidnight), /11:59:59\s*pm/i);

    // 18:30:00Z -> rolls over to 31 Dec 2026, 12:00:00 am IST
    const atMidnight = { occurredAt: '2026-12-30T18:30:00.000Z' };
    assert.equal(getAuditDateKeyIST(atMidnight), '2026-12-31');
    assert.match(formatAuditDateIST(atMidnight), /31 Dec 2026/i);
    assert.match(formatAuditTimeIST(atMidnight), /12:00:00\s*am/i);

    // 23:45:00Z -> 31 Dec 2026, 5:15:00 am IST
    const lateUtc = { occurredAt: '2026-12-30T23:45:00.000Z' };
    assert.equal(getAuditDateKeyIST(lateUtc), '2026-12-31');
    assert.match(formatAuditTimeIST(lateUtc), /5:15:00\s*am/i);
  });

  it('3-5. preserves accurate UTC + IST timestamps across login, logout, and session-expired events', () => {
    const tLogin = new Date('2026-12-30T04:30:00.000Z'); // 10:00:00 am IST
    const tLogout = new Date('2026-12-30T05:15:30.000Z'); // 10:45:30 am IST
    const tExpired = new Date('2026-12-30T06:00:45.000Z'); // 11:30:45 am IST

    const base = {
      actor: 'Kavita Sharma (Demo)',
      role: 'DISTRICT_USER',
      module: 'Auth',
      recordRef: 'du.eastport',
      outcome: 'SUCCESS' as const,
      previousValue: 'a',
      updatedValue: 'b',
    };

    const loginEv = sanitizeAuditEvent({ ...base, action: 'DEMO_LOGIN_SUCCESS', eventType: 'LOGIN_SUCCESS' }, tLogin);
    const logoutEv = sanitizeAuditEvent({ ...base, action: 'DEMO_LOGOUT', eventType: 'LOGOUT' }, tLogout);
    const expEv = sanitizeAuditEvent({ ...base, action: 'DEMO_SESSION_EXPIRED', eventType: 'SESSION_EXPIRED' }, tExpired);

    assert.match(formatAuditTimeIST(loginEv), /10:00:00\s*am/i);
    assert.match(formatAuditTimeIST(logoutEv), /10:45:30\s*am/i);
    assert.match(formatAuditTimeIST(expEv), /11:30:45\s*am/i);
  });

  it('6. sorts events chronologically using canonical epoch ms, not formatted display strings', () => {
    const map = new Map<string, string>();
    const memStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    const seed: DemoAuditLog[] = [
      {
        id: 'ev-early',
        at: '9:00:00 am', // would sort wrongly if compared as formatted string
        occurredAt: '2026-12-30T03:30:00.000Z',
        actor: 'A',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        recordRef: 'a',
        outcome: 'SUCCESS',
        previousValue: '—',
        updatedValue: '—',
      },
      {
        id: 'ev-latest',
        at: '10:00:00 am',
        occurredAt: '2026-12-30T04:30:00.000Z',
        actor: 'B',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGOUT',
        recordRef: 'b',
        outcome: 'SUCCESS',
        previousValue: '—',
        updatedValue: '—',
      },
      {
        id: 'ev-legacy',
        at: '2026-12-30 23:59:59', // naive legacy local-time string with no offset
        actor: 'C',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGOUT',
        recordRef: 'c',
        outcome: 'SUCCESS',
        previousValue: '—',
        updatedValue: '—',
      },
    ];

    map.set('bfms_pacs_prototype_audit_events', JSON.stringify(seed));
    const repo = createPrototypeLocalAuditRepository(memStorage);
    const list = repo.listEvents();

    assert.equal(list[0].id, 'ev-latest');
    assert.equal(list[1].id, 'ev-early');
    assert.equal(list[2].id, 'ev-legacy'); // unverified legacy placed after canonical instants
    assert.ok(getAuditSortEpochMs(list[0]) > getAuditSortEpochMs(list[1]));
    assert.equal(getAuditSortEpochMs(list[2]), Number.NEGATIVE_INFINITY);
  });

  it('7. filters dates and datetime-local ranges accurately in IST across midnight', () => {
    const ev = { occurredAt: '2026-12-30T19:00:00.000Z' }; // 31 Dec 2026, 12:30 am IST

    // UTC date is 2026-12-30, IST date is 2026-12-31
    assert.equal(matchesAuditDateRangeIST(ev, '2026-12-31', '2026-12-31'), true);
    assert.equal(matchesAuditDateRangeIST(ev, '2026-12-30', '2026-12-30'), false);

    // datetime-local IST window
    assert.equal(matchesAuditDateRangeIST(ev, '2026-12-31T00:00', '2026-12-31T01:00'), true);
    assert.equal(matchesAuditDateRangeIST(ev, '2026-12-30T18:30', '2026-12-30T23:59'), false);
  });

  it('8. flags legacy naive timestamps separately without guessing and handles missing timestamps gracefully', () => {
    const legacy = { at: '2026-12-29 14:22:10' };
    const parsedLegacy = parseCanonicalAuditTimestamp(legacy);
    assert.equal(parsedLegacy.isLegacyUnverified, true);
    assert.equal(parsedLegacy.iso, null);
    assert.equal(formatAuditTimestampIST(legacy), '2026-12-29 14:22:10');

    const missing = {};
    const parsedMissing = parseCanonicalAuditTimestamp(missing);
    assert.equal(parsedMissing.isInvalid, true);
    assert.equal(formatAuditTimestampIST(missing), 'Timestamp unavailable');
  });

  it('9. guarantees identical IST formatting between table display and detail drawer helpers', () => {
    const ev = sanitizeAuditEvent(
      {
        actor: 'Arjun Deshmukh (Demo)',
        role: 'CENTRAL_ADMIN',
        module: 'Auth',
        action: 'DEMO_LOGIN_SUCCESS',
        eventType: 'LOGIN_SUCCESS',
        recordRef: 'admin.demo',
        outcome: 'SUCCESS',
        previousValue: 'signed_out',
        updatedValue: 'role=CENTRAL_ADMIN',
      },
      new Date('2026-12-30T10:15:20.000Z'),
    );

    const tableDisplay = formatAuditTimestampIST(ev);
    const drawerSubtitle = formatAuditTimestampIST(ev);
    const drawerDate = formatAuditDateIST(ev);
    const drawerTime = formatAuditTimeIST(ev);

    assert.equal(tableDisplay, drawerSubtitle);
    assert.ok(tableDisplay.includes(drawerDate));
    assert.ok(tableDisplay.includes(drawerTime));
  });
});

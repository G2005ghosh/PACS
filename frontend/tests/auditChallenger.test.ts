import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  compareAuditTimestamps,
  formatAuditTimestampDisplay,
  parseAuditTimestamp,
} from '../src/utils/dateTime.ts';

describe('Gate 2 Empirical Challenger — Audit IST Regressions', () => {
  it('AuditLogsPage CSV export filename uses IST date (getISTDateKey) rather than UTC toISOString().slice(0, 10)', () => {
    const auditPageSrc = fs.readFileSync(
      path.resolve(import.meta.dirname, '..', 'src', 'features', 'audit', 'AuditLogsPage.tsx'),
      'utf8',
    );
    assert.equal(
      /audit-logs-ist-\$\{new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)\}/.test(auditPageSrc),
      false,
      'CSV export filename uses UTC date (toISOString().slice(0, 10)) instead of IST date (getISTDateKey(new Date()))',
    );
  });

  it('parseAuditTimestamp, formatAuditTimestampDisplay, and compareAuditTimestamps never throw on null-prototype or non-coercible objects', () => {
    const nullProto = Object.create(null);
    const withNullProtoOccurredAt = { occurredAt: Object.create(null) };
    const withThrowingToString = {
      at: {
        toString() {
          throw new Error('non-coercible');
        },
      },
    };

    for (const weird of [nullProto, withNullProtoOccurredAt, withThrowingToString]) {
      assert.doesNotThrow(() => {
        const parsed = parseAuditTimestamp(weird);
        assert.notEqual(parsed.status, 'CANONICAL');
        formatAuditTimestampDisplay(weird);
        compareAuditTimestamps(weird, { occurredAt: '2026-12-30T18:30:00.000Z' });
      });
    }
  });
});

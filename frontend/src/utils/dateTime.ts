import type { AuditEventType, DemoAuditLog } from '../types/index.ts';

export const IST_LOCALE = 'en-IN';
export const IST_TIMEZONE = 'Asia/Kolkata';

export type TimestampStatus = 'CANONICAL' | 'LEGACY_LOCAL' | 'INVALID' | 'MISSING';

export interface ParsedAuditTimestamp {
  status: TimestampStatus;
  epochMs: number | null;
  canonicalIso: string | null;
  rawValue: string | null;
}

export interface FormattedAuditTimestamp {
  status: TimestampStatus;
  isCanonical: boolean;
  displayDateTime: string;
  displayDate: string;
  displayTime: string;
  displayExactTime: string;
  canonicalUtcIso: string | null;
  rawValue: string | null;
  statusLabel: string | null;
}

const MAX_ECMA_EPOCH_MS = 8.64e15;

const istDateTimeFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
  timeZone: IST_TIMEZONE,
  dateStyle: 'medium',
  timeStyle: 'medium',
  hour12: true,
});

const istDateFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
  timeZone: IST_TIMEZONE,
  dateStyle: 'medium',
});

const istTimeFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
  timeZone: IST_TIMEZONE,
  timeStyle: 'medium',
  hour12: true,
});

const istExactTimeFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
  timeZone: IST_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const istMachinePartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const TZ_AWARE_ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-](\d{2}):?(\d{2}))$/i;
const HAS_ISO_WITH_TZ_SHAPE_RE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-].*)$/i;
const LEGACY_ISO_LOCAL_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/;
const LEGACY_DMY_SLASH_RE =
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:\s*(am|pm))?)?$/i;
const LEGACY_D_MMM_Y_RE =
  /^(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:\s*(am|pm))?(?:\s+IST)?)?$/i;

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function isValidEpochMs(ts: unknown): ts is number {
  return (
    typeof ts === 'number' &&
    Number.isFinite(ts) &&
    Math.abs(ts) <= MAX_ECMA_EPOCH_MS &&
    !Number.isNaN(new Date(ts).getTime())
  );
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function isValidTimeParts(
  hour: number,
  minute: number,
  second: number,
  hasAmPm = false,
): boolean {
  if (hasAmPm) {
    if (hour < 1 || hour > 12) return false;
  } else {
    if (hour < 0 || hour > 23) return false;
  }
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;
  return true;
}

function isMissingValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') {
    const t = value.trim();
    return t === '' || t === '—';
  }
  return false;
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return String(value);
  } catch {
    return '[unprintable]';
  }
}

function parseStringTimestamp(raw: string): ParsedAuditTimestamp {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '—') {
    return { status: 'MISSING', epochMs: null, canonicalIso: null, rawValue: null };
  }

  const tzMatch = TZ_AWARE_ISO_RE.exec(trimmed);
  if (tzMatch) {
    const year = Number(tzMatch[1]);
    const month = Number(tzMatch[2]);
    const day = Number(tzMatch[3]);
    const hour = Number(tzMatch[4]);
    const minute = Number(tzMatch[5]);
    const second = tzMatch[6] !== undefined ? Number(tzMatch[6]) : 0;
    const frac = tzMatch[7] !== undefined ? `.${tzMatch[7]}` : '';
    const tzToken = tzMatch[8];

    if (
      !isValidCalendarDate(year, month, day) ||
      !isValidTimeParts(hour, minute, second, false)
    ) {
      return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
    }

    let normalizedTz = 'Z';
    if (tzToken.toUpperCase() !== 'Z') {
      const sign = tzToken[0];
      const offHour = Number(tzMatch[9]);
      const offMin = Number(tzMatch[10]);
      if (offHour < 0 || offHour > 23 || offMin < 0 || offMin > 59) {
        return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
      }
      normalizedTz = `${sign}${tzMatch[9]}:${tzMatch[10]}`;
    }

    const secStr = tzMatch[6] !== undefined ? tzMatch[6] : '00';
    const normalizedIso = `${tzMatch[1]}-${tzMatch[2]}-${tzMatch[3]}T${tzMatch[4]}:${tzMatch[5]}:${secStr}${frac}${normalizedTz}`;
    const ms = Date.parse(normalizedIso);
    if (!isValidEpochMs(ms)) {
      return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
    }
    return {
      status: 'CANONICAL',
      epochMs: ms,
      canonicalIso: new Date(ms).toISOString(),
      rawValue: trimmed,
    };
  }

  // Has an ISO date-time + TZ suffix shape that failed strict TZ validation (e.g. +25:00 or Feb 30)
  if (HAS_ISO_WITH_TZ_SHAPE_RE.test(trimmed)) {
    return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
  }

  const legacyIso = LEGACY_ISO_LOCAL_RE.exec(trimmed);
  if (legacyIso) {
    const year = Number(legacyIso[1]);
    const month = Number(legacyIso[2]);
    const day = Number(legacyIso[3]);
    const hour = legacyIso[4] !== undefined ? Number(legacyIso[4]) : 0;
    const minute = legacyIso[5] !== undefined ? Number(legacyIso[5]) : 0;
    const second = legacyIso[6] !== undefined ? Number(legacyIso[6]) : 0;
    if (
      isValidCalendarDate(year, month, day) &&
      isValidTimeParts(hour, minute, second, false)
    ) {
      return { status: 'LEGACY_LOCAL', epochMs: null, canonicalIso: null, rawValue: trimmed };
    }
    return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
  }

  const dmySlash = LEGACY_DMY_SLASH_RE.exec(trimmed);
  if (dmySlash) {
    const day = Number(dmySlash[1]);
    const month = Number(dmySlash[2]);
    const year = Number(dmySlash[3]);
    const hasTime = dmySlash[4] !== undefined;
    const hour = hasTime ? Number(dmySlash[4]) : 0;
    const minute = hasTime ? Number(dmySlash[5]) : 0;
    const second = dmySlash[6] !== undefined ? Number(dmySlash[6]) : 0;
    const hasAmPm = Boolean(dmySlash[7]);
    if (
      isValidCalendarDate(year, month, day) &&
      (!hasTime || isValidTimeParts(hour, minute, second, hasAmPm))
    ) {
      return { status: 'LEGACY_LOCAL', epochMs: null, canonicalIso: null, rawValue: trimmed };
    }
    return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
  }

  const dMmmY = LEGACY_D_MMM_Y_RE.exec(trimmed);
  if (dMmmY) {
    const day = Number(dMmmY[1]);
    const month = MONTH_INDEX[dMmmY[2].toLowerCase()] ?? 0;
    const year = Number(dMmmY[3]);
    const hasTime = dMmmY[4] !== undefined;
    const hour = hasTime ? Number(dMmmY[4]) : 0;
    const minute = hasTime ? Number(dMmmY[5]) : 0;
    const second = dMmmY[6] !== undefined ? Number(dMmmY[6]) : 0;
    const hasAmPm = Boolean(dMmmY[7]);
    if (
      isValidCalendarDate(year, month, day) &&
      (!hasTime || isValidTimeParts(hour, minute, second, hasAmPm))
    ) {
      return { status: 'LEGACY_LOCAL', epochMs: null, canonicalIso: null, rawValue: trimmed };
    }
    return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
  }

  return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: trimmed };
}

export function parseAuditTimestamp(input: unknown): ParsedAuditTimestamp {
  if (input === null || input === undefined) {
    return { status: 'MISSING', epochMs: null, canonicalIso: null, rawValue: null };
  }

  if (input instanceof Date) {
    const ms = input.getTime();
    if (isValidEpochMs(ms)) {
      const iso = input.toISOString();
      return { status: 'CANONICAL', epochMs: ms, canonicalIso: iso, rawValue: iso };
    }
    return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: 'Invalid Date' };
  }

  if (typeof input === 'number') {
    if (isValidEpochMs(input)) {
      return {
        status: 'CANONICAL',
        epochMs: input,
        canonicalIso: new Date(input).toISOString(),
        rawValue: String(input),
      };
    }
    return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: String(input) };
  }

  if (typeof input === 'string') {
    return parseStringTimestamp(input);
  }

  if (typeof input === 'object' && !Array.isArray(input)) {
    const obj = input as Record<string, unknown>;

    const hasOccurredAt =
      obj.occurredAt !== undefined &&
      obj.occurredAt !== null &&
      (typeof obj.occurredAt !== 'string' || obj.occurredAt.trim() !== '');

    if (hasOccurredAt) {
      if (typeof obj.occurredAt !== 'string') {
        return {
          status: 'INVALID',
          epochMs: null,
          canonicalIso: null,
          rawValue: safeStringify(obj.occurredAt),
        };
      }
      const parsedOccurred = parseStringTimestamp(obj.occurredAt);
      if (parsedOccurred.status !== 'CANONICAL' || parsedOccurred.epochMs === null) {
        return parsedOccurred;
      }
      if (obj.timestampMs !== undefined && obj.timestampMs !== null) {
        if (!isValidEpochMs(obj.timestampMs) || obj.timestampMs !== parsedOccurred.epochMs) {
          return {
            status: 'INVALID',
            epochMs: null,
            canonicalIso: null,
            rawValue: parsedOccurred.rawValue,
          };
        }
      }
      return parsedOccurred;
    }

    if (obj.timestampMs !== undefined && obj.timestampMs !== null) {
      if (isValidEpochMs(obj.timestampMs)) {
        return {
          status: 'CANONICAL',
          epochMs: obj.timestampMs,
          canonicalIso: new Date(obj.timestampMs).toISOString(),
          rawValue: safeStringify(obj.timestampMs),
        };
      }
      return {
        status: 'INVALID',
        epochMs: null,
        canonicalIso: null,
        rawValue: safeStringify(obj.timestampMs),
      };
    }

    if (!isMissingValue(obj.at)) {
      if (typeof obj.at !== 'string') {
        return {
          status: 'INVALID',
          epochMs: null,
          canonicalIso: null,
          rawValue: safeStringify(obj.at),
        };
      }
      return parseStringTimestamp(obj.at);
    }

    if (!isMissingValue(obj.date)) {
      if (typeof obj.date !== 'string') {
        return {
          status: 'INVALID',
          epochMs: null,
          canonicalIso: null,
          rawValue: safeStringify(obj.date),
        };
      }
      if (!isMissingValue(obj.exactTime)) {
        if (typeof obj.exactTime !== 'string') {
          return {
            status: 'INVALID',
            epochMs: null,
            canonicalIso: null,
            rawValue: safeStringify(obj.exactTime),
          };
        }
        const dateTrim = obj.date.trim();
        const timeTrim = obj.exactTime.trim();
        const sep = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timeTrim) ? 'T' : ' ';
        return parseStringTimestamp(`${dateTrim}${sep}${timeTrim}`);
      }
      return parseStringTimestamp(obj.date);
    }

    return { status: 'MISSING', epochMs: null, canonicalIso: null, rawValue: null };
  }

  return { status: 'INVALID', epochMs: null, canonicalIso: null, rawValue: safeStringify(input) };
}

export function createCanonicalTimestamp(
  input?: Date | number | string,
): { occurredAt: string; timestampMs: number } {
  if (input === undefined) {
    const now = new Date();
    return {
      occurredAt: now.toISOString(),
      timestampMs: now.getTime(),
    };
  }

  const parsed = parseAuditTimestamp(input);
  if (parsed.status !== 'CANONICAL' || parsed.epochMs === null) {
    throw new RangeError(
      `Invalid timestamp input passed to createCanonicalTimestamp: ${safeStringify(input)}`,
    );
  }
  const canonicalDate = new Date(parsed.epochMs);
  return {
    occurredAt: canonicalDate.toISOString(),
    timestampMs: canonicalDate.getTime(),
  };
}

function resolveCanonicalDate(input: Date | number | string): Date | null {
  const parsed = parseAuditTimestamp(input);
  if (parsed.status !== 'CANONICAL' || parsed.epochMs === null) return null;
  return new Date(parsed.epochMs);
}

export function formatDateTimeIST(date: Date | number | string): string {
  const valid = resolveCanonicalDate(date);
  if (!valid) return 'Invalid timestamp';
  return istDateTimeFormatter.format(valid);
}

export function formatDateIST(date: Date | number | string): string {
  const valid = resolveCanonicalDate(date);
  if (!valid) return 'Invalid timestamp';
  return istDateFormatter.format(valid);
}

export function formatTimeIST(date: Date | number | string): string {
  const valid = resolveCanonicalDate(date);
  if (!valid) return 'Invalid timestamp';
  return istTimeFormatter.format(valid);
}

export function formatExactTimeIST(date: Date | number | string): string {
  const valid = resolveCanonicalDate(date);
  if (!valid) return 'Invalid timestamp';
  const ms = String(valid.getUTCMilliseconds()).padStart(3, '0');
  const parts = istExactTimeFormatter.formatToParts(valid);
  let out = '';
  for (const part of parts) {
    out += part.value;
    if (part.type === 'second') {
      out += `.${ms}`;
    }
  }
  return `${out} IST`;
}

function getISTMachineParts(
  date: Date | number | string,
): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  ms: string;
} | null {
  const valid = resolveCanonicalDate(date);
  if (!valid) return null;
  const parts = istMachinePartsFormatter.formatToParts(valid);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const year = map.year;
  const month = map.month;
  const day = map.day;
  const rawHour = map.hour;
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = map.minute;
  const second = map.second;
  if (!year || !month || !day || !hour || !minute || !second) return null;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    ms: String(valid.getUTCMilliseconds()).padStart(3, '0'),
  };
}

export function getISTDateKey(date: Date | number | string): string {
  const p = getISTMachineParts(date);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

export function getISTMinuteKey(date: Date | number | string): string {
  const p = getISTMachineParts(date);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` : '';
}

export function getISTSecondKey(date: Date | number | string): string {
  const p = getISTMachineParts(date);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}` : '';
}

export function getISTTime24Ms(date: Date | number | string): string {
  const p = getISTMachineParts(date);
  return p ? `${p.hour}:${p.minute}:${p.second}.${p.ms}` : '';
}

export function formatAuditTimestampDisplay(input: unknown): FormattedAuditTimestamp {
  const parsed = parseAuditTimestamp(input);

  if (parsed.status === 'CANONICAL' && parsed.epochMs !== null) {
    const d = new Date(parsed.epochMs);
    return {
      status: 'CANONICAL',
      isCanonical: true,
      displayDateTime: formatDateTimeIST(d),
      displayDate: formatDateIST(d),
      displayTime: formatTimeIST(d),
      displayExactTime: formatExactTimeIST(d),
      canonicalUtcIso: parsed.canonicalIso,
      rawValue: parsed.rawValue,
      statusLabel: null,
    };
  }

  if (parsed.status === 'LEGACY_LOCAL' && parsed.rawValue !== null) {
    const raw = parsed.rawValue;
    return {
      status: 'LEGACY_LOCAL',
      isCanonical: false,
      displayDateTime: raw,
      displayDate: 'TZ Unverified',
      displayTime: 'TZ Unverified',
      displayExactTime: raw,
      canonicalUtcIso: null,
      rawValue: raw,
      statusLabel: 'Legacy Local Time (TZ Unverified)',
    };
  }

  if (parsed.status === 'INVALID') {
    const raw = parsed.rawValue;
    const label = raw ? `Invalid timestamp (${raw})` : 'Invalid timestamp';
    return {
      status: 'INVALID',
      isCanonical: false,
      displayDateTime: label,
      displayDate: 'Invalid timestamp',
      displayTime: 'Invalid timestamp',
      displayExactTime: label,
      canonicalUtcIso: null,
      rawValue: raw,
      statusLabel: 'Invalid timestamp',
    };
  }

  return {
    status: 'MISSING',
    isCanonical: false,
    displayDateTime: 'Timestamp missing',
    displayDate: 'Timestamp missing',
    displayTime: 'Timestamp missing',
    displayExactTime: 'Timestamp missing',
    canonicalUtcIso: null,
    rawValue: null,
    statusLabel: 'Timestamp missing',
  };
}

export function compareAuditTimestamps(
  a: unknown,
  b: unknown,
  dir: 'asc' | 'desc' = 'desc',
): number {
  const pa = parseAuditTimestamp(a);
  const pb = parseAuditTimestamp(b);
  const aValid = pa.status === 'CANONICAL' && pa.epochMs !== null;
  const bValid = pb.status === 'CANONICAL' && pb.epochMs !== null;

  if (aValid && bValid) {
    return (pa.epochMs! - pb.epochMs!) * (dir === 'asc' ? 1 : -1);
  }
  if (aValid && !bValid) return -1;
  if (!aValid && bValid) return 1;
  return 0;
}

type ParsedFilterBound =
  | { kind: 'epoch'; value: number }
  | { kind: 'date'; value: string }
  | { kind: 'minute'; value: string }
  | { kind: 'second'; value: string }
  | { kind: 'invalid' };

function parseFilterBound(rawBound: string): ParsedFilterBound {
  const trimmed = rawBound.trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = parseStringTimestamp(trimmed);
    if (parsed.status === 'CANONICAL' && parsed.epochMs !== null) {
      return { kind: 'epoch', value: parsed.epochMs };
    }
    return { kind: 'invalid' };
  }

  const mDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (mDate) {
    if (isValidCalendarDate(Number(mDate[1]), Number(mDate[2]), Number(mDate[3]))) {
      return { kind: 'date', value: trimmed };
    }
    return { kind: 'invalid' };
  }

  const mMin = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(trimmed);
  if (mMin) {
    if (
      isValidCalendarDate(Number(mMin[1]), Number(mMin[2]), Number(mMin[3])) &&
      isValidTimeParts(Number(mMin[4]), Number(mMin[5]), 0, false)
    ) {
      return {
        kind: 'minute',
        value: `${mMin[1]}-${mMin[2]}-${mMin[3]}T${mMin[4]}:${mMin[5]}`,
      };
    }
    return { kind: 'invalid' };
  }

  const mSec = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})$/.exec(trimmed);
  if (mSec) {
    if (
      isValidCalendarDate(Number(mSec[1]), Number(mSec[2]), Number(mSec[3])) &&
      isValidTimeParts(Number(mSec[4]), Number(mSec[5]), Number(mSec[6]), false)
    ) {
      return {
        kind: 'second',
        value: `${mSec[1]}-${mSec[2]}-${mSec[3]}T${mSec[4]}:${mSec[5]}:${mSec[6]}`,
      };
    }
    return { kind: 'invalid' };
  }

  return { kind: 'invalid' };
}

export function matchesISTDateRange(
  input: unknown,
  dateFrom?: string,
  dateTo?: string,
): boolean {
  const from = dateFrom?.trim() ?? '';
  const to = dateTo?.trim() ?? '';
  if (!from && !to) return true;

  const parsed = parseAuditTimestamp(input);
  if (parsed.status !== 'CANONICAL' || parsed.epochMs === null) {
    return false;
  }

  const d = new Date(parsed.epochMs);

  if (from) {
    const bound = parseFilterBound(from);
    if (bound.kind === 'invalid') return false;
    if (bound.kind === 'epoch' && parsed.epochMs < bound.value) return false;
    if (bound.kind === 'date' && getISTDateKey(d) < bound.value) return false;
    if (bound.kind === 'minute' && getISTMinuteKey(d) < bound.value) return false;
    if (bound.kind === 'second' && getISTSecondKey(d) < bound.value) return false;
  }

  if (to) {
    const bound = parseFilterBound(to);
    if (bound.kind === 'invalid') return false;
    if (bound.kind === 'epoch' && parsed.epochMs > bound.value) return false;
    if (bound.kind === 'date' && getISTDateKey(d) > bound.value) return false;
    if (bound.kind === 'minute' && getISTMinuteKey(d) > bound.value) return false;
    if (bound.kind === 'second' && getISTSecondKey(d) > bound.value) return false;
  }

  return true;
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : safeStringify(value);
  const formulaSafe = /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[,"\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function inferEventTypeFallback(action: string): AuditEventType {
  const upper = action.toUpperCase();
  if (upper.includes('ACCOUNT_LOCKED')) return 'ACCOUNT_LOCKED';
  if (upper.includes('LOGIN_SUCCESS')) return 'LOGIN_SUCCESS';
  if (
    upper.includes('LOGIN_FAIL') ||
    upper.includes('ROLE_MISMATCH') ||
    upper.includes('ACCOUNT_INACTIVE') ||
    upper.includes('LOGIN_NETWORK_ERROR')
  ) {
    return 'LOGIN_FAILED';
  }
  if (upper.includes('LOGOUT')) return 'LOGOUT';
  if (upper.includes('SESSION_EXPIRED')) return 'SESSION_EXPIRED';
  if (upper.includes('PASSWORD_CHANGE')) return 'PASSWORD_CHANGE';
  if (upper.includes('PASSWORD_RESET')) return 'PASSWORD_RESET';
  if (upper.includes('UNAUTHORIZED') || upper.includes('DENIED') || upper.includes('FORBIDDEN')) {
    return 'ACCESS_DENIED';
  }
  if (upper.includes('PREVIEW_ENTER')) return 'PREVIEW_ENTER';
  if (upper.includes('PREVIEW_EXIT')) return 'PREVIEW_EXIT';
  return 'SYSTEM_ACTION';
}

export function exportAuditLogsToCsv(events: DemoAuditLog[]): string {
  const headers = [
    'Event ID',
    'Request ID',
    'Event Date (IST)',
    'Exact Event Time (IST)',
    'Display Timestamp (IST)',
    'Canonical Timestamp (UTC ISO-8601)',
    'Timestamp Status',
    'Event Type',
    'Actor',
    'Login ID',
    'Role',
    'Scope',
    'Module',
    'Action',
    'Record Ref',
    'Outcome',
    'Session Ref',
    'Previous Value (Redacted)',
    'Updated Value (Redacted)',
    'Source',
  ];

  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const ev of events) {
    const display = formatAuditTimestampDisplay(ev);
    const resolvedType = ev.eventType ?? inferEventTypeFallback(ev.action ?? '');
    const row = [
      ev.id ?? '',
      ev.requestId ?? '',
      display.displayDate,
      display.displayExactTime,
      display.displayDateTime,
      display.canonicalUtcIso ?? '',
      display.status,
      resolvedType,
      ev.actor ?? '',
      ev.loginId ?? ev.actorUserId ?? '',
      ev.role ?? '',
      ev.scopeLabel ?? '',
      ev.module ?? '',
      ev.action ?? '',
      ev.recordRef ?? '',
      ev.outcome ?? '',
      ev.sessionRef ?? '',
      ev.previousValue ?? '',
      ev.updatedValue ?? '',
      ev.source ?? '',
    ];
    rows.push(row.map(escapeCsvCell).join(','));
  }

  return rows.join('\r\n');
}

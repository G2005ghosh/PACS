/**
 * BFMS PACS — Live Audit Event Service (Prototype-Local Adapter)
 * --------------------------------------------------------------
 * Implements a clean repository/service boundary aligned with
 * docs/06-Security-Architecture.md so a future Express + MongoDB Atlas
 * backend can replace this browser-local adapter without UI rewrites.
 *
 * IMPORTANT:
 * - Zero hardcoded login/logout sample rows. Starts strictly empty ([]).
 * - Zero events emitted during initialization or Audit Logs page open.
 * - Prototype-local browser storage is NOT immutable, tamper-proof, or
 *   equivalent to an authoritative server-side security audit log.
 * - NEVER stores passwords, hashes, tokens, cookies, CSRF secrets,
 *   encryption keys, or full bank account numbers.
 */

import type {
  AuditEventType,
  AuditLogFilter,
  AuditOutcome,
  AuditStreamStatus,
  DemoAuditLog,
} from '../types/index.ts';
import {
  IST_LOCALE,
  IST_TIMEZONE,
  compareAuditTimestamps,
  createCanonicalTimestamp,
  formatAuditTimestampDisplay,
  formatDateIST,
  formatDateTimeIST,
  formatTimeIST,
  getISTDateKey,
  getISTMinuteKey,
  getISTTime24Ms,
  matchesISTDateRange,
  parseAuditTimestamp,
} from '../utils/dateTime.ts';

export const PROTOTYPE_AUDIT_STORAGE_KEY = 'bfms_pacs_prototype_audit_events';
export const PROTOTYPE_AUDIT_BANNER =
  'PROTOTYPE AUDIT DATA — BROWSER LOCAL, NOT AN AUTHORITATIVE SECURITY LOG.';

export const MAX_PROTOTYPE_AUDIT_EVENTS = 500;

export interface AuditStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AuditEventInput {
  actor: string;
  actorUserId?: string;
  loginId?: string;
  role: string;
  scopeLabel?: string;
  module: string;
  action: string;
  eventType?: AuditEventType;
  recordRef: string;
  outcome: AuditOutcome;
  previousValue: string;
  updatedValue: string;
  sessionRef?: string;
  requestId?: string;
  occurredAt?: string | number | Date;
}

export interface AuditLogRepository {
  readonly source: 'PROTOTYPE_LOCAL' | 'BACKEND_API';
  listEvents(filter?: AuditLogFilter): DemoAuditLog[];
  getEventById(id: string): DemoAuditLog | null;
  appendEvent(input: AuditEventInput): DemoAuditLog;
  subscribe(listener: (events: DemoAuditLog[], status: AuditStreamStatus) => void): () => void;
  isConnected(): boolean;
  getStreamStatus(): AuditStreamStatus;
}

const SECRET_KEY_NAMES =
  'password|passwd|pwd|passcode|secret|csrfSecret|csrf_secret|clientSecret|client_secret|secretKey|secret_key|token|accessToken|access_token|refreshToken|refresh_token|csrf|csrfToken|csrf_token|xsrf|xsrfToken|xsrf_token|cookie|sessionCookie|session_cookie|authCookie|auth_cookie|set-cookie|encryptionKey|encryption_key|privateKey|private_key|apiKey|api_key|authorization';

const SENSITIVE_KEY_VALUE_RE = new RegExp(
  `(["']?)\\b(${SECRET_KEY_NAMES})\\b\\1\\s*[:=]\\s*(?:"[^"]*"|'[^']*'|[^\\s,;}\\])]+)`,
  'gi',
);

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const HASH_RE = /\$(?:argon2(?:id|i|d)?|2[aby]?)\$[^\s;'"}\]]+/gi;
const FORMATTED_BANK_ACCT_RE = /\b(?:\d{4}[-\s]){2,3}\d{4,6}\b/g;
const BANK_ACCT_RE = /\b(?<!\d)(\d{9,18})(?!\d)\b/g;

/**
 * Redacts potential secrets, hashes, tokens, cookies, and full bank account numbers
 * (both unformatted 9-18 digit numbers and formatted 3- or 4-group digit patterns).
 */
export function redactAuditText(raw: string | undefined | null): string {
  if (!raw) return '—';
  let text = String(raw);
  text = text.replace(JWT_RE, '[REDACTED_JWT]');
  text = text.replace(BEARER_RE, 'Bearer [REDACTED_TOKEN]');
  text = text.replace(HASH_RE, '[REDACTED_HASH]');
  text = text.replace(
    SENSITIVE_KEY_VALUE_RE,
    (_m, quote: string, key: string) =>
      quote ? `${quote}${key}${quote}:${quote}[REDACTED]${quote}` : `${key}=[REDACTED]`,
  );
  text = text.replace(FORMATTED_BANK_ACCT_RE, (formatted: string) => {
    const digits = formatted.replace(/[-\s]/g, '');
    const tail = digits.slice(-4);
    return `XXXX-XXXX-${tail}`;
  });
  text = text.replace(BANK_ACCT_RE, (digits: string) => {
    const tail = digits.slice(-4);
    return `XXXX-XXXX-${tail}`;
  });
  return text.slice(0, 400);
}

/**
 * Infers a canonical AuditEventType from action string if not explicitly provided.
 */
export function inferAuditEventType(action: string): AuditEventType {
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

function randomHex(len = 6): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, len)
      .toUpperCase();
  }
  return Math.random().toString(16).slice(2, 2 + len).toUpperCase().padEnd(len, '0');
}

export function createSessionRef(): string {
  return `SES-${randomHex(8)}`;
}

export function createRequestId(): string {
  return `REQ-${Date.now().toString(36).toUpperCase()}-${randomHex(4)}`;
}

export function createEventId(): string {
  return `AUD-${Date.now().toString(36).toUpperCase()}-${randomHex(4)}`;
}

export const AUDIT_TIMEZONE = IST_TIMEZONE;
export const AUDIT_LOCALE = IST_LOCALE;
export const AUDIT_TZ_LABEL = 'IST (UTC+05:30)';

export interface ParsedAuditTimestamp {
  iso: string | null;
  epochMs: number | null;
  isLegacyUnverified: boolean;
  isInvalid: boolean;
  rawFallback: string;
}

/**
 * Resolves a stored audit record's timestamp into a canonical UTC instant
 * WITHOUT mutating stored data or guessing the timezone of legacy naive strings.
 */
export function parseCanonicalAuditTimestamp(ev: Partial<DemoAuditLog>): ParsedAuditTimestamp {
  const parsed = parseAuditTimestamp(ev);
  return {
    iso: parsed.canonicalIso,
    epochMs: parsed.epochMs,
    isLegacyUnverified: parsed.status === 'LEGACY_LOCAL',
    isInvalid: parsed.status === 'INVALID' || parsed.status === 'MISSING',
    rawFallback: parsed.rawValue ?? '',
  };
}

/**
 * Formats an audit event's canonical UTC instant in India Standard Time (Asia/Kolkata, en-IN).
 * Delegates all conversion to src/utils/dateTime.ts (Intl.DateTimeFormat).
 */
export function formatAuditTimestampIST(ev: Partial<DemoAuditLog>): string {
  const display = formatAuditTimestampDisplay(ev);
  if (display.status === 'MISSING') {
    return 'Timestamp unavailable';
  }
  return display.displayDateTime;
}

export function formatAuditDateIST(ev: Partial<DemoAuditLog>): string {
  const parsed = parseAuditTimestamp(ev);
  if (parsed.status === 'CANONICAL' && parsed.epochMs !== null) {
    return formatDateIST(new Date(parsed.epochMs));
  }
  if (parsed.status === 'LEGACY_LOCAL' && parsed.rawValue) {
    return parsed.rawValue.slice(0, 10) || parsed.rawValue;
  }
  return 'Date unavailable';
}

export function formatAuditTimeIST(ev: Partial<DemoAuditLog>): string {
  const parsed = parseAuditTimestamp(ev);
  if (parsed.status === 'CANONICAL' && parsed.epochMs !== null) {
    return formatTimeIST(new Date(parsed.epochMs));
  }
  if (parsed.status === 'LEGACY_LOCAL' && parsed.rawValue) {
    return parsed.rawValue.slice(11).trim() || 'Unverified';
  }
  return 'Time unavailable';
}

/** Returns canonical YYYY-MM-DD in Asia/Kolkata for date filter comparisons. */
export function getAuditDateKeyIST(ev: Partial<DemoAuditLog>): string | null {
  const parsed = parseAuditTimestamp(ev);
  if (parsed.status !== 'CANONICAL' || parsed.epochMs === null) return null;
  return getISTDateKey(new Date(parsed.epochMs)) || null;
}

/** Returns canonical YYYY-MM-DDTHH:mm in Asia/Kolkata for datetime-local filter comparisons. */
export function getAuditDateTimeKeyIST(ev: Partial<DemoAuditLog>): string | null {
  const parsed = parseAuditTimestamp(ev);
  if (parsed.status !== 'CANONICAL' || parsed.epochMs === null) return null;
  return getISTMinuteKey(new Date(parsed.epochMs)) || null;
}

/** Canonical epoch milliseconds for chronological sorting (never sorts formatted strings). */
export function getAuditSortEpochMs(ev: Partial<DemoAuditLog>): number {
  const parsed = parseAuditTimestamp(ev);
  return parsed.epochMs !== null ? parsed.epochMs : Number.NEGATIVE_INFINITY;
}

export function sanitizeAuditEvent(input: AuditEventInput, now = new Date()): DemoAuditLog {
  const fallbackNow = Number.isFinite(now.getTime()) ? now : new Date();
  const { occurredAt, timestampMs } = createCanonicalTimestamp(input.occurredAt ?? fallbackNow);
  const d = new Date(timestampMs);
  const safeLogin = input.loginId ? redactAuditText(input.loginId) : undefined;
  const safeActor = redactAuditText(input.actor || 'anonymous');

  return {
    id: createEventId(),
    requestId: input.requestId || createRequestId(),
    actorUserId: input.actorUserId ? redactAuditText(input.actorUserId) : safeLogin || 'unauthenticated',
    loginId: safeLogin,
    actor: safeActor,
    role: redactAuditText(input.role || 'UNAUTHENTICATED'),
    scopeLabel: input.scopeLabel ? redactAuditText(input.scopeLabel) : 'Unassigned',
    eventType: input.eventType ?? inferAuditEventType(input.action),
    module: redactAuditText(input.module),
    action: redactAuditText(input.action),
    recordRef: redactAuditText(input.recordRef),
    outcome: input.outcome,
    previousValue: redactAuditText(input.previousValue),
    updatedValue: redactAuditText(input.updatedValue),
    date: getISTDateKey(d),
    exactTime: getISTTime24Ms(d),
    at: formatDateTimeIST(d),
    occurredAt,
    timestampMs,
    sessionRef: input.sessionRef ? redactAuditText(input.sessionRef) : undefined,
    source: 'PROTOTYPE_LOCAL',
  };
}

function resolveBrowserStorage(): AuditStorageAdapter | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function sortEventsNewestFirst(list: DemoAuditLog[]): DemoAuditLog[] {
  return list
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const cmp = compareAuditTimestamps(a.event, b.event, 'desc');
      return cmp !== 0 ? cmp : a.index - b.index;
    })
    .map((entry) => entry.event);
}

export function matchesAuditDateRangeIST(
  ev: Partial<DemoAuditLog>,
  dateFrom?: string,
  dateTo?: string,
): boolean {
  return matchesISTDateRange(ev, dateFrom, dateTo);
}

function matchesAuditFilter(ev: DemoAuditLog, filter?: AuditLogFilter): boolean {
  if (!filter) return true;
  const resolvedType = ev.eventType ?? inferAuditEventType(ev.action);
  if (filter.eventType && filter.eventType !== 'ALL' && resolvedType !== filter.eventType) {
    return false;
  }
  if (filter.role && filter.role !== 'ALL' && ev.role !== filter.role) {
    return false;
  }
  if (filter.module && filter.module !== 'ALL' && ev.module !== filter.module) {
    return false;
  }
  if (filter.outcome && filter.outcome !== 'ALL' && ev.outcome !== filter.outcome) {
    return false;
  }
  if (filter.actorLoginId && filter.actorLoginId.trim()) {
    const target = filter.actorLoginId.trim().toLowerCase();
    const evLogin = (ev.loginId ?? ev.actorUserId ?? '').toLowerCase();
    if (!evLogin.includes(target)) return false;
  }
  if (!matchesISTDateRange(ev, filter.dateFrom, filter.dateTo)) {
    return false;
  }
  if (filter.search && filter.search.trim()) {
    const q = filter.search.trim().toLowerCase();
    const safeAt = typeof ev.at === 'string' ? ev.at : '';
    const displayAt = formatAuditTimestampDisplay(ev).displayDateTime;
    const hay =
      `${ev.id} ${ev.requestId ?? ''} ${safeAt} ${displayAt} ${ev.actor} ${ev.actorUserId ?? ''} ${ev.loginId ?? ''} ${ev.role} ${ev.scopeLabel ?? ''} ${ev.module} ${ev.action} ${resolvedType} ${ev.recordRef} ${ev.sessionRef ?? ''} ${ev.previousValue} ${ev.updatedValue}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/**
 * Browser-local prototype audit repository with live pub/sub updates.
 * Accepts an optional storage adapter for deterministic Node tests.
 * Replace with a backend HTTP/SSE repository once Express + MongoDB APIs exist.
 */
export function createPrototypeLocalAuditRepository(
  storageOverride?: AuditStorageAdapter | null,
): AuditLogRepository {
  let hasStorageError = false;

  const getStorage = (): AuditStorageAdapter | null =>
    storageOverride !== undefined ? storageOverride : resolveBrowserStorage();

  const readStoredEvents = (): DemoAuditLog[] => {
    const storage = getStorage();
    if (!storage) return [];
    try {
      const raw = storage.getItem(PROTOTYPE_AUDIT_STORAGE_KEY);
      if (!raw) {
        hasStorageError = false;
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        hasStorageError = true;
        return [];
      }
      hasStorageError = false;
      return sortEventsNewestFirst(
        parsed.filter(
          (item): item is DemoAuditLog =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.action === 'string' &&
            typeof item.outcome === 'string',
        ),
      );
    } catch {
      hasStorageError = true;
      return [];
    }
  };

  const writeStoredEvents = (nextEvents: DemoAuditLog[]): void => {
    const storage = getStorage();
    if (!storage) return;
    try {
      storage.setItem(
        PROTOTYPE_AUDIT_STORAGE_KEY,
        JSON.stringify(nextEvents.slice(0, MAX_PROTOTYPE_AUDIT_EVENTS)),
      );
      hasStorageError = false;
    } catch {
      hasStorageError = true;
    }
  };

  let events: DemoAuditLog[] = readStoredEvents();
  const listeners = new Set<(events: DemoAuditLog[], status: AuditStreamStatus) => void>();
  let storageBound = false;

  const computeStatus = (): AuditStreamStatus => {
    if (hasStorageError) return 'ERROR';
    return listeners.size > 0 ? 'LIVE' : 'DISCONNECTED';
  };

  const notifyAll = () => {
    const snapshot = sortEventsNewestFirst(events);
    const status = computeStatus();
    listeners.forEach((listener) => {
      try {
        listener(snapshot, status);
      } catch {
        // Isolate broken subscribers
      }
    });
  };

  const handleStorageEvent = (e: StorageEvent) => {
    if (e.key === PROTOTYPE_AUDIT_STORAGE_KEY) {
      events = readStoredEvents();
      notifyAll();
    }
  };

  const ensureStorageListener = () => {
    if (storageOverride !== undefined || storageBound || typeof window === 'undefined') return;
    window.addEventListener('storage', handleStorageEvent);
    storageBound = true;
  };

  return {
    source: 'PROTOTYPE_LOCAL',
    listEvents(filter?: AuditLogFilter) {
      const sorted = sortEventsNewestFirst(events);
      return filter ? sorted.filter((ev) => matchesAuditFilter(ev, filter)) : sorted;
    },
    getEventById(id: string) {
      return events.find((ev) => ev.id === id) ?? null;
    },
    appendEvent(input: AuditEventInput) {
      const event = sanitizeAuditEvent(input);
      events = sortEventsNewestFirst([event, ...events]).slice(0, MAX_PROTOTYPE_AUDIT_EVENTS);
      writeStoredEvents(events);
      notifyAll();
      return event;
    },
    subscribe(listener) {
      ensureStorageListener();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (
          storageOverride === undefined &&
          listeners.size === 0 &&
          storageBound &&
          typeof window !== 'undefined'
        ) {
          window.removeEventListener('storage', handleStorageEvent);
          storageBound = false;
        }
      };
    },
    isConnected() {
      return !hasStorageError && listeners.size > 0;
    },
    getStreamStatus() {
      return computeStatus();
    },
  };
}

export const auditService = createPrototypeLocalAuditRepository();

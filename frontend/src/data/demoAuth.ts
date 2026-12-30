/**
 * PROTOTYPE-ONLY DEMONSTRATION AUTHENTICATION FIXTURES
 * ----------------------------------------------------
 * - Strictly fictional accounts for UI/UX review ONLY.
 * - Role selection at login is a PROPOSED UX CHANGE pending stakeholder approval
 *   (original SRS specifies assigned roles only).
 * - Selected role NEVER independently grants permissions; all three
 *   (Login ID, Password, Selected Role) must match the same account fixture.
 * - NEVER use client-side fixtures or plain credentials in production.
 */

import type { DataScope, RoleKey } from '../types/index.ts';
import { createCanonicalTimestamp } from '../utils/dateTime.ts';

export interface DemoAuthAccount {
  loginId: string;
  demoPasscode: string;
  fullName: string;
  roleKey: Exclude<RoleKey, 'OPERATOR_PREVIEW'>;
  roleLabel: string;
  scopeBadge: string;
  scope: DataScope;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface DemoAuthSession {
  userId?: string;
  loginId: string;
  fullName: string;
  /** True assigned role of the authenticated account (never overwritten by preview). */
  roleKey: Exclude<RoleKey, 'OPERATOR_PREVIEW'>;
  scope?: DataScope;
  authenticatedAt: string;
  authenticatedAtMs?: number;
  /** Non-secret opaque reference used solely for audit correlation (never a token). */
  sessionRef?: string;
}

export type DemoAuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'ROLE_MISMATCH'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_LOCKED'
  | 'TEMP_FAILURE'
  | 'NETWORK_FAILURE';

export type DemoAuthResult =
  | { ok: true; session: DemoAuthSession }
  | { ok: false; code: DemoAuthErrorCode; message: string };

export const MAX_LOCKOUT_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const LOCKOUT_STORAGE_KEY = 'bfms_pacs_prototype_lockouts';

export interface LockoutStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface AccountLockoutRecord {
  count: number;
  lockedUntil: number;
}

export interface AccountLockoutState {
  isLocked: boolean;
  attempts: number;
  lockedUntil: number;
  remainingMs: number;
  remainingSeconds: number;
}

/**
 * In-memory prototype passcode overrides only — NEVER written to localStorage or sessionStorage.
 */
const prototypePasscodeOverrides = new Map<string, string>();

function normalizeLoginId(rawLoginId: string): string {
  return rawLoginId.trim().toLowerCase() || 'anonymous';
}

function resolveLockoutStorage(storageOverride?: LockoutStorageAdapter | null): LockoutStorageAdapter | null {
  if (storageOverride !== undefined) return storageOverride;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readLockoutMap(storageOverride?: LockoutStorageAdapter | null): Record<string, AccountLockoutRecord> {
  const storage = resolveLockoutStorage(storageOverride);
  if (!storage) return {};
  try {
    const raw = storage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, AccountLockoutRecord> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        const rec = v as { count?: unknown; lockedUntil?: unknown };
        out[k] = {
          count: typeof rec.count === 'number' && Number.isFinite(rec.count) ? rec.count : 0,
          lockedUntil: typeof rec.lockedUntil === 'number' && Number.isFinite(rec.lockedUntil) ? rec.lockedUntil : 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeLockoutMap(
  map: Record<string, AccountLockoutRecord>,
  storageOverride?: LockoutStorageAdapter | null,
): void {
  const storage = resolveLockoutStorage(storageOverride);
  if (!storage) return;
  try {
    storage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or disabled storage errors
  }
}

export function getAccountLockoutState(
  rawLoginId: string,
  storageOverride?: LockoutStorageAdapter | null,
  nowMs = Date.now(),
): AccountLockoutState {
  const key = normalizeLoginId(rawLoginId);
  const map = readLockoutMap(storageOverride);
  const rec = map[key];
  if (!rec) {
    return { isLocked: false, attempts: 0, lockedUntil: 0, remainingMs: 0, remainingSeconds: 0 };
  }
  if (rec.lockedUntil > nowMs) {
    const remainingMs = rec.lockedUntil - nowMs;
    return {
      isLocked: true,
      attempts: rec.count,
      lockedUntil: rec.lockedUntil,
      remainingMs,
      remainingSeconds: Math.ceil(remainingMs / 1000),
    };
  }
  // Lockout expired — clean up stale entry
  if (rec.lockedUntil > 0 && rec.lockedUntil <= nowMs) {
    delete map[key];
    writeLockoutMap(map, storageOverride);
    return { isLocked: false, attempts: 0, lockedUntil: 0, remainingMs: 0, remainingSeconds: 0 };
  }
  return {
    isLocked: false,
    attempts: rec.count,
    lockedUntil: 0,
    remainingMs: 0,
    remainingSeconds: 0,
  };
}

export function recordFailedLoginAttempt(
  rawLoginId: string,
  storageOverride?: LockoutStorageAdapter | null,
  nowMs = Date.now(),
): AccountLockoutState & { justLocked: boolean } {
  const key = normalizeLoginId(rawLoginId);
  const map = readLockoutMap(storageOverride);
  const prev = map[key];
  const baseCount = prev && prev.lockedUntil <= nowMs ? (prev.lockedUntil > 0 ? 0 : prev.count) : (prev?.count ?? 0);
  const nextCount = baseCount + 1;
  const justLocked = nextCount >= MAX_LOCKOUT_ATTEMPTS;
  const lockedUntil = justLocked ? nowMs + LOCKOUT_DURATION_MS : 0;

  map[key] = {
    count: justLocked ? MAX_LOCKOUT_ATTEMPTS : nextCount,
    lockedUntil,
  };
  writeLockoutMap(map, storageOverride);

  const remainingMs = justLocked ? LOCKOUT_DURATION_MS : 0;
  return {
    isLocked: justLocked,
    justLocked,
    attempts: map[key].count,
    lockedUntil,
    remainingMs,
    remainingSeconds: Math.ceil(remainingMs / 1000),
  };
}

export function clearAccountLockout(
  rawLoginId: string,
  storageOverride?: LockoutStorageAdapter | null,
): void {
  const key = normalizeLoginId(rawLoginId);
  const map = readLockoutMap(storageOverride);
  if (key in map) {
    delete map[key];
    writeLockoutMap(map, storageOverride);
  }
}

export function resetPrototypeLockouts(storageOverride?: LockoutStorageAdapter | null): void {
  const storage = resolveLockoutStorage(storageOverride);
  if (!storage) return;
  try {
    if (storage.removeItem) {
      storage.removeItem(LOCKOUT_STORAGE_KEY);
    } else {
      storage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify({}));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getActiveDemoPasscode(account: DemoAuthAccount): string {
  const key = account.loginId.toLowerCase();
  return prototypePasscodeOverrides.get(key) ?? account.demoPasscode;
}

export function verifyDemoPasscode(rawLoginId: string, passcode: string): boolean {
  const key = rawLoginId.trim().toLowerCase();
  const matched = DEMO_AUTH_ACCOUNTS.find((a) => a.loginId.toLowerCase() === key);
  if (!matched) return false;
  return getActiveDemoPasscode(matched) === passcode;
}

export function setPrototypePasscodeOverride(rawLoginId: string, newPasscode: string): boolean {
  const key = rawLoginId.trim().toLowerCase();
  const matched = DEMO_AUTH_ACCOUNTS.find((a) => a.loginId.toLowerCase() === key);
  if (!matched || !newPasscode) return false;
  prototypePasscodeOverrides.set(key, newPasscode);
  return true;
}

export function clearPrototypePasscodeOverrides(): void {
  prototypePasscodeOverrides.clear();
}

export const LOGIN_ROLE_OPTIONS: { value: Exclude<RoleKey, 'OPERATOR_PREVIEW'>; label: string }[] = [
  { value: 'CENTRAL_ADMIN', label: 'CENTRAL_ADMIN — Central / System Administrator' },
  { value: 'SOCIETY_ADMIN', label: 'SOCIETY_ADMIN — Society Administrator' },
  { value: 'CEO_DRC', label: 'CEO_DRC — CEO / DRCs [Scope Pending UQ-01]' },
  { value: 'DISTRICT_USER', label: 'DISTRICT_USER — District User' },
  { value: 'PACS_USER', label: 'PACS_USER — PACS User' },
  { value: 'ECOURSE_USER', label: 'E_COURSE_USER — e-Course User [Pending UQ-02]' },
  { value: 'OTHER_USER', label: 'OTHER_USER — Other Authorized Users' },
];

export const DEMO_AUTH_ACCOUNTS: DemoAuthAccount[] = [
  {
    loginId: 'admin.demo',
    demoPasscode: 'Demo@Admin1',
    fullName: 'Arjun Deshmukh (Demo)',
    roleKey: 'CENTRAL_ADMIN',
    roleLabel: 'CENTRAL_ADMIN',
    scopeBadge: 'Global Scope · All Districts',
    scope: { type: 'ALL', userFullName: 'Arjun Deshmukh (Demo)', loginId: 'admin.demo' },
    status: 'ACTIVE',
  },
  {
    loginId: 'sa.northvalley',
    demoPasscode: 'Demo@Society1',
    fullName: 'Meera Kulkarni (Demo)',
    roleKey: 'SOCIETY_ADMIN',
    roleLabel: 'SOCIETY_ADMIN',
    scopeBadge: 'Society · North Valley Coop',
    scope: {
      type: 'SOCIETY',
      district: 'Eastport',
      society: 'North Valley Coop',
      userFullName: 'Meera Kulkarni (Demo)',
      loginId: 'sa.northvalley',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'ceo.demo',
    demoPasscode: 'Demo@Ceo1',
    fullName: 'Ramesh Nair (Demo)',
    roleKey: 'CEO_DRC',
    roleLabel: 'CEO_DRC',
    scopeBadge: 'Jurisdiction [PENDING UQ-01]',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      userFullName: 'Ramesh Nair (Demo)',
      loginId: 'ceo.demo',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'du.eastport',
    demoPasscode: 'Demo@District1',
    fullName: 'Kavita Sharma (Demo)',
    roleKey: 'DISTRICT_USER',
    roleLabel: 'DISTRICT_USER',
    scopeBadge: 'District · Eastport (DEMO)',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      department: 'District Monitoring Cell',
      departmentLevel: 'DISTRICT',
      userFullName: 'Kavita Sharma (Demo)',
      loginId: 'du.eastport',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'pacs.101',
    demoPasscode: 'Demo@Pacs1',
    fullName: 'Suresh Verma (Demo)',
    roleKey: 'PACS_USER',
    roleLabel: 'PACS_USER',
    scopeBadge: 'PACS · Greenfield PACS-101',
    scope: {
      type: 'PACS',
      district: 'Eastport',
      society: 'North Valley Coop',
      pacs: 'Greenfield PACS-101',
      userFullName: 'Suresh Verma (Demo)',
      loginId: 'pacs.101',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'ecourse.01',
    demoPasscode: 'Demo@Course1',
    fullName: 'Priya Iyer (Demo)',
    roleKey: 'ECOURSE_USER',
    roleLabel: 'E_COURSE_USER',
    scopeBadge: 'Courses Only · No PACS Access',
    scope: {
      type: 'COURSE_ONLY',
      district: 'Westridge',
      assignedCourseIds: ['COURSE-PACS-101'],
      userFullName: 'Priya Iyer (Demo)',
      loginId: 'ecourse.01',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'asset.clerk',
    demoPasscode: 'Demo@Other1',
    fullName: 'Vikram Rao (Demo)',
    roleKey: 'OTHER_USER',
    roleLabel: 'OTHER_USER',
    scopeBadge: 'Custom · Assets & Files Only',
    scope: {
      type: 'CUSTOM',
      districtIds: ['Riverdale'],
      department: 'Asset Management Cell',
      userFullName: 'Vikram Rao (Demo)',
      loginId: 'asset.clerk',
    },
    status: 'ACTIVE',
  },
  {
    loginId: 'inactive.demo',
    demoPasscode: 'Demo@Inactive1',
    fullName: 'Disabled Sample Account',
    roleKey: 'DISTRICT_USER',
    roleLabel: 'DISTRICT_USER (Inactive)',
    scopeBadge: 'Deactivated Demo Fixture',
    scope: {
      type: 'DISTRICT',
      district: 'Eastport',
      userFullName: 'Disabled Sample Account',
      loginId: 'inactive.demo',
    },
    status: 'INACTIVE',
  },
];

export const DEMO_SESSION_KEY = 'bfms_pacs_demo_session';

export function authenticateDemoUser(
  rawLoginId: string,
  rawPassword: string,
  selectedRole: Exclude<RoleKey, 'OPERATOR_PREVIEW'>,
): DemoAuthResult {
  const loginId = rawLoginId.trim().toLowerCase();

  if (loginId === 'network.demo') {
    return {
      ok: false,
      code: 'NETWORK_FAILURE',
      message: 'Network connection unavailable while reaching the sign-in service (simulated offline status 0). Check connectivity and retry.',
    };
  }

  if (loginId === 'error.demo') {
    return {
      ok: false,
      code: 'TEMP_FAILURE',
      message: 'Temporary login service interruption (simulated state). Please try again shortly.',
    };
  }

  const matched = DEMO_AUTH_ACCOUNTS.find((a) => a.loginId.toLowerCase() === loginId);
  if (!matched || getActiveDemoPasscode(matched) !== rawPassword) {
    return {
      ok: false,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid Login ID or Password. Please verify your credentials and try again.',
    };
  }

  if (matched.status !== 'ACTIVE') {
    return {
      ok: false,
      code: 'ACCOUNT_INACTIVE',
      message: 'This account is currently inactive or unavailable. Please contact your system administrator.',
    };
  }

  if (matched.roleKey !== selectedRole) {
    return {
      ok: false,
      code: 'ROLE_MISMATCH',
      message: 'The selected role does not match the role assigned to this account. Role selection cannot grant unauthorized access.',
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

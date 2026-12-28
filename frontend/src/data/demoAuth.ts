/**
 * PROTOTYPE-ONLY DEMONSTRATION AUTHENTICATION FIXTURES
 * ----------------------------------------------------
 * - Strictly fictional accounts for UI/UX review ONLY.
 * - NEVER use client-side fixtures or plain credentials in production.
 * - Production authentication MUST run server-side with Argon2id hashing,
 *   rotating HttpOnly refresh tokens, CSRF, rate limiting, and audit logs.
 */

import { RoleKey } from '../types';

export interface DemoAuthAccount {
  loginId: string;
  demoPasscode: string;
  fullName: string;
  roleKey: Exclude<RoleKey, 'OPERATOR_PREVIEW'>;
  roleLabel: string;
  scopeBadge: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface DemoAuthSession {
  loginId: string;
  fullName: string;
  roleKey: Exclude<RoleKey, 'OPERATOR_PREVIEW'>;
  authenticatedAt: string;
}

export type DemoAuthResult =
  | { ok: true; session: DemoAuthSession }
  | { ok: false; code: 'INVALID_CREDENTIALS' | 'ACCOUNT_INACTIVE' | 'TEMP_FAILURE'; message: string };

export const DEMO_AUTH_ACCOUNTS: DemoAuthAccount[] = [
  {
    loginId: 'admin.demo',
    demoPasscode: 'Demo@Admin1',
    fullName: 'Arjun Deshmukh (Demo)',
    roleKey: 'CENTRAL_ADMIN',
    roleLabel: 'CENTRAL_ADMIN',
    scopeBadge: 'Global Scope · All Districts',
    status: 'ACTIVE',
  },
  {
    loginId: 'sa.northvalley',
    demoPasscode: 'Demo@Society1',
    fullName: 'Meera Kulkarni (Demo)',
    roleKey: 'SOCIETY_ADMIN',
    roleLabel: 'SOCIETY_ADMIN',
    scopeBadge: 'Society · North Valley Coop',
    status: 'ACTIVE',
  },
  {
    loginId: 'ceo.demo',
    demoPasscode: 'Demo@Ceo1',
    fullName: 'Ramesh Nair (Demo)',
    roleKey: 'CEO_DRC',
    roleLabel: 'CEO_DRC',
    scopeBadge: 'Jurisdiction [PENDING UQ-01]',
    status: 'ACTIVE',
  },
  {
    loginId: 'du.eastport',
    demoPasscode: 'Demo@District1',
    fullName: 'Kavita Sharma (Demo)',
    roleKey: 'DISTRICT_USER',
    roleLabel: 'DISTRICT_USER',
    scopeBadge: 'District · Eastport (DEMO)',
    status: 'ACTIVE',
  },
  {
    loginId: 'pacs.101',
    demoPasscode: 'Demo@Pacs1',
    fullName: 'Suresh Verma (Demo)',
    roleKey: 'PACS_USER',
    roleLabel: 'PACS_USER',
    scopeBadge: 'PACS · Greenfield PACS-101',
    status: 'ACTIVE',
  },
  {
    loginId: 'ecourse.01',
    demoPasscode: 'Demo@Course1',
    fullName: 'Priya Iyer (Demo)',
    roleKey: 'ECOURSE_USER',
    roleLabel: 'E_COURSE_USER',
    scopeBadge: 'Courses Only · No PACS Access',
    status: 'ACTIVE',
  },
  {
    loginId: 'asset.clerk',
    demoPasscode: 'Demo@Other1',
    fullName: 'Vikram Rao (Demo)',
    roleKey: 'OTHER_USER',
    roleLabel: 'OTHER_USER',
    scopeBadge: 'Custom · Assets & Files Only',
    status: 'ACTIVE',
  },
  {
    loginId: 'inactive.demo',
    demoPasscode: 'Demo@Inactive1',
    fullName: 'Disabled Sample Account',
    roleKey: 'DISTRICT_USER',
    roleLabel: 'DISTRICT_USER (Inactive)',
    scopeBadge: 'Deactivated Demo Fixture',
    status: 'INACTIVE',
  },
];

export const DEMO_SESSION_KEY = 'bfms_pacs_demo_session';

export function authenticateDemoUser(rawLoginId: string, rawPassword: string): DemoAuthResult {
  const loginId = rawLoginId.trim().toLowerCase();

  // Simulated temporary failure trigger for UI state review
  if (loginId === 'error.demo') {
    return {
      ok: false,
      code: 'TEMP_FAILURE',
      message: 'Temporary login service interruption (simulated state). Please try again shortly.',
    };
  }

  const matched = DEMO_AUTH_ACCOUNTS.find((a) => a.loginId.toLowerCase() === loginId);
  if (!matched || matched.demoPasscode !== rawPassword) {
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

  return {
    ok: true,
    session: {
      loginId: matched.loginId,
      fullName: matched.fullName,
      roleKey: matched.roleKey,
      authenticatedAt: new Date().toISOString(),
    },
  };
}

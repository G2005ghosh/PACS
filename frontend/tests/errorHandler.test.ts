import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createConflictError,
  createLockedScanError,
  createNetworkOfflineError,
  createServerError,
  extractFieldErrors,
  isNetworkError,
  mapHttpStatusToAppError,
  validateSafeReturnUrl,
} from '../src/utils/errorHandler.ts';
import {
  authenticateTestFixtureUser as authenticateDemoUser,
  TEST_AUTH_ACCOUNTS as DEMO_AUTH_ACCOUNTS,
  TEST_LOGIN_ROLE_OPTIONS as LOGIN_ROLE_OPTIONS,
} from './fixtures/demoAuth.fixture.ts';
import {
  TEST_BANK_ACCOUNTS as DEMO_BANK_ACCOUNTS,
  TEST_PACS_BANK as DEMO_PACS_BANK,
  TEST_ROLE_PROFILES as ROLE_PROFILES,
} from './fixtures/demoData.fixture.ts';

describe('Error Handler & Open-Redirect Safety', () => {
  it('validateSafeReturnUrl rejects external/protocol-relative/auth/error paths and preserves valid paths', () => {
    const rejected = [
      '//evil.com',
      '//evil.com/dashboard',
      '/\\evil',
      '/\\evil.com/login',
      'https://evil.com',
      'http://evil.com/dashboard',
      'javascript:alert(1)',
      '/dashboard\nSet-Cookie:a=b',
      '/login',
      '/login?next=/dashboard',
      '/logout',
      '/forgot-password',
      '/reset-password',
      '/session-expired',
      '/403',
      '/404',
      '/500',
      '/conflict',
      '/locked',
      '/network-error',
      '/states/403',
      '',
      null,
      undefined,
    ];

    for (const candidate of rejected) {
      assert.equal(
        validateSafeReturnUrl(candidate),
        '/dashboard',
        `Expected "${String(candidate)}" to normalize to /dashboard`,
      );
    }

    assert.equal(validateSafeReturnUrl('/complaints?record=c1'), '/complaints?record=c1');
    assert.equal(validateSafeReturnUrl('  /files?tab=inbox#top  '), '/files?tab=inbox#top');
    assert.equal(validateSafeReturnUrl('/pacs-bank-status'), '/pacs-bank-status');
  });

  it('mapHttpStatusToAppError maps 0, 400, 401, 403, 404, 409, 423, 500 cleanly without stack traces', () => {
    const cases: Array<{
      status: number;
      expectedStatus: 0 | 400 | 401 | 403 | 404 | 409 | 423 | 500;
      expectedType: string;
      expectedAction: string;
    }> = [
      { status: 0, expectedStatus: 0, expectedType: 'NETWORK_ERROR', expectedAction: 'RETRY' },
      { status: 400, expectedStatus: 400, expectedType: 'VALIDATION_ERROR', expectedAction: 'RETRY' },
      { status: 401, expectedStatus: 401, expectedType: 'AUTH_SESSION_EXPIRED', expectedAction: 'REAUTHENTICATE' },
      { status: 403, expectedStatus: 403, expectedType: 'FORBIDDEN', expectedAction: 'GO_DASHBOARD' },
      { status: 404, expectedStatus: 404, expectedType: 'NOT_FOUND', expectedAction: 'GO_DASHBOARD' },
      { status: 409, expectedStatus: 409, expectedType: 'CONFLICT', expectedAction: 'RELOAD_LATEST' },
      { status: 423, expectedStatus: 423, expectedType: 'LOCKED_SCAN_PENDING', expectedAction: 'CHECK_SCAN_STATUS' },
      { status: 500, expectedStatus: 500, expectedType: 'INTERNAL_SERVER_ERROR', expectedAction: 'RETRY' },
      { status: 503, expectedStatus: 500, expectedType: 'INTERNAL_SERVER_ERROR', expectedAction: 'RETRY' },
    ];

    for (const c of cases) {
      const mapped = mapHttpStatusToAppError(c.status);
      assert.equal(mapped.statusCode, c.expectedStatus);
      assert.equal(mapped.errorType, c.expectedType);
      assert.equal(mapped.recoveryAction, c.expectedAction);
      assert.ok(mapped.userMessage.length > 0);
      assert.doesNotMatch(mapped.userMessage, /stack|TypeError|ReferenceError|\bat\s+\S+\s+\(/i);
      assert.equal((mapped as unknown as Record<string, unknown>).stack, undefined);
    }

    assert.equal(isNetworkError(createNetworkOfflineError('/dashboard')), true);
    assert.equal(isNetworkError(new TypeError('Failed to fetch')), true);
    assert.equal(isNetworkError(createServerError('/dashboard')), false);

    assert.equal(createConflictError('c1', 3, 4).statusCode, 409);
    assert.equal(createLockedScanError('att1', 'PENDING').statusCode, 423);
    assert.deepEqual(extractFieldErrors([{ field: 'title', message: 'Required' }]), { title: 'Required' });
    assert.deepEqual(
      extractFieldErrors(mapHttpStatusToAppError(400, { details: { fieldErrors: { email: 'Invalid' } } })),
      { email: 'Invalid' },
    );
  });

  it('DEMO_AUTH_ACCOUNTS and ROLE_PROFILES integrity: non-secret session, 7 SRS roles, masked bank accounts', () => {
    assert.equal(DEMO_SESSION_KEY, 'bfms_pacs_demo_session');
    assert.equal(LOGIN_ROLE_OPTIONS.length, 7);

    // Every official SRS role has a valid login option and active demo account
    for (const opt of LOGIN_ROLE_OPTIONS) {
      assert.ok(ROLE_PROFILES[opt.value], `Missing ROLE_PROFILES entry for ${opt.value}`);
      const activeAccount = DEMO_AUTH_ACCOUNTS.find((a) => a.roleKey === opt.value && a.status === 'ACTIVE');
      assert.ok(activeAccount, `Missing active demo account for ${opt.value}`);

      const authRes = authenticateDemoUser(activeAccount.loginId, activeAccount.demoPasscode, opt.value);
      assert.equal(authRes.ok, true);
      if (authRes.ok) {
        const sessionObj = authRes.session as unknown as Record<string, unknown>;
        assert.equal(sessionObj.demoPasscode, undefined);
        assert.equal(sessionObj.password, undefined);
        assert.equal(sessionObj.token, undefined);
        assert.equal(sessionObj.secret, undefined);
        assert.equal(authRes.session.roleKey, opt.value);
      }
    }

    // Role mismatch & inactive account enforcement
    const mismatch = authenticateDemoUser('pacs.101', 'Demo@Pacs1', 'CENTRAL_ADMIN');
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) assert.equal(mismatch.code, 'ROLE_MISMATCH');

    const inactive = authenticateDemoUser('inactive.demo', 'Demo@Inactive1', 'DISTRICT_USER');
    assert.equal(inactive.ok, false);
    if (!inactive.ok) assert.equal(inactive.code, 'ACCOUNT_INACTIVE');

    // Bank accounts must remain masked (never raw unmasked account numbers)
    for (const acct of DEMO_BANK_ACCOUNTS) {
      assert.match(acct.accountMasked, /^XXXX-XXXX-\d{4}$/);
    }
    for (const pb of DEMO_PACS_BANK) {
      assert.ok(
        pb.accountMasked === 'Not linked' || /^XXXX-XXXX-\d{4}$/.test(pb.accountMasked),
        `Expected masked bank account for ${pb.pacsCode}, got "${pb.accountMasked}"`,
      );
    }
  });
});

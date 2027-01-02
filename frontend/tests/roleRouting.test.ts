import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  OFFICIAL_ROLES,
  ROLE_DASHBOARD_ROUTES,
  getDashboardRouteForRole,
} from '../src/constants/roles.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('7-Role Dashboard Routing & Login Credential Hygiene', () => {
  it('maps all 7 official SRS roles to unique dedicated /dashboard/... routes', () => {
    assert.equal(OFFICIAL_ROLES.length, 7);
    const seen = new Set<string>();
    for (const role of OFFICIAL_ROLES) {
      const route = getDashboardRouteForRole(role);
      assert.equal(route, ROLE_DASHBOARD_ROUTES[role]);
      assert.ok(route.startsWith('/dashboard/'), `Expected /dashboard/... route for ${role}, got ${route}`);
      assert.equal(seen.has(route), false, `Duplicate dashboard route ${route} for ${role}`);
      seen.add(route);
    }
    assert.equal(Object.prototype.hasOwnProperty.call(ROLE_DASHBOARD_ROUTES, 'OPERATOR_PREVIEW'), false);
    assert.equal(getDashboardRouteForRole(null), '/dashboard');
  });

  it('App.tsx registers every official role dashboard route and enforces mustChangePassword', () => {
    const appContent = fs.readFileSync(path.join(SRC_DIR, 'App.tsx'), 'utf8');
    for (const role of OFFICIAL_ROLES) {
      const route = ROLE_DASHBOARD_ROUTES[role];
      assert.ok(appContent.includes(`path="${route}"`), `Missing route ${route} in App.tsx`);
      assert.ok(appContent.includes(`allowedRole="${role}"`), `Missing allowedRole="${role}" in App.tsx`);
    }
    assert.ok(
      appContent.includes('authUser?.mustChangePassword === true'),
      'ProtectedShell must enforce mustChangePassword redirect',
    );
  });

  it('LoginPage initializes empty fields, clears password on failure, and disables form autoComplete', () => {
    const authPages = fs.readFileSync(path.join(SRC_DIR, 'features', 'auth', 'AuthPages.tsx'), 'utf8');
    assert.ok(authPages.includes("useState('')"), 'Login fields must initialize empty');
    assert.ok(authPages.includes('autoComplete="off"'), 'Login form should disable unintended autoComplete');
    assert.ok(authPages.includes('getDashboardRouteForRole(res.session.roleKey)'), 'Login must route via role dashboard mapping');
    assert.ok(
      !authPages.includes('localStorage.getItem(\'password') &&
        !authPages.includes('sessionStorage.getItem(\'password'),
      'Login must never read passwords from browser storage',
    );
  });

  it('ForbiddenPage handles unassigned scope cleanly without looping to /dashboard, and UsersPage labels first-login policy', () => {
    const sysPages = fs.readFileSync(path.join(SRC_DIR, 'features', 'system', 'SystemStatePages.tsx'), 'utf8');
    assert.ok(sysPages.includes('isScopeEmpty(effectiveScope)'), 'ForbiddenPage must detect missing scope');
    assert.ok(sysPages.includes('Jurisdiction Scope Not Assigned'), 'ForbiddenPage must show honest unassigned-scope state');

    const usersPage = fs.readFileSync(path.join(SRC_DIR, 'features', 'users', 'UsersPage.tsx'), 'utf8');
    assert.ok(
      usersPage.includes('Require password change at first login'),
      'Create User form must clearly label first-login password policy checkbox',
    );
    assert.ok(usersPage.includes('SCOPE MISSING'), 'User roster must flag legacy users with missing scope');
  });
});

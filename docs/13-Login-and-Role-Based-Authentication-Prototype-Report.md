# BFMS PACS — Login & Role-Based Authentication Prototype Report

**Date:** 2026-12-28  
**Git Branch:** `feature/review-only-ui-prototype`  
**Scope:** `d:\PC\Blogs\pacs\frontend\` (review-only prototype — **NO backend APIs, NO MongoDB Atlas, NO real password storage, NO Email/SMS, NO Razorpay**)  
**Production Auth Status:** **NOT IMPLEMENTED — Prototype Demonstration Only**

---

## 1. Login Design Summary

Built inside the existing **Deep Teal (`#123B3A`) · Emerald Green (`#159B78`) · White (`#FFFFFF`) · Soft Mint (`#F2F7F5`) · Dark Slate (`#263746`) · Pale Green (`#DCEFE8`)** design language:
- **Split-Panel Enterprise Layout** (`AuthPages.tsx`, `styles.css`):
  - **Left panel:** Deep Teal → Emerald branding panel with `BP` emblem, welcome heading, role/jurisdiction isolation highlights, and browser compatibility note.
  - **Right panel:** Single **common login form** with **NO role-selection dropdown**, `Unique Login ID`, `Password` with show/hide toggle, provisional `Remember device [PROVISIONAL]` checkbox, loading spinner state, **Forgot Password** link, and a **collapsible Prototype Demo Accounts reference panel** (autofill helper for reviewers — never exposes developer role switcher on the login screen).
- **Responsive:** Two-column split on desktop; single-column stacked card on tablet/mobile (`<=860px`).
- **System States Supported:** Invalid credentials, Inactive/Unavailable account, Session expired (`?reason=expired`), Signed out (`?reason=logout`), Temporary login failure (`error.demo`), and Unauthorized route access (`403 Forbidden`).

---

## 2. Seven Demonstration Accounts (Fictional Prototype Fixtures Only)

Defined in [frontend/src/data/demoAuth.ts](file:///d:/PC/Blogs/pacs/frontend/src/data/demoAuth.ts). **Do NOT use real passwords or treat these as production credentials.**

| Login ID | Demo Passcode | Assigned Role Key | Scope Badge | Expected Dashboard |
|---|---|---|---|---|
| `admin.demo` | `Demo@Admin1` | `CENTRAL_ADMIN` | Global Scope · All Districts | Central Administrator Dashboard |
| `sa.northvalley` | `Demo@Society1` | `SOCIETY_ADMIN` | Society · North Valley Coop | Society Administrator Dashboard |
| `ceo.demo` | `Demo@Ceo1` | `CEO_DRC` | Jurisdiction `[PENDING UQ-01]` | CEO / DRC Dashboard |
| `du.eastport` | `Demo@District1` | `DISTRICT_USER` | District · Eastport (DEMO) | District Dashboard |
| `pacs.101` | `Demo@Pacs1` | `PACS_USER` | PACS · Greenfield PACS-101 | PACS Dashboard |
| `ecourse.01` | `Demo@Course1` | `ECOURSE_USER` | Courses Only · No PACS Access | e-Course Dashboard |
| `asset.clerk` | `Demo@Other1` | `OTHER_USER` | Custom · Assets & Files Only | Other Authorized User Dashboard |
| `inactive.demo` | `Demo@Inactive1` | *(Inactive Fixture)* | Deactivated Account | Blocked w/ Account Unavailable message |
| `error.demo` | *(any)* | *(Error Fixture)* | Simulated Failure | Blocked w/ Temporary Login Failure message |

*(Note: "Operator" remains strictly a provisional preview label inside the authenticated Prototype Tools menu — NOT a permanent SRS role.)*

---

## 3. Role-to-Dashboard Routing & Route Protection

Implemented in [frontend/src/App.tsx](file:///d:/PC/Blogs/pacs/frontend/src/App.tsx) and [frontend/src/AppContext.tsx](file:///d:/PC/Blogs/pacs/frontend/src/AppContext.tsx):
- **Role Resolution:** `loginDemo()` reads the user's `roleKey` exclusively from the matched demo fixture. URL query parameters (e.g., `?role=CENTRAL_ADMIN`) are **never** trusted to grant access.
- **Unauthenticated Guard:** `<ProtectedShell>` redirects direct navigation to `/dashboard` or any module route straight to `/login` when no demo session exists. Root `/` routes to `/dashboard` when signed in or `/login` when signed out.
- **Role-Scoped Route Guard:** Navigating manually to a module outside the authenticated role's `allowedNav` (e.g., `ECOURSE_USER` visiting `/complaints`, `PACS_USER` visiting `/audit-logs`) renders `403 Forbidden` (`ForbiddenPage`).
- **Session Persistence & Logout:** Stored only in browser `sessionStorage` (`bfms_pacs_demo_session`) for prototype tab continuity. Header **Sign Out** button and **Profile & Session Security** page (`Sign Out` + `Simulate Session Expired`) clear the session immediately and redirect to `/login`.

---

## 4. Forgot Password & Recovery Flow (`UI-AUTH-02`–`03`)

- **Step 1 (Request):** Login ID / email input returning a **generic anti-enumeration confirmation** (*"If a matching account exists..."*).
- **Step 2 (Verify):** Simulated 4–6 digit recovery code entry (zero email/SMS sent).
- **Step 3 (Reset):** Password policy checklist (min 10 chars, mixed case/digit/symbol, confirmation match, reminder of last-5 reuse rule enforced server-side in production).

---

## 5. Security Limitations of This Prototype

> [!CAUTION]
> **Client-side fixture authentication is NOT secure and is strictly for UI/UX review.**  
> Production authentication (when formally approved) **must** implement the architecture in [06-Security-Architecture.md](file:///d:/PC/Blogs/pacs/docs/06-Security-Architecture.md):
> - Server-side **Argon2id** hashing + `passwordHistory` (last 5).
> - Rotating opaque **HttpOnly, Secure, SameSite=Strict** refresh tokens + short-lived in-memory JWT + `tokenVersion` revocation.
> - **Double-submit CSRF** (`GET /api/v1/auth/csrf`).
> - Dual-key `(loginId, IP)` rate limiting & brute-force protection.
> - Backend dual-layer RBAC + organizational data-scope injection.
> - Immutable `audit_logs` via custom MongoDB Atlas append-only DB role.

---

## 6. Executed Verification Results

| Check | Command | Actual Result |
|---|---|---|
| TypeScript Check | `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` | **PASS** — 0 errors |
| Production Build | `npm --prefix d:\PC\Blogs\pacs\frontend run build` | **PASS** — 2016 modules transformed in 6.80s (`index-CnRvWmNx.css` 22.25 kB / 5.29 kB gzip, `index-CuCi4_as.js` 811.83 kB / 218.42 kB gzip) |
| Node Direct TS Fixture Test | `node --experimental-strip-types ...` | **NOT COMPLETED** — Node ESM rejected directory import `'../types'` (Vite/TS resolve it normally) |
| Interactive Browser E2E Test (all 7 logins, wrong pw, inactive, logout, session expired, mobile view) | Not executed in this session | **NOT RUN** — test interactively via `cd frontend && npm run dev` |

---

## 7. Remaining Dependencies Before Backend Authentication Coding

- **`ADR-01` (`UQ-03`)**: MongoDB Atlas vs. relational database approval.
- **`ADR-02` (`UQ-12`)**: Atlas production tier, retention, RPO/RTO.
- **`UQ-01`**: Final CEO/DRC jurisdiction scope & Audit Log visibility.
- **`UQ-09`**: Approved Email/SMS providers for password recovery.
- **`UQ-10`**: Bank account unmasking permissions & MFA policy.
- **Bucket 2 Pre-Coding Specs:** `SEC-05`, `06`, `08`, `09`, `10`, `DB-04`–`06`, `API-03`, `04`, `DEV-01`–`03`.

**Status:** **STOPPED before backend authentication implementation — awaiting review and formal approval.**

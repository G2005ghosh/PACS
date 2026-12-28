# BFMS PACS — Role-Selection Login & Central Admin Preview Report

**Date:** 2026-12-28  
**Git Branch:** `feature/review-only-ui-prototype`  
**Scope:** `d:\PC\Blogs\pacs\frontend\` (review-only prototype — **NO backend APIs, NO MongoDB Atlas, NO real authentication, NO Email/SMS, NO Razorpay**)  
**Status:** **PROPOSED UX CHANGE — PENDING STAKEHOLDER APPROVAL**

---

## 1. Proposed UX Change Disclosure (SRS Preservation)

> [!IMPORTANT]
> The original SRS (`BFMS_Pacs_System.docx`) specifies that roles are **assigned to user accounts** and does **not** explicitly mandate user-selected roles at login.  
> The **Role Selection dropdown** on `/login` and the **`Role Dashboard Preview`** menu for `CENTRAL_ADMIN` are documented as **proposed UX changes** requiring stakeholder approval (updated in [02-RBAC-and-Authentication-Architecture.md](file:///d:/PC/Blogs/pacs/docs/02-RBAC-and-Authentication-Architecture.md), [03-Dashboard-Designs.md](file:///d:/PC/Blogs/pacs/docs/03-Dashboard-Designs.md), and [11-UI-UX-Prototype-Implementation-Report.md](file:///d:/PC/Blogs/pacs/docs/11-UI-UX-Prototype-Implementation-Report.md)). The original SRS is **not** silently amended.

---

## 2. Role-Aware Demo Authentication (`demoAuth.ts`)

All **three inputs** (`Login ID` + `Password` + `Selected Role`) must match the exact same demo account record:
- Correct credentials + matching assigned role + `ACTIVE` → **Success** (redirects to assigned dashboard).
- Missing Login ID, Password, or Role → **Validation error**.
- Wrong password or unknown ID → **Rejected** (`INVALID_CREDENTIALS`).
- Wrong selected role → **Rejected** (`ROLE_MISMATCH` — selected role **never** independently grants permissions).
- Inactive account (`inactive.demo`) → **Rejected** (`ACCOUNT_INACTIVE`).
- Simulated failure (`error.demo`) → **Rejected** (`TEMP_FAILURE`).

### Seven Fictional Demonstration Accounts (Prototype Only)
| Login ID | Demo Passcode | Assigned Role | Scope |
|---|---|---|---|
| `admin.demo` | `Demo@Admin1` | `CENTRAL_ADMIN` | Global Scope · All Districts |
| `sa.northvalley` | `Demo@Society1` | `SOCIETY_ADMIN` | Society · North Valley Coop |
| `ceo.demo` | `Demo@Ceo1` | `CEO_DRC` | Jurisdiction `[PENDING UQ-01]` |
| `du.eastport` | `Demo@District1` | `DISTRICT_USER` | District · Eastport (DEMO) |
| `pacs.101` | `Demo@Pacs1` | `PACS_USER` | PACS · Greenfield PACS-101 |
| `ecourse.01` | `Demo@Course1` | `ECOURSE_USER` | Courses Only · No PACS Access |
| `asset.clerk` | `Demo@Other1` | `OTHER_USER` | Custom · Assets & Files Only |
| `inactive.demo` | `Demo@Inactive1` | *(Inactive Fixture)* | Account Unavailable test |

*(Operator remains strictly a provisional preview layout inside Central Admin's Role Dashboard Preview — NOT a permanent SRS role.)*

---

## 3. Central Administrator Preview Privilege vs. Other Roles

- **`CENTRAL_ADMIN` Only:**
  - Dedicated sidebar link **`Role Dashboard Preview`** (`/role-preview`) renders all 7 SRS dashboard cards + provisional Operator note.
  - Clicking a role switches the UI into **Read-Only Preview Mode** (top banner shows `PREVIEW MODE` + `Exit Preview → Central Admin` button). Underlying `session.roleKey` remains `CENTRAL_ADMIN`; does **not** impersonate real users or bypass production authorization.
  - Collapsible `Preview Tools` popover in header allows quick layout switching.
- **All Other 6 Roles (`SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER`, `OTHER_USER`):**
  - `Role Dashboard Preview` menu item is **hidden**.
  - Dev role switcher dropdown inside header tools is **hidden**.
  - Direct navigation to `/role-preview` or unauthorized module routes renders **`403 Forbidden`** and appends a local `DEMO_UNAUTHORIZED_ROUTE` event to Audit Logs.
  - URL query params (e.g., `?role=CENTRAL_ADMIN`) are ignored.

---

## 4. Local Demo Audit & Session Events

Recorded in-memory via `recordAuditDemo()` and viewable on **Audit Logs (`/audit-logs`)**:
- `DEMO_LOGIN_SUCCESS`
- `DEMO_LOGIN_FAILED`
- `DEMO_ROLE_MISMATCH`
- `DEMO_ACCOUNT_INACTIVE`
- `DEMO_LOGOUT`
- `DEMO_SESSION_EXPIRED`
- `DEMO_UNAUTHORIZED_ROUTE`
- `PREVIEW_ENTER` / `PREVIEW_EXIT`

*(All events are strictly local in-memory prototype records — never persisted to a database.)*

---

## 5. Prototype vs. Future Production Authentication

| Aspect | This Prototype (Review-Only) | Target Production Backend (`06-Security-Architecture.md`) |
|---|---|---|
| Credential verification | Local fixture match (`demoAuth.ts`) | Server-side **Argon2id** hash verification |
| Session storage | `sessionStorage` demo object | Rotating opaque **HttpOnly, Secure, SameSite=Strict** refresh token + short-lived JWT + `tokenVersion` |
| Role enforcement | React `<ProtectedShell>` UX guard | Mandatory Express middleware `authenticate → checkTokenVersion → requirePermission → applyDataScope` |
| CSRF & Abuse protection | Not active in local UI | Double-submit CSRF (`GET /auth/csrf`) + `(loginId, IP)` rate limiting |
| Audit trail | In-memory React array | Immutable append-only `audit_logs` via custom MongoDB Atlas DB role |

---

## 6. Executed Verification Results

| Check | Command | Actual Result |
|---|---|---|
| TypeScript Check | `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` | **PASS** — 0 errors |
| Production Build | `npm --prefix d:\PC\Blogs\pacs\frontend run build` | **PASS** — 2017 modules transformed in 6.83s (`index-CnRvWmNx.css` 22.25 kB / 5.29 kB gzip, `index-CD0grEsX.js` 819.14 kB / 220.30 kB gzip) |
| Interactive Browser Walkthrough (all 7 logins, wrong role, wrong password, inactive, `/role-preview` 403 for non-CA, logout, expired session) | Not executed in this session | **NOT RUN** — test locally via `cd frontend && npm run dev` |

**Status:** **STOPPED before backend authentication coding — awaiting review and formal approval.**

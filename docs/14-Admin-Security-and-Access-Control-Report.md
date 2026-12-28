# BFMS PACS — Enterprise Admin Panel Security & Access Control Report

**Date:** 2026-12-28  
**Git Branch:** `feature/review-only-ui-prototype`  
**Scope:** `d:\PC\Blogs\pacs\frontend\` (review-only prototype — **NO backend APIs, NO MongoDB Atlas, NO real auth, NO Razorpay**)  
**Production Security Status:** **NOT PRODUCTION-SECURE — Frontend Demonstration Controls Only**

---

## 1. Admin Route Inventory & Default-Deny Protection

Centralized in `<ProtectedShell>` inside [frontend/src/App.tsx](file:///d:/PC/Blogs/pacs/frontend/src/App.tsx). Every protected check evaluates the **true authenticated account (`session.roleKey`)** — never URL query parameters or temporary dashboard preview state:

| Route | Gate | Authorized Roles (per Doc 02) | On Unauthorized Access |
|---|---|---|---|
| `/admin` | `requireCentralAdmin` + `requiredPerm="settings:configure"` | **`CENTRAL_ADMIN` only** | `403 Forbidden` + local `DEMO_UNAUTHORIZED_ROUTE` audit event |
| `/role-preview` | `requireCentralAdmin` | **`CENTRAL_ADMIN` only** | `403 Forbidden` + audit event |
| `/settings` | `navKey="settings"` + `requiredPerm="settings:configure"` | **`CENTRAL_ADMIN` only** | `403 Forbidden` + audit event |
| `/audit-logs` | `navKey="audit-logs"` + `requiredPerm="audit:view"` | **`CENTRAL_ADMIN` only** *(CEO/DRC pending `UQ-01`)* | `403 Forbidden` + audit event |
| `/users` | `navKey="users"` + `requiredPerm="users:view"` | `CENTRAL_ADMIN`, `SOCIETY_ADMIN` (own soc*), `CEO_DRC` (read-only*) | `403 Forbidden` + audit event |
| `/dashboard` | `navKey="dashboard"` | All 7 authenticated roles | Redirects unauthenticated to `/login` |

---

## 2. Role Access Matrix Summary (Preserved from Doc 02)

| Area | CA | SA | CEO/DRC* | DU | PU | e-Course | Other |
|---|---|---|---|---|---|---|---|
| Admin Control Center (`/admin`) | Full | — | — | — | — | — | — |
| Role Dashboard Preview (`/role-preview`) | Read-only preview | — | — | — | — | — | — |
| System Settings & Masters (`/settings`) | Full | — (`Up*` profile only) | — | — | — | — | — |
| Audit Logs (`/audit-logs`) | Read-only | — | Pending `UQ-01` | — | — | — | — |
| User Management (`/users`) | Full | Scoped* | Read-only* | — | — | — | — |

`*` Items marked with an asterisk remain pending department approval (`UQ-01`).

---

## 3. Admin Control Center (`AdminControlCenterPage.tsx`)

New dedicated workspace at `/admin` (**strictly `CENTRAL_ADMIN` only**):
- **KPIs:** Total Users (active/inactive/locked), Security Alerts (denied/failed events), Master Entities (Districts, Societies, Departments), Audit Log Events, RBAC Status (`Default Deny`).
- **Charts:** User Distribution by Role (horizontal bar) + Organizational Footprint (Societies & PACS per District).
- **Security Alerts Table:** Live-filtered from `auditLogs` where `outcome === 'DENIED' | 'FAILED'`.
- **System Security Configuration Status:** Tracks Session Timeout, Append-Only Audit DB Role (`SEC-02`), Bank Encryption (`SEC-01`), Step-Up MFA (`UQ-10`), and Atlas Tier (`ADR-01`/`ADR-02`).
- **Recent Admin & Auth Activity:** Read-only feed of local demo audit events.

---

## 4. Sensitive Action Confirmations & Least Privilege

- **Settings Save Confirmation:** Added confirmation modal with mandatory change reason in [SettingsPages.tsx](file:///d:/PC/Blogs/pacs/frontend/src/features/settings/SettingsPages.tsx), logging `DEMO_CONFIG_UPDATE` to `auditLogs`.
- **Existing Privileged Confirmations Preserved:** User Deactivation & Handover (`UI-USR-03`), Asset Disposal (`assets:dispose`), PACS Status Change (`pacs:change_status`), Bank Account Reveal (`UQ-10`).
- **Self-Escalation Notice:** Role Matrix explicitly states ordinary users cannot grant themselves administrative permissions.
- **Note:** Frontend confirmation modals are **UX safeguards only**, never security controls. Production architecture supports step-up authentication / MFA for sensitive actions pending approved policy.

---

## 5. Central Admin Dashboard Preview Isolation

- Only `CENTRAL_ADMIN` sees **Admin Control Center** and **Role Dashboard Preview** in the sidebar.
- Previewing another role changes only the UI layout view (`roleKey`), while the underlying `session.roleKey` stays `CENTRAL_ADMIN` and **`ProtectedShell` evaluates permissions against `session.roleKey`**.
- Non-admin roles cannot access `/role-preview` or see the role switcher dropdown inside Prototype Tools.

---

## 6. Mandatory Future Production Backend Security Controls

When backend development is approved, every `/api/v1/admin/*` and operational endpoint **must** enforce:
1. Server-side **Argon2id** password authentication + `passwordHistory` (last 5).
2. Rotating opaque **HttpOnly, Secure, SameSite=Strict** refresh tokens + short-lived JWT + `tokenVersion` check.
3. Express middleware chain: `authenticate → checkTokenVersion → requirePermission → applyDataScope → validate(zod) → auditLog`.
4. **Double-submit CSRF** (`GET /api/v1/auth/csrf`) + tiered `(loginId, IP)` rate limiting & brute-force protection.
5. **Immutable append-only `audit_logs`** via custom MongoDB Atlas DB role (`find` + `insert` only — `SEC-02`).
6. **AES-256-GCM + AAD** bank field encryption with separate backup key custody (`SEC-01`).
7. **Step-up MFA / TOTP** for `CENTRAL_ADMIN` and sensitive actions (pending `UQ-10`).

---

## 7. Executed Verification Results

| Check | Command | Actual Result |
|---|---|---|
| TypeScript Check | `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` | **PASS** — 0 errors |
| Production Build | `npm --prefix d:\PC\Blogs\pacs\frontend run build` | **PASS** — 2018 modules transformed in 5.77s (`index-CnRvWmNx.css` 22.25 kB / 5.29 kB gzip, `index-Dt0Ci7Zm.js` 827.99 kB / 222.03 kB gzip) |
| Interactive Browser Security Walkthrough (unauth direct URL, non-admin `/admin` & `/role-preview` → 403, wrong role, logout, session expiry) | Not executed in this session | **NOT RUN** — test locally via `cd frontend && npm run dev` |

---

## 8. Unresolved Approval Items

- `ADR-01` (`UQ-03`): MongoDB Atlas vs. normalized relational database.
- `ADR-02` (`UQ-12`): Production Atlas tier, retention, RPO/RTO.
- `UQ-01`: CEO/DRC scope, reporting lines & Audit Log access.
- `UQ-10`: Bank unmasking roles & step-up MFA policy.
- `UQ-02`, `UQ-04`–`UQ-09`, `UQ-11`, `UQ-13`, and Bucket 2 pre-coding items.

**Status:** **STOPPED — prototype-level admin hardening complete; awaiting review before backend development.**

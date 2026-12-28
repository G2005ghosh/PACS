# BFMS PACS — Final Pre-Prototype Readiness Assessment & Action Plan

**Date:** 2026-12-28  
**Documents Reviewed:** `00` through `09` in `d:\PC\Blogs\pacs\docs\` (including [08-Final-Architecture-Consistency-Audit.md](file:///d:/PC/Blogs/pacs/docs/08-Final-Architecture-Consistency-Audit.md) and [09-Architecture-Change-Log.md](file:///d:/PC/Blogs/pacs/docs/09-Architecture-Change-Log.md))  
**Status:** **NOT APPROVED — Awaiting Review & Stakeholder Sign-Off**  
**Implementation Status:** **NOT STARTED** *(Zero application code, APIs, DB code, or UI prototypes created)*

---

## Executive Verdicts

| Gate | Verdict | Rationale |
|---|---|---|
| **UI/UX Prototyping Readiness** | **READY FOR REVIEW-ONLY PROTOTYPE (Bucket 1 Resolved)** | All 4 Bucket 1 blockers (`CNF-04`, `WF-01`, `WF-02`, `WF-03`) are resolved across Docs `02`, `04`, `05`, `06`, `07`, `08`, and `09`. Unresolved business areas (`CEO/DRC` audit logs, `e-Course`, Bank API import, SLA values, upload column templates) **must remain labeled `[PENDING APPROVAL]` placeholders** — never invented features. |
| **Application Coding Readiness** | **NOT READY / NOT APPROVED** | Application coding **must remain paused** until: (1) `ADR-01` (MongoDB Atlas vs. relational DB) and `ADR-02` (production tier) are formally approved, (2) `UQ-01` (CEO/DRC permissions), `UQ-10` (bank unmasking & MFA), and core schema/security pre-coding issues (`SEC-05`–`10`, `DB-04`–`06`, `API-03`–`04`, `DEV-01`–`03`) are resolved. |

---

## TASK 1 — Complete Classification of Remaining Medium & Low Issues (Doc 08)

Every open Medium/Low item from [08-Final-Architecture-Consistency-Audit.md](file:///d:/PC/Blogs/pacs/docs/08-Final-Architecture-Consistency-Audit.md) is classified into one of the five mandatory buckets below without downgrading any security issue.

### Bucket 1 — Must Resolve BEFORE UI Prototyping *(ALL 4 RESOLVED — 2026-12-28)*
*(Resolved across Docs `02`, `04`, `05`, `06`, `07`, `08`, and `09`.)*
| Audit ID | Severity | Issue | Status |
|---|---|---|---|
| **CNF-04** | Medium | Asset `forward` vs. `status` vs. `dispose` conflation (`UI-AST-03`) | **Resolved** (`assets:dispose` separated; SA/DU grant pending approval) |
| **WF-01** | Medium | Missing workflows (Asset lifecycle, User deactivation handover, Async export, Bank reveal) | **Resolved** (`05` §1.7–§1.10 + `GET /users/:id/handover-preview`) |
| **WF-02** | Medium | Missing screen specs (Handover modal, Bank manual import fallback, `403`/`404`/`500`/Session Expired/`409`/`423`) | **Resolved** (`UI-USR-03`, `UI-BNK-04`, `UI-ERR-01`–`05`) |
| **WF-03** | Low | Dense-screen mobile/tablet behavior (`UI-UPL-02`, `UI-SET-03`, `UI-BNK-03`) | **Resolved** (`05` §4 responsive layout rules) |

### Bucket 2 — Must Resolve BEFORE Application Coding (Phase 3–4 Foundation)
*(Security, core DB integrity, API contracts, and CI/testing discipline required before writing production foundation code.)*
| Audit ID | Severity | Issue | Action Required |
|---|---|---|---|
| **SEC-05** | Medium | CSRF token bootstrap & exact protected endpoints | Document exact double-submit CSRF flow & protected routes (see Task 2.1). |
| **SEC-06** | Medium | Account lockout DoS risk | Replace global `loginId` lock with `(loginId, IP)` + progressive backoff + admin alert (see Task 2.2). |
| **SEC-08** | Medium | ZIP bomb & `.xlsx` parser timeout guards | Set compressed/uncompressed limits, zip-ratio cap & worker timeout (see Task 2.3). |
| **SEC-09** | Medium | Rate limiting on non-auth expensive endpoints | Define tiered rate limits across auth, uploads, exports, reveals, and global API (see Task 2.4). |
| **SEC-10** | Medium | Initial password delivery policy | Mandate single-use expiring setup link (never hardcoded/shared defaults) (see Task 2.5). |
| **DB-04** | Medium | Master deletion/deactivation integrity rules | Block soft-delete of any master (`district`, `society`, `pacs`, `department`, `role`, `loan_type`) with active child references; prefer `INACTIVE`. |
| **DB-05** | Medium | Multi-document transaction catalog | List every atomic transaction boundary explicitly in Doc 04 before DB layer coding. |
| **DB-06** | Medium | Full `$jsonSchema` definitions | Author `$jsonSchema` for `users`, `departments`, `bank_accounts`, `pacs_bank_status`, `assets`, `files`, and `audit_logs`. |
| **CNF-06** | Medium | `GET /dashboard/central` auth ambiguity | Bind strictly to `dashboard:view_central` (CA + explicitly approved scope). |
| **API-03** | Medium | Server-side pagination ceiling | Enforce `default=20`, `max=100` (separate streaming/async path for exports). |
| **API-04** | Medium | Centralized error code catalog | Freeze canonical enum (e.g., `AUTH_INVALID_CREDENTIALS`, `SCOPE_EMPTY_DENIED`, `CONFLICT_STALE_VERSION`). |
| **DEV-01** | Medium | Phase dependencies & parallel tracks | Document explicit DAG (P8 blocked on `UQ-07`; P9 & P10 parallel after P4/P5). |
| **DEV-02** | Medium | Shift-left testing gates per phase | Require unit, integration, and cross-scope negative RBAC tests in every phase P4–P10. |
| **DEV-03** | Medium | Environment promotion, CI & idempotent seeding | Define `dev/staging/UAT/prod`, CI gates (`lint/test/audit`), and idempotent seeds (system metadata only — zero hardcoded org/loan data). |

### Bucket 3 — Must Resolve BEFORE Respective Module Implementation
| Audit ID | Severity | Target Module / Phase | Issue & Action |
|---|---|---|---|
| **SEC-11** | Medium | Attendance / API Logs (P8) | Sanitize `api_logs.errorMessage` and `attendance.rawPayload` with strict allowlist (see Task 2.6). |
| **API-05** | Medium | Attendance / External Adapters (P8) | Add timeouts, exponential backoff + jitter, distributed sync lock, and circuit breaker. |
| **REQ-04** | Medium | Loan & Bank Accounts (P9) | Decide dedicated `bank_account_history` vs. indexed `audit_logs` query contract for `GET /bank-accounts/:id/history`. |
| **DB-07** | Medium | Loan & Bank Accounts (P9) | Add search indexes on `bank_accounts` (`bankName`, `branchName`, `accountHolderName`, `ifscCode`). |
| **REQ-02** | Medium | All Modules (P1 sign-off / P5–P10) | Expand per-FR Given/When/Then acceptance criteria prior to each module's sprint. |

### Bucket 4 — Can Be Resolved During Later Development
| Audit ID | Severity | Issue | Notes |
|---|---|---|---|
| **CNF-07** | Low | `solutions.submittedBy` vs. `responsibleOfficerId`/`createdBy` wording | Align naming in `02` and `04` during P6 spec freeze. |
| **REQ-07** | Low | `FR-021` unresolved complaints invariant | Encode explicitly in `reports/complaints` query spec & test case in P6/P7. |
| **DB-09** | Low | Embedded `history[]` in `pacs_bank_status` vs. separate collection | Prefer `pacs_bank_status_history` (or cap/archive) during P3/P9 schema build. |
| **DB-10** | Low | `password_reset_tokens` forensic metadata | Add `ipAddress`, `requestedBy`, `channel` fields during P4 implementation. |
| **PRM-07** | Low | Field-level projection for `CEO/DRC` User Directory | Exclude `failedLoginAttempts`, `lockUntil`, override internals during P4 API build. |

### Bucket 5 — Requires Department / Stakeholder Approval (or External Dependency)
| Audit ID / UQ | Severity | Issue | Required Decision Owner |
|---|---|---|---|
| **CNF-01 (`ADR-01` / `UQ-03`)** | **High** | **MongoDB Atlas vs. Normalized Relational DB (SRS §6)** | Technical Lead / Project Manager / Department |
| **CNF-03 (`UQ-01`)** | Medium | CEO/DRC exact jurisdiction, reporting lines, approval rights & Audit Log visibility | Department / Nodal Officer |
| **PRM-05 (`UQ-01`)** | High (gov.) | Whether Society Admin receives `pacs:update_profile` (status change remains privileged) | Department / Nodal Officer |
| **SEC-07 (`UQ-10`)** | Medium | Who may unmask bank account numbers & whether MFA/2FA is mandatory | Department / Security Lead |
| **REQ-05 (`UQ-02` / `ADR-05`)** | Medium | e-Course module scope (defer vs. define FRs) | Department / PM |
| **REQ-03 (`UQ-08`)** | Medium | Bank Data/API availability vs. manual file-import fallback | Bank / Department |
| **DB-08 (`UQ-07`)** | Medium | Attendance API payload granularity (employee vs. org totals), auth & schedule | Attendance System Provider |
| **REQ-06 (`UQ-13`)** | Low | Reporting period presets, financial year rules & official PDF/Excel layouts | Department |
| **DB-11 (`ADR-02` / `UQ-12`)** | Low | Atlas production tier, scale estimates, retention, cold archival, RPO/RTO | PM / IT Operations |
| **UQ-04 / UQ-05 / UQ-06 / UQ-09 / UQ-11** | Blocker | SLAs, escalation rules, Excel/CSV column templates, Email/SMS gateways, authoritative master data | Department / Providers |

---

## TASK 2 — Concrete Security Readiness Specifications

These technical requirements are **mandatory** before application coding (no downgrading):

### 2.1 CSRF Protection (`SEC-05`)
- **Pattern:** `SameSite=Strict` + `Secure` + `HttpOnly` refresh cookie **paired with Double-Submit CSRF Token** (`csrf_token` cookie readable by JS, echoed in `X-CSRF-Token` header).
- **Bootstrap Endpoint:** `GET /api/v1/auth/csrf` sets a CSPRNG 256-bit `csrf_token` cookie (non-HttpOnly, `SameSite=Strict`, `Secure`) and returns `{ csrfToken }`.
- **Mandatory Validation:** Reject with `403 CSRF_INVALID` when `X-CSRF-Token` header does not match cookie (constant-time `crypto.timingSafeEqual`) on **all cookie-authenticated state-changing endpoints**: `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password/reset`.
- **Additional Origin Check:** Verify `Origin` (or `Referer`) matches the configured exact frontend origin allowlist.

### 2.2 Authentication Lockout & Abuse Prevention (`SEC-06`)
- **Never globally lock `CENTRAL_ADMIN` by username alone** (prevents targeted admin lockout DoS).
- **Dual-Key Throttling:** Track failed attempts by `(normalizedLoginId, clientIp)` AND separately by `clientIp`.
  - After 5 failures per `(loginId, IP)`: progressive delay / 15-minute block **for that IP pair**.
  - After 20 distributed failures on a single `loginId` across multiple IPs: trigger `HIGH` security alert to admin + require CAPTCHA/out-of-band check (if approved) **without permanently bricking the account**.
- **Uniform Response:** Always return generic `401 AUTH_INVALID_CREDENTIALS` with normalized timing (dummy Argon2id verify when user doesn't exist) to prevent username enumeration.

### 2.3 ZIP Bomb & `.xlsx` Parser Protection (`SEC-08`)
- **Pre-Parse Validation:** Check extension (`.xlsx`, `.xls`, `.csv`), MIME type, AND magic bytes (`PK\x03\x04` for `.xlsx`).
- **Hard Resource Limits (Configurable via `system_settings` / env):**
  - Max compressed upload size: e.g., `10 MB` (data uploads) / `10 MB` (attachments).
  - Max **uncompressed** ZIP content size for `.xlsx`: e.g., `50 MB`.
  - Max compression ratio: `100:1` (abort immediately if exceeded).
  - Max archive entries inside `.xlsx`: `100`.
  - Max parsed rows per upload: e.g., `50,000` (configurable).
- **Isolated Parsing:** Stream parse inside a dedicated worker thread/process with strict CPU/wall-clock timeout (e.g., `30s`) and memory cap; disable macros, external links, and XML entity expansion (XXE).

### 2.4 Tiered API Rate Limiting (`SEC-09`)
Use shared store (MongoDB or Redis if added later) behind trusted proxy IP config (`trust proxy: 1`):
| Route Group | Limit (Starting Defaults — Tune Post-Load-Test) | Key |
|---|---|---|
| `POST /auth/login` | `10 req / 15 min` | `IP + loginId` |
| `POST /auth/forgot-password` | `5 req / 1 hour` | `IP + loginId` |
| `POST /auth/refresh` | `30 req / 15 min` | `sessionId / IP` |
| `POST /bank-accounts/:id/reveal` | `10 req / 15 min` (+ mandatory reason) | `userId` |
| `POST /uploads`, `POST /uploads/:id/reupload` | `10 req / 15 min` | `userId` |
| `POST /reports/export` | `10 req / 15 min` | `userId` |
| All other `/api/v1/*` | `120 req / 1 min` | `userId` (or `IP` unauth) |
Return `429 RATE_LIMITED` with `Retry-After` header.

### 2.5 Temporary / Initial Password Handling (`SEC-10`)
- **Zero Hardcoded or Shared Passwords:** Never seed or assign defaults like `Admin@123` or `Welcome@123`.
- **Preferred Onboarding Flow:** Admin creates user with `status: ACTIVE` and **no reusable password** → system generates a **single-use 256-bit account-setup token** (SHA-256 hashed in `password_reset_tokens`, TTL `24h`) delivered via approved Email/SMS channel (or displayed **once** to admin in a copy-once modal when messaging is unavailable), forcing the user to set their own password before first login.
- **Admin Reset:** Invalidates all active sessions (`tokenVersion++` + revoke `sessions`) and issues a single-use reset link / `mustChangePassword: true`.

### 2.6 API Log Sanitization (`SEC-11`)
- **Strict Redaction Allowlist:** Before persisting `api_logs` or `attendance.rawPayload`, pass payloads through a sanitizer that:
  - Strips `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, `password`, `token`, `secret`, `accountNumber`, and any unknown sensitive keys.
  - Truncates `errorMessage` (e.g., max `1000` chars) and strips stack traces / raw HTML / upstream echoed headers.
  - Stores only structured error codes + HTTP status + record counts.

### 2.7 File Upload & Export Security Summary
- **Uploads:** UUID `storageKey` outside web root / private S3-compatible bucket; SHA-256 integrity hash; `scanStatus: PENDING → CLEAN | INFECTED`; blocked download until `CLEAN` (`423`).
- **Downloads:** Re-verify permission + parent record jurisdiction; `Content-Disposition: attachment`; `X-Content-Type-Options: nosniff`; `Cache-Control: no-store`.
- **Exports (Excel/CSV/PDF):** Allow-listed field projections only (never encrypted/plaintext bank account numbers, `passwordHash`, `passwordHistory`, or tokens); neutralize formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`); log every export to `audit_logs`.

---

## TASK 3 — UI/UX Prototype Readiness by Module

| Module / Area | Prototype Readiness | Unresolved Elements Shown as Provisional Placeholders |
|---|---|---|
| **Login & Auth Screens** (`UI-AUTH-01`–`04`) | **Ready** | Delivery channel note for Forgot Password (`[Email/SMS pending UQ-09]`). |
| **7 Role-Based Dashboards** (`UI-DSH-01`–`07`) | **Ready (with placeholders)** | `CEO/DRC`: `[Audit Log nav pending UQ-01]`; `e-Course`: `[Course widgets pending UQ-02]`. All KPI slots show realistic layout with *"Live DB aggregate"* annotations — **zero fake prod stats**. |
| **User Management** (`UI-USR-01`–`02`) | **Ready** | Deactivation Handover modal (`WF-02`) marked provisional. |
| **Data Upload** (`UI-UPL-01`–`04`) | **Ready (with placeholders)** | Column preview/template download labeled `[Template columns pending UQ-06]`. |
| **Complaint Management** (`UI-CMP-01`–`04`) | **Ready (with placeholders)** | Exact SLA countdown days & escalation chain labeled `[SLA/escalation pending UQ-04/05]`. |
| **Solution Management** (`UI-SOL-01`–`03`) | **Ready** | Separation-of-duties rule (`Verifier != Submitter`) shown clearly. |
| **Notifications** (`UI-NOT-01`–`02`) | **Ready (with placeholders)** | Email/SMS channel toggles marked `[Pending provider approval UQ-09]`. |
| **Reports & Analytics** (`UI-RPT-01`–`03`) | **Ready (with placeholders)** | Exact PDF header/branding & financial year presets marked `[Pending UQ-13]`. |
| **Daily Attendance** (`UI-ATT-01`–`03`) | **Ready (placeholder state)** | Must include explicit banner: *"Attendance API not yet configured (`UQ-07`)"*; show schema-agnostic table slots. |
| **PACS & Bank Monitoring** (`UI-BNK-01`–`03`) | **Ready (with placeholders)** | Manual Bank file-import button marked `[Fallback pending UQ-08]`; clear banner: *"No automatic status mutation."* |
| **Loan & Bank Accounts** (`UI-LON-01`–`03`) | **Ready (with placeholders)** | Masked numbers (`XXXX-XXXX-4821`) always default; Reveal button marked `[Permission & MFA pending UQ-10]`. |
| **Asset Inventory** (`UI-AST-01`–`04`) | **Ready (post `CNF-04` fix)** | Separate Allocate/Transfer vs. Status Update vs. Dispose actions. |
| **File Movement** (`UI-FIL-01`–`04`) | **Ready (with placeholders)** | Origin vs. Current Holder dual-scope tabs ready; final Approve/Close role badges labeled `[Pending UQ-01]`. |
| **Settings & Administration** (`UI-SET-01`–`04`) | **Ready** | Districts, Societies, PACS (separate status modal), Departments tabs, Roles matrix, Read-only Audit Logs. |
| **Error, Loading, Empty & Unauthorized States** | **Ready (add specs per `WF-02`)** | Skeleton loaders, empty-data cards, `403`, `404`, `500`, `423 Scan Pending`, `409 Conflict`, Session Expired modal. |

---

## TASK 4 — Prototype Approval Plan

### 4.1 Screen Inventory Summary
**40 core screens + 5 system states** across 15 areas:
- Auth (4): `UI-AUTH-01`–`04`
- Role Dashboards (7): `UI-DSH-01`–`07`
- Users (2): `UI-USR-01`–`02` (+ Deactivation Handover modal)
- Uploads (4): `UI-UPL-01`–`04`
- Complaints (4): `UI-CMP-01`–`04`
- Solutions (3): `UI-SOL-01`–`03`
- Notifications (2): `UI-NOT-01`–`02`
- Reports (3): `UI-RPT-01`–`03`
- Attendance (3): `UI-ATT-01`–`03`
- PACS & Bank Status (3): `UI-BNK-01`–`03` (+ Manual Import fallback placeholder)
- Loan & Bank (3): `UI-LON-01`–`03` (+ Audited Reveal modal)
- Assets (4): `UI-AST-01`–`04`
- File Movement (4): `UI-FIL-01`–`04`
- Settings & Audit (4): `UI-SET-01`–`04` *(incl. Districts, Societies, PACS, Departments)*
- System States (5): Loading Skeletons, Empty State, `403 Forbidden`, `404 Not Found`, `500 / Session Expired / 409 Conflict`

### 4.2 Navigation Structure (Mirrors SRS §7)
Persistent left sidebar (permission-filtered per role):
`Dashboard` · `User Management` · `Data Upload & Management` · `Complaint Management` · `Solution Management` · `Notifications` · `Reports & Analytics` · `Daily Attendance Reporting` · `PACS & Bank Status` · `Loan Type & Bank Accounts` · `Asset Inventory & Tracking` · `File Movement Monitoring` · `Settings & Administration` *(Masters, Roles & Permissions, Notification Rules, System Config, Audit Logs)*

### 4.3 Dashboard-to-Role Mapping
| Role | Dashboard | Primary Scope | Prohibited Areas |
|---|---|---|---|
| `CENTRAL_ADMIN` | `UI-DSH-01` | Global (`ALL`) | None (Audit Logs read-only) |
| `SOCIETY_ADMIN` | `UI-DSH-02` | Assigned `SOCIETY` | Roles, Settings, Global Audit |
| `CEO_DRC` | `UI-DSH-03` | `[Pending UQ-01]` | Roles, Settings |
| `DISTRICT_USER` | `UI-DSH-04` | Assigned `DISTRICT` | Cross-district, Roles, Settings, Audit |
| `PACS_USER` | `UI-DSH-05` | Assigned `PACS` | Other PACS, Roles, Settings, Audit |
| `ECOURSE_USER` | `UI-DSH-06` | `COURSE_ONLY` `[UQ-02]` | All PACS/Bank/Complaint/Asset/File modules |
| `OTHER_USER` | `UI-DSH-07` | Dynamic (`CUSTOM`/`DEPT`/`SELF`) | Unassigned modules; empty allow-list = 0 access |

### 4.4 Reusable UI Component Inventory
- App Shell (`Sidebar`, `TopHeader`, `ScopeBadge`, `MobileDrawer`, `SessionTimerModal`)
- Data Display (`KpiCard`, `StatusBadge`, `OverdueChip`, `DataTable`, `ResponsiveCardList`, `ChartCard`, `TimelineList`, `DiffViewer`)
- Input & Controls (`FilterBar`, `DateRangePicker`, `ReportingPeriodSelect`, `AsyncMasterSelect`, `FileDropzone`, `MaskedAccountField`, `PermissionMatrixGrid`)
- Feedback & Modals (`ConfirmActionModal`, `ReasonPromptModal`, `Toast`, `EmptyState`, `ErrorBanner`, `ScanPendingBadge`, `SkeletonLoader`)

### 4.5 Responsive Design Requirements
- **Desktop (`>=1280px`):** `260px` expanded sidebar, 4–5 KPI cards/row, 2-col charts, full data tables.
- **Tablet (`768px–1279px`):** `72px` collapsed icon rail/drawer, 2–3 KPI cards/row, 1-col stacked charts, horizontal scroll tables with sticky identifier column.
- **Mobile (`<768px`):** Off-canvas drawer, 1–2 KPI cards/row, stacked card views for dense tables (`UI-UPL-02`, `UI-SET-03`, `UI-BNK-03`), `44x44px` minimum touch targets.

### 4.6 Prototype Review Checklist
- [ ] Every menu item reflects the signed-in role's permissions only.
- [ ] All unresolved rules (`UQ-01`–`UQ-13`) are visibly labeled `[PENDING APPROVAL]` — zero invented rules.
- [ ] No fake production statistics implied; empty & API-not-configured states included.
- [ ] Masked bank numbers default everywhere; no auto status-change action on comparison screens.
- [ ] Verified layouts on Desktop (`1440px`), Tablet (`1024px`), and Mobile (`390px`).
- [ ] Keyboard navigation, focus rings, and WCAG 2.1 AA contrast checked.

### 4.7 Stakeholder Approval Checklist (Required Before Coding)
- [ ] **`ADR-01` (`UQ-03`)**: Formal approval of MongoDB Atlas vs. normalized relational database.
- [ ] **`ADR-02` (`UQ-12`)**: Production Atlas tier, scale, retention, RPO/RTO.
- [ ] **`ADR-03`–`ADR-06`**: Private object storage, MongoDB job worker, e-Course deferral, dormant Razorpay boundary.
- [ ] **`UQ-01`**: CEO/DRC hierarchy, jurisdiction, approvals & Audit Log visibility.
- [ ] **`UQ-10`**: Bank account unmasking roles & MFA requirement.
- [ ] **`UQ-04`–`UQ-06`, `UQ-11`, `UQ-13`**: SLAs, escalation, upload templates, master data, report formats.
- [ ] **`UQ-07`–`UQ-09`**: External API docs/fallbacks (Attendance, Bank, Email/SMS).
- [ ] Sign-off on UI/UX Prototype (`40 screens + 5 states`).

---

## TASK 5 — Development Readiness Verdict

**Application Coding Verdict: NOT APPROVED TO START.**

Even after completing all Critical and High technical documentation corrections (`09-Architecture-Change-Log.md`), actual application coding **must not begin** until:
1. **`ADR-01` (`UQ-03`)** — MongoDB Atlas vs. relational DB is formally signed off (foundational to every backend model and migration).
2. **`ADR-02` (`UQ-12`)** — Deployment tier, backups, and RPO/RTO are approved.
3. **`UQ-01` & `UQ-10`** — Organizational hierarchy (CEO/DRC permissions) and sensitive bank unmasking permissions are signed off.
4. **Bucket 2 pre-coding items** (`SEC-05`, `06`, `08`, `09`, `10`, `DB-04`–`06`, `CNF-06`, `API-03`, `04`, `DEV-01`–`03`) are written into the baseline architecture specs.
5. **External integrations** (`UQ-07` Attendance API, `UQ-08` Bank Data API/fallback, `UQ-09` Email/SMS) remain cleanly blocked for their respective phases (P6/P8/P9) — they do **not** have to block Phase 3–4 once items 1–4 are approved.

---

## Recommended Next Milestone

1. ~~**Apply the 4 Bucket 1 UI items** (`CNF-04`, `WF-01`, `WF-02`, `WF-03`) to `05-UI-UX-and-Module-Workflows.md`.~~ **(DONE — 2026-12-28)**
2. **Present the documentation pack (`00`–`10`) to stakeholders** to obtain decisions on `ADR-01`–`ADR-06`, `UQ-01`, `UQ-02`, and `UQ-10`.
3. **Build the clickable, review-only UI/UX prototype** *(with `[PENDING APPROVAL]` placeholders for unresolved rules)* for Project Manager & Nodal Officer sign-off (SRS §16 direction).
4. **Close Bucket 2 pre-coding specs** (`SEC-05`–`10`, `DB-04`–`06`, `API-03`–`04`, `DEV-01`–`03`) and **only then** start Phase 3–4 implementation (`CLAUDE.md` + Claude Code Skills + DB + Auth/RBAC).

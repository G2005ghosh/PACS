# BFMS PACS — Current Project Understanding & Handover Report

**Audit & Handover Date:** 2026-12-29  
**Project Location:** `d:\PC\Blogs\pacs\`  
**Git Branch:** `feature/review-only-ui-prototype` *(latest commit: `df80d38`)*  
**Working Tree Status:** **DIRTY** — 7 modified tracked files + 2 untracked files (details in §12; **nothing modified or overwritten by this handover review**)  
**Implementation Status:** **REVIEW-ONLY FRONTEND PROTOTYPE IMPLEMENTED · BACKEND & DATABASE NOT STARTED**

---

## 1. Project Overview

**BFMS PACS** (*Centralized Cooperative Society & PACS Management and Monitoring System*, per [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx) v1.0) is a **web-only** centralized management, monitoring, and reporting platform for cooperative societies, PACS, district-level authorities, and associated banking monitoring operations. *(Note: the source SRS does not expand the acronym `BFMS`; no expansion is assumed here.)*

- **Source SRS:** 16 sections, **86 functional requirements (`FR-001`–`FR-086`)**, 10 operational modules + 12 common system requirements, 7 user categories, and 21 proposed normalized relational database tables.
- **Explicit Exclusions (SRS §1.2, §13 & User Rules):** No native Android/iOS apps, no online payment gateway/Razorpay in current scope, no direct financial transactions, no automatic changes to PACS or bank account statuses from comparison, no hardcoded master data, and no fake/mock data in production dashboards.

---

## 2. Technology Architecture — Implemented vs. Planned

| Layer | Technology | Actual Status |
|---|---|---|
| **Frontend Framework** | React 18.3.1 + TypeScript 5.7.2 + Vite 6.0.5 | **Implemented** (review-only prototype in `frontend/`) |
| **Routing & UI Libraries** | React Router v6.28.1, Recharts v2.15.0, Lucide React v0.468.0 | **Implemented** |
| **State & Styling** | React Context (`AppContext.tsx`) + Custom CSS (`styles.css` — Deep Teal `#123B3A`, Emerald `#159B78`, White `#FFFFFF`, Soft Mint `#F2F7F5`, Dark Slate `#263746`, Pale Green `#DCEFE8`; zero violet/purple) | **Implemented** *(uncommitted dark/light toggle also present in working tree — see §12)* |
| **Prototype Auth** | Local fictional fixtures (`demoAuth.ts`) + `sessionStorage` (`bfms_pacs_demo_session`) | **Implemented (prototype-only; NOT secure for production)** |
| **Backend API** | Node.js + Express.js (modular monolith) | **NOT STARTED** (`backend/` contains `README.md` only) |
| **Database** | MongoDB Atlas (Replica Set; M10+ recommended for prod) | **NOT STARTED** *(and pending `ADR-01` approval vs. SRS §6 relational DB)* |
| **Production Auth** | Argon2id, short-lived JWT + `tokenVersion`, rotating HttpOnly refresh cookies, double-submit CSRF, dual-key rate limiting | **NOT STARTED** (documented in `docs/02` & `06`) |
| **File Storage & Worker** | Private S3-compatible object storage (`ADR-03`) + Node worker on MongoDB jobs (`ADR-04`) | **PLANNED** (not implemented) |
| **External Integrations** | Attendance API (`UQ-07`), Bank Data API/fallback (`UQ-08`), Email/SMS (`UQ-09`) | **BLOCKED** by external dependencies |
| **Payments (Razorpay)** | Dormant adapter interface boundary only (`ADR-06`) | **OUT OF SCOPE** (zero SDK, keys, routes, or UI) |

---

## 3. Actual Current Folder Structure (Verified on Disk)

```text
d:\PC\Blogs\pacs\
├── .gitignore
├── BFMS_Pacs_System.docx         # Original SRS v1.0 (preserved untouched)
├── CLAUDE.md                     # Non-negotiable repo rules
├── README.md                     # Quick-start & documentation index
├── package-lock.json             # [UNTRACKED stray 83-byte file at root — see §12]
├── backend/
│   └── README.md                 # Architecture docs ONLY (zero backend code)
├── docs/
│   ├── 00-Executive-Summary-and-Approval-Checklist.md
│   ├── 01-SRS-Analysis-and-Traceability-Matrix.md
│   ├── 02-RBAC-and-Authentication-Architecture.md
│   ├── 03-Dashboard-Designs.md
│   ├── 04-MongoDB-Database-Architecture.md
│   ├── 05-UI-UX-and-Module-Workflows.md
│   ├── 06-Security-Architecture.md
│   ├── 07-System-Architecture-API-and-Dev-Plan.md
│   ├── 08-Final-Architecture-Consistency-Audit.md
│   ├── 09-Architecture-Change-Log.md
│   ├── 10-Pre-Prototype-Readiness-and-Action-Plan.md
│   ├── 11-UI-UX-Prototype-Implementation-Report.md   # [MODIFIED uncommitted]
│   ├── 12-Visual-Enhancement-Implementation-Report.md
│   ├── 13-Login-and-Role-Based-Authentication-Prototype-Report.md
│   ├── 14-Admin-Security-and-Access-Control-Report.md
│   └── 15-Current-Project-Understanding-and-Handover.md  # [This file]
└── frontend/
    ├── .gitignore
    ├── index.html
    ├── package.json
    ├── package-lock.json         # [MODIFIED uncommitted]
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx               # [MODIFIED uncommitted]
        ├── AppContext.tsx        # [MODIFIED uncommitted]
        ├── main.tsx
        ├── styles.css            # [MODIFIED uncommitted]
        ├── assets/README.md
        ├── components/UI.tsx     # Badge, PendingTag, KpiCard, MiniSparkline, ChartCard, PaginationBar, Notice, EmptyState, SkeletonBlock, Modal, PageHeader
        ├── data/
        │   ├── demoAuth.ts       # 7 active + 1 inactive fictional accounts + error.demo trigger
        │   └── demoData.ts       # Local fictional datasets (verified counts in §4)
        ├── features/
        │   ├── admin/AdminControlCenterPage.tsx
        │   ├── assets/AssetsPage.tsx
        │   ├── attendance/AttendancePage.tsx
        │   ├── auth/AuthPages.tsx
        │   ├── complaints/ComplaintsPage.tsx
        │   ├── dashboard/DashboardPage.tsx           # [MODIFIED uncommitted]
        │   ├── dashboard/RolePreviewPage.tsx
        │   ├── files/FilesPage.tsx
        │   ├── loans-banks/LoansBanksPage.tsx
        │   ├── notifications/NotificationsPage.tsx
        │   ├── pacs-bank/PacsBankPage.tsx
        │   ├── reports/ReportsPage.tsx
        │   ├── settings/SettingsPages.tsx
        │   ├── solutions/SolutionsPage.tsx
        │   ├── system/SystemStatePages.tsx
        │   ├── uploads/UploadsPage.tsx
        │   └── users/UsersPage.tsx
        ├── hooks/useApp.ts
        ├── layouts/Layout.tsx    # [MODIFIED uncommitted]
        ├── pages/README.md
        ├── services/README.md    # Empty API boundary placeholder
        ├── types/index.ts
        └── utils/README.md
```

---

## 4. Verified Completed Implementation (Frontend Prototype)

1. **Common Login & Role-Selection Flow (`AuthPages.tsx`, `demoAuth.ts`):**
   - Split-panel Deep Teal/Emerald login page with `Login ID`, `Password` (show/hide toggle), **Role Selection dropdown** *(marked `[PROPOSED UX — PENDING APPROVAL]`)*, provisional `Remember device`, loading spinner, and collapsible demo-account autofill helper.
   - Validates **all three** (`Login ID` + `Password` + `Selected Role`) against the same fixture; handles `INVALID_CREDENTIALS`, `ROLE_MISMATCH`, `ACCOUNT_INACTIVE`, `TEMP_FAILURE`, `expired`, and `logout`.
   - Simulated Forgot Password → Verification Code → Reset Password flow with generic anti-enumeration copy.
   - Profile & Session Security page with simulated password change, session revoke, `Sign Out`, and `Simulate Session Expired`.
2. **Centralized Default-Deny Route Protection (`App.tsx`):**
   - `<ProtectedShell>` checks: (1) authenticated `session`, (2) true `session.roleKey` (ignores URL `?role=` query params and preview mode), (3) `allowedNav`, and (4) explicit `requiredPerm` (`/admin`, `/role-preview`, `/settings`, `/audit-logs`, `/users`).
   - Unauthorized visits render `403 Forbidden` and append a local `DEMO_UNAUTHORIZED_ROUTE` event to `auditLogs`.
3. **Central Admin Control Center & Role Dashboard Preview:**
   - `/admin` (`AdminControlCenterPage.tsx`) — exclusive to `CENTRAL_ADMIN`; shows user/security/master/audit KPIs, role & district charts, denied/failed alerts, config status, and recent activity.
   - `/role-preview` (`RolePreviewPage.tsx`) — exclusive to `CENTRAL_ADMIN`; previews all 7 SRS dashboards + provisional `OPERATOR_PREVIEW` in read-only mode without impersonating real users or changing underlying privileges.
4. **Seven Role Dashboards + Provisional Operator Preview (`DashboardPage.tsx`):**
   - `CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC` (`[PENDING UQ-01]`), `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER` (`[PENDING UQ-02]` — zero operational access), `OTHER_USER` (dynamic custom scope), and provisional `OPERATOR_PREVIEW` *(not a permanent SRS role; missing reference files `Dashboard Solution.docx` and wireframe image)*.
5. **All 12 Operational Module Pages + 5 System States:**
   - `Users` (incl. Deactivation & Handover modal), `Uploads` (row validation, duplicates, mobile cards), `Complaints` (timeline, status/priority charts, pagination), `Solutions` (separation-of-duties review), `Notifications` (module/severity charts, rules tab), `Reports` (dynamic chart per report type + export queue), `Attendance` (**never shows `0` for unavailable rows**), `PACS & Bank Status` (no auto status mutation + `[UQ-08]` fallback modal), `Loans & Bank Accounts` (masked defaults + `[UQ-10]` reveal modal), `Assets` (separate `assets:dispose` privileged modal), `Files` (dual-scope `PRM-01` visibility + `acknowledge`/`forward`/`return`/`approve`/`close`), `Settings & Masters` (Config confirm modal, Districts, Societies, PACS profile vs. status separation, **Departments `REQ-01`**, responsive Role Matrix accordions), `Audit Logs` (filterable read-only trail), and `/states/{403,404,500,session-expired,conflict}`.
6. **Verified `demoData.ts` Dataset Counts:**
   - `7` demo users (`u1`–`u7`), `3` districts, `3` societies, **`4`** departments (`DEPT-MON`, `DEPT-AST`, `DEPT-AUD`, `DEPT-BNK`), `4` uploads, `5` sample upload rows, `4` complaints, `3` solutions, `5` notifications, `4` attendance rows, `4` PACS/bank comparison rows, `3` loan types, `3` bank accounts, `3` assets, `3` files, `4` initial audit logs.

---

## 5. Role, Permission & Data-Scope Status

- Dual-layer model documented in [02-RBAC-and-Authentication-Architecture.md](file:///d:/PC/Blogs/pacs/docs/02-RBAC-and-Authentication-Architecture.md): **Functional Permissions (`module:action`)** + **Organizational Data Scope (`ALL`, `SOCIETY`, `DISTRICT`, `PACS`, `DEPARTMENT`, `COURSE_ONLY`, `SELF`, `CUSTOM`)**.
- Hardened rules documented: `files` dual-scope (`PRM-01`), `DEPARTMENT` district intersection (`PRM-02`), fail-closed empty `CUSTOM`/`COURSE_ONLY` (`PRM-03`), `bank_accounts` `ownerType` non-null scoping (`PRM-04`), separated `pacs:update_profile` vs. `pacs:change_status` (`PRM-05`), and separated `assets:dispose` (`CNF-04`).
- **Role Selection at Login** and **Central Admin Role Dashboard Preview** remain explicitly documented as **proposed UX changes pending stakeholder approval**.

---

## 6. Authentication & Admin Security Status

- **Current Prototype:** Client-side demo auth (`demoAuth.ts`) + `sessionStorage` (`bfms_pacs_demo_session`) + in-memory `auditLogs` + React `<ProtectedShell>` guards. **NOT production-secure.**
- **Target Production (`docs/06-Security-Architecture.md`):** Argon2id hashing, `passwordHistory` (last 5), `tokenVersion` revocation, rotating opaque `HttpOnly`/`Secure`/`SameSite=Strict` refresh tokens, double-submit CSRF (`GET /api/v1/auth/csrf`), dual-key `(loginId, IP)` rate limiting, custom Atlas append-only DB role (`find` + `insert` only — `SEC-02`), AES-256-GCM + AAD bank encryption with separate backup key custody (`SEC-01`), attachment `scanStatus === 'CLEAN'` gate (`SEC-03`), and allow-listed export redaction (`SEC-04`).

---

## 7. Backend & Database Status

- **`backend/`:** Contains **`README.md` only** — zero Express server, zero routes, zero middleware, zero MongoDB driver, zero models, zero tests, zero Razorpay code.
- **Planned MongoDB Design (`docs/04-MongoDB-Database-Architecture.md`):** **30 active planned collections** (21 SRS §6.1 tables + 9 supporting: `departments`, `sessions`, `password_reset_tokens`, `upload_rows`, `attachments`, `notification_rules`, `report_jobs`, `system_settings`, `counters`), plus `ecourse_enrollments` deferred placeholder (`UQ-02`) and dormant future `payment_intents`/`payment_transactions` boundary (`ADR-06`). Partial unique indexes (`isDeleted: false`), `$jsonSchema`, and optimistic concurrency (`version` / `If-Match`) are specified.

---

## 8. Verification & Build Status

| Check | Result | Notes |
|---|---|---|
| `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` *(executed 2026-12-29 on current dirty tree)* | **PASS** (0 errors) | Read-only check confirmed current working tree compiles cleanly |
| Last committed production build *(commit `df80d38`, 2026-12-28)* | **PASS** | `2018 modules`, `index-CnRvWmNx.css` 22.25 kB (5.29 kB gzip), `index-Dt0Ci7Zm.js` 827.99 kB (222.03 kB gzip) — note Vite >500 kB chunk warning |
| Production build on current **uncommitted** edits | **NOT RUN** | Re-run after reviewing/deciding on uncommitted theme-toggle changes |
| Interactive browser E2E walkthrough / automated unit & RBAC tests | **NOT RUN** | No automated test suite yet |

---

## 9. Pending Tasks, Known Issues & Unresolved Decisions

### Uncommitted Local Changes Detected (`git status -s`)
Before starting any new task, **review whether to keep, refine, or revert**:
- `M frontend/src/AppContext.tsx`, `M frontend/src/layouts/Layout.tsx`, `M frontend/src/App.tsx`, `M frontend/src/styles.css` — adds an uncommitted **Dark/Light theme toggle** (`localStorage` key `bfms-pacs-theme`). Note: `App.tsx` defines an unused `ThemeToggle` component while `Layout.tsx` renders its own inline toggle button.
- `M frontend/src/features/dashboard/DashboardPage.tsx` — uncommitted refactor (`394` lines changed).
- `M docs/11-UI-UX-Prototype-Implementation-Report.md` & `M frontend/package-lock.json` — uncommitted edits.
- `?? package-lock.json` — stray 83-byte lockfile at repository root (likely accidental `npm` run from root).

### Missing Reference Files
- `Dashboard Solution.docx` — not present in `d:\PC\Blogs\pacs\`.
- Operator Dashboard wireframe image — not present in `d:\PC\Blogs\pacs\`.

### Pending Stakeholder Approvals & External Dependencies
- **`ADR-01` (`UQ-03`)**: MongoDB Atlas vs. normalized relational database (SRS §6).
- **`ADR-02` (`UQ-12`)**: Production Atlas tier, scale targets, retention, RPO/RTO.
- **`ADR-03`–`ADR-06`**: Object storage, MongoDB job worker, e-Course deferral, dormant Razorpay boundary.
- **`UQ-01`**: CEO/DRC final scope, reporting lines, Audit Log visibility & file approve/close roles.
- **`UQ-02`**: e-Course module scope.
- **`UQ-04`–`UQ-06`**: SLA thresholds, escalation rules, Excel/CSV upload templates.
- **`UQ-07`–`UQ-09`**: External Attendance API, Bank Data API/fallback, Email/SMS providers.
- **`UQ-10`**: Bank account unmasking roles & step-up MFA policy.
- **`UQ-11` & `UQ-13`**: Authoritative master data & official report layouts/financial year rules.
- **Proposed UX approvals:** Role Selection dropdown on `/login`, `CENTRAL_ADMIN` `Role Dashboard Preview`, Operator role mapping, SA/DU grants for `pacs:update_profile` & `assets:dispose`.

### Remaining Technical Work Before Backend Coding
- **Bucket 2 pre-coding specs (`docs/10`):** `SEC-05` (CSRF endpoint map), `SEC-06` (`(loginId, IP)` lockout), `SEC-08` (ZIP bomb guards), `SEC-09` (tiered rate limits), `SEC-10` (single-use onboarding links), `DB-04`–`06` (master delete guards, TX catalog, full `$jsonSchema`), `CNF-06` (`/dashboard/central` perm), `API-03` (pagination cap), `API-04` (error code catalog), `DEV-01`–`03` (phase DAG, shift-left testing, CI/seeding).
- **Module-phase items:** `SEC-11`, `API-05`, `REQ-04`, `DB-07`, `REQ-02`, plus low cleanups (`CNF-07`, `REQ-07`, `DB-09`, `DB-10`, `PRM-07`).

---

## 10. Git Branch & History Snapshot (Verified)

```text
Branch: feature/review-only-ui-prototype (also exists: master)
df80d38 Harden Admin Panel: default-deny ProtectedShell perm checks, Admin Control Center, config confirm & Doc 14
26b9585 Add role-selection login validation, Central Admin Role Dashboard Preview, local audit events & update docs 02/03/11/13
1cfee14 Add split-panel common Login page, demo auth fixtures, route guards & Doc 13 report
d866170 Transform all frontend modules into interactive data-rich enterprise workspaces (Deep Teal & Emerald)
0291367 Replace frontend color theme with Deep Teal (#123B3A) and Emerald Green (#159B78) palette
e5563dc Enhance review-only prototype UI/UX: navy/teal theme, Prototype Tools panel, animated KPIs, polished charts & Doc 12
1d6ff87 Reorganize project into frontend/, backend/ (docs only), docs/, CLAUDE.md, README.md, .gitignore
673579d Add review-only UI/UX prototype (7 roles + provisional Operator preview) and Doc 11 report
32939d7 Baseline: SRS and architecture docs 00-10
```

```text
git status -s:
 M docs/11-UI-UX-Prototype-Implementation-Report.md
 M frontend/package-lock.json
 M frontend/src/App.tsx
 M frontend/src/AppContext.tsx
 M frontend/src/features/dashboard/DashboardPage.tsx
 M frontend/src/layouts/Layout.tsx
 M frontend/src/styles.css
?? docs/15-Current-Project-Understanding-and-Handover.md
?? package-lock.json
```

---

## 11. Recommended Next Steps (Waiting for Approval)

1. **Decide on the uncommitted working-tree changes** (dark/light toggle, `DashboardPage.tsx` diff, stray root `package-lock.json`).
2. **Provide Operator reference files** (`Dashboard Solution.docx` & wireframe image) if Operator comparison is still desired.
3. **Obtain stakeholder approvals** for `ADR-01` (`UQ-03`), `ADR-02` (`UQ-12`), `UQ-01`, `UQ-10`, and the proposed Login Role Selector / Role Preview UX.
4. **Close Bucket 2 pre-coding specs** (`docs/10`), **then** begin approved Phase 3–4 backend & MongoDB implementation (`backend/`, `CLAUDE.md` Skills, Auth/RBAC, Atlas schemas).

---

**I have reviewed and understood the current BFMS PACS project, its architecture, existing implementation, requirements and pending tasks. I am ready for your next instruction.**

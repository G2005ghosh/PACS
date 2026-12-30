# BFMS PACS — Operator Dashboard, Institutional Light/Dark Redesign & Frontend Security Implementation Report

**Date:** 2026-12-30  
**Git Branch:** `feature/review-only-ui-prototype` *(HEAD: `df80d38` + `docs/16` baseline + M1–M4 enhancements)*  
**Frontend Workspace:** `d:\PC\Blogs\pacs\frontend\`  
**Backend Workspace:** `d:\PC\Blogs\pacs\backend\` (`README.md` only — zero backend code)  
**Prototype Status:** **REVIEW-ONLY UI/UX PROTOTYPE — DEMO DATA ONLY (NOT APPROVED FOR PRODUCTION DEPLOYMENT)**

---

## 1. Documents Reviewed

Before any edits were planned or applied, the following project documents and repository sources were audited:

- **Source SRS & Governance Rules:**
  - `BFMS_Pacs_System.docx` (SRS v1.0, `FR-001`–`FR-086`, §1–§16)
  - `CLAUDE.md` (non-negotiable repository rules)
  - `README.md` & `backend/README.md`
- **Architecture & Audit Pack (`docs/00`–`16`):**
  - `docs/00-Executive-Summary-and-Approval-Checklist.md` (`ADR-01`–`06`, `UQ-01`–`13`)
  - `docs/01-SRS-Analysis-and-Traceability-Matrix.md`
  - `docs/02-RBAC-and-Authentication-Architecture.md` (`PRM-01`–`07`, `CNF-02`, `CNF-04`)
  - `docs/03-Dashboard-Designs.md` (`UI-DSH-01`–`07`)
  - `docs/04-MongoDB-Database-Architecture.md` (`DB-01`–`11`)
  - `docs/05-UI-UX-and-Module-Workflows.md` (`UI-AUTH`, `UI-USR`, `UI-UPL`, `UI-CMP`, `UI-SOL`, `UI-NOT`, `UI-RPT`, `UI-ATT`, `UI-BNK`, `UI-LON`, `UI-AST`, `UI-FIL`, `UI-SET`, `UI-ERR`)
  - `docs/06-Security-Architecture.md` (Sections §1–§7 / A–H, `SEC-01`–`11`)
  - `docs/07-System-Architecture-API-and-Dev-Plan.md` (`API-01`–`05`, dormant Razorpay boundary)
  - `docs/08-Final-Architecture-Consistency-Audit.md`
  - `docs/09-Architecture-Change-Log.md`
  - `docs/10-Pre-Prototype-Readiness-and-Action-Plan.md`
  - `docs/11-UI-UX-Prototype-Implementation-Report.md`
  - `docs/12-Visual-Enhancement-Implementation-Report.md`
  - `docs/13-Login-and-Role-Based-Authentication-Prototype-Report.md`
  - `docs/14-Admin-Security-and-Access-Control-Report.md`
  - `docs/15-Current-Project-Understanding-and-Handover.md`
  - `docs/16-Navigation-Page-Redesign-and-Error-Handling-Report.md`

---

## 2. Initial Code Audit

### 2.1 Baseline State (`feature/review-only-ui-prototype`)
- **Stack (`frontend/package.json`):** React `18.3.1`, TypeScript `5.7.2`, Vite `6.0.5`, React Router `6.28.1`, Recharts `2.15.0`, Lucide React `0.468.0`.
- **Uncommitted `docs/16` Foundations Preserved:**
  - 5-group institutional sidebar + `CENTRAL_ADMIN` Governance section (`/admin`, `/role-preview`), dual-route active highlighting (`/loan-types` + `/bank-accounts`), `74px` collapsed desktop rail tooltips, `< 768px` mobile drawer, and clickable `<Breadcrumbs />`.
  - Pre-hydration anti-flash `<script>` in `frontend/index.html` (`bfms-pacs-theme` + `matchMedia('(prefers-color-scheme: dark)')`), `useChartTheme()` hook in `UI.tsx`, `@media (prefers-reduced-motion: reduce)` in `styles.css`, and `useCountUp()` reduced-motion guard.
  - Centralized `AppError` model (`utils/errorHandler.ts`), two-tier `ErrorBoundary` (`components/ErrorBoundary.tsx`), `SystemStatePages.tsx` (`0`/`401`/`403`/`404`/`409`/`423`/`500`), deterministic `devToolsEnabled` gating, and all 14 operational modules with Recharts analytics, `<FieldError>` validation, pagination, and `?record=` 404 lookup.
- **Identified Gaps Prior to Implementation:**
  1. **Colour Palette Divergence (R2):** `docs/16` used a Deep Teal / Emerald palette (`#173D49`, `#197D8A`, `#158F76`, `#F5F7F7`, `#DCEEF0`, `#243743` in Light; `#101D25`, `#132B34`, `#1B3039`, `#233B43`, `#55B9BA`, `#E9F1F2` in Dark) rather than the required institutional Navy / Royal Blue / Gold / Slate Light & Dark palettes.
  2. **Provisional `OPERATOR_PREVIEW` Dashboard Missing Phase 4 A–M (R3):** `OPERATOR_PREVIEW` existed only as a `ROLE_PROFILES` entry (`demoData.ts`) and card in `RolePreviewPage.tsx`; `DashboardPage.tsx` fell through to the generic dashboard without dedicated Phase 4 A–M sections, `Layout.tsx` did not hide Central Governance (`/admin`, `/role-preview`) during `OPERATOR_PREVIEW`, and `.profile-chip` lacked a profile dropdown with Change Password preview.
  3. **Centralized Fail-Closed RBAC & Scope Isolation Missing (R4):** `AppContext.tsx` checked only `role.permissions.includes(perm)`, `CUSTOM`/`COURSE_ONLY` empty allow-lists lacked a fail-closed evaluator, and operational modules / `?record=` deep-links lacked centralized cross-scope (`District`, `Society`, `PACS`, `Department`, `PRM-01`, `PRM-04`, `PRM-06`) `403` enforcement.
  4. **Zero Automated Tests:** `frontend/` contained no automated unit or negative RBAC/organizational-scope test suite.

---

## 3. New Global Colour Palette

Replaced all legacy Teal/Emerald tokens across `frontend/src/styles.css`, `frontend/src/components/UI.tsx`, `frontend/src/layouts/Layout.tsx`, and `frontend/src/features/dashboard/RolePreviewPage.tsx` with the institutional Light & Dark palettes (verified zero legacy Teal/Emerald hexes remaining in `frontend/src/`):

### 3.1 Light Mode & Dark Mode Token Mapping

| Design Token / Role | CSS Custom Property | Light Mode | Dark Mode (`[data-theme="dark"]`) |
|---|---|---|---|
| **Page Canvas** | `--bg` | **`#F2F5F9`** | **`#101C2C`** |
| **Sidebar Gradient Base** | `--sidebar-bg` / `--sidebar-bg-start` → `-end` | **`#17365C`** → `#122B4A` | **`#11243B`** → `#0D1C2E` |
| **Primary Card / Form Surface** | `--surface` / `--white` | **`#FFFFFF`** | **`#172A43`** |
| **Elevated / Alt Surface** | `--surface-alt` / `--soft-mint` | **`#F2F5F9`** | **`#213A59`** |
| **Primary Accent** | `--primary` (hover `--primary-hover`) | **`#3478C8`** (`#2965AD`) | **`#75A8EB`** (`#8DB8F0`) |
| **Soft Tint / Highlight** | `--accent` / `--primary-soft` / `--pale-green` | **`#E4EDF8`** | **`#29466A`** |
| **Primary Text** | `--text` / `--dark-slate` | **`#29384B`** | **`#EDF3FA`** |
| **Muted / Soft Text** | `--text-muted` / `--text-soft` | `#4E5F75` / **`#68788D`** | `#C4D1E0` / **`#A9B8CA`** |
| **Institutional Gold Accent** | `--gold-accent` / `--brand-gold` | **`#D6AA62`** | **`#D6AA62`** |
| **Structural Borders** | `--border` / `--border-strong` | `#D7E1EE` / `#BDCCE0` | **`#29466A`** / `#375B87` |
| **Chart Grid / Tooltip** | `--chart-grid` / `--chart-tooltip-bg` | `#E4EDF8` / `#FFFFFF` | **`#29466A`** / `#213A59` |
| **Chart Sky Series (Dark)** | `ChartTheme.teal` (`UI.tsx`) | `#17365C` | **`#93C5FD`** *(high-contrast on `#172A43`)* |

### 3.2 WCAG Contrast & Accessibility Notes
- `#D6AA62` is restricted to dark surfaces (`#17365C`, `#11243B`, `#101C2C`) or badge/accent borders paired with dark ink (`#17365C` / `#101C2C`), avoiding low-contrast `#D6AA62` body text on `#FFFFFF`/`#F2F5F9`.
- Dark Mode `useChartTheme().teal` (`UI.tsx`) maps to **`#93C5FD`** instead of `#17365C` so bars/lines remain clearly legible against `#172A43` surfaces.
- Micro-contrast note: In Light Mode, secondary labels using `--text-soft` (`#68788D`) on `#F2F5F9` (~4.22:1) and `#3478C8` on `#E4EDF8` (~3.8:1) are preserved strictly where mandated by the requested palette tokens; primary body text (`#29384B` on `#FFFFFF`/`#F2F5F9`, >10:1) and Dark Mode text (`#EDF3FA`/`#A9B8CA` on `#101C2C`/`#172A43`) meet high-contrast readability.

---

## 4. Light/Dark Theme Changes

- **`frontend/index.html`:** Preserved the synchronous pre-hydration anti-flash `<script>` reading `localStorage.getItem('bfms-pacs-theme')` with optional `window.matchMedia('(prefers-color-scheme: dark)').matches` fallback, setting `data-theme="dark"` on `<html>` before first paint. Zero tokens, secrets, or credentials are stored in `localStorage` or `sessionStorage`.
- **`frontend/src/AppContext.tsx`:** `isDark` and `toggleTheme()` switch theme instantaneously without page reload, persisting only `'bfms-pacs-theme'` (`'light' | 'dark'`) in `localStorage`.
- **`frontend/src/styles.css`:** Updated `:root` and `[data-theme="dark"]` tokens, `.hero-banner`, `.login-brand-panel`, `.btn-primary`, `.nav-badge` (`#D6AA62` pill with `#17365C` ink), `.kpi-active`, `.profile-dropdown`, and `.toast` while preserving all responsive breakpoints (`1279px`, `1023px`, `860px`, `<= 767px`) and `@media (prefers-reduced-motion: reduce)`.
- **`frontend/src/components/UI.tsx`:** Updated `THEME_COLORS`, `CHART_TOOLTIP_STYLE`, and `useChartTheme()` so all Recharts `<CartesianGrid>`, `<XAxis>`, `<YAxis>`, `<Tooltip>`, `<Bar>`, `<Line>`, and `<Pie>` components react immediately to `isDark` changes without reload.
- **`frontend/src/layouts/Layout.tsx` & `RolePreviewPage.tsx`:** Removed hardcoded `#dceef0` (`Layout.tsx`) and `rgba(25, 125, 138, 0.2)` / `--emerald-accent` (`RolePreviewPage.tsx`), replacing them with CSS custom properties (`var(--sidebar-text)`, `var(--primary)`, `kpi-active`).

---

## 5. Operator Dashboard Implementation (`OPERATOR_PREVIEW`)

Implemented the complete provisional **Phase 4 A–M** Operator Dashboard (`frontend/src/features/dashboard/DashboardPage.tsx`, `frontend/src/layouts/Layout.tsx`, `frontend/src/data/demoData.ts`):

- **Provisional Status & Non-Role Safeguard:** `OPERATOR_PREVIEW` carries `isProvisional: true` (`[PROVISIONAL / PENDING APPROVAL]`), is **excluded** from `LOGIN_ROLE_OPTIONS` (`demoAuth.ts`) and rejected by `loadStoredSession()` (`AppContext.tsx`), never creates an 8th permanent SRS role, never bypasses `hasPerm` or `effectiveScope`, and labels all widgets `DEMO DATA`.
- **Pinned Scope (`demoData.ts`):** `type: 'DISTRICT'`, `district: 'Eastport'`, `society: 'North Valley Coop'`, `pacs: 'Greenfield PACS-101'`, `department: 'District Monitoring Cell'`, `departmentLevel: 'DISTRICT'`, `scopeBadge: 'Eastport · North Valley Coop · Greenfield PACS-101 · District Monitoring Cell [PROVISIONAL]'`.
- **Phase 4 A–M Coverage:**
  - **A. Sidebar (`Layout.tsx`):** `Central Governance` (`/admin`, `/role-preview`) is gated on `{isCentralAdmin && roleKey === 'CENTRAL_ADMIN' && (...)}`, and `OPERATOR_PREVIEW.allowedNav` omits `users`, `settings`, `audit-logs`, and `loans-banks` (`10` operational items only).
  - **B. Header & Profile Dropdown (`Layout.tsx`, `DashboardPage.tsx`, `AuthPages.tsx`):** Topbar `.profile-chip` opens an accessible dropdown (`aria-expanded`, `Escape`/outside-click close) showing `Operator Preview (Demo)`, `[PROVISIONAL / PENDING APPROVAL]`, assigned District/Society/PACS/Department scope, `Profile & Session Security`, `Change Password (Preview)` (`/profile/security#change-password`, focusing/highlighting the Change Password card), `Exit Preview → Central Admin`, and `Sign Out (Demo)`.
  - **C. 6 Consistent KPI Cards (`DashboardPage.tsx`):** Clickable scoped KPIs linked to dashboard sections: (1) `Pending Work Items`, (2) `Scoped Complaints`, (3) `Pending Files` (`PRM-01` dual-scope), (4) `Upload Batches (Fix)`, (5) `Daily Attendance` (`API N/A` — never `0`), (6) `PACS & Bank Mismatches` (zero auto-mutation).
  - **D. Permission-Gated Quick Actions:** Rendered via `hasPerm(...)` (`uploads:upload`, `uploads:reupload`, `complaints:assign`, `files:acknowledge`/`files:forward`, `assets:update`); omits `users:create`, `settings:configure`, `assets:dispose`, `pacs:change_status`, and `bank_accounts:reveal_sensitive`.
  - **E. My Pending Work Table:** Unified Eastport-scoped queue with text search, work-type filter, urgency filter (`ALL`, `OVERDUE`, `APPROACHING_DEADLINE`), multi-column sorting (`urgency`, `dueDate`, `type`, `status`), `PaginationBar`, `OVERDUE` (`c1`, `f1`) and `APPROACHING DEADLINE` (`c3`, `dueDate: '2026-12-30'`, `<= 3` days from `2026-12-28`) badges, plus mobile card views.
  - **F. Complaint Summary:** Scoped counts, pending solution reviews, and explicit **`Separation of Duties (Verifier != Submitter)`** notice.
  - **G. File Movement Summary (`PRM-01`):** Dual-scope breakdown separating `Originating in Scope` vs `Held / Assigned to Desk or Department`, with status counts and `/files` navigation.
  - **H. Upload Summary:** Scoped upload batches (`up1` Eastport `PARTIAL`, `up4` Greenfield PACS-101), row stats, uploader/timestamp history, and interactive **Correction & Re-upload Demo** modal (`handleSimulatedReupload` gated by `uploads:reupload`) appending a demo batch with `scanStatus: 'PENDING'` and logging `DEMO_CORRECTION_REUPLOAD_QUEUED`.
  - **I. Attendance Summary:** Explicitly displays **`Awaiting Attendance Data (API N/A)`** (`[UQ-07]`) for unavailable/missing units, **never shows `0`** when unavailable, and invents zero API sync buttons, endpoints, or credentials.
  - **J. PACS & Bank Summary:** Displays masked accounts (`XXXX-XXXX-4821`, `XXXX-XXXX-7104`) and Eastport PACS/Bank comparison rows (`MATCHED` / `MISMATCH`) with explicit banner confirming comparison **never mutates** PACS or bank account statuses.
  - **K. Asset Summary:** Scoped Active/Allocated/Transferred/Damaged summary with explicit **`Disposal Separated (CNF-04)`** notice (`hasPerm('assets:dispose') = false`).
  - **L. Scoped Notifications:** Filtered by `effectiveScope` + `canAccessNav` (`2 unread`: `n2` and `n3`; `n1` Westridge excluded) matching the header `.notif-dot` and sidebar `.nav-badge` (`2`).
  - **M. Operator Reports (Simulated Scope-Aware):** Interactive `#op-report-type` & `#op-report-range` controls computing scoped preview counts and simulated export notification (`Zero backend export`).

---

## 6. Module-Specific Changes

All 14 operational modules and supporting pages were wired to `effectiveScope`, `filterRecordsByScope`, and `canAccessRecord` (`frontend/src/utils/rbac.ts`), with zero hardcoded Teal/Emerald colors:

- **Protected `?record=<id>` Lookup (`UsersPage.tsx`, `ComplaintsPage.tsx`, `PacsBankPage.tsx`, `AssetsPage.tsx`, `FilesPage.tsx`):**
  - Unknown IDs render `<NotFoundPage />` (`404`).
  - Existing records outside `effectiveScope` render `<ForbiddenPage />` (`403`), append a deduplicated `DEMO_UNAUTHORIZED_RECORD` entry to `auditLogs` via a `useEffect` placed **before** conditional returns (preserving React Hook order), and gate modal auto-open `useEffect`s on `Boolean(matchedRecord && isRecordAuthorized)` so out-of-scope records never leak into modal state.
- **Scoped Operational Views & Domain Invariants:**
  - `ComplaintsPage.tsx`: Scopes complaints list, charts, KPIs, and Create modal master dropdowns (`scopedMasterPacs`, `scopedMasterDistricts`) to `effectiveScope`; preserves `409 Conflict` test.
  - `SolutionsPage.tsx`: Filters solutions by scoped complaints and enforces `canVerifySolution(session?.fullName, selected.officer)` (`Verifier != Submitter`) in `isSameOfficerViolation` + `handleDecision`.
  - `UploadsPage.tsx`: Maps `jurisdiction` via `DEMO_PACS`/`DEMO_SOCIETIES` to scope batches/rows and preserves `423 Locked` (`PENDING → SCANNING → CLEAN`) and `Status 0` offline simulation.
  - `AttendancePage.tsx`: Scopes attendance rows and district comparison charts to `effectiveScope`, preserving `Unavailable` / `API N/A` (`!== 0`).
  - `PacsBankPage.tsx`: Scopes comparison rows and district charts; preserves manual verification only (zero auto-mutation of `pacsStatus`/`bankStatus`) and `[UQ-08]` fallback modal.
  - `LoansBanksPage.tsx`: Enforces `PRM-04` (`ownerType` non-null scoping) via `filterRecordsByScope`; masks all account numbers (`XXXX-XXXX-NNNN`); preserves `[UQ-10]` reveal audit notice.
  - `AssetsPage.tsx`: Scopes asset inventory, KPIs, and charts; preserves isolated `assets:dispose` (`CNF-04`) modal.
  - `FilesPage.tsx`: Enforces `PRM-01` dual-scope (`origin` OR `currentHolder` / `currentDepartment` / `movements` participant) and `423` scan-pending attachment states.
  - `NotificationsPage.tsx` & `AppContext.tsx`: Align `unreadCount` and `/notifications` filtering across `effectiveScope`, `PRM-06` (`SELF`), `ECOURSE_USER` isolation, and scoped complaint/upload/file references (`OPERATOR_PREVIEW` shows `2` unread everywhere).
  - `ReportsPage.tsx`: Scopes report rows, district/PACS selectors, and `ExportJob` history (`scopedJobs`) to `effectiveScope`.
  - `UsersPage.tsx`: Scopes directory, KPIs, and charts; preserves `UI-USR-03` Deactivation & Handover modal and `SEC-10` notice.
  - `SettingsPages.tsx`: Preserves separated `pacs:update_profile` vs `pacs:change_status` (`PRM-05`), `System Config` confirmation + `409` test, `Departments` (`REQ-01`), and read-only `AuditLogsPage` (`SEC-02`).
  - `AdminControlCenterPage.tsx`, `RolePreviewPage.tsx`, `AuthPages.tsx`, `SystemStatePages.tsx`: Aligned to institutional Light/Dark tokens and `#change-password` navigation focus.

---

## 7. Role and Permission Changes

- **Seven SRS Roles Preserved + Provisional Preview:** `CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER`, and `OTHER_USER` retain their SRS definitions and pending `[UQ-01]`/`[UQ-02]` tags; `OPERATOR_PREVIEW` remains strictly provisional (`isProvisional: true`).
- **Explicit `DataScope` Model (`types/index.ts`, `demoData.ts`):**
  - Added `DataScopeType` (`ALL`, `SOCIETY`, `DISTRICT`, `PACS`, `DEPARTMENT`, `COURSE_ONLY`, `SELF`, `CUSTOM`), `DataScope`, `ScopedResource`, and `ScopeEvaluationResult`.
  - `OTHER_USER` pinned to non-empty `CUSTOM` scope (`districtIds: ['Riverdale']`, `department: 'Asset Management Cell'`, `userFullName: 'Vikram Rao (Demo)'`, `loginId: 'asset.clerk'`) preserving `a4`/`f2` access while empty `CUSTOM` allow-lists fail closed.
  - `ECOURSE_USER` pinned to `COURSE_ONLY` (`assignedCourseIds: ['COURSE-PACS-101']`) with `permissions: []` and zero access to operational PACS modules.
- **Session & Preview Isolation:** `loadStoredSession()` (`AppContext.tsx`) rejects `'OPERATOR_PREVIEW'` if injected into `sessionStorage`; `canPreviewRole(sessionRoleKey)` restricts preview switching exclusively to `CENTRAL_ADMIN`; `canEscalateOwnRole()` always returns `false`.

---

## 8. Security Requirement-to-Code Matrix (`06-Security-Architecture.md` Sections A–H)

> **Classification Key:** `Implemented and verified` | `Partially implemented` | `Not implemented` | `Backend-dependent` | `Pending stakeholder approval`

| Section | Requirement (`06-Security-Architecture.md`) | Classification | Exact Code / Test Evidence | Notes |
|---|---|---|---|---|
| **A. Auth & Password (§1)** | Argon2id password hashing (`memoryCost: 65536`, `timeCost: 3`) | `Backend-dependent` | `backend/README.md`; `demoAuth.ts:130-186` (demo fixture only) | Zero backend code in prototype. |
| **A. Auth & Password (§1)** | Password complexity (10+ chars, mixed case, digit, symbol) & last-5 history | `Partially implemented` | `AuthPages.tsx:446-467,561-655` | UI validation active; `passwordHistory` is `Backend-dependent`. |
| **A. Auth & Password (§1)** | Dual-key `(loginId, IP)` brute-force lockout & generic copy | `Partially implemented` | `demoAuth.ts:151-156` (`INVALID_CREDENTIALS`), `AuthPages.tsx:403` | Server rate-limiting/lockout (`SEC-06`) is `Backend-dependent`. |
| **A. Auth & Password (§1)** | Single-use 256-bit reset tokens (`FR-077`) & `SEC-10` setup links | `Backend-dependent` | `AuthPages.tsx:390-496`, `UsersPage.tsx:220,247,639` | Token hashing & Email/SMS (`UQ-09`) require backend. |
| **A. Auth & Password (§1)** | Role Selection at `/login` (`[PROPOSED UX]`, validates ID + PW + Role) | `Pending stakeholder approval` | `demoAuth.ts:130-186`, `AuthPages.tsx:207-230` | Verified in browser; labeled `[PROPOSED UX — PENDING APPROVAL]`. |
| **B. Session Mgmt (§2)** | Memory JWT + `HttpOnly`/`Secure`/`SameSite=Strict` rotating refresh cookie | `Backend-dependent` | `AppContext.tsx:49-69` (`sessionStorage` stores non-secret metadata only) | `challenger.test.ts` verifies zero secret/token keys in storage. |
| **B. Session Mgmt (§2)** | `tokenVersion` revocation & inactivity timeout (`FR-085`) | `Partially implemented` | `AppContext.tsx:327-353`, `AuthPages.tsx:555-680`, `SettingsPages.tsx:148` | Server-side `sessions` & `tokenVersion` check are `Backend-dependent`. |
| **B. Session Mgmt (§2)** | Logout & open-redirect-safe `returnUrl` post-expiry redirect | `Implemented and verified` | `AppContext.tsx:300-325`, `errorHandler.ts:26-44`, `SystemStatePages.tsx:254-301` | Tested in `errorHandler.test.ts`, `challenger.test.ts`, and Chrome CDP. |
| **C. CSRF (§2, `SEC-05`)** | `SameSite=Strict` + double-submit `X-CSRF-Token` (`GET /auth/csrf`) | `Backend-dependent` | `docs/10` §2.1; `frontend/src/services/README.md` | No Express cookie endpoints in prototype. |
| **D. RBAC & Org Scope (§3)** | Server-side middleware (`authenticate -> checkTokenVersion -> requirePermission -> applyDataScope`) | `Backend-dependent` | `backend/README.md`; `App.tsx:76-102` (`<ProtectedShell>` UI guard) | Explicitly disclosed as UI demo only, not backend security. |
| **D. RBAC & Org Scope (§3)** | Centralized `hasPermission` + default-deny (`CUSTOM`/`COURSE_ONLY` empty allow-lists fail closed) | `Implemented and verified` | `rbac.ts:81-155` (`isScopeEmpty`, `hasPermission`, `canAccessNav`), `AppContext.tsx:194-205` | Verified by `rbac.test.ts` & `challenger.test.ts` (`20/20` pass). |
| **D. RBAC & Org Scope (§3)** | Current-role sidebar filtering & `OPERATOR_PREVIEW` admin omission | `Implemented and verified` | `Layout.tsx:293-358` (`isCentralAdmin && roleKey === 'CENTRAL_ADMIN'`), `rbac.ts:137-155` | Verified in Chrome CDP (`OPERATOR_PREVIEW` omits `/admin`, `/role-preview`, `/users`, `/settings`, `/audit-logs`). |
| **D. RBAC & Org Scope (§3)** | Organizational scope isolation (`District`, `Society`, `PACS`, `Department`, `e-Course`) & protected `?record=` navigation | `Implemented and verified` | `rbac.ts:219-372`, `AppContext.tsx:199-205`, M3b `?record=` `403`/`404` guards | Verified by `rbac.test.ts`, `challenger.test.ts`, and Chrome CDP (`/complaints?record=c2` → `403`). |
| **D. RBAC & Org Scope (§3)** | File Movement Dual-Scope (`PRM-01`) & `bank_accounts` `ownerType` (`PRM-04`) | `Implemented and verified` | `rbac.ts:276-349`, `FilesPage.tsx`, `LoansBanksPage.tsx`, `DashboardPage.tsx` | Exact canonical `currentHolder` matching; verified in `rbac.test.ts` & `challenger.test.ts`. |
| **D. RBAC & Org Scope (§3)** | Central Admin Read-Only Role Preview & no self-role escalation | `Implemented and verified` | `AppContext.tsx:180-183,248-262`, `App.tsx:90-92`, `rbac.ts:395-409` | Verified by `rbac.test.ts` (`canPreviewRole`, `canEscalateOwnRole`). |
| **D. RBAC & Org Scope (§3)** | `Verifier != Submitter`, `assets:dispose` isolation (`CNF-04`), `pacs:update_profile` vs `change_status` (`PRM-05`), no auto-mutation on PACS/Bank compare | `Implemented and verified` | `rbac.ts:382-390`, `SolutionsPage.tsx`, `AssetsPage.tsx`, `SettingsPages.tsx`, `PacsBankPage.tsx`, `DashboardPage.tsx` | Verified in `rbac.test.ts`, `challenger.test.ts`, and Chrome CDP. |
| **D. RBAC & Org Scope (§3)** | CEO/DRC jurisdiction (`UQ-01`), e-Course scope (`UQ-02`), SA PACS/asset grants | `Pending stakeholder approval` | `demoData.ts:68-85,137-155`, `RolePreviewPage.tsx`, `SettingsPages.tsx` | Preserved with `[PENDING APPROVAL]` tags. |
| **E. Input, Upload & Export (§4)** | Strict Zod validation, NoSQL `$`/`.` rejection, `ObjectId` casting, CSP headers | `Backend-dependent` | `errorHandler.ts` (`extractFieldErrors`), `<FieldError>` in forms | Server-side schema/NoSQL checks require Express backend. |
| **E. Input, Upload & Export (§4)** | Inline `<FieldError>` validation & `423` scan-pending states (`PENDING → SCANNING → CLEAN`) | `Implemented and verified` | `UI.tsx`, `UploadsPage.tsx`, `FilesPage.tsx`, `SystemStatePages.tsx` | Zero real file uploads; interactive `423` verified in Chrome CDP. |
| **E. Input, Upload & Export (§4)** | Magic-byte/ZIP-bomb guards (`SEC-08`), private S3 (`ADR-03`), `CLEAN` download gate (`SEC-03`), export redaction & CSV neutralization (`SEC-04`) | `Backend-dependent` | `UploadsPage.tsx`, `ReportsPage.tsx` (simulated queues) | Server-side worker, S3 signed URLs, and redaction are pending. |
| **E. Input, Upload & Export (§4)** | XSS prevention (zero `dangerouslySetInnerHTML`) | `Implemented and verified` | Entire `frontend/src/` | Verified programmatically in `challenger.test.ts` (`0` occurrences). |
| **F. Sensitive Bank Data (§5)** | AES-256-GCM + 12-byte IV + AAD + HMAC blind index + backup key custody (`SEC-01`) | `Backend-dependent` | `LoansBanksPage.tsx`, `AdminControlCenterPage.tsx` | Marked `PLANNED` / `PROD TARGET`. |
| **F. Sensitive Bank Data (§5)** | Masked bank display (`XXXX-XXXX-NNNN`) & zero unmasked/real numbers | `Implemented and verified` | `demoData.ts`, `LoansBanksPage.tsx`, `PacsBankPage.tsx`, `DashboardPage.tsx` | Verified by `errorHandler.test.ts` and Chrome CDP. |
| **F. Sensitive Bank Data (§5)** | Audited reveal (`bank_accounts:reveal_sensitive` + reason + MFA) | `Pending stakeholder approval` | `LoansBanksPage.tsx:197-222` (`DENIED` pending `UQ-10`) | Preserved `[UQ-10]` gating. |
| **G. Audit Logging (§6)** | Custom Atlas append-only DB role (`find` + `insert` only — `SEC-02`) | `Backend-dependent` | `SettingsPages.tsx:1277-1280`, `AdminControlCenterPage.tsx:39` | Atlas DB not connected. |
| **G. Audit Logging (§6)** | Local read-only demo audit trail (auth, route denial, record denial, config/dispose/reveal/status) | `Implemented and verified` | `AppContext.tsx`, `App.tsx`, M3b `?record=` `DEMO_UNAUTHORIZED_RECORD`, `SettingsPages.tsx:1188` | Verified in Chrome CDP & read-only modal inspector. |
| **H. Infra & Testing (§7)** | TLS 1.2/1.3, HSTS, CORS allowlist, Atlas VPC peering, DR drills, SAST, OWASP ZAP, pen-test | `Backend-dependent` | `docs/06-Security-Architecture.md` §7 | Production infrastructure not provisioned. |
| **H. Infra & Testing (§7)** | Automated negative RBAC & organizational-scope test suite | `Implemented and verified` | `frontend/tests/rbac.test.ts`, `tests/errorHandler.test.ts`, `tests/challenger.test.ts` | **`20/20` tests pass** via `npm --prefix frontend test`. |

---

## 9. Frontend Controls Actually Implemented

> **Important Security Disclosure:** Frontend route guards, scope filters, and confirmation modals are **UX demonstration controls only** and **never** constitute real backend authentication or authorization security. Production security requires server-side enforcement in Express + MongoDB Atlas (`docs/06`).

1. **Protected Route Wrappers (`App.tsx` `<ProtectedShell>`):** Checks active session, `canPreviewRole` (`CENTRAL_ADMIN` only), `canAccessNav`, and `hasPermission` against `session.roleKey` (ignoring URL query parameters and UI preview state), logging `DEMO_UNAUTHORIZED_ROUTE` and rendering `403` without terminating the session.
2. **Centralized `hasPermission` & Fail-Closed Scopes (`utils/rbac.ts`):** `isScopeEmpty`, `hasPermission`, `canAccessNav`, `evaluateDataScope`, and `filterRecordsByScope` fail closed when `permissions` are empty or `CUSTOM`/`COURSE_ONLY` allow-lists are empty/whitespace-only (`SCOPE_EMPTY_DENIED`).
3. **Current-Role Menu Filtering (`Layout.tsx`):** Filters all 5 operational groups by `role.allowedNav` and restricts `Central Governance` strictly to `isCentralAdmin && roleKey === 'CENTRAL_ADMIN'`.
4. **Organizational Scope Badges & Protected Record Navigation (`?record=`):** Scope chips in header/hero/cards plus cross-scope `403` vs missing `404` checks on `?record=` deep-links (logging `DEMO_UNAUTHORIZED_RECORD` and keeping unauthorized records out of modal state).
5. **Read-Only Central Admin Role Preview & Anti-Escalation:** Only `CENTRAL_ADMIN` can enter `/role-preview`; `loadStoredSession()` rejects `'OPERATOR_PREVIEW'`; `canEscalateOwnRole()` returns `false`.
6. **System Error & Recovery States (`SystemStatePages.tsx`, `ErrorBoundary.tsx`, `errorHandler.ts`):** `0` (Offline), `401` / Session Expired (clears `sessionStorage` + validates `returnUrl` against open-redirect/loop attacks), `403`, `404`, `409` Optimistic Concurrency Conflict, `423` Scan Pending, and `500` `ErrorBoundary` (no stack trace exposure).
7. **Input Validation, Masked Bank Data & Audit History:** `<FieldError>` inline validation, `PENDING → SCANNING → CLEAN` scan-pending demo states (no real uploads), `XXXX-XXXX-NNNN` masked bank display (`bank_accounts:reveal_sensitive` pending `UQ-10`), local read-only audit log history, and explicit review-only banners across login, topbar, admin center, and `OPERATOR_PREVIEW`.

---

## 10. Backend Controls Still Pending

All server-side controls in `docs/06-Security-Architecture.md` remain **not implemented** (`backend/` contains `README.md` only) until stakeholder approvals (`ADR-01`, `ADR-02`, `UQ-01`–`UQ-13`) and Bucket 2 pre-coding items (`docs/10`) are signed off:

- Argon2id password hashing, `passwordHistory` (last 5), `SEC-06` `(loginId, IP)` lockout, and `SEC-10` single-use setup tokens.
- Short-lived JWT verification + `users.tokenVersion` check + rotating opaque `HttpOnly`/`Secure`/`SameSite=Strict` refresh tokens in MongoDB `sessions`.
- Double-submit CSRF (`GET /api/v1/auth/csrf`, `X-CSRF-Token`, `Origin` verification).
- Mandatory Express middleware chain (`authenticate → checkTokenVersion → requirePermission → applyDataScope`).
- Zod schema stripping, NoSQL `$`/`.` injection rejection, `ObjectId` casting, magic-byte/ZIP-bomb/XXE upload sandboxing (`SEC-08`), private S3 storage (`ADR-03`), `scanStatus === 'CLEAN'` download gate (`SEC-03`), and allow-listed export redaction/CSV formula neutralization (`SEC-04`).
- Application-layer AES-256-GCM + 12-byte IV + AAD + HMAC-SHA256 blind-index bank encryption (`SEC-01`) with separate backup key custody.
- Custom MongoDB Atlas append-only database role (`find` + `insert` only on `audit_logs` and history collections — `SEC-02`).
- TLS 1.2/1.3, HSTS, CORS allowlist, Atlas VPC peering, SAST, OWASP ZAP DAST, and penetration testing.

---

## 11. Tests Actually Executed

Executed on the final codebase (`d:\PC\Blogs\pacs\frontend`) with zero extra npm dependencies using Node.js `v26.7.0`:

| Check / Suite | Command | Exit Code | Executed Result |
|---|---|---:|---|
| **TypeScript Typecheck** | `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` (`tsc --noEmit`) | `0` | **PASS** — `0` errors |
| **Automated Test Runner** | `npm --prefix d:\PC\Blogs\pacs\frontend test` (`node --test tests/*.test.ts`) | `0` | **PASS** — **`20 / 20` tests passing across `3` suites** (`255.81ms`) |
| ↳ `tests/rbac.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **7 / 7 passed** — District A vs B, PACS A vs B, Society A vs B + `PRM-04`, e-Course isolation, fail-closed empty `CUSTOM`/`COURSE_ONLY`, `PRM-01` dual-scope files, `Verifier != Submitter`, preview/escalation locks, `OPERATOR_PREVIEW` boundaries |
| ↳ `tests/errorHandler.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **3 / 3 passed** — `validateSafeReturnUrl` open-redirect/loop rejection, `mapHttpStatusToAppError` (`0`–`503`) / `isNetworkError` / `extractFieldErrors`, fixture & bank-masking integrity |
| ↳ `tests/challenger.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **10 / 10 passed** — Adversarial whitespace/demo-only/null scopes, substring `currentHolder` spoof prevention, `PRM-04` `SOCIETY` vs `PACS` isolation, case/whitespace `Verifier != Submitter` check, mixed-case/encoded `validateSafeReturnUrl` bypass probes, `OPERATOR_PREVIEW` dataset coverage, zero legacy Teal/Emerald hexes, zero `dangerouslySetInnerHTML`, zero storage secrets |

---

## 12. Build Results

| Command | Exit Code | Verified Output |
|---|---:|---|
| `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` | `0` | Clean pass (`0` TypeScript errors) |
| `npm --prefix d:\PC\Blogs\pacs\frontend run build` | `0` | `2021 modules transformed`, `dist/index.html` `1.27 kB`, `dist/assets/index-DZ59Uu8k.css` `31.12 kB`, `dist/assets/index--Y3y-dkW.js` `1,096.57 kB`, built in `8.10s` *(standard Vite `>500 kB` single-bundle chunk advisory noted)* |

---

## 13. Visual Browser Verification

Executed via Headless Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`, `--headless=new --no-sandbox`, `1440x900`) over Chrome DevTools Protocol against the production build (`vite preview --host 127.0.0.1 --port 4174 --strictPort`), recording **`0` uncaught page exceptions** and **`0` console errors**:

1. **`/login` Light Mode, Dark Mode, Storage Hygiene & Anti-Flash Reload:**
   - Light Mode verified `body` `rgb(242, 245, 249)` (`#F2F5F9`), `color` `rgb(41, 56, 75)` (`#29384B`), `.login-form-panel` `rgb(255, 255, 255)` (`#FFFFFF`), `.btn-primary` `#3478C8`, `localStorageKeys: []`, `sessionStorageKeys: []`.
   - Dark Mode toggle verified `data-theme="dark"`, `body` `rgb(16, 28, 44)` (`#101C2C`), `color` `rgb(237, 243, 250)` (`#EDF3FA`), `.login-form-panel` `rgb(23, 42, 67)` (`#172A43`), `.btn-primary` `#75A8EB`, `localStorageKeys: ["bfms-pacs-theme"]`.
   - Full page reload in Dark Mode preserved `data-theme="dark"` and `rgb(16, 28, 44)` immediately with zero flash.
2. **No-Reload Theme Switching & Recharts Reactivity (`CENTRAL_ADMIN`):**
   - Toggled Light ↔ Dark on `/dashboard` without reload (`window.__gate1NavMarker === "ALIVE"`): sidebar transitioned `#17365C` → `#11243B`, `.card` `#FFFFFF` → `#172A43`, and all `12` Recharts SVGs updated grid strokes reactively from `rgb(228, 237, 248)` (`#E4EDF8`) to `rgb(41, 70, 106)` (`#29466A`).
3. **`OPERATOR_PREVIEW` Phase 4 A–M Walkthrough & Scoped Notification Parity:**
   - Verified `[PROVISIONAL / PENDING APPROVAL]` & `DEMO DATA` badges, `10`-item sidebar omitting `/users`, `/settings`, `/audit-logs`, `/admin`, `/role-preview`, `/loan-types`, and `/bank-accounts`.
   - Verified Profile Dropdown opening with `[PROVISIONAL / PENDING APPROVAL]`, Eastport scope, and `Change Password (Preview)` link.
   - Verified `6` KPI cards, `API N/A` / `Awaiting Attendance Data` (never `0`), `OVERDUE` & `APPROACHING DEADLINE` badges in My Pending Work, masked bank accounts (`XXXX-XXXX-\d{4}`) + non-mutation notice, `Verifier != Submitter` notice, `Disposal Separated (CNF-04)` notice, and interactive Operator Reports selector (`#op-report-type`).
   - Verified exact notification unread parity (`2` in header bell `.notif-dot`, `2` in sidebar `/notifications` `.nav-badge`, `2 unread` in Dashboard card, and `2` matching Eastport alerts on `/notifications` with Westridge `n1` excluded).
4. **All 7 SRS Roles, `/admin`, All 14 Operational Modules & Error/Cross-Scope States:**
   - Verified `/admin` (`5` cards, `4` Recharts SVGs) and all 7 SRS role dashboards in Light & Dark modes.
   - Verified all 15 routes (`/dashboard` + all 14 operational modules including `/loan-types` and `/bank-accounts`) in both Light Mode and Dark Mode with active Recharts SVGs (`3`–`12` per route).
   - Verified `/states/401`, `/403`, `/404`, `/session-expired`, interactive `409 Conflict` (`/complaints?record=c1`), interactive `423 Locked` (`/uploads`), and `DISTRICT_USER` (`du.eastport`) cross-scope `/complaints?record=c2` (`Westridge`) → `403` Access Denied without leaking Westridge details vs `/complaints?record=nonexistent` → `404`.

---

## 14. Unresolved Approvals (Preserved Untouched)

All pending governance decisions and external dependencies from `docs/00`–`16` and `CLAUDE.md` remain intentionally unresolved:

- **`ADR-01` (`UQ-03`):** MongoDB Atlas vs. SRS §6 normalized relational database (zero MongoDB Atlas connections added).
- **`ADR-02` (`UQ-12`):** Production Atlas tier, scale targets, retention, RPO/RTO.
- **`ADR-03`–`ADR-06`:** Private S3 object storage, MongoDB job worker, e-Course deferral, dormant Razorpay boundary (zero Razorpay SDK, keys, routes, or payment UI).
- **`UQ-01`:** Exact CEO/DRC jurisdiction, reporting lines, Audit Log access, and file approve/close grants.
- **`UQ-02`:** Formal e-Course module requirements.
- **`UQ-04`–`UQ-06`:** SLA thresholds, complaint escalation hierarchy, and Excel/CSV upload templates.
- **`UQ-07`–`UQ-09`:** External Attendance API docs/credentials, Bank Data API vs. manual import fallback, and Email/SMS providers.
- **`UQ-10`:** Roles authorized for `bank_accounts:reveal_sensitive` and step-up MFA policy.
- **`UQ-11` & `UQ-13`:** Authoritative master data and official PDF/Excel report layouts/financial year rules.
- **Proposed Prototype UX Items:** `[PROVISIONAL / PENDING APPROVAL]` `OPERATOR_PREVIEW` role mapping (`Dashboard Solution.docx` and Operator wireframe image remain absent from repository) and `[PROPOSED UX]` `/login` role selection dropdown.

---

## 15. Remaining Security Risks

1. **Client-Side Prototype Boundary:** Authentication (`demoAuth.ts`), `sessionStorage` metadata, in-memory state (`AppContext.tsx`), and React route/scope checks can be bypassed by inspecting browser memory or modifying client state; production security depends entirely on implementing the Express + MongoDB Atlas backend (`docs/06`).
2. **Backend & Data Controls Not Yet Built:** Argon2id hashing, rotating `HttpOnly` refresh cookies, CSRF protection, server-side `requirePermission`/`applyDataScope`, AES-256-GCM bank encryption, antivirus attachment scanning, and immutable Atlas `audit_logs` do not exist yet.
3. **DEV-Only Simulation Routes:** `/500`, `/conflict`, `/locked`, and `/network-error` are gated behind `devToolsEnabled` (`false` in production builds unless `VITE_ENABLE_DEV_TOOLS === 'true'` or `?devTools=1` in `DEV`); production deployments must keep `VITE_ENABLE_DEV_TOOLS` unset.
4. **Light-Mode Micro-Contrast Trade-off:** Strict adherence to `#68788D` on `#F2F5F9` (~4.22:1) and `#3478C8` on `#E4EDF8` (~3.8:1) for muted labels/chips sits slightly below 4.5:1 WCAG AA normal-text ratio; darken muted label foregrounds or reserve `#68788D` for `#FFFFFF` surfaces (~4.55:1) during production accessibility sign-off if required.
5. **Unresolved Stakeholder Policies:** Ambiguities around `CEO_DRC` permissions (`UQ-01`), bank unmasking MFA (`UQ-10`), and `OPERATOR_PREVIEW` mapping must be formally approved before backend RBAC seed generation.

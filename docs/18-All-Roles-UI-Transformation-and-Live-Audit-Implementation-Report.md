# BFMS PACS — All-Roles Enterprise UI/UX Transformation & Live Audit Logs Implementation Report

**Date:** 2026-12-30  
**Git Branch:** `feature/review-only-ui-prototype` *(base commit `df80d38` with preserved uncommitted baselines `docs/15`, `docs/16`, `docs/17`, and M1–M5 implementation changes)*  
**Frontend Workspace:** `d:\PC\Blogs\pacs\frontend\`  
**Backend Workspace:** `d:\PC\Blogs\pacs\backend\` (`README.md` only — zero backend server, database, or authentication API)  
**Prototype Status:** **REVIEW-ONLY UI/UX PROTOTYPE — DEMO DATA ONLY (NOT APPROVED FOR PRODUCTION DEPLOYMENT)**

---

## 1. Executive Summary & Scope Boundary

This report documents the completed enterprise UI/UX transformation across every accessible screen for all **seven official BFMS PACS SRS roles** plus the provisional `OPERATOR_PREVIEW` layout, alongside the replacement of static audit sample rows with a **genuinely live, redacted, prototype-local Audit Logs stream** driven by real frontend authentication and authorization events.

### 1.1 Scope & Repository Boundaries
- **Frontend-Only Prototype Scope:** All implementation work resides exclusively in `d:\PC\Blogs\pacs\frontend\` (React `18.3.1`, TypeScript `5.7.2`, Vite `6.0.5`, React Router `6.28.1`, Recharts `2.15.0`, Lucide React `0.468.0`).
- **Backend Boundary (`backend/`):** `d:\PC\Blogs\pacs\backend\` contains `README.md` (`5,146` bytes) only, with zero Express routes, MongoDB Atlas connections, or server-side authentication endpoints (preserving `CLAUDE.md` rule 1).
- **Dormant Payment Boundary:** Zero Razorpay SDKs, API keys, checkout routes, or payment UI exist anywhere in the codebase (`ADR-06`).
- **Git & Historical Work Preservation:** Branch `feature/review-only-ui-prototype` (`df80d38`) and all pre-existing uncommitted documentation and baseline changes — including `docs/15-Current-Project-Understanding-and-Handover.md`, `docs/16-Navigation-Page-Redesign-and-Error-Handling-Report.md`, and `docs/17-Operator-Dashboard-and-Security-Implementation-Report.md` — were preserved without destructive Git operations (`reset`, `checkout --`, `rebase`, `clean`, or `push --force`).

### 1.2 Key Outcomes Delivered
1. **Enterprise Design System Alignment (Light & Dark Modes):** Synchronized `frontend/src/styles.css` and `frontend/src/components/UI.tsx` (`THEME_COLORS`, `useChartTheme()`, `statusVariant()`) to the institutional Light (`#F2F5F9` / `#17365C` / `#3478C8`) and Dark (`#101C2C` / `#11243B` / `#75A8EB`) palette tokens, added semantic Grey (`neutral`) tokens for unavailable/inactive states, introduced unified slide-over `<DetailDrawer>`, `<LiveStatusBadge>`, `<SortableTh>`, and `<DemoDataBanner>` primitives, and resolved `1024px` and `768px` responsive breakpoints.
2. **Role-Tailored Workspaces Across All 7 Official SRS Roles + Provisional Preview:** Replaced the shared generic dashboard block in `DashboardPage.tsx` with dedicated workspaces for `CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER`, and `OTHER_USER`, while preserving provisional `OPERATOR_PREVIEW` (Phase 4 A–M) without elevating it into an 8th official role.
3. **Domain-Specific Module Redesigns & Global Scoped Header:** Added Global Scoped Search (`Doc 03 §1`), Reporting Period (`FR-084`), and Session Timeout header pills in `Layout.tsx`, and upgraded all operational modules to domain-appropriate layouts with `<DetailDrawer>` inspection panels, `<SortableTh>` sorting, KPI click-to-filter, chart drill-downs, consistent cross-widget counts, and visible Demo Data disclaimers.
4. **Live, Redacted Prototype-Local Audit Logs (`auditService.ts` + `AuditLogsPage.tsx`):** Removed all hardcoded sample rows (`DEMO_AUDIT_LOGS = []`), eliminated init/page-open emissions, wired real `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT` (emitted prior to clearing session state), 15-minute persisted `ACCOUNT_LOCKED` (after 5 failures), real inactivity + post-reload `SESSION_EXPIRED`, StrictMode-deduplicated `ACCESS_DENIED`, verified `PASSWORD_CHANGE`, target-tracked `PASSWORD_RESET`, and `PREVIEW_ENTER`/`PREVIEW_EXIT` events through a `docs/06`-aligned `AuditLogRepository` boundary with secret and bank-account redaction.

---

## 2. Audited Role & Page Inventory

### 2.1 Roles Audited (7 Official SRS Roles + 1 Provisional Preview)

| Role Key | Official SRS Status | Scope Type | Pinned Prototype Identity / Scope | Governance & Approval Tag |
|---|---|---|---|---|
| `CENTRAL_ADMIN` | Official SRS Role #1 | `ALL` | `admin.demo` · Global Scope (All Districts) | Full authorized admin controls + read-only Audit Logs |
| `SOCIETY_ADMIN` | Official SRS Role #2 | `SOCIETY` | `sa.northvalley` · `North Valley Coop` (`Eastport`) | Society & linked PACS only; zero global config/audit |
| `CEO_DRC` | Official SRS Role #3 | `DISTRICT` | `ceo.demo` · `Eastport` Jurisdiction | `[PENDING UQ-01]` scope & Audit Log access withheld |
| `DISTRICT_USER` | Official SRS Role #4 | `DISTRICT` | `du.eastport` · `Eastport` (`District Monitoring Cell`) | District-scoped ops; no user management or global settings |
| `PACS_USER` | Official SRS Role #5 | `PACS` | `pacs.101` · `Greenfield PACS-101` | Strict single-PACS isolation; zero other-PACS data |
| `ECOURSE_USER` | Official SRS Role #6 | `COURSE_ONLY` | `ecourse.01` · `COURSE-PACS-101` | `[PENDING UQ-02]` course-only shell; zero operational data |
| `OTHER_USER` | Official SRS Role #7 | `CUSTOM` | `asset.clerk` · `Riverdale` (`Asset Management Cell`) | Fail-closed when allow-list or permissions are empty |
| `OPERATOR_PREVIEW` | **Provisional Preview** *(NOT a permanent role)* | `DISTRICT` | `Eastport · North Valley Coop · Greenfield PACS-101 · District Monitoring Cell` | `[PROVISIONAL / PENDING APPROVAL]`; excluded from `/login` and `loadStoredSession()` |

### 2.2 Complete Route Accessibility Matrix

| Route | Component | Route Guard (`App.tsx`) | `CENTRAL_ADMIN` | `SOCIETY_ADMIN` | `CEO_DRC` `[UQ-01]` | `DISTRICT_USER` | `PACS_USER` | `ECOURSE_USER` `[UQ-02]` | `OTHER_USER` (`CUSTOM`) | `OPERATOR_PREVIEW` *(Provisional)* |
|---|---|---|---|---|---|---|---|---|---|---|
| `/login`, `/forgot-password`, `/reset-password` | `AuthPages.tsx` | Public | Public | Public | Public | Public | Public | Public | Public | Excluded from `/login` dropdown |
| `/` | `RootRedirect` | Auth check | `/dashboard` or `/login` | `/dashboard` or `/login` | `/dashboard` or `/login` | `/dashboard` or `/login` | `/dashboard` or `/login` | `/dashboard` or `/login` | `/dashboard` or `/login` | N/A |
| `/dashboard` | `DashboardPage.tsx` | `navKey="dashboard"` | Global Executive | Society Workspace | Jurisdiction Oversight | District Monitoring | Single-PACS Desk | Course Shell (`UQ-02`) | Assets & Files Grid | Phase 4 A–M Ops |
| `/admin` | `AdminControlCenterPage.tsx` | `requireCentralAdmin`, `settings:configure` | **Allowed** | `403` | `403` | `403` | `403` | `403` | `403` | Hidden (`403` if direct) |
| `/role-preview` | `RolePreviewPage.tsx` | `requireCentralAdmin` | **Allowed** | `403` | `403` | `403` | `403` | `403` | `403` | Hidden during preview |
| `/profile/security` | `ProfileSecurityPage` | Authenticated | **Allowed** | **Allowed** | **Allowed** | **Allowed** | **Allowed** | **Allowed** | **Allowed** | Accessible (Preview) |
| `/users` | `UsersPage.tsx` | `navKey="users"`, `users:view` | All (+Create/Deactivate) | Society (View) | Jurisdiction (View) | `403` | `403` | `403` | `403` | Hidden (`403`) |
| `/uploads` | `UploadsPage.tsx` | `navKey="uploads"` | Global (+Upload/Reupload) | Society (+Upload/Reupload) | Jurisdiction (View) | District (+Upload/Reupload) | Own PACS (+Upload/Reupload) | `403` | `403` | Scoped (+Upload/Reupload) |
| `/complaints` | `ComplaintsPage.tsx` | `navKey="complaints"` | Global (+Assign/Esc/Close) | Society (+Assign) | Jurisdiction (+Assign/Esc) | District (+Assign) | Own PACS (Create/View) | `403` | `403` | Scoped (+Assign) |
| `/solutions` | `SolutionsPage.tsx` | `navKey="solutions"` | Global (+Verify SoD) | Society (+Verify SoD) | Jurisdiction (+Verify SoD) | District (+Verify SoD) | Own PACS (View) | `403` | `403` | Scoped (View) |
| `/notifications` | `NotificationsPage.tsx` | `navKey="notifications"` | `SELF` + Rules (`notifications:configure`) | `SELF`-scoped | `SELF`-scoped | `SELF`-scoped | `SELF`-scoped | `SELF`-scoped (no PACS) | `SELF`-scoped (Assets/Files) | Scoped (`2` unread) |
| `/reports` | `ReportsPage.tsx` | `navKey="reports"` | Global + Export | Society + Export | Jurisdiction + Export | District + Export | Own PACS (View) | `403` | `403` | Scoped (Export gated) |
| `/attendance` | `AttendancePage.tsx` | `navKey="attendance"` | Global + Sync/Retry (`UQ-07`) | Society (View) | Jurisdiction (View) | District (View) | Own PACS (View) | `403` | `403` | Scoped (View, `API N/A`) |
| `/pacs-bank-status` | `PacsBankPage.tsx` | `navKey="pacs-bank-status"` | Global (+Compare/Verify) | Society (+Verify) | Jurisdiction (+Verify) | District (View) | Own PACS (View) | `403` | `403` | Scoped (View) |
| `/loan-types`, `/bank-accounts` | `LoansBanksPage.tsx` | `navKey="loans-banks"` | Global (Masked; `UQ-10`) | Society (`PACS`/`SOCIETY` `PRM-04`) | Jurisdiction (Masked) | District (Masked) | Own PACS (`PACS` `PRM-04`) | `403` | `403` | Hidden (`loans-banks` excluded) |
| `/assets` | `AssetsPage.tsx` | `navKey="assets"` | Global (+Fwd/Upd/`Dispose`) | Society (+Fwd/Upd) | Jurisdiction (View) | District (+Fwd/Upd) | Own PACS (+Update) | `403` | Riverdale (+Fwd/Upd) | Scoped (+Update, no `Dispose`) |
| `/files` | `FilesPage.tsx` | `navKey="files"` | Global (`PRM-01` + all) | Society (`PRM-01`, Ack/Fwd/Ret) | Jurisdiction (`PRM-01`, +Ap/Cl) | District (`PRM-01`, Ack/Fwd/Ret) | Own PACS (`PRM-01`, Ack/Fwd) | `403` | Riverdale/Cell (`PRM-01`) | Scoped (`PRM-01`, Ack/Fwd) |
| `/settings` | `SettingsPage` | `navKey="settings"`, `settings:configure` | **Allowed** | `403` | `403` | `403` | `403` | `403` | `403` | Hidden (`403`) |
| `/audit-logs` | `AuditLogsPage.tsx` | `navKey="audit-logs"`, `audit:view` | **Allowed (Read-Only)** | `403` | `403` `[UQ-01]` | `403` | `403` | `403` | `403` | Hidden (`403`) |
| `/401`, `/403`, `/404`, `/session-expired`, `*` | `SystemStatePages.tsx` | Public / Auth | Accessible | Accessible | Accessible | Accessible | Accessible | Accessible | Accessible | Accessible |
| `/500`, `/conflict`, `/locked`, `/network-error` | `SystemStatePages.tsx` | `DevGatedState` | `devToolsEnabled` or active error | Same | Same | Same | Same | Same | Same | Same |

### 2.3 Initial Gaps Discovered During Audit (R1)
1. **JS Theme & Status Mismatch (`UI.tsx`):** `THEME_COLORS` and `useChartTheme()` carried pre-R2 hexes (`#29384B`, `#E4EDF8`, `#BDCCE0`, `#b45309`, `#29466A` grid), and `statusVariant()` mapped `MISSING`, `MISSING_BANK_RECORD`, and `API_UNAVAILABLE` to `'danger'` (Red) instead of `'neutral'` (Grey).
2. **Tablet Breakpoint Gap (`styles.css`):** Off-canvas sidebar drawer applied only below `768px`, squeezing `.main-area` at `768px` and lacking dedicated `901px–1180px` compact desktop rules for `1024px`.
3. **Shared Generic Operational Dashboard (`DashboardPage.tsx`):** `CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, and `PACS_USER` shared one generic JSX block—for instance, `PACS_USER` saw a single-bar "District-wise Performance" chart instead of an isolated single-PACS desk.
4. **Missing Header Context (`Layout.tsx`):** No Global Scoped Search (`Doc 03 §1`), no Reporting Period indicator (`FR-084`), and no active Session Timeout indicator in the header.
5. **Modal-Heavy Detail Inspection & Unsorted Tables:** Module pages opened centered `<Modal>` dialogs for detail views instead of slide-over `<DetailDrawer>`s and lacked unified `<SortableTh>` sorting.
6. **Hardcoded Audit Rows & Incomplete Auth Lifecycle (`demoData.ts`, `AppContext.tsx`, `AuthPages.tsx`, `SettingsPages.tsx`):**
   - `DEMO_AUDIT_LOGS` still contained 4 hardcoded rows (`au1`–`au4`).
   - `auditService.ts` lacked `occurredAt` deterministic sorting, `AuditLogFilter` querying, `getEventById()`, `getStreamStatus()`, and redaction of formatted bank accounts (`\d{4}[-\s]\d{4}[-\s]\d{4,6}`) and additional secret keys (`csrfSecret`, `clientSecret`, `secretKey`, `xsrfToken`, `sessionCookie`, `authCookie`).
   - `AppContext.tsx` lockout used a `60_000 ms` in-memory `useRef` (wiped on reload) instead of a persisted **5 failures → 15 minutes** lockout, and lacked a real inactivity timeout + post-reload expiry check.
   - `ProfileSecurityPage` emitted `PASSWORD_CHANGE` without verifying `currentPw` or enforcing `>= 10` character complexity, and `ResetPasswordPage` logged `recovery-flow` rather than the target `loginId`.
   - `App.tsx` `DeniedTracker` lacked React `<StrictMode>` `useRef` deduplication, and `AuditLogsPage` resided inside `SettingsPages.tsx`.

---

## 3. Enterprise Design System & Token Alignment (Light & Dark Modes)

### 3.1 Institutional Palette Tokens (`frontend/src/styles.css` & `frontend/src/components/UI.tsx`)

| Token Role | CSS Variable | Light Mode (`:root`) | Dark Mode (`[data-theme="dark"]`) | UI Application |
|---|---|---|---|---|
| **Main Background** | `--bg` | **`#F2F5F9`** | **`#101C2C`** | Application canvas |
| **Sidebar Surface** | `--sidebar-bg` (`-start` / `-end`) | **`#17365C`** (`#17365C` → `#122B4A`) | **`#11243B`** (`#11243B` → `#0D1C2E`) | Persistent left navigation & toast background |
| **Primary Accent** | `--primary` (`-hover`) | **`#3478C8`** (`#2965AD`) | **`#75A8EB`** (`#8DB8F0`) | Primary CTAs, active rings, interactive links |
| **Cards / Panels** | `--surface` / `--white` | **`#FFFFFF`** | **`#172A43`** | Cards, tables, forms, modals, detail drawers |
| **Elevated Surface** | `--surface-alt` | **`#E8EEF6`** | **`#213A59`** | Table headers, modal/drawer headers, info tiles |
| **Accent Tint** | `--accent` / `--primary-soft` | **`#D6E5F7`** | **`#29466A`** | Scope chips, hover highlights, active tabs |
| **Main Text** | `--text` | **`#26384D`** | **`#EDF3FA`** | Headings, primary copy, tabular values |
| **Muted Text** | `--text-muted` / `--text-soft` | `#4A5D73` / **`#68788D`** | `#C4D1E0` / **`#A9B8CA`** | Captions, axis labels, table metadata |
| **Borders** | `--border` (`-strong`) | **`#DCE4EE`** (`#C2D0E0`) | **`#30465E`** (`#3E5A78`) | Card borders, input outlines, row dividers |
| **Subtle Gold** | `--gold-accent` | **`#D6AA62`** | **`#D6AA62`** | Subtle institutional highlights & active nav bar |

### 3.2 Semantic Status Colour Mapping (`styles.css` & `UI.tsx`)
- **Blue (`info` / In Progress):** Light `#3478C8` on `#D6E5F7` (`#B6CDE9` border); Dark `#75A8EB` on `rgba(117, 168, 235, 0.18)`. Used for `REGISTERED`, `RECEIVED`, `RETURNED`, `MEDIUM`, `IN_APP`, `ALLOCATED`.
- **Green (`success` / Completed / Resolved):** Light `#15803d` on `#ecfdf3`; Dark `#4ade80` on `rgba(34, 197, 94, 0.16)`. Used for `ACTIVE`, `COMPLETED`, `MATCHED`, `VERIFIED`, `CLOSED`, `PRESENT`, `IMPORTED`, `VALID`, `APPROVED`, `SUCCESS`, `CLEAN`.
- **Amber (`warning` / Pending / Approaching Deadline):** Light `#9a5b08` on `#fff7e6`; Dark `#fbbf24` on `rgba(245, 158, 11, 0.16)`. Used for `PENDING`, `PARTIAL`, `DELAYED`, `FORWARDED`, `TRANSFERRED`, `NEEDS_ACTION`, `IN_PROCESS`, `SOLUTION_SUBMITTED`, `UNDER_PROCESS`, `ASSIGNED`, `VALIDATING`, `SCANNING`.
- **Red (`danger` / Overdue / Failed / Rejected):** Light `#b42318` on `#fef2f2`; Dark `#f87171` on `rgba(239, 68, 68, 0.16)`. Used for `FAILED`, `MISMATCH`, `REJECTED`, `REJECTED_REWORK`, `LOCKED`, `DISPOSED`, `DAMAGED`, `ESCALATED`, `DENIED`, `CRITICAL`, `HIGH`, `SUSPENDED`, `INFECTED`.
- **Grey (`neutral` / Inactive / Unavailable):** Light `#52647A` on `#E8EEF6` (`#DCE4EE` border); Dark `#A9B8CA` on `#213A59` (`#30465E` border). Updated `statusVariant()` in `UI.tsx` so `INACTIVE`, `DEACTIVATED`, `API_UNAVAILABLE`, `MISSING`, `MISSING_BANK_RECORD`, and `NOT_FOUND` map cleanly to `'neutral'`.

### 3.3 Shared Primitives & Responsive Breakpoints
- **New & Aligned Primitives (`UI.tsx`):**
  - `<DetailDrawer>`: Slide-over right drawer (`520px` default, `680px` `.wide`, `100vw` on mobile) with `Escape` + backdrop close and `role="dialog" aria-modal="true"`.
  - `<LiveStatusBadge>`: Renders `LIVE` (green animated dot), `DISCONNECTED` (amber), or `ERROR` (red).
  - `<SortableTh>`: Accessible sortable `<th>` (`aria-sort="ascending" | "descending" | "none"`) with directional indicators.
  - `<DemoDataBanner>`: Standardized institutional review-only badge (`DEMO DATA — NOT LIVE GOVERNMENT DATA`).
- **Responsive Breakpoints (`styles.css`):**
  - **`1440px` & `1280px`:** Persistent `266px` sidebar (collapsible to `74px` icon rail), 4–5 column KPI grids, multi-column charts (`grid-2` / `grid-3`), full desktop tables.
  - **`1024px` (`@media (min-width: 901px) and (max-width: 1180px)`):** Compact `232px` sidebar, `16px` page padding, constrained header chips, 2-column KPI grid (`<= 1279px`), internal `.table-wrap` scrolling with zero document overflow.
  - **`768px` (`@media (max-width: 900px)`):** Switches to off-canvas `.sidebar.mobile-open` drawer with hamburger toggle so `768px` tablets receive full content width and zero squeezed columns; hides `.header-meta-pill.hide-compact`.
  - **`390px` (`@media (max-width: 767px)`):** `>= 44px` touch targets, 1-column KPIs and forms, hides `.desktop-table-wrap` and displays `.mobile-cards`, full-width `100vw` slide-over drawers, and zero horizontal document overflow.

---

## 4. Page-by-Page Before / After Transformation

| Page / Area | Before (Baseline) | After (Transformed Implementation) |
|---|---|---|
| **Shell & Header (`Layout.tsx`)** | Static breadcrumbs, scope chip, theme toggle, preview tools, and profile dropdown; no global search or period/timeout indicators. | Added **Global Scoped Search (`Doc 03 §1`)** filtering permitted `NAV_GROUPS` + `complaints`, `uploads`, `files`, `assets`, `pacsBank`, and `users` via BOTH `canAccessNav` and `canAccessRecord` (isolating `ECOURSE_USER`, hiding raw bank digits, failing closed on empty `CUSTOM`); added **Reporting Period** (`FR-084`) and **Session Timeout** (`Session: 30m`) header pills; aligned `.nav-item.active::before` (`#D6AA62`) without clipping. |
| **Auth & Profile/Security (`AuthPages.tsx`)** | Login showed generic failure only; Change Password did not verify `currentPw` or enforce 10+ complexity; Reset Password lost target `loginId`. | Added persisted **15-minute Account Lockout countdown banner** after 5 failures + attempt counter; `#change-password` verified via `changePasswordDemo` (`>= 10` chars + upper/lower/digit/symbol, `currentPw` check); `ForgotPasswordPage` forwards `?loginId=` / router state to `ResetPasswordPage` (`resetPasswordDemo`); displays active `sessionRef` and timeout metadata without secrets. |
| **Live Audit Logs (`features/audit/AuditLogsPage.tsx`)** | Lived inside `SettingsPages.tsx`; initialized from 4 hardcoded sample rows (`DEMO_AUDIT_LOGS`); lacked live stream status badge, ISO `occurredAt` sorting, and `DetailDrawer`. | Dedicated `features/audit/AuditLogsPage.tsx` subscribed to `auditService`; **0 hardcoded rows**, **0 init/page-open emissions**; `LiveStatusBadge` (`LIVE`/`DISCONNECTED`/`ERROR`), `PROTOTYPE_AUDIT_BANNER`, active session strip, 5 interactive KPIs, Role/EventType/Module/Outcome/Date-Time filters, `SortableTh`, read-only `DetailDrawer`, loading/empty/error states, zero edit/delete buttons. |
| **Admin Control Center (`AdminControlCenterPage.tsx`)** | Static security config checklist (`30 min` hardcoded) and unbadged audit preview table. | Synced directly to `auditService` live stream (`LiveStatusBadge`), dynamic `sessionTimeoutMinutes` & `reportingPeriod` from `AppContext`, interactive 5-col KPIs, role/district charts, live security alerts panel, and paginated live audit stream. |
| **System States (`SystemStatePages.tsx`)** | Static `30m` session expiry label; `SessionExpiredPage` lacked StrictMode ref deduplication; `NotFoundPage`/`ConflictPage`/`LockedScanPage` used pre-R2 styles. | `SessionExpiredPage` uses StrictMode-safe `expiredLoggedRef` (`expireSessionDemo(true)`), displays dynamic `sessionTimeoutMinutes`, preserves open-redirect-safe `returnUrl`; all error states (`0`, `401`, `403`, `404`, `409`, `423`, `500`) styled in R2 tokens with `DemoDataBanner`. |
| **Dashboards (`DashboardPage.tsx`)** | Single shared layout block for all 5 operational SRS roles (`CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`), generic e-Course/Other shells, and Phase 4 Operator Preview. | **8 distinct workspaces:** (1) `CENTRAL_ADMIN` global 5-col SRS KPIs + interactive District Bar/Trend/Donut + Alert Triage + Live Auth Stream; (2) `SOCIETY_ADMIN` Society Upload Quality + Linked PACS + Bank Discrepancies + Verification Queue + `PRM-01` Files; (3) `CEO_DRC` `[UQ-01]` notice + Escalated/Overdue Queue + Verification + File Bottlenecks; (4) `DISTRICT_USER` PACS-wise District Breakdown chart + Upload Correction Queue + Verification + Assets/Files; (5) `PACS_USER` isolated Own PACS Profile + Own Complaints/Uploads/Masked Accounts/Attendance/Files/Assets (zero district charts); (6) `ECOURSE_USER` `[UQ-02]` isolated course shell (`SCOPE_EMPTY_DENIED` fail-closed); (7) `OTHER_USER` permission-driven Assets/Files grid (`CUSTOM` fail-closed); (8) `OPERATOR_PREVIEW` Phase 4 A–M workspace in R2 tokens. |
| **Role Preview (`RolePreviewPage.tsx`)** | Contained pre-R2 styling (`--emerald-accent`) and basic role cards. | Clean R2 card grid comparing all 7 official SRS roles (`OFFICIAL SRS` badge, scope type, permission counts) vs. dashed gold-accented provisional `OPERATOR_PREVIEW` (`[PROVISIONAL / PENDING APPROVAL]`, `NOT A PERMANENT ROLE`, excluded from `/login`). |
| **Users (`UsersPage.tsx`)** | Modal-based inspection; table lacked `SortableTh` and skeleton loading view. | Directory & Lifecycle Roster with 5 KPIs, Role/Status charts, Org/District filters, `SortableTh`, `<DetailDrawer>` (account history + workload handover preview), Deactivate modal (`SEC-10` notice), `?record=` `403`/`404` + StrictMode-safe `ACCESS_DENIED`. |
| **Uploads (`UploadsPage.tsx`)** | Batch table with modal row viewer; lacked `?record=` guard and `DetailDrawer`. | Batch Pipeline & Validation Workbench with 5 KPIs, quality breakdown charts, `SortableTh`, `<DetailDrawer>` row-level validation inspector (`IMPORTED`/`REJECTED`/`DUPLICATE`/`FAILED`), `423` scan-pending attachment pills (`PENDING → SCANNING → CLEAN`), offline retry hook, and `?record=` `403`/`404` + `ACCESS_DENIED`. |
| **Complaints (`ComplaintsPage.tsx`)** | Centered modal for complaint inspection; lacked `DetailDrawer` timeline tabs. | Triage, SLA Ageing & Resolution Workspace with 5 interactive KPIs, Trend & Status charts, `SortableTh`, `<DetailDrawer>` with tabbed timeline (`All`/`Assignment`/`Escalation`), scoped Create modal, and `409` optimistic concurrency draft editor. |
| **Solutions (`SolutionsPage.tsx`)** | Basic table and modal verification dialog. | Verification & Separation-of-Duties Queue split by Pending vs Verified/Rejected, explicit `Verifier != Submitter` lock badges (`canVerifySolution`), `SortableTh`, and `<DetailDrawer>` side-by-side complaint + solution review. |
| **Notifications (`NotificationsPage.tsx`)** | Basic notification list and admin rules tab. | `SELF`-scoped (`PRM-06`) severity-grouped feed synced 1:1 with `AppContext.unreadCount`, deep-link `?record=` navigation, `SortableTh`, `<DetailDrawer>` alert inspector, and `CENTRAL_ADMIN` Rules tab (`notifications:configure`). |
| **Reports (`ReportsPage.tsx`)** | Static report table and export modal. | Scoped Report Builder across 6 domain categories with date/district/PACS filters, preview chart + `SortableTh` summary table, Export History (`reports:export`), and `<DetailDrawer>` run preview. |
| **Attendance (`AttendancePage.tsx`)** | Unavailable rows mapped to `'danger'`; modal inspection; hard-to-distinguish sync logs. | Sync Health & Unit Availability Monitor (`[UQ-07]`), Grey `neutral` status badges for `MISSING`/`API_UNAVAILABLE` (`Awaiting Attendance Data (API N/A)`, excluded from sums/denominators — **never `0`**), Daily/Monthly/Missing/Sync Logs tabs, `SortableTh`, and unit `<DetailDrawer>`. |
| **PACS & Bank (`PacsBankPage.tsx`)** | Modal verification dialog; `MISSING_BANK_RECORD` shown as `'danger'`. | Side-by-Side Reconciliation Workbench (`FR-044–049` non-mutation guarantee), Grey `neutral` badge for `MISSING_BANK_RECORD`, Mismatch/Missing highlight cards, comparison trigger, `SortableTh`, and `<DetailDrawer>` verification history. |
| **Loans & Banks (`LoansBanksPage.tsx`)** | Modal history inspection; inactive accounts lacked Grey `neutral` styling. | Dual-tab Loan Catalog (`/loan-types`) & Masked Account Registry (`/bank-accounts`) synced to route, `PRM-04` non-null `ownerType`, masked `XXXX-XXXX-NNNN`, `[UQ-10]` gated Reveal modal, `SortableTh`, and verification history `<DetailDrawer>`. |
| **Assets (`AssetsPage.tsx`)** | Modal inspection with inline transfer/update. | Lifecycle, Custody & Privileged Disposal workspace with 6 KPIs, lifecycle charts, `SortableTh`, `<DetailDrawer>` (`assets:forward` transfer + `assets:update` excluding `DISPOSED`), and isolated `assets:dispose` modal (`CNF-04`). |
| **Files (`FilesPage.tsx`)** | Modal timeline viewer. | Dual-Scope Movement Inbox & Timeline (`PRM-01`) with `All`/`Origin`/`Held by Me`/`Inbox`/`Outbox`/`Overdue`/`Closed` tabs, `SortableTh`, `<DetailDrawer>` movement timeline + transitions + `423` scan-pending attachment states. |
| **Settings & Masters (`SettingsPages.tsx`)** | Contained `AuditLogsPage` export; System Config timeout & period were local-only state; PACS master used modal edit. | Removed `AuditLogsPage` (`features/audit/AuditLogsPage.tsx`); wired `sessionTimeoutMinutes` & `reportingPeriod` directly to `AppContext` (affecting header & live inactivity timer) with `409` test & mandatory reason; `<DetailDrawer>` for PACS profile (`pacs:update_profile` strips status) vs privileged `pacs:change_status` modal (`PRM-05`); RBAC Matrix accordion. |

---

## 5. Dynamic Interactions & Consistency

Every operational module and role dashboard shares cohesive interactive behavior:
- **KPI Click-to-Filter & Section Focus:** Clicking `<KpiCard>` tiles filters module tables (e.g., `AuditLogsPage`, `ComplaintsPage`, `PacsBankPage`, `AssetsPage`, `SettingsPages`) or scrolls/filters `OPERATOR_PREVIEW` work queues (`scrollToSection`).
- **Chart Drill-Down:** Interactive Recharts bars and pie slices filter adjacent tables (`DashboardPage` District Comparison & PACS Breakdown charts filter `My Pending Work`; `SettingsPages` District bar switches master tabs; `ComplaintsPage` / `PacsBankPage` charts filter queues).
- **Multi-Column Sorting, Search, Filters & Pagination:** Tables use `<SortableTh>` (`asc`/`desc` with `aria-sort`), combined text search + multi-select dropdowns + date/time filters, and `<PaginationBar>` (auto-clamping `safePage` when filter counts shrink).
- **Slide-Over `<DetailDrawer>` & Contextual Forms:** Record inspection opens a slide-over `<DetailDrawer>` (with `Escape` and backdrop dismissal) containing audit/movement timelines and contextual action forms validated with inline `<FieldError>` messages.
- **Cross-Widget Data Consistency:** KPIs, charts, and tables compute from the same scoped React memos (`scopedComplaints`, `scopedUploads`, `scopedFiles`, `scopedAssets`, `scopedPacsBank`, `scopedNotifications`, `auditLogs`), ensuring counts match 1:1 across header badges, sidebar badges, KPI cards, charts, and tables.
- **Loading / Empty / Error States & Demo Disclaimers:** Every screen handles empty filtered/unfiltered states (`<EmptyState>`), loading states (`<SkeletonBlock>`), simulated error recovery (`409`, `423`, `0`, `500`), and displays `<DemoDataBanner>` / `DEMO DATA — NOT LIVE GOVERNMENT DATA`.

---

## 6. Live Audit Logs Architecture & Auth Lifecycle Verification

### 6.1 `AuditLogRepository` Boundary (`frontend/src/services/auditService.ts`)
Aligned with `docs/06-Security-Architecture.md` (§6, `SEC-02`) so a future Express + MongoDB Atlas API can drop in behind `AuditLogRepository` without rewriting UI components:
- **`AuditLogRepository` Interface:** Exposes `source` (`'PROTOTYPE_LOCAL' | 'BACKEND_API'`), `listEvents(filter?: AuditLogFilter)`, `getEventById(id)`, `appendEvent(input)`, `subscribe(listener)`, `isConnected()`, and `getStreamStatus(): 'LIVE' | 'DISCONNECTED' | 'ERROR'`.
- **Zero Hardcoded Rows & Zero Init/Mount Emissions:** `DEMO_AUDIT_LOGS` in `demoData.ts` is strictly `[]`. Neither `createPrototypeLocalAuditRepository()`, `AppContext` hydration, nor `AuditLogsPage` mount emits any event or seeds sample login/logout records.
- **Deterministic Newest-First Ordering (`occurredAt`):** `sanitizeAuditEvent()` stamps ISO-8601 `occurredAt`, `date` (`YYYY-MM-DD`), `exactTime` (`HH:mm:ss.SSS`), `at`, `id` (`AUD-...`), `requestId` (`REQ-...`), and optional `sessionRef` (`SES-...`). `listEvents()` sorts descending by `occurredAt`.
- **Live Pub/Sub + Cross-Tab Sync:** Subscribers receive immediate updates `(events, status)` on `appendEvent()` and cross-tab `window.storage` events for `bfms_pacs_prototype_audit_events` (capped at `500` events).
- **Stream Health States (`getStreamStatus()`):** Reports `'LIVE'` when subscribers are connected without storage errors, `'DISCONNECTED'` when unsubscribed, and `'ERROR'` if browser storage JSON is corrupted or `setItem` throws (e.g., quota exceeded).

### 6.2 Real Auth & Security Event Lifecycle (`AppContext.tsx`, `demoAuth.ts`, `AuthPages.tsx`, `App.tsx`)

| Event Type | Trigger & Exact Lifecycle Behavior | Key Fields & Guarantees |
|---|---|---|
| `LOGIN_SUCCESS` | Emitted in `loginDemo()` on valid `(loginId, password, selectedRole)` match; generates `sessionRef` (`SES-XXXXXXXX`) and initializes `bfms_pacs_last_activity`. | `actorUserId`, `loginId`, `role`, `scopeLabel`, `sessionRef`, `outcome: 'SUCCESS'`; zero password logged. |
| `LOGIN_FAILED` | Emitted on `INVALID_CREDENTIALS`, `ROLE_MISMATCH`, `ACCOUNT_INACTIVE`, `TEMP_FAILURE`, or `NETWORK_FAILURE`. | `role` = attempted role, `scopeLabel: 'Unauthenticated'`, `outcome: 'DENIED' | 'FAILED'`; zero password logged. |
| `ACCOUNT_LOCKED` | `recordFailedLoginAttempt()` tracks consecutive `INVALID_CREDENTIALS`/`ROLE_MISMATCH` failures under `bfms_pacs_prototype_lockouts`; **5th failure locks for 15 minutes (`900,000 ms`)**, persisting across reload and emitting `ACCOUNT_LOCKED` on trigger and subsequent locked attempts. | `MAX_LOCKOUT_ATTEMPTS = 5`, `LOCKOUT_DURATION_MS = 15 * 60 * 1000`; live countdown shown in `LoginPage`. |
| `LOGOUT` | `logoutDemo()` captures `session` (`loginId`, `fullName`, `roleKey`, `scope`, `sessionRef`) and emits `LOGOUT` **before** clearing `bfms_pacs_last_activity`, `setSession(null)`, and `sessionStorage`. | Verified ordering: `eventType: 'LOGOUT'` precedes `setSession(null)`. |
| `SESSION_EXPIRED` | Triggered by real inactivity (`mousedown`/`keydown`/`scroll`/`touchstart` tracked in `bfms_pacs_last_activity`, checked every `15s` against `sessionTimeoutMinutes`), post-reload hydration check, or `/session-expired` (`expiredLoggedRef` StrictMode-deduplicated). Emits `SESSION_EXPIRED` **before** `setSession(null)`. | Preserves `sessionRef` and `loginId` prior to clearing `sessionStorage`. |
| `ACCESS_DENIED` | Triggered by `App.tsx` `DeniedTracker` on unauthorized routes and by `?record=` cross-scope `403` blocks (`UsersPage`, `UploadsPage`, `ComplaintsPage`, `PacsBankPage`, `AssetsPage`, `FilesPage`). | All emitters use `useRef` deduplication (`${target}:${loginId}:${sessionRef}`) so React `<StrictMode>` emits once per denial. |
| `PASSWORD_CHANGE` | `ProfileSecurityPage` calls `changePasswordDemo(currentPw, newPw)`, verifying `currentPw` against `verifyDemoPasscode()`, enforcing `>= 10` chars + complexity, updating in-memory override only. | Emits `FAILED` if `currentPw` mismatches and `SUCCESS` on valid update; zero password values persisted. |
| `PASSWORD_RESET` | `ForgotPasswordPage` forwards target `loginId` via query/router state to `ResetPasswordPage`; `resetPasswordDemo(targetLoginId, newPw)` logs `PASSWORD_RESET` with `loginId` & `recordRef = targetId`. | In-memory passcode override only; anti-enumeration UI preserved. |
| `PREVIEW_ENTER` / `PREVIEW_EXIT` | Emitted by `setPreviewRole()` when `CENTRAL_ADMIN` switches to/from a role preview. | Records `previousValue` → `updatedValue` (`read-only UI preview`). |

### 6.3 Secret & Bank Account Redaction + Prototype vs. Production Boundary
- **`redactAuditText()` Scrubbing (`auditService.ts`):**
  - Strips key-value secrets across camelCase, snake_case, and JSON-quoted forms (`password`, `passwd`, `pwd`, `passcode`, `secret`, `csrfSecret`/`csrf_secret`, `clientSecret`/`client_secret`, `secretKey`/`secret_key`, `token`, `accessToken`/`access_token`, `refreshToken`/`refresh_token`, `csrf`/`csrfToken`/`csrf_token`, `xsrf`/`xsrfToken`/`xsrf_token`, `cookie`, `sessionCookie`/`session_cookie`, `authCookie`/`auth_cookie`, `set-cookie`, `encryptionKey`/`encryption_key`, `privateKey`/`private_key`, `apiKey`/`api_key`, `authorization`).
  - Redacts JWTs (`eyJ...`) → `[REDACTED_JWT]`, Bearer tokens → `Bearer [REDACTED_TOKEN]`, and Argon2/bcrypt PHC hashes (`$argon2id$...`, `$2a$...`) → `[REDACTED_HASH]`.
  - Masks both **raw 9–18 digit** bank account numbers and **formatted 3- or 4-group** numbers (`1234-5678-9012`, `1234 5678 9012 3456`) → `XXXX-XXXX-<last4>`.
- **Prototype-Local Boundary vs. Production Security:**
  - AuditLogsPage prominently displays **`PROTOTYPE AUDIT DATA — BROWSER LOCAL, NOT AN AUTHORITATIVE SECURITY LOG.`**
  - Browser `localStorage` (`bfms_pacs_prototype_audit_events`) can be cleared or altered by a local user with DevTools and **does not** provide immutability or tamper-proofing. Production requires the `docs/06` §6 (`SEC-02`) server-side Express emitter writing to MongoDB Atlas under a custom database role restricted to `find` + `insert` only.

---

## 7. Dual-Layer Security Preservation & Guardrails

> **Important Security Disclosure:** Client-side route guards, scope filters, and UI hiding implemented in this React prototype are **UX demonstration controls only** and **never** constitute real backend authentication or authorization security. Production enforcement requires Express middleware (`authenticate → checkTokenVersion → requirePermission → applyDataScope`) and MongoDB Atlas (`docs/06`).

All SRS and architecture security invariants remain preserved and verified:
- **Dual-Layer Authorization (`module:action` + Organizational Scope):** `rbac.ts` (`hasPermission`, `canAccessNav`, `evaluateDataScope`, `filterRecordsByScope`) enforces deny-by-default permissions and organizational boundaries (`ALL`, `SOCIETY`, `DISTRICT`, `PACS`, `DEPARTMENT`, `COURSE_ONLY`, `SELF`, `CUSTOM`).
- **Fail-Closed `CUSTOM` & `COURSE_ONLY`:** Empty, `null`, whitespace-only, or `(Demo)`-only allow-lists return `isScopeEmpty() === true` and deny with `SCOPE_EMPTY_DENIED`.
- **`ECOURSE_USER` Isolation:** Restricted strictly to `dashboard` and `SELF`-scoped `notifications` (`[PENDING APPROVAL — UQ-02]`), with zero operational PACS, bank, complaint, upload, asset, or file leakage in dashboards, notifications, or global search.
- **`OPERATOR_PREVIEW` Governance Boundaries:** Marked `[PROVISIONAL / PENDING APPROVAL]` and `NOT A PERMANENT ROLE`; excluded from `LOGIN_ROLE_OPTIONS`, rejected by `loadStoredSession()`, accessible only to `CENTRAL_ADMIN` via `/role-preview`, and hides `/admin`, `/role-preview`, `/users`, `/settings`, `/audit-logs`, and `/loans-banks`.
- **`SELF` Notification Parity (`PRM-06`):** `AppContext.unreadCount`, sidebar `.nav-badge`, topbar `.notif-dot`, `DashboardPage.scopedNotifications`, and `NotificationsPage` share identical `SELF` + module + linked-record scope filtering (`OPERATOR_PREVIEW` = `2` unread Eastport items; `n1` Westridge excluded).
- **Attendance Never-Zero (`UQ-07`):** `MISSING` and `API_UNAVAILABLE` units render `Awaiting Attendance Data (API N/A)` with Grey `neutral` badges and are excluded from reported present/absent sums and denominators.
- **PACS/Bank Non-Mutation (`FR-044–049`) & Status Separation (`PRM-05`):** Comparing PACS vs. Bank records never modifies `pacsStatus` or `bankStatus`; in `SettingsPages.tsx`, `pacs:update_profile` strips `status` while `pacs:change_status` requires a separate privileged audited modal.
- **Masked Bank Accounts (`PRM-04`, `UQ-10`):** Non-null `ownerType` enforced (`PACS_USER` cannot read `SOCIETY`-owned accounts); all accounts render `XXXX-XXXX-NNNN` with reveal gated by `bank_accounts:reveal_sensitive` + `[UQ-10]`.
- **Privileged Asset Disposal (`CNF-04`):** `assets:dispose` is isolated into a dedicated modal with mandatory reason, blocked from ordinary `assets:update`/`assets:forward` flows.
- **File Movement Dual-Scope (`PRM-01`):** Grants visibility if originating in scope OR exact canonical `currentHolder` match OR `currentDepartment` OR movement participant; partial substring holder names are rejected.
- **Separation of Duties (`Verifier != Submitter`):** `canVerifySolution()` blocks case/whitespace variants of the submitting officer from verifying their own solution.
- **Storage Key Hygiene & XSS Prevention:** Zero `dangerouslySetInnerHTML`, zero legacy Teal/Emerald hexes, zero passwords/hashes/tokens stored in `localStorage`/`sessionStorage`, and all storage keys pass `/\b(token|password|secret|jwt|credential)\b/i`.

---

## 8. Verification Evidence

> **Timing Note:** Unit tests and TypeScript typecheck below were executed directly on the current tree (after Gate 2 Challenger regression test additions). The production build and comprehensive Headless Chrome CDP walkthrough across all 8 profiles, Light/Dark modes, and 5 viewports were verified in the Gate 1 run (`GATE_RESULT.md` at `2026-12-30T09:27:05Z`), and the final Gate 1 confirmation run (re-verifying `build` and browser checks on the final tree) is being executed after this document lands.

### 8.1 Typecheck & Automated Unit / Security Tests (Observed on Current Tree)

| Check | Exact Command | Exit Code | Result & Observed Output |
|---|---|---|---|
| **TypeScript Typecheck** | `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` (`tsc --noEmit`) | `0` | **PASS** — `0` errors |
| **Automated Test Suite** | `npm --prefix d:\PC\Blogs\pacs\frontend test` (`node --test tests/*.test.ts`) | `0` | **PASS** — **`34 / 34` tests passing across `4` suites** (`0` fail, `0` skipped, `221.14ms`) |
| ↳ `tests/auditService.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **11 / 11 passed** — empty init, live pub/sub newest-first order, 11 `AuditEventType` mappings, secret & raw/formatted bank redaction, `LOGOUT` & `SESSION_EXPIRED` before clear, `occurredAt` sort + `AuditLogFilter` + `getEventById`, `LIVE`/`DISCONNECTED`/`ERROR` stream states, 15m persisted 5-failure lockout, in-memory passcode overrides, `DEMO_AUDIT_LOGS = []`, verified `changePasswordDemo` & target-tracked `resetPasswordDemo` |
| ↳ `tests/challenger.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **13 / 13 passed** — fail-closed `CUSTOM`/`COURSE_ONLY`/null scopes, `OPERATOR_PREVIEW`/`DISTRICT_USER` missing-district denial, `PRM-01` substring holder spoof prevention, `PRM-04` `SOCIETY` vs `PACS` isolation, case/whitespace `Verifier != Submitter`, mixed-case/encoded `validateSafeReturnUrl` bypasses, `OPERATOR_PREVIEW` Eastport parity, zero legacy hexes/XSS/secret storage keys, Argon2 comma-param & JSON/snake-case secret + 16-digit formatted bank redaction, `DashboardPage` notification scope guard, StrictMode-safe `SessionExpiredPage` & `UploadsPage` `?record=` deduplication |
| ↳ `tests/errorHandler.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **3 / 3 passed** — `validateSafeReturnUrl`, `mapHttpStatusToAppError` (`0`–`503`), `DEMO_AUTH_ACCOUNTS` & masked bank integrity |
| ↳ `tests/rbac.test.ts` | Included in `node --test tests/*.test.ts` | `0` | **7 / 7 passed** — District/PACS/Society/e-Course isolation, fail-closed scopes, `PRM-01` dual-scope files, Separation of Duties & `OPERATOR_PREVIEW` governance limits |

### 8.2 Production Build & Headless Chrome CDP Walkthrough (`GATE_RESULT.md` Baseline; Final Confirmation Pending Post-Doc-18)
- **Vite Production Build (`npm --prefix d:\PC\Blogs\pacs\frontend run build`):** Exited `0` in Gate 1 (`2023` modules transformed; `dist/index.html` `1.33 kB`, `dist/assets/index-Chvrlf-B.css` `36.10 kB`, `dist/assets/index-CPu0aQoK.js` `1,210.29 kB` in `6.79s`).
- **Headless Chrome CDP Walkthrough (`vite preview --port 4173 --strictPort --host 127.0.0.1`, `0` uncaught exceptions, `0` console errors):**
  - **Live Audit Logs:** Verified `localStorage` starts `null` on `/login` and `/audit-logs` (`0` init/open events), empty state + `PROTOTYPE AUDIT DATA — BROWSER LOCAL, NOT AN AUTHORITATIVE SECURITY LOG.` + `LIVE` badge + `0` edit/delete buttons, real `LOGIN_FAILED`, 5x `ACCOUNT_LOCKED` persisted across reload, `ACCESS_DENIED` (`PACS_USER` → `/settings`), `PASSWORD_CHANGE` (`FAILED` + `SUCCESS`), `LOGOUT` before clear, newest-first 10-row live stream, and zero secret/token keys or unmasked bank numbers in storage.
  - **Light & Dark Persistence:** Verified Light `#F2F5F9` / `#17365C` and Dark `#101C2C` / `#11243B` computed colors plus reload persistence (`data-theme="dark"`).
  - **All 8 Profiles × 5 Target Viewports (`1440x900`, `1280x800`, `1024x768`, `768x1024`, `390x844`):** Verified tailored dashboards, KPI clicks, Global Scoped Search isolation, permitted routes, restricted `403` guards, and `document.documentElement.scrollWidth <= window.innerWidth` across `CENTRAL_ADMIN` (Light/Dark, 16/16 routes), `SOCIETY_ADMIN` (11/11), `CEO_DRC` (11/11 + `UQ-01`), `DISTRICT_USER` (10/10), `PACS_USER` (10/10), `ECOURSE_USER` (`1/1` `/notifications` + `UQ-02`), `OTHER_USER` (`2/2` `/assets`, `/files`), and `OPERATOR_PREVIEW` (Light/Dark, `PROVISIONAL / PENDING APPROVAL`, hiding `/admin`, `/role-preview`, `/users`, `/settings`, `/audit-logs`, `/loans-banks`).

---

## 9. Remaining Open Approvals & Limitations

### 9.1 Unresolved Architecture & Stakeholder Approvals (`docs/00`–`17`)
- **`ADR-01` (`UQ-03`):** MongoDB Atlas vs. SRS §6 normalized relational database schema.
- **`ADR-02` (`UQ-12`):** Production Atlas tier, scale targets, retention policy, and RPO/RTO.
- **`ADR-03`–`ADR-06`:** Private S3 object storage + signed downloads (`SEC-03`), MongoDB background job worker, e-Course deferral, and dormant Razorpay boundary.
- **`UQ-01`:** Exact `CEO_DRC` jurisdiction, reporting lines, Audit Log access, and file approve/close grants.
- **`UQ-02`:** Formal e-Course LMS syllabus, modules, and completion tracking rules.
- **`UQ-04`–`UQ-06`:** Complaint SLA thresholds, escalation hierarchy, and authoritative Excel/CSV upload templates.
- **`UQ-07`–`UQ-09`:** External Attendance API schema/credentials, Bank Data API vs. manual import fallback, and Email/SMS OTP providers.
- **`UQ-10`:** Roles authorized for `bank_accounts:reveal_sensitive` and step-up MFA policy.
- **`UQ-11` & `UQ-13`:** Authoritative master seed data and official PDF/Excel report layouts/financial year rules.
- **Proposed Prototype UX Items:** `[PROVISIONAL / PENDING APPROVAL]` `OPERATOR_PREVIEW` role mapping and `[PROPOSED UX]` `/login` role selection dropdown.

### 9.2 Prototype-Local Limitations vs. Production Target
1. **Browser-Local Audit Storage (`bfms_pacs_prototype_audit_events`):** Prototype audit events reside in browser `localStorage` (capped at `500` events) and can be cleared by the user; they are **not** immutable or tamper-proof. Production requires the `docs/06` `SEC-02` Express backend writing to a MongoDB Atlas `audit_logs` collection under an append-only database role (`find` + `insert` only).
2. **In-Memory Auth Overrides & Client-Side Guards:** `prototypePasscodeOverrides`, `sessionStorage` metadata, and React `<ProtectedShell>`/`canAccessRecord` checks reset or remain inspectable in browser memory; real security requires Argon2id hashing, rotating `HttpOnly`/`Secure`/`SameSite=Strict` refresh cookies, CSRF protection, and server-side Express RBAC/scope enforcement.
3. **Production Bundle Chunk Advisory & Light-Mode Micro-Contrast:** Standard Vite `> 500 kB` single-bundle chunk warning (`index-*.js` due to Recharts) and `#68788D` on `#F2F5F9` (~4.22:1) / `#3478C8` on `#E4EDF8` (~3.8:1) muted chip contrast remain candidate optimizations prior to production accessibility and code-splitting sign-off.

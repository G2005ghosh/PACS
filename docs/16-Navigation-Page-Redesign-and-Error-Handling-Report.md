# BFMS PACS — Navigation, Page Redesign & Centralized Error-Handling Report

**Date:** 2026-12-29  
**Git Branch:** `feature/review-only-ui-prototype`  
**Frontend Workspace:** `d:\PC\Blogs\pacs\frontend\`  
**Prototype Status:** **REVIEW-ONLY UI/UX PROTOTYPE — DEMO DATA ONLY (NOT APPROVED FOR PRODUCTION DEPLOYMENT)**

---

## 1. Executive Summary & Prototype Boundaries

This deliverable documents the completed redesign and enhancement of the **BFMS PACS** (*Centralized Cooperative Society & PACS Management System*) review-only frontend prototype on branch `feature/review-only-ui-prototype`. Building directly on top of the existing prototype and documentation (`docs/00`–`15`, `CLAUDE.md`, and `BFMS_Pacs_System.docx`), this iteration delivered:

- **Complete Institutional Sidebar & React Router Navigation (`Layout.tsx`, `App.tsx`):** Rebuilt the sidebar with 5 logical menu groups across all 14 operational modules plus `CENTRAL_ADMIN`-only Central Governance links (`/admin`, `/role-preview`), dual-route active highlighting (`/loan-types` & `/bank-accounts`), a collapsible `74px` desktop icon rail with styled CSS/ARIA tooltips, a `< 768px` mobile drawer, and clickable header breadcrumbs.
- **Refined Institutional Light & Dark Themes (`index.html`, `styles.css`, `UI.tsx`):** Applied the institutional Light (`#F5F7F7`, `#173D49`, `#FFFFFF`, `#197D8A`, `#DCEEF0`, `#243743`) and Dark (`#101D25`, `#132B34`, `#1B3039`, `#233B43`, `#55B9BA`, `#E9F1F2`) palettes across all shells, cards, tables, modals, forms, error views, and Recharts visualizations via `useChartTheme()`, backed by `localStorage` persistence (`bfms-pacs-theme`) and a synchronous pre-hydration anti-flash `<script>` in `frontend/index.html`.
- **Module-by-Module Analytical Redesign (All 14 Modules + Admin/Auth):** Replaced generic KPI-and-table layouts with purpose-built analytical workspaces featuring search, multi-criteria filters, `PaginationBar` pagination, clickable KPI/chart drill-downs, detail/action modals, `?record=<id>` 404 lookups, on-submit `<FieldError>` validation, and `.desktop-table-wrap` / `.mobile-cards` responsive views while preserving every domain invariant.
- **Centralized Error Handling & Developer-Only State Previews (`types/index.ts`, `utils/errorHandler.ts`, `components/ErrorBoundary.tsx`, `features/system/SystemStatePages.tsx`):** Implemented a structured `AppError` model, HTTP status mapping (`0`, `400`, `401`, `403`, `404`, `409`, `423`, `500`), two-tier React `ErrorBoundary` recovery, open-redirect-safe `validateSafeReturnUrl()`, and deterministically gated developer state preview controls hidden from ordinary user accounts in production builds.

### Strict Prototype Boundaries Preserved
- **Demo Data Disclaimer:** All screens continue to render the persistent top banner (`REVIEW-ONLY PROTOTYPE · DEMO DATA — NOT LIVE GOVERNMENT DATA`) and `[PENDING APPROVAL]` / `[UQ-*]` tags for unresolved requirements.
- **Zero Backend or Database Connections:** `backend/` remains documentation-only (`backend/README.md`). Zero Express API endpoints, MongoDB Atlas drivers, production Argon2id/JWT/CSRF authentication, Email/SMS providers, or object storage calls were added.
- **Zero Payment Integration:** Zero Razorpay SDK, keys, routes, or payment UI exist in the workspace (`ADR-06` dormant boundary preserved).
- **Approved Permissions & Invariants Unchanged:** All 7 SRS user categories (`CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER`, `OTHER_USER`) and provisional `OPERATOR_PREVIEW` (only inside `CENTRAL_ADMIN` Role Preview) retain their documented scopes and permissions.

---

## 2. Sidebar & React Router Navigation Improvements

### 2.1 Sidebar Structure, Branding & Visual Identity (`frontend/src/layouts/Layout.tsx`, `frontend/src/styles.css`)
- **Institutional Branding Block:** Top sidebar header displays the emerald/teal `BP` badge (`.brand-mark`) paired with **BFMS PACS** (`.brand-title`) and **Cooperative Admin Portal** (`.brand-sub`), framed on `--sidebar-bg-start` (`#173D49`) → `--sidebar-bg-end` (`#12323C`) in Light Mode and `#132B34` → `#0E2129` in Dark Mode.
- **5 Logical Nav Groups (14 Menu Items) + Central Governance:**

| Sidebar Group | Menu Items & Target Route(s) | Special Behavior |
|---|---|---|
| **Overview** | `Dashboard` (`/dashboard`) | Role-tailored executive workspace |
| **Operations & Workflow** | `Data Upload & Mgmt` (`/uploads`), `Complaint Management` (`/complaints`), `Solution Management` (`/solutions`), `File Movement` (`/files`) | Directly navigable; role-filtered via `role.allowedNav` |
| **Monitoring & Finance** | `Daily Attendance` (`/attendance`), `PACS & Bank Status` (`/pacs-bank-status`), `Loan Type & Bank Accts` (`/loan-types`, active on `/loan-types` and `/bank-accounts`), `Asset Inventory` (`/assets`) | Dual-route `matchPaths: ['/loan-types', '/bank-accounts']` keeps sidebar item active on both URLs |
| **Insights & Alerts** | `Reports & Analytics` (`/reports`), `Notifications` (`/notifications`) | `Notifications` renders live unread count pill (`.nav-badge`) |
| **Administration** | `User Management` (`/users`), `Settings & Masters` (`/settings`), `Audit Logs` (`/audit-logs`) | Hidden from non-permitted roles; direct URL access triggers `403` |
| **Central Governance** *(CENTRAL_ADMIN only)* | `Admin Control Center` (`/admin`), `Role Dashboard Preview` (`/role-preview`) | Rendered strictly when `isCentralAdmin === true` (`session.roleKey === 'CENTRAL_ADMIN'`) |

### 2.2 Active Indicators, Collapsed Rail Tooltips, Mobile Drawer & Header Breadcrumbs
- **Active Navigation Indicator:** `.nav-item.active` displays a translucent teal background (`--sidebar-active`), crisp white text, and a `3.5px` left vertical emerald indicator bar (`--sidebar-active-accent: #34C7A6`).
- **Collapsed Desktop Rail (`74px`):** Clicking `.desktop-only` toggle collapses `.sidebar` from `266px` to `74px` (`.sidebar.collapsed`), hiding group labels, text labels, badges, and footer text while centering icons. Hovering or keyboard-focusing any icon displays a styled CSS tooltip (`[data-tooltip]:hover::after` / `:focus-visible::after`) anchored cleanly to the right (`left: 82px`) alongside `aria-label` attributes.
- **Mobile Navigation Drawer (`<= 767px`):** Sidebar transitions off-canvas (`transform: translateX(-100%)`), opens via the topbar hamburger trigger (`.sidebar.mobile-open`) with `.drawer-backdrop`, closes on `Escape`, backdrop tap, or route selection, and enforces `>= 44px` minimum touch targets.
- **Header Clickable Breadcrumbs (`<Breadcrumbs />` in `UI.tsx`):** Topbar renders a dynamic hierarchical trail (`BFMS PACS / <Group> / <Page Title>`) with clickable parent links (e.g., `/dashboard`, `/loan-types`, `/admin`), paired with the active `scope-chip`, `PREVIEW MODE` badge (when `CENTRAL_ADMIN` previews another role), Theme Toggle, Notification Bell, Profile Chip (`/profile/security`), and Sign Out button.
- **Router Persistence & Browser History (`App.tsx`):** Uses `react-router-dom` `<BrowserRouter>` with real URL routes across all 14 modules, subroutes (`/bank-accounts`, `/admin`, `/role-preview`, `/profile/security`), and system routes. Direct URL entry, full page reload (backed by `sessionStorage` key `bfms_pacs_demo_session`), and browser `history.back()` / `history.forward()` preserve routes and active highlighting cleanly.

---

## 3. Page-by-Page Redesign Summary (All 14 Modules + Admin/Auth)

Every operational page uses `useChartTheme()` for Light/Dark reactive Recharts rendering, working text search, multi-filter controls, `PaginationBar` pagination, clickable KPI/chart drill-downs, on-submit `<FieldError>` validation, and `.desktop-table-wrap` + `.mobile-cards` responsive views.

1. **Dashboard (`/dashboard`, `DashboardPage.tsx`):**
   - Repaired prior working-tree regressions (`CHART_DISTRICT_DATA` grouped BarChart now binds `dataKey="resolved"`, `"pending"`, `"mismatches"`; properly nested card grid).
   - Features executive role-aware KPI cards, `Normal` / `Loading` / `Empty` / `Error` view-state preview bar, District Performance BarChart, Complaint Trend LineChart, Complaint Status Donut PieChart, permission-gated Quick Actions, searchable & paginated `My Pending Work` table, Recent Notifications, Attendance Status snapshot (never shows `0` when unavailable), Upload Status summary, Masked Bank Accounts (`PACS_USER`) / Solutions Queue, Asset & File Movement summary, and `CENTRAL_ADMIN` Recent Audit Activity table.
2. **User Management (`/users`, `UsersPage.tsx`):**
   - Interactive KPIs (Total, Active, Locked, Deactivated, Pending Items); Role Distribution Horizontal BarChart + Account Status Donut PieChart (click-to-filter); Search + Status + Role + District + Organization filters + Pagination; `?record=<id>` deep-link & `404` fallback; User Detail & Account History modal; Create User modal with inline `<FieldError>` validation; Deactivation & Pending-Item Handover modal (`UI-USR-03`) with mandatory reason validation.
3. **Data Upload & Management (`/uploads`, `UploadsPage.tsx`):**
   - Clickable KPIs (Total, Completed, Partial, Failed, Duplicate/Rejected Rows); Stacked Batch Outcome BarChart + Overall Row Quality Donut PieChart; Search + Batch Status + Entity Type filters + Pagination on Upload History; Batch Inspection panel with row-level tabs (`ALL`, `REJECTED`, `DUPLICATE`, `FAILED`, `IMPORTED`, `VALID`), row search, and pagination; Upload Dropzone modal, Re-upload Correction modal with `<FieldError>`, CSV Export, simulated offline check (`Status 0`), and `423` Scan Pending attachment lifecycle check (`PENDING -> SCANNING -> CLEAN`).
4. **Complaint Management (`/complaints`, `ComplaintsPage.tsx`):**
   - Clickable KPIs (Open/Pending, Escalated, Overdue, Resolved/Closed, Total); Status Donut PieChart + Priority BarChart + 6-Month Resolution Trend LineChart; Search + Status + Priority + District + Overdue filters + Pagination; `?record=<id>` 404 lookup; Register Complaint modal with field validation; Complaint Detail modal with `All`, `Assignment`, and `Escalation` timeline tabs, status transitions, and an interactive **HTTP 409 Optimistic Concurrency Conflict** edit test (`v3` vs `v4`) with Reload Latest / Cancel.
5. **Solution Management (`/solutions`, `SolutionsPage.tsx`):**
   - Separation-of-Duties governance banner (`Verifier != Submitter`); Clickable KPIs (Submitted, Pending Verification, Verified, Rejected, Unresolved Complaints `FR-021`); Verification Status Donut PieChart + Submissions by Officer BarChart; Search + Status + Officer filters + Pagination; Solution History & Review modal enforcing mandatory verification/rejection remarks via `<FieldError>`.
6. **Notifications (`/notifications`, `NotificationsPage.tsx`):**
   - Clickable KPIs (Total, Unread, Read, Critical, Warnings); Alerts by Module BarChart + Severity Donut PieChart; Module + Severity + Search filters; `All`, `Unread`, `Activity Timeline`, and `Notification Rules` (`CENTRAL_ADMIN`) tabs + Pagination; Mark Read / Mark All Read, direct jump to linked permitted modules, and Create Rule modal with `<FieldError>`.
7. **Reports & Analytics (`/reports`, `ReportsPage.tsx`):**
   - Analytical Workspace KPIs; Report Category selector (`District Summary`, `Complaints & Overdue Trend`, `PACS & Bank Mismatch Report`, `Loan-Type-Wise Report`, `Asset Status Summary`, `Upload Quality Summary`), Date range validation (`startDate <= endDate`), District & PACS filters; dynamic Recharts preview + District/PACS drill-down; Detailed Report Data Table with search & pagination; Simulated Async Excel/PDF Export modal (`<FieldError>`) & Export History tab.
8. **Daily Attendance (`/attendance`, `AttendancePage.tsx`):**
   - **Preserved Invariant (`FR-039`, `UQ-07`):** **Never displays `0` when attendance data is unavailable, missing, or API is not configured.** Renders `Unavailable` / `API N/A` and excludes `MISSING` / `API_UNAVAILABLE` rows from reported `Present`/`Absent` sums and attendance rate denominators.
   - Includes KPIs, Reported PACS Stacked BarChart + District Comparison BarChart + Sync Status Donut PieChart; Search + District + Status filters + Pagination; `Daily View`, `Monthly Analytics`, `Missing & Delayed`, and `Sync History` tabs; Unit Detail modal; and a distinct `NETWORK_ERROR` (`Status 0`) offline sync simulation.
9. **PACS & Bank Status (`/pacs-bank-status`, `PacsBankPage.tsx`):**
   - **Preserved Invariant (`FR-044`–`FR-049`):** **Comparison NEVER automatically modifies `pacsStatus` or `bankStatus`.** Verification records `verificationStatus`, `remarks`, `verifiedAt`, and `verificationHistory` only.
   - Clickable KPIs (Total, Matched, Mismatched, Missing Bank, Pending Review); Match vs Mismatch Donut PieChart + District Reconciliation Stacked BarChart (clickable district bars); Search + District + Verification Status filters + Pagination; `?record=<id>` lookup (opening detail modal on match or clean `NotFoundPage` 404 on miss with clean React hook order); Side-by-side Verification modal & Manual Import Fallback modal `[UQ-08]` with `<FieldError>`.
10. **Loan Type & Bank Accounts (`/loan-types` & `/bank-accounts`, `LoansBanksPage.tsx`):**
    - Syncs initial tab cleanly with route (`/loan-types` → `loans`, `/bank-accounts` → `accounts`, plus `report` tab); KPIs (Loan Types, Linked Records, Active Accounts, Protected Masked); Accounts by Loan Category BarChart + Account Status Donut PieChart; Search + District + Loan Type + Status filters + Pagination; **Preserved Invariant (`FR-052`, `UQ-10`):** Bank account numbers remain masked (`XXXX-XXXX-4821`) by default; Audited Reveal modal requires `bank_accounts:reveal_sensitive` and mandatory business reason (`<FieldError>`) while logging to `auditLogs` without exposing real numbers; includes Add Loan Type modal and Account Change History modal.
11. **Asset Inventory (`/assets`, `AssetsPage.tsx`):**
    - **Preserved Invariant (`CNF-04`):** Strictly isolates `assets:dispose` (privileged Disposal modal requiring mandatory condemnation reason via `<FieldError>` and logging `DISPOSAL` movement + audit entry) from `assets:update` (`ACTIVE` / `ALLOCATED` / `DAMAGED` only) and `assets:forward` (Allocate/Transfer).
    - Clickable KPIs (Total, Active, Allocated, Transferred, Damaged, Disposed); Asset Status Donut PieChart + Quantity by Category + Location-wise BarCharts; Search + Status + District + Category filters + Pagination; `?record=<id>` 404 lookup; Asset Detail & Movement History modal.
12. **File Movement (`/files`, `FilesPage.tsx`):**
    - Dual-scope notice (`PRM-01`); Clickable KPIs (Total, Pending Ack Inbox, Under Processing, Overdue, Closed); Files by Department BarChart + Pending vs Closed Donut PieChart; `All`, `Inbox`, `Sent / Outbox`, `Overdue`, `Closed` tabs; Search + Department filters + Pagination; `?record=<id>` 404 lookup; File Movement Timeline modal clearly surfacing Current Responsible Officer, Current Department, Current Location, complete Movement History, permission-gated `Acknowledge` / `Forward` / `Return` / `Approve` / `Close` actions (`<FieldError>`), and an attachment `423` Scan Pending check (`PENDING -> SCANNING -> CLEAN`).
13. **Settings & Masters (`/settings`, `SettingsPages.tsx`):**
    - Master KPIs + Organizational Footprint BarChart; Tabs for `System Config` (with confirmation modal, mandatory reason `<FieldError>`, and `409` conflict test hook), `Districts`, `Societies`, `PACS` (backed by `DEMO_PACS`), `Departments` (`REQ-01`), and `Roles & Permission Matrix` (desktop table / `44px` mobile accordions); Search/filter + Pagination on master lists.
    - **Preserved Invariant (`PRM-05`):** `pacs:update_profile` drawer edits profile metadata only and explicitly strips `status`, strictly separated from `pacs:change_status` modal requiring mandatory reason and audit logging.
14. **Audit Logs (`/audit-logs`, `SettingsPages.tsx`):**
    - **Preserved Invariant (`SEC-02`):** Strictly read-only (`CENTRAL_ADMIN` only; `CEO_DRC` pending `UQ-01`), zero edit/delete actions.
    - Clickable KPIs (Total Events, Success, Denied, Failed); Stacked Activity by Module & Outcome BarChart; Search + Module + Outcome + Date range filters + Pagination; Read-Only Audit Diff Detail modal showing Actor, Role, Action, Module, Record Ref, Timestamp, Outcome, and Previous → Updated values.
15. **Admin Control Center, Role Preview & Auth Pages (`AdminControlCenterPage.tsx`, `RolePreviewPage.tsx`, `AuthPages.tsx`):**
    - `/admin`: `CENTRAL_ADMIN`-exclusive governance hub with user/security/master/audit KPIs, Role & District charts, Security Alerts table/mobile cards, Security Configuration checklist, and paginated Recent Auth & Admin Activity.
    - `/role-preview`: `CENTRAL_ADMIN`-exclusive read-only switcher across all 7 SRS roles + provisional `OPERATOR_PREVIEW` (labeled `NOT A PERMANENT ROLE`).
    - `/login`, `/forgot-password`, `/reset-password`, `/profile/security`: Split-panel institutional login with on-submit `<FieldError>`, `network.demo` (`Status 0`) & `error.demo` (`TEMP_FAILURE`) fixtures, `returnUrl` preservation, password recovery/reset validation, active session list, and local dev-only `devToolsEnabled` toggle on `/profile/security`.

---

## 4. Visual Theme Changes (Light & Dark Institutional Palettes)

### 4.1 Exact Institutional CSS Custom Properties (`frontend/src/styles.css`)

| CSS Token | Light Mode (`:root`) | Dark Mode (`[data-theme="dark"]`) | Purpose |
|---|---|---|---|
| `--bg` | `#F5F7F7` | `#101D25` | Main application canvas |
| `--sidebar-bg` | `#173D49` (`#173D49` → `#12323C`) | `#132B34` (`#132B34` → `#0E2129`) | Primary sidebar background |
| `--surface` | `#FFFFFF` | `#1B3039` | Cards, data tables, forms, modals, topbar |
| `--surface-alt` | `#EFF5F5` | `#233B43` | Elevated surfaces, modal headers/footers, table headers |
| `--surface-hover` | `#E6F1F2` | `#29444D` | Row hover & interactive surface hover |
| `--primary` | `#197D8A` | `#55B9BA` | Primary buttons, active borders, focus rings |
| `--accent` / `--primary-soft` | `#DCEEF0` | `#1F414B` | Scope chips, active tabs, KPI tracks |
| `--emerald-accent` | `#158F76` | `#34C7A6` | Institutional emerald highlights & active bar |
| `--text` | `#243743` | `#E9F1F2` | Primary headings, body, table content |
| `--text-muted` / `--text-soft` | `#4A606D` / `#687E8B` | `#B5C7CB` / `#8CA3A9` | Subtitles, chart axes, metadata |
| `--border` / `--border-strong` | `#D5E2E4` / `#B6CCD0` | `#2C4650` / `#395965` | Structural borders & dividers |
| `--chart-grid` | `#DCEEF0` | `#2A434D` | Recharts `<CartesianGrid>` |
| `--chart-tooltip-bg` / `-text` | `#FFFFFF` / `#243743` | `#233B43` / `#E9F1F2` | Recharts `<Tooltip>` styling |

### 4.2 Pre-Hydration Anti-Flash, Persistence & Reactive Charts
- **Pre-Hydration Anti-Flash (`frontend/index.html`):** Added an inline synchronous `<script>` in `<head>` (prior to CSS/module execution) that inspects `localStorage.getItem('bfms-pacs-theme')` (falling back to `window.matchMedia('(prefers-color-scheme: dark)').matches`) and sets `document.documentElement.setAttribute('data-theme', 'dark')` immediately before first paint, preventing any Light-to-Dark flash on load or reload.
- **State Persistence (`AppContext.tsx`):** `isDark` initializes from `bfms-pacs-theme` / `data-theme` and updates both `localStorage` and `document.documentElement` on `toggleTheme()`.
- **Reactive Recharts Hook (`useChartTheme()` in `UI.tsx`):** Eliminated hardcoded light-only inline chart colors across module pages; `useChartTheme()` subscribes to `isDark` and supplies resolved palette colors for grids, axes, tooltips, bars, lines, and pie slices.

---

## 5. Centralized Error-Handling Architecture & 403/404/500/401/409/423 Behavior

### 5.1 Structured `AppError` Model & Helpers (`types/index.ts`, `utils/errorHandler.ts`)
- **`AppError` Interface:** Standardizes `statusCode` (`0 | 400 | 401 | 403 | 404 | 409 | 423 | 500`), `errorType`, `code`, `userMessage`, `recoveryAction`, optional `requestId`, and `details` (`targetPath`, `previousVersion`, `currentVersion`, `recordRef`, `scanStatus`, `fieldErrors`).
- **Core Utility Functions in `errorHandler.ts`:**
  - `mapHttpStatusToAppError(status, payload)`: Maps HTTP `0`, `400`, `401`, `403`, `404`, `409`, `423`, and `500` into user-safe `AppError` instances without exposing stack traces.
  - `isNetworkError(err)`: Cleanly distinguishes connectivity/offline failures (`statusCode === 0`, `NETWORK_ERROR`, e.g., `network.demo` on `/login` or Attendance/Upload offline tests) from HTTP `500` server errors (displaying offline retry UI with zero `500` correlation ID).
  - `extractFieldErrors(errors)`: Normalizes validation errors so forms/modals validate on submit and display `<FieldError>` inline beside invalid inputs.
  - `validateSafeReturnUrl(raw)`: Permits only internal relative paths starting with `/` (rejecting `//`, `/\`, control characters, external URLs, and auth/error routes such as `/login`, `/session-expired`, `/403`, `/404`, `/500`, `/conflict`, `/locked`, `/network-error`, `/states/*`), falling back safely to `/dashboard`.

### 5.2 System State Implementations (`components/ErrorBoundary.tsx`, `features/system/SystemStatePages.tsx`)

| State / HTTP Code | Trigger Mechanism | UI & Recovery Behavior |
|---|---|---|
| **HTTP 403 Forbidden** (`/403`, `/states/403`, route guard) | `<ProtectedShell>` denies unauthorized `navKey`, `requiredPerm`, or non-`CENTRAL_ADMIN` access | Shows `403` badge, jurisdiction explanation, **Back to Permitted Dashboard**, and **Return to Previous Page** (`navigate(-1)`). **Preserves active session** (never logs user out) and records `DEMO_UNAUTHORIZED_ROUTE` in `auditLogs`. |
| **HTTP 404 Not Found** (`/404`, `/states/404`, `*`, `?record=<id>`) | Unknown URL paths or missing `?record=<id>` lookups on `Users`, `Complaints`, `PacsBank`, `Assets`, and `Files` | Shows `404` visual indicator, missing path or `recordRef` details, **Back to Module List** (when record-scoped), **Back to Dashboard/Login**, and quick navigation links filtered to the user's permitted modules. |
| **HTTP 500 Internal Error** (Two-Tier `ErrorBoundary`, `/500`, `/states/500`) | React render exceptions (or dev crash trigger) | **Inner `InnerRouteErrorBoundary`** wraps `<Routes>` inside `<BrowserRouter>` (auto-resets via `resetKey={location.pathname}`, offers Retry View + router Back to Dashboard). **Outer `ErrorBoundary`** wraps `<AppProvider>` at root (uses `window.location.reload()` / `window.location.assign('/dashboard')` without router hooks). Shows correlation ID (`req-demo-500-*`), **never exposes stack traces**. |
| **HTTP 401 Session Expired** (`/session-expired`, `/states/session-expired`) | Session timeout trigger or `ProfileSecurityPage` / `Layout` action | Immediately clears `bfms_pacs_demo_session` in `sessionStorage` and resets `session` to `null`. Preserves validated `returnUrl`, blocks protected routes via `<ProtectedShell>` redirect until re-login, and returns cleanly to the intended permitted page upon sign-in (distinct from `403`). |
| **HTTP 409 Conflict** (`/conflict`, `/states/conflict`, Complaints/Settings edit) | Stale version edit mismatch (`v3` vs `v4`) | Displays side-by-side stale draft vs latest server record diff, **Reload Latest Record** button, and **Cancel Editing** — **never silently overwrites**. |
| **HTTP 423 Locked / Scan Pending** (`/locked`, `/states/locked`, Uploads/Files attachment check) | Attachment with `scanStatus` `PENDING` or `SCANNING` | Displays temporarily locked state, live `scanStatus` badge, **Check Scan Status / Retry** (`PENDING -> SCANNING -> CLEAN`), and download unlock once `CLEAN` — **never labels pending files as malicious**. |

---

## 6. Developer-Only State Preview Controls

- **Deterministic Gating (`devToolsEnabled` in `AppContext.tsx`):**
  1. Defaults to `false` in production builds (`vite preview` / ordinary user accounts see zero dev preview buttons or menus).
  2. Enabled automatically only if `import.meta.env.VITE_ENABLE_DEV_TOOLS === 'true'`.
  3. Otherwise, only when `import.meta.env.DEV === true`, enabled via URL query `?devTools=1` / `?devTools=0` (persisted to `localStorage` key `bfms-pacs-dev-tools`) or the unobtrusive **Developer Testing Controls** toggle inside `ProfileSecurityPage` (hidden when `!import.meta.env.DEV`).
- **Header Popover (`Layout.tsx`):** When `devToolsEnabled === true`, the topbar popover exposes a clearly labeled `DEV STATE PREVIEWS · DEV ONLY` section with all state preview buttons: `Login`, `403 Denied`, `404 Missing`, `500 Error`, `Session Exp.`, separate `409 Conflict` and `423 Locked`, `Offline (0)`, and `Trigger 500 Render Crash`.
- **Simulation Route Guarding (`<DevGatedState>` in `App.tsx`):** Direct visits to `/500`, `/states/500`, `/conflict`, `/states/conflict`, `/locked`, `/states/locked`, `/network-error`, and `/states/network-error` return `404 Not Found` when `devToolsEnabled === false` unless a matching active `AppError` was triggered by an in-app event. `CENTRAL_ADMIN`'s `Preview Tools` (`Role Dashboard Preview`) remains cleanly independent of `devToolsEnabled`.

---

## 7. Role-Based Navigation & RBAC Testing

Verified across all **7 SRS role fixtures** in `frontend/src/data/demoAuth.ts` plus `CENTRAL_ADMIN`'s read-only Role Preview:

| Role Key | Demo Login ID | Sidebar & Route Access Verified | Unauthorized Access Behavior |
|---|---|---|---|
| `CENTRAL_ADMIN` | `admin.demo` | All 14 modules + `/admin` + `/role-preview` + Role Preview switcher | Full permitted access; Role Preview changes UI view only without altering `session.roleKey` |
| `SOCIETY_ADMIN` | `sa.northvalley` | 12 operational/reporting modules (excludes `Settings`, `Audit Logs`, `/admin`, `/role-preview`) | Admin links hidden; direct `/settings`, `/audit-logs`, `/admin` → `403` + `DEMO_UNAUTHORIZED_ROUTE` without logout |
| `CEO_DRC` | `ceo.demo` | 12 modules (`Audit Logs` excluded pending `UQ-01`) | `/audit-logs`, `/settings`, `/admin` hidden and return `403` without logout |
| `DISTRICT_USER` | `du.eastport` | 11 modules (`Users`, `Settings`, `Audit Logs`, `/admin`, `/role-preview` hidden) | Direct `/users`, `/settings`, `/audit-logs`, `/admin` → `403` without logout; `assets:dispose` isolated |
| `PACS_USER` | `pacs.101` | 11 own-PACS modules; `Own Bank Accounts (Masked)` links to `/bank-accounts` | Direct `/users`, `/settings`, `/audit-logs`, `/admin` → `403` without logout |
| `ECOURSE_USER` | `ecourse.01` | Strictly isolated to `['/dashboard', '/notifications']` (`[Module Pending UQ-02]`) | Zero operational access; `/users`, `/settings`, `/audit-logs`, `/admin`, `/role-preview`, `/assets` → `403` without logout |
| `OTHER_USER` | `asset.clerk` | Custom scope (`['/dashboard', '/notifications', '/assets', '/files']`) | Direct `/complaints`, `/users`, `/settings`, `/admin` → `403` without logout |

Login fixture error states (`ROLE_MISMATCH`, `ACCOUNT_INACTIVE` via `inactive.demo`, `TEMP_FAILURE` via `error.demo`, and `NETWORK_FAILURE` via `network.demo`) and empty-submit `<FieldError>` validation (3 fields) were also verified.

---

## 8. Responsive Verification

Headless Chromium verification tested **Desktop (`1440x900`)**, **Laptop (`1200x800`)**, **Tablet (`820x1024`)**, and **Mobile (`375x812`)** in **both Light and Dark modes** across 12 core routes (`/dashboard`, `/users`, `/complaints`, `/attendance`, `/pacs-bank-status`, `/bank-accounts`, `/assets`, `/files`, `/settings`, `/audit-logs`, `/403`, `/404`), plus Mobile `375x812` checks on `/500`, `/conflict`, and `/locked`:

- **Document Horizontal Overflow:** Confirmed `document.documentElement.scrollWidth <= window.innerWidth` across every tested route, viewport, and theme.
- **Desktop & Tablet Sidebar / Mobile Drawer:** Desktop/Tablet collapse toggles cleanly between `266px` and `74px`; at Mobile (`<= 767px`), `.sidebar.mobile-open` opens over `.drawer-backdrop`, `.desktop-table-wrap` hides in favor of stacked `.mobile-cards`, and touch controls meet `>= 44px` height.
- **Unclipped Controls & Modals:** Zero clipped action buttons outside horizontal scroll containers; modals stack cleanly on narrow screens.

### Honest UX Notes Observed (`GATE_RESULT.md`)
1. **Tablet (`820x1024`) vs Mobile Drawer Breakpoint (`<= 767px`):** `styles.css` places the mobile drawer and `.mobile-cards` switch at `@media (max-width: 767px)`. At `820x1024`, the layout uses the collapsible desktop sidebar and scrollable `.table-wrap` tables with zero document overflow.
2. **Internal Scroll Containers at `1200px` and `375px`:** Wide 8-column tables on `/pacs-bank-status` and `/files` at `1200x800`, and multi-tab `.tabs` bars on `/attendance`, `/bank-accounts`, `/files`, and `/settings` at `375x812`, use internal `overflow-x: auto` scrolling rather than multi-line wrapping so the document viewport never overflows horizontally.

---

## 9. TypeScript, Production Build & Executed Verification Results

All results below are reported strictly from executed commands and observed outputs recorded in `GATE_RESULT.md` (post-M2/M3 repairs, with zero modifications to `package.json` or `package-lock.json`):

| Verification Gate | Command / Harness | Exit / Outcome | Observed Output & Evidence |
|---|---|---|---|
| **TypeScript Typecheck** | `npm --prefix d:\PC\Blogs\pacs\frontend run typecheck` (`tsc --noEmit`) | **PASS** (Exit `0`) | Zero TypeScript compiler errors across all source files. |
| **Vite Production Build** | `npm --prefix d:\PC\Blogs\pacs\frontend run build` (`tsc --noEmit && vite build`) | **PASS** (Exit `0`) | `2020 modules transformed`, `dist/index.html` `1.27 kB`, `dist/assets/index-DLY-4UeV.css` `29.21 kB`, `dist/assets/index-D46VFv6s.js` `1,024.96 kB` (built in `40.59s`; Vite emitted chunk `> 500 kB` advisory warning). |
| **Headless Chromium CDP E2E & Responsive Suite** | `chromium_headless_shell` (`1234`) driven via Chrome DevTools Protocol against `vite preview` (`127.0.0.1:4173`, `DEV=false`) and `vite` (`127.0.0.1:4174/?devTools=1`) | **PASS** (**65 / 65** passed, **0** failed) | **Group A (13/13):** Unauth redirect, empty field errors, `ROLE_MISMATCH`, `ACCOUNT_INACTIVE`, `TEMP_FAILURE`, `NETWORK_ERROR` (`network.demo`), all 7 SRS role logins.<br>**Group B (19/19):** All 14 sidebar routes + `/bank-accounts`, `/admin`, `/role-preview`, `/profile/security`, active indicators, breadcrumbs, `history.back()`, `history.forward()`, reload persistence.<br>**Group C (3/3):** `ECOURSE_USER`, `PACS_USER`, `OTHER_USER` strict nav hiding & `403` without logout.<br>**Group D (6/6):** Production `devToolsEnabled=false` hiding & `404` gating on `/500`/`/conflict`/`/locked`/`/network-error`; `403` recovery; `404` unknown route & `?record=missing-id`; `401` session clearing + safe `returnUrl` preservation (`//evil.com` & `/session-expired` rejected → `/dashboard`); dev-mode `500` `ErrorBoundary` (correlation ID, no stack trace), `409` (`v3` vs `v4`), `423` (`PENDING → SCANNING → CLEAN`), and `Status 0` offline tests.<br>**Group E (12/12):** `?record=` 404 & auto-modal regressions, chart bar drill-downs (`PacsBankPage`, `ReportsPage`), `PACS_USER` `/bank-accounts` jump, Attendance `Unavailable` != `0` + offline sync, PACS/Bank non-mutation, masked bank reveal, `assets:dispose` isolation, Settings `409` + PACS profile status stripping, read-only Audit Logs.<br>**Group F (2/2):** Exact Light & Dark CSS computed tokens, anti-flash `<script>`, and `localStorage` reload persistence.<br>**Group G (10/10):** `1440x900`, `1200x800`, `820x1024`, `375x812` Light & Dark sweeps with zero document horizontal overflow, mobile drawer & `.mobile-cards` switching, and zero unexpected runtime exceptions (`pageErrors=2`, both from the intentional `ErrorBoundary` crash test). |

---

## 10. Remaining Prototype Limitations & Future Backend Integration Readiness

1. **Client-Side Prototype State Only:** Authentication (`demoAuth.ts`), `sessionStorage` sessions, in-memory `AppContext` datasets (`demoData.ts`), and `auditLogs` remain strictly browser-local demonstrations. Production deployment requires implementing the Express modular monolith (`backend/`), Argon2id + short-lived JWT + rotating `HttpOnly` refresh cookies + CSRF (`docs/02`, `docs/06`), MongoDB Atlas append-only audit role (`SEC-02`), AES-256-GCM bank encryption (`SEC-01`), and S3 + antivirus `scanStatus` worker (`SEC-03`, `ADR-03`, `ADR-04`).
2. **Production Bundle Chunk Size (`1,024.96 kB`):** Single-bundle Vite output triggers the standard `> 500 kB` chunk size advisory primarily due to Recharts and all 14 feature modules being eagerly imported. Route-level `React.lazy` code-splitting can be introduced during production hardening without changing any route contract.
3. **Express API HTTP Mapping Readiness (`mapHttpStatusToAppError`):** `frontend/src/utils/errorHandler.ts` is pre-structured to map future Express API responses (`0`, `400`, `401`, `403`, `404`, `409`, `423`, `500`) into unified `AppError` objects with `requestId` correlation, field-level `details.fieldErrors`, and open-redirect-safe `validateSafeReturnUrl()` handling once `frontend/src/services/` is wired to live endpoints.
4. **Pending Stakeholder Approvals & Pre-Coding Specs:** Implementation of live backend modules remains gated on open decisions documented in `docs/00`–`15`: `ADR-01` (`UQ-03`), `ADR-02` (`UQ-12`), `ADR-03`–`ADR-06`, `UQ-01` (`CEO_DRC` scope & Audit Log access), `UQ-02` (e-Course scope), `UQ-04`–`UQ-06` (SLAs/templates), `UQ-07`–`UQ-09` (Attendance/Bank/Notification integrations), `UQ-10` (bank unmasking MFA), `UQ-11` & `UQ-13`, proposed Login Role Selector / Role Preview UX sign-off, and Bucket 2 pre-coding specifications (`docs/10`).

# Task 5 — UI/UX Specification & Module Workflows

**Status:** Draft for Stakeholder Approval (No implementation started)  
**Design Principles:** Accessible government/enterprise clarity, responsive across desktop/tablet/mobile, zero hardcoded master dropdowns (all populated from DB APIs), zero fake data, explicit empty/loading/error states, clear status badges, WCAG 2.1 AA contrast & keyboard navigation.

---

## 1. Core System Flowcharts

### 1.1 Authentication & Role Routing Flow
```mermaid
flowchart TD
    A["Login Page (/login)"] --> B["Submit loginId + password"]
    A -. "[OPTIONAL FUTURE SSO — PROVIDER TBD]" .-> OIDC["GET /api/v1/auth/oidc/login<br/>(PKCE S256 + state + nonce)"]
    OIDC -. "Callback + ID Token Validated" .-> LINK{"Pre-Provisioned Admin-Linked<br/>ACTIVE Account Found?"}
    LINK -- No --> D["Log Failed Attempt<br/>Increment Lockout Counter<br/>Show Generic Error"]
    LINK -- Yes --> G["Create Session + Issue<br/>Access JWT (memory) +<br/>HttpOnly Refresh Cookie"]
    B --> C{"Valid Credentials &<br/>Account ACTIVE?"}
    C -- No --> D
    C -- Yes --> E{"mustChangePassword?"}
    E -- Yes --> F["Force Change Password Screen"]
    E -- No --> G
    G --> H["Fetch /auth/me<br/>(role, permissions, scope)"]
    H --> I["Render Authorized Sidebar<br/>& Role-Specific Dashboard"]
```

### 1.2 Data Upload & Correction Workflow (`FR-001` – `FR-008`)
```mermaid
flowchart TD
    U1["Select Entity Type &<br/>Upload Excel/CSV (+ Attachments)"] --> U2["Server Scans File Type/Size<br/>& Stores Metadata"]
    U2 --> U3["Parse Rows & Validate<br/>Mandatory Fields + Types"]
    U3 --> U4["Check Duplicates<br/>(Within File & Against DB)"]
    U4 --> U5["Display Summary:<br/>Valid / Rejected / Duplicate / Failed"]
    U5 --> U6{"Valid Rows > 0?"}
    U6 -- Yes --> U7["Commit Valid Rows<br/>with Upload Batch Ref"]
    U6 -- No --> U8["Download Rejected Rows Report"]
    U7 --> U8
    U8 --> U9["Authorized User Corrects<br/>& Re-uploads Rejected Rows"]
    U9 --> U3
```

### 1.3 Complaint & Solution Workflow (`FR-009` – `FR-021`)
```mermaid
flowchart TD
    C1["Complaint Registration<br/>(Auto Unique Ref ID)"] --> C2["Complaint Assignment<br/>(Officer / Department)"]
    C2 --> C3["Under Process<br/>(Remarks + Attachments)"]
    C3 -- "SLA Breached" --> ESC["Escalated<br/>(Notify Higher Authority)"]
    ESC --> C3
    C3 --> C4["Solution Submitted<br/>(Description, Date, Officer, Docs)"]
    C4 --> C5{"Authorized Verification<br/>(Verifier != Submitter)"}
    C5 -- "Reject" --> C6["Rejected / Rework<br/>(Remarks Logged, Remains Pending)"]
    C6 --> C3
    C5 -- "Verify" --> C7["Verification & Closure<br/>(History Locked, Notify Users)"]
```

### 1.4 Daily Attendance API Sync Workflow (`FR-035` – `FR-041`)
```mermaid
flowchart TD
    A1["Scheduled Job / Admin Trigger"] --> A2["Call Approved Attendance API Adapter"]
    A2 --> A3{"HTTP / Payload OK?"}
    A3 -- Yes --> A4["Normalize & Upsert Attendance<br/>Flag Missing / Incomplete / Delayed"]
    A4 --> A5["Write api_logs (SUCCESS)"]
    A3 -- No --> A6["Write api_logs (FAILED)<br/>Schedule Controlled Retry (Backoff)"]
    A6 --> A7["Notify Central Admin<br/>if Max Retries Reached"]
```

### 1.5 PACS & Bank Account Status Comparison (`FR-042` – `FR-049`)
```mermaid
flowchart TD
    B1["Load PACS Master Status<br/>& Bank Account Status"] --> B2["Run Comparison Batch"]
    B2 --> B3["Classify Each Record:<br/>MATCHED / MISMATCH / MISSING"]
    B3 --> B4["Show Comparison Report<br/>(NO Auto-Mutation of Status!)"]
    B4 --> B5["Authorized Officer Reviews,<br/>Adds Remarks & Verification Status"]
    B5 --> B6["Append History & Audit Log"]
```

### 1.6 File Movement Workflow (`FR-065` – `FR-074`)
```mermaid
flowchart LR
    F1["File Registration<br/>(Unique File No.)"] --> F2["Forward to Officer /<br/>Department"]
    F2 --> F3["Received &<br/>Acknowledged"]
    F3 --> F4["Examination &<br/>Processing"]
    F4 --> F5{"Action"}
    F5 -- "Forward / Return" --> F2
    F5 -- "Approve" --> F6["Final Disposal<br/>& Closure"]
```

### 1.7 Asset Inventory & Privileged Disposal Workflow (`FR-057` – `FR-064`, `CNF-04`, `WF-01`)
```mermaid
flowchart TD
    AS1["Register Asset<br/>(Auto Unique Asset ID)"] --> AS2["Allocated / Active"]
    AS2 -- "assets:forward" --> AS3["Transfer / Reallocate<br/>(Log asset_movements)"]
    AS3 --> AS2
    AS2 -- "assets:update" --> AS4["Update Details or Status<br/>(ACTIVE / DAMAGED only)"]
    AS4 --> AS2
    AS2 -- "assets:dispose<br/>(Separate Privileged Action)" --> AS5["Confirm Modal + Mandatory Reason"]
    AS5 --> AS6["Atomic TX: Set DISPOSED +<br/>asset_movements (DISPOSAL) +<br/>audit_logs"]
```

### 1.8 User Deactivation & Pending-Item Handover Workflow (`FR-075`, `FR-085`, `WF-01`)
```mermaid
flowchart TD
    UD1["Admin Selects Deactivate User"] --> UD2["Check Pending Items:<br/>Complaints / Files / Assets"]
    UD2 --> UD3{"Pending Items > 0?"}
    UD3 -- Yes --> UD4["Handover Modal (`UI-USR-03`):<br/>Reassign Items to Active Officer<br/>(or Admin Override + Reason)"]
    UD3 -- No --> UD5["Confirm Deactivation + Reason"]
    UD4 --> UD5
    UD5 --> UD6["Atomic TX: status=DEACTIVATED,<br/>tokenVersion++, Revoke sessions,<br/>Write audit_logs"]
```

### 1.9 Async Report Export Job Lifecycle (`FR-032`, `FR-034`, `FR-079`, `WF-01`)
```mermaid
flowchart LR
    EX1["Request Export<br/>(Excel / PDF + Filters)"] --> EX2["202 Accepted<br/>report_jobs: QUEUED (durable)<br/>Dispatch to BullMQ + Redis<br/>(jobId: export:&lt;reportJobId&gt;)"]
    EX2 --> EX3["BullMQ Worker: PROCESSING<br/>(Allow-listed Redaction +<br/>Formula Safe)"]
    EX3 -- OK --> EX4["Store Private File<br/>report_jobs: COMPLETED"]
    EX3 -- Error --> EX5["BullMQ Retry / DLQ &rarr;<br/>report_jobs: FAILED<br/>(Log Reason + Notify)"]
    EX4 --> EX6["Authorized Download &<br/>History (`UI-RPT-03`)"]
```

### 1.10 Audited Bank Account Reveal Workflow (`FR-052`, `UQ-10`, `WF-01`)
```mermaid
flowchart TD
    RV1["Bank Account View<br/>(Masked: XXXX-XXXX-4821)"] --> RV2{"Has<br/>reveal_sensitive?"}
    RV2 -- No --> RV3["Hide / Disable Reveal"]
    RV2 -- Yes --> RV4["Reason Prompt Modal<br/>(+ MFA if approved in UQ-10)"]
    RV4 --> RV5["POST /bank-accounts/:id/reveal<br/>Decrypt AES-256-GCM + AAD"]
    RV5 --> RV6["Write audit_logs<br/>(NO plaintext logged)<br/>Return Cache-Control: no-store"]
```

---

## 2. Screen-by-Screen UI Specification

Every screen inherits the responsive shell (Desktop/Tablet/Mobile), server-enforced data scope, loading skeletons, empty state messaging, and toast/inline validation feedback.

| Screen ID | Route | Module | Key UI Elements, Fields & Actions | Required Permission |
|---|---|---|---|---|
| `UI-AUTH-01` | `/login` | Auth | `loginId`, `password` (toggle visibility), Submit button, Forgot Password link, optional `[OPTIONAL FUTURE SSO — PROVIDER TBD]` OIDC button placeholder (disabled until approved), generic error banner, browser compatibility note | Public |
| `UI-AUTH-02` | `/forgot-password` | Auth | `loginId`/email input, generic success message (no user enumeration) | Public |
| `UI-AUTH-03` | `/reset-password` | Auth | Token-validated new password + confirm password + live policy checklist | Public (token) |
| `UI-AUTH-04` | `/profile/security` | Auth | Change password form, Active Sessions list (device, IP, last active, Revoke button) | Authenticated |
| `UI-DSH-01`–`07` | `/dashboard` | Dashboard | Role-specific dashboard per [03-Dashboard-Designs.md](file:///d:/PC/Blogs/pacs/docs/03-Dashboard-Designs.md) | Authenticated |
| `UI-USR-01` | `/users` | User Mgmt | Search/filter table (role, scope, district/society/PACS, status), Create User, Edit, Reset Password, Deactivate/Activate | `users:view` |
| `UI-USR-02` | `/users/new` / `/:id/edit` | User Mgmt | `fullName`, `loginId`, `email`, `mobile`, `roleId`, **Scope Selector** (District/Society/PACS/Dept/Courses), permission overrides (CA only) | `users:create` / `update` |
| `UI-USR-03` | *(Modal on `/users`)* | User Mgmt | **Deactivation & Handover Modal (`WF-01`, `WF-02`):** displays pending complaints/files/assets, reassign selector, confirmation + mandatory reason | `users:update` |
| `UI-UPL-01` | `/uploads/new` | Data Upload | Entity type selector (configurable), drag-drop Excel/CSV + supporting attachments, progress bar, Download Template button (once approved `UQ-06`) | `uploads:upload` |
| `UI-UPL-02` | `/uploads/:id` | Data Upload | Summary cards (Total/Success/Rejected/Duplicate/Failed), tabbed row grid with exact field-level error badges, Export Rejected CSV/Excel | `uploads:view` |
| `UI-UPL-03` | `/uploads/:id/reupload` | Data Upload | Inline correction or corrected file re-upload linked to parent batch | `uploads:reupload` |
| `UI-UPL-04` | `/uploads` | Data Upload | Upload history table (ref, file name, entity, uploader, timestamp, status, counts) | `uploads:view` |
| `UI-CMP-01` | `/complaints` | Complaints | Filter bar (status, priority, overdue toggle, date range, district/society/PACS), KPI strip, paginated table with overdue badge | `complaints:view` |
| `UI-CMP-02` | `/complaints/new` | Complaints | Title, category, priority, jurisdiction (auto-locked to user scope), description, attachment uploader | `complaints:create` |
| `UI-CMP-03` | `/complaints/:id` | Complaints | Header with unique ref & status stepper, Details + Attachments tab, Assign/Escalate/Status modals, Submit Solution shortcut, Immutable Timeline/History tab | `complaints:view` |
| `UI-CMP-04` | `/complaints/pending` | Complaints | Focused queue of pending, rejected-rework, escalated & overdue complaints | `complaints:view` |
| `UI-SOL-01` | `/solutions` | Solutions | Filterable list of submitted solutions (pending verification, verified, rejected) | `solutions:view` |
| `UI-SOL-02` | `/complaints/:id/solution/new` | Solutions | Description, solution date, responsible officer (auto), supporting docs uploader | `solutions:create` |
| `UI-SOL-03` | `/solutions/:id` | Solutions | Complaint summary, solution details & attachments, version history comparison, Verify / Reject buttons with mandatory remarks | `solutions:view` / `verify` |
| `UI-NOT-01` | `/notifications` | Notifications | All / Unread tabs, Mark read / Mark all read, click-through to linked record | Authenticated |
| `UI-NOT-02` | `/settings/notification-rules` | Notifications | Rule table (event, module, channels, recipient roles, overdue offset, enabled toggle), Edit rule modal | `notifications:configure` |
| `UI-RPT-01` | `/reports` | Reports | Report type selector (District, Society, PACS, Complaints, Attendance, Bank Mismatch, Loan Types, Assets, Files), configurable reporting period & date filters, preview table/chart | `reports:view` |
| `UI-RPT-02` | `/reports/exports` | Reports | Export Excel / PDF modal (sync for small, async job for large), progress/download drawer | `reports:export` |
| `UI-RPT-03` | `/reports/history` | Reports | Historical generated reports list with applied filters, timestamp, status, Download button | `reports:view` |
| `UI-ATT-01` | `/attendance` | Attendance | Daily summary cards (Present/Absent/Missing/Delayed), District/Org filterable table; shows *"API not yet configured"* banner until `UQ-07` provided | `attendance:view` |
| `UI-ATT-02` | `/attendance/reports` | Attendance | Tabs: Daily, Monthly, Date-Range, Missing/Incomplete; Export Excel/PDF | `attendance:view` |
| `UI-ATT-03` | `/attendance/sync-logs` | Attendance | `api_logs` table (timestamp, status, fetched/inserted/failed, duration, error), Trigger Sync & Controlled Retry buttons | `attendance:sync` |
| `UI-BNK-01` | `/pacs-bank-status` | PACS/Bank | Summary counts (Matched, Mismatch, Missing Bank), **Run Comparison button** (`pacs_bank_status:compare` — `CNF-02`), filterable comparison grid; explicit notice: *"Comparison does not auto-modify statuses"* | `pacs_bank_status:view` |
| `UI-BNK-02` | `/pacs-bank-status/reports` | PACS/Bank | PACS-wise and Bank-wise mismatch reports + Excel/PDF export | `pacs_bank_status:view` |
| `UI-BNK-03` | `/pacs-bank-status/:id` | PACS/Bank | Side-by-side PACS vs Bank snapshot, Verification Status selector, Remarks input, Verification History timeline | `pacs_bank_status:verify` |
| `UI-BNK-04` | `/pacs-bank-status/import` | PACS/Bank | **Manual Bank Data Import Fallback (`WF-02`, SRS §8)** — *marked `[PENDING APPROVAL — UQ-08]`* | `pacs_bank_status:compare` |
| `UI-LON-01` | `/loan-types` | Loan/Bank | Configurable loan categories CRUD table, search/filter, active/inactive toggle | `loan_types:view` |
| `UI-LON-02` | `/bank-accounts` | Loan/Bank | Search/filter by district/society/PACS/loan type/status; **masked** account numbers by default; Add/Edit drawer; Audited "Reveal" button (only if permitted); Change History tab | `bank_accounts:view` |
| `UI-LON-03` | `/reports/loan-types` | Loan/Bank | Loan-type-wise bank account counts & status breakdown + export | `reports:view` |
| `UI-AST-01` | `/assets` | Assets | Asset register table (Asset ID, name, category, qty, location, assignee, status), search/filter, Register Asset button | `assets:view` |
| `UI-AST-02` | `/assets/new` / `/:id/edit` | Assets | Name, category, description, qty, location, jurisdiction, assigned dept/person, purchase date (optional), remarks (Asset ID auto-generated) | `assets:create` / `update` |
| `UI-AST-03` | `/assets/:id` | Assets | Asset details + **separate action controls (`CNF-04`)**: **Allocate / Transfer** (`assets:forward`), **Update Details / Status** (`assets:update` — excludes `DISPOSED`), **Dispose Asset** (`assets:dispose` — privileged confirmation modal + mandatory reason), Movement History timeline | `assets:view` + action perm |
| `UI-AST-04` | `/assets/reports` | Assets | Asset-wise and location-wise reports + export | `assets:view` |
| `UI-FIL-01` | `/files` | File Movement | Tabs: Inbox (pending ack), Outbox, Originated by My Unit, Currently Held, Participated, Overdue; shows File No., origin, current holder/dept, SLA status (`PRM-01`) | `files:view` |
| `UI-FIL-02` | `/files/new` | File Movement | Subject, category, description, initial dept/attachments (File No. auto-generated) | `files:create` |
| `UI-FIL-03` | `/files/:id` | File Movement | Origin vs. current holder/location banner, action buttons gated individually by permission: **Acknowledge Receipt** (`files:acknowledge`), **Forward** (`files:forward`), **Return** (`files:return`), **Approve** (`files:approve`), **Close** (`files:close`), Movement Timeline (`PRM-01`) | `files:view` + action perm |
| `UI-FIL-04` | `/files/reports` | File Movement | Department-wise and officer-wise file movement & aging reports + export | `files:view` |
| `UI-SET-01` | `/settings` | Settings | System config: session inactivity timeout, reporting period, SLA thresholds (`FR-084`, `FR-086`) | `settings:configure` |
| `UI-SET-02` | `/settings/masters` | Settings | Tabbed CRUD for **Districts**, **Societies**, **PACS** (profile edit via `pacs:update_profile`; status change via separate audited modal requiring `pacs:change_status` — `PRM-05`), and **Departments** (`REQ-01` — DB-driven, no hardcoding!) | `masters:view` / `configure` |
| `UI-SET-03` | `/settings/roles` | Settings | Role list, Permission matrix editor (checkbox grid per module/action), impact warning | `roles:configure` |
| `UI-SET-04` | `/audit-logs` | Audit | Read-only filterable log (user, role, module, action, record ref, outcome, date range), Diff viewer (redacted previous vs. updated JSON) | `audit:view` |
| `UI-ERR-01` | `/403` | System State | Unauthorized / out-of-scope access page with safe "Back to Dashboard" action (`WF-02`) | Authenticated |
| `UI-ERR-02` | `*` | System State | `404 Not Found` page with navigation recovery (`WF-02`) | Any |
| `UI-ERR-03` | *(Boundary)* | System State | `500 Server Error` page showing correlation `requestId` only (no stack traces) (`WF-02`) | Any |
| `UI-ERR-04` | *(Modal)* | System State | Session Expired / Re-authentication modal (idle timeout or revoked session) (`WF-02`) | Authenticated |
| `UI-ERR-05` | *(Inline/Modal)* | System State | `409 Conflict` (stale version refresh prompt) & `423 Locked` (attachment scan pending) states (`WF-02`) | Authenticated |

---

## 3. Do-Not-Invent Safeguards
- **Excel/CSV column mappings** (`UQ-06`) will be defined as configurable upload schemas after stakeholder approval.
- **External Attendance API & Bank API fields** (`UQ-07`, `UQ-08`) are isolated behind adapter interfaces until official documentation is received.
- **e-Course screens** (`UQ-02`) remain minimal placeholders until e-Course requirements are approved.

---

## 4. Responsive Layout Rules for Dense Screens (`WF-03`)

| Screen | Desktop (`>=1280px`) | Tablet (`768px–1279px`) | Mobile (`<768px`) |
|---|---|---|---|
| **`UI-UPL-02`** *(Upload Row Error Grid)* | Full tabular row grid with inline field-error tooltips and filter tabs | Horizontal scroll table with sticky `Row #` + `Status` columns | Stacked **row cards** showing Row #, status chip, expandable field errors, and primary action button |
| **`UI-SET-03`** *(Role-Permission Matrix)* | Full Module × Action checkbox matrix with sticky header row | Horizontally scrollable matrix with sticky `Module` column | **Module accordions** (one card per module) listing action toggles vertically with `44×44px` touch targets |
| **`UI-BNK-03`** *(PACS vs. Bank Comparison)* | Side-by-side 2-column comparison snapshot + timeline below | 2-column compact cards above full-width verification form | **Stacked vertical cards** (PACS Snapshot → Bank Snapshot → Mismatch Highlight → Verification Form → Timeline) |

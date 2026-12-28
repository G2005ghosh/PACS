# Task 3 — Role-Specific Dashboard Designs

**Status:** Draft for Stakeholder Approval (No implementation started)  
**Data Policy (User Rule 4 & SRS §3.5):** Every KPI card, chart, and table must be computed strictly from **live, authorized database records** and active integrations. When no records exist or an external API is not configured, show explicit empty states (e.g., *"No records available"* or *"Attendance API not yet configured"*), **never** mock/placeholder numbers.

---

## 1. Shared Responsive Shell & Layout Rules

| Breakpoint | Viewport Width | Sidebar Behavior | Header | KPI Grid | Tables & Charts |
|---|---|---|---|---|---|
| **Desktop** | `>= 1280px` | Persistent expanded left sidebar (`260px`) | Full bar with search, scope badge, notifications, profile menu | 4–5 cards/row | Side-by-side 2-col charts; full table columns |
| **Tablet** | `768px – 1279px` | Collapsible rail (`72px` icon mode) or drawer | Compact search icon, scope badge, notifications, profile | 2–3 cards/row | 1-col stacked charts; horizontal scroll with pinned key column |
| **Mobile** | `< 768px` | Hidden off-canvas drawer via hamburger button | Title + bell + drawer toggle; scope chip under title | 1–2 cards/row | Single-col charts; card-list or horizontal scroll tables; sticky action bar |

**Header Components (All Dashboards):**
- Active Role & Jurisdiction Badge (e.g., `Central Admin · All Districts`, `District User · [District Name]`, `PACS User · [PACS Name]`).
- Global Search (scoped strictly to user's permitted modules & jurisdiction).
- Notification Bell with live unread count dropdown.
- Quick Help / Current Reporting Period indicator (`FR-084`).
- User Profile Menu: Change Password (`FR-077`), Active Sessions, Logout (`FR-085`).

---

## 2. Dashboard 1 — Central / System Administrator (`UI-DSH-01`)
**Data Scope:** `{}` (Global — All Districts, Societies, PACS, Users)

- **Sidebar Menu (Full SRS §7):** Dashboard · User Management · Data Upload & Management · Complaint Management · Solution Management · Notifications · Reports & Analytics · Daily Attendance Reporting · PACS & Bank Status · Loan Type & Bank Accounts · Asset Inventory & Tracking · File Movement Monitoring · Settings & Administration (incl. Masters, Roles/Permissions, Notification Rules, Audit Logs) · **Role Dashboard Preview `[PROPOSED UX — CENTRAL_ADMIN ONLY]`** *(read-only layout inspection of all 7 SRS dashboards; does not impersonate real users or bypass authorization)*.
- **KPI Cards (All 9 SRS §3.5 Indicators):**
  1. Total Societies (Active / Inactive)
  2. Total PACS (Active / Inactive)
  3. Total Active Users (by role breakdown)
  4. Data Uploads (Successful / Rejected / Failed)
  5. Complaints (Total / Pending / Overdue / Resolved)
  6. Daily Attendance (Present / Absent / Missing / Sync Status)
  7. PACS vs. Bank Status (Matched / Mismatch / Missing Bank Record)
  8. Registered Assets (Active / Transferred / Damaged / Disposed)
  9. File Movement (Pending / Overdue / Closed)
- **Charts & Tables:**
  - *District-wise Performance Bar Chart:* Complaints resolved vs. pending, attendance compliance, mismatched bank status.
  - *Complaint Trend Line Chart:* Opened vs. resolved over selected period.
  - *Attendance Sync Health Card:* Last sync timestamp, success/failed API calls (`api_logs`), retry shortcut.
  - *Top Overdue Items Table:* Overdue complaints & overdue files across all districts (clickable to detail view).
  - *Recent Audit Activity Table:* Latest sensitive events (role changes, user deactivation, bank verification, asset transfers).
- **Filters:** Reporting period (`FR-084`), custom date range, District, Society, PACS, Module status.
- **Notifications:** Failed API syncs, escalated/overdue complaints, critical audit events, pending admin approvals.
- **Quick Actions:** Create User · Configure Master Data (incl. Departments) · Upload Data · Trigger Attendance Sync · Run Status Comparison (`pacs_bank_status:compare`) · View Audit Logs.
- **Reports:** Consolidated Executive Summary, District-wise, Society-wise, PACS-wise, Attendance, PACS/Bank Mismatch, Loan-type, Assets, File Movement, Audit Export (Excel/PDF).

---

## 3. Dashboard 2 — Society Administrator (`UI-DSH-02`)
**Data Scope:** `{ societyId: user.scope.societyId }` (Assigned Society & linked PACS only)

- **Sidebar Menu:** Dashboard · User Management (own society if approved) · Data Upload & Management · Complaint Management · Solution Management · Notifications · Reports & Analytics · Daily Attendance Reporting · PACS & Bank Status · Loan Type & Bank Accounts · Asset Inventory & Tracking · File Movement Monitoring. *(No Roles/Permissions, System Config, or Global Audit Logs).*
- **KPI Cards:**
  1. Linked PACS (Active / Inactive)
  2. Society Users (Active)
  3. Society Data Uploads (Successful / Rejected)
  4. Complaints (Open / Pending / Overdue / Resolved)
  5. Daily Attendance Received (Present / Absent / Missing)
  6. Bank Status Summary (Matched / Mismatch / Missing)
  7. Society Assets (Total / Active)
  8. Pending Files (Assigned to society)
- **Charts & Tables:**
  - *PACS Compliance Chart:* Attendance & upload status across child PACS.
  - *Complaints by Status Donut Chart.*
  - *Mismatched Bank Status Alert Table* (read/verify per permission; no auto status change).
  - *Pending & Overdue Complaints / Files Table.*
- **Filters:** Date range, reporting period, Child PACS, Status.
- **Notifications:** New complaints from society's PACS, solution verification requests, overdue reminders, rejected upload alerts.
- **Quick Actions:** Upload Society Data · Register Complaint · Verify Pending Solution (if permitted) · Forward File · Record Asset Movement.
- **Reports:** Society-wise Summary, Child PACS Status, Attendance, Complaints/Solutions, Bank Mismatch, Assets, Files (Excel/PDF).

---

## 4. Dashboard 3 — CEO / DRCs (`UI-DSH-03`)
**Data Scope:** **Pending Approval (`UQ-01`)** — Either `{}` (read/oversight across state) or `{ districtId }` / `{ societyId }` / `{ districtIds: [...] }`. Enforced strictly by user's assigned scope record.

- **Sidebar Menu:** Dashboard · User Directory (read-only) · Data Upload (View/Export) · Complaint Management · Solution Management · Notifications · Reports & Analytics · Daily Attendance Reporting · PACS & Bank Status · Loan Type & Bank Accounts · Asset Inventory & Tracking · File Movement Monitoring. *(No System Settings or Role Admin).*
- **KPI Cards:**
  1. Jurisdiction Societies / PACS Count
  2. Complaints (Pending / Escalated / Overdue / Closed)
  3. Solutions Awaiting Verification
  4. Attendance Rate & Delayed Units
  5. PACS vs. Bank Mismatches Awaiting Verification
  6. Files Pending Action / Overdue
  7. Total Assets Under Jurisdiction
- **Charts & Tables:**
  - *Escalated & Overdue Complaints Queue* (priority sorted).
  - *Verification Queue Table:* Solutions & PACS/Bank status discrepancies awaiting authorized verification.
  - *District/Society Comparison Chart* (within authorized jurisdiction).
  - *File Movement Bottleneck Table:* Files held beyond SLA by department/officer.
- **Filters:** Reporting period, Date range, District (if multi-district), Society, PACS, Severity/Overdue flag.
- **Notifications:** Escalations, pending verifications, overdue files, attendance anomalies, approval/rejection alerts.
- **Quick Actions:** Review Escalations · Verify Solution · Verify Bank Status Remark · Approve/Forward File · Export Executive Report.
- **Reports:** Executive Monitoring Summary, Escalation & Overdue Report, District/PACS Comparison, Attendance Compliance, Bank Mismatch Report, File Aging Report (Excel/PDF).

---

## 5. Dashboard 4 — District User (`UI-DSH-04`)
**Data Scope:** `{ districtId: user.scope.districtId }` (Strictly own District)

- **Sidebar Menu:** Dashboard · Data Upload & Management · Complaint Management · Solution Management · Notifications · Reports & Analytics · Daily Attendance Reporting · PACS & Bank Status · Loan Type & Bank Accounts (read/scoped) · Asset Inventory & Tracking · File Movement Monitoring.
- **KPI Cards:**
  1. District Societies & PACS Count
  2. District Uploads (Success / Rejected / Pending Correction)
  3. District Complaints (New / Assigned / Overdue / Resolved)
  4. Daily Attendance (Present / Absent / Missing in District)
  5. Bank Status Mismatches (in District)
  6. District Assets (Active / Transferred / Damaged)
  7. District Files (Pending / Overdue)
- **Charts & Tables:**
  - *PACS-wise Attendance & Missing Report Bar Chart.*
  - *Complaint Aging Table* (days pending, assigned officer, overdue badge).
  - *Rejected Upload Rows Awaiting Correction Table.*
  - *Active Files Assigned to District Office Table.*
- **Filters:** Date range, Society (within district), PACS (within district), Status, Category.
- **Notifications:** New district complaints, assigned files, missing attendance alerts, pending solution deadlines.
- **Quick Actions:** Upload District Data · Assign Complaint · Submit/Track Solution · Forward File · Allocate Asset.
- **Reports:** District-wise Summary, PACS-wise District Report, Daily/Monthly/Missing Attendance, Complaints, Bank Mismatch, Assets, File Movement (Excel/PDF).

---

## 6. Dashboard 5 — PACS User (`UI-DSH-05`)
**Data Scope:** `{ pacsId: user.scope.pacsId }` (Strictly own PACS only)

- **Sidebar Menu:** Dashboard · Data Upload & Management (own PACS) · Complaint Management (own) · Solution Management (view own complaint solutions) · Notifications · Reports & Analytics (own PACS) · Daily Attendance Reporting (own PACS) · PACS & Bank Status (own) · Loan Type & Bank Accounts (own, masked) · Asset Inventory & Tracking (own) · File Movement Monitoring (own).
- **KPI Cards:**
  1. My Open / Pending Complaints
  2. My Data Uploads (Success / Rejected needing correction)
  3. Today's Attendance Status (own PACS)
  4. Own PACS vs. Bank Account Status (Matched / Mismatch / Missing)
  5. Assigned Assets (Active count)
  6. Pending Files (Received / Sent)
- **Charts & Tables:**
  - *Recent Complaints & Resolution Status Table* (own PACS).
  - *Recent Upload History & Rejected Rows Action Table.*
  - *Own Bank Accounts Summary Table* (masked account numbers only, e.g., `XXXX-XXXX-4821`).
  - *Assigned Assets & Pending File Inbox Table.*
- **Filters:** Date range, Status, Record type.
- **Notifications:** Complaint status updates, solution submitted/verified/rejected, upload validation results, file received alerts, overdue reminders.
- **Quick Actions:** Register Complaint · Upload PACS Excel/CSV · Re-upload Rejected Rows · Register/Forward File · View Own Attendance.
- **Reports:** Own PACS Operational Summary, Own Attendance Report, Own Complaint History, Own Asset List (Excel/PDF).

---

## 7. Dashboard 6 — e-Course User (`UI-DSH-06`)
**Data Scope:** `{ assignedCourseIds: [...] }` — **Zero access** to PACS, Banking, Complaints, Assets, Attendance, or File Movement operational data.

> [!NOTE]
> **Pending Approval (`UQ-02`):** The SRS lists `e-Course users` in §2.1/§2.2 without functional requirements for courses. Below is a minimal, safe shell that avoids inventing course business logic until the department approves the e-Course specification.

- **Sidebar Menu:** Dashboard · My Assigned Courses *(placeholder awaiting approval)* · Notifications · Profile / Change Password.
- **KPI Cards:** Assigned Courses · Completed Courses · In-Progress Courses · Unread Notifications *(populated from real DB once e-Course module is specified and approved)*.
- **Charts & Tables:** Assigned Courses List (or empty-state message: *"e-Course module specification pending approval"*).
- **Filters:** Course status, Date range.
- **Notifications:** Course assignment & general system notifications only.
- **Quick Actions:** Open Assigned Course · View Notifications · Update Password.
- **Reports:** None in current SRS scope (awaiting approval).

---

## 8. Dashboard 7 — Other Authorized Users (`UI-DSH-07`)
**Data Scope:** Dynamic — derived strictly from the user's explicit `role.permissions` (or per-user overrides) and `user.scope` (`DEPARTMENT`, `CUSTOM`, or `SELF`).

- **Sidebar Menu:** Dynamically renders **only** the menu modules for which the user holds at least `<module>:view`.
- **KPI Cards:** Dynamically renders **only** KPI cards for permitted modules, scoped to the user's assigned jurisdiction/department. Zero cards shown if no module view permissions are assigned (with informative message to contact administrator).
- **Charts & Tables:** Modular widget grid mirroring granted permissions (e.g., an Asset Officer sees Asset widgets; a File Clerk sees File Movement Inbox & Overdue Files).
- **Filters:** Scoped to permitted entities and date range.
- **Notifications:** Only alerts linked to permitted modules & assigned items.
- **Quick Actions:** Only actions where user holds `<module>:create` / `forward` / `upload`, etc.
- **Reports:** Only reports for modules where user holds `<module>:export` or `reports:view`.

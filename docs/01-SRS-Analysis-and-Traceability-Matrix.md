# Task 1 — SRS Analysis & Requirement Traceability Matrix

**Source Document:** `BFMS_Pacs_System.docx` — *Centralized Cooperative Society & PACS Management and Monitoring System (SRS v1.0, Draft for development approval)*  
**Target Stack:** React.js (Web SPA) · Node.js / Express.js (TypeScript) · MongoDB Atlas · Redis · BullMQ<br/>
**Status:** Draft for Stakeholder Approval (No implementation started)

---

## 1. Document Summary & Core Objectives

The BFMS PACS System is a **centralized, web-only management, monitoring, and reporting application** covering cooperative societies, PACS, district-level authorities, and associated banking monitoring operations. It is intended for desktop and laptop browsers (Google Chrome, Microsoft Edge, Mozilla Firefox) with responsive layouts for tablet and mobile browsers.

**Core Capabilities (SRS §1.1):**
- Upload, validate, and manage structured data (Excel/CSV) and supporting documents.
- Monitor cooperative society and PACS activities across administrative hierarchy.
- Register, assign, escalate, resolve, verify, and close complaints.
- Manage structured solutions and automated rule-based notifications.
- Generate role-specific dashboards and downloadable reports (Excel/PDF).
- Monitor daily attendance via approved external API integration.
- Compare PACS master status against bank account status (flagging mismatches without auto-mutating status).
- Manage configurable loan types and associated protected bank account records.
- Maintain centralized asset inventory, allocation, and movement tracking.
- Monitor official file movement between departments and officers.

---

## 2. Scope Boundaries

### 2.1 In-Scope (Current Release)
- Integrated single web application (not separate disconnected apps).
- Responsive UI for desktop, tablet, and mobile browsers.
- All 10 functional modules (`FR-001` to `FR-074`) + 12 common system requirements (`FR-075` to `FR-086`).
- Role-based and jurisdiction-scoped access control.
- Audit logging and change history.
- File-based Excel/CSV import and export.
- Architecture prepared for future approved integrations (Attendance API, Bank Data/API, Email, SMS, and future Razorpay payment gateway boundary — **inactive** in current scope).

### 2.2 Explicit Scope Exclusions (SRS §1.2, §13 & User Rules)
| # | Exclusion | Rule Source |
|---|---|---|
| EX-01 | Native Android application | SRS §1.2, §13 |
| EX-02 | Native iOS application | SRS §1.2, §13 |
| EX-03 | Online payment gateway / Razorpay in current scope | SRS §13, User Rule 6 |
| EX-04 | Direct financial transactions | SRS §13 |
| EX-05 | Automatic changes to bank account status from comparison | SRS §3.7, §13 |
| EX-06 | Automatic changes to PACS status from comparison | SRS §3.7, §13 |
| EX-07 | Integration with unspecified third-party systems | SRS §13 |
| EX-08 | Hardcoded district, society, PACS, or loan master data | SRS §16, User Rule 5 |
| EX-09 | Fake/mock data in production dashboards | SRS §3.5, User Rule 4 |

### 2.3 External Dependencies (SRS §13)
1. Final approved organizational hierarchy and CEO/DRC reporting permissions.
2. Authoritative master data for Districts, Societies, and PACS (plus initial Loan Types).
3. Attendance API documentation, authentication credentials, payload schema, and access permissions.
4. Bank data/API availability (or approval of manual/file-based import fallback).
5. Approved Email service provider and SMS gateway credentials (if enabled beyond in-app notifications).
6. Final confirmation of required report formats, templates, and SLA/overdue thresholds.

---

## 3. User Roles Extracted from SRS (§2.1, §2.2)

| Role Code | SRS Role Name | Expected Access (SRS §2.2) | Jurisdiction Isolation Note |
|---|---|---|---|
| `CENTRAL_ADMIN` | Central / System Administrator | Full system control, configuration, and monitoring | Global (`ALL`) |
| `SOCIETY_ADMIN` | Society Administrator (SA) | Manage assigned society information | Assigned Society (`SOCIETY`) |
| `CEO_DRC` | CEO / DRCs | View and manage authorized administrative information | Pending approval: assigned jurisdiction (`DISTRICT`/`SOCIETY`/`ALL`) |
| `DISTRICT_USER` | District User | District-wise monitoring and reporting | Assigned District (`DISTRICT`) |
| `PACS_USER` | PACS User | Own PACS data, status, and activities | Assigned PACS (`PACS`) |
| `ECOURSE_USER` | e-Course User | Access assigned course functionality | Assigned courses only (`COURSE_ONLY`) |
| `OTHER_USER` | Other Authorized Users | Access only assigned modules | Explicitly assigned modules & scope (`CUSTOM`) |

> **Governance Rule (SRS §2.2):** Users must **not** view or modify records outside their assigned jurisdiction unless specifically authorized.

---

## 4. Complete Functional Requirements Traceability Matrix (`FR-001` – `FR-086`)

Every single functional requirement from SRS §3.1–§3.10 and §4 is listed below with zero omissions.

### 4.1 Module 3.1 — Data Upload & Data Management
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-001 | Upload Excel (`.xlsx`/`.xls`) and CSV files | CA, SA, CEO/DRC, DU, PU (by perm) | `data_uploads`, `upload_rows` | `/api/v1/uploads` | `UI-UPL-01` | P5 |
| FR-002 | Support document and attachment uploads | All authorized roles | `attachments`, `data_uploads` | `/api/v1/attachments` | `UI-UPL-01`, reusable | P5 |
| FR-003 | Validate mandatory fields before accepting data | System | `upload_rows` | `/api/v1/uploads/:id/validate` | `UI-UPL-02` | P5 |
| FR-004 | Identify duplicate records | System | `upload_rows`, target collections | `/api/v1/uploads/:id/validate` | `UI-UPL-02` | P5 |
| FR-005 | Display successful, rejected, and failed records | CA, SA, CEO/DRC, DU, PU (scoped) | `data_uploads`, `upload_rows` | `/api/v1/uploads/:id/rows` | `UI-UPL-02` | P5 |
| FR-006 | Correct and re-upload rejected records | Authorized uploader / admin | `data_uploads`, `upload_rows` | `/api/v1/uploads/:id/reupload` | `UI-UPL-03` | P5 |
| FR-007 | Maintain upload history (user, date, time, file name) | Scoped authorized users, CA | `data_uploads`, `audit_logs` | `/api/v1/uploads` | `UI-UPL-04` | P5 |
| FR-008 | Uploaded information accessible strictly per user permissions | System (RBAC + Scope) | All target collections | Middleware | All list screens | P5 |

### 4.2 Module 3.2 — Complaint Management
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-009 | Register complaints | Authorized users (scoped) | `complaints` | `POST /api/v1/complaints` | `UI-CMP-02` | P5 |
| FR-010 | Assign unique complaint/reference number | System | `complaints`, `counters` | Server-generated | `UI-CMP-01`, `UI-CMP-02` | P5 |
| FR-011 | Assign complaints to appropriate officer or department | CA, SA, CEO/DRC, DU | `complaints`, `complaint_history` | `POST /api/v1/complaints/:id/assign` | `UI-CMP-03` | P5 |
| FR-012 | Upload supporting documents on complaints | Submitter / Assigned officer | `attachments`, `complaints` | `/api/v1/attachments` | `UI-CMP-02`, `UI-CMP-03` | P5 |
| FR-013 | Update complaint status | Authorized officers | `complaints`, `complaint_history` | `PATCH /api/v1/complaints/:id/status` | `UI-CMP-03` | P5 |
| FR-014 | Maintain complaint history and remarks | System | `complaint_history` | `GET /api/v1/complaints/:id/history` | `UI-CMP-03` | P5 |
| FR-015 | Identify pending and overdue complaints | System (SLA rule) | `complaints` | `GET /api/v1/complaints?overdue=true` | `UI-CMP-01`, `UI-CMP-04` | P5 |
| FR-016 | Support complaint escalation | Authorized officers / System | `complaints`, `complaint_history`, `notifications` | `POST /api/v1/complaints/:id/escalate` | `UI-CMP-03` | P5 |

### 4.3 Module 3.3 — Solution Management
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-017 | Submit solutions against assigned complaints | Assigned officer | `solutions`, `complaints` | `POST /api/v1/solutions` | `UI-SOL-02` | P6 |
| FR-018 | Capture description, date, responsible officer, supporting docs | Assigned officer | `solutions`, `attachments` | `POST /api/v1/solutions` | `UI-SOL-02` | P6 |
| FR-019 | Verify or reject submitted solutions | Authorized verifier | `solutions`, `complaints`, `complaint_history` | `POST /api/v1/solutions/:id/verify` | `UI-SOL-03` | P6 |
| FR-020 | Maintain previous solution records (versioned/immutable) | System | `solutions` | `GET /api/v1/solutions` | `UI-SOL-01`, `UI-SOL-03` | P6 |
| FR-021 | Keep unresolved complaints visible in pending reports | System | `complaints`, `solutions` | `GET /api/v1/reports/complaints` | `UI-RPT-01`, `UI-CMP-04` | P6 |

### 4.4 Module 3.4 — Notification Management
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-022 | Generate notifications for new complaints | System | `notifications` | Event-driven | `UI-NOT-01` | P6 |
| FR-023 | Generate notifications on complaint assignment or update | System | `notifications` | Event-driven | `UI-NOT-01` | P6 |
| FR-024 | Send reminders for pending tasks and overdue submissions | System (Scheduler) | `notifications`, `notification_rules` | BullMQ + Redis worker job | `UI-NOT-01` | P6 |
| FR-025 | Notify users for relevant approvals and rejections | System | `notifications` | Event-driven | `UI-NOT-01` | P6 |
| FR-026 | Configure notification rules (channels, triggers, cadence) | CA | `notification_rules` | `/api/v1/notification-rules` | `UI-NOT-02` | P6 |

### 4.5 Module 3.5 — Reporting and Dashboard
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-027 | Role-specific dashboard for each user | All 7 roles | Aggregations across scoped collections | `GET /api/v1/dashboard` | `UI-DSH-*` | P7 |
| FR-028 | Central dashboard displays consolidated indicators | CA (and authorized CEO/DRC) | Aggregations | `GET /api/v1/dashboard/central` | `UI-DSH-01` | P7 |
| FR-029 | Generate district-wise reports | CA, CEO/DRC, DU (own district) | Scoped collections | `GET /api/v1/reports/district` | `UI-RPT-01` | P7 |
| FR-030 | Generate PACS-wise and society-wise reports | CA, SA, CEO/DRC, DU, PU (own) | Scoped collections | `GET /api/v1/reports/organization` | `UI-RPT-01` | P7 |
| FR-031 | Support date-wise filtering on reports | All report users | Scoped collections | Query params | `UI-RPT-01` | P7 |
| FR-032 | Support Excel and PDF downloads | Authorized users | `report_jobs` (durable history) + BullMQ/Redis | `POST /api/v1/reports/export` | `UI-RPT-02` | P7 |
| FR-033 | Show pending, completed, and overdue activities | All report users | `complaints`, `files`, `attendance`, etc. | `GET /api/v1/reports/*` | `UI-RPT-01` | P7 |
| FR-034 | View historical reports | Authorized users | `report_jobs` (durable history), snapshots/queries | `GET /api/v1/reports/history` | `UI-RPT-03` | P7 |

### 4.6 Module 3.6 — Daily Attendance Reporting (API Integration)
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-035 | Integrate with existing attendance system via approved API | System | `api_logs`, `attendance` | Adapter | `UI-ATT-03` | P8 |
| FR-036 | Fetch daily attendance automatically (scheduled) | System (Worker) | `attendance`, `api_logs` (durable history) | BullMQ + Redis worker / Trigger | `UI-ATT-03` | P8 |
| FR-037 | Display attendance district-wise and organization-wise | CA, SA, CEO/DRC, DU, PU (scoped) | `attendance` | `GET /api/v1/attendance` | `UI-ATT-01` | P8 |
| FR-038 | View daily, monthly, and date-range reports | Scoped users | `attendance` | `GET /api/v1/attendance/reports` | `UI-ATT-02` | P8 |
| FR-039 | Identify missing, incomplete, or delayed attendance data | System | `attendance`, `pacs` | `GET /api/v1/attendance/missing` | `UI-ATT-02` | P8 |
| FR-040 | Maintain API synchronization history | CA, Admin | `api_logs` | `GET /api/v1/attendance/sync-logs` | `UI-ATT-03` | P8 |
| FR-041 | Log failed API requests and allow controlled retry | System / CA | `api_logs` | `POST /api/v1/attendance/sync/:id/retry` | `UI-ATT-03` | P8 |

### 4.7 Module 3.7 — PACS and Bank Account Status Comparison
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-042 | Maintain PACS master records (profile updates separated from status mutation) | CA, SA (scoped, profile only unless `pacs:change_status` approved) | `pacs` | `/api/v1/masters/pacs`, `/api/v1/masters/pacs/:id/status` | `UI-SET-02` | P9 |
| FR-043 | Maintain corresponding bank account records | CA, authorized users | `bank_accounts` | `/api/v1/bank-accounts` | `UI-LON-02` | P9 |
| FR-044 | Compare PACS status with bank account status | System / Authorized user | `pacs_bank_status` | `POST /api/v1/pacs-bank-status/compare` | `UI-BNK-01` | P9 |
| FR-045 | Identify matching records | System | `pacs_bank_status` | `GET /api/v1/pacs-bank-status` | `UI-BNK-01` | P9 |
| FR-046 | Identify mismatched or missing bank records | System | `pacs_bank_status` | `GET /api/v1/pacs-bank-status` | `UI-BNK-01` | P9 |
| FR-047 | Display PACS-wise and bank-wise comparison reports | Scoped authorized users | `pacs_bank_status` | `GET /api/v1/pacs-bank-status/reports` | `UI-BNK-02` | P9 |
| FR-048 | Record remarks and manual verification status (NO auto-change) | Authorized verifier | `pacs_bank_status` | `PATCH /api/v1/pacs-bank-status/:id/verify` | `UI-BNK-03` | P9 |
| FR-049 | Maintain history of status changes and verification | System | `pacs_bank_status` (history) / `audit_logs` | `GET /api/v1/pacs-bank-status/:id/history` | `UI-BNK-03` | P9 |

### 4.8 Module 3.8 — Loan Type and Bank Account Management
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-050 | Maintain configurable list of loan types | CA / Authorized admin | `loan_types` | `/api/v1/loan-types` | `UI-LON-01` | P9 |
| FR-051 | Add and update loan categories | CA / Authorized admin | `loan_types` | `POST/PATCH /api/v1/loan-types` | `UI-LON-01` | P9 |
| FR-052 | Maintain relevant bank account information (masked/encrypted) | CA / Authorized users | `bank_accounts` | `/api/v1/bank-accounts` | `UI-LON-02` | P9 |
| FR-053 | Associate bank accounts with PACS or organization | CA / Authorized users | `bank_accounts`, `pacs`, `societies` | `/api/v1/bank-accounts` | `UI-LON-02` | P9 |
| FR-054 | Search and filter loan & bank account records | Scoped authorized users | `loan_types`, `bank_accounts` | Query params | `UI-LON-01`, `UI-LON-02` | P9 |
| FR-055 | Generate loan-type-wise reports | Scoped authorized users | `loan_types`, `bank_accounts` | `GET /api/v1/reports/loan-types` | `UI-LON-03` | P9 |
| FR-056 | Maintain record creation and modification history | System | `audit_logs`, history subdoc/collection | `GET /api/v1/bank-accounts/:id/history` | `UI-LON-02` | P9 |

### 4.9 Module 3.9 — Asset Inventory and Tracking
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-057 | Maintain centralized asset register | CA, SA, DU, PU (scoped) | `assets` | `/api/v1/assets` | `UI-AST-01` | P10 |
| FR-058 | Unique asset identification number per asset | System | `assets`, `counters` | Server-generated | `UI-AST-02` | P10 |
| FR-059 | Capture name, category, description, quantity, location | Authorized users | `assets` | `POST/PATCH /api/v1/assets` | `UI-AST-02` | P10 |
| FR-060 | Record assigned department or responsible person | Authorized users | `assets` | `POST/PATCH /api/v1/assets` | `UI-AST-02` | P10 |
| FR-061 | Record asset allocation and movement | Authorized users | `asset_movements`, `assets` | `POST /api/v1/assets/:id/move` | `UI-AST-03` | P10 |
| FR-062 | Update asset status (Active, Transferred, Damaged, Disposed) | Authorized users | `assets`, `asset_movements` | `PATCH /api/v1/assets/:id/status` | `UI-AST-03` | P10 |
| FR-063 | Maintain complete asset history | System | `asset_movements`, `audit_logs` | `GET /api/v1/assets/:id/history` | `UI-AST-03` | P10 |
| FR-064 | Generate asset-wise and location-wise reports | Scoped authorized users | `assets`, `asset_movements` | `GET /api/v1/reports/assets` | `UI-AST-04` | P10 |

### 4.10 Module 3.10 — File Movement Monitoring
| FR ID | Requirement Description | Primary Roles | Primary DB Collection(s) | API Prefix | UI Screen ID | Phase |
|---|---|---|---|---|---|---|
| FR-065 | Register a new official file | Authorized users | `files` | `POST /api/v1/files` | `UI-FIL-02` | P10 |
| FR-066 | Assign unique file/reference number | System | `files`, `counters` | Server-generated | `UI-FIL-01`, `UI-FIL-02` | P10 |
| FR-067 | Forward files to authorized officers or departments | Sender / Current holder | `files`, `file_movements` | `POST /api/v1/files/:id/forward` | `UI-FIL-03` | P10 |
| FR-068 | Record sender and receiver on every movement | System | `file_movements` | Server-enforced | `UI-FIL-03` | P10 |
| FR-069 | Record date and time of each movement | System | `file_movements` | Server-timestamp | `UI-FIL-03` | P10 |
| FR-070 | Update file status and add remarks | Authorized officer | `files`, `file_movements` | `PATCH /api/v1/files/:id/status` | `UI-FIL-03` | P10 |
| FR-071 | Display current file location and responsible officer | Scoped users | `files` | `GET /api/v1/files/:id` | `UI-FIL-01`, `UI-FIL-03` | P10 |
| FR-072 | Identify pending and overdue files | System (SLA rule) | `files` | `GET /api/v1/files?overdue=true` | `UI-FIL-01`, `UI-FIL-04` | P10 |
| FR-073 | Maintain complete file movement history | System | `file_movements` | `GET /api/v1/files/:id/history` | `UI-FIL-03` | P10 |
| FR-074 | Generate department-wise and officer-wise reports | Scoped authorized users | `files`, `file_movements` | `GET /api/v1/reports/files` | `UI-FIL-04` | P10 |

### 4.11 Common System Requirements (SRS §4)
| FR ID | Requirement | Module / Area | DB Collection(s) | API Prefix | Phase |
|---|---|---|---|---|---|
| FR-075 | User creation and management | User Management | `users` | `/api/v1/users` | P4 |
| FR-076 | Role and permission management | Settings / RBAC | `roles`, `permissions` | `/api/v1/roles`, `/api/v1/permissions` | P4 |
| FR-077 | Password change and reset | Auth | `users`, `password_reset_tokens` | `/api/v1/auth/password/*` | P4 |
| FR-078 | Search and advanced filters | Global cross-module | Indexed collections | Query parameters | P4–P10 |
| FR-079 | Data export to Excel and PDF | Reports / Lists | `report_jobs` (durable history) + BullMQ/Redis | `/api/v1/reports/export` | P7 |
| FR-080 | Audit log for important activities | Security / Audit | `audit_logs` | `/api/v1/audit-logs` | P4+ |
| FR-081 | Document and attachment management | Cross-module | `attachments` | `/api/v1/attachments` | P5 |
| FR-082 | Master data management (District, Society, PACS, Department, Loan) | Settings | `districts`, `societies`, `pacs`, `departments`, `loan_types` | `/api/v1/masters/*` | P3–P4 |
| FR-083 | Record history and change tracking | Cross-module | `*_history`, `audit_logs` | `/:id/history` endpoints | P4+ |
| FR-084 | Configurable reporting periods | Settings / Reports | `system_settings` | `/api/v1/settings` | P7 |
| FR-085 | Session management and logout | Auth | `sessions` | `/api/v1/auth/logout`, `/api/v1/auth/sessions` | P4 |
| FR-086 | System-level configuration | Settings | `system_settings` | `/api/v1/settings` | P4 |

---

## 5. Non-Functional Requirements (SRS §5)

| NFR ID | Category | Requirement | Architectural Response |
|---|---|---|---|
| NFR-SEC-01 | Security | Secure authentication & password storage | Argon2id (unique CSPRNG salt + separately managed pepper with versioning), Redis-backed distributed rate limiting/lockout, asymmetric JWT (`RS256`/`EdDSA`) + HttpOnly refresh cookie + optional future OIDC SSO pattern (`TBD`) |
| NFR-SEC-02 | Security | Role-based & jurisdiction authorization | Dual-layer middleware (Permission + Scope injection) |
| NFR-SEC-03 | Security | HTTPS encrypted communication | TLS 1.2/1.3 termination, HSTS headers |
| NFR-SEC-04 | Security | Session timeout after configurable inactivity | Server-side `sessions.lastActivityAt` + configurable TTL in `system_settings` |
| NFR-SEC-05 | Security | Audit logs for sensitive operations | Append-only `audit_logs`, immutable via API |
| NFR-SEC-06 | Security | Confidential bank info protection | AES-256-GCM encryption at rest, masked API responses, audited reveal |
| NFR-SEC-07 | Security | Regular security testing | SAST, dependency audit, OWASP ZAP/pen-test before go-live |
| NFR-PERF-01 | Performance | Efficient page load, search, and filtering | Compound indexes matching scope + filters, cursor/offset pagination |
| NFR-PERF-02 | Performance | Background processing for large reports | BullMQ + Redis async worker queue paired with durable MongoDB `report_jobs` history & polling/notification |
| NFR-PERF-03 | Performance | Upload progress and clear errors | Chunked/streaming upload feedback + row-level validation report |
| NFR-PERF-04 | Performance | Non-blocking API synchronization | BullMQ + Redis scheduled worker process separate from Express request loop (durable history in `api_logs`) |
| NFR-AVAIL-01 | Availability | Regular DB & attachment backups + DR | MongoDB Atlas continuous backups + object storage versioning + DR drills |
| NFR-COMPAT-01 | Compatibility | Chrome, Edge, Firefox (current versions) | Standard React SPA, responsive CSS breakpoints (Desktop/Tablet/Mobile) |
| NFR-SCALE-01 | Scalability | Add districts, societies, PACS, users, modules | Modular monolith, data-driven master tables, zero hardcoded hierarchy |

---

## 6. Acceptance Criteria Summary (SRS §11)

Every module is complete **only** when it passes functional, integration, security, and UAT verification:
- **Login:** Role-specific authentication works; unauthorized access denied.
- **User Management:** Admin can create, edit, deactivate, assign roles and scopes.
- **Data Upload:** Valid Excel/CSV rows import; mandatory/duplicate/invalid rows rejected and downloadable for correction/re-upload.
- **Complaints:** Registration, unique ID, assignment, escalation, status updates, remarks, closure, and full history work end-to-end.
- **Solutions:** Submitted solutions are recorded, verified/rejected, and unresolved complaints stay in pending reports.
- **Notifications:** Relevant alerts reach only authorized recipients across enabled channels.
- **Reports:** District/society/PACS/date filters and Excel/PDF exports match live records.
- **Attendance:** Approved API fetches and reconciles attendance; failures logged & retryable.
- **PACS/Bank:** Matching, mismatch, and missing records flagged accurately; **no automatic status changes**.
- **Loan/Bank:** Configurable loan types and masked/protected bank accounts managed and reported.
- **Assets:** Unique IDs, allocation, movement, status updates, and complete history maintained.
- **File Movement:** Every transfer records sender, receiver, timestamp, status, remarks, and location.
- **Security:** Horizontal & vertical privilege escalation prevented.
- **Audit:** All sensitive activities logged immutably.

---

## 7. Explicit Assumptions, Gaps & Unresolved Questions (`PENDING APPROVAL`)

These items are **NOT** defined in the SRS and must **NOT** be guessed or hardcoded during development. Every item below carries a **recommended solution** for stakeholder sign-off; **none are approved yet**:

| ID | Issue / Unresolved Gap | Affected Modules & FRs | Risk if Unresolved | Recommended Solution & Rationale | Approval Owner | Blocked Until Approved |
|---|---|---|---|---|---|---|
| **UQ-01** | Exact jurisdiction, approval rights & Audit Log visibility for **CEO / DRCs** (`CNF-03`) | RBAC, Dashboard 3, Complaints, Files, Audit (`FR-027`, `067`–`070`, `080`) | Over-privileged cross-district access or blocked operational approvals | Scope `CEO_DRC` to assigned District/Society; keep `audit:view` restricted to `CENTRAL_ADMIN` initially (least privilege) | Dept / Nodal Officer | Final `CEO_DRC` role seed & `audit_logs` / `files:approve` grants |
| **UQ-02** | **e-Course users** appear in §2.1–§2.2, but zero functional requirements/schema exist in §3 or §6 | RBAC, Dashboard 6, `ecourse_enrollments` (`ADR-05`) | Inventing unapproved LMS features | Defer functional e-Course module (`ADR-05`); keep `COURSE_ONLY` fail-closed isolation (`PRM-03`) | Dept / PM | Any e-Course APIs, collections, or course UI |
| **UQ-03** | SRS §6 mandates a **normalized relational DB**, whereas target stack is **MongoDB Atlas** (`ADR-01`) | All backend models & transactions (`docs/04`, `19`) | Architectural non-compliance & missing FK safeguards | Approve **MongoDB Atlas** (`M10+`, TypeScript/Mongoose) with formal SRS §6 deviation waiver + service-layer FK checks (`DB-04`–`06`) | PM / Dept / Tech Lead | All Phase 3+ backend schema & Mongoose coding |
| **UQ-04** | Exact **SLA / overdue thresholds** for Complaints, Files, and Attendance delay | Complaints (`FR-015`), Files (`FR-072`), Attendance (`FR-039`), Notifications (`FR-024`) | Arbitrary overdue flags & reminder spam | Store configurable SLA days/hours in `system_settings` (defaults e.g. 7d complaint / 5d file / 4h attendance delay) | Department | Final production reminder job thresholds |
| **UQ-05** | Exact **complaint escalation hierarchy** & auto- vs. manual escalation rules | Complaints (`FR-016`), Notifications (`FR-022`–`025`) | Dead-end escalations or wrong officer routing | Support manual escalation + optional rule-driven escalation via `system_settings` | Department | Auto-escalation worker rules |
| **UQ-06** | Official **Excel/CSV column templates** & duplicate-matching keys per entity | Data Upload (`FR-001`–`006`) | Rejected imports or duplicate PACS/account rows | Define data-driven template registry & composite duplicate keys (e.g. `pacsCode`, `accountNumberHash + ifscCode`) | Department | Production `.xlsx`/`.csv` import parser rules |
| **UQ-07** | **Attendance API** docs, endpoint, auth, sync cadence & payload schema | Attendance (`FR-035`–`041`), `attendance`, `api_logs` | Broken sync or false `0%` attendance metrics | Use proposed adapter interface (`07`); keep missing/unavailable units as `API N/A` (never `0`) | Attendance Provider | Phase 8 live Attendance sync implementation |
| **UQ-08** | **Bank Data/API** availability vs. manual/file import fallback | PACS & Bank (`FR-043`–`049`), Loans & Banks (`FR-052`) | Blocked bank reconciliation | Use proposed Bank API adapter + authorized manual CSV/Excel import fallback (`UI-BNK-04`), never auto-mutating status | Bank / Department | Phase 9 live Bank API integration |
| **UQ-09** | Approved **Email service** and **SMS gateway** providers & templates | Notifications (`FR-022`–`026`), Auth Reset (`FR-077`) | Unreachable external alerts & password-reset links | Launch with In-App notifications + pluggable `EmailSmsAdapter` (`07`); single-use copy-once setup link fallback (`SEC-10`) | PM / IT | Live Email/SMS dispatch |
| **UQ-10** | Roles authorized to **unmask full bank account numbers** & mandatory **MFA** policy | Bank Accounts (`FR-052`, §3.8), Security (`SEC-07`) | Unauthorized plaintext financial data exposure | Restrict `bank_accounts:reveal_sensitive` to `CENTRAL_ADMIN` only, requiring non-empty reason + step-up MFA + audit log | Dept / Security | Enabling `POST /bank-accounts/:id/reveal` |
| **UQ-11** | Initial authoritative lists/codes for Districts, Societies, PACS, Departments, Loan Types | Masters (`FR-082`), all scoped modules | Hardcoded or inconsistent master codes | Zero hardcoding; import official CSV/JSON master lists via Admin UI/CLI seed after sign-off | Department | Production master data import |
| **UQ-12** | Expected user count, concurrent sessions, volume, **retention period & RPO/RTO** | Atlas Tier (`ADR-02`), Backups (`§5.3`), Audit retention (`DB-11`) | Under-provisioned DB or non-compliant retention | Provision Atlas **M10+** for staging/prod (PITR + VPC peering) with 7-year audit cold-archival default | PM / IT | Production Atlas cluster provisioning |
| **UQ-13** | Official **PDF/Excel report layouts**, branding & **financial year** definition | Reports (`FR-029`–`034`, `079`, `084`) | Unusable official printouts | Configurable `reporting.financialYearStartMonth` (default Apr–Mar) + standard tabular/summary templates | Department | Final PDF/Excel report template freeze |

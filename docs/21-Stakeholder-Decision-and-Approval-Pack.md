# BFMS PACS — Stakeholder Decision and Approval Pack

**Document ID:** `docs/21`  
**Date:** 2026-12-30  
**Project:** BFMS PACS — Centralized Cooperative Society & PACS Management System  
**Prepared For:** Project Manager, Department / Nodal Officer, Security Lead, IT Operations, External Providers, and Technical Lead  
**Backend Status:** **NOT STARTED** (`NOT READY` — awaiting formal decisions below)  
**Official SRS Roles:** All **7 official SRS roles** (`CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER`, `OTHER_USER`) remain unchanged.

---

## 1. Purpose & How to Use This Pack

Before production backend development begins, **20 unique tracked decisions** are governed by this pack: **`1` internal technical decision (`ADR-04`: BullMQ + Redis) is now `APPROVED` under project-owner technical direction** *(Redis is not yet provisioned)*, leaving **`19` unique pending decisions** that must be formally decided and recorded by stakeholders, governance owners, and external providers.

### Understanding the Counts (`15` Register Rows vs. `20` Tracked Decisions)
In [00-Executive-Summary-and-Approval-Checklist.md](file:///d:/PC/Blogs/pacs/docs/00-Executive-Summary-and-Approval-Checklist.md) §5, the summary table groups a few related items into **15 rows** (for example, `UQ-04 / UQ-05`, `UQ-07 / UQ-08 / UQ-09`, `UQ-11 / UQ-13`, and `PROPOSED UX`). When unbundled cleanly without double-counting paired IDs (`ADR-01/UQ-03`, `ADR-02/UQ-12`, `ADR-05/UQ-02`), there are **20 unique tracked decisions**:
- **`1` `APPROVED` Internal Technical Decision (`ADR-04`)** — background job queue architecture (**BullMQ + Redis**, paired with MongoDB `report_jobs`/`api_logs` durable history and Redis `SET NX PX` `sync_locks`), **`APPROVED`** under **Project-Owner Technical Direction** *(Redis not yet provisioned)*.
- **`19` `PENDING` Stakeholder / Governance / External Dependency Decisions** (business rules, SRS §6 deviation waiver, security policies, hosting, external APIs, and proposed UX items).

---

## 2. Consolidated Approval Tracker (`20` Tracked Decisions: `1` `APPROVED`, `19` `PENDING`)

| Decision ID | Decision | Decision Type | Responsible Approver | Status | Date | Remarks |
|---|---|---|---|---|---|---|
| **ADR-01 (`UQ-03`)** | Approve MongoDB Atlas (`Node.js + Express + TypeScript + Mongoose + Redis + BullMQ`) & SRS §6 Relational-DB Waiver | Stakeholder / Architecture | Project Manager, Department / Nodal Officer, Technical Lead | **PROPOSED — NOT APPROVED** | — | Owner selected MongoDB Atlas; formal SRS §6 waiver required (Atlas not yet provisioned) |
| **ADR-02 (`UQ-12`)** | MongoDB Atlas Production Tier, Scale Targets, Retention, RPO & RTO | Stakeholder / Infra | Project Manager, IT Operations | **PENDING** | — | M0 dev / M10+ staging & prod recommended |
| **ADR-03** | Private Object Storage for File Uploads, Attachments & Exports | Stakeholder / Infra | IT Operations, Security Lead | **PENDING** | — | Private S3-compatible bucket recommended |
| **ADR-04** | Background Job / Cron Queue Implementation (`BullMQ + Redis`, with MongoDB `report_jobs`/`api_logs` durable history) | **Internal Technical** | Project Owner / Technical Lead | **APPROVED** | **2026-12-30** | Approved under project-owner technical direction; Redis not yet provisioned |
| **ADR-05 (`UQ-02`)** | e-Course Module Scope & Requirements | Stakeholder / Scope | Department / Nodal Officer, Project Manager | **PENDING** | — | Defer functional module until formal FRs exist |
| **ADR-06** | Dormant Future Razorpay Integration Boundary | Stakeholder / Scope | Project Manager, Department / Nodal Officer | **PENDING** | — | Keep dormant adapter interface only; zero active payment code |
| **UQ-01 (`CNF-03`)** | `CEO_DRC` Jurisdiction, Approval Rights & Audit Log Visibility | Stakeholder / Governance | Department / Nodal Officer | **PENDING** | — | Also unblocks `CNF-05` file approve/close roles |
| **PRM-05 (SA)** | Whether `SOCIETY_ADMIN` May Edit PACS Profile Information | Stakeholder / Governance | Department / Nodal Officer | **PENDING** | — | Privileged status change stays separate (`pacs:change_status`) |
| **CNF-04 (SA/DU)** | Which Roles May Dispose Assets (`assets:dispose`) | Stakeholder / Governance | Department / Nodal Officer | **PENDING** | — | Disposal already separated from normal status updates |
| **UQ-04** | Exact SLA & Overdue Thresholds (Complaints, Files, Attendance) | Stakeholder / Business Rule | Department / Nodal Officer | **PENDING** | — | Configurable via `system_settings` |
| **UQ-05** | Complaint Escalation Hierarchy & Auto-Escalation Rules | Stakeholder / Business Rule | Department / Nodal Officer | **PENDING** | — | Manual + configurable rules recommended |
| **UQ-06** | Official Excel/CSV Upload Templates & Duplicate-Matching Keys | Stakeholder / External Input | Department / Nodal Officer | **PENDING** | — | Required before production import parser freeze |
| **UQ-07** | External Attendance API Specification, Credentials & Schedule | External Dependency | Attendance System Provider, IT Operations | **PENDING** | — | Missing/unavailable data never shown as `0` |
| **UQ-08** | External Bank Data API vs. Manual File-Import Fallback | External Dependency / Stakeholder | Partner Bank / Data Provider, Department | **PENDING** | — | Manual import fallback (`UI-BNK-04`) ready if API absent |
| **UQ-09** | Approved Email Service & SMS Gateway Providers | External Dependency / Infra | Project Manager, IT Operations | **PENDING** | — | In-app notifications + copy-once setup link fallback |
| **UQ-10 (`SEC-07`)** | Bank Account Unmasking Roles & Mandatory MFA Policy | Stakeholder / Security | Department / Nodal Officer, Security Lead | **PENDING** | — | `CENTRAL_ADMIN` + reason + MFA recommended |
| **UQ-11** | Authoritative Master Data Lists (Districts, Societies, PACS, Depts, Loans) | Stakeholder / Master Data | Department / Nodal Officer | **PENDING** | — | Zero hardcoded master data allowed |
| **UQ-13** | Official PDF/Excel Report Layouts, Branding & Financial Year Rules | Stakeholder / Reporting | Department / Nodal Officer | **PENDING** | — | Configurable FY start month (Apr–Mar default) |
| **UX-01** | Common `/login` Role Selection Dropdown | Stakeholder / UX Governance | Project Manager, Department / Nodal Officer | **PENDING** | — | Proposed UX addition in prototype (`docs/13`) |
| **UX-02** | Provisional `OPERATOR_PREVIEW` Role Mapping | Stakeholder / UX Governance | Project Manager, Department / Nodal Officer | **PENDING** | — | Map to an official SRS role or retire before prod |

---

## 3. Detailed Decision Cards (`20` Unique Decisions)

---

### Decision 1 — `ADR-01` (`UQ-03`): MongoDB Atlas Selection & SRS §6 Relational-DB Waiver
- **Category:** Stakeholder & Architecture Governance Decision
- **Why Required:** The original SRS §6 specifies a normalized relational database with 21 tables, while the project owner's selected backend stack is **Node.js + Express.js + TypeScript + MongoDB Atlas + Mongoose**.
- **Exact Question:** Do stakeholders formally approve using **MongoDB Atlas** as the backend database and grant a formal written waiver/deviation from SRS §6's relational database wording?
- **Available Options:**
  - **Option A (Owner-Selected Proposed Stack):** Approve **MongoDB Atlas** (`M10+` prod) with application-layer relational/foreign-key checks (`DB-04`), `$jsonSchema` validation (`DB-06`), partial unique indexes (`DB-01`), append-only history collections (`SEC-02`), and replica-set ACID transactions (`DB-05`).
  - **Option B (Reject Deviation):** Enforce SRS §6 literally and re-author the backend database architecture (`docs/04`, `docs/06`, `docs/07`) around a relational database.
- **Documented Recommendation:** **Option A** (`PROPOSED — NOT APPROVED`) per owner stack direction and completed `docs/04` specification.
- **Impact of Each Option:** Approving Option A allows immediate progression once remaining blockers close with zero rework to `docs/04`. Rejecting Option A requires pausing database setup to author a new relational database design and ORM/migration plan.
- **Risks if Unresolved:** Implementing MongoDB Atlas without formal sign-off creates contractual and audit non-compliance against SRS §6.
- **Required Decision-Maker:** Project Manager, Department / Nodal Officer, Technical Lead.
- **Dependencies:** `ADR-02` (Atlas M10+ tier), `DB-04`–`DB-06`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PROPOSED — NOT APPROVED`**

---

### Decision 2 — `ADR-02` (`UQ-12`): MongoDB Atlas Production Tier, Scale, Retention, RPO & RTO
- **Category:** Stakeholder & Infrastructure Decision
- **Why Required:** Multi-document ACID transactions (`DB-05`), continuous point-in-time backups (SRS §5.3), and VPC network isolation require a dedicated MongoDB Atlas cluster tier (**M10+**), not the free M0 sandbox tier.
- **Exact Question:** What are the approved expected user/record volumes, data retention period, recovery objectives (RPO/RTO), and Atlas production hosting tier?
- **Available Options:**
  - **Option A:** M0 sandbox for local development + **M10+ Dedicated** (or higher) for staging/UAT/production with continuous backups and VPC peering.
  - **Option B:** Lower/shared tier without full multi-document transaction isolation or PITR *(not recommended for financial/audit integrity)*.
- **Documented Recommendation:** **Option A** (`M0` dev, `M10+` staging/prod — recommendation only, not yet purchased/approved) + 7-year audit retention (`DB-11`).
- **Impact:** Determines cloud hosting budget, backup/DR compliance (SRS §5.3), and production ACID guarantees.
- **Risks if Unresolved:** Under-provisioned database, missing PITR backups, or unexpected infrastructure costs.
- **Required Decision-Maker:** Project Manager, IT Operations (`TO BE CONFIRMED` for budget sign-off).
- **Dependencies:** `ADR-01`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 3 — `ADR-03`: Private Object Storage for Uploads, Attachments & Report Exports
- **Category:** Stakeholder & Infrastructure Decision
- **Why Required:** Uploaded Excel/CSV files (`FR-001`), complaint/solution/file attachments (`FR-081`), and generated PDF/Excel reports (`FR-032`) must be stored securely outside the web root and scanned before download (`SEC-03`).
- **Exact Question:** Should attachments and exports be stored in a private S3-compatible object storage bucket or inside MongoDB GridFS?
- **Available Options:**
  - **Option A:** MongoDB GridFS (stores binary chunks inside the database).
  - **Option B:** Private S3-compatible Object Storage (AWS S3 / GCS / Cloudflare R2) using UUID keys and short-lived authorized download streams.
- **Documented Recommendation:** **Option B** (private S3-compatible bucket) for lower database backup size, versioning, and cleaner malware-scan isolation.
- **Impact:** Determines cloud storage provisioning and attachment upload/download service implementation.
- **Risks if Unresolved:** Attachment upload/download backend endpoints cannot be wired.
- **Required Decision-Maker:** IT Operations, Security Lead.
- **Dependencies:** `SEC-03`, `SEC-08`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 4 — `ADR-04`: Background Job & Scheduled Task Queue (`APPROVED` — Project-Owner Technical Direction)
- **Category:** **Internal Technical Decision** *(Not a non-technical stakeholder/business decision)*
- **Why Required:** Attendance API synchronization, overdue task reminders, notification dispatch, upload validation/processing, malware attachment scanning, and large PDF/Excel exports must run asynchronously without blocking user requests (SRS §5.2, NFR-PERF-02, NFR-PERF-04).
- **Exact Question:** Should background jobs use a Node.js worker polling MongoDB job collections or **BullMQ + Redis**?
- **Available Options:**
  - **Option A (Superseded):** Node.js worker polling MongoDB job collections (`report_jobs`, `sync_locks`).
  - **Option B (Approved — Project-Owner Technical Direction):** **BullMQ + Redis** for distributed queue processing, retries with exponential backoff + jitter, dead-letter queues, and deterministic `jobId` idempotency, with distributed `sync_locks` moved to Redis (`SET NX PX` + fencing token / TTL) while MongoDB `report_jobs` & `api_logs` remain durable audit/history collections.
- **Approved Architecture:** **Option B (`BullMQ + Redis`) — `APPROVED`** under project-owner technical direction *(noting Redis is **not yet provisioned**; concrete concurrency/retry/retention defaults in `docs/07` remain subject to final calibration)*.
- **Impact:** Standardizes background worker packaging on BullMQ + Redis alongside Redis-backed rate limiting, while keeping MongoDB `report_jobs` and `api_logs` for durable reporting history and API telemetry.
- **Risks if Unresolved:** Closed at architecture level (`ADR-04` `APPROVED`); operational provisioning of managed HA Redis remains pending environment setup.
- **Required Decision-Maker:** Project Owner / Technical Lead.
- **Dependencies:** Redis provisioning (`not yet provisioned`); `ADR-01` (for MongoDB `report_jobs`/`api_logs` durable history).
- **Approval Record:** Decision: **Option B (`BullMQ + Redis`)** | Approver: **Project Owner / Technical Lead** | Date: **2026-12-30** | Remarks: **Approved under project-owner technical direction; Redis not yet provisioned; MongoDB `report_jobs`/`api_logs` kept as durable audit/history collections while `sync_locks` move to Redis `SET NX PX` + fencing/TTL.** | Status: **`APPROVED`**

---

### Decision 5 — `ADR-05` (`UQ-02`): e-Course Module Scope & Requirements
- **Category:** Stakeholder & Scope Decision
- **Why Required:** `e-Course users` are listed in SRS §2.1–§2.2, but **zero** functional requirements or database tables exist for courses in SRS §3 or §6.
- **Exact Question:** Is the e-Course module deferred out of Phase 1, or will the department supply formal e-Course functional requirements now?
- **Available Options:**
  - **Option A:** Defer e-Course functional features (`ADR-05`) and keep `ECOURSE_USER` strictly isolated (`COURSE_ONLY` fail-closed shell) until formal FRs are provided.
  - **Option B:** Department supplies formal e-Course SRS requirements before Phase 3–4.
- **Documented Recommendation:** **Option A** (defer until formal requirements are approved; never invent unapproved LMS features).
- **Impact:** Determines whether `ecourse_enrollments` and course APIs/screens are built now or deferred.
- **Risks if Unresolved:** Risk of building unauthorized course functionality or leaving `ECOURSE_USER` with an undefined dashboard.
- **Required Decision-Maker:** Department / Nodal Officer, Project Manager.
- **Dependencies:** None.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 6 — `ADR-06`: Future Razorpay Payment Integration Boundary
- **Category:** Stakeholder & Scope Decision
- **Why Required:** SRS §13 explicitly excludes online payment gateways from current scope, while the architecture reserves a dormant future Razorpay boundary.
- **Exact Question:** Confirm that **no** Razorpay SDK, API keys, payment routes, or payment UI will be included in the current release, keeping only a dormant interface boundary.
- **Available Options:**
  - **Option A:** Keep payment integration completely out of current scope (dormant `IPaymentGatewayAdapter` boundary only).
  - **Option B:** Formally amend SRS §13 via a separate approved scope/change request *(not currently requested)*.
- **Documented Recommendation:** **Option A** (strictly honors SRS §13 and project rules).
- **Impact:** Protects current scope and PCI/security compliance boundaries.
- **Risks if Unresolved:** Accidental payment scope creep or premature compliance overhead.
- **Required Decision-Maker:** Project Manager, Department / Nodal Officer.
- **Dependencies:** None.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 7 — `UQ-01` (`CNF-03`, `CNF-05`): `CEO_DRC` Jurisdiction, Approval Rights & Audit Log Visibility
- **Category:** Stakeholder & Governance Decision
- **Why Required:** SRS §2.1–§2.2 notes that *"exact reporting relationships and CEO/DRC permissions must be approved by the department."* Currently `docs/02` and `docs/03` conflict on Audit Log visibility (`CNF-03`), and `files:approve`/`files:close` roles (`CNF-05`) await confirmation.
- **Exact Question:** (1) Does `CEO_DRC` view all districts or only assigned districts/societies? (2) Can `CEO_DRC` approve/close files and verify solutions, or monitor only? (3) Should `CEO_DRC` have read-only access to Audit Logs?
- **Available Options:**
  - **Option A (Least Privilege):** Scope `CEO_DRC` to assigned District/Society, grant oversight + solution/file review as approved, and keep `Audit Logs` restricted to `CENTRAL_ADMIN` only.
  - **Option B:** Grant `CEO_DRC` global read access and/or read-only `Audit Logs` visibility.
- **Documented Recommendation:** **Option A** until department specifies otherwise.
- **Impact:** Finalizes `CEO_DRC` role permissions, dashboard navigation, `CNF-03`, and `CNF-05`.
- **Risks if Unresolved:** Potential over-privileged access to cross-district data or security audit trails.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** Blocks `CNF-03`, `CNF-05`, and Phase 4 RBAC seeding.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 8 — `PRM-05 (SA)`: `SOCIETY_ADMIN` PACS Profile Editing Permission
- **Category:** Stakeholder & Governance Decision
- **Why Required:** PACS profile editing (`pacs:update_profile`) has been separated from privileged status changes (`pacs:change_status`), but whether `SOCIETY_ADMIN` should be permitted to edit linked PACS profile details requires confirmation.
- **Exact Question:** Should `SOCIETY_ADMIN` be allowed to edit basic profile fields of PACS within their assigned society (while status changes remain restricted)?
- **Available Options:**
  - **Option A:** Grant `pacs:update_profile` to `SOCIETY_ADMIN` (for own society's PACS; status field stripped).
  - **Option B:** Restrict all PACS profile edits to `CENTRAL_ADMIN` only.
- **Documented Recommendation:** **Option A** (profile fields only, status changes strictly `CENTRAL_ADMIN` via `pacs:change_status`).
- **Impact:** Controls `SOCIETY_ADMIN` master-data edit permissions in Phase 3–4.
- **Risks if Unresolved:** Unclear division of administrative duties between Central Admin and Society Admin.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** None.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 9 — `CNF-04 (SA/DU)`: Authorized Roles for Asset Disposal (`assets:dispose`)
- **Category:** Stakeholder & Governance Decision
- **Why Required:** Asset disposal (`DISPOSED`) is separated from routine asset status updates and transfers, requiring confirmation of which roles may permanently dispose of assets.
- **Exact Question:** Should `assets:dispose` be restricted solely to `CENTRAL_ADMIN`, or also granted to `SOCIETY_ADMIN` / `DISTRICT_USER` within their jurisdiction?
- **Available Options:**
  - **Option A:** `CENTRAL_ADMIN` only.
  - **Option B:** `CENTRAL_ADMIN` + `SOCIETY_ADMIN` / `DISTRICT_USER` within assigned jurisdiction (with mandatory reason & audit log).
- **Documented Recommendation:** **Option A** initially (least privilege) unless department approves Option B.
- **Impact:** Finalizes `assets:dispose` permission seed in Phase 4 / Phase 10.
- **Risks if Unresolved:** Unauthorized or overly restricted asset write-offs.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** None.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 10 — `UQ-04`: Exact SLA & Overdue Thresholds
- **Category:** Stakeholder / Business Rule Decision
- **Why Required:** SRS requires identifying overdue complaints (`FR-015`), overdue files (`FR-072`), and delayed attendance (`FR-039`), plus sending reminders (`FR-024`), without specifying exact day/hour cutoffs.
- **Exact Question:** What are the official SLA / overdue thresholds (in days or hours) for Complaints (by priority), File Movements, and Attendance sync delays?
- **Available Options:** Configurable values stored in `system_settings` (e.g., 7 days complaint / 5 days file / 4 hours attendance delay, or department-specified values).
- **Documented Recommendation:** Store configurable thresholds in `system_settings` (never hardcode in application logic).
- **Impact:** Drives overdue badges, reminder jobs, and SLA reports.
- **Risks if Unresolved:** Overdue indicators and automated reminders cannot reflect official policy.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** `UQ-05`, `ADR-04`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 11 — `UQ-05`: Complaint Escalation Hierarchy & Auto-Escalation Rules
- **Category:** Stakeholder / Business Rule Decision
- **Why Required:** `FR-016` requires complaint escalation support, but the SRS does not define who receives escalated complaints or whether escalation is manual or automatic after SLA breach.
- **Exact Question:** What is the exact escalation path (e.g., PACS → District → Society → Central/CEO) and should escalation be manual, automatic on SLA breach, or both?
- **Available Options:**
  - **Option A:** Manual escalation by authorized officers + optional configurable auto-escalation rule in `system_settings`.
  - **Option B:** Strictly manual escalation only.
- **Documented Recommendation:** **Option A** (manual escalation + configurable auto-escalation rules).
- **Impact:** Controls Phase 5–6 complaint routing and notification rules.
- **Risks if Unresolved:** Escalated complaints may route to wrong officers or stall.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** `UQ-04`, `UQ-01`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 12 — `UQ-06`: Official Excel/CSV Upload Templates & Duplicate-Matching Keys
- **Category:** Stakeholder / External Input Decision
- **Why Required:** `FR-001`–`FR-006` require validating mandatory columns, flagging duplicates, and supporting correction/re-upload, but no official spreadsheets or column lists were supplied in the SRS.
- **Exact Question:** What are the exact entity types, mandatory/optional columns, data formats, and duplicate-detection keys for each Excel/CSV upload template?
- **Available Options:** Department supplies official Excel/CSV sample templates per uploadable entity; system loads them via a data-driven template registry.
- **Documented Recommendation:** Data-driven template validation (zero hardcoded columns until official templates are signed off).
- **Impact:** Required before Phase 5 `.xlsx`/`.csv` parser validation rules can be finalized.
- **Risks if Unresolved:** Upload validation cannot match actual government/cooperative spreadsheets.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** `SEC-08`, `UQ-11`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 13 — `UQ-07`: External Attendance API Documentation, Credentials & Schedule
- **Category:** **External Dependency**
- **Why Required:** SRS §3.6 & §8 state that the attendance provider must supply API documentation, credentials, data fields, and permissions before integration. Missing/unavailable data must **never** be converted to `0` (`API N/A`).
- **Exact Question:** Will the external Attendance System Provider supply the API documentation, test/prod credentials, payload granularity (employee vs. PACS totals), and sync schedule?
- **Available Options:**
  - **Option A:** Integrate using the `[PROPOSED INTERFACE CONTRACT]` in `docs/07` §7.2 once provider docs/credentials are received.
  - **Option B:** Keep Attendance in `Awaiting Attendance Data (API N/A)` state until provider onboarding is complete.
- **Documented Recommendation:** Implement behind `IAttendanceAdapter` (`07` §7.2), preserving `API N/A` never-`0` rule; Phase 8 remains blocked until provider docs arrive.
- **Impact:** Blocks `DB-08` (`attendance` unique index) and Phase 8 live sync.
- **Risks if Unresolved:** Live daily attendance cannot be fetched automatically.
- **Required Decision-Maker:** Attendance System Provider, IT Operations (`TO BE CONFIRMED` for provider contact).
- **Dependencies:** Blocks `DB-08` and Phase 8.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 14 — `UQ-08`: External Bank Data API vs. Manual File-Import Fallback
- **Category:** **External Dependency** & Stakeholder Decision
- **Why Required:** SRS §8 requires checking whether a live Bank Data API is available; if unavailable, an authorized manual/file-based import fallback must be approved (`UI-BNK-04`). Comparisons must never auto-mutate PACS or bank status.
- **Exact Question:** Is a live Bank Data API available from partner banks, or should Phase 9 launch with the authorized manual CSV/Excel comparison import fallback?
- **Available Options:**
  - **Option A:** Live Bank API integration (if provider docs/credentials are supplied).
  - **Option B:** Authorized manual/file-based bank status import fallback (`UI-BNK-04`) until Bank API becomes available.
- **Documented Recommendation:** Support `IBankStatusAdapter` + authorized manual import fallback (`Option B` ready if API is unavailable).
- **Impact:** Determines Phase 9 integration scope (`REQ-03`).
- **Risks if Unresolved:** PACS vs. Bank reconciliation cannot ingest live bank statuses.
- **Required Decision-Maker:** Partner Bank / Data Provider, Department / Nodal Officer (`TO BE CONFIRMED` for bank contact).
- **Dependencies:** Blocks `REQ-03` and Phase 9 automated bank sync.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 15 — `UQ-09`: Approved Email Service & SMS Gateway Providers
- **Category:** **External Dependency** & Infrastructure Decision
- **Why Required:** SRS §3.4 & §8 make Email and SMS notifications conditional on approved providers; `SEC-10` password setup links also rely on messaging delivery (with copy-once admin fallback).
- **Exact Question:** Which Email (SMTP/SES) and SMS gateway providers are approved for Phase 1, or should Phase 1 launch with In-App notifications + copy-once setup links only?
- **Available Options:**
  - **Option A:** Launch with In-App notifications + copy-once admin setup link fallback (`SEC-10`), and plug in Email/SMS providers once approved.
  - **Option B:** IT supplies approved Email/SMS provider credentials before Phase 6.
- **Documented Recommendation:** **Option A** as safe baseline until providers are contracted (`07` §7.4).
- **Impact:** Determines whether automated external alerts and self-service email/SMS password resets are active at launch.
- **Risks if Unresolved:** Users cannot receive external email/SMS alerts or self-service reset links.
- **Required Decision-Maker:** Project Manager, IT Operations.
- **Dependencies:** `SEC-10`, Phase 6 Notifications.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 16 — `UQ-10` (`SEC-07`): Bank Account Unmasking Roles & Mandatory MFA Policy
- **Category:** Stakeholder & Security Governance Decision
- **Why Required:** SRS §3.8 & §5.1 require protecting bank account numbers and not displaying full numbers to unauthorized users. `SEC-07` defines the audited reveal endpoint, but who may trigger it and MFA rules require approval.
- **Exact Question:** (1) Should **any** role be permitted to view unmasked full bank account numbers (`bank_accounts:reveal_sensitive`), and if so, which role(s)? (2) Is step-up MFA mandatory for reveal and `CENTRAL_ADMIN` login?
- **Available Options:**
  - **Option A:** Restrict `bank_accounts:reveal_sensitive` to `CENTRAL_ADMIN` only, requiring a mandatory written reason + step-up MFA + immutable audit log.
  - **Option B:** Disable unmasking completely in the web portal (masked `XXXX-XXXX-NNNN` everywhere).
- **Documented Recommendation:** **Option A** (or Option B if department prefers zero unmasking).
- **Impact:** Governs `POST /bank-accounts/:id/reveal` and MFA scope in Phase 4 / Phase 9.
- **Risks if Unresolved:** High security/privacy risk around sensitive cooperative banking records.
- **Required Decision-Maker:** Department / Nodal Officer, Security Lead.
- **Dependencies:** `SEC-01`, `SEC-07`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 17 — `UQ-11`: Authoritative Master Data Lists
- **Category:** Stakeholder & Master Data Decision
- **Why Required:** Project rules strictly forbid hardcoding Districts, Societies, PACS, Departments, or Loan Types.
- **Exact Question:** When and in what format will the department provide the authoritative initial lists/codes for Districts, Societies, PACS, Departments, and Loan Types?
- **Available Options:** Import official CSV/JSON master data via Admin UI or idempotent import script after sign-off (zero hardcoded org data in code).
- **Documented Recommendation:** Zero hardcoding; import official lists during Phase 3/4 staging setup.
- **Impact:** Required before UAT and production data seeding.
- **Risks if Unresolved:** System cannot onboard real districts, societies, or PACS.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** `UQ-06`, `DEV-03`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 18 — `UQ-13` (`REQ-06`): Official PDF/Excel Report Layouts, Branding & Financial Year Rules
- **Category:** Stakeholder / Reporting Decision
- **Why Required:** `FR-029`–`FR-034`, `FR-079`, and `FR-084` require downloadable Excel/PDF reports and configurable reporting periods, but official department headers, columns, and FY rules are not in the SRS.
- **Exact Question:** What are the official PDF/Excel column layouts, government/cooperative branding headers, and financial year definition (e.g., April–March)?
- **Available Options:** Configurable `reporting.financialYearStartMonth` in `system_settings` (default April–March) + standard tabular/summary layouts unless custom templates are provided.
- **Documented Recommendation:** Default April–March FY configurable in `system_settings` + standard export layouts (`SEC-04` redacted).
- **Impact:** Controls Phase 7 export generators.
- **Risks if Unresolved:** Exported PDFs/Excels may not match department formatting standards.
- **Required Decision-Maker:** Department / Nodal Officer.
- **Dependencies:** `SEC-04`, Phase 7.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 19 — `UX-01`: Common `/login` Role Selection Dropdown
- **Category:** Stakeholder & UX Governance Decision
- **Why Required:** The original SRS §2 specifies that each user has an assigned role resolved upon login, whereas the frontend review prototype (`docs/13`) added a Role Selection dropdown on `/login` (`[PROPOSED UX — PENDING APPROVAL]`).
- **Exact Question:** For production login, should users enter **only** Login ID + Password (server resolves assigned role), or keep the optional Role Selection dropdown as an extra verification field?
- **Available Options:**
  - **Option A (Original SRS):** Login ID + Password only; backend resolves assigned role automatically.
  - **Option B (Prototype UX):** Keep Role Selection dropdown on `/login` (server still validates it strictly against the user's assigned DB role and never trusts client input to grant permissions).
- **Documented Recommendation:** No formal recommendation mandated; follow SRS §2 unless stakeholders explicitly prefer Option B.
- **Impact:** Affects production `LoginPage` UI and `POST /auth/login` validation schema.
- **Risks if Unresolved:** Minor UI mismatch between prototype and production login screen.
- **Required Decision-Maker:** Project Manager, Department / Nodal Officer.
- **Dependencies:** None.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

### Decision 20 — `UX-02`: Provisional `OPERATOR_PREVIEW` Mapping
- **Category:** Stakeholder & UX Governance Decision
- **Why Required:** The prototype includes a task-focused `OPERATOR_PREVIEW` dashboard (`docs/17`), while the SRS defines **only 7 official roles** and does not include a separate Operator role.
- **Exact Question:** Should `OPERATOR_PREVIEW`'s task-focused layout be mapped onto one of the existing 7 official SRS roles (e.g., `DISTRICT_USER` or `PACS_USER`), or retired before production?
- **Available Options:**
  - **Option A:** Map the Operator task-desk layout to an existing official SRS role (`DISTRICT_USER` or `PACS_USER`) without creating an 8th role.
  - **Option B:** Retire `OPERATOR_PREVIEW` and keep strictly the 7 SRS dashboard specifications.
- **Documented Recommendation:** Do **not** create an 8th permanent role without formal SRS amendment (`docs/17`).
- **Impact:** Finalizes dashboard layout mapping for operational staff in Phase 7.
- **Risks if Unresolved:** Confusion over whether an 8th role exists in production RBAC.
- **Required Decision-Maker:** Project Manager, Department / Nodal Officer.
- **Dependencies:** `UQ-01`.
- **Approval Record:** Decision: `________` | Approver: `________` | Date: `____-__-__` | Remarks: `________` | Status: **`PENDING`**

---

## 4. Reusable Stakeholder Meeting Approval Record Template

```markdown
### BFMS PACS — Stakeholder Decision Record
- **Meeting / Review Date:** YYYY-MM-DD
- **Attendees & Roles:** <Names & Designations>
- **Decision ID(s) Reviewed:** <e.g., ADR-01 (UQ-03), UQ-01, UQ-10>
- **Final Decision:** APPROVED / APPROVED WITH CONDITIONS / REJECTED / DEFERRED
- **Exact Conditions / Approved Policy:** <Write exact approved rule, SLA, or role mapping>
- **Approving Authority Signature / Name:** <Name, Department / Title>
- **Next Action / Target Phase Unlocked:** <e.g., Unlocks Phase 3 MongoDB Atlas Schema Setup>
```

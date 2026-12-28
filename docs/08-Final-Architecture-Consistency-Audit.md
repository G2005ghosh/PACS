# Final Architecture Consistency Audit — BFMS PACS Management System

**Initial Audit Date:** 2026-12-28  
**Re-Audit Date (Post-Corrections):** 2026-12-28  
**Audited Documents:** `00` through `07` + Change Log [09-Architecture-Change-Log.md](file:///d:/PC/Blogs/pacs/docs/09-Architecture-Change-Log.md) cross-checked against [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx) (SRS v1.0)  
**Architecture Approval Status:** **NOT APPROVED — Pending Department Sign-Off & External Dependencies**  
**Implementation Status:** **NOT STARTED** *(Zero application code, APIs, DB code, or UI prototypes created)*

---

## Executive Re-Audit Summary

All **86 functional requirements (`FR-001` to `FR-086`)** are verified present in [01-SRS-Analysis-and-Traceability-Matrix.md](file:///d:/PC/Blogs/pacs/docs/01-SRS-Analysis-and-Traceability-Matrix.md) (**0 missing FR IDs**). All **16 technically correctable Critical and High-severity audit items** (2 Critical + 14 High-severity technical items, plus 1 Low anchor fix) have been **resolved and cross-checked across Docs `00`–`07`**, as recorded in [09-Architecture-Change-Log.md](file:///d:/PC/Blogs/pacs/docs/09-Architecture-Change-Log.md).

**Remaining Open Items:**
- **0 Critical technical issues** remaining.
- **0 High technical issues** remaining *(1 High item, `CNF-01` / `ADR-01` MongoDB vs. relational DB, and 1 High governance item, `PRM-05` final sign-off on SA PACS profile edit, remain intentionally open for stakeholder approval)*.
- **Medium & Low technical items** documented below remain open for cleanup before respective module phases.
- **Stakeholder approvals & external dependencies** (`APP-01`–`APP-13`, `UQ-01`–`UQ-13`) remain explicitly **pending**.

### Overall Classification Legend
- **Resolved** — Corrected and cross-checked across all affected documents.
- **Ready** — Consistent across documents, unambiguous, compliant with SRS.
- **Ready subject to approval** — Well-specified, awaiting formal stakeholder/ADR sign-off.
- **Needs correction** — Remaining Medium/Low doc gap to resolve prior to relevant module implementation.
- **Blocked by external dependency** — Cannot be finalized without external API docs, master data, or department rules.

---

## 1. Missing Requirements & Coverage Gaps

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **REQ-01** | **Critical** | `departments` master entity added across DB (`04`), ER diagram, API (`07`), `UI-SET-02` (`05`), `FR-082` (`01`), and `DEPARTMENT` scope (`02`). No unapproved hierarchy invented. | `01`, `02`, `03`, `04`, `05`, `07` | `FR-011`, `FR-060`, `FR-067`, `FR-082`, `UQ-11` | **Resolved** |
| **REQ-02** | **Medium** | **Per-FR testable acceptance criteria** are not yet expanded beyond module-level criteria in Doc 01 §6. | `01` | SRS §11, `FR-001`–`FR-086` | **Needs correction** |
| **REQ-03** | **Medium** | **Bank Data API / file-import fallback (SRS §8)** lacks API & sync/import UI specs until external bank data format is confirmed. | `05`, `07` | `FR-043`, SRS §8, `UQ-08` | **Blocked by external dependency** |
| **REQ-04** | **Medium** | **`FR-056` & `FR-083` history backing** (`GET /bank-accounts/:id/history`) still needs an explicit dedicated `bank_account_history` collection or documented `audit_logs` query contract. | `01`, `04`, `07` | `FR-056`, `FR-083` | **Needs correction** |
| **REQ-05** | **Medium** | **e-Course functional module** is absent from SRS §3/§6; kept deferred pending department requirements. | `01`, `02`, `03`, `04`, `05` | SRS §2.1–§2.2, `UQ-02` | **Ready subject to approval** |
| **REQ-06** | **Low** | **`FR-084` (configurable reporting periods)** needs structured preset schema (FY/Quarter/Month). | `04`, `05`, `07` | `FR-084`, `UQ-13` | **Ready subject to approval** |
| **REQ-07** | **Low** | **`FR-021` (unresolved complaints remain visible in pending reports)** invariant not explicitly detailed in Doc 07 report contract. | `07` | `FR-021`, `FR-033` | **Needs correction** |
| **REQ-08** | **Low** | Broken line anchor in Doc 00 (`#L211-L229` → `#L254-L272`) fixed and Docs `08`–`09` indexed. | `00` | N/A | **Resolved** |

---

## 2. Conflicting Specifications

| ID | Severity | Conflict Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **CNF-01** | **High** | **SRS mandates relational DB vs. MongoDB Atlas stack.** Preserved intentionally unresolved (`ADR-01` / `UQ-03`). | `00`, `04` | SRS §6, `UQ-03` | **Ready subject to approval** |
| **CNF-02** | **High** | `pacs_bank_status:compare` added to permission catalog, Role-Permission Matrix (`02`), CA quick action (`03`), `UI-BNK-01` (`05`), and `POST /pacs-bank-status/compare` (`07`). | `02`, `03`, `05`, `07` | `FR-044` | **Resolved** |
| **CNF-03** | **Medium** | **`CEO / DRC` Audit Log access conflict** (`02` lists `V*` vs. `03` Dashboard 3 excludes Audit Logs). | `02`, `03` | SRS §2.2, §9, `UQ-01` | **Needs correction** *(awaiting `UQ-01`)* |
| **CNF-04** | **Medium** | `assets:dispose` separated from `assets:update`/`forward` across `02` (RBAC + rule §6.8), `04` (`disposedAt`/`disposedBy`/`disposalReason`), `05` (`UI-AST-03` distinct modal), `06` (audit list), and `07` (`POST /assets/:id/dispose`, status endpoint rejects `DISPOSED`). Final SA/DU disposal grant remains pending approval. | `02`, `04`, `05`, `06`, `07` | `FR-061`, `FR-062` | **Resolved (SA/DU grant pending approval)** |
| **CNF-05** | **Medium** | `File Movement` actions (`acknowledge`, `return`, `approve`, `close`) now mapped in `02`, `05`, and `07`. Final role assignment for `approve`/`close` remains pending department sign-off. | `02`, `05`, `07` | `FR-067`–`FR-070` | **Resolved (final approvers pending `UQ-01`)** |
| **CNF-06** | **Medium** | **Central Dashboard endpoint auth ambiguity** (`GET /dashboard/central` marked `Authenticated / CA`). | `02`, `07` | `FR-027`, `FR-028` | **Needs correction** |
| **CNF-07** | **Low** | **`solutions.submittedBy` (`02`) vs. `responsibleOfficerId`/`createdBy` (`04`)** field-name alignment. | `02`, `04` | `FR-017`–`FR-019` | **Needs correction** |

---

## 3. Security Gaps

| ID | Severity | Security Gap / Control | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **SEC-01** | **High** | AES-256-GCM 12-byte CSPRNG IV uniqueness, AAD binding, startup key entropy check, `keyVersion` & HMAC pepper rotation, and **separate backup key custody** documented. | `04`, `06` | `FR-052`, NFR-SEC-06 | **Resolved** |
| **SEC-02** | **High** | Custom MongoDB Atlas DB role (`find` + `insert` ONLY, denying `update`/`remove`/`dropCollection`) specified for `audit_logs`, `complaint_history`, `asset_movements`, and `file_movements`. | `04`, `06` | SRS §9, `FR-080`, NFR-SEC-05 | **Resolved** |
| **SEC-03** | **High** | `GET /attachments/:id/download` now mandates `scanStatus === 'CLEAN'`, parent-record jurisdiction re-check, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`. | `06`, `07` | `FR-002`, `FR-081`, NFR-SEC-02 | **Resolved** |
| **SEC-04** | **High** | Allow-listed export projections mandated to exclude encrypted/plaintext bank account numbers, `passwordHash`, `passwordHistory`, `tokenHash`, and secrets. | `06`, `07` | `FR-032`, `FR-052`, `FR-079` | **Resolved** |
| **SEC-05** | **Medium** | CSRF bootstrap endpoint (`GET /auth/csrf`) added in `07`; exact endpoint enforcement list still to be expanded in `06`. | `06`, `07` | `FR-085`, NFR-SEC-01 | **Needs correction** |
| **SEC-06** | **Medium** | **Account lockout DoS mitigation** (`(loginId, IP)` throttling / progressive backoff). | `06` | NFR-SEC-01 | **Needs correction** |
| **SEC-07** | **Medium** | **MFA / 2FA policy** for `CENTRAL_ADMIN` and sensitive bank reveal. | `06` | `UQ-10`, NFR-SEC-01 | **Ready subject to approval** |
| **SEC-08** | **Medium** | **ZIP bomb & parser timeout guards** for `.xlsx` uploads. | `06` | `FR-001`, `FR-003` | **Needs correction** |
| **SEC-09** | **Medium** | **Rate limiting** on non-auth expensive routes (`/reports/export`, `/uploads`, `/auth/forgot-password`). | `06`, `07` | NFR-PERF-02, NFR-SEC-01 | **Needs correction** |
| **SEC-10** | **Medium** | **Initial password delivery policy** for newly created users (single-use setup link vs. temp password). | `06` | `FR-075`, `FR-077` | **Needs correction** |
| **SEC-11** | **Medium** | **Upstream error/payload sanitization** on `api_logs.errorMessage` and `attendance.rawPayload`. | `04`, `06` | `FR-035`, `FR-040`, `FR-041` | **Needs correction** |

---

## 4. Database Design Issues (`04-MongoDB-Database-Architecture.md`)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **DB-01** | **High** | Converted unique business-key indexes on soft-deletable collections to **partial unique indexes** (`isDeleted: false`). | `04` | SRS §6.2, `FR-082` | **Resolved** |
| **DB-02** | **High** | Added `passwordHistory` (capped at last 5, `select: false`) to `users`. | `04`, `06` | `FR-077`, NFR-SEC-01 | **Resolved** |
| **DB-03** | **High** | Added `tokenVersion` (`Int32`, default `1`) to `users` and `checkTokenVersion` to auth flow. | `02`, `04`, `06`, `07` | `FR-085`, NFR-SEC-04 | **Resolved** |
| **DB-04** | **Medium** | **Master deletion/deactivation integrity rules** (block soft-delete if active child refs exist — documented for `departments`, still needed for all other masters). | `04` | SRS §6.2 | **Needs correction** |
| **DB-05** | **Medium** | **Explicit multi-document transaction catalog** across all modules. | `04` | SRS §6.2, §9 | **Needs correction** |
| **DB-06** | **Medium** | **Full `$jsonSchema` definitions** for remaining core collections (`users`, `bank_accounts`, `pacs_bank_status`, `assets`, `files`, `audit_logs`, `departments`). | `04` | SRS §6.2 | **Needs correction** |
| **DB-07** | **Medium** | **`bank_accounts` search indexes** for `bankName`, `branchName`, `accountHolderName`, `ifscCode` (`FR-054`). | `04` | `FR-054` | **Needs correction** |
| **DB-08** | **Medium** | **`attendance` unique index** granularity depends on external Attendance API payload (`UQ-07`). | `04` | `FR-035`–`FR-039`, `UQ-07` | **Blocked by external dependency** |
| **DB-09** | **Low** | Embedded `history[]` in `pacs_bank_status` vs. dedicated append-only collection. | `04` | `FR-049` | **Needs correction** |
| **DB-10** | **Low** | **`password_reset_tokens` forensic metadata** (`ipAddress`, `requestedBy`, `channel`). | `04` | `FR-077`, SRS §9 | **Needs correction** |
| **DB-11** | **Low** | **`audit_logs` cold-archival / retention policy** (pending `UQ-12`). | `04`, `06` | SRS §5.3, §9, `UQ-12` | **Ready subject to approval** |

---

## 5. Permission, Hierarchy & Data-Scope Issues

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **PRM-01** | **Critical** | Explicit dual-scope rule added for `files` (origin scope OR current holder/dept/jurisdiction OR pending receiver OR `participantUserIds`), plus backing fields/indexes and action-level permissions (`acknowledge`, `return`, `approve`, `close`). | `02`, `04`, `05`, `07` | `FR-067`–`FR-073`, SRS §2.2 | **Resolved** |
| **PRM-02** | **High** | `DEPARTMENT` scope now intersects (`$and`) `districtId`/`societyId` when `departments.level !== "CENTRAL"`. | `02` | SRS §2.2 | **Resolved** |
| **PRM-03** | **High** | `CUSTOM` and `COURSE_ONLY` scopes explicitly enforce **fail-closed** (`{ _id: { $in: [] } }` / HTTP `403 SCOPE_EMPTY_DENIED`) on empty/missing allow-lists. | `02`, `06` | SRS §2.2 | **Resolved** |
| **PRM-04** | **High** | `bank_accounts` scope rules keyed strictly on `ownerType` and non-null IDs; schema enforces required `pacsId`/`societyId`. | `02`, `04`, `06` | `FR-052`, `FR-053`, SRS §3.8 | **Resolved** |
| **PRM-05** | **High** | PACS profile edit (`pacs:update_profile`, strips `status`) separated from privileged `pacs:change_status` (`PATCH /masters/pacs/:id/status`). Whether SA receives `pacs:update_profile` remains **pending approval**. | `01`, `02`, `04`, `05`, `07` | `FR-042`, `FR-048`, SRS §3.7 | **Resolved (SA grant pending approval)** |
| **PRM-06** | **Low** | `notifications` explicitly documented as `SELF`-scoped in `02` §3.1 and `07`. | `02`, `07` | `FR-022`–`FR-025` | **Resolved** |
| **PRM-07** | **Low** | Field-level projection restriction for `CEO/DRC` read-only User Directory. | `02`, `03`, `07` | SRS §2.2 | **Needs correction** |

---

## 6. Incomplete Workflows & UI/UX Gaps (`03` & `05`)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **WF-01** | **Medium** | Added 4 Mermaid workflows (`05` §1.7–§1.10): Asset Lifecycle & Disposal, User Deactivation Handover, Async Export Job Lifecycle, Audited Bank Reveal; added `GET /users/:id/handover-preview` (`07`). | `05`, `07` | `FR-032`, `FR-052`, `FR-057`–`064`, `FR-075` | **Resolved** |
| **WF-02** | **Medium** | Added `UI-USR-03` (Deactivation & Handover modal), `UI-BNK-04` (Manual Bank Import Fallback `[PENDING UQ-08]`), and `UI-ERR-01`–`05` (`403`/`404`/`500`/Session Expired/`409`/`423`). | `05` | `FR-043`, `FR-075`, SRS §8 | **Resolved** |
| **WF-03** | **Low** | Added `05` §4 responsive layout rules for dense screens (`UI-UPL-02`, `UI-SET-03`, `UI-BNK-03`) across Desktop, Tablet, and Mobile. | `05` | SRS §1.2 | **Resolved** |

---

## 7. API Design Issues (`07-System-Architecture-API-and-Dev-Plan.md`)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **API-01** | **High** | Added all missing endpoints: `/health`, `/ready`, `/auth/csrf`, `/masters/departments`, `/masters/pacs/:id/status`, `/uploads/:id/validate`, `/uploads/:id/rejected-export`, `/complaints/:id/remarks`, `/complaints/:id/close`, `/files/:id/acknowledge`, `/files/:id/return`, `/files/:id/approve`, `/files/:id/close`, `/reports/jobs/:jobId`, `/reports/jobs/:jobId/download`. | `01`, `07` | `FR-003`–`006`, `FR-014`, `FR-032`, `FR-067`–`070`, `FR-082`, SRS §5.3 | **Resolved** |
| **API-02** | **High** | Added `version: Int32` to stateful mutable collections (`04`) and `ETag`/`If-Match`/`expectedVersion` returning `409 CONFLICT_STALE_VERSION` (`07`). | `04`, `07` | `FR-019`, `FR-061`, `FR-067` | **Resolved** |
| **API-03** | **Medium** | **No server-side pagination ceiling** specified (e.g., max `limit=100`). | `07` | NFR-PERF-01 | **Needs correction** |
| **API-04** | **Medium** | **No centralized application error code catalog** documented. | `07` | NFR-SEC-02 | **Needs correction** |
| **API-05** | **Medium** | **External adapter resilience controls** (timeouts, backoff, distributed sync lock, circuit breaker). | `07` | `FR-035`, `FR-036`, `FR-041`, NFR-PERF-04 | **Needs correction** |

---

## 8. Development Plan Gaps (`07` §4)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref | Status |
|---|---|---|---|---|---|
| **DEV-01** | **Medium** | **Explicit phase dependencies & parallel tracks** (Phase 8 blocked on `UQ-07`; Phases 9 & 10 can run in parallel). | `07` | SRS §10 | **Needs correction** |
| **DEV-02** | **Medium** | **Shift-left testing gates per phase** (P4–P10 unit, integration & cross-scope negative RBAC tests). | `07` | SRS §11 | **Needs correction** |
| **DEV-03** | **Medium** | **Environment promotion, CI gates & idempotent seed/migration strategy.** | `07` | SRS §12, §16 | **Needs correction** |

---

## 9. Unresolved Decisions Requiring Stakeholder Approval

| ID | Decision Topic | Affected Docs | Status |
|---|---|---|---|
| **APP-01** | **MongoDB Atlas vs. Normalized Relational DB (`ADR-01` / `UQ-03`)** | `00`, `04` | **Ready subject to approval** |
| **APP-02** | **CEO / DRC exact jurisdiction scope, reporting lines & audit log access (`UQ-01`)** | `01`, `02`, `03` | **Ready subject to approval** |
| **APP-03** | **e-Course module scope (`ADR-05` / `UQ-02`)** | `00`–`05` | **Blocked by external dependency** |
| **APP-04** | **SLA/overdue thresholds & complaint escalation rules (`UQ-04`, `UQ-05`)** | `01`, `04`, `05` | **Blocked by external dependency** |
| **APP-05** | **Official Excel/CSV upload templates & duplicate keys (`UQ-06`)** | `01`, `05` | **Blocked by external dependency** |
| **APP-06** | **Attendance API docs, auth & payload schema (`UQ-07`)** | `01`, `04`, `07` | **Blocked by external dependency** |
| **APP-07** | **Bank Data/API vs. manual file-import fallback (`UQ-08`)** | `01`, `04`, `05`, `07` | **Blocked by external dependency** |
| **APP-08** | **Email / SMS providers (`UQ-09`)** | `01`, `07` | **Blocked by external dependency** |
| **APP-09** | **Who may unmask full bank account numbers & MFA requirement (`UQ-10`)** | `01`, `02`, `06` | **Ready subject to approval** |
| **APP-10** | **Authoritative Master Data (Districts, Societies, PACS, Departments, Loan Types) (`UQ-11`)** | `01`, `04` | **Blocked by external dependency** |
| **APP-11** | **Scale, retention, RPO/RTO & Atlas production tier (`ADR-02`, `UQ-12`)** | `00`, `04`, `06` | **Ready subject to approval** |
| **APP-12** | **Report layouts, branding & reporting period rules (`UQ-13`)** | `01`, `03`, `05` | **Blocked by external dependency** |
| **APP-13** | **Private S3-compatible storage (`ADR-03`), MongoDB job worker (`ADR-04`), dormant Razorpay boundary (`ADR-06`)** | `00`, `04`, `07` | **Ready subject to approval** |

---

## 10. Final Readiness Status (Post-Corrections)

| Domain / Area | Status | Reason |
|---|---|---|
| **Critical Technical Architecture** | **Resolved** | Both Critical issues (`REQ-01`, `PRM-01`) fixed consistently across all docs. |
| **High-Severity Technical Controls** | **Resolved** | All 14 technically correctable High items resolved (`CNF-02`, `DB-01`–`03`, `PRM-02`–`05`, `SEC-01`–`04`, `API-01`–`02`). |
| **SRS FR Coverage (`FR-001`–`FR-086`)** | **Ready subject to approval** | All 86 FRs mapped and aligned; add per-FR acceptance criteria (`REQ-02`) during Phase 1 sign-off. |
| **RBAC & Data Scope (`02`)** | **Ready subject to approval** | Hardened dual-layer & dual-scope design complete; pending `UQ-01` (CEO/DRC) & `UQ-10` (bank reveal). |
| **Role-Specific Dashboards (`03`)** | **Ready subject to approval** | 7 responsive live-data dashboards; align `CEO/DRC` audit log view once `UQ-01` approved. |
| **MongoDB Atlas Architecture (`04`)** | **Ready subject to approval** | Updated schemas/indexes/concurrency/append-only role; pending **`ADR-01`** (Mongo vs. relational) & **`ADR-02`** (prod tier). |
| **Security Architecture (`06`)** | **Ready subject to approval** | All High security controls resolved; Medium hardening (`SEC-05`–`11`) recommended before Phase 4 build. |
| **UI/UX & Module Workflows (`05`)** | **Ready for Review-Only Prototype** | All Bucket 1 items (`CNF-04`, `WF-01`, `WF-02`, `WF-03`) resolved; unresolved business rules stay explicitly marked `[PENDING APPROVAL]`. |
| **REST API Specification (`07`)** | **Ready subject to approval** | All missing endpoints & concurrency preconditions added; add pagination cap, error enum & adapter resilience (`API-03`–`05`). |
| **Attendance / Bank API / e-Course** | **Blocked by external dependency** | Awaiting `UQ-02`, `UQ-07`, `UQ-08`, `UQ-09`. |
| **Future Razorpay Boundary** | **Ready** | Properly excluded from current scope; dormant adapter boundary only. |
| **Overall Project Readiness for Coding** | **NOT APPROVED / NOT PRODUCTION-READY** | Technically hardened for stakeholder review, but **do not start UI prototyping or coding** until `APP-01`–`APP-13` are approved and remaining Medium items are scheduled/closed. |

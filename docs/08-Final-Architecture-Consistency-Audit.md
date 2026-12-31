# Final Architecture Consistency Audit — BFMS PACS Management System

**Initial Audit Date:** 2026-12-28  
**Re-Audit Date (Post-Corrections):** 2026-12-30  
**Audited Documents:** `00` through `21` + `backend/README.md` cross-checked against [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx) (SRS v1.0)<br>
**Architecture Approval Status:** **NOT APPROVED — Pending Department Sign-Off & External Dependencies**  
**Implementation Status:** **FRONTEND REVIEW PROTOTYPE COMPLETE (`frontend/`, `docs/11`–`18`) — PRODUCTION BACKEND NOT STARTED (`backend/` contains `README.md` only)**

---

## Executive Re-Audit Summary

All **86 functional requirements (`FR-001` to `FR-086`)** are verified present in [01-SRS-Analysis-and-Traceability-Matrix.md](file:///d:/PC/Blogs/pacs/docs/01-SRS-Analysis-and-Traceability-Matrix.md) (**0 missing FR IDs**). Across the **55 unique audit items** tracked in Sections 1–8:

- **`RESOLVED`:** **42** (`REQ-01, 04, 07, 08`; `CNF-02, 06, 07`; `SEC-01`–`06, 08`–`11`; `DB-01`–`07, 09, 10`; `PRM-01`–`04, 06, 07`; `WF-01`–`03`; `API-01`–`04`; `DEV-01`–`03`) — *with `SEC-09`, `API-05`, and `DEV-03` updated in Batch 4 to reflect Redis-backed distributed rate limiting, BullMQ + Redis + distributed Redis sync locks, Argon2id + unique salt + separately managed pepper, asymmetric JWT (`RS256`/`EdDSA` + `kid` rotation), and optional/future OAuth 2.0/OIDC SSO (`TBD`)*
- **`PARTIALLY RESOLVED`:** **6** (`REQ-02`, `CNF-03`, `CNF-04`, `CNF-05`, `PRM-05`, `API-05`)
- **`PENDING STAKEHOLDER APPROVAL`:** **5** (`REQ-05`, `REQ-06`, `CNF-01`, `SEC-07`, `DB-11`)
- **`BLOCKED BY EXTERNAL DEPENDENCY`:** **2** (`REQ-03`, `DB-08`)

> **Governance Reconciliation (`2026-12-30` Batch 4):** Across the `20` tracked decisions in `docs/00` §5 & `docs/21`, **`ADR-04` (`BullMQ + Redis`) is `APPROVED` under project-owner technical direction** (noting Redis is **not yet provisioned**), leaving **`19` `PENDING APPROVAL` decisions** requiring stakeholder, governance, or external provider sign-off. `ADR-01` (`CNF-01` / `UQ-03`) remains **`PENDING STAKEHOLDER APPROVAL` (`PROPOSED — NOT APPROVED`)** until the formal SRS §6 deviation waiver is signed off, and MongoDB Atlas is **not yet provisioned**.

### Overall Classification Legend
- **`RESOLVED`** — Technical specification completed and cross-checked across all affected documents.
- **`PARTIALLY RESOLVED`** — Either technical spec is incomplete (`REQ-02`, `CNF-03`), or technical spec is completed while role/provider dependencies remain pending (`CNF-04`, `CNF-05`, `PRM-05`, `API-05`).
- **`PENDING STAKEHOLDER APPROVAL`** — Specification complete or proposed; awaiting formal stakeholder/ADR sign-off.
- **`BLOCKED BY EXTERNAL DEPENDENCY`** — Cannot be finalized without external API docs or provider schemas.

---

## 1. Missing Requirements & Coverage Gaps

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **REQ-01** | **Critical** | `departments` master entity added across DB (`04`), ER diagram, API (`07`), `UI-SET-02` (`05`), `FR-082` (`01`), and `DEPARTMENT` scope (`02`). No unapproved hierarchy invented. | `01`, `02`, `03`, `04`, `05`, `07` | `FR-011`, `FR-060`, `FR-067`, `FR-082`, `UQ-11` | **RESOLVED** |
| **REQ-02** | **Medium** | **Per-FR testable acceptance criteria** are not yet expanded beyond module-level criteria in Doc 01 §6. | `01` | SRS §11, `FR-001`–`FR-086` | **PARTIALLY RESOLVED** |
| **REQ-03** | **Medium** | **Bank Data API / file-import fallback (SRS §8)** lacks confirmed external bank feed schema (`UQ-08`). | `05`, `07` | `FR-043`, SRS §8, `UQ-08` | **BLOCKED BY EXTERNAL DEPENDENCY** |
| **REQ-04** | **Medium** | Dedicated append-only `bank_account_history` collection added (`04` §4.3, `SEC-02`) for `GET /bank-accounts/:id/history`. | `04`, `07` | `FR-056`, `FR-083` | **RESOLVED** |
| **REQ-05** | **Medium** | **e-Course functional module** is absent from SRS §3/§6; kept deferred pending department requirements. | `01`, `02`, `03`, `04`, `05` | SRS §2.1–§2.2, `UQ-02` | **PENDING STAKEHOLDER APPROVAL** |
| **REQ-06** | **Low** | **`FR-084` (configurable reporting periods)** presets noted (`07` §2); official FY/preset rules await approval (`UQ-13`). | `04`, `05`, `07` | `FR-084`, `UQ-13` | **PENDING STAKEHOLDER APPROVAL** |
| **REQ-07** | **Low** | `FR-021` unresolved complaints invariant encoded in `07` §2 (`GET /reports/:type`). | `07` | `FR-021`, `FR-033` | **RESOLVED** |
| **REQ-08** | **Low** | Broken line anchor in Doc 00 (`#L211-L229` → `#L254-L272`) fixed and Docs `08`–`20` indexed. | `00` | N/A | **RESOLVED** |

---

## 2. Conflicting Specifications

| ID | Severity | Conflict Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **CNF-01** | **High** | **SRS §6 mandates relational DB vs. owner-selected MongoDB Atlas stack.** Formal SRS §6 waiver (`ADR-01` / `UQ-03`) `PROPOSED — NOT APPROVED`. | `00`, `04`, `19` | SRS §6, `UQ-03` | **PENDING STAKEHOLDER APPROVAL** |
| **CNF-02** | **High** | `pacs_bank_status:compare` added to permission catalog, Role-Permission Matrix (`02`), CA quick action (`03`), `UI-BNK-01` (`05`), and `POST /pacs-bank-status/compare` (`07`). | `02`, `03`, `05`, `07` | `FR-044` | **RESOLVED** |
| **CNF-03** | **Medium** | **`CEO / DRC` Audit Log access conflict** (`02` lists `V*` vs. `03` Dashboard 3 excludes Audit Logs) awaiting `UQ-01`. | `02`, `03` | SRS §2.2, §9, `UQ-01` | **PARTIALLY RESOLVED** *(awaiting `UQ-01`)* |
| **CNF-04** | **Medium** | Technical spec complete (`assets:dispose` isolated in `02`, `04`, `05`, `06`, `07`); final SA/DU disposal grant remains pending stakeholder approval. | `02`, `04`, `05`, `06`, `07` | `FR-061`, `FR-062` | **PARTIALLY RESOLVED** *(spec complete; SA/DU grant pending)* |
| **CNF-05** | **Medium** | Technical spec complete (`acknowledge`, `return`, `approve`, `close` mapped in `02`, `05`, `07`); final `approve`/`close` approver roles await `UQ-01`. | `02`, `05`, `07` | `FR-067`–`FR-070` | **PARTIALLY RESOLVED** *(spec complete; approvers pending `UQ-01`)* |
| **CNF-06** | **Medium** | `GET /dashboard/central` bound strictly to `dashboard:view_central` (`02`, `07`). | `02`, `07` | `FR-027`, `FR-028` | **RESOLVED** |
| **CNF-07** | **Low** | `solutions.responsibleOfficerId` aligned with `submittedBy` UI alias (`02` §6.8, `04`). | `02`, `04` | `FR-017`–`FR-019` | **RESOLVED** |

---

## 3. Security Gaps

| ID | Severity | Security Gap / Control | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **SEC-01** | **High** | AES-256-GCM 12-byte CSPRNG IV uniqueness, AAD binding, startup key entropy check, `keyVersion` & HMAC pepper rotation, and **separate backup key custody** documented. | `04`, `06` | `FR-052`, NFR-SEC-06 | **RESOLVED** |
| **SEC-02** | **High** | Custom MongoDB Atlas DB role (`find` + `insert` ONLY, denying `update`/`remove`/`dropCollection`) specified for `audit_logs`, `complaint_history`, `asset_movements`, and `file_movements`. | `04`, `06` | SRS §9, `FR-080`, NFR-SEC-05 | **RESOLVED** |
| **SEC-03** | **High** | `GET /attachments/:id/download` mandates `scanStatus === 'CLEAN'`, parent-record jurisdiction re-check, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`. | `06`, `07` | `FR-002`, `FR-081`, NFR-SEC-02 | **RESOLVED** |
| **SEC-04** | **High** | Allow-listed export projections mandated to exclude encrypted/plaintext bank account numbers, `passwordHash`, `passwordHistory`, `tokenHash`, and secrets. | `06`, `07` | `FR-032`, `FR-052`, `FR-079` | **RESOLVED** |
| **SEC-05** | **Medium** | Double-submit CSRF flow (`GET /auth/csrf`, `X-CSRF-Token`, `Origin` check, 9-part spec) completed in `06` §8. | `06`, `07` | `FR-085`, NFR-SEC-01 | **RESOLVED** |
| **SEC-06** | **Medium** | Dual-key `(loginId, IP)` brute-force lockout & DoS protection completed in `06` §8. | `06` | NFR-SEC-01 | **RESOLVED** |
| **SEC-07** | **Medium** | Bank reveal, MFA policy & `SEC-01` technical spec completed in `06` §8; authorized roles & MFA requirement await `UQ-10`. | `06` | `UQ-10`, NFR-SEC-01 | **PENDING STAKEHOLDER APPROVAL** *(spec complete; `UQ-10` pending)* |
| **SEC-08** | **Medium** | ZIP bomb (`100:1` ratio, `50 MB` uncompressed, `30s` timeout) & magic-byte guards completed in `06` §8. | `06` | `FR-001`, `FR-003` | **RESOLVED** |
| **SEC-09** | **Medium** | Redis-backed distributed API rate limiting (8 endpoint tiers, `RateLimit-*`/`Retry-After` headers, `429 RATE_LIMITED`, and fail-closed/emergency Redis outage fallback; numeric thresholds subject to final calibration) completed in `06` §8. | `06`, `07` | NFR-PERF-02, NFR-SEC-01 | **RESOLVED** |
| **SEC-10** | **Medium** | Single-use 256-bit setup-link & activation policy completed in `06` §8. | `06` | `FR-075`, `FR-077` | **RESOLVED** |
| **SEC-11** | **Medium** | Strict allowlist redaction for `api_logs` & `attendance.rawPayload` completed in `06` §8. | `04`, `06` | `FR-035`, `FR-040`, `FR-041` | **RESOLVED** |

---

## 4. Database Design Issues (`04-MongoDB-Database-Architecture.md`)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **DB-01** | **High** | Converted unique business-key indexes on soft-deletable collections to **partial unique indexes** (`isDeleted: false`). | `04` | SRS §6.2, `FR-082` | **RESOLVED** |
| **DB-02** | **High** | Added `passwordHistory` (capped at last 5, `select: false`) to `users`. | `04`, `06` | `FR-077`, NFR-SEC-01 | **RESOLVED** |
| **DB-03** | **High** | Added `tokenVersion` (`Int32`, default `1`) to `users` and `checkTokenVersion` to auth flow. | `02`, `04`, `06`, `07` | `FR-085`, NFR-SEC-04 | **RESOLVED** |
| **DB-04** | **Medium** | Master soft-delete child-reference integrity rules documented for all 6 masters (`04` §4.9). | `04` | SRS §6.2 | **RESOLVED** |
| **DB-05** | **Medium** | Multi-document ACID transaction catalogue (`04` §4.9) documented across all modules. | `04` | SRS §6.2, §9 | **RESOLVED** |
| **DB-06** | **Medium** | `$jsonSchema` definitions added for `users`, `departments`, `bank_accounts`, `pacs_bank_status`, `assets`, `files`, `audit_logs` (`04` §5). | `04` | SRS §6.2 | **RESOLVED** |
| **DB-07** | **Medium** | `bank_accounts` search indexes (`bankName`, `branchName`, `accountHolderName`, `ifscCode`, text) added (`04` §4.3). | `04` | `FR-054` | **RESOLVED** |
| **DB-08** | **Medium** | **`attendance` unique index** granularity depends on external Attendance API payload (`UQ-07`). | `04` | `FR-035`–`FR-039`, `UQ-07` | **BLOCKED BY EXTERNAL DEPENDENCY** |
| **DB-09** | **Low** | Dedicated append-only `pacs_bank_status_history` collection added (`04` §4.3, `SEC-02`). | `04` | `FR-049` | **RESOLVED** |
| **DB-10** | **Low** | `password_reset_tokens` forensic metadata (`ipAddress`, `requestedBy`, `channel`) added (`04` §4.1). | `04` | `FR-077`, SRS §9 | **RESOLVED** |
| **DB-11** | **Low** | **`audit_logs` cold-archival / retention policy** (pending `UQ-12`). | `04`, `06` | SRS §5.3, §9, `UQ-12` | **PENDING STAKEHOLDER APPROVAL** |

---

## 5. Permission, Hierarchy & Data-Scope Issues

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **PRM-01** | **Critical** | Explicit dual-scope rule added for `files` (origin scope OR current holder/dept/jurisdiction OR pending receiver OR `participantUserIds`), plus backing fields/indexes and action-level permissions (`acknowledge`, `return`, `approve`, `close`). | `02`, `04`, `05`, `07` | `FR-067`–`FR-073`, SRS §2.2 | **RESOLVED** |
| **PRM-02** | **High** | `DEPARTMENT` scope now intersects (`$and`) `districtId`/`societyId` when `departments.level !== "CENTRAL"`. | `02` | SRS §2.2 | **RESOLVED** |
| **PRM-03** | **High** | `CUSTOM` and `COURSE_ONLY` scopes explicitly enforce **fail-closed** (`{ _id: { $in: [] } }` / HTTP `403 SCOPE_EMPTY_DENIED`) on empty/missing allow-lists. | `02`, `06` | SRS §2.2 | **RESOLVED** |
| **PRM-04** | **High** | `bank_accounts` scope rules keyed strictly on `ownerType` and non-null IDs; schema enforces required `pacsId`/`societyId`. | `02`, `04`, `06` | `FR-052`, `FR-053`, SRS §3.8 | **RESOLVED** |
| **PRM-05** | **High** | Technical spec complete (`pacs:update_profile` separated from `pacs:change_status`); whether `SOCIETY_ADMIN` receives `pacs:update_profile` awaits stakeholder approval. | `01`, `02`, `04`, `05`, `07` | `FR-042`, `FR-048`, SRS §3.7 | **PARTIALLY RESOLVED** *(spec complete; SA grant pending)* |
| **PRM-06** | **Low** | `notifications` explicitly documented as `SELF`-scoped in `02` §3.1 and `07`. | `02`, `07` | `FR-022`–`FR-025` | **RESOLVED** |
| **PRM-07** | **Low** | Field-level projection exclusion for `CEO/DRC` User Directory documented in `02` §6.8. | `02`, `03`, `07` | SRS §2.2 | **RESOLVED** |

---

## 6. Incomplete Workflows & UI/UX Gaps (`03` & `05`)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **WF-01** | **Medium** | Added 4 Mermaid workflows (`05` §1.7–§1.10): Asset Lifecycle & Disposal, User Deactivation Handover, Async Export Job Lifecycle, Audited Bank Reveal; added `GET /users/:id/handover-preview` (`07`). | `05`, `07` | `FR-032`, `FR-052`, `FR-057`–`064`, `FR-075` | **RESOLVED** |
| **WF-02** | **Medium** | Added `UI-USR-03` (Deactivation & Handover modal), `UI-BNK-04` (Manual Bank Import Fallback `[PENDING UQ-08]`), and `UI-ERR-01`–`05` (`403`/`404`/`500`/Session Expired/`409`/`423`). | `05` | `FR-043`, `FR-075`, SRS §8 | **RESOLVED** |
| **WF-03** | **Low** | Added `05` §4 responsive layout rules for dense screens (`UI-UPL-02`, `UI-SET-03`, `UI-BNK-03`) across Desktop, Tablet, and Mobile. | `05` | SRS §1.2 | **RESOLVED** |

---

## 7. API Design Issues (`07-System-Architecture-API-and-Dev-Plan.md`)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref / FR | Status |
|---|---|---|---|---|---|
| **API-01** | **High** | Added all missing endpoints: `/health`, `/ready`, `/auth/csrf`, `/masters/departments`, `/masters/pacs/:id/status`, `/uploads/:id/validate`, `/uploads/:id/rejected-export`, `/complaints/:id/remarks`, `/complaints/:id/close`, `/files/:id/acknowledge`, `/files/:id/return`, `/files/:id/approve`, `/files/:id/close`, `/reports/jobs/:jobId`, `/reports/jobs/:jobId/download`. | `01`, `07` | `FR-003`–`006`, `FR-014`, `FR-032`, `FR-067`–`070`, `FR-082`, SRS §5.3 | **RESOLVED** |
| **API-02** | **High** | Added `version: Int32` to stateful mutable collections (`04`) and `ETag`/`If-Match`/`expectedVersion` returning `409 CONFLICT_STALE_VERSION` (`07`). | `04`, `07` | `FR-019`, `FR-061`, `FR-067` | **RESOLVED** |
| **API-03** | **Medium** | Server-side pagination ceiling (`defaultLimit = 20`, `maxLimit = 100`; async export path) specified in `07` §2. | `07` | NFR-PERF-01 | **RESOLVED** |
| **API-04** | **Medium** | Canonical Error Code Catalog (`AUTH_INVALID_CREDENTIALS`, `SCOPE_EMPTY_DENIED`, `CONFLICT_STALE_VERSION`, etc.) added in `07` §6. | `07` | NFR-SEC-02 | **RESOLVED** |
| **API-05** | **Medium** | Resilience rules, Redis distributed sync lock (`SET NX PX` + fencing/TTL), BullMQ retry/backoff/DLQ, & `[PROPOSED INTERFACE CONTRACT]` stubs written in `07` §7; external provider schemas (`UQ-07`/`08`/`09`) remain pending. | `07` | `FR-035`, `FR-036`, `FR-041`, NFR-PERF-04 | **PARTIALLY RESOLVED** *(resilience done; external providers pending)* |

---

## 8. Development Plan Gaps (`07` §4 & §8)

| ID | Severity | Issue Description | Affected Doc(s) | SRS Ref | Status |
|---|---|---|---|---|---|
| **DEV-01** | **Medium** | Explicit phase DAG & parallel tracks (`P8` blocked on `UQ-07`; `P9`/`P10` parallel after `P4`) documented in `07` §8.1. | `07` | SRS §10 | **RESOLVED** |
| **DEV-02** | **Medium** | Shift-left testing gates per phase (`P4`–`P10` Zod, integration & cross-scope negative RBAC tests) documented in `07` §8.2. | `07` | SRS §11 | **RESOLVED** |
| **DEV-03** | **Medium** | Environment promotion (`local/staging/UAT/prod`), Zod env validation (including Redis, BullMQ, `AUTH_PEPPER_*`, asymmetric JWT `kid`/KMS, and optional `OIDC_*` `TBD` placeholders) & idempotent metadata-only seeding documented in `07` §8.3. | `07` | SRS §12, §16 | **RESOLVED** |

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
| **APP-13** | **Private S3-compatible storage (`ADR-03`) & dormant Razorpay boundary (`ADR-06`)** *(Note: `ADR-04` BullMQ + Redis background job architecture is **`APPROVED`** under project-owner technical direction [Redis not yet provisioned], separate from stakeholder sign-off; `APP-13` covers `ADR-03` & `ADR-06` only)* | `00`, `04`, `07`, `21` | **Ready subject to approval** |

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
| **Overall Project Readiness for Coding** | **NOT READY — Awaiting Stakeholder Sign-Off** | All technical specs (`DB-04`–`10`, `SEC-05`–`11`, `API-03`–`05`, `DEV-01`–`03`, `CNF-06`/`07`, `PRM-07`, and Batch 4 Redis/BullMQ/Argon2id+pepper/JWT/OIDC-TBD specs) are resolved in `docs/`, and **`ADR-04` (`BullMQ + Redis`) is `APPROVED`** under project-owner technical direction (excluded from pending blockers; Redis not yet provisioned). However, **do not start backend coding** until the **`19` pending stakeholder/external decisions** (`ADR-01`–`03`, `ADR-05`–`06`, `UQ-01`–`13`, `UX-01`/`02` / `APP-01`–`13`) are formally signed off (see [20-Pre-Backend-Resolution-and-Readiness-Report.md](file:///d:/PC/Blogs/pacs/docs/20-Pre-Backend-Resolution-and-Readiness-Report.md)). |

# Architecture Documentation Change Log — Critical & High-Severity Corrections

**Date:** 2026-12-28  
**Reference Audit:** [08-Final-Architecture-Consistency-Audit.md](file:///d:/PC/Blogs/pacs/docs/08-Final-Architecture-Consistency-Audit.md)  
**Scope:** Documentation corrections only — **zero application code, APIs, DB code, or UI prototypes created.**  
**Approval Notice:** No pending stakeholder decisions (`ADR-01`–`ADR-06`, `UQ-01`–`UQ-13`) were self-approved.

---

## Summary of Changes Applied

| Audit ID | Severity | Affected Document(s) | Correction Applied | Original SRS Requirement Preserved? |
|---|---|---|---|---|
| **REQ-01** | **Critical** | `01`, `02`, `03`, `04`, `05`, `07` | Added `departments` master collection (`code`, `name`, `level`, nullable `districtId`/`societyId`/`pacsId`/`parentDepartmentId`, `status`, `$jsonSchema`, partial unique index, soft-delete guard), `/masters/departments` API, `Departments` tab in `UI-SET-02`, and ER diagram links. No unapproved reporting hierarchy invented. | Yes (`FR-082`, `UQ-11`) |
| **PRM-01** | **Critical** | `02`, `04`, `05`, `07` | Added explicit dual-scope authorization rule for `files` (origin scope **OR** current holder/dept/jurisdiction **OR** pending receiver **OR** `participantUserIds`); added `currentDistrictId`/`SocietyId`/`PacsId`, `pendingReceiverUserId`/`DepartmentId`, `participantUserIds` + indexes; added explicit `files:acknowledge`, `return`, `approve`, `close` permissions, UI gates, and API endpoints. | Yes (`FR-065`–`FR-074`, SRS §2.2) |
| **CNF-02** | **High** | `02`, `03`, `05`, `07` | Added `compare` action (`pacs_bank_status:compare`) to permission catalog, Role-Permission Matrix, CA dashboard quick action, `UI-BNK-01` button guard, and `POST /pacs-bank-status/compare`. | Yes (`FR-044`) |
| **DB-01** | **High** | `04` | Converted unique business-key indexes on soft-deletable collections to **partial unique indexes** (`partialFilterExpression: { isDeleted: false }`, plus `$type: "string"` for optional sparse fields like `email`). | Yes (SRS §6.2, `FR-082`) |
| **DB-02** | **High** | `04`, `06` | Added `passwordHistory: [{ hash, changedAt }]` (`select: false`, capped at 5) to `users` and cross-referenced it in Security §1. | Yes (`FR-077`, NFR-SEC-01) |
| **DB-03** | **High** | `02`, `04`, `06`, `07` | Added `tokenVersion: Int32` (default `1`) to `users`, documented revocation triggers, and added `checkTokenVersion` to JWT validation flow. | Yes (`FR-085`, NFR-SEC-04) |
| **PRM-02** | **High** | `02` | Hardened `DEPARTMENT` scope to intersect (`$and`) `districtId`/`societyId` when `departments.level !== "CENTRAL"`, preventing cross-district data leaks. | Yes (SRS §2.2) |
| **PRM-03** | **High** | `02`, `06` | Documented **fail-closed** enforcement for `CUSTOM` and `COURSE_ONLY` scopes: empty/missing allow-list arrays return `{ _id: { $in: [] } }` / HTTP `403 SCOPE_EMPTY_DENIED`, never `{}`. | Yes (SRS §2.2) |
| **PRM-04** | **High** | `02`, `04`, `06` | Enforced `ownerType`-keyed `bank_accounts` scope rules rejecting `null` IDs; required non-null `pacsId`/`societyId` based on `ownerType`. | Yes (`FR-052`, `FR-053`) |
| **PRM-05** | **High** | `01`, `02`, `04`, `05`, `07` | Separated PACS profile editing (`pacs:update_profile`, strips `status`) from privileged status changes (`pacs:change_status`, `PATCH /masters/pacs/:id/status`, mandatory reason + audit log). | Yes (`FR-042`, `FR-048`, `EX-06`) |
| **SEC-01** | **High** | `04`, `06` | Specified unique 12-byte CSPRNG IV per AES-256-GCM encryption, AAD binding (`recordId`/`ownerType`/owner ID), startup fail-fast key check, `keyVersion` & HMAC pepper rotation, and **separate key custody** from Atlas backups. | Yes (`FR-052`, NFR-SEC-06) |
| **SEC-02** | **High** | `04`, `06` | Specified **custom MongoDB Atlas DB role** granting `find` + `insert` ONLY (denying `update`/`remove`/`dropCollection`) on `audit_logs`, `complaint_history`, `asset_movements`, and `file_movements`. | Yes (SRS §9, `FR-080`, NFR-SEC-05) |
| **SEC-03** | **High** | `06`, `07` | Mandated `scanStatus === 'CLEAN'` gate, parent-record jurisdiction re-verification, and `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff` + `Cache-Control: no-store` on `GET /attachments/:id/download`. | Yes (`FR-002`, `FR-081`) |
| **SEC-04** | **High** | `06`, `07` | Mandated allow-listed export field projections excluding `accountNumberEncrypted`, plaintext account numbers, `passwordHash`, `passwordHistory`, `tokenHash`, and secrets from all sync/async exports. | Yes (`FR-032`, `FR-052`, `FR-079`) |
| **API-01** | **High** | `01`, `07` | Added missing endpoints: `/health`, `/ready`, `/auth/csrf`, `/masters/departments`, `/masters/pacs/:id/status`, `/uploads/:id/validate`, `/uploads/:id/rejected-export`, `/complaints/:id/remarks`, `/complaints/:id/close`, `/files/:id/acknowledge`, `/files/:id/return`, `/files/:id/approve`, `/files/:id/close`, `/reports/jobs/:jobId`, `/reports/jobs/:jobId/download`. | Yes (SRS §3, §4, §5.3) |
| **API-02** | **High** | `04`, `07` | Added `version: Int32` to mutable stateful collections and required `ETag`/`If-Match` (or `expectedVersion`) optimistic concurrency returning `409 CONFLICT_STALE_VERSION` on stale writes. | Yes (`FR-019`, `FR-061`, `FR-067`) |
| **REQ-08** *(bonus low fix)* | Low | `00` | Fixed broken line anchor `#L211-L229` → `#L254-L272` pointing to `UQ-01`–`UQ-13` in Doc 01; added Docs `08` and `09` to index table. | N/A |

---

## Batch 2 — Bucket 1 Pre-Prototype Corrections (2026-12-28)

| Audit ID | Severity | Affected Document(s) | Correction Applied | Original SRS Requirement Preserved? |
|---|---|---|---|---|
| **CNF-04** | Medium | `02`, `04`, `05`, `06`, `07` | Separated `assets:dispose` as an independent privileged permission (`Dsp*` for SA/DU pending department approval; never bundled in `assets:update`/`forward`). Added `disposedAt`/`disposedBy`/`disposalReason` on `assets`, distinct Disposal confirmation modal in `UI-AST-03`, `POST /api/v1/assets/:id/dispose` (atomic TX + `asset_movements` `DISPOSAL` + `audit_logs`), and explicitly documented `PATCH /assets/:id/status` rejects `DISPOSED`. | Yes (`FR-057`–`FR-064`, SRS §3.9) |
| **WF-01** | Medium | `05`, `07` | Added 4 missing Mermaid workflows to `05`: **1.7** Asset Lifecycle & Disposal, **1.8** User Deactivation & Pending-Item Handover, **1.9** Async Report Export Job Lifecycle, and **1.10** Audited Bank Account Reveal. Added `GET /users/:id/handover-preview` in `07`. | Yes (`FR-032`, `FR-052`, `FR-057`–`064`, `FR-075`, `FR-085`) |
| **WF-02** | Medium | `05` | Added screen specifications for `UI-USR-03` (Deactivation & Handover Modal), `UI-BNK-04` (Manual Bank Import Fallback — `[PENDING APPROVAL — UQ-08]`), and `UI-ERR-01`–`05` (`403`, `404`, `500`, Session Expired modal, `409 Conflict` / `423 Scan Pending` states). | Yes (`FR-043`, `FR-075`, SRS §8) |
| **WF-03** | Low | `05` | Added §4 **Responsive Layout Rules for Dense Screens** (`UI-UPL-02`, `UI-SET-03`, `UI-BNK-03`) covering Desktop (`>=1280px`), Tablet (`768px–1279px`), and Mobile (`<768px`) stacked cards, accordions, sticky columns, and `44×44px` touch targets. | Yes (SRS §1.2) |

---

## Explicitly Unchanged / Pending Stakeholder Approvals
- **`ADR-01` / `UQ-03` (`CNF-01`)**: MongoDB Atlas vs. normalized relational DB (SRS §6).
- **`ADR-02` / `UQ-12`**: MongoDB Atlas production deployment tier, scale, retention, RPO/RTO.
- **`UQ-01`**: CEO / DRC exact reporting lines, jurisdiction scope & approval permissions.
- **`UQ-02` (`ADR-05`)**: e-Course module scope and functional requirements.
- **`UQ-04`, `UQ-05`**: Department SLA/overdue thresholds and escalation rules.
- **`UQ-06`**: Official Excel/CSV upload templates and duplicate-matching keys.
- **`UQ-07`**: External Attendance API documentation, credentials & payload schema.
- **`UQ-08`**: External Bank Data/API vs. manual file-import fallback.
- **`UQ-09`**: Email / SMS provider approvals.
- **`UQ-10`**: Who may unmask full bank account numbers & MFA requirement.
- **`UQ-11`**: Authoritative master data lists (Districts, Societies, PACS, Departments, Loan Types).
- **`UQ-13`**: Official report formats, branding & financial year definition.


---

## Batch 3 — Pre-Backend Technical Specification & ADR-01 Resolution (2026-12-30)

| Audit / Spec ID | Severity | Affected Document(s) | Correction Applied | Original SRS Requirement Preserved? |
|---|---|---|---|---|
| **ADR-01 (`UQ-03`, `CNF-01`)** | **High** | `00`, `01`, `04`, `19`, `backend/README.md` | Updated to reflect owner's **MongoDB Atlas** selection (`Node.js` + `Express` + `TypeScript` + `Mongoose`) with formal SRS §6 relational-DB deviation/waiver request. Status remains **`PROPOSED — NOT APPROVED`** until formal sign-off. | Yes (SRS §6 deviation explicitly documented) |
| **DB-04, DB-05, DB-06, DB-07, DB-09, DB-10, REQ-04** | Medium/Low | `04` | Added master soft-delete child-ref guard matrix (`DB-04`), multi-document ACID TX catalogue (`DB-05`), `$jsonSchema` definitions (`DB-06`), `bank_accounts` search indexes (`DB-07`), `pacs_bank_status_history` (`DB-09`), `bank_account_history` (`REQ-04`), and `password_reset_tokens` forensic metadata (`DB-10`). | Yes (SRS §3.8, §6, §9) |
| **SEC-05 through SEC-11** | Medium | `06` | Completed full 9-part security specs for CSRF (`SEC-05`), `(loginId, IP)` brute-force lockout (`SEC-06`), bank reveal & MFA (`SEC-07`), `.xlsx` & ZIP-bomb guards (`SEC-08`), tiered rate limits (`SEC-09`), setup links (`SEC-10`), and `api_logs` redaction (`SEC-11`). | Yes (`FR-001`–`003`, `035`, `052`, `075`–`085`) |
| **API-03, API-04, API-05, `UQ-07`–`09`, `REQ-06`/`07`** | Medium/Low | `07` | Added pagination ceiling (`API-03`), canonical error code enum (`API-04`), external resilience & proposed Attendance/Bank/Email-SMS contracts (`API-05`, preserving `API N/A` never-`0`), `FR-084` presets (`REQ-06`), and `FR-021` invariant (`REQ-07`). | Yes (`FR-021`, `035`–`049`, `084`) |
| **DEV-01, DEV-02, DEV-03, CNF-06, CNF-07, PRM-07** | Medium/Low | `02`, `07`, `08` | Bound `/dashboard/central` to `dashboard:view_central` (`CNF-06`), aligned `solutions.responsibleOfficerId` (`CNF-07`), added `CEO_DRC` user directory projection (`PRM-07`), phase DAG (`DEV-01`), shift-left RBAC test gates (`DEV-02`), and TypeScript/Mongoose/env standards (`DEV-03`). | Yes (SRS §2.2, §10–§12) |
| **Stakeholder Approval Register** | Governance | `00`, `01` | Consolidated `ADR-01`–`06`, `UQ-01`–`13`, `PRM-05`/`07`, `CNF-04`, and `OPERATOR_PREVIEW`/`/login` role selector with explicit `PENDING APPROVAL` status. | Yes (no approvals fabricated) |

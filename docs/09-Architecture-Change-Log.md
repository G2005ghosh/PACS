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


---

## Batch 4 — Project-Owner Stack & `ADR-04` Architecture Reconciliation (2026-12-30)

> **Governance & Boundary Notice:** `ADR-04` (**BullMQ + Redis**) is recorded as **`APPROVED`** under **project-owner technical direction** (noting Redis is **not yet provisioned**). Neither **Redis** nor **MongoDB Atlas** has been provisioned, zero application/connection code was written, zero OAuth providers or credentials were invented, all **7 official SRS roles** remain unchanged, **`ADR-01` (`UQ-03` / `CNF-01`) remains `PROPOSED — NOT APPROVED`**, and all **19** stakeholder/governance/external decisions remain **`PENDING APPROVAL`**. Numeric defaults (Argon2id costs, JWT/refresh TTLs, Redis limits/sizing, BullMQ concurrency/retries/retention, rate-limit thresholds) are marked **subject to final calibration**.

### Summary of Batch 4 Updates Across the `15` Updated Files

| File(s) | Scope / Batch 4 Changes Applied | Original SRS / Governance Preserved? |
|---|---|---|
| **`docs/00`** | Updated Stack header (`Redis · BullMQ`), §2 classification & `ADR-04` to **`APPROVED`** (Project-Owner Technical Direction; Redis not yet provisioned) with MongoDB `report_jobs`/`api_logs` durable history + Redis `SET NX PX` `sync_locks`, and §5 Approval Register counts (`20` tracked decisions across `15` rows: **`1` `APPROVED`** + **`19` `PENDING APPROVAL`** across `14` pending rows). | Yes (`ADR-01` = `PROPOSED — NOT APPROVED`; 7 SRS roles unchanged) |
| **`docs/01`** | Updated target stack header (`Redis · BullMQ`), §4 (`FR-024`, `FR-032`, `FR-034`, `FR-036`, `FR-079`) to BullMQ + Redis worker execution paired with MongoDB `report_jobs`/`api_logs` durable history, and §5 (`NFR-SEC-01`, `NFR-PERF-02`, `NFR-PERF-04`) to reference Argon2id + salt + separate pepper, Redis-backed distributed rate limiting/lockout, asymmetric JWT + optional future OIDC (`TBD`), and BullMQ + Redis. | Yes (`UQ-01`–`13` pending; 86 FRs preserved) |
| **`docs/02`** | Updated §2 auth & session flow: Argon2id + unique CSPRNG salt + separately managed pepper (`pepperVersion`), asymmetric JWT (`RS256`/`EdDSA` + `kid` rotation, `15m` *subject to final calibration*), live backend-enforced permission & scope resolution (**never** trusting JWT claims alone; MongoDB authoritative lookup + optional bounded Redis cache), Redis-backed rate limiting & optional `jti` denylist, and **OAuth 2.0 / OIDC Optional/Future SSO Pattern (`TBD`)** (PKCE `S256`, `state`, `nonce`, disabled JIT elevation). | Yes (7 official SRS roles & dual-layer RBAC preserved) |
| **`docs/04`** | Updated `users` (`pepperVersion`, `passwordHistory` with `pepperVersion`, optional future `ssoLinks` metadata `provider: TBD`), `report_jobs` (`bullmqJobId`, `QUEUED` reconciliation), `users` `$jsonSchema` (`DB-06`), and §6 `ADR-04` to Option B (**BullMQ + Redis** + MongoDB durable history) — **`APPROVED`** under project-owner technical direction (Redis not yet provisioned). | Yes (`ADR-01` = `PROPOSED — NOT APPROVED`; no Atlas provisioned) |
| **`docs/05`** | Updated §1.1 Auth Flowchart & `UI-AUTH-01` with optional future OIDC SSO placeholder (`[OPTIONAL FUTURE SSO — PROVIDER TBD]`) and §1.9 Async Report Export to note BullMQ + Redis worker dispatch paired with durable MongoDB `report_jobs`. | Yes (prototype/pending flags preserved) |
| **`docs/06`** | Specified Argon2id parameters (`65536` KiB, `timeCost: 3`, `parallelism: 1`, `32`-byte hash, `16`-byte salt — *subject to final calibration*), separate KMS pepper & rotation, optional OIDC (`TBD`) security controls (`SEC-05` `state`/`nonce`/PKCE callback clarification), asymmetric JWT (`RS256`/`EdDSA` + `kid`) + refresh rotation (`Path=/api/v1/auth`) + reuse detection, backend-only RBAC/scope check, **Redis-backed distributed rate limiting** (8 tiers + outage fallback, *subject to final calibration*), Redis security controls, and §9 **Security & Integration Test Specifications** (7 domains). | Yes (`SEC-07` / `UQ-10` remains pending stakeholder approval) |
| **`docs/07`** | Updated §1/§2/§3 for **Redis**, **BullMQ**, `RateLimit-*` headers, `export:<reportJobId>` dispatch, optional future `GET /auth/oidc/login` & `/callback` (`TBD`), TypeScript layout (`config/redis.ts`, `jobs/queues/`, `jobs/workers/`, `integrations/oidc/`), §4/§8 **Redis & BullMQ Architecture Specification** (HA, persistence, `noeviction`, security, failure handling, monitoring, queues, retry/backoff/jitter, DLQ, idempotency, shutdown, payload hygiene), `API-05` Redis distributed sync lock (`SET NX PX` + fencing/TTL), `DEV-02` test matrix cross-ref, and `DEV-03` env vars (retiring `JWT_ACCESS_SECRET` for asymmetric `JWT_*`, `REDIS_*`, `AUTH_PEPPER_*`, `OIDC_*` `TBD`). | Yes (`API N/A` never-`0`, no-auto-bank-mutation & dormant Razorpay preserved) |
| **`docs/08`** | Reconciled Executive Summary (`55` technical audit IDs remain `42 RESOLVED / 6 PARTIALLY RESOLVED / 5 PENDING STAKEHOLDER APPROVAL / 2 BLOCKED BY EXTERNAL DEPENDENCY`; `20` governance decisions = `1 APPROVED` + `19 PENDING`), updated `SEC-09`, `API-05`, `DEV-03`, `APP-13` (noting `ADR-04` `APPROVED`), and §10 readiness (`NOT READY` pending the `19` stakeholder/external decisions). | Yes (no external dependencies marked resolved) |
| **`docs/09`** | Added **Batch 4** summary of all `15` updated files, preserved unchanged historical docs, and preserved unchanged pending approvals. | Yes |
| **`docs/19`** | Updated stack summaries (`Node.js + Express.js + TypeScript + MongoDB Atlas + Mongoose + Redis + BullMQ`), noted `ADR-04` (`BullMQ + Redis`) **`APPROVED`** under project-owner technical direction (neither Redis nor Atlas provisioned), and preserved **`ADR-01` = `PROPOSED — NOT APPROVED`**. | Yes (SRS §6 waiver still required) |
| **`docs/20`** | Reconciled header, §1 (`55` audit IDs `42/6/5/2`), §2 updated file list, §3 Approval Register (`20` decisions: `1` `APPROVED`, `19` `PENDING APPROVAL`), §5 cross-doc checks (including Redis/BullMQ/Argon2id+pepper/JWT/OIDC-TBD & "no infra provisioned"), and §7 **`NOT READY`** (excluding `ADR-04` from pending blockers). | Yes (`19` stakeholder/external blockers retained) |
| **`docs/21`** | Reconciled §1 (`20` tracked decisions: `1` `APPROVED` + `19` `PENDING`), §2 tracker (`ADR-04` = `APPROVED` `2026-12-30` under project-owner technical direction; Redis not yet provisioned), and §3 Decision 4 (`ADR-04` Option B **BullMQ + Redis** — **`APPROVED`**, with MongoDB `report_jobs`/`api_logs` durable history & Redis `SET NX PX` `sync_locks`). | Yes (Decisions 1–3 & 5–20 remain pending) |
| **`backend/README.md`** | Updated §1 Planned Architecture (TypeScript, `ADR-04` **`APPROVED`** `BullMQ + Redis`, Argon2id + salt + pepper, asymmetric JWT + `kid` + optional OIDC `TBD`, Redis rate limiting), §2 planned `.ts` layout (`config/redis.ts`, `jobs/queues/`, `jobs/workers/`, `integrations/oidc/`), and §4 blockers (distinguishing `ADR-04` `APPROVED` from `19` pending stakeholder/external decisions; neither Redis nor Atlas provisioned). | Yes (zero backend code added) |
| **`README.md`** | Updated `backend/` directory summary (`Node.js + Express + TypeScript + MongoDB Atlas + Redis + BullMQ` docs ONLY, no code) and `docs/` range `(00–11)` → `(00–21)`. | Yes |
| **`CLAUDE.md`** | Updated line 4 `docs/00–11` → `docs/00–21` while preserving all 9 non-negotiable rules verbatim. | Yes |

### Explicitly Preserved Unchanged Files (`10` Files)
- **`docs/03-Dashboard-Designs.md`:** Purely role-specific dashboard UI layouts/KPIs with no backend stack, queue, auth-token, or decision-count references.
- **`docs/10-Pre-Prototype-Readiness-and-Action-Plan.md`:** Dated historical pre-prototype readiness snapshot (`2026-12-28`); earlier tentative queue notes are superseded by `docs/09` Batch 4 and `docs/20`.
- **`docs/11`–`docs/18`:** Dated historical frontend prototype implementation & handover reports (`2026-12-28`–`2026-12-29`), preserved unaltered to keep past checkpoint records intact; superseded on backend queue direction by `docs/09` Batch 4 and `docs/20`.

### Explicitly Unchanged Pending Stakeholder Approvals (`19` Decisions)
- **`ADR-01` / `UQ-03` (`CNF-01`)**: `PROPOSED — NOT APPROVED` (MongoDB Atlas SRS §6 relational-DB waiver).
- **`ADR-02` / `UQ-12`**, **`ADR-03`**, **`ADR-05` / `UQ-02`**, **`ADR-06`**, **`UQ-01` (`CNF-03`)**, **`PRM-05 (SA)`**, **`CNF-04 (SA/DU)`**, **`UQ-04`**, **`UQ-05`**, **`UQ-06`**, **`UQ-07`**, **`UQ-08`**, **`UQ-09`**, **`UQ-10` (`SEC-07`)**, **`UQ-11`**, **`UQ-13` (`REQ-06`)**, **`UX-01`**, and **`UX-02` (`OPERATOR_PREVIEW`)**: All remain **`PENDING APPROVAL`** (and external dependencies `UQ-06`–`UQ-09`, `UQ-11`, `UQ-13`, `REQ-03`, `DB-08` remain unresolved until formal provider/stakeholder evidence is received).

# ADR-01 — Database Technology Decision Analysis (PostgreSQL vs. MongoDB Atlas)

**Document ID:** `ADR-01` (`UQ-03`, Audit Ref: `CNF-01`)  
**Date:** 2026-12-30  
**Project:** BFMS PACS — Centralized Cooperative Society & PACS Management System  
**Decision Status:** **`PROPOSED — NOT APPROVED`** *(Awaiting formal Stakeholder / Department / Technical Lead sign-off)*  
**Implementation Status:** **0% — Zero database code, models, or connections exist in `backend/`**

> **Owner Direction (2026-12-30):** The project owner selected **MongoDB Atlas** (`Node.js` + `Express.js` + `TypeScript` + `MongoDB Atlas` + `Mongoose` + `Redis` + `BullMQ`) as the proposed backend stack. `ADR-04` (**BullMQ + Redis**) is **`APPROVED`** under project-owner technical direction, while neither **Redis** nor **MongoDB Atlas** has been provisioned yet. This document is updated to reflect **Option A — MongoDB Atlas** as the proposed database architecture, while keeping the formal `ADR-01` status **`PROPOSED — NOT APPROVED`** until the required SRS §6 deviation waiver and stakeholder approvals are signed off.

---

## 1. Decision Context

An unresolved architectural conflict (`CNF-01` / `ADR-01` / `UQ-03`) exists between the original Software Requirements Specification and the proposed implementation stack:

1. **Original SRS Mandate ([BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx), §6):** Explicitly requires *"a normalized relational database structure"* listing 21 normalized tables with primary keys, relationships, audit metadata, controlled deletion, and sensitive data protection.
2. **Proposed Implementation Stack ([04-MongoDB-Database-Architecture.md](file:///d:/PC/Blogs/pacs/docs/04-MongoDB-Database-Architecture.md), [07-System-Architecture-API-and-Dev-Plan.md](file:///d:/PC/Blogs/pacs/docs/07-System-Architecture-API-and-Dev-Plan.md)):** Proposes **MongoDB Atlas** (document-oriented NoSQL) mapping those 21 SRS tables + 10 supporting collections + 1 inactive future Razorpay boundary, alongside **Redis + BullMQ** (`ADR-04`, **`APPROVED`** under project-owner technical direction; neither MongoDB Atlas nor Redis is provisioned).
3. **Current Audit Blocking Status ([08-Final-Architecture-Consistency-Audit.md](file:///d:/PC/Blogs/pacs/docs/08-Final-Architecture-Consistency-Audit.md), [10-Pre-Prototype-Readiness-and-Action-Plan.md](file:///d:/PC/Blogs/pacs/docs/10-Pre-Prototype-Readiness-and-Action-Plan.md)):** Backend development is blocked until `ADR-01` is formally decided and signed off (SRS §14 Approval Checklist).

---

## 2. Exact Database Requirements Extracted from Original SRS

From [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx):

### 2.1 Explicit Relational Requirement & 21 Core Tables (SRS §6 & §6.1)
> *"The development team must prepare a normalized relational database structure."*

| # | SRS §6.1 Table | Domain / Purpose |
|---|---|---|
| 1–3 | `Users`, `Roles`, `Permissions` | User login/profile, role catalog, module-level permissions |
| 4–6 | `Districts`, `Societies`, `PACS` | Hierarchical cooperative & organizational master records |
| 7–8 | `Bank_Accounts`, `Loan_Types` | Bank account records (protected) & configurable loan categories |
| 9 | `Data_Uploads` | Uploaded Excel/CSV batch headers & counts (`FR-001`–`FR-008`) |
| 10–12 | `Complaints`, `Complaint_History`, `Solutions` | Complaint lifecycle, remarks/assignment history, versioned solutions |
| 13 | `Notifications` | User-scoped alerts & delivery channels (`FR-022`–`FR-026`) |
| 14 | `Attendance` | Synced daily attendance telemetry (`FR-035`–`FR-041`) |
| 15 | `PACS_Bank_Status` | PACS vs. bank comparison snapshots & manual verification (`FR-042`–`FR-049`) |
| 16–17 | `Assets`, `Asset_Movements` | Asset register & append-only allocation/transfer/disposal history |
| 18–19 | `Files`, `File_Movements` | Official file master & append-only sender/receiver movement trail |
| 20–21 | `API_Logs`, `Audit_Logs` | External API synchronization/retry logs & immutable user activity history |

### 2.2 Mandatory Database Design Expectations (SRS §6.2, §5.1, §5.3, §9, §14)
- **Primary Keys & Relationships (§6.2):** Every major record must have a unique primary key, and related records must maintain proper relationships.
- **Audit Metadata (§6.2):** Creation date, modification date, and user details on records.
- **History Preservation (§6.2, §9):** Historical records (`Complaint_History`, `Asset_Movements`, `File_Movements`, `Audit_Logs`, `Solutions`) must be preserved and non-editable by ordinary application users.
- **Controlled Deletion (§6.2):** Deletion of important/referenced records must be restricted.
- **Sensitive Data Protection (§3.8, §5.1, §6.2):** Bank account information must be protected with strict access controls and never exposed in full to unauthorized users.
- **Backup & Disaster Recovery (§5.3):** Regular database backups, disaster recovery procedure, recovery testing, and availability monitoring.
- **Formal Approval Gate (§14):** *"Before coding begins, the development team must obtain approval for ... Database architecture."*

---

## 3. PostgreSQL vs. MongoDB Atlas — Detailed Technical Comparison

| Criterion | PostgreSQL (Managed Relational, e.g., RDS / Cloud SQL / Neon / Supabase) | MongoDB Atlas (Document NoSQL, M10+ Replica Set) |
|---|---|---|
| **1. Data Relationships** | **Native fit.** Hierarchical masters (`Districts -> Societies -> PACS -> Bank_Accounts`, `Departments`, `Users -> Roles -> Permissions`) and parent-child histories map directly to normalized tables and SQL `JOIN`s. | **Emulated.** Uses `ObjectId` references + selective denormalization of `districtId`/`societyId`/`pacsId` + `$lookup` aggregations. |
| **2. Referential Integrity** | **Database-enforced.** `FOREIGN KEY` constraints with `ON DELETE RESTRICT` / `NO ACTION` prevent orphaned records and invalid cross-district/society/PACS links even if application code has a bug (`DB-04`). | **Application-enforced.** MongoDB has **no** foreign-key constraints; orphan prevention and master soft-delete checks must be coded in Express services (`docs/04` §4.2). |
| **3. Transactions** | **Native ACID by default** on every single-node or managed instance—zero extra cluster tier or replica-set caveats; `SELECT ... FOR UPDATE` and atomic `CHECK`/`UNIQUE` constraints work cleanly. | **Replica-set multi-document transactions** supported on Atlas **M10+** (M0/M2/M5 have transaction/throughput limitations — `ADR-02`), with higher lock/write-conflict retry overhead. |
| **4. Financial & Admin Records** | **Superior.** Strict typing (`NUMERIC(14,2)`, `TIMESTAMPTZ`, `ENUM`/`CHECK`), deterministic `NOT NULL` + `CHECK (owner_type = 'PACS' AND pacs_id IS NOT NULL)` (`PRM-04`), and serializable/read-committed guarantees. | **Flexible but weaker.** Relies on BSON `$jsonSchema` (`DB-06`) + Mongoose/Zod schemas; cross-field `ownerType` invariants require careful `$jsonSchema` `oneOf` rules. |
| **5. Audit Log Immutability (`SEC-02`)** | **Native & Granular.** Grant `SELECT, INSERT` ONLY to the app DB role on `audit_logs`, `complaint_history`, `asset_movements`, `file_movements` (plus optional `REVOKE UPDATE, DELETE` + trigger/partitioning). | **Supported via Custom Atlas Role.** Custom DB role grants `find` + `insert` ONLY on protected audit/history collections (`docs/04` §4.8, `SEC-02`). |
| **6. Role-Based Data Isolation** | **Defense-in-Depth.** Express middleware `scopeFilter` **plus** optional PostgreSQL **Row-Level Security (RLS)** policies (`district_id`, `society_id`, `pacs_id`) enforced at the DB engine level. | **Application-Only.** Express `applyDataScope` merges `req.scopeFilter` via `$and`; no native document-level RLS in standard Atlas driver queries. |
| **7. Reporting & Analytics (`FR-027`–`FR-034`)** | **Superior.** Native SQL window functions, `GROUP BY`, CTEs, `FILTER (WHERE ...)`, materialized views, and exact `NULL`-excluding `COUNT`/`AVG` (critical for `FR-039` Attendance `API N/A` never-`0`!). | **Good via Aggregation Pipeline.** Requires multi-stage `$match -> $lookup -> $group -> $facet` pipelines; joins across normalized collections are more verbose. |
| **8. Backup & Recovery (SRS §5.3)** | Automated daily snapshots + **Point-In-Time Recovery (PITR)** via WAL archiving on standard managed tiers. | Automated daily snapshots + PITR available on **Atlas M10+ Dedicated** (not on M0 free tier). |
| **9. Scalability** | Vertical scaling + read replicas + table partitioning (`audit_logs`, `attendance`, `upload_rows` by date/month) handles cooperative/district workloads (millions of rows) effortlessly. | Horizontal sharding + replica sets excel at unstructured high-ingest workloads, though cooperative hierarchy queries still need careful shard-key planning. |
| **10. Operational Cost** | Predictable managed Postgres pricing (low entry cost with full ACID + FKs + PITR even on small dedicated instances). | **M0** is dev-only; production ACID + VPC peering + PITR requires **Atlas M10+** dedicated cluster (~higher baseline monthly cost than small managed Postgres). |
| **11. Security** | TLS, SCRAM-SHA-256, `pgcrypto`/app-layer AES-256-GCM + AAD (`SEC-01`), column-level privileges, RLS, and strict parameterized SQL (`$1, $2` — eliminates NoSQL `$where`/`$` operator injection risks). | TLS, SCRAM, VPC peering, app-layer AES-256-GCM + AAD (`SEC-01`), custom DB roles; requires strict `$`/`.` key-stripping to prevent NoSQL operator injection (`docs/06` §4). |

---

## 4. Evaluation of Existing MongoDB Architecture vs. PostgreSQL Architecture

### 4.1 What Changes If PostgreSQL Is Selected
If stakeholders select **PostgreSQL**, the existing design in [04-MongoDB-Database-Architecture.md](file:///d:/PC/Blogs/pacs/docs/04-MongoDB-Database-Architecture.md) does **not** lose its domain modeling—every entity, field, security rule, and workflow remains valid—but the persistence layer changes as follows:
1. **Schema & DDL:** Replace 31 Mongoose/$jsonSchema definitions with normalized SQL DDL tables (`UUID` or `BIGINT GENERATED ALWAYS AS IDENTITY` PKs, `TIMESTAMPTZ`, `JSONB` only for `upload_rows.raw_data`, `attendance.raw_payload`, `report_jobs.filters`, and `audit_logs` redacted diffs).
2. **Referential Integrity & Soft Deletes (`DB-01`, `DB-04`):** Replace application-only FK checks with native `REFERENCES ... ON DELETE RESTRICT`, `CHECK` constraints (e.g., `PRM-04` `owner_type` ↔ `pacs_id`/`society_id` non-null), and partial unique indexes (`CREATE UNIQUE INDEX ... WHERE is_deleted = false`).
3. **File Movement Dual-Scope (`PRM-01`):** Replace `files.participantUserIds` array with a normalized `file_participants (file_id, user_id)` join table (or indexed `file_movements` subquery), keeping `origin_*` vs `current_*` columns.
4. **Sequences (`counters`):** Replace the MongoDB `counters` collection with native PostgreSQL `SEQUENCE` objects per year/module (`CMP-2026-000142`).
5. **Optimistic Concurrency (`API-02`):** Keep integer `version` column checked via `WHERE id = $1 AND version = $2`.
6. **Backend Stack:** Replace Mongoose/MongoDB driver in `backend/` with **Prisma**, **Drizzle ORM**, or **`pg` + Kysely** + versioned SQL migrations (`node-pg-migrate` / Prisma Migrate).

### 4.2 PostgreSQL Target Architecture Summary (If Selected)
- **Core Schemas / Tables:** Exact 1:1 mapping to all **21 SRS §6.1 tables** + `departments` (`REQ-01`), `sessions`, `password_reset_tokens`, `upload_rows`, `attachments`, `notification_rules`, `report_jobs`, `system_settings`, `file_participants` (`PRM-01`), and `bank_account_history` (`REQ-04`).
- **Constraints & Indexes:**
  - Partial unique indexes (`WHERE is_deleted = FALSE`) on `users(login_id)`, `users(email)`, `districts(code)`, `societies(code)`, `pacs(code)`, `departments(code)`, `loan_types(code)`, `assets(asset_id)`, `files(file_number)`, and `bank_accounts(account_number_hmac, ifsc_code)`.
  - Composite scope indexes on `(district_id, society_id, pacs_id, status)` across `complaints`, `assets`, `files`, `attendance`, `pacs_bank_status`, and `data_uploads`.
  - Mandatory `CHECK` constraints: `pacs_bank_status` never mutates `pacs.status`; `attendance` `present`/`absent` nullable (`NULL` for `MISSING`/`API_UNAVAILABLE`, never `0`); `solutions` `verified_by <> responsible_officer_id` (`Verifier != Submitter`).
- **Transaction Boundaries (`DB-05`):** Single ACID transaction per multi-table write:
  1. `register/assign/escalate/close complaint` → `complaints` + `complaint_history` + `notifications` + `audit_logs`.
  2. `submit/verify solution` → `solutions` + `complaints` + `complaint_history` + `audit_logs`.
  3. `move/dispose asset` → `assets` (check `version`) + `asset_movements` + `audit_logs`.
  4. `forward/acknowledge/return/approve/close file` → `files` (check `version`) + `file_movements` + `file_participants` + `audit_logs`.
  5. `deactivate user` → `users` + revoke `sessions` + `token_version++` + `audit_logs`.
- **Immutability (`SEC-02`):** Separate DB role `bfms_app` granted `SELECT, INSERT` only on `audit_logs`, `complaint_history`, `asset_movements`, `file_movements`, and `bank_account_history` (plus `REVOKE UPDATE, DELETE, TRUNCATE`).

---

## 5. Technical Recommendation & Formal SRS §6 Deviation / Waiver

### Selected Proposed Architecture: **Option A — MongoDB Atlas (`Node.js` + `Express.js` + `TypeScript` + `MongoDB Atlas` + `Mongoose` + `Redis` + `BullMQ`)**
Per the project owner's technology direction, the backend will target **MongoDB Atlas** with **TypeScript + Express.js + Mongoose + Redis + BullMQ** (`ADR-04` **BullMQ + Redis** is **`APPROVED`** under project-owner technical direction; neither MongoDB Atlas nor Redis is provisioned yet).

> [!WARNING]
> **Explicit SRS §6 Deviation Statement:**  
> MongoDB Atlas **does not automatically satisfy** the original SRS §6 requirement (*"a normalized relational database structure"*). Adopting MongoDB Atlas is an intentional architectural deviation requiring formal stakeholder sign-off of the waiver below before backend implementation begins.

### Formal SRS §6 Deviation / Waiver Request (`UQ-03` / `ADR-01`)
| Item | Detail |
|---|---|
| **SRS Clause** | `BFMS_Pacs_System.docx` §6 & §6.1–§6.2 (*Normalized relational database structure*, 21 tables) |
| **Proposed Stack** | `Node.js` + `Express.js` + `TypeScript` + `MongoDB Atlas` (M10+ Replica Set, not yet provisioned) + `Mongoose` + `Redis` + `BullMQ` (`ADR-04` `APPROVED`, Redis not yet provisioned) |
| **Consequences & Relational Guarantees Moved to Application/Schema Layer** | 1. **No native Foreign Keys:** Express service layer + Mongoose pre-checks must enforce parent existence, scope consistency (`pacs.societyId === societyId`), and `DB-04` child-reference soft-delete guards.<br>2. **ACID Transactions:** Multi-document writes (`DB-05`) require MongoDB Atlas **M10+** replica-set transactions.<br>3. **Schema Strictness:** MongoDB native `$jsonSchema` (`DB-06`) + Zod request validation enforce field types and `PRM-04` invariants.<br>4. **Unique Keys with Soft Delete:** Partial unique indexes (`isDeleted: false`, `DB-01`) prevent deleted records from blocking new codes.<br>5. **Immutable Audit & History:** Dedicated append-only collections + custom Atlas DB role (`find` + `insert` only, `SEC-02`). |
| **Approval Required From** | Project Manager, Department / Nodal Officer, Technical Lead |
| **Status** | **`PROPOSED — NOT APPROVED`** |

### Alternative Evaluated: **Option B — PostgreSQL (Not Selected)**
PostgreSQL was evaluated as a relational alternative matching SRS §6 natively with DB-enforced foreign keys and RLS, but was **not selected** per the project owner's stack decision (`MongoDB Atlas`). No PostgreSQL backend will be implemented.

---

## 6. Advantages, Disadvantages, Security & Cost Summary

| Dimension | PostgreSQL | MongoDB Atlas |
|---|---|---|
| **Key Advantages** | Strict SRS §6 compliance; native FKs & `CHECK` constraints; native ACID on all tiers; SQL analytics/reporting; optional RLS; lower baseline cost; no NoSQL `$` operator injection class | Schema flexibility for varied `.xlsx` upload columns (`upload_rows`); architecture doc `04` already drafted; native JSON document storage |
| **Key Disadvantages** | Requires formal SQL migrations (`Prisma`/`Kysely`/`node-pg-migrate`) & updating Doc `04`/`07` before coding | Conflicts with SRS §6; zero DB-enforced FKs; requires Atlas M10+ for prod ACID/PITR; higher app-layer validation burden |
| **Security Implications** | Parameterized SQL + RLS + `REVOKE UPDATE/DELETE` on audit tables; still requires app-layer AES-256-GCM + AAD (`SEC-01`) for bank accounts | Custom Atlas `find`+`insert` role (`SEC-02`) + `$`/`.` key rejection + app-layer AES-256-GCM + AAD (`SEC-01`) |
| **Cost & Infrastructure** | Managed Postgres (small dedicated HA instance + PITR) is typically more cost-effective at cooperative portal scale | Atlas M0 unsuitable for prod ACID/backups; M10+ dedicated cluster required for staging/production |

---

## 7. Migration & Documentation Impact Assessment

> **Note:** No existing documents or code were modified in this step. Depending on the owner's `ADR-01` choice, the following updates are required before Phase 3–4 backend coding:

| Affected Artifact | If **MongoDB Atlas (Owner-Selected Proposed Stack — `PROPOSED — NOT APPROVED`)** Is Formally Approved | If **PostgreSQL (Alternative Not Selected)** Were Chosen |
|---|---|---|
| `BFMS_Pacs_System.docx` (SRS §6) | Formal written SRS §6 relational-DB deviation waiver (`ADR-01` / `UQ-03`) | No waiver required (relational natively) |
| `docs/00-Executive-Summary-and-Approval-Checklist.md` | Mark `ADR-01 = MongoDB Atlas` approved, confirm `ADR-02` (`M10+` recommendation) | Mark `ADR-01 = PostgreSQL` |
| `docs/04-MongoDB-Database-Architecture.md` | Keep as primary DB spec (`DB-04`–`10` resolved; `DB-08` pending `UQ-07`, `DB-11` pending `UQ-12`) | Archive `docs/04` and author `04B-PostgreSQL-Database-Architecture.md` |
| `docs/06-Security-Architecture.md` | Keep MongoDB/Atlas custom `find`+`insert` role (`SEC-02`) & `SEC-05`–`11` | Replace NoSQL checks with parameterized SQL + `bfms_app` grants + RLS |
| `docs/07-System-Architecture-API-and-Dev-Plan.md` | Keep `Node.js + Express + TypeScript + MongoDB Atlas + Mongoose + Redis + BullMQ` | Update DB layer to `Prisma`/`Kysely`/`pg` (preserving `Redis + BullMQ` per `ADR-04`) |
| `docs/08` & `docs/20` | Mark `CNF-01` / `ADR-01` approved | Mark `CNF-01` resolved to PostgreSQL |
| `frontend/` | **Zero impact** — React SPA talks only to `/api/v1` REST contracts | **Zero impact** — React SPA talks only to `/api/v1` REST contracts |

---

## 8. Pending Stakeholder Approval

- **Final Decision Status:** **`PROPOSED — NOT APPROVED`**
- **Required Decision from Project Owner / Stakeholders:**
  1. **Formally Sign Off `ADR-01` (`UQ-03`) SRS §6 Waiver:** Confirm approval of **MongoDB Atlas (`M10+` prod)** as the formal exception to SRS §6's relational database wording.
  2. **Sign Off Remaining Blockers (`docs/00` / `docs/20` / `docs/21`):** Confirm `ADR-02`, `ADR-03`, `ADR-05`, `ADR-06`, `UQ-01`–`UQ-13`, `PRM-05 (SA)`, `CNF-04 (SA/DU)`, and `UX-01`/`UX-02` (`19` pending stakeholder/external decisions; `ADR-04` `BullMQ + Redis` is already **`APPROVED`** under project-owner technical direction, with Redis not yet provisioned).

---

*Prepared without modifying any existing source code, dependencies, Git history, or existing architecture documents (`docs/00`–`18`).*

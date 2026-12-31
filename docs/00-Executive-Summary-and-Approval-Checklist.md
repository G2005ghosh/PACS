# BFMS PACS System — Architecture & Approval Pack

**Source SRS:** [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx) (Version 1.0, *Draft for development approval*)  
**Stack:** React.js · Node.js / Express.js (TypeScript) · MongoDB Atlas (Mongoose) · Redis · BullMQ · Claude Code (with project-specific Skills)<br>
**Implementation Status:** **FRONTEND REVIEW PROTOTYPE COMPLETE — BACKEND PAUSED Awaiting Formal Stakeholder Approval** *(Zero backend code written; neither Redis nor MongoDB Atlas provisioned; technical specs `DB-04`–`10`, `SEC-05`–`11`, `API-03`–`05`, `DEV-01`–`03`, and Batch 4 Redis/BullMQ/Argon2id+pepper/JWT/OIDC-TBD specs completed in `docs/`)*

---

## 1. Document Pack Index

| # | Document | Covers |
|---|---|---|
| 00 | **Executive Summary & Approval Checklist** *(this file)* | Overview, ADRs, unresolved questions, sign-off checklist |
| 01 | [01-SRS-Analysis-and-Traceability-Matrix.md](file:///d:/PC/Blogs/pacs/docs/01-SRS-Analysis-and-Traceability-Matrix.md) | **Task 1** — All 86 FRs (`FR-001`–`FR-086`), NFRs, exclusions, dependencies, acceptance criteria, `UQ-01`–`UQ-13` |
| 02 | [02-RBAC-and-Authentication-Architecture.md](file:///d:/PC/Blogs/pacs/docs/02-RBAC-and-Authentication-Architecture.md) | **Task 2** — All 7 user roles, permission catalog, role-permission matrix, separate data scope rules |
| 03 | [03-Dashboard-Designs.md](file:///d:/PC/Blogs/pacs/docs/03-Dashboard-Designs.md) | **Task 3** — 7 separate responsive dashboards (no fake data, strictly authorized widgets) |
| 04 | [04-MongoDB-Database-Architecture.md](file:///d:/PC/Blogs/pacs/docs/04-MongoDB-Database-Architecture.md) | **Task 4** — Relational vs. MongoDB Atlas gap analysis, 21 SRS + supporting collections, validation, indexes, ADRs |
| 05 | [05-UI-UX-and-Module-Workflows.md](file:///d:/PC/Blogs/pacs/docs/05-UI-UX-and-Module-Workflows.md) | **Task 5** — Complete Mermaid workflows & screen-by-screen UI specification for all modules |
| 06 | [06-Security-Architecture.md](file:///d:/PC/Blogs/pacs/docs/06-Security-Architecture.md) | **Task 6** — Argon2id, session rotation, dual-layer authz, input/upload safety, bank field encryption, immutable audit |
| 07 | [07-System-Architecture-API-and-Dev-Plan.md](file:///d:/PC/Blogs/pacs/docs/07-System-Architecture-API-and-Dev-Plan.md) | **Task 7** — System architecture, REST API spec, folder structure, Claude Code Skills, future Razorpay boundary, 12-phase plan |
| 08 | [08-Final-Architecture-Consistency-Audit.md](file:///d:/PC/Blogs/pacs/docs/08-Final-Architecture-Consistency-Audit.md) | **Audit** — Cross-document consistency re-audit, corrected statuses & remaining issues |
| 09 | [09-Architecture-Change-Log.md](file:///d:/PC/Blogs/pacs/docs/09-Architecture-Change-Log.md) | **Change Control** — Full log of all Critical/High & Pre-Backend resolution updates |
| 10 | [10-Pre-Prototype-Readiness-and-Action-Plan.md](file:///d:/PC/Blogs/pacs/docs/10-Pre-Prototype-Readiness-and-Action-Plan.md) | **Readiness** — Bucket 1–5 issue classification & security readiness |
| 11–18 | `11`–`18` Prototype & Audit Reports | Frontend prototype, theme, auth, admin hardening, handover & live IST audit logs |
| 19 | [19-ADR-01-Database-Technology-Decision.md](file:///d:/PC/Blogs/pacs/docs/19-ADR-01-Database-Technology-Decision.md) | **ADR-01** — MongoDB Atlas vs. SRS §6 relational DB waiver analysis (`PROPOSED — NOT APPROVED`) |
| 20 | [20-Pre-Backend-Resolution-and-Readiness-Report.md](file:///d:/PC/Blogs/pacs/docs/20-Pre-Backend-Resolution-and-Readiness-Report.md) | **Final Gate** — Pre-backend resolution summary, consistency audit & readiness decision |
| 21 | [21-Stakeholder-Decision-and-Approval-Pack.md](file:///d:/PC/Blogs/pacs/docs/21-Stakeholder-Decision-and-Approval-Pack.md) | **Approval Pack** — Plain-language decision pack, tracker & sign-off template for all 20 tracked decisions (`1` `APPROVED`, `19` `PENDING`) |

---

## 2. Key Architecture Decisions Requiring Approval (`ADR-01`–`06`)

> **Classification Note:** `ADR-01`, `ADR-02`, `ADR-03`, `ADR-05`, and `ADR-06` require **Stakeholder / PM / Department / Security** approval. **`ADR-04`** is an **Internal Technical Decision** and is **`APPROVED`** under **Project-Owner Technical Direction** *(Redis is not yet provisioned)*.

1. **ADR-01 (Critical — SRS §6 Deviation / MongoDB Atlas — `PROPOSED — NOT APPROVED`):** SRS §6 specifies a normalized relational database (21 tables), while the target stack under project-owner direction is **Node.js + Express.js + TypeScript + MongoDB Atlas (Mongoose) + Redis + BullMQ** (paired with Argon2id + unique salt + separately managed pepper, asymmetric JWT + key rotation, Redis-backed distributed rate limiting, and optional/future OAuth 2.0/OIDC SSO with provider details `TBD`; neither MongoDB Atlas nor Redis is provisioned). Formal SRS §6 waiver required; relational guarantees are enforced via `ObjectId` refs, service-layer FK/child-ref checks (`DB-04`), `$jsonSchema` (`DB-06`), partial unique indexes (`DB-01`), append-only history collections, and replica-set ACID transactions (`DB-05`). See [19-ADR-01-Database-Technology-Decision.md](file:///d:/PC/Blogs/pacs/docs/19-ADR-01-Database-Technology-Decision.md).
2. **ADR-02 (MongoDB Atlas Tier):** Use M0 for local dev and **M10+** for staging/production (ACID multi-document transactions, continuous backups, VPC peering).
3. **ADR-03 (File Storage):** Use **private S3-compatible object storage** for uploads/attachments/report exports rather than MongoDB GridFS.
4. **ADR-04 (Background Jobs — `APPROVED` via Project-Owner Technical Direction):** Use **BullMQ + Redis** for asynchronous attendance sync, overdue reminders, notification dispatch, upload processing, attachment scanning, and Excel/PDF exports, paired with MongoDB `report_jobs` & `api_logs` as durable audit/history collections and Redis `SET NX PX` + fencing/TTL for distributed `sync_locks` *(Redis not yet provisioned)*.
5. **ADR-05 (e-Course Module Scope):** Defer e-Course functional schema/screens until department provides formal e-Course requirements (`UQ-02`).
6. **ADR-06 (Future Razorpay Boundary):** **No payment code, keys, SDK, or UI in current scope**—architecture keeps an isolated, dormant adapter interface boundary only.

---

## 3. Critical Unresolved Questions Before Coding

Full list (`UQ-01`–`UQ-13`) is in [01-SRS-Analysis-and-Traceability-Matrix.md](file:///d:/PC/Blogs/pacs/docs/01-SRS-Analysis-and-Traceability-Matrix.md#L254-L272). The highest-priority blockers are:
- **`UQ-01`**: Exact jurisdiction scope & approval permissions for **CEO / DRCs**.
- **`UQ-02`**: Whether **e-Course** module is in Phase 1 or deferred.
- **`UQ-04` / `UQ-05`**: SLA/overdue thresholds & complaint escalation rules.
- **`UQ-06`**: Official Excel/CSV upload templates and duplicate-matching keys.
- **`UQ-07` / `UQ-08`**: Attendance API documentation/credentials and Bank Data API vs. file-import confirmation.
- **`UQ-10`**: Which roles (if any) may trigger audited unmasking of full bank account numbers.

---

## 4. Formal Approval Checklist (SRS §14)

- [ ] Final organizational hierarchy & CEO/DRC permissions (`UQ-01`)
- [ ] User roles and permission matrix (`02-RBAC-and-Authentication-Architecture.md`)
- [ ] All module workflows & escalation/SLA rules (`05-UI-UX-and-Module-Workflows.md`, `UQ-04`/`UQ-05`)
- [ ] MongoDB Atlas database architecture & ADRs (`04-MongoDB-Database-Architecture.md`)
- [ ] Dashboard layouts & report formats (`03-Dashboard-Designs.md`, `UQ-13`)
- [ ] External API specifications / fallback rules (`UQ-07`, `UQ-08`, `UQ-09`)
- [ ] Security controls & bank account reveal policy (`06-Security-Architecture.md`, `UQ-10`)
- [ ] Sign-off on proposed UX additions: `/login` Role Selection dropdown & provisional `OPERATOR_PREVIEW` mapping (`docs/13`, `docs/17`)

---

## 5. Stakeholder Approval Register (`20` Tracked Decisions Across `15` Rows — `1` `APPROVED`, `19` `PENDING APPROVAL`)

> **Decision Breakdown:** **`1` `APPROVED` Internal Technical Decision** (`ADR-04` — Project-Owner Technical Direction for **BullMQ + Redis**; Redis not yet provisioned) + **`19` `PENDING APPROVAL` Decisions** (`14` pending rows) requiring Stakeholder / Governance / External sign-off. All 7 official SRS roles remain unchanged.

| Decision / ID | Topic | Scope / Decision Type | Proposed / Recommended Option | Approval Owner | Status |
|---|---|---|---|---|---|
| **ADR-01 (`UQ-03`)** | MongoDB Atlas vs. SRS §6 Relational DB | Stakeholder (SRS §6 Waiver) | Option A: MongoDB Atlas (`M10+` rec., TypeScript/Mongoose) + formal SRS §6 deviation waiver | PM / Dept / Tech Lead | **PROPOSED — NOT APPROVED** |
| **ADR-02 (`UQ-12`)** | Atlas Production Tier, Scale & RPO/RTO | Stakeholder | M0 dev, M10+ staging/prod recommended (PITR, VPC peering) | PM / IT Ops | **PENDING APPROVAL** |
| **ADR-03** | Private Object Storage | Stakeholder | Private S3-compatible bucket (signed URLs, `CLEAN` gate) | IT / Security | **PENDING APPROVAL** |
| **ADR-04** | Background Worker Queue | **Internal Technical** | **BullMQ + Redis** (with MongoDB `report_jobs` / `api_logs` durable history; Redis `SET NX PX` `sync_locks`; Redis not yet provisioned) | Project Owner / Tech Lead | **APPROVED** |
| **ADR-05 (`UQ-02`)** | e-Course Module Scope | Stakeholder | Defer functional module until formal FRs provided | Dept / PM | **PENDING APPROVAL** |
| **ADR-06** | Future Razorpay Boundary | Stakeholder | Dormant `IPaymentGatewayAdapter` interface only (zero SDK/keys/routes) | PM / Dept | **PENDING APPROVAL** |
| **UQ-01 (`CNF-03`)** | `CEO_DRC` Jurisdiction, Approvals & Audit Visibility | Stakeholder | Assigned district/society oversight; Audit Logs withheld from `CEO_DRC` unless explicitly granted | Dept / Nodal Officer | **PENDING APPROVAL** |
| **PRM-05 (SA)** | `SOCIETY_ADMIN` `pacs:update_profile` grant | Stakeholder | Allow profile edit (stripping `status`) while keeping `pacs:change_status` restricted | Dept / Nodal Officer | **PENDING APPROVAL** |
| **CNF-04 (SA/DU)** | `assets:dispose` role grant | Stakeholder | Restrict `assets:dispose` to `CENTRAL_ADMIN` initially (or explicit SA/DU grant if approved) | Dept / Nodal Officer | **PENDING APPROVAL** |
| **UQ-04 / UQ-05** *(2 decisions)* | Complaint/File SLAs (`UQ-04`) & Escalation Chain (`UQ-05`) | Stakeholder | Configurable SLA thresholds (`system_settings`) & multi-tier escalation | Department | **PENDING APPROVAL** |
| **UQ-06** | Official Excel/CSV Upload Templates | Stakeholder | Data-driven template schemas per entity + composite duplicate keys | Department | **PENDING APPROVAL** |
| **UQ-07 / UQ-08 / UQ-09** *(3 decisions)* | External Attendance (`UQ-07`), Bank (`UQ-08`) & Email/SMS (`UQ-09`) APIs | Stakeholder + External | Proposed adapter contracts (`07`); manual Bank import fallback (`UQ-08`); in-app first (`UQ-09`) | Providers / IT / Dept | **PENDING APPROVAL** |
| **UQ-10 (`SEC-07`)** | Bank Unmasking Roles & MFA | Stakeholder | `CENTRAL_ADMIN` only + mandatory reason + step-up MFA | Dept / Security | **PENDING APPROVAL** |
| **UQ-11 / UQ-13** *(2 decisions)* | Official Master Lists (`UQ-11`) & Report Layouts / FY Rules (`UQ-13`) | Stakeholder | Import authoritative lists; FY Apr–Mar + standard PDF/Excel templates | Department | **PENDING APPROVAL** |
| **PROPOSED UX** *(2 decisions)* | `/login` Role Selector & `OPERATOR_PREVIEW` mapping | Stakeholder | Keep optional/provisional until mapped to official SRS role or removed | PM / Dept | **PENDING APPROVAL** |

---

*Once you approve these documents (or request revisions on specific decisions/questions), I can proceed to the next step—either refining any ADRs/UI screens or scaffolding the repository, `CLAUDE.md`, project-specific Claude Code Skills, and Phase 3–4 implementation.*

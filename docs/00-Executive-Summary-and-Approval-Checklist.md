# BFMS PACS System — Architecture & Approval Pack

**Source SRS:** [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx) (Version 1.0, *Draft for development approval*)  
**Stack:** React.js · Node.js / Express.js · MongoDB Atlas · Claude Code (with project-specific Skills)  
**Implementation Status:** **PAUSED — Awaiting Stakeholder Approval** *(Zero application code written; Critical/High architecture corrections applied per `08` & `09`)*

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
| 09 | [09-Architecture-Change-Log.md](file:///d:/PC/Blogs/pacs/docs/09-Architecture-Change-Log.md) | **Change Control** — Full log of all Critical/High corrections applied by audit ID |

---

## 2. Key Architecture Decisions Requiring Approval

1. **ADR-01 (Critical — Relational vs. MongoDB):** SRS §6 specifies a normalized relational database, while the target stack is **MongoDB Atlas**. Proposed: proceed with MongoDB Atlas using `ObjectId` references, `$jsonSchema` validation, scoped indexes, append-only history collections, and replica-set transactions.
2. **ADR-02 (MongoDB Atlas Tier):** Use M0 for local dev and **M10+** for staging/production (ACID multi-document transactions, continuous backups, VPC peering).
3. **ADR-03 (File Storage):** Use **private S3-compatible object storage** for uploads/attachments/report exports rather than MongoDB GridFS.
4. **ADR-04 (Background Jobs):** Start with a **Node worker backed by MongoDB job collections** for attendance sync, overdue reminders, and async Excel/PDF exports.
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
- [ ] Development timeline & phase-wise milestones (`07-System-Architecture-API-and-Dev-Plan.md`)

---

*Once you approve these documents (or request revisions on specific decisions/questions), I can proceed to the next step—either refining any ADRs/UI screens or scaffolding the repository, `CLAUDE.md`, project-specific Claude Code Skills, and Phase 3–4 implementation.*

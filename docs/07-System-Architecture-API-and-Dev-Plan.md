# Task 7 — System Architecture, API Specification, Folder Structure & Development Plan

**Status:** Draft for Stakeholder Approval (No implementation started)  
**Architecture Style:** Modular Monolith (React.js SPA + Node.js/Express.js API + Background Worker + MongoDB Atlas)

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["Web Browsers (Desktop / Tablet / Mobile)"]
        SPA["React.js SPA<br/>(Responsive UI, Role Shell)"]
    end

    subgraph Edge["TLS 1.2/1.3 Edge / Reverse Proxy"]
        GW["HTTPS + Security Headers + Rate Limit"]
    end

    subgraph Backend["Node.js / Express.js Modular Monolith"]
        API["REST API Server (/api/v1)"]
        AUTH["Auth + RBAC + Scope Middleware"]
        MODS["Domain Modules<br/>(Users, Uploads, Complaints, Solutions,<br/>Notifications, Reports, Attendance,<br/>Bank/PACS, Loans, Assets, Files, Audit)"]
        WORKER["Background Worker<br/>(Attendance Sync, Reminders, Exports)"]
        EXT["External Integration Adapters"]
        PAY_IF["Dormant Payment Adapter Interface<br/>(Future Approved Razorpay Boundary — INACTIVE)"]
    end

    subgraph Data["Managed Storage"]
        MONGO[("MongoDB Atlas<br/>(Replica Set + Backups)")]
        OBJ[("Private Object Storage<br/>(Attachments & Exports)")]
    end

    subgraph External["External Services (Approved Only)"]
        ATT_API["Attendance API (TBD - UQ-07)"]
        BNK_API["Bank Data API / File Import (TBD - UQ-08)"]
        MSG["Email / SMS Providers (TBD - UQ-09)"]
        RZP["Razorpay (OUT OF SCOPE / FUTURE ONLY)"]
    end

    SPA --> GW --> API --> AUTH --> MODS
    MODS --> MONGO
    MODS --> OBJ
    WORKER --> MONGO
    WORKER --> OBJ
    WORKER --> EXT
    MODS --> EXT
    EXT -. "When approved" .-> ATT_API
    EXT -. "When approved" .-> BNK_API
    EXT -. "When approved" .-> MSG
    PAY_IF -. "Disabled / No routes active" .-> RZP
```

### Future Razorpay Integration Boundary (User Rule 6 & 7)
- **Current Scope:** **ZERO** payment routes, **ZERO** Razorpay SDK dependency, **ZERO** payment keys, and **ZERO** payment UI.
- **Architectural Readiness:** Define only an architectural boundary (`IPaymentGatewayAdapter` contract inside docs / future `server/src/integrations/payments/` folder) supporting `createOrder`, `verifySignature`, `handleWebhook`, `refund`—completely decoupled from core modules so a separately approved future phase can plug in Razorpay without refactoring existing modules.

---

## 2. REST API Specification Summary (`/api/v1`)

**Common Conventions:**
- Standard JSON Envelope:
  - Success: `{ success: true, data, meta: { page, limit, total, totalPages }, requestId }`
  - Error: `{ success: false, error: { code, message, details[] }, requestId }`
- Pagination & Filtering: `?page=1&limit=20&sort=-createdAt&search=...&fromDate=...&toDate=...`
- Standard HTTP Codes: `200`, `201`, `202` (async job), `400`, `401`, `403`, `404`, `409` (duplicate / stale concurrency version), `422` (validation), `423` (locked / attachment scan pending), `429` (rate limit), `500`.
- **Optimistic Concurrency Control (`API-02`):** Stateful mutable resources (`complaints`, `solutions`, `files`, `assets`, `pacs`, `pacs_bank_status`, `bank_accounts`, `users`) return an `ETag` / `version` integer. Updates and workflow transitions (`forward`, `verify`, `close`, `status`) must include `If-Match` or `expectedVersion` and check state-machine preconditions atomically inside a transaction; mismatches return `409 CONFLICT_STALE_VERSION`.
- Every protected endpoint enforces `authenticate`, `checkTokenVersion`, `requirePermission`, and `applyDataScope`.

| Module | Method & Endpoint | Permission | Purpose |
|---|---|---|---|
| **Health** | `GET /health` · `GET /ready` | Public (internal/probe) | Liveness & DB readiness monitoring (`API-01`, SRS §5.3) |
| **Auth** | `GET /auth/csrf` | Public | Bootstrap CSRF token for cookie endpoints (`API-01`) |
| | `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` | Public / Cookie | Auth & rotating session tokens |
| | `GET /auth/me` | Authenticated | Current user, permissions & scope |
| | `POST /auth/password/change` · `forgot` · `reset` | Auth / Public | Password lifecycle (`FR-077`) |
| | `GET /auth/sessions` · `DELETE /auth/sessions/:sid` | Authenticated | Active session management (`FR-085`) |
| **Users & RBAC** | `GET/POST /users` · `GET/PATCH /users/:id` · `PATCH /users/:id/status` | `users:*` | User CRUD & deactivation (`FR-075`) |
| | `GET /users/:id/handover-preview` | `users:update` | Lists pending complaints/files/assets before deactivation (`WF-01`, `WF-02`) |
| | `GET/POST /roles` · `PATCH /roles/:id` · `GET /permissions` | `roles:configure` | Role & permission matrix (`FR-076`) |
| **Masters** | `GET/POST/PATCH /masters/districts` · `societies` · `departments` (`REQ-01`) | `masters:*` | Non-hardcoded master data (`FR-082`) |
| | `GET/POST /masters/pacs` · `PATCH /masters/pacs/:id` | `masters:view`/`create`, `pacs:update_profile` | PACS profile CRUD — strips `status` (`PRM-05`) |
| | `PATCH /masters/pacs/:id/status` | `pacs:change_status` | Privileged audited PACS status change (`PRM-05`) |
| **Data Uploads** | `POST /uploads` · `GET /uploads` · `GET /uploads/:id` | `uploads:*` | Upload Excel/CSV & history (`FR-001`–`008`) |
| | `POST /uploads/:id/validate` · `GET /uploads/:id/rows` | `uploads:upload`/`view` | Row validation & status listing (`API-01`) |
| | `GET /uploads/:id/rejected-export` · `POST /uploads/:id/reupload` | `uploads:view`/`reupload` | Export rejected rows & re-upload (`API-01`) |
| **Attachments** | `POST /attachments` · `GET /attachments/:id/download` · `DELETE /attachments/:id` | Scoped module perm + `scanStatus === 'CLEAN'` | Secure private download (`SEC-03`, `FR-081`) |
| **Complaints** | `GET/POST /complaints` · `GET /complaints/:id` | `complaints:*` | List, register, detail (`FR-009`–`016`) |
| | `POST /complaints/:id/assign` · `escalate` · `remarks` · `close` · `PATCH /complaints/:id/status` | `complaints:assign`/etc. | Workflow transitions & remarks (`API-01`) |
| | `GET /complaints/:id/history` | `complaints:view` | Append-only timeline |
| **Solutions** | `GET/POST /solutions` · `GET /solutions/:id` · `POST /solutions/:id/verify` | `solutions:*` | Submit, view, verify/reject (`FR-017`–`021`) |
| **Notifications** | `GET /notifications` · `PATCH /notifications/:id/read` · `POST /notifications/read-all` | Authenticated (`SELF`) | In-app alerts (`FR-022`–`025`) |
| | `GET/POST/PATCH /notification-rules` | `notifications:configure` | Rule config (`FR-026`) |
| **Dashboard** | `GET /dashboard` · `GET /dashboard/central` | Authenticated / `CA` | Live role-scoped KPI aggregates (`FR-027`–`028`) |
| **Reports** | `GET /reports/:type` · `POST /reports/export` (`202`) · `GET /reports/history` | `reports:view`/`export` | Scoped reports & redacted exports (`SEC-04`, `FR-029`–`034`) |
| | `GET /reports/jobs/:jobId` · `GET /reports/jobs/:jobId/download` | `reports:export` | Async export job status & download (`API-01`) |
| **Attendance** | `GET /attendance` · `GET /attendance/reports` · `GET /attendance/missing` | `attendance:view` | Scoped attendance (`FR-037`–`039`) |
| | `GET /attendance/sync-logs` · `POST /attendance/sync` · `POST /attendance/sync/:id/retry` | `attendance:sync` | API logs & retry (`FR-040`–`041`) |
| **PACS/Bank** | `POST /pacs-bank-status/compare` | `pacs_bank_status:compare` | Trigger comparison batch (`CNF-02`, `FR-044`) |
| | `GET /pacs-bank-status` · `PATCH /pacs-bank-status/:id/verify` · `GET /pacs-bank-status/:id/history` | `pacs_bank_status:view`/`verify` | Read & manual verification only (`FR-045`–`049`) |
| **Loan & Bank** | `GET/POST/PATCH /loan-types` | `loan_types:*` | Configurable loan categories (`FR-050`–`051`) |
| | `GET/POST/PATCH /bank-accounts` · `GET /bank-accounts/:id/history` | `bank_accounts:*` | Masked bank CRUD (`FR-052`–`056`) |
| | `POST /bank-accounts/:id/reveal` | `bank_accounts:reveal_sensitive` | Audited unmask with reason |
| **Assets** | `GET/POST /assets` · `GET/PATCH /assets/:id` · `POST /assets/:id/move` · `PATCH /assets/:id/status` | `assets:view`/`create`/`update`/`forward` | Register, transfer & update status (rejects `DISPOSED` — `CNF-04`, `FR-057`–`064`) |
| | `POST /assets/:id/dispose` | `assets:dispose` | Privileged disposal w/ mandatory reason, `expectedVersion` & TX (`CNF-04`) |
| | `GET /assets/:id/history` | `assets:view` | Movement timeline |
| **Files** | `GET/POST /files` · `GET /files/:id` · `PATCH /files/:id/status` | `files:*` | Dual-scope file CRUD (`PRM-01`, `FR-065`–`074`) |
| | `POST /files/:id/forward` · `acknowledge` · `return` · `approve` · `close` | Specific `files:*` action perm | Traceable workflow transitions (`API-01`, `PRM-01`) |
| | `GET /files/:id/history` | `files:view` | Full transfer history |
| **Settings/Audit** | `GET/PATCH /settings` | `settings:configure` | Timeouts, periods, SLAs (`FR-084`, `086`) |
| | `GET /audit-logs` · `GET /audit-logs/:id` | `audit:view` | Read-only immutable logs (`FR-080`) |

---

## 3. Recommended Repository Folder Structure

```text
bfms-pacs/
├── CLAUDE.md                        # Repo architecture rules & non-negotiables
├── .claude/skills/                  # Project-specific Claude Code Skills
│   ├── rbac-scope-enforcement/      # Enforces dual-layer permission + jurisdiction filters
│   ├── mongodb-schema-audit/        # Mongoose schema, $jsonSchema, indexes, audit hooks
│   ├── excel-csv-safe-io/           # Safe upload validation & formula-safe exports
│   ├── express-module-scaffold/     # Controller/service/validator/route/test pattern
│   └── react-responsive-ui/         # Responsive role shell, empty/error states, tables
├── docs/                            # Approved SRS, architecture, DB, API & UI specs
├── client/                          # React.js SPA (Vite)
│   ├── src/
│   │   ├── app/                     # Router, providers, auth context, theme
│   │   ├── components/              # Reusable UI (Layout, DataTable, FilterBar, Modals, Badges)
│   │   ├── features/                # One folder per SRS module
│   │   │   ├── auth/
│   │   │   ├── dashboard/
│   │   │   ├── users/
│   │   │   ├── uploads/
│   │   │   ├── complaints/
│   │   │   ├── solutions/
│   │   │   ├── notifications/
│   │   │   ├── reports/
│   │   │   ├── attendance/
│   │   │   ├── pacs-bank-status/
│   │   │   ├── loans-banks/
│   │   │   ├── assets/
│   │   │   ├── files/
│   │   │   ├── settings/
│   │   │   └── audit/
│   │   ├── services/                # Axios client (in-memory token + refresh interceptor)
│   │   └── utils/                   # Formatters, permission guards, validators
│   └── package.json
└── server/                          # Node.js + Express.js API & Worker
    ├── src/
    │   ├── config/                  # Env validation (Zod), DB, logger, security headers
    │   ├── middleware/              # auth, requirePermission, applyDataScope, validate, errorHandler
    │   ├── modules/                 # Modular monolith matching SRS modules
    │   │   ├── auth/
    │   │   ├── users/
    │   │   ├── roles/
    │   │   ├── masters/
    │   │   ├── uploads/
    │   │   ├── attachments/
    │   │   ├── complaints/
    │   │   ├── solutions/
    │   │   ├── notifications/
    │   │   ├── dashboard/
    │   │   ├── reports/
    │   │   ├── attendance/
    │   │   ├── pacs-bank-status/
    │   │   ├── loans-banks/
    │   │   ├── assets/
    │   │   ├── files/
    │   │   ├── settings/
    │   │   └── audit/
    │   ├── integrations/            # Adapter interfaces (attendance, bank, email, sms)
    │   │   └── payments/            # Future Razorpay interface doc ONLY (no active code)
    │   ├── jobs/                    # Background worker runner (sync, reminders, exports)
    │   ├── utils/                   # crypto (AES-256-GCM/HMAC), counters, csv/pdf helpers
    │   ├── app.js
    │   └── server.js
    ├── tests/                       # Unit, integration, RBAC & cross-scope security tests
    └── package.json
```

---

## 4. Phase-Wise Development & Implementation Plan (SRS §10)

| Phase | SRS Activities | Technical Milestones & Deliverables | Gate / Exit Criteria |
|---|---|---|---|
| **1** | Requirement analysis & approval | Finalize SRS + resolve `UQ-01`–`UQ-13` | Signed SRS & unresolved questions closed |
| **2** | UI/UX & architecture | This architecture pack + interactive wireframes/prototype | Signed ADRs, RBAC matrix, workflows & UI |
| **3** | Database development | MongoDB Atlas provisioning, schemas, `$jsonSchema`, indexes, master seed tooling (no hardcoded data) | Verified collections, indexes & backups |
| **4** | Login & role management | Auth, Argon2id, sessions, `users`/`roles`/`permissions`, `settings`, `audit_logs`, responsive shell | RBAC & scope negative tests passing |
| **5** | Data upload & complaint management | `uploads`, `upload_rows`, `attachments`, `complaints`, `complaint_history` | Valid/invalid upload + complaint flow pass |
| **6** | Solution & notification management | `solutions` (verify/reject), `notifications`, `notification_rules`, overdue reminder worker | End-to-end complaint→solution→closure pass |
| **7** | Reporting & dashboard | All 7 role dashboards (live aggregates), `reports`, async Excel/PDF `report_jobs` | Zero mock data; exports match live DB |
| **8** | Attendance API integration | Adapter implementation (after `UQ-07`), scheduled sync, `api_logs`, controlled retry | Reconciled sync + retry tests pass |
| **9** | PACS/bank & loan modules | `loan_types`, encrypted/masked `bank_accounts`, `pacs_bank_status` manual verification | No auto-status mutation; unmask audited |
| **10** | Asset & file tracking | `assets`, `asset_movements`, `files`, `file_movements`, aging reports | Full traceable movement history |
| **11** | Testing & security | Functional, integration, RBAC/IDOR, OWASP scan, load test, UAT defect register & sign-off | Signed UAT & security reports |
| **12** | Deployment & training | Production deploy, HTTPS, Atlas backup/restore drill, admin/user manuals, handover | Live production sign-off |

---

## 5. Final Deliverables Checklist (SRS §12)
- [x] Draft Architecture, Traceability, RBAC, Dashboard, DB, UI/UX, Security, API & Dev Plan *(in `docs/`)*
- [ ] Approved SRS (after resolving `UQ-01`–`UQ-13`)
- [ ] UI/UX Interactive Prototype *(next step after approval of this architecture)*
- [ ] Complete Source Code (Frontend, Backend, Worker, Claude Code Skills)
- [ ] OpenAPI / Swagger API Documentation & Integration Guides
- [ ] Test Cases, Automated Test Suite & Security Test Report
- [ ] UAT Report & Defect Register
- [ ] Deployment, Backup/Restore DR Procedure & User/Admin Manuals
- [ ] Technical Handover & Training

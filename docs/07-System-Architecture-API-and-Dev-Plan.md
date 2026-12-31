# Task 7 — System Architecture, API Specification, Folder Structure & Development Plan

**Status:** Draft for Stakeholder Approval (No implementation started; neither MongoDB Atlas nor Redis is provisioned)<br/>
**Architecture Style:** Modular Monolith (React.js SPA + Node.js/Express.js TypeScript API + BullMQ/Redis Background Workers + MongoDB Atlas + Redis)

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["Web Browsers (Desktop / Tablet / Mobile)"]
        SPA["React.js SPA<br/>(Responsive UI, Role Shell)"]
    end

    subgraph Edge["TLS 1.2/1.3 Edge / Reverse Proxy"]
        GW["HTTPS + Security Headers + Proxy Trust"]
    end

    subgraph Backend["Node.js / Express.js (TypeScript) Modular Monolith"]
        API["REST API Server (/api/v1)"]
        AUTH["Auth + RBAC + Scope +<br/>Redis Rate Limit Middleware"]
        MODS["Domain Modules<br/>(Users, Uploads, Complaints, Solutions,<br/>Notifications, Reports, Attendance,<br/>Bank/PACS, Loans, Assets, Files, Audit)"]
        WORKER["BullMQ + Redis Workers (ADR-04 APPROVED)<br/>(Attendance Sync, Reminders, Exports,<br/>Upload Parsing, Attachment Scan)"]
        EXT["External Integration Adapters<br/>(incl. Optional Future OIDC TBD)"]
        PAY_IF["Dormant Payment Adapter Interface<br/>(Future Approved Razorpay Boundary — INACTIVE)"]
    end

    subgraph Data["Managed Storage (Not Yet Provisioned)"]
        MONGO[("MongoDB Atlas<br/>(Replica Set + Backups;<br/>Durable report_jobs & api_logs)")]
        REDIS[("Managed HA Redis<br/>(RDB+AOF, noeviction for BullMQ,<br/>Rate Limits, Locks & Auth Cache)")]
        OBJ[("Private Object Storage<br/>(Attachments & Exports)")]
    end

    subgraph External["External Services (Approved Only)"]
        OIDC_IDP["Optional Future OIDC IdP<br/>(SSO Pattern — PROVIDER TBD)"]
        ATT_API["Attendance API (TBD - UQ-07)"]
        BNK_API["Bank Data API / File Import (TBD - UQ-08)"]
        MSG["Email / SMS Providers (TBD - UQ-09)"]
        RZP["Razorpay (OUT OF SCOPE / FUTURE ONLY)"]
    end

    SPA --> GW --> API --> AUTH --> MODS
    AUTH --> REDIS
    MODS --> MONGO
    MODS --> REDIS
    MODS --> OBJ
    MODS -. "Enqueue BullMQ jobs" .-> REDIS
    WORKER --> REDIS
    WORKER --> MONGO
    WORKER --> OBJ
    WORKER --> EXT
    MODS --> EXT
    EXT -. "Optional / Future SSO (TBD)" .-> OIDC_IDP
    EXT -. "When approved" .-> ATT_API
    EXT -. "When approved" .-> BNK_API
    EXT -. "When approved" .-> MSG
    PAY_IF -. "Disabled / No routes active" .-> RZP
```

> **Governance & Provisioning Boundary:** **`ADR-04` (`BullMQ + Redis`)** is **`APPROVED`** under project-owner technical direction (full specification in §9), while **`ADR-01` (MongoDB Atlas)** remains **`PROPOSED — NOT APPROVED`** pending the SRS §6 waiver. Neither **Redis** nor **MongoDB Atlas** has been provisioned yet, and zero backend application code is implemented. The OAuth 2.0 / OIDC IdP boundary is strictly an **optional / future SSO integration pattern (`TBD`)** — zero providers, tenants, or credentials are defined.

### Future Razorpay Integration Boundary (User Rule 6 & 7)
- **Current Scope:** **ZERO** payment routes, **ZERO** Razorpay SDK dependency, **ZERO** payment keys, and **ZERO** payment UI.
- **Architectural Readiness:** Define only an architectural boundary (`IPaymentGatewayAdapter` contract inside docs / future `backend/src/integrations/payments/` folder) supporting `createOrder`, `verifySignature`, `handleWebhook`, `refund`—completely decoupled from core modules so a separately approved future phase can plug in Razorpay without refactoring existing modules.

---

## 2. REST API Specification Summary (`/api/v1`)

**Common Conventions:**
- Standard JSON Envelope:
  - Success: `{ success: true, data, meta: { page, limit, total, totalPages }, requestId }`
  - Error: `{ success: false, error: { code, message, details[] }, requestId }`
- Pagination & Filtering: `?page=1&limit=20&sort=-createdAt&search=...&fromDate=...&toDate=...` (**`API-03`:** server enforces `defaultLimit = 20`, `maxLimit = 100`; large exports use `POST /reports/export` async worker).
- Standard HTTP Codes: `200`, `201`, `202` (async job), `400`, `401`, `403`, `404`, `409` (duplicate / stale concurrency version), `422` (validation), `423` (locked / attachment scan pending), `429` (rate limit — returns `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` headers from Redis-backed distributed rate limiting; see `docs/06` `SEC-09`), `500`, `503` (upstream or fail-closed security dependency unavailable).
- **Optimistic Concurrency Control (`API-02`):** Stateful mutable resources (`complaints`, `solutions`, `files`, `assets`, `pacs`, `pacs_bank_status`, `bank_accounts`, `users`) return an `ETag` / `version` integer. Updates and workflow transitions (`forward`, `verify`, `close`, `status`) must include `If-Match` or `expectedVersion` and check state-machine preconditions atomically inside a transaction; mismatches return `409 CONFLICT_STALE_VERSION`.
- Every protected endpoint enforces `authenticate`, `checkTokenVersion` (never trusting JWT `roles`/`permissions`/`scope` claims alone), `requirePermission`, and `applyDataScope`.

| Module | Method & Endpoint | Permission | Purpose |
|---|---|---|---|
| **Health** | `GET /health` · `GET /ready` | Public (internal/probe) | Liveness & DB/Redis readiness monitoring (`API-01`, SRS §5.3) |
| **Auth** | `GET /auth/csrf` | Public | Bootstrap CSRF token for cookie endpoints (`API-01`) |
| | `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` | Public / Cookie | Auth (Argon2id + salt + pepper) & rotating session tokens (asymmetric JWT + optional Redis `jti` denylist) |
| | `GET /auth/oidc/login` · `GET /auth/oidc/callback` | Public *(Disabled until approved)* | `[OPTIONAL FUTURE SSO — PROVIDER TBD]` Authorization Code + PKCE (`S256`) + `state` + `nonce` callback (`docs/02`, `docs/06`) |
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
| **Dashboard** | `GET /dashboard` · `GET /dashboard/central` | Authenticated / `dashboard:view_central` (`CNF-06`) | Live role-scoped KPI aggregates (`FR-027`–`028`) |
| **Reports** | `GET /reports/:type` · `POST /reports/export` (`202`) · `GET /reports/history` | `reports:view`/`export` | Scoped reports & redacted exports (`SEC-04`, `REQ-07`: unresolved complaints stay visible per `FR-021`; `REQ-06`: `FR-084` FY/Quarter/Month presets). `POST /reports/export` persists `report_jobs: QUEUED` (for outage reconciliation) and dispatches to BullMQ (`bullmqJobId: "export:<reportJobId>"`) |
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
└── backend/ (planned as server/)   # Node.js + Express.js (TypeScript) API & BullMQ Workers
    ├── src/
    │   ├── config/                  # Env validation (Zod), MongoDB Atlas, Redis (config/redis.ts), logger, security headers
    │   │   └── redis.ts             # Planned BullMQ & cache/rate-limit Redis client factories (not yet provisioned)
    │   ├── middleware/              # auth (asymmetric JWT), checkTokenVersion, requirePermission, applyDataScope, rateLimit (Redis), validate, errorHandler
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
    │   │   ├── oidc/                # [OPTIONAL FUTURE SSO — PROVIDER TBD] OIDC client boundary (disabled until approved)
    │   │   └── payments/            # Future Razorpay interface doc ONLY (no active code)
    │   ├── jobs/                    # BullMQ + Redis background processing (ADR-04 APPROVED)
    │   │   ├── queues/              # Queue definitions, deterministic jobId helpers, backoff & DLQ policy
    │   │   └── workers/             # Worker runners (attendance-sync, notifications-dispatch, report-exports, upload-processing, attachment-scan)
    │   ├── utils/                   # crypto (AES-256-GCM/HMAC/Argon2id+pepper), counters, csv/pdf helpers
    │   ├── app.ts
    │   └── server.ts
    ├── tests/                       # Unit, integration, RBAC, security & BullMQ/Redis tests (`docs/06` §9)
    └── package.json
```

---

## 4. Phase-Wise Development & Implementation Plan (SRS §10)

| Phase | SRS Activities | Technical Milestones & Deliverables | Gate / Exit Criteria |
|---|---|---|---|
| **1** | Requirement analysis & approval | Finalize SRS + resolve `UQ-01`–`UQ-13` | Signed SRS & unresolved questions closed |
| **2** | UI/UX & architecture | This architecture pack + interactive wireframes/prototype | Signed ADRs, RBAC matrix, workflows & UI |
| **3** | Database & cache provisioning | MongoDB Atlas provisioning, schemas, `$jsonSchema`, indexes, Managed HA Redis provisioning (`noeviction` + TLS/ACLs per §9), master seed tooling (no hardcoded data) | Verified collections, indexes, Redis persistence & backups |
| **4** | Login & role management | Auth (Argon2id + salt + pepper, asymmetric JWT + `kid` rotation, optional future OIDC `TBD` boundary), Redis rate limiting, sessions, `users`/`roles`/`permissions`, `settings`, `audit_logs`, responsive shell | RBAC, security matrix (`docs/06` §9) & scope negative tests passing |
| **5** | Data upload & complaint management | `uploads`, `upload_rows`, `attachments`, BullMQ `upload-processing`/`attachment-scan` queues, `complaints`, `complaint_history` | Valid/invalid upload + complaint flow pass |
| **6** | Solution & notification management | `solutions` (verify/reject), `notifications`, `notification_rules`, BullMQ `notifications-dispatch` overdue reminder worker | End-to-end complaint→solution→closure pass |
| **7** | Reporting & dashboard | All 7 role dashboards (live aggregates), `reports`, BullMQ `report-exports` + durable `report_jobs` Excel/PDF history | Zero mock data; exports match live DB |
| **8** | Attendance API integration | Adapter implementation (after `UQ-07`), BullMQ `attendance-sync` + Redis distributed lock, `api_logs`, controlled retry/DLQ | Reconciled sync + retry tests pass |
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


---

## 6. Canonical Error Code Catalog (`API-04`)

All Express error responses use `{ success: false, error: { code, message, details[] }, requestId }`:

| Canonical Error Code | HTTP Status | Trigger / Meaning |
|---|---|---|
| `AUTH_INVALID_CREDENTIALS` | `401` | Invalid login ID or password (uniform anti-enumeration response) |
| `AUTH_SESSION_EXPIRED` | `401` | Access token expired or revoked (`tokenVersion` mismatch) |
| `ACCOUNT_LOCKED` | `423` | `(loginId, IP)` temporarily locked after 5 consecutive failures (`SEC-06`) |
| `CSRF_INVALID` | `403` | Missing/mismatched `X-CSRF-Token` or invalid `Origin` (`SEC-05`) |
| `SCOPE_EMPTY_DENIED` | `403` | Fail-closed empty `CUSTOM`/`COURSE_ONLY` allow-list (`PRM-03`) |
| `FORBIDDEN` | `403` | Missing permission (`module:action`) or out-of-jurisdiction access |
| `NOT_FOUND` | `404` | Record missing or excluded by scope filter |
| `CONFLICT_STALE_VERSION` | `409` | Optimistic concurrency `version` / `If-Match` mismatch (`API-02`) |
| `MASTER_HAS_ACTIVE_REFERENCES` | `409` | Master soft-delete blocked due to active child references (`DB-04`) |
| `LOCKED_SCAN_PENDING` | `423` | Attachment download blocked while `scanStatus !== 'CLEAN'` (`SEC-03`) |
| `VALIDATION_ERROR` | `400`/`422` | Zod schema or file/row validation failure |
| `RATE_LIMITED` | `429` | Endpoint rate-limit exceeded (`SEC-09`, includes `Retry-After`) |
| `EXTERNAL_API_UNAVAILABLE` | `502`/`503` | Upstream Attendance/Bank/Email/SMS provider unreachable (`API-05`) |
| `INTERNAL_SERVER_ERROR` | `500` | Unhandled server exception (stack trace never sent to client) |

---

## 7. External Integration Contracts & Resilience (`API-05`, `UQ-07`–`UQ-09`)

> [!IMPORTANT]
> **External Provider Boundary:** Actual external API endpoints, credentials, and schemas are **not** available yet. All contracts below are **[PROPOSED INTERFACE CONTRACTS — PENDING PROVIDER DOCUMENTATION & APPROVAL]**. Zero live credentials or unapproved endpoints are invented.

### 7.1 Shared Resilience Policy (`API-05`)
- **Timeouts:** `connectTimeout: 5000ms`, `requestTimeout: 15000ms` (configurable via env; *subject to final calibration*).
- **Retry Policy:** BullMQ exponential backoff with jitter (`base: 2000ms`, `±25%` jitter, `attempts: 5` — *subject to final calibration*) on `5xx`/network errors only; permanent `4xx` auth/validation errors are wrapped in BullMQ `UnrecoverableError` so they are never retried and are routed cleanly to failure/DLQ handling.
- **Distributed Sync Lock:** Acquire a **Redis distributed lease lock** (`SET lock:attendance-sync:<date> <ownerToken> NX PX <ttlMs>` with atomic Lua token-verified release; *TTL subject to final calibration*) before scheduled Attendance/Bank sync to prevent duplicate concurrent runs across worker instances, replacing the earlier MongoDB `sync_locks` proposal. Durable sync history and export metadata remain persisted in MongoDB `api_logs` and `report_jobs`.
- **Circuit Breaker:** Open circuit for `5 min` (*subject to final calibration*) after `5` consecutive upstream failures; surface `EXTERNAL_API_UNAVAILABLE` cleanly.

### 7.2 Proposed Attendance API Contract (`UQ-07`)
- **Purpose:** Fetch daily PACS/society attendance telemetry (`FR-035`–`FR-041`).
- **Provider / Ownership:** External Attendance System Provider *(pending `UQ-07` docs & credentials)*.
- **Auth Method:** Proposed `OAuth2 Client Credentials` or `HTTPS API Key / mTLS` via secret manager.
- **Request / Response Format:** Proposed `GET /attendance/daily?date=YYYY-MM-DD&districtCode=...` returning `{ date, units: [{ pacsCode, presentCount, absentCount, status: "PRESENT"|"DELAYED"|"MISSING" }] }`.
- **Rate Limits / Error Handling:** Respect provider `429 Retry-After`; map failures to `EXTERNAL_API_UNAVAILABLE` + `api_logs` retry queue.
- **Logging & Redaction (`SEC-11`):** Strip auth headers/tokens/stack traces; store counts + `requestId` only.
- **Failure & Fallback Behaviour (Strict Invariant):** **Missing or unavailable attendance data must NEVER be converted into `0`.** Keep `API_UNAVAILABLE`, `MISSING`, and `DELAYED` distinct and exclude `null` units from sums/denominators.
- **Testing Approach:** Mock HTTP adapter tests (200 partial/missing, 429 retry, timeout, status `0` offline, and `SEC-11` secret redaction).

### 7.3 Proposed Bank Data API Contract (`UQ-08`)
- **Purpose:** Fetch PACS-linked bank account status for comparison (`FR-043`–`FR-049`).
- **Provider / Ownership:** Partner Cooperative Bank(s) / Department Data Feed *(pending `UQ-08`)*.
- **Auth Method:** Proposed mTLS / signed OAuth2 token or SFTP/encrypted CSV import fallback (`UI-BNK-04`).
- **Request / Response Format:** Proposed `POST /bank-status/batch` with hashed/masked references returning `{ pacsCode, accountMasked, bankStatus: "ACTIVE"|"INACTIVE"|"FROZEN"|"NOT_FOUND" }`.
- **Failure & Fallback:** Fall back to authorized manual CSV/Excel comparison import (`UI-BNK-04`). **Never auto-mutate `pacs.status` or `bank_accounts.status`**.
- **Testing Approach:** Adapter contract tests verifying `MATCHED`/`MISMATCH`/`MISSING_BANK_RECORD` classification, masked logging, and zero status auto-mutation.

### 7.4 Proposed Email / SMS Gateway Contract (`UQ-09`)
- **Purpose:** Dispatch password setup/reset links (`FR-077`, `SEC-10`) and alert notifications (`FR-022`–`026`).
- **Provider / Ownership:** Approved Government/Enterprise Email (SMTP/SES) & SMS Gateway *(pending `UQ-09`)*.
- **Auth Method:** API key / SMTP TLS credentials from secret manager.
- **Request / Response Format:** Internal `IEmailSmsAdapter.send({ channel, to, templateId, variables })` → `{ messageId, status }`.
- **Failure & Fallback:** In-app notifications remain active; admin copy-once setup link fallback when messaging is disabled (`SEC-10`). Log delivery status in `notifications` without logging OTPs/reset tokens.
- **Testing Approach:** Stub adapter unit tests verifying anti-enumeration, template sanitization, and retry on `5xx`.

---

## 8. Development Standards, CI & Environment Rules (`DEV-01`–`DEV-03`)

### 8.1 Phase Dependency DAG (`DEV-01`)
`P1 (Approvals & SRS Sign-off)` → `P2 (Prototype Sign-off)` → `P3 (MongoDB Atlas + Mongoose Schemas)` → `P4 (Auth, RBAC, Masters, Audit)` → parallel tracks:
- `P5 (Uploads + Complaints)` → `P6 (Solutions + Notifications)` → `P7 (Dashboards + Reports)`
- `P9 (PACS/Bank + Loans — after UQ-08/10)` & `P10 (Assets + Files)` *(parallel after P4)*
- `P8 (Attendance Sync — blocked on UQ-07)` → `P11 (Security & UAT)` → `P12 (Prod Deployment)`

### 8.2 Backend Technology & Shift-Left Testing Gates (`DEV-02`)
- **Stack:** Node.js LTS + Express.js + **TypeScript** (`strict: true`) + **MongoDB Atlas** + **Mongoose** + **Redis** + **BullMQ** + **Zod** + **Pino**.
- **Mandatory Gates (P4–P10):** Every module PR must include (1) Zod validation unit tests, (2) MongoDB & Redis/BullMQ integration tests, (3) **Cross-scope negative RBAC tests** (District A→B, PACS A→B, Society A→B, `ECOURSE_USER`→operational APIs, empty `CUSTOM` fail-closed), (4) compliance with the **7-domain Security & Integration Test Matrix** in `docs/06` §9 (Argon2id+pepper, optional OIDC `TBD`, JWT lifecycle, refresh rotation/CSRF, Redis rate limiting/outage, BullMQ retries/DLQ/locks/shutdown, backend RBAC/data scope), and (5) `npm run typecheck && npm test && npm run build`.

### 8.3 Environment Promotion, Configuration & Seeding (`DEV-03`)
- **Environments:** `local dev` (Atlas M0 / local replica set + local Redis) → `staging` (Atlas M10+ + HA Redis) → `UAT` (Atlas M10+ + HA Redis) → `production` (Atlas M10+ + HA Redis + VPC peering + PITR). *(Neither MongoDB Atlas nor Redis is provisioned yet.)*
- **Required Env Vars (Zod-validated at boot, fail-fast):**
  - **Core & Database:** `NODE_ENV`, `PORT`, `MONGODB_URI`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, `S3_BUCKET`, `S3_REGION`
  - **Asymmetric JWT (Retires Legacy `JWT_ACCESS_SECRET`):** `JWT_ACTIVE_KID`, `JWT_PRIVATE_KEY_CURRENT` *(or KMS/Secret Manager key ref)*, `JWT_PUBLIC_KEYS_JSON` *(map of active `kid` → PEM/JWK for overlap during key rotation)*, `JWT_ISSUER` (`bfms-pacs-api`), `JWT_AUDIENCE` (`bfms-pacs-web`), `JWT_ACCESS_TTL` (`15m` — *subject to final calibration*). **Legacy symmetric `JWT_ACCESS_SECRET` is explicitly retired and must not be used.**
  - **Cookies, Passwords & Bank Crypto:** `COOKIE_SIGNING_SECRET`, `AUTH_PEPPER_CURRENT_VERSION`, `AUTH_PEPPER_V1` *(>= 32-byte secret per version; startup fail-fast entropy check)*, `BANK_DEK_KEY_V1`, `BANK_HMAC_PEPPER_V1`
  - **Redis & BullMQ:** `REDIS_QUEUE_URL` *(dedicated BullMQ queue Redis with `rediss://` TLS)*, `REDIS_SECURITY_URL` *(isolated Redis for distributed rate limiting, `jti:deny:*`, and optional perm cache — avoids BullMQ memory pressure evicting security state)*, `REDIS_TLS_ENABLED`, `REDIS_KEY_PREFIX` (`bfms:<env>`)
  - **Trusted Proxy:** `TRUST_PROXY` *(topology-specific hop count or trusted CIDR list, e.g. `1`, `2`, `10.0.0.0/8`, or `false` — never `true`)*
  - **Optional Future OIDC SSO Placeholders (`TBD` — disabled by default unless explicitly configured & stakeholder-approved):** `OIDC_ENABLED` (`false`), `OIDC_ISSUER_URL` (`TBD`), `OIDC_CLIENT_ID` (`TBD`), `OIDC_CLIENT_SECRET` (`TBD` via secret manager), `OIDC_REDIRECT_URI` (`TBD`), `OIDC_SCOPES` (`openid profile email`)
- **Idempotent Seeding Rule:** Seed **only** system metadata (`permissions`, official 7 `roles`, default `system_settings`, initial bootstrap `CENTRAL_ADMIN` setup token). **Zero hardcoded Districts, Societies, PACS, Departments, or Loan Types.**
- **Role Governance:** Keep the exact **7 official SRS roles**. `OPERATOR_PREVIEW` remains strictly provisional until stakeholders map it to an official role or reject it.

---

## 9. Redis & BullMQ Architecture Specification (`ADR-04` APPROVED — Not Yet Provisioned)

> [!IMPORTANT]
> **Project-Owner Technical Direction & Provisioning Status:** `ADR-04` (**BullMQ + Redis**) is **`APPROVED`** under project-owner technical direction; however, **Redis has NOT yet been provisioned** and zero backend code is implemented. Every numeric parameter below represents an industry-standard default **marked as subject to final calibration** prior to production deployment.

### 9.1 Redis Architecture, Availability, Persistence & Keyspace Isolation
- **Deployment Topology:** Managed High-Availability Redis (Primary + Replica with automatic failover / Sentinel or Cluster mode; single-primary keyspace for BullMQ queue atomicity).
- **Persistence:** RDB periodic snapshots combined with AOF (`appendonly yes`, `appendfsync everysec`) so queued jobs and delayed schedules survive node restarts with at most ~1 second of write exposure.
- **Workload Isolation & Memory Policy:**
  - Isolate **BullMQ queue workloads** (`REDIS_QUEUE_URL`) from **authentication/security rate-limiting, `jti:deny:*`, and cache keys** (`REDIS_SECURITY_URL`) using separate Redis instances (or strict dedicated isolation in non-prod). BullMQ queue memory **MUST** enforce `maxmemory-policy noeviction` so queued jobs, delayed triggers, and job locks are never silently dropped; security keys use explicit TTLs and must never face eviction pressure from BullMQ queue growth (`75%` warn / `85%` critical memory alerts — *subject to final calibration*).
- **Availability, Resource Exhaustion & Recovery:**
  - **Redis Queue (`REDIS_QUEUE_URL`) Exhaustion/Outage:** At `> 85%` memory or connection loss, pause non-critical enqueues, emit `CRITICAL` ops alert, return `503` for synchronous queue-dependent triggers, and persist durable `report_jobs: QUEUED` / `api_logs` intent in MongoDB so a post-recovery reconciliation sweep re-enqueues missed jobs once Redis recovers.
  - **Redis Security (`REDIS_SECURITY_URL`) Exhaustion/Outage:** High-risk endpoints (login, forgot-password, password-reset, OTP/MFA, bank reveal, sensitive admin mutations) **MUST fail closed (`503`)** — never use per-instance emergency limiting on login/reset/OTP because multi-instance round-robin multiplies limits by `N` and bypasses distributed brute-force protection. General read APIs may use a strict bounded per-instance fallback (`30 req / 1 min` *subject to final calibration*) + `CRITICAL` alert. `jti:deny:*` and `cache:perm:*` bypass directly to authoritative MongoDB `sessions` + `users` checks (`checkSessionActive` + `checkTokenVersion`) so revoked sessions are **never** silently accepted.
- **Redis Security Controls:**
  - Enforce TLS 1.2/1.3 (`rediss://`) in transit.
  - Enforce Redis ACLs (`AUTH` + least-privilege user/command/key-pattern restrictions) and private VPC/subnet isolation (zero public internet exposure).
  - Disable dangerous administrative commands in application ACLs (`FLUSHALL`, `FLUSHDB`, `CONFIG`, `DEBUG`, `KEYS`).
  - **Zero Sensitive Data in Redis:** Never store plaintext passwords, password hashes, peppers, refresh tokens, full PII dumps, or plaintext/encrypted bank account numbers in Redis.
- **Failure Handling Summary:** Every Redis failure path above is fail-safe: auth/security rate limits fail closed (`503`), JWT revocation & RBAC fall back to authoritative MongoDB checks, and BullMQ intents reconcile from durable MongoDB `report_jobs`/`api_logs`. *(Neither Redis nor MongoDB Atlas is provisioned yet.)*
- **Monitoring & Alerts** *(all thresholds subject to final calibration)*:
  - `used_memory > 75%` (warning) / `> 85%` (critical)
  - `evicted_keys > 0` on BullMQ instance (immediate critical alert)
  - Replication link down or replica lag `> 5s`
  - Command latency p99 `> 20ms` or connection pool saturation
  - BullMQ queue depth alerts: `active`, `waiting`, `delayed`, `stalled`, `failed`, and DLQ counts.

### 9.2 BullMQ Background Processing Specification
- **Durable Metadata Pairing:** BullMQ + Redis handles transient queueing, retries, scheduling, and concurrency; MongoDB `report_jobs` and `api_logs` remain the durable audit and historical records (`FR-034`, `FR-040`).
- **Queues & Worker Concurrency** *(all concurrency values subject to final calibration)*:

| Queue Name | Purpose | Default Concurrency *(subject to final calibration)* | Retry / Backoff *(subject to final calibration)* |
|---|---|---|---|
| `attendance-sync` | Scheduled & manual daily Attendance API fetches (`FR-035`–`FR-041`) | `2` | `attempts: 5`, exponential `2000ms` + `±25%` jitter |
| `notifications-dispatch` | Overdue complaint/file/attendance reminders & Email/SMS (`FR-022`–`FR-026`) | `10` | `attempts: 5`, exponential `2000ms` + `±25%` jitter |
| `report-exports` | Async Excel/PDF export generation (`FR-032`, `FR-079`) | `3` | `attempts: 3`, exponential `2000ms` + `±25%` jitter |
| `upload-processing` | Streaming Excel/CSV parsing & row validation (`FR-001`–`FR-006`) | `3` | `attempts: 3`, exponential `2000ms` + `±25%` jitter |
| `attachment-scan` | Malware/antivirus scan pipeline (`SEC-03`, `SEC-08`) | `4` | `attempts: 3`, exponential `2000ms` + `±25%` jitter |

- **Retries, Backoff, Jitter & Non-Retryable Errors:** Transient `5xx`, network, and timeout failures retry with exponential backoff + `±25%` jitter (*subject to final calibration*). Permanent `4xx`, Zod/schema validation errors, and invalid config errors **must** be wrapped in BullMQ `UnrecoverableError` so they fail fast without wasting retry cycles.
- **Dead-Letter Queue (DLQ), Retention & Replay** *(all counts/ages subject to final calibration)*:
  - Completed job retention: `removeOnComplete: { count: 1000, age: 86400 }` (`24h`).
  - Failed job retention: `removeOnFail: { count: 5000, age: 604800 }` (`7d`).
  - Exhausted jobs transition to `<queue>-dlq` (or failed DLQ state), update MongoDB `report_jobs`/`api_logs` status to `FAILED`, and emit a `HIGH` alert + `audit_logs` entry for `CENTRAL_ADMIN`. Manual replay from DLQ is idempotent after root-cause remediation.
- **Idempotency & Distributed Locks:**
  - Deterministic `jobId`s prevent duplicate enqueueing: e.g. `export:<reportJobId>`, `attendance:<YYYY-MM-DD>:<districtCode>`, `reminder:<ruleCode>:<recordId>:<YYYY-MM-DD>`.
  - Target MongoDB writes use idempotent upserts (e.g., `attendance` unique `{ attendanceDate, pacsId, employeeOrEntityRef }`).
  - Scheduled singleton sweeps use Redis lease locks (`SET lock:<name> <ownerToken> NX PX <ttlMs>`) released via atomic Lua token verification.
- **Graceful Shutdown & Stalled-Job Recovery** *(subject to final calibration)*:
  - Workers trap `SIGTERM`/`SIGINT` and call `worker.close()` with a `30s` drain timeout so active jobs finish cleanly before process exit.
  - Worker lock/stall settings: `lockDuration: 30000` ms, `stalledInterval: 30000` ms, `maxStalledCount: 2`.
- **Payload Hygiene:** BullMQ job data contains **IDs and control flags only** (e.g., `{ reportJobId }`, `{ uploadId }`, `{ attachmentId }`, `{ attendanceDate, districtCode }`). Never place passwords, tokens, raw PII, or bank account numbers in Redis job payloads.

# BFMS PACS — Backend (Architecture Documentation Only)

> **Status: NOT IMPLEMENTED — Pending Production Development Approval.**  
> This directory intentionally contains **zero** Express server code, APIs, database models, MongoDB connections, authentication handlers, or payment integrations.

---

## 1. Planned Architecture (From Approved-Pending Docs `00`–`10`)

- **Runtime & Framework:** Node.js + Express.js + **TypeScript** (Modular Monolith)
- **Database (Pending `ADR-01` SRS §6 Waiver):** MongoDB Atlas + **Mongoose** (Replica Set, M10+ recommended for staging/prod — `ADR-02`)
- **Validation:** Zod request schemas on `body`, `query`, and `params`
- **Authentication & Authorization:**
  - Argon2id password hashing + `passwordHistory` (last 5) + `tokenVersion` revocation
  - Short-lived JWT Access Token (memory) + Rotating SHA-256-hashed Refresh Token (`HttpOnly`, `Secure`, `SameSite=Strict` cookie) + Double-submit CSRF (`GET /api/v1/auth/csrf`)
  - Dual-layer middleware: `authenticate → checkTokenVersion → requirePermission(perm) → applyDataScope(model)`
  - Fail-closed `CUSTOM`/`COURSE_ONLY` scopes; dual-scope rule for `files` (`PRM-01`); `ownerType`-keyed `bank_accounts` (`PRM-04`)
- **Sensitive Data Protection:** AES-256-GCM (12-byte CSPRNG IV + AAD + `keyVersion`) + HMAC-SHA256 blind index; separate backup key custody (`SEC-01`)
- **Audit Immutability:** Custom MongoDB Atlas DB role granting `find` + `insert` ONLY on `audit_logs`, `complaint_history`, `asset_movements`, and `file_movements` (`SEC-02`)
- **Object Storage (Pending `ADR-03`):** Private S3-compatible bucket for uploads/attachments/exports (`scanStatus === 'CLEAN'` gate before download — `SEC-03`)
- **Background Worker (Pending `ADR-04`):** Node worker backed by MongoDB job collections (Attendance sync, overdue reminders, redacted async Excel/PDF exports — `SEC-04`)

---

## 2. Proposed Folder Structure (For Future Approved Implementation)

```text
backend/
├── src/
│   ├── config/          # Env validation (Zod), MongoDB Atlas, logger, CORS, helmet
│   ├── middleware/      # auth, checkTokenVersion, requirePermission, applyDataScope, csrf, rateLimit, validate, errorHandler
│   ├── modules/         # Modular monolith matching SRS §3–§4
│   │   ├── auth/
│   │   ├── users/
│   │   ├── roles/
│   │   ├── masters/     # districts, societies, pacs (profile vs status), departments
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
│   │   ├── assets/      # separate privileged /dispose
│   │   ├── files/       # dual-scope acknowledge/forward/return/approve/close
│   │   ├── settings/
│   │   └── audit/       # read-only API
│   ├── integrations/    # External adapter interfaces only
│   │   ├── attendance/  # Pending UQ-07
│   │   ├── bank/        # Pending UQ-08
│   │   ├── email-sms/   # Pending UQ-09
│   │   └── payments/    # DORMANT future Razorpay interface ONLY (no SDK/keys/routes)
│   ├── jobs/            # Background worker runner (sync, reminders, async exports)
│   ├── utils/           # AES-256-GCM/HMAC crypto, atomic counters, CSV/PDF sanitizers
│   ├── app.js
│   └── server.js
└── tests/               # Unit, integration, RBAC & cross-scope negative tests
```

---

## 3. Planned MongoDB Atlas Integration Boundary

Full schema, partial unique indexes (`isDeleted: false`), `$jsonSchema` rules, and optimistic concurrency (`version` / `If-Match`) specifications live in [../docs/04-MongoDB-Database-Architecture.md](../docs/04-MongoDB-Database-Architecture.md).

**Critical Rule:** Do **not** connect MongoDB Atlas or create database models until **`ADR-01`** (MongoDB Atlas vs. normalized relational database) and **`ADR-02`** (production deployment tier) are formally approved.

---

## 4. Pending Approvals Blocking Backend Implementation

- **`ADR-01` (`UQ-03`):** MongoDB Atlas vs. normalized relational database (SRS §6)
- **`ADR-02` (`UQ-12`):** Production Atlas tier, scale targets, retention, RPO/RTO
- **`ADR-03` / `ADR-04` / `ADR-05` / `ADR-06`:** Object storage, worker queue, e-Course deferral, dormant Razorpay boundary
- **`UQ-01`:** CEO / DRC final jurisdiction, reporting lines, Audit Log visibility & file approve/close roles
- **`UQ-02`:** e-Course module scope
- **`UQ-04`–`UQ-06`:** SLA thresholds, escalation rules & Excel/CSV upload templates
- **`UQ-07`–`UQ-09`:** External Attendance API, Bank Data API/fallback, Email/SMS providers
- **`UQ-10`:** Bank account unmasking roles & MFA policy
- **`UQ-11` & `UQ-13`:** Authoritative master data & official report layouts/financial year rules
- **Bucket 2 pre-coding specs:** `SEC-05`, `06`, `08`, `09`, `10`, `DB-04`–`06`, `CNF-06`, `API-03`, `04`, `DEV-01`–`03`

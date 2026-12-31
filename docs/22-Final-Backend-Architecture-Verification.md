# BFMS PACS — Final Backend Architecture Verification Report

**Document ID:** `docs/22`  
**Date:** 2026-12-30  
**Git Branch:** `main` *(HEAD: `11b90bd` + uncommitted documentation updates)*  
**Scope:** Strictly **READ-ONLY** architecture & security verification of `docs/00`–`21`, `CLAUDE.md`, `README.md`, and `backend/README.md` against [BFMS_Pacs_System.docx](file:///d:/PC/Blogs/pacs/BFMS_Pacs_System.docx) (SRS v1.0).  
**Application Code Status:** Zero backend code implemented (`backend/` contains `README.md` only); `frontend/` review-only prototype untouched.

> [!IMPORTANT]
> **Fact vs. Recommendation vs. Assumption Discipline:**  
> Every section below explicitly distinguishes **Verified Facts** (directly observed in repository files), **Recommendations** (engineering guidance), and **Assumptions / Pending External Inputs** (unconfirmed provider or stakeholder parameters).

---

## 1. Executive Assessment

The BFMS PACS proposed backend architecture across `docs/00`–`21` and `backend/README.md` is **technically complete, internally consistent, and security-hardened on paper** for the project-owner-selected stack:
- **Backend:** Node.js + Express.js + TypeScript (`strict: true`, Modular Monolith)
- **Database:** MongoDB Atlas + Mongoose (`ADR-01`: **`PROPOSED — NOT APPROVED`**, formal SRS §6 waiver pending)
- **Cache, Rate Limiting & Background Processing:** Redis + BullMQ (`ADR-04`: **`APPROVED`** under Project-Owner Technical Direction; **not yet provisioned**)
- **Authentication & Passwords:** Argon2id (`16B` unique salt + `>=32B` KMS pepper with `pepperVersion` rotation), Asymmetric JWT (`RS256`/`EdDSA` + `kid` JWKS overlap), rotating `HttpOnly` refresh cookies (`tokenFamilyId` reuse detection + `tokenVersion++` + `SEC-05` CSRF), plus optional/future OAuth 2.0 + OIDC + PKCE (`TBD`, disabled by default)

**Overall Backend Readiness Decision:** **`NOT READY`** — Technically ready in specification, **blocked from coding** strictly by **`19` pending stakeholder/governance/external decisions** (notably `ADR-01` SRS §6 waiver, `ADR-02` tier/RPO/RTO, `UQ-01` `CEO_DRC` scope/audit, `UQ-10` bank unmasking/MFA, and external provider specs `UQ-06`–`09`, `11`, `13`).

---

## 2. Verified Architecture Components (`12`-Point Audit)

| # | Area | Verification Status (Specs) | Verified Facts Observed in `docs/` & `backend/README.md` |
|---|---|---|---|
| **1** | **Node.js + Express.js + TypeScript** | **Verified in Specs** | Modular monolith layout (`app.ts`, `server.ts`, `config/`, `middleware/`, `modules/`, `integrations/`, `jobs/`, `utils/`), Zod `req.body`/`query`/`params` validation, canonical error catalog (`API-04`), pagination ceiling `max=100` (`API-03`), `ETag`/`If-Match` `409` concurrency (`API-02`). |
| **2** | **MongoDB Atlas + Mongoose** | **Verified in Specs (`ADR-01` Pending Waiver)** | 21 SRS §6.1 tables + supporting/append-only collections (`docs/04`), partial unique indexes `isDeleted: false` (`DB-01`), `$jsonSchema` strict validators (`DB-06`), master soft-delete child-ref guards (`DB-04`), `bank_accounts` search indexes (`DB-07`). **Atlas is NOT provisioned and `ADR-01` remains `PROPOSED — NOT APPROVED`.** |
| **3** | **Redis Availability, Security & Failure Handling** | **Verified in Specs (`ADR-04` Approved; Not Provisioned)** | HA Primary+Replica, RDB+AOF `everysec`, **isolated `REDIS_QUEUE_URL` (`noeviction` for BullMQ) vs. `REDIS_SECURITY_URL` (rate limits, `jti:deny:*`, perm cache)**, TLS `rediss://`, ACLs, private VPC, `FLUSHALL`/`CONFIG`/`DEBUG`/`KEYS` disabled, zero secrets/PII in Redis, **strict fail-closed (`503`) on auth/reset/OTP/reveal/sensitive-mutation outages** (`docs/06` §7, `docs/07` §9.1). |
| **4** | **BullMQ Processing, Retries, DLQ & Idempotency** | **Verified in Specs (`ADR-04` Approved)** | 5 queues (`attendance-sync`, `notifications-dispatch`, `report-exports`, `upload-processing`, `attachment-scan`), exponential backoff + `±25%` jitter, `UnrecoverableError` on `4xx`, DLQ + `HIGH` audit alert + idempotent replay, deterministic `jobId`s, Redis `SET NX PX` + Lua lock release, `30s` graceful `SIGTERM` drain, IDs-only payloads (`docs/07` §9.2). |
| **5** | **OAuth 2.0 + OIDC + PKCE** | **Verified in Specs (`Optional / Future TBD`)** | Disabled by default (`OIDC_ENABLED=false`); zero invented providers/credentials; Authorization Code + PKCE (`S256`, `64B` verifier), `256-bit` `state` (`SameSite=Lax`) + `nonce`, JWKS/`iss`/`aud`/`azp`/`exp`/`nbf` validation, JIT disabled (admin-linked `ACTIVE` accounts only, zero SRS role/scope elevation) (`docs/06` §1, `docs/02` §2). |
| **6** | **JWT Access Tokens & Refresh Rotation** | **Verified in Specs** | Asymmetric `RS256`/`EdDSA` + `kid` JWKS rotation (`>=20 min` overlap), `15m` TTL in React memory only (legacy `JWT_ACCESS_SECRET` retired), opaque `256-bit` refresh token (`8h` / `30m` inactivity) in `HttpOnly`/`Secure`/`SameSite=Strict`/`Path=/api/v1/auth` cookie, `tokenFamilyId` reuse detection + `tokenVersion++`, single-session logout + optional Redis `jti:deny:<jti>` (authoritative MongoDB `checkSessionActive` + `checkTokenVersion` fallback during Redis outage), `SEC-05` double-submit CSRF (`docs/06` §2, `docs/02` §2). |
| **7** | **Argon2id + Unique Salt + Separate Pepper** | **Verified in Specs** | `argon2id` (`memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 1`, `32B` hash, `16B` unique CSPRNG salt), `>=32B` KMS pepper (`AUTH_PEPPER_V<n>`) with boot fail-fast check, `pepperVersion` on `users` & `passwordHistory` (last 5), transparent dual-verify & re-hash on login, anti-enumeration dummy hash (`docs/06` §1). |
| **8** | **Redis-Backed Distributed Rate Limiting** | **Verified in Specs (`SEC-09`)** | 8 endpoint tiers (login, forgot-password, password-reset, OTP/MFA, refresh, sensitive mutations/reveals, uploads/exports, global API) using atomic Redis Lua scripts under **topology-specific `TRUST_PROXY`** + normalized `req.ip` (never `trust proxy: true`), emitting `RateLimit-*` & `Retry-After` headers (`docs/06` §8). |
| **9** | **RBAC & Data-Scope Isolation** | **Verified in Specs (`7` Official Roles Intact)** | Mandatory pipeline `authenticate -> checkSessionActive -> checkTokenVersion -> requirePermission -> applyDataScope`; never trusts JWT claims alone; authoritative MongoDB lookup (+ optional `60s` Redis cache with sync invalidation & MongoDB fallback); fail-closed `CUSTOM`/`COURSE_ONLY` (`PRM-03`), `PRM-01` files dual-scope, `PRM-04` bank `ownerType`. **All 7 official SRS roles unchanged** (`OPERATOR_PREVIEW` provisional `UX-02`). |
| **10** | **Audit Logging & Sensitive Bank Data** | **Verified in Specs** | Custom Atlas DB role `find`+`insert` only on `audit_logs`, `complaint_history`, `asset_movements`, `file_movements`, `bank_account_history`, `pacs_bank_status_history` (`SEC-02`); AES-256-GCM + 12B CSPRNG IV + AAD + HMAC blind index + separate backup key custody (`SEC-01`); `CLEAN` download gate (`SEC-03`); allow-listed formula-safe exports (`SEC-04`); `api_logs` redaction (`SEC-11`). |
| **11** | **DB Transactions, Backups & Recovery** | **Verified in Specs (`ADR-02` Pending)** | Multi-document ACID TX catalogue (`DB-05`) requiring Atlas M10+ replica set; daily snapshots + PITR + private S3 versioning + quarterly restore drills (`docs/06` §7). |
| **12** | **Testing, Deployment & Monitoring** | **Verified in Specs** | 7-domain Security & Integration Test Matrix (`docs/06` §9), shift-left negative RBAC gates (`DEV-02`), Zod boot env validation (`DEV-03`), Redis memory/eviction/lag/latency/DLQ alerts (`docs/07` §9.1). |

---

## 3. Contradictions & Critical Issues

### 3.1 Critical Governance / Architectural Blockers (Unchanged & Verified)
1. **SRS §6 Relational DB vs. MongoDB Atlas (`ADR-01` / `UQ-03` — `PROPOSED — NOT APPROVED`):** Original SRS §6 mandates a normalized relational database, whereas the selected stack is MongoDB Atlas + Mongoose. Formal written SRS §6 waiver approval is mandatory before Phase 3 DB implementation.
2. **`CEO_DRC` Scope & Audit Conflict (`UQ-01` / `CNF-03` — `PARTIALLY RESOLVED`):** `docs/02` and `docs/03` conflict on `CEO_DRC` Audit Log visibility; `CEO_DRC` jurisdiction and `files:approve`/`close` grants (`CNF-05`) remain unapproved.
3. **Bank Unmasking & MFA Policy (`UQ-10` / `SEC-07` — `PENDING STAKEHOLDER APPROVAL`):** Technical reveal endpoint is specified, but authorized roles and mandatory step-up MFA rules await stakeholder approval.

### 3.2 Documentation Metadata Status (Resolved)
- **`CLAUDE.md` & `README.md` Branch References:** Updated to `main` while preserving historical references to `feature/review-only-ui-prototype` in `docs/11`–`18` and provenance notes.

---

## 4. Missing Requirements & External Dependencies

- **Missing SRS/Acceptance Details:**
  - `REQ-02` (`PARTIALLY RESOLVED`): Per-FR Given/When/Then acceptance criteria are not yet expanded beyond module-level criteria in `docs/01` §6.
  - `UQ-02` (`ADR-05`): e-Course functional requirements are absent from SRS §3/§6 (kept deferred).
  - `UQ-04` / `UQ-05`: Official SLA thresholds and complaint escalation hierarchy.
- **External Dependencies (`BLOCKED BY EXTERNAL DEPENDENCY` / `PENDING`):**
  - `UQ-07` (`DB-08`): Attendance API docs, credentials & payload schema (`API N/A` never-`0` invariant preserved).
  - `UQ-08` (`REQ-03`): Bank Data API vs. manual import fallback (`UI-BNK-04`).
  - `UQ-09`: Approved Email & SMS providers.
  - `UQ-06` & `UQ-11`: Official Excel/CSV upload templates & authoritative District/Society/PACS/Department/Loan master lists.
  - `UQ-13` (`REQ-06`): Official PDF/Excel report layouts & FY presets.

---

## 5. Security Risk Assessment

| Risk | Classification | Current Spec Mitigation | Residual Risk / Recommendation |
|---|---|---|---|
| **Single-Session Logout vs. 15m JWT Window** | **Verified Fact / Low** | `POST /auth/logout` revokes MongoDB `sessions` + optionally writes `jti:deny:<jti>` (`<= 15m` TTL). Every protected request still runs authoritative MongoDB `checkSessionActive` + `checkTokenVersion` (even if Redis is down). | **Recommendation:** Ensure `checkSessionActive` + `checkTokenVersion` fail closed (`401`/`503`) if MongoDB is unavailable; never silently accept a revoked session. |
| **Argon2id CPU/RAM Exhaustion under Load** | **Assumption / Calibration** | `memoryCost: 65536` KiB (`64 MiB`), `t=3`, `p=1` + Redis rate limiting (`10/15m`) + dummy hash. | **Recommendation:** Benchmark concurrent logins on target Node.js container size during Phase 4/11 to calibrate `memoryCost` & worker concurrency without OOM. |
| **Redis Outage on Auth/Rate Limiting** | **Verified Fact / Medium** | High-risk endpoints (login, forgot/reset password, OTP/MFA, reveal, sensitive mutations) **strictly fail closed (`503`)** on Redis outage (preventing multi-instance brute-force bypass); general read APIs use bounded fallback; perm cache & `jti:deny:*` fall back to MongoDB. | **Recommendation:** Provision Multi-AZ HA Redis with `REDIS_QUEUE_URL` (`noeviction`) isolated from `REDIS_SECURITY_URL` and test outage modes in `docs/06` §9 test #5. |
| **Unapproved `ADR-01` / `UQ-01` / `UQ-10`** | **Verified Fact / High** | Marked `PROPOSED — NOT APPROVED` / `PENDING APPROVAL`. | **Mandatory:** Do not seed production RBAC or enable bank reveal until formal sign-off. |

---

## 6. Implementation Dependencies & Infrastructure Provisioning

- **Not Yet Provisioned (Verified Fact):** Neither **MongoDB Atlas** nor **Redis** nor **Private S3-compatible storage** has been provisioned, and `backend/` contains zero executable code.
- **External Provider Inputs Needed:** `UQ-06`–`UQ-09`, `UQ-11`, `UQ-13`.
- **Governance Decisions Needed:** `19` pending stakeholder/external decisions in [21-Stakeholder-Decision-and-Approval-Pack.md](file:///d:/PC/Blogs/pacs/docs/21-Stakeholder-Decision-and-Approval-Pack.md) (`ADR-04` BullMQ+Redis is already **`APPROVED`** under Project-Owner Technical Direction).

---

## 7. Readiness Decision

### **`NOT READY`** *(for Backend Implementation)*

- **Specification Readiness:** **READY FOR STAKEHOLDER SIGN-OFF** (`docs/00`–`22` cover all 12 architecture & security domains cleanly).
- **Coding Readiness:** **`NOT READY`** — Coding must remain paused until formal stakeholder approval of `ADR-01` (SRS §6 MongoDB Atlas waiver), `ADR-02`–`03`, `ADR-05`–`06`, `UQ-01` (`CEO_DRC`), `UQ-10` (bank unmasking/MFA), and closure of `REQ-02`/`CNF-03`.

---

## 8. Recommended Implementation Phases (Post-Approval)

1. **Gate 0 — Stakeholder Sign-Off & Infra Provisioning:** Record approvals in `docs/21` (`ADR-01`–`03`, `ADR-05`–`06`, `UQ-01`–`13`, `UX-01`/`02`), provision Atlas M10+ (dev M0), HA Redis (`noeviction` for BullMQ), KMS keys/peppers, and private S3 (`ADR-03`).
2. **Phase 3–4 — Backend Foundation, Auth, RBAC & Audit:** Scaffold TypeScript Express monolith, Zod env validation (`DEV-03`), Mongoose schemas + `$jsonSchema` (`DB-04`–`06`), Argon2id+pepper, asymmetric JWT + rotating refresh cookies + CSRF, optional OIDC stub (`disabled` until `TBD` provider), Redis rate limiting, BullMQ workers, and Atlas `find`+`insert` audit role (`SEC-02`), passing all 7 domains in `docs/06` §9.
3. **Phase 5–7 — Core Operational Modules & Reporting:** Uploads (`SEC-08`/`SEC-03`), Complaints & Solutions (`Verifier != Submitter`, `409` concurrency), Notifications (`SELF` + BullMQ reminders), and Dashboards/Reports (`SEC-04` async exports).
4. **Phase 9–10 — Banking, Assets & Files (Parallel):** AES-256-GCM Bank Accounts (`PRM-04`, `UQ-10`), PACS/Bank comparison (non-mutating, `UI-BNK-04` fallback), Assets (`assets:dispose` isolated), and Files (`PRM-01` dual-scope).
5. **Phase 8 & 11–12 — Attendance Sync, Security Testing & Go-Live:** Attendance API integration (after `UQ-07`, `API N/A` never-`0`), OWASP ZAP + penetration testing, UAT sign-off, backup/DR drill, and production deployment.

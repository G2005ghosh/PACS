# BFMS PACS Backend — Infrastructure & Live Integration Readiness

> **Provisioning Boundary:** Paid cloud services (MongoDB Atlas M10+, Managed Redis HA, KMS/Secret Manager, Private S3-compatible Object Storage) are **not provisioned** in this repository. This document defines the target deployment requirements, local integration harnesses, and test tier separation.

---

## 1. Required Production & Staging Infrastructure

### A. MongoDB Atlas (M10+ Replica Set)
- **Topology:** Minimum 3-node Replica Set (required for multi-document ACID transactions in `DB-05`, atomic session rotation, and `audit_logs` write-concern guarantees).
- **Security:** TLS 1.2+ enforced, SCRAM-SHA-256 or X.509/AWS IAM authentication, VPC Peering / PrivateLink or strict CIDR IP allowlist, encryption at rest enabled.
- **Indexes & Schema:** Ensure `syncIndexes()` is run via controlled deployment job (`autoIndex: false` in `NODE_ENV=production`), preserving partial unique indexes (`isDeleted: false`), TTL indexes (`sessions.expiresAt`, `password_reset_tokens.expiresAt` with `expireAfterSeconds: 0`), and append-only `audit_logs` ACLs (application DB user granted `insert` + `find` only on `audit_logs`, no `update`/`delete`).
- **Backups:** Continuous cloud backup with point-in-time recovery (PITR) aligned with approved RPO/RTO (`ADR-02`).

### B. Redis High Availability (Two Isolated Deployments)
- **Strict Isolation (`ADR-04`):**
  1. **Queue Redis (`REDIS_QUEUE_URL`):** Dedicated to BullMQ (`attendance-sync`, `notifications-dispatch`, `report-exports`, `upload-processing`, `attachment-scan` + `-dlq`). Configured with `maxmemory-policy noeviction` and AOF persistence (`appendonly yes`).
  2. **Security Redis (`REDIS_SECURITY_URL`):** Dedicated to Lua rate-limit scripts, `(loginId, IP)` lockouts, `jti:deny:*`, and 60s RBAC permission cache. Configured with `maxmemory-policy noeviction`, fail-closed `enableOfflineQueue: false`, and AOF persistence.
- **Transport & Auth:** `REDIS_TLS_ENABLED=true` (`rediss://` required in production), dedicated Redis ACL users per deployment, Sentinel/Cluster failover.

### C. KMS / Secret Manager
- Never store production secrets in `.env` files or source control.
- Inject at runtime via KMS / Secrets Manager:
  - `AUTH_PEPPER_V<N>` (`>= 32` bytes, versioned for zero-downtime rehash-on-login rotation).
  - `JWT_PRIVATE_KEY_CURRENT` & `JWT_PUBLIC_KEYS_JSON` (`RS256` / `EdDSA` with `kid` rotation).
  - `COOKIE_SIGNING_SECRET`, `BANK_DEK_KEY_V1`, `BANK_HMAC_PEPPER_V1`.

### D. Private S3-Compatible Object Storage
- **Access Control:** `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` all enabled. Zero direct public bucket URLs.
- **Encryption:** Server-Side Encryption with KMS (`SSE-KMS` using `KMS_KEY_ID`).
- **Delivery:** Time-limited presigned GET/PUT URLs generated only after `authenticate -> requirePermission -> applyDataScope` + `attachment-scan` clean status verification.

---

## 2. Test Tier Separation

| Tier | Command | Target | Services Required |
|---|---|---|---|
| **Unit & Mocked Tests** | `npm test` | `tests/**/*.test.ts` (excludes `tests/integration/**`) | None (deterministic mocks) |
| **Local Integration** | `npm run test:integration` | `tests/integration/**/*.integration.test.ts` (`INTEGRATION_TARGET=local`) | Local MongoDB Replica Set (`rs0`) + isolated `redis-queue` (`6379`) & `redis-security` (`6380`) |
| **Staging / Atlas Integration** | `INTEGRATION_TARGET=staging INTEGRATION_REQUIRE_MONGO=true INTEGRATION_REQUIRE_REDIS=true npm run test:integration` | `tests/integration/**/*.integration.test.ts` | Provisioned Staging MongoDB Atlas Replica Set + Staging Redis HA |

- **Never report mocked or skipped tests as live integration passes.** Set `INTEGRATION_REQUIRE_MONGO=true` and `INTEGRATION_REQUIRE_REDIS=true` in CI/staging so unreachable services fail the build loudly.

---

## 3. Running Local Integration Tests

### Option A: Docker Compose (MongoDB Replica Set + Isolated Security & Queue Redis)
```bash
docker compose -f docker-compose.integration.yml up -d
npm run test:integration
docker compose -f docker-compose.integration.yml down -v
```

### Option B: Local Windows MongoDB 8.3 Replica Set (No Docker)
```powershell
.\scripts\init-local-mongo-rs.ps1 -Action start
# Initialize rs0 if first run, then:
npm run test:integration
.\scripts\init-local-mongo-rs.ps1 -Action stop
```

---

## 4. Secure One-Time Initial `CENTRAL_ADMIN` Bootstrap

No default administrator username or password is ever shipped or seeded. To provision the very first `CENTRAL_ADMIN` account (fails closed if any active `CENTRAL_ADMIN` already exists):

```powershell
Set-Location D:\PC\Blogs\pacs\backend
$env:ALLOW_INITIAL_ADMIN_BOOTSTRAP = 'true'
npm run bootstrap:admin
Remove-Item Env:ALLOW_INITIAL_ADMIN_BOOTSTRAP
```

- Prompts interactively for **Full Name**, **Login ID**, optional **Email**, **Password (hidden)**, and **Confirm Password (hidden)**.
- Rejects CLI arguments so passwords are never placed in shell history or process lists.
- Hashes using `Argon2id` (`m=65536`, `t=3`, `p=1`) + versioned pepper (`AUTH_PEPPER_V<N>`), seeds RBAC metadata idempotently, assigns strictly `CENTRAL_ADMIN` with `ALL` scope, and writes an immutable `INITIAL_ADMIN_BOOTSTRAPPED` audit entry.

---

## 5. R2 — Least-Privilege MongoDB Atlas Runtime Security (`bfms_pacs_runtime_role`)

The runtime backend must **never** authenticate with `readWriteAnyDatabase` or cluster-wide administration privileges. Provision a dedicated Atlas Custom Role scoped strictly to `bfms_pacs_dev` and assign it to a dedicated runtime database user separate from the temporary migration account (`Tero`).

### A. Collection-by-Collection Runtime Permission Matrix (`db: bfms_pacs_dev`)

| Collection | Minimum Runtime Privileges | Runtime Operations Grounded in `backend/src/` | Invariants & Notes |
|---|---|---|---|
| `audit_logs` | `find`, `insert` **ONLY** | `AuthAuditEvent.create` (`insert`), `AuthAuditEvent.find` (`find`) | **Strict SEC-02 invariant:** NEVER grant `update` or `remove`. Schema pre-hooks also block updates/deletes. |
| `sessions` | `find`, `insert`, `update`, `remove` | `Session.create`, `find`/`findOne`/`findById`, `updateOne`/`updateMany`/`findOneAndUpdate`, `Session.deleteOne({ _id: child._id })` rollback on error/race in `rotateSessionAtomic` | `remove` is required solely for orphan-child rollback in `rotateSessionAtomic`; TTL expiry (`expireAfterSeconds: 0`) runs server-side. |
| `users` | `find`, `update` | `findOne`, `updateOne`, `findOneAndUpdate`, `countDocuments` | Users are soft-deleted (`isDeleted: true`), never hard-deleted. Add `insert` only when a runtime user-creation endpoint is added; `bootstrapAdmin` uses the migration/admin user. |
| `password_reset_tokens` | `find`, `insert`, `update` | `create`, `findOne`, `updateMany`/`findOneAndUpdate` | No `remove` needed; TTL index handles expiry server-side. |
| `roles` | `find`, `insert`, `update` | `find`/`findOne`, `create`, `findOneAndUpdate` (`GET/POST/PATCH /api/v1/roles`) | Soft-delete only; never grant `remove`. |
| `permissions` | `find` | `find` (`GET /api/v1/permissions`, `authorize()`, `findByCodes()`) | `upsertPermission` is used only by `seedRbacMetadata` (bootstrap/migration). |
| `departments` | `find` | `findOne`, `find` | Read-only scope lookup at runtime. |
| `system_settings` | `find`, `insert`, `update` | `findOne`, `findOneAndUpdate`/`updateOne` with `upsert: true` (`bumpPolicyVersion`) | Triggered on `POST/PATCH /api/v1/roles` and `PATCH /api/v1/users/:id`. |

### B. Atlas Custom Role Definition (`bfms_pacs_runtime_role`)

In **MongoDB Atlas -> Database Access -> Custom Roles -> Add New Custom Role**, create `bfms_pacs_runtime_role` with **zero** cluster-wide or `anyDatabase` actions and **zero** `createIndex` / DDL actions:

```json
{
  "roleName": "bfms_pacs_runtime_role",
  "actions": [
    {
      "action": "FIND",
      "resources": [
        { "db": "bfms_pacs_dev", "collection": "audit_logs" },
        { "db": "bfms_pacs_dev", "collection": "sessions" },
        { "db": "bfms_pacs_dev", "collection": "users" },
        { "db": "bfms_pacs_dev", "collection": "password_reset_tokens" },
        { "db": "bfms_pacs_dev", "collection": "roles" },
        { "db": "bfms_pacs_dev", "collection": "permissions" },
        { "db": "bfms_pacs_dev", "collection": "departments" },
        { "db": "bfms_pacs_dev", "collection": "system_settings" }
      ]
    },
    {
      "action": "INSERT",
      "resources": [
        { "db": "bfms_pacs_dev", "collection": "audit_logs" },
        { "db": "bfms_pacs_dev", "collection": "sessions" },
        { "db": "bfms_pacs_dev", "collection": "password_reset_tokens" },
        { "db": "bfms_pacs_dev", "collection": "roles" },
        { "db": "bfms_pacs_dev", "collection": "system_settings" }
      ]
    },
    {
      "action": "UPDATE",
      "resources": [
        { "db": "bfms_pacs_dev", "collection": "sessions" },
        { "db": "bfms_pacs_dev", "collection": "users" },
        { "db": "bfms_pacs_dev", "collection": "password_reset_tokens" },
        { "db": "bfms_pacs_dev", "collection": "roles" },
        { "db": "bfms_pacs_dev", "collection": "system_settings" }
      ]
    },
    {
      "action": "REMOVE",
      "resources": [
        { "db": "bfms_pacs_dev", "collection": "sessions" }
      ]
    }
  ]
}
```

### C. Dedicated Runtime User Provisioning & `MONGODB_AUTO_INDEX=false`

1. **Disable Runtime Auto-Indexing (`MONGODB_AUTO_INDEX=false`):**
   - In `NODE_ENV=production`, `buildMongooseConnectOptions` automatically sets `autoIndex: false`.
   - In `NODE_ENV=development` (or staging), explicitly set `MONGODB_AUTO_INDEX=false` in `backend/.env` so Mongoose does not issue `createIndexes` DDL commands on startup under the least-privilege runtime account.
   - Run `syncIndexes()` explicitly during deployments/migrations using the separate migration/admin user.
2. **Create Dedicated Runtime Database User:**
   - In **Atlas -> Database Access -> Add New Database User**, create `bfms_pacs_runtime` (Password / SCRAM-SHA-256) with **only** the custom role `bfms_pacs_runtime_role@admin` (do NOT attach `readWriteAnyDatabase`, `atlasAdmin`, or `dbAdmin`).
3. **Update Local `backend/.env` Securely:**
   - Set `MONGODB_URI` to the `bfms_pacs_runtime` connection string (`cluster0.uuq1zx3.mongodb.net/bfms_pacs_dev`), keep `MONGODB_DATABASE_NAME=bfms_pacs_dev`, `MONGODB_EXPECTED_HOST=cluster0.uuq1zx3.mongodb.net`, and set `MONGODB_AUTO_INDEX=false`. Never commit `.env` or log connection URIs.
4. **Verify Runtime Least-Privilege Behavior:**
   - Confirm backend startup, `/health/ready`, and real auth login/refresh/logout succeed.
   - Confirm negative authorization check: attempting `audit_logs.updateOne(...)` or `audit_logs.deleteOne(...)` using the runtime user fails with MongoDB `Unauthorized`.
5. **Post-Verification Privilege Revocation (`Tero`):**
   - After verifying the runtime user works end-to-end, open **Atlas -> Database Access**, locate the temporary broad migration user (`Tero`), and **revoke `readWriteAnyDatabase`** (either delete `Tero` or remove its broad built-in roles so no permanent account retains `readWriteAnyDatabase`).

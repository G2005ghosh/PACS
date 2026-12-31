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

# Task 6 — Security Architecture

**Status:** Draft for Stakeholder Approval (Architecture specification only; no implementation started; MongoDB Atlas & Redis not yet provisioned)<br/>
**Standards Alignment:** SRS §5.1, §9 · OWASP Top 10 (2021) · OWASP ASVS Level 2 guidelines<br/>
**Calibration Note:** Concrete numeric parameters (Argon2id costs, JWT/refresh TTLs, cache TTLs, Redis thresholds, rate-limit windows) represent industry-standard defaults and are **subject to final calibration** prior to production sign-off.

---

## 1. Authentication, Password Security & Optional Future OIDC SSO (`TBD`)
- **Hashing Algorithm & Unique Salt (`Argon2id`):**
  - Algorithm: **`argon2id`** (memory-hard).
  - Industry-standard defaults *(subject to final calibration)*: `memoryCost: 65536` KiB (`64 MiB`), `timeCost: 3` iterations, `parallelism: 1`, `hashLength: 32` bytes, `saltLength: 16` bytes CSPRNG unique per password.
- **Separately Managed Pepper & Rotation:**
  - **Pepper Custody:** A `>= 32-byte` secret per version (`AUTH_PEPPER_V1`, `AUTH_PEPPER_CURRENT_VERSION`) loaded exclusively from KMS/secret manager, **never** stored in MongoDB, source control, or logs.
  - **Startup Fail-Fast Check:** Application boot **must** fail fast if `AUTH_PEPPER_V<current>` is missing or `< 32` bytes.
  - **Consistent Application:** Applied consistently (e.g., HMAC-SHA256 keyed with the active pepper or Argon2 `secret` input) before/during hashing.
  - **Versioning & Zero-Downtime Rotation:** Store `pepperVersion` (`Int32`, default `1`) on `users` alongside `passwordHash` and inside each `passwordHistory` entry (`[{ hash, pepperVersion, changedAt }]`, last 5 — `DB-02`). On login, verify using the pepper matching `user.pepperVersion`; if `user.pepperVersion < AUTH_PEPPER_CURRENT_VERSION`, transparently re-hash with a fresh 16-byte CSPRNG salt and `CURRENT_PEPPER_VERSION` and persist atomically (preserving `passwordHistory` integrity).
- **Password Policy (Configurable):** Minimum 10 characters (recommend 12+), mixed case + digit + symbol, deny common/compromised passwords, reject reuse of last 5 password hashes across all `pepperVersion`s (enforced via `users.passwordHistory` — `DB-02`).
- **Brute-Force Protection & Anti-Enumeration (`SEC-06`):** Redis-backed dual-key tracking on `(normalizedLoginId, clientIp)` and `clientIp` (5 failures → exponential delay / 15-minute temporary lock on `(loginId, IP)`, *subject to final calibration*). Unknown `loginId` attempts perform a dummy Argon2id verification and return uniform `401 AUTH_INVALID_CREDENTIALS` to prevent username enumeration.
- **Password Reset (`FR-077`):** Random 256-bit single-use token, SHA-256 hashed in `password_reset_tokens`, short TTL (30 min — *subject to final calibration*), revokes all existing user sessions (`tokenVersion++`) upon reset. Admin-initiated resets set `mustChangePassword: true`.
- **OAuth 2.0 / OpenID Connect (OIDC) — Optional / Future SSO Pattern (`[OPTIONAL FUTURE SSO — PROVIDER TBD]`):**
  - **Scope & Governance:** Strictly scoped as an **optional / future SSO integration pattern with provider details marked `TBD`** (zero invented provider names, client IDs, tenants, endpoints, or secrets). Disabled by default until stakeholder and IT approval.
  - **Protocol & PKCE:** Authorization Code Flow with **PKCE (`code_challenge_method=S256`)** using a 64-byte CSPRNG `code_verifier` stored server-side.
  - **`state` & `nonce`:** 256-bit CSPRNG `state` (stored in `HttpOnly`, `Secure`, `SameSite=Lax` cookie/Redis with short TTL `5–10 min` — *subject to final calibration*, constant-time verified on callback) and 256-bit CSPRNG `nonce` (session-bound and matched against ID token `nonce`).
  - **Callback & ID Token Validation (`GET /api/v1/auth/oidc/callback`):** Strict `redirect_uri` allowlist; back-channel code exchange over TLS; verify ID token signature against provider JWKS (`kid` lookup, reject `alg === 'none'` and symmetric downgrades); verify `iss`, `aud` (and `azp`), `exp`/`nbf` (`<= 60s` clock skew — *subject to final calibration*), and `nonce`.
  - **No JIT Privilege Elevation:** **JIT auto-provisioning is disabled by default.** Only pre-provisioned, admin-linked `ACTIVE` accounts in MongoDB may authenticate. OIDC claims **never** assign or elevate any of the **7 official SRS roles** or organizational data scopes.
  - **Failure & Fallback:** Provider outage returns `503`; invalid/reused `state` or `nonce` returns `403`; unlinked or deactivated users receive a generic `401`/`403` error + `audit_logs` entry; local Argon2id authentication remains active as fallback.

---

## 2. Session Management (`FR-085`, NFR-SEC-04)
- **Access Token (Asymmetric JWT + Key Rotation):**
  - **Signing Algorithm & Custody:** Asymmetric **`RS256`** or **`EdDSA` (`Ed25519`)** with a `kid` header. Private signing keys reside in KMS/secret manager; verification uses a JWKS / public-key map keyed by `kid` with a strict `algorithms` allowlist (`alg === 'none'` and symmetric algorithms rejected).
  - **Key Rotation:** Publish `kid_new` alongside `kid_old` for a grace overlap window of **`>= accessTokenTTL + clockSkew`** (`>= 20 min` — *subject to final calibration*) before retiring `kid_old` so active sessions are never abruptly broken.
  - **Required Claims:** `iss` (`bfms-pacs-api`), `aud` (`bfms-pacs-web`), `sub` (`userId`), `sid` (`sessionId`), `jti` (UUIDv4), `roleCode` (**informational UI display hint only — never trusted for authorization**), `tokenVersion`, `iat`, `nbf`, `exp` (clock skew tolerance `<= 30s` — *subject to final calibration*).
  - **Expiry & Storage:** **`15 min`** TTL (*subject to final calibration*), includes `tokenVersion` validated against `users.tokenVersion` (`DB-03`), held **only in React memory** (never `localStorage` or `sessionStorage`).
- **Refresh Token & Cookie Scoping:** Opaque 256-bit CSPRNG token (`8 hours` TTL bounded by inactivity timeout — *subject to final calibration*) stored in an `HttpOnly`, `Secure`, `SameSite=Strict`, **`Path=/api/v1/auth`** cookie (scoped to `/api/v1/auth` so both `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout` receive the cookie even when the 15m access token is expired, while excluding all non-auth `/api/v1/*` routes). Stored SHA-256 hashed in MongoDB `sessions` with `tokenFamilyId`.
- **Token Rotation & Reuse Detection:** Every refresh rotates the token atomically. Replaying an old/rotated refresh token immediately revokes the entire `tokenFamilyId`, increments `users.tokenVersion`, clears cookies, and logs a `HIGH` security event in `audit_logs`.
- **Configurable Inactivity Timeout:** `sessions.lastActivityAt` checked on every refresh/sensitive call against `system_settings["session.inactivityTimeoutMinutes"]` (default **`30 min`** — *subject to final calibration*, configurable by Central Admin).
- **Logout & Revocation:**
  - **Single-Session Logout (`POST /api/v1/auth/logout`):** Immediate server-side `sessions.revokedAt = now()` in MongoDB, clears refresh cookie, and optionally writes `jti:deny:<jti>` to Redis with TTL equal to the remaining access token lifetime (`<= 15 min`) as a fast-path optimization.
  - **Authoritative Revocation & Redis Outage Behaviour:** Redis `jti:deny:<jti>` is **never** the sole revocation check. Every protected request executes `checkSessionActive` and `checkTokenVersion` against **MongoDB** (verifying `sessions.revokedAt === null`, `sessions.expiresAt > now()`, `sessions.lastActivityAt` within inactivity timeout, `users.status === 'ACTIVE'`, and `users.tokenVersion === jwt.tokenVersion`). If Redis is unavailable, `jti:deny:<jti>` falls back directly to authoritative MongoDB `sessions` + `users` verification; if MongoDB is unavailable or the session is revoked/missing, the request **fails closed** (`401 AUTH_SESSION_EXPIRED` / `503`) and **never silently accepts a revoked session**.
  - **All-Session / Administrative Revocation:** Password reset/change, account deactivation, role/scope modification, or "logout all sessions" revokes all `sessions`, increments `users.tokenVersion++`, and synchronously invalidates any Redis authorization cache. Users can view and revoke their own active sessions; Central Admin can force-logout any user.
- **CSRF Protection (`SEC-05`):** `SameSite=Strict` cookies + double-submit CSRF (`X-CSRF-Token` constant-time match + `Origin`/`Referer` allowlist) on cookie-authenticated state-changing endpoints.

---

## 3. Two-Layer RBAC & Data-Level Authorization

Every protected Express route enforces this mandatory middleware chain:
```
requestId -> helmet -> cors -> rateLimit -> authenticate -> checkSessionActive -> checkTokenVersion -> requirePermission(perm) -> applyDataScope(model) -> validateInput(zod) -> controller -> service (TX) -> auditLog
```

**Never Trust JWT Claims Alone:**
- The backend **never** trusts JWT `roles`, `roleCode`, `permissions`, or `scope` claims for authorization decisions.
- `checkTokenVersion`, `requirePermission`, and `applyDataScope` always resolve the authoritative `status`, `tokenVersion`, role permissions, per-user `allowPermissions`/`denyPermissions` overrides, and `scope` from **MongoDB** (with an optional bounded Redis cache, e.g., `60s` TTL — *subject to final calibration*, synchronously invalidated on any user, role, scope, password, or status update; on cache miss or Redis outage, authorization fails safe by querying MongoDB directly).

**Preventing Horizontal & Vertical Privilege Escalation (IDOR / BOLA):**
1. Never trust `districtId`, `societyId`, `pacsId`, `userId`, or `role` from request body/query for authorization.
2. For list queries: merge `req.scopeFilter` **last** using `$and` so user filters can only *narrow*, never *expand*, scope.
3. For single-record `GET/PATCH/DELETE /:id`: fetch using `{ _id: id, ...req.scopeFilter }`. If not found, return `404` (or `403` with audit event if cross-scope attempt is detected).
4. Cross-reference validation on writes: e.g., when creating a Complaint or Bank Account, verify `pacs.societyId === societyId` and `pacs.districtId === districtId`, and `ownerType`-to-scope consistency (`PRM-04`).
5. **Fail-Closed Scope Enforcement (`PRM-03`):** If a `CUSTOM` or `COURSE_ONLY` scope has empty/missing allow-list arrays, middleware **must** reject with `403 SCOPE_EMPTY_DENIED` (or query `{ _id: { $in: [] } }`), never `{}`.
6. **File Movement Dual-Scope (`PRM-01`):** Access checks evaluate origin scope, current holder/department, pending receiver, and `participantUserIds` so forwarded files remain visible to authorized receivers across jurisdictions.

---

## 4. Input Validation, Injection & File Upload Safety
- **Schema Validation:** Strict **Zod** schemas on `req.body`, `req.query`, and `req.params` (strip unknown fields — prevents mass assignment).
- **NoSQL Injection Prevention:** Reject keys starting with `$` or containing `.` in request bodies/queries; cast all IDs via strict `ObjectId` validator; never build dynamic `$where` or raw regex from unsanitized input (escape regex metacharacters).
- **Excel/CSV Upload Safety (`FR-001`–`FR-002`):**
  - Strict extension + MIME + magic-byte validation.
  - Size limits & row-count caps (configurable).
  - Never save files with user-supplied filenames or inside public web root; generate UUID `storageKey`.
  - Stream/parse inside sandboxed parser with disabled external entity/macro execution.
  - Malware/antivirus scan hook (`scanStatus: PENDING -> CLEAN/INFECTED`) before download allowed.
- **Secure Attachment Download Gate (`SEC-03`):** `GET /api/v1/attachments/:id/download` **must** (1) reject downloads when `scanStatus !== 'CLEAN'`, (2) re-verify user permission and jurisdiction against the linked parent record (`module` + `recordId`), and (3) serve responses with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` to prevent stored XSS (e.g., SVG/HTML uploads).
- **CSV/Excel Formula Injection Prevention & Export Redaction (`FR-032`, `FR-079`, `SEC-04`):** Neutralize exported cell values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing a single quote `'`. All sync and async exports **must** use explicit allow-listed field projections and **must never** include `accountNumberEncrypted`, plaintext bank account numbers, `passwordHash`, `passwordHistory`, `tokenHash`, or internal secrets.
- **XSS Prevention:** React escapes output by default; avoid `dangerouslySetInnerHTML`; strict Content Security Policy (CSP) via `helmet`.

---

## 5. Sensitive Bank Information Protection (SRS §3.8, §5.1 — `SEC-01`)
1. **Encryption at Rest (Application-Layer AES-256-GCM):**
   - Generate a **unique 12-byte CSPRNG `iv`** for every encryption operation (never reuse an IV with the same key).
   - Bind **AAD (Additional Authenticated Data)** containing `{ recordId, ownerType, pacsId | societyId }` so ciphertext cannot be swapped between records without authentication tag failure.
   - Store `{ ciphertext, iv, authTag (16-byte), keyVersion }` with Data Encryption Keys (DEKs) loaded from KMS/secret manager.
   - **Startup Fail-Fast Check:** Server refuses to boot if encryption keys or HMAC pepper are missing or below minimum entropy.
2. **Key Rotation & Backup Key Custody:**
   - **Rotation:** New writes encrypt with `currentKeyVersion`; decryptors support previous active `keyVersion`s while a controlled background migration re-encrypts older rows. Support dual-read transition when rotating the HMAC blind-index pepper.
   - **Separate Backup Key Custody:** Store KMS/encryption keys **separately** from MongoDB Atlas backups/snapshots so encrypted bank account data remains recoverable after disaster recovery.
3. **Search & Duplicate Detection Without Plaintext:** Store **HMAC-SHA256** blind index (`accountNumberHash`) with a separate pepper secret so uniqueness checks and exact searches work without decrypting records.
4. **Masked Display by Default:** API serializers **always** return `accountNumberMasked` (e.g., `XXXX-XXXX-4821`) and **never** include `accountNumberEncrypted` or plaintext.
5. **Controlled Audited Reveal:** Dedicated endpoint `POST /api/v1/bank-accounts/:id/reveal` requires explicit `bank_accounts:reveal_sensitive` permission (pending `UQ-10`), non-empty `reason`, rate limit, `Cache-Control: no-store`, and writes an immutable `audit_logs` entry (without logging the plaintext account number).
6. **Log Redaction:** Pino/Winston logger redacts `password`, `authorization`, `cookie`, `accountNumber`, `token`, `secret`, `apiKey` automatically.

---

## 6. Tamper-Evident Audit Logging (SRS §9)
- Captures: `actorUserId`, `actorLoginId`, `actorRole`, `action`, `module`, `recordRef`, `recordId`, scope IDs, redacted `previousValue`, redacted `updatedValue`, `outcome` (`SUCCESS|DENIED|FAILED`), `reason`, `ipAddress`, `userAgent`, `requestId`, `createdAt`.
- **Mandatory Audited Events:** Login/logout/lockout, password reset, user create/edit/deactivate (incl. handover override), role/permission changes, data upload/re-upload, complaint assignment/escalation/closure, solution verify/reject, PACS/bank status verification, bank account reveal/edit, asset transfer/privileged disposal (`assets:dispose` + mandatory reason — `CNF-04`), file forward/acknowledge/return/approval/close, external API sync/retry, system config changes, audit log exports.
- **Immutability (`SEC-02`):** No `UPDATE`/`DELETE` routes exist in the app. On MongoDB Atlas, assign the application DB user a **custom least-privilege role** granting **`find` + `insert` ONLY** (explicitly denying `update`, `remove`, and `dropCollection`) on `audit_logs`, `complaint_history`, `asset_movements`, and `file_movements`, while granting normal CRUD on operational collections.

---

## 7. Infrastructure, Transport, Redis Security, Backup & Security Testing
- **Transport:** HTTPS only (TLS 1.2/1.3), HSTS enabled, strict CORS allowlist (no wildcard `*` with credentials).
- **Database Network Isolation:** MongoDB Atlas IP allowlist / VPC peering, least-privilege DB user, TLS connection string in secret manager (MongoDB Atlas is planned/not yet provisioned).
- **Redis Security Controls (Planned — Not Yet Provisioned):**
  - **Transport & Auth:** Enforce TLS 1.2/1.3 (`rediss://`) and Redis ACLs (`AUTH` with dedicated least-privilege users scoped by command category and key prefix).
  - **Network & Command Hardening:** Private VPC/subnet isolation only (zero public internet exposure); disable/rename dangerous administrative commands (`FLUSHALL`, `FLUSHDB`, `CONFIG`, `DEBUG`, `KEYS`).
  - **Workload & Eviction Isolation (BullMQ vs. Security/Rate-Limiting):** Isolate **BullMQ queue workloads** (`REDIS_QUEUE_URL`) from **authentication, distributed rate-limiting, `jti` denylist, and cache keys** (`REDIS_SECURITY_URL`) via separate Redis instances or dedicated logical isolation. BullMQ **MUST** use `maxmemory-policy noeviction` so queued jobs and locks are never silently dropped; security rate-limit counters (`rl:*`) and `jti:deny:*` keys use explicit TTLs and must never be evicted by BullMQ queue growth (`75%` warn / `85%` critical memory alerts — *subject to final calibration*).
  - **Zero Sensitive Secrets / PII in Redis:** Never store plaintext passwords, refresh tokens, JWT private keys, raw PII dumps, or plaintext/encrypted bank account numbers in Redis keys or BullMQ job payloads (store opaque IDs/hashes only).
- **Backups & DR (SRS §5.3):** Automated daily Atlas snapshots + point-in-time recovery (M10+), versioned private object storage for attachments, quarterly documented restore drill.
- **Pre-Production Security Testing Checklist (NFR-SEC-07):**
  - Dependency vulnerability scan (`npm audit` / Snyk / Dependabot).
  - Static analysis (ESLint security rules / Semgrep).
  - Automated RBAC, auth, Redis rate-limit, and BullMQ negative test suite (see §9 below).
  - OWASP ZAP baseline/full scan on staging environment.
  - Penetration test sign-off prior to production go-live.


---

## 8. Pre-Coding Security Specifications (`SEC-05` through `SEC-11`)

### `SEC-05` — Double-Submit CSRF Protection
1. **Security Objective:** Prevent cross-site request forgery on cookie-authenticated endpoints.
2. **Threat / Risk:** Malicious third-party sites triggering `POST /auth/refresh`, `POST /auth/logout`, or auth state mutations using ambient `HttpOnly` refresh cookies.
3. **Exact Implementation Rules:** `GET /api/v1/auth/csrf` sets a 256-bit CSPRNG `csrf_token` cookie (`SameSite=Strict`, `Secure`, `Path=/`) and returns `{ csrfToken }`. All cookie-authenticated state-changing endpoints (`POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password/reset`) must compare `req.headers['x-csrf-token']` against `req.cookies.csrf_token` using constant-time `crypto.timingSafeEqual` AND verify `Origin`/`Referer` against the configured frontend origin allowlist. **OIDC Callback Clarification:** When the optional future OIDC SSO pattern (`TBD`) is enabled, `GET /api/v1/auth/oidc/callback` is a top-level IdP browser redirect and relies on OIDC `state` (`SameSite=Lax` cookie, constant-time verified) + `nonce` + PKCE (`S256`) rather than an `X-CSRF-Token` header.
4. **Validation Requirements:** Reject missing, malformed, or mismatched `X-CSRF-Token` headers or untrusted `Origin` headers (and reject missing/mismatched `state`/`nonce`/`code_verifier` on OIDC callbacks).
5. **Error Handling:** Return `403` `{ code: "CSRF_INVALID" }` (or `403 OIDC_STATE_INVALID` on OIDC callback mismatch).
6. **Audit Requirements:** Log `CSRF_VALIDATION_FAILED` in `audit_logs` with `outcome: "DENIED"`, `requestId`, and `ipAddress` (never log token values).
7. **Positive Tests:** Bootstrap via `GET /auth/csrf` → echo `X-CSRF-Token` on `POST /auth/refresh` and `POST /auth/logout` succeeds (`200`).
8. **Negative Tests:** Missing header, tampered token, or cross-origin `Origin: https://evil.example` rejected (`403 CSRF_INVALID`); OIDC callback with tampered/reused `state` rejected (`403`).
9. **Acceptance Criteria:** 100% of cookie-authenticated mutating endpoints fail closed without a matching constant-time CSRF token and valid origin, and OIDC callbacks fail closed without valid `state` + `nonce` + PKCE `S256`.

### `SEC-06` — Dual-Key Login Brute-Force & Lockout DoS Protection
1. **Security Objective:** Block credential stuffing and brute-force attacks without allowing an attacker to permanently lock out `CENTRAL_ADMIN` by username alone.
2. **Threat / Risk:** Account enumeration, password guessing, or targeted lockout DoS against administrative accounts.
3. **Exact Implementation Rules:** Track failed attempts in Redis using atomic counters keyed by `(normalizedLoginId, clientIp)` AND independently by `clientIp`. After `5` consecutive failures on `(loginId, IP)` *(threshold subject to final calibration)*, enforce a `15-minute` block *(duration subject to final calibration)* **scoped to that `(loginId, IP)` pair** with progressive delay. If `20+` distributed failures *(threshold subject to final calibration)* hit one `loginId` across distinct IPs, emit a `HIGH` security alert to `CENTRAL_ADMIN` without bricking the account globally. Perform dummy Argon2id verification on unknown `loginId`s.
4. **Validation Requirements:** Normalize `loginId` (`trim().toLowerCase()`); require non-empty `loginId` and `password` via Zod.
5. **Error Handling:** Always return uniform `401 AUTH_INVALID_CREDENTIALS` on bad password/unknown user; return `429 RATE_LIMITED` / `423 ACCOUNT_LOCKED` with `Retry-After` only on threshold breach.
6. **Audit Requirements:** Log `LOGIN_FAILED` and `ACCOUNT_LOCKED` (`outcome: "DENIED"`) without storing plaintext passwords or hashes.
7. **Positive Tests:** Valid credentials from non-locked IP succeed (`200`); counters reset on success.
8. **Negative Tests:** 5 failures from IP-A lock `(loginId, IP-A)` (`423`/`429`), while valid login for `admin.demo` from trusted IP-B still succeeds; unknown `loginId` returns identical `401` timing.
9. **Acceptance Criteria:** Zero username enumeration leaks and zero single-IP DoS lockouts of global admin accounts.

### `SEC-07` — Sensitive Bank Data Protection, Reveal Controls & MFA Policy
1. **Security Objective:** Protect financial account numbers at rest, in transit, in logs, and during authorized unmasking.
2. **Threat / Risk:** Plaintext account leakage via DB dump, API over-sharing, exports, or unauthorized insider viewing.
3. **Exact Implementation Rules:** Encrypt using `SEC-01` (AES-256-GCM + unique 12-byte CSPRNG `iv` + AAD `{ recordId, ownerType, pacsId|societyId }` + `keyVersion`) + HMAC-SHA256 blind index (`accountNumberHash`) with startup entropy check. Default projections return `accountNumberMasked` only. `POST /api/v1/bank-accounts/:id/reveal` requires `bank_accounts:reveal_sensitive` (restricted to `CENTRAL_ADMIN` until `UQ-10` approves otherwise), mandatory non-empty `reason` (>=10 chars), step-up MFA verification (pending `UQ-10` policy), `Cache-Control: no-store`, and dual-scope verification.
4. **Validation Requirements:** Zod validates `reason` length and `ObjectId`; `$jsonSchema` (`PRM-04`) enforces non-null `pacsId`/`societyId`.
5. **Error Handling:** `403 FORBIDDEN` if unauthorized or MFA missing; `400 VALIDATION_ERROR` if reason omitted; `429` if reveal rate exceeded.
6. **Audit Requirements:** Write immutable `audit_logs` + `bank_account_history` entries (`action: "BANK_ACCOUNT_REVEALED"`, `reason`, `requestId`) **without** logging plaintext account digits.
7. **Positive Tests:** Authorized admin with valid MFA + reason receives plaintext once with `Cache-Control: no-store` and audit trail entry.
8. **Negative Tests:** `PACS_USER`, `DISTRICT_USER`, or `CENTRAL_ADMIN` without `reason` or cross-scope `id` receives `403`/`400`.
9. **Acceptance Criteria:** Zero plaintext or encrypted ciphertext fields appear in list APIs, exports, or logs.

### `SEC-08` — File Upload Validation & ZIP-Bomb Protection
1. **Security Objective:** Prevent malware, stored XSS, XXE, path traversal, and denial-of-service via uploaded `.xlsx`/`.csv` or attachments.
2. **Threat / Risk:** ZIP bombs expanding gigabytes in memory, macro/XXE payloads, MIME spoofing, or direct web-root execution.
3. **Exact Implementation Rules:** Validate extension (`.xlsx`, `.xls`, `.csv`, `.pdf`, `.png`, `.jpg`), MIME type, AND magic bytes (`PK\x03\x04` for `.xlsx`). Enforce configurable caps: max compressed size `10 MB`, max uncompressed ZIP size `50 MB`, max compression ratio `100:1`, max archive entries `100`, max parsed rows `50,000`, worker parse timeout `30s`, macros & XXE disabled. Store outside web root / private S3 (`ADR-03`) under UUID `storageKey` with SHA-256 hash and `scanStatus: PENDING → CLEAN | INFECTED`; enforce `SEC-03` download gate.
4. **Validation Requirements:** Reject mismatched magic bytes, ratio > `100:1`, or oversized streams before full extraction.
5. **Error Handling:** `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`, `422 VALIDATION_ERROR`, `423 LOCKED_SCAN_PENDING` on download before `CLEAN`.
6. **Audit Requirements:** Log upload creation, validation summary, malware detection (`INFECTED`), and authorized attachment downloads.
7. **Positive Tests:** Valid `.xlsx` under limits parses in worker, transitions `PENDING → CLEAN`, and downloads via `GET /attachments/:id/download`.
8. **Negative Tests:** Spoofed `.exe` renamed `.xlsx`, ZIP bomb (`>100:1` ratio), XXE payload, or download while `PENDING`/`INFECTED` all fail closed (`415`/`422`/`423`).
9. **Acceptance Criteria:** Worker memory/CPU bounded; zero unverified files downloadable.

### `SEC-09` — Redis-Backed Distributed API Rate Limiting
1. **Security Objective:** Protect authentication, password reset, OTP/step-up MFA, sensitive reveals/mutations, uploads, exports, and general APIs against abuse and resource exhaustion across multiple Node.js instances.
2. **Threat / Risk:** Automated scraping, credential stuffing, OTP/token brute-forcing, export flooding, or single-node in-memory limiter bypass across horizontally scaled workers.
3. **Exact Implementation Rules:** Configure **topology-specific trusted proxy settings** (`TRUST_PROXY` set to the exact verified reverse-proxy hop count or trusted proxy CIDR/subnet allowlist, e.g. `1` behind a single TLS ALB/Nginx, `2` behind CDN+ALB, or `false` with no proxy — **never `trust proxy: true`**) and extract client IP strictly via Express `req.ip` (normalizing IPv4-mapped IPv6, never reading raw `X-Forwarded-For` headers directly). Enforce **Redis-backed distributed rate limiting** using atomic Lua sliding-window / counter scripts (Redis planned — not yet provisioned). All thresholds below are **subject to final calibration**:
   - `POST /api/v1/auth/login`: `10 req / 15 min` per `(IP, loginId)` AND `30 req / 15 min` per `IP`
   - `POST /api/v1/auth/forgot-password`: `5 req / 1 hr` per `(IP, loginId)` AND `15 req / 1 hr` per `IP`
   - `POST /api/v1/auth/password/reset`: `5 req / 1 hr` per `IP` (and/or `tokenHash` prefix, since the endpoint receives a single-use reset token rather than `loginId`)
   - OTP / Step-up MFA endpoints (when enabled per `UQ-10`): `5 req / 15 min` per `(userId | challengeId | loginId, action)` AND `15 req / 15 min` per `IP`
   - `POST /api/v1/auth/refresh`: `30 req / 15 min` per `sessionId / IP`
   - Sensitive endpoints (`POST /api/v1/bank-accounts/:id/reveal`, `PATCH /api/v1/users/:id/status`, `PATCH /api/v1/roles/:id`, `PATCH /api/v1/masters/pacs/:id/status`, `POST /api/v1/assets/:id/dispose`): `10 req / 15 min` per `userId`
   - Upload / Export endpoints (`POST /api/v1/uploads`, `POST /api/v1/uploads/:id/reupload`, `POST /api/v1/reports/export`): `10 req / 15 min` per `userId`
   - Global `/api/v1/*`: `120 req / 1 min` per `userId` (authenticated) / `60 req / 1 min` per `IP` (unauthenticated)
   - **Standard Headers:** Emit `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` on `429 RATE_LIMITED`.
   - **Redis Outage Fallback (Endpoint-Specific — Prevents Distributed Login Bypass):**
     - **High-Risk Security Endpoints — Strictly Fail-Closed (`503 SERVICE_UNAVAILABLE` + `Retry-After`):** `POST /api/v1/auth/login`, `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/password/reset`, OTP/step-up MFA endpoints, `POST /api/v1/bank-accounts/:id/reveal`, and sensitive admin mutations (`users/:id/status`, `roles/:id`, `masters/pacs/:id/status`, `assets/:id/dispose`) **MUST fail closed (`503`)** on Redis outage. *Why per-instance in-memory emergency limiting is unsafe here:* in horizontally scaled deployments, requests round-robin across `N` API instances, multiplying allowed attempts by `N` (`N × limit`), wiping state on restart, and bypassing distributed `(loginId, IP)` brute-force protection.
     - **General Non-Sensitive Read APIs (`GET`):** Fall back to a strict bounded per-instance in-memory limiter (e.g., `30 req / 1 min` — *subject to final calibration*) while emitting a `CRITICAL` `REDIS_LIMITER_FALLBACK` operational alert; authoritative JWT + MongoDB `checkSessionActive` + RBAC + data-scope checks remain enforced.
4. **Validation Requirements:** Validate `TRUST_PROXY` topology config at boot so `X-Forwarded-For` cannot be spoofed; normalize `req.ip` and sanitize rate-limit key components.
5. **Error Handling:** `429 RATE_LIMITED` with standard `RateLimit-*` and `Retry-After` headers, or `503 SERVICE_UNAVAILABLE` when high-risk security endpoints fail closed during a Redis outage.
6. **Audit Requirements:** Emit `RATE_LIMIT_EXCEEDED` security event on auth/reset/OTP/reveal bursts and `REDIS_LIMITER_FALLBACK` on outage.
7. **Positive Tests:** Normal operational burst below threshold across two API instances succeeds (`200`) with accurate `RateLimit-Remaining` headers.
8. **Negative Tests:** Exceeding any tier across distributed API instances returns `429` with `Retry-After`; simulated Redis outage never leaves auth/reset/OTP/reveal unthrottled.
9. **Acceptance Criteria:** All endpoint tiers enforce atomic shared counters in Redis, emit standard rate-limit headers, and fail safely during Redis outages.

### `SEC-10` — User Creation, Password Setup & Account Activation
1. **Security Objective:** Eliminate shared/hardcoded initial passwords when admins provision new accounts.
2. **Threat / Risk:** Leaked default passwords (`Admin@123`) or unrevoked sessions after admin password resets.
3. **Exact Implementation Rules:** Admin creates user with `status: ACTIVE` and **no reusable password**; backend issues a single-use 256-bit setup token (SHA-256 hashed in `password_reset_tokens` with `DB-10` forensic metadata, TTL `24h`) sent via approved Email/SMS (`UQ-09`) or shown **once** in a copy-once admin modal fallback. First-time setup enforces complexity + `passwordHistory` (`DB-02`). Admin password reset increments `tokenVersion++` (`DB-03`), revokes `sessions`, and sets `mustChangePassword: true`.
4. **Validation Requirements:** Enforce 10+ chars (mixed case, digit, symbol) and reject last-5 password reuse.
5. **Error Handling:** Expired/reused token returns `400 AUTH_TOKEN_INVALID_OR_EXPIRED`.
6. **Audit Requirements:** Log `USER_CREATED`, `SETUP_LINK_ISSUED`, `PASSWORD_SET`, and `ADMIN_PASSWORD_RESET` without logging tokens or passwords.
7. **Positive Tests:** New user activates via single-use link, sets compliant password, and logs in (`200`).
8. **Negative Tests:** Reusing setup token, expired token (>24h), or weak/reused password rejected (`400`/`422`).
9. **Acceptance Criteria:** Zero hardcoded or shared initial passwords exist anywhere in code or seeds.

### `SEC-11` — API Log & External Payload Sanitization
1. **Security Objective:** Prevent upstream API credentials, tokens, or raw HTML/stack traces from leaking into `api_logs` or `attendance.rawPayload`.
2. **Threat / Risk:** External Attendance (`UQ-07`), Bank (`UQ-08`), or Email/SMS (`UQ-09`) errors echoing `Authorization` headers, API keys, or PII into MongoDB logs.
3. **Exact Implementation Rules:** Pass all outbound request summaries and inbound error/payload snapshots through a strict allowlist sanitizer before writing `api_logs` or `attendance`: strip `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, `password`, `token`, `secret`, `accountNumber`; strip stack traces/raw HTML; truncate `errorMessage` to `1000` chars; store structured error code, HTTP status, `requestId`, and record counts only.
4. **Validation Requirements:** Reject/scrub non-plain-object keys starting with `$` or containing `.`.
5. **Error Handling:** Upstream failures map to internal `502`/`503` or retryable job states without returning raw upstream bodies to browser clients.
6. **Audit Requirements:** Log failed external syncs and manual retries in `api_logs` + `audit_logs`.
7. **Positive Tests:** Successful Attendance/Bank sync logs sanitized counts and `requestId`.
8. **Negative Tests:** Simulated upstream 500 echoing `Bearer sk_live_secret` + HTML stack trace stores `[REDACTED]` and truncated message in `api_logs`.
9. **Acceptance Criteria:** Automated redaction tests verify zero secrets, cookies, or stack traces persist in `api_logs` or `attendance.rawPayload`.

---

## 9. Security & Integration Test Specifications (Pre-Coding Verification Matrix)

The following positive and negative integration test specifications govern future backend verification (`DEV-02` in Doc 07) once stakeholder approvals are complete and infrastructure is provisioned:

| Domain | Positive Test Cases | Negative / Security Test Cases |
|---|---|---|
| **1. Argon2id + Salt + Pepper** | • Valid password hashes with `argon2id` (`65536` KiB, `t=3`, `p=1`, `16B` unique salt) and `AUTH_PEPPER_CURRENT_VERSION` (`pepperVersion` saved on `users` & `passwordHistory`).<br>• Legacy `pepperVersion: 1` user logs in while `CURRENT_PEPPER_VERSION=2`: dual-verify succeeds and transparently re-hashes to `pepperVersion: 2`. | • Startup fails fast when active `AUTH_PEPPER_V<n>` is missing or `< 32` bytes.<br>• Password reuse among last 5 `passwordHistory` entries rejected across different `pepperVersion`s (`422`).<br>• Unknown `loginId` runs dummy Argon2id verify and returns uniform `401 AUTH_INVALID_CREDENTIALS` without enumeration leak. |
| **2. OAuth 2.0 / OIDC (`TBD` Optional SSO)** | • When explicitly enabled & configured, `GET /auth/oidc/login` + `GET /auth/oidc/callback` completes PKCE (`S256`) + `state` (`SameSite=Lax`) + `nonce` + JWKS verification for an admin-linked `ACTIVE` user and issues session cookies/JWT. | • Disabled by default returns `404`/`501` until stakeholder/IT approval.<br>• PKCE `code_verifier` mismatch, missing/reused `state`, or `nonce` mismatch returns `403`.<br>• ID token with `alg: "none"`, invalid `iss`/`aud`/`azp`, or expired `exp` rejected.<br>• Unlinked or `DEACTIVATED` user cannot JIT-provision or elevate SRS roles/scopes (`401`/`403` + `audit_logs` event). |
| **3. JWT Lifecycle & Key Rotation** | • `RS256` / `EdDSA` token signed with `kid_new` verifies via JWKS/public-key map with valid `iss`, `aud`, `sub`, `sid`, `jti`, `tokenVersion`.<br>• During `kid` rotation overlap (`>= 20 min`), tokens signed by both `kid_old` and `kid_new` succeed. | • Tokens with `alg: "none"`, HS256 downgrade, wrong `iss`/`aud`, unknown `kid`, or expired `exp` rejected (`401`).<br>• `users.tokenVersion++` or Redis `jti:deny:<jti>` immediately rejects an otherwise unexpired access token (`401`). |
| **4. Refresh Rotation, Logout & CSRF (`SEC-05`)** | • `POST /auth/refresh` (with `Path=/api/v1/auth` cookie + `X-CSRF-Token`) rotates refresh token and issues new access JWT.<br>• Single-session `POST /auth/logout` revokes `sessions` row + writes `jti:deny:<jti>`; logout-all revokes all sessions and bumps `tokenVersion`. | • Replaying an already-rotated refresh token revokes the entire `tokenFamilyId`, increments `users.tokenVersion`, clears cookies, and writes `HIGH` `audit_logs` entry.<br>• Missing/tampered `X-CSRF-Token` or untrusted `Origin` returns `403 CSRF_INVALID`.<br>• Non-auth `/api/v1/*` routes never receive the `/api/v1/auth` refresh cookie. |
| **5. Redis Rate Limiting & Outage (`SEC-06`, `SEC-09`)** | • Requests below tier limits across 2+ API instances share atomic Redis counters and return accurate `RateLimit-*` headers.<br>• Successful login resets `(loginId, IP)` failure counter. | • Requests exceeding any of the 8 tiers (incl. `POST /auth/password/reset` and OTP/step-up MFA) return `429 RATE_LIMITED` + `Retry-After`.<br>• Spoofed `X-Forwarded-For` from untrusted client is ignored under `TRUST_PROXY` config.<br>• Simulated Redis outage fails closed (`503`) on login/reset/OTP/reveal without allowing multi-instance brute-force bypass, while general read APIs use bounded fallback. |
| **6. BullMQ + Redis Queue Reliability** | • Transient `5xx`/network error retries with exponential backoff + jitter (`attempts: 5`) and succeeds on recovery.<br>• Deterministic `jobId` (`export:<reportJobId>`) deduplicates duplicate triggers; Redis `SET NX PX` lock prevents overlapping `attendance-sync` runs.<br>• `SIGTERM` drains active worker jobs cleanly (`30s` timeout). | • Permanent `4xx` / validation error wrapped in `UnrecoverableError` skips retries.<br>• Exhausted job moves to DLQ, logs `HIGH` `audit_logs` alert, and replays idempotently.<br>• Automated payload inspection verifies zero plaintext passwords, tokens, raw PII, or bank account numbers in Redis job payloads. |
| **7. Backend-Enforced RBAC & Data Scopes** | • Authoritative MongoDB lookup (or synced-invalidated Redis `60s` cache) allows authorized in-scope actions (`authenticate -> checkTokenVersion -> checkSessionActive -> requirePermission -> applyDataScope`). | • Forged/stale JWT `roleCode`, `permissions`, or `scope` claims are ignored.<br>• Deactivated, locked, or demoted user is blocked immediately on next request.<br>• Cross-scope IDOR (District A → District B, PACS A → PACS B, Society A → Society B), `ECOURSE_USER` → operational APIs, and empty `CUSTOM`/`COURSE_ONLY` arrays all return `403`. |

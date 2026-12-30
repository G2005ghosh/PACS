# Task 6 — Security Architecture

**Status:** Draft for Stakeholder Approval (No implementation started)  
**Standards Alignment:** SRS §5.1, §9 · OWASP Top 10 (2021) · OWASP ASVS Level 2 guidelines

---

## 1. Authentication & Password Security
- **Hashing Algorithm:** **Argon2id** (memory-hard; recommended parameters: `memoryCost: 65536` KB, `timeCost: 3`, `parallelism: 1`).
- **Password Policy (Configurable):** Minimum 10 characters (recommend 12+), mixed case + digit + symbol, deny common/compromised passwords, reject reuse of last 5 password hashes (enforced via `users.passwordHistory` — `DB-02`).
- **Brute-Force Protection:** Per-`loginId` and per-IP rate limiting (e.g., 5 failures → exponential delay / 15-minute temporary lock). Generic error message (`"Invalid credentials"`) to prevent username enumeration.
- **Password Reset (`FR-077`):** Random 256-bit single-use token, SHA-256 hashed in `password_reset_tokens`, short TTL (30 min), revokes all existing user sessions upon reset. Admin-initiated resets set `mustChangePassword: true`.

---

## 2. Session Management (`FR-085`, NFR-SEC-04)
- **Access Token:** JWT (HS256/RS256 via environment secret/key pair), `exp: 15m`, includes `tokenVersion` validated against `users.tokenVersion` (`DB-03`) for instant revocation, held **only in React memory** (never `localStorage` or `sessionStorage`).
- **Refresh Token:** Opaque 256-bit CSPRNG token stored in `HttpOnly`, `Secure`, `SameSite=Strict` cookie scoped to `/api/v1/auth/refresh`. Stored SHA-256 hashed in MongoDB `sessions`.
- **Token Rotation & Reuse Detection:** Every refresh rotates the token. Replaying an old refresh token invalidates the entire `tokenFamilyId` and logs a security event in `audit_logs`.
- **Configurable Inactivity Timeout:** `sessions.lastActivityAt` checked on every refresh/sensitive call against `system_settings["session.inactivityTimeoutMinutes"]` (default 30 min, configurable by Central Admin).
- **Logout & Revocation:** Immediate server-side `sessions.revokedAt = now()`. Users can view and revoke their own active sessions; Central Admin can force-logout any user.
- **CSRF Protection:** `SameSite=Strict` cookies + custom header (`X-Requested-With` / double-submit CSRF token) on state-changing auth cookie endpoints.

---

## 3. Two-Layer RBAC & Data-Level Authorization

Every protected Express route enforces this mandatory middleware chain:
```
requestId -> helmet -> cors -> rateLimit -> authenticate -> checkSessionActive -> requirePermission(perm) -> applyDataScope(model) -> validateInput(zod) -> controller -> service (TX) -> auditLog
```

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

## 7. Infrastructure, Transport, Backup & Security Testing
- **Transport:** HTTPS only (TLS 1.2/1.3), HSTS enabled, strict CORS allowlist (no wildcard `*` with credentials).
- **Database Network Isolation:** MongoDB Atlas IP allowlist / VPC peering, least-privilege DB user, TLS connection string in secret manager.
- **Backups & DR (SRS §5.3):** Automated daily Atlas snapshots + point-in-time recovery (M10+), versioned private object storage for attachments, quarterly documented restore drill.
- **Pre-Production Security Testing Checklist (NFR-SEC-07):**
  - Dependency vulnerability scan (`npm audit` / Snyk / Dependabot).
  - Static analysis (ESLint security rules / Semgrep).
  - Automated RBAC & cross-jurisdiction negative test suite (District A user tries reading District B IDs; PACS A tries editing PACS B; e-Course user tries `/api/v1/complaints`).
  - OWASP ZAP baseline/full scan on staging environment.
  - Penetration test sign-off prior to production go-live.


---

## 8. Pre-Coding Security Specifications (`SEC-05` through `SEC-11`)

### `SEC-05` — Double-Submit CSRF Protection
1. **Security Objective:** Prevent cross-site request forgery on cookie-authenticated endpoints.
2. **Threat / Risk:** Malicious third-party sites triggering `POST /auth/refresh`, `POST /auth/logout`, or auth state mutations using ambient `HttpOnly` refresh cookies.
3. **Exact Implementation Rules:** `GET /api/v1/auth/csrf` sets a 256-bit CSPRNG `csrf_token` cookie (`SameSite=Strict`, `Secure`, `Path=/`) and returns `{ csrfToken }`. All cookie-authenticated state-changing endpoints (`POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password/reset`) must compare `req.headers['x-csrf-token']` against `req.cookies.csrf_token` using constant-time `crypto.timingSafeEqual` AND verify `Origin`/`Referer` against the configured frontend origin allowlist.
4. **Validation Requirements:** Reject missing, malformed, or mismatched `X-CSRF-Token` headers or untrusted `Origin` headers.
5. **Error Handling:** Return `403` `{ code: "CSRF_INVALID" }`.
6. **Audit Requirements:** Log `CSRF_VALIDATION_FAILED` in `audit_logs` with `outcome: "DENIED"`, `requestId`, and `ipAddress` (never log token values).
7. **Positive Tests:** Bootstrap via `GET /auth/csrf` → echo `X-CSRF-Token` on `POST /auth/refresh` succeeds (`200`).
8. **Negative Tests:** Missing header, tampered token, or cross-origin `Origin: https://evil.example` rejected (`403 CSRF_INVALID`).
9. **Acceptance Criteria:** 100% of cookie-authenticated mutating endpoints fail closed without a matching constant-time CSRF token and valid origin.

### `SEC-06` — Dual-Key Login Brute-Force & Lockout DoS Protection
1. **Security Objective:** Block credential stuffing and brute-force attacks without allowing an attacker to permanently lock out `CENTRAL_ADMIN` by username alone.
2. **Threat / Risk:** Account enumeration, password guessing, or targeted lockout DoS against administrative accounts.
3. **Exact Implementation Rules:** Track failed attempts by `(normalizedLoginId, clientIp)` AND independently by `clientIp`. After 5 consecutive failures on `(loginId, IP)`, enforce a 15-minute block **scoped to that `(loginId, IP)` pair** with progressive delay. If 20+ distributed failures hit one `loginId` across distinct IPs, emit a `HIGH` security alert to `CENTRAL_ADMIN` without bricking the account globally. Perform dummy Argon2id verification on unknown `loginId`s.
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

### `SEC-09` — Tiered API Rate Limiting
1. **Security Objective:** Protect auth, upload, export, and reveal endpoints against abuse and resource exhaustion.
2. **Threat / Risk:** Automated scraping, export flooding, or brute-force attacks saturating Express/Atlas.
3. **Exact Implementation Rules:** Configure `trust proxy: 1` behind TLS proxy with MongoDB-backed (or shared) limiter:
   - `POST /auth/login`: `10 req / 15 min` (`IP + loginId`)
   - `POST /auth/forgot-password`: `5 req / 1 hr` (`IP + loginId`)
   - `POST /auth/refresh`: `30 req / 15 min` (`sessionId / IP`)
   - `POST /bank-accounts/:id/reveal`: `10 req / 15 min` (`userId`)
   - `POST /uploads`, `/uploads/:id/reupload`, `POST /reports/export`: `10 req / 15 min` (`userId`)
   - Global `/api/v1/*`: `120 req / 1 min` (`userId` or `IP`).
4. **Validation Requirements:** Validate trusted proxy headers so `X-Forwarded-For` cannot be spoofed.
5. **Error Handling:** `429 RATE_LIMITED` with standard `Retry-After` header.
6. **Audit Requirements:** Emit `RATE_LIMIT_EXCEEDED` security event on auth/reveal bursts.
7. **Positive Tests:** Normal operational burst below threshold succeeds (`200`).
8. **Negative Tests:** 11th login or reveal attempt within 15 min returns `429` with `Retry-After`.
9. **Acceptance Criteria:** All 6 endpoint tiers enforce exact thresholds and return `429`.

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

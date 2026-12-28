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

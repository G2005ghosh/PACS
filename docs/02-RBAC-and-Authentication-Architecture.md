# Task 2 — Role-Based Authentication & Authorization Architecture

**Status:** Draft for Stakeholder Approval (Architecture specification only; no implementation started; MongoDB Atlas & Redis not yet provisioned)<br/>
**Core Principle:** **Deny-by-Default.** Authorization is strictly split into **two independent layers**:
1. **Functional Permissions (`RBAC`)** — *What actions* a user can perform on a module (`module:action`).
2. **Organizational Data Scope (`ABAC / Jurisdiction`)** — *Which records* a user is allowed to see or modify.

A request succeeds **only** when **both** checks pass.

---

## 1. Proposed User Hierarchy (SRS §2.1)

```mermaid
flowchart TD
    CA["Central / System Administrator<br/>(Scope: ALL)"]
    SA["Society Administrator (SA)<br/>(Scope: Assigned Society)"]
    CEO["CEO / DRCs<br/>(Scope: Pending Approval — Assigned Jurisdiction)"]
    DU["District User<br/>(Scope: Assigned District)"]
    PU["PACS User<br/>(Scope: Assigned PACS)"]
    EC["e-Course User<br/>(Scope: Assigned Courses Only)"]
    OU["Other Authorized Users<br/>(Scope: Explicit Modules + Jurisdiction)"]

    CA --> SA
    CA --> CEO
    CA --> EC
    CA --> OU
    CEO -. "Reporting line pending approval" .-> DU
    SA --> PU
    DU --> PU
```

> [!WARNING]
> **Pending Approval (UQ-01 & UQ-02):** Exact reporting lines between Society Admin, CEO/DRCs, and District Users must be approved by the department before implementation. Likewise, the e-Course module scope is not detailed in the SRS.

---

## 2. Authentication & Session Flow

> **Governance & Provisioning Note:** All numeric authentication, token TTL, cache TTL, and rate-limit defaults below follow industry standards and are **subject to final calibration** prior to production sign-off. Neither MongoDB Atlas nor Redis has been provisioned. All **7 official SRS roles** (`CENTRAL_ADMIN`, `SOCIETY_ADMIN`, `CEO_DRC`, `DISTRICT_USER`, `PACS_USER`, `ECOURSE_USER`, `OTHER_USER`) remain unchanged (`OPERATOR_PREVIEW` remains provisional per `UX-02`).

- **Unique Identity & Password Hashing (`Argon2id` + Salt + Separate Pepper):**
  - Every user has a unique `username` / `loginId` (and optional verified `email`/`mobile`), `passwordHash`, `pepperVersion` (`Int32`, default `1`), `passwordHistory` (`[{ hash, pepperVersion, changedAt }]`, last 5), `roleId`, `extraPermissionOverrides`, `scope`, and `status` (`ACTIVE`, `LOCKED`, `DEACTIVATED`).
  - Passwords are hashed with **Argon2id** (`memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 1`, `hashLength: 32` bytes, `saltLength: 16` bytes CSPRNG unique per password — *subject to final calibration*) combined with a separately managed `>= 32-byte` KMS/secret-manager **pepper** (`AUTH_PEPPER_V<n>` / `AUTH_PEPPER_CURRENT_VERSION`), validated at startup (fail-fast if missing or `< 32` bytes) and **never** stored in MongoDB or logs.
  - Pepper rotation supports dual-verification against `user.pepperVersion` and transparent re-hashing to `CURRENT_PEPPER_VERSION` on successful login. Unknown `loginId` attempts perform a dummy Argon2id verification to prevent username enumeration. *(See Doc 06 §1 for full specification.)*
- **Token Architecture (Asymmetric JWT + Rotating Refresh Cookie):**
  - **Access Token (JWT):** Short-lived (**`15 min`** — *subject to final calibration*), signed with asymmetric **`RS256`** or **`EdDSA` (`Ed25519`)** using a `kid` header backed by KMS/secret-manager private keys and JWKS/public-key verification (`algorithms` strictly allowlisted; `alg=none` rejected). Key rotation publishes `kid_new` alongside `kid_old` for **`>= 20 min`** (`>= accessTokenTTL + clockSkew` — *subject to final calibration*) before retiring `kid_old`.
    - **Required Claims:** `iss` (`bfms-pacs-api`), `aud` (`bfms-pacs-web`), `sub` (`userId`), `sid` (`sessionId`), `jti` (UUIDv4), `roleCode` (**informational UI display hint only — never trusted for authorization**), `tokenVersion`, `iat`, `nbf`, `exp` (clock skew tolerance `<= 30s` — *subject to final calibration*).
    - **Client Storage:** Stored **only in React memory** (never `localStorage` or `sessionStorage`).
  - **Refresh Token (Opaque CSPRNG 256-bit):** Long-lived (**`8 hours`** bounded by inactivity timeout — *subject to final calibration*), stored **only** as an `HttpOnly`, `Secure`, `SameSite=Strict`, **`Path=/api/v1/auth`** cookie (scoped to `/api/v1/auth` so both `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout` receive the cookie even after the 15-min access token expires, while excluding all non-auth `/api/v1/*` endpoints) and **SHA-256 hashed** in MongoDB `sessions` with `tokenFamilyId`.
    - **Rotation & Reuse Detection:** Rotated on every refresh; replaying a rotated/revoked refresh token immediately revokes the entire `tokenFamilyId`, increments `users.tokenVersion`, clears cookies, and writes a `HIGH` security event to `audit_logs`.
    - **Logout & Revocation:** Single-session logout (`POST /api/v1/auth/logout`) revokes the MongoDB `sessions` record (`revokedAt = now()`) and optionally writes `jti:deny:<jti>` to Redis (`<= 15 min` TTL) as a fast-path optimization. Every protected request still verifies `checkSessionActive` + `checkTokenVersion` against **MongoDB** (and during a Redis outage, `jti:deny:*` falls back directly to MongoDB so a revoked session is **never** silently accepted). All-session logout, password change/reset, account deactivation, or role/scope change revokes all active `sessions`, increments `users.tokenVersion`, and synchronously invalidates any Redis auth cache. State-changing cookie endpoints enforce double-submit CSRF (`SEC-05`).
- **Live Permission & Scope Resolution (Never Trust JWT Claims Alone):**
  - **Hard Rule:** The backend **never** trusts JWT `roles`, `roleCode`, `permissions`, or `scope` claims for authorization decisions.
  - On every protected request, the mandatory server pipeline (`authenticate -> checkSessionActive -> checkTokenVersion -> requirePermission -> applyDataScope`) resolves the user's authoritative `status`, `tokenVersion`, role permissions, `allowPermissions`/`denyPermissions` overrides, and `scope` from **MongoDB** (`DB-03`), optionally accelerated by a short-lived bounded **Redis** cache (e.g., `60s` TTL — *subject to final calibration*) that is **synchronously invalidated** on any user, role, scope, password, or status update (and fails safe directly to MongoDB if Redis is unavailable).
- **Distributed Rate Limiting:** Login, password reset, OTP/step-up MFA, refresh, sensitive reveals/status changes, uploads/exports, and general APIs are protected by **Redis-backed distributed rate limiting** (atomic Lua counters using topology-specific `TRUST_PROXY` + normalized `req.ip`, emitting `RateLimit-*` and `Retry-After` headers; high-risk auth/reset/OTP/reveal endpoints **fail closed (`503`)** on Redis outage to prevent multi-instance brute-force bypass — see Doc 06 `SEC-06` and `SEC-09`).
- **Inactivity Timeout:** Server checks `sessions.lastActivityAt` against configurable `system_settings["session.inactivityTimeoutMinutes"]` (default **`30 min`** — *subject to final calibration*, SRS §5.1).
- **OAuth 2.0 / OpenID Connect (OIDC) — Optional / Future SSO Integration Pattern (`[OPTIONAL FUTURE SSO — PROVIDER TBD]`):**
  - **Scope & Status:** Scoped strictly as an **optional / future SSO integration pattern with provider details marked `TBD`** (zero provider names, tenants, client IDs, endpoints, or secrets are defined or assumed). Disabled by default until formally approved and configured by department stakeholders and IT.
  - **Protocol Flow:** Standard **Authorization Code Flow with PKCE (`code_challenge_method=S256`)** using a 64-byte CSPRNG `code_verifier` stored server-side.
  - **`state` & `nonce` Protection:** `GET /api/v1/auth/oidc/login` generates a 256-bit CSPRNG `state` (bound in an `HttpOnly`, `Secure`, `SameSite=Lax`, short-lived cookie/Redis record with TTL `5–10 min` — *subject to final calibration*, constant-time verified) and a 256-bit CSPRNG `nonce` (session-bound and verified against the ID token `nonce` claim).
  - **Callback & ID Token Validation (`GET /api/v1/auth/oidc/callback`):** Enforces a strict `redirect_uri` allowlist, back-channel code-to-token exchange over TLS, ID token signature verification against provider JWKS (`kid` lookup, `alg !== 'none'`, no symmetric downgrade), and strict validation of `iss`, `aud` (and `azp` when present), `exp`/`nbf` (`<= 60s` clock skew — *subject to final calibration*), and `nonce`. Per `SEC-05`, this browser redirect callback relies on OIDC `state` (`SameSite=Lax`) + `nonce` + PKCE (`S256`) rather than an `X-CSRF-Token` header.
  - **Account Linking & Role/Scope Governance:** **JIT auto-provisioning is disabled by default.** Only pre-provisioned, admin-linked `ACTIVE` accounts in MongoDB (`ssoLinks` metadata with `provider: TBD`) may authenticate via OIDC. OIDC claims **never** create unapproved users and **never** assign or elevate any of the **7 official SRS roles** or organizational data scopes.
  - **Failure Modes & Local Fallback:** Provider unavailability returns `503`; invalid/reused `state` or `nonce` returns `403`; unlinked, locked, or deactivated users receive a generic `401`/`403` error with an `audit_logs` event (`outcome: "DENIED"`). Local Argon2id authentication remains available as the primary/fallback login path.
- **Proposed UX Change — Role Selection at Login `[PENDING STAKEHOLDER APPROVAL]`:** The original SRS assigns roles to accounts and does **not** mandate a user-facing role dropdown at login. The review-only prototype demonstrates an optional Role Selection dropdown where **Login ID + Password + Selected Role must all match the same account record**; the selected role **never** independently grants permissions, and production enforcement remains strictly server-side.

---

## 3. Data Scope Definitions (Independent of Role Permissions)

| Scope Type | Description | Mandatory Scope Field(s) | Server-Injected MongoDB Filter |
|---|---|---|---|
| `ALL` | State/central level unrestricted visibility | None | `{}` |
| `SOCIETY` | Single assigned society (and optionally its child PACS) | `societyId` | `{ societyId: user.scope.societyId }` |
| `DISTRICT` | Single assigned district (and its societies/PACS) | `districtId` | `{ districtId: user.scope.districtId }` |
| `PACS` | Single assigned PACS only | `pacsId` (+ `districtId`, `societyId`) | `{ pacsId: user.scope.pacsId }` |
| `DEPARTMENT` | Assigned department (from `departments` master) intersected with jurisdiction when not state-level (`PRM-02`) | `departmentId` (+ `districtId`/`societyId` unless `departments.level === "CENTRAL"`) | If `level === "CENTRAL"`: `{ departmentId }`; otherwise `{ $and: [{ departmentId }, { districtId: user.scope.districtId }] }` (+ `societyId` if set). Never leaks across districts when dept names repeat. |
| `COURSE_ONLY` | Assigned e-Courses only (no operational PACS data) | `assignedCourseIds[]` | If empty/missing → **fail-closed** (`{ _id: { $in: [] } }`, HTTP `403`); else `{ courseId: { $in: user.scope.assignedCourseIds } }` |
| `SELF` | Only own submitted/assigned records | `userId` | `{ $or: [{ createdBy: userId }, { assignedTo: userId }] }` |
| `CUSTOM` | Explicit allow-list of districts/societies/PACS | `districtIds[]`, `societyIds[]`, `pacsIds[]` | **Fail-closed (`PRM-03`):** if all arrays are empty/missing → `{ _id: { $in: [] } }` (0 records / `403 SCOPE_EMPTY_DENIED`). Never returns `{}`. Otherwise `$or` over non-empty `$in` lists. |

> **Zero Client Trust Rule:** Backend middleware **strips/ignores** any client-sent `districtId`, `societyId`, or `pacsId` filters that fall outside the authenticated user's scope and returns `403 Forbidden` on targeted single-record access (`GET/PATCH/DELETE /:id`) outside jurisdiction.

### 3.1 Collection-Specific Data Scope Overrides (Critical Hardening)

| Collection | Special Rule | Rationale |
|---|---|---|
| **`files`** (`PRM-01`) | Do **not** filter solely by `originDistrictId`. Match: `origin` within user scope **OR** `currentHolderUserId === user._id` **OR** `currentDistrictId`/`currentSocietyId`/`currentPacsId` within user scope **OR** `currentDepartmentId === user.scope.departmentId` (intersected with district if non-central) **OR** `user._id` in `participantUserIds` (or `file_movements` history). | Ensures receiving districts, departments, and officers can always access files forwarded to them even when the origin jurisdiction differs. |
| **`bank_accounts`** (`PRM-04`) | Keyed strictly on `ownerType` and **non-null** IDs: `PACS_USER` → `{ ownerType: "PACS", pacsId: user.scope.pacsId }` (rejects `null`); `SOCIETY_ADMIN` → `{ societyId: user.scope.societyId, ownerType: { $in: ["PACS", "SOCIETY"] } }` (excludes unrelated `OTHER`); `DISTRICT_USER` → `{ districtId: user.scope.districtId }` (excludes `null`). | Prevents cross-owner leaks when `pacsId`/`societyId` are nullable for `SOCIETY`/`OTHER` accounts. |
| **`notifications`** | Strictly `SELF`-scoped: `{ recipientUserId: user._id }`. | Notifications carry recipient user ownership rather than jurisdiction filters. |

---

## 4. Permission Catalog (`module:action`)

Actions follow a consistent naming convention:
- `view` (list/read within scope)
- `create` (create new records within scope)
- `update` (edit records within scope)
- `delete` (soft-delete/deactivate, where permitted)
- `upload` / `reupload` (batch Excel/CSV upload & correction)
- `assign` (assign officer/department)
- `escalate` (escalate overdue/critical items)
- `compare` (`pacs_bank_status:compare` — trigger PACS vs. bank account status comparison batch — `CNF-02`)
- `verify` (verify/reject solutions or PACS/bank comparison status)
- `acknowledge` (acknowledge receipt of a forwarded file — `PRM-01`)
- `return` (return a file to sender/previous stage — `PRM-01`)
- `approve` (approve a file prior to disposal/closure — `PRM-01`)
- `close` (final closure of complaints/files)
- `forward` (forward files/assets)
- `dispose` (`assets:dispose` — privileged asset disposal with confirmation & mandatory remarks; **never** bundled into `assets:update` or `assets:forward` — `CNF-04`)
- `update_profile` (edit non-status PACS profile details — `PRM-05`)
- `change_status` (change master `pacs.status` via privileged audited workflow — `PRM-05`)
- `export` (download Excel/PDF)
- `sync` (trigger/retry external API sync)
- `reveal_sensitive` (view unmasked bank account number — audited)
- `configure` (manage rules, masters, roles, settings)

---

## 5. Role-Permission Matrix (Draft for Approval)

Legend: **F** = Full (within scope) · **V** = View · **C** = Create · **U** = Update · **Up** = Update Profile Only (`PRM-05`) · **Cs** = Change Status (`PRM-05`) · **Cmp** = Run Comparison (`CNF-02`) · **Dsp** = Dispose Asset (`CNF-04`) · **E** = Export · **Vf** = Verify · **A** = Assign/Escalate · **Ack** = Acknowledge · **Ret** = Return · **Ap** = Approve · **Cl** = Close · **Cfg** = Configure · **—** = Denied

| Module | Central Admin (`ALL`) | Society Admin (`SOCIETY`) | CEO / DRC* (`TBD`) | District User (`DISTRICT`) | PACS User (`PACS`) | e-Course User (`COURSE_ONLY`) | Other User (`CUSTOM`) |
|---|---|---|---|---|---|---|---|
| **Dashboard** | V (Global) | V (Society) | V (Jurisdiction) | V (District) | V (PACS) | V (Course only) | V (Assigned) |
| **User Management** | F (All) | V/C/U (own society)* | V (Jurisdiction) | V (own district)* | — | — | — |
| **Roles & Permissions** | Cfg | — | — | — | — | — | — |
| **Master Data (Dist/Soc/PACS/Dept)** | F (incl. `Cs`) | V (own), `Up*` (no `Cs`) | V | V (own) | V (own) | — | By perm |
| **Data Upload & Mgmt** | F, E | C, V, U(reupload), E | V, E, (U*) | C, V, U(reupload), E | C, V, U(reupload) | — | By perm |
| **Complaints** | F, A, Vf, E | C, V, A, E | V, A, Vf, E | C, V, A, E | C, V, U(own) | — | By perm |
| **Solutions** | F, Vf, E | C, V, Vf, E | V, Vf, E | C, V, Vf, E | V (own complaint) | — | By perm |
| **Notifications** | V, Cfg | V (own) | V (own) | V (own) | V (own) | V (own) | V (own) |
| **Reports & Analytics** | V, E (All) | V, E (Society) | V, E (Jurisdiction) | V, E (District) | V, E (PACS) | — (Course only*) | By perm |
| **Attendance (API)** | V, E, Sync/Retry | V, E | V, E | V, E | V (own) | — | By perm |
| **PACS & Bank Status** | V, Cmp, Vf, E | V, Vf*, E | V, Cmp*, Vf, E | V, Vf*, E | V (own) | — | By perm |
| **Loan Types** | F, E | V, E | V, E | V, E | V | — | By perm |
| **Bank Accounts (Masked)** | F, E, Reveal* | V, C/U*, E | V, E | V, E | V (own, masked) | — | By perm |
| **Asset Inventory** | F, Dsp, E | C, V, U, Forward, Dsp*, E | V, E | C, V, U, Forward, Dsp*, E | C, V, U (own) | — | By perm |
| **File Movement** | F, Ack, Ret, Ap, Cl, E | C, V, Forward, Ack, Ret, Cl*, E | V, Forward, Ack, Ret, Ap*, Cl*, E | C, V, Forward, Ack, Ret, E | C, V, Forward, Ack (own) | — | By perm |
| **Audit Logs** | V, E (Read-only) | — | V* (Jurisdiction) | — | — | — | — |
| **Settings & Config** | Cfg | — | — | — | — | — | — |

`*` Items marked with an asterisk require explicit department approval (see UQ-01, UQ-02, UQ-10).

---

## 6. Special Authorization Rules

1. **No Self-Approval / Separation of Duties (Recommended):** The officer who submits a complaint solution (`solutions.responsibleOfficerId`, aliased `submittedBy` in UI payloads — `CNF-07`) must not be allowed to verify their own solution (`solutions.verifiedBy`) unless explicitly overridden by `CENTRAL_ADMIN` with an audit reason.
2. **Central Dashboard (`CNF-06`):** `GET /api/v1/dashboard/central` requires `dashboard:view_central` (granted to `CENTRAL_ADMIN` and any role explicitly approved by the department).
3. **CEO/DRC User Directory Projection (`PRM-07`):** When `CEO_DRC` views User Directory (`users:view`), the API projection must exclude `passwordHash`, `passwordHistory`, `failedLoginAttempts`, `lockUntil`, `allowPermissions`, and `denyPermissions`.
2. **No Automatic Status Changes:** PACS/Bank comparison screens can only record `verificationStatus` and `remarks` (`pacs_bank_status:verify`). Changing master `pacs.status` or `bank_accounts.status` requires a separate privileged workflow with audit log.
3. **Immutable Audit Logs:** Even `CENTRAL_ADMIN` has **read-only** access to `audit_logs` via the application. No `UPDATE` or `DELETE` API endpoints exist for `audit_logs`, `complaint_history`, `asset_movements`, or `file_movements`.
4. **Menu Visibility vs. API Enforcement:** Hiding sidebar items on React is UX only; **every** Express route enforces `authenticate -> checkTokenVersion -> checkSessionActive -> requirePermission(...) -> applyDataScope(...)`.
5. **Other Authorized Users:** New custom permission bundles can be created in `roles` (or per-user `allowPermissions`/`denyPermissions` overrides) without code changes, ensuring SRS §5.5 scalability.
6. **File Movement Action Rules (`PRM-01`):**
   - **View:** Origin scope **OR** current holder/department **OR** receiving department **OR** prior participant recorded in `file_movements`.
   - **Forward:** Only the **current acknowledged holder** (`currentHolderUserId === user._id`) or `CENTRAL_ADMIN` (with override audit reason).
   - **Acknowledge Receipt (`Ack`):** Only the designated receiver (`toUserId === user._id`) or an authorized member of the receiving department (`toDepartmentId === user.scope.departmentId` intersected with district if non-central).
   - **Return (`Ret`):** Only the current acknowledged holder returning to the prior sender/stage.
   - **Approve (`Ap`) & Close (`Cl`):** Restricted to `CENTRAL_ADMIN` and roles explicitly approved by the department (e.g., `CEO_DRC*` / `SOCIETY_ADMIN*` — **pending approval**).
7. **PACS Profile vs. Status Separation (`PRM-05`):** Editing PACS contact details/address uses `pacs:update_profile` and **strips** the `status` field. Changing `pacs.status` requires `pacs:change_status`, a mandatory reason, and an immutable audit entry.
8. **Asset Disposal Separation (`CNF-04`):** Marking an asset `DISPOSED` is a **separate privileged operation** (`assets:dispose`) requiring explicit confirmation, mandatory disposal reason/remarks, `asset_movements` record (`DISPOSAL`), and immutable `audit_logs` entry. Ordinary `assets:update` and `assets:forward` endpoints **reject** `DISPOSED`. Final disposal approval roles (`Dsp*` for SA/DU) remain subject to department approval.

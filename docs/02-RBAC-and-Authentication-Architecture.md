# Task 2 — Role-Based Authentication & Authorization Architecture

**Status:** Draft for Stakeholder Approval (No implementation started)  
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

- **Unique Identity:** Every user has a unique `username` / `loginId` (and optional verified `email`/`mobile`), `passwordHash` (Argon2id), `roleId`, `extraPermissionOverrides`, `scope`, and `status` (`ACTIVE`, `LOCKED`, `DEACTIVATED`).
- **Token Architecture:**
  - **Access Token (JWT):** Short-lived (e.g., 15 min), contains `sub` (`userId`), `sid` (`sessionId`), `roleCode`, `tokenVersion`. Stored in **memory** on the React client (never `localStorage`).
  - **Refresh Token (Opaque random 256-bit):** Long-lived (e.g., 8 hrs, bounded by idle timeout), stored **only** as an `HttpOnly`, `Secure`, `SameSite=Strict` cookie and **SHA-256 hashed** in the MongoDB `sessions` collection. Rotated on every refresh; reuse triggers session family revocation.
- **Live Permission & Scope Resolution:** Permissions, data scope, and `tokenVersion` are **loaded from the database/cache on the server** (keyed by `userId` and invalidated immediately on role/user/scope change or logout-all) rather than trusted solely from JWT claims—so deactivation, password reset, or permission changes take effect immediately. *(See `users.tokenVersion` in Doc 04, `DB-03`.)*
- **Inactivity Timeout:** Server checks `sessions.lastActivityAt` against configurable `sessionTimeoutMinutes` in `system_settings` (SRS §5.1).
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
4. **Menu Visibility vs. API Enforcement:** Hiding sidebar items on React is UX only; **every** Express route enforces `authenticate → requirePermission(...) → applyDataScope(...)`.
5. **Other Authorized Users:** New custom permission bundles can be created in `roles` (or per-user `allowPermissions`/`denyPermissions` overrides) without code changes, ensuring SRS §5.5 scalability.
6. **File Movement Action Rules (`PRM-01`):**
   - **View:** Origin scope **OR** current holder/department **OR** receiving department **OR** prior participant recorded in `file_movements`.
   - **Forward:** Only the **current acknowledged holder** (`currentHolderUserId === user._id`) or `CENTRAL_ADMIN` (with override audit reason).
   - **Acknowledge Receipt (`Ack`):** Only the designated receiver (`toUserId === user._id`) or an authorized member of the receiving department (`toDepartmentId === user.scope.departmentId` intersected with district if non-central).
   - **Return (`Ret`):** Only the current acknowledged holder returning to the prior sender/stage.
   - **Approve (`Ap`) & Close (`Cl`):** Restricted to `CENTRAL_ADMIN` and roles explicitly approved by the department (e.g., `CEO_DRC*` / `SOCIETY_ADMIN*` — **pending approval**).
7. **PACS Profile vs. Status Separation (`PRM-05`):** Editing PACS contact details/address uses `pacs:update_profile` and **strips** the `status` field. Changing `pacs.status` requires `pacs:change_status`, a mandatory reason, and an immutable audit entry.
8. **Asset Disposal Separation (`CNF-04`):** Marking an asset `DISPOSED` is a **separate privileged operation** (`assets:dispose`) requiring explicit confirmation, mandatory disposal reason/remarks, `asset_movements` record (`DISPOSAL`), and immutable `audit_logs` entry. Ordinary `assets:update` and `assets:forward` endpoints **reject** `DISPOSED`. Final disposal approval roles (`Dsp*` for SA/DU) remain subject to department approval.

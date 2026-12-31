# Task 4 — MongoDB Atlas Database Architecture

**Status:** Draft for Stakeholder Approval (No implementation started)  
**Target Database:** MongoDB Atlas (Replica Set required for multi-document ACID transactions)

---

## 1. Explicit Architecture Difference: SRS Relational Requirement vs. MongoDB Atlas

> [!IMPORTANT]
> **Critical Variance Identified (`UQ-03`):**  
> **SRS Section 6** states: *"The development team must prepare a normalized relational database structure"* and lists 21 relational tables.  
> **Proposed Implementation Stack:** **MongoDB Atlas** (document-oriented NoSQL database).

### How We Address This Difference Cleanly
| Relational Concept (SRS §6) | MongoDB Atlas Approach | Risk & Mitigation |
|---|---|---|
| Normalized tables & Foreign Keys | Dedicated collections with `ObjectId` references (`districtId`, `societyId`, `pacsId`, `userId`, etc.) | MongoDB does not enforce FK constraints natively → enforce referential integrity in the Node.js service layer + JSON Schema validation + safe soft-deletes. |
| SQL `JOIN`s | Selective denormalization of immutable/rarely-changing **scope keys** (`districtId`, `societyId`, `pacsId`) on operational documents + `$lookup` only for display enrichment | Keeps jurisdiction scoping fast and index-backed without expensive multi-way joins. |
| ACID Transactions | MongoDB multi-document transactions (on replica set) for atomic operations (e.g., creating `complaint` + `complaint_history` + `audit_logs`, or `asset_movement` + updating `assets.location`) | Requires Atlas **M10+** or replica-set cluster (M0/M2/M5 support limited transactions; verify in ADR-02). |
| Unique Auto-Increment Reference IDs | Atomic `counters` collection using `findOneAndUpdate({ $inc: { seq: 1 } })` | Produces clean human-readable IDs (e.g., `CMP-2026-000142`, `FIL-2026-000089`, `AST-2026-000311`). |
| Strict Column Types | Collection-level `$jsonSchema` validation in MongoDB + Zod validation in Express | Rejects malformed writes even outside app middleware. |
| Row-Level History & Audit | Dedicated append-only collections (`complaint_history`, `asset_movements`, `file_movements`, `audit_logs`) — never unbounded growing arrays inside parent docs | Prevents MongoDB 16 MB document size limit and guarantees immutability. |

---

## 2. SRS Table → MongoDB Collection Mapping

All **21 SRS tables** are preserved 1:1 as collections, plus supporting security/operational collections:

| # | SRS §6.1 Table | MongoDB Collection | Notes |
|---|---|---|---|
| 1 | `Users` | `users` | Auth profile, role ref, data scope |
| 2 | `Roles` | `roles` | Role catalog & permission refs |
| 3 | `Permissions` | `permissions` | Fine-grained `module:action` catalog |
| 4 | `Districts` | `districts` | Master data |
| 5 | `Societies` | `societies` | Master data (`districtId` ref) |
| 6 | `PACS` | `pacs` | Master data (`districtId`, `societyId` refs) |
| 7 | `Bank_Accounts` | `bank_accounts` | Encrypted account no., masked display, HMAC hash |
| 8 | `Loan_Types` | `loan_types` | Configurable loan category master |
| 9 | `Data_Uploads` | `data_uploads` | Upload job header & counts |
| 10 | `Complaints` | `complaints` | Complaint master + current state |
| 11 | `Complaint_History` | `complaint_history` | Append-only status/assignment/remark log |
| 12 | `Solutions` | `solutions` | Versioned solutions & verification status |
| 13 | `Notifications` | `notifications` | User-scoped alerts & delivery state |
| 14 | `Attendance` | `attendance` | Synced daily attendance records |
| 15 | `PACS_Bank_Status` | `pacs_bank_status` | Comparison snapshots + manual verification |
| 16 | `Assets` | `assets` | Asset register |
| 17 | `Asset_Movements` | `asset_movements` | Append-only allocation/transfer history |
| 18 | `Files` | `files` | Official file master + current holder |
| 19 | `File_Movements` | `file_movements` | Append-only transfer/acknowledgment history |
| 20 | `API_Logs` | `api_logs` | External API sync logs & retry tracking |
| 21 | `Audit_Logs` | `audit_logs` | Append-only security & activity audit trail |
| +1 | *(Supporting)* | `sessions` | Hashed refresh tokens, idle timeout, revocation |
| +2 | *(Supporting)* | `password_reset_tokens` | Single-use hashed reset tokens with TTL |
| +3 | *(Supporting)* | `upload_rows` | Row-level validation & rejected row correction |
| +4 | *(Supporting)* | `attachments` | File metadata pointing to object storage |
| +5 | *(Supporting)* | `notification_rules` | Admin-configurable alert rules (`FR-026`) |
| +6 | *(Supporting)* | `report_jobs` | Durable async Excel/PDF export job history & outage reconciliation (`FR-032`, `FR-034`) paired with BullMQ + Redis |
| +7 | *(Supporting)* | `system_settings` | Timeouts, reporting periods, SLA thresholds (`FR-084`, `FR-086`) |
| +8 | *(Supporting)* | `counters` | Atomic sequence generator for human-readable IDs |
| +9 | *(Supporting — `REQ-01`)* | `departments` | Department master referenced by users, complaints, assets & files |
| +10 | *(Placeholder — `UQ-02`)* | `ecourse_enrollments` | Deferred pending e-Course SRS definition |
| +11 | *(Future Only — Inactive)* | `payment_intents` / `payment_transactions` | **Not created in current scope** — reserved boundary for future approved Razorpay integration |

---

## 3. Entity Relationship Overview

```mermaid
erDiagram
    DISTRICTS ||--o{ SOCIETIES : contains
    DISTRICTS ||--o{ PACS : contains
    DISTRICTS ||--o{ DEPARTMENTS : optional_scope
    SOCIETIES ||--o{ PACS : groups
    DEPARTMENTS ||--o{ USERS : assigns
    DEPARTMENTS ||--o{ COMPLAINTS : handles
    DEPARTMENTS ||--o{ FILES : routes
    DEPARTMENTS ||--o{ ASSETS : holds
    ROLES ||--o{ USERS : assigned_to
    ROLES }o--o{ PERMISSIONS : grants
    PACS ||--o{ BANK_ACCOUNTS : owns
    LOAN_TYPES ||--o{ BANK_ACCOUNTS : categorizes
    PACS ||--o{ PACS_BANK_STATUS : compared_in
    BANK_ACCOUNTS ||--o{ PACS_BANK_STATUS : compared_against
    DATA_UPLOADS ||--o{ UPLOAD_ROWS : validates
    COMPLAINTS ||--o{ COMPLAINT_HISTORY : logs
    COMPLAINTS ||--o{ SOLUTIONS : receives
    PACS ||--o{ ATTENDANCE : reports
    ASSETS ||--o{ ASSET_MOVEMENTS : tracks
    FILES ||--o{ FILE_MOVEMENTS : transfers
    USERS ||--o{ SESSIONS : holds
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ AUDIT_LOGS : triggers
```

---

## 4. Collection Definitions (Schema, Scope Fields, Validation & Indexes)

> **Standard Audit & Concurrency Metadata (included on all mutable collections):**  
> `createdAt` (`Date`), `createdBy` (`ObjectId -> users`), `updatedAt` (`Date`), `updatedBy` (`ObjectId -> users`), `isDeleted` (`Boolean`, default `false`), `deletedAt` (`Date|null`), `deletedBy` (`ObjectId|null`), `version` (`Int32`, default `1`, incremented on every update for optimistic concurrency — `API-02`), `schemaVersion` (`Int32`).
>
> **Partial Unique Index Rule (`DB-01`):** Because mutable collections use soft deletion (`isDeleted: true`), **all unique business-key indexes must use `partialFilterExpression: { isDeleted: false }`** (and `$type: "string"` for optional sparse fields like `email` or `registrationNumber`) so soft-deleted records do not permanently block re-creation of the same code/identifier.

### 4.1 Identity & Access Collections
- **`permissions`**: `_id`, `code` (unique partial), `module`, `action`, `description`, `isActive`.  
  - *Index:* Partial unique `{ code: 1 }`, `{ module: 1 }`.
- **`roles`**: `_id`, `code` (unique partial), `name`, `description`, `permissionCodes` (`[String]`), `defaultScopeType` (`enum: ALL|SOCIETY|DISTRICT|PACS|DEPARTMENT|COURSE_ONLY|SELF|CUSTOM`), `isSystemRole` (`Boolean`), `isActive`.  
  - *Index:* Partial unique `{ code: 1 }`.
- **`users`**: `_id`, `loginId` (unique partial lowercase string), `fullName`, `email` (partial unique when string & not deleted), `mobile`, `passwordHash` (Argon2id string with unique CSPRNG salt + separately managed pepper, `select: false`), `pepperVersion` (`Int32`, default `1`), **`passwordHistory`** (`[{ hash: String, pepperVersion: Int32, changedAt: Date }]`, `select: false`, capped at last 5 — `DB-02`), `passwordChangedAt`, `mustChangePassword` (`Boolean`), **`tokenVersion`** (`Int32`, default `1`, incremented on logout-all, password reset, deactivation, or role/scope change — `DB-03`), `roleId` (`ObjectId -> roles`), `roleCode` (string), `allowPermissions` (`[String]`), `denyPermissions` (`[String]`), **`scope`**: `{ type, districtId, societyId, pacsId, departmentId, districtIds[], societyIds[], pacsIds[], assignedCourseIds[] }`, optional future `ssoLinks` metadata (`[{ provider: String /* TBD */, subject: String, linkedAt: Date, linkedBy: ObjectId, enabled: Boolean }]` — disabled unless explicitly admin-mapped; never grants JIT privileges), `status` (`ACTIVE|LOCKED|DEACTIVATED`), `failedLoginAttempts` (`Int`), `lockUntil` (`Date|null`), `lastLoginAt` (`Date|null`), audit & concurrency fields.
  - *Indexes:* Partial unique `{ loginId: 1 }` (`isDeleted: false`), Partial unique `{ email: 1 }` (`isDeleted: false, email: { $type: "string" }`), `{ roleCode: 1, status: 1 }`, `{ "scope.districtId": 1, "scope.societyId": 1, "scope.pacsId": 1, "scope.departmentId": 1 }`.
- **`sessions`**: `_id`, `userId`, `refreshTokenHash` (SHA-256 unique), `tokenFamilyId`, `ipAddress`, `userAgent`, `createdAt`, `lastActivityAt`, `expiresAt`, `revokedAt`, `revokedReason`.  
  - *Indexes:* Unique `{ refreshTokenHash: 1 }`, `{ userId: 1, revokedAt: 1 }`, TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).
- **`password_reset_tokens`**: `_id`, `userId`, `tokenHash` (unique SHA-256), **`ipAddress`** (`DB-10`), **`requestedBy`** (`SELF|ADMIN_ID` — `DB-10`), **`channel`** (`EMAIL|SMS|COPY_ONCE_FALLBACK` — `DB-10`), `expiresAt`, `usedAt`, `createdAt`.  
  - *Indexes:* Unique `{ tokenHash: 1 }`, `{ userId: 1, createdAt: -1 }`, TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).

### 4.2 Organizational & Master Collections (No Hardcoding)
- **`districts`**: `_id`, `code` (unique partial uppercase), `name`, `stateCode`, `status` (`ACTIVE|INACTIVE`), audit & concurrency fields.  
  - *Indexes:* Partial unique `{ code: 1 }` (`isDeleted: false`), `{ status: 1, name: 1 }`.
- **`societies`**: `_id`, `code` (unique partial), `name`, `registrationNumber` (partial unique when string & not deleted), `districtId` (`ObjectId -> districts`, **scope**), `status` (`ACTIVE|INACTIVE`), `contactInfo` (`{ address, email, phone }`), audit & concurrency fields.  
  - *Indexes:* Partial unique `{ code: 1 }` (`isDeleted: false`), `{ districtId: 1, status: 1 }`.
- **`pacs`**: `_id`, `code` (unique partial), `name`, `districtId` (**scope**), `societyId` (**scope**), `status` (`ACTIVE|INACTIVE|SUSPENDED`, mutable **only** via `pacs:change_status` — `PRM-05`), `lastStatusVerifiedAt`, `lastStatusVerifiedBy`, `contactInfo`, `metadata` (extensible), audit & concurrency fields.  
  - *Indexes:* Partial unique `{ code: 1 }` (`isDeleted: false`), `{ districtId: 1, societyId: 1, status: 1 }`, Text `{ name: "text", code: "text" }`.
- **`departments`** *(`REQ-01`)*: `_id`, `code` (unique partial uppercase), `name`, `description`, `level` (`enum: CENTRAL|DISTRICT|SOCIETY|PACS|OTHER` — *configurable; do not invent unapproved reporting hierarchy*), `districtId` (`ObjectId -> districts`, nullable — required when `level === "DISTRICT"`), `societyId` (`ObjectId -> societies`, nullable — required when `level === "SOCIETY"`), `pacsId` (`ObjectId -> pacs`, nullable — required when `level === "PACS"`), `parentDepartmentId` (`ObjectId -> departments`, nullable — optional, no hierarchy assumed), `status` (`ACTIVE|INACTIVE`), audit & concurrency fields.  
  - *Indexes:* Partial unique `{ code: 1 }` (`isDeleted: false`), `{ level: 1, districtId: 1, status: 1 }`, `{ societyId: 1, status: 1 }`.
  - *Validation:* `$jsonSchema` enforces required `code`, `name`, `level`, `status`; service layer blocks soft-delete if active `users`, `complaints`, `assets`, or `files` reference the department.
- **`loan_types`**: `_id`, `code` (unique partial), `name`, `category`, `description`, `status` (`ACTIVE|INACTIVE`), audit & concurrency fields.  
  - *Indexes:* Partial unique `{ code: 1 }` (`isDeleted: false`), `{ status: 1, name: 1 }`.

### 4.3 Banking & Comparison Collections (Sensitive Data)
- **`bank_accounts`**: `_id`, `ownerType` (`PACS|SOCIETY|OTHER`), `pacsId` (**scope**, **required non-null when `ownerType === "PACS"`** — `PRM-04`), `societyId` (**scope**, **required non-null when `ownerType === "SOCIETY"` or `"PACS"`**), `districtId` (**scope**, required for `PACS`/`SOCIETY`), `loanTypeId` (`ObjectId -> loan_types`, nullable), `bankName`, `branchName`, `ifscCode`, `accountHolderName`, **`accountNumberEncrypted`** (AES-256-GCM `{ ciphertext, iv (12-byte CSPRNG), authTag (16-byte), keyVersion, aadRef }` — `SEC-01`), **`accountNumberLast4`** (string), **`accountNumberMasked`** (string, e.g., `XXXX-XXXX-4821`), **`accountNumberHash`** (HMAC-SHA256 blind index for duplicate check/exact lookup), `accountType`, `status` (`ACTIVE|INACTIVE|FROZEN|CLOSED|UNKNOWN`), `source` (`MANUAL|UPLOAD|API`), audit & concurrency fields.  
  - *Indexes:* Partial unique `{ accountNumberHash: 1, ifscCode: 1 }` (`isDeleted: false`), `{ ownerType: 1, districtId: 1, societyId: 1, pacsId: 1 }`, `{ loanTypeId: 1, status: 1 }`, **search indexes (`DB-07`):** `{ bankName: 1, branchName: 1 }`, `{ ifscCode: 1 }`, `{ accountHolderName: 1 }`, Text `{ bankName: "text", branchName: "text", accountHolderName: "text", ifscCode: "text" }`.
  - *Note:* `accountNumberEncrypted` is excluded by default from all API projections and exports; decrypted only in the dedicated audited reveal endpoint.
- **`bank_account_history`** *(Append-Only — `REQ-04`, `SEC-02`)*: `_id`, `bankAccountId` (`ObjectId -> bank_accounts`), `action` (`CREATED|UPDATED|STATUS_CHANGED|REVEALED`), `changedFields` (`[String]`), `previousMasked` (redacted), `updatedMasked` (redacted), `reason`, `actorId`, `actorRole`, `createdAt`.
  - *Indexes:* `{ bankAccountId: 1, createdAt: -1 }`.
- **`pacs_bank_status`**: `_id`, `comparisonBatchId`, `comparedAt`, `districtId` (**scope**), `societyId` (**scope**), `pacsId` (**scope**), `bankAccountId` (nullable), `pacsStatusSnapshot`, `bankStatusSnapshot`, `comparisonResult` (`MATCHED|MISMATCH|MISSING_BANK_RECORD|MISSING_PACS_RECORD`), `verificationStatus` (`PENDING|VERIFIED|REJECTED|NEEDS_ACTION`), `verifiedBy`, `verifiedAt`, `remarks`, audit fields.  
  - *Indexes:* `{ districtId: 1, comparisonResult: 1, verificationStatus: 1 }`, `{ pacsId: 1, comparedAt: -1 }`.
  - *Rule:* Never auto-updates `pacs.status` or `bank_accounts.status`!
- **`pacs_bank_status_history`** *(Append-Only — `DB-09`, `SEC-02`)*: `_id`, `pacsBankStatusId` (`ObjectId -> pacs_bank_status`), `pacsId`, `action` (`COMPARED|VERIFIED|REJECTED|NEEDS_ACTION`), `previousVerificationStatus`, `newVerificationStatus`, `remarks`, `actorId`, `actorRole`, `createdAt`.
  - *Indexes:* `{ pacsBankStatusId: 1, createdAt: -1 }`, `{ pacsId: 1, createdAt: -1 }`.

### 4.4 Data Upload & Attachments
- **`data_uploads`**: `_id`, `uploadRef` (unique), `entityType` (enum: configured upload template keys), `fileName`, `attachmentId`, `districtId` (**scope**), `societyId` (**scope**), `pacsId` (**scope**), `uploadedBy`, `uploadedAt`, `status` (`QUEUED|VALIDATING|COMPLETED|PARTIAL|FAILED`), `summary` (`{ totalRows, successRows, rejectedRows, duplicateRows, failedRows }`), `parentUploadId` (for re-upload lineage), audit fields.  
  - *Indexes:* Unique `{ uploadRef: 1 }`, `{ districtId: 1, societyId: 1, pacsId: 1, uploadedAt: -1 }`, `{ uploadedBy: 1, status: 1 }`.
- **`upload_rows`**: `_id`, `uploadId` (`ObjectId -> data_uploads`), `rowNumber`, `rawData` (Mixed), `validationStatus` (`VALID|REJECTED|DUPLICATE|FAILED|IMPORTED|CORRECTED`), `errors` (`[{ field, message }]`), `duplicateOfId` (`ObjectId|null`), `targetRecordId` (`ObjectId|null`).  
  - *Indexes:* `{ uploadId: 1, validationStatus: 1, rowNumber: 1 }`.
- **`attachments`**: `_id`, `storageKey` (unique, never user-supplied path), `originalName`, `mimeType`, `sizeBytes`, `sha256`, `module`, `recordId`, `districtId` (**scope**), `societyId` (**scope**), `pacsId` (**scope**), `uploadedBy`, `uploadedAt`, `scanStatus` (`PENDING|CLEAN|INFECTED`), `isDeleted`.  
  - *Indexes:* `{ module: 1, recordId: 1 }`, Unique `{ storageKey: 1 }`.

### 4.5 Complaints, Solutions & Notifications
- **`complaints`**: `_id`, `complaintNumber` (unique, e.g., `CMP-2026-000142`), `title`, `description`, `category`, `priority` (`LOW|MEDIUM|HIGH|CRITICAL`), `districtId` (**scope**), `societyId` (**scope**), `pacsId` (**scope**), `departmentId`, `submittedBy`, `assignedTo` (`ObjectId -> users`), `assignedDepartmentId`, `status` (`REGISTERED|ASSIGNED|UNDER_PROCESS|SOLUTION_SUBMITTED|VERIFIED|REJECTED_REWORK|CLOSED|ESCALATED`), `dueAt` (`Date`), `escalationLevel` (`Int`), `escalatedAt`, `escalatedTo`, `attachmentIds` (`[ObjectId]`), `latestSolutionId`, `closedAt`, `closedBy`, audit fields.  
  - *Indexes:* Unique `{ complaintNumber: 1 }`, `{ districtId: 1, status: 1, dueAt: 1 }`, `{ societyId: 1, status: 1 }`, `{ pacsId: 1, status: 1 }`, `{ assignedTo: 1, status: 1 }`, `{ submittedBy: 1, createdAt: -1 }`.
- **`complaint_history`** *(Append-Only)*: `_id`, `complaintId`, `action` (`CREATED|ASSIGNED|STATUS_CHANGED|ESCALATED|REMARK|SOLUTION_SUBMITTED|VERIFIED|REJECTED|CLOSED`), `fromStatus`, `toStatus`, `fromAssignee`, `toAssignee`, `remarks`, `actorId`, `actorRole`, `createdAt`.  
  - *Indexes:* `{ complaintId: 1, createdAt: 1 }`.
- **`solutions`**: `_id`, `complaintId`, `version` (`Int`), `description`, `solutionDate`, `responsibleOfficerId`, `attachmentIds` (`[ObjectId]`), `verificationStatus` (`PENDING|VERIFIED|REJECTED`), `verifiedBy`, `verifiedAt`, `verificationRemarks`, audit fields.  
  - *Indexes:* Unique `{ complaintId: 1, version: 1 }`, `{ responsibleOfficerId: 1, verificationStatus: 1 }`.
- **`notifications`**: `_id`, `recipientUserId`, `eventType`, `module`, `recordId`, `recordRef`, `title`, `message`, `channel` (`IN_APP|EMAIL|SMS`), `deliveryStatus` (`PENDING|SENT|FAILED`), `isRead` (`Boolean`), `readAt`, `createdAt`.  
  - *Indexes:* `{ recipientUserId: 1, isRead: 1, createdAt: -1 }`, `{ deliveryStatus: 1, channel: 1 }`.
- **`notification_rules`**: `_id`, `ruleCode` (unique), `eventType`, `module`, `channels` (`[String]`), `recipientRoles` (`[String]`), `overdueDaysOffset` (`Int|null`), `isEnabled` (`Boolean`), `templateTitle`, `templateBody`, audit fields.

### 4.6 Attendance & External API Logs
- **`attendance`**: `_id`, `attendanceDate` (`YYYY-MM-DD` string / UTC midnight `Date`), `districtId` (**scope**), `societyId` (**scope**), `pacsId` (**scope**), `employeeOrEntityRef`, `status` (`PRESENT|ABSENT|LEAVE|MISSING|INCOMPLETE|DELAYED`), `rawPayload` (Mixed, sanitized), `sourceApiLogId` (`ObjectId -> api_logs`), `syncedAt`.  
  - *Indexes:* Unique `{ attendanceDate: 1, pacsId: 1, employeeOrEntityRef: 1 }`, `{ districtId: 1, attendanceDate: -1, status: 1 }`.
- **`api_logs`**: `_id`, `integrationName` (`ATTENDANCE_API|BANK_API|EMAIL|SMS`), `requestId`, `endpoint`, `httpMethod`, `requestSummary` (no secrets!), `responseStatus`, `recordsFetched`, `recordsInserted`, `recordsFailed`, `status` (`SUCCESS|FAILED|PARTIAL|RETRYING`), `errorMessage`, `retryCount`, `maxRetries`, `nextRetryAt`, `triggeredBy` (`SYSTEM|userId`), `startedAt`, `completedAt`, `durationMs`.  
  - *Indexes:* `{ integrationName: 1, startedAt: -1 }`, `{ status: 1, nextRetryAt: 1 }`.

### 4.7 Assets & File Movement
- **`assets`**: `_id`, `assetId` (unique partial, e.g., `AST-2026-000311`), `name`, `category`, `description`, `quantity` (`Int >= 1`), `location`, `districtId` (**scope**), `societyId` (**scope**), `pacsId` (**scope**), `assignedDepartmentId`, `assignedToUserId`, `purchaseDate` (nullable), `status` (`ACTIVE|TRANSFERRED|DAMAGED|DISPOSED` — `DISPOSED` mutable **only** via `assets:dispose` — `CNF-04`), `disposedAt` (`Date|null`), `disposedBy` (`ObjectId|null`), `disposalReason` (`String|null`), `remarks`, audit & concurrency (`version`) fields.  
  - *Indexes:* Partial unique `{ assetId: 1 }` (`isDeleted: false`), `{ districtId: 1, societyId: 1, pacsId: 1, status: 1 }`, `{ location: 1, category: 1 }`.
- **`asset_movements`** *(Append-Only)*: `_id`, `assetObjectId` (`ObjectId -> assets`), `assetId`, `movementType` (`ALLOCATION|TRANSFER|STATUS_CHANGE|DISPOSAL`), `fromLocation`, `toLocation`, `fromUserId`, `toUserId`, `fromDepartmentId`, `toDepartmentId`, `fromStatus`, `toStatus`, `remarks`, `actorId`, `movedAt`.  
  - *Indexes:* `{ assetObjectId: 1, movedAt: -1 }`.
- **`files`**: `_id`, `fileNumber` (unique partial, e.g., `FIL-2026-000089`), `subject`, `description`, `category`, **`originDistrictId`**, **`originSocietyId`**, **`originPacsId`** *(origin ownership — immutable after creation)*, **`currentDistrictId`**, **`currentSocietyId`**, **`currentPacsId`** *(current jurisdiction — updated on forward/return)*, `currentDepartmentId`, `currentHolderUserId`, `currentLocation`, **`pendingReceiverUserId`**, **`pendingReceiverDepartmentId`**, **`participantUserIds`** (`[ObjectId]` — indexed for fast dual-scope queries; full authoritative trail stays in `file_movements` — `PRM-01`), `status` (`REGISTERED|FORWARDED|RECEIVED|IN_PROCESS|RETURNED|APPROVED|CLOSED`), `dueAt` (`Date`), `attachmentIds` (`[ObjectId]`), `closedAt`, `closedBy`, audit & concurrency (`version`) fields.  
  - *Indexes:* Partial unique `{ fileNumber: 1 }` (`isDeleted: false`), `{ currentHolderUserId: 1, status: 1, dueAt: 1 }`, `{ currentDepartmentId: 1, currentDistrictId: 1, status: 1 }`, `{ originDistrictId: 1, status: 1 }`, `{ pendingReceiverUserId: 1, status: 1 }`, `{ participantUserIds: 1, status: 1 }`.
- **`file_movements`** *(Append-Only)*: `_id`, `fileObjectId` (`ObjectId -> files`), `fileNumber`, `action` (`REGISTERED|FORWARDED|RECEIVED_ACK|IN_PROCESS|RETURNED|APPROVED|CLOSED`), `fromUserId`, `toUserId`, `fromDepartmentId`, `toDepartmentId`, `remarks`, `movedAt`, `acknowledgedAt`.  
  - *Indexes:* `{ fileObjectId: 1, movedAt: 1 }`, `{ toUserId: 1, acknowledgedAt: 1 }`.

### 4.8 Reporting, System Settings & Audit Logs
- **`report_jobs`**: `_id`, `bullmqJobId` (string, deterministic e.g. `export:<reportJobId>`, nullable until enqueued), `reportType`, `format` (`EXCEL|PDF`), `filters` (Mixed), `scopeApplied` (Mixed — frozen snapshot of requester's scope), `requestedBy`, `status` (`QUEUED|PROCESSING|COMPLETED|FAILED`), `attachmentId` (generated file), `errorMessage`, `createdAt`, `completedAt`, `expiresAt`. Serves as the durable MongoDB job history & audit record paired with **BullMQ + Redis** queue execution (`ADR-04`), enabling `QUEUED` outage reconciliation if Redis is transiently unavailable at request time.
  - *Indexes:* `{ requestedBy: 1, createdAt: -1 }`, `{ status: 1, createdAt: 1 }`, TTL `{ expiresAt: 1 }`.
- **`system_settings`**: `_id`, `key` (unique, e.g. `session.inactivityTimeoutMinutes`, `reporting.currentPeriod`, `sla.complaintDays`), `value` (Mixed), `description`, `isPublic` (`Boolean`), `updatedBy`, `updatedAt`.
- **`audit_logs`** *(Append-Only, Immutable — `SEC-02`)*: `_id`, `actorUserId`, `actorLoginId`, `actorRole`, `action`, `module`, `recordRef`, `recordId`, `districtId`, `societyId`, `pacsId`, `previousValue` (Mixed — redacted of secrets/full bank numbers), `updatedValue` (Mixed — redacted), `outcome` (`SUCCESS|DENIED|FAILED`), `reason`, `ipAddress`, `userAgent`, `requestId`, `createdAt`.  
  - *Indexes:* `{ createdAt: -1 }`, `{ module: 1, recordRef: 1, createdAt: -1 }`, `{ actorUserId: 1, createdAt: -1 }`, `{ outcome: 1, createdAt: -1 }`.
  - *Atlas Role Enforcement (`SEC-02`):* Application connects with a **custom MongoDB Atlas role** granting **`find` + `insert` ONLY** (no `update`, `remove`, or `dropCollection`) on `audit_logs`, `complaint_history`, `asset_movements`, `file_movements`, `bank_account_history`, and `pacs_bank_status_history`, while granting normal CRUD on operational collections.
- **`counters`**: `_id` (string sequence name, e.g., `complaint_2026`), `seq` (`Int64`).

---

## 4.9 Data Integrity, Soft-Delete Rules, Transactions & Retention (`DB-04`, `DB-05`, `DB-11`)

### Master Deletion & Relationship Integrity Matrix (`DB-04`)
Because MongoDB has no native foreign keys, the Mongoose/Express service layer **must** enforce `409 MASTER_HAS_ACTIVE_REFERENCES` before soft-deleting (`isDeleted: true`) any master record (preferring `status: "INACTIVE"`):
- **`districts`**: Block if active `societies`, `pacs`, `departments`, `users`, `complaints`, `bank_accounts`, `assets`, or `files` reference `districtId`.
- **`societies`**: Block if active `pacs`, `departments`, `users`, `bank_accounts`, `complaints`, or `assets` reference `societyId`.
- **`pacs`**: Block if active `bank_accounts`, `complaints`, `attendance`, `assets`, `files`, or `users` reference `pacsId`.
- **`departments`**: Block if active `users`, `complaints`, `assets`, or `files` reference `departmentId`.
- **`roles`**: Block if active `users` reference `roleId` or `isSystemRole === true`.
- **`loan_types`**: Block if active `bank_accounts` reference `loanTypeId`.

### Multi-Document ACID Transaction Catalogue (`DB-05` — Atlas M10+ Replica Set)
| Operation | Collections Written Atomically | Precondition / Concurrency Check |
|---|---|---|
| **Create / Assign / Escalate / Close Complaint** | `counters`, `complaints`, `complaint_history`, `notifications`, `audit_logs` | `version` match (`If-Match`) on transitions |
| **Submit / Verify / Reject Solution** | `solutions`, `complaints`, `complaint_history`, `notifications`, `audit_logs` | Enforce `verifiedBy !== responsibleOfficerId` + `version` |
| **Move / Status / Dispose Asset (`CNF-04`)** | `assets`, `asset_movements`, `audit_logs` | `expectedVersion`; `status` endpoint rejects `DISPOSED` |
| **File Forward / Ack / Return / Approve / Close** | `files`, `file_movements`, `notifications`, `audit_logs` | `expectedVersion` + `PRM-01` state check |
| **User Deactivate + Handover** | `users`, `sessions` (revoke), `complaints`/`files`/`assets` (reassign), `audit_logs` | `tokenVersion++` + atomic handover |
| **PACS Profile / Status / Bank Reveal / Verify** | `pacs` / `bank_accounts` / `pacs_bank_status` + history + `audit_logs` | `expectedVersion`; never auto-mutate `pacs`/`bank_accounts` status |

### Retention & Access Summary (`DB-11`)
- **Mutable operational collections:** Soft-delete only (`isDeleted: true`); `sessions` & `password_reset_tokens` auto-expire via TTL index; `report_jobs` expire after configurable TTL (default 7 days).
- **Append-only collections (`audit_logs`, `*_history`, `*_movements`):** No deletion; cold-archive to encrypted S3 after active window (default 7 years pending `UQ-12`).

---

## 5. MongoDB `$jsonSchema` Validation Rules (`DB-06`)

All core collections enforce `$jsonSchema` (`validationLevel: "strict"`, `validationAction: "error"`):

```javascript
// 1. users ($jsonSchema)
{
  bsonType: "object",
  required: ["loginId", "fullName", "passwordHash", "pepperVersion", "tokenVersion", "roleId", "roleCode", "scope", "status", "isDeleted", "version", "createdAt"],
  properties: {
    loginId: { bsonType: "string", minLength: 3, maxLength: 64 },
    pepperVersion: { bsonType: "int", minimum: 1 },
    tokenVersion: { bsonType: "int", minimum: 1 },
    status: { enum: ["ACTIVE", "LOCKED", "DEACTIVATED"] },
    isDeleted: { bsonType: "bool" },
    scope: {
      bsonType: "object",
      required: ["type"],
      properties: { type: { enum: ["ALL", "SOCIETY", "DISTRICT", "PACS", "DEPARTMENT", "COURSE_ONLY", "SELF", "CUSTOM"] } }
    }
  }
}

// 2. departments ($jsonSchema - REQ-01)
{
  bsonType: "object",
  required: ["code", "name", "level", "status", "isDeleted", "version", "createdAt"],
  properties: {
    code: { bsonType: "string", minLength: 2, maxLength: 32 },
    name: { bsonType: "string", minLength: 2, maxLength: 150 },
    level: { enum: ["CENTRAL", "DISTRICT", "SOCIETY", "PACS", "OTHER"] },
    status: { enum: ["ACTIVE", "INACTIVE"] }
  }
}

// 3. bank_accounts ($jsonSchema - PRM-04 + SEC-01)
{
  bsonType: "object",
  required: ["ownerType", "districtId", "bankName", "ifscCode", "accountNumberEncrypted", "accountNumberLast4", "accountNumberMasked", "accountNumberHash", "status", "isDeleted", "version"],
  properties: {
    ownerType: { enum: ["PACS", "SOCIETY", "OTHER"] },
    accountNumberLast4: { bsonType: "string", minLength: 4, maxLength: 4 },
    status: { enum: ["ACTIVE", "INACTIVE", "FROZEN", "CLOSED", "UNKNOWN"] }
  },
  oneOf: [
    { properties: { ownerType: { enum: ["PACS"] }, pacsId: { bsonType: "objectId" }, societyId: { bsonType: "objectId" } }, required: ["pacsId", "societyId"] },
    { properties: { ownerType: { enum: ["SOCIETY"] }, societyId: { bsonType: "objectId" } }, required: ["societyId"] },
    { properties: { ownerType: { enum: ["OTHER"] } } }
  ]
}

// 4. pacs_bank_status ($jsonSchema)
{
  bsonType: "object",
  required: ["comparisonBatchId", "comparedAt", "districtId", "pacsId", "comparisonResult", "verificationStatus"],
  properties: {
    comparisonResult: { enum: ["MATCHED", "MISMATCH", "MISSING_BANK_RECORD", "MISSING_PACS_RECORD"] },
    verificationStatus: { enum: ["PENDING", "VERIFIED", "REJECTED", "NEEDS_ACTION"] }
  }
}

// 5. assets ($jsonSchema - CNF-04)
{
  bsonType: "object",
  required: ["assetId", "name", "category", "quantity", "districtId", "status", "isDeleted", "version"],
  properties: {
    quantity: { bsonType: "int", minimum: 1 },
    status: { enum: ["ACTIVE", "TRANSFERRED", "DAMAGED", "DISPOSED"] }
  }
}

// 6. files ($jsonSchema - PRM-01)
{
  bsonType: "object",
  required: ["fileNumber", "subject", "originDistrictId", "currentDistrictId", "status", "isDeleted", "version"],
  properties: {
    status: { enum: ["REGISTERED", "FORWARDED", "RECEIVED", "IN_PROCESS", "RETURNED", "APPROVED", "CLOSED"] }
  }
}

// 7. audit_logs ($jsonSchema - SEC-02)
{
  bsonType: "object",
  required: ["actorRole", "action", "module", "outcome", "createdAt"],
  properties: {
    outcome: { enum: ["SUCCESS", "DENIED", "FAILED"] }
  }
}
```

---

## 6. Architecture Decision Records (ADRs) Requiring Approval

| ADR ID | Decision | Options | Recommendation | Status |
|---|---|---|---|---|
| **ADR-01** | Approve **MongoDB Atlas** (`Node.js` + `Express` + `TypeScript` + `Mongoose`) with formal SRS §6 relational-DB deviation waiver | (A) MongoDB Atlas (owner-selected stack) · (B) PostgreSQL | **A** — with `DB-04` FK checks, `DB-05` ACID TXs, `DB-06` `$jsonSchema` (`docs/19`) | **PROPOSED — NOT APPROVED** *(SRS §6 waiver pending)* |
| **ADR-02** | **MongoDB Atlas Tier** for multi-document ACID transactions & continuous backups | (A) M0 Sandbox (dev only) · (B) M10+ Dedicated (staging/prod) | **A** for dev, **B** for UAT/prod (point-in-time recovery + VPC peering) | Pending Approval |
| **ADR-03** | **Attachment & Export Storage** | (A) MongoDB GridFS · (B) S3-compatible private Object Storage (AWS S3 / GCS / Cloudflare R2) | **B** — signed short-lived URLs, versioning, lower DB size/backup cost | Pending Approval |
| **ADR-04** | **Background Jobs / Cron** (Attendance sync, overdue reminders, large Excel/PDF exports) | (A) Node worker + MongoDB job collection (no Redis) · (B) **BullMQ + Redis** (with MongoDB `report_jobs`/`api_logs` durable history) | **B** — BullMQ + Redis for retries, backoff, DLQ & Redis distributed locks, paired with MongoDB durable history (`docs/07`) | **APPROVED** *(Project-Owner Technical Direction — Redis not yet provisioned)* |
| **ADR-05** | **e-Course Module Schema** | (A) Defer until SRS defined · (B) Design now | **A** — do not invent unapproved business rules (`UQ-02`) | Pending Approval |
| **ADR-06** | **Future Razorpay Integration Boundary** | (A) Isolated dormant interface only (no routes/keys/UI) · (B) Install SDK now | **A** — strictly honors User Rule 6 & SRS §13 | Pending Approval |

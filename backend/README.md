# BFMS PACS — Backend (Phases 1–3: Foundation, Auth & RBAC/Data-Scope)

> **Current Backend Status (Phases 1–3):** Foundation scaffolding (`Express`, `TypeScript strict + ESM`, `Zod` env/request validation, `Pino` structured logging, `Helmet`/`CORS`, `Mongoose` lifecycle manager, isolated `ioredis` queue & security clients, `BullMQ` 5-queue infrastructure, health probes, graceful `30s` shutdown), Phase 2 authentication/session lifecycle (`Argon2id + pepper`, asymmetric JWT + `kid`, rotating refresh tokens, CSRF, Redis rate limits & `jti` denylist, immutable auth audit logs), and Phase 3 server-side RBAC & unified Data-Scope Authorization (7 official SRS roles, 78-permission registry, `$and` query enforcement, 60s security Redis cache, and `/api/v1/permissions`, `/roles`, `/users` admin APIs — see Section 7) are implemented.
>
> **Important Boundaries:**
> - **MongoDB Atlas, Redis, and S3-compatible object storage have NOT been provisioned yet** (automated tests run against deterministic in-memory mocks unless live services are configured).
> - Phase 4+ domain business modules (uploads, complaints, solutions, masters, bank accounts, attendance, assets, files, reports), active BullMQ business workers, and payment integrations remain intentionally unimplemented.

---

## 1. Implemented Phase 1 Structure

```text
backend/
├── .env.example                 # Environment variable placeholders only (zero real secrets/URIs)
├── .prettierrc                  # Prettier formatting rules
├── eslint.config.js             # ESLint v9 flat config (TypeScript + ESM + Prettier)
├── package.json                 # Pure ESM ("type": "module"), scripts, dependencies
├── tsconfig.json                # Strict TypeScript (NodeNext, sourceMap, declaration)
├── tsconfig.build.json          # Production build config (src/ -> dist/)
├── vitest.config.ts             # Vitest ESM test runner configuration
├── README.md                    # This file
├── src/
│   ├── app.ts                   # createApp(deps) Express factory (no import-time side effects)
│   ├── server.ts                # Entrypoint: loads dotenv/env, connects DB/Redis if available, starts HTTP server & SIGTERM/SIGINT drain
│   ├── config/
│   │   ├── env.ts               # Zod env validation (parseEnv/loadEnv), TRUST_PROXY guard, Redis isolation, prod fail-fast
│   │   ├── logger.ts            # Pino structured JSON logger with sensitive-field redaction
│   │   └── security.ts          # Helmet options, CORS allowlist builder, TRUST_PROXY parser, security config summary
│   ├── database/
│   │   └── mongoose.ts          # Mongoose connection manager (pool/timeouts, events, ping health check, clean disconnect)
│   ├── redis/
│   │   ├── types.ts             # Redis client/health interfaces & exponential-jitter retry strategy
│   │   ├── queueClient.ts       # Dedicated BullMQ Redis client (REDIS_QUEUE_URL)
│   │   ├── securityClient.ts    # Dedicated fail-closed security Redis client (REDIS_SECURITY_URL, no in-memory fallback)
│   │   └── index.ts             # Dual Redis lifecycle manager (connectAll/disconnectAll/getHealth)
│   ├── queues/
│   │   ├── constants.ts         # 5 approved queues + DLQ names + retry/backoff/retention policies
│   │   ├── jobIds.ts            # Deterministic jobId builders using "__" separator (BullMQ v5 rejects ":")
│   │   ├── errors.ts            # UnrecoverableError classification for permanent 4xx errors
│   │   ├── registry.ts          # QueueRegistry factory, DLQ helper, and 30s closeAll drain
│   │   └── index.ts             # Queue barrel exports
│   ├── middleware/
│   │   ├── requestId.ts         # Validates X-Request-Id or generates UUIDv4
│   │   ├── requestLogger.ts     # pino-http request logger bound to requestId & redaction
│   │   ├── validate.ts          # Recursive NoSQL ($ / .) & prototype-pollution key guard + Zod body/query/params parser
│   │   ├── notFound.ts          # Canonical 404 NOT_FOUND responder
│   │   └── errorHandler.ts      # Canonical API-04 error handler (AppError, ZodError, malformed JSON, 413, 500)
│   ├── routes/
│   │   ├── health.routes.ts     # GET /health, /health/live, /health/ready (Cache-Control: no-store)
│   │   └── index.ts             # Centralized /api/v1 router (foundation metadata + /api/v1/health)
│   ├── modules/
│   │   └── .gitkeep             # Reserved modular-monolith domain directory (Phase 2+)
│   ├── shared/
│   │   ├── errors.ts            # Canonical API-04 ErrorCode catalog & AppError hierarchy
│   │   ├── httpResponse.ts      # Standard { success, data, meta?, error?, requestId } envelope helpers
│   │   └── asyncHandler.ts      # Typed Express async handler forwarding rejections to errorHandler
│   ├── utils/
│   │   ├── redact.ts            # Secret/URI/error sanitization helpers
│   │   └── shutdown.ts          # Idempotent SIGTERM/SIGINT graceful shutdown orchestrator (30s drain)
│   └── types/
│       ├── env.ts               # EnvConfig types
│       ├── health.ts            # Health response & DependencyHealth types
│       └── express.d.ts         # Express Request augmentation (requestId, validatedQuery)
└── tests/                       # Automated mocked unit & HTTP foundation tests (Vitest + Supertest)
```

---

## 2. NPM Scripts

Run from `d:\PC\Blogs\pacs` using `npm --prefix backend <script>` (or from `backend/`):

| Script | Command | Purpose |
|---|---|---|
| `dev` | `tsx watch src/server.ts` | Start development server with TypeScript watch |
| `build` | `tsc -p tsconfig.build.json` | Compile `src/` to `dist/` with source maps & declarations |
| `start` | `node dist/server.js` | Run compiled production build |
| `typecheck` | `tsc --noEmit -p tsconfig.json` | Strict TypeScript type checking across `src/` & `tests/` |
| `lint` | `eslint .` | Run ESLint across `src/` & `tests/` |
| `format` | `prettier --write ...` | Format `src/` & `tests/` |
| `format:check` | `prettier --check ...` | Verify Prettier formatting |
| `test` | `vitest run` | Run Phase 1 automated test suite |
| `test:watch` | `vitest` | Watch mode for automated tests |

---

## 3. Environment Configuration

Copy `backend/.env.example` to `backend/.env` for local development. **Never commit real `.env` files or secrets.**

Key validated rules (`src/config/env.ts`):
- **`NODE_ENV`:** `development` | `test` | `production`. Production mode fails fast on missing/short secrets (`AUTH_PEPPER_V<N>`, `JWT_PRIVATE_KEY_CURRENT`, `JWT_PUBLIC_KEYS_JSON`, `COOKIE_SIGNING_SECRET`, `BANK_DEK_KEY_V1`, `BANK_HMAC_PEPPER_V1`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, `REDIS_KEY_PREFIX`).
- **`TRUST_PROXY`:** Topology-specific (`false`, non-negative integer hop count, or comma-separated valid IPs/CIDRs/`loopback`/`linklocal`/`uniquelocal`). Permissive tokens (`true`, `all`, `0.0.0.0/0`, `::/0`) are **rejected in all environments**.
- **Redis Isolation:** `REDIS_QUEUE_URL` and `REDIS_SECURITY_URL` must resolve to distinct targets after URL normalization in all environments. When `REDIS_TLS_ENABLED=true`, both must use `rediss://`.
- **`CORS_ALLOWED_ORIGINS`:** Explicit `http(s)://` origin allowlist; wildcard `*` is rejected.
- **Retired Variable:** Legacy `JWT_ACCESS_SECRET` is explicitly rejected if set.
- **Password Salt/Pepper Placeholders:** `AUTH_ARGON2_SALT_LENGTH` (per-password CSPRNG byte length, `>= 16`) and versioned `AUTH_PEPPER_CURRENT_VERSION` / `AUTH_PEPPER_V<N>` (`>= 32` chars in production).

---

## 4. Health & Foundation Endpoints

All health responses set `Cache-Control: no-store` and never expose connection URIs, credentials, hostnames, or raw driver `err.message`.

- `GET /health/live` (and `GET /api/v1/health/live`): Returns `200 OK` whenever the Express process is alive (`{ success: true, data: { status: 'live', application: 'up', uptimeSeconds, timestamp }, requestId }`).
- `GET /health/ready` (and `GET /api/v1/health/ready`): Probes `database`, `redisSecurity`, and `redisQueue` in parallel. Returns `200 OK` (`status: 'ready'`) **only** when all three are `'up'`; otherwise returns `503 SERVICE_UNAVAILABLE` (`status: 'not_ready'`).
- `GET /health` (and `GET /api/v1/health`): Reports combined application and dependency status (`200 OK` `'healthy'` only when all dependencies are `'up'`; `503 SERVICE_UNAVAILABLE` `'degraded'` when any dependency is `'down'`).
- `GET /api/v1`: Returns Phase 1 foundation status metadata (`{ service: 'bfms-pacs-api', version: 'v1', phase: 'foundation' }`).

If MongoDB or Redis is not provisioned when `server.ts` starts, startup logs redacted warnings and keeps the HTTP server listening so `/health/live` returns `200` while `/health` and `/health/ready` accurately return `503` without claiming external infrastructure is provisioned.

---

## 5. Testing Scope: Mocked vs. Real Integration Tests

- **Phase 1 Automated Suite (`npm --prefix backend test`):** Runs **mocked** unit and Express/Supertest HTTP tests for environment validation, Express middleware/security headers, request validation, error/404 handling, health/readiness probes, Mongoose connection/failure behavior, isolated Redis client behavior, BullMQ queue/DLQ/4xx `UnrecoverableError` behavior, and `30s` graceful shutdown. External MongoDB and Redis servers are mocked so tests remain deterministic without provisioned infrastructure.
- **Real Integration Tests (Not Yet Enabled):** Full live integration tests against MongoDB Atlas (Replica Set), isolated HA Redis instances, and S3-compatible storage require provisioned infrastructure and formal Phase 2+ governance approvals.

---

## 6. Architecture Direction vs. Pending Governance Blockers

- **`ADR-04` (`BullMQ + Redis`):** **`APPROVED`** under Project-Owner Technical Direction (5 queues: `attendance-sync`, `notifications-dispatch`, `report-exports`, `upload-processing`, `attachment-scan`; Redis not yet provisioned and zero business workers implemented).
- **Pending Decisions (19 Tracked Items — Blocking Phase 2+ Auth & Business Modules):**
  - `ADR-01` (`UQ-03`): MongoDB Atlas vs. normalized relational database (`PROPOSED — NOT APPROVED`)
  - `ADR-02` (`UQ-12`): Production Atlas tier, scale targets, retention, RPO/RTO
  - `ADR-03`, `ADR-05` (`UQ-02`), `ADR-06`: Object storage, e-Course deferral, dormant Razorpay boundary
  - `UQ-01`, `UQ-04`–`UQ-11`, `UQ-13`, `UX-01`, `UX-02`, `PRM-05 (SA)`, `CNF-04 (SA/DU)`
- See [../docs/00-Executive-Summary-and-Approval-Checklist.md](../docs/00-Executive-Summary-and-Approval-Checklist.md) and [../docs/23-Final-Documentation-Readiness-Audit.md](../docs/23-Final-Documentation-Readiness-Audit.md) for the authoritative governance checklist.

---

## 7. Phase 3: RBAC, Data-Scope Authorization & Frontend Integration Contract

Phase 3 implements server-side Role-Based Access Control (RBAC) and unified Data-Scope Authorization under `src/modules/rbac/`, `src/middleware/requirePermission.ts`, and `src/middleware/applyDataScope.ts` without modifying frontend code or starting Phase 4 business modules.

### 7.1 Dual-Layer Server Enforcement & Middleware Sequence

All protected API routes enforce dual-layer authorization in the exact sequence:

```text
authenticate -> checkSessionActive -> checkTokenVersion -> requirePermission(perm) -> applyDataScope(options) -> validateRequest(zod) -> controller
```

- **Frontend guards are UX-only:** Menu visibility, route guards, and disabled buttons in the React SPA NEVER grant security authority. Every request is re-evaluated server-side against authoritative MongoDB state (with optional 60-second TTL caching on the isolated `REDIS_SECURITY_URL` client).
- **Client non-trust invariant:** Never trust client-supplied `roleCode`, `roleId`, `permissions`, `districtId`, `societyId`, `pacsId`, or `departmentId` headers/query/body parameters or decoded JWT claims as authorization proof. Data scopes and effective permissions are derived strictly from the authenticated database `User`, active `Role`, and `Department` records.
- **No wildcard permissions & default-deny:** Wildcards (`*`, `<module>:*`) are rejected. Only exact `module:action` codes in `PERMISSION_REGISTRY` (78 explicit permissions across 18 modules) are valid. `User.denyPermissions` always overrides `Role.permissionCodes` and `User.allowPermissions`.

### 7.2 Strictly Seven Official SRS Roles

Only the **7 official SRS roles** are recognized; `OPERATOR_PREVIEW` is explicitly **not supported** and fails closed (`400` on validation, `403` on authorization):

1. `CENTRAL_ADMIN` (default & only allowed scope: `ALL`)
2. `SOCIETY_ADMIN` (default: `SOCIETY`; allowed: `SOCIETY`, `DEPARTMENT`, `CUSTOM`)
3. `CEO_DRC` (default: `DISTRICT`; allowed: `DISTRICT`, `SOCIETY`, `DEPARTMENT`, `CUSTOM`)
4. `DISTRICT_USER` (default: `DISTRICT`; allowed: `DISTRICT`, `DEPARTMENT`, `CUSTOM`)
5. `PACS_USER` (default: `PACS`; allowed: `PACS`)
6. `ECOURSE_USER` (default: `COURSE_ONLY`; allowed: `COURSE_ONLY`)
7. `OTHER_USER` (default: `CUSTOM`; allowed: `CUSTOM`, `DEPARTMENT`, `SELF`)

### 7.3 Session Bootstrap (`GET /api/v1/auth/me`) & Administrative RBAC Endpoints

- **`GET /api/v1/auth/me`:** Returns `{ user: { id, loginId, fullName, email?, roleCode, scope, status, mustChangePassword, lastLoginAt }, sessionId }` from authoritative MongoDB state after `authenticate`. Frontend shells should use `/auth/me` to hydrate session UI state rather than decoding JWT claims for authorization.
- **Protected Administrative Endpoints (`/api/v1`):**
  - `GET /api/v1/permissions` (`roles:configure` — `CENTRAL_ADMIN` only; never public)
  - `GET /api/v1/roles`, `GET /api/v1/roles/:id`, `POST /api/v1/roles`, `PATCH /api/v1/roles/:id` (`roles:configure` + `applyDataScope({ resource: 'roles' })`; `Role.code` is immutable; `CENTRAL_ADMIN.defaultScopeType` remains `'ALL'` and retains `roles:configure`)
  - `GET /api/v1/users`, `GET /api/v1/users/:id` (`users:view` + `applyDataScope({ resource: 'users' })`)
  - `PATCH /api/v1/users/:id` (`users:update` + `applyDataScope({ resource: 'users' })`; rejects `status` and client `roleId`; prevents self-escalation and cross-privilege escalation; bumps `tokenVersion++`, revokes active sessions, invalidates Redis cache, and writes fail-closed `USER_ROLE_SCOPE_UPDATED` audit log)

### 7.4 Frontend HTTP Status, Error & Concurrency Handling

Frontend clients MUST handle the canonical Phase 3 error codes (`{ success: false, error: { code, message, details }, requestId }`):

| HTTP | Canonical `error.code` | Required Frontend Handling |
|---|---|---|
| `401` | `AUTH_SESSION_EXPIRED` | Session expired, revoked (`tokenVersion` bumped after role/scope change), or unauthenticated — attempt token refresh once or clear in-memory token and redirect to login. |
| `403` | `FORBIDDEN` | Authenticated user lacks `module:action` permission or attempted cross-jurisdiction / IDOR / escalation access — display access-denied state without leaking sensitive details. |
| `403` | `SCOPE_EMPTY_DENIED` | User has `CUSTOM` or `COURSE_ONLY` scope with an empty allowlist (`PRM-03`) — block operational data views and instruct administrator to assign scope items. |
| `409` | `CONFLICT_STALE_VERSION` | Optimistic concurrency mismatch on `PATCH /roles/:id` or `PATCH /users/:id` (`API-02`) — re-fetch latest record (`ETag: "v<version>"`) and prompt user to review before retrying with updated `If-Match` or `expectedVersion`. |
| `503` | `SERVICE_UNAVAILABLE` | Authoritative MongoDB authorization check failed (fail-closed) — show temporary service-unavailable state; do NOT cache or assume access. |

**Optimistic Concurrency Contract (`ETag` / `If-Match` / `expectedVersion`):**
- `GET /roles/:id`, `POST /roles`, `PATCH /roles/:id`, `GET /users/:id`, and `PATCH /users/:id` return `ETag: "v<version>"` and `version` in JSON.
- `PATCH /roles/:id` and `PATCH /users/:id` require either `If-Match: "v<version>"` (or `"<version>"`) or `body.expectedVersion`.

### 7.5 Special Module & Policy Rules for UI Integration

- **Separated Privileged Flows:**
  - **User Status vs. Role/Scope:** `PATCH /api/v1/users/:id` (`users:update`) strictly rejects `status`; user activation/lock/deactivation belongs solely to `users:change_status`.
  - **PACS Profile vs. Status (`PRM-05`):** PACS profile editing uses `pacs:update_profile` and must never mutate `status`; operational status changes require `pacs:change_status`.
  - **Asset Updates/Forwarding vs. Disposal (`CNF-04`):** Regular edits/transfers use `assets:update` / `assets:forward`; asset disposal is strictly separated under `assets:dispose`.
  - **Bank Accounts Masked Default vs. Sensitive Reveal (`PRM-04`, `SEC-07`):** Default views (`bank_accounts:view`) return masked account details (`accountNumberEncrypted` excluded). Unmasking requires both `bank_accounts:view` and `bank_accounts:reveal_sensitive`, a justification `reason` (`>= 10` chars), optional step-up MFA readiness, audited `BANK_ACCOUNT_REVEALED` logging, and `Cache-Control: no-store` responses.
- **`CEO_DRC` User Directory Projection (`PRM-07`):** When a `CEO_DRC` actor queries `GET /users` or `GET /users/:id`, `allowPermissions` and `denyPermissions` (as well as sensitive auth secrets) are excluded server-side.
- **Strictly `SELF`-Scoped Notifications (`PRM-06`):** `notifications` queries are unconditionally scoped to `recipientUserId === req.auth.userId` for all 7 roles, including `CENTRAL_ADMIN`.
- **Dual-Scope Official Files (`PRM-01`):** Official file visibility spans origin jurisdiction, current jurisdiction, current holder, department/district receiver, and prior participants (`filesPolicy` enforces `canForwardFile`, `canAcknowledgeFile`, `canReturnFile`).

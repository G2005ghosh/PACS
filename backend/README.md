# BFMS PACS — Backend (Phase 1 Foundation)

> **Phase 1 Status:** Backend foundation scaffolding implemented (`Express`, `TypeScript strict + ESM`, `Zod` env/request validation, `Pino` structured logging, `Helmet`/`CORS`, `Mongoose` lifecycle manager, isolated `ioredis` queue & security clients, `BullMQ` 5-queue infrastructure, health probes, and graceful `30s` shutdown).
>
> **Important Boundaries:**
> - **MongoDB Atlas, Redis, and S3-compatible object storage have NOT been provisioned yet.**
> - Phase 1 intentionally contains **zero** authentication/JWT/OIDC handlers, **zero** RBAC/permission seeding, **zero** Mongoose business collections/schemas, **zero** payment integrations, and **zero** active background workers executing simulated jobs.
> - Phase 2+ domain/auth implementation remains blocked until the remaining pending stakeholder & governance decisions are formally approved.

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

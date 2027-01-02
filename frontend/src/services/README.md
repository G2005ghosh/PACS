# Frontend Services

This directory contains the frontend API integration layer targeting `/api/v1/*`:

- `apiClient.ts` — Centralized `fetch` client with in-memory-only access/CSRF token handling, credentialed `HttpOnly` cookie requests, and single-flight refresh-token rotation mutex.
- `authApi.ts` & `authMapper.ts` — Live authentication integration (`/api/v1/auth/csrf`, `/login`, `/refresh`, `/logout`, `/me`, `/verify`, `/sessions`, `/password/*`).
- `healthApi.ts` — Live readiness probe (`/api/v1/health/ready`) for Atlas MongoDB & Redis dependency status.
- `rbacApi.ts` — Live RBAC directory & role/permission integration (`/api/v1/users`, `/api/v1/roles`, `/api/v1/permissions`).
- `auditService.ts` — Redaction & IST timestamp formatting utilities for audit events.

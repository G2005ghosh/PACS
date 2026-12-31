# CLAUDE.md — BFMS PACS Repository Rules

## Current Project Phase
- **ACTIVE:** Review-only UI/UX prototype (`frontend/`) on branch `main` (originally prototyped on `feature/review-only-ui-prototype`) + architecture documentation (`docs/00–22`).
- **PAUSED:** Production backend (`backend/`), MongoDB Atlas models, real authentication, and external integrations are **NOT APPROVED** to begin.

## Non-Negotiable Architecture Rules
1. **Do NOT implement backend code, MongoDB connections, or payment integrations** until `ADR-01`, `ADR-02`, `UQ-01`, `UQ-10`, and Bucket 2 pre-coding items in `docs/10-Pre-Prototype-Readiness-and-Action-Plan.md` are formally approved.
2. **Dual-layer authorization (RBAC + Data Scope):** Never rely on frontend menu hiding alone; future Express routes must enforce `authenticate → checkTokenVersion → requirePermission → applyDataScope`.
3. **Zero fake data in production dashboards;** never show `0` for unavailable attendance data.
4. **Zero hardcoded master data** for Districts, Societies, PACS, Departments, or Loan Types.
5. **No automatic status changes** on PACS or bank accounts from comparison screens.
6. **Separate privileged operations:** `pacs:change_status` vs. `pacs:update_profile`, and `assets:dispose` vs. `assets:update`/`forward`.
7. **Sensitive bank data:** Always masked by default; AES-256-GCM + AAD + HMAC blind index in future backend; audited reveal only (`UQ-10`).
8. **Razorpay out of scope:** Keep only a dormant adapter boundary — zero SDK, keys, routes, or payment UI.
9. **SRS Preservation:** Do not delete, rename, or rewrite original SRS requirements in `docs/` or `BFMS_Pacs_System.docx`.

## Frontend Commands
```powershell
cd frontend
npm install
npm run dev
npm run typecheck
npm run build
```

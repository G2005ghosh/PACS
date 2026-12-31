# BFMS PACS — Centralized Cooperative Society & PACS Management System

**Current Branch:** `main` *(historical UI prototype developed on `feature/review-only-ui-prototype`)*<br/>
**Status:** **Review-Only UI/UX Prototype & Architecture Pack — NOT Approved for Production Coding**

---

## Repository Structure

```text
pacs/
├── frontend/            # Review-only React + TypeScript + Vite UI/UX prototype (DEMO DATA)
├── backend/             # Planned Node.js + Express + TypeScript + MongoDB Atlas + Redis + BullMQ docs ONLY (NO code)
├── docs/                # SRS analysis, architecture, RBAC, DB, security, audits & reports (00–22)
├── BFMS_Pacs_System.docx# Original source SRS v1.0
├── CLAUDE.md            # Repository architecture rules & non-negotiables
├── README.md            # This file
└── .gitignore           # Root ignore rules
```

## Quick Start — Review-Only Frontend Prototype

```powershell
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).  
Use the **DEV ROLE PREVIEW** dropdown in the top bar to preview all 7 SRS roles + provisional Operator Preview.

> **Important:** All frontend data is fictional (`DEMO DATA — NOT LIVE GOVERNMENT DATA`). No backend API, MongoDB Atlas database, Redis instance, real authentication, or payment gateway is connected.

## Documentation Index

Start with [docs/00-Executive-Summary-and-Approval-Checklist.md](docs/00-Executive-Summary-and-Approval-Checklist.md) and [docs/11-UI-UX-Prototype-Implementation-Report.md](docs/11-UI-UX-Prototype-Implementation-Report.md).

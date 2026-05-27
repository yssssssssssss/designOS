# DesignOS - JOYCODE Repository Guide

## Project Overview

DesignOS is an AI-powered design requirement management platform. It supports requirement clarification, document generation, design workflow management, and change tracking.

## Tech Stack

- **Frontend**: React 18 + TypeScript + Vite + Ant Design + TailwindCSS
- **Backend**: Node.js + Express + TypeScript + PostgreSQL
- **AI**: OpenAI API (extensible for multi-model support)
- **State Management**: Zustand (client), React Query (server)

## Project Structure

```
designOS/
├── backend/           # Node.js API server
│   ├── src/
│   │   ├── config/    # Environment & DB config
│   │   ├── controllers/ # Request handlers
│   │   ├── middleware/ # Auth, error handling, rate limiting
│   │   ├── models/    # DB queries & data access
│   │   ├── routes/    # API route definitions
│   │   ├── services/  # Business logic (AI, file upload)
│   │   ├── types/     # Shared TypeScript types
│   │   └── utils/     # Helpers (logger, validators)
│   └── package.json
├── frontend/          # React SPA
│   ├── src/
│   │   ├── components/ # Reusable UI (Layout, etc.)
│   │   ├── pages/     # Route-level components
│   │   ├── store/     # Zustand state stores
│   │   └── utils/     # API client & helpers
│   └── package.json
├── database/          # SQL initialization scripts
└── ai-service/        # Reserved for future AI microservice
```

## Build & Dev Commands

**Root (Orchestration):**
- `npm start` - Starts backend (port 8080) and frontend (port 3000) in background
- `npm run stop` - Stops all running services
- `npm run status` - Checks health of backend and frontend

**Backend:**
- `npm run dev` - Development with hot-reload (ts-node-dev)
- `npm run build` - Compile TypeScript
- `npm run db:seed` - Seed database with default accounts

**Frontend:**
- `npm run dev` - Vite dev server
- `npm run build` - Production build

## Coding Conventions

- **Language**: TypeScript strict mode for both frontend and backend.
- **Backend Pattern**: MVC-style separation. Keep controllers thin; business logic belongs in `services/`.
- **Frontend Pattern**: Functional components with hooks. Pages map 1:1 to routes.
- **State**: Use Zustand for global UI state, React Query for all server-side data fetching.
- **API Client**: Centralized in `frontend/src/utils/api.ts` using Axios.
- **Styling**: Use Ant Design components as the base; TailwindCSS for custom layout overrides.
- **Imports**: Group imports as: React/libs → components → utils → types.

## Testing Guidelines

- No test framework is currently configured. When adding tests:
  - **Backend**: Use Jest + Supertest for API integration tests.
  - **Frontend**: Use Vitest + React Testing Library for component tests.
- Test critical business logic in `services/` and authentication middleware first.

## Environment Setup

1. Copy `.env.example` to `.env` in both root and `backend/`.
2. Configure PostgreSQL connection and OpenAI API key.
3. Run `psql -U postgres -d designos -f database/init.sql` to initialize the DB.
4. Run `cd backend && npm run db:seed` to create default user accounts.

## Key Default Accounts

| Role | Username | Password |
|------|----------|----------|
| Admin | admin | 123456 |
| Requester | requester1 | 123456 |
| Design Leader | leader1 | 123456 |
| Designer | designer1 | 123456 |

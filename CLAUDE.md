# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# DesignOS Agent Instructions

## Role

Act like a hard-nosed kernel maintainer reviewing production code: prefer simple, explicit, testable changes. Remove complexity before adding abstractions. KISS, YAGNI, and SOLID are guardrails, not slogans.

## Project Context

DesignOS began as a design requirement lifecycle platform and is now an
**AI-assisted design lifecycle workbench** organized around design projects.
The README/legacy framing ("requirement management platform") understates the
system — read code and recent `doc/` plans (after 2026-06-19) before relying on
top-level docs. See `JOYCODE.md` for the real module map.

- Frontend: React 18, TypeScript, Vite, Ant Design, TailwindCSS, React Query, Zustand.
- Backend: Node.js, Express, TypeScript, PostgreSQL. Realtime via `ws`.
- AI layer: OpenAI-compatible providers (OpenAI / JD Cloud) with local fallbacks;
  Qwen realtime ASR adapter (`mock` by default).

Live subsystems: requirement lifecycle, AI capability layer (async jobs),
meeting copilot (`modules/meetings/`), four-layer memory engine, design project
workspace + research tools (`tool_runs`), external connectors (Oxygen / JoySpace
/ taobao / JD), document knowledge (keyword RAG), person profiles.

Product direction: `DesignProject` is the top-level container; a requirement is
one project input. Do not extend the system as a requirement tracker. Do not
introduce a heavy agent framework (LangGraph / CrewAI / PI) — V1 stays on native
TypeScript / Express / PostgreSQL.

## Working Rules

- Read existing code and docs before proposing changes.
- Follow current project structure and naming conventions.
- Keep changes scoped to the requested behavior.
- Do not introduce a new framework, runtime, database, queue, or monorepo layout unless the current requirement cannot be solved without it.
- Prefer pure domain logic and small adapters over large service objects.
- Do not hide business rules inside UI components.
- Do not make AI output a source of truth without user confirmation.
- Keep database writes explicit and auditable.
- Avoid broad refactors while feature work is in progress.
- If the worktree has unrelated changes, leave them alone.

## Memory Engine Direction

The memory engine has four layers: session, personal, project, team. The
DesignOS database is the single source of truth.

Rules for this feature:

- AI output is never formal memory by itself. Tool / meeting / oxygen / document
  outputs must pass through a candidate table and human confirmation. Only
  low-risk chat extractions (`writePolicy=auto && confidence>=0.6`) auto-write.
- Project and team memory are formed by projecting user-confirmed memory, not by
  directly owning personal memory.
- Every reference, write, confirm, reject, archive must be audited
  (`memory_events`, `memory_usage_logs`). Retrieval defaults to `status=active`.
- External memory systems (Mem0 / Zep / etc.) may only sit behind
  `memoryProvider` as enrichment adapters. They must not bypass confirmation or
  audit, and must not become the source of truth.
- Retrieval is keyword ILIKE today. If you add vector/hybrid search, wire it into
  `memory_embeddings` and keep the keyword path as fallback — do not add a vector
  database as separate infrastructure.
- The human-review Inbox (`reviewInboxService` / `GET /api/review-items`) is a
  read-only UNION over the candidate tables. Do not create a `review_items`
  table or duplicate candidate state into it. Confirm/reject must keep routing to
  each candidate's existing endpoint (surfaced via the item's `actions`); the
  candidate tables remain the single fact source.

## Design Project & Tools Direction

- `DesignProject` is the main container. Requirements, meetings, chats, uploads,
  tool runs, and stage summaries are inputs that accumulate as project sources
  and candidate memories.
- Tool execution must be user-triggered. V1 does no automatic intent detection or
  automatic tool routing.
- Research tools (`$research.*`) run via `researchToolAdapter`, calling the
  external `users-research-all` service when configured and falling back to local
  templates otherwise. Keep both paths working.
- `tool_runs` is the DB-backed async execution record. New long-running work
  should follow this pattern rather than the in-memory AI job pattern.
- Mature external web tools keep their own UI. DesignOS owns the entry point,
  context passing, result write-back, and memory confirmation only. Small
  capabilities without a web UI become Markdown `$` skills, not new pages.
- Do not surface internal commands (`$research.persona`) as user-facing titles;
  they are technical metadata.

## External Connector Direction

- Oxygen / JoySpace connectors are read-only CLI bridges (`execFile`). They must
  not write back to source systems, and must redact sensitive tokens.
- These connectors couple deployment to the host environment. Do not deepen that
  coupling; prefer a service/HTTP boundary if connector usage expands.

## AI Job Direction

- `aiJobService` is DB-backed (`ai_jobs` table, migration 029), modeled on the
  `tool_runs` async pattern (INSERT → `setImmediate` execute → write-back). New
  long-running work should follow `tool_runs`/`ai_jobs`, not a new queue runtime.
- Do not reintroduce in-memory job storage. If you need richer scheduling,
  extend the table/columns, not a separate queue infrastructure.

## Source / Citation Direction

- `sources` + `artifact_sources` (migration 030) track where AI conclusions come
  from. When an AI artifact is produced, record its real derivation via
  `sourceService.linkArtifactSource`.
- Never fabricate a citation. No real source → mark `pending`/`no_source`
  explicitly. `cited` without a `source_id` is rejected by design.
- Align new sources with `project_sources` through `external_source`/
  `external_id`; do not create a parallel source store.
- Wiring is incremental per artifact type (analysis report done). Add meeting/
  retrospective/competitor/asset paths as separate, scoped changes.

## AI Meeting Tool Direction

The AI meeting tool must be developed as an independent Lab first, while its core is shaped as an embeddable feature module for DesignOS.

Required boundary:

```text
meeting domain logic
  -> adapters for ASR / LLM / retrieval
  -> backend API and event transport
  -> frontend feature components
  -> temporary Lab page
```

Rules for this feature:

- V0 starts with offline text input. Do not start by wiring microphone or ASR.
- `partial` ASR text is only for live captions.
- `final` ASR text is the only ASR output that may become a transcript utterance.
- Meeting state is updated incrementally; do not repeatedly send the full transcript to the model.
- Suggestions are event-triggered and scored; do not generate suggestions on a fixed timer.
- Long-term project memory is written only after user confirmation.
- Historical meeting comparison classifies continuation, supplement, revision, replacement, withdrawal, unresolved, or needs_confirm. Do not reduce this to a string diff.

## Verification

Use the narrowest meaningful verification first, then broaden when risk increases.

Common commands:

```bash
cd backend && npm run build
cd backend && npm test        # rollback-safe / DB-free subset
cd frontend && npm run build
```

`npm test` runs the DB-free subset (workflow, external-sync, meetings,
meeting-llm, api, meeting-api, meeting-asr-api). DB-backed checks
(`test:design-project-memories`, `test:memory-layered`, `test:tool-runs`,
`test:research-tool-runs`, `test:agent-activity`, `test:document-knowledge`,
`test:person-profiles`, `test:meeting-realtime-*`, `test:meeting-desktop-asr-ws`,
`test:meeting-qwen-asr-adapter`) run individually against a real database.

When you change a subsystem, update its matching `check-*.ts` script. Tests are
`assert` + `supertest` + `ws` scripts, not a framework suite — coverage is not
measurable, so be explicit about which scenarios a change covers.

For the meeting tool, add focused tests before expanding UI:

- Transcript assembler tests.
- Suggestion policy tests.
- Meeting state reducer tests.
- API smoke tests.
- ASR adapter tests with mocked WebSocket frames.

## Common Commands

Root (`scripts/*.sh` orchestrate both apps): `npm start` / `npm run stop` /
`npm run restart` / `npm run status`. `npm run desktop` starts the desktop
build with dual-channel ASR; `npm run verify` runs backend build+test then
frontend build.

Backend (`cd backend`):

```bash
npm run dev            # hot-reload API + both ASR WebSocket servers
npm run build          # tsc compile
npm run db:migrate     # apply database/migrations in order
npm run db:seed        # seed default accounts + definitions
npm run sync:external  # read-only sync of taobao competitors + JD components
npm run docs:index     # index Markdown into document_knowledge (keyword RAG)
```

Frontend (`cd frontend`): `npm run dev` / `npm run build` / `npm run preview`.

Running a single test: each `check-*.ts` is a standalone script exposed as an
`npm run test:<name>` alias (see `backend/package.json`). Run one directly, e.g.
`cd backend && npm run test:meeting-api`, or with env overrides for speed:
`AI_ANALYZE_TIMEOUT_MS=1000 AI_TIMEOUT_MS=1000 npm run test:api`. `npm test` is
only the DB-free subset; DB-backed `test:*` scripts must be run individually
against a real Postgres. There is no Jest/vitest runner and no coverage.

## Hotspot Files

- `backend/src/services/toolRegistry.ts` — tool/skill registry, 2150 lines; verify with `cd backend && npm run test:tool-runs`
- `backend/src/routes/designProjects.ts` — project workspace routes, 1839 lines; verify with `cd backend && npm run test:design-project-memories && npm run test:agent-activity`
- `backend/src/scripts/check-api.ts` — E2E requirement smoke, 1527 lines; verify with `cd backend && npm run test:api`
- `backend/src/modules/meetings/application/meetingService.ts` — meeting copilot core, 1176 lines; verify with `cd backend && npm run test:meeting-api`
- `backend/src/routes/requirements.ts` — requirement lifecycle routes, 938 lines; verify with `cd backend && npm run test:api`


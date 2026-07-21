# DesignOS - JOYCODE Repository Guide

## Project Overview

DesignOS started as a design requirement management tool and has grown into an
**AI-assisted design lifecycle workbench**. It covers the requirement lifecycle,
but the system is now organized around **design projects** that actively call
tools, passively accumulate sources and memories, and project user-confirmed
knowledge into project and team memory.

The codebase is larger than a requirement tracker. Treat the modules below as the
real surface area, not the legacy "requirement platform" framing.

## Tech Stack

- Frontend: React 18, TypeScript, Vite, Ant Design, TailwindCSS
- Client state: Zustand. Server state: React Query
- Backend: Node.js, Express, TypeScript, PostgreSQL
- Realtime: `ws` WebSocket servers attached to the same HTTP server
- AI: OpenAI-compatible providers (OpenAI / JD Cloud), with local fallbacks
- ASR: Qwen realtime (DashScope) adapter, `mock` by default

## Subsystems (real module map)

1. **Requirement lifecycle** — `services/requirementWorkflow.ts`,
   `services/requirementService.ts`. 12-state machine with role guards.
2. **AI capability layer** — `services/ai.ts` (clarify / analysis / full-cycle),
   `services/aiJobService.ts` (async jobs). Tiered strategy with local fallback.
3. **Meeting Copilot** — `modules/meetings/` (domain / application / transport).
   Transcript assembly, dedupe, realtime ASR, semantic extraction, meeting state,
   scored suggestions, memory candidates.
4. **Research orchestration** — `modules/research/` (domain / application / transport).
   Project-bound research runs, structured task understanding, decision graph,
   capability selection, versioned confirmation, serial Skill/Tool execution,
   step approval/retry, report provenance, and execution timeline.
5. **Memory engine** — `services/memoryEngine.ts`, `memoryRetriever.ts`,
   `chatMemoryExtractor.ts`, `chatMemoryService.ts`, `memoryEvents.ts`.
   Four layers (session / personal / project / team) with candidate governance.
6. **Design project workspace** — `routes/designProjects.ts`,
   `services/toolRegistry.ts`, `researchToolAdapter.ts`, `projectSourceService.ts`.
   Projects, research tools, tool runs, agent activity timeline.
7. **External integration** — `services/externalKnowledgeSync.ts` (taobao / JD),
   `oxygenConnector.ts`, `joyspaceConnector.ts`, `documentKnowledgeService.ts`.
8. **Person profiles** — `modules/person-profiles/` (behavior-based profiles).
9. **Libraries & skills** — competitors, design assets, Markdown `$` skills
   (`services/markdownSkillRegistry.ts`).

## Project Structure

```text
designOS/
├── backend/
│   ├── src/
│   │   ├── config/       # Runtime config + production safety checks
│   │   ├── middleware/   # Auth, roles, rate limit
│   │   ├── routes/       # Express route modules mounted in app.ts
│   │   ├── modules/      # DDD-style features: meetings/, person-profiles/, research/
│   │   ├── scripts/      # Migration, seed, sync, and check-* test scripts
│   │   ├── services/     # Business logic: AI, jobs, workflow, memory, tools
│   │   ├── types/        # Shared backend TypeScript types
│   │   └── utils/        # DB, access control, validation, upload, HttpError
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/   # Shared UI (Layout, PersonRequirementGraph)
│   │   ├── features/     # meeting-copilot/ feature module (api, hooks, components)
│   │   ├── hooks/        # UI hooks
│   │   ├── pages/        # Route-level pages (projects, tools, memory, meetings)
│   │   ├── store/        # Zustand stores (auth, theme)
│   │   └── utils/        # Axios client, AI job polling, display metadata
│   └── package.json
├── database/
│   ├── init.sql          # 33 core tables
│   └── migrations/       # 001..036 incremental migrations
├── doc/                  # Plans, TODOs, decision records (source of truth for intent)
└── scripts/              # Local start/stop/status helpers
```

There are no `controllers/` or `models/` directories. Route modules call focused
service functions; services own business rules. The `meetings` and
`person-profiles` features are isolated as modules with domain / application /
transport layers — prefer this structure when a feature grows beyond a service.

## Build & Dev Commands

Root: `npm start` / `npm run stop` / `npm run restart` / `npm run status`.

Backend:

- `npm run dev` - hot reload API server (also starts both ASR WebSocket servers)
- `npm run build` - compile TypeScript
- `npm run db:migrate` - run SQL migrations in order
- `npm run db:seed` - seed default accounts and definitions
- `npm run sync:external` - sync taobao competitors + JD components (read-only)
- `npm run docs:index` - index Markdown docs into document_knowledge
- `npm run sync:tool-memories[:dry-run]` - backfill tool memory candidates
- `npm test` - workflow + external-sync + meetings + meeting-llm + api +
  meeting-api + meeting-asr-api (the DB-free / rollback-safe subset)

Frontend: `npm run dev` / `npm run build` / `npm run preview`.

## API Surface (mounted in `backend/src/app.ts`)

```text
/api/auth                 /api/requirements         /api/requirement-definitions
/api/chat                 /api/users                /api/dashboard
/api/competitors          /api/assets               /api/external-sync
/api/design-projects      /api/tools                /api/skills
/api/document-knowledge   /api/connectors           /api/meetings
/api/review-items         /api/research
```

Two WebSocket servers attach to the HTTP server in `backend/src/index.ts`:

- `/api/meetings/:id/asr/realtime` - browser single-channel ASR
- `/api/meetings/:id/asr/desktop-realtime` - desktop dual-channel (mic + system)

Meeting decision loop endpoints (all reuse the single meeting access check):

- `GET /api/meetings/goal-presets` - five read-only system presets
- `GET /api/meetings/:id/workspace` - one-shot snapshot (goal, paginated transcript,
  semantic events, state, suggestions, latest summary, candidates) for history replay
- `GET /api/meetings/:id/briefing` - user-triggered pre-meeting briefing (read-only)
- `GET /api/meetings/:id/relation-candidates` - target picker for cross-meeting relations
- `PATCH /api/meetings/:id/memory-updates/:updateId` - edit a `pending` candidate
  (title/content/`outcomeMetadata`); writes `candidate_edited`
- `POST .../confirm` - confirm; optional `relation.{kind, targetProjectMemoryId}`
  projects `outcome_metadata` into `project_memories.metadata` and applies the
  deterministic relation mapping (see Meeting Model)
- `PATCH .../execution` - close the loop: only for `confirmed` `action_item`; writes
  execution status to `project_memories.metadata` (single source of truth)
- `GET /api/design-projects/:id/meeting-attention` - read-only attention (scheduled,
  pending, overdue/incomplete actions, unresolved risks)
- `GET /api/design-projects/:id/meeting-metrics` - read-only closed-loop summary

## Data Model (by domain)

- **Identity / org**: `users`, `teams`, `team_members`, `business_stakeholders`,
  `project_stakeholders`
- **Projects / requirements**: `design_projects`, `requirements`,
  `requirement_changes`, `requirement_definitions`, `activity_logs`, `comments`,
  `notifications`
- **Chat**: `chat_sessions`, `chat_messages`
- **Memory**: `user_memories`, `project_memories`, `team_memories`,
  `chat_session_memories`, `memory_source_events`, `memory_events`,
  `memory_usage_logs`, `memory_relations`, `memory_embeddings` (reserved,
  `REAL[]` column, no embedding code yet — see M1, deferred),
  candidate tables: `tool_memory_candidates`, `team_memory_candidates`,
  `meeting_memory_update_candidates`, `project_retrospective_candidates`
- **Tools / sources**: `tool_runs`, `project_sources`, `ai_jobs`,
  `sources` + `artifact_sources` (unified AI-output citation tracking)
- **Research orchestration**: `research_runs` (run truth source),
  `task_decision_states` (versioned decision-node evaluations), and
  `research_execution_steps` (immutable attempts). Confirmed plans execute
  serially; real Tool evidence is linked through `sources` / `artifact_sources`.
- **Profiles**: `person_profile_snapshots`, `person_profile_dirty_events`
- **Libraries**: `design_assets`, `competitor_references`
- **Document knowledge (keyword RAG)**: `document_collections`,
  `document_sources`, `document_chunks`, `document_index_jobs`
- **Meetings**: created across migrations 008/009/010/012/013; migration 036
  (meeting decision loop) adds `meeting_goals.preset_key` / `scheduled_at` /
  `duration_minutes`, `meeting_memory_update_candidates.outcome_metadata` (JSONB),
  and an action-item due-date index on `project_memories`.

`design_projects` is the top-level container; a requirement carries
`design_project_id` and is treated as one project input among many.

## AI Job Model

AI-heavy actions are asynchronous and return `202` + `data.job.id`:

- `POST /api/requirements/clarify-session`
- `POST /api/requirements/clarify-session/generate-report`
- `POST /api/requirements/:id/generate-analysis`
- `POST /api/requirements/:id/generate-full-cycle`

Poll `GET /api/requirements/ai-jobs/:jobId`.

> `aiJobService` is DB-backed (`ai_jobs` table, migration 029): `enqueueAiJob`
> inserts a `queued` row then runs the work in a `setImmediate` callback, writing
> `running` → `completed`/`failed` with the result/error. Rows older than 30
> minutes are cleaned up on the next enqueue. This survives restart and is
> queryable across instances. It is modeled on the `tool_runs` async pattern
> (INSERT → background execute → write-back); new long-running work should follow
> `tool_runs`/`ai_jobs`, not a new queue runtime.

## Source / Citation Model

`sources` + `artifact_sources` (migration 030) make AI outputs traceable:

- `sources` is a deduplicated record of citable facts (idempotent upsert on
  `external_source` + `external_id`); `artifact_sources` links an AI artifact
  (e.g. `analysis_report`) to the sources it was derived from.
- `citation_status` is explicit: `cited` (real `source_id`), `pending`, or
  `no_source`. Linking `cited` without a `source_id` is rejected — **never
  fabricate citations** (aligns with the memory rule: AI output is not a fact
  source by itself).
- Wired into `requirementService.generateRequirementAnalysis` (best-effort, does
  not block report generation); read via `GET /api/requirements/:id/sources`.
- Aligns with `project_sources` through `external_source`/`external_id`. Other
  artifact paths (meeting summary, retrospective, competitor/asset recs) are
  incremental and not yet wired.

## Memory Model (hard rules)

- Four layers: session (`chat_session_memories`, ~14d TTL), personal
  (`user_memories`), project (`project_memories`), team (`team_memories`).
- The DesignOS database is the single source of truth. External memory systems
  may only act as enrichment adapters behind `memoryProvider`.
- Tool/meeting/oxygen/document outputs go through **candidate** tables and
  require human confirmation before becoming formal memory. Only low-risk chat
  extractions with `writePolicy=auto && confidence>=0.6` auto-write.
- Human-review Inbox (`GET /api/review-items`, `services/reviewInboxService.ts`)
  is a **read-only UNION** over the four candidate tables — it does not own a
  `review_items` table. Each item carries `actions.confirm`/`actions.reject`
  pointing back to the candidate's existing confirm/reject endpoint; the
  candidate tables stay the single fact source. Visibility: project-scoped
  candidates need project-manage role; personal tool candidates only to their
  `created_by`.
- Every reference, write, confirm, reject, archive is audited via `memory_events`
  and `memory_usage_logs`. Retrieval defaults to `status=active`.
- Retrieval today is keyword ILIKE + hand-written scoring; `memory_embeddings` is
  reserved for future vector/hybrid search.

## Meeting Model (hard rules)

- `partial` ASR text is captions only; `final` is the only transcript source.
- Meeting state is reduced incrementally (`domain/meetingState.ts`); do not resend
  the full transcript to the model.
- Suggestions are event-triggered and scored (`domain/suggestionPolicy.ts`); no
  fixed-timer generation.
- LLM extraction (`application/llmSemanticExtractor.ts`) falls back to rules
  (`application/semanticExtractor.ts`) on failure.
- **Decision loop** (migration 036): after a candidate is confirmed,
  `project_memories.metadata` is the single source of truth for execution status /
  `dueAt`; the candidate's `outcome_metadata` is frozen as a historical snapshot and
  is never read for attention/metrics. Execution status changes only via
  `PATCH .../execution` on a `confirmed` `action_item`.
- **Cross-meeting relations** are user-confirmed, never AI-decided. The seven UI
  semantics map deterministically to `memory_relations.relation_type` +
  `project_memories.status` in `domain/meetingRelationMapping.ts` (continuation/
  supplement→`supports`, revision→`updates`, replacement→`replaces`+`superseded`,
  withdrawal→`contradicts`+`archived`, unresolved/needs_confirm→no relation). Relation
  targets must belong to the same project.
- System goal presets are frozen code constants (`domain/meetingGoalPresets.ts`);
  `preset_key` is display/stats only. Project attention/metrics are read-only and add
  no scheduler or notification.

## External Connectors (hard rules)

- `oxygenConnector.ts` / `joyspaceConnector.ts` bridge to local CLIs via
  `execFile`, parse JSON, and redact tokens. They are **read-only** and must not
  write back to source systems.
- Connectors depend on the host environment (the `o2` / oxygen CLI). This couples
  deployment to the local machine — keep this in mind before containerizing.

## Testing Guidelines

Run the narrowest meaningful check first, then broaden.

Common targeted checks (`npm test` composes the existing workflow through
meeting-ASR checks; Research checks remain explicit commands):

```bash
cd backend && npm run test:workflow
cd backend && npm run test:meetings
cd backend && npm run test:meeting-llm-semantic-extractor
cd backend && AI_ANALYZE_TIMEOUT_MS=1000 AI_TIMEOUT_MS=1000 npm run test:api
cd backend && npm run test:meeting-api
cd backend && npm run test:meeting-asr-api
cd backend && npm run test:structured-completion
cd backend && npm run test:research-schemas
cd backend && npm run test:research-domain
cd backend && npm run build
cd frontend && npm run build
git diff --check
```

DB-backed checks (run individually against a real database):

```bash
test:design-project-memories  test:memory-layered      test:document-knowledge
test:agent-activity           test:tool-runs           test:research-tool-runs
test:research-api             test:research-execution  test:sources
test:person-profiles          test:meeting-realtime-async
test:meeting-realtime-ws      test:meeting-desktop-asr-ws
test:meeting-qwen-asr-adapter
```

These are `assert` + `supertest` + `ws` scripts, not a Jest/vitest suite, so
coverage is not measurable. When you change a subsystem, update its matching
`check-*.ts` script.

## Environment Notes

Backend config is read from `backend/.env` (`config/index.ts`). Config blocks:
`db`, `jwt`, `ai` (openai + jdcloud), `meetingLlm`, `asr`, `researchTools`, `cors`.

Key variables: `DB_*`, `JWT_SECRET`, `CORS_ORIGIN`, `AI_DEFAULT_PROVIDER`,
`AI_TIMEOUT_MS`, `AI_ANALYZE_TIMEOUT_MS`, `OPENAI_*`, `JDCLOUD_OPENAI_*`,
`MEETING_LLM_*`, `ASR_PROVIDER` / `ASR_API_KEY` (or `DASHSCOPE_API_KEY`),
`RESEARCH_TOOLS_BASE_URL`. Production startup rejects weak JWT, default DB
password, wildcard CORS, and `ASR_PROVIDER=qwen` without an API key.

## Key Default Accounts

| Role | Username | Password |
| --- | --- | --- |
| Admin | admin | 1111 |
| Requester | requester1 | 1111 |
| Design Leader | leader1 | 1111 |
| Designer | designer1 | 1111 |

Default accounts are for local development and demos only.

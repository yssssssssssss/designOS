# Meeting LLM Semantic Extractor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the meeting four-quadrant intelligence from keyword rules to LLM structured semantic event extraction while preserving the current reducer and suggestion policy.

**Architecture:** ASR/manual stable utterances remain the only input. A new LLM extractor converts recent final text into validated `SemanticEvent[]`; invalid, disabled, or failed LLM calls fall back to the existing rule extractor. The state reducer and four-quadrant UI remain unchanged.

**Tech Stack:** Node.js, TypeScript, Zod, existing OpenAI-compatible `aiService`, current meeting domain types.

---

### Task 1: Add Extractor Contract And Schema

**Files:**
- Create: `backend/src/modules/meetings/application/llmSemanticExtractor.ts`
- Test: `backend/src/scripts/check-meeting-llm-semantic-extractor.ts`
- Modify: `backend/package.json`

- [x] **Step 1: Write failing tests**

Create a script that verifies valid LLM JSON is converted into `SemanticEvent[]`, invalid JSON falls back to rule extraction, and disabled LLM also falls back.

- [x] **Step 2: Run test to verify it fails**

Run: `cd backend && npm run test:meeting-llm-semantic-extractor`

Expected: fail because the script or extractor does not exist yet.

- [x] **Step 3: Implement minimal extractor**

Add a focused extractor with:
- Zod schema for LLM output.
- Prompt builder.
- `extractSemanticEventsWithLlm(input)` function.
- Fallback to `extractSemanticEventsFromUtterances`.

- [x] **Step 4: Run focused test**

Run: `cd backend && npm run test:meeting-llm-semantic-extractor`

Expected: pass.

### Task 2: Wire Extractor Into Meeting Service

**Files:**
- Modify: `backend/src/modules/meetings/application/meetingService.ts`
- Test: `backend/src/scripts/check-meetings.ts`

- [x] **Step 1: Keep extractor behavior covered by focused tests**

The new extractor is covered by `check-meeting-llm-semantic-extractor.ts`; the service wiring is verified by the existing meeting API and ASR API smoke tests.

- [x] **Step 2: Implement dependency boundary**

Keep `meetingService` simple: call `extractSemanticEventsForMeeting`, which internally chooses LLM or fallback.

- [x] **Step 3: Run meeting tests**

Run: `cd backend && npm run test:meetings`

Expected: pass.

### Task 3: Verify Build And No Frontend Contract Break

**Files:**
- No frontend changes expected.

- [x] **Step 1: Backend build**

Run: `cd backend && npm run build`

Expected: pass.

- [x] **Step 2: Existing ASR adapter smoke test**

Run: `cd backend && npm run test:meeting-qwen-asr-adapter`

Expected: pass.

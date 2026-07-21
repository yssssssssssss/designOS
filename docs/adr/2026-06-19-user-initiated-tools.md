# ADR: Tools Are User-Initiated

## Status

Accepted

## Context

DesignOS will include external Web tools, lightweight LLM Skills, and memory Q&A. Automatically inferring intent from every chat message would make behavior opaque and hard to govern.

## Decision

V1 does not use automatic intent recognition for tool invocation.

External Web tools are opened by explicit tool tabs or buttons. Lightweight Skills are invoked through an explicit `$` menu. Chat remains responsible for memory Q&A, project history queries, and revision of tool results.

## Consequences

- No hidden auto-routing from chat prompts to tools in V1.
- Each tool run must have an explicit user action.
- Tool and Skill results must be recorded as candidates before becoming confirmed memory.

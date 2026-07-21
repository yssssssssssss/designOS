# ADR: DesignProject Becomes The Primary Container

## Status

Accepted

## Context

DesignOS started as a design requirement lifecycle platform. The next product direction is a design project intelligent workspace. Requirements, meetings, group chats, tool outputs, assets, and reviews all need a shared project context.

## Decision

`DesignProject` is the primary product container for new flows.

`Requirement` remains an important project input and task object, but it is no longer the only organizing unit. Existing requirement pages stay available. New capabilities should attach to `design_project_id` when the data belongs to a project.

## Consequences

- New meeting, tool, memory, and timeline features should prefer `project_id`.
- Requirement records should be linkable to a design project.
- The home entry should become a project workbench instead of a pure requirement list.
- Existing requirement workflows must remain compatible during migration.

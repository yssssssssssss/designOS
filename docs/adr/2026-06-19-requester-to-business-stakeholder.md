# ADR: Requester Becomes Business Stakeholder Data

## Status

Accepted

## Context

The future DesignOS user is the design-side worker. Product managers and requesters are still critical to project understanding, but they should become project data and profile objects instead of required login actors in new flows.

## Decision

New project flows model requesters and product-side people as `business_stakeholders`.

The existing `requester` login role remains temporarily for compatibility. New project workbench flows should not require requester login or requester-only permissions.

## Consequences

- Business-side behavior summaries should be generated from requirements, meetings, group chats, changes, uploaded summaries, and confirmed memories.
- Existing requester-linked requirements can later be migrated or mirrored into `business_stakeholders`.
- New navigation and project workflows should target `admin`, `design_leader`, and `designer`.

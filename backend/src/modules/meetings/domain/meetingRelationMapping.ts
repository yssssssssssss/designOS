// Deterministic mapping between UI-level relation semantics and the persisted
// (memory_relations.relation_type, project_memories.status) pair. See ADR-MEETING-03.
//
// This is a pure function: no AI, no string-similarity, no DB access. The UI presents
// seven semantics; the DB has five relation types and four active statuses. This module
// is the ONLY place that decides how they map, so `check-meetings.ts` can lock the
// contract with unit tests.

export type MeetingRelationKind =
  | 'continuation'
  | 'supplement'
  | 'revision'
  | 'replacement'
  | 'withdrawal'
  | 'unresolved'
  | 'needs_confirm';

// The five values allowed by memory_relations_relation_type_check (migration 021).
export type MemoryRelationType =
  | 'derived_from'
  | 'supports'
  | 'contradicts'
  | 'updates'
  | 'replaces';

// The four active values allowed by project_memories_status_check (migration 023).
export type ProjectMemoryStatus = 'active' | 'archived' | 'superseded' | 'deleted';

export interface RelationDecision {
  // Whether a memory_relations row must be inserted for this confirm action.
  writeRelation: boolean;
  // Only meaningful when writeRelation is true.
  relationType?: MemoryRelationType;
  // How the OLD memory (relation target) transitions. null = leave it alone.
  targetStatus: ProjectMemoryStatus | null;
  // Whether the API must reject the request when targetProjectMemoryId is missing.
  requiresTarget: boolean;
  // Event kind to append after status transition (undefined = skip).
  auditEvent?: 'memory_superseded' | 'memory_archived';
}

const MAPPING: Record<MeetingRelationKind, RelationDecision> = {
  continuation: {
    writeRelation: true,
    relationType: 'supports',
    targetStatus: null,
    requiresTarget: true,
  },
  supplement: {
    writeRelation: true,
    relationType: 'supports',
    targetStatus: null,
    requiresTarget: true,
  },
  revision: {
    writeRelation: true,
    relationType: 'updates',
    targetStatus: null,
    requiresTarget: true,
  },
  replacement: {
    writeRelation: true,
    relationType: 'replaces',
    targetStatus: 'superseded',
    requiresTarget: true,
    auditEvent: 'memory_superseded',
  },
  withdrawal: {
    // Withdrawal = the old conclusion is retracted with no new one to take its place.
    // We record it as contradicts + archived (recoverable), NOT superseded, because
    // there is no successor to point to.
    writeRelation: true,
    relationType: 'contradicts',
    targetStatus: 'archived',
    requiresTarget: true,
    auditEvent: 'memory_archived',
  },
  unresolved: {
    // Open question — noted on the meeting side, does not touch formal memory.
    writeRelation: false,
    targetStatus: null,
    requiresTarget: false,
  },
  needs_confirm: {
    // Waiting for a decision — same as unresolved from the relation-table perspective.
    writeRelation: false,
    targetStatus: null,
    requiresTarget: false,
  },
};

export function resolveMeetingRelation(kind: MeetingRelationKind): RelationDecision {
  return MAPPING[kind];
}

export const MEETING_RELATION_KINDS: readonly MeetingRelationKind[] = Object.freeze([
  'continuation',
  'supplement',
  'revision',
  'replacement',
  'withdrawal',
  'unresolved',
  'needs_confirm',
]);

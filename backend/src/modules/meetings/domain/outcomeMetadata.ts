import { z } from 'zod';

// Structured execution metadata attached to a meeting outcome (candidate or confirmed memory).
// - Candidate side (`meeting_memory_update_candidates.outcome_metadata`):
//   editable while status='pending'; frozen at confirmation as a historical snapshot.
// - Formal memory side (`project_memories.metadata`):
//   the SINGLE source of truth for execution status/due-time after confirmation.
//   Read by the project meeting-attention endpoint; written by the execution PATCH.
//
// The two share the same JSON shape, but they are NOT synchronized bidirectionally:
// after confirmation, only project_memories.metadata is updated further.

export const outcomeMetadataSchema = z.object({
  owner: z.string().trim().min(1).max(120).optional(),
  dueAt: z.string().datetime({ offset: true }).optional(),
  executionStatus: z.enum(['open', 'done', 'cancelled']).optional(),
  resolution: z.string().trim().max(2000).optional(),
  reviewedAt: z.string().datetime({ offset: true }).optional(),
}).strict();

export type OutcomeMetadata = z.infer<typeof outcomeMetadataSchema>;

export const executionStatusPatchSchema = z.object({
  executionStatus: z.enum(['open', 'done', 'cancelled']),
  resolution: z.string().trim().max(2000).optional(),
  reviewedAt: z.string().datetime({ offset: true }).optional(),
}).strict();

export type ExecutionStatusPatch = z.infer<typeof executionStatusPatchSchema>;

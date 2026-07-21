import { HttpError } from '../../../utils/httpError';
import { query, transaction } from '../../../utils/db';
import { ResearchPlanPreview } from './researchPlanner';
import {
  PersistedDecisionState,
  executionPlanSnapshotSchema,
  persistedDecisionStateSchema,
  researchTaskSchema,
} from '../domain/researchSchemas';
import { assertResearchRunTransition } from '../domain/researchRun';

export type ResearchRunRow = {
  id: string;
  project_id: string;
  chat_session_id: string | null;
  created_by: string;
  original_input: string;
  task_type: string | null;
  structured_task: unknown;
  plan_snapshot: unknown;
  plan_version: number;
  confirmed_plan_version: number | null;
  status: string;
  approval_state: string;
  orchestration_error: string | null;
  report_snapshot: unknown;
  sensitivity: string;
  pii_detected: boolean;
  created_at: Date | string;
  updated_at: Date | string;
};

export async function createResearchRunRecord(input: {
  projectId: string;
  chatSessionId?: string | null;
  originalInput: string;
  createdBy: string;
}) {
  const result = await query(
    `
    INSERT INTO research_runs (project_id, chat_session_id, original_input, created_by)
    VALUES ($1, $2, $3, $4)
    RETURNING *
    `,
    [input.projectId, input.chatSessionId || null, input.originalInput, input.createdBy]
  );
  return result.rows[0] as ResearchRunRow;
}

export async function getResearchRunRecord(runId: string, lock = false) {
  const result = await query(
    `SELECT * FROM research_runs WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [runId]
  );
  return (result.rows[0] as ResearchRunRow | undefined) || null;
}

export async function listResearchDecisionStates(runId: string, revisionNo?: number) {
  const result = await query(
    `
    SELECT *
    FROM task_decision_states
    WHERE research_run_id = $1
      AND ($2::integer IS NULL OR revision_no = $2)
    ORDER BY revision_no ASC, created_at ASC
    `,
    [runId, revisionNo ?? null]
  );
  return result.rows;
}

export async function getResearchRunDetail(runId: string) {
  const run = await getResearchRunRecord(runId);
  if (!run) return null;
  const decisions = await listResearchDecisionStates(runId, run.plan_version || undefined);
  return { run, decisions };
}

export async function persistPlanPreview(runId: string, preview: ResearchPlanPreview) {
  return transaction(async () => {
    const run = await getResearchRunRecord(runId, true);
    if (!run) throw new HttpError(404, 'Research run not found');
    if (run.status !== 'draft') throw new HttpError(409, 'Research run is not a draft');

    const nextPlanVersion = run.plan_version + 1;
    if (preview.plan.plan_version !== nextPlanVersion) {
      throw new HttpError(409, 'Research run plan version changed');
    }

    const task = researchTaskSchema.parse(preview.task);
    const plan = executionPlanSnapshotSchema.parse(preview.plan);
    const decisions: PersistedDecisionState[] = preview.decisions.map((decision) => (
      persistedDecisionStateSchema.parse({
        ...decision,
        research_run_id: runId,
        revision_no: nextPlanVersion,
        user_override: null,
        final_state: decision.state,
      })
    ));

    assertResearchRunTransition('draft', 'plan_pending_confirmation', {
      structuredTask: task,
      decisionStates: decisions,
      expectedDecisionNodeKeys: preview.eligibleNodeKeys,
      planSnapshot: plan,
    });

    for (const decision of decisions) {
      await query(
        `
        INSERT INTO task_decision_states
          (research_run_id, revision_no, node_key, state, reason, confidence, user_override, final_state)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [
          decision.research_run_id,
          decision.revision_no,
          decision.node_key,
          decision.state,
          decision.reason,
          decision.confidence ?? null,
          decision.user_override,
          decision.final_state,
        ]
      );
    }

    const updated = await query(
      `
      UPDATE research_runs
      SET task_type = $1,
          structured_task = $2,
          plan_snapshot = $3,
          plan_version = $4,
          status = 'plan_pending_confirmation',
          approval_state = 'pending',
          orchestration_error = NULL
      WHERE id = $5 AND status = 'draft' AND plan_version = $6
      RETURNING *
      `,
      [
        task.task_type,
        JSON.stringify(task),
        JSON.stringify(plan),
        nextPlanVersion,
        runId,
        run.plan_version,
      ]
    );
    if (!updated.rows[0]) throw new HttpError(409, 'Research run changed while saving plan');
    return { run: updated.rows[0] as ResearchRunRow, decisions };
  });
}

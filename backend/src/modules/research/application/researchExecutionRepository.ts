import { HttpError } from '../../../utils/httpError';
import { query, transaction } from '../../../utils/db';
import {
  ExecutionPlanSnapshot,
  ResearchTask,
  executionPlanSnapshotSchema,
  researchTaskSchema,
} from '../domain/researchSchemas';
import { assertResearchRunTransition } from '../domain/researchRun';
import { ResearchRunRow, getResearchRunRecord } from './researchRunRepository';

export type ResearchExecutionStepRow = {
  id: string;
  research_run_id: string;
  plan_version: number;
  step_no: number;
  attempt_no: number;
  actor_type: 'skill' | 'tool';
  actor_id: string;
  status: 'pending' | 'waiting_approval' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';
  approval_state: 'not_required' | 'pending' | 'approved' | 'rejected';
  approved_by: string | null;
  approved_at: Date | string | null;
  tool_run_id: string | null;
  input_snapshot: Record<string, unknown>;
  result_snapshot: Record<string, unknown> | null;
  error: string | null;
  manifest_hash: string | null;
  prompt_hash: string | null;
  model_version: string | null;
  trace_id: string;
  latency_ms: number | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function buildStepInput(task: ResearchTask, step: ExecutionPlanSnapshot['steps'][number]) {
  const hint = asRecord(step.input_hint);
  const text = typeof hint.text === 'string' && hint.text.trim()
    ? hint.text
    : `${task.research_goal || task.original_input}\n\n执行目的:${step.purpose}`;
  return {
    text,
    attachments: Array.isArray(hint.attachments) ? hint.attachments : [],
    parameters: asRecord(hint.parameters || hint),
  };
}

export async function listResearchExecutionSteps(runId: string, planVersion?: number) {
  const result = await query(
    `
    SELECT *
    FROM research_execution_steps
    WHERE research_run_id = $1
      AND ($2::integer IS NULL OR plan_version = $2)
    ORDER BY plan_version ASC, step_no ASC, attempt_no ASC
    `,
    [runId, planVersion ?? null]
  );
  return result.rows as ResearchExecutionStepRow[];
}

export async function listLatestResearchExecutionAttempts(runId: string, planVersion: number) {
  const result = await query(
    `
    SELECT DISTINCT ON (step_no) *
    FROM research_execution_steps
    WHERE research_run_id = $1 AND plan_version = $2
    ORDER BY step_no ASC, attempt_no DESC
    `,
    [runId, planVersion]
  );
  return result.rows as ResearchExecutionStepRow[];
}

export async function confirmResearchPlanRecord(
  runId: string,
  planVersion: number
) {
  return transaction(async () => {
    const run = await getResearchRunRecord(runId, true);
    if (!run) throw new HttpError(404, 'Research run not found');
    if (run.plan_version !== planVersion) throw new HttpError(409, 'Research plan version is stale');

    if (
      run.confirmed_plan_version === planVersion
      && run.approval_state === 'approved'
      && run.status !== 'plan_pending_confirmation'
    ) {
      return {
        run,
        steps: await listResearchExecutionSteps(runId, planVersion),
        created: false,
      };
    }
    if (run.status !== 'plan_pending_confirmation') {
      throw new HttpError(409, 'Research run is not awaiting plan confirmation');
    }

    const task = researchTaskSchema.parse(run.structured_task);
    const plan = executionPlanSnapshotSchema.parse(run.plan_snapshot);
    if (plan.plan_version !== planVersion || plan.research_run_id !== runId) {
      throw new HttpError(409, 'Research plan snapshot does not match the requested version');
    }

    assertResearchRunTransition('plan_pending_confirmation', 'confirmed', {
      approvalState: 'approved',
      planVersion,
      confirmedPlanVersion: planVersion,
    });

    for (const step of plan.steps) {
      const approvalState = step.approval_required ? 'pending' : 'not_required';
      const status = step.approval_required ? 'waiting_approval' : 'pending';
      await query(
        `
        INSERT INTO research_execution_steps
          (research_run_id, plan_version, step_no, attempt_no, actor_type, actor_id,
           status, approval_state, input_snapshot)
        VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8)
        `,
        [
          runId,
          planVersion,
          step.step_no,
          step.actor_type,
          step.actor_id,
          status,
          approvalState,
          JSON.stringify(buildStepInput(task, step)),
        ]
      );
    }

    const updated = await query(
      `
      UPDATE research_runs
      SET status = 'confirmed',
          approval_state = 'approved',
          confirmed_plan_version = $1,
          orchestration_error = NULL
      WHERE id = $2
        AND status = 'plan_pending_confirmation'
        AND plan_version = $1
      RETURNING *
      `,
      [planVersion, runId]
    );
    if (!updated.rows[0]) throw new HttpError(409, 'Research plan confirmation lost a concurrent update');

    return {
      run: updated.rows[0] as ResearchRunRow,
      steps: await listResearchExecutionSteps(runId, planVersion),
      created: true,
    };
  });
}

export async function transitionResearchRunToRunning(runId: string) {
  const current = await getResearchRunRecord(runId);
  if (!current) throw new HttpError(404, 'Research run not found');
  if (current.status === 'running') return current;
  if (current.status !== 'confirmed') return null;

  assertResearchRunTransition('confirmed', 'running', {
    approvalState: current.approval_state as 'approved',
    planVersion: current.plan_version,
    confirmedPlanVersion: current.confirmed_plan_version,
  });
  const result = await query(
    `
    UPDATE research_runs
    SET status = 'running', orchestration_error = NULL
    WHERE id = $1 AND status = 'confirmed' AND confirmed_plan_version = plan_version
    RETURNING *
    `,
    [runId]
  );
  return (result.rows[0] as ResearchRunRow | undefined) || await getResearchRunRecord(runId);
}

export async function claimResearchExecutionStep(stepId: string) {
  const result = await query(
    `
    UPDATE research_execution_steps
    SET status = 'running', started_at = CURRENT_TIMESTAMP, error = NULL
    WHERE id = $1
      AND status = 'pending'
      AND approval_state IN ('not_required', 'approved')
    RETURNING *
    `,
    [stepId]
  );
  return (result.rows[0] as ResearchExecutionStepRow | undefined) || null;
}

export async function completeResearchExecutionStep(input: {
  stepId: string;
  result: Record<string, unknown>;
  toolRunId?: string | null;
  manifestHash?: string | null;
  promptHash?: string | null;
  modelVersion?: string | null;
  latencyMs: number;
}) {
  const result = await query(
    `
    UPDATE research_execution_steps
    SET status = 'completed', result_snapshot = $1, error = NULL,
        tool_run_id = $2, manifest_hash = $3, prompt_hash = $4,
        model_version = $5, latency_ms = $6, completed_at = CURRENT_TIMESTAMP
    WHERE id = $7 AND status = 'running'
    RETURNING *
    `,
    [
      JSON.stringify(input.result),
      input.toolRunId ?? null,
      input.manifestHash ?? null,
      input.promptHash ?? null,
      input.modelVersion ?? null,
      input.latencyMs,
      input.stepId,
    ]
  );
  return (result.rows[0] as ResearchExecutionStepRow | undefined) || null;
}

export async function failResearchExecutionStep(input: {
  stepId: string;
  error: string;
  result?: Record<string, unknown> | null;
  toolRunId?: string | null;
  manifestHash?: string | null;
  promptHash?: string | null;
  modelVersion?: string | null;
  latencyMs: number;
}) {
  const result = await query(
    `
    UPDATE research_execution_steps
    SET status = 'failed', result_snapshot = $1, error = $2,
        tool_run_id = $3, manifest_hash = $4, prompt_hash = $5,
        model_version = $6, latency_ms = $7, completed_at = CURRENT_TIMESTAMP
    WHERE id = $8 AND status = 'running'
    RETURNING *
    `,
    [
      input.result ? JSON.stringify(input.result) : null,
      input.error,
      input.toolRunId ?? null,
      input.manifestHash ?? null,
      input.promptHash ?? null,
      input.modelVersion ?? null,
      input.latencyMs,
      input.stepId,
    ]
  );
  return (result.rows[0] as ResearchExecutionStepRow | undefined) || null;
}

export async function markResearchRunFailed(runId: string, error?: string | null) {
  const result = await query(
    `
    UPDATE research_runs
    SET status = 'failed', orchestration_error = $1
    WHERE id = $2 AND status = 'running'
    RETURNING *
    `,
    [error ?? null, runId]
  );
  return (result.rows[0] as ResearchRunRow | undefined) || null;
}

export async function approveResearchExecutionStepRecord(
  runId: string,
  stepId: string,
  approvedBy: string
) {
  return transaction(async () => {
    const row = await query(
      `
      SELECT s.*, r.plan_version AS current_plan_version, r.status AS run_status
      FROM research_execution_steps s
      JOIN research_runs r ON r.id = s.research_run_id
      WHERE s.id = $1 AND s.research_run_id = $2
      FOR UPDATE OF s, r
      `,
      [stepId, runId]
    );
    const step = row.rows[0];
    if (!step) throw new HttpError(404, 'Research execution step not found');
    if (step.plan_version !== step.current_plan_version) throw new HttpError(409, 'Research step belongs to a stale plan');
    if (step.approval_state === 'approved') return step as ResearchExecutionStepRow;
    if (step.run_status !== 'running' || step.status !== 'waiting_approval' || step.approval_state !== 'pending') {
      throw new HttpError(409, 'Research step is not awaiting approval');
    }

    const updated = await query(
      `
      UPDATE research_execution_steps
      SET approval_state = 'approved', approved_by = $1,
          approved_at = CURRENT_TIMESTAMP, status = 'pending'
      WHERE id = $2 AND status = 'waiting_approval' AND approval_state = 'pending'
      RETURNING *
      `,
      [approvedBy, stepId]
    );
    if (!updated.rows[0]) throw new HttpError(409, 'Research step approval lost a concurrent update');
    return updated.rows[0] as ResearchExecutionStepRow;
  });
}

export async function cancelResearchRunRecord(runId: string) {
  return transaction(async () => {
    const run = await getResearchRunRecord(runId, true);
    if (!run) throw new HttpError(404, 'Research run not found');
    if (run.status === 'cancelled') return run;
    if (run.status === 'completed') throw new HttpError(409, 'Completed research run cannot be cancelled');

    assertResearchRunTransition(
      run.status as Parameters<typeof assertResearchRunTransition>[0],
      'cancelled'
    );
    await query(
      `
      UPDATE research_execution_steps
      SET status = 'cancelled', completed_at = CURRENT_TIMESTAMP
      WHERE research_run_id = $1 AND status IN ('pending', 'waiting_approval', 'running')
      `,
      [runId]
    );
    const updated = await query(
      `UPDATE research_runs SET status = 'cancelled' WHERE id = $1 RETURNING *`,
      [runId]
    );
    return updated.rows[0] as ResearchRunRow;
  });
}

export async function retryResearchRunRecord(runId: string) {
  return transaction(async () => {
    let run = await getResearchRunRecord(runId, true);
    if (!run) throw new HttpError(404, 'Research run not found');
    if (run.status !== 'failed' && run.status !== 'running') {
      throw new HttpError(409, 'Only failed or stale running research runs can be retried');
    }

    let latest = await listLatestResearchExecutionAttempts(runId, run.plan_version);
    if (run.status === 'running') {
      const runningStep = latest.find((step) => step.status === 'running');
      if (!runningStep?.started_at) {
        throw new HttpError(409, 'Research run has no recoverable running step');
      }
      const staleForMs = Date.now() - new Date(runningStep.started_at).getTime();
      if (staleForMs < 5 * 60 * 1000) {
        throw new HttpError(409, 'Research execution step is still active');
      }
      const stale = await query(
        `
        UPDATE research_execution_steps
        SET status = 'failed', error = 'Recovered stale running attempt by explicit retry',
            completed_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND status = 'running'
        RETURNING *
        `,
        [runningStep.id]
      );
      if (!stale.rows[0]) throw new HttpError(409, 'Research execution step changed before recovery');
      assertResearchRunTransition('running', 'failed', { hasFailedStep: true });
      const failedRun = await query(
        `UPDATE research_runs SET status = 'failed' WHERE id = $1 AND status = 'running' RETURNING *`,
        [runId]
      );
      if (!failedRun.rows[0]) throw new HttpError(409, 'Research run changed before recovery');
      run = failedRun.rows[0] as ResearchRunRow;
      latest = await listLatestResearchExecutionAttempts(runId, run.plan_version);
    }

    assertResearchRunTransition('failed', 'running', {
      approvalState: run.approval_state as 'approved',
      planVersion: run.plan_version,
      confirmedPlanVersion: run.confirmed_plan_version,
    });

    const failedStep = latest.find((step) => step.status === 'failed');
    let retryStep: ResearchExecutionStepRow | null = null;
    if (failedStep) {
      const requiresApproval = failedStep.approval_state !== 'not_required';
      const inserted = await query(
        `
        INSERT INTO research_execution_steps
          (research_run_id, plan_version, step_no, attempt_no, actor_type, actor_id,
           status, approval_state, input_snapshot)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *
        `,
        [
          runId,
          run.plan_version,
          failedStep.step_no,
          failedStep.attempt_no + 1,
          failedStep.actor_type,
          failedStep.actor_id,
          requiresApproval ? 'waiting_approval' : 'pending',
          requiresApproval ? 'pending' : 'not_required',
          JSON.stringify(failedStep.input_snapshot),
        ]
      );
      retryStep = inserted.rows[0] as ResearchExecutionStepRow;
    } else if (!run.orchestration_error) {
      throw new HttpError(409, 'Research run has no failed step or orchestration error to retry');
    }

    const updated = await query(
      `
      UPDATE research_runs
      SET status = 'running', orchestration_error = NULL
      WHERE id = $1 AND status = 'failed'
      RETURNING *
      `,
      [runId]
    );
    return { run: updated.rows[0] as ResearchRunRow, retryStep };
  });
}

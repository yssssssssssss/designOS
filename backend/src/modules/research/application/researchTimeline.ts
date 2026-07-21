import { query } from '../../../utils/db';
import { getArtifactSources } from '../../../services/sourceService';
import {
  listResearchExecutionSteps,
} from './researchExecutionRepository';
import {
  getResearchRunRecord,
  listResearchDecisionStates,
} from './researchRunRepository';

function iso(value: Date | string | null | undefined) {
  return value ? new Date(value).toISOString() : null;
}

export async function getResearchTimelineRecord(runId: string) {
  const run = await getResearchRunRecord(runId);
  if (!run) return null;
  const [decisions, steps, toolRuns, sources] = await Promise.all([
    listResearchDecisionStates(runId),
    listResearchExecutionSteps(runId),
    query(
      `
      SELECT DISTINCT tr.*
      FROM tool_runs tr
      JOIN research_execution_steps s ON s.tool_run_id = tr.id
      WHERE s.research_run_id = $1
      ORDER BY tr.created_at ASC
      `,
      [runId]
    ).then((result) => result.rows),
    getArtifactSources('research_report', runId),
  ]);

  const events: Array<Record<string, unknown>> = [{
    type: 'run_created',
    at: iso(run.created_at),
    status: 'draft',
  }];
  for (const decision of decisions) {
    events.push({
      type: 'decision_evaluated',
      at: iso(decision.created_at),
      revisionNo: decision.revision_no,
      nodeKey: decision.node_key,
      state: decision.final_state,
      reason: decision.reason,
    });
  }
  for (const step of steps) {
    events.push({
      type: 'execution_attempt',
      at: iso(step.started_at || step.created_at),
      completedAt: iso(step.completed_at),
      stepId: step.id,
      stepNo: step.step_no,
      attemptNo: step.attempt_no,
      actorType: step.actor_type,
      actorId: step.actor_id,
      status: step.status,
      error: step.error,
      toolRunId: step.tool_run_id,
    });
  }
  for (const source of sources) {
    events.push({
      type: 'report_source_linked',
      at: source.createdAt,
      citationStatus: source.citationStatus,
      sourceId: source.source?.id || null,
      reason: source.reason,
    });
  }
  events.sort((left, right) => String(left.at || '').localeCompare(String(right.at || '')));

  return {
    run,
    decisions,
    steps,
    toolRuns,
    sources,
    events,
  };
}

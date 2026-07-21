import { HttpError } from '../../../utils/httpError';
import { transaction, query } from '../../../utils/db';
import {
  ensureSourceId,
  linkArtifactSource,
} from '../../../services/sourceService';
import {
  ResearchReport,
  executionPlanSnapshotSchema,
  researchReportSchema,
  researchTaskSchema,
} from '../domain/researchSchemas';
import { assertResearchRunTransition } from '../domain/researchRun';
import {
  ResearchExecutionStepRow,
  listLatestResearchExecutionAttempts,
} from './researchExecutionRepository';
import { getResearchRunRecord } from './researchRunRepository';
import { toolStepHasRealEvidence } from './researchStepExecutors';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function resultStatement(step: ResearchExecutionStepRow) {
  const result = asRecord(step.result_snapshot);
  const direct = result.summary || result.content || result.message;
  if (typeof direct === 'string' && direct.trim()) return direct.trim().slice(0, 10000);
  const serialized = JSON.stringify(result);
  return serialized && serialized !== '{}'
    ? serialized.slice(0, 10000)
    : `${step.actor_id} 已完成执行，但未返回可展示摘要。`;
}

export function assertResearchReportSources(report: ResearchReport, allowedSourceIds: Set<string>) {
  for (const finding of report.findings) {
    const cited = finding.source_refs.filter((source) => source.citation_status === 'cited');
    for (const source of cited) {
      if (!source.source_id || !allowedSourceIds.has(source.source_id)) {
        throw new Error('research report cited a source outside the current run');
      }
    }
    if (
      (finding.source_provenance === 'tool_result' || finding.source_provenance === 'knowledge_base')
      && cited.length === 0
    ) {
      throw new Error('evidence-backed research finding requires a cited source');
    }
    if (
      finding.source_provenance !== 'tool_result'
      && finding.source_provenance !== 'knowledge_base'
      && cited.length > 0
    ) {
      throw new Error('inference or pending research finding cannot claim a cited source');
    }
  }
}

export async function completeResearchRunWithReport(runId: string) {
  return transaction(async () => {
    const run = await getResearchRunRecord(runId, true);
    if (!run) throw new HttpError(404, 'Research run not found');
    if (run.status === 'completed') return run;
    if (run.status !== 'running') throw new HttpError(409, 'Research run is not running');

    const task = researchTaskSchema.parse(run.structured_task);
    const plan = executionPlanSnapshotSchema.parse(run.plan_snapshot);
    const steps = await listLatestResearchExecutionAttempts(runId, run.plan_version);
    const allSettled = steps.length === plan.steps.length
      && steps.every((step) => step.status === 'completed' || step.status === 'skipped');
    assertResearchRunTransition('running', 'completed', { allRequiredStepsSettled: allSettled });

    const sourceIds = new Set<string>();
    const findings: ResearchReport['findings'] = [];
    for (const step of steps) {
      if (step.status === 'skipped') continue;
      const statement = resultStatement(step);
      if (toolStepHasRealEvidence(step)) {
        const sourceId = await ensureSourceId({
          sourceType: 'tool_run',
          title: `${step.actor_id} 用研执行结果`.slice(0, 255),
          reference: `/api/tools/runs/${step.tool_run_id}`,
          externalSource: 'tool_run',
          externalId: step.tool_run_id,
          metadata: {
            researchRunId: runId,
            planVersion: run.plan_version,
            stepNo: step.step_no,
            attemptNo: step.attempt_no,
            actorId: step.actor_id,
          },
          createdBy: run.created_by,
        });
        sourceIds.add(sourceId);
        findings.push({
          statement,
          source_provenance: 'tool_result',
          source_refs: [{
            source_id: sourceId,
            uri: `/api/tools/runs/${step.tool_run_id}`,
            title: `${step.actor_id} 执行结果`,
            citation_status: 'cited',
          }],
        });
      } else if (step.actor_type === 'tool') {
        findings.push({
          statement,
          source_provenance: 'pending_human_confirm',
          source_refs: [{ citation_status: 'pending' }],
        });
      } else {
        findings.push({
          statement,
          source_provenance: 'llm_inference',
          source_refs: [{ citation_status: 'no_source' }],
        });
      }
    }

    if (findings.length === 0) {
      findings.push({
        statement: plan.plan_summary,
        source_provenance: 'pending_human_confirm',
        source_refs: [{ citation_status: 'pending' }],
      });
    }

    const purposeByStep = new Map(plan.steps.map((step) => [step.step_no, step.purpose]));
    const report = researchReportSchema.parse({
      research_run_id: runId,
      title: `${task.research_goal} - 用研报告`,
      research_goal: task.research_goal,
      method_summary: plan.plan_summary,
      timeline: steps.map((step) => ({
        phase: `步骤 ${step.step_no} / 尝试 ${step.attempt_no}`,
        description: `${step.actor_id}: ${step.status}`,
        ...(step.latency_ms === null ? {} : { duration: `${step.latency_ms}ms` }),
      })),
      deliverables: [{ name: '用研执行报告', format: 'JSON' }],
      capability_orchestration: plan.steps.map((step) => ({
        actor_type: step.actor_type,
        actor_id: step.actor_id,
        purpose: purposeByStep.get(step.step_no) || step.purpose,
      })),
      findings,
    });
    assertResearchReportSources(report, sourceIds);

    await query(
      `DELETE FROM artifact_sources WHERE artifact_type = 'research_report' AND artifact_id = $1`,
      [runId]
    );
    for (const finding of report.findings) {
      for (const source of finding.source_refs) {
        await linkArtifactSource({
          artifactType: 'research_report',
          artifactId: runId,
          projectId: run.project_id,
          sourceId: source.source_id || null,
          citationStatus: source.citation_status,
          quote: finding.statement.slice(0, 1000),
          reason: `研究结论来源:${finding.source_provenance}`,
          createdBy: run.created_by,
        });
      }
    }

    const updated = await query(
      `
      UPDATE research_runs
      SET status = 'completed', report_snapshot = $1, orchestration_error = NULL
      WHERE id = $2 AND status = 'running'
      RETURNING *
      `,
      [JSON.stringify(report), runId]
    );
    if (!updated.rows[0]) throw new HttpError(409, 'Research run completion lost a concurrent update');
    return updated.rows[0];
  });
}

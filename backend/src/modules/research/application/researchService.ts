import { JWTPayload } from '../../../types';
import { HttpError } from '../../../utils/httpError';
import { query } from '../../../utils/db';
import {
  CapabilityCatalogDependencies,
  buildCapabilityCatalog,
} from './capabilityCatalog';
import { ChatCompletionFn } from './structuredCompletion';
import {
  ResearchExecutorDependencies,
  scheduleResearchExecution,
} from './researchExecutor';
import { planResearchRun } from './researchPlanner';
import {
  approveResearchExecutionStepRecord,
  cancelResearchRunRecord,
  confirmResearchPlanRecord,
  listResearchExecutionSteps,
  retryResearchRunRecord,
} from './researchExecutionRepository';
import { getResearchTimelineRecord } from './researchTimeline';
import {
  ResearchRunRow,
  createResearchRunRecord,
  getResearchRunDetail,
  getResearchRunRecord,
  persistPlanPreview,
} from './researchRunRepository';

export type ResearchServiceDependencies = {
  chatCompletion?: ChatCompletionFn;
  capabilityCatalog?: CapabilityCatalogDependencies;
  execution?: ResearchExecutorDependencies;
};

function canUseResearchProject(role?: string) {
  return role === 'admin' || role === 'design_leader' || role === 'designer';
}

async function ensureProjectAccess(projectId: string, user: JWTPayload) {
  if (!canUseResearchProject(user.role)) throw new HttpError(403, 'Insufficient permissions');
  const project = await query(
    `
    SELECT p.id,
      (
        $2::boolean
        OR p.owner_id = $3
        OR p.created_by = $3
        OR EXISTS (
          SELECT 1 FROM team_members tm
          WHERE tm.team_id = p.team_id AND tm.user_id = $3
        )
      ) AS can_access
    FROM design_projects p
    WHERE p.id = $1
    `,
    [projectId, user.role === 'admin', user.userId]
  );
  if (!project.rows[0]) throw new HttpError(404, 'Project not found');
  if (!project.rows[0].can_access) throw new HttpError(403, 'Project access denied');
}

async function ensureChatSessionAccess(chatSessionId: string, projectId: string, user: JWTPayload) {
  const result = await query(
    `SELECT id, user_id, metadata FROM chat_sessions WHERE id = $1`,
    [chatSessionId]
  );
  const session = result.rows[0];
  if (!session) throw new HttpError(404, 'Chat session not found');
  if (session.user_id !== user.userId) throw new HttpError(403, 'Chat session access denied');
  if (session.metadata?.designProjectId !== projectId) {
    throw new HttpError(400, 'Chat session does not belong to the research project');
  }
}

async function ensureRunAccess(run: ResearchRunRow, user: JWTPayload) {
  if (run.created_by === user.userId || user.role === 'admin') return;
  if (!canUseResearchProject(user.role)) throw new HttpError(403, 'Research run access denied');
  await ensureProjectAccess(run.project_id, user);
}

export async function createResearchRun(input: {
  projectId: string;
  chatSessionId?: string | null;
  originalInput: string;
}, user: JWTPayload) {
  await ensureProjectAccess(input.projectId, user);
  if (input.chatSessionId) {
    await ensureChatSessionAccess(input.chatSessionId, input.projectId, user);
  }
  return createResearchRunRecord({
    projectId: input.projectId,
    chatSessionId: input.chatSessionId,
    originalInput: input.originalInput,
    createdBy: user.userId,
  });
}

export async function getResearchRun(runId: string, user: JWTPayload) {
  const detail = await getResearchRunDetail(runId);
  if (!detail) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(detail.run, user);
  const steps = await listResearchExecutionSteps(runId);
  return { ...detail, steps };
}

export async function generateResearchPlan(
  runId: string,
  user: JWTPayload,
  dependencies: ResearchServiceDependencies = {}
) {
  const run = await getResearchRunRecord(runId);
  if (!run) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(run, user);
  if (run.status !== 'draft') throw new HttpError(409, 'Research run is not a draft');

  const capabilities = await buildCapabilityCatalog(dependencies.capabilityCatalog);
  const preview = await planResearchRun({
    researchRunId: run.id,
    originalInput: run.original_input,
    planVersion: run.plan_version + 1,
    capabilities,
    chatCompletion: dependencies.chatCompletion,
  });
  return persistPlanPreview(run.id, preview);
}

export async function confirmResearchPlan(
  runId: string,
  planVersion: number,
  user: JWTPayload,
  dependencies: ResearchServiceDependencies = {}
) {
  const run = await getResearchRunRecord(runId);
  if (!run) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(run, user);
  const confirmed = await confirmResearchPlanRecord(runId, planVersion);
  if (confirmed.created) scheduleResearchExecution(runId, dependencies.execution);
  return confirmed;
}

export async function cancelResearchRun(runId: string, user: JWTPayload) {
  const run = await getResearchRunRecord(runId);
  if (!run) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(run, user);
  return cancelResearchRunRecord(runId);
}

export async function retryResearchRun(
  runId: string,
  user: JWTPayload,
  dependencies: ResearchServiceDependencies = {}
) {
  const run = await getResearchRunRecord(runId);
  if (!run) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(run, user);
  const retried = await retryResearchRunRecord(runId);
  scheduleResearchExecution(runId, dependencies.execution);
  return retried;
}

export async function approveResearchExecutionStep(
  runId: string,
  stepId: string,
  user: JWTPayload,
  dependencies: ResearchServiceDependencies = {}
) {
  const run = await getResearchRunRecord(runId);
  if (!run) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(run, user);
  const step = await approveResearchExecutionStepRecord(runId, stepId, user.userId);
  scheduleResearchExecution(runId, dependencies.execution);
  return step;
}

export async function getResearchTimeline(runId: string, user: JWTPayload) {
  const run = await getResearchRunRecord(runId);
  if (!run) throw new HttpError(404, 'Research run not found');
  await ensureRunAccess(run, user);
  return getResearchTimelineRecord(runId);
}

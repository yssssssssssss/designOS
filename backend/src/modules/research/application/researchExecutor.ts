import { JWTPayload, UserRole } from '../../../types';
import { query } from '../../../utils/db';
import {
  claimResearchExecutionStep,
  completeResearchExecutionStep,
  failResearchExecutionStep,
  listLatestResearchExecutionAttempts,
  markResearchRunFailed,
  transitionResearchRunToRunning,
} from './researchExecutionRepository';
import { completeResearchRunWithReport } from './researchReport';
import { getResearchRunRecord } from './researchRunRepository';
import {
  ResearchStepExecutionError,
  ResearchStepExecutorDependencies,
  executeResearchStep,
} from './researchStepExecutors';

export type ResearchExecutorDependencies = ResearchStepExecutorDependencies;

function safeError(error: unknown) {
  const raw = error instanceof Error ? error.message : 'Research execution failed';
  return raw
    .replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]')
    .replace(/(api[_-]?key|token|secret)\s*[=:]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 4000);
}

async function loadRunCreator(userId: string): Promise<JWTPayload> {
  const result = await query(
    'SELECT id, username, role FROM users WHERE id = $1 AND is_active = true',
    [userId]
  );
  const user = result.rows[0];
  if (!user) throw new Error('Research run creator is not active');
  return {
    userId: user.id,
    username: user.username,
    role: user.role as UserRole,
  };
}

export async function runResearchExecution(
  runId: string,
  dependencies: ResearchExecutorDependencies = {}
) {
  let running = await transitionResearchRunToRunning(runId);
  if (!running || running.status !== 'running') return running;

  try {
    const user = await loadRunCreator(running.created_by);
    while (true) {
      const current = await getResearchRunRecord(runId);
      if (!current || current.status !== 'running') return current;
      running = current;

      const attempts = await listLatestResearchExecutionAttempts(runId, running.plan_version);
      if (attempts.some((step) => step.status === 'failed')) {
        return markResearchRunFailed(runId);
      }
      if (attempts.some((step) => step.status === 'running')) {
        return running;
      }

      const nextStep = attempts.find((step) => (
        step.status !== 'completed' && step.status !== 'skipped'
      ));
      if (!nextStep) {
        return completeResearchRunWithReport(runId);
      }
      if (nextStep.status === 'waiting_approval') return running;
      if (nextStep.status !== 'pending') return running;

      const claimed = await claimResearchExecutionStep(nextStep.id);
      if (!claimed) return getResearchRunRecord(runId);

      const startedAt = Date.now();
      try {
        const output = await executeResearchStep(claimed, running, user, dependencies);
        const completed = await completeResearchExecutionStep({
          stepId: claimed.id,
          result: output.result,
          toolRunId: output.toolRunId,
          manifestHash: output.manifestHash,
          promptHash: output.promptHash,
          modelVersion: output.modelVersion,
          latencyMs: Date.now() - startedAt,
        });
        if (!completed) return getResearchRunRecord(runId);
      } catch (error) {
        const executionError = error instanceof ResearchStepExecutionError ? error : null;
        const failed = await failResearchExecutionStep({
          stepId: claimed.id,
          error: safeError(error),
          result: executionError?.result,
          toolRunId: executionError?.toolRunId,
          manifestHash: executionError?.manifestHash,
          promptHash: executionError?.promptHash,
          modelVersion: executionError?.modelVersion,
          latencyMs: Date.now() - startedAt,
        });
        if (failed) await markResearchRunFailed(runId);
        return getResearchRunRecord(runId);
      }
    }
  } catch (error) {
    await markResearchRunFailed(runId, safeError(error));
    return getResearchRunRecord(runId);
  }
}

export function scheduleResearchExecution(
  runId: string,
  dependencies: ResearchExecutorDependencies = {}
) {
  setImmediate(() => {
    void runResearchExecution(runId, dependencies).catch((error) => {
      console.error('Background research execution failed', safeError(error));
    });
  });
}

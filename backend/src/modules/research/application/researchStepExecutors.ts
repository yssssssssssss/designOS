import crypto from 'crypto';
import { JWTPayload } from '../../../types';
import { aiService } from '../../../services/ai';
import { getMarkdownSkill } from '../../../services/markdownSkillRegistry';
import { findTool } from '../../../services/toolRegistry';
import {
  CreateToolRunInput,
  createToolRunAndWait,
} from '../../../services/toolRunService';
import { ResearchRunRow } from './researchRunRepository';
import { ResearchExecutionStepRow } from './researchExecutionRepository';
import { ChatCompletionFn } from './structuredCompletion';

type ToolRunAndWait = (
  input: CreateToolRunInput,
  user: JWTPayload
) => Promise<any>;

export type ResearchStepExecutorDependencies = {
  toolRunAndWait?: ToolRunAndWait;
  skillCompletion?: ChatCompletionFn;
  skillModelVersion?: string;
};

export type ResearchStepExecutionResult = {
  result: Record<string, unknown>;
  toolRunId?: string | null;
  manifestHash?: string | null;
  promptHash?: string | null;
  modelVersion?: string | null;
};

export class ResearchStepExecutionError extends Error {
  readonly result: Record<string, unknown> | null;
  readonly toolRunId: string | null;
  readonly manifestHash: string | null;
  readonly promptHash: string | null;
  readonly modelVersion: string | null;

  constructor(
    message: string,
    metadata: Omit<ResearchStepExecutionResult, 'result'> & { result?: Record<string, unknown> | null } = {}
  ) {
    super(message);
    this.name = 'ResearchStepExecutionError';
    this.result = metadata.result ?? null;
    this.toolRunId = metadata.toolRunId ?? null;
    this.manifestHash = metadata.manifestHash ?? null;
    this.promptHash = metadata.promptHash ?? null;
    this.modelVersion = metadata.modelVersion ?? null;
  }
}

function sha256(value: string) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

async function executeToolStep(
  step: ResearchExecutionStepRow,
  run: ResearchRunRow,
  user: JWTPayload,
  dependencies: ResearchStepExecutorDependencies
): Promise<ResearchStepExecutionResult> {
  const tool = findTool(step.actor_id);
  if (!tool) throw new ResearchStepExecutionError(`Research tool not found: ${step.actor_id}`);
  const input = asRecord(step.input_snapshot);
  const manifestHash = sha256(JSON.stringify({
    command: tool.command,
    title: tool.title,
    description: tool.description,
    confirmationRequired: tool.confirmationRequired,
  }));
  const runner = dependencies.toolRunAndWait || createToolRunAndWait;
  const toolRun = await runner({
    command: step.actor_id,
    text: typeof input.text === 'string' ? input.text : '',
    attachments: Array.isArray(input.attachments) ? input.attachments as CreateToolRunInput['attachments'] : [],
    parameters: asRecord(input.parameters),
    projectId: run.project_id,
    chatSessionId: run.chat_session_id || undefined,
  }, user);
  const result = asRecord(toolRun?.result);
  if (!toolRun || !['completed', 'requires_confirmation'].includes(toolRun.status)) {
    throw new ResearchStepExecutionError(toolRun?.error || 'Research tool execution failed', {
      result,
      toolRunId: toolRun?.id || null,
      manifestHash,
    });
  }
  return {
    result,
    toolRunId: toolRun.id,
    manifestHash,
  };
}

async function executeSkillStep(
  step: ResearchExecutionStepRow,
  run: ResearchRunRow,
  dependencies: ResearchStepExecutorDependencies
): Promise<ResearchStepExecutionResult> {
  const skill = await getMarkdownSkill(step.actor_id);
  const input = asRecord(step.input_snapshot);
  const prompt = [
    `# Skill\n${skill.content || ''}`,
    `# Research task\n${JSON.stringify(run.structured_task || {})}`,
    `# Confirmed plan step\n${JSON.stringify({
      actorId: step.actor_id,
      stepNo: step.step_no,
      input,
    })}`,
    '# Output requirement\nReturn the research result in Markdown. Do not invent citations or source IDs.',
  ].join('\n\n');
  const manifestHash = sha256(skill.content || '');
  const promptHash = sha256(prompt);
  const modelVersion = dependencies.skillModelVersion || aiService.getModel();
  const completion = dependencies.skillCompletion
    || ((messages, options) => aiService.chatCompletion(messages, options));

  try {
    const content = await completion([
      { role: 'system', content: 'Execute the provided DesignOS Markdown Skill faithfully.' },
      { role: 'user', content: prompt },
    ], {
      model: dependencies.skillModelVersion,
      temperature: 0,
      maxTokens: 6000,
    });
    if (!content.trim()) throw new Error('Skill returned an empty result');
    return {
      result: { content },
      manifestHash,
      promptHash,
      modelVersion,
    };
  } catch (error) {
    throw new ResearchStepExecutionError(
      error instanceof Error ? error.message : 'Research skill execution failed',
      { manifestHash, promptHash, modelVersion }
    );
  }
}

export async function executeResearchStep(
  step: ResearchExecutionStepRow,
  run: ResearchRunRow,
  user: JWTPayload,
  dependencies: ResearchStepExecutorDependencies = {}
) {
  if (step.plan_version !== run.confirmed_plan_version || step.plan_version !== run.plan_version) {
    throw new ResearchStepExecutionError('Research step does not belong to the confirmed plan version');
  }
  return step.actor_type === 'tool'
    ? executeToolStep(step, run, user, dependencies)
    : executeSkillStep(step, run, dependencies);
}

export function toolStepHasRealEvidence(step: ResearchExecutionStepRow) {
  if (step.actor_type !== 'tool' || !step.tool_run_id) return false;
  if (!step.actor_id.startsWith('$research.')) return true;
  const result = asRecord(step.result_snapshot);
  const raw = asRecord(result.raw);
  return raw.source === 'users-research-all';
}

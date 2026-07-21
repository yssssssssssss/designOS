import api from '../../utils/api';

export type ResearchRunStatus =
  | 'draft'
  | 'plan_pending_confirmation'
  | 'confirmed'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ResearchStepStatus =
  | 'pending'
  | 'waiting_approval'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'cancelled';

export type ResearchPlanStep = {
  step_no: number;
  for_node: string;
  actor_type: 'skill' | 'tool';
  actor_id: string;
  purpose: string;
  rationale: string;
  risk: 'low' | 'medium' | 'high';
  approval_required: boolean;
  availability: 'ready' | 'degraded';
  degradation_notice?: string | null;
};

export type ResearchPlanSnapshot = {
  research_run_id: string;
  task_type: 'competitive_research' | 'user_research_planning' | 'voc_diagnosis';
  plan_version: number;
  generated_at: string;
  plan_summary: string;
  outcome: 'execution_required' | 'no_execution_needed';
  assumptions: Array<{ key: string; value: unknown; editable: boolean }>;
  steps: ResearchPlanStep[];
};

export type ResearchTask = {
  original_input: string;
  task_type: ResearchPlanSnapshot['task_type'];
  business_domain?: string;
  research_goal: string | null;
  target_users?: string;
  assumptions: Array<{ key: string; value: unknown; editable: boolean }>;
  confirmations: Array<{ key: string; question: string; suggested?: unknown }>;
  blocking_issues: Array<{ key: string; reason: string; kind: 'approval' | 'blocked' }>;
};

export type ResearchRun = {
  id: string;
  project_id: string;
  original_input: string;
  task_type: ResearchPlanSnapshot['task_type'] | null;
  structured_task: ResearchTask | null;
  plan_snapshot: ResearchPlanSnapshot | null;
  plan_version: number;
  confirmed_plan_version: number | null;
  status: ResearchRunStatus;
  approval_state: 'none' | 'pending' | 'approved' | 'rejected';
  orchestration_error?: string | null;
  report_snapshot: ResearchReport | null;
  created_at: string;
  updated_at: string;
};

export type ResearchExecutionStep = {
  id: string;
  research_run_id: string;
  plan_version: number;
  step_no: number;
  attempt_no: number;
  actor_type: 'skill' | 'tool';
  actor_id: string;
  status: ResearchStepStatus;
  approval_state: 'not_required' | 'pending' | 'approved' | 'rejected';
  tool_run_id?: string | null;
  input_snapshot: Record<string, unknown>;
  result_snapshot?: Record<string, unknown> | null;
  error?: string | null;
  latency_ms?: number | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
};

export type ResearchDecision = {
  node_key: string;
  final_state: string;
  reason: string;
  confidence?: number | null;
};

export type ResearchReport = {
  title: string;
  research_goal: string;
  method_summary: string;
  timeline: Array<{ phase: string; description: string; duration?: string }>;
  deliverables: Array<{ name: string; format?: string }>;
  capability_orchestration: Array<{ actor_type: 'skill' | 'tool'; actor_id: string; purpose: string }>;
  findings: Array<{
    statement: string;
    source_provenance: 'user_input' | 'knowledge_base' | 'tool_result' | 'llm_inference' | 'pending_human_confirm';
    source_refs: Array<{ source_id?: string; uri?: string; title?: string; citation_status: 'cited' | 'no_source' | 'pending' }>;
  }>;
};

export type ResearchRunDetail = {
  run: ResearchRun;
  decisions: ResearchDecision[];
  steps: ResearchExecutionStep[];
};

export type ResearchTimeline = {
  sources: Array<{
    citationStatus: 'cited' | 'no_source' | 'pending';
    reason?: string | null;
    source?: { id: string; title?: string | null; uri?: string | null } | null;
  }>;
  events: Array<Record<string, unknown>>;
};

export async function createResearchRun(projectId: string, originalInput: string) {
  const res = await api.post('/research/runs', { projectId, originalInput });
  return res.data.data as ResearchRun;
}

export async function generateResearchPlan(runId: string) {
  const res = await api.post(`/research/runs/${runId}/generate-plan`, {});
  return res.data.data as ResearchRunDetail;
}

export async function getResearchRun(runId: string) {
  const res = await api.get(`/research/runs/${runId}`);
  return res.data.data as ResearchRunDetail;
}

export async function confirmResearchPlan(runId: string, planVersion: number) {
  const res = await api.post(`/research/runs/${runId}/confirm`, { planVersion });
  return res.data.data as ResearchRunDetail;
}

export async function cancelResearchRun(runId: string) {
  const res = await api.post(`/research/runs/${runId}/cancel`, {});
  return res.data.data as ResearchRun;
}

export async function retryResearchRun(runId: string) {
  const res = await api.post(`/research/runs/${runId}/retry`, {});
  return res.data.data as ResearchRunDetail;
}

export async function approveResearchStep(runId: string, stepId: string) {
  const res = await api.post(`/research/runs/${runId}/steps/${stepId}/approve`, {});
  return res.data.data as ResearchExecutionStep;
}

export async function getResearchTimeline(runId: string) {
  const res = await api.get(`/research/runs/${runId}/timeline`);
  return res.data.data as ResearchTimeline;
}

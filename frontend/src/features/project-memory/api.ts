import api from '../../utils/api';

type CandidateTarget = 'personal' | 'project';
type CandidateSource = 'all' | 'tool' | 'meeting' | 'chat' | 'document' | 'oxygen';
type CandidateStatus = 'all' | 'pending' | 'confirmed' | 'rejected';
type MemoryTarget = 'all' | 'personal' | 'project' | 'team' | 'candidate';

export async function getProjectMemories(projectId: string, filters: {
  target: MemoryTarget;
  source: CandidateSource;
  status: CandidateStatus;
  query?: string;
}) {
  const response = await api.get(`/design-projects/${projectId}/memories`, {
    params: {
      target: filters.target,
      source: filters.source,
      status: filters.status,
      q: filters.query || undefined,
      limit: 80,
    },
  });
  return response.data;
}

export async function getProjectMemoryOverview(projectId: string) {
  const response = await api.get(`/design-projects/${projectId}`);
  return response.data;
}

export async function getProjectMemoryRelations(projectId: string) {
  const response = await api.get(`/design-projects/${projectId}/memory-relations`);
  return response.data;
}

export async function getTeamMemoryCandidates(projectId: string) {
  const response = await api.get(`/design-projects/${projectId}/team-memory-candidates`);
  return response.data;
}

export async function getProjectRetrospectives(projectId: string) {
  const response = await api.get(`/design-projects/${projectId}/retrospectives`);
  return response.data;
}

export async function confirmProjectMemoryCandidate(input: {
  candidateId: string;
  target?: CandidateTarget;
  sourceKind?: 'tool' | 'meeting';
  meetingId?: string | null;
}) {
  const response = input.sourceKind === 'meeting' && input.meetingId
    ? await api.post(`/meetings/${input.meetingId}/memory-updates/${input.candidateId}/confirm`)
    : await api.post(`/tools/memory-candidates/${input.candidateId}/confirm`, { target: input.target });
  return response.data.data;
}

export async function rejectProjectMemoryCandidate(input: {
  candidateId: string;
  sourceKind?: 'tool' | 'meeting';
  meetingId?: string | null;
}) {
  const response = input.sourceKind === 'meeting' && input.meetingId
    ? await api.post(`/meetings/${input.meetingId}/memory-updates/${input.candidateId}/reject`)
    : await api.post(`/tools/memory-candidates/${input.candidateId}/reject`);
  return response.data.data;
}

export async function updateToolMemoryCandidate(candidateId: string, values: {
  target: CandidateTarget;
  type: string;
  title: string;
  content: string;
}) {
  const response = await api.patch(`/tools/memory-candidates/${candidateId}`, values);
  return response.data.data;
}

export async function restoreToolMemoryCandidate(candidateId: string) {
  const response = await api.post(`/tools/memory-candidates/${candidateId}/restore`);
  return response.data.data;
}

export async function createManualProjectMemory(projectId: string, values: {
  target: 'personal' | 'project' | 'team';
  type: string;
  title: string;
  content: string;
}) {
  const response = await api.post(`/design-projects/${projectId}/memories`, values);
  return response.data.data;
}

export async function updateProjectMemoryStatus(projectId: string, input: {
  memoryId: string;
  kind: 'project' | 'personal' | 'team';
  action: 'archive' | 'restore' | 'supersede';
}) {
  const response = await api.patch(`/design-projects/${projectId}/memories/${input.kind}/${input.memoryId}/status`, {
    action: input.action,
  });
  return response.data.data;
}

export async function createTeamMemoryCandidate(projectId: string, input: {
  sourceMemoryType: 'project' | 'personal';
  sourceMemoryId: string;
}) {
  const response = await api.post(`/design-projects/${projectId}/team-memory-candidates`, input);
  return response.data.data;
}

export async function updateTeamMemoryCandidate(projectId: string, input: {
  candidateId: string;
  action: 'confirm' | 'reject';
}) {
  const response = await api.post(`/design-projects/${projectId}/team-memory-candidates/${input.candidateId}/${input.action}`);
  return response.data.data;
}

export async function createProjectRetrospective(projectId: string) {
  const response = await api.post(`/design-projects/${projectId}/retrospectives`);
  return response.data.data;
}

export async function updateProjectRetrospective(projectId: string, input: {
  retrospectiveId: string;
  action: 'confirm' | 'reject';
}) {
  const response = await api.post(`/design-projects/${projectId}/retrospectives/${input.retrospectiveId}/${input.action}`);
  return response.data.data;
}

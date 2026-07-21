import api from '../../utils/api';

export async function getDesignProjects() {
  const response = await api.get('/design-projects', { params: { page: 1, limit: 50 } });
  return response.data;
}

export async function getProjectTools() {
  const response = await api.get('/tools');
  return response.data;
}

export async function getProjectToolStatus() {
  const response = await api.get('/tools/status');
  return response.data;
}

export async function getMarkdownSkills() {
  const response = await api.get('/skills');
  return response.data;
}

export async function getProjectToolRuns(projectId: string) {
  const response = await api.get('/tools/runs', { params: { projectId, limit: 6 } });
  return response.data;
}

export async function getProjectSourcePreview(projectId: string) {
  const response = await api.get(`/design-projects/${projectId}/sources`, { params: { kind: 'all', limit: 4 } });
  return response.data;
}

export async function getDesignProject(projectId: string) {
  const response = await api.get(`/design-projects/${projectId}`);
  return response.data;
}

export async function getProjectChatSessions(projectId: string) {
  const response = await api.get('/chat/sessions', { params: { designProjectId: projectId, type: 'general' } });
  return response.data;
}

export async function createProjectChatSession(input: {
  projectId: string;
  title: string;
}) {
  const response = await api.post('/chat/sessions', {
    designProjectId: input.projectId,
    sessionType: 'general',
    title: input.title,
  });
  return response.data.data;
}

export async function getProjectChatMessages(sessionId: string) {
  const response = await api.get(`/chat/sessions/${sessionId}/messages`);
  return response.data;
}

export async function sendProjectChatMessage(input: {
  sessionId: string;
  content: string;
  skillName?: string;
}) {
  const response = await api.post(`/chat/sessions/${input.sessionId}/messages`, {
    content: input.content,
    skillName: input.skillName,
  });
  return response.data;
}

export async function createProjectToolRun(input: {
  command: string;
  text: string;
  projectId: string;
  chatSessionId: string;
}) {
  const response = await api.post('/tools/runs', input);
  return response.data.data;
}

export async function confirmProjectToolRun(runId: string) {
  const response = await api.post(`/tools/runs/${runId}/confirm`);
  return response.data.data;
}

export async function uploadMarkdownSkill(file: File) {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post('/skills/upload', formData);
  return response.data.data;
}

export async function archiveProjectMemory(projectId: string, input: {
  kind: 'project' | 'personal';
  memoryId: string;
}) {
  await api.patch(`/design-projects/${projectId}/memories/${input.kind}/${input.memoryId}/status`, {
    action: 'archive',
  });
}

export async function createDesignProject(values: {
  name: string;
  description?: string;
  stage?: 'before_design' | 'designing' | 'after_design';
}) {
  const response = await api.post('/design-projects', values);
  return response.data.data;
}

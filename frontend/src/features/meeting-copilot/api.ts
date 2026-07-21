import api from '../../utils/api';
import {
  Meeting,
  AsrSession,
  MeetingGoal,
  MeetingGoalPreset,
  MeetingEventLog,
  MeetingListResponse,
  MeetingState,
  MeetingSummary,
  MeetingWorkspaceSnapshot,
  MemoryUpdateCandidate,
  MockAsrFrameResult,
  OfflineTranscriptResult,
  OutcomeMetadata,
  ProjectMemory,
  SuggestionCard,
} from './types';

export type CreateMeetingGoalPayload = {
  projectId?: string;
  requirementId?: string;
  title: string;
  objective: string;
  expectedOutputs: string[];
  constraints: string[];
  openQuestions: string[];
  successCriteria: string[];
  presetKey?: string;
  scheduledAt?: string;
  durationMinutes?: number;
};

export async function fetchMeetingGoalPresets() {
  const res = await api.get('/meetings/goal-presets');
  return res.data.data as MeetingGoalPreset[];
}

export async function createMeetingGoal(payload: CreateMeetingGoalPayload) {
  const res = await api.post('/meetings/goals', payload);
  return res.data.data as MeetingGoal;
}

export async function createMeeting(payload: { goalId: string; title?: string }) {
  const res = await api.post('/meetings', payload);
  return res.data.data as Meeting;
}

export async function fetchMeetings(params?: { requirementId?: string; page?: number; limit?: number }) {
  const res = await api.get('/meetings', { params });
  return {
    data: res.data.data,
    meta: res.data.meta,
  } as MeetingListResponse;
}

export async function fetchMeeting(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}`);
  return res.data.data as Meeting;
}

export async function fetchMeetingWorkspace(
  meetingId: string,
  params?: { transcriptLimit?: number; before?: string }
) {
  const res = await api.get(`/meetings/${meetingId}/workspace`, { params });
  return res.data.data as MeetingWorkspaceSnapshot;
}

export async function deleteMeeting(meetingId: string) {
  const res = await api.delete(`/meetings/${meetingId}`);
  return res.data.data as { id: string };
}

export async function submitOfflineTranscript(meetingId: string, payload: { text: string }) {
  const res = await api.post(`/meetings/${meetingId}/offline-transcript`, payload);
  return res.data.data as OfflineTranscriptResult;
}

export async function startMockAsrSession(meetingId: string) {
  const res = await api.post(`/meetings/${meetingId}/asr/start`, { provider: 'mock' });
  return res.data.data as AsrSession;
}

export async function stopAsrSession(meetingId: string) {
  const res = await api.post(`/meetings/${meetingId}/asr/stop`);
  return res.data.data as AsrSession;
}

export async function sendMockAsrFrame(
  meetingId: string,
  payload: {
    type: 'partial' | 'final';
    text: string;
    sequence?: number;
  }
) {
  const res = await api.post(`/meetings/${meetingId}/asr/mock-frame`, payload);
  return res.data.data as MockAsrFrameResult;
}

export async function fetchMeetingEvents(meetingId: string, type?: string) {
  const res = await api.get(`/meetings/${meetingId}/events`, {
    params: { type },
  });
  return res.data.data as MeetingEventLog[];
}

export async function fetchMeetingState(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}/state`);
  return res.data.data as MeetingState;
}

export async function fetchMeetingSuggestions(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}/suggestions`);
  return res.data.data as SuggestionCard[];
}

export async function updateMeetingSuggestion(meetingId: string, suggestionId: string, status: SuggestionCard['status']) {
  const res = await api.patch(`/meetings/${meetingId}/suggestions/${suggestionId}`, { status });
  return res.data.data as SuggestionCard;
}

export async function createMeetingSummary(meetingId: string) {
  const res = await api.post(`/meetings/${meetingId}/summary`);
  return res.data.data as MeetingSummary;
}

export async function fetchMeetingSummary(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}/summary`);
  return res.data.data as MeetingSummary;
}

export async function fetchMemoryUpdates(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}/memory-updates`);
  return res.data.data as MemoryUpdateCandidate[];
}

export async function fetchRequirementMeetingMemories(requirementId: string, params?: { limit?: number }) {
  const res = await api.get(`/meetings/requirements/${requirementId}/memories`, { params });
  return res.data.data as ProjectMemory[];
}

export async function confirmMemoryUpdate(
  meetingId: string,
  updateId: string,
  payload?: {
    relation?: {
      kind: 'continuation' | 'supplement' | 'revision' | 'replacement' | 'withdrawal' | 'unresolved' | 'needs_confirm';
      targetProjectMemoryId?: string;
    };
  }
) {
  const res = await api.post(`/meetings/${meetingId}/memory-updates/${updateId}/confirm`, payload || {});
  return res.data.data as MemoryUpdateCandidate;
}

export async function fetchMeetingBriefing(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}/briefing`);
  return res.data.data;
}

export async function fetchRelationCandidates(meetingId: string) {
  const res = await api.get(`/meetings/${meetingId}/relation-candidates`);
  return res.data.data as {
    kinds: string[];
    candidates: Array<{ id: string; type: string; title: string; content: string; status: string }>;
  };
}

export async function editMemoryUpdate(
  meetingId: string,
  updateId: string,
  payload: { title?: string; content?: string; outcomeMetadata?: OutcomeMetadata }
) {
  const res = await api.patch(`/meetings/${meetingId}/memory-updates/${updateId}`, payload);
  return res.data.data as MemoryUpdateCandidate;
}

export async function updateExecutionStatus(
  meetingId: string,
  updateId: string,
  payload: { executionStatus: 'open' | 'done' | 'cancelled'; resolution?: string; reviewedAt?: string }
) {
  const res = await api.patch(`/meetings/${meetingId}/memory-updates/${updateId}/execution`, payload);
  return res.data.data as { id: string; metadata: OutcomeMetadata };
}

export async function rejectMemoryUpdate(meetingId: string, updateId: string) {
  const res = await api.post(`/meetings/${meetingId}/memory-updates/${updateId}/reject`);
  return res.data.data as MemoryUpdateCandidate;
}

export type MeetingGoal = {
  id: string;
  project_id?: string | null;
  requirement_id?: string | null;
  title: string;
  objective: string;
  expected_outputs: string[];
  constraints: string[];
  open_questions: string[];
  success_criteria: string[];
  preset_key?: string | null;
  scheduled_at?: string | null;
  duration_minutes?: number | null;
  created_by: string;
  created_at: string;
};

export type MeetingGoalPresetKey =
  | 'requirement_clarification'
  | 'design_review'
  | 'design_decision'
  | 'risk_schedule'
  | 'stage_retro';

export type MeetingGoalPreset = {
  key: MeetingGoalPresetKey;
  title: string;
  objective: string;
  expectedOutputs: string[];
  constraints: string[];
  openQuestions: string[];
  successCriteria: string[];
};

export type Meeting = {
  id: string;
  project_id?: string | null;
  requirement_id?: string | null;
  goal_id: string;
  title: string;
  status: 'draft' | 'running' | 'paused' | 'ended' | 'summarized' | 'archived';
  started_at?: string | null;
  ended_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type MeetingListItem = Meeting & {
  goal_title?: string | null;
  goal_objective?: string | null;
  requirement_title?: string | null;
  requirement_status?: string | null;
  created_by_name?: string | null;
  utterance_count: number;
  suggestion_count: number;
  decision_count: number;
  action_count: number;
  risk_count: number;
  summary_id?: string | null;
  summary_created_at?: string | null;
};

export type MeetingListResponse = {
  data: MeetingListItem[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

export type AudioSource = 'microphone' | 'system' | 'unknown';

export type TranscriptUtterance = {
  id: string;
  meetingId?: string;
  meeting_id?: string;
  speakerName?: string;
  speaker_name?: string;
  speakerSource?: 'manual' | 'platform' | 'diarization' | 'unknown';
  speaker_source?: 'manual' | 'platform' | 'diarization' | 'unknown';
  audioSource?: AudioSource;
  audio_source?: AudioSource;
  speakerConfidence?: number;
  speaker_confidence?: number;
  text: string;
  startedAtMs?: number;
  started_at_ms?: number;
  endedAtMs?: number;
  ended_at_ms?: number;
  source: 'asr_final' | 'manual';
  createdAt?: string;
  created_at?: string;
};

export type SemanticEvent = {
  id: string;
  meetingId: string;
  utteranceIds: string[];
  type:
    | 'topic'
    | 'question'
    | 'decision_candidate'
    | 'confirmed_decision'
    | 'action_item'
    | 'risk'
    | 'milestone'
    | 'evidence_needed'
    | 'progress_change';
  summary: string;
  confidence: number;
};

export type MeetingState = {
  meetingId: string;
  goalId: string;
  currentTopic?: string;
  openQuestions: Array<{ id: string; summary: string; createdAt?: string }>;
  decisionCandidates: Array<{ id: string; summary: string; createdAt?: string }>;
  confirmedDecisions: Array<{ id: string; summary: string; createdAt?: string }>;
  actionItems: Array<{ id: string; summary: string; owner?: string; deadline?: string; status: string; createdAt?: string }>;
  risks: Array<{ id: string; summary: string; createdAt?: string }>;
  milestones: Array<{ id: string; summary: string; createdAt?: string }>;
  progressChanges: Array<{ id: string; summary: string; type: string }>;
  updatedAt: string;
};

export type SuggestionCard = {
  id: string;
  meeting_id: string;
  type: 'focus' | 'clarification' | 'decision' | 'evidence' | 'risk' | 'milestone';
  title: string;
  body: string;
  suggested_question?: string | null;
  suggestedQuestion?: string | null;
  related_evidence_ids?: string[];
  relatedEvidenceIds?: string[];
  score: number;
  status: 'pending' | 'shown' | 'accepted' | 'dismissed' | 'handled' | 'expired';
  created_at: string;
};

export type OfflineTranscriptResult = {
  utterances: TranscriptUtterance[];
  events: SemanticEvent[];
  state: MeetingState;
  suggestions: SuggestionCard[];
};

export type AsrSession = {
  id: string;
  meeting_id: string;
  provider: 'mock' | 'qwen';
  status: 'running' | 'ended' | 'error';
  started_at: string;
  ended_at?: string | null;
};

export type MeetingEventLog = {
  id: string;
  meeting_id: string;
  session_id?: string | null;
  type: string;
  payload: Record<string, any>;
  sequence?: number | null;
  created_at: string;
};

export type MockAsrFrameResult = {
  event: MeetingEventLog;
  result: OfflineTranscriptResult | null;
};

export type RealtimeFinalTranscriptResult = {
  event: MeetingEventLog;
  utterances: TranscriptUtterance[];
  analysisStatus: 'pending';
};

export type RealtimeAnalysisResult = OfflineTranscriptResult;

export type MeetingSummary = {
  id: string;
  meeting_id: string;
  content: {
    summaryText?: string;
    decisions: Array<{ id: string; summary: string }>;
    confirmedDecisions: Array<{ id: string; summary: string }>;
    actionItems: Array<{ id: string; summary: string; owner?: string; deadline?: string }>;
    risks: Array<{ id: string; summary: string }>;
    openQuestions: Array<{ id: string; summary: string }>;
    milestones: Array<{ id: string; summary: string }>;
    context?: {
      projectId?: string | null;
      requirementId?: string | null;
      requirement?: { id: string; title: string; status: string; tags: string[] } | null;
      assets?: Array<{ id: string; name: string; type: string; tags: string[] }>;
      competitors?: Array<{ id: string; name: string; platform: string; category?: string | null; tags: string[] }>;
    };
    generatedAt: string;
  };
  created_at: string;
};

export type OutcomeMetadata = {
  owner?: string;
  dueAt?: string;
  executionStatus?: 'open' | 'done' | 'cancelled';
  resolution?: string;
  reviewedAt?: string;
};

export type MemoryUpdateCandidate = {
  id: string;
  project_id?: string | null;
  requirement_id?: string | null;
  meeting_id: string;
  type: 'decision' | 'action_item' | 'risk';
  title: string;
  content: string;
  source_ids: string[];
  confidence: number;
  status: 'pending' | 'confirmed' | 'rejected' | 'superseded';
  outcome_metadata?: OutcomeMetadata | null;
  created_by: string;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  rejected_by?: string | null;
  rejected_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type ProjectMemory = {
  id: string;
  project_id?: string | null;
  requirement_id?: string | null;
  meeting_id?: string | null;
  type: 'decision' | 'action_item' | 'risk';
  title: string;
  content: string;
  source_candidate_id?: string | null;
  created_by: string;
  created_by_name?: string | null;
  meeting_title?: string | null;
  created_at: string;
};

export type MeetingTranscriptPage = {
  items: TranscriptUtterance[];
  nextBefore: string | null;
};

export type MeetingWorkspaceSnapshot = {
  meeting: Meeting;
  goal: MeetingGoal | null;
  transcript: MeetingTranscriptPage;
  semanticEvents: SemanticEvent[];
  state: MeetingState;
  suggestions: SuggestionCard[];
  summary: MeetingSummary | null;
  memoryUpdates: MemoryUpdateCandidate[];
};

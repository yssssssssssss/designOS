export type TranscriptSource = 'asr_final' | 'manual';
export type SpeakerSource = 'manual' | 'platform' | 'diarization' | 'unknown';
export type AudioSource = 'microphone' | 'system' | 'unknown';

export interface MeetingGoal {
  id: string;
  projectId?: string | null;
  requirementId?: string | null;
  title: string;
  objective: string;
  expectedOutputs: string[];
  constraints: string[];
  openQuestions: string[];
  successCriteria: string[];
  presetKey?: string | null;
  scheduledAt?: string | null;
  durationMinutes?: number | null;
  createdBy: string;
  createdAt: string;
}

export interface TranscriptUtterance {
  id: string;
  meetingId: string;
  speakerId?: string;
  speakerName?: string;
  speakerSource: SpeakerSource;
  speakerConfidence: number;
  audioSource: AudioSource;
  text: string;
  startedAtMs: number;
  endedAtMs: number;
  confidence?: number;
  source: TranscriptSource;
  createdAt: string;
}

export type SemanticEventType =
  | 'topic'
  | 'question'
  | 'decision_candidate'
  | 'confirmed_decision'
  | 'action_item'
  | 'risk'
  | 'milestone'
  | 'evidence_needed'
  | 'progress_change';

export interface SemanticEvent {
  id: string;
  meetingId: string;
  utteranceIds: string[];
  type: SemanticEventType;
  summary: string;
  confidence: number;
  metadata?: {
    owner?: string;
    deadline?: string;
    progressType?: ProgressChangeType;
  };
  createdAt: string;
}

export interface AgendaItemState {
  id: string;
  title: string;
  status: 'open' | 'active' | 'closed';
  sourceEventIds: string[];
}

export interface OpenQuestion {
  id: string;
  summary: string;
  sourceEventIds: string[];
  createdAt: string;
}

export interface DecisionCandidate {
  id: string;
  summary: string;
  sourceEventIds: string[];
  createdAt: string;
}

export interface ConfirmedDecision {
  id: string;
  summary: string;
  sourceEventIds: string[];
  createdAt: string;
}

export interface ActionItem {
  id: string;
  summary: string;
  owner?: string;
  deadline?: string;
  status: 'open' | 'done';
  sourceEventIds: string[];
  createdAt: string;
}

export interface RiskItem {
  id: string;
  summary: string;
  sourceEventIds: string[];
  createdAt: string;
}

export interface Milestone {
  id: string;
  summary: string;
  sourceEventIds: string[];
  createdAt: string;
}

export type ProgressChangeType =
  | 'continuation'
  | 'supplement'
  | 'revision'
  | 'replacement'
  | 'withdrawal'
  | 'unresolved'
  | 'needs_confirm';

export interface ProgressChange {
  id: string;
  type: ProgressChangeType;
  summary: string;
  sourceEventIds: string[];
  createdAt: string;
}

export interface MeetingState {
  meetingId: string;
  goalId: string;
  currentTopic?: string;
  agendaProgress: AgendaItemState[];
  openQuestions: OpenQuestion[];
  decisionCandidates: DecisionCandidate[];
  confirmedDecisions: ConfirmedDecision[];
  actionItems: ActionItem[];
  risks: RiskItem[];
  milestones: Milestone[];
  progressChanges: ProgressChange[];
  updatedAt: string;
}

export type SuggestionType =
  | 'focus'
  | 'clarification'
  | 'decision'
  | 'evidence'
  | 'risk'
  | 'milestone';

export type SuggestionStatus =
  | 'pending'
  | 'shown'
  | 'accepted'
  | 'dismissed'
  | 'handled'
  | 'expired';

export interface SuggestionCard {
  id: string;
  meetingId: string;
  type: SuggestionType;
  title: string;
  body: string;
  suggestedQuestion?: string;
  relatedEvidenceIds: string[];
  score: number;
  status: SuggestionStatus;
  createdAt: string;
}

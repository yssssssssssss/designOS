import { JWTPayload } from '../../../types';
import { query, transaction } from '../../../utils/db';
import { meetingService, MeetingServiceError } from './meetingService';
import { AudioSource, SpeakerSource, TranscriptUtterance } from '../domain/types';

type AsrFrameType = 'partial' | 'final';
type AsrProvider = 'mock' | 'qwen';

type RunningAsrSession = {
  id: string;
  provider: AsrProvider;
};

interface StartAsrSessionInput {
  provider: AsrProvider;
  metadata?: Record<string, any>;
}

interface MockAsrFrameInput {
  type: AsrFrameType;
  text: string;
  speakerName?: string;
  speakerSource?: SpeakerSource;
  speakerConfidence?: number;
  audioSource?: AudioSource;
  sequence?: number;
  startedAtMs?: number;
  endedAtMs?: number;
  confidence?: number;
}

interface ProviderAsrFrameInput extends MockAsrFrameInput {
  provider: 'qwen';
}

async function getRunningSession(meetingId: string): Promise<RunningAsrSession | null> {
  const result = await query(
    `SELECT *
     FROM meeting_asr_sessions
     WHERE meeting_id = $1 AND status = 'running'
     ORDER BY started_at DESC
     LIMIT 1`,
    [meetingId]
  );
  return result.rows[0] || null;
}

async function insertEvent(input: {
  meetingId: string;
  sessionId?: string | null;
  type: string;
  payload: Record<string, any>;
  sequence?: number;
}) {
  const result = await query(
    `INSERT INTO meeting_event_logs (meeting_id, session_id, type, payload, sequence)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      input.meetingId,
      input.sessionId || null,
      input.type,
      JSON.stringify(input.payload),
      input.sequence ?? null,
    ]
  );
  return result.rows[0];
}

async function processAsrFrame(
  meetingId: string,
  session: RunningAsrSession,
  input: MockAsrFrameInput,
  user: JWTPayload
) {
  const eventType = input.type === 'partial' ? 'asr.partial' : 'asr.final';
  const event = await insertEvent({
    meetingId,
    sessionId: session.id,
    type: eventType,
    payload: {
      text: input.text,
      speakerName: input.speakerName,
      speakerSource: input.speakerSource || (input.speakerName ? 'manual' : 'unknown'),
      speakerConfidence: input.speakerConfidence ?? (input.speakerName ? 1 : 0),
      audioSource: input.audioSource || 'unknown',
      confidence: input.confidence,
      provider: session.provider,
    },
    sequence: input.sequence,
  });

  if (input.type === 'partial') {
    return { event, result: null };
  }

  const result = await meetingService.processRealtimeFinalTranscript(meetingId, {
    speakerName: input.speakerName,
    speakerSource: input.speakerSource,
    speakerConfidence: input.speakerConfidence,
    audioSource: input.audioSource,
    text: input.text,
    startedAtMs: input.startedAtMs,
    endedAtMs: input.endedAtMs,
    confidence: input.confidence,
  }, user);

  return { event, result };
}

async function processProviderFinalAsrFrame(
  meetingId: string,
  session: RunningAsrSession,
  input: ProviderAsrFrameInput,
  user: JWTPayload
) {
  const event = await insertEvent({
    meetingId,
    sessionId: session.id,
    type: 'asr.final',
    payload: {
      text: input.text,
      speakerName: input.speakerName,
      speakerSource: input.speakerSource || (input.speakerName ? 'manual' : 'unknown'),
      speakerConfidence: input.speakerConfidence ?? (input.speakerName ? 1 : 0),
      audioSource: input.audioSource || 'unknown',
      confidence: input.confidence,
      provider: session.provider,
    },
    sequence: input.sequence,
  });

  const result = await meetingService.insertRealtimeFinalTranscript(meetingId, {
    speakerName: input.speakerName,
    speakerSource: input.speakerSource,
    speakerConfidence: input.speakerConfidence,
    audioSource: input.audioSource,
    text: input.text,
    startedAtMs: input.startedAtMs,
    endedAtMs: input.endedAtMs,
    confidence: input.confidence,
  }, user);

  return {
    event,
    utterances: result.utterances,
    analysisStatus: 'pending' as const,
  };
}

export const realtimeMeetingService = {
  async startAsrSession(meetingId: string, input: StartAsrSessionInput, user: JWTPayload) {
    return transaction(async () => {
      await meetingService.getMeeting(meetingId, user);
      const existing = await getRunningSession(meetingId);
      if (existing) return existing;

      const result = await query(
        `INSERT INTO meeting_asr_sessions (meeting_id, provider, status, metadata)
         VALUES ($1, $2, 'running', $3)
         RETURNING *`,
        [meetingId, input.provider, JSON.stringify(input.metadata || {})]
      );
      await query(`UPDATE meetings SET status = 'running', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = $1`, [meetingId]);
      await insertEvent({
        meetingId,
        sessionId: result.rows[0].id,
        type: 'asr.session.started',
        payload: { provider: input.provider },
      });
      return result.rows[0];
    });
  },

  async stopAsrSession(meetingId: string, user: JWTPayload) {
    return transaction(async () => {
      await meetingService.getMeeting(meetingId, user);
      const session = await getRunningSession(meetingId);
      if (!session) throw new MeetingServiceError(404, 'Running ASR session not found');

      const result = await query(
        `UPDATE meeting_asr_sessions
         SET status = 'ended', ended_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [session.id]
      );
      await insertEvent({
        meetingId,
        sessionId: session.id,
        type: 'asr.session.ended',
        payload: { provider: session.provider },
      });
      return result.rows[0];
    });
  },

  async markAsrSessionError(meetingId: string, message: string, user: JWTPayload) {
    await meetingService.getMeeting(meetingId, user);
    const session = await getRunningSession(meetingId);
    if (!session) return null;

    const result = await query(
      `UPDATE meeting_asr_sessions
       SET status = 'error', ended_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [session.id]
    );
    await insertEvent({
      meetingId,
      sessionId: session.id,
      type: 'asr.session.error',
      payload: { provider: session.provider, message },
    });
    return result.rows[0];
  },

  async logRealtimeAnalysisError(meetingId: string, message: string, user: JWTPayload) {
    await meetingService.getMeeting(meetingId, user);
    const session = await getRunningSession(meetingId);
    await insertEvent({
      meetingId,
      sessionId: session?.id,
      type: 'ai.analysis.failed',
      payload: { message },
    });
  },

  async handleMockAsrFrame(meetingId: string, input: MockAsrFrameInput, user: JWTPayload) {
    await meetingService.getMeeting(meetingId, user);
    const session = await getRunningSession(meetingId);
    if (!session) throw new MeetingServiceError(409, 'Start an ASR session before sending frames');
    if (session.provider !== 'mock') throw new MeetingServiceError(409, 'Mock frames require a mock ASR session');

    return processAsrFrame(meetingId, session, input, user);
  },

  async handleProviderAsrFrame(meetingId: string, input: ProviderAsrFrameInput, user: JWTPayload) {
    await meetingService.getMeeting(meetingId, user);
    const session = await getRunningSession(meetingId);
    if (!session) throw new MeetingServiceError(409, 'Start an ASR session before sending frames');
    if (session.provider !== input.provider) throw new MeetingServiceError(409, 'ASR frame provider does not match the running session');

    if (input.type === 'partial') return processAsrFrame(meetingId, session, input, user);
    return processProviderFinalAsrFrame(meetingId, session, input, user);
  },

  async analyzeRealtimeFinalTranscript(meetingId: string, utterances: TranscriptUtterance[], user: JWTPayload) {
    return meetingService.analyzeRealtimeFinalUtterances(meetingId, utterances, user);
  },

  async createAnalysisFallbackSuggestions(
    meetingId: string,
    utterances: TranscriptUtterance[],
    message: string,
    user: JWTPayload
  ) {
    return meetingService.createAnalysisFallbackSuggestions(meetingId, utterances, message, user);
  },

  async listEvents(meetingId: string, user: JWTPayload, type?: string) {
    await meetingService.getMeeting(meetingId, user);
    const params: any[] = [meetingId];
    let where = 'WHERE meeting_id = $1';
    if (type) {
      params.push(type);
      where += ' AND type = $2';
    }
    const result = await query(
      `SELECT *
       FROM meeting_event_logs
       ${where}
       ORDER BY created_at ASC, sequence ASC NULLS LAST`,
      params
    );
    return result.rows;
  },
};

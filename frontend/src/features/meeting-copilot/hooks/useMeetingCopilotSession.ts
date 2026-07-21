import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import { useMutation } from '@tanstack/react-query';
import {
  confirmMemoryUpdate,
  createMeetingSummary,
  editMemoryUpdate,
  fetchMemoryUpdates,
  fetchMeetingWorkspace,
  rejectMemoryUpdate,
  submitOfflineTranscript,
  updateExecutionStatus,
  updateMeetingSuggestion,
} from '../api';
import { LiveCaptionLine } from '../components/TranscriptPanel';
import {
  MeetingState,
  MeetingSummary,
  MemoryUpdateCandidate,
  MockAsrFrameResult,
  OutcomeMetadata,
  RealtimeAnalysisResult,
  RealtimeFinalTranscriptResult,
  SemanticEvent,
  SuggestionCard,
  TranscriptUtterance,
} from '../types';

const PARTIAL_LINE_CHAR_LIMIT = 34;
const PARTIAL_SILENCE_MS = 3500;
const SNAPSHOT_TRANSCRIPT_LIMIT = 100;

export type AnalysisStatus = 'idle' | 'analyzing' | 'updated' | 'failed';

function splitCaptionText(text: string) {
  const value = text.trim();
  if (!value) return [];

  const chunks: string[] = [];
  for (let index = 0; index < value.length; index += PARTIAL_LINE_CHAR_LIMIT) {
    chunks.push(value.slice(index, index + PARTIAL_LINE_CHAR_LIMIT));
  }
  return chunks;
}

function mergePartialCaptionLines(lines: LiveCaptionLine[], text: string, now: number): LiveCaptionLine[] {
  const chunks = splitCaptionText(text);
  if (chunks.length === 0) return lines;

  let activeStart = lines.length;
  while (activeStart > 0 && lines[activeStart - 1].active) {
    activeStart -= 1;
  }

  const activeLines = lines.slice(activeStart);
  const lastActiveLine = activeLines[activeLines.length - 1];
  const lastLine = lines[lines.length - 1];
  const lastUpdate = lastActiveLine?.updatedAt || lastLine?.updatedAt || 0;
  const shouldStartNewLine = activeLines.length === 0 || (lastUpdate > 0 && now - lastUpdate > PARTIAL_SILENCE_MS);
  const stableLines = shouldStartNewLine ? lines.map((line) => ({ ...line, active: false })) : lines.slice(0, activeStart);
  const nextActiveLines = chunks.map((chunk, index) => ({
    id: `partial_${now}_${index}`,
    text: chunk,
    active: true,
    updatedAt: now,
  }));

  return [...stableLines, ...nextActiveLines].slice(-6);
}

function settleFinalCaptionLines(lines: LiveCaptionLine[], text: string, now: number): LiveCaptionLine[] {
  const chunks = splitCaptionText(text);
  const inactiveLines = lines.map((line) => ({ ...line, active: false }));
  if (chunks.length === 0) return inactiveLines.slice(-6);

  const finalText = chunks.join('');
  const activeText = lines.filter((line) => line.active).map((line) => line.text).join('');
  const latestText = inactiveLines.slice(-chunks.length).map((line) => line.text).join('');
  if (activeText === finalText || latestText === finalText) {
    return inactiveLines.slice(-6);
  }

  const finalLines = chunks.map((chunk, index) => ({
    id: `final_caption_${now}_${index}`,
    text: chunk,
    active: false,
    updatedAt: now,
  }));
  return [...inactiveLines, ...finalLines].slice(-6);
}

function prependUniqueSuggestions(current: SuggestionCard[], incoming: SuggestionCard[]) {
  const seen = new Set<string>();
  return [...incoming, ...current].filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function useMeetingCopilotSession(options: {
  meetingId?: string;
  readOnly?: boolean;
}) {
  const meetingId = options.meetingId;
  const [liveCaptionLines, setLiveCaptionLines] = useState<LiveCaptionLine[]>([]);
  const [utterances, setUtterances] = useState<TranscriptUtterance[]>([]);
  const [semanticEvents, setSemanticEvents] = useState<SemanticEvent[]>([]);
  const [state, setState] = useState<MeetingState | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionCard[]>([]);
  const [summary, setSummary] = useState<MeetingSummary | null>(null);
  const [memoryUpdates, setMemoryUpdates] = useState<MemoryUpdateCandidate[]>([]);
  const [updatingSuggestionId, setUpdatingSuggestionId] = useState<string | null>(null);
  const [updatingMemoryId, setUpdatingMemoryId] = useState<string | null>(null);
  const [analysisStatus, setAnalysisStatus] = useState<AnalysisStatus>('idle');
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [loadingMoreTranscript, setLoadingMoreTranscript] = useState(false);
  const [transcriptCursor, setTranscriptCursor] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<number | null>(null);
  const lastMeetingIdRef = useRef<string | undefined>();
  const requestTokenRef = useRef(0);

  const resetSessionData = useCallback(() => {
    setLiveCaptionLines([]);
    setUtterances([]);
    setSemanticEvents([]);
    setState(null);
    setSuggestions([]);
    setSummary(null);
    setMemoryUpdates([]);
    setAnalysisStatus('idle');
    setTranscriptCursor(null);
    setStartedAt(null);
    setDurationMinutes(null);
  }, []);

  useEffect(() => {
    if (lastMeetingIdRef.current === meetingId) return;
    lastMeetingIdRef.current = meetingId;
    // Invalidate any in-flight snapshot/pagination request from the previous meeting.
    const token = (requestTokenRef.current += 1);
    resetSessionData();

    if (!meetingId) return;
    setLoadingSnapshot(true);
    fetchMeetingWorkspace(meetingId, { transcriptLimit: SNAPSHOT_TRANSCRIPT_LIMIT })
      .then((snapshot) => {
        if (requestTokenRef.current !== token) return;
        setUtterances(snapshot.transcript.items);
        setTranscriptCursor(snapshot.transcript.nextBefore);
        setSemanticEvents(snapshot.semanticEvents);
        setSuggestions(snapshot.suggestions);
        setSummary(snapshot.summary);
        setMemoryUpdates(snapshot.memoryUpdates);
        setStartedAt(snapshot.meeting?.started_at ?? null);
        setDurationMinutes(snapshot.goal?.duration_minutes ?? null);
        // Only hydrate meeting state when the meeting has real content, so a brand-new
        // empty meeting keeps `state === null` (summary action stays disabled).
        if (snapshot.transcript.items.length > 0 || snapshot.semanticEvents.length > 0) {
          setState(snapshot.state);
          setAnalysisStatus('updated');
        }
      })
      .catch((err: any) => {
        if (requestTokenRef.current !== token) return;
        message.error(err.response?.data?.error || err.message || '加载会议失败');
      })
      .finally(() => {
        if (requestTokenRef.current === token) setLoadingSnapshot(false);
      });
  }, [meetingId, resetSessionData]);

  const loadMoreTranscript = useCallback(() => {
    if (!meetingId || !transcriptCursor || loadingMoreTranscript) return;
    const token = requestTokenRef.current;
    setLoadingMoreTranscript(true);
    fetchMeetingWorkspace(meetingId, { transcriptLimit: SNAPSHOT_TRANSCRIPT_LIMIT, before: transcriptCursor })
      .then((snapshot) => {
        if (requestTokenRef.current !== token) return;
        setUtterances((current) => [...snapshot.transcript.items, ...current]);
        setTranscriptCursor(snapshot.transcript.nextBefore);
      })
      .catch((err: any) => {
        if (requestTokenRef.current !== token) return;
        message.error(err.response?.data?.error || err.message || '加载更早记录失败');
      })
      .finally(() => {
        if (requestTokenRef.current === token) setLoadingMoreTranscript(false);
      });
  }, [meetingId, transcriptCursor, loadingMoreTranscript]);

  const transcriptMutation = useMutation({
    mutationFn: (values: { text: string }) => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      return submitOfflineTranscript(meetingId, values);
    },
    onSuccess: (result) => {
      setLiveCaptionLines([]);
      setUtterances((current) => [...current, ...result.utterances]);
      setSemanticEvents((current) => [...result.events, ...current]);
      setState(result.state);
      setSuggestions((current) => prependUniqueSuggestions(current, result.suggestions));
      setSummary(null);
      setMemoryUpdates([]);
      setAnalysisStatus('updated');
      message.success('文本已分析');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '分析失败');
    },
  });

  const suggestionMutation = useMutation({
    mutationFn: async ({ suggestion, status }: { suggestion: SuggestionCard; status: SuggestionCard['status'] }) => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      setUpdatingSuggestionId(suggestion.id);
      return updateMeetingSuggestion(meetingId, suggestion.id, status);
    },
    onSuccess: (updated) => {
      setSuggestions((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '更新建议失败');
    },
    onSettled: () => {
      setUpdatingSuggestionId(null);
    },
  });

  const summaryMutation = useMutation({
    mutationFn: async () => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      const result = await createMeetingSummary(meetingId);
      const updates = await fetchMemoryUpdates(meetingId);
      return { result, updates };
    },
    onSuccess: ({ result, updates }) => {
      setSummary(result);
      setMemoryUpdates(updates);
      message.success('总结已生成');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '生成总结失败');
    },
  });

  const confirmMemoryMutation = useMutation({
    mutationFn: async ({
      update,
      relation,
    }: {
      update: MemoryUpdateCandidate;
      relation?: {
        kind: 'continuation' | 'supplement' | 'revision' | 'replacement' | 'withdrawal' | 'unresolved' | 'needs_confirm';
        targetProjectMemoryId?: string;
      };
    }) => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      setUpdatingMemoryId(update.id);
      return confirmMemoryUpdate(meetingId, update.id, relation ? { relation } : undefined);
    },
    onSuccess: (updated) => {
      setMemoryUpdates((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '确认记忆失败');
    },
    onSettled: () => {
      setUpdatingMemoryId(null);
    },
  });

  const rejectMemoryMutation = useMutation({
    mutationFn: async (update: MemoryUpdateCandidate) => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      setUpdatingMemoryId(update.id);
      return rejectMemoryUpdate(meetingId, update.id);
    },
    onSuccess: (updated) => {
      setMemoryUpdates((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '拒绝记忆失败');
    },
    onSettled: () => {
      setUpdatingMemoryId(null);
    },
  });

  const editMemoryMutation = useMutation({
    mutationFn: async ({
      update,
      payload,
    }: {
      update: MemoryUpdateCandidate;
      payload: { title?: string; content?: string; outcomeMetadata?: OutcomeMetadata };
    }) => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      setUpdatingMemoryId(update.id);
      return editMemoryUpdate(meetingId, update.id, payload);
    },
    onSuccess: (updated) => {
      setMemoryUpdates((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      message.success('已保存编辑');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '编辑候选失败');
    },
    onSettled: () => {
      setUpdatingMemoryId(null);
    },
  });

  const executionMutation = useMutation({
    mutationFn: async ({
      update,
      payload,
    }: {
      update: MemoryUpdateCandidate;
      payload: { executionStatus: 'open' | 'done' | 'cancelled'; resolution?: string };
    }) => {
      if (!meetingId) throw new Error('Meeting is not created');
      if (options.readOnly) throw new Error('Meeting is read-only');
      setUpdatingMemoryId(update.id);
      return updateExecutionStatus(meetingId, update.id, payload);
    },
    onSuccess: (_result, variables) => {
      // Reflect the new execution status locally by keeping the candidate row and
      // patching its outcome_metadata display copy. project_memories.metadata is the
      // real source of truth; the candidate row is unchanged server-side.
      setMemoryUpdates((current) =>
        current.map((item) => (
          item.id === variables.update.id
            ? {
                ...item,
                outcome_metadata: {
                  ...(item.outcome_metadata || {}),
                  executionStatus: variables.payload.executionStatus,
                  resolution: variables.payload.resolution ?? item.outcome_metadata?.resolution,
                },
              }
            : item
        ))
      );
      message.success('执行状态已更新');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '更新执行状态失败');
    },
    onSettled: () => {
      setUpdatingMemoryId(null);
    },
  });

  const applyFinalResult = useCallback((result: RealtimeFinalTranscriptResult) => {
    const finalText = typeof result.event.payload?.text === 'string'
      ? result.event.payload.text
      : result.utterances.map((item) => item.text).join('\n');
    setLiveCaptionLines((current) => settleFinalCaptionLines(current, finalText, Date.now()));
    if (result.utterances.length === 0) return;
    setUtterances((current) => [...current, ...result.utterances]);
    setSummary(null);
    setMemoryUpdates([]);
    setAnalysisStatus('analyzing');
  }, []);

  const applyAnalysisResult = useCallback((result: RealtimeAnalysisResult) => {
    setSemanticEvents((current) => [...result.events, ...current]);
    setState(result.state);
    setSuggestions((current) => prependUniqueSuggestions(current, result.suggestions));
    setSummary(null);
    setMemoryUpdates([]);
    setAnalysisStatus('updated');
  }, []);

  const applyPartialResult = useCallback((result: MockAsrFrameResult) => {
    const text = result.event.payload?.text;
    if (typeof text !== 'string' || !text.trim()) return;
    setLiveCaptionLines((current) => mergePartialCaptionLines(current, text, Date.now()));
  }, []);

  const applyAnalysisFailed = useCallback((_message: string, fallbackSuggestions: SuggestionCard[] = []) => {
    if (fallbackSuggestions.length > 0) {
      setSuggestions((current) => prependUniqueSuggestions(current, fallbackSuggestions));
    }
    setAnalysisStatus('failed');
  }, []);

  const counters = useMemo(() => ({
    utterances: utterances.length,
    decisions: (state?.decisionCandidates.length || 0) + (state?.confirmedDecisions.length || 0),
    actions: state?.actionItems.length || 0,
    risks: (state?.risks.length || 0) + (state?.openQuestions.length || 0),
  }), [state, utterances.length]);

  return {
    liveCaptionLines,
    utterances,
    semanticEvents,
    state,
    suggestions,
    summary,
    memoryUpdates,
    updatingSuggestionId,
    updatingMemoryId,
    analysisStatus,
    counters,
    loadingSnapshot,
    startedAt,
    durationMinutes,
    hasMoreTranscript: Boolean(transcriptCursor),
    loadingMoreTranscript,
    loadMoreTranscript,
    loadingTranscript: transcriptMutation.isPending,
    loadingSummary: summaryMutation.isPending,
    submitTranscript: (values: { text: string }) => transcriptMutation.mutate(values),
    updateSuggestion: (suggestion: SuggestionCard, status: SuggestionCard['status']) => (
      suggestionMutation.mutate({ suggestion, status })
    ),
    createSummary: () => summaryMutation.mutate(),
    confirmMemoryUpdate: (
      update: MemoryUpdateCandidate,
      relation?: {
        kind: 'continuation' | 'supplement' | 'revision' | 'replacement' | 'withdrawal' | 'unresolved' | 'needs_confirm';
        targetProjectMemoryId?: string;
      }
    ) => confirmMemoryMutation.mutate({ update, relation }),
    rejectMemoryUpdate: (update: MemoryUpdateCandidate) => rejectMemoryMutation.mutate(update),
    editMemoryUpdate: (
      update: MemoryUpdateCandidate,
      payload: { title?: string; content?: string; outcomeMetadata?: OutcomeMetadata }
    ) => editMemoryMutation.mutate({ update, payload }),
    updateExecutionStatus: (
      update: MemoryUpdateCandidate,
      payload: { executionStatus: 'open' | 'done' | 'cancelled'; resolution?: string }
    ) => executionMutation.mutate({ update, payload }),
    applyPartialResult,
    applyFinalResult,
    applyAnalysisResult,
    applyAnalysisFailed,
    setAnalysisStatus,
    resetSessionData,
  };
}

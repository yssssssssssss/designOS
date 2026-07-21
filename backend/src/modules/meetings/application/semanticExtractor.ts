import { SemanticEvent, TranscriptUtterance } from '../domain/types';

interface ExtractSemanticEventsInput {
  meetingId: string;
  utterances: TranscriptUtterance[];
  createdAt: string;
  idFactory?: (index: number) => string;
}

function normalizeSummary(text: string) {
  return text.trim().replace(/\s+/g, ' ');
}

function isDecisionCandidate(text: string) {
  return /就这么定|决定|定下来|确认这个方向|先不接|优先做|先做/.test(text);
}

function isRisk(text: string) {
  return /风险|可能|依赖|排期|权限|数据|安全|预算|打断/.test(text);
}

function isQuestion(text: string) {
  return /[?？]$/.test(text) || /需要确认|待确认|还没确定/.test(text);
}

function parseAction(text: string): { owner?: string; deadline?: string } | null {
  const ownerDeadline = text.match(/^(.{1,12}?)(?:负责|来负责)(.*?)(下周[一二三四五六日天]?前|本周[一二三四五六日天]?前|今天|明天|\d{1,2}月\d{1,2}日前|deadline[^，。]*)/i);
  if (ownerDeadline) {
    return {
      owner: ownerDeadline[1].trim(),
      deadline: ownerDeadline[3].trim(),
    };
  }

  if (/负责|owner/i.test(text)) {
    return {};
  }

  return null;
}

function normalizeOwner(owner?: string) {
  return owner?.trim().replace(/[，。！？,.!?]$/g, '');
}

function isSelfReference(owner?: string) {
  const normalized = normalizeOwner(owner);
  return normalized === '我' || normalized === '我来' || normalized === '本人';
}

function isAmbiguousReference(owner?: string) {
  const normalized = normalizeOwner(owner);
  return normalized === '你' || normalized === '你来' || normalized === '他' || normalized === '她' || normalized === '我们';
}

function resolveActionOwner(
  action: { owner?: string; deadline?: string },
  utterance: TranscriptUtterance
): { owner?: string; deadline?: string } {
  const owner = normalizeOwner(action.owner);
  if (!owner) return action;

  if (isSelfReference(owner)) {
    return {
      ...action,
      owner: utterance.speakerSource === 'unknown' ? undefined : utterance.speakerName,
    };
  }

  if (isAmbiguousReference(owner)) {
    return {
      ...action,
      owner: undefined,
    };
  }

  return {
    ...action,
    owner,
  };
}

export function extractSemanticEventsFromUtterances(input: ExtractSemanticEventsInput): SemanticEvent[] {
  const idFactory = input.idFactory || ((index: number) => `event_${Date.now()}_${index}`);
  const events: SemanticEvent[] = [];

  for (const utterance of input.utterances) {
    const text = normalizeSummary(utterance.text);
    const parsedAction = parseAction(text);
    const action = parsedAction ? resolveActionOwner(parsedAction, utterance) : null;

    if (isDecisionCandidate(text)) {
      events.push({
        id: idFactory(events.length + 1),
        meetingId: input.meetingId,
        utteranceIds: [utterance.id],
        type: 'decision_candidate',
        summary: text,
        confidence: 0.78,
        createdAt: input.createdAt,
      });
    }

    if (action) {
      events.push({
        id: idFactory(events.length + 1),
        meetingId: input.meetingId,
        utteranceIds: [utterance.id],
        type: 'action_item',
        summary: text,
        confidence: action.owner && action.deadline ? 0.86 : 0.68,
        metadata: action,
        createdAt: input.createdAt,
      });
    }

    if (isRisk(text)) {
      events.push({
        id: idFactory(events.length + 1),
        meetingId: input.meetingId,
        utteranceIds: [utterance.id],
        type: 'risk',
        summary: text,
        confidence: 0.76,
        createdAt: input.createdAt,
      });
    }

    if (isQuestion(text)) {
      events.push({
        id: idFactory(events.length + 1),
        meetingId: input.meetingId,
        utteranceIds: [utterance.id],
        type: 'question',
        summary: text,
        confidence: 0.72,
        createdAt: input.createdAt,
      });
    }
  }

  return events;
}

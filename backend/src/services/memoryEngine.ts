import { query } from '../utils/db';
import { retrieveAndLogMemories, retrieveMemories, type MemoryContextType, type RetrievedMemory } from './memoryRetriever';
import type { JWTPayload } from '../types';

export type MemoryEngineSearchInput = {
  projectId?: string | null;
  userId?: string | null;
  text?: string | null;
  limit?: number;
};

export type MemoryEngineContextInput = {
  projectId?: string | null;
  text?: string | null;
  limit?: number;
  contextType: MemoryContextType;
  contextId?: string | null;
  user: JWTPayload;
  reason?: string;
};

export type MemoryCandidateDraft = {
  projectId?: string | null;
  userId?: string | null;
  title: string;
  content: string;
  type: string;
};

export interface MemoryEngine {
  search(input: MemoryEngineSearchInput): Promise<RetrievedMemory[]>;
  searchAndLog(input: MemoryEngineContextInput): Promise<RetrievedMemory[]>;
  score(memory: RetrievedMemory, text?: string | null): number;
  isDuplicateCandidate(candidate: MemoryCandidateDraft): Promise<boolean>;
}

function tokens(text?: string | null) {
  return Array.from(new Set(
    String(text || '')
      .toLowerCase()
      .split(/[\s,，。；;、:：/\\|()[\]{}"'!?！？<>\-]+/)
      .map((item) => item.trim())
      .filter((item) => item.length >= 2)
  ));
}

function importanceByType(type: string) {
  if (type === 'decision' || type === 'risk') return 3;
  if (type === 'insight' || type === 'recommendation' || type === 'evaluation') return 2;
  return 1;
}

export class PostgreSQLMemoryEngine implements MemoryEngine {
  async search(input: MemoryEngineSearchInput) {
    const memories = await retrieveMemories(input);
    return memories.sort((a, b) => this.score(b, input.text) - this.score(a, input.text));
  }

  async searchAndLog(input: MemoryEngineContextInput) {
    const memories = await retrieveAndLogMemories(input);
    return memories.sort((a, b) => this.score(b, input.text) - this.score(a, input.text));
  }

  score(memory: RetrievedMemory, text?: string | null) {
    const queryTokens = tokens(text);
    const memoryText = `${memory.type} ${memory.title} ${memory.content}`.toLowerCase();
    const keywordScore = queryTokens.filter((token) => memoryText.includes(token)).length * 2;
    const importanceScore = importanceByType(memory.type);
    const ageMs = Date.now() - new Date(memory.createdAt).getTime();
    const recencyScore = Math.max(0, 2 - ageMs / (1000 * 60 * 60 * 24 * 30));
    return keywordScore + importanceScore + recencyScore;
  }

  async isDuplicateCandidate(candidate: MemoryCandidateDraft) {
    const title = candidate.title.trim();
    const content = candidate.content.trim();
    if (!title || !content) return false;

    const projectResult = candidate.projectId
      ? await query(
        `
        SELECT 1
        FROM project_memories
        WHERE project_id = $1
          AND (LOWER(title) = LOWER($2) OR LOWER(content) = LOWER($3))
        LIMIT 1
        `,
        [candidate.projectId, title, content]
      )
      : { rows: [] };

    if (projectResult.rows.length > 0) return true;

    const personalResult = candidate.userId
      ? await query(
        `
        SELECT 1
        FROM user_memories
        WHERE user_id = $1
          AND ($2::text IS NULL OR project_id = $2)
          AND (LOWER(title) = LOWER($3) OR LOWER(content) = LOWER($4))
        LIMIT 1
        `,
        [candidate.userId, candidate.projectId || null, title, content]
      )
      : { rows: [] };

    return personalResult.rows.length > 0;
  }
}

export const memoryEngine: MemoryEngine = new PostgreSQLMemoryEngine();

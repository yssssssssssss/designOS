import { memoryEngine, type MemoryCandidateDraft, type MemoryEngineContextInput, type MemoryEngineSearchInput } from './memoryEngine';
import type { RetrievedMemory } from './memoryRetriever';

export type MemoryProviderExtractInput = {
  sourceKind: 'chat' | 'tool' | 'meeting' | 'oxygen' | 'document' | 'manual';
  sourceId?: string | null;
  projectId?: string | null;
  userId?: string | null;
  content: string;
};

export type MemoryProviderConflict = {
  memory: RetrievedMemory;
  reason: string;
};

export interface MemoryProvider {
  extract(input: MemoryProviderExtractInput): Promise<MemoryCandidateDraft[]>;
  retrieve(input: MemoryEngineSearchInput): Promise<RetrievedMemory[]>;
  retrieveAndLog(input: MemoryEngineContextInput): Promise<RetrievedMemory[]>;
  rank(memories: RetrievedMemory[], text?: string | null): RetrievedMemory[];
  summarize(memories: RetrievedMemory[]): string;
  detectConflicts(candidate: MemoryCandidateDraft): Promise<MemoryProviderConflict[]>;
}

export class PostgresMemoryProvider implements MemoryProvider {
  async extract(_input: MemoryProviderExtractInput): Promise<MemoryCandidateDraft[]> {
    return [];
  }

  async retrieve(input: MemoryEngineSearchInput) {
    return memoryEngine.search(input);
  }

  async retrieveAndLog(input: MemoryEngineContextInput) {
    return memoryEngine.searchAndLog(input);
  }

  rank(memories: RetrievedMemory[], text?: string | null) {
    return [...memories].sort((a, b) => memoryEngine.score(b, text) - memoryEngine.score(a, text));
  }

  summarize(memories: RetrievedMemory[]) {
    return memories
      .map((memory) => `[${memory.memoryType}/${memory.type}] ${memory.title}: ${memory.content}`)
      .join('\n');
  }

  async detectConflicts(_candidate: MemoryCandidateDraft): Promise<MemoryProviderConflict[]> {
    return [];
  }
}

export const memoryProvider: MemoryProvider = new PostgresMemoryProvider();

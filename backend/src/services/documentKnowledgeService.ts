import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { query } from '../utils/db';

export type DocumentCollectionInput = {
  name: string;
  rootPath: string;
  projectId?: string | null;
  sourceType?: string;
  metadata?: Record<string, unknown>;
  createdBy?: string | null;
};

export type DocumentIndexInput = DocumentCollectionInput & {
  excludePaths?: string[];
};

export type DocumentSearchInput = {
  text?: string | null;
  collectionId?: string | null;
  projectId?: string | null;
  limit?: number;
};

export type RetrievedDocumentChunk = {
  id: string;
  sourceId: string;
  collectionId: string;
  collectionName: string;
  projectId?: string | null;
  relativePath: string;
  sourceTitle?: string | null;
  chunkTitle?: string | null;
  headingPath: string[];
  content: string;
  createdAt: string;
  score: number;
  scoreBreakdown?: DocumentChunkScoreBreakdown;
};

export type DocumentChunkScoreBreakdown = {
  pathScore: number;
  titleScore: number;
  contentScore: number;
  exactPathScore: number;
  versionScore: number;
  primaryDocScore: number;
  specIntentScore: number;
  reportPenalty: number;
  total: number;
};

export type DocumentSearchDebugResult = {
  query: string;
  keywords: string[];
  collectionId?: string | null;
  projectId?: string | null;
  results: RetrievedDocumentChunk[];
};

type MarkdownChunk = {
  chunkIndex: number;
  headingPath: string[];
  title: string | null;
  content: string;
  contentHash: string;
  tokenCount: number;
};

type ParsedMarkdown = {
  frontmatter: Record<string, unknown>;
  body: string;
  title: string | null;
};

type IndexStats = {
  scanned: number;
  indexed: number;
  skipped: number;
  chunks: number;
};

const DEFAULT_EXCLUDES = [
  '.git/',
  'node_modules/',
  '.DS_Store',
];

function sha256(text: string) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function normalizeRootPath(rootPath: string) {
  return path.resolve(rootPath);
}

function allowedRoots() {
  const configured = process.env.DOCUMENT_KNOWLEDGE_ROOTS;
  if (configured) {
    return configured
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => path.resolve(item));
  }
  return [path.resolve(__dirname, '../../../data')];
}

function assertAllowedRootPath(rootPath: string) {
  const normalized = normalizeRootPath(rootPath);
  const allowed = allowedRoots();
  if (!allowed.some((allowedRoot) => normalized === allowedRoot || normalized.startsWith(`${allowedRoot}${path.sep}`))) {
    throw new Error(`Collection root path is outside allowed document roots: ${normalized}`);
  }
}

function toPosixPath(value: string) {
  return value.split(path.sep).join('/');
}

function isExcluded(relativePath: string, excludes: string[]) {
  const normalized = toPosixPath(relativePath);
  return excludes.some((pattern) => {
    if (pattern.endsWith('/')) return normalized.startsWith(pattern);
    if (pattern.includes('*')) {
      const escaped = pattern
        .split('*')
        .map((part) => part.replace(/[|\\{}()[\]^$+?.]/g, '\\$&'))
        .join('.*');
      return new RegExp(`^${escaped}$`).test(normalized);
    }
    return normalized === pattern || normalized.includes(`/${pattern}`);
  });
}

function parseScalar(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map((item) => String(parseScalar(item)).trim())
      .filter(Boolean);
  }
  return trimmed;
}

function parseFrontmatter(raw: string): ParsedMarkdown {
  if (!raw.startsWith('---\n') && !raw.startsWith('---\r\n')) {
    return {
      frontmatter: {},
      body: raw,
      title: firstHeading(raw),
    };
  }

  const lineEnd = raw.startsWith('---\r\n') ? '\r\n' : '\n';
  const close = raw.indexOf(`${lineEnd}---${lineEnd}`, 4);
  if (close < 0) {
    return {
      frontmatter: {},
      body: raw,
      title: firstHeading(raw),
    };
  }

  const block = raw.slice(4, close);
  const frontmatter: Record<string, unknown> = {};
  for (const line of block.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    frontmatter[match[1]] = parseScalar(match[2]);
  }

  const body = raw.slice(close + lineEnd.length + 3 + lineEnd.length);
  return {
    frontmatter,
    body,
    title: String(frontmatter.title || '').trim() || firstHeading(body),
  };
}

function firstHeading(markdown: string) {
  const match = markdown.match(/^#\s+(.+)$/m);
  return match?.[1]?.trim() || null;
}

function estimateTokens(text: string) {
  const asciiWords = text.match(/[A-Za-z0-9_]+/g)?.length || 0;
  const cjkChars = text.match(/[\u3400-\u9fff]/g)?.length || 0;
  return asciiWords + Math.ceil(cjkChars / 2);
}

function splitLargeContent(content: string, maxChars = 3200) {
  if (content.length <= maxChars) return [content];
  const parts: string[] = [];
  const paragraphs = content.split(/\n{2,}/);
  let current = '';
  for (const paragraph of paragraphs) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) parts.push(current);
    if (paragraph.length <= maxChars) {
      current = paragraph;
      continue;
    }
    for (let i = 0; i < paragraph.length; i += maxChars) {
      parts.push(paragraph.slice(i, i + maxChars));
    }
    current = '';
  }
  if (current) parts.push(current);
  return parts;
}

function chunkMarkdown(body: string): MarkdownChunk[] {
  const lines = body.split(/\r?\n/);
  const chunks: Omit<MarkdownChunk, 'chunkIndex' | 'contentHash' | 'tokenCount'>[] = [];
  let headingPath: string[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];

  function flush() {
    const content = currentLines.join('\n').trim();
    if (!content) return;
    for (const part of splitLargeContent(content)) {
      chunks.push({
        headingPath: [...headingPath],
        title: currentTitle,
        content: part.trim(),
      });
    }
  }

  for (const line of lines) {
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flush();
      const level = heading[1].length;
      const title = heading[2].trim();
      headingPath = [...headingPath.slice(0, level - 1), title];
      currentTitle = title;
      currentLines = [line];
      continue;
    }
    currentLines.push(line);
  }
  flush();

  if (chunks.length === 0 && body.trim()) {
    chunks.push({
      headingPath: [],
      title: null,
      content: body.trim(),
    });
  }

  return chunks.map((chunk, index) => ({
    ...chunk,
    chunkIndex: index,
    contentHash: sha256(chunk.content),
    tokenCount: estimateTokens(chunk.content),
  }));
}

function collectMarkdownFiles(rootPath: string, excludes: string[]) {
  const files: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(rootPath, fullPath);
      if (isExcluded(relativePath, excludes)) continue;
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        files.push(fullPath);
      }
    }
  }
  walk(rootPath);
  return files.sort();
}

async function upsertCollection(input: DocumentCollectionInput) {
  const rootPath = normalizeRootPath(input.rootPath);
  assertAllowedRootPath(rootPath);
  const result = await query(
    `
    INSERT INTO document_collections
      (name, root_path, source_type, project_id, metadata, created_by)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (root_path)
    DO UPDATE SET
      name = EXCLUDED.name,
      source_type = EXCLUDED.source_type,
      project_id = EXCLUDED.project_id,
      metadata = document_collections.metadata || EXCLUDED.metadata,
      status = 'active',
      updated_at = CURRENT_TIMESTAMP
    RETURNING *
    `,
    [
      input.name,
      rootPath,
      input.sourceType || 'markdown_wiki',
      input.projectId || null,
      JSON.stringify(input.metadata || {}),
      input.createdBy || null,
    ]
  );
  return result.rows[0];
}

export async function indexMarkdownCollection(input: DocumentIndexInput) {
  const rootPath = normalizeRootPath(input.rootPath);
  assertAllowedRootPath(rootPath);
  if (!fs.existsSync(rootPath) || !fs.statSync(rootPath).isDirectory()) {
    throw new Error(`Collection root path does not exist: ${rootPath}`);
  }

  const collection = await upsertCollection({ ...input, rootPath });
  const job = await query(
    `INSERT INTO document_index_jobs (collection_id, status) VALUES ($1, 'running') RETURNING *`,
    [collection.id]
  );
  const jobId = job.rows[0].id;
  const stats: IndexStats = { scanned: 0, indexed: 0, skipped: 0, chunks: 0 };

  try {
    const excludes = [...DEFAULT_EXCLUDES, ...(input.excludePaths || [])];
    const files = collectMarkdownFiles(rootPath, excludes);
    stats.scanned = files.length;

    for (const filePath of files) {
      const relativePath = toPosixPath(path.relative(rootPath, filePath));
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = parseFrontmatter(raw);
      const contentHash = sha256(raw);
      const chunks = chunkMarkdown(parsed.body);
      if (chunks.length === 0) {
        stats.skipped++;
        continue;
      }

      const source = await query(
        `
        INSERT INTO document_sources
          (collection_id, project_id, file_path, relative_path, title, source_format,
           content_hash, frontmatter, metadata, status, indexed_at)
        VALUES ($1, $2, $3, $4, $5, 'md', $6, $7, $8, 'active', CURRENT_TIMESTAMP)
        ON CONFLICT (collection_id, relative_path)
        DO UPDATE SET
          project_id = EXCLUDED.project_id,
          file_path = EXCLUDED.file_path,
          title = EXCLUDED.title,
          content_hash = EXCLUDED.content_hash,
          frontmatter = EXCLUDED.frontmatter,
          metadata = EXCLUDED.metadata,
          status = 'active',
          indexed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        RETURNING *
        `,
        [
          collection.id,
          input.projectId || null,
          filePath,
          relativePath,
          parsed.title,
          contentHash,
          JSON.stringify(parsed.frontmatter),
          JSON.stringify({ rootPath }),
        ]
      );

      await query('DELETE FROM document_chunks WHERE source_id = $1', [source.rows[0].id]);
      for (const chunk of chunks) {
        await query(
          `
          INSERT INTO document_chunks
            (source_id, collection_id, project_id, chunk_index, heading_path, title,
             content, content_hash, token_count, metadata)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          `,
          [
            source.rows[0].id,
            collection.id,
            input.projectId || null,
            chunk.chunkIndex,
            chunk.headingPath,
            chunk.title,
            chunk.content,
            chunk.contentHash,
            chunk.tokenCount,
            JSON.stringify({ relativePath }),
          ]
        );
      }

      stats.indexed++;
      stats.chunks += chunks.length;
    }

    await query(
      `
      UPDATE document_index_jobs
      SET status = 'completed', stats = $1, finished_at = CURRENT_TIMESTAMP
      WHERE id = $2
      `,
      [JSON.stringify(stats), jobId]
    );

    return { collection, stats };
  } catch (err) {
    await query(
      `
      UPDATE document_index_jobs
      SET status = 'failed', stats = $1, error = $2, finished_at = CURRENT_TIMESTAMP
      WHERE id = $3
      `,
      [JSON.stringify(stats), err instanceof Error ? err.message : String(err), jobId]
    );
    throw err;
  }
}

function keywordsFromText(text?: string | null) {
  const raw = String(text || '').toLowerCase();
  const exactTerms = raw.match(/[a-z0-9][a-z0-9_-]{2,}/g) || [];
  const splitTerms = raw
    .split(/[\s,，。；;、:：/\\|()[\]{}"'!?！？<>\-]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2);
  return Array.from(new Set([...exactTerms, ...splitTerms])).slice(0, 16);
}

function scoreChunk(row: any, keywords: string[]): DocumentChunkScoreBreakdown {
  const pathText = String(row.relative_path || '').toLowerCase();
  const titleText = `${row.source_title || ''} ${row.chunk_title || ''}`.toLowerCase();
  const contentText = String(row.content || '').toLowerCase();
  const basename = pathText.split('/').pop() || '';
  const pathScore = keywords.filter((keyword) => pathText.includes(keyword)).length * 6;
  const titleScore = keywords.filter((keyword) => titleText.includes(keyword)).length * 4;
  const contentScore = keywords.filter((keyword) => contentText.includes(keyword)).length * 2;
  const exactPathScore = keywords
    .filter((keyword) => keyword.includes('-') && pathText.includes(keyword))
    .length * 12;
  const versionScore = keywords.includes('v16') && pathText.includes('v16') ? 8 : 0;
  const primaryDocScore = ['readme.md', 'design.md', 'spec.md', 'variants.md', 'behaviors.md', 'ai-schema.md']
    .includes(basename)
    ? 8
    : 0;
  const specIntentScore = keywords.some((keyword) => keyword === '规范' || keyword === 'spec')
    && (basename === 'spec.md' || basename === 'design.md')
    ? 8
    : 0;
  const reviewIntent = keywords.some((keyword) => keyword === 'review' || keyword === '评审' || keyword === '走查');
  const reportPenalty = !reviewIntent && (
    basename.includes('review')
    || basename.includes('report')
    || basename === 'changelog.md'
    || titleText.includes('todo')
  )
    ? -10
    : 0;
  const total = pathScore + titleScore + contentScore + exactPathScore + versionScore + primaryDocScore + specIntentScore + reportPenalty;
  return {
    pathScore,
    titleScore,
    contentScore,
    exactPathScore,
    versionScore,
    primaryDocScore,
    specIntentScore,
    reportPenalty,
    total,
  };
}

async function searchDocumentChunksInternal(
  input: DocumentSearchInput,
  options: { includeBreakdown?: boolean } = {}
): Promise<{ keywords: string[]; results: RetrievedDocumentChunk[] }> {
  const limit = Math.min(Math.max(input.limit || 6, 1), 12);
  const keywords = keywordsFromText(input.text);
  const patterns = keywords.slice(0, 6).map((keyword) => `%${keyword}%`);
  const preferV16 = keywords.includes('v16');

  const result = await query(
    `
    SELECT
      dc.id,
      dc.source_id,
      dc.collection_id,
      c.name AS collection_name,
      dc.project_id,
      s.relative_path,
      s.title AS source_title,
      dc.title AS chunk_title,
      dc.heading_path,
      dc.content,
      dc.created_at,
      (
        SELECT COUNT(*)::int
        FROM unnest($3::text[]) pattern
        WHERE s.relative_path ILIKE pattern
      ) AS path_match_count,
      (
        SELECT COUNT(*)::int
        FROM unnest($3::text[]) pattern
        WHERE dc.title ILIKE pattern OR s.title ILIKE pattern
      ) AS title_match_count,
      (
        SELECT COUNT(*)::int
        FROM unnest($3::text[]) pattern
        WHERE dc.content ILIKE pattern
      ) AS content_match_count
    FROM document_chunks dc
    JOIN document_sources s ON s.id = dc.source_id
    JOIN document_collections c ON c.id = dc.collection_id
    WHERE c.status = 'active'
      AND s.status = 'active'
      AND ($1::uuid IS NULL OR dc.collection_id = $1)
      AND ($2::text IS NULL OR dc.project_id = $2 OR dc.project_id IS NULL)
      AND (
        cardinality($3::text[]) = 0
        OR EXISTS (
          SELECT 1 FROM unnest($3::text[]) pattern
          WHERE dc.content ILIKE pattern
             OR dc.title ILIKE pattern
             OR s.title ILIKE pattern
             OR s.relative_path ILIKE pattern
        )
      )
    ORDER BY
      CASE WHEN $4::boolean AND s.relative_path ILIKE '%v16%' THEN 0 ELSE 1 END,
      path_match_count DESC,
      title_match_count DESC,
      content_match_count DESC,
      dc.created_at DESC
    LIMIT $5
    `,
    [input.collectionId || null, input.projectId || null, patterns, preferV16, Math.max(limit * 40, 200)]
  );

  const results = result.rows
    .map((row: any) => {
      const breakdown = scoreChunk(row, keywords);
      return {
        id: row.id,
        sourceId: row.source_id,
        collectionId: row.collection_id,
        collectionName: row.collection_name,
        projectId: row.project_id,
        relativePath: row.relative_path,
        sourceTitle: row.source_title,
        chunkTitle: row.chunk_title,
        headingPath: row.heading_path || [],
        content: row.content,
        createdAt: row.created_at,
        score: breakdown.total,
        scoreBreakdown: options.includeBreakdown ? breakdown : undefined,
      };
    })
    .sort((a, b) => b.score - a.score || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  return { keywords, results };
}

export async function searchDocumentChunks(input: DocumentSearchInput): Promise<RetrievedDocumentChunk[]> {
  const result = await searchDocumentChunksInternal(input);
  return result.results;
}

export async function debugSearchDocumentChunks(input: DocumentSearchInput): Promise<DocumentSearchDebugResult> {
  const result = await searchDocumentChunksInternal(input, { includeBreakdown: true });
  return {
    query: input.text || '',
    keywords: result.keywords,
    collectionId: input.collectionId || null,
    projectId: input.projectId || null,
    results: result.results,
  };
}

export function buildDocumentContextPrompt(chunks: RetrievedDocumentChunk[]) {
  if (chunks.length === 0) return '';
  const lines = chunks.map((chunk, index) => {
    const heading = chunk.headingPath.length > 0 ? ` > ${chunk.headingPath.join(' > ')}` : '';
    const content = chunk.content.length > 700 ? `${chunk.content.slice(0, 700)}...` : chunk.content;
    return [
      `${index + 1}. [${chunk.collectionName}] ${chunk.relativePath}${heading}`,
      content,
    ].join('\n');
  });

  return [
    '可参考的文档资料片段（这些是原始资料证据，不是已确认记忆）：',
    ...lines,
  ].join('\n\n');
}

export async function listDocumentCollections() {
  const result = await query(
    `
    SELECT c.*,
      COUNT(DISTINCT s.id)::int AS source_count,
      COUNT(dc.id)::int AS chunk_count,
      MAX(s.indexed_at) AS last_indexed_at
    FROM document_collections c
    LEFT JOIN document_sources s ON s.collection_id = c.id AND s.status = 'active'
    LEFT JOIN document_chunks dc ON dc.source_id = s.id
    GROUP BY c.id
    ORDER BY c.updated_at DESC
    `
  );
  return result.rows;
}

import fs from 'fs';
import path from 'path';

export const TAOBAO_COMPETITOR_SOURCE = 'ai-taobao-app';
export const JD_COMPONENT_SOURCE = 'jm-ai-design-app_jd';

type QueryResult<T = any> = {
  rows: T[];
  rowCount?: number | null;
};

export type QueryExecutor = (text: string, params?: any[]) => Promise<QueryResult>;

export type TaobaoCompetitorRow = {
  image_id?: string | null;
  file_path?: string | null;
  oss_url?: string | null;
  source_app?: string | null;
  scenario?: string | null;
  captured_at?: string | Date | null;
  created_at?: string | Date | null;
  task_id?: string | null;
  task_name?: string | null;
  keyword?: string | null;
  target_app?: string | null;
  target_scenario?: string | null;
  design_analysis?: string | null;
  ops_analysis?: string | null;
  analyzed_at?: string | Date | null;
};

export type CachedCompetitor = {
  externalSource: string;
  externalId: string;
  name: string;
  platform: string;
  category: string | null;
  description: string | null;
  imageUrl: string | null;
  tags: string[];
  metadata: Record<string, unknown>;
  sourceUpdatedAt: string | null;
};

export type JdSpecAssetRecord = {
  specId: string;
  specLabel?: string | null;
  asset: {
    id?: string | null;
    label?: string | null;
    url?: string | null;
    source?: string | null;
    width?: number | null;
    height?: number | null;
    bbox?: unknown;
    keywords?: unknown;
  };
  sourceUpdatedAt?: string | Date | null;
};

export type CachedDesignAsset = {
  externalSource: string;
  externalId: string;
  name: string;
  type: 'component';
  fileUrl: string | null;
  thumbnailUrl: string | null;
  tags: string[];
  metadata: Record<string, unknown>;
  sourceUpdatedAt: string | null;
};

export type SyncResult = {
  read: number;
  upserted: number;
};

export type TaobaoSyncStats = {
  sourceTotal: number;
  analyzedSuccess: number;
  eligible: number;
  read: number;
  synced: number;
  skipped: {
    noAnalysis: number;
    analysisFailed: number;
    noOssUrl: number;
    nonTarget: number;
  };
  lastSyncedAt: string;
};

export function taobaoDatabaseUrlFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  return env.TAOBAO_DATABASE_URL
    || env.TAOBAO_COMPETITOR_DATABASE_URL
    || `postgresql://${env.USER || 'postgres'}@localhost:5432/competitor_db`;
}

function cleanText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text || null;
}

function isoTimestamp(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function compactObject(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
}

function uniqueTexts(values: unknown[]): string[] {
  const tags: string[] = [];
  for (const value of values) {
    const text = cleanText(value);
    if (text && !tags.includes(text)) tags.push(text);
  }
  return tags;
}

function descriptionFrom(row: TaobaoCompetitorRow): string | null {
  const parts = [cleanText(row.design_analysis), cleanText(row.ops_analysis)].filter(Boolean) as string[];
  return parts.length ? parts.join('\n\n') : null;
}

function keyPart(value: unknown): string {
  return cleanText(value)?.toLowerCase() || '';
}

function competitorContentKey(item: CachedCompetitor): string {
  return [
    keyPart(item.externalSource),
    keyPart(item.platform),
    keyPart(item.category),
    keyPart(item.metadata.keyword),
  ].join('|');
}

function timestampValue(value: string | null): number {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export function dedupeCompetitorCacheItems(items: CachedCompetitor[]): CachedCompetitor[] {
  const byKey = new Map<string, CachedCompetitor>();

  for (const item of items) {
    const key = competitorContentKey(item);
    const current = byKey.get(key);
    if (!current || timestampValue(item.sourceUpdatedAt) > timestampValue(current.sourceUpdatedAt)) {
      byKey.set(key, item);
    }
  }

  return Array.from(byKey.values()).sort((left, right) =>
    timestampValue(right.sourceUpdatedAt) - timestampValue(left.sourceUpdatedAt)
  );
}

export function normalizeTaobaoCompetitors(rows: TaobaoCompetitorRow[]): CachedCompetitor[] {
  return rows.flatMap((row) => {
    const externalId = cleanText(row.image_id);
    const imageUrl = cleanText(row.oss_url);
    if (!externalId || !imageUrl) return [];

    const platform = cleanText(row.source_app) || cleanText(row.target_app) || '淘宝';
    const category = cleanText(row.scenario) || cleanText(row.target_scenario) || cleanText(row.keyword);

    return [{
      externalSource: TAOBAO_COMPETITOR_SOURCE,
      externalId,
      name: category ? `${platform} · ${category}` : `${platform} · 竞品截图`,
      platform,
      category,
      description: descriptionFrom(row),
      imageUrl,
      tags: uniqueTexts([platform, category, row.keyword]),
      metadata: compactObject({
        source: TAOBAO_COMPETITOR_SOURCE,
        sourcePath: cleanText(row.file_path),
        taskId: cleanText(row.task_id),
        taskName: cleanText(row.task_name),
        keyword: cleanText(row.keyword),
        designAnalysis: cleanText(row.design_analysis),
        opsAnalysis: cleanText(row.ops_analysis),
      }),
      sourceUpdatedAt: isoTimestamp(row.analyzed_at) || isoTimestamp(row.captured_at) || isoTimestamp(row.created_at),
    }];
  });
}

function resolveAssetUrl(url: string | null, assetBaseUrl?: string): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  if (!assetBaseUrl) return null;
  return `${assetBaseUrl.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
}

function keywordTags(keywords: unknown): string[] {
  return Array.isArray(keywords) ? uniqueTexts(keywords) : [];
}

export function normalizeJdSpecAssets(records: JdSpecAssetRecord[], assetBaseUrl?: string): CachedDesignAsset[] {
  return records.flatMap((record) => {
    const specId = cleanText(record.specId);
    const assetId = cleanText(record.asset.id);
    const name = cleanText(record.asset.label);
    if (!specId || !assetId || !name) return [];

    const resolvedUrl = resolveAssetUrl(cleanText(record.asset.url), assetBaseUrl);
    return [{
      externalSource: JD_COMPONENT_SOURCE,
      externalId: `${specId}:${assetId}`,
      name,
      type: 'component' as const,
      fileUrl: resolvedUrl,
      thumbnailUrl: resolvedUrl,
      tags: uniqueTexts([specId, ...keywordTags(record.asset.keywords)]),
      metadata: compactObject({
        source: JD_COMPONENT_SOURCE,
        specId,
        specLabel: cleanText(record.specLabel),
        originalUrl: cleanText(record.asset.url),
        sourceRef: cleanText(record.asset.source),
        width: record.asset.width,
        height: record.asset.height,
        bbox: record.asset.bbox,
      }),
      sourceUpdatedAt: isoTimestamp(record.sourceUpdatedAt),
    }];
  });
}

export async function fetchTaobaoCompetitorRows(sourceQuery: QueryExecutor, limit = 200): Promise<TaobaoCompetitorRow[]> {
  const result = await sourceQuery(
    `
      SELECT
        i.id::text AS image_id,
        i.file_path,
        i.oss_url,
        i.source_app,
        i.scenario,
        i.captured_at,
        i.created_at,
        t.id::text AS task_id,
        t.name AS task_name,
        t.keyword,
        t.target_app,
        t.target_scenario,
        a.design_analysis,
        a.ops_analysis,
        a.analyzed_at
      FROM images i
      JOIN analysis a ON a.image_id = i.id
      LEFT JOIN tasks t ON t.id = i.task_id
      WHERE a.status IN ('success', 'partial')
        AND i.oss_url IS NOT NULL
        AND BTRIM(i.oss_url) <> ''
      ORDER BY COALESCE(a.analyzed_at, i.captured_at, i.created_at) DESC NULLS LAST
      LIMIT $1
    `,
    [limit]
  );
  return result.rows;
}

function numberFromRow(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value === 'number') return value;
  const parsed = parseInt(String(value || '0'), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

async function fetchTaobaoSourceStats(sourceQuery: QueryExecutor) {
  const result = await sourceQuery(`
    SELECT
      COUNT(*)::int AS source_total,
      COUNT(*) FILTER (WHERE a.status IN ('success', 'partial'))::int AS analyzed_success,
      COUNT(*) FILTER (
        WHERE a.status IN ('success', 'partial')
          AND i.oss_url IS NOT NULL
          AND BTRIM(i.oss_url) <> ''
      )::int AS eligible,
      COUNT(*) FILTER (WHERE a.id IS NULL)::int AS no_analysis,
      COUNT(*) FILTER (WHERE a.status = 'failed')::int AS analysis_failed,
      COUNT(*) FILTER (
        WHERE a.status IN ('success', 'partial')
          AND (i.oss_url IS NULL OR BTRIM(i.oss_url) = '')
      )::int AS no_oss_url,
      COUNT(*) FILTER (WHERE a.status = 'skipped')::int AS non_target
    FROM images i
    LEFT JOIN analysis a ON a.image_id = i.id
  `);
  const row = result.rows[0] || {};
  return {
    sourceTotal: numberFromRow(row, 'source_total'),
    analyzedSuccess: numberFromRow(row, 'analyzed_success'),
    eligible: numberFromRow(row, 'eligible'),
    skipped: {
      noAnalysis: numberFromRow(row, 'no_analysis'),
      analysisFailed: numberFromRow(row, 'analysis_failed'),
      noOssUrl: numberFromRow(row, 'no_oss_url'),
      nonTarget: numberFromRow(row, 'non_target'),
    },
  };
}

export async function upsertCompetitorCache(targetQuery: QueryExecutor, items: CachedCompetitor[]): Promise<number> {
  let upserted = 0;
  for (const item of items) {
    const result = await targetQuery(
      `
        INSERT INTO competitor_references (
          name, platform, category, description, image_url, tags, metadata,
          status, external_source, external_id, source_updated_at, last_synced_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, CURRENT_TIMESTAMP)
        ON CONFLICT (external_source, external_id)
        WHERE external_source IS NOT NULL AND external_id IS NOT NULL
        DO UPDATE SET
          name = EXCLUDED.name,
          platform = EXCLUDED.platform,
          category = EXCLUDED.category,
          description = EXCLUDED.description,
          image_url = EXCLUDED.image_url,
          tags = EXCLUDED.tags,
          metadata = EXCLUDED.metadata,
          status = 'active',
          source_updated_at = EXCLUDED.source_updated_at,
          last_synced_at = CURRENT_TIMESTAMP
      `,
      [
        item.name,
        item.platform,
        item.category,
        item.description,
        item.imageUrl,
        item.tags,
        item.metadata,
        item.externalSource,
        item.externalId,
        item.sourceUpdatedAt,
      ]
    );
    upserted += result.rowCount || 0;
  }
  return upserted;
}

export async function archiveDuplicateSyncedCompetitors(
  targetQuery: QueryExecutor,
  externalSource = TAOBAO_COMPETITOR_SOURCE
): Promise<number> {
  const result = await targetQuery(
    `
      WITH ranked AS (
        SELECT
          id,
          ROW_NUMBER() OVER (
            PARTITION BY
              external_source,
              LOWER(BTRIM(platform)),
              LOWER(BTRIM(COALESCE(category, ''))),
              LOWER(BTRIM(COALESCE(metadata->>'keyword', '')))
            ORDER BY
              COALESCE(source_updated_at, last_synced_at, updated_at, created_at) DESC NULLS LAST,
              created_at DESC,
              id DESC
          ) AS duplicate_rank
        FROM competitor_references
        WHERE status = 'active'
          AND external_source = $1
      )
      UPDATE competitor_references c
      SET status = 'archived', updated_at = CURRENT_TIMESTAMP
      FROM ranked r
      WHERE c.id = r.id
        AND r.duplicate_rank > 1
    `,
    [externalSource]
  );
  return result.rowCount || 0;
}

export async function syncTaobaoCompetitors(
  sourceQuery: QueryExecutor,
  targetQuery: QueryExecutor,
  limit = 200
): Promise<SyncResult> {
  const result = await syncTaobaoCompetitorsWithStats(sourceQuery, targetQuery, limit);
  return { read: result.read, upserted: result.synced };
}

export async function syncTaobaoCompetitorsWithStats(
  sourceQuery: QueryExecutor,
  targetQuery: QueryExecutor,
  limit = 200
): Promise<TaobaoSyncStats> {
  const stats = await fetchTaobaoSourceStats(sourceQuery);
  const rows = await fetchTaobaoCompetitorRows(sourceQuery, limit);
  const items = dedupeCompetitorCacheItems(normalizeTaobaoCompetitors(rows));
  const synced = await upsertCompetitorCache(targetQuery, items);
  await archiveDuplicateSyncedCompetitors(targetQuery);
  return {
    ...stats,
    read: rows.length,
    synced,
    lastSyncedAt: new Date().toISOString(),
  };
}

function specLabelFromId(specId: string): string {
  const labels: Record<string, string> = {
    'jm-ai': 'JM AI 设计规范',
    'b-design': '京东 B 端设计规范（B-design Agent 组件规范）',
    'bottom-nav': '导航类-底部导航栏规范',
  };
  return labels[specId] || specId;
}

function specIdFromFile(filePath: string, data: any): string {
  const explicit = cleanText(data?.spec_id) || cleanText(data?.specId);
  if (explicit) return explicit;

  const basename = path.basename(filePath);
  if (basename.includes('b-design')) return 'b-design';
  if (basename.includes('bottom-nav')) return 'bottom-nav';
  return 'jm-ai';
}

export function readJdSpecAssetRecords(referencesDir: string): JdSpecAssetRecord[] {
  const files = fs
    .readdirSync(referencesDir)
    .filter((file) => /^spec-assets.*\.json$/.test(file))
    .map((file) => path.join(referencesDir, file));

  return files.flatMap((file) => {
    const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const specId = specIdFromFile(file, data);
    const sourceUpdatedAt = fs.statSync(file).mtime.toISOString();
    const assets = Array.isArray(data.assets) ? data.assets : [];
    return assets.map((asset: any) => ({
      specId,
      specLabel: specLabelFromId(specId),
      asset,
      sourceUpdatedAt,
    }));
  });
}

export async function upsertDesignAssetCache(targetQuery: QueryExecutor, items: CachedDesignAsset[]): Promise<number> {
  let upserted = 0;
  for (const item of items) {
    const result = await targetQuery(
      `
        INSERT INTO design_assets (
          name, type, file_url, thumbnail_url, tags, metadata, status,
          external_source, external_id, source_updated_at, last_synced_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, CURRENT_TIMESTAMP)
        ON CONFLICT (external_source, external_id)
        WHERE external_source IS NOT NULL AND external_id IS NOT NULL
        DO UPDATE SET
          name = EXCLUDED.name,
          type = EXCLUDED.type,
          file_url = EXCLUDED.file_url,
          thumbnail_url = EXCLUDED.thumbnail_url,
          tags = EXCLUDED.tags,
          metadata = EXCLUDED.metadata,
          status = 'active',
          source_updated_at = EXCLUDED.source_updated_at,
          last_synced_at = CURRENT_TIMESTAMP
      `,
      [
        item.name,
        item.type,
        item.fileUrl,
        item.thumbnailUrl,
        item.tags,
        item.metadata,
        item.externalSource,
        item.externalId,
        item.sourceUpdatedAt,
      ]
    );
    upserted += result.rowCount || 0;
  }
  return upserted;
}

export async function syncJdSpecAssets(
  referencesDir: string,
  assetBaseUrl: string | undefined,
  targetQuery: QueryExecutor
): Promise<SyncResult> {
  const records = readJdSpecAssetRecords(referencesDir);
  const items = normalizeJdSpecAssets(records, assetBaseUrl);
  return { read: records.length, upserted: await upsertDesignAssetCache(targetQuery, items) };
}

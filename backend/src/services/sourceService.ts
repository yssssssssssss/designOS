import { query } from '../utils/db';
import { HttpError } from '../utils/httpError';

export type SourceType =
  | 'memory'
  | 'project_source'
  | 'competitor'
  | 'design_asset'
  | 'document'
  | 'meeting'
  | 'tool_run'
  | 'requirement'
  | 'external'
  | 'manual';

export type ArtifactType =
  | 'analysis_report'
  | 'full_cycle_doc'
  | 'competitor_recommendation'
  | 'design_asset_recommendation'
  | 'design_review'
  | 'meeting_summary'
  | 'retrospective'
  | 'team_case'
  | 'research_report';

export type CitationStatus = 'cited' | 'no_source' | 'pending';

export type RegisterSourceInput = {
  sourceType: SourceType;
  title: string;
  reference?: string | null;
  externalSource?: string | null;
  externalId?: string | null;
  metadata?: Record<string, unknown>;
  createdBy?: string | null;
};

export type SourceRecord = {
  id: string;
  sourceType: SourceType;
  title: string;
  reference?: string | null;
  externalSource?: string | null;
  externalId?: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type LinkArtifactSourceInput = {
  artifactType: ArtifactType;
  artifactId: string;
  requirementId?: string | null;
  projectId?: string | null;
  sourceId?: string | null;
  citationStatus?: CitationStatus;
  quote?: string | null;
  reason?: string | null;
  createdBy?: string | null;
};

export type ArtifactSourceRecord = {
  id: string;
  artifactType: ArtifactType;
  artifactId: string;
  requirementId?: string | null;
  projectId?: string | null;
  citationStatus: CitationStatus;
  quote?: string | null;
  reason?: string | null;
  createdAt: string;
  source?: SourceRecord | null;
};

function toIso(value: Date | string | null | undefined) {
  if (!value) return new Date(0).toISOString();
  return new Date(value).toISOString();
}

function serializeSource(row: any): SourceRecord {
  return {
    id: row.id,
    sourceType: row.source_type,
    title: row.title,
    reference: row.reference ?? null,
    externalSource: row.external_source ?? null,
    externalId: row.external_id ?? null,
    metadata: row.metadata || {},
    createdAt: toIso(row.created_at),
  };
}

/**
 * 登记一个“可被引用的来源事实”。
 * 带 externalSource/externalId 时做冪等 upsert,避免同一外部资料重复造库。
 */
export async function registerSource(input: RegisterSourceInput): Promise<SourceRecord> {
  const metadata = input.metadata || {};

  if (input.externalSource && input.externalId) {
    const upserted = await query(
      `
      INSERT INTO sources (source_type, title, reference, external_source, external_id, metadata, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (external_source, external_id)
      DO UPDATE SET
        title = EXCLUDED.title,
        reference = EXCLUDED.reference,
        metadata = sources.metadata || EXCLUDED.metadata,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
      `,
      [
        input.sourceType,
        input.title,
        input.reference ?? null,
        input.externalSource,
        input.externalId,
        JSON.stringify(metadata),
        input.createdBy ?? null,
      ]
    );
    return serializeSource(upserted.rows[0]);
  }

  const inserted = await query(
    `
    INSERT INTO sources (source_type, title, reference, metadata, created_by)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING *
    `,
    [input.sourceType, input.title, input.reference ?? null, JSON.stringify(metadata), input.createdBy ?? null]
  );
  return serializeSource(inserted.rows[0]);
}

/**
 * 把一条来源登记为 source 并立即返回 id 的便捷封装,常用于检索到的记忆/资料。
 */
export async function ensureSourceId(input: RegisterSourceInput): Promise<string> {
  const source = await registerSource(input);
  return source.id;
}

/**
 * 建立“产物 -> 来源”引用。
 * - 有 sourceId:正常引用(citation_status 默认 cited)。
 * - 无 sourceId:必须显式标记 no_source / pending,禁止伪造引用(对应 CLAUDE.md:AI 输出不能成为事实源)。
 */
export async function linkArtifactSource(input: LinkArtifactSourceInput): Promise<ArtifactSourceRecord> {
  let citationStatus: CitationStatus = input.citationStatus ?? (input.sourceId ? 'cited' : 'pending');

  if (input.sourceId && citationStatus !== 'cited') {
    // 有真实来源却被标成无来源/待确认是矛盾的,纠正为 cited 而不是默默接受脏数据。
    citationStatus = 'cited';
  }
  if (!input.sourceId && citationStatus === 'cited') {
    throw new HttpError(400, 'cited artifact_source requires a sourceId');
  }

  const inserted = await query(
    `
    INSERT INTO artifact_sources
      (artifact_type, artifact_id, requirement_id, project_id, source_id, citation_status, quote, reason, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    RETURNING *
    `,
    [
      input.artifactType,
      input.artifactId,
      input.requirementId ?? null,
      input.projectId ?? null,
      input.sourceId ?? null,
      citationStatus,
      input.quote ?? null,
      input.reason ?? null,
      input.createdBy ?? null,
    ]
  );

  const row = inserted.rows[0];
  return {
    id: row.id,
    artifactType: row.artifact_type,
    artifactId: row.artifact_id,
    requirementId: row.requirement_id ?? null,
    projectId: row.project_id ?? null,
    citationStatus: row.citation_status,
    quote: row.quote ?? null,
    reason: row.reason ?? null,
    createdAt: toIso(row.created_at),
  };
}

/**
 * 查询某个产物引用了哪些来源,带 source 详情。
 * 无来源/待确认的条目也会返回(source 为 null),以便前端显式提示“待确认/无来源”。
 */
export async function getArtifactSources(
  artifactType: ArtifactType,
  artifactId: string
): Promise<ArtifactSourceRecord[]> {
  const result = await query(
    `
    SELECT
      a.id, a.artifact_type, a.artifact_id, a.requirement_id, a.project_id,
      a.citation_status, a.quote, a.reason, a.created_at,
      s.id AS s_id, s.source_type AS s_source_type, s.title AS s_title,
      s.reference AS s_reference, s.external_source AS s_external_source,
      s.external_id AS s_external_id, s.metadata AS s_metadata, s.created_at AS s_created_at
    FROM artifact_sources a
    LEFT JOIN sources s ON s.id = a.source_id
    WHERE a.artifact_type = $1 AND a.artifact_id = $2
    ORDER BY a.created_at ASC
    `,
    [artifactType, artifactId]
  );

  return result.rows.map((row: any): ArtifactSourceRecord => ({
    id: row.id,
    artifactType: row.artifact_type,
    artifactId: row.artifact_id,
    requirementId: row.requirement_id ?? null,
    projectId: row.project_id ?? null,
    citationStatus: row.citation_status,
    quote: row.quote ?? null,
    reason: row.reason ?? null,
    createdAt: toIso(row.created_at),
    source: row.s_id
      ? serializeSource({
        id: row.s_id,
        source_type: row.s_source_type,
        title: row.s_title,
        reference: row.s_reference,
        external_source: row.s_external_source,
        external_id: row.s_external_id,
        metadata: row.s_metadata,
        created_at: row.s_created_at,
      })
      : null,
  }));
}

/**
 * 为一份需求分析报告登记来源引用。
 * 只记录真实存在的上下文(需求本身、PRD、需求定义),不臆造来源;
 * 没有任何来源时显式落一条 pending,而不是不留痕迹。
 * best-effort:失败只告警,不阻断报告生成主流程。
 */
export async function recordAnalysisReportSourcesBestEffort(input: {
  requirementId: string;
  requirement: {
    title?: string | null;
    prd_content?: string | null;
    prd_file_name?: string | null;
    definition_snapshot?: { name?: string | null } | null;
  };
  projectId?: string | null;
  createdBy?: string | null;
}): Promise<void> {
  try {
    const { requirementId, requirement } = input;
    const links: Array<{ source: RegisterSourceInput; reason: string }> = [];

    links.push({
      source: {
        sourceType: 'requirement',
        title: requirement.title || '需求',
        externalSource: 'requirement',
        externalId: requirementId,
        createdBy: input.createdBy ?? null,
      },
      reason: '分析报告基于该需求的澄清信息生成',
    });

    if (requirement.prd_content && requirement.prd_content.trim()) {
      links.push({
        source: {
          sourceType: 'document',
          title: requirement.prd_file_name || 'PRD 文档',
          externalSource: 'requirement_prd',
          externalId: requirementId,
          createdBy: input.createdBy ?? null,
        },
        reason: '分析报告参考了需求关联的 PRD 内容',
      });
    }

    const definitionName = requirement.definition_snapshot?.name;
    if (definitionName) {
      links.push({
        source: {
          sourceType: 'requirement',
          title: `需求定义:${definitionName}`,
          externalSource: 'requirement_definition',
          externalId: requirementId,
          createdBy: input.createdBy ?? null,
        },
        reason: '分析报告遵循该需求定义的检查项',
      });
    }

    for (const link of links) {
      const sourceId = await ensureSourceId(link.source);
      await linkArtifactSource({
        artifactType: 'analysis_report',
        artifactId: requirementId,
        requirementId,
        projectId: input.projectId ?? null,
        sourceId,
        citationStatus: 'cited',
        reason: link.reason,
        createdBy: input.createdBy ?? null,
      });
    }
  } catch (err) {
    console.warn('Failed to record analysis report sources:', err);
  }
}

/**
 * 为一次会议总结登记来源引用。
 * 会议总结的真实依据是 state 里各结论(已确认决策 / 决策候选 / 行动项 / 风险 / 里程碑 / 开放问题)
 * 所指向的语义事件(semantic_events)。这里把这些事件登记为 source 并 cited,
 * 引用的 quote 用事件 summary,做到“总结的每条来源都能追到具体语义事件”而非凭空标注。
 * 没有任何可溯源事件时显式落一条 pending,而不是不留痕迹。
 * best-effort:失败只告警,不阻断总结生成主流程。
 */
export async function recordMeetingSummarySourcesBestEffort(input: {
  meetingId: string;
  projectId?: string | null;
  state: {
    confirmedDecisions?: Array<{ summary: string; sourceEventIds?: string[] }>;
    decisionCandidates?: Array<{ summary: string; sourceEventIds?: string[] }>;
    actionItems?: Array<{ summary: string; sourceEventIds?: string[] }>;
    risks?: Array<{ summary: string; sourceEventIds?: string[] }>;
    milestones?: Array<{ summary: string; sourceEventIds?: string[] }>;
  };
  createdBy?: string | null;
}): Promise<void> {
  try {
    const { meetingId, state } = input;
    const groups = [
      state.confirmedDecisions,
      state.decisionCandidates,
      state.actionItems,
      state.risks,
      state.milestones,
    ];

    // 去重:同一语义事件可能被多个结论引用,只登记一次。
    const eventIds = new Set<string>();
    for (const group of groups) {
      for (const item of group || []) {
        for (const eventId of item.sourceEventIds || []) {
          if (eventId) eventIds.add(eventId);
        }
      }
    }

    if (eventIds.size === 0) {
      // 没有可溯源的语义事件:诚实落 pending,不伪造引用。
      await linkArtifactSource({
        artifactType: 'meeting_summary',
        artifactId: meetingId,
        projectId: input.projectId ?? null,
        citationStatus: 'pending',
        reason: '会议总结暂无可溯源的语义事件',
        createdBy: input.createdBy ?? null,
      });
      return;
    }

    // 取事件 summary 作为来源标题/引文(只读本次会议下的事件,避免越权)。
    const eventRows = await query(
      `SELECT id, summary, type FROM semantic_events WHERE meeting_id = $1 AND id = ANY($2::uuid[])`,
      [meetingId, Array.from(eventIds)]
    );
    const eventById = new Map<string, { summary: string; type: string }>();
    for (const row of eventRows.rows) {
      eventById.set(row.id, { summary: row.summary, type: row.type });
    }

    for (const eventId of eventIds) {
      const event = eventById.get(eventId);
      if (!event) continue; // 事件已被删除等情况:跳过,不造空来源。
      const sourceId = await ensureSourceId({
        sourceType: 'meeting',
        title: event.summary?.slice(0, 255) || '会议语义事件',
        externalSource: 'semantic_event',
        externalId: eventId,
        metadata: { meetingId, eventType: event.type },
        createdBy: input.createdBy ?? null,
      });
      await linkArtifactSource({
        artifactType: 'meeting_summary',
        artifactId: meetingId,
        projectId: input.projectId ?? null,
        sourceId,
        citationStatus: 'cited',
        quote: event.summary?.slice(0, 500) ?? null,
        reason: '会议总结引用了该语义事件',
        createdBy: input.createdBy ?? null,
      });
    }
  } catch (err) {
    console.warn('Failed to record meeting summary sources:', err);
  }
}

/**
 * 为一次项目复盘候选登记来源引用。
 * 复盘的 decisions / risks / reusable_learnings 都直接来自已确认的项目记忆(project_memories),
 * 每条记忆登记为 source 并 cited 到 retrospective 产物,做到“复盘结论可追到具体项目记忆”。
 * 没有任何记忆来源时显式落 pending,不伪造。best-effort:失败只告警,不阻断复盘生成。
 */
export async function recordRetrospectiveSourcesBestEffort(input: {
  retrospectiveId: string;
  projectId: string;
  memories: Array<{ id: string; title?: string | null; type?: string | null }>;
  createdBy?: string | null;
}): Promise<void> {
  try {
    const { retrospectiveId, projectId } = input;

    // 去重:同一记忆可能同时属于多个分组(决策/风险/可复用),只引用一次。
    const seen = new Set<string>();
    const memories = input.memories.filter((memory) => {
      if (!memory?.id || seen.has(memory.id)) return false;
      seen.add(memory.id);
      return true;
    });

    if (memories.length === 0) {
      await linkArtifactSource({
        artifactType: 'retrospective',
        artifactId: retrospectiveId,
        projectId,
        citationStatus: 'pending',
        reason: '复盘暂无可溯源的项目记忆',
        createdBy: input.createdBy ?? null,
      });
      return;
    }

    for (const memory of memories) {
      const sourceId = await ensureSourceId({
        sourceType: 'memory',
        title: (memory.title || '项目记忆').slice(0, 255),
        externalSource: 'project_memory',
        externalId: memory.id,
        metadata: { projectId, memoryType: memory.type ?? null },
        createdBy: input.createdBy ?? null,
      });
      await linkArtifactSource({
        artifactType: 'retrospective',
        artifactId: retrospectiveId,
        projectId,
        sourceId,
        citationStatus: 'cited',
        reason: '复盘结论基于该项目记忆',
        createdBy: input.createdBy ?? null,
      });
    }
  } catch (err) {
    console.warn('Failed to record retrospective sources:', err);
  }
}

/**
 * 为一次全周期文档的竞品 / 资产推荐登记来源引用。
 * 推荐结果直接来自竞品库(competitor_references)与资产库(design_assets),
 * 各自 cited 到 competitor_recommendation / design_asset_recommendation 两类产物;
 * 某一类没有推荐时,该类显式落 pending,不伪造。best-effort:失败只告警,不阻断文档生成。
 */
export async function recordRecommendationSourcesBestEffort(input: {
  requirementId: string;
  projectId?: string | null;
  competitors: Array<{ id: string; name?: string | null }>;
  assets: Array<{ id: string; name?: string | null }>;
  createdBy?: string | null;
}): Promise<void> {
  try {
    const { requirementId } = input;
    const groups: Array<{
      artifactType: ArtifactType;
      sourceType: SourceType;
      externalSource: string;
      items: Array<{ id: string; name?: string | null }>;
      fallbackTitle: string;
      reason: string;
      emptyReason: string;
    }> = [
      {
        artifactType: 'competitor_recommendation',
        sourceType: 'competitor',
        externalSource: 'competitor_reference',
        items: input.competitors || [],
        fallbackTitle: '竞品参考',
        reason: '竞品推荐来自竞品库的该条记录',
        emptyReason: '本次未匹配到竞品参考',
      },
      {
        artifactType: 'design_asset_recommendation',
        sourceType: 'design_asset',
        externalSource: 'design_asset',
        items: input.assets || [],
        fallbackTitle: '设计资产',
        reason: '资产推荐来自资产库的该条记录',
        emptyReason: '本次未匹配到设计资产',
      },
    ];

    for (const group of groups) {
      if (group.items.length === 0) {
        await linkArtifactSource({
          artifactType: group.artifactType,
          artifactId: requirementId,
          requirementId,
          projectId: input.projectId ?? null,
          citationStatus: 'pending',
          reason: group.emptyReason,
          createdBy: input.createdBy ?? null,
        });
        continue;
      }
      for (const item of group.items) {
        if (!item?.id) continue;
        const sourceId = await ensureSourceId({
          sourceType: group.sourceType,
          title: (item.name || group.fallbackTitle).slice(0, 255),
          externalSource: group.externalSource,
          externalId: item.id,
          createdBy: input.createdBy ?? null,
        });
        await linkArtifactSource({
          artifactType: group.artifactType,
          artifactId: requirementId,
          requirementId,
          projectId: input.projectId ?? null,
          sourceId,
          citationStatus: 'cited',
          reason: group.reason,
          createdBy: input.createdBy ?? null,
        });
      }
    }
  } catch (err) {
    console.warn('Failed to record recommendation sources:', err);
  }
}

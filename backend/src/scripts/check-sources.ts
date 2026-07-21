import assert from 'assert';
import { pool, query, runWithRollback } from '../utils/db';
import {
  registerSource,
  linkArtifactSource,
  getArtifactSources,
  recordMeetingSummarySourcesBestEffort,
  recordRetrospectiveSourcesBestEffort,
  recordRecommendationSourcesBestEffort,
} from '../services/sourceService';
import { generateRequirementAnalysis } from '../services/requirementService';
import { JWTPayload } from '../types';

async function loadUser(username: string): Promise<JWTPayload> {
  const result = await query(
    'SELECT id, username, role FROM users WHERE username = $1 AND is_active = true',
    [username]
  );
  assert.ok(result.rows[0], `seed user ${username} not found`);
  const row = result.rows[0];
  return { userId: row.id, username: row.username, role: row.role };
}

async function main() {
  await runWithRollback(async () => {
    const requester = await loadUser('requester1');
    const admin = await loadUser('admin');

    // 1. registerSource 冪等:相同 external_source/external_id 第二次调用是 upsert,不新增行
    const ext = `ext-${Date.now()}`;
    const first = await registerSource({
      sourceType: 'external',
      title: '初次标题',
      externalSource: 'unit_test',
      externalId: ext,
      createdBy: requester.userId,
    });
    const second = await registerSource({
      sourceType: 'external',
      title: '更新后的标题',
      externalSource: 'unit_test',
      externalId: ext,
      metadata: { revised: true },
      createdBy: requester.userId,
    });
    assert.equal(first.id, second.id, 'same external key must upsert to the same source row');
    assert.equal(second.title, '更新后的标题', 'upsert updates title');
    assert.equal((second.metadata as any).revised, true, 'upsert merges metadata');
    const dupCount = await query(
      'SELECT COUNT(*)::int AS n FROM sources WHERE external_source = $1 AND external_id = $2',
      ['unit_test', ext]
    );
    assert.equal(dupCount.rows[0].n, 1, 'idempotent registerSource keeps a single row');

    // 2. registerSource 非 external:每次都是新行
    const a = await registerSource({ sourceType: 'manual', title: '手工来源 A' });
    const b = await registerSource({ sourceType: 'manual', title: '手工来源 A' });
    assert.notEqual(a.id, b.id, 'non-external sources are not deduplicated');

    // 3. linkArtifactSource cited:带 sourceId 正常引用
    const artifactId = `artifact-${Date.now()}`;
    const cited = await linkArtifactSource({
      artifactType: 'analysis_report',
      artifactId,
      sourceId: first.id,
      reason: '引用了外部资料',
      createdBy: requester.userId,
    });
    assert.equal(cited.citationStatus, 'cited', 'link with sourceId defaults to cited');

    // 4a. 无来源:不传 sourceId 默认落 pending,而不是凭空 cited
    const pending = await linkArtifactSource({
      artifactType: 'analysis_report',
      artifactId,
      reason: '暂无可靠来源',
      createdBy: requester.userId,
    });
    assert.equal(pending.citationStatus, 'pending', 'link without sourceId is pending, never silently cited');

    // 4b. 偽造防护:无 sourceId 却要求 cited 必须报错
    let forged = false;
    try {
      await linkArtifactSource({
        artifactType: 'analysis_report',
        artifactId,
        citationStatus: 'cited',
      });
    } catch (err: any) {
      forged = err?.status === 400;
    }
    assert.ok(forged, 'cited without sourceId must be rejected (no fabricated citations)');

    // 5. getArtifactSources:返回 source 详情;pending 条目 source 为 null 仍可见
    const listed = await getArtifactSources('analysis_report', artifactId);
    assert.equal(listed.length, 2, 'both cited and pending links are returned');
    const citedItem = listed.find((item) => item.citationStatus === 'cited');
    const pendingItem = listed.find((item) => item.citationStatus === 'pending');
    assert.ok(citedItem?.source, 'cited item exposes source detail');
    assert.equal(citedItem?.source?.id, first.id);
    assert.equal(pendingItem?.source, null, 'pending item has no source detail but is still listed');

    // 6. 实接入:generateRequirementAnalysis 跑完后,analysis_report 引用被记录且可溯源到需求本身
    const reqInsert = await query(
      `
      INSERT INTO requirements
        (title, description, requester_id, status, clarification_data, prd_content, prd_file_name, design_project_id)
      VALUES ($1, $2, $3, 'clarified', $4, $5, $6, $7)
      RETURNING id
      `,
      [
        '来源追踪冒烟需求',
        '验证分析报告引用接入。',
        requester.userId,
        { goal: '验证引用' },
        'PRD: 引用接入需求说明',
        'demo-prd.md',
        '00000000-0000-0000-0000-000000000001',
      ]
    );
    const requirementId = reqInsert.rows[0].id;

    await generateRequirementAnalysis(requirementId, requester);

    const reportSources = await getArtifactSources('analysis_report', requirementId);
    assert.ok(reportSources.length >= 2, 'analysis report records at least requirement + prd sources');
    assert.ok(
      reportSources.every((item) => item.citationStatus === 'cited' && item.source),
      'every recorded analysis source is a real cited source, not fabricated'
    );
    const requirementSource = reportSources.find(
      (item) => item.source?.externalSource === 'requirement'
    );
    assert.ok(requirementSource, 'analysis report is traceable back to the requirement itself');
    assert.equal(requirementSource?.source?.externalId, requirementId);
    const prdSource = reportSources.find((item) => item.source?.externalSource === 'requirement_prd');
    assert.ok(prdSource, 'PRD content is recorded as a source when present');

    // 7. 与 project_sources 对齐:external_source/external_id 是二者打通的桥
    const aligned = await query(
      'SELECT external_source, external_id FROM sources WHERE external_source = $1 AND external_id = $2',
      ['requirement', requirementId]
    );
    assert.equal(aligned.rows.length, 1, 'requirement source carries external keys for cross-table alignment');

    // 8. 会议总结溯源:总结引用的来源能追到具体语义事件(semantic_events),cited
    const goalIns = await query(
      `INSERT INTO meeting_goals (title, objective, created_by) VALUES ($1, $2, $3) RETURNING id`,
      ['溯源会议目标', '验证会议总结引用语义事件', admin.userId]
    );
    const goalId = goalIns.rows[0].id;
    const meetingIns = await query(
      `INSERT INTO meetings (title, status, goal_id, created_by) VALUES ($1, 'running', $2, $3) RETURNING id`,
      ['溯源会议', goalId, admin.userId]
    );
    const meetingId = meetingIns.rows[0].id;
    const eventIns = await query(
      `INSERT INTO semantic_events (meeting_id, type, summary, confidence) VALUES ($1, 'confirmed_decision', $2, 0.9) RETURNING id`,
      [meetingId, '确认采用方案A']
    );
    const eventId = eventIns.rows[0].id;

    // 8a. 单元级:直接调溯源函数,确认 cited 到该语义事件
    await recordMeetingSummarySourcesBestEffort({
      meetingId,
      projectId: null,
      state: {
        confirmedDecisions: [{ summary: '确认采用方案A', sourceEventIds: [eventId] }],
        decisionCandidates: [],
        actionItems: [],
        risks: [],
        milestones: [],
      },
      createdBy: requester.userId,
    });
    const summarySources = await getArtifactSources('meeting_summary', meetingId);
    assert.equal(summarySources.length, 1, 'one semantic event cited once');
    assert.equal(summarySources[0].citationStatus, 'cited', 'meeting summary source is cited');
    assert.equal(
      summarySources[0].source?.externalSource,
      'semantic_event',
      'meeting summary traces back to a semantic event'
    );
    assert.equal(summarySources[0].source?.externalId, eventId, 'cited the exact semantic event');
    assert.equal(summarySources[0].source?.sourceType, 'meeting', 'source_type is meeting');
    assert.equal(summarySources[0].quote, '确认采用方案A', 'quote carries the event summary');

    // 8b. 去重:同一事件被多个结论引用只登记一次(再次调用基于同一 eventId 的不同结论)
    const dupMeetingIns = await query(
      `INSERT INTO meetings (title, status, goal_id, created_by) VALUES ($1, 'running', $2, $3) RETURNING id`,
      ['去重会议', goalId, admin.userId]
    );
    const dupMeetingId = dupMeetingIns.rows[0].id;
    const dupEventIns = await query(
      `INSERT INTO semantic_events (meeting_id, type, summary, confidence) VALUES ($1, 'risk', $2, 0.8) RETURNING id`,
      [dupMeetingId, '存在排期风险']
    );
    const dupEventId = dupEventIns.rows[0].id;
    await recordMeetingSummarySourcesBestEffort({
      meetingId: dupMeetingId,
      projectId: null,
      state: {
        confirmedDecisions: [{ summary: 'x', sourceEventIds: [dupEventId] }],
        risks: [{ summary: '存在排期风险', sourceEventIds: [dupEventId] }],
      },
      createdBy: requester.userId,
    });
    const dupSources = await getArtifactSources('meeting_summary', dupMeetingId);
    assert.equal(dupSources.length, 1, 'same semantic event cited by multiple conclusions is registered once');

    // 8c. 无事件:落 pending,不伪造引用
    const emptyMeetingIns = await query(
      `INSERT INTO meetings (title, status, goal_id, created_by) VALUES ($1, 'running', $2, $3) RETURNING id`,
      ['空总结会议', goalId, admin.userId]
    );
    const emptyMeetingId = emptyMeetingIns.rows[0].id;
    await recordMeetingSummarySourcesBestEffort({
      meetingId: emptyMeetingId,
      projectId: null,
      state: { confirmedDecisions: [], decisionCandidates: [], actionItems: [], risks: [], milestones: [] },
      createdBy: requester.userId,
    });
    const emptySources = await getArtifactSources('meeting_summary', emptyMeetingId);
    assert.equal(emptySources.length, 1, 'a pending row is recorded even with no events');
    assert.equal(emptySources[0].citationStatus, 'pending', 'no traceable event -> pending, never fabricated');
    assert.equal(emptySources[0].source, null, 'pending meeting summary has no source detail');

    // 9. 复盘溯源:复盘结论 cited 到具体项目记忆(project_memories)
    const memTitle = `复盘记忆-${Date.now()}`;
    const memIns = await query(
      `INSERT INTO project_memories (project_id, type, title, content, created_by)
       VALUES ($1, 'decision', $2, $3, $4) RETURNING id`,
      [`proj-${Date.now()}`, memTitle, '采用方案B', admin.userId]
    );
    const memoryId = memIns.rows[0].id;
    const retroId = `retro-${Date.now()}`;

    // 9a. 单元级:复盘结论引用项目记忆,cited 且可追到具体记忆
    await recordRetrospectiveSourcesBestEffort({
      retrospectiveId: retroId,
      projectId: `proj-${Date.now()}`,
      memories: [
        { id: memoryId, title: memTitle, type: 'decision' },
        { id: memoryId, title: memTitle, type: 'decision' }, // 去重:同一记忆重复传入
      ],
      createdBy: requester.userId,
    });
    const retroSources = await getArtifactSources('retrospective', retroId);
    assert.equal(retroSources.length, 1, 'duplicate memory cited once in retrospective');
    assert.equal(retroSources[0].citationStatus, 'cited', 'retrospective source is cited');
    assert.equal(
      retroSources[0].source?.externalSource,
      'project_memory',
      'retrospective traces back to a project memory'
    );
    assert.equal(retroSources[0].source?.externalId, memoryId, 'cited the exact project memory');
    assert.equal(retroSources[0].source?.sourceType, 'memory', 'source_type is memory');

    // 9b. 无记忆:落 pending,不伪造
    const emptyRetroId = `retro-empty-${Date.now()}`;
    await recordRetrospectiveSourcesBestEffort({
      retrospectiveId: emptyRetroId,
      projectId: `proj-${Date.now()}`,
      memories: [],
      createdBy: requester.userId,
    });
    const emptyRetro = await getArtifactSources('retrospective', emptyRetroId);
    assert.equal(emptyRetro.length, 1, 'a pending row is recorded even with no memories');
    assert.equal(emptyRetro[0].citationStatus, 'pending', 'no memory -> pending, never fabricated');
    assert.equal(emptyRetro[0].source, null, 'pending retrospective has no source detail');

    // 10. 推荐溯源:竞品/资产推荐分别 cited 到竞品库/资产库记录
    const compIns = await query(
      `INSERT INTO competitor_references (name, platform, status) VALUES ($1, 'web', 'active') RETURNING id`,
      [`竞品-${Date.now()}`]
    );
    const competitorId = compIns.rows[0].id;
    const assetIns = await query(
      `INSERT INTO design_assets (name, type, status) VALUES ($1, 'component', 'active') RETURNING id`,
      [`资产-${Date.now()}`]
    );
    const assetId = assetIns.rows[0].id;
    // requirementId 落到 artifact_sources.requirement_id(UUID FK),需真实需求行
    const recReqIns = await query(
      `INSERT INTO requirements (title, description, requester_id, status, design_project_id) VALUES ($1, $2, $3, 'clarified', $4) RETURNING id`,
      ['推荐溯源冒烟需求', '验证竞品/资产推荐引用接入。', requester.userId, '00000000-0000-0000-0000-000000000001']
    );
    const recReqId = recReqIns.rows[0].id;

    // 10a. 单元级:两类推荐各自 cited 到对应库记录
    await recordRecommendationSourcesBestEffort({
      requirementId: recReqId,
      projectId: null,
      competitors: [{ id: competitorId, name: '竞品A' }],
      assets: [{ id: assetId, name: '资产A' }],
      createdBy: requester.userId,
    });
    const compRecs = await getArtifactSources('competitor_recommendation', recReqId);
    assert.equal(compRecs.length, 1, 'one competitor recommendation recorded');
    assert.equal(compRecs[0].citationStatus, 'cited', 'competitor recommendation is cited');
    assert.equal(
      compRecs[0].source?.externalSource,
      'competitor_reference',
      'competitor rec traces back to competitor_references'
    );
    assert.equal(compRecs[0].source?.externalId, competitorId, 'cited the exact competitor');
    assert.equal(compRecs[0].source?.sourceType, 'competitor', 'source_type is competitor');
    const assetRecs = await getArtifactSources('design_asset_recommendation', recReqId);
    assert.equal(assetRecs.length, 1, 'one asset recommendation recorded');
    assert.equal(assetRecs[0].citationStatus, 'cited', 'asset recommendation is cited');
    assert.equal(assetRecs[0].source?.externalSource, 'design_asset', 'asset rec traces back to design_assets');
    assert.equal(assetRecs[0].source?.externalId, assetId, 'cited the exact asset');
    assert.equal(assetRecs[0].source?.sourceType, 'design_asset', 'source_type is design_asset');

    // 10b. 分组独立 pending:有竞品无资产时,资产推荐落 pending,竞品仍 cited
    const partialReqIns = await query(
      `INSERT INTO requirements (title, description, requester_id, status, design_project_id) VALUES ($1, $2, $3, 'clarified', $4) RETURNING id`,
      ['推荐溯源分组冒烟需求', '验证分组独立 pending。', requester.userId, '00000000-0000-0000-0000-000000000001']
    );
    const partialReqId = partialReqIns.rows[0].id;
    await recordRecommendationSourcesBestEffort({
      requirementId: partialReqId,
      projectId: null,
      competitors: [{ id: competitorId, name: '竞品A' }],
      assets: [],
      createdBy: requester.userId,
    });
    const partialComp = await getArtifactSources('competitor_recommendation', partialReqId);
    assert.equal(partialComp.length, 1, 'competitor recommendation still recorded');
    assert.equal(partialComp[0].citationStatus, 'cited', 'present competitor group stays cited');
    const partialAsset = await getArtifactSources('design_asset_recommendation', partialReqId);
    assert.equal(partialAsset.length, 1, 'empty asset group records a pending row');
    assert.equal(partialAsset[0].citationStatus, 'pending', 'empty group -> pending, evaluated independently');
    assert.equal(partialAsset[0].source, null, 'pending asset recommendation has no source detail');

    // 注:createSummary 的端到端接线(meetingService.ts createSummary 末尾调用本函数)
    // 无法在 runWithRollback 里验证 —— createSummary 内部用独立 transaction() 开新连接,
    // 看不到本回滚事务里未提交的 meeting 行,会触发 meeting_summaries 外键冲突。
    // 这是测试基础设施限制,非接线缺陷;接线点本身由 build + 代码审查保证。
  });

  await pool.end();
  console.log('Source/citation tracking checks passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});

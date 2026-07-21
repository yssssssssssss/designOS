import assert from 'assert';
import {
  archiveDuplicateSyncedCompetitors,
  dedupeCompetitorCacheItems,
  normalizeJdSpecAssets,
  normalizeTaobaoCompetitors,
  syncTaobaoCompetitorsWithStats,
} from '../services/externalKnowledgeSync';

const taobaoItems = normalizeTaobaoCompetitors([
  {
    image_id: '11111111-1111-1111-1111-111111111111',
    file_path: 'data/task/screen.png',
    oss_url: 'https://cdn.example.com/screen.png',
    source_app: '淘宝',
    scenario: '百亿补贴',
    captured_at: '2026-05-31T10:00:00.000Z',
    task_id: '22222222-2222-2222-2222-222222222222',
    task_name: '日常巡检',
    keyword: '智能手表',
    target_app: '淘宝',
    target_scenario: '百亿补贴',
    design_analysis: '首页首屏强化补贴利益点。',
    ops_analysis: '会场入口突出限时折扣。',
    analyzed_at: '2026-05-31T10:01:00.000Z',
  },
]);

assert.equal(taobaoItems.length, 1);
assert.equal(taobaoItems[0].externalSource, 'ai-taobao-app');
assert.equal(taobaoItems[0].externalId, '11111111-1111-1111-1111-111111111111');
assert.equal(taobaoItems[0].name, '淘宝 · 百亿补贴');
assert.equal(taobaoItems[0].platform, '淘宝');
assert.equal(taobaoItems[0].category, '百亿补贴');
assert.equal(taobaoItems[0].imageUrl, 'https://cdn.example.com/screen.png');
assert.equal(taobaoItems[0].description, '首页首屏强化补贴利益点。\n\n会场入口突出限时折扣。');
assert.deepEqual(taobaoItems[0].tags, ['淘宝', '百亿补贴', '智能手表']);
assert.equal(taobaoItems[0].sourceUpdatedAt, '2026-05-31T10:01:00.000Z');
assert.deepEqual(taobaoItems[0].metadata, {
  source: 'ai-taobao-app',
  sourcePath: 'data/task/screen.png',
  taskId: '22222222-2222-2222-2222-222222222222',
  taskName: '日常巡检',
  keyword: '智能手表',
  designAnalysis: '首页首屏强化补贴利益点。',
  opsAnalysis: '会场入口突出限时折扣。',
});

const dedupedTaobaoItems = dedupeCompetitorCacheItems([
  taobaoItems[0],
  {
    ...taobaoItems[0],
    externalId: '55555555-5555-5555-5555-555555555555',
    imageUrl: 'https://cdn.example.com/newer-screen.png',
    sourceUpdatedAt: '2026-05-31T10:02:00.000Z',
  },
]);

assert.equal(dedupedTaobaoItems.length, 1);
assert.equal(dedupedTaobaoItems[0].externalId, '55555555-5555-5555-5555-555555555555');

const jdItems = normalizeJdSpecAssets(
  [
    {
      specId: 'b-design',
      specLabel: '京东 B 端设计规范（B-design Agent 组件规范）',
      asset: {
        id: 'b-design-task-planning-p01-01',
        label: '任务规划 · 何时使用',
        url: '/spec-snippets/b-design/b-design-task-planning-p01-01.png',
        source: '任务规划.pdf#page=1',
        width: 1046,
        height: 589,
        keywords: ['B-design', '任务规划', '执行计划'],
      },
      sourceUpdatedAt: '2026-05-30T08:00:00.000Z',
    },
  ],
  'http://127.0.0.1:8011'
);

assert.equal(jdItems.length, 1);
assert.equal(jdItems[0].externalSource, 'jm-ai-design-app_jd');
assert.equal(jdItems[0].externalId, 'b-design:b-design-task-planning-p01-01');
assert.equal(jdItems[0].name, '任务规划 · 何时使用');
assert.equal(jdItems[0].type, 'component');
assert.equal(
  jdItems[0].thumbnailUrl,
  'http://127.0.0.1:8011/spec-snippets/b-design/b-design-task-planning-p01-01.png'
);
assert.deepEqual(jdItems[0].tags, ['b-design', 'B-design', '任务规划', '执行计划']);
assert.equal(jdItems[0].sourceUpdatedAt, '2026-05-30T08:00:00.000Z');
assert.deepEqual(jdItems[0].metadata, {
  source: 'jm-ai-design-app_jd',
  specId: 'b-design',
  specLabel: '京东 B 端设计规范（B-design Agent 组件规范）',
  originalUrl: '/spec-snippets/b-design/b-design-task-planning-p01-01.png',
  sourceRef: '任务规划.pdf#page=1',
  width: 1046,
  height: 589,
});

async function checkTaobaoSyncStats() {
  const sourceQueries: string[] = [];
  const targetItems: any[] = [];

  const sourceQuery = async (text: string) => {
    sourceQueries.push(text);
    if (text.includes('source_total')) {
      return {
        rows: [{
          source_total: 6,
          analyzed_success: 3,
          eligible: 2,
          no_analysis: 1,
          analysis_failed: 1,
          no_oss_url: 1,
          non_target: 1,
        }],
      };
    }
    return {
      rows: [
        {
          image_id: '33333333-3333-3333-3333-333333333333',
          file_path: 'data/task/valid.png',
          oss_url: 'https://cdn.example.com/valid.png',
          source_app: '淘宝',
          scenario: '搜索结果',
          keyword: '耳机',
          design_analysis: '商品卡密度较高。',
          ops_analysis: '促销标签清晰。',
          analyzed_at: '2026-05-31T11:01:00.000Z',
        },
        {
          image_id: '55555555-5555-5555-5555-555555555555',
          file_path: 'data/task/newer-valid.png',
          oss_url: 'https://cdn.example.com/newer-valid.png',
          source_app: '淘宝',
          scenario: '搜索结果',
          keyword: '耳机',
          design_analysis: '商品卡密度较高。',
          ops_analysis: '促销标签清晰。',
          analyzed_at: '2026-05-31T11:02:00.000Z',
        },
        {
          image_id: '44444444-4444-4444-4444-444444444444',
          file_path: 'data/task/no-oss.png',
          oss_url: '',
          source_app: '淘宝',
          scenario: '搜索结果',
          keyword: '耳机',
          design_analysis: '缺少 OSS，不应入库。',
          ops_analysis: '',
          analyzed_at: '2026-05-31T11:02:00.000Z',
        },
      ],
    };
  };

  const targetQuery = async (_text: string, params?: any[]) => {
    targetItems.push(params);
    return { rows: [], rowCount: 1 };
  };

  const result = await syncTaobaoCompetitorsWithStats(sourceQuery, targetQuery, 20);

  assert.equal(result.sourceTotal, 6);
  assert.equal(result.analyzedSuccess, 3);
  assert.equal(result.eligible, 2);
  assert.equal(result.read, 3);
  assert.equal(result.synced, 1);
  assert.deepEqual(result.skipped, {
    noAnalysis: 1,
    analysisFailed: 1,
    noOssUrl: 1,
    nonTarget: 1,
  });
  assert.equal(typeof result.lastSyncedAt, 'string');
  assert.equal(targetItems.length, 2);
  assert.equal(targetItems[0][4], 'https://cdn.example.com/newer-valid.png');
  assert.equal(targetItems[1][0], 'ai-taobao-app');
  assert.equal(sourceQueries.some((text) => text.includes("i.oss_url IS NOT NULL")), true);
}

async function checkArchiveDuplicateQuery() {
  let archiveSql = '';
  let archiveParams: any[] = [];
  const targetQuery = async (text: string, params?: any[]) => {
    archiveSql = text;
    archiveParams = params || [];
    return { rows: [], rowCount: 3 };
  };

  const archived = await archiveDuplicateSyncedCompetitors(targetQuery);

  assert.equal(archived, 3);
  assert.equal(archiveParams[0], 'ai-taobao-app');
  assert.equal(archiveSql.includes('duplicate_rank > 1'), true);
  assert.equal(archiveSql.includes("metadata->>'keyword'"), true);
  assert.equal(archiveSql.includes("status = 'archived'"), true);
}

Promise.all([checkTaobaoSyncStats(), checkArchiveDuplicateQuery()]).then(() => {
  console.log('External sync checks passed');
});

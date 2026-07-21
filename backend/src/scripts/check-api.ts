import assert from 'assert';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { app } from '../app';
import { validateProductionConfig } from '../config';
import { buildProjectChatMessages } from '../services/chatService';
import { pool, query, runWithRollback } from '../utils/db';

process.env.AI_DISABLE_REMOTE = 'true';

async function waitForAiJob(api: any, token: string, jobId: string) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await api
      .get(`/api/requirements/ai-jobs/${jobId}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);

    const job = response.body.data;
    if (job.status === 'completed') return job;
    if (job.status === 'failed') {
      throw new Error(`AI job failed: ${job.error || 'unknown error'}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`AI job timed out: ${jobId}`);
}

function removeUploadedSmokeFile(fileUrl?: string | null) {
  if (!fileUrl?.startsWith('/uploads/requirement-prd-')) return;
  fs.rmSync(path.resolve(__dirname, '../../uploads', path.basename(fileUrl)), { force: true });
}

async function main() {
  const api = request.agent(app);

  assert.doesNotThrow(() =>
    validateProductionConfig({
      nodeEnv: 'development',
      db: { credential: '' },
      jwt: { secret: 'designos-secret-key' },
      cors: { origin: 'http://localhost:3000' },
    })
  );
  assert.throws(() =>
    validateProductionConfig({
      nodeEnv: 'production',
      db: { credential: 'postgres' },
      jwt: { secret: 'designos-secret-key' },
      cors: { origin: '*' },
    })
  );

  const apiSmokeTitlePattern = 'API smoke%';
  const beforeSmokeRows = await query(
    'SELECT COUNT(*)::int AS total FROM requirements WHERE title LIKE $1',
    [apiSmokeTitlePattern]
  );
  const beforeSmokeTotal = beforeSmokeRows.rows[0].total;

  await runWithRollback(async () => {
    const health = await api.get('/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');

  const adminLogin = await api
    .post('/api/auth/login')
    .send({ username: 'admin', password: '1111' });

  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.success, true);
  assert.equal(typeof adminLogin.body.data?.token, 'string');

  const token = adminLogin.body.data.token;
  const adminUserId = adminLogin.body.data.user.id;

  const requesterLogin = await api
    .post('/api/auth/login')
    .send({ username: 'requester1', password: '1111' });

  assert.equal(requesterLogin.status, 200);
  assert.equal(requesterLogin.body.success, true);
  assert.equal(typeof requesterLogin.body.data?.token, 'string');

  const requesterToken = requesterLogin.body.data.token;
  const requesterUserId = requesterLogin.body.data.user.id;

  const seededDefinitions = await api
    .get('/api/requirement-definitions?q=设计需求澄清')
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(seededDefinitions.status, 200);
  assert.equal(seededDefinitions.body.success, true);
  assert.ok(
    seededDefinitions.body.data.some((definition: any) =>
      definition.name === '设计需求澄清检查清单' &&
      definition.source_file_name === 'clarify-design-req/references/checklist.md'
    )
  );

  const designerLogin = await api
    .post('/api/auth/login')
    .send({ username: 'designer1', password: '1111' });

  assert.equal(designerLogin.status, 200);
  assert.equal(designerLogin.body.success, true);
  assert.equal(typeof designerLogin.body.data?.token, 'string');

  const designerToken = designerLogin.body.data.token;
  const designerUserId = designerLogin.body.data.user.id;

  const leaderLogin = await api
    .post('/api/auth/login')
    .send({ username: 'leader1', password: '1111' });

  assert.equal(leaderLogin.status, 200);
  assert.equal(leaderLogin.body.success, true);
  assert.equal(typeof leaderLogin.body.data?.token, 'string');

  const leaderToken = leaderLogin.body.data.token;
  const leaderUserId = leaderLogin.body.data.user.id;

  const configureDesignerLeader = await api
    .patch(`/api/users/${designerUserId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ designLeaderId: leaderUserId });

  assert.equal(configureDesignerLeader.status, 200);
  assert.equal(configureDesignerLeader.body.success, true);
  assert.equal(configureDesignerLeader.body.data.design_leader_id, leaderUserId);

  const designerSearchWithLeader = await api
    .get('/api/users/by-role/designer?search=设计师李')
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(designerSearchWithLeader.status, 200);
  assert.equal(designerSearchWithLeader.body.success, true);
  const matchedDesigner = designerSearchWithLeader.body.data.find((user: any) => user.id === designerUserId);
  assert.equal(matchedDesigner.design_leader_id, leaderUserId);
  assert.equal(typeof matchedDesigner.design_leader_name, 'string');

  const designerTaobaoSync = await api
    .post('/api/external-sync/taobao')
    .set('Authorization', `Bearer ${designerToken}`)
    .send({ limit: 1 });

  assert.equal(designerTaobaoSync.status, 403);
  assert.equal(designerTaobaoSync.body.success, false);

  const requesterDefinitionCreate = await api
    .post('/api/requirement-definitions')
    .set('Authorization', `Bearer ${requesterToken}`)
    .field('name', 'API smoke forbidden definition')
    .field('content', 'requesters cannot create definitions');

  assert.equal(requesterDefinitionCreate.status, 403);
  assert.equal(requesterDefinitionCreate.body.success, false);

  const definitionContent = [
    '### 1. 业务目标 (business_goal)',
    '- **说明**：本次设计的商业目标是什么，需附带可量化指标',
    '- **示例**：活动转化率提升 10%',
    '- **必需**：是',
  ].join('\n');

  const createdDefinition = await api
    .post('/api/requirement-definitions')
    .set('Authorization', `Bearer ${designerToken}`)
    .field('name', 'API smoke definition')
    .field('description', 'API smoke dynamic requirement definition')
    .field('content', definitionContent);

  assert.equal(createdDefinition.status, 201);
  assert.equal(createdDefinition.body.success, true);
  assert.equal(createdDefinition.body.data.name, 'API smoke definition');
  assert.equal(createdDefinition.body.data.version, 1);
  assert.equal(createdDefinition.body.data.checklist_items.length, 1);
  assert.equal(createdDefinition.body.data.checklist_items[0].id, 'business_goal');

  const searchedDefinitions = await api
    .get('/api/requirement-definitions?q=API%20smoke%20definition')
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(searchedDefinitions.status, 200);
  assert.equal(searchedDefinitions.body.success, true);
  assert.ok(
    searchedDefinitions.body.data.some((definition: any) => definition.id === createdDefinition.body.data.id)
  );

  const updatedDefinition = await api
    .patch(`/api/requirement-definitions/${createdDefinition.body.data.id}`)
    .set('Authorization', `Bearer ${designerToken}`)
    .field('name', 'API smoke definition v2');

  assert.equal(updatedDefinition.status, 200);
  assert.equal(updatedDefinition.body.success, true);
  assert.equal(updatedDefinition.body.data.name, 'API smoke definition v2');
  assert.equal(updatedDefinition.body.data.version, 2);

  // Create a shared test project for all requirement-creation tests (Phase 1: designProjectId required)
  const sharedTestProject = await api
    .post('/api/design-projects')
    .set('Authorization', `Bearer ${designerToken}`)
    .send({ name: 'API smoke shared project', description: 'Shared test project for requirement creation' });
  assert.equal(sharedTestProject.status, 201, 'create shared test project');
  const sharedProjectId = sharedTestProject.body.data.id;

  const definitionRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement with definition',
      description: '为大促活动设计会场首页，提升用户找到优惠商品的效率。',
      priority: 'medium',
      definitionId: createdDefinition.body.data.id,
      prdContent: '产品 PRD：面向移动端高频购物用户，核心目标是提升活动转化。',
      designProjectId: sharedProjectId,
    });

  assert.equal(definitionRequirement.status, 201);
  assert.equal(definitionRequirement.body.success, true);
  assert.equal(definitionRequirement.body.data.definition_id, createdDefinition.body.data.id);
  assert.equal(definitionRequirement.body.data.definition_snapshot.name, 'API smoke definition v2');
  assert.equal(definitionRequirement.body.data.definition_snapshot.version, 2);
  assert.equal(definitionRequirement.body.data.prd_content, '产品 PRD：面向移动端高频购物用户，核心目标是提升活动转化。');

  const designerAssignedRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke designer assignment from requester',
      description: '产品经理只指定设计师，设计 Leader 由设计师后台配置自动关联。',
      priority: 'medium',
      designerId: designerUserId,
      designProjectId: sharedProjectId,
    });

  assert.equal(designerAssignedRequirement.status, 201);
  assert.equal(designerAssignedRequirement.body.success, true);
  assert.equal(designerAssignedRequirement.body.data.designer_id, designerUserId);
  assert.equal(designerAssignedRequirement.body.data.design_leader_id, leaderUserId);

  const directLeaderRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke direct leader assignment rejected',
      description: '产品经理不能直接指定设计 Leader，只能指定设计师。',
      priority: 'medium',
      designLeaderId: leaderUserId,
      designProjectId: sharedProjectId,
    });

  assert.equal(directLeaderRequirement.status, 400);
  assert.equal(directLeaderRequirement.body.success, false);

  const spoofedPrdUrlRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .field('title', 'API smoke requirement with spoofed PRD URL')
    .field('description', '客户端不能伪造服务端上传后的 PRD 文件地址。')
    .field('priority', 'medium')
    .field('designProjectId', sharedProjectId)
    .field('prdFileUrl', '/uploads/forged-prd.md')
    .field('prdFileName', 'forged-prd.md');

  assert.equal(spoofedPrdUrlRequirement.status, 201);
  assert.equal(spoofedPrdUrlRequirement.body.success, true);
  assert.equal(spoofedPrdUrlRequirement.body.data.prd_file_url, null);
  assert.equal(spoofedPrdUrlRequirement.body.data.prd_file_name, null);

  const uploadedPrdRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .field('title', 'API smoke requirement with PRD file')
    .field('description', '上传 PRD 文件后，系统需要读取文件内容并进入需求解析。')
    .field('priority', 'medium')
    .field('designProjectId', sharedProjectId)
    .field('definitionId', createdDefinition.body.data.id)
    .field('prdContent', '粘贴材料：重点关注新人转化。')
    .attach('prdFile', Buffer.from('上传材料：活动页需要突出优惠券领取路径。'), {
      filename: 'api-smoke-prd.md',
      contentType: 'text/markdown',
    });

  try {
    assert.equal(uploadedPrdRequirement.status, 201);
    assert.equal(uploadedPrdRequirement.body.success, true);
    assert.equal(uploadedPrdRequirement.body.data.prd_file_name, 'api-smoke-prd.md');
    assert.ok(uploadedPrdRequirement.body.data.prd_file_url.startsWith('/uploads/requirement-prd-'));
    assert.ok(uploadedPrdRequirement.body.data.prd_content.includes('粘贴材料：重点关注新人转化。'));
    assert.ok(uploadedPrdRequirement.body.data.prd_content.includes('上传材料：活动页需要突出优惠券领取路径。'));
  } finally {
    removeUploadedSmokeFile(uploadedPrdRequirement.body?.data?.prd_file_url);
  }

  const invalidPrdUpload = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .field('title', 'API smoke invalid PRD upload')
    .field('description', '不允许上传 HTML。')
    .field('priority', 'medium')
    .field('designProjectId', sharedProjectId)
    .attach('prdFile', Buffer.from('<script>alert("xss")</script>'), {
      filename: 'unsafe.html',
      contentType: 'text/html',
    });

  assert.equal(invalidPrdUpload.status, 400);
  assert.equal(invalidPrdUpload.body.success, false);

  const definitionClarifySession = await api
    .post('/api/requirements/clarify-session')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ requirementId: definitionRequirement.body.data.id });

  assert.equal(definitionClarifySession.status, 202);
  assert.equal(definitionClarifySession.body.success, true);
  assert.equal(typeof definitionClarifySession.body.data?.job?.id, 'string');

  const definitionClarifyJob = await waitForAiJob(api, requesterToken, definitionClarifySession.body.data.job.id);
  assert.equal(Array.isArray(definitionClarifyJob.result?.checklist), true);
  assert.equal(definitionClarifyJob.result.checklist[0].id, 'business_goal');
  assert.equal(definitionClarifyJob.result.analysisMeta?.materialType, 'short_text');
  assert.equal(definitionClarifyJob.result.analysisMeta?.strategy, 'fast_local');
  assert.equal(definitionClarifyJob.result.analysisMeta?.remoteAttempted, false);

  const longMarkdownPrd = [
    '# 大促会场改版 PRD',
    '',
    '## 业务目标',
    '通过会场首页改版提升核心商品点击率 10%，并提升优惠券领取率 8%。',
    '',
    '## 目标用户',
    '移动端高频购物用户，关注低价、优惠券和限时折扣。',
    '',
    '## 核心场景',
    '用户从首页 banner 或 push 进入活动会场，希望快速找到优惠商品。',
    '',
    '## 页面范围',
    '活动首页、商品楼层、优惠券弹窗、空状态和加载状态。',
    '',
    '## 约束',
    '必须复用现有商品卡组件，主视觉需要符合大促品牌规范。',
    '',
    '## 风险',
    '首屏加载资源较多，可能影响弱网用户体验。',
    '',
    '## 更多说明',
    '补充说明：'.repeat(500),
  ].join('\n');

  const longPrdRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement with long markdown PRD',
      description: '长 Markdown PRD 应先压缩上下文再进入需求解析。',
      priority: 'medium',
      definitionId: createdDefinition.body.data.id,
      prdContent: longMarkdownPrd,
      designProjectId: sharedProjectId,
    });

  assert.equal(longPrdRequirement.status, 201);
  assert.equal(longPrdRequirement.body.success, true);

  const longPrdClarifySession = await api
    .post('/api/requirements/clarify-session')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ requirementId: longPrdRequirement.body.data.id });

  assert.equal(longPrdClarifySession.status, 202);
  assert.equal(longPrdClarifySession.body.success, true);

  const longPrdClarifyJob = await waitForAiJob(api, requesterToken, longPrdClarifySession.body.data.job.id);
  assert.equal(longPrdClarifyJob.result.analysisMeta?.materialType, 'long_markdown');
  assert.equal(longPrdClarifyJob.result.analysisMeta?.strategy, 'remote_compact_fallback');
  assert.equal(longPrdClarifyJob.result.analysisMeta?.remoteAttempted, true);
  assert.equal(longPrdClarifyJob.result.analysisMeta?.usedRemoteAi, false);
  assert.equal(longPrdClarifyJob.result.analysisMeta?.contextCompacted, true);

  const invalidRegister = await api
    .post('/api/auth/register')
    .send({
      username: 'badroleuser',
      email: 'badroleuser@designos.com',
      password: '1111',
      displayName: 'Bad Role',
      role: 'owner',
    });

  assert.equal(invalidRegister.status, 400);
  assert.equal(invalidRegister.body.success, false);
  assert.equal(invalidRegister.body.error, 'Invalid request parameters');

  const invalidAdminRegister = await api
    .post('/api/auth/register')
    .send({
      username: 'badadminroleuser',
      email: 'badadminroleuser@designos.com',
      password: '1111',
      displayName: 'Bad Admin Role',
      role: 'admin',
    });

  assert.equal(invalidAdminRegister.status, 400);
  assert.equal(invalidAdminRegister.body.success, false);
  assert.equal(invalidAdminRegister.body.error, 'Invalid request parameters');

  const invalidRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: '', priority: 'nonsense' });

  assert.equal(invalidRequirement.status, 400);
  assert.equal(invalidRequirement.body.success, false);
  assert.equal(invalidRequirement.body.error, 'Invalid request parameters');
  assert.equal(Array.isArray(invalidRequirement.body.details), true);

  const invalidAsset = await api
    .post('/api/assets')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'asset without type' });

  assert.equal(invalidAsset.status, 400);
  assert.equal(invalidAsset.body.success, false);
  assert.equal(invalidAsset.body.error, 'Invalid request parameters');

  const unsafeAssetUpload = await api
    .post('/api/assets')
    .set('Authorization', `Bearer ${token}`)
    .field('name', 'unsafe asset upload')
    .field('type', 'mockup')
    .attach('thumbnail', Buffer.from('<script>alert("xss")</script>'), {
      filename: 'unsafe.html',
      contentType: 'text/html',
    });

  assert.equal(unsafeAssetUpload.status, 400);
  assert.equal(unsafeAssetUpload.body.success, false);

  const spoofedAssetUpload = await api
    .post('/api/assets')
    .set('Authorization', `Bearer ${token}`)
    .field('name', 'spoofed asset upload')
    .field('type', 'mockup')
    .attach('thumbnail', Buffer.from('<script>alert("xss")</script>'), {
      filename: 'spoofed.png',
      contentType: 'image/png',
    });

  assert.equal(spoofedAssetUpload.status, 400);
  assert.equal(spoofedAssetUpload.body.success, false);

  const unsafeCompetitorUpload = await api
    .post('/api/competitors')
    .set('Authorization', `Bearer ${token}`)
    .field('name', 'unsafe competitor upload')
    .field('platform', 'web')
    .attach('image', Buffer.from('<script>alert("xss")</script>'), {
      filename: 'unsafe.html',
      contentType: 'text/html',
    });

  assert.equal(unsafeCompetitorUpload.status, 400);
  assert.equal(unsafeCompetitorUpload.body.success, false);

  const spoofedCompetitorUpload = await api
    .post('/api/competitors')
    .set('Authorization', `Bearer ${token}`)
    .field('name', 'spoofed competitor upload')
    .field('platform', 'web')
    .attach('image', Buffer.from('<script>alert("xss")</script>'), {
      filename: 'spoofed.png',
      contentType: 'image/png',
    });

  assert.equal(spoofedCompetitorUpload.status, 400);
  assert.equal(spoofedCompetitorUpload.body.success, false);

  const invalidSession = await api
    .post('/api/chat/sessions')
    .set('Authorization', `Bearer ${token}`)
    .send({ sessionType: 'invalid' });

  assert.equal(invalidSession.status, 400);
  assert.equal(invalidSession.body.success, false);
  assert.equal(invalidSession.body.error, 'Invalid request parameters');

  const orphanClarificationSession = await api
    .post('/api/chat/sessions')
    .set('Authorization', `Bearer ${token}`)
    .send({ sessionType: 'clarification', title: 'orphan clarification' });

  assert.equal(orphanClarificationSession.status, 400);
  assert.equal(orphanClarificationSession.body.success, false);
  assert.equal(orphanClarificationSession.body.error, 'Clarification sessions require a requirementId');

  const invalidUserRole = await api
    .get('/api/users/by-role/owner')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(invalidUserRole.status, 400);
  assert.equal(invalidUserRole.body.success, false);

  const selfDeactivate = await api
    .patch(`/api/users/${adminUserId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ isActive: false });

  assert.equal(selfDeactivate.status, 409);
  assert.equal(selfDeactivate.body.success, false);

  const session = await api
    .post('/api/chat/sessions')
    .set('Authorization', `Bearer ${token}`)
    .send({ sessionType: 'general', title: 'API smoke session' });

  assert.equal(session.status, 201);
  assert.equal(session.body.success, true);
  assert.equal(typeof session.body.data?.id, 'string');

  const invalidMessage = await api
    .post(`/api/chat/sessions/${session.body.data.id}/messages`)
    .set('Authorization', `Bearer ${token}`)
    .send({ content: '' });

  assert.equal(invalidMessage.status, 400);
  assert.equal(invalidMessage.body.success, false);

  const foreignSessionMessages = await api
    .get(`/api/chat/sessions/${session.body.data.id}/messages`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(foreignSessionMessages.status, 404);
  assert.equal(foreignSessionMessages.body.success, false);

  const projectChatSmokeProject = await query(
    `
    INSERT INTO design_projects (name, description, owner_id, created_by)
    VALUES ($1, $2, $3, $4)
    RETURNING id
    `,
    ['API smoke project chat', 'Project chat should stay lightweight by default.', adminUserId, adminUserId]
  );
  const projectChatProjectId = projectChatSmokeProject.rows[0].id;
  await query(
    `
    INSERT INTO project_sources
      (project_id, source_kind, source_title, summary, content, payload, created_by)
    VALUES ($1, 'manual', $2, $3, $4, '{}'::jsonb, $5)
    `,
    [
      projectChatProjectId,
      '普通 chat 不应自动读取的资料',
      '这条资料用于验证普通对话不会自动附带项目资料来源。',
      '普通对话应保持轻上下文。',
      adminUserId,
    ]
  );

  const lightweightProjectMessages = await buildProjectChatMessages(projectChatProjectId, [
    { role: 'user', content: '只回答：收到' },
  ]);
  const lightweightPrompt = lightweightProjectMessages[0]?.content || '';
  assert.ok(lightweightPrompt.includes('轻量项目信息'), 'project chat should mark lightweight context');
  assert.ok(
    !lightweightPrompt.includes('普通 chat 不应自动读取的资料'),
    'ordinary project chat prompt must not include project source titles'
  );
  assert.ok(
    !lightweightPrompt.includes('这条资料用于验证普通对话不会自动附带项目资料来源'),
    'ordinary project chat prompt must not include project source summaries'
  );

  const adminRequirements = await api
    .get('/api/requirements')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(adminRequirements.status, 200);
  assert.equal(adminRequirements.body.success, true);
  assert.equal(Array.isArray(adminRequirements.body.data), true);
  assert.equal(typeof adminRequirements.body.meta?.total, 'number');
  assert.equal(adminRequirements.body.meta?.page, 1);
  if (adminRequirements.body.data.length > 0) {
    assert.equal(typeof adminRequirements.body.data[0].capabilities?.canDelete, 'boolean');
    assert.equal(typeof adminRequirements.body.data[0].capabilities?.canAssign, 'boolean');
  }

  const searchedRequirements = await api
    .get('/api/requirements?q=API%20smoke&limit=5')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(searchedRequirements.status, 200);
  assert.equal(searchedRequirements.body.success, true);
  assert.equal(Array.isArray(searchedRequirements.body.data), true);
  assert.equal(searchedRequirements.body.meta?.limit, 5);

  const clarifySession = await api
    .post('/api/requirements/clarify-session')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke clarify session',
      description: '为大促活动设计会场首页，提升用户找到优惠商品的效率。',
    });

  assert.equal(clarifySession.status, 202);
  assert.equal(clarifySession.body.success, true);
  assert.equal(typeof clarifySession.body.data?.job?.id, 'string');
  assert.equal(clarifySession.body.data.job.status, 'queued');

  const clarifyJob = await waitForAiJob(api, requesterToken, clarifySession.body.data.job.id);
  assert.equal(Array.isArray(clarifyJob.result?.checklist), true);
  assert.equal(Array.isArray(clarifyJob.result?.questions), true);
  assert.equal(Array.isArray(clarifyJob.result?.missingItems), true);
  assert.ok(clarifyJob.result.checklist.length > 0);
  assert.equal(typeof clarifyJob.result.checklist[0].required, 'boolean');
  assert.ok(
    clarifyJob.result.checklist.some((item: any) => item.status !== 'hit' && item.required === true)
  );
  assert.equal(clarifyJob.result.analysisMeta?.materialType, 'empty_prd');
  assert.equal(clarifyJob.result.analysisMeta?.strategy, 'fast_local');
  assert.equal(clarifyJob.result.analysisMeta?.remoteAttempted, false);

  const requesterRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requester delete',
      description: 'API smoke requester delete description',
      priority: 'medium',
      designProjectId: sharedProjectId,
    });

  assert.equal(requesterRequirement.status, 201);
  assert.equal(requesterRequirement.body.success, true);
  assert.equal(requesterRequirement.body.data.capabilities.canDelete, true);
  assert.equal(requesterRequirement.body.data.capabilities.canStartClarify, true);

  const requesterCollaborationRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requester collaboration',
      description: 'API smoke requester collaboration description',
      priority: 'medium',
      designProjectId: sharedProjectId,
    });

  assert.equal(requesterCollaborationRequirement.status, 201);
  assert.equal(requesterCollaborationRequirement.body.success, true);

  const requirementClarificationSession = await api
    .post('/api/chat/sessions')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      requirementId: requesterCollaborationRequirement.body.data.id,
      sessionType: 'clarification',
      title: 'API smoke requirement clarification',
    });

  assert.equal(requirementClarificationSession.status, 201);
  assert.equal(requirementClarificationSession.body.success, true);
  assert.equal(requirementClarificationSession.body.data.requirement_id, requesterCollaborationRequirement.body.data.id);
  assert.equal(requirementClarificationSession.body.data.session_type, 'clarification');

  const filteredClarificationSessions = await api
    .get(`/api/chat/sessions?requirementId=${requesterCollaborationRequirement.body.data.id}&type=clarification`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(filteredClarificationSessions.status, 200);
  assert.equal(filteredClarificationSessions.body.success, true);
  assert.ok(filteredClarificationSessions.body.data.length >= 1);
  assert.ok(filteredClarificationSessions.body.data.every((item: any) =>
    item.requirement_id === requesterCollaborationRequirement.body.data.id &&
    item.session_type === 'clarification'
  ));

  const startClarifying = await api
    .patch(`/api/requirements/${requesterCollaborationRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ status: 'clarifying' });

  assert.equal(startClarifying.status, 200);
  assert.equal(startClarifying.body.success, true);
  assert.equal(startClarifying.body.data.status, 'clarifying');

  const requesterClarification = await api
    .patch(`/api/requirements/${requesterCollaborationRequirement.body.data.id}/clarification`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      clarificationData: {
        answers: {
          one_liner: '为大促活动设计会场首页',
          business_goal: '提升活动商品点击率 10%',
          target_user: '移动端高频购物用户',
          core_scenario: '用户从首页 banner 进入活动会场',
          core_pages: '活动首页、商品楼层、优惠券弹窗',
          success_metric: '点击率提升 10%，转化率提升 5%',
        },
      },
    });

  assert.equal(requesterClarification.status, 200);
  assert.equal(requesterClarification.body.success, true);

  const implicitOneLinerRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: '为 618 大促设计移动端活动首页',
      description: '面向移动端新客设计大促活动首页，突出优惠券领取和低价商品浏览路径。',
      priority: 'medium',
      designProjectId: sharedProjectId,
    });

  assert.equal(implicitOneLinerRequirement.status, 201);
  assert.equal(implicitOneLinerRequirement.body.success, true);

  const startImplicitOneLinerClarifying = await api
    .patch(`/api/requirements/${implicitOneLinerRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ status: 'clarifying' });

  assert.equal(startImplicitOneLinerClarifying.status, 200);
  assert.equal(startImplicitOneLinerClarifying.body.success, true);

  const implicitOneLinerClarification = await api
    .patch(`/api/requirements/${implicitOneLinerRequirement.body.data.id}/clarification`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      clarificationData: {
        answers: {
          business_goal: '提升新客优惠券领取和商品点击，服务大促拉新转化',
          target_user: '近 30 天访问过首页但未下单的新客和价格敏感型移动端用户',
          core_scenario: '用户从首页 banner 进入会场，希望快速领取优惠券并找到低价商品',
          core_pages: '活动首页、商品楼层、优惠券弹窗、空状态和加载状态',
          success_metric: '商品点击率提升 10%，优惠券领取率提升 8%',
        },
      },
    });

  assert.equal(implicitOneLinerClarification.status, 200);
  assert.equal(implicitOneLinerClarification.body.success, true);

  const markImplicitOneLinerClarified = await api
    .patch(`/api/requirements/${implicitOneLinerRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ status: 'clarified' });

  assert.equal(markImplicitOneLinerClarified.status, 200);
  assert.equal(markImplicitOneLinerClarified.body.success, true);
  assert.equal(markImplicitOneLinerClarified.body.data.status, 'clarified');

  const weakClarificationRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke weak clarification gate',
      description: '用于验证短文本澄清不能只靠关键词或短答案通过。',
      priority: 'medium',
      designProjectId: sharedProjectId,
    });

  assert.equal(weakClarificationRequirement.status, 201);
  assert.equal(weakClarificationRequirement.body.success, true);

  const startWeakClarifying = await api
    .patch(`/api/requirements/${weakClarificationRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ status: 'clarifying' });

  assert.equal(startWeakClarifying.status, 200);
  assert.equal(startWeakClarifying.body.success, true);

  const weakClarification = await api
    .patch(`/api/requirements/${weakClarificationRequirement.body.data.id}/clarification`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      clarificationData: {
        answers: {
          one_liner: '做活动页',
          business_goal: '提升转化',
          target_user: '用户',
          core_scenario: '首页进入',
          core_pages: '首页',
          success_metric: '点击率提升',
        },
      },
    });

  assert.equal(weakClarification.status, 200);
  assert.equal(weakClarification.body.success, true);

  const rejectWeakClarified = await api
    .patch(`/api/requirements/${weakClarificationRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ status: 'clarified' });

  assert.equal(rejectWeakClarified.status, 409);
  assert.equal(rejectWeakClarified.body.success, false);
  assert.match(rejectWeakClarified.body.error, /Required clarification items are incomplete/);

  const strongClarification = await api
    .patch(`/api/requirements/${weakClarificationRequirement.body.data.id}/clarification`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      clarificationData: {
        answers: {
          one_liner: '为 618 大促设计移动端活动首页和优惠券楼层',
          business_goal: '提升新客优惠券领取和商品点击，服务大促拉新转化',
          target_user: '近 30 天访问过首页但未下单的新客和价格敏感型移动端用户',
          core_scenario: '用户从首页 banner 进入会场，希望快速领取优惠券并找到低价商品',
          core_pages: '活动首页、商品楼层、优惠券弹窗、空状态和加载状态',
          success_metric: '商品点击率提升 10%，优惠券领取率提升 8%',
        },
      },
    });

  assert.equal(strongClarification.status, 200);
  assert.equal(strongClarification.body.success, true);

  const markClarified = await api
    .patch(`/api/requirements/${requesterCollaborationRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ status: 'clarified' });

  assert.equal(markClarified.status, 200);
  assert.equal(markClarified.body.success, true);
  assert.equal(markClarified.body.data.status, 'clarified');
  assert.equal(markClarified.body.data.capabilities.canGenerateAnalysis, true);

  const generateAnalysisAsRequester = await api
    .post(`/api/requirements/${requesterCollaborationRequirement.body.data.id}/generate-analysis`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(generateAnalysisAsRequester.status, 202);
  assert.equal(generateAnalysisAsRequester.body.success, true);
  assert.equal(typeof generateAnalysisAsRequester.body.data?.job?.id, 'string');
  assert.equal(generateAnalysisAsRequester.body.data.job.status, 'queued');

  const analysisJob = await waitForAiJob(api, requesterToken, generateAnalysisAsRequester.body.data.job.id);
  assert.equal(typeof analysisJob.result?.report, 'string');
  assert.ok(analysisJob.result.report.length > 0);

  const afterAnalysis = await api
    .get(`/api/requirements/${requesterCollaborationRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(afterAnalysis.status, 200);
  assert.equal(afterAnalysis.body.success, true);
  assert.equal(afterAnalysis.body.data.status, 'pending_review');
  assert.equal(afterAnalysis.body.data.capabilities.canGenerateFullCycle, true);

  const generateFullCycleAsRequester = await api
    .post(`/api/requirements/${requesterCollaborationRequirement.body.data.id}/generate-full-cycle`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(generateFullCycleAsRequester.status, 202);
  assert.equal(generateFullCycleAsRequester.body.success, true);
  assert.equal(typeof generateFullCycleAsRequester.body.data?.job?.id, 'string');
  assert.equal(generateFullCycleAsRequester.body.data.job.status, 'queued');

  const fullCycleJob = await waitForAiJob(api, requesterToken, generateFullCycleAsRequester.body.data.job.id);
  assert.equal(typeof fullCycleJob.result?.content, 'string');

  const afterFullCycle = await api
    .get(`/api/requirements/${requesterCollaborationRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(afterFullCycle.status, 200);
  assert.equal(afterFullCycle.body.success, true);
  assert.equal(afterFullCycle.body.data.status, 'full_doc_ready');
  assert.equal(afterFullCycle.body.data.capabilities.canAssign, true);

  const requesterCalendarEvents = await api
    .get(`/api/requirements/${requesterCollaborationRequirement.body.data.id}/calendar-events`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(requesterCalendarEvents.status, 200);
  assert.equal(requesterCalendarEvents.body.success, true);
  assert.ok(requesterCalendarEvents.body.data.some((event: any) =>
    event.type === 'requirement_created' &&
    event.sourceType === 'requirement' &&
    event.sourceId === requesterCollaborationRequirement.body.data.id &&
    event.title === '需求提交'
  ));
  assert.ok(requesterCalendarEvents.body.data.every((event: any) =>
    event.type !== 'chat_upload_placeholder' &&
    event.sourceType !== 'chat_upload_placeholder'
  ));

  const deleteOwnRequirement = await api
    .delete(`/api/requirements/${requesterRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(deleteOwnRequirement.status, 200);
  assert.equal(deleteOwnRequirement.body.success, true);

  const deletedOwnRequirement = await api
    .get(`/api/requirements/${requesterRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(deletedOwnRequirement.status, 404);
  assert.equal(deletedOwnRequirement.body.success, false);

  const deletedOwnRow = await query(
    'SELECT id, deleted_at, deleted_by FROM requirements WHERE id = $1',
    [requesterRequirement.body.data.id]
  );

  assert.equal(deletedOwnRow.rows.length, 1);
  assert.ok(deletedOwnRow.rows[0].deleted_at);
  assert.equal(deletedOwnRow.rows[0].deleted_by, requesterLogin.body.data.user.id);

  const adminRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'API smoke admin delete',
      description: 'API smoke admin delete description',
      priority: 'medium',
      designProjectId: sharedProjectId,
    });

  assert.equal(adminRequirement.status, 201);
  assert.equal(adminRequirement.body.success, true);

  const deleteForeignRequirement = await api
    .delete(`/api/requirements/${adminRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(deleteForeignRequirement.status, 403);
  assert.equal(deleteForeignRequirement.body.success, false);

  const deleteAsAdmin = await api
    .delete(`/api/requirements/${adminRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(deleteAsAdmin.status, 200);
  assert.equal(deleteAsAdmin.body.success, true);

  const deletedRequirements = await api
    .get('/api/requirements/deleted')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(deletedRequirements.status, 200);
  assert.equal(deletedRequirements.body.success, true);
  assert.equal(Array.isArray(deletedRequirements.body.data), true);
  assert.ok(
    deletedRequirements.body.data.some((requirement: any) => requirement.id === adminRequirement.body.data.id)
  );

  const requesterDeletedRequirements = await api
    .get('/api/requirements/deleted')
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(requesterDeletedRequirements.status, 403);
  assert.equal(requesterDeletedRequirements.body.success, false);

  const restoreAsRequester = await api
    .patch(`/api/requirements/${adminRequirement.body.data.id}/restore`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(restoreAsRequester.status, 403);
  assert.equal(restoreAsRequester.body.success, false);

  const restoreAsAdmin = await api
    .patch(`/api/requirements/${adminRequirement.body.data.id}/restore`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(restoreAsAdmin.status, 200);
  assert.equal(restoreAsAdmin.body.success, true);
  assert.equal(restoreAsAdmin.body.data.id, adminRequirement.body.data.id);
  assert.equal(restoreAsAdmin.body.data.deleted_at, null);
  assert.equal(restoreAsAdmin.body.data.deleted_by, null);

  const assignableRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke manual designer assignment',
      description: '手动指派时也只能选择设计师，Leader 由设计师配置自动派生。',
      priority: 'medium',
      fullCycleDoc: 'ready for manual assignment',
      designProjectId: sharedProjectId,
    });

  assert.equal(assignableRequirement.status, 201);
  assert.equal(assignableRequirement.body.success, true);
  assert.equal(assignableRequirement.body.data.status, 'full_doc_ready');

  const directLeaderAssign = await api
    .patch(`/api/requirements/${assignableRequirement.body.data.id}/assign`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ designLeaderId: leaderUserId });

  assert.equal(directLeaderAssign.status, 400);
  assert.equal(directLeaderAssign.body.success, false);

  const designerAssign = await api
    .patch(`/api/requirements/${assignableRequirement.body.data.id}/assign`)
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({ designerId: designerUserId });

  assert.equal(designerAssign.status, 200);
  assert.equal(designerAssign.body.success, true);
  assert.equal(designerAssign.body.data.designer_id, designerUserId);
  assert.equal(designerAssign.body.data.design_leader_id, leaderUserId);

  const designRequirement = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'API smoke design delivery',
      description: 'API smoke design delivery description',
      priority: 'medium',
      designerId: designerUserId,
      fullCycleDoc: 'ready for design',
      designProjectId: sharedProjectId,
    });

  assert.equal(designRequirement.status, 201);
  assert.equal(designRequirement.body.success, true);
  assert.equal(designRequirement.body.data.status, 'full_doc_ready');

  const startDesign = await api
    .patch(`/api/requirements/${designRequirement.body.data.id}/status`)
    .set('Authorization', `Bearer ${designerToken}`)
    .send({ status: 'designing' });

  assert.equal(startDesign.status, 200);
  assert.equal(startDesign.body.success, true);
  assert.equal(startDesign.body.data.status, 'designing');

  const submitDesign = await api
    .patch(`/api/requirements/${designRequirement.body.data.id}/design`)
    .set('Authorization', `Bearer ${designerToken}`)
    .send({
      designPreviewUrl: 'https://example.com/design-preview.png',
      designLink: 'https://example.com/design-file',
    });

  assert.equal(submitDesign.status, 200);
  assert.equal(submitDesign.body.success, true);
  assert.equal(submitDesign.body.data.status, 'design_review');
  assert.equal(submitDesign.body.data.design_preview_url, 'https://example.com/design-preview.png');
  assert.equal(submitDesign.body.data.design_link, 'https://example.com/design-file');

  const designMeetingGoal = await query(
    `INSERT INTO meeting_goals
      (requirement_id, title, objective, expected_outputs, constraints, open_questions, success_criteria, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      designRequirement.body.data.id,
      'API smoke 设计评审会议',
      '确认设计交付方案和后续风险。',
      ['会议记录'],
      [],
      [],
      ['产出会议结论'],
      designerUserId,
    ]
  );

  const designMeeting = await query(
    `INSERT INTO meetings (requirement_id, goal_id, title, created_by)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [
      designRequirement.body.data.id,
      designMeetingGoal.rows[0].id,
      'API smoke 设计评审会议',
      designerUserId,
    ]
  );

  const addDesignChange = await api
    .post(`/api/requirements/${designRequirement.body.data.id}/changes`)
    .set('Authorization', `Bearer ${designerToken}`)
    .send({
      changeType: 'design',
      title: 'API smoke 设计范围调整',
      description: '补充首屏状态和 banner 兜底样式。',
    });

  assert.equal(addDesignChange.status, 201);
  assert.equal(addDesignChange.body.success, true);

  const designCalendarEvents = await api
    .get(`/api/requirements/${designRequirement.body.data.id}/calendar-events`)
    .set('Authorization', `Bearer ${designerToken}`);

  assert.equal(designCalendarEvents.status, 200);
  assert.equal(designCalendarEvents.body.success, true);
  assert.ok(designCalendarEvents.body.data.some((event: any) =>
    event.type === 'requirement_created' &&
    event.sourceType === 'requirement' &&
    event.sourceId === designRequirement.body.data.id
  ));
  assert.ok(designCalendarEvents.body.data.some((event: any) =>
    event.type === 'meeting' &&
    event.sourceType === 'meeting' &&
    event.sourceId === designMeeting.rows[0].id &&
    event.actionUrl === `/meetings/${designMeeting.rows[0].id}`
  ));
  assert.ok(designCalendarEvents.body.data.some((event: any) =>
    event.type === 'design_delivery' &&
    event.sourceType === 'activity_log' &&
    event.title === '设计交付'
  ));
  assert.ok(designCalendarEvents.body.data.some((event: any) =>
    event.type === 'requirement_change' &&
    event.sourceType === 'requirement_change' &&
    event.sourceId === addDesignChange.body.data.id
  ));
  assert.deepEqual(
    designCalendarEvents.body.data.map((event: any) => event.occurredAt),
    [...designCalendarEvents.body.data.map((event: any) => event.occurredAt)].sort()
  );

  const foreignRequirement = adminRequirements.body.data.find(
    (requirement: any) => requirement.requester_id !== requesterLogin.body.data.user.id
  );

  if (foreignRequirement) {
    const foreignRequirementAccess = await api
      .get(`/api/requirements/${foreignRequirement.id}`)
      .set('Authorization', `Bearer ${requesterToken}`);

    assert.equal(foreignRequirementAccess.status, 403);
    assert.equal(foreignRequirementAccess.body.success, false);
  }

  const accessibleRequirement = requesterCollaborationRequirement.body.data;
  if (accessibleRequirement) {
    const invalidComment = await api
      .post(`/api/requirements/${accessibleRequirement.id}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: '' });

    assert.equal(invalidComment.status, 400);
    assert.equal(invalidComment.body.success, false);

    const comment = await api
      .post(`/api/requirements/${accessibleRequirement.id}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'API smoke comment' });

    assert.equal(comment.status, 201);
    assert.equal(comment.body.success, true);
    assert.equal(comment.body.data.content, 'API smoke comment');

    const change = await api
      .post(`/api/requirements/${accessibleRequirement.id}/changes`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        changeType: 'other',
        title: 'API smoke change',
        description: 'API smoke change description',
      });

    assert.equal(change.status, 201);
    assert.equal(change.body.success, true);
    assert.equal(change.body.data.title, 'API smoke change');

    const requirementWithCollaboration = await api
      .get(`/api/requirements/${accessibleRequirement.id}`)
      .set('Authorization', `Bearer ${token}`);

  assert.equal(requirementWithCollaboration.status, 200);
  assert.equal(requirementWithCollaboration.body.success, true);
  assert.equal(typeof requirementWithCollaboration.body.data.capabilities?.canDelete, 'boolean');
  assert.equal(typeof requirementWithCollaboration.body.data.capabilities?.canAddComment, 'boolean');
  assert.equal(typeof requirementWithCollaboration.body.data.capabilities?.canMergeChange, 'boolean');
  assert.equal(Array.isArray(requirementWithCollaboration.body.data.comments), true);
    assert.equal(Array.isArray(requirementWithCollaboration.body.data.changes), true);
    assert.equal(Array.isArray(requirementWithCollaboration.body.data.logs), true);
    assert.ok(
      requirementWithCollaboration.body.data.comments.some((entry: any) => entry.content === 'API smoke comment')
    );
    assert.ok(
      requirementWithCollaboration.body.data.changes.some((entry: any) => entry.id === change.body.data.id)
    );

    const mergeChangeAsRequester = await api
      .patch(`/api/requirements/${accessibleRequirement.id}/changes/${change.body.data.id}/merge`)
      .set('Authorization', `Bearer ${requesterToken}`);

    assert.equal(mergeChangeAsRequester.status, 403);
    assert.equal(mergeChangeAsRequester.body.success, false);

    const mergeChange = await api
      .patch(`/api/requirements/${accessibleRequirement.id}/changes/${change.body.data.id}/merge`)
      .set('Authorization', `Bearer ${leaderToken}`);

    assert.equal(mergeChange.status, 200);
    assert.equal(mergeChange.body.success, true);
    assert.equal(mergeChange.body.data.status, 'approved');
  }

  const dashboardStats = await api
    .get('/api/dashboard/stats')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(dashboardStats.status, 200);
  assert.equal(dashboardStats.body.success, true);
  assert.equal(typeof dashboardStats.body.data?.totalRequirements, 'number');
  assert.equal(typeof dashboardStats.body.data?.totalUsers, 'number');
  assert.equal(typeof dashboardStats.body.data?.statusBreakdown, 'object');
  assert.equal(Array.isArray(dashboardStats.body.data?.monthlyStats), true);

  const leaderDashboardStats = await api
    .get('/api/dashboard/stats')
    .set('Authorization', `Bearer ${leaderToken}`);

  assert.equal(leaderDashboardStats.status, 200);
  assert.equal(leaderDashboardStats.body.success, true);
  assert.equal(typeof leaderDashboardStats.body.data?.totalRequirements, 'number');
  assert.equal(leaderDashboardStats.body.data?.totalUsers, 2);

  const invalidActivity = await api
    .get('/api/dashboard/activity?limit=abc')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(invalidActivity.status, 400);
  assert.equal(invalidActivity.body.success, false);

  const limitedKanban = await api
    .get('/api/dashboard/kanban?limitPerStatus=1&q=API')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(limitedKanban.status, 200);
  assert.equal(limitedKanban.body.success, true);
  assert.equal(Array.isArray(limitedKanban.body.data), true);
  assert.equal(typeof limitedKanban.body.meta?.statusCounts, 'object');
  assert.equal(typeof limitedKanban.body.meta?.total, 'number');
  assert.ok(limitedKanban.body.data.every((item: any) => typeof item.status_total === 'number'));

  const leaderRecentRequirements = await api
    .get('/api/dashboard/recent-requirements?limit=10')
    .set('Authorization', `Bearer ${leaderToken}`);

  assert.equal(leaderRecentRequirements.status, 200);
  assert.equal(leaderRecentRequirements.body.success, true);
  assert.equal(Array.isArray(leaderRecentRequirements.body.data), true);

  const leaderDashboardKanban = await api
    .get('/api/dashboard/kanban?limitPerStatus=10')
    .set('Authorization', `Bearer ${leaderToken}`);

  assert.equal(leaderDashboardKanban.status, 200);
  assert.equal(leaderDashboardKanban.body.success, true);
  const leaderScopedDashboardRequirements = [
    ...leaderRecentRequirements.body.data,
    ...leaderDashboardKanban.body.data,
  ];
  assert.ok(
    leaderScopedDashboardRequirements.every((requirement: any) =>
      requirement.design_leader_name === '设计Leader张' ||
      ['设计师李', '设计师王'].includes(requirement.designer_name)
    )
  );

  const requesterGraph = await api
    .get(`/api/requirements/people/${requesterUserId}/graph?limit=10`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(requesterGraph.status, 200);
  assert.equal(requesterGraph.body.success, true);
  assert.equal(requesterGraph.body.data.person.id, requesterUserId);
  assert.equal(Array.isArray(requesterGraph.body.data.requirements), true);
  assert.ok(
    requesterGraph.body.data.requirements.every((requirement: any) =>
      [
        requirement.requester_id,
        requirement.design_leader_id,
        requirement.designer_id,
      ].includes(requesterUserId)
    )
  );

  for (const endpoint of ['/api/requirements', '/api/assets', '/api/competitors']) {
    const response = await api
      .get(endpoint)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(response.status, 200, endpoint);
    assert.equal(response.body.success, true, endpoint);
    assert.equal(Array.isArray(response.body.data), true, endpoint);
    assert.equal(typeof response.body.meta?.total, 'number', endpoint);
  }

  // M4 Phase 0+1: designProjectId required on create, unlink moves to default project
  const smokeProject = await api
    .post('/api/design-projects')
    .set('Authorization', `Bearer ${designerToken}`)
    .send({ name: 'API smoke project for M4', description: 'Phase 1 test' });

  assert.equal(smokeProject.status, 201, 'create project for M4 test');
  const smokeProjectId = smokeProject.body.data.id;

  const reqWithProject = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement with project',
      description: 'M4: designProjectId 必填传入并落库。',
      priority: 'medium',
      designProjectId: smokeProjectId,
    });

  assert.equal(reqWithProject.status, 201, 'create requirement with designProjectId');
  assert.equal(reqWithProject.body.data.design_project_id, smokeProjectId, 'design_project_id is stored');

  // Phase 1: missing designProjectId should now fail validation (400)
  const reqWithoutProject = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement without project',
      description: 'M4 Phase 1: designProjectId 不传应报 400。',
      priority: 'low',
    });

  assert.equal(reqWithoutProject.status, 400, 'missing designProjectId returns 400 after Phase 1');

  const reqWithBadProject = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement with bad project',
      description: 'M4: 不存在的项目 ID 应报 400。',
      priority: 'medium',
      designProjectId: '00000000-0000-0000-0000-000000000099',
    });

  assert.equal(reqWithBadProject.status, 400, 'non-existent designProjectId returns 400');

  const filteredByProject = await api
    .get(`/api/requirements?projectId=${smokeProjectId}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(filteredByProject.status, 200, 'projectId filter works');
  assert.ok(filteredByProject.body.data.length >= 1, 'filter returns the created requirement');
  assert.ok(
    filteredByProject.body.data.every((r: any) => r.design_project_id === smokeProjectId),
    'all returned requirements belong to the filtered project'
  );

  // Phase 1: unlink requirement moves to default project, not NULL
  const DEFAULT_PROJECT_ID = '00000000-0000-0000-0000-000000000001';
  const linkedReqId = reqWithProject.body.data.id;
  const unlinkRes = await api
    .delete(`/api/design-projects/${smokeProjectId}/requirements/${linkedReqId}`)
    .set('Authorization', `Bearer ${designerToken}`);

  assert.equal(unlinkRes.status, 200, 'unlink requirement succeeds');

  const unlinkedReq = await api
    .get(`/api/requirements/${linkedReqId}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(unlinkedReq.body.data.design_project_id, DEFAULT_PROJECT_ID,
    'unlinked requirement moves to default project, not NULL');

  const requesterProjectList = await api
    .get('/api/design-projects?status=active&limit=5')
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(requesterProjectList.status, 200, 'requester can list projects for selection');
  assert.ok(Array.isArray(requesterProjectList.body.data), 'project list is an array');

  // M4 Phase 2: stakeholder proxy permissions
  // Create a second requester user (designer1 will be linked as stakeholder)
  // Use designer1 as a stakeholder of smokeProject to test proxy access
  const stakeholderResult = await query(
    `INSERT INTO business_stakeholders (name, department, linked_user_id)
     VALUES ('Stakeholder Designer1', 'Design', $1)
     RETURNING id`,
    [designerUserId]
  );
  const stakeholderId = stakeholderResult.rows[0].id;

  await query(
    `INSERT INTO project_stakeholders (project_id, stakeholder_id, relation_type)
     VALUES ($1, $2, 'business_owner')`,
    [smokeProjectId, stakeholderId]
  );

  // Re-link the unlinked requirement back to smokeProject for testing
  await query(
    `UPDATE requirements SET design_project_id = $1 WHERE id = $2`,
    [smokeProjectId, linkedReqId]
  );

  // designer1 (as linked stakeholder) should now see requirements in smokeProject
  const stakeholderList = await api
    .get(`/api/requirements?projectId=${smokeProjectId}`)
    .set('Authorization', `Bearer ${designerToken}`);

  assert.equal(stakeholderList.status, 200, 'stakeholder can list project requirements');
  assert.ok(
    stakeholderList.body.data.some((r: any) => r.id === linkedReqId),
    'stakeholder sees requirement in their linked project'
  );

  // designer1 as stakeholder should have originator capabilities on this requirement
  const stakeholderDetail = await api
    .get(`/api/requirements/${linkedReqId}`)
    .set('Authorization', `Bearer ${designerToken}`);

  assert.equal(stakeholderDetail.status, 200, 'stakeholder can access requirement detail');
  assert.equal(stakeholderDetail.body.data.capabilities.canDelete, true,
    'stakeholder has canDelete on linked project requirement');
  assert.equal(stakeholderDetail.body.data.capabilities.canStartClarify, true,
    'stakeholder has canStartClarify on linked project requirement');

  // Cleanup stakeholder test data
  await query('DELETE FROM project_stakeholders WHERE stakeholder_id = $1', [stakeholderId]);
  await query('DELETE FROM business_stakeholders WHERE id = $1', [stakeholderId]);

  // M4 Phase 3: originator_stakeholder_id
  // Create a stakeholder to use as originator and link to the project
  const phase3Stakeholder = await query(
    `INSERT INTO business_stakeholders (name, department)
     VALUES ('张三（业务方）', '市场部')
     RETURNING id`
  );
  const phase3StakeholderId = phase3Stakeholder.rows[0].id;

  await query(
    `INSERT INTO project_stakeholders (project_id, stakeholder_id, relation_type)
     VALUES ($1, $2, 'business_owner')`,
    [smokeProjectId, phase3StakeholderId]
  );

  // Create requirement with explicit originatorStakeholderId
  const reqWithOriginator = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${designerToken}`)
    .send({
      title: 'API smoke requirement with originator stakeholder',
      description: 'Phase 3: designer 代张三提需求',
      priority: 'medium',
      designProjectId: smokeProjectId,
      originatorStakeholderId: phase3StakeholderId,
    });

  assert.equal(reqWithOriginator.status, 201, 'create requirement with originatorStakeholderId');
  assert.equal(reqWithOriginator.body.data.originator_stakeholder_id, phase3StakeholderId,
    'originator_stakeholder_id is stored');
  assert.equal(reqWithOriginator.body.data.originator_stakeholder_name, '张三（业务方）',
    'originator stakeholder name returned in response');

  // Create requirement without originatorStakeholderId (auto-resolve from linked_user_id if available)
  const reqWithoutOriginator = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement without originator',
      description: 'Phase 3: no stakeholder specified, auto-resolve or null',
      priority: 'medium',
      designProjectId: smokeProjectId,
    });

  assert.equal(reqWithoutOriginator.status, 201, 'create requirement without originatorStakeholderId');

  // Create requirement with non-existent stakeholderId → 400
  const reqWithBadOriginator = await api
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requirement with bad originator',
      description: 'Phase 3: non-existent stakeholder should fail',
      priority: 'medium',
      designProjectId: smokeProjectId,
      originatorStakeholderId: '00000000-0000-0000-0000-ffffffffffff',
    });

  assert.equal(reqWithBadOriginator.status, 400, 'non-existent originatorStakeholderId returns 400');

  // Detail shows originator_stakeholder_name
  const originatorDetail = await api
    .get(`/api/requirements/${reqWithOriginator.body.data.id}`)
    .set('Authorization', `Bearer ${designerToken}`);

  assert.equal(originatorDetail.status, 200, 'detail returns originator info');
  assert.equal(originatorDetail.body.data.originator_stakeholder_name, '张三（业务方）',
    'detail shows originator stakeholder name');

  // Cleanup Phase 3 test data
  await query('DELETE FROM business_stakeholders WHERE id = $1', [phase3StakeholderId]);

  let authRateLimited = false;
  for (let i = 0; i < 25; i++) {
    const response = await api
      .post('/api/auth/login')
      .send({ username: 'missing-user', password: 'wrong-password' });

    if (response.status === 429) {
      authRateLimited = true;
      assert.equal(response.body.success, false);
      break;
    }
  }
  assert.equal(authRateLimited, true);

  });

  const afterSmokeRows = await query(
    'SELECT COUNT(*)::int AS total FROM requirements WHERE title LIKE $1',
    [apiSmokeTitlePattern]
  );
  assert.equal(afterSmokeRows.rows[0].total, beforeSmokeTotal);

  console.log('api checks passed');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });

import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { pool, query } from '../utils/db';

process.env.AI_DISABLE_REMOTE = 'true';

async function main() {
  const api = request.agent(app);
  let createdMeetingId: string | undefined;
  let createdGoalId: string | undefined;
  let createdMeetingId2: string | undefined;
  let createdGoalId2: string | undefined;
  let createdRequirementId: string | undefined;
  const projectId = 'a0000000-0000-4000-a000-000000000001';

  try {
    const login = await api
      .post('/api/auth/login')
      .send({ username: 'admin', password: '1111' });

    assert.equal(login.status, 200);
    assert.equal(login.body.success, true);

    const token = login.body.data.token;
    const adminUserId = login.body.data.user.id;

    // Goal presets: list is available and stable.
    const presetsRes = await api
      .get('/api/meetings/goal-presets')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(presetsRes.status, 200);
    assert.equal(presetsRes.body.success, true);
    assert.equal(presetsRes.body.data.length, 5);
    const presetKeys = presetsRes.body.data.map((preset: any) => preset.key).sort();
    assert.deepEqual(presetKeys, [
      'design_decision',
      'design_review',
      'requirement_clarification',
      'risk_schedule',
      'stage_retro',
    ]);

    const requirement = await query(
      `INSERT INTO requirements (title, description, requester_id, priority, status, tags, design_project_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        'API smoke 关联会议需求',
        '用于验证会议沉淀内容可以回到需求详情。',
        adminUserId,
        'medium',
        'draft',
        ['meeting-smoke'],
        '00000000-0000-0000-0000-000000000001',
      ]
    );
    createdRequirementId = requirement.rows[0].id;

    const goal = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        requirementId: createdRequirementId,
        title: 'API smoke AI 会议工具',
        objective: '确认 V0 离线文本 Lab 是否可行',
        expectedOutputs: ['决策候选', '行动项', '待确认问题'],
        constraints: ['不接 ASR'],
        successCriteria: ['粘贴文本后生成建议'],
      });

    assert.equal(goal.status, 201);
    assert.equal(goal.body.success, true);
    assert.equal(goal.body.data.title, 'API smoke AI 会议工具');
    createdGoalId = goal.body.data.id;

    const meeting = await api
      .post('/api/meetings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        goalId: goal.body.data.id,
        title: 'API smoke 离线会议',
      });

    assert.equal(meeting.status, 201);
    assert.equal(meeting.body.success, true);
    assert.equal(meeting.body.data.goal_id, goal.body.data.id);
    assert.equal(meeting.body.data.status, 'draft');
    createdMeetingId = meeting.body.data.id;

    const meetingList = await api
      .get('/api/meetings?page=1&limit=5')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(meetingList.status, 200);
    assert.equal(meetingList.body.success, true);
    assert.equal(meetingList.body.data.some((item: any) => item.id === meeting.body.data.id), true);
    assert.equal(typeof meetingList.body.meta.total, 'number');

    const offlineTranscript = await api
      .post(`/api/meetings/${meeting.body.data.id}/offline-transcript`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        speakerName: '产品',
        text: [
          '这个方向就这么定，先做离线文本 Lab。',
          '张三负责下周五前完成 transcript 输入。',
          '风险是建议太多会打断会议。',
        ].join('\n'),
      });

    assert.equal(offlineTranscript.status, 201);
    assert.equal(offlineTranscript.body.success, true);
    assert.equal(offlineTranscript.body.data.utterances.length, 3);
    assert.equal(offlineTranscript.body.data.events.some((event: any) => event.type === 'decision_candidate'), true);
    assert.equal(offlineTranscript.body.data.suggestions.length >= 1, true);

    const state = await api
      .get(`/api/meetings/${meeting.body.data.id}/state`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(state.status, 200);
    assert.equal(state.body.success, true);
    assert.equal(state.body.data.decisionCandidates.length, 1);
    assert.equal(state.body.data.actionItems[0].owner, '张三');

    const suggestions = await api
      .get(`/api/meetings/${meeting.body.data.id}/suggestions`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(suggestions.status, 200);
    assert.equal(suggestions.body.success, true);
    assert.equal(suggestions.body.data[0].status, 'pending');
    assert.equal(suggestions.body.data[0].related_evidence_ids.length >= 1, true);
    const suggestionCount = suggestions.body.data.length;

    const meetingListAfterAnalysis = await api
      .get('/api/meetings?page=1&limit=5')
      .set('Authorization', `Bearer ${token}`);
    const listedMeeting = meetingListAfterAnalysis.body.data.find((item: any) => item.id === meeting.body.data.id);
    assert.equal(meetingListAfterAnalysis.status, 200);
    assert.equal(listedMeeting.utterance_count >= 3, true);
    assert.equal(listedMeeting.suggestion_count, suggestionCount);
    assert.equal(listedMeeting.decision_count >= 1, true);
    assert.equal(listedMeeting.action_count >= 1, true);
    assert.equal(listedMeeting.risk_count >= 1, true);

    const duplicateTranscript = await api
      .post(`/api/meetings/${meeting.body.data.id}/offline-transcript`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        speakerName: '产品',
        text: [
          '这个方向就这么定，先做离线文本 Lab。',
          '张三负责下周五前完成 transcript 输入。',
          '风险是建议太多会打断会议。',
        ].join('\n'),
      });

    assert.equal(duplicateTranscript.status, 201);
    assert.equal(duplicateTranscript.body.data.suggestions.length, 0);

    const suggestionsAfterDuplicate = await api
      .get(`/api/meetings/${meeting.body.data.id}/suggestions`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(suggestionsAfterDuplicate.status, 200);
    assert.equal(suggestionsAfterDuplicate.body.data.length, suggestionCount);

    const updatedSuggestion = await api
      .patch(`/api/meetings/${meeting.body.data.id}/suggestions/${suggestions.body.data[0].id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'accepted' });

    assert.equal(updatedSuggestion.status, 200);
    assert.equal(updatedSuggestion.body.success, true);
    assert.equal(updatedSuggestion.body.data.status, 'accepted');

    const summary = await api
      .post(`/api/meetings/${meeting.body.data.id}/summary`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(summary.status, 201);
    assert.equal(summary.body.success, true);
    assert.equal(summary.body.data.content.decisions.length, 1);
    assert.equal(summary.body.data.content.actionItems.length, 1);
    assert.equal(summary.body.data.content.risks.length, 1);
    assert.equal(typeof summary.body.data.content.summaryText, 'string');
    assert.equal(summary.body.data.content.summaryText.length > 0, true);
    assert.equal(typeof summary.body.data.content.context, 'object');
    assert.equal(summary.body.data.content.context.projectId, projectId);
    assert.equal(summary.body.data.content.context.requirementId, createdRequirementId);

    const latestSummary = await api
      .get(`/api/meetings/${meeting.body.data.id}/summary`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(latestSummary.status, 200);
    assert.equal(latestSummary.body.success, true);
    assert.equal(latestSummary.body.data.id, summary.body.data.id);

    const meetingListAfterSummary = await api
      .get('/api/meetings?page=1&limit=5')
      .set('Authorization', `Bearer ${token}`);
    const listedSummarizedMeeting = meetingListAfterSummary.body.data.find((item: any) => item.id === meeting.body.data.id);
    assert.equal(Boolean(listedSummarizedMeeting.summary_id), true);
    assert.equal(Boolean(listedSummarizedMeeting.summary_created_at), true);

    const memoryUpdates = await api
      .get(`/api/meetings/${meeting.body.data.id}/memory-updates`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(memoryUpdates.status, 200);
    assert.equal(memoryUpdates.body.success, true);
    assert.equal(memoryUpdates.body.data.length >= 3, true);
    assert.equal(memoryUpdates.body.data.every((item: any) => item.status === 'pending'), true);

    // Edit an action_item candidate to set owner + dueAt, then confirm and verify the
    // outcome_metadata is copied into project_memories.metadata (single source of truth).
    const actionCandidate = memoryUpdates.body.data.find((item: any) => item.type === 'action_item');
    assert.ok(actionCandidate, 'expected an action_item candidate');

    const dueAt = '2027-01-01T09:00:00+08:00';
    const editedCandidate = await api
      .patch(`/api/meetings/${meeting.body.data.id}/memory-updates/${actionCandidate.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: '编辑后的行动项',
        outcomeMetadata: { owner: '李四', dueAt, executionStatus: 'open' },
      });
    assert.equal(editedCandidate.status, 200);
    assert.equal(editedCandidate.body.data.title, '编辑后的行动项');
    assert.equal(editedCandidate.body.data.outcome_metadata.owner, '李四');
    assert.equal(editedCandidate.body.data.outcome_metadata.dueAt, dueAt);

    // Reject invalid metadata schema (unknown key).
    const badEdit = await api
      .patch(`/api/meetings/${meeting.body.data.id}/memory-updates/${actionCandidate.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ outcomeMetadata: { owner: '李四', foo: 'bar' } });
    assert.equal(badEdit.status, 400);

    // Confirm this action → project_memories row should carry metadata copy.
    const confirmedAction = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${actionCandidate.id}/confirm`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(confirmedAction.status, 200);
    assert.equal(confirmedAction.body.data.status, 'confirmed');

    const memRow = await query(
      `SELECT id, metadata FROM project_memories WHERE source_candidate_id = $1 LIMIT 1`,
      [actionCandidate.id]
    );
    assert.equal(memRow.rows.length, 1);
    assert.equal(memRow.rows[0].metadata.owner, '李四');
    assert.equal(memRow.rows[0].metadata.dueAt, dueAt);
    // executionStatus is only meaningful after execution PATCH; the candidate carried 'open'.
    assert.equal(memRow.rows[0].metadata.executionStatus, 'open');

    // Cannot edit a confirmed candidate.
    const editConfirmed = await api
      .patch(`/api/meetings/${meeting.body.data.id}/memory-updates/${actionCandidate.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: '不该被写入' });
    assert.equal(editConfirmed.status, 409);

    // Execution status writes to project_memories.metadata, not the frozen candidate.
    const markDone = await api
      .patch(`/api/meetings/${meeting.body.data.id}/memory-updates/${actionCandidate.id}/execution`)
      .set('Authorization', `Bearer ${token}`)
      .send({ executionStatus: 'done', resolution: '已交付' });
    assert.equal(markDone.status, 200);

    const memRow2 = await query(
      `SELECT metadata FROM project_memories WHERE source_candidate_id = $1 LIMIT 1`,
      [actionCandidate.id]
    );
    assert.equal(memRow2.rows[0].metadata.executionStatus, 'done');
    assert.equal(memRow2.rows[0].metadata.resolution, '已交付');
    assert.equal(memRow2.rows[0].metadata.owner, '李四');
    assert.equal(memRow2.rows[0].metadata.dueAt, dueAt);

    // Candidate outcome_metadata is frozen — executionStatus stays 'open'.
    const freshCandidate = await query(
      `SELECT outcome_metadata FROM meeting_memory_update_candidates WHERE id = $1`,
      [actionCandidate.id]
    );
    assert.equal(freshCandidate.rows[0].outcome_metadata.executionStatus, 'open');
    assert.equal(freshCandidate.rows[0].outcome_metadata.owner, '李四');

    // Execution PATCH rejects non-action candidates and unconfirmed candidates.
    const decisionCandidate = memoryUpdates.body.data.find((item: any) => item.type === 'decision');
    assert.ok(decisionCandidate);
    const badTypeExec = await api
      .patch(`/api/meetings/${meeting.body.data.id}/memory-updates/${decisionCandidate.id}/execution`)
      .set('Authorization', `Bearer ${token}`)
      .send({ executionStatus: 'done' });
    assert.equal(badTypeExec.status, 400);

    // Pick the remaining pending action_item (from the earlier duplicate submit) for negative test.
    const stillPendingAction = memoryUpdates.body.data.find(
      (item: any) => item.type === 'action_item' && item.id !== actionCandidate.id
    );
    if (stillPendingAction) {
      const badStatusExec = await api
        .patch(`/api/meetings/${meeting.body.data.id}/memory-updates/${stillPendingAction.id}/execution`)
        .set('Authorization', `Bearer ${token}`)
        .send({ executionStatus: 'done' });
      assert.equal(badStatusExec.status, 409);
    }

    const confirmTargets = memoryUpdates.body.data.filter((item: any) => item.id !== actionCandidate.id);
    assert.equal(confirmTargets.length >= 2, true);

    const confirmedMemory = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${confirmTargets[0].id}/confirm`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(confirmedMemory.status, 200);
    assert.equal(confirmedMemory.body.success, true);
    assert.equal(confirmedMemory.body.data.status, 'confirmed');
    assert.equal(confirmedMemory.body.data.confirmed_by, login.body.data.user.id);

    const requirementMemories = await api
      .get(`/api/meetings/requirements/${createdRequirementId}/memories`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(requirementMemories.status, 200);
    assert.equal(requirementMemories.body.success, true);
    assert.equal(requirementMemories.body.data.length >= 1, true);
    assert.equal(requirementMemories.body.data[0].requirement_id, createdRequirementId);
    assert.equal(requirementMemories.body.data.some((item: any) => item.source_candidate_id === confirmTargets[0].id), true);

    const rejectedMemory = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${confirmTargets[1].id}/reject`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(rejectedMemory.status, 200);
    assert.equal(rejectedMemory.body.success, true);
    assert.equal(rejectedMemory.body.data.status, 'rejected');

    // Workspace snapshot: summarized meeting replays full persisted state.
    const workspace = await api
      .get(`/api/meetings/${meeting.body.data.id}/workspace`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(workspace.status, 200);
    assert.equal(workspace.body.success, true);
    assert.equal(workspace.body.data.meeting.id, meeting.body.data.id);
    assert.equal(workspace.body.data.goal.id, createdGoalId);
    assert.equal(Boolean(workspace.body.data.summary), true);
    assert.equal(typeof workspace.body.data.summary.content, 'object');
    assert.equal(workspace.body.data.state.decisionCandidates.length, 1);
    assert.equal(workspace.body.data.state.actionItems[0].owner, '张三');
    assert.equal(workspace.body.data.suggestions.length >= 1, true);
    assert.equal(workspace.body.data.memoryUpdates.length >= 3, true);
    assert.equal(workspace.body.data.semanticEvents.length >= 1, true);
    // Two identical offline batches were submitted → 6 utterances, oldest-first.
    assert.equal(workspace.body.data.transcript.items.length, 6);
    assert.equal(workspace.body.data.transcript.items[0].text.includes('就这么定'), true);
    assert.equal(workspace.body.data.transcript.nextBefore, null);

    // Workspace snapshot: transcript pagination via `before` cursor.
    const page1 = await api
      .get(`/api/meetings/${meeting.body.data.id}/workspace?transcriptLimit=2`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.transcript.items.length, 2);
    assert.equal(Boolean(page1.body.data.transcript.nextBefore), true);

    const page2 = await api
      .get(`/api/meetings/${meeting.body.data.id}/workspace?transcriptLimit=2&before=${page1.body.data.transcript.nextBefore}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.transcript.items.length, 2);
    const page1Ids = new Set(page1.body.data.transcript.items.map((item: any) => item.id));
    assert.equal(page2.body.data.transcript.items.every((item: any) => !page1Ids.has(item.id)), true);

    // Workspace snapshot: meeting without transcript/summary replays empty state, not 404.
    const goal2 = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: 'API smoke 空会议',
        objective: '验证无总结时快照返回空状态',
        expectedOutputs: ['占位'],
        successCriteria: ['占位'],
      });
    assert.equal(goal2.status, 201);
    createdGoalId2 = goal2.body.data.id;

    const meeting2 = await api
      .post('/api/meetings')
      .set('Authorization', `Bearer ${token}`)
      .send({ goalId: goal2.body.data.id, title: 'API smoke 空会议实例' });
    assert.equal(meeting2.status, 201);
    createdMeetingId2 = meeting2.body.data.id;

    const emptyWorkspace = await api
      .get(`/api/meetings/${meeting2.body.data.id}/workspace`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(emptyWorkspace.status, 200);
    assert.equal(emptyWorkspace.body.data.summary, null);
    assert.equal(emptyWorkspace.body.data.transcript.items.length, 0);
    assert.equal(emptyWorkspace.body.data.transcript.nextBefore, null);
    assert.equal(emptyWorkspace.body.data.semanticEvents.length, 0);
    assert.equal(emptyWorkspace.body.data.state.meetingId, meeting2.body.data.id);

    // Workspace snapshot: designer without access to the meeting is rejected.
    const otherLogin = await api
      .post('/api/auth/login')
      .send({ username: 'designer2', password: '1111' });
    assert.equal(otherLogin.status, 200);
    const otherToken = otherLogin.body.data.token;

    const forbiddenWorkspace = await api
      .get(`/api/meetings/${meeting.body.data.id}/workspace`)
      .set('Authorization', `Bearer ${otherToken}`);
    assert.equal(forbiddenWorkspace.status, 403);

    // Cross-meeting relation semantics (ADR-MEETING-03). The formal memory created by
    // confirmTargets[0] is the target; use direct-inserted candidates for controlled tests.
    const oldMemoryRow = await query(
      `SELECT id, status FROM project_memories WHERE source_candidate_id = $1 LIMIT 1`,
      [confirmTargets[0].id]
    );
    assert.equal(oldMemoryRow.rows.length, 1);
    assert.equal(oldMemoryRow.rows[0].status, 'active');
    const targetMemoryId = oldMemoryRow.rows[0].id;

    // Seed three fresh pending candidates that can be confirmed with different relations.
    const seededCandidates: string[] = [];
    for (const suffix of ['replacement', 'withdrawal', 'unresolved']) {
      const inserted = await query(
        `INSERT INTO meeting_memory_update_candidates
          (project_id, requirement_id, meeting_id, type, title, content, source_ids, confidence, created_by)
         VALUES ($1, $2, $3, 'decision', $4, $5, '{}', 0.8, $6)
         RETURNING id`,
        [projectId, createdRequirementId, meeting.body.data.id, `种子候选 ${suffix}`, `content ${suffix}`, adminUserId]
      );
      seededCandidates.push(inserted.rows[0].id);
    }
    const [replacementCandidateId, withdrawalCandidateId, unresolvedCandidateId] = seededCandidates;

    // replacement → memory_relations 'replaces' + old memory status='superseded' + audit event
    const replaceResp = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${replacementCandidateId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ relation: { kind: 'replacement', targetProjectMemoryId: targetMemoryId } });
    assert.equal(replaceResp.status, 200);

    const relReplace = await query(
      `SELECT relation_type FROM memory_relations
       WHERE target_memory_type = 'project' AND target_memory_id = $1 AND relation_type = 'replaces'`,
      [targetMemoryId]
    );
    assert.equal(relReplace.rows.length, 1);
    const oldAfterReplace = await query(
      `SELECT status, superseded_by FROM project_memories WHERE id = $1`,
      [targetMemoryId]
    );
    assert.equal(oldAfterReplace.rows[0].status, 'superseded');
    assert.ok(oldAfterReplace.rows[0].superseded_by);

    // Restore for the withdrawal test so we can transition again.
    await query(`UPDATE project_memories SET status = 'active', superseded_by = NULL WHERE id = $1`, [targetMemoryId]);

    // withdrawal → memory_relations 'contradicts' + old status='archived'
    const withdrawResp = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${withdrawalCandidateId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ relation: { kind: 'withdrawal', targetProjectMemoryId: targetMemoryId } });
    assert.equal(withdrawResp.status, 200);
    const relWithdraw = await query(
      `SELECT relation_type FROM memory_relations
       WHERE target_memory_type = 'project' AND target_memory_id = $1 AND relation_type = 'contradicts'`,
      [targetMemoryId]
    );
    assert.equal(relWithdraw.rows.length, 1);
    const oldAfterWithdraw = await query(
      `SELECT status FROM project_memories WHERE id = $1`,
      [targetMemoryId]
    );
    assert.equal(oldAfterWithdraw.rows[0].status, 'archived');

    // unresolved → no memory_relations row, old status untouched (still 'archived' from above)
    const unresolvedResp = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${unresolvedCandidateId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ relation: { kind: 'unresolved' } });
    assert.equal(unresolvedResp.status, 200);
    const unresolvedCandidateMem = await query(
      `SELECT id FROM project_memories WHERE source_candidate_id = $1`,
      [unresolvedCandidateId]
    );
    const relUnresolved = await query(
      `SELECT COUNT(*)::int AS cnt FROM memory_relations
       WHERE source_memory_id = $1 AND target_memory_type = 'project'
         AND relation_type IN ('supports','updates','replaces','contradicts')`,
      [unresolvedCandidateMem.rows[0].id]
    );
    assert.equal(relUnresolved.rows[0].cnt, 0);

    // replacement without targetProjectMemoryId is rejected
    const missingTarget = await query(
      `INSERT INTO meeting_memory_update_candidates
        (project_id, requirement_id, meeting_id, type, title, content, source_ids, confidence, created_by)
       VALUES ($1, $2, $3, 'decision', 'missing target', 'x', '{}', 0.8, $4)
       RETURNING id`,
      [projectId, createdRequirementId, meeting.body.data.id, adminUserId]
    );
    const missingTargetResp = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${missingTarget.rows[0].id}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ relation: { kind: 'replacement' } });
    assert.equal(missingTargetResp.status, 400);

    // Cross-project target is forbidden
    const otherProject = 'a0000000-0000-4000-a000-0000000000ee';
    const foreignMemory = await query(
      `INSERT INTO project_memories (project_id, type, title, content, status, created_by)
       VALUES ($1, 'decision', 'foreign', 'x', 'active', $2)
       RETURNING id`,
      [otherProject, adminUserId]
    );
    const crossProject = await query(
      `INSERT INTO meeting_memory_update_candidates
        (project_id, requirement_id, meeting_id, type, title, content, source_ids, confidence, created_by)
       VALUES ($1, $2, $3, 'decision', 'cross project attempt', 'x', '{}', 0.8, $4)
       RETURNING id`,
      [projectId, createdRequirementId, meeting.body.data.id, adminUserId]
    );
    const crossResp = await api
      .post(`/api/meetings/${meeting.body.data.id}/memory-updates/${crossProject.rows[0].id}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ relation: { kind: 'replacement', targetProjectMemoryId: foreignMemory.rows[0].id } });
    assert.equal(crossResp.status, 403);
    await query('DELETE FROM project_memories WHERE id = $1', [foreignMemory.rows[0].id]);

    // Briefing endpoint
    const briefing = await api
      .get(`/api/meetings/${meeting.body.data.id}/briefing`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(briefing.status, 200);
    assert.equal(briefing.body.data.meeting.id, meeting.body.data.id);
    assert.equal(Array.isArray(briefing.body.data.confirmedMemories), true);

    // Relation-candidates endpoint exposes all 7 semantic kinds
    const relCandidates = await api
      .get(`/api/meetings/${meeting.body.data.id}/relation-candidates`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(relCandidates.status, 200);
    assert.equal(relCandidates.body.data.kinds.length, 7);

    // Preset-created goal: client sends its own field snapshot even when a presetKey is
    // supplied. The server stores preset_key for stats/display but does not re-hydrate
    // fields from the preset — later edits to the code preset must not mutate old goals.
    const presetGoal = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: '方案评审 - 快照测试',
        objective: '自定义 objective 覆盖预设',
        expectedOutputs: ['自定义产出'],
        constraints: ['自定义约束'],
        successCriteria: ['自定义成功标准'],
        presetKey: 'design_review',
        scheduledAt: '2026-08-01T10:00:00+08:00',
        durationMinutes: 60,
      });
    assert.equal(presetGoal.status, 201);
    assert.equal(presetGoal.body.data.preset_key, 'design_review');
    assert.equal(presetGoal.body.data.duration_minutes, 60);
    assert.equal(Boolean(presetGoal.body.data.scheduled_at), true);
    // The goal keeps the client's snapshot, NOT the preset defaults.
    assert.equal(presetGoal.body.data.objective, '自定义 objective 覆盖预设');
    assert.deepEqual(presetGoal.body.data.expected_outputs, ['自定义产出']);

    // Illegal preset key is rejected.
    const badPreset = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: '非法预设',
        objective: '测试',
        presetKey: 'not_a_preset',
      });
    assert.equal(badPreset.status, 400);

    // Duration out of range is rejected.
    const badDuration = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: '时长越界',
        objective: '测试',
        durationMinutes: 5,
      });
    assert.equal(badDuration.status, 400);

    const badDurationHigh = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: '时长越界',
        objective: '测试',
        durationMinutes: 999,
      });
    assert.equal(badDurationHigh.status, 400);

    // Backward compat: legacy client without presetKey/scheduledAt/durationMinutes still works.
    const legacyGoal = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: '旧客户端兼容',
        objective: '不带预设的自定义创建',
        expectedOutputs: ['结果'],
        successCriteria: ['完成'],
      });
    assert.equal(legacyGoal.status, 201);
    assert.equal(legacyGoal.body.data.preset_key, null);
    assert.equal(legacyGoal.body.data.scheduled_at, null);
    assert.equal(legacyGoal.body.data.duration_minutes, null);

    await query('DELETE FROM meeting_goals WHERE id = $1', [presetGoal.body.data.id]);
    await query('DELETE FROM meeting_goals WHERE id = $1', [legacyGoal.body.data.id]);

    const deletedMeeting = await api
      .delete(`/api/meetings/${meeting.body.data.id}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(deletedMeeting.status, 200);
    assert.equal(deletedMeeting.body.success, true);
    assert.equal(deletedMeeting.body.data.id, meeting.body.data.id);
    createdMeetingId = undefined;

    const memoriesAfterMeetingDelete = await api
      .get(`/api/meetings/requirements/${createdRequirementId}/memories`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(memoriesAfterMeetingDelete.status, 200);
    assert.equal(memoriesAfterMeetingDelete.body.success, true);
    const retainedMemory = memoriesAfterMeetingDelete.body.data.find((item: any) => item.source_candidate_id === confirmTargets[0].id);
    assert.equal(Boolean(retainedMemory), true);
    assert.equal(retainedMemory.meeting_id, null);

    const deletedMeetingLookup = await api
      .get(`/api/meetings/${meeting.body.data.id}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(deletedMeetingLookup.status, 404);
  } finally {
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdMeetingId2) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId2]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
    if (createdGoalId2) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId2]);
    }
    await query('DELETE FROM project_memories WHERE project_id = $1', [projectId]);
    if (createdRequirementId) {
      await query('DELETE FROM requirements WHERE id = $1', [createdRequirementId]);
    }
  }

  console.log('meeting api checks passed');
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (err) => {
    console.error(err);
    await pool.end();
    process.exit(1);
  });

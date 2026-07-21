import assert from 'assert';
import { pool, query } from '../utils/db';

type ResearchToolCheck = {
  command: string;
  kind: string;
  label: string;
  validate: (moduleResult: Record<string, any>) => void;
};

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : {};
}

function assertText(value: unknown, message: string) {
  assert.equal(typeof value, 'string', message);
  assert.ok(String(value).trim().length > 0, message);
}

const checks: ResearchToolCheck[] = [
  {
    command: '$research.persona',
    kind: 'persona',
    label: '模拟用户',
    validate: (moduleResult) => {
      const reviews = asArray(moduleResult.reviews);
      assert.ok(reviews.length > 0, 'persona reviews should not be empty');
      assertText(reviews[0]?.personaName, 'persona review should include personaName');
      assertText(reviews[0]?.firstImpression, 'persona review should include firstImpression');
      assert.ok(Object.keys(asRecord(moduleResult.aggregate)).length > 0, 'persona aggregate should exist');
    },
  },
  {
    command: '$research.aesthetic',
    kind: 'aesthetic',
    label: '美学量化',
    validate: (moduleResult) => {
      assertText(moduleResult.summary, 'aesthetic summary should exist');
      assert.ok(Object.keys(asRecord(moduleResult.wholeImage)).length > 0, 'aesthetic wholeImage should exist');
      assert.ok(asArray(moduleResult.roiResults).length > 0, 'aesthetic roiResults should not be empty');
      assert.ok(
        Object.keys(asRecord(moduleResult.dimensionScores)).length > 0
          || Object.keys(asRecord(moduleResult.uiUxMetrics)).length > 0,
        'aesthetic should include dimensionScores or uiUxMetrics'
      );
    },
  },
  {
    command: '$research.vision',
    kind: 'vision',
    label: '视觉评审',
    validate: (moduleResult) => {
      const reviewers = asArray(moduleResult.reviewers);
      assert.ok(reviewers.length > 0, 'vision reviewers should not be empty');
      assertText(reviewers[0]?.roleLabel || reviewers[0]?.role, 'vision reviewer should include role');
      assert.ok(asArray(reviewers[0]?.dimensions).length > 0, 'vision reviewer dimensions should not be empty');
      assert.ok(
        asArray(moduleResult.prioritizedActions).length > 0 || asArray(moduleResult.consensus).length > 0,
        'vision should include prioritizedActions or consensus'
      );
    },
  },
  {
    command: '$research.experience',
    kind: 'experience',
    label: '体验模型评估',
    validate: (moduleResult) => {
      const finalDiagnosis = asRecord(moduleResult.finalDiagnosis);
      assertText(
        finalDiagnosis.oneLineDiagnosis || moduleResult.summary,
        'experience should include finalDiagnosis.oneLineDiagnosis or summary'
      );
      assert.ok(Object.keys(asRecord(moduleResult.modelSelection)).length > 0, 'experience modelSelection should exist');
      assert.ok(
        asArray(moduleResult.dimensionSummary).length > 0 || asArray(moduleResult.evaluations).length > 0,
        'experience should include dimensionSummary or evaluations'
      );
    },
  },
];

async function getLatestCompletedRun(check: ResearchToolCheck) {
  const result = await query(
    `
    SELECT
      r.id,
      r.command,
      r.status,
      r.result,
      r.created_at,
      COUNT(c.id)::int AS memory_candidate_count
    FROM tool_runs r
    LEFT JOIN tool_memory_candidates c ON c.tool_run_id = r.id
    WHERE r.command = $1
      AND r.status = 'completed'
      AND r.result->>'kind' = $2
      AND jsonb_typeof(r.result->'raw'->'moduleResult') = 'object'
      AND EXISTS (
        SELECT 1
        FROM jsonb_object_keys(r.result->'raw'->'moduleResult')
      )
    GROUP BY r.id
    ORDER BY r.created_at DESC
    LIMIT 1
    `,
    [check.command, check.kind]
  );

  return result.rows[0];
}

async function main() {
  for (const check of checks) {
    const run = await getLatestCompletedRun(check);
    assert.ok(run, `${check.label} should have a completed run with raw.moduleResult`);
    assert.equal(run.status, 'completed', `${check.label} run should be completed`);
    assert.equal(run.result.kind, check.kind, `${check.label} result kind mismatch`);
    assert.ok(run.memory_candidate_count >= 1, `${check.label} should create memory candidates`);

    const raw = asRecord(run.result.raw);
    assert.equal(raw.source, 'users-research-all', `${check.label} should use users-research-all source`);
    assertText(raw.taskId, `${check.label} should include external taskId`);
    assert.ok(Object.keys(asRecord(raw.analysisPlan)).length > 0, `${check.label} should include analysisPlan`);

    const moduleResult = asRecord(raw.moduleResult);
    check.validate(moduleResult);

    console.log(`${check.label} research tool run ok`, {
      runId: run.id,
      command: run.command,
      moduleKeys: Object.keys(moduleResult).length,
      memoryCandidates: run.memory_candidate_count,
    });
  }

  await pool.end();
  console.log('Research tool run result smoke passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});

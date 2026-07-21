import { pool, query } from '../utils/db';

type CandidateTarget = 'personal' | 'project';

type ToolMemoryCandidateInput = {
  target: CandidateTarget;
  type: string;
  title: string;
  content: string;
  confidence: number;
};

type ToolRunRow = {
  id: string;
  command: string;
  title: string;
  project_id: string | null;
  requirement_id: string | null;
  result: any;
  created_by: string;
};

const demoCandidates: ToolMemoryCandidateInput[] = [
  {
    target: 'project',
    type: 'insight',
    title: '演示：工具分析共性洞察',
    content: '这是从历史工具结果同步出来的项目记忆候选。确认后会进入项目记忆，项目成员可在项目上下文中引用。',
    confidence: 0.72,
  },
  {
    target: 'project',
    type: 'risk',
    title: '演示：设计评审风险',
    content: '当前设计验证流程需要关注信息层级、关键行动点和用户理解成本，避免分析结论只停留在工具结果页。',
    confidence: 0.68,
  },
  {
    target: 'personal',
    type: 'workflow',
    title: '演示：个人工具使用偏好',
    content: '用户倾向先把工具分析结果沉淀为候选记忆，再手动确认是否写入长期个人记忆或项目记忆。',
    confidence: 0.66,
  },
];

const validTypes = new Set([
  'preference',
  'workflow',
  'decision',
  'risk',
  'insight',
  'recommendation',
  'evaluation',
]);

function flag(name: string) {
  return process.argv.includes(name);
}

function argValue(name: string) {
  const prefix = `${name}=`;
  const matched = process.argv.find((arg) => arg.startsWith(prefix));
  return matched ? matched.slice(prefix.length).trim() : '';
}

function normalizeType(value: unknown) {
  const type = String(value || 'insight').trim();
  return validTypes.has(type) ? type : 'insight';
}

function normalizeTarget(value: unknown): CandidateTarget {
  return value === 'personal' ? 'personal' : 'project';
}

function clampConfidence(value: unknown) {
  const confidence = Number(value);
  if (!Number.isFinite(confidence)) return 0.7;
  return Math.min(0.999, Math.max(0.001, confidence));
}

function toCandidate(value: any): ToolMemoryCandidateInput | null {
  const title = String(value?.title || '').trim();
  const content = String(value?.content || '').trim();
  if (!title || !content) return null;

  return {
    target: normalizeTarget(value?.target),
    type: normalizeType(value?.type),
    title,
    content,
    confidence: clampConfidence(value?.confidence),
  };
}

function extractCandidates(run: ToolRunRow) {
  const result = run.result || {};
  const candidates: ToolMemoryCandidateInput[] = [];

  if (Array.isArray(result.memoryCandidates)) {
    for (const item of result.memoryCandidates) {
      const candidate = toCandidate(item);
      if (candidate) candidates.push(candidate);
    }
  }

  const legacyCandidate = toCandidate(result.memoryCandidate);
  if (legacyCandidate) candidates.push(legacyCandidate);

  const proposedMemory = toCandidate(result.candidate);
  if (proposedMemory) candidates.push({ ...proposedMemory, target: 'project' });

  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = [
      candidate.target,
      candidate.type,
      candidate.title,
      candidate.content,
    ].join('\u0000');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function backfill(dryRun: boolean) {
  const runsResult = await query(
    `
    SELECT id, command, title, project_id, requirement_id, result, created_by
    FROM tool_runs
    WHERE project_id IS NOT NULL
      AND status IN ('completed', 'requires_confirmation')
      AND (
        result ? 'memoryCandidates'
        OR result ? 'memoryCandidate'
        OR result ? 'candidate'
      )
    ORDER BY created_at ASC
    `
  );

  let candidateCount = 0;
  let insertedCount = 0;
  let skippedCount = 0;

  for (const run of runsResult.rows as ToolRunRow[]) {
    const candidates = extractCandidates(run);
    candidateCount += candidates.length;

    for (const candidate of candidates) {
      if (dryRun) {
        console.log('[dry-run]', run.title, candidate.target, candidate.type, candidate.title);
        continue;
      }

      const inserted = await query(
        `
        INSERT INTO tool_memory_candidates
          (tool_run_id, project_id, requirement_id, target, type, title, content, confidence, created_by)
        SELECT $1::uuid, $2::varchar, $3::uuid, $4::varchar, $5::varchar, $6::varchar, $7::text, $8::numeric, $9::uuid
        WHERE NOT EXISTS (
          SELECT 1
          FROM tool_memory_candidates
          WHERE tool_run_id = $1::uuid
            AND target = $4::varchar
            AND type = $5::varchar
            AND title = $6::varchar
            AND content = $7::text
        )
        RETURNING id
        `,
        [
          run.id,
          run.project_id,
          run.requirement_id,
          candidate.target,
          candidate.type,
          candidate.title,
          candidate.content,
          candidate.confidence,
          run.created_by,
        ]
      );

      if (inserted.rowCount) {
        insertedCount += 1;
      } else {
        skippedCount += 1;
      }
    }
  }

  console.log(JSON.stringify({
    dryRun,
    scannedRuns: runsResult.rows.length,
    extractedCandidates: candidateCount,
    inserted: insertedCount,
    skippedExisting: skippedCount,
  }, null, 2));
}

async function getProjectForDemo(projectId: string) {
  const result = await query(
    `
    SELECT p.id, p.name, COALESCE(p.owner_id, p.created_by) AS user_id
    FROM design_projects p
    WHERE p.id = $1
    `,
    [projectId]
  );
  const project = result.rows[0];
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (!project.user_id) throw new Error(`Project has no owner/creator user: ${projectId}`);
  return project;
}

async function seedDemoCandidates(projectId: string, dryRun: boolean) {
  const project = await getProjectForDemo(projectId);

  if (dryRun) {
    for (const candidate of demoCandidates) {
      console.log('[dry-run demo]', project.name, candidate.target, candidate.type, candidate.title);
    }
    console.log(JSON.stringify({
      dryRun,
      projectId,
      demoCandidates: demoCandidates.length,
      inserted: 0,
      skippedExisting: 0,
    }, null, 2));
    return;
  }

  const runResult = await query(
    `
    INSERT INTO tool_runs
      (command, title, status, input, result, project_id, created_by)
    VALUES (
      '$research.demo-memory-backfill',
      '演示：历史工具结果记忆同步',
      'completed',
      $1,
      $2,
      $3,
      $4
    )
    RETURNING id
    `,
    [
      JSON.stringify({
        text: '用于验证 DesignOS 工具结果进入候选记忆、再由用户确认写入个人/项目记忆的流程。',
      }),
      JSON.stringify({
        summary: '已创建演示工具结果，用于验证记忆候选确认流程。',
        memoryCandidates: demoCandidates,
      }),
      projectId,
      project.user_id,
    ]
  );

  let insertedCount = 0;
  let skippedCount = 0;
  const runId = runResult.rows[0].id;

  for (const candidate of demoCandidates) {
    const inserted = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      SELECT $1::uuid, $2::varchar, $3::varchar, $4::varchar, $5::varchar, $6::text, $7::numeric, $8::uuid
      WHERE NOT EXISTS (
        SELECT 1
        FROM tool_memory_candidates
        WHERE project_id = $2::varchar
          AND target = $3::varchar
          AND type = $4::varchar
          AND title = $5::varchar
          AND content = $6::text
      )
      RETURNING id
      `,
      [
        runId,
        projectId,
        candidate.target,
        candidate.type,
        candidate.title,
        candidate.content,
        candidate.confidence,
        project.user_id,
      ]
    );

    if (inserted.rowCount) {
      insertedCount += 1;
    } else {
      skippedCount += 1;
    }
  }

  console.log(JSON.stringify({
    dryRun,
    projectId,
    runId,
    demoCandidates: demoCandidates.length,
    inserted: insertedCount,
    skippedExisting: skippedCount,
  }, null, 2));
}

async function main() {
  const dryRun = flag('--dry-run');
  const demo = flag('--demo');
  if (demo) {
    const projectId = argValue('--project-id');
    if (!projectId) throw new Error('Missing --project-id=<uuid> for --demo');
    await seedDemoCandidates(projectId, dryRun);
    return;
  }

  await backfill(dryRun);
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (err) => {
    console.error('Backfill tool memory candidates failed:', err);
    await pool.end();
    process.exit(1);
  });

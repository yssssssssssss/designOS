import { JWTPayload } from '../types';
import { HttpError } from '../utils/httpError';
import { query } from '../utils/db';

export type AiJobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type AiJobType = 'clarify_session' | 'generate_analysis' | 'generate_full_cycle' | 'generate_report';

type AiJobRow = {
  id: string;
  type: AiJobType;
  status: AiJobStatus;
  result: unknown;
  error: string | null;
  user_id: string;
  started_at: Date | null;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const JOB_TTL_MS = 30 * 60 * 1000;

function toIso(value: Date | null | undefined) {
  return value ? new Date(value).toISOString() : undefined;
}

function serializeJob(row: AiJobRow) {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
    result: row.status === 'completed' ? row.result : undefined,
    error: row.status === 'failed' ? row.error ?? undefined : undefined,
  };
}

async function cleanupExpiredJobs() {
  const cutoff = new Date(Date.now() - JOB_TTL_MS).toISOString();
  await query('DELETE FROM ai_jobs WHERE updated_at < $1', [cutoff]);
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return 'AI job failed';
}

export async function enqueueAiJob<T>(
  type: AiJobType,
  user: JWTPayload,
  run: () => Promise<T>
) {
  await cleanupExpiredJobs();

  const inserted = await query(
    'INSERT INTO ai_jobs (type, user_id) VALUES ($1, $2) RETURNING *',
    [type, user.userId]
  );
  const job = inserted.rows[0] as AiJobRow;

  setImmediate(async () => {
    try {
      await query(
        "UPDATE ai_jobs SET status = 'running', started_at = CURRENT_TIMESTAMP WHERE id = $1",
        [job.id]
      );
      const result = await run();
      await query(
        "UPDATE ai_jobs SET status = 'completed', result = $2, completed_at = CURRENT_TIMESTAMP WHERE id = $1",
        [job.id, JSON.stringify(result ?? null)]
      );
    } catch (error) {
      try {
        await query(
          "UPDATE ai_jobs SET status = 'failed', error = $2, completed_at = CURRENT_TIMESTAMP WHERE id = $1",
          [job.id, errorMessage(error)]
        );
      } catch (updateError) {
        console.error('Failed to persist AI job failure', updateError);
      }
    }
  });

  return serializeJob(job);
}

export async function getAiJob(jobId: string, user: JWTPayload) {
  const found = await query('SELECT * FROM ai_jobs WHERE id = $1', [jobId]);
  const job = found.rows[0] as AiJobRow | undefined;
  if (!job) {
    throw new HttpError(404, 'AI job not found');
  }

  if (job.user_id !== user.userId && user.role !== 'admin') {
    throw new HttpError(403, 'AI job access denied');
  }

  return serializeJob(job);
}

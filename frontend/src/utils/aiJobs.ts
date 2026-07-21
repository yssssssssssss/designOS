import api from './api';

type AiJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export type AiJob<T = any> = {
  id: string;
  type: string;
  status: AiJobStatus;
  result?: T;
  error?: string;
};

export async function waitForAiJob<T = any>(jobId: string, options?: {
  intervalMs?: number;
  timeoutMs?: number;
}): Promise<AiJob<T>> {
  const intervalMs = options?.intervalMs ?? 1000;
  const timeoutMs = options?.timeoutMs ?? 60000;
  const startedAt = Date.now();

  while (Date.now() - startedAt <= timeoutMs) {
    const res = await api.get(`/requirements/ai-jobs/${jobId}`);
    const job = res.data.data as AiJob<T>;

    if (job.status === 'completed') return job;
    if (job.status === 'failed') {
      throw new Error(job.error || 'AI 任务失败');
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error('AI 任务仍在处理中，请稍后刷新查看结果');
}

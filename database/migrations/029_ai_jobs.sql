-- AI 异步任务持久化：将 aiJobService 的进程内 Map 迁移到数据库
-- 解决重启丢任务、多实例下轮询命中无该任务实例的问题
-- 状态值与既有内存实现保持一致，保证 API 契约不变
CREATE TABLE IF NOT EXISTS ai_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type VARCHAR(40) NOT NULL CHECK (
        type IN ('clarify_session', 'generate_analysis', 'generate_full_cycle', 'generate_report')
    ),
    status VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (
        status IN ('queued', 'running', 'completed', 'failed')
    ),
    result JSONB,
    error TEXT,
    user_id UUID NOT NULL REFERENCES users(id),
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_user
    ON ai_jobs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_status
    ON ai_jobs(status, updated_at DESC);

DROP TRIGGER IF EXISTS update_ai_jobs_updated_at ON ai_jobs;
CREATE TRIGGER update_ai_jobs_updated_at BEFORE UPDATE ON ai_jobs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

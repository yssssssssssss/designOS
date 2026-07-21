-- DesignOS Database Schema
-- PostgreSQL

-- 用户表
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'requester', 'designer', 'design_leader')),
    design_leader_id UUID REFERENCES users(id),
    tags TEXT[] DEFAULT '{}',
    avatar_url VARCHAR(255),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 设计侧需求定义表
CREATE TABLE IF NOT EXISTS requirement_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    description TEXT,
    content TEXT NOT NULL,
    checklist_items JSONB DEFAULT '[]',
    source_file_url VARCHAR(255),
    source_file_name VARCHAR(255),
    version INTEGER NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 团队表
CREATE TABLE IF NOT EXISTS teams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    description TEXT,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS team_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'lead', 'member')),
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(team_id, user_id)
);

-- 设计项目表
CREATE TABLE IF NOT EXISTS design_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
    name VARCHAR(200) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
    stage VARCHAR(30) NOT NULL DEFAULT 'before_design' CHECK (stage IN ('before_design', 'designing', 'after_design')),
    owner_id UUID REFERENCES users(id),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 业务方/产品侧相关人表
CREATE TABLE IF NOT EXISTS business_stakeholders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    department VARCHAR(160),
    external_ref VARCHAR(160),
    linked_user_id UUID REFERENCES users(id),
    tags TEXT[] DEFAULT '{}',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS project_stakeholders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES design_projects(id) ON DELETE CASCADE,
    stakeholder_id UUID NOT NULL REFERENCES business_stakeholders(id) ON DELETE CASCADE,
    relation_type VARCHAR(40) NOT NULL DEFAULT 'business_owner' CHECK (relation_type IN ('business_owner', 'product_owner', 'reviewer')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(project_id, stakeholder_id, relation_type)
);

-- 需求表
CREATE TABLE IF NOT EXISTS requirements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    description TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN (
        'draft',              -- 草稿
        'clarifying',         -- AI澄清中
        'clarified',          -- 澄清完成，待指派
        'pending_review',     -- 待设计师初审
        'review_rejected',    -- 初审退回
        'full_doc_ready',     -- 全周期文档就绪
        'designing',          -- 设计中
        'design_review',      -- 设计待leader审核
        'design_rejected',    -- 设计被leader打回
        'pending_acceptance', -- 待需求方验收
        'completed',          -- 已完成
        'cancelled'           -- 已取消
    )),
    priority VARCHAR(10) DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),

    -- 人员指派
    requester_id UUID NOT NULL REFERENCES users(id),
    design_leader_id UUID REFERENCES users(id),
    designer_id UUID REFERENCES users(id),

    -- AI澄清相关
    clarification_data JSONB DEFAULT '{}',
    analysis_document JSONB DEFAULT '{}',
    full_cycle_document JSONB DEFAULT '{}',
    tags TEXT[] DEFAULT '{}',
    definition_id UUID REFERENCES requirement_definitions(id),
    design_project_id UUID NOT NULL REFERENCES design_projects(id) ON DELETE RESTRICT,
    originator_stakeholder_id UUID REFERENCES business_stakeholders(id) ON DELETE SET NULL,
    definition_snapshot JSONB DEFAULT '{}',
    prd_content TEXT,
    prd_file_url VARCHAR(255),
    prd_file_name VARCHAR(255),

    -- 设计交付物
    design_preview_url VARCHAR(255),
    design_link VARCHAR(255),

    -- 时间追踪
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deadline TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE,
    deleted_by UUID REFERENCES users(id)
);

-- 需求变更记录表
CREATE TABLE IF NOT EXISTS requirement_changes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    change_type VARCHAR(30) NOT NULL CHECK (change_type IN ('scope', 'design', 'deadline', 'priority', 'other')),
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    proposed_by UUID NOT NULL REFERENCES users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    merged_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- AI对话记录表
CREATE TABLE IF NOT EXISTS chat_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID REFERENCES requirements(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id),
    session_type VARCHAR(20) NOT NULL CHECK (session_type IN ('clarification', 'design_review', 'general')),
    title VARCHAR(255),
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'closed')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 任务活动日志表（用于审计和看板）
CREATE TABLE IF NOT EXISTS activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    actor_id UUID NOT NULL REFERENCES users(id),
    action VARCHAR(50) NOT NULL,
    old_status VARCHAR(30),
    new_status VARCHAR(30),
    details JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 人员角色画像快照表
CREATE TABLE IF NOT EXISTS person_profile_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('requester', 'designer')),
    period_days INTEGER NOT NULL DEFAULT 180,
    metrics JSONB NOT NULL DEFAULT '{}',
    summary JSONB NOT NULL DEFAULT '{}',
    evidence JSONB NOT NULL DEFAULT '[]',
    confidence NUMERIC(4, 3) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'refreshing', 'insufficient_data', 'failed')),
    generated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(person_id, role, period_days)
);

-- 人员画像刷新事件表
CREATE TABLE IF NOT EXISTS person_profile_dirty_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('requester', 'designer')),
    source_type VARCHAR(40) NOT NULL,
    source_id UUID,
    reason VARCHAR(80) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP WITH TIME ZONE
);

-- 评论/点评表
CREATE TABLE IF NOT EXISTS comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requirement_id UUID NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id),
    parent_id UUID REFERENCES comments(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    annotation_data JSONB DEFAULT '{}', -- 用于设计标注
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 通知表
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR(30) NOT NULL,
    title VARCHAR(255) NOT NULL,
    content TEXT,
    requirement_id UUID REFERENCES requirements(id),
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 工具运行记录表
CREATE TABLE IF NOT EXISTS tool_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    command VARCHAR(80) NOT NULL,
    title VARCHAR(160) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'queued' CHECK (
        status IN ('queued', 'running', 'completed', 'failed', 'requires_confirmation', 'cancelled')
    ),
    input JSONB NOT NULL DEFAULT '{}'::jsonb,
    result JSONB NOT NULL DEFAULT '{}'::jsonb,
    error TEXT,
    project_id VARCHAR(120),
    requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
    chat_session_id UUID REFERENCES chat_sessions(id) ON DELETE SET NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    confirmed_by UUID REFERENCES users(id),
    confirmed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 用研计划预览运行：项目是必填容器，run 保存一次任务理解、决策评估和计划快照
CREATE TABLE IF NOT EXISTS research_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES design_projects(id) ON DELETE RESTRICT,
    chat_session_id UUID REFERENCES chat_sessions(id) ON DELETE SET NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    original_input TEXT NOT NULL CHECK (char_length(btrim(original_input)) > 0),
    task_type VARCHAR(40) CHECK (
        task_type IS NULL OR task_type IN ('competitive_research', 'user_research_planning', 'voc_diagnosis')
    ),
    structured_task JSONB,
    plan_snapshot JSONB,
    plan_version INTEGER NOT NULL DEFAULT 0 CHECK (plan_version >= 0),
    confirmed_plan_version INTEGER CHECK (
        confirmed_plan_version IS NULL OR (
            confirmed_plan_version >= 1 AND confirmed_plan_version <= plan_version
        )
    ),
    status VARCHAR(40) NOT NULL DEFAULT 'draft' CHECK (
        status IN ('draft', 'plan_pending_confirmation', 'confirmed', 'running', 'completed', 'failed', 'cancelled')
    ),
    approval_state VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (
        approval_state IN ('none', 'pending', 'approved', 'rejected')
    ),
    orchestration_error TEXT,
    report_snapshot JSONB,
    sensitivity VARCHAR(20) NOT NULL DEFAULT 'internal' CHECK (
        sensitivity IN ('public', 'internal', 'confidential')
    ),
    pii_detected BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS task_decision_states (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    research_run_id UUID NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
    revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
    node_key VARCHAR(120) NOT NULL,
    state VARCHAR(30) NOT NULL CHECK (
        state IN ('satisfied', 'need_clarify', 'need_execute', 'need_annotate', 'need_approval', 'blocked')
    ),
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
    confidence NUMERIC(4, 3) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    user_override JSONB,
    final_state VARCHAR(30) NOT NULL CHECK (
        final_state IN ('satisfied', 'need_clarify', 'need_execute', 'need_annotate', 'need_approval', 'blocked')
    ),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(research_run_id, revision_no, node_key)
);

-- 用研执行步骤：每次重试保留独立 attempt，不覆盖失败历史
CREATE TABLE IF NOT EXISTS research_execution_steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    research_run_id UUID NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
    plan_version INTEGER NOT NULL CHECK (plan_version >= 1),
    step_no INTEGER NOT NULL CHECK (step_no >= 1),
    attempt_no INTEGER NOT NULL CHECK (attempt_no >= 1),
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('skill', 'tool')),
    actor_id VARCHAR(160) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'waiting_approval', 'running', 'completed', 'failed', 'skipped', 'cancelled')
    ),
    approval_state VARCHAR(20) NOT NULL DEFAULT 'not_required' CHECK (
        approval_state IN ('not_required', 'pending', 'approved', 'rejected')
    ),
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMP WITH TIME ZONE,
    tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
    input_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_snapshot JSONB,
    error TEXT,
    manifest_hash VARCHAR(64),
    prompt_hash VARCHAR(64),
    model_version VARCHAR(160),
    trace_id UUID NOT NULL DEFAULT gen_random_uuid(),
    latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(research_run_id, plan_version, step_no, attempt_no)
);

-- AI 异步任务表：澄清/分析/全周期文档等 AI 重任务的持久化任务记录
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

-- 项目资料表：工具、Oxygen、文档等来源的结构化项目资料
CREATE TABLE IF NOT EXISTS project_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id VARCHAR(120) NOT NULL,
    requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
    tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
    source_kind VARCHAR(40) NOT NULL CHECK (
        source_kind IN ('oxygen_metasearch', 'oxygen_kb', 'oxygen_comment', 'joyspace', 'tool', 'document', 'manual')
    ),
    source_title VARCHAR(255) NOT NULL,
    summary TEXT,
    content TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    source_url TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 统一来源追踪:sources 是“可被引用的来源事实”,artifact_sources 是“某产物引用了哪些来源”。
-- 与 project_sources 通过 external_source/external_id 对齐,无来源时显式标记,禁止伪造引用。
CREATE TABLE IF NOT EXISTS sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type VARCHAR(40) NOT NULL CHECK (
        source_type IN (
            'memory', 'project_source', 'competitor', 'design_asset',
            'document', 'meeting', 'tool_run', 'requirement', 'external', 'manual'
        )
    ),
    title VARCHAR(255) NOT NULL,
    reference TEXT,
    external_source VARCHAR(80),
    external_id VARCHAR(255),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (external_source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_sources_type
    ON sources(source_type, created_at DESC);

CREATE TABLE IF NOT EXISTS artifact_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    artifact_type VARCHAR(40) NOT NULL CHECK (
        artifact_type IN (
            'analysis_report', 'full_cycle_doc', 'competitor_recommendation',
            'design_asset_recommendation', 'design_review', 'meeting_summary',
            'retrospective', 'team_case', 'research_report'
        )
    ),
    artifact_id VARCHAR(255) NOT NULL,
    requirement_id UUID REFERENCES requirements(id) ON DELETE CASCADE,
    project_id VARCHAR(120),
    source_id UUID REFERENCES sources(id) ON DELETE SET NULL,
    citation_status VARCHAR(20) NOT NULL DEFAULT 'cited' CHECK (
        citation_status IN ('cited', 'no_source', 'pending')
    ),
    quote TEXT,
    reason TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_artifact_sources_artifact
    ON artifact_sources(artifact_type, artifact_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_artifact_sources_source
    ON artifact_sources(source_id);

CREATE INDEX IF NOT EXISTS idx_artifact_sources_project
    ON artifact_sources(project_id, created_at DESC);

-- 项目记忆表：共享内容必须来自用户确认
CREATE TABLE IF NOT EXISTS project_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id VARCHAR(120),
    requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
    meeting_id UUID,
    type VARCHAR(40) NOT NULL CHECK (type IN ('decision', 'action_item', 'risk', 'insight', 'recommendation', 'evaluation')),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    source_candidate_id UUID,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 用户记忆表：工具结果先成为候选，确认后才写入个人记忆
CREATE TABLE IF NOT EXISTS user_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id VARCHAR(120),
    requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
    tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
    type VARCHAR(40) NOT NULL CHECK (type IN ('preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation')),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 工具记忆候选表：工具分析结果必须经用户确认后才写入记忆
CREATE TABLE IF NOT EXISTS tool_memory_candidates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tool_run_id UUID NOT NULL REFERENCES tool_runs(id) ON DELETE CASCADE,
    project_id VARCHAR(120),
    requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
    target VARCHAR(20) NOT NULL CHECK (target IN ('personal', 'project')),
    type VARCHAR(40) NOT NULL CHECK (
        type IN ('preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation')
    ),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.7,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
    created_by UUID NOT NULL REFERENCES users(id),
    confirmed_by UUID REFERENCES users(id),
    confirmed_at TIMESTAMP WITH TIME ZONE,
    rejected_by UUID REFERENCES users(id),
    rejected_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 设计资产Mock数据表
CREATE TABLE IF NOT EXISTS design_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('component', 'template', 'icon', 'illustration', 'mockup')),
    tags TEXT[] DEFAULT '{}',
    file_url VARCHAR(255),
    thumbnail_url VARCHAR(255),
    metadata JSONB DEFAULT '{}',
    created_by UUID REFERENCES users(id),
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    external_source VARCHAR(120),
    external_id TEXT,
    source_updated_at TIMESTAMP WITH TIME ZONE,
    last_synced_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 竞品信息Mock数据表
CREATE TABLE IF NOT EXISTS competitor_references (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    platform VARCHAR(100) NOT NULL,
    category VARCHAR(100),
    image_url VARCHAR(255),
    description TEXT,
    tags TEXT[] DEFAULT '{}',
    metadata JSONB DEFAULT '{}',
    created_by UUID REFERENCES users(id),
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    external_source VARCHAR(120),
    external_id TEXT,
    source_updated_at TIMESTAMP WITH TIME ZONE,
    last_synced_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 文档知识集合：原始文档证据，不直接等同于正式记忆
CREATE TABLE IF NOT EXISTS document_collections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    root_path TEXT NOT NULL,
    source_type VARCHAR(40) NOT NULL DEFAULT 'markdown_wiki',
    project_id VARCHAR(120),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(root_path)
);

CREATE TABLE IF NOT EXISTS document_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    collection_id UUID NOT NULL REFERENCES document_collections(id) ON DELETE CASCADE,
    project_id VARCHAR(120),
    file_path TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    title VARCHAR(500),
    source_format VARCHAR(20) NOT NULL DEFAULT 'md' CHECK (source_format IN ('md')),
    content_hash VARCHAR(128) NOT NULL,
    frontmatter JSONB NOT NULL DEFAULT '{}'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'failed')),
    indexed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(collection_id, relative_path)
);

CREATE TABLE IF NOT EXISTS document_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES document_sources(id) ON DELETE CASCADE,
    collection_id UUID NOT NULL REFERENCES document_collections(id) ON DELETE CASCADE,
    project_id VARCHAR(120),
    chunk_index INTEGER NOT NULL,
    heading_path TEXT[] NOT NULL DEFAULT '{}',
    title VARCHAR(500),
    content TEXT NOT NULL,
    content_hash VARCHAR(128) NOT NULL,
    token_count INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS document_index_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    collection_id UUID REFERENCES document_collections(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
    stats JSONB NOT NULL DEFAULT '{}'::jsonb,
    error TEXT,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_requirements_status ON requirements(status);
CREATE INDEX IF NOT EXISTS idx_requirements_requester ON requirements(requester_id);
CREATE INDEX IF NOT EXISTS idx_requirements_designer ON requirements(designer_id);
CREATE INDEX IF NOT EXISTS idx_requirements_leader ON requirements(design_leader_id);
CREATE INDEX IF NOT EXISTS idx_requirements_tags ON requirements USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_requirements_deleted_at ON requirements(deleted_at);
CREATE INDEX IF NOT EXISTS idx_requirements_definition ON requirements(definition_id);
CREATE INDEX IF NOT EXISTS idx_requirements_design_project ON requirements(design_project_id);
CREATE INDEX IF NOT EXISTS idx_requirements_originator_stakeholder ON requirements(originator_stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_requirement_definitions_status ON requirement_definitions(status);
CREATE INDEX IF NOT EXISTS idx_requirement_definitions_name ON requirement_definitions(name);
CREATE INDEX IF NOT EXISTS idx_requirement_definitions_created_by ON requirement_definitions(created_by);
CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members(user_id);
CREATE INDEX IF NOT EXISTS idx_design_projects_team ON design_projects(team_id);
CREATE INDEX IF NOT EXISTS idx_design_projects_owner ON design_projects(owner_id);
CREATE INDEX IF NOT EXISTS idx_design_projects_status_stage ON design_projects(status, stage);
CREATE INDEX IF NOT EXISTS idx_business_stakeholders_name ON business_stakeholders(name);
CREATE INDEX IF NOT EXISTS idx_business_stakeholders_tags ON business_stakeholders USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_stakeholders_linked_user ON business_stakeholders(linked_user_id);
CREATE INDEX IF NOT EXISTS idx_project_stakeholders_project ON project_stakeholders(project_id);
CREATE INDEX IF NOT EXISTS idx_project_stakeholders_stakeholder ON project_stakeholders(stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_changes_requirement ON requirement_changes(requirement_id);
CREATE INDEX IF NOT EXISTS idx_chat_session_req ON chat_sessions(requirement_id);
CREATE INDEX IF NOT EXISTS idx_messages_session ON chat_messages(session_id);
CREATE INDEX IF NOT EXISTS idx_tool_runs_project ON tool_runs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tool_runs_created_by ON tool_runs(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tool_runs_status ON tool_runs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_research_runs_project ON research_runs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_research_runs_status ON research_runs(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_research_runs_created_by ON research_runs(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_decision_states_run_revision
  ON task_decision_states(research_run_id, revision_no, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_research_execution_steps_run_version
  ON research_execution_steps(research_run_id, plan_version, step_no, attempt_no DESC);
CREATE INDEX IF NOT EXISTS idx_research_execution_steps_status
  ON research_execution_steps(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_project_sources_project ON project_sources(project_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_sources_kind ON project_sources(source_kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_sources_tool_run ON project_sources(tool_run_id);
CREATE INDEX IF NOT EXISTS idx_project_memories_project ON project_memories(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_memories_requirement ON project_memories(requirement_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_memories_user ON user_memories(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_memories_project ON user_memories(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tool_memory_candidates_run ON tool_memory_candidates(tool_run_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tool_memory_candidates_project ON tool_memory_candidates(project_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_requirement ON activity_logs(requirement_id);
CREATE INDEX IF NOT EXISTS idx_person_profile_snapshots_person ON person_profile_snapshots(person_id, role, period_days);
CREATE INDEX IF NOT EXISTS idx_person_profile_dirty_events_pending ON person_profile_dirty_events(person_id, role, status, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_requirement ON comments(requirement_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_assets_status ON design_assets(status);
CREATE INDEX IF NOT EXISTS idx_assets_tags ON design_assets USING GIN(tags);
CREATE UNIQUE INDEX IF NOT EXISTS uq_design_assets_external_source_id
  ON design_assets(external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_design_assets_external_source
  ON design_assets(external_source)
  WHERE external_source IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_competitors_status ON competitor_references(status);
CREATE INDEX IF NOT EXISTS idx_competitors_tags ON competitor_references USING GIN(tags);
CREATE UNIQUE INDEX IF NOT EXISTS uq_competitor_references_external_source_id
  ON competitor_references(external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_competitor_references_external_source
  ON competitor_references(external_source)
  WHERE external_source IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_document_collections_project
  ON document_collections(project_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_sources_collection
  ON document_sources(collection_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_sources_project
  ON document_sources(project_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_chunks_collection
  ON document_chunks(collection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_chunks_project
  ON document_chunks(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_chunks_heading
  ON document_chunks USING GIN(heading_path);
CREATE INDEX IF NOT EXISTS idx_document_index_jobs_collection
  ON document_index_jobs(collection_id, created_at DESC);

-- 更新时间触发器
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_person_profile_snapshots_updated_at BEFORE UPDATE ON person_profile_snapshots
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_teams_updated_at BEFORE UPDATE ON teams
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_design_projects_updated_at BEFORE UPDATE ON design_projects
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_business_stakeholders_updated_at BEFORE UPDATE ON business_stakeholders
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_requirement_definitions_updated_at BEFORE UPDATE ON requirement_definitions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_requirements_updated_at BEFORE UPDATE ON requirements
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_chat_sessions_updated_at BEFORE UPDATE ON chat_sessions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_tool_runs_updated_at BEFORE UPDATE ON tool_runs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_research_runs_updated_at BEFORE UPDATE ON research_runs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_ai_jobs_updated_at BEFORE UPDATE ON ai_jobs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_project_sources_updated_at BEFORE UPDATE ON project_sources
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_sources_updated_at BEFORE UPDATE ON sources
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_tool_memory_candidates_updated_at BEFORE UPDATE ON tool_memory_candidates
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_comments_updated_at BEFORE UPDATE ON comments
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_design_assets_updated_at BEFORE UPDATE ON design_assets
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_competitor_references_updated_at BEFORE UPDATE ON competitor_references
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_document_collections_updated_at BEFORE UPDATE ON document_collections
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_document_sources_updated_at BEFORE UPDATE ON document_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 内置需求定义：来自 clarify-design-req/references/checklist.md
INSERT INTO requirement_definitions (
    name,
    description,
    content,
    checklist_items,
    source_file_name,
    status
)
SELECT
    '设计需求澄清检查清单',
    '项目内置的电商设计需求澄清内容，来自 clarify-design-req/references/checklist.md。',
    $definition$# 设计需求澄清检查清单

本清单用于评估电商设计需求的完整度。AI 澄清环节将逐条对照，未满足项需要用户补充。

## 清单项

### 1. 一句话需求（one_liner）
- **说明**：用一句话概括需求，包含明确动作 + 对象 + 范围
- **示例**："为618大促会场设计3个核心楼层组件，提升用户停留时长"
- **必需**：是

### 2. 业务目标（business_goal）
- **说明**：本次设计的商业目标是什么，需附带可量化指标
- **示例**："拉新 - 新客转化率提升15%" / "转化 - 会场GMV环比提升20%"
- **必需**：是

### 3. 目标用户（target_user）
- **说明**：描述目标用户的身份和关键属性
- **示例**："25-35岁一二线城市女性，年均消费5000+，对促销活动敏感"
- **必需**：是

### 4. 核心场景（core_scenario）
- **说明**：用户从哪个入口进入，当时的诉求是什么
- **示例**："用户收到 push 通知进入会场，诉求是快速找到心仪商品的优惠信息"
- **必需**：是

### 5. 核心页面（core_pages）
- **说明**：需要设计的页面清单及各页面的主次关系
- **示例**："主会场（主）→ 品类分会场（次）→ 商品详情页（承接）"
- **必需**：是

### 6. 成功指标（success_metric）
- **说明**：1-3个可量化的指标及目标值
- **示例**："页面停留时长提升20%、点击率提升10%、转化率提升5%"
- **必需**：是

### 7. 约束条件（constraints）
- **说明**：必须复用的组件、品牌禁区、A/B测试约束、时间约束等
- **示例**："必须复用现有商品卡组件；品牌色不允许修改；需在5月20日前上线"
- **必需**：否（但强烈建议填写）

### 8. 风险点（risks）
- **说明**：至少识别1个具体风险
- **示例**："大促期间流量激增可能导致首屏加载超时，需准备降级方案"
- **必需**：否（但强烈建议填写）

### 9. 周期与类型（cycle_type）
- **说明**：项目是短期/长期，是否涉及A/B测试
- **示例**："短期项目（2周），上线后需进行A/B测试验证效果"
- **必需**：否

### 10. 待澄清问题（open_questions）
- **说明**：用户主动暴露的、尚未确定的不确定点
- **示例**："尚未确定是否支持跨境商品展示；动效方案需技术评估"
- **必需**：否
$definition$,
    $items$[
      {"id":"one_liner","name":"一句话需求","description":"用一句话概括需求，包含明确动作 + 对象 + 范围","example":"\"为618大促会场设计3个核心楼层组件，提升用户停留时长\"","required":true},
      {"id":"business_goal","name":"业务目标","description":"本次设计的商业目标是什么，需附带可量化指标","example":"\"拉新 - 新客转化率提升15%\" / \"转化 - 会场GMV环比提升20%\"","required":true},
      {"id":"target_user","name":"目标用户","description":"描述目标用户的身份和关键属性","example":"\"25-35岁一二线城市女性，年均消费5000+，对促销活动敏感\"","required":true},
      {"id":"core_scenario","name":"核心场景","description":"用户从哪个入口进入，当时的诉求是什么","example":"\"用户收到 push 通知进入会场，诉求是快速找到心仪商品的优惠信息\"","required":true},
      {"id":"core_pages","name":"核心页面","description":"需要设计的页面清单及各页面的主次关系","example":"\"主会场（主）→ 品类分会场（次）→ 商品详情页（承接）\"","required":true},
      {"id":"success_metric","name":"成功指标","description":"1-3个可量化的指标及目标值","example":"\"页面停留时长提升20%、点击率提升10%、转化率提升5%\"","required":true},
      {"id":"constraints","name":"约束条件","description":"必须复用的组件、品牌禁区、A/B测试约束、时间约束等","example":"\"必须复用现有商品卡组件；品牌色不允许修改；需在5月20日前上线\"","required":false},
      {"id":"risks","name":"风险点","description":"至少识别1个具体风险","example":"\"大促期间流量激增可能导致首屏加载超时，需准备降级方案\"","required":false},
      {"id":"cycle_type","name":"周期与类型","description":"项目是短期/长期，是否涉及A/B测试","example":"\"短期项目（2周），上线后需进行A/B测试验证效果\"","required":false},
      {"id":"open_questions","name":"待澄清问题","description":"用户主动暴露的、尚未确定的不确定点","example":"\"尚未确定是否支持跨境商品展示；动效方案需技术评估\"","required":false}
    ]$items$::jsonb,
    'clarify-design-req/references/checklist.md',
    'active'
WHERE NOT EXISTS (
    SELECT 1
    FROM requirement_definitions
    WHERE name = '设计需求澄清检查清单'
      AND source_file_name = 'clarify-design-req/references/checklist.md'
);

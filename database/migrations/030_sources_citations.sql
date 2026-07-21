-- M2: 统一来源追踪 Source / Citation
-- sources 是“可被引用的来源事实”,artifact_sources 是“某个 AI 产物引用了哪些来源”。
-- 与 project_sources(项目级资料沉淀)通过 external_source/external_id 对齐,避免重复造库。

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
      'retrospective', 'team_case'
    )
  ),
  artifact_id VARCHAR(255) NOT NULL,
  requirement_id UUID REFERENCES requirements(id) ON DELETE CASCADE,
  project_id VARCHAR(120),
  source_id UUID REFERENCES sources(id) ON DELETE SET NULL,
  -- citation_status: 显式标记“有来源 / 无来源 / 待确认”。
  -- 无来源时 source_id 为空,绝不允许伪造引用(对应 CLAUDE.md:AI 输出不能成为事实源)。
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

DROP TRIGGER IF EXISTS update_sources_updated_at ON sources;
CREATE TRIGGER update_sources_updated_at BEFORE UPDATE ON sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

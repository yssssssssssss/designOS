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

CREATE INDEX IF NOT EXISTS idx_document_collections_project
  ON document_collections(project_id, status, created_at DESC);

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

CREATE INDEX IF NOT EXISTS idx_document_sources_collection
  ON document_sources(collection_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_sources_project
  ON document_sources(project_id, status, updated_at DESC);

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

CREATE INDEX IF NOT EXISTS idx_document_chunks_collection
  ON document_chunks(collection_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_chunks_project
  ON document_chunks(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_chunks_heading
  ON document_chunks USING GIN(heading_path);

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

CREATE INDEX IF NOT EXISTS idx_document_index_jobs_collection
  ON document_index_jobs(collection_id, created_at DESC);

DROP TRIGGER IF EXISTS update_document_collections_updated_at ON document_collections;
CREATE TRIGGER update_document_collections_updated_at BEFORE UPDATE ON document_collections
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_document_sources_updated_at ON document_sources;
CREATE TRIGGER update_document_sources_updated_at BEFORE UPDATE ON document_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Add reusable requirement definitions and immutable snapshots on requirements.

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

ALTER TABLE requirements
  ADD COLUMN IF NOT EXISTS definition_id UUID REFERENCES requirement_definitions(id),
  ADD COLUMN IF NOT EXISTS definition_snapshot JSONB DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS prd_content TEXT,
  ADD COLUMN IF NOT EXISTS prd_file_url VARCHAR(255),
  ADD COLUMN IF NOT EXISTS prd_file_name VARCHAR(255);

CREATE INDEX IF NOT EXISTS idx_requirement_definitions_status ON requirement_definitions(status);
CREATE INDEX IF NOT EXISTS idx_requirement_definitions_name ON requirement_definitions(name);
CREATE INDEX IF NOT EXISTS idx_requirement_definitions_created_by ON requirement_definitions(created_by);
CREATE INDEX IF NOT EXISTS idx_requirements_definition ON requirements(definition_id);

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_requirement_definitions_updated_at ON requirement_definitions;
CREATE TRIGGER update_requirement_definitions_updated_at BEFORE UPDATE ON requirement_definitions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

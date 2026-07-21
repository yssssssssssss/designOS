-- Add soft-delete fields for requirements so audit trails and related records remain recoverable.

ALTER TABLE requirements
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_requirements_deleted_at ON requirements(deleted_at);

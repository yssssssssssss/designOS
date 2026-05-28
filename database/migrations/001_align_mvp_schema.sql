-- Align the checked-in schema with fields already used by the API.

ALTER TABLE requirements
  ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}';

ALTER TABLE design_assets
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE competitor_references
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

UPDATE design_assets SET status = 'active' WHERE status IS NULL;
UPDATE competitor_references SET status = 'active' WHERE status IS NULL;
UPDATE requirements SET tags = '{}' WHERE tags IS NULL;

ALTER TABLE design_assets
  ALTER COLUMN status SET DEFAULT 'active';

ALTER TABLE competitor_references
  ALTER COLUMN status SET DEFAULT 'active';

CREATE INDEX IF NOT EXISTS idx_requirements_tags ON requirements USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_assets_status ON design_assets(status);
CREATE INDEX IF NOT EXISTS idx_assets_tags ON design_assets USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_competitors_status ON competitor_references(status);
CREATE INDEX IF NOT EXISTS idx_competitors_tags ON competitor_references USING GIN(tags);

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_design_assets_updated_at ON design_assets;
CREATE TRIGGER update_design_assets_updated_at BEFORE UPDATE ON design_assets
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_competitor_references_updated_at ON competitor_references;
CREATE TRIGGER update_competitor_references_updated_at BEFORE UPDATE ON competitor_references
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

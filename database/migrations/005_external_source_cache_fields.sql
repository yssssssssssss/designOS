-- Track external source ownership for one-way synced library caches.

ALTER TABLE design_assets
  ADD COLUMN IF NOT EXISTS external_source VARCHAR(120),
  ADD COLUMN IF NOT EXISTS external_id TEXT,
  ADD COLUMN IF NOT EXISTS source_updated_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE competitor_references
  ADD COLUMN IF NOT EXISTS external_source VARCHAR(120),
  ADD COLUMN IF NOT EXISTS external_id TEXT,
  ADD COLUMN IF NOT EXISTS source_updated_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMP WITH TIME ZONE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_design_assets_external_source_id
  ON design_assets(external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_competitor_references_external_source_id
  ON competitor_references(external_source, external_id)
  WHERE external_source IS NOT NULL AND external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_design_assets_external_source
  ON design_assets(external_source)
  WHERE external_source IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_competitor_references_external_source
  ON competitor_references(external_source)
  WHERE external_source IS NOT NULL;

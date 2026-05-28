-- Keep migrated databases aligned with init.sql status constraints.

UPDATE design_assets
SET status = 'active'
WHERE status IS NULL OR status NOT IN ('active', 'archived');

UPDATE competitor_references
SET status = 'active'
WHERE status IS NULL OR status NOT IN ('active', 'archived');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'design_assets_status_check'
      AND conrelid = 'design_assets'::regclass
  ) THEN
    ALTER TABLE design_assets
      ADD CONSTRAINT design_assets_status_check
      CHECK (status IN ('active', 'archived'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'competitor_references_status_check'
      AND conrelid = 'competitor_references'::regclass
  ) THEN
    ALTER TABLE competitor_references
      ADD CONSTRAINT competitor_references_status_check
      CHECK (status IN ('active', 'archived'));
  END IF;
END $$;

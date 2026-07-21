-- M4 Phase 1: Default project + orphan backfill + FK RESTRICT + NOT NULL
-- Must run AFTER all existing requirements have been created (covers active + soft-deleted rows)

BEGIN;

-- 1. Create the default catch-all project
INSERT INTO design_projects (id, name, description, stage, status, created_at, updated_at)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  '默认项目（待归集）',
  '历史需求自动归集，请将需求移动到正确的项目',
  'before_design',
  'active',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT (id) DO NOTHING;

-- 2. Backfill ALL orphan requirements (including soft-deleted)
UPDATE requirements
SET design_project_id = '00000000-0000-0000-0000-000000000001',
    updated_at = CURRENT_TIMESTAMP
WHERE design_project_id IS NULL;

-- 3. Drop old FK (ON DELETE SET NULL) and replace with ON DELETE RESTRICT
ALTER TABLE requirements
  DROP CONSTRAINT IF EXISTS requirements_design_project_id_fkey;

ALTER TABLE requirements
  ADD CONSTRAINT requirements_design_project_id_fkey
  FOREIGN KEY (design_project_id) REFERENCES design_projects(id) ON DELETE RESTRICT;

-- 4. NOT NULL constraint (safe now that all rows are backfilled)
ALTER TABLE requirements ALTER COLUMN design_project_id SET NOT NULL;

COMMIT;

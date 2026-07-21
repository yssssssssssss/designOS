DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE t.relname = 'project_sources'
    AND n.nspname = 'public'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%source_kind%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE project_sources DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE project_sources
  ADD CONSTRAINT project_sources_source_kind_check
  CHECK (
    source_kind IN ('oxygen_metasearch', 'oxygen_kb', 'oxygen_comment', 'joyspace', 'tool', 'document', 'manual')
  );

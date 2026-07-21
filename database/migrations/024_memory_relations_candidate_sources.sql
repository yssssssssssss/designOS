-- Allow memory relations to point at candidate/source records for provenance edges.

ALTER TABLE memory_relations
  DROP CONSTRAINT IF EXISTS memory_relations_source_memory_type_check;

ALTER TABLE memory_relations
  ADD CONSTRAINT memory_relations_source_memory_type_check CHECK (
    source_memory_type IN ('project', 'personal', 'team', 'tool_candidate', 'meeting_candidate', 'oxygen_source')
  );

ALTER TABLE memory_relations
  DROP CONSTRAINT IF EXISTS memory_relations_target_memory_type_check;

ALTER TABLE memory_relations
  ADD CONSTRAINT memory_relations_target_memory_type_check CHECK (
    target_memory_type IN ('project', 'personal', 'team', 'tool_candidate', 'meeting_candidate', 'oxygen_source')
  );

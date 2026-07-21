-- Keep one active external competitor reference per source/platform/category/keyword group.
-- Older synced rows are archived instead of deleted so no source history is lost.

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY
        external_source,
        LOWER(BTRIM(platform)),
        LOWER(BTRIM(COALESCE(category, ''))),
        LOWER(BTRIM(COALESCE(metadata->>'keyword', '')))
      ORDER BY
        COALESCE(source_updated_at, last_synced_at, updated_at, created_at) DESC NULLS LAST,
        created_at DESC,
        id DESC
    ) AS duplicate_rank
  FROM competitor_references
  WHERE status = 'active'
    AND external_source IS NOT NULL
)
UPDATE competitor_references c
SET status = 'archived', updated_at = CURRENT_TIMESTAMP
FROM ranked r
WHERE c.id = r.id
  AND r.duplicate_rank > 1;

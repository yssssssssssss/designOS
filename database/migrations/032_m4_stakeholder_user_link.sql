-- M4 Phase 2: Link business_stakeholders to login users
-- Enables "who is this stakeholder logged in as?" lookup for permission expansion

ALTER TABLE business_stakeholders
  ADD COLUMN IF NOT EXISTS linked_user_id UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_stakeholders_linked_user
  ON business_stakeholders(linked_user_id);

-- M4 Phase 3: originator_stakeholder_id — decouple "who is the business requester" from login user
-- Allows a designer to submit a requirement on behalf of a business stakeholder

ALTER TABLE requirements
  ADD COLUMN IF NOT EXISTS originator_stakeholder_id UUID REFERENCES business_stakeholders(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_requirements_originator_stakeholder
  ON requirements(originator_stakeholder_id);

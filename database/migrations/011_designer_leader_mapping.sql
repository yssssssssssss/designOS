ALTER TABLE users
  ADD COLUMN IF NOT EXISTS design_leader_id UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_users_design_leader ON users(design_leader_id);

UPDATE users d
SET design_leader_id = l.id
FROM users l
WHERE d.role = 'designer'
  AND d.design_leader_id IS NULL
  AND l.username = 'leader1'
  AND l.role = 'design_leader';

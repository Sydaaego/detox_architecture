CREATE TABLE IF NOT EXISTS pilot.turns (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL CHECK (status IN ('pending','complete','failed')),
  sealed text,
  cost numeric(14,8),
  CHECK ((status='complete')=(sealed IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS turns_owner ON pilot.turns(user_id,started_at);
GRANT SELECT, INSERT, UPDATE(status,sealed,cost) ON pilot.turns TO hiling_web;

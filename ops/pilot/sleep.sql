CREATE TABLE IF NOT EXISTS pilot.sleep_nights (
  id uuid NOT NULL UNIQUE,
  user_id uuid REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  wake_day date NOT NULL,
  sealed text NOT NULL,
  PRIMARY KEY (user_id, wake_day)
);
GRANT SELECT, INSERT, UPDATE (sealed) ON pilot.sleep_nights TO hiling_web;

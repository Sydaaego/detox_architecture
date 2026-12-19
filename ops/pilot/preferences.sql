CREATE TABLE IF NOT EXISTS pilot.preferences (
  user_id uuid REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  version_id uuid REFERENCES health.plan_versions(id) ON DELETE CASCADE,
  sealed text NOT NULL,
  PRIMARY KEY (user_id, version_id)
);
GRANT SELECT, INSERT, UPDATE (sealed) ON pilot.preferences TO hiling_web;
CREATE TABLE IF NOT EXISTS pilot.day_choices (
  user_id uuid NOT NULL REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES health.plan_versions(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7),
  id uuid NOT NULL UNIQUE,
  sealed text NOT NULL,
  PRIMARY KEY (user_id,version_id,weekday)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot.day_choices TO hiling_web;

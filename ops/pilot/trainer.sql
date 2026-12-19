CREATE TABLE IF NOT EXISTS pilot.trainer_roles (
  user_id uuid PRIMARY KEY REFERENCES pilot.passwords(user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pilot.trainer_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trainer_id uuid NOT NULL REFERENCES pilot.trainer_roles(user_id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  revoked_at timestamptz,
  CHECK (trainer_id <> member_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS trainer_one_active
  ON pilot.trainer_links(member_id) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS pilot.trainer_proposals (
  id uuid PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES pilot.trainer_links(id) ON DELETE CASCADE,
  base_id uuid NOT NULL REFERENCES health.plan_versions(id) ON DELETE CASCADE,
  sealed text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','rejected','superseded')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS trainer_one_pending
  ON pilot.trainer_proposals(link_id) WHERE state='pending';
CREATE TABLE IF NOT EXISTS pilot.trainer_messages (
  id uuid PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES pilot.trainer_links(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  sealed text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trainer_messages_link ON pilot.trainer_messages(link_id,created_at);
GRANT SELECT ON pilot.trainer_roles TO hiling_web;
GRANT SELECT, UPDATE (revoked_at) ON pilot.trainer_links TO hiling_web;
GRANT SELECT, INSERT, UPDATE (state) ON pilot.trainer_proposals TO hiling_web;
GRANT SELECT, INSERT ON pilot.trainer_messages TO hiling_web;
CREATE TABLE IF NOT EXISTS pilot.trainer_codes (
  digest text PRIMARY KEY,
  trainer_id uuid NOT NULL REFERENCES pilot.trainer_roles(user_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
GRANT SELECT, INSERT, UPDATE (used_at) ON pilot.trainer_codes TO hiling_web;
GRANT INSERT ON pilot.trainer_links TO hiling_web;

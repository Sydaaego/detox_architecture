-- Isolated pilot only. Never store original filenames.
CREATE TABLE IF NOT EXISTS pilot.lab_files (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 5),
  mime text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png')),
  digest bytea NOT NULL CHECK (octet_length(digest)=32),
  wrapped text NOT NULL,
  payload bytea NOT NULL CHECK (octet_length(payload) BETWEEN 29 AND 10485788),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(user_id, slot),
  UNIQUE(user_id, digest)
);
REVOKE ALL ON pilot.lab_files FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON pilot.lab_files TO hiling_web;

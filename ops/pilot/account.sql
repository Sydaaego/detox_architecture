-- Apply only to the isolated pilot database after deploy/grants.sql.
BEGIN;
CREATE SCHEMA IF NOT EXISTS pilot;
CREATE TABLE IF NOT EXISTS pilot.passwords (
  user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  salt bytea NOT NULL CHECK(octet_length(salt) = 16),
  verifier bytea NOT NULL CHECK(octet_length(verifier) = 32),
  algorithm text NOT NULL DEFAULT 'argon2id-32768-3-1' CHECK(algorithm = 'argon2id-32768-3-1')
);
ALTER TABLE pilot.passwords ADD COLUMN IF NOT EXISTS sealed_name text;
REVOKE ALL ON SCHEMA pilot FROM PUBLIC;
REVOKE ALL ON pilot.passwords FROM PUBLIC;
GRANT USAGE ON SCHEMA pilot TO hiling_web;
GRANT SELECT, INSERT ON pilot.passwords TO hiling_web;
COMMIT;
GRANT UPDATE (sealed_name) ON pilot.passwords TO hiling_web;

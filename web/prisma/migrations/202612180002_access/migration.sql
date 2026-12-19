BEGIN;
CREATE TABLE identity.beta_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot smallint NOT NULL CHECK(slot BETWEEN 1 AND 5),
  token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64),
  issued_at timestamptz NOT NULL DEFAULT now(),
  claim_before timestamptz NOT NULL DEFAULT now() + interval '168 hours',
  user_id uuid REFERENCES identity.users(id) ON DELETE CASCADE,
  claimed_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  CHECK (claim_before>issued_at),
  CHECK ((claimed_at IS NULL AND expires_at IS NULL AND user_id IS NULL) OR
    (claimed_at IS NOT NULL AND expires_at IS NOT NULL AND user_id IS NOT NULL
    AND claimed_at<claim_before AND expires_at=claimed_at + interval '168 hours'))
);
CREATE UNIQUE INDEX beta_seat ON identity.beta_invites(slot) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX beta_member ON identity.beta_invites(user_id) WHERE revoked_at IS NULL;

CREATE TABLE identity.otp (
  id uuid PRIMARY KEY, client_hash text NOT NULL, contact_hash text NOT NULL,
  purpose text NOT NULL, code_hash text NOT NULL, invite_id uuid REFERENCES identity.beta_invites(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  delivered boolean NOT NULL DEFAULT false, consumed_at timestamptz
);
CREATE UNIQUE INDEX one_attempt ON identity.otp(client_hash) WHERE consumed_at IS NULL;
CREATE INDEX otp_phone ON identity.otp(contact_hash, created_at);
CREATE TABLE identity.quota (
  bucket text PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(), used integer NOT NULL CHECK(used>0)
);

CREATE TABLE identity.documents (
  purpose text PRIMARY KEY CHECK(purpose IN ('terms','health','marketing')),
  version text NOT NULL, body text NOT NULL CHECK(length(body)>0),
  digest text NOT NULL CHECK(digest=encode(sha256(convert_to(body,'UTF8')),'hex')),
  published_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE activity.habits
  ADD COLUMN target integer NOT NULL DEFAULT 1 CHECK (target > 0);

ALTER TABLE activity.habit_checks
  ADD COLUMN occurred_at timestamptz NOT NULL,
  ADD COLUMN zone text NOT NULL CHECK (btrim(zone) <> ''),
  ADD COLUMN version_id uuid NOT NULL,
  ADD FOREIGN KEY (version_id,user_id) REFERENCES health.plan_versions(id,user_id) ON DELETE CASCADE,
  ADD UNIQUE (id,user_id),
  ADD CHECK (value IS NOT NULL AND value >= 0 AND value = trunc(value));

CREATE TABLE activity.check_receipts (
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  check_id uuid NOT NULL,
  digest text NOT NULL CHECK (length(digest)=64),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id),
  FOREIGN KEY (check_id,user_id) REFERENCES activity.habit_checks(id,user_id) ON DELETE CASCADE
);

CREATE TABLE activity.favorites (
  user_id uuid REFERENCES identity.users(id) ON DELETE CASCADE,
  product_id uuid REFERENCES catalog.products(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,product_id)
);
COMMIT;

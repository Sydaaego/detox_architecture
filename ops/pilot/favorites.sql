-- The unreviewed demonstration inventory is deliberately isolated from published products.
CREATE TABLE IF NOT EXISTS pilot.shop_favorites (
  user_id uuid REFERENCES pilot.passwords(user_id) ON DELETE CASCADE,
  product text NOT NULL CHECK (product ~ '^p([1-9]|1[0-2])$'),
  PRIMARY KEY (user_id, product)
);
GRANT SELECT, INSERT, DELETE ON pilot.shop_favorites TO hiling_web;

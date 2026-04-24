-- Retention loop infrastructure: watchlists and delivery audit log.
-- Safe to run multiple times.

CREATE TABLE IF NOT EXISTS user_watchlists (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL,
  item_type VARCHAR(32) NOT NULL,
  item_value VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_user_watchlists_user_id ON user_watchlists (user_id);
CREATE INDEX IF NOT EXISTS ix_user_watchlists_item ON user_watchlists (item_type, item_value);

CREATE TABLE IF NOT EXISTS retention_delivery_log (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL,
  delivery_type VARCHAR(64) NOT NULL,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS ix_retention_delivery_user_time
  ON retention_delivery_log (user_id, delivered_at DESC);
CREATE INDEX IF NOT EXISTS ix_retention_delivery_type_time
  ON retention_delivery_log (delivery_type, delivered_at DESC);

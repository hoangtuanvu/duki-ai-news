-- Relevance event log for ranking behavior signals.
-- Safe to run multiple times.

CREATE TABLE IF NOT EXISTS user_relevance_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL,
  article_id UUID NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  event_value DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_user_relevance_events_user_time
  ON user_relevance_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_user_relevance_events_article_time
  ON user_relevance_events (article_id, created_at DESC);

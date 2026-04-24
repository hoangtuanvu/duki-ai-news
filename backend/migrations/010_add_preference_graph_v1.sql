-- Preference Graph v1 columns for user personalization.
-- Safe to run multiple times.

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS objective VARCHAR(64);

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS preferred_depth VARCHAR(32);

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS trust_sensitivity DOUBLE PRECISION DEFAULT 0.5;

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS reading_time_budget INTEGER DEFAULT 5;

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS preferred_topics_v2 JSONB DEFAULT '[]'::jsonb;

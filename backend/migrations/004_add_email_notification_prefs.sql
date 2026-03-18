-- Migration 004: Add email notification preference columns to user_preferences
-- Run once on production: psql $DATABASE_URL -f migrations/004_add_email_notification_prefs.sql

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS email_digest_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS email_digest_hour          INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS email_breaking_news_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_streak_alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS email_weekly_report_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- Validate hour is in valid range (0-23)
ALTER TABLE user_preferences
  ADD CONSTRAINT IF NOT EXISTS chk_email_digest_hour CHECK (email_digest_hour >= 0 AND email_digest_hour <= 23);

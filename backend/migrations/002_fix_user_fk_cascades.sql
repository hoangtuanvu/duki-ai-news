-- Migration 002: Fix ON DELETE CASCADE on all user_id FKs
-- Run once against existing databases to match the updated SQLAlchemy models.
-- Safe to run multiple times (uses IF EXISTS / constraint checks).

-- analysis_jobs
ALTER TABLE analysis_jobs DROP CONSTRAINT IF EXISTS analysis_jobs_user_id_fkey;
ALTER TABLE analysis_jobs ADD CONSTRAINT analysis_jobs_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- generation_jobs (user_id)
ALTER TABLE generation_jobs DROP CONSTRAINT IF EXISTS generation_jobs_user_id_fkey;
ALTER TABLE generation_jobs ADD CONSTRAINT generation_jobs_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- bookmarks
ALTER TABLE bookmarks DROP CONSTRAINT IF EXISTS bookmarks_user_id_fkey;
ALTER TABLE bookmarks ADD CONSTRAINT bookmarks_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- user_article_seen
ALTER TABLE user_article_seen DROP CONSTRAINT IF EXISTS user_article_seen_user_id_fkey;
ALTER TABLE user_article_seen ADD CONSTRAINT user_article_seen_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- reading_streaks
ALTER TABLE reading_streaks DROP CONSTRAINT IF EXISTS reading_streaks_user_id_fkey;
ALTER TABLE reading_streaks ADD CONSTRAINT reading_streaks_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- user_preferences
ALTER TABLE user_preferences DROP CONSTRAINT IF EXISTS user_preferences_user_id_fkey;
ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- user_source_subscriptions
ALTER TABLE user_source_subscriptions DROP CONSTRAINT IF EXISTS user_source_subscriptions_user_id_fkey;
ALTER TABLE user_source_subscriptions ADD CONSTRAINT user_source_subscriptions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

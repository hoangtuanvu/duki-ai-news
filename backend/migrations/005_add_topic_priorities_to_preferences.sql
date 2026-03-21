-- Add per-topic priority controls for personalized ranking (1=low, 2=medium, 3=high)
ALTER TABLE user_preferences
ADD COLUMN IF NOT EXISTS topic_priorities JSONB DEFAULT '{}'::jsonb;

UPDATE user_preferences
SET topic_priorities = '{}'::jsonb
WHERE topic_priorities IS NULL;

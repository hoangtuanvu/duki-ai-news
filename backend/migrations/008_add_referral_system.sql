-- Migration 008: Add referral system fields to users
-- Part of product strategy Section 7 Growth: PLG viral loops (invite/referral)

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS referral_code VARCHAR(20) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS referred_by_id UUID DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS referral_count INTEGER NOT NULL DEFAULT 0;

-- Ensure uniqueness for referral codes
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes WHERE tablename='users' AND indexname='ix_users_referral_code'
    ) THEN
        CREATE UNIQUE INDEX ix_users_referral_code ON users(referral_code) WHERE referral_code IS NOT NULL;
    END IF;
END $$;

-- Backfill referral codes for existing users (8-character alphanumeric)
UPDATE users
SET referral_code = UPPER(SUBSTRING(MD5(id::TEXT || 'duki_ref_salt') FROM 1 FOR 8))
WHERE referral_code IS NULL;

-- Migration 003: Add language column to analysis_jobs
-- Stores the user's selected language so retries honour the original language preference.
-- Safe to run multiple times (uses IF NOT EXISTS).

ALTER TABLE analysis_jobs
    ADD COLUMN IF NOT EXISTS language VARCHAR(10) NOT NULL DEFAULT 'en';

-- Migration 006: Add 'removed' value to articlestatus enum
-- The Python model has REMOVED = "removed" but the PostgreSQL enum was created
-- before this value was added, causing InvalidTextRepresentationError at runtime.
-- ALTER TYPE ... ADD VALUE is safe to run multiple times with IF NOT EXISTS.
ALTER TYPE articlestatus ADD VALUE IF NOT EXISTS 'removed';

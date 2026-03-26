-- Migration 007: Add political_lean and ownership_type to sources
-- Part of product strategy: Source Trust Extended dimension (Section 8 Capabilities)
-- Adds editorial provenance fields for political bias and ownership transparency.

ALTER TABLE sources
    ADD COLUMN IF NOT EXISTS political_lean VARCHAR(20) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS ownership_type VARCHAR(20) DEFAULT NULL;

-- Valid values for political_lean: left, center-left, center, center-right, right, unknown
-- Valid values for ownership_type: independent, corporate, state-funded, nonprofit, unknown

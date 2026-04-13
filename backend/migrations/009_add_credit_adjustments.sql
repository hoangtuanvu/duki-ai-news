-- 009_add_credit_adjustments.sql
-- Audit trail for admin credit add/adjust/set operations.

CREATE TABLE IF NOT EXISTS credit_adjustments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL,
    admin_user_id UUID NOT NULL,
    operation VARCHAR(16) NOT NULL,
    amount_delta INTEGER NOT NULL,
    balance_before INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_credit_adjustments_user_created_at
    ON credit_adjustments (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_credit_adjustments_admin_created_at
    ON credit_adjustments (admin_user_id, created_at DESC);

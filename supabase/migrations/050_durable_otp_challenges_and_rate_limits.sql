-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 050: DURABLE OTP CHALLENGES & PURPOSE-SCOPED RATE LIMITS
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS admin_otp_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(30) NOT NULL,
    purpose VARCHAR(50) NOT NULL DEFAULT 'ADMIN_LOGIN',
    otp_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    used_at TIMESTAMPTZ,
    ip_address VARCHAR(50),
    verified_invitation_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_otp_challenges_lookup
    ON admin_otp_challenges (phone, purpose, is_used, expires_at DESC);

CREATE TABLE IF NOT EXISTS customer_otp_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(30) NOT NULL,
    purpose VARCHAR(50) NOT NULL DEFAULT 'CUSTOMER_AUTH',
    otp_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    used_at TIMESTAMPTZ,
    ip_address VARCHAR(50),
    verified_invitation_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_otp_challenges_lookup
    ON customer_otp_challenges (phone, purpose, is_used, expires_at DESC);

ALTER TABLE otp_rate_limits DROP CONSTRAINT IF EXISTS otp_rate_limits_pkey;
ALTER TABLE otp_rate_limits ADD PRIMARY KEY (phone, purpose);

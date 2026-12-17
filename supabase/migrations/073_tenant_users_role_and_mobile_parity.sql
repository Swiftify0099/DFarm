-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 073: TENANT USERS ROLE & MOBILE COLUMN PARITY (ADDITIVE SHARED)
-- ==============================================================================
-- Target: SHARED
-- Purpose: Ensures both control-plane and tenant databases carry users.user_role,
-- mobile_number, normalized_mobile_number, activated_at and organizations
-- activation tracking columns previously present only in 029 (CONTROL_PLANE)
-- and pg-mem test shims. Strictly additive and idempotent.

ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS normalized_mobile_number VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_role VARCHAR(30);
ALTER TABLE users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS primary_admin_activated BOOLEAN DEFAULT FALSE;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;

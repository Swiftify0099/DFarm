-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 082: DAIRY OWN-SHOP FLAG & BUYER AUDIT EVENT EXTENSIONS
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Adds `organizations.has_own_shop BOOLEAN NOT NULL DEFAULT FALSE`.
--    - Safe default `FALSE` for pre-existing dairies (never assumes an
--      existing dairy operates an additional shop).
--    - NEVER restricts, disables, or alters Cow/Buffalo milk sales, retail POS,
--      milk inventory, farmer memberships, billing, or accounting.
-- 2. Widens `customer_buyer_membership_audit_events.chk_buyer_membership_audit_event_type`
--    additively so BUYER_CREATED / BUYER_SUSPENDED / BUYER_REACTIVATED audit
--    events can be recorded alongside all Prompt 1 audit event types.
-- 3. Strictly additive and idempotent; modifies zero historical migrations.
-- ==============================================================================

ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS has_own_shop BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE customer_buyer_membership_audit_events
    DROP CONSTRAINT IF EXISTS chk_buyer_membership_audit_event_type;

ALTER TABLE customer_buyer_membership_audit_events
    ADD CONSTRAINT chk_buyer_membership_audit_event_type CHECK (
        event_type IN (
            'BUYER_MEMBERSHIP_CREATED',
            'BUYER_MEMBERSHIP_DUPLICATE_IGNORED',
            'BUYER_MEMBERSHIP_STATUS_CHANGED',
            'BUYER_MEMBERSHIP_PROFILE_UPDATED',
            'BUYER_MEMBERSHIP_REVOKED',
            'BUYER_CREATED',
            'BUYER_SUSPENDED',
            'BUYER_REACTIVATED'
        )
    );

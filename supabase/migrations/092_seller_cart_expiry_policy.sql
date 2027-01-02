-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 092: PER-SELLER CART AUTO-CLEAR EXPIRY POLICY
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Adds nullable cart_expiry_minutes on buyer_seller_delivery_policies so each
--    seller panel independently configures unplaced cart item expiry:
--      - Dairy Admin (`DAIRY:<orgId>`) governs DAIRY_MILK & DAIRY_STORE items.
--      - Super Admin (`DFARM_STORE`) governs DFarm Central Store items.
-- 2. NULL disables automatic cart clearing (default, fail-safe non-destructive).
-- 3. Bounded to 1..43200 minutes (1 minute to 30 days) via CHECK constraint.
-- 4. Strictly additive; never alters existing orders, payments, or ledgers.
-- ==============================================================================

ALTER TABLE buyer_seller_delivery_policies
    ADD COLUMN IF NOT EXISTS cart_expiry_minutes INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_bsdp_cart_expiry_minutes'
          AND conrelid = 'buyer_seller_delivery_policies'::regclass
    ) THEN
        ALTER TABLE buyer_seller_delivery_policies
            ADD CONSTRAINT chk_bsdp_cart_expiry_minutes
            CHECK (
                cart_expiry_minutes IS NULL
                OR (cart_expiry_minutes >= 1 AND cart_expiry_minutes <= 43200)
            );
    END IF;
END $$;

-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 090: DAIRY STORE STOCK MOVEMENT IDEMPOTENCY KEY
--                (ADDITIVE TENANT OPERATIONAL)
-- TARGET: TENANT_OPERATIONAL
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Adds nullable idempotency_key column on dairy_store_stock_movements so
--    legacy/manual movements remain 100% valid.
-- 2. Adds org-scoped unique index uq_dairy_store_mov_org_idemp preventing
--    duplicate STOCK_IN compensation or reservation-release movements across
--    retries, restarts, and concurrent workers.
-- 3. Does not alter existing milk sales, retail POS, feed, or billing tables.
-- ==============================================================================

ALTER TABLE dairy_store_stock_movements
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(160);

-- Standard UNIQUE index permits multiple NULL values for legacy/manual movements
-- while strictly forbidding duplicate non-null idempotency keys per organization.
CREATE UNIQUE INDEX IF NOT EXISTS uq_dairy_store_mov_org_idemp
    ON dairy_store_stock_movements (organization_id, idempotency_key);

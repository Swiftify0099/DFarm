-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 087: CENTRAL STORE CATEGORY IMAGES (ADDITIVE CONTROL PLANE)
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Product categories are owned and managed exclusively by Super Admin inside
--    the central control-plane database (`central_store_categories`).
-- 2. Category images store only object storage keys & integrity metadata
--    (no base64), reusing the exact same signed-token storage pipeline as
--    store product images.
-- 3. Strictly additive and idempotent; modifies zero historical migrations.
-- ==============================================================================

ALTER TABLE central_store_categories
    ADD COLUMN IF NOT EXISTS image_storage_key TEXT,
    ADD COLUMN IF NOT EXISTS image_mime_type VARCHAR(64),
    ADD COLUMN IF NOT EXISTS image_original_name VARCHAR(200),
    ADD COLUMN IF NOT EXISTS image_sha256 VARCHAR(64),
    ADD COLUMN IF NOT EXISTS image_byte_size INTEGER;

-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 051: PLATFORM_OPERATOR ROLE & NULLABLE PLATFORM USER ORGANIZATION
-- ==============================================================================
-- Platform-scoped control-plane accounts (SUPER_ADMIN, PLATFORM_OPERATOR) do not
-- belong to an individual dairy organization and must be persistable directly in
-- PostgreSQL without synthetic organization bindings or constraint violations.

ALTER TABLE users ALTER COLUMN organization_id DROP NOT NULL;

ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_user_role;
ALTER TABLE users ADD CONSTRAINT chk_user_role CHECK (role IN (
    'SUPER_ADMIN', 'PLATFORM_OPERATOR', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN',
    'CENTER_MANAGER', 'SUPERVISOR', 'COLLECTION_OPERATOR', 'ACCOUNTANT',
    'INVENTORY_MANAGER', 'REGISTRATION_OFFICER', 'FARMER_CUSTOMER'
));

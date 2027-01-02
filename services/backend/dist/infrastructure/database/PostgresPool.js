import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newDb } from 'pg-mem';
import { config } from '../../config/env.js';
import { logger } from '../../shared/logger/index.js';
import { isPostgresConnectionError } from '../../shared/errors/postgres-error.js';
const { Pool } = pg;
// Ensure PostgreSQL DATE (type OID 1082) is parsed as string 'YYYY-MM-DD' without local timezone skew
pg.types.setTypeParser(1082, (val) => val);
/**
 * Registers PostgreSQL SQL functions omitted by pg-mem so offline test doubles
 * stay behaviorally aligned with PostgreSQL 17 queries.
 */
export function registerPgMemSqlFunctions(db) {
    const textType = db.public.getType('text');
    db.public.registerFunction({
        name: 'replace',
        args: [textType, textType, textType],
        returns: textType,
        implementation: (str, search, replacement) => {
            if (str == null || search == null || replacement == null)
                return null;
            const src = String(str);
            const needle = String(search);
            if (needle.length === 0)
                return src;
            return src.split(needle).join(String(replacement));
        },
    });
    for (const fnName of ['trim', 'btrim']) {
        db.public.registerFunction({
            name: fnName,
            args: [textType],
            returns: textType,
            implementation: (str) => (str == null ? null : String(str).trim()),
        });
    }
    const intType = db.public.getType('integer');
    db.public.registerFunction({
        name: 'length',
        args: [textType],
        returns: intType,
        implementation: (str) => (str == null ? 0 : String(str).length),
    });
}
export class PostgresDatabase {
    static instance;
    pool;
    memDbInstance = null;
    memDbAdapter = null;
    memDbMutexTail = Promise.resolve();
    isPostgresConnected = null;
    closePromise = null;
    async acquireMemDbMutex() {
        let release;
        const next = new Promise((resolve) => {
            release = resolve;
        });
        const prev = this.memDbMutexTail;
        this.memDbMutexTail = prev.then(() => next);
        await prev;
        return release;
    }
    constructor() {
        const connectionString = config.CENTRAL_DATABASE_URL || config.DATABASE_URL;
        const conn = connectionString || '';
        const isRemote = conn.length > 0 &&
            !conn.includes('127.0.0.1') &&
            !conn.includes('localhost');
        const shouldEnableSsl = config.DATABASE_TLS_MODE === 'disable'
            ? false
            : config.DATABASE_TLS_MODE === 'require' ||
                isRemote ||
                conn.includes('sslmode=require') ||
                conn.includes('supabase.co') ||
                conn.includes('pooler.supabase.com') ||
                conn.includes('neon.tech') ||
                config.NODE_ENV === 'production';
        this.pool = new Pool({
            connectionString,
            max: 15,
            idleTimeoutMillis: config.TENANT_POOL_IDLE_TIMEOUT_MS || 30000,
            connectionTimeoutMillis: config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000,
            ssl: shouldEnableSsl ? { rejectUnauthorized: false } : undefined,
        });
        this.logCentralTargetDiagnostics(connectionString, Boolean(shouldEnableSsl));
        this.pool.on('error', (err) => {
            logger.error({ error: err.message, code: err?.code }, 'Unexpected error on idle PostgreSQL central pool client');
        });
    }
    logCentralTargetDiagnostics(connectionString, sslEnabled) {
        const source = config.CENTRAL_DATABASE_URL ? 'CENTRAL_DATABASE_URL' : 'DATABASE_URL';
        try {
            const parsed = new URL(connectionString);
            const host = parsed.hostname.toLowerCase();
            const hostKind = host === '127.0.0.1' || host === 'localhost'
                ? 'LOCALHOST'
                : host.includes('pooler.')
                    ? 'SUPABASE_POOLER'
                    : host.startsWith('db.')
                        ? 'SUPABASE_DIRECT'
                        : 'REMOTE';
            const meta = {
                source,
                hostKind,
                port: parsed.port || '5432',
                database: parsed.pathname.replace(/^\//, '') || 'postgres',
                sslEnabled,
                tlsMode: config.DATABASE_TLS_MODE,
            };
            if (config.CENTRAL_DATABASE_URL && config.NODE_ENV === 'production') {
                logger.warn(meta, 'Central PostgreSQL pool using CENTRAL_DATABASE_URL override instead of DATABASE_URL');
            }
            else {
                logger.info(meta, 'Central PostgreSQL pool target configured');
            }
            if (hostKind === 'SUPABASE_DIRECT' && config.NODE_ENV === 'production') {
                logger.warn(meta, 'Central PostgreSQL pool targets db.*.supabase.co direct host; verify IPv6/network reachability or prefer Supabase pooler.');
            }
        }
        catch {
            logger.warn({ source }, 'Central PostgreSQL connection string could not be parsed cleanly during initialization');
        }
    }
    static getInstance() {
        if (!PostgresDatabase.instance) {
            PostgresDatabase.instance = new PostgresDatabase();
        }
        return PostgresDatabase.instance;
    }
    async withTimeout(promise, ms = 15000, label = 'Operation') {
        let timer;
        const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        });
        try {
            return await Promise.race([promise, timeoutPromise]);
        }
        finally {
            clearTimeout(timer);
        }
    }
    async checkConnection() {
        try {
            const client = await this.withTimeout(this.pool.connect(), 15000, 'PostgreSQL checkConnection');
            try {
                const res = await client.query('SELECT 1 as alive;');
                this.isPostgresConnected = res.rows.length > 0;
                return this.isPostgresConnected;
            }
            finally {
                client.release();
            }
        }
        catch (err) {
            this.isPostgresConnected = false;
            return false;
        }
    }
    getHealth() {
        const isConnected = this.isPostgresConnected === true;
        return {
            status: isConnected ? 'CONNECTED' : 'DISCONNECTED',
            databaseMode: isConnected || this.isRealPostgresRequired()
                ? 'PHYSICAL_POSTGRES'
                : (this.isTestEnvironment() ? 'TEST_ISOLATED_MEM_DB' : 'PHYSICAL_POSTGRES'),
            poolSize: this.pool.totalCount,
            idleCount: this.pool.idleCount,
            waitingCount: this.pool.waitingCount,
        };
    }
    isRealPostgresRequired() {
        return process.env['REQUIRE_REAL_POSTGRES'] === '1';
    }
    isTestEnvironment() {
        return process.env.NODE_ENV === 'test';
    }
    isInMemoryFallbackAllowed() {
        return !this.isRealPostgresRequired() && (this.isTestEnvironment() || config.NODE_ENV === 'development');
    }
    /**
     * Explicit In-Memory Test Double: Allowed in unit tests and development fallback
     * when physical PostgreSQL cluster is unreachable.
     * STRICTLY prohibited in production server runtime and when REQUIRE_REAL_POSTGRES=1.
     */
    getOrCreateTestMemDb() {
        if (this.isRealPostgresRequired()) {
            throw new Error('CRITICAL: In-memory pg-mem database is strictly prohibited when REQUIRE_REAL_POSTGRES=1. Real PostgreSQL cluster connection required.');
        }
        if (!this.isTestEnvironment() && config.NODE_ENV !== 'development') {
            throw new Error('CRITICAL: In-memory pg-mem database is strictly prohibited in production runtime environments. Real PostgreSQL cluster connection required.');
        }
        if (this.memDbAdapter)
            return this.memDbAdapter;
        logger.warn('Initializing isolated in-memory test double for unit test execution...');
        const db = newDb();
        const floatType = db.public.getType('float');
        const intType = db.public.getType('integer');
        db.public.registerFunction({
            name: 'gen_random_uuid',
            impure: true,
            implementation: () => crypto.randomUUID(),
        });
        registerPgMemSqlFunctions(db);
        db.public.registerFunction({
            name: 'decode',
            args: [db.public.getType('text'), db.public.getType('text')],
            returns: db.public.getType('bytea'),
            implementation: (str, format) => Buffer.from(str, format === 'base64' ? 'base64' : 'hex'),
        });
        db.public.registerFunction({
            name: 'encode',
            args: [db.public.getType('bytea'), db.public.getType('text')],
            returns: db.public.getType('text'),
            implementation: (data, format) => {
                if (!data)
                    return '';
                const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
                return buf.toString(format === 'base64' ? 'base64' : 'hex');
            },
        });
        db.public.registerFunction({
            name: 'to_char',
            args: [db.public.getType('timestamp'), db.public.getType('text')],
            returns: db.public.getType('text'),
            implementation: (date, format) => {
                if (!date)
                    return '';
                const d = date instanceof Date ? date : new Date(date);
                if (format === 'YYYY-MM')
                    return d.toISOString().substring(0, 7);
                if (format === 'YYYYMMDD')
                    return d.toISOString().substring(0, 10).replace(/-/g, '');
                return d.toISOString();
            },
        });
        db.public.registerFunction({
            name: 'to_char',
            args: [db.public.getType('date'), db.public.getType('text')],
            returns: db.public.getType('text'),
            implementation: (date, format) => {
                if (!date)
                    return '';
                const d = date instanceof Date ? date : new Date(date);
                if (format === 'YYYY-MM')
                    return d.toISOString().substring(0, 7);
                if (format === 'YYYYMMDD')
                    return d.toISOString().substring(0, 10).replace(/-/g, '');
                return d.toISOString();
            },
        });
        db.public.registerFunction({
            name: 'length',
            args: [db.public.getType('text')],
            returns: intType,
            implementation: (str) => (str ? String(str).length : 0),
        });
        db.public.registerFunction({
            name: 'radians',
            args: [floatType],
            returns: floatType,
            implementation: (v) => (Number(v) * Math.PI) / 180,
        });
        db.public.registerFunction({
            name: 'to_char',
            args: [db.public.getType('timestamp'), db.public.getType('text')],
            returns: db.public.getType('text'),
            implementation: (date, format) => {
                if (!date)
                    return '';
                const d = date instanceof Date ? date : new Date(date);
                if (format === 'YYYY-MM')
                    return d.toISOString().substring(0, 7);
                if (format === 'YYYYMMDD')
                    return d.toISOString().substring(0, 10).replace(/-/g, '');
                return d.toISOString();
            },
        });
        db.public.registerFunction({
            name: 'to_char',
            args: [db.public.getType('date'), db.public.getType('text')],
            returns: db.public.getType('text'),
            implementation: (date, format) => {
                if (!date)
                    return '';
                const d = date instanceof Date ? date : new Date(date);
                if (format === 'YYYY-MM')
                    return d.toISOString().substring(0, 7);
                if (format === 'YYYYMMDD')
                    return d.toISOString().substring(0, 10).replace(/-/g, '');
                return d.toISOString();
            },
        });
        db.public.registerFunction({
            name: 'length',
            args: [db.public.getType('text')],
            returns: intType,
            implementation: (str) => (str ? String(str).length : 0),
        });
        db.public.registerFunction({
            name: 'radians',
            args: [intType],
            returns: floatType,
            implementation: (v) => (Number(v) * Math.PI) / 180,
        });
        db.public.registerFunction({
            name: 'sin',
            args: [floatType],
            returns: floatType,
            implementation: (v) => Math.sin(Number(v)),
        });
        db.public.registerFunction({
            name: 'sin',
            args: [intType],
            returns: floatType,
            implementation: (v) => Math.sin(Number(v)),
        });
        db.public.registerFunction({
            name: 'cos',
            args: [floatType],
            returns: floatType,
            implementation: (v) => Math.cos(Number(v)),
        });
        db.public.registerFunction({
            name: 'cos',
            args: [intType],
            returns: floatType,
            implementation: (v) => Math.cos(Number(v)),
        });
        db.public.registerFunction({
            name: 'asin',
            args: [floatType],
            returns: floatType,
            implementation: (v) => Math.asin(Number(v)),
        });
        db.public.registerFunction({
            name: 'acos',
            args: [floatType],
            returns: floatType,
            implementation: (v) => Math.acos(Math.max(-1, Math.min(1, Number(v)))),
        });
        db.public.registerFunction({
            name: 'sqrt',
            args: [floatType],
            returns: floatType,
            implementation: (v) => Math.sqrt(Number(v)),
        });
        db.public.registerFunction({
            name: 'power',
            args: [floatType, floatType],
            returns: floatType,
            implementation: (v, exp) => Math.pow(Number(v), Number(exp)),
        });
        db.registerExtension('pgcrypto', (schema) => {
            schema.registerFunction({
                name: 'gen_random_uuid',
                impure: true,
                returns: db.public.getType('uuid'),
                implementation: () => crypto.randomUUID(),
            });
        });
        db.public.none('CREATE EXTENSION IF NOT EXISTS "pgcrypto";');
        // Run core schema files for isolated unit tests
        const testMigrationFiles = [
            '002_organizations_and_centers.sql',
            '003_user_identity_foundation.sql',
            '004_customer_identity.sql',
            '005_face_and_rfid.sql',
            '006_customer_identification_audit.sql',
            '007_rate_management.sql',
            '008_collection_sessions_and_transactions.sql',
            '009_customer_ledger.sql',
            '010_devices_sync_and_audit.sql',
            '012_sync_engine_enhancements.sql',
            '014_feed_inventory_procurement_and_sales.sql',
            '020_automated_monthly_billing_and_settlements.sql',
            '021_customer_payouts_batches_and_reconciliation.sql',
            '022_customer_notifications.sql',
            '027_kiosk_shift_sessions_and_sface128_seed.sql',
            '028_dairy_location_coordinates_and_address.sql',
            '029_dairy_admin_activation_tokens.sql',
            '031_dairy_database_mappings.sql',
            '032_central_super_admin_features.sql',
            '033_central_platform_policies_and_support.sql',
            '037_multi_dairy_customer_identity_and_membership.sql',
            '038_platform_federation_database_mapping.sql',
            '039_milk_collections_organization_idempotency.sql',
            '040_device_auth_challenges.sql',
            '041_dairy_admin_realtime_and_station_monitoring.sql',
            '042_union_bank_farmer_payout_and_settlement_system.sql',
            '043_distributed_sse_tickets_and_retention.sql',
            '044_revoked_tokens_durable_revocation.sql',
            '045_kiosk_shift_session_concurrency_and_ownership.sql',
            '050_durable_otp_challenges_and_rate_limits.sql',
            '051_platform_operator_role_and_nullable_org.sql',
            '052_amc_policy_and_entitlement_rules.sql',
            '053_staff_granular_permissions_and_audit.sql',
            '054_offline_customers_provisional_and_rfid_debit.sql',
            '055_snf_formula_provenance_and_timestamps.sql',
            '056_feed_accounting_supplier_payments_cash_ledger.sql',
            '057_provisional_approval_and_reporting_indexes.sql',
            '058_dairy_measurement_and_shift_config.sql',
            '059_rates_collections_billing_payout_pnl.sql',
            '060_payment_bill_allocations_and_bank_export_statuses.sql',
            '061_automatic_shift_windows.sql',
            '062_advances_lifecycle_and_tenant_hardening.sql',
            '063_retail_milk_sales_and_bulk_dispatch.sql',
            '064_annual_bonus_and_incentives.sql',
            '065_dairy_support_helpdesk_and_bill_reversals.sql',
            '066_advances_sp_sync_and_bill_reversal_hardening.sql',
            '067_advances_security_rpc_lockdown.sql',
            '068_retail_milk_sales_and_bulk_dispatch.sql',
            '069_unified_identity_and_personal_devices.sql',
            '070_annual_bonus_and_incentives.sql',
            '071_dairy_support_helpdesk.sql',
            '079_rate_chart_ocr_jobs.sql',
            '081_milk_buyer_identity_and_memberships.sql',
            '082_dairy_has_own_shop_and_buyer_audit.sql',
            '084_central_store_products.sql',
            '085_buyer_delivery_addresses.sql',
            '086_buyer_orders_payments_subscriptions.sql',
            '087_central_store_category_images.sql',
            '088_canonical_billing_and_advance_installments.sql',
            '089_buyer_stock_compensation_and_movement_idempotency.sql',
            '091_scheduler_job_leases.sql',
            '092_seller_cart_expiry_policy.sql',
        ];
        const possibleDirs = [
            path.resolve(process.cwd(), 'supabase/migrations'),
            path.resolve(process.cwd(), '../supabase/migrations'),
            path.resolve(process.cwd(), '../../supabase/migrations'),
        ];
        let migrationsDir = '';
        for (const d of possibleDirs) {
            if (fs.existsSync(d)) {
                migrationsDir = d;
                break;
            }
        }
        if (migrationsDir) {
            for (const file of testMigrationFiles) {
                const filePath = path.join(migrationsDir, file);
                if (!fs.existsSync(filePath))
                    continue;
                const raw = fs.readFileSync(filePath, 'utf-8');
                let clean = raw.replace(/--.*$/gm, '');
                if (file === '004_customer_identity.sql') {
                    clean = clean.replace(/bank_account_number\s+VARCHAR\s*\(\s*50\s*\)/gi, 'bank_account_number TEXT');
                }
                if (file === '069_unified_identity_and_personal_devices.sql') {
                    // pg-mem's query planner mistakenly picks partial unique indexes on `(person_id)` for queries
                    // without `slot = 'PRIMARY'`, hiding SECONDARY rows; omit them in pg-mem while real PostgreSQL keeps 069 intact.
                    clean = clean.replace(/CREATE\s+UNIQUE\s+INDEX[\s\S]*?;/gi, '');
                }
                if (file === '070_annual_bonus_and_incentives.sql') {
                    for (const ddl of [
                        'ALTER TABLE dairy_centers ADD CONSTRAINT uq_dairy_centers_org_id UNIQUE (organization_id, id);',
                        'ALTER TABLE customers ADD CONSTRAINT uq_customers_org_id UNIQUE (organization_id, id);',
                        'ALTER TABLE ledger_transactions ADD CONSTRAINT uq_ledger_transactions_org_id UNIQUE (organization_id, id);',
                        'ALTER TABLE annual_bonus_schemes ADD CONSTRAINT uq_bonus_schemes_org_id UNIQUE (organization_id, id);',
                    ]) {
                        try {
                            db.public.none(ddl);
                        }
                        catch { }
                    }
                }
                if (file === '071_dairy_support_helpdesk.sql') {
                    for (const ddl of [
                        'ALTER TABLE dairy_centers ADD CONSTRAINT uq_dairy_centers_org_id UNIQUE (organization_id, id);',
                        'ALTER TABLE customers ADD CONSTRAINT uq_customers_org_id UNIQUE (organization_id, id);',
                        'ALTER TABLE dairy_support_tickets ADD CONSTRAINT uq_support_ticket_org_id UNIQUE (organization_id, id);',
                        'ALTER TABLE dairy_support_ticket_comments ADD CONSTRAINT uq_support_comment_org_id UNIQUE (organization_id, id);',
                    ]) {
                        try {
                            db.public.none(ddl);
                        }
                        catch { }
                    }
                }
                clean = clean.replace(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION[\s\S]*?\$\$(?:[\s\S]*?LANGUAGE\s+[a-zA-Z0-9_]+)?\s*;/gi, '');
                clean = clean.replace(/DO\s+\$\$[\s\S]*?\$\$\s*;/gi, '');
                if (file.includes('028') || file.includes('location')) {
                    clean = clean.replace(/CHECK\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/gi, '');
                }
                const stmts = clean.split(';').map((s) => s.trim()).filter((s) => s.length > 0);
                for (const stmt of stmts) {
                    if (/^CREATE\s+TRIGGER/i.test(stmt) ||
                        /^ALTER\s+TABLE\s+.*ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(stmt) ||
                        /^CREATE\s+POLICY/i.test(stmt) ||
                        /^DROP\s+POLICY/i.test(stmt) ||
                        /^GRANT\s+/i.test(stmt) ||
                        /^REVOKE\s+/i.test(stmt) ||
                        /^CREATE\s+OR\s+REPLACE\s+FUNCTION/i.test(stmt) ||
                        /^DO\s+/i.test(stmt)) {
                        continue;
                    }
                    try {
                        db.public.none(stmt);
                    }
                    catch {
                        // Ignored minor unsupported pg-mem DDL constructs in unit tests
                    }
                }
            }
        }
        // Test seed fixtures strictly for isolated automated test runner
        const dairyAId = '00000000-0000-0000-0000-000000000001';
        const centerAId = '00000000-0000-0000-0000-000000000002';
        const operatorAId = '00000000-0000-0000-0000-000000000011';
        const alterStmts = [
            'ALTER TABLE customers ADD COLUMN IF NOT EXISTS global_customer_id text;',
            'ALTER TABLE customers ADD COLUMN IF NOT EXISTS bank_account_mask VARCHAR(30);',
            'ALTER TABLE customers ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(20);',
            'ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(20);',
            'ALTER TABLE users ADD COLUMN IF NOT EXISTS normalized_mobile_number VARCHAR(20);',
            'ALTER TABLE users ADD COLUMN IF NOT EXISTS user_role VARCHAR(30);',
            'ALTER TABLE users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;',
            'ALTER TABLE devices ADD COLUMN IF NOT EXISTS offline_auth_policy_approved BOOLEAN NOT NULL DEFAULT FALSE;',
            'ALTER TABLE devices ADD COLUMN IF NOT EXISTS approved_max_offline_hours INT DEFAULT NULL;',
            'ALTER TABLE center_settings ADD COLUMN IF NOT EXISTS offline_auth_policy_approved BOOLEAN NOT NULL DEFAULT FALSE;',
            'ALTER TABLE center_settings ADD COLUMN IF NOT EXISTS approved_max_offline_hours INT DEFAULT NULL;',
            "ALTER TABLE center_settings ADD COLUMN IF NOT EXISTS limits_status VARCHAR(50) DEFAULT 'PENDING_OWNER_APPROVAL';",
            "ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'DRAFT';",
            "ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS pricing_unit VARCHAR(20) NOT NULL DEFAULT 'PER_KG';",
            "ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS pricing_unit VARCHAR(20) NOT NULL DEFAULT 'PER_KG';",
            "ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS volume_liters NUMERIC(6,2);",
            "ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS volume_unit VARCHAR(10) DEFAULT 'LITERS';",
            "ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS published_by UUID;",
            "ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;",
            "ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS model_artifact_checksum VARCHAR(64) DEFAULT '2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a';",
            "ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS preprocessing_version VARCHAR(50) DEFAULT 'opencv-yunet-120x120-sface';",
            "ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS model_license VARCHAR(50) DEFAULT 'Apache-2.0';",
            "ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS calibration_status VARCHAR(50) DEFAULT 'CALIBRATED_PRODUCTION_v1';",
            'ALTER TABLE organizations ADD COLUMN IF NOT EXISTS bank_debit_account_encrypted TEXT;',
            'ALTER TABLE organizations ADD COLUMN IF NOT EXISTS bank_debit_account_mask VARCHAR(30);',
            'ALTER TABLE payment_adjustments ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);',
            'ALTER TABLE bank_submissions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);',
        ];
        for (const stmt of alterStmts) {
            try {
                db.public.none(stmt);
            }
            catch { }
        }
        try {
            const hasSface = db.public.one("SELECT COUNT(*)::int AS c FROM face_model_versions WHERE model_version = 'sface_int8_2021dec';");
            if (Number(hasSface?.c || 0) === 0) {
                db.public.none(`
          INSERT INTO face_model_versions (
            model_name, model_version, embedding_dimension, similarity_metric,
            recommended_threshold, model_artifact_checksum, preprocessing_version,
            model_license, is_active, calibration_status
          ) VALUES (
            'OpenCV-SFace-INT8', 'sface_int8_2021dec', 128, 'COSINE',
            0.363, '2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a', 'opencv-yunet-120x120-sface',
            'Apache-2.0', TRUE, 'CALIBRATED_PRODUCTION_v1'
          );
        `);
            }
        }
        catch { }
        try {
            db.public.none('DROP TABLE IF EXISTS otp_rate_limits CASCADE;');
        }
        catch { }
        try {
            db.public.none('DROP INDEX IF EXISTS otp_rate_limits_pkey;');
        }
        catch { }
        try {
            db.public.none('DROP INDEX IF EXISTS idx_otp_rate_limits_last_req;');
        }
        catch { }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS otp_rate_limits (
          phone VARCHAR(30) NOT NULL,
          purpose VARCHAR(50) NOT NULL,
          last_requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          request_count INTEGER NOT NULL DEFAULT 1,
          ip_address VARCHAR(50),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT pk_otp_rate_limits_composite PRIMARY KEY (phone, purpose)
        );
      `);
        }
        catch { }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS admin_otp_challenges (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          phone VARCHAR(30) NOT NULL,
          purpose VARCHAR(50) NOT NULL DEFAULT 'ADMIN_LOGIN',
          otp_hash VARCHAR(128) NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          is_used BOOLEAN NOT NULL DEFAULT FALSE,
          used_at TIMESTAMPTZ,
          ip_address VARCHAR(50),
          verified_invitation_id UUID,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
        }
        catch { }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS customer_otp_challenges (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          phone VARCHAR(30) NOT NULL,
          purpose VARCHAR(50) NOT NULL DEFAULT 'CUSTOMER_AUTH',
          otp_hash VARCHAR(128) NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          is_used BOOLEAN NOT NULL DEFAULT FALSE,
          used_at TIMESTAMPTZ,
          ip_address VARCHAR(50),
          verified_invitation_id UUID,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
        }
        catch { }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS customer_tenant_lookup (
          customer_id UUID PRIMARY KEY,
          organization_id UUID NOT NULL,
          normalized_mobile_number VARCHAR(30),
          registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
        }
        catch { }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS global_customer_identities (
          id UUID,
          normalized_mobile_number VARCHAR(20),
          phone_verified_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ
        );
      `);
            db.public.none('CREATE UNIQUE INDEX IF NOT EXISTS idx_gci_pk ON global_customer_identities (id);');
            db.public.none('CREATE UNIQUE INDEX IF NOT EXISTS idx_gci_mobile ON global_customer_identities (normalized_mobile_number);');
        }
        catch (err) {
            logger.warn({ err: err.message }, 'Failed to create global_customer_identities in test double');
        }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS customer_dairy_memberships (
          id UUID,
          global_customer_id UUID,
          organization_id UUID,
          tenant_customer_id UUID,
          farmer_code VARCHAR(30),
          customer_name VARCHAR(150),
          membership_status VARCHAR(50) DEFAULT 'PENDING_APPROVAL',
          dairy_name VARCHAR(150),
          dairy_code VARCHAR(30),
          dairy_address TEXT,
          center_id UUID,
          center_name VARCHAR(150),
          created_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ,
          last_synchronized_at TIMESTAMPTZ
        );
      `);
            db.public.none('CREATE UNIQUE INDEX IF NOT EXISTS idx_cdm_pk ON customer_dairy_memberships (id);');
            db.public.none('CREATE UNIQUE INDEX IF NOT EXISTS idx_cdm_org_cust ON customer_dairy_memberships (organization_id, global_customer_id);');
        }
        catch (err) {
            logger.warn({ err: err.message }, 'Failed to create customer_dairy_memberships in test double');
        }
        try {
            db.public.none(`
        CREATE TABLE IF NOT EXISTS account_deletion_requests (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          reference_code VARCHAR(32) NOT NULL UNIQUE,
          normalized_mobile_number VARCHAR(20) NOT NULL,
          requester_channel VARCHAR(30) NOT NULL,
          scope VARCHAR(30) NOT NULL DEFAULT 'FULL_ACCOUNT',
          reason TEXT,
          dairy_hint VARCHAR(180),
          verification_method VARCHAR(30) NOT NULL,
          verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          status VARCHAR(32) NOT NULL DEFAULT 'VERIFIED_PENDING_REVIEW',
          global_customer_id UUID,
          linked_tenants JSONB NOT NULL DEFAULT '[]'::jsonb,
          sla_target_days INTEGER NOT NULL DEFAULT 30,
          sla_due_at TIMESTAMPTZ NOT NULL,
          overdue_escalated_at TIMESTAMPTZ,
          escalation_notes TEXT,
          completed_at TIMESTAMPTZ,
          completed_by UUID,
          completion_summary JSONB,
          failure_reason TEXT,
          retry_count INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
            db.public.none(`
        CREATE TABLE IF NOT EXISTS account_deletion_audit_events (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          deletion_request_id UUID NOT NULL,
          organization_id UUID,
          actor_type VARCHAR(30) NOT NULL,
          actor_id UUID,
          event_type VARCHAR(50) NOT NULL,
          details JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
        }
        catch (err) {
            logger.warn({ err: err.message }, 'Failed to create account deletion compliance tables in test double');
        }
        try {
            db.public.none(`
        INSERT INTO organizations (id, name, code, status)
        VALUES ('${dairyAId}', 'DFarm Platform Federation', 'DF-PLATFORM', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
        }
        catch { }
        try {
            db.public.none(`
        INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
        VALUES ('${centerAId}', '${dairyAId}', 'C-101', 'Test Center', 'Main Road', 'Kolhapur', 'Kolhapur', 'Maharashtra', '416234', '+919822114477', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
        }
        catch { }
        try {
            db.public.none(`
        INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
        VALUES ('${operatorAId}', '${dairyAId}', 'operator_kiosk', 'Test Kiosk Operator', '+919822114477', 'COLLECTION_OPERATOR', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
            db.public.none(`
        INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
        VALUES ('00000000-0000-0000-0000-000000000012', '${operatorAId}', '${centerAId}', TRUE)
        ON CONFLICT DO NOTHING;
      `);
        }
        catch { }
        try {
            db.public.none(`
        INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
        VALUES ('00000000-0000-0000-0000-000000000099', '${dairyAId}', 'test.superadmin', 'Platform Test Super Admin', '+919000000099', 'SUPER_ADMIN', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
            db.public.none(`
        INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
        VALUES ('00000000-0000-0000-0000-000000000098', '00000000-0000-0000-0000-000000000099', '${centerAId}', TRUE)
        ON CONFLICT DO NOTHING;
      `);
        }
        catch { }
        this.memDbInstance = db;
        this.memDbAdapter = db.adapters.createPg();
        return this.memDbAdapter;
    }
    normalizePgMemSql(text) {
        if (/\bFOR\s+UPDATE\b/i.test(text)) {
            return text.replace(/\s+FOR\s+UPDATE(?:\s+OF\s+[a-zA-Z0-9_]+)?(?:\s+SKIP\s+LOCKED)?/gi, '');
        }
        return text;
    }
    executePgMemSavepointSql(sql, savepoints) {
        if (!this.memDbInstance || !savepoints)
            return null;
        const trimmed = sql.trim().replace(/;+$/, '').trim();
        const spMatch = /^SAVEPOINT\s+([a-zA-Z_][a-zA-Z0-9_]*)$/i.exec(trimmed);
        if (spMatch?.[1]) {
            savepoints.set(spMatch[1].toLowerCase(), this.memDbInstance.backup());
            return { rows: [], rowCount: 0, command: 'SAVEPOINT', oid: 0, fields: [] };
        }
        const relMatch = /^RELEASE\s+(?:SAVEPOINT\s+)?([a-zA-Z_][a-zA-Z0-9_]*)$/i.exec(trimmed);
        if (relMatch?.[1]) {
            savepoints.delete(relMatch[1].toLowerCase());
            return { rows: [], rowCount: 0, command: 'RELEASE', oid: 0, fields: [] };
        }
        const rbMatch = /^ROLLBACK\s+TO\s+(?:SAVEPOINT\s+)?([a-zA-Z_][a-zA-Z0-9_]*)$/i.exec(trimmed);
        if (rbMatch?.[1]) {
            const snap = savepoints.get(rbMatch[1].toLowerCase());
            if (!snap) {
                throw new Error(`savepoint "${rbMatch[1]}" does not exist`);
            }
            snap.restore();
            return { rows: [], rowCount: 0, command: 'ROLLBACK', oid: 0, fields: [] };
        }
        return null;
    }
    wrapPgMemPool(adapter, savepoints) {
        const memPool = new adapter.Pool();
        const rawQuery = memPool.query.bind(memPool);
        memPool.query = (text, params) => {
            if (typeof text === 'string') {
                const spRes = this.executePgMemSavepointSql(text, savepoints);
                if (spRes)
                    return Promise.resolve(spRes);
                return rawQuery(this.normalizePgMemSql(text), params);
            }
            return rawQuery(text, params);
        };
        const rawConnect = memPool.connect.bind(memPool);
        memPool.connect = async () => {
            const client = await rawConnect();
            if (!client.__origMemQuery) {
                client.__origMemQuery = client.query.bind(client);
            }
            const rawClientQuery = client.__origMemQuery;
            client.query = (text, params) => {
                if (typeof text === 'string') {
                    const spRes = this.executePgMemSavepointSql(text, savepoints);
                    if (spRes)
                        return Promise.resolve(spRes);
                    return rawClientQuery(this.normalizePgMemSql(text), params);
                }
                return rawClientQuery(text, params);
            };
            return client;
        };
        return memPool;
    }
    async query(text, params) {
        const canFallbackToMem = this.isInMemoryFallbackAllowed();
        // 1. Try real PostgreSQL pool (in production, never permanently skip pool after transient error)
        if (!canFallbackToMem || this.isPostgresConnected !== false) {
            try {
                const timeoutMs = config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000;
                const res = await this.withTimeout(this.pool.query(text, params), timeoutMs, 'PostgreSQL query');
                this.isPostgresConnected = true;
                return res;
            }
            catch (err) {
                const isConnErr = isPostgresConnectionError(err);
                if (isConnErr && this.isRealPostgresRequired()) {
                    throw new Error(`CRITICAL: Physical PostgreSQL connection failed while REQUIRE_REAL_POSTGRES=1 (pg-mem fallback disabled): ${err.message}`);
                }
                if (isConnErr && canFallbackToMem) {
                    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || /timeout|timed out/i.test(String(err.message || ''))) {
                        this.isPostgresConnected = false;
                    }
                    logger.warn({ error: err.message, code: err.code }, 'Physical PostgreSQL disconnected. Using in-memory database fallback for development.');
                    const release = await this.acquireMemDbMutex();
                    try {
                        const adapter = this.getOrCreateTestMemDb();
                        const pool = this.wrapPgMemPool(adapter);
                        return await pool.query(text, params);
                    }
                    finally {
                        release();
                    }
                }
                throw err;
            }
        }
        // 2. Fallback to isolated test double in unit test mode or development
        if (canFallbackToMem) {
            const release = await this.acquireMemDbMutex();
            try {
                const adapter = this.getOrCreateTestMemDb();
                const pool = this.wrapPgMemPool(adapter);
                return await pool.query(text, params);
            }
            finally {
                release();
            }
        }
        throw new Error('PostgreSQL central database connection is currently unavailable.');
    }
    async getClient() {
        const canFallbackToMem = this.isInMemoryFallbackAllowed();
        if (!canFallbackToMem || this.isPostgresConnected !== false) {
            try {
                const timeoutMs = config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000;
                const client = await this.withTimeout(this.pool.connect(), timeoutMs, 'PostgreSQL connect');
                this.isPostgresConnected = true;
                return client;
            }
            catch (err) {
                const isConnErr = isPostgresConnectionError(err);
                if (isConnErr) {
                    if (this.isRealPostgresRequired()) {
                        throw new Error(`CRITICAL: Physical PostgreSQL connection failed while REQUIRE_REAL_POSTGRES=1 (pg-mem fallback disabled): ${err.message}`);
                    }
                    if (!canFallbackToMem) {
                        throw err;
                    }
                    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || /timeout|timed out/i.test(String(err.message || ''))) {
                        this.isPostgresConnected = false;
                    }
                }
                else {
                    throw err;
                }
            }
        }
        if (canFallbackToMem) {
            const adapter = this.getOrCreateTestMemDb();
            const memPool = this.wrapPgMemPool(adapter);
            const memClient = await memPool.connect();
            memClient.__isPgMem = true;
            return memClient;
        }
        throw new Error('PostgreSQL central database connection is currently unavailable.');
    }
    async withTransaction(callback) {
        const canFallbackToMem = this.isInMemoryFallbackAllowed();
        if (!canFallbackToMem || this.isPostgresConnected !== false) {
            try {
                const timeoutMs = config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000;
                const client = await this.withTimeout(this.pool.connect(), timeoutMs, 'PostgreSQL transaction connect');
                try {
                    await client.query('BEGIN');
                    const result = await callback(client);
                    await client.query('COMMIT');
                    this.isPostgresConnected = true;
                    return result;
                }
                catch (error) {
                    await client.query('ROLLBACK');
                    throw error;
                }
                finally {
                    client.release();
                }
            }
            catch (err) {
                const isConnErr = isPostgresConnectionError(err);
                if (isConnErr) {
                    if (this.isRealPostgresRequired()) {
                        throw new Error(`CRITICAL: Physical PostgreSQL transaction connect failed while REQUIRE_REAL_POSTGRES=1 (pg-mem fallback disabled): ${err.message}`);
                    }
                    if (!canFallbackToMem) {
                        throw err;
                    }
                    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || /timeout|timed out/i.test(String(err.message || ''))) {
                        this.isPostgresConnected = false;
                    }
                }
                else {
                    throw err;
                }
            }
        }
        if (canFallbackToMem) {
            // Serialize pg-mem transactions & queries and snapshot/restore via db.backup()
            // because pg-mem's client.query('ROLLBACK') is otherwise a no-op.
            // Production physical PostgreSQL path above is completely untouched.
            const releaseMutex = await this.acquireMemDbMutex();
            const savepoints = new Map();
            const adapter = this.getOrCreateTestMemDb();
            const pool = this.wrapPgMemPool(adapter, savepoints);
            const client = await pool.connect();
            client.__isPgMem = true;
            const backup = this.memDbInstance?.backup?.();
            try {
                await client.query('BEGIN');
                const result = await callback(client);
                await client.query('COMMIT');
                return result;
            }
            catch (error) {
                await client.query('ROLLBACK').catch(() => { });
                if (backup) {
                    backup.restore();
                }
                throw error;
            }
            finally {
                savepoints.clear();
                client.release();
                releaseMutex();
            }
        }
        throw new Error('PostgreSQL central database connection is currently unavailable.');
    }
    async waitForExternalPoolShutdown(pool) {
        const poolAny = pool;
        const deadline = Date.now() + 10000;
        while (!poolAny.ended && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        if (!poolAny.ended) {
            throw new Error('Timed out waiting for externally initiated PostgreSQL central pool shutdown to complete.');
        }
    }
    async close() {
        // All callers must await the same in-flight close operation so a rejected
        // close promise remains observable and duplicate pool.end() calls are avoided.
        if (this.closePromise) {
            return this.closePromise;
        }
        const poolAny = this.pool;
        if (poolAny.ended) {
            return;
        }
        if (poolAny.ending) {
            // Do not report shutdown complete while an independently started pool
            // shutdown remains in progress, and do not call pool.end() a second time.
            this.closePromise = this.waitForExternalPoolShutdown(this.pool);
            return this.closePromise;
        }
        this.closePromise = this.pool.end();
        return this.closePromise;
    }
}
export const db = PostgresDatabase.getInstance();
//# sourceMappingURL=PostgresPool.js.map
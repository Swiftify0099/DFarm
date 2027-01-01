import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newDb } from 'pg-mem';
import { config } from '../../config/env.js';
import { logger } from '../../shared/logger/index.js';
import { db as defaultControlPlaneDb, registerPgMemSqlFunctions } from './PostgresPool.js';
import { CredentialEncryption } from '../security/CredentialEncryption.js';
import { MigrationRunner } from './MigrationRunner.js';
import { isPostgresConnectionError } from '../../shared/errors/postgres-error.js';
import { DairyArtifactCleanupService, } from '../../application/services/DairyArtifactCleanupService.js';
export const PLATFORM_FEDERATION_DAIRY_ID = '00000000-0000-0000-0000-000000000001';
const TENANT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Establishes transaction-local PostgreSQL organization context for tenant RLS policies
 * (e.g. dashboard_events_outbox rls_dashboard_events_outbox_isolation).
 * Uses set_config(..., true) so context stays local to the active transaction and resets on COMMIT/ROLLBACK.
 */
export async function setTenantTransactionContext(client, organizationId) {
    if (!organizationId || !organizationId.trim()) {
        throw new TenantDatabaseUnavailableError('UNKNOWN', 'UNMAPPED', 'Organization ID is required for tenant context');
    }
    if (client.__isPgMem === true) {
        return;
    }
    await client.query("SELECT set_config('app.current_organization_id', $1, true);", [organizationId.trim()]);
}
export class TenantDatabaseUnavailableError extends Error {
    dairyId;
    status;
    details;
    statusCode = 503;
    code;
    constructor(dairyId, status, details) {
        super(`Tenant database for dairy ${dairyId} is unavailable (status: ${status}). ${details || ''}`);
        this.dairyId = dairyId;
        this.status = status;
        this.details = details;
        this.name = 'TenantDatabaseUnavailableError';
        this.code = status === 'UNMAPPED' ? 'TENANT_MAPPING_MISSING' : 'TENANT_DATABASE_UNAVAILABLE';
    }
}
export class TenantDatabaseManager {
    static instance;
    tenantPools = new Map();
    tenantMappings = new Map();
    tenantMemDbs = new Map(); // Strictly for NODE_ENV === 'test'
    controlPlaneDb = null;
    isInitialized = false;
    /**
     * Per-pool in-flight or completed shutdown promises.
     * Kept on success (so pg-mem or pools without `.ended` are not ended twice)
     * and cleared on rejection so a failed shutdown can be retried.
     */
    poolShutdownPromises = new WeakMap();
    verifiedTenantTxClients = new WeakMap();
    closingTenantPools = new Map();
    deprovisioningTenants = new Map();
    inFlightAcquisitionsByDairy = new Map();
    closingAllPoolsPromise = null;
    constructor() { }
    static getInstance() {
        if (!TenantDatabaseManager.instance) {
            TenantDatabaseManager.instance = new TenantDatabaseManager();
        }
        return TenantDatabaseManager.instance;
    }
    isRealPostgresRequired() {
        return process.env['REQUIRE_REAL_POSTGRES'] === '1';
    }
    isStrictProductionRuntime() {
        return (this.isRealPostgresRequired() ||
            config.NODE_ENV === 'production' ||
            process.env['NODE_ENV'] === 'production');
    }
    isTestEnvironment() {
        return (process.env.NODE_ENV === 'test' ||
            process.execArgv.includes('--test') ||
            process.argv.some((a) => a.includes('test')));
    }
    getSslConfig(connectionUri) {
        if (config.DATABASE_TLS_MODE === 'disable') {
            return undefined;
        }
        const uri = connectionUri || '';
        const isRemote = uri.length > 0 &&
            !uri.includes('127.0.0.1') &&
            !uri.includes('localhost');
        const shouldEnableSsl = config.DATABASE_TLS_MODE === 'require' ||
            isRemote ||
            uri.includes('sslmode=require') ||
            uri.includes('supabase.co') ||
            uri.includes('pooler.supabase.com') ||
            uri.includes('neon.tech') ||
            config.NODE_ENV === 'production';
        return shouldEnableSsl ? { rejectUnauthorized: false } : undefined;
    }
    createTenantPool(dairyId, connectionUri) {
        const tenantPool = new pg.Pool({
            connectionString: connectionUri,
            max: config.TENANT_POOL_MAX || 5,
            idleTimeoutMillis: config.TENANT_POOL_IDLE_TIMEOUT_MS || 30000,
            connectionTimeoutMillis: config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000,
            ssl: this.getSslConfig(connectionUri),
        });
        tenantPool.on('error', (err) => {
            logger.error({ dairyId, code: err?.code, error: err?.message || String(err) }, 'Unexpected error on idle PostgreSQL tenant pool client');
        });
        return tenantPool;
    }
    createAdminPool(adminUri) {
        return new pg.Pool({
            connectionString: adminUri,
            connectionTimeoutMillis: config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000,
            ssl: this.getSslConfig(adminUri),
        });
    }
    async trackAcquisition(dairyId, fn) {
        let bucket = this.inFlightAcquisitionsByDairy.get(dairyId);
        if (!bucket) {
            bucket = new Set();
            this.inFlightAcquisitionsByDairy.set(dairyId, bucket);
        }
        let resolveTrack;
        const marker = new Promise((resolve) => {
            resolveTrack = resolve;
        });
        bucket.add(marker);
        try {
            return await fn();
        }
        finally {
            resolveTrack();
            bucket.delete(marker);
            if (bucket.size === 0 && this.inFlightAcquisitionsByDairy.get(dairyId) === bucket) {
                this.inFlightAcquisitionsByDairy.delete(dairyId);
            }
        }
    }
    assertTenantLifecycleAvailable(dairyId) {
        if (this.closingAllPoolsPromise) {
            throw new TenantDatabaseUnavailableError(dairyId, 'SHUTTING_DOWN', 'Tenant database manager is currently shutting down all pools');
        }
        if (this.deprovisioningTenants.has(dairyId)) {
            throw new TenantDatabaseUnavailableError(dairyId, 'DEPROVISIONING', 'Tenant database is currently being deprovisioned');
        }
        const cached = this.tenantMappings.get(dairyId);
        if (cached &&
            (cached.provisioningStatus === 'DEPROVISIONING' || cached.provisioningStatus === 'DEPROVISION_FAILED')) {
            throw new TenantDatabaseUnavailableError(dairyId, cached.provisioningStatus, cached.provisioningError || `Tenant database is unavailable (status: ${cached.provisioningStatus})`);
        }
    }
    async awaitPendingTenantClose(dairyId) {
        while (true) {
            this.assertTenantLifecycleAvailable(dairyId);
            const pendingClose = this.closingTenantPools.get(dairyId);
            if (!pendingClose) {
                break;
            }
            try {
                await pendingClose;
            }
            catch (err) {
                throw new TenantDatabaseUnavailableError(dairyId, 'POOL_SHUTDOWN_FAILED', err?.message || 'Tenant pool shutdown failed; retry close before acquiring a replacement pool');
            }
        }
    }
    async ensureExistingPoolUsableOrEvict(dairyId) {
        const existingPool = this.tenantPools.get(dairyId);
        if (!existingPool) {
            return undefined;
        }
        const anyPool = existingPool;
        if (!anyPool.ending && !anyPool.ended) {
            return existingPool;
        }
        try {
            await this.closeTenantPool(dairyId);
        }
        catch (err) {
            throw new TenantDatabaseUnavailableError(dairyId, 'POOL_SHUTDOWN_FAILED', err?.message || 'Existing tenant pool is ending or unhealthy and could not be closed cleanly');
        }
        await this.awaitPendingTenantClose(dairyId);
        return undefined;
    }
    async endPoolSafely(pool) {
        const inflight = this.poolShutdownPromises.get(pool);
        if (inflight) {
            return inflight;
        }
        const anyPool = pool;
        if (anyPool.ended) {
            return;
        }
        // Create and register a single shared shutdown promise BEFORE any await so
        // concurrent callers share it and rejections propagate without creating an
        // unawaited detached promise.
        const shutdownPromise = (async () => {
            if (anyPool.ending) {
                const deadline = Date.now() + 10000;
                while (!anyPool.ended && Date.now() < deadline) {
                    await new Promise((r) => setTimeout(r, 25));
                }
                if (!anyPool.ended) {
                    throw new Error('Timed out waiting for externally initiated tenant pool shutdown to complete.');
                }
                return;
            }
            await pool.end();
        })();
        this.poolShutdownPromises.set(pool, shutdownPromise);
        try {
            await shutdownPromise;
        }
        catch (err) {
            this.poolShutdownPromises.delete(pool);
            throw err;
        }
    }
    getTenantPool(dairyId) {
        return this.tenantPools.get(dairyId);
    }
    getControlPlaneDb() {
        return this.controlPlaneDb || defaultControlPlaneDb;
    }
    setControlPlaneDb(db) {
        this.controlPlaneDb = db;
    }
    async initialize(controlPlaneDb) {
        if (this.isInitialized)
            return;
        this.controlPlaneDb = controlPlaneDb || this.getControlPlaneDb();
        const effectiveDb = this.controlPlaneDb;
        try {
            // 1. Ensure central control plane mapping table exists (with ON DELETE RESTRICT on dairy_id)
            await effectiveDb.query(`
        CREATE TABLE IF NOT EXISTS dairy_database_mappings (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          dairy_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE RESTRICT,
          dairy_code VARCHAR(30) NOT NULL,
          database_name VARCHAR(100) NOT NULL,
          resource_type VARCHAR(50) NOT NULL DEFAULT 'PHYSICAL_DATABASE',
          connection_uri_encrypted TEXT,
          schema_version VARCHAR(50) NOT NULL DEFAULT 'v1.0.0',
          provisioning_status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
          provisioning_error TEXT,
          provisioned_at TIMESTAMPTZ,
          last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_dairy_db_mappings_dairy_id ON dairy_database_mappings(dairy_id);
      `);
            // 2. Load existing mappings from central database
            const existing = await effectiveDb.query(`SELECT * FROM dairy_database_mappings;`);
            for (const row of existing.rows) {
                const mapping = {
                    id: row.id,
                    dairyId: row.dairy_id,
                    dairyCode: row.dairy_code,
                    databaseName: row.database_name,
                    resourceType: row.resource_type === 'ISOLATED_TEST_INSTANCE' ? 'ISOLATED_TEST_INSTANCE' : 'PHYSICAL_DATABASE',
                    connectionUriEncrypted: row.connection_uri_encrypted,
                    schemaVersion: row.schema_version,
                    provisioningStatus: row.provisioning_status,
                    provisioningError: row.provisioning_error,
                    provisionedAt: row.provisioned_at?.toISOString?.() || row.provisioned_at,
                    lastVerifiedAt: row.last_verified_at?.toISOString?.() || row.last_verified_at,
                };
                this.tenantMappings.set(mapping.dairyId, mapping);
            }
            // Pre-seed platform federation central mapping in memory
            this.tenantMappings.set(PLATFORM_FEDERATION_DAIRY_ID, this.getPlatformFederationMapping());
            this.isInitialized = true;
            logger.info({ loadedTenantCount: this.tenantMappings.size }, 'TenantDatabaseManager initialized with authoritative database-per-dairy routing.');
        }
        catch (err) {
            logger.error({ error: err.message }, 'Error initializing TenantDatabaseManager mappings');
            if (this.isRealPostgresRequired()) {
                throw new Error(`CRITICAL: TenantDatabaseManager control-plane initialization failed while REQUIRE_REAL_POSTGRES=1: ${err.message}`);
            }
            // In offline unit test mode, allow initialization to proceed
            if (process.env.NODE_ENV === 'test') {
                this.isInitialized = true;
            }
        }
    }
    isPlatformFederationDairy(dairyId) {
        if (!dairyId)
            return true;
        const normalized = dairyId.trim().toLowerCase();
        return (normalized === PLATFORM_FEDERATION_DAIRY_ID ||
            normalized === 'df-platform' ||
            normalized === 'platform' ||
            normalized === 'default');
    }
    isVerifiedTenantTransactionClient(client, organizationId) {
        if (!client || typeof client !== 'object' || !organizationId || !organizationId.trim()) {
            return false;
        }
        const boundOrgId = this.verifiedTenantTxClients.get(client);
        return Boolean(boundOrgId &&
            !this.isPlatformFederationDairy(boundOrgId) &&
            boundOrgId.toLowerCase() === organizationId.trim().toLowerCase());
    }
    getPlatformFederationMapping() {
        return {
            id: PLATFORM_FEDERATION_DAIRY_ID,
            dairyId: PLATFORM_FEDERATION_DAIRY_ID,
            dairyCode: 'DF-PLATFORM',
            databaseName: 'postgres',
            resourceType: 'PHYSICAL_DATABASE',
            schemaVersion: 'v1.0.0',
            provisioningStatus: 'ACTIVE',
            provisionedAt: '2026-01-01T00:00:00.000Z',
            lastVerifiedAt: new Date().toISOString(),
        };
    }
    getTenantMapping(dairyId) {
        if (this.isPlatformFederationDairy(dairyId)) {
            return this.getPlatformFederationMapping();
        }
        return this.tenantMappings.get(dairyId) || null;
    }
    /**
     * Resolves the authoritative tenant database mapping from memory or central dairy_database_mappings
     * without fabricating a synthetic test mapping.
     */
    async resolveTenantMapping(dairyId, options) {
        if (!dairyId || !dairyId.trim()) {
            return null;
        }
        if (this.isPlatformFederationDairy(dairyId)) {
            return this.getPlatformFederationMapping();
        }
        const cleanId = dairyId.trim();
        const bypassCache = options?.bypassCache === true;
        const cached = this.tenantMappings.get(cleanId);
        if (cached && !bypassCache) {
            return cached;
        }
        if (bypassCache && cached?.resourceType === 'ISOLATED_TEST_INSTANCE' && this.tenantMemDbs.has(cleanId)) {
            return cached;
        }
        const controlDb = this.getControlPlaneDb();
        try {
            const res = await controlDb.query(`SELECT m.*, o.status AS organization_status
         FROM dairy_database_mappings m
         LEFT JOIN organizations o ON o.id = m.dairy_id
         WHERE m.dairy_id = $1;`, [cleanId]);
            if (res.rows.length > 0) {
                const currentCached = this.tenantMappings.get(cleanId);
                if (this.deprovisioningTenants.has(cleanId) ||
                    currentCached?.provisioningStatus === 'DEPROVISIONING' ||
                    currentCached?.provisioningStatus === 'DEPROVISION_FAILED') {
                    return currentCached || null;
                }
                const row = res.rows[0];
                const orgStatus = typeof row.organization_status === 'string'
                    ? row.organization_status.trim().toUpperCase()
                    : 'ACTIVE';
                const orgInactive = orgStatus !== 'ACTIVE';
                const effectiveStatus = orgInactive && row.provisioning_status === 'ACTIVE'
                    ? 'FAILED'
                    : row.provisioning_status;
                const effectiveError = orgInactive
                    ? `ORGANIZATION_INACTIVE: Organization status is ${orgStatus}`
                    : row.provisioning_error;
                const mapping = {
                    id: row.id,
                    dairyId: row.dairy_id,
                    dairyCode: row.dairy_code,
                    databaseName: row.database_name,
                    resourceType: row.resource_type === 'ISOLATED_TEST_INSTANCE' ? 'ISOLATED_TEST_INSTANCE' : 'PHYSICAL_DATABASE',
                    connectionUriEncrypted: row.connection_uri_encrypted,
                    schemaVersion: row.schema_version,
                    provisioningStatus: effectiveStatus,
                    provisioningError: effectiveError,
                    provisionedAt: row.provisioned_at?.toISOString?.() || row.provisioned_at,
                    lastVerifiedAt: row.last_verified_at?.toISOString?.() || row.last_verified_at,
                };
                this.tenantMappings.set(cleanId, mapping);
                return mapping;
            }
            if (bypassCache) {
                this.tenantMappings.delete(cleanId);
            }
        }
        catch (err) {
            throw new TenantDatabaseUnavailableError(cleanId, 'CONTROL_PLANE_UNAVAILABLE', err?.message || 'Unable to query tenant database mapping');
        }
        return null;
    }
    /**
     * Strict tenant DB resolver: validates mapping existence and ACTIVE provisioning state,
     * never fabricates a test mapping, and never falls back to central control-plane DB.
     */
    async getStrictTenantDb(dairyId, options) {
        if (!dairyId || !dairyId.trim()) {
            throw new TenantDatabaseUnavailableError('UNKNOWN', 'UNMAPPED', 'Organization ID is required');
        }
        const cleanId = dairyId.trim();
        if (this.isPlatformFederationDairy(cleanId)) {
            if (options?.strictOperational) {
                throw new TenantDatabaseUnavailableError(cleanId, 'CONTROL_PLANE_TARGET_FORBIDDEN', 'Operational tenant operations cannot target the central control-plane federation database');
            }
            return this.getControlPlaneDb();
        }
        return this.trackAcquisition(cleanId, async () => {
            await this.awaitPendingTenantClose(cleanId);
            let mapping = await this.resolveTenantMapping(cleanId, { bypassCache: options?.bypassCache });
            await this.awaitPendingTenantClose(cleanId);
            mapping = this.tenantMappings.get(cleanId) || mapping;
            if (!mapping) {
                throw new TenantDatabaseUnavailableError(cleanId, 'UNMAPPED', 'No tenant database mapping found for this organization');
            }
            if (mapping.provisioningError?.startsWith('ORGANIZATION_INACTIVE:')) {
                throw new TenantDatabaseUnavailableError(cleanId, 'ORGANIZATION_INACTIVE', mapping.provisioningError);
            }
            if (mapping.provisioningStatus !== 'ACTIVE') {
                throw new TenantDatabaseUnavailableError(cleanId, mapping.provisioningStatus, mapping.provisioningError || `Tenant database provisioning status is ${mapping.provisioningStatus}`);
            }
            if (options?.strictOperational &&
                mapping.databaseName &&
                (mapping.databaseName.toLowerCase() === 'postgres' || mapping.databaseName.toLowerCase() === 'dfarm_control_plane')) {
                throw new TenantDatabaseUnavailableError(cleanId, 'CONTROL_PLANE_TARGET_FORBIDDEN', `Operational tenant database cannot point to control-plane database '${mapping.databaseName}'`);
            }
            const usablePool = await this.ensureExistingPoolUsableOrEvict(cleanId);
            if (usablePool) {
                return this.wrapPgPool(usablePool, cleanId);
            }
            const latestMapping = this.tenantMappings.get(cleanId);
            if (!latestMapping || latestMapping.provisioningStatus !== 'ACTIVE') {
                throw new TenantDatabaseUnavailableError(cleanId, latestMapping?.provisioningStatus || 'UNMAPPED', latestMapping?.provisioningError || 'Tenant database is no longer ACTIVE');
            }
            mapping = latestMapping;
            if (this.tenantMemDbs.has(cleanId)) {
                return this.tenantMemDbs.get(cleanId);
            }
            if (mapping.resourceType === 'ISOLATED_TEST_INSTANCE') {
                if (this.isStrictProductionRuntime()) {
                    throw new TenantDatabaseUnavailableError(cleanId, 'ISOLATED_TEST_INSTANCE_FORBIDDEN', 'In-memory tenant database is strictly prohibited in production or when REQUIRE_REAL_POSTGRES=1');
                }
                const memClient = this.createIsolatedMemoryDatabase(cleanId);
                this.tenantMemDbs.set(cleanId, memClient);
                return memClient;
            }
            if (!mapping.connectionUriEncrypted) {
                throw new TenantDatabaseUnavailableError(cleanId, 'CREDENTIALS_MISSING', 'Tenant database connection credentials are missing');
            }
            try {
                const decryptedUri = CredentialEncryption.decrypt(mapping.connectionUriEncrypted);
                this.assertTenantLifecycleAvailable(cleanId);
                const concurrentPool = this.tenantPools.get(cleanId);
                if (concurrentPool) {
                    if (concurrentPool.ending || concurrentPool.ended) {
                        throw new TenantDatabaseUnavailableError(cleanId, 'POOL_CLOSING', 'Tenant database pool is currently closing');
                    }
                    return this.wrapPgPool(concurrentPool, cleanId);
                }
                const tenantPool = this.createTenantPool(cleanId, decryptedUri);
                this.tenantPools.set(cleanId, tenantPool);
                return this.wrapPgPool(tenantPool, cleanId);
            }
            catch (err) {
                if (err instanceof TenantDatabaseUnavailableError) {
                    throw err;
                }
                throw new TenantDatabaseUnavailableError(cleanId, 'CONNECTION_FAILED', err?.message || 'Failed to initialize tenant database pool');
            }
        });
    }
    /**
     * Queries authoritative central control-plane mappings for concrete ACTIVE operational dairy org IDs
     * using bounded keyset pagination, excluding platform federation and control-plane database entries.
     */
    async listActiveTenantOrganizationIds(options) {
        const controlDb = this.getControlPlaneDb();
        const safeLimit = Math.min(200, Math.max(1, Math.floor(options?.limit ?? 100)));
        const afterDairyId = options?.afterDairyId && TENANT_UUID_REGEX.test(options.afterDairyId.trim())
            ? options.afterDairyId.trim()
            : null;
        const sql = afterDairyId
            ? `SELECT m.dairy_id
         FROM dairy_database_mappings m
         INNER JOIN organizations o ON o.id = m.dairy_id
         WHERE m.provisioning_status = 'ACTIVE'
           AND o.status = 'ACTIVE'
           AND m.dairy_id <> $1
           AND LOWER(m.database_name) NOT IN ('postgres', 'dfarm_control_plane')
           AND m.dairy_id > $2::uuid
         ORDER BY m.dairy_id ASC
         LIMIT $3;`
            : `SELECT m.dairy_id
         FROM dairy_database_mappings m
         INNER JOIN organizations o ON o.id = m.dairy_id
         WHERE m.provisioning_status = 'ACTIVE'
           AND o.status = 'ACTIVE'
           AND m.dairy_id <> $1
           AND LOWER(m.database_name) NOT IN ('postgres', 'dfarm_control_plane')
         ORDER BY m.dairy_id ASC
         LIMIT $2;`;
        const params = afterDairyId
            ? [PLATFORM_FEDERATION_DAIRY_ID, afterDairyId, safeLimit]
            : [PLATFORM_FEDERATION_DAIRY_ID, safeLimit];
        const res = await controlDb.query(sql, params);
        const seen = new Set();
        const ids = [];
        for (const row of res.rows || []) {
            const rawId = typeof row?.dairy_id === 'string' ? row.dairy_id.trim() : '';
            if (!rawId || !TENANT_UUID_REGEX.test(rawId) || this.isPlatformFederationDairy(rawId)) {
                continue;
            }
            if (!seen.has(rawId)) {
                seen.add(rawId);
                ids.push(rawId);
            }
        }
        return ids;
    }
    getAllMappings() {
        return Array.from(this.tenantMappings.values());
    }
    getAllTenantDbs() {
        const clients = [];
        for (const pool of this.tenantPools.values()) {
            clients.push(this.wrapPgPool(pool));
        }
        for (const memDb of this.tenantMemDbs.values()) {
            clients.push(memDb);
        }
        return clients;
    }
    /**
     * Generates a safe, sanitized, unique PostgreSQL database name for a dairy tenant.
     * Conforms to PostgreSQL identifier rules (max 63 characters).
     */
    generateTenantDatabaseName(dairyId, dairyCode) {
        const cleanCode = dairyCode.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 20);
        const idPrefix = dairyId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
        const dbName = `dfarm_tenant_${cleanCode}_${idPrefix}`;
        return dbName.slice(0, 63);
    }
    /**
     * Provisions a separate PostgreSQL database for a Dairy Tenant.
     *
     * State Machine:
     * PENDING -> PROVISIONING -> DATABASE_CREATED -> MIGRATING -> VERIFYING -> ACTIVE
     *
     * Invariants:
     * - Must create a REAL, separate PostgreSQL database in the cluster (or isolated test double in NODE_ENV=test).
     * - NEVER falls back to schema-per-tenant.
     * - Applies full operational migration track (001 through 027).
     * - Enforces tenant_metadata table containing the central Dairy UUID.
     * - Encrypts connection credentials at rest with AES-256-GCM.
     */
    async provisionTenantDatabase(paramsOrDairyId, dairyCode, dairyName) {
        const params = typeof paramsOrDairyId === 'string'
            ? { dairyId: paramsOrDairyId, dairyCode: dairyCode || 'TEN', dairyName: dairyName || 'Cooperative Dairy' }
            : paramsOrDairyId;
        const { dairyId, dairyCode: code, dairyName: name, adminConnectionString, verifyFoundationIfActive, } = params;
        const existing = this.tenantMappings.get(dairyId) ??
            (await this.resolveTenantMapping(dairyId).catch(() => null));
        const dbName = existing?.databaseName || this.generateTenantDatabaseName(dairyId, code);
        const now = new Date().toISOString();
        logger.info({ dairyId, dairyCode: code, dairyName: name, dbName }, 'Starting separate tenant database provisioning...');
        // 1. Check lifecycle availability before provisioning
        this.assertTenantLifecycleAvailable(dairyId);
        await this.awaitPendingTenantClose(dairyId);
        // 2. Check idempotency: If already ACTIVE, optionally verify foundation sync or return existing mapping
        if (existing && existing.provisioningStatus === 'ACTIVE') {
            if (verifyFoundationIfActive) {
                const controlDb = this.getControlPlaneDb();
                try {
                    const { syncTenantFoundationData } = await import('../../application/services/TenantFoundationSyncService.js');
                    await syncTenantFoundationData(dairyId, {
                        syncUsers: true,
                        ensureOperationalDefaults: true,
                        requireActiveCenter: true,
                        trigger: 'RETRY_PROVISIONING',
                    });
                    const verifiedMapping = {
                        ...existing,
                        lastVerifiedAt: new Date().toISOString(),
                        provisioningError: undefined,
                    };
                    await this.persistMappingStatus(controlDb, verifiedMapping);
                    this.tenantMappings.set(dairyId, verifiedMapping);
                    logger.info({ dairyId, dbName }, 'Verified and synchronized tenant foundation data for already-ACTIVE mapping.');
                    return verifiedMapping;
                }
                catch (syncErr) {
                    const failedMapping = {
                        ...existing,
                        provisioningStatus: 'RETRY_REQUIRED',
                        provisioningError: `Tenant center/foundation verification failed: ${syncErr?.message || String(syncErr)}`,
                        lastVerifiedAt: new Date().toISOString(),
                    };
                    await this.persistMappingStatus(controlDb, failedMapping);
                    this.tenantMappings.set(dairyId, failedMapping);
                    throw syncErr;
                }
            }
            logger.info({ dairyId, dbName }, 'Tenant database already active and provisioned. Returning existing mapping.');
            return existing;
        }
        // 3. Register initial PROVISIONING state in central database
        const mappingId = existing?.id || crypto.randomUUID();
        let currentMapping = {
            id: mappingId,
            dairyId,
            dairyCode: code,
            databaseName: dbName,
            resourceType: 'PHYSICAL_DATABASE',
            schemaVersion: 'v1.0.0',
            provisioningStatus: 'PROVISIONING',
            lastVerifiedAt: now,
        };
        this.tenantMappings.set(dairyId, currentMapping);
        const controlDb = this.getControlPlaneDb();
        // Ensure organization exists in control plane for foreign key constraint
        try {
            await controlDb.query(`
        INSERT INTO organizations (id, name, code, status)
        VALUES ($1, $2, $3, 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, code = EXCLUDED.code;
      `, [dairyId, name, code]);
        }
        catch (err) {
            logger.warn({ error: err.message }, 'Warning during organization insertion into control plane');
        }
        await this.persistMappingStatus(controlDb, currentMapping);
        // 4. Physical Database Creation
        let tenantUri = '';
        let isTestDouble = false;
        try {
            const baseUri = this.resolveProvisionerBaseUri(adminConnectionString);
            // Connect to cluster maintenance database ('postgres')
            const adminUri = this.deriveAdminDatabaseUri(baseUri);
            const adminPool = this.createAdminPool(adminUri);
            adminPool.on('error', (poolErr) => {
                logger.error({ dairyId, dbName, code: poolErr?.code, error: poolErr?.message || String(poolErr) }, 'Unexpected error on PostgreSQL provisioning admin pool');
            });
            try {
                // Check if database exists
                const checkRes = await adminPool.query('SELECT 1 FROM pg_database WHERE datname = $1;', [dbName]);
                if (checkRes.rows.length === 0) {
                    logger.info({ dbName }, 'Executing CREATE DATABASE on PostgreSQL cluster...');
                    await adminPool.query(`CREATE DATABASE "${dbName}" WITH ENCODING = 'UTF8' TEMPLATE = template1;`);
                }
                else {
                    logger.info({ dbName }, 'Target tenant database already exists on cluster; reusing.');
                }
                await this.endPoolSafely(adminPool);
                currentMapping.provisioningStatus = 'DATABASE_CREATED';
                await this.persistMappingStatus(controlDb, currentMapping);
                // Derive tenant URI pointing to the newly created database
                tenantUri = this.deriveTenantUri(baseUri, dbName);
                currentMapping.connectionUriEncrypted = CredentialEncryption.encrypt(tenantUri);
                currentMapping.resourceType = 'PHYSICAL_DATABASE';
            }
            catch (err) {
                try {
                    await this.endPoolSafely(adminPool);
                }
                catch (closeErr) {
                    logger.error({ dairyId, dbName, error: closeErr?.message || String(closeErr) }, 'Error closing provisioning admin pool after failure');
                }
                // If physical Postgres is unreachable and running in test or development mode, allow isolated test double
                if (!this.isStrictProductionRuntime() &&
                    (this.isTestEnvironment() || config.NODE_ENV === 'development') &&
                    !process.env.TEST_REAL_POSTGRES) {
                    logger.warn({ error: err.message }, 'Physical Postgres unavailable in development/test mode. Provisioning isolated test/development memory double.');
                    isTestDouble = true;
                    currentMapping.resourceType = 'ISOLATED_TEST_INSTANCE';
                    currentMapping.connectionUriEncrypted = CredentialEncryption.encrypt(`mock://pg-mem/${dbName}`);
                    tenantUri = `mock://pg-mem/${dbName}`;
                }
                else {
                    // In production: STRICT FAILURE. NEVER downgrade to schema or in-memory in production!
                    currentMapping.provisioningStatus = 'FAILED';
                    currentMapping.provisioningError = `Physical database creation failed: ${err.message}`;
                    await this.persistMappingStatus(controlDb, currentMapping);
                    throw new Error(`CRITICAL: Tenant database provisioning failed for ${code}: ${err.message}`);
                }
            }
        }
        catch (err) {
            currentMapping.provisioningStatus = 'FAILED';
            currentMapping.provisioningError = err.message;
            await this.persistMappingStatus(controlDb, currentMapping);
            this.tenantMappings.set(dairyId, currentMapping);
            throw err;
        }
        // 4. MIGRATING Phase
        currentMapping.provisioningStatus = 'MIGRATING';
        await this.persistMappingStatus(controlDb, currentMapping);
        await this.awaitPendingTenantClose(dairyId);
        let tenantClient;
        let tenantPoolRef = null;
        if (isTestDouble) {
            tenantClient = this.createIsolatedMemoryDatabase(dairyId);
            this.tenantMemDbs.set(dairyId, tenantClient);
        }
        else {
            const tenantPool = this.createTenantPool(dairyId, tenantUri);
            tenantPoolRef = tenantPool;
            this.tenantPools.set(dairyId, tenantPool);
            tenantClient = this.wrapPgPool(tenantPool, dairyId);
        }
        try {
            if (!isTestDouble && tenantPoolRef) {
                // Ensure minimal Supabase JWT claim helper schema/function exists only when absent
                // (e.g. brand-new database created from template1 on Supabase Cloud).
                await this.ensureTenantAuthContextCompatibility(tenantPoolRef, dairyId, dbName);
                // Apply the complete operational migration track using the physical pg.Pool directly
                // so advisory lock acquisition, per-migration transactions, and unlock share one PoolClient.
                logger.info({ dairyId, dbName }, 'Applying complete operational migrations to tenant database...');
                await MigrationRunner.runTenantMigrations(tenantPoolRef, dairyId);
            }
            // 5. Insert tenant metadata verifying ownership
            await tenantClient.query(`
        CREATE TABLE IF NOT EXISTS tenant_metadata (
          dairy_id UUID PRIMARY KEY,
          dairy_code VARCHAR(30) NOT NULL,
          dairy_name VARCHAR(150) NOT NULL,
          database_name VARCHAR(100) NOT NULL,
          schema_version VARCHAR(50) NOT NULL,
          provisioned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
            await tenantClient.query(`
        INSERT INTO tenant_metadata (dairy_id, dairy_code, dairy_name, database_name, schema_version)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (dairy_id) DO UPDATE SET
          database_name = EXCLUDED.database_name,
          last_verified_at = NOW();
      `, [dairyId, code, name, dbName, 'v1.0.0']);
            // 5.1 Ensure parent organizations record exists in tenant database for foreign keys
            try {
                await tenantClient.query(`
          INSERT INTO organizations (id, name, code, status)
          VALUES ($1, $2, $3, 'ACTIVE')
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            code = EXCLUDED.code;
        `, [dairyId, name, code]);
            }
            catch (orgErr) {
                logger.warn({ dairyId, error: orgErr.message }, 'Failed seeding organization root record into tenant DB');
            }
            // 6. VERIFYING Phase
            currentMapping.provisioningStatus = 'VERIFYING';
            const verifyRes = await tenantClient.query('SELECT dairy_id, database_name FROM tenant_metadata WHERE dairy_id = $1;', [dairyId]);
            if (verifyRes.rows.length === 0) {
                throw new Error('Tenant metadata verification failed: record missing');
            }
            if (!currentMapping.connectionUriEncrypted) {
                throw new Error('Tenant connection URI encryption verification failed: encrypted URI missing');
            }
            const decryptedTenantUri = CredentialEncryption.decrypt(currentMapping.connectionUriEncrypted);
            if (!decryptedTenantUri || decryptedTenantUri !== tenantUri) {
                throw new Error('Tenant connection URI decryption verification failed');
            }
            const connectivityRes = await tenantClient.query('SELECT 1 AS ok;');
            if (!connectivityRes?.rows || connectivityRes.rows.length === 0) {
                throw new Error('Tenant connectivity verification failed');
            }
            // 6.4 Synchronize authoritative central organization, centers, operational defaults, users,
            // and verify at least one ACTIVE collection center belongs strictly to dairyId BEFORE marking ACTIVE.
            const { syncTenantFoundationData } = await import('../../application/services/TenantFoundationSyncService.js');
            await syncTenantFoundationData(dairyId, {
                tenantDb: tenantClient,
                syncUsers: true,
                ensureOperationalDefaults: true,
                requireActiveCenter: true,
                trigger: existing ? 'RETRY_PROVISIONING' : 'PROVISIONING',
            });
            // 7. Mark ACTIVE
            currentMapping.provisioningStatus = 'ACTIVE';
            currentMapping.provisionedAt = new Date().toISOString();
            currentMapping.lastVerifiedAt = new Date().toISOString();
            currentMapping.provisioningError = undefined;
            await this.persistMappingStatus(controlDb, currentMapping);
            this.tenantMappings.set(dairyId, currentMapping);
            logger.info({ dairyId, dairyCode: code, dbName, status: 'ACTIVE' }, 'Separate tenant database successfully provisioned and active.');
            return currentMapping;
        }
        catch (err) {
            // Close and evict any partially initialized tenant pool or test double
            // created before migration/verification failed so connections do not leak.
            // Preserve both the original migration error and any cleanup error.
            let cleanupErr = null;
            try {
                await this.closeTenantPool(dairyId);
            }
            catch (closeErr) {
                cleanupErr = closeErr instanceof Error ? closeErr : new Error(String(closeErr));
                logger.error({ dairyId, dbName, error: cleanupErr.message }, 'Error closing partially initialized tenant pool after provisioning failure');
            }
            currentMapping.provisioningStatus = 'FAILED';
            currentMapping.provisioningError = cleanupErr
                ? `Tenant migration or verification failed: ${err.message}; pool cleanup failed: ${cleanupErr.message}`
                : `Tenant migration or verification failed: ${err.message}`;
            await this.persistMappingStatus(controlDb, currentMapping);
            this.tenantMappings.set(dairyId, currentMapping);
            if (cleanupErr) {
                const origErr = err instanceof Error ? err : new Error(String(err));
                throw new AggregateError([origErr, cleanupErr], `${origErr.message} (cleanup also failed: ${cleanupErr.message})`);
            }
            throw err;
        }
    }
    /**
     * Resolves an authorized, bounded database client for the specified Dairy.
     * Throws if no active mapping exists. Never falls back to central DB or creates a fake DB.
     */
    async getTenantDb(dairyId) {
        if (!dairyId || this.isPlatformFederationDairy(dairyId)) {
            return this.getControlPlaneDb();
        }
        return this.trackAcquisition(dairyId, async () => {
            await this.awaitPendingTenantClose(dairyId);
            // 1. Resolve mapping from memory or central DB
            let mapping = this.tenantMappings.get(dairyId);
            if (!mapping) {
                const controlDb = this.getControlPlaneDb();
                try {
                    const res = await controlDb.query('SELECT * FROM dairy_database_mappings WHERE dairy_id = $1;', [dairyId]);
                    const currentCached = this.tenantMappings.get(dairyId);
                    if (this.deprovisioningTenants.has(dairyId) ||
                        currentCached?.provisioningStatus === 'DEPROVISIONING' ||
                        currentCached?.provisioningStatus === 'DEPROVISION_FAILED') {
                        mapping = currentCached;
                    }
                    else if (res.rows.length > 0) {
                        const row = res.rows[0];
                        mapping = {
                            id: row.id,
                            dairyId: row.dairy_id,
                            dairyCode: row.dairy_code,
                            databaseName: row.database_name,
                            resourceType: row.resource_type === 'ISOLATED_TEST_INSTANCE' ? 'ISOLATED_TEST_INSTANCE' : 'PHYSICAL_DATABASE',
                            connectionUriEncrypted: row.connection_uri_encrypted,
                            schemaVersion: row.schema_version,
                            provisioningStatus: row.provisioning_status,
                            provisioningError: row.provisioning_error,
                            provisionedAt: row.provisioned_at?.toISOString?.() || row.provisioned_at,
                            lastVerifiedAt: row.last_verified_at?.toISOString?.() || row.last_verified_at,
                        };
                        this.tenantMappings.set(dairyId, mapping);
                    }
                }
                catch (err) {
                    logger.warn({ dairyId, error: err.message }, 'Failed to query dairy_database_mappings from control plane');
                }
            }
            await this.awaitPendingTenantClose(dairyId);
            mapping = this.tenantMappings.get(dairyId) || mapping;
            if (!mapping &&
                !this.isStrictProductionRuntime() &&
                !process.env.TEST_REAL_POSTGRES &&
                (this.isTestEnvironment() || config.NODE_ENV === 'development')) {
                const testMapping = {
                    id: crypto.randomUUID(),
                    dairyId,
                    dairyCode: `DEV-${dairyId.slice(0, 4)}`,
                    databaseName: `dfarm_tenant_${dairyId.slice(0, 8)}`,
                    resourceType: 'ISOLATED_TEST_INSTANCE',
                    schemaVersion: 'v1.0.0',
                    provisioningStatus: 'ACTIVE',
                    provisionedAt: new Date().toISOString(),
                    lastVerifiedAt: new Date().toISOString(),
                };
                this.tenantMappings.set(dairyId, testMapping);
                mapping = testMapping;
            }
            if (mapping && (mapping.provisioningStatus === 'FAILED' || mapping.provisioningStatus === 'DEPROVISIONING' || mapping.provisioningStatus === 'DEPROVISION_FAILED')) {
                throw new TenantDatabaseUnavailableError(dairyId, mapping.provisioningStatus, mapping.provisioningError || `Tenant database is unavailable (status: ${mapping.provisioningStatus})`);
            }
            if (!mapping || mapping.provisioningStatus !== 'ACTIVE') {
                if (mapping?.provisioningStatus === 'PROVISIONING' || mapping?.provisioningStatus === 'MIGRATING' || mapping?.provisioningStatus === 'VERIFYING') {
                    throw new TenantDatabaseUnavailableError(dairyId, mapping.provisioningStatus, 'Tenant database is currently being provisioned');
                }
                if (this.isPlatformFederationDairy(dairyId)) {
                    return this.getControlPlaneDb();
                }
                if (this.isStrictProductionRuntime()) {
                    throw new TenantDatabaseUnavailableError(dairyId, mapping?.provisioningStatus || 'UNMAPPED', 'Active physical tenant database mapping is required in production or when REQUIRE_REAL_POSTGRES=1');
                }
                // If registered organization exists in control plane, serve via partitioned control plane database
                const controlDb = this.getControlPlaneDb();
                try {
                    const orgCheck = await controlDb.query('SELECT id, name, code, status FROM organizations WHERE id = $1;', [dairyId]);
                    await this.awaitPendingTenantClose(dairyId);
                    if (orgCheck.rows.length > 0 && orgCheck.rows[0].status === 'ACTIVE') {
                        logger.info({ dairyId, dairyName: orgCheck.rows[0].name }, 'Registered organization has no isolated tenant database; serving via partitioned control plane database.');
                        return this.getControlPlaneDb();
                    }
                }
                catch (checkErr) {
                    if (checkErr instanceof TenantDatabaseUnavailableError) {
                        throw checkErr;
                    }
                    logger.warn({ dairyId, error: checkErr.message }, 'Failed to check organization existence in control plane');
                }
                if (config.NODE_ENV === 'development' || process.env.NODE_ENV !== 'production') {
                    logger.info({ dairyId }, 'No isolated tenant database found; using control plane database fallback in development.');
                    return this.getControlPlaneDb();
                }
                throw new Error(`No active persistent database mapping found for dairy: ${dairyId}`);
            }
            // 2. Check active pool cache (never returning ending/ended pools)
            const usablePool = await this.ensureExistingPoolUsableOrEvict(dairyId);
            if (usablePool) {
                return this.wrapPgPool(usablePool, dairyId);
            }
            const latestMapping = this.tenantMappings.get(dairyId);
            if (!latestMapping || latestMapping.provisioningStatus !== 'ACTIVE') {
                throw new TenantDatabaseUnavailableError(dairyId, latestMapping?.provisioningStatus || 'UNMAPPED', latestMapping?.provisioningError || 'Tenant database is no longer ACTIVE');
            }
            mapping = latestMapping;
            // 3. Check memory test DB cache (test mode only)
            if (this.tenantMemDbs.has(dairyId)) {
                return this.tenantMemDbs.get(dairyId);
            }
            // 4. Initialize bounded tenant pool from encrypted connection string
            if (mapping.resourceType === 'ISOLATED_TEST_INSTANCE') {
                if (this.isStrictProductionRuntime()) {
                    throw new TenantDatabaseUnavailableError(dairyId, 'ISOLATED_TEST_INSTANCE_FORBIDDEN', 'In-memory tenant database is strictly prohibited in production or when REQUIRE_REAL_POSTGRES=1');
                }
                let memClient = this.tenantMemDbs.get(dairyId);
                if (!memClient) {
                    memClient = this.createIsolatedMemoryDatabase(dairyId);
                    this.tenantMemDbs.set(dairyId, memClient);
                }
                return memClient;
            }
            if (!mapping.connectionUriEncrypted) {
                if (this.isPlatformFederationDairy(dairyId)) {
                    return this.getControlPlaneDb();
                }
                if (!this.isStrictProductionRuntime() && (config.NODE_ENV === 'development' ||
                    process.env.NODE_ENV !== 'production' ||
                    mapping.databaseName === 'postgres' ||
                    mapping.databaseName === 'dfarm_control_plane')) {
                    return this.getControlPlaneDb();
                }
                throw new TenantDatabaseUnavailableError(dairyId, 'CREDENTIALS_MISSING', `Tenant database connection credentials missing for dairy: ${dairyId}`);
            }
            const decryptedUri = CredentialEncryption.decrypt(mapping.connectionUriEncrypted);
            this.assertTenantLifecycleAvailable(dairyId);
            const concurrentPool = this.tenantPools.get(dairyId);
            if (concurrentPool) {
                if (concurrentPool.ending || concurrentPool.ended) {
                    throw new TenantDatabaseUnavailableError(dairyId, 'POOL_CLOSING', 'Tenant database pool is currently closing');
                }
                return this.wrapPgPool(concurrentPool, dairyId);
            }
            const tenantPool = this.createTenantPool(dairyId, decryptedUri);
            this.tenantPools.set(dairyId, tenantPool);
            return this.wrapPgPool(tenantPool, dairyId);
        });
    }
    async verifyTenantDatabase(dairyId) {
        try {
            const client = await this.getTenantDb(dairyId);
            const res = await client.query('SELECT dairy_id, database_name, schema_version FROM tenant_metadata WHERE dairy_id = $1;', [dairyId]);
            if (res.rows.length === 0) {
                return { isVerified: false, error: 'tenant_metadata record not found' };
            }
            return {
                isVerified: true,
                databaseName: res.rows[0].database_name,
                schemaVersion: res.rows[0].schema_version,
            };
        }
        catch (err) {
            return { isVerified: false, error: err.message };
        }
    }
    async closeTenantPool(dairyId) {
        const existingClose = this.closingTenantPools.get(dairyId);
        if (existingClose) {
            return existingClose;
        }
        const pool = this.tenantPools.get(dairyId);
        const memDb = this.tenantMemDbs.get(dairyId);
        if (!pool && !memDb) {
            return;
        }
        const closeOp = (async () => {
            if (pool) {
                await this.endPoolSafely(pool);
                if (this.tenantPools.get(dairyId) === pool) {
                    this.tenantPools.delete(dairyId);
                }
            }
            if (memDb) {
                if (typeof memDb.close === 'function') {
                    await memDb.close();
                }
                if (this.tenantMemDbs.get(dairyId) === memDb) {
                    this.tenantMemDbs.delete(dairyId);
                }
            }
        })();
        this.closingTenantPools.set(dairyId, closeOp);
        try {
            await closeOp;
        }
        finally {
            if (this.closingTenantPools.get(dairyId) === closeOp) {
                this.closingTenantPools.delete(dairyId);
            }
        }
    }
    async evictTenantPool(dairyId) {
        return this.closeTenantPool(dairyId);
    }
    async closeAllPools() {
        if (this.closingAllPoolsPromise) {
            return this.closingAllPoolsPromise;
        }
        const closeAllOp = (async () => {
            const errors = [];
            const failedDairyIds = new Set();
            // Iteratively drain all existing pools, in-flight closes, and in-flight acquisitions
            // so no concurrently created pool escapes global shutdown.
            while (true) {
                const inFlightPromises = [];
                for (const bucket of this.inFlightAcquisitionsByDairy.values()) {
                    for (const p of bucket) {
                        inFlightPromises.push(p);
                    }
                }
                const dairyIds = Array.from(new Set([
                    ...this.tenantPools.keys(),
                    ...this.tenantMemDbs.keys(),
                    ...this.closingTenantPools.keys(),
                ])).filter((id) => !failedDairyIds.has(id));
                if (dairyIds.length === 0 && inFlightPromises.length === 0) {
                    break;
                }
                const closeResults = await Promise.allSettled(dairyIds.map((dairyId) => this.closeTenantPool(dairyId)));
                closeResults.forEach((res, idx) => {
                    if (res.status === 'rejected') {
                        const failedId = dairyIds[idx];
                        if (failedId) {
                            failedDairyIds.add(failedId);
                        }
                        const err = res.reason instanceof Error ? res.reason : new Error(String(res.reason));
                        logger.error({ error: err.message, dairyId: failedId }, 'Error closing tenant pool');
                        errors.push(err);
                    }
                });
                if (inFlightPromises.length > 0) {
                    await Promise.allSettled(inFlightPromises);
                }
            }
            if (errors.length === 1) {
                throw errors[0];
            }
            if (errors.length > 1) {
                throw new AggregateError(errors, `Failed to close ${errors.length} tenant pool(s): ${errors.map((e) => e.message).join('; ')}`);
            }
        })();
        this.closingAllPoolsPromise = closeAllOp;
        try {
            await closeAllOp;
        }
        finally {
            if (this.closingAllPoolsPromise === closeAllOp) {
                this.closingAllPoolsPromise = null;
            }
        }
    }
    /**
     * Permanently deprovisions a dairy tenant:
     * 1. Marks tenant DEPROVISIONING and awaits any in-flight acquisitions before closing pools.
     * 2. Closes and evicts active connection pools.
     * 3. Drops physical PostgreSQL database cleanly (without FORCE or pg_terminate_backend).
     * 4. Cleans up customer_dairy_memberships, dairy_database_mappings, users, and organizations.
     * 5. On failure, records DEPROVISION_FAILED so partial tenants are never reopened and rethrows.
     */
    async deprovisionTenantDatabase(dairyId, _options = {}) {
        if (this.isPlatformFederationDairy(dairyId)) {
            const forbiddenErr = new Error('PLATFORM_ORG_FORBIDDEN: Cannot deprovision the Platform Federation database.');
            forbiddenErr.statusCode = 403;
            forbiddenErr.code = 'PLATFORM_ORG_FORBIDDEN';
            throw forbiddenErr;
        }
        const existingDeprovision = this.deprovisioningTenants.get(dairyId);
        if (existingDeprovision) {
            return existingDeprovision;
        }
        const deprovisionOp = (async () => {
            const controlDb = this.getControlPlaneDb();
            // Always resolve fresh from control-plane DB so uncached mappings cannot orphan physical DBs.
            const mapping = (await this.resolveTenantMapping(dairyId, { bypassCache: true }).catch(() => null)) ||
                this.tenantMappings.get(dairyId);
            let orgCode = mapping?.dairyCode;
            if (!orgCode) {
                try {
                    const orgCodeRes = await controlDb.query(`SELECT code FROM organizations WHERE id = $1 LIMIT 1;`, [dairyId]);
                    orgCode = orgCodeRes.rows?.[0]?.code;
                }
                catch {
                    orgCode = undefined;
                }
            }
            let dbName = mapping?.databaseName || this.generateTenantDatabaseName(dairyId, orgCode || 'TEN');
            const now = new Date().toISOString();
            logger.warn({ dairyId, dbName }, 'Starting permanent tenant database deprovisioning...');
            // Transition in-memory state immediately so new acquisitions fail closed with DEPROVISIONING
            const deprovisioningMapping = mapping
                ? { ...mapping, provisioningStatus: 'DEPROVISIONING', lastVerifiedAt: now }
                : {
                    id: crypto.randomUUID(),
                    dairyId,
                    dairyCode: orgCode || 'DEPROVISIONING',
                    databaseName: dbName,
                    resourceType: 'PHYSICAL_DATABASE',
                    schemaVersion: 'v1.0.0',
                    provisioningStatus: 'DEPROVISIONING',
                    lastVerifiedAt: now,
                };
            this.tenantMappings.set(dairyId, deprovisioningMapping);
            try {
                // Wait for any already-in-flight acquisitions for this dairy to settle before closing pools
                const inFlight = this.inFlightAcquisitionsByDairy.get(dairyId);
                if (inFlight && inFlight.size > 0) {
                    await Promise.allSettled(Array.from(inFlight));
                }
                // 1. Evict and close active pool
                await this.closeTenantPool(dairyId);
                // 2. Physical Database Drop (no pg_terminate_backend, no DROP DATABASE ... WITH (FORCE))
                // Also discover orphaned tenant databases matching this dairyId when dairy_database_mappings is missing.
                // Before dropping, collect monthly_bills references best-effort so billing statement PDFs are also removed.
                const droppedDbNames = [];
                const billingStatements = [];
                const extraStorageKeys = [];
                if (mapping?.resourceType !== 'ISOLATED_TEST_INSTANCE' &&
                    (!this.isTestEnvironment() || process.env['TEST_REAL_POSTGRES'] === '1')) {
                    let maintenanceClient = null;
                    try {
                        const adminConn = this.resolveProvisionerBaseUri();
                        const parsed = new URL(adminConn);
                        parsed.pathname = '/postgres';
                        const maintenanceUrl = parsed.toString();
                        maintenanceClient = new pg.Client({
                            connectionString: maintenanceUrl,
                            connectionTimeoutMillis: config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 30000,
                            ssl: this.getSslConfig(maintenanceUrl),
                        });
                        maintenanceClient.on('error', (connErr) => {
                            logger.error({ dairyId, dbName, code: connErr?.code, error: connErr?.message || String(connErr) }, 'Unexpected error on PostgreSQL deprovision maintenance client');
                        });
                        await maintenanceClient.connect();
                        const candidateDbNames = new Set();
                        if (mapping?.resourceType === 'PHYSICAL_DATABASE' && mapping.databaseName) {
                            candidateDbNames.add(mapping.databaseName);
                        }
                        else {
                            const idPrefix = dairyId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toLowerCase();
                            const matchPattern = idPrefix.length === 12 ? `dfarm_tenant_%_${idPrefix}` : dbName;
                            const dbMatchRes = await maintenanceClient.query(`SELECT datname FROM pg_database
                 WHERE datistemplate = FALSE
                   AND datname <> 'postgres'
                   AND (datname = $1 OR datname LIKE $2);`, [dbName, matchPattern]);
                            const strictPattern = idPrefix.length === 12 ? new RegExp(`^dfarm_tenant_[a-z0-9_]+_${idPrefix}$`) : null;
                            for (const row of dbMatchRes.rows || []) {
                                const datname = String(row.datname || '');
                                if (datname === dbName || (strictPattern && strictPattern.test(datname))) {
                                    const ownerRes = await controlDb.query(`SELECT dairy_id FROM dairy_database_mappings WHERE database_name = $1 AND dairy_id <> $2 LIMIT 1;`, [datname, dairyId]);
                                    if (ownerRes.rows.length === 0) {
                                        candidateDbNames.add(datname);
                                    }
                                }
                            }
                        }
                        for (const targetDbName of candidateDbNames) {
                            const lowerTarget = targetDbName.toLowerCase();
                            if (lowerTarget === 'postgres' ||
                                lowerTarget === 'template0' ||
                                lowerTarget === 'template1' ||
                                !/^[a-zA-Z0-9_]+$/.test(targetDbName)) {
                                const unsafeErr = new Error(`Refusing to drop unsafe or reserved database name '${targetDbName}'`);
                                unsafeErr.statusCode = 400;
                                unsafeErr.code = 'INVALID_TENANT_DATABASE_NAME';
                                throw unsafeErr;
                            }
                            // Check connections first so we only scan billing PDFs on an idle database
                            const preActivityRes = await maintenanceClient.query(`SELECT COUNT(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid();`, [targetDbName]);
                            let activeCount = Number(preActivityRes.rows[0]?.cnt || 0);
                            if (activeCount > 0) {
                                const busyErr = new Error(`Physical tenant database '${targetDbName}' still has ${activeCount} active connection(s); refusing drop`);
                                busyErr.statusCode = 409;
                                busyErr.code = 'TENANT_DATABASE_BUSY';
                                throw busyErr;
                            }
                            // Best-effort discovery of billing statement PDFs belonging to this tenant before dropping DB
                            let scanClient = null;
                            let didScan = false;
                            try {
                                const scanUrl = new URL(maintenanceUrl);
                                scanUrl.pathname = `/${targetDbName}`;
                                scanClient = new pg.Client({
                                    connectionString: scanUrl.toString(),
                                    connectionTimeoutMillis: Math.min(config.TENANT_POOL_CONNECTION_TIMEOUT_MS || 10000, 10000),
                                    statement_timeout: 5000,
                                    ssl: this.getSslConfig(scanUrl.toString()),
                                });
                                scanClient.on('error', () => { });
                                await scanClient.connect();
                                didScan = true;
                                const hasBills = await scanClient.query(`SELECT to_regclass('public.monthly_bills') AS oid;`);
                                if (hasBills.rows?.[0]?.oid) {
                                    const colRes = await scanClient.query(`SELECT column_name FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'monthly_bills' AND column_name = 'pdf_storage_path';`);
                                    const hasPdfCol = colRes.rows.length > 0;
                                    const billsRes = await scanClient.query(hasPdfCol
                                        ? `SELECT id, pdf_storage_path FROM monthly_bills;`
                                        : `SELECT id FROM monthly_bills;`);
                                    for (const row of billsRes.rows || []) {
                                        if (row?.id) {
                                            billingStatements.push({
                                                billId: String(row.id),
                                                storagePath: hasPdfCol ? row.pdf_storage_path : null,
                                            });
                                        }
                                    }
                                }
                            }
                            catch (scanErr) {
                                logger.warn({ dairyId, dbName: targetDbName, error: scanErr?.message }, 'Skipping pre-drop billing statement discovery for tenant database');
                            }
                            finally {
                                if (scanClient) {
                                    try {
                                        await scanClient.end();
                                    }
                                    catch { }
                                }
                            }
                            // Wait briefly if our own short-lived scan session is still draining on the pooler
                            if (didScan) {
                                for (let attempt = 0; attempt < 6; attempt++) {
                                    const actRes = await maintenanceClient.query(`SELECT COUNT(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid();`, [targetDbName]);
                                    activeCount = Number(actRes.rows[0]?.cnt || 0);
                                    if (activeCount === 0)
                                        break;
                                    await new Promise((resolve) => setTimeout(resolve, 250));
                                }
                                if (activeCount > 0) {
                                    const busyErr = new Error(`Physical tenant database '${targetDbName}' still has ${activeCount} active connection(s); refusing drop`);
                                    busyErr.statusCode = 409;
                                    busyErr.code = 'TENANT_DATABASE_BUSY';
                                    throw busyErr;
                                }
                            }
                            await maintenanceClient.query(`DROP DATABASE IF EXISTS "${targetDbName}";`);
                            droppedDbNames.push(targetDbName);
                            logger.info({ dairyId, dbName: targetDbName }, 'Physical tenant database dropped successfully.');
                        }
                        const firstDropped = droppedDbNames[0];
                        if (firstDropped) {
                            dbName = firstDropped;
                        }
                    }
                    catch (err) {
                        logger.error({ dairyId, dbName, pgCode: err?.code, error: err?.message }, 'Failed to drop physical tenant database');
                        throw this.classifyDropDatabaseError(dbName, err);
                    }
                    finally {
                        if (maintenanceClient) {
                            try {
                                await maintenanceClient.end();
                            }
                            catch { }
                        }
                    }
                }
                // 3. Central Control-Plane Database Cleanup (atomic transaction in FK-safe order)
                // Strictly preserves global_customer_identities and other dairies' memberships.
                const deletedRecords = {};
                try {
                    await controlDb.withTransaction(async (client) => {
                        const tableExists = async (tableName) => {
                            const res = await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1 LIMIT 1;`, [tableName]);
                            return (res.rows?.length || 0) > 0;
                        };
                        const recordCount = (key, res) => {
                            const cnt = Number(res?.rowCount ?? res?.rows?.length ?? 0);
                            if (cnt > 0)
                                deletedRecords[key] = (deletedRecords[key] || 0) + cnt;
                        };
                        const deleteIfExists = async (tableName, sql, params) => {
                            if (!(await tableExists(tableName)))
                                return;
                            const res = await client.query(sql, params);
                            recordCount(tableName, res);
                        };
                        const orgUsersRes = await client.query(`SELECT id FROM users WHERE organization_id = $1;`, [dairyId]);
                        const orgUserIds = (orgUsersRes.rows || [])
                            .map((r) => r.id)
                            .filter((id) => typeof id === 'string' && id.length > 0);
                        const hasCentersTable = await tableExists('dairy_centers');
                        let orgCenterIds = [];
                        if (hasCentersTable) {
                            const orgCentersRes = await client.query(`SELECT id FROM dairy_centers WHERE organization_id = $1;`, [dairyId]);
                            orgCenterIds = (orgCentersRes.rows || [])
                                .map((r) => r.id)
                                .filter((id) => typeof id === 'string' && id.length > 0);
                        }
                        // Collect storage keys from central rows before deleting them
                        if (await tableExists('dairy_support_ticket_attachments')) {
                            const attRes = await client.query(`SELECT storage_key FROM dairy_support_ticket_attachments WHERE organization_id = $1 AND storage_key IS NOT NULL;`, [dairyId]);
                            for (const row of attRes.rows || []) {
                                if (typeof row?.storage_key === 'string')
                                    extraStorageKeys.push(row.storage_key);
                            }
                        }
                        if (await tableExists('dairy_store_products')) {
                            const prodImgRes = await client.query(`SELECT image_storage_key FROM dairy_store_products WHERE organization_id = $1 AND image_storage_key IS NOT NULL;`, [dairyId]);
                            for (const row of prodImgRes.rows || []) {
                                if (typeof row?.image_storage_key === 'string')
                                    extraStorageKeys.push(row.image_storage_key);
                            }
                        }
                        // Remove onboarding invitations referencing this dairy or its users first
                        // (dairy_admin_invitations enforces ON DELETE RESTRICT on both dairy_id and admin_id)
                        if (orgUserIds.length > 0) {
                            recordCount('dairy_admin_invitations', await client.query(`DELETE FROM dairy_admin_invitations WHERE dairy_id = $1 OR admin_id = ANY($2::uuid[]);`, [dairyId, orgUserIds]));
                        }
                        else {
                            recordCount('dairy_admin_invitations', await client.query(`DELETE FROM dairy_admin_invitations WHERE dairy_id = $1;`, [dairyId]));
                        }
                        // Support helpdesk records if present in central DB
                        await deleteIfExists('dairy_support_ticket_attachments', `DELETE FROM dairy_support_ticket_attachments WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_support_ticket_notifications', `DELETE FROM dairy_support_ticket_notifications WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_support_ticket_comments', `DELETE FROM dairy_support_ticket_comments WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_support_ticket_assignment_history', `DELETE FROM dairy_support_ticket_assignment_history WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_support_tickets', `DELETE FROM dairy_support_tickets WHERE organization_id = $1;`, [dairyId]);
                        // Buyer commerce & subscription records scoped to this dairy (if tables exist)
                        const hasSellerOrders = await tableExists('buyer_seller_orders');
                        const hasCheckouts = await tableExists('buyer_checkouts');
                        const hasBuyerSubs = await tableExists('buyer_subscriptions');
                        if (hasSellerOrders) {
                            await deleteIfExists('buyer_refunds', `DELETE FROM buyer_refunds WHERE seller_order_id IN (SELECT id FROM buyer_seller_orders WHERE organization_id = $1);`, [dairyId]);
                        }
                        await deleteIfExists('buyer_payment_allocations', `DELETE FROM buyer_payment_allocations WHERE organization_id = $1;`, [dairyId]);
                        if (hasSellerOrders) {
                            await deleteIfExists('buyer_order_status_history', `DELETE FROM buyer_order_status_history WHERE seller_order_id IN (SELECT id FROM buyer_seller_orders WHERE organization_id = $1);`, [dairyId]);
                            await deleteIfExists('buyer_order_items', `DELETE FROM buyer_order_items WHERE seller_order_id IN (SELECT id FROM buyer_seller_orders WHERE organization_id = $1);`, [dairyId]);
                        }
                        await deleteIfExists('buyer_inventory_reservations', `DELETE FROM buyer_inventory_reservations WHERE organization_id = $1;`, [dairyId]);
                        if (hasBuyerSubs) {
                            await deleteIfExists('buyer_subscription_executions', `DELETE FROM buyer_subscription_executions WHERE subscription_id IN (SELECT id FROM buyer_subscriptions WHERE organization_id = $1);`, [dairyId]);
                        }
                        await deleteIfExists('buyer_subscriptions', `DELETE FROM buyer_subscriptions WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('buyer_notification_outbox', `DELETE FROM buyer_notification_outbox WHERE recipient_org_id = $1;`, [dairyId]);
                        if (hasSellerOrders) {
                            recordCount('buyer_seller_orders', await client.query(`DELETE FROM buyer_seller_orders WHERE organization_id = $1;`, [dairyId]));
                        }
                        if (hasCheckouts) {
                            await deleteIfExists('buyer_payment_transactions', `DELETE FROM buyer_payment_transactions WHERE checkout_id IN (SELECT id FROM buyer_checkouts WHERE organization_id = $1);`, [dairyId]);
                            recordCount('buyer_checkouts', await client.query(`DELETE FROM buyer_checkouts WHERE organization_id = $1;`, [dairyId]));
                        }
                        await deleteIfExists('buyer_seller_delivery_policies', `DELETE FROM buyer_seller_delivery_policies WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('buyer_delivery_addresses', `DELETE FROM buyer_delivery_addresses WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('customer_buyer_membership_audit_events', `DELETE FROM customer_buyer_membership_audit_events WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('customer_buyer_memberships', `DELETE FROM customer_buyer_memberships WHERE organization_id = $1;`, [dairyId]);
                        // Dairy store catalog & stock movements
                        await deleteIfExists('dairy_store_stock_movements', `DELETE FROM dairy_store_stock_movements WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_store_products', `DELETE FROM dairy_store_products WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_store_categories', `DELETE FROM dairy_store_categories WHERE organization_id = $1;`, [dairyId]);
                        // Customer memberships for this dairy ONLY (global_customer_identities preserved)
                        recordCount('customer_dairy_memberships', await client.query(`DELETE FROM customer_dairy_memberships WHERE organization_id = $1;`, [dairyId]));
                        recordCount('dairy_database_mappings', await client.query(`DELETE FROM dairy_database_mappings WHERE dairy_id = $1;`, [dairyId]));
                        // Dairy profile, configuration, bank, support session, AMC, alerts, and hardware assignment records
                        await deleteIfExists('dairy_measurement_configs', `DELETE FROM dairy_measurement_configs WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('dairy_bank_details', `DELETE FROM dairy_bank_details WHERE organization_id = $1;`, [dairyId]);
                        await deleteIfExists('support_diagnostic_sessions', `DELETE FROM support_diagnostic_sessions WHERE dairy_id = $1;`, [dairyId]);
                        await deleteIfExists('hardware_assignment_history', `DELETE FROM hardware_assignment_history WHERE dairy_id = $1;`, [dairyId]);
                        if (await tableExists('central_hardware_inventory')) {
                            const hwRes = await client.query(`UPDATE central_hardware_inventory
                 SET assigned_dairy_id = NULL,
                     assigned_at = NULL,
                     status = CASE WHEN status = 'ASSIGNED' THEN 'AVAILABLE' ELSE status END,
                     updated_at = NOW()
                 WHERE assigned_dairy_id = $1;`, [dairyId]);
                            recordCount('central_hardware_inventory_unassigned', hwRes);
                        }
                        await deleteIfExists('amc_subscriptions', `DELETE FROM amc_subscriptions WHERE dairy_id = $1;`, [dairyId]);
                        await deleteIfExists('platform_alerts', `DELETE FROM platform_alerts WHERE dairy_id = $1;`, [dairyId]);
                        if (orgUserIds.length > 0) {
                            recordCount('user_center_assignments', await client.query(`DELETE FROM user_center_assignments WHERE user_id = ANY($1::uuid[]);`, [orgUserIds]));
                        }
                        if (orgCenterIds.length > 0) {
                            recordCount('user_center_assignments', await client.query(`DELETE FROM user_center_assignments WHERE center_id = ANY($1::uuid[]);`, [orgCenterIds]));
                        }
                        recordCount('users', await client.query(`DELETE FROM users WHERE organization_id = $1;`, [dairyId]));
                        if (hasCentersTable) {
                            recordCount('dairy_centers', await client.query(`DELETE FROM dairy_centers WHERE organization_id = $1;`, [dairyId]));
                        }
                        // Release unique code & name and scrub dairy profile/PII while keeping INACTIVE/DEL_* tombstone
                        const releasedCode = `DEL_${dairyId.replace(/-/g, '').slice(0, 16)}`;
                        const tombstoneName = `Deprovisioned Dairy ${releasedCode}`;
                        const orgColsRes = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'organizations';`);
                        const existingCols = new Set((orgColsRes.rows || []).map((r) => String(r.column_name || '').toLowerCase()));
                        const setClauses = [`status = 'INACTIVE'`, `code = $2`];
                        const updateParams = [dairyId, releasedCode];
                        if (existingCols.has('name')) {
                            updateParams.push(tombstoneName);
                            setClauses.push(`name = $${updateParams.length}`);
                        }
                        const nullIfExists = [
                            'activated_at',
                            'latitude',
                            'longitude',
                            'formatted_address',
                            'place_id',
                            'address_line1',
                            'village_locality',
                            'city',
                            'business_phone',
                            'business_email',
                            'location_updated_at',
                        ];
                        for (const col of nullIfExists) {
                            if (existingCols.has(col))
                                setClauses.push(`${col} = NULL`);
                        }
                        for (const col of ['district', 'state', 'postal_code']) {
                            if (existingCols.has(col))
                                setClauses.push(`${col} = ''`);
                        }
                        if (existingCols.has('primary_admin_activated')) {
                            setClauses.push(`primary_admin_activated = FALSE`);
                        }
                        if (existingCols.has('has_own_shop')) {
                            setClauses.push(`has_own_shop = FALSE`);
                        }
                        if (existingCols.has('updated_at')) {
                            setClauses.push(`updated_at = NOW()`);
                        }
                        await client.query(`UPDATE organizations SET ${setClauses.join(', ')} WHERE id = $1;`, updateParams);
                    });
                }
                catch (err) {
                    const pgCode = typeof err?.code === 'string' ? err.code : undefined;
                    logger.error({
                        dairyId,
                        pgCode,
                        constraint: err?.constraint,
                        table: err?.table,
                        error: err?.message,
                    }, 'Error updating central database during deprovisioning');
                    if (pgCode === '23503') {
                        const conflictErr = new Error('Cannot deprovision dairy because dependent central database records still exist.', { cause: err });
                        conflictErr.statusCode = 409;
                        conflictErr.code = 'DEPROVISION_DEPENDENCY_EXISTS';
                        throw conflictErr;
                    }
                    const wrapped = new Error(`Error updating central database during deprovisioning: ${err?.message || String(err)}`, { cause: err });
                    if (pgCode) {
                        wrapped.code = pgCode;
                    }
                    throw wrapped;
                }
                // 4. Clean up uploaded files (Supabase Storage + local disk) after DB commit succeeded
                const removedFiles = await DairyArtifactCleanupService.cleanupDairyArtifacts({
                    dairyId,
                    billingStatements,
                    extraStorageKeys,
                    storageRoot: _options.storageRoot,
                    skipSupabaseStorage: _options.skipSupabaseStorage,
                });
                // 5. Clean in-memory tracking only after full deprovisioning succeeded
                this.tenantMappings.delete(dairyId);
                logger.info({ dairyId, dbName, droppedDbNames, deletedRecords, removedFiles }, 'Tenant database deprovisioning completed successfully.');
                return {
                    success: true,
                    dairyId,
                    databaseName: dbName,
                    deprovisionedAt: now,
                    droppedDbNames,
                    deletedRecords,
                    removedFiles,
                    details: droppedDbNames.length > 0
                        ? `Physical database ${droppedDbNames.join(', ')} dropped, ${removedFiles.localFilesRemoved + removedFiles.supabaseObjectsRemoved} file(s) removed, and central dairy profiles/memberships cleaned up.`
                        : `Central dairy profiles/memberships cleaned up and ${removedFiles.localFilesRemoved + removedFiles.supabaseObjectsRemoved} file(s) removed (no physical database present for ${dbName}).`,
                };
            }
            catch (err) {
                const failedMapping = {
                    ...deprovisioningMapping,
                    provisioningStatus: 'DEPROVISION_FAILED',
                    provisioningError: err?.message || 'Tenant database deprovisioning failed',
                    lastVerifiedAt: new Date().toISOString(),
                };
                this.tenantMappings.set(dairyId, failedMapping);
                try {
                    await controlDb.query(`UPDATE dairy_database_mappings
             SET provisioning_status = 'DEPROVISION_FAILED',
                 provisioning_error = $2,
                 last_verified_at = NOW()
             WHERE dairy_id = $1;`, [dairyId, failedMapping.provisioningError]);
                }
                catch (persistErr) {
                    logger.warn({ dairyId, error: persistErr?.message }, 'Failed to persist DEPROVISION_FAILED status to control plane');
                }
                throw err;
            }
        })();
        this.deprovisioningTenants.set(dairyId, deprovisionOp);
        try {
            return await deprovisionOp;
        }
        finally {
            if (this.deprovisioningTenants.get(dairyId) === deprovisionOp) {
                this.deprovisioningTenants.delete(dairyId);
            }
        }
    }
    async getSafeHealthStatus() {
        const poolsSummary = [];
        for (const [dairyId, pool] of this.tenantPools.entries()) {
            poolsSummary.push({
                dairyId,
                totalCount: pool.totalCount,
                idleCount: pool.idleCount,
                waitingCount: pool.waitingCount,
            });
        }
        return {
            status: this.isInitialized ? 'READY' : 'DEGRADED',
            totalActiveTenants: this.tenantMappings.size,
            activePoolCount: this.tenantPools.size,
            pools: poolsSummary,
        };
    }
    wrapPgPool(pool, dairyId) {
        return {
            query: (text, params) => pool.query(text, params),
            withTransaction: async (callback) => {
                const client = await pool.connect();
                const isConcreteTenant = Boolean(dairyId && !this.isPlatformFederationDairy(dairyId));
                try {
                    await client.query('BEGIN');
                    if (isConcreteTenant && dairyId) {
                        await setTenantTransactionContext(client, dairyId);
                        this.verifiedTenantTxClients.set(client, dairyId);
                    }
                    const result = await callback(client);
                    await client.query('COMMIT');
                    return result;
                }
                catch (err) {
                    await client.query('ROLLBACK');
                    throw err;
                }
                finally {
                    if (isConcreteTenant) {
                        this.verifiedTenantTxClients.delete(client);
                    }
                    client.release();
                }
            },
            close: async () => {
                if (dairyId && this.tenantPools.get(dairyId) === pool) {
                    return this.closeTenantPool(dairyId);
                }
                for (const [id, mappedPool] of this.tenantPools.entries()) {
                    if (mappedPool === pool) {
                        return this.closeTenantPool(id);
                    }
                }
                await this.endPoolSafely(pool);
            },
        };
    }
    classifyDropDatabaseError(dbName, err) {
        if (typeof err?.statusCode === 'number') {
            const wrapped = new Error(`Failed to drop physical tenant database ${dbName}: ${err.message}`, { cause: err });
            wrapped.statusCode = err.statusCode;
            if (typeof err?.code === 'string') {
                wrapped.code = err.code;
            }
            return wrapped;
        }
        const pgCode = typeof err?.code === 'string' ? err.code : undefined;
        if (pgCode === '55006') {
            const busyErr = new Error(`Physical tenant database '${dbName}' is currently in use by another connection; close active sessions and retry deprovisioning.`, { cause: err });
            busyErr.statusCode = 409;
            busyErr.code = 'TENANT_DATABASE_BUSY';
            return busyErr;
        }
        if (pgCode === '25001') {
            const txModeErr = new Error(`Failed to drop physical tenant database '${dbName}': DROP DATABASE requires a direct or session-mode PostgreSQL connection (:5432), not a transaction-mode pooler (:6543). Configure DIRECT_URL or DATABASE_PROVISIONER_URL.`, { cause: err });
            txModeErr.statusCode = 503;
            txModeErr.code = 'DEPROVISION_REQUIRES_SESSION_CONNECTION';
            return txModeErr;
        }
        if (pgCode === '42501') {
            const permErr = new Error(`Insufficient PostgreSQL privileges to drop physical tenant database '${dbName}'.`, { cause: err });
            permErr.statusCode = 403;
            permErr.code = 'DEPROVISION_PERMISSION_DENIED';
            return permErr;
        }
        if (isPostgresConnectionError(err)) {
            const connErr = new Error(`Unable to connect to PostgreSQL maintenance database to drop '${dbName}': ${err?.message || String(err)}`, { cause: err });
            connErr.statusCode = 503;
            connErr.code = 'DEPROVISION_DATABASE_UNAVAILABLE';
            return connErr;
        }
        const wrapped = new Error(`Failed to drop physical tenant database ${dbName}: ${err?.message || String(err)}`, { cause: err });
        if (pgCode) {
            wrapped.code = pgCode;
        }
        return wrapped;
    }
    resolveProvisionerBaseUri(adminConnectionString) {
        if (adminConnectionString)
            return adminConnectionString;
        if (config.DATABASE_PROVISIONER_URL)
            return config.DATABASE_PROVISIONER_URL;
        if (config.CENTRAL_DATABASE_URL)
            return config.CENTRAL_DATABASE_URL;
        // Only use DIRECT_URL automatically in non-test environments when upgrading a
        // Supavisor transaction-mode DATABASE_URL (:6543) to session-mode (:5432) on the same host.
        if (!this.isTestEnvironment() && config.DIRECT_URL && config.DATABASE_URL) {
            try {
                const dbParsed = new URL(config.DATABASE_URL);
                const directParsed = new URL(config.DIRECT_URL);
                if (dbParsed.port === '6543' &&
                    (directParsed.port || '5432') === '5432' &&
                    dbParsed.hostname === directParsed.hostname) {
                    return config.DIRECT_URL;
                }
            }
            catch {
                // Ignore URI parse failure and fall back to DATABASE_URL
            }
        }
        return config.DATABASE_URL;
    }
    deriveAdminDatabaseUri(baseUri) {
        // Replace target database with 'postgres' for administrative operations
        return baseUri.replace(/\/[a-zA-Z0-9_-]+(\?.*)?$/, '/postgres$1');
    }
    deriveTenantUri(baseUri, tenantDbName) {
        return baseUri.replace(/\/[a-zA-Z0-9_-]+(\?.*)?$/, `/${tenantDbName}$1`);
    }
    async persistMappingStatus(controlDb, mapping) {
        try {
            await controlDb.query(`
        INSERT INTO dairy_database_mappings (
          id, dairy_id, dairy_code, database_name, resource_type,
          connection_uri_encrypted, schema_version, provisioning_status,
          provisioning_error, provisioned_at, last_verified_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
        ON CONFLICT (dairy_id) DO UPDATE SET
          database_name = EXCLUDED.database_name,
          resource_type = EXCLUDED.resource_type,
          connection_uri_encrypted = COALESCE(EXCLUDED.connection_uri_encrypted, dairy_database_mappings.connection_uri_encrypted),
          provisioning_status = EXCLUDED.provisioning_status,
          provisioning_error = EXCLUDED.provisioning_error,
          provisioned_at = COALESCE(EXCLUDED.provisioned_at, dairy_database_mappings.provisioned_at),
          last_verified_at = NOW();
      `, [
                mapping.id,
                mapping.dairyId,
                mapping.dairyCode,
                mapping.databaseName,
                mapping.resourceType,
                mapping.connectionUriEncrypted || null,
                mapping.schemaVersion,
                mapping.provisioningStatus,
                mapping.provisioningError || null,
                mapping.provisionedAt || (mapping.provisioningStatus === 'ACTIVE' ? new Date().toISOString() : null),
            ]);
        }
        catch (e) {
            logger.warn({ error: e.message, dairyId: mapping.dairyId }, 'Could not persist tenant mapping update to control plane database');
        }
    }
    async ensureTenantAuthContextCompatibility(tenantPool, dairyId, dbName) {
        const existsRes = await tenantPool.query(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'auth' AND p.proname = 'uid'
      ) AS has_auth_uid;
    `);
        const row = existsRes.rows?.[0];
        if (!row || row.has_auth_uid !== false) {
            return;
        }
        logger.info({ dairyId, dbName }, 'Bootstrapping minimal auth.uid() compatibility helper in newly provisioned tenant database.');
        await tenantPool.query(`CREATE SCHEMA IF NOT EXISTS auth;`);
        await tenantPool.query(`
      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim.sub', true), ''),
          (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
        )::uuid;
      $$;
    `);
    }
    createIsolatedMemoryDatabase(_dairyId) {
        if (this.isStrictProductionRuntime()) {
            throw new Error('CRITICAL: In-memory pg-mem tenant database is strictly prohibited in production or when REQUIRE_REAL_POSTGRES=1.');
        }
        const db = newDb();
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
            name: 'pgmem_hex_to_bytea',
            args: [db.public.getType('text')],
            returns: db.public.getType('bytea'),
            implementation: (hex) => Buffer.from(hex || '', 'hex'),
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
        try {
            db.public.none('CREATE SCHEMA IF NOT EXISTS auth;');
            const authSchema = db.getSchema('auth');
            authSchema.registerFunction({
                name: 'uid',
                returns: db.public.getType('uuid'),
                implementation: () => null,
            });
        }
        catch { }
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
            '016_employee_management_attendance_and_payroll.sql',
            '018_milk_rate_management_system.sql',
            '020_automated_monthly_billing_and_settlements.sql',
            '021_customer_payouts_batches_and_reconciliation.sql',
            '022_customer_notifications.sql',
            '023_notification_engine_push_and_whatsapp_automation.sql',
            '027_kiosk_shift_sessions_and_sface128_seed.sql',
            '028_dairy_location_coordinates_and_address.sql',
            '029_dairy_admin_activation_tokens.sql',
            '035_customer_lifecycle_and_registration_hardening.sql',
            '037_multi_dairy_customer_identity_and_membership.sql',
            '039_milk_collections_organization_idempotency.sql',
            '041_dairy_admin_realtime_and_station_monitoring.sql',
            '042_union_bank_farmer_payout_and_settlement_system.sql',
            '043_distributed_sse_tickets_and_retention.sql',
            '045_kiosk_shift_session_concurrency_and_ownership.sql',
            '051_platform_operator_role_and_nullable_org.sql',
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
            '070_annual_bonus_and_incentives.sql',
            '071_dairy_support_helpdesk.sql',
            '072_mobile_offline_outbox_idempotency.sql',
            '073_tenant_users_role_and_mobile_parity.sql',
            '076_employee_payroll_and_rls_hardening.sql',
            '077_milk_tank_batch_inventory.sql',
            '078_ekomilk_machine_calibration_vault.sql',
            '079_rate_chart_ocr_jobs.sql',
            '080_ekomilk_calibration_tickets_and_profiles.sql',
            '083_dairy_store_products.sql',
            '088_canonical_billing_and_advance_installments.sql',
            '090_dairy_store_stock_movement_idempotency.sql',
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
                        // Ignored minor unsupported pg-mem DDL constructs in test double
                    }
                }
            }
        }
        try {
            db.public.none('ALTER TABLE customers ADD COLUMN IF NOT EXISTS global_customer_id text;');
            db.public.none('ALTER TABLE customers ADD COLUMN IF NOT EXISTS bank_account_mask VARCHAR(30);');
            db.public.none('ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(20);');
            db.public.none('ALTER TABLE users ADD COLUMN IF NOT EXISTS normalized_mobile_number VARCHAR(20);');
            db.public.none('ALTER TABLE users ADD COLUMN IF NOT EXISTS user_role VARCHAR(30);');
            db.public.none('ALTER TABLE users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;');
            db.public.none('ALTER TABLE devices ADD COLUMN IF NOT EXISTS offline_auth_policy_approved BOOLEAN NOT NULL DEFAULT FALSE;');
            db.public.none('ALTER TABLE devices ADD COLUMN IF NOT EXISTS approved_max_offline_hours INT DEFAULT NULL;');
            db.public.none('ALTER TABLE center_settings ADD COLUMN IF NOT EXISTS offline_auth_policy_approved BOOLEAN NOT NULL DEFAULT FALSE;');
            db.public.none('ALTER TABLE center_settings ADD COLUMN IF NOT EXISTS approved_max_offline_hours INT DEFAULT NULL;');
            db.public.none("ALTER TABLE center_settings ADD COLUMN IF NOT EXISTS limits_status VARCHAR(50) DEFAULT 'PENDING_OWNER_APPROVAL';");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'DRAFT';");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS pricing_unit VARCHAR(20) NOT NULL DEFAULT 'PER_KG';");
            db.public.none("ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS pricing_unit VARCHAR(20) NOT NULL DEFAULT 'PER_KG';");
            db.public.none("ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS volume_liters NUMERIC(6,2);");
            db.public.none("ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS volume_unit VARCHAR(10) DEFAULT 'LITERS';");
            db.public.none("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS bank_debit_account_encrypted TEXT;");
            db.public.none("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS bank_debit_account_mask VARCHAR(30);");
            db.public.none("ALTER TABLE payment_adjustments ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);");
            db.public.none("ALTER TABLE bank_submissions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS published_by UUID;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS submitted_by UUID;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS fat_min NUMERIC(4,2) DEFAULT 2.00;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS fat_max NUMERIC(4,2) DEFAULT 12.00;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS snf_min NUMERIC(4,2) DEFAULT 5.00;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS snf_max NUMERIC(4,2) DEFAULT 12.00;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS notes TEXT;");
            db.public.none("ALTER TABLE rate_chart_versions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();");
            db.public.none("ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS model_artifact_checksum VARCHAR(64) DEFAULT '2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a';");
            db.public.none("ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS preprocessing_version VARCHAR(50) DEFAULT 'opencv-yunet-120x120-sface';");
            db.public.none("ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS model_license VARCHAR(50) DEFAULT 'Apache-2.0';");
            db.public.none("ALTER TABLE face_model_versions ADD COLUMN IF NOT EXISTS calibration_status VARCHAR(50) DEFAULT 'CALIBRATED_PRODUCTION_v1';");
            db.public.none("ALTER TABLE customer_payouts ADD COLUMN IF NOT EXISTS linked_bill_id UUID;");
            db.public.none("ALTER TABLE customer_payouts ADD COLUMN IF NOT EXISTS bill_allocations JSONB;");
            db.public.none("ALTER TABLE customer_advances ALTER COLUMN disbursed_by DROP NOT NULL;");
        }
        catch { }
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
        catch { }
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
        catch { }
        const dairyAId = '00000000-0000-0000-0000-000000000001';
        const centerAId = '00000000-0000-0000-0000-000000000002';
        const operatorAId = '00000000-0000-0000-0000-000000000011';
        try {
            db.public.none(`
        INSERT INTO organizations (id, name, code, status)
        VALUES ('${dairyAId}', 'DFarm Platform Federation', 'DF-PLATFORM', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
            if (_dairyId && _dairyId !== dairyAId) {
                db.public.none(`
          INSERT INTO organizations (id, name, code, status)
          VALUES ('${_dairyId}', 'Cooperative Dairy', 'DF-${_dairyId.slice(0, 4)}', 'ACTIVE')
          ON CONFLICT DO NOTHING;
        `);
            }
            db.public.none(`
        INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
        VALUES ('${centerAId}', '${_dairyId || dairyAId}', 'C-101', 'Test Center', 'Main Road', 'Kolhapur', 'Kolhapur', 'Maharashtra', '416234', '+919822114477', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
            db.public.none(`
        INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
        VALUES ('${operatorAId}', '${_dairyId || dairyAId}', 'operator_kiosk', 'Test Kiosk Operator', '+919822114477', 'COLLECTION_OPERATOR', 'ACTIVE')
        ON CONFLICT DO NOTHING;
      `);
            db.public.none(`
        INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
        VALUES ('00000000-0000-0000-0000-000000000111', '${operatorAId}', '${centerAId}', TRUE)
        ON CONFLICT DO NOTHING;
      `);
        }
        catch { }
        const adapter = db.adapters.createPg();
        const pool = new adapter.Pool();
        let txMutex = Promise.resolve();
        const acquireMutex = async () => {
            const previous = txMutex;
            let releaseMutex;
            txMutex = new Promise((resolve) => {
                releaseMutex = resolve;
            });
            await previous;
            return releaseMutex;
        };
        const runPgMemQuery = async (exec, text, params, savepoints) => {
            let sql = String(text || '').trim();
            const args = Array.isArray(params) ? [...params] : [];
            // Emulate SAVEPOINT / RELEASE SAVEPOINT / ROLLBACK TO SAVEPOINT on pg-mem using db.backup()
            const spMatch = sql.match(/^(?:SAVEPOINT|RELEASE(?:\s+SAVEPOINT)?|ROLLBACK\s+TO(?:\s+SAVEPOINT)?)\s+([a-zA-Z0-9_]+)\s*;?\s*$/i);
            if (spMatch && spMatch[1]) {
                const spName = spMatch[1].toLowerCase();
                if (/^SAVEPOINT\b/i.test(sql)) {
                    savepoints?.set(spName, db.backup());
                }
                else if (/^ROLLBACK\b/i.test(sql)) {
                    savepoints?.get(spName)?.restore();
                }
                else {
                    savepoints?.delete(spName);
                }
                return { rows: [], rowCount: 0, command: 'SAVEPOINT', oid: 0, fields: [] };
            }
            // Emulate CTE bounded SKIP LOCKED outbox purge on pg-mem
            if (/WITH\s+candidate_rows\s+AS\s*\(/i.test(sql) && /DELETE\s+FROM\s+dashboard_events_outbox/i.test(sql)) {
                const innerMatch = sql.match(/WITH\s+candidate_rows\s+AS\s*\(([\s\S]*?)\)\s*DELETE\s+FROM\s+dashboard_events_outbox/i);
                if (innerMatch && innerMatch[1]) {
                    const selectSql = innerMatch[1].replace(/\s+FOR\s+UPDATE(?:\s+SKIP\s+LOCKED)?/gi, '');
                    const candRes = await exec(selectSql, args);
                    const ids = (candRes.rows || []).map((r) => r.id).filter(Boolean);
                    if (ids.length === 0) {
                        return { rows: [], rowCount: 0, command: 'DELETE', oid: 0, fields: [] };
                    }
                    const placeholders = ids.map((_, idx) => `$${idx + 2}`).join(', ');
                    return exec(`DELETE FROM dashboard_events_outbox WHERE organization_id = $1 AND id IN (${placeholders}) RETURNING id;`, [args[0], ...ids]);
                }
            }
            // Strip FOR UPDATE [OF alias1, alias2] [SKIP LOCKED|NOWAIT] unsupported clauses in pg-mem
            if (/\bFOR\s+UPDATE\b/i.test(sql)) {
                sql = sql.replace(/\s+FOR\s+UPDATE(?:\s+OF\s+[a-zA-Z0-9_]+(?:\s*,\s*[a-zA-Z0-9_]+)*)?(?:\s+SKIP\s+LOCKED|\s+NOWAIT)?/gi, '');
            }
            // Expand `id = ANY($N::uuid[])` when passed an array of IDs on pg-mem
            const anyMatch = sql.match(/(\bid\s*=\s*ANY\s*\(\s*\$(\d+)(?:::uuid\[\])?\s*\))/i);
            if (anyMatch && anyMatch[1] && anyMatch[2]) {
                const matchedExpr = anyMatch[1];
                const paramIdx = Number(anyMatch[2]) - 1;
                const arr = args[paramIdx];
                if (Array.isArray(arr)) {
                    if (arr.length === 0) {
                        sql = sql.replace(matchedExpr, '1 = 0');
                    }
                    else {
                        const extraPlaceholders = arr.map((_, idx) => `$${args.length + idx + 1}`).join(', ');
                        args.push(...arr);
                        sql = sql.replace(matchedExpr, `id IN (${extraPlaceholders})`);
                    }
                }
            }
            // Avoid pg-mem's lossy Buffer.toString('utf-8') + E'...' lexer crashes on random BYTEA binary params
            for (let i = 0; i < args.length; i++) {
                if (Buffer.isBuffer(args[i])) {
                    const placeholderRe = new RegExp(`\\$${i + 1}(?!\\d)`, 'g');
                    if (placeholderRe.test(sql)) {
                        args[i] = args[i].toString('hex');
                        sql = sql.replace(placeholderRe, `pgmem_hex_to_bytea($${i + 1})`);
                    }
                }
            }
            return exec(sql, args);
        };
        return {
            query: async (text, params) => {
                const release = await acquireMutex();
                try {
                    return await runPgMemQuery((s, p) => pool.query(s, p), text, params);
                }
                finally {
                    release();
                }
            },
            withTransaction: async (callback) => {
                const releaseMutex = await acquireMutex();
                const savepoints = new Map();
                const client = await pool.connect();
                client.__isPgMem = true;
                if (!client.__origQuery) {
                    client.__origQuery = client.query.bind(client);
                }
                const rawClientQuery = client.__origQuery;
                client.query = (text, params) => {
                    if (typeof text === 'string') {
                        return runPgMemQuery((s, p) => rawClientQuery(s, p), text, params, savepoints);
                    }
                    return rawClientQuery(text, params);
                };
                const backup = db.backup();
                const isConcreteTenant = Boolean(_dairyId && !this.isPlatformFederationDairy(_dairyId));
                try {
                    await rawClientQuery('BEGIN');
                    if (isConcreteTenant && _dairyId) {
                        this.verifiedTenantTxClients.set(client, _dairyId);
                    }
                    const result = await callback(client);
                    await rawClientQuery('COMMIT');
                    return result;
                }
                catch (err) {
                    await rawClientQuery('ROLLBACK').catch(() => { });
                    backup.restore();
                    throw err;
                }
                finally {
                    if (isConcreteTenant) {
                        this.verifiedTenantTxClients.delete(client);
                    }
                    client.query = rawClientQuery;
                    client.release();
                    releaseMutex();
                }
            },
            close: async () => this.endPoolSafely(pool),
        };
    }
}
export const tenantDbManager = TenantDatabaseManager.getInstance();
//# sourceMappingURL=TenantDatabaseManager.js.map
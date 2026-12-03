import { DomainError } from '../../domain/errors/index.js';
import { IDatabaseClient } from '../../infrastructure/database/TenantDatabaseManager.js';
export declare class TenantFoundationSyncError extends DomainError {
    constructor(message: string, code?: string, statusCode?: number, details?: unknown);
}
export interface SyncTenantFoundationOptions {
    /**
     * Optional pre-opened tenant DB client (used during provisioning verification before mapping is ACTIVE).
     */
    tenantDb?: IDatabaseClient;
    /**
     * Sync organization-scoped staff/admin users & center assignments (default: true).
     */
    syncUsers?: boolean;
    /**
     * Ensure idempotent operational defaults in center_settings & collection_shifts without overwriting custom config (default: true).
     */
    ensureOperationalDefaults?: boolean;
    /**
     * Require at least one ACTIVE center in both central DB and verified tenant DB (default: true).
     */
    requireActiveCenter?: boolean;
    /**
     * Audit context explaining what triggered synchronization.
     */
    trigger?: 'PROVISIONING' | 'RETRY_PROVISIONING' | 'SUPER_ADMIN_REINIT' | 'REGISTRATION_REPAIR' | 'LOCATION_SYNC' | 'MANUAL_SYNC';
}
export interface SyncTenantFoundationResult {
    organizationId: string;
    organizationCode: string;
    organizationName: string;
    syncedCenterIds: string[];
    activeCenterIds: string[];
    defaultActiveCenterId: string | null;
    syncedCenterCount: number;
    activeCenterCount: number;
    syncedUserCount: number;
    syncedUserCenterAssignmentCount: number;
    initializedSettingsCount: number;
    initializedShiftsCount: number;
    verifiedAt: string;
}
export interface TenantCenterRepairResult {
    organizationId: string;
    centerId: string;
    centerCode: string;
    centerName: string;
    repaired: boolean;
    syncResult: SyncTenantFoundationResult | null;
}
/**
 * Reusable, idempotent tenant foundation synchronization service.
 * Synchronizes authoritative organization, center, operational default configuration,
 * and organization-scoped user assignment data from central control-plane PostgreSQL
 * into the dairy's isolated tenant PostgreSQL database.
 */
export declare function syncTenantFoundationData(organizationId: string, options?: SyncTenantFoundationOptions): Promise<SyncTenantFoundationResult>;
/**
 * Phase 3: Controlled, idempotent repair/reconciliation mechanism for an already-ACTIVE
 * tenant whose tenant-side default collection center row is missing during customer registration.
 * Never deletes/recreates databases and never fabricates fake centers if central DB has none.
 */
export declare function repairTenantCentersForRegistration(organizationId: string): Promise<TenantCenterRepairResult>;
//# sourceMappingURL=TenantFoundationSyncService.d.ts.map
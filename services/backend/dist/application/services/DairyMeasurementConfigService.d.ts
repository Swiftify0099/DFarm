import { DairyMeasurementConfigDTO, MeasurementConfigSource } from '@dfarm/shared-types';
export interface ActiveMeasurementConfigDiagnostics {
    config: DairyMeasurementConfigDTO;
    source: MeasurementConfigSource;
    isSavedConfig: boolean;
    tenantFallbackReason: 'SCHEMA_NOT_READY' | 'DATABASE_UNAVAILABLE' | null;
}
export declare class DairyMeasurementConfigService {
    private queryActiveConfigFromDb;
    /**
     * Resolves the active measurement & shift boundary config with explicit source diagnostics.
     * Differentiates ACTIVE_TENANT_CONFIG, ACTIVE_CONTROL_PLANE_CONFIG, PLATFORM_DEFAULT,
     * SCHEMA_NOT_READY (via 503 MEASUREMENT_CONFIG_SCHEMA_NOT_READY), and
     * DATABASE_UNAVAILABLE / permission errors (via 503/403 AppError).
     */
    getActiveConfigWithDiagnostics(organizationId: string, centerId?: string | null): Promise<ActiveMeasurementConfigDiagnostics>;
    /**
     * Resolves the active measurement & shift boundary config for a center (falling back to org-wide config,
     * control-plane config, then platform defaults).
     */
    getActiveConfig(organizationId: string, centerId?: string | null): Promise<DairyMeasurementConfigDTO>;
    getConfigById(organizationId: string, configId: string): Promise<DairyMeasurementConfigDTO | null>;
    getConfigByVersion(organizationId: string, versionNumber: number, centerId?: string | null): Promise<DairyMeasurementConfigDTO | null>;
    listConfigHistory(organizationId: string, centerId?: string | null): Promise<DairyMeasurementConfigDTO[]>;
    buildValidatedCandidate(params: {
        organizationId: string;
        centerId?: string | null;
        fatEnabled?: boolean;
        fatRequired?: boolean;
        fatUsedForRate?: boolean;
        snfEnabled?: boolean;
        snfRequired?: boolean;
        snfUsedForRate?: boolean;
        degreeEnabled?: boolean;
        degreeRequired?: boolean;
        degreeUsedForRate?: boolean;
        morningShiftStartHour?: number;
        morningShiftEndHour?: number;
        eveningShiftStartHour?: number;
        eveningShiftEndHour?: number;
        fatMin?: number | null;
        fatMax?: number | null;
        snfMin?: number | null;
        snfMax?: number | null;
        degreeMin?: number | null;
        degreeMax?: number | null;
    }, existingConfig?: DairyMeasurementConfigDTO | null): DairyMeasurementConfigDTO;
    persistConfigInTransaction(tx: any, candidate: DairyMeasurementConfigDTO, options?: {
        updatedBy?: string | null;
        isControlPlane?: boolean;
        skipOrganizationUpdate?: boolean;
    }): Promise<DairyMeasurementConfigDTO | null>;
    upsertConfig(params: {
        organizationId: string;
        centerId?: string | null;
        fatEnabled?: boolean;
        fatRequired?: boolean;
        fatUsedForRate?: boolean;
        snfEnabled?: boolean;
        snfRequired?: boolean;
        snfUsedForRate?: boolean;
        degreeEnabled?: boolean;
        degreeRequired?: boolean;
        degreeUsedForRate?: boolean;
        morningShiftStartHour?: number;
        morningShiftEndHour?: number;
        eveningShiftStartHour?: number;
        eveningShiftEndHour?: number;
        fatMin?: number | null;
        fatMax?: number | null;
        snfMin?: number | null;
        snfMax?: number | null;
        degreeMin?: number | null;
        degreeMax?: number | null;
        updatedBy?: string | null;
    }): Promise<DairyMeasurementConfigDTO>;
}
export declare const dairyMeasurementConfigService: DairyMeasurementConfigService;
//# sourceMappingURL=DairyMeasurementConfigService.d.ts.map
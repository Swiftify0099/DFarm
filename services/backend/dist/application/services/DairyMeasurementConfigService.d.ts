import { DairyMeasurementConfigDTO } from '@dfarm/shared-types';
export declare class DairyMeasurementConfigService {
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
        fatMin?: number | null;
        fatMax?: number | null;
        snfMin?: number | null;
        snfMax?: number | null;
        degreeMin?: number | null;
        degreeMax?: number | null;
    }): DairyMeasurementConfigDTO;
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
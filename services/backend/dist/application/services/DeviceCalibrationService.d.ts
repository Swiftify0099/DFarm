import { HARDWARE_SEQUENCE_NOT_VERIFIED_CODE, type EkomilkCalibrationAuditEntry, type EkomilkCalibrationConfigSummary } from '@dfarm/shared-types';
export declare const CALIBRATION_AUTHORIZED_ROLES: Set<string>;
export interface CalibrationActorContext {
    userId: string;
    role: string;
    fullName?: string | null;
    organizationId?: string | null;
    centerIds?: string[];
}
export interface PasscodeSlotUpdateInput {
    slot: 1 | 2 | 3;
    value?: string;
    clear?: boolean;
}
export declare class DeviceCalibrationService {
    private resolveDevice;
    private resolveAuditUserId;
    private appendAudit;
    getCalibrationConfig(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
    }): Promise<EkomilkCalibrationConfigSummary>;
    updatePasscodes(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        slots: PasscodeSlotUpdateInput[];
        firmwareVersion?: string | null;
    }): Promise<EkomilkCalibrationConfigSummary>;
    updateDeveloperModeState(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        action: 'CONFIRM_ON' | 'CONFIRM_OFF' | 'CLEAR_CONFIRMATION';
        displayConfirmation?: boolean;
        note?: string | null;
    }): Promise<EkomilkCalibrationConfigSummary>;
    requestCalibrationAdjustment(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        deltaHundredths: unknown;
        beforeHundredths?: unknown;
        channel?: string | null;
        notes?: string | null;
    }): Promise<{
        auditEntry: EkomilkCalibrationAuditEntry;
        status: typeof HARDWARE_SEQUENCE_NOT_VERIFIED_CODE;
        savedAsApplied: false;
    }>;
    confirmCalibrationAdjustment(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        auditId: string;
        requestedOrgId?: string | null;
        afterHundredths: unknown;
        displayConfirmed: unknown;
        notes?: string | null;
    }): Promise<EkomilkCalibrationAuditEntry>;
    rejectAutoSequence(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
    }): Promise<never>;
    recordKeypadAudit(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        commandId: unknown;
        keyName: unknown;
        outcome: unknown;
        firmwareVersion?: string | null;
        note?: string | null;
    }): Promise<EkomilkCalibrationAuditEntry>;
    listAuditHistory(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        limit?: number;
    }): Promise<EkomilkCalibrationAuditEntry[]>;
}
export declare const deviceCalibrationService: DeviceCalibrationService;
//# sourceMappingURL=DeviceCalibrationService.d.ts.map
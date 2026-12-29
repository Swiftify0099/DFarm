import { HARDWARE_SEQUENCE_NOT_VERIFIED_CODE, type EkomilkCalibrationAuditEntry, type EkomilkCalibrationConfigSummary, type EkomilkExecutionTicketResponse, type EkomilkMachineCalibrationProfile, type EkomilkTicketKeyProvisionResponse } from '@dfarm/shared-types';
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
export interface DeviceCalibrationServiceOptions {
    profiles?: readonly EkomilkMachineCalibrationProfile[];
}
export declare class DeviceCalibrationService {
    private readonly profiles;
    constructor(options?: DeviceCalibrationServiceOptions);
    private resolveProfile;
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
    /**
     * Provisions a unique CSPRNG 256-bit execution-ticket key for a single registered ESP32 bridge.
     * Stored encrypted at rest (AES-256-GCM bound to org+center+device+TICKET_KEY).
     * The raw hex key is returned ONE TIME ONLY for offline ESP32 NVS (`dfarm-sec`) provisioning.
     */
    provisionDeviceTicketKey(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
    }): Promise<EkomilkTicketKeyProvisionResponse>;
    /**
     * Revokes the active per-device execution ticket key without deleting audit history.
     * Subsequent ticket issuance fails closed with SERVER_KEY_REVOKED until rotated & re-flashed.
     */
    revokeDeviceTicketKey(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        reason?: string | null;
    }): Promise<{
        deviceId: string;
        deviceIdentifier: string;
        keyId: string | null;
        revoked: true;
        revokedAt: string;
    }>;
    /**
     * Issues a one-time, device-bound, AES-256-GCM encrypted calibration execution ticket.
     * NEVER returns plaintext passcodes to the browser.
     * Strictly blocked with 409 HARDWARE_SEQUENCE_NOT_VERIFIED until a physically verified
     * OEM machine/firmware calibration profile exists.
     * Also requires live ESP32 nonce preflight evidence (`reportedKeyId`, `reportedCapabilities`,
     * `reportedBridgeDeviceId`) so a database flag alone can never authorize ticket issuance.
     */
    issueExecutionTicket(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        requestedOrgId?: string | null;
        nonceHex: unknown;
        lastCalSeq?: unknown;
        firmwareVersion?: string | null;
        parameterId: unknown;
        direction: unknown;
        points: unknown;
        currentValueInt?: unknown;
        reportedKeyId?: unknown;
        reportedBridgeDeviceId?: unknown;
        reportedCapabilities?: unknown;
        reportedOrganizationId?: unknown;
        reportedCenterId?: unknown;
    }): Promise<EkomilkExecutionTicketResponse>;
    /**
     * Records the final verified/failed/aborted outcome of an issued calibration ticket.
     * Never marks COMPLETED without confirmed physical final-value evidence.
     * Never writes passcodes, encryption keys, or ciphertext.
     */
    recordExecutionResult(params: {
        actor: CalibrationActorContext;
        deviceId: string;
        ticketId: string;
        requestedOrgId?: string | null;
        status: unknown;
        failureStage?: string | null;
        failureCode?: string | null;
        failureReason?: string | null;
        confirmedValueRaw?: string | null;
        keyCommandCount?: unknown;
        keyCommandIds?: unknown;
        stageHistory?: unknown;
    }): Promise<{
        ticketId: string;
        status: string;
        verificationStatus: string;
    }>;
}
export declare const deviceCalibrationService: DeviceCalibrationService;
//# sourceMappingURL=DeviceCalibrationService.d.ts.map
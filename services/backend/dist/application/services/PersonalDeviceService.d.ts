export type MobileDeviceSlot = 'PRIMARY' | 'SECONDARY';
export type MobileDeviceStatus = 'ACTIVE' | 'REVOKED';
export type MobilePlatform = 'ANDROID' | 'IOS' | 'WEB';
export interface DeviceInstallationInput {
    installationId: string;
    deviceCredential: string;
    publicKey?: string;
    deviceName?: string;
    deviceModel?: string;
    platform?: string;
    osVersion?: string;
    appVersion?: string;
}
export interface MaskedMobileDeviceDTO {
    id: string;
    slot: MobileDeviceSlot;
    status: MobileDeviceStatus;
    platform: MobilePlatform;
    deviceName: string;
    deviceModel: string;
    osVersion?: string;
    appVersion?: string;
    maskedInstallationId: string;
    registeredAt: string;
    lastSeenAt: string;
    revokedAt?: string;
    revocationReason?: string;
    isCurrentDevice: boolean;
}
export interface MobileSecurityAlertDTO {
    id: string;
    alertType: string;
    title: string;
    message: string;
    isRead: boolean;
    sourceMobileDeviceId?: string;
    targetMobileDeviceId?: string;
    createdAt: string;
    metadata?: Record<string, unknown>;
}
export interface DeviceRegistrationResult {
    personId: string;
    device: MaskedMobileDeviceDTO;
    slot: MobileDeviceSlot;
    sessionVersion: number;
    isNewRegistration: boolean;
    newlyCreatedSlot?: MobileDeviceSlot;
    activeDevices: MaskedMobileDeviceDTO[];
    unreadAlertsCount: number;
}
export interface VerifiedMobileSessionDevice {
    personId: string;
    mobileDeviceId: string;
    slot: MobileDeviceSlot;
    sessionVersion: number;
}
export declare function normalizeCanonicalPhone(rawPhone: string): {
    e164: string;
    clean10: string;
};
export declare function normalizePlatform(raw?: string): MobilePlatform;
export declare function maskInstallationId(installationId: string): string;
export declare function hashDeviceCredential(deviceCredential: string): string;
export declare class PersonalDeviceService {
    /**
     * Resolves or creates the single canonical person identity for an OTP-verified phone.
     * Never duplicates human identity across Farmer & Staff roles or multiple Dairies.
     */
    ensurePersonIdentity(params: {
        phone: string;
        globalCustomerId?: string | null;
        markAuthenticated?: boolean;
    }): Promise<{
        personId: string;
        phoneE164: string;
        clean10: string;
        globalCustomerId: string | null;
    }>;
    private logAuditEvent;
    private invalidateDeviceTokens;
    /**
     * Registers or verifies a personal mobile app installation under an atomic two-device cap:
     * - Same installation + matching credential -> idempotent refresh of active slot.
     * - Slot 1 -> PRIMARY
     * - Slot 2 -> SECONDARY (+ creates security alert targeting PRIMARY)
     * - Slot 3 -> 409 DEVICE_LIMIT_REACHED + masked active devices + audit event (no 3rd row inserted).
     */
    registerOrVerifyPersonalDevice(params: {
        phone: string;
        globalCustomerId?: string | null;
        installation: DeviceInstallationInput;
        ipAddress?: string;
        forcedPrimaryRecovery?: boolean;
    }): Promise<DeviceRegistrationResult>;
    private fetchActiveDeviceRows;
    /**
     * Authoritative middleware / refresh verification for tokens bound to a personal mobile device.
     * Immediately blocks revoked devices or stale session versions with 401 MOBILE_DEVICE_REVOKED.
     */
    verifyActiveMobileDeviceSession(params: {
        mobileDeviceId: string;
        personId?: string;
        mobileSessionVersion?: number;
        jti?: string;
        tokenType?: 'access' | 'refresh';
    }): Promise<VerifiedMobileSessionDevice>;
    recordIssuedMobileSessionTokens(params: {
        personId: string;
        mobileDeviceId: string;
        actorType: 'CUSTOMER' | 'STAFF';
        organizationId?: string | null;
        role: string;
        tokens: Array<{
            jti?: string;
            tokenType: 'access' | 'refresh';
            exp?: number;
        }>;
    }): Promise<void>;
    touchDeviceLastSeen(mobileDeviceId?: string): Promise<void>;
    listPersonDevicesAndAlerts(params: {
        personId?: string;
        phone?: string;
        currentMobileDeviceId?: string;
    }): Promise<{
        personId: string;
        maxDevices: number;
        activeDevices: MaskedMobileDeviceDTO[];
        revokedDevices: MaskedMobileDeviceDTO[];
        alerts: MobileSecurityAlertDTO[];
        unreadAlertsCount: number;
    }>;
    markSecurityAlertRead(params: {
        personId: string;
        alertId: string;
    }): Promise<void>;
    /**
     * Revokes a SECONDARY personal mobile device without altering customer/staff/financial data.
     * Rejects attempts to revoke PRIMARY directly (must use OTP-verified Primary Device Recovery).
     */
    revokeSecondaryDevice(params: {
        personId: string;
        targetDeviceId: string;
        actorMobileDeviceId?: string;
        reason?: string;
        ipAddress?: string;
    }): Promise<{
        revokedDevice: MaskedMobileDeviceDTO;
        activeDevices: MaskedMobileDeviceDTO[];
    }>;
    /**
     * OTP-verified Primary Device Recovery (e.g., lost or stolen primary phone).
     * - Atomically revokes active PRIMARY and invalidates all its tokens.
     * - If called from existing active SECONDARY without replacing hardware, promotes SECONDARY -> PRIMARY.
     * - If a replacement installation is supplied, binds replacement as PRIMARY while preserving max-2 cap.
     */
    recoverPrimaryDevice(params: {
        phone: string;
        reason: string;
        newDeviceInstallation?: DeviceInstallationInput;
        actorMobileDeviceId?: string;
        ipAddress?: string;
    }): Promise<{
        personId: string;
        revokedPrimaryDevice: MaskedMobileDeviceDTO | null;
        promotedDevice: MaskedMobileDeviceDTO | null;
        registeredPrimaryDevice: MaskedMobileDeviceDTO | null;
        activeDevices: MaskedMobileDeviceDTO[];
    }>;
    /**
     * Revokes every active personal mobile device and active session token bound to an OTP/verified phone
     * when full account deletion completes cleanly (keeping multi-device audit history intact).
     */
    revokeAllDevicesForAccountDeletion(params: {
        phone: string;
        reason: string;
        ipAddress?: string;
    }): Promise<{
        revokedCount: number;
        personId: string | null;
    }>;
}
export declare const personalDeviceService: PersonalDeviceService;
//# sourceMappingURL=PersonalDeviceService.d.ts.map
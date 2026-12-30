import { type DeviceInstallationInput, type DeviceRegistrationResult, type MaskedMobileDeviceDTO } from './PersonalDeviceService.js';
export type UnifiedRoutingDecision = 'DIRECT_FARMER_DASHBOARD' | 'DIRECT_BUYER_DASHBOARD' | 'CUSTOMER_SELECT_DAIRY' | 'CUSTOMER_PENDING_APPROVAL' | 'CUSTOMER_MEMBERSHIP_BLOCKED' | 'CUSTOMER_DAIRY_DISCOVERY' | 'DIRECT_STAFF_DASHBOARD' | 'STAFF_DAIRY_SELECT' | 'CONTEXT_CHOOSER';
export interface UnifiedAccountContextDTO {
    contextId: string;
    contextType: 'FARMER' | 'STAFF' | 'BUYER';
    actorType: 'CUSTOMER' | 'STAFF';
    role: string;
    displayName: string;
    organizationId: string | null;
    dairyName: string | null;
    dairyCode: string | null;
    dairyAddress?: string | null;
    centerId: string | null;
    centerName: string | null;
    centerCode?: string | null;
    centerIds?: string[];
    tenantCustomerId?: string;
    buyerMembershipId?: string;
    globalCustomerId?: string;
    farmerCode?: string | null;
    staffUserId?: string;
    membershipStatus?: string;
    isSelectable: boolean;
    permissions?: string[];
}
export interface UnifiedContextResolutionResult {
    personId: string;
    phoneE164: string;
    clean10: string;
    globalCustomerId: string | null;
    routingDecision: UnifiedRoutingDecision;
    contexts: UnifiedAccountContextDTO[];
    selectableContexts: UnifiedAccountContextDTO[];
    autoSelectedContext: UnifiedAccountContextDTO | null;
    pendingFarmerContexts: UnifiedAccountContextDTO[];
    blockedFarmerContexts: UnifiedAccountContextDTO[];
    pendingBuyerContexts: UnifiedAccountContextDTO[];
    blockedBuyerContexts: UnifiedAccountContextDTO[];
    allMemberships: any[];
    blockedReasons: {
        hasPlatformAdminAccount: boolean;
        inactiveStaffCount: number;
        suspendedOrgCount: number;
    };
}
export interface UnifiedIssuedSessionDTO {
    accessToken: string;
    refreshToken: string;
    token: string;
    expiresIn: number;
    actorType: 'CUSTOMER' | 'STAFF';
    role: string;
    isRegistered: boolean;
    personId: string;
    globalCustomerId: string | null;
    buyerMembershipId?: string | null;
    mobileDeviceId: string;
    mobileDeviceSlot: 'PRIMARY' | 'SECONDARY';
    permissions?: string[];
    selectedContext: UnifiedAccountContextDTO;
    memberships: any[];
    user: Record<string, any>;
    customer?: Record<string, any>;
    buyer?: Record<string, any>;
    staff?: Record<string, any>;
    device?: MaskedMobileDeviceDTO;
    activeDevices?: MaskedMobileDeviceDTO[];
    unreadAlertsCount?: number;
    serverTime?: string;
    timezone?: string;
    businessDate?: string;
    shift?: string | null;
    isCollectionOpen?: boolean;
    nextWindowLabel?: string;
    amcEntitlement?: any;
}
export declare class UnifiedAccountResolutionService {
    /**
     * Resolves all legitimate Farmer and Dairy Staff contexts bound to an OTP-verified phone.
     * Rejects platform-admin-only and suspended-only staff logins post-OTP without leaking existence pre-OTP.
     * Never uses LIMIT 1 on staff `users` lookups.
     */
    resolveContextsForVerifiedPhone(params: {
        phone: string;
        markAuthenticated?: boolean;
    }): Promise<UnifiedContextResolutionResult>;
    signUnifiedProofToken(params: {
        personId: string;
        phoneE164: string;
        globalCustomerId?: string | null;
        mobileDeviceId?: string;
        mobileDeviceSlot?: 'PRIMARY' | 'SECONDARY';
        mobileSessionVersion?: number;
    }): string;
    signDeviceRecoveryToken(params: {
        personId: string;
        phoneE164: string;
    }): string;
    /**
     * Resolves a verified context server-side by contextId (rejecting any client spoofing attempts)
     * and issues personal-device-bound access + refresh JWTs.
     */
    selectContextAndIssueSession(params: {
        phone: string;
        personId: string;
        contextId: string;
        deviceRegistration: DeviceRegistrationResult;
        memberships?: any[];
        claimedRole?: string;
        claimedOrganizationId?: string;
        claimedActorType?: string;
    }): Promise<UnifiedIssuedSessionDTO>;
    issueSessionForResolvedContext(params: {
        resolution: UnifiedContextResolutionResult;
        context: UnifiedAccountContextDTO;
        deviceRegistration: DeviceRegistrationResult;
    }): Promise<UnifiedIssuedSessionDTO>;
}
export declare const unifiedAccountResolutionService: UnifiedAccountResolutionService;
export declare function verifyDeviceInstallationPayload(raw: unknown): DeviceInstallationInput | null;
//# sourceMappingURL=UnifiedAccountResolutionService.d.ts.map
export type DeletionRequesterChannel = 'EXTERNAL_WEB' | 'CUSTOMER_APP' | 'STAFF_APP' | 'SUPPORT_ADMIN';
export type DeletionRequestScope = 'FULL_ACCOUNT' | 'BIOMETRIC_ONLY';
export type DeletionRequestStatus = 'VERIFIED_PENDING_REVIEW' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED' | 'FAILED';
export interface LinkedTenantDeletionTarget {
    organizationId: string;
    customerId: string;
    centerId: string | null;
    ticketId: string | null;
    ticketNumber: string | null;
    softDeleted: boolean;
    biometricsErased: boolean;
    devicesRevoked?: boolean;
    completedAt?: string | null;
}
export interface DeletionCompletionSummary {
    softDeletedCustomersCount: number;
    revokedBiometricsCount: number;
    revokedConsentsCount: number;
    revokedRfidAssignmentsCount: number;
    revokedDevicesCount: number;
    financialLedgerRetained: boolean;
    auditHistoryRetained: boolean;
}
export interface PublicDeletionStatusDTO {
    referenceCode: string;
    status: DeletionRequestStatus;
    scope: DeletionRequestScope;
    isDuplicate?: boolean;
    verificationMethod: 'OTP_VERIFIED' | 'AUTHENTICATED_SESSION';
    submittedAt: string;
    completedAt: string | null;
    slaTargetDays: number;
    slaDueAt: string;
    overdueEscalated: boolean;
    retryCount: number;
    googlePlayPolicyNote: string;
    slaTargetNote: string;
    processingExpectations: string;
    dataDeletedSummary: string[];
    dataRetainedSummary: string[];
    completionSummary: DeletionCompletionSummary | null;
}
export interface AdminDeletionRequestDTO {
    id: string;
    referenceCode: string;
    maskedMobileNumber: string;
    requesterChannel: DeletionRequesterChannel;
    scope: DeletionRequestScope;
    reason: string | null;
    dairyHint: string | null;
    verificationMethod: string;
    verifiedAt: string;
    status: DeletionRequestStatus;
    linkedTenants: LinkedTenantDeletionTarget[];
    slaTargetDays: number;
    slaDueAt: string;
    overdueEscalatedAt: string | null;
    escalationNotes: string | null;
    completedAt: string | null;
    completedBy: string | null;
    completionSummary: DeletionCompletionSummary | null;
    failureReason: string | null;
    retryCount: number;
    createdAt: string;
    updatedAt: string;
}
export interface AccountDeletionAuditEventDTO {
    id: string;
    deletionRequestId: string;
    organizationId: string | null;
    actorType: string;
    actorId: string | null;
    eventType: string;
    details: Record<string, unknown> | null;
    createdAt: string;
}
export declare const INTERNAL_DELETION_SLA_DAYS = 30;
export declare const GOOGLE_PLAY_DELETION_POLICY_NOTE = "Google Play requires account deletion requests to be completed within a reasonably quick period (no fixed universal day limit mandated by Google Play).";
export declare const DDFARM_INTERNAL_SLA_NOTE = "DDFarm adopts an internal operational target of up to 30 calendar days from verified request submission for review, biometric purge, device revocation, and soft-deletion completion.";
export declare function isAccountDeletionSupportTicketPayload(input: {
    category?: string | null;
    subcategory?: string | null;
    subject?: string | null;
    description?: string | null;
}): boolean;
export declare class AccountDeletionService {
    private normalizeScope;
    private buildPublicStatusDto;
    private buildAdminRequestDto;
    private appendAuditEvent;
    private resolveTenantUserActorId;
    private discoverLinkedCustomersByPhone;
    /**
     * Anti-enumeration public OTP request for external web account deletion or status lookup.
     * Never reveals whether a mobile number has an account and never returns OTP codes over HTTP.
     */
    requestPublicDeletionOtp(params: {
        mobileNumber: string;
        action?: 'SUBMIT' | 'STATUS';
        ipAddress?: string;
    }): Promise<{
        success: boolean;
        message: string;
        cooldownSeconds: number;
        expiresInSeconds: number;
    }>;
    /**
     * External unauthenticated (OTP-verified) deletion request submission for users who uninstalled the app
     * or cannot sign in. Enforces duplicate idempotency and routes tenant-scoped ACCOUNT_ACCESS tickets cleanly.
     */
    submitPublicVerifiedDeletionRequest(params: {
        mobileNumber: string;
        otp: string;
        scope?: string;
        dairyHint?: string;
        reason?: string;
        ipAddress?: string;
    }): Promise<PublicDeletionStatusDTO>;
    /**
     * Verified status lookup without returning phone numbers, tokens, biometric templates, or internal UUIDs.
     */
    lookupPublicDeletionStatus(params: {
        referenceCode: string;
        mobileNumber: string;
        otp: string;
    }): Promise<PublicDeletionStatusDTO>;
    /**
     * Registers an authenticated self-service deletion request (or links an in-app ACCOUNT_ACCESS ticket).
     */
    submitAuthenticatedDeletionRequest(params: {
        userId: string;
        actorType: 'CUSTOMER' | 'STAFF';
        organizationId?: string | null;
        phoneNumber?: string | null;
        scope?: string;
        reason?: string;
        ipAddress?: string;
    }): Promise<{
        publicSummary: PublicDeletionStatusDTO;
        referenceCode: string;
        linkedTenantsCount: number;
    }>;
    /**
     * Synchronizes an in-app ACCOUNT_ACCESS deletion ticket created via /api/v1/support/tickets
     * into the durable compliance deletion queue without altering existing ticket payload contracts.
     */
    syncFromInAppSupportTicket(params: {
        organizationId: string;
        ticket: {
            id: string;
            ticketNumber: string;
            centerId?: string | null;
            requesterCustomerId?: string | null;
            subject?: string | null;
            description?: string | null;
        };
        actorUserId: string;
        actorType: 'CUSTOMER' | 'STAFF';
        centerId?: string | null;
    }): Promise<string | null>;
    private createOrReplayVerifiedRequest;
    /**
     * Hardened biometric face revocation: enforces center isolation, wipes encrypted template buffers,
     * updates consent/retention records, and writes an immutable audit log entry.
     */
    revokeFaceEnrollmentHardened(params: {
        enrollmentId: string;
        organizationId: string;
        actorUserId: string;
        actorRole: string;
        actorCenterIds: string[];
        isOrgWideActor: boolean;
        reason?: string;
        ipAddress?: string;
    }): Promise<{
        id: string;
        customerId: string;
        centerId: string | null;
    }>;
    /**
     * Executes tenant-isolated customer soft-deletion + permanent biometric template erasure + consent/RFID
     * revocation + immutable audit log + control-plane membership suspension and device/token revocation,
     * while strictly preserving financial and statutory ledger records.
     */
    executeCustomerSoftDeletionInTenant(params: {
        customerId: string;
        organizationId: string;
        actorUserId: string;
        actorRole: string;
        actorCenterIds: string[];
        isOrgWideActor: boolean;
        reason?: string;
        scope?: DeletionRequestScope;
        forceDeviceRevocationIfNoRemainingActiveContexts?: boolean;
        ipAddress?: string;
    }): Promise<{
        organizationId: string;
        customerId: string;
        centerId: string | null;
        mobileNumber: string | null;
        softDeleted: boolean;
        performedSoftDeleteNow: boolean;
        revokedBiometricsCount: number;
        revokedConsentsCount: number;
        revokedRfidAssignmentsCount: number;
        revokedDevicesCount: number;
    }>;
    private executeCustomerSoftDeletionInTenantLocked;
    private revokeDevicesIfNoRemainingActiveContexts;
    listDeletionRequestsForActor(params: {
        actorRole: string;
        actorOrganizationId?: string | null;
        actorCenterIds: string[];
        isOrgWideActor: boolean;
        statusFilter?: string;
    }): Promise<AdminDeletionRequestDTO[]>;
    getDeletionRequestDetailForActor(params: {
        requestId: string;
        actorRole: string;
        actorOrganizationId?: string | null;
        actorCenterIds: string[];
        isOrgWideActor: boolean;
    }): Promise<{
        request: AdminDeletionRequestDTO;
        auditEvents: AccountDeletionAuditEventDTO[];
    }>;
    /**
     * Executes authorized deletion completion across scoped tenant(s), revoking biometrics and devices,
     * soft-deleting customer identity, resolving linked helpdesk tickets, preserving statutory financial ledgers,
     * and recording failure/retry telemetry on transient failure.
     */
    completeDeletionRequest(params: {
        requestId: string;
        actorUserId: string;
        actorRole: string;
        actorOrganizationId?: string | null;
        actorCenterIds: string[];
        isOrgWideActor: boolean;
        completionNotes?: string;
        ipAddress?: string;
        simulateTransientFailure?: boolean;
    }): Promise<{
        request: AdminDeletionRequestDTO;
        summary: DeletionCompletionSummary;
        alreadyCompleted: boolean;
    }>;
    /**
     * Flags and escalates overdue open account deletion requests whose internal target SLA (`sla_due_at`) has elapsed.
     */
    /**
     * Flags and escalates overdue open account deletion requests whose internal target SLA (`sla_due_at`) has elapsed.
     * Note: Currently invoked explicitly via authenticated POST /api/v1/customers/deletion-requests/evaluate-overdue;
     * automated periodic execution requires wiring an external scheduler or leader-locked background worker.
     */
    evaluateOverdueDeletionRequests(params: {
        actorRole: string;
        actorUserId: string;
        actorOrganizationId?: string | null;
        now?: Date;
    }): Promise<{
        escalatedCount: number;
        escalatedReferenceCodes: string[];
    }>;
}
export declare const accountDeletionService: AccountDeletionService;
//# sourceMappingURL=AccountDeletionService.d.ts.map
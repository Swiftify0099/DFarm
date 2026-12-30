export type BuyerMembershipStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REVOKED';
export interface BuyerMembershipRecord {
    id: string;
    globalCustomerId: string;
    organizationId: string;
    displayName: string;
    membershipStatus: BuyerMembershipStatus;
    statusReason: string | null;
    createdBy: string | null;
    revokedAt: string | null;
    revokedBy: string | null;
    auditMetadata: Record<string, unknown>;
    dairyName: string | null;
    dairyCode: string | null;
    dairyAddress: string | null;
    orgStatus: string | null;
    phoneNumber: string | null;
    phoneVerifiedAt: string | null;
    createdAt: string;
    updatedAt: string;
}
export type BuyerAuditEventType = 'BUYER_MEMBERSHIP_CREATED' | 'BUYER_MEMBERSHIP_DUPLICATE_IGNORED' | 'BUYER_MEMBERSHIP_STATUS_CHANGED' | 'BUYER_MEMBERSHIP_PROFILE_UPDATED' | 'BUYER_MEMBERSHIP_REVOKED' | 'BUYER_CREATED' | 'BUYER_SUSPENDED' | 'BUYER_REACTIVATED';
export interface BuyerAuditEventRecord {
    id: string;
    buyerMembershipId: string;
    globalCustomerId: string;
    organizationId: string;
    eventType: string;
    previousStatus: string | null;
    newStatus: string | null;
    actorUserId: string | null;
    actorRole: string | null;
    reason: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
}
export interface CreateBuyerMembershipInput {
    phone: string;
    organizationId: string;
    displayName: string;
    membershipStatus?: BuyerMembershipStatus;
    createdBy?: string | null;
    actorRole?: string | null;
    auditEventType?: BuyerAuditEventType;
    auditMetadata?: Record<string, unknown>;
}
export interface CreateBuyerMembershipResult {
    membership: BuyerMembershipRecord;
    isDuplicate: boolean;
    globalIdentityCreated: boolean;
}
export declare class PostgresBuyerMembershipRepository {
    private getDb;
    /**
     * Idempotently assigns a MILK_BUYER membership for a normalized mobile number & dairy
     * using the canonical `global_customer_identities` table without:
     * - creating a tenant `customers` row or farmer code,
     * - modifying any existing Farmer `customer_dairy_memberships` row or Staff `users` row,
     * - marking `phone_verified_at` verified when creating a new unverified identity.
     */
    createOrEnsureBuyerMembership(input: CreateBuyerMembershipInput): Promise<CreateBuyerMembershipResult>;
    findById(buyerMembershipId: string): Promise<BuyerMembershipRecord | null>;
    listByPhone(rawPhone: string): Promise<BuyerMembershipRecord[]>;
    listByOrganization(params: {
        organizationId: string;
        search?: string;
        status?: string;
        limit?: number;
        offset?: number;
    }): Promise<BuyerMembershipRecord[]>;
    listAuditEvents(buyerMembershipId: string, organizationId: string): Promise<BuyerAuditEventRecord[]>;
    updateStatus(params: {
        buyerMembershipId: string;
        organizationId: string;
        status: BuyerMembershipStatus;
        reason?: string;
        actorUserId?: string | null;
        actorRole?: string | null;
        eventType?: BuyerAuditEventType;
    }): Promise<BuyerMembershipRecord>;
}
export declare const buyerMembershipRepository: PostgresBuyerMembershipRepository;
//# sourceMappingURL=PostgresBuyerMembershipRepository.d.ts.map
import { Customer, MilkCategory } from '../../domain/entities/Customer.js';
import { CustomerMembership } from '../../domain/entities/CustomerMembership.js';
import { GlobalCustomerIdentity } from '../../domain/entities/GlobalCustomerIdentity.js';
import { KioskShiftSession } from '../../domain/entities/KioskShiftSession.js';
import { MilkCollectionTransaction } from '../../domain/entities/MilkCollectionTransaction.js';
import { RateChart } from '../../domain/entities/RateChart.js';
import { CustomerLedgerAccount, LedgerEntry } from '../../domain/entities/CustomerLedgerAccount.js';
export interface ICustomerRepository {
    findById(id: string, organizationId?: string, includeDeleted?: boolean): Promise<Customer | null>;
    findByFarmerCode(farmerCode: string, organizationId: string): Promise<Customer | null>;
    findByRfid(cardUid: string, organizationId?: string): Promise<Customer | null>;
    findByPhone(phoneE164: string, organizationId?: string): Promise<Customer | null>;
    listCustomers(params: {
        organizationId: string;
        centerId?: string;
        centerIds?: string[];
        search?: string;
        category?: MilkCategory;
        limit?: number;
        offset?: number;
        includeSoftDeleted?: boolean;
    }): Promise<Customer[]>;
    save(customer: Customer, options?: {
        authorizedBy?: string;
    }): Promise<void>;
    listPendingRegistrations(organizationId?: string, options?: {
        centerId?: string;
        centerIds?: string[];
    }): Promise<Customer[]>;
    updateFaceEnrollment(customerId: string, modelVersion: string, encryptedPayload: string, organizationId?: string, options?: {
        qualityScore?: number;
        deviceId?: string;
        authorizedBy?: string;
    }): Promise<void>;
    assignRfidCard(customerId: string, cardUid: string, organizationId?: string): Promise<void>;
}
export interface ICustomerMembershipRepository {
    findGlobalIdentityByPhone(phoneE164: string): Promise<GlobalCustomerIdentity | null>;
    createGlobalIdentity(phoneE164: string): Promise<GlobalCustomerIdentity>;
    listMembershipsByGlobalId(globalCustomerId: string): Promise<CustomerMembership[]>;
    findMembership(globalCustomerId: string, organizationId: string): Promise<CustomerMembership | null>;
    saveMembership(membership: CustomerMembership): Promise<void>;
    updateMembershipStatus(organizationId: string, tenantCustomerId: string, status: string, farmerCode?: string, customerName?: string): Promise<void>;
    getMembershipCount(globalCustomerId: string): Promise<number>;
}
export interface IShiftSessionRepository {
    findActiveSession(centerId: string, deviceIdentifier: string, organizationId: string): Promise<KioskShiftSession | null>;
    findByCode(sessionCode: string, organizationId: string): Promise<KioskShiftSession | null>;
    findById(sessionId: string, organizationId: string): Promise<KioskShiftSession | null>;
    save(session: KioskShiftSession): Promise<void>;
}
export interface AtomicMilkIntakeParams {
    transaction: MilkCollectionTransaction;
    session: KioskShiftSession;
    totalAmount: number;
    weightLiters: number;
    fatPercentage: number;
    snfPercentage: number;
    milkCategory: MilkCategory;
    customerId: string;
    organizationId: string;
    centerId: string;
    operatorId: string;
    operatorName: string;
    appliedRate: number;
}
export interface AtomicMilkIntakeResult {
    transaction: MilkCollectionTransaction;
    receiptNumber: string;
    customerBalanceAfter: number;
    isIdempotentReplay: boolean;
}
export interface CustomerCollectionHistoryFilters {
    startDate?: string;
    endDate?: string;
    shift?: 'MORNING' | 'EVENING';
    milkCategory?: 'COW' | 'BUFFALO';
}
export interface ICollectionTransactionRepository {
    save(transaction: MilkCollectionTransaction): Promise<void>;
    saveAtomicIntake(params: AtomicMilkIntakeParams): Promise<AtomicMilkIntakeResult>;
    findById(id: string, organizationId: string): Promise<MilkCollectionTransaction | null>;
    findByIdempotencyKey(key: string, organizationId: string): Promise<MilkCollectionTransaction | null>;
    listRecentBySession(sessionId: string, limit: number, organizationId: string): Promise<MilkCollectionTransaction[]>;
    listByCustomer(customerId: string, limit: number, offset: number, organizationId: string, filters?: CustomerCollectionHistoryFilters): Promise<MilkCollectionTransaction[]>;
    getMonthlySummary(customerId: string, monthYear: string, organizationId: string): Promise<{
        monthYear: string;
        totalLiters: number;
        cowLiters: number;
        buffaloLiters: number;
        avgFat: number;
        avgSnf: number;
        totalAmount: number;
        transactionCount: number;
    }>;
}
export interface IRateChartRepository {
    getActiveRateChart(centerId: string, organizationId: string, category: MilkCategory, businessDate: string): Promise<RateChart>;
}
export interface LedgerSaveActorOptions {
    operatorId: string;
    idempotencyKey?: string;
}
export interface ILedgerRepository {
    findByCustomer(customerId: string, organizationId: string): Promise<CustomerLedgerAccount | null>;
    save(account: CustomerLedgerAccount): Promise<void>;
    save(account: CustomerLedgerAccount, newEntry: LedgerEntry, options: LedgerSaveActorOptions): Promise<void>;
    listEntries(customerId: string, limit: number, offset: number, organizationId: string): Promise<LedgerEntry[]>;
}
export type OtpPurpose = 'OPERATOR_LOGIN' | 'CUSTOMER_AUTH' | 'ADMIN_LOGIN' | 'UNIFIED_AUTH' | 'DEVICE_RECOVERY' | 'STAFF_INVITATION' | 'ACCOUNT_DELETION' | 'ACCOUNT_DELETION_STATUS';
export type JwtTokenType = 'access' | 'refresh' | 'unified_proof' | 'device_recovery';
export interface TokenPayloadInput {
    userId: string;
    organizationId?: string;
    centerId?: string;
    globalCustomerId?: string;
    buyerMembershipId?: string;
    personId?: string;
    mobileDeviceId?: string;
    mobileDeviceSlot?: 'PRIMARY' | 'SECONDARY';
    mobileSessionVersion?: number;
    purpose?: string;
    role: string;
    actorType: 'STAFF' | 'CUSTOMER';
    fullName?: string;
    phoneNumber?: string;
    deviceId?: string;
    tokenType?: JwtTokenType;
    jti?: string;
}
export interface VerifiedTokenClaims {
    userId: string;
    organizationId?: string;
    centerId?: string;
    globalCustomerId?: string;
    buyerMembershipId?: string;
    personId?: string;
    mobileDeviceId?: string;
    mobileDeviceSlot?: 'PRIMARY' | 'SECONDARY';
    mobileSessionVersion?: number;
    purpose?: string;
    role: string;
    actorType: 'STAFF' | 'CUSTOMER';
    fullName?: string;
    phoneNumber?: string;
    deviceId?: string;
    tokenType?: JwtTokenType;
    jti?: string;
    exp?: number;
}
export interface ITokenService {
    signToken(payload: TokenPayloadInput, expiresInSeconds?: number): string;
    verifyToken(token: string): VerifiedTokenClaims;
}
export interface IOtpService {
    sendOtp(mobileNumber: string, purpose: OtpPurpose, ipAddress?: string): Promise<{
        success: boolean;
        message: string;
        cooldownSeconds?: number;
        expiresAt?: string;
        previewOtp?: string;
    }>;
    verifyOtp(mobileNumber: string, otp: string, purpose: OtpPurpose): Promise<boolean>;
}
export interface IBiometricEncryptor {
    encrypt128DimEmbedding(embedding: number[], customerId: string, modelVersionId: string): {
        encryptedData: string;
        iv: string;
        authTag: string;
        keyReference: string;
    };
    decrypt128DimEmbedding(encryptedData: string, iv: string, authTag: string, customerId: string, modelVersionId: string): number[];
}
//# sourceMappingURL=index.d.ts.map
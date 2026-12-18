import type { RfidCardStatus, RfidTechnology, SupervisorReasonCategory, CustomerStatus, MilkCategory } from './enums.js';
export type RfidCardPurpose = 'FARMER_MILK_INTAKE' | 'DAIRY_MILK_DEBIT';
export type RfidLookupReason = 'MATCHED_FARMER' | 'MATCHED_DAIRY_DEBIT' | 'UNASSIGNED' | 'LOST_CARD' | 'BLOCKED_CARD' | 'REVOKED_CARD' | 'CENTER_MISMATCH' | 'CUSTOMER_SUSPENDED' | 'CUSTOMER_INACTIVE' | 'CUSTOMER_PENDING_APPROVAL' | 'NOT_FOUND' | 'BACKEND_UNREACHABLE' | 'INVALID_UID';
export type RfidScanLookupOutcome = {
    kind: 'FARMER_MATCH';
    source: 'BACKEND' | 'LOCAL_CACHE';
    cardUid: string;
    customerId: string;
    farmerCode: string;
    fullName: string;
} | {
    kind: 'DAIRY_DEBIT_MATCH';
    source: 'BACKEND' | 'LOCAL_CACHE';
    card: DairyDebitCardDTO;
} | {
    kind: 'INVALID_CARD' | 'CENTER_MISMATCH' | 'NOT_FOUND' | 'BACKEND_ERROR' | 'INVALID_UID';
    reason: RfidLookupReason;
    cardUid: string;
    message: string;
    source: 'BACKEND' | 'LOCAL_CACHE' | 'CLIENT';
};
/**
 * Canonical RFID UID normalization used identically across reader drivers,
 * local IndexedDB indexes, and backend PostgreSQL queries.
 * Strips colons, hyphens, and whitespace and uppercases cleanly.
 */
export declare function normalizeRfidUid(rawUid: string): string;
export interface RfidCard {
    id: string;
    organizationId: string;
    cardUid: string;
    cardType: RfidTechnology;
    cardPurpose?: RfidCardPurpose;
    assignedCenterId?: string | null;
    issuedLabel?: string | null;
    holderName?: string | null;
    linkedCustomerId?: string | null;
    status: RfidCardStatus;
    createdAt: string;
    updatedAt: string;
}
export interface RfidCardAssignment {
    id: string;
    rfidCardId: string;
    customerId: string;
    centerId: string;
    isActive: boolean;
    assignedAt: string;
    assignedBy: string;
    revokedAt?: string | null;
    revokedBy?: string | null;
    revocationReason?: string | null;
    cardUid?: string;
}
export interface RfidAssignDTO {
    customerId: string;
    cardUid: string;
    cardType?: RfidTechnology;
    centerId?: string;
    deviceId?: string;
    note?: string;
}
export interface RfidReplaceDTO {
    customerId: string;
    newCardUid: string;
    cardType?: RfidTechnology;
    reasonCategory: SupervisorReasonCategory | string;
    justificationNotes: string;
    centerId?: string;
    deviceId?: string;
}
export interface RfidRevokeDTO {
    cardId: string;
    status: RfidCardStatus.REVOKED | RfidCardStatus.LOST | RfidCardStatus.BLOCKED;
    reason: string;
}
export interface CustomerRfidStatusDTO {
    customerId: string;
    customerStatus: CustomerStatus;
    registrationStatus: string;
    activeCard: {
        assignmentId: string;
        cardId: string;
        cardUid: string;
        cardType: RfidTechnology;
        assignedAt: string;
    } | null;
    assignmentHistory: Array<{
        assignmentId: string;
        cardId: string;
        cardUid: string;
        isActive: boolean;
        assignedAt: string;
        assignedBy: string;
        revokedAt?: string | null;
        revocationReason?: string | null;
    }>;
}
export interface DairyDebitCardDTO {
    id: string;
    organizationId: string;
    cardUid: string;
    cardPurpose: 'DAIRY_MILK_DEBIT';
    cardType: RfidTechnology | string;
    status: RfidCardStatus | string;
    assignedCenterId?: string | null;
    assignedCenterName?: string | null;
    issuedLabel?: string | null;
    holderName?: string | null;
    linkedCustomerId?: string | null;
    linkedCustomerName?: string | null;
    linkedCustomerCode?: string | null;
    maxDailyLiters?: number | null;
    issuedAt?: string | null;
    revokedAt?: string | null;
    revocationReason?: string | null;
    updatedAt: string;
}
export interface DairySalesRateConfigDTO {
    id: string;
    organizationId: string;
    centerId?: string | null;
    milkCategory: MilkCategory | 'COW' | 'BUFFALO' | 'MIXED';
    ratePerLiter: number;
    pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA';
    fatFactor?: number;
    snfFactor?: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
    versionNumber: number;
    isActive: boolean;
}
export interface DairyMilkSaleDTO {
    id: string;
    saleCode: string;
    organizationId: string;
    centerId: string;
    sessionId?: string | null;
    rfidCardId: string;
    cardUid: string;
    holderName?: string | null;
    issuedLabel?: string | null;
    linkedCustomerId?: string | null;
    milkCategory: 'COW' | 'BUFFALO';
    quantityLiters: number;
    fatPercentage?: number | null;
    snfPercentage?: number | null;
    clrDensity?: number | null;
    appliedRatePerLiter: number;
    totalAmount: number;
    salesRateConfigId?: string | null;
    businessDate: string;
    shift: 'MORNING' | 'EVENING';
    weightSource: 'MACHINE' | 'MANUAL' | 'DERIVED';
    fatSource?: 'MACHINE' | 'MANUAL' | 'DERIVED' | null;
    snfSource?: 'MACHINE' | 'MANUAL' | 'DERIVED' | null;
    clrSource?: 'MACHINE' | 'MANUAL' | 'DERIVED' | null;
    deviceId: string;
    operatorId?: string;
    operatorName: string;
    deviceCapturedAt: string;
    serverReceivedAt?: string;
    syncedAt?: string;
    clientSaleUuid?: string;
    idempotencyKey: string;
    transactionKind?: 'DAIRY_MILK_SALE_DEBIT';
    status?: 'COMPLETED' | 'REVERSED';
    transactionStatus?: 'COMPLETED' | 'REVERSED';
}
//# sourceMappingURL=rfid.d.ts.map
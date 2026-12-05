export declare enum SyncStatus {
    LOCAL_ONLY = "LOCAL_ONLY",
    PENDING_SYNC = "PENDING_SYNC",
    SYNCING = "SYNCING",
    SYNCED = "SYNCED",
    RETRY_REQUIRED = "RETRY_REQUIRED",
    CONFLICT = "CONFLICT",
    REVOKED = "REVOKED"
}
export declare enum SyncAction {
    INSERT = "INSERT",
    UPDATE = "UPDATE",
    DELETE = "DELETE",
    RESTORE = "RESTORE"
}
export declare enum SyncEntityType {
    CUSTOMER = "CUSTOMER",
    FACE_ENROLLMENT = "FACE_ENROLLMENT",
    RFID_CARD = "RFID_CARD",
    RATE_CHART = "RATE_CHART",
    MILK_COLLECTION = "MILK_COLLECTION",
    COLLECTION_SESSION = "COLLECTION_SESSION",
    CUSTOMER_REGISTRATION = "CUSTOMER_REGISTRATION",
    AUDIT_LOG = "AUDIT_LOG"
}
export declare enum DeviceType {
    REGISTRATION_TABLET = "REGISTRATION_TABLET",
    COUNTER_TERMINAL = "COUNTER_TERMINAL",
    MOBILE_COLLECTOR = "MOBILE_COLLECTOR"
}
export declare enum DeviceStatus {
    ACTIVE = "ACTIVE",
    BLOCKED = "BLOCKED",
    DECOMMISSIONED = "DECOMMISSIONED"
}
export declare enum ConflictReason {
    DUPLICATE_MOBILE = "DUPLICATE_MOBILE",
    STALE_VERSION = "STALE_VERSION",
    CUSTOMER_REVOKED = "CUSTOMER_REVOKED",
    CUSTOMER_INACTIVE_OR_REVOKED = "CUSTOMER_INACTIVE_OR_REVOKED",
    RATE_VERSION_MISMATCH = "RATE_VERSION_MISMATCH",
    CARD_ALREADY_ASSIGNED = "CARD_ALREADY_ASSIGNED",
    DEVICE_REVOKED = "DEVICE_REVOKED",
    CONSENT_REVOKED = "CONSENT_REVOKED"
}
export interface SyncEventItem {
    eventId: string;
    entityType: SyncEntityType | string;
    action: SyncAction | string;
    idempotencyKey: string;
    payload: Record<string, unknown>;
    clientTimestamp: string;
}
export interface SyncPushRequest {
    deviceId: string;
    batchId: string;
    events: SyncEventItem[];
}
export interface SyncEventResult {
    eventId: string;
    status: 'SUCCESS' | 'DUPLICATE' | 'CONFLICT' | 'REJECTED';
    serverId?: string;
    canonicalCustomerUuid?: string;
    reason?: string;
    message?: string;
}
export interface SyncPushResponse {
    batchId: string;
    processedCount: number;
    successCount: number;
    conflictCount: number;
    duplicateCount: number;
    results: SyncEventResult[];
    serverTimestamp: string;
}
export interface DownstreamSyncEvent {
    id: string;
    eventSequence: number;
    organizationId: string;
    centerId: string | null;
    entityType: string;
    entityId: string;
    action: string;
    payload: Record<string, unknown>;
    createdAt: string;
}
export interface DownstreamTombstone {
    id: string;
    tombstoneSequence: number;
    organizationId: string;
    centerId: string | null;
    entityType: string;
    entityId: string;
    reason: string;
    deletedAt: string;
}
export interface DownstreamFaceTemplate {
    id: string;
    customerId: string;
    modelVersionId: string;
    modelName: string;
    modelVersion: string;
    embeddingEncryptedHex: string;
    embeddingIvHex: string;
    qualityScore: number;
    status: string;
}
export interface DownstreamRateCell {
    id: string;
    rateChartVersionId: string;
    milkCategory: string;
    fatPercentage: number;
    snfPercentage: number;
    ratePerUnit: number;
}
export interface SyncPullResponse {
    events: DownstreamSyncEvent[];
    tombstones: DownstreamTombstone[];
    faceTemplates: DownstreamFaceTemplate[];
    rateCells: DownstreamRateCell[];
    nextCursor: number;
    nextTombstoneCursor: number;
    hasMore: boolean;
    serverTimestamp: string;
    maxOfflineAuthHours: number;
}
export interface SyncAcknowledgeRequest {
    downstreamCursor: number;
    downstreamTombstoneCursor?: number;
    clientAppVersion?: string;
}
export interface SyncAcknowledgeResponse {
    acknowledged: boolean;
    downstreamCursor: number;
    downstreamTombstoneCursor: number;
}
export interface SyncStatusResponse {
    deviceId: string;
    deviceIdentifier: string;
    status: DeviceStatus | string;
    lastUpstreamSyncAt: string | null;
    lastDownstreamSyncAt: string | null;
    downstreamCursor: number;
    serverCursor: number;
    serverTimestamp: string;
    maxOfflineAuthHours: number;
}
export interface DeviceRegisterRequest {
    organizationId: string;
    centerId: string;
    deviceIdentifier: string;
    deviceType: DeviceType | string;
    publicKey?: string;
    appVersion?: string;
}
export interface DeviceRegisterResponse {
    deviceId: string;
    deviceIdentifier: string;
    organizationId: string;
    centerId: string;
    deviceType: string;
    status: string;
    token: string;
    maxOfflineHours: number;
    registeredAt: string;
}
export interface OfflineCustomerDirectoryRecordDTO {
    id: string;
    organizationId: string;
    centerId: string;
    customerCode: string;
    farmerCode: string;
    fullName: string;
    mobileNumber: string;
    normalizedMobileNumber?: string;
    village?: string;
    permittedCategories: Array<'COW' | 'BUFFALO'>;
    preferredCategory: 'COW' | 'BUFFALO';
    status: string;
    registrationStatus: string;
    isDeleted: boolean;
    canDeliver: boolean;
    rfidCardUid?: string | null;
    rfidCardPurpose?: 'FARMER_MILK_INTAKE' | 'DAIRY_MILK_DEBIT' | null;
    faceEnrolled?: boolean;
    version: number;
    updatedAt: string;
    balanceDue?: number;
}
export interface CustomerTombstoneDTO {
    id: string;
    entityId: string;
    entityType: string;
    reason: string;
    tombstoneSequence: number;
    deletedAt: string;
}
export interface DirectorySyncMetadataDTO {
    organizationId: string;
    centerId?: string | null;
    serverVersion: number;
    lastCursor?: string | null;
    lastTombstoneSequence: number;
    lastFullSyncAt?: string | null;
    lastDeltaSyncAt?: string | null;
    lastVerifiedAt?: string | null;
    isComplete: boolean;
    incompletePages: number;
    totalSyncedRecords: number;
}
export type ProvisionalCustomerReconciliationStatus = 'PENDING_SERVER_RECONCILIATION' | 'PENDING_APPROVAL' | 'RECONCILED_EXISTING' | 'CREATED_NEW' | 'APPROVED' | 'REJECTED' | 'CONFLICT_REVIEW_REQUIRED' | 'FAILED';
export interface ProvisionalCustomerRegistrationDTO {
    provisionalClientUuid: string;
    organizationId: string;
    centerId: string;
    fullName: string;
    mobileNumber: string;
    normalizedMobileNumber: string;
    village: string;
    preferredCategory: 'COW' | 'BUFFALO';
    permittedCategories: Array<'COW' | 'BUFFALO'>;
    rfidCardUid?: string | null;
    faceEmbedding?: number[] | null;
    faceQualityScore?: number | null;
    faceConsentAccepted: boolean;
    faceConsentCapturedAt?: string | null;
    faceModelVersion?: string | null;
    bankAccountHolderName?: string | null;
    bankName?: string | null;
    bankIfscCode?: string | null;
    bankAccountNumberEncrypted?: string | null;
    bankAccountMask?: string | null;
    bankConsentAccepted?: boolean;
    operatorId: string;
    operatorName?: string;
    deviceId: string;
    idempotencyKey: string;
    reconciliationStatus: ProvisionalCustomerReconciliationStatus;
    approvalStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | null;
    resolvedCustomerId?: string | null;
    resolvedCustomerCode?: string | null;
    conflictReason?: string | null;
    createdAt: string;
    updatedAt: string;
    lastAttemptAt?: string | null;
}
export interface ReconcileProvisionalCustomerInputDTO {
    provisionalClientUuid: string;
    idempotencyKey: string;
    organizationId: string;
    centerId: string;
    fullName: string;
    mobileNumber: string;
    village: string;
    permittedCategories: Array<'COW' | 'BUFFALO'>;
    preferredCategory?: 'COW' | 'BUFFALO';
    rfidCardUid?: string | null;
    faceEmbedding?: number[] | null;
    faceQualityScore?: number | null;
    faceConsentAccepted: boolean;
    faceConsentCapturedAt?: string | null;
    faceModelVersion?: string | null;
    bankAccountHolderName?: string | null;
    bankName?: string | null;
    bankIfscCode?: string | null;
    bankAccountNumber?: string | null;
    bankAccountNumberEncrypted?: string | null;
    bankAccountMask?: string | null;
    bankConsentAccepted?: boolean;
    deviceId?: string;
    createdAt?: string;
}
export interface ReconcileProvisionalCustomerResultDTO {
    provisionalClientUuid: string;
    reconciliationStatus: 'RECONCILED_EXISTING' | 'CREATED_NEW' | 'PENDING_APPROVAL' | 'CONFLICT_REVIEW_REQUIRED';
    approvalStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
    biometricEnrolled?: boolean;
    bankDetailsSaved?: boolean;
    canonicalCustomerId?: string | null;
    customerCode?: string | null;
    customer?: OfflineCustomerDirectoryRecordDTO | null;
    conflictReason?: string | null;
    isIdempotentReplay: boolean;
}
//# sourceMappingURL=sync.d.ts.map
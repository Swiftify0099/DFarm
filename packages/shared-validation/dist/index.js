import { z } from 'zod';
import { MilkCategory, CustomerStatus, IdentificationMethod, SessionType, RfidTechnology, RfidCardStatus, SupervisorReasonCategory, SupervisorAuthMethod, PaymentDirection, PaymentMethod, PaymentStatus, PaymentBatchStatus, ReconciliationStatus, BillingCycleType, BillingPeriodStatus, BillStatus, EmploymentStatus, EmploymentType, EmployeeShiftType, AttendanceStatus, LeaveType, LeaveStatus, SalaryCalculationBasis, EmployeeAdvanceStatus, PayrollRunStatus, PayslipPaymentStatus, SalaryPaymentMethod, SalaryPaymentStatus, UserRole, NotificationChannel, NotificationEventType, NotificationStatus, CommunicationConsentType, } from '@dfarm/shared-types';
export const E164PhoneSchema = z
    .string()
    .regex(/^\+[1-9]\d{1,14}$/, 'Must be a valid E.164 normalized phone number (e.g. +919876543210)');
/**
 * Normalizes an RFID UID into canonical uppercase alphanumeric string.
 * Strips colons, hyphens, and whitespace.
 * e.g. "04:a1:b2:c3:d4" -> "04A1B2C3D4", "RFID-94A2B81C" -> "RFID94A2B81C"
 */
export function normalizeRfidUid(rawUid) {
    if (!rawUid || typeof rawUid !== 'string') {
        throw new Error('RFID UID must be a non-empty string');
    }
    const normalized = rawUid.trim().replace(/[:\s-]/g, '').toUpperCase();
    if (!/^[0-9A-Z]{4,64}$/.test(normalized)) {
        throw new Error(`Invalid RFID UID format: "${rawUid}". Must be 4 to 64 alphanumeric characters.`);
    }
    return normalized;
}
export const RfidUidSchema = z
    .string()
    .min(4, 'RFID UID must be at least 4 characters')
    .max(64, 'RFID UID cannot exceed 64 characters')
    .transform(val => normalizeRfidUid(val));
export const CustomerAddressSchema = z.object({
    village: z.string().min(1).max(100),
    hamletArea: z.string().max(100).nullable().optional(),
    talukaSubdistrict: z.string().max(100).nullable().optional(),
    district: z.string().min(1).max(100),
    state: z.string().min(1).max(100),
    postalCode: z.string().max(20).nullable().optional(),
});
export const CustomerRegistrationSchema = z.object({
    fullName: z.string().min(2).max(150),
    mobileNumber: E164PhoneSchema,
    permittedCategories: z.array(z.nativeEnum(MilkCategory)).min(1),
    biometricConsentGranted: z.boolean().refine(val => val === true, 'Consent is required'),
    status: z.nativeEnum(CustomerStatus).default(CustomerStatus.DRAFT),
});
export const CreateCustomerInputSchema = z.object({
    fullName: z.string().min(2).max(150),
    mobileNumber: z.string().min(10, 'Mobile number must be at least 10 digits').optional(),
    normalizedMobileNumber: z.string().min(10, 'Mobile number must be at least 10 digits').optional(),
    permittedCategories: z.array(z.nativeEnum(MilkCategory)).min(1).optional(),
    milkCategories: z.array(z.nativeEnum(MilkCategory)).min(1).optional(),
    centerId: z.string().uuid().optional(),
    primaryCenterId: z.string().uuid().optional(),
    farmerCode: z.string().min(1).max(30).optional(),
    address: CustomerAddressSchema.partial().optional(),
    bankName: z.string().max(100).nullable().optional(),
    bankAccountNumber: z.string().max(50).nullable().optional(),
    bankIfscCode: z.string().max(20).nullable().optional(),
    bankAccountHolderName: z.string().max(150).nullable().optional(),
}).refine(data => !!(data.mobileNumber || data.normalizedMobileNumber), {
    message: 'Mobile number is required',
    path: ['mobileNumber'],
}).transform(data => ({
    ...data,
    mobileNumber: (data.mobileNumber || data.normalizedMobileNumber),
    permittedCategories: (data.permittedCategories || data.milkCategories || [MilkCategory.COW]),
    centerId: data.centerId || data.primaryCenterId,
}));
export const UpdateCustomerInputSchema = z.object({
    fullName: z.string().min(3).max(150).optional(),
    permittedCategories: z.array(z.nativeEnum(MilkCategory)).min(1).optional(),
    bankName: z.string().max(100).nullable().optional(),
    bankAccountNumber: z.string().max(50).nullable().optional(),
    bankIfscCode: z.string().max(20).nullable().optional(),
    bankAccountHolderName: z.string().max(150).nullable().optional(),
    address: CustomerAddressSchema.partial().optional(),
});
export const CustomerQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().optional(),
    status: z.nativeEnum(CustomerStatus).optional(),
    centerId: z.string().uuid().optional(),
    sortBy: z.enum(['full_name', 'created_at', 'farmer_code']).default('created_at'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export const CustomerDeleteSchema = z.object({
    reason: z.string().min(5, 'Reason must be at least 5 characters'),
});
export const CustomerRestoreSchema = z.object({
    reason: z.string().min(5, 'Reason must be at least 5 characters'),
});
// RFID Assignment & Lifecycle Schemas
export const RfidAssignInputSchema = z.object({
    cardUid: RfidUidSchema,
    cardType: z.nativeEnum(RfidTechnology).default(RfidTechnology.MIFARE_CLASSIC_1K),
    centerId: z.string().uuid().optional(),
    deviceId: z.string().min(1).default('REGISTRATION_APP'),
    note: z.string().max(250).optional(),
});
export const RfidReplaceInputSchema = z.object({
    newCardUid: RfidUidSchema,
    cardType: z.nativeEnum(RfidTechnology).default(RfidTechnology.MIFARE_CLASSIC_1K),
    reasonCategory: z.string().min(3).optional(),
    justificationNotes: z.string().min(5, 'Justification notes must be at least 5 characters').optional(),
    reason: z.string().optional(),
    centerId: z.string().uuid().optional(),
    deviceId: z.string().min(1).default('REGISTRATION_APP'),
}).refine(data => !!(data.reasonCategory || data.reason), {
    message: 'Replacement reason is required',
    path: ['reasonCategory'],
});
export const RfidRevokeInputSchema = z.object({
    status: z.enum([RfidCardStatus.REVOKED, RfidCardStatus.LOST, RfidCardStatus.BLOCKED]).default(RfidCardStatus.REVOKED),
    reason: z.string().min(5, 'Revocation reason must be at least 5 characters'),
});
export const RfidBlockInputSchema = z.object({
    reason: z.string().min(5, 'Block reason must be at least 5 characters'),
});
// Identification Session & Verification Schemas
export const StartIdentificationSessionSchema = z.object({
    centerId: z.string().uuid('centerId must be a valid UUID'),
    deviceId: z.string().min(1, 'deviceId is required'),
});
export const FaceIdentificationInputSchema = z.object({
    sessionId: z.string().uuid().optional(),
    centerId: z.string().uuid('centerId must be a valid UUID'),
    deviceId: z.string().min(1, 'deviceId is required'),
    probeEmbedding: z.array(z.number()).optional().nullable(),
    qualityScore: z.number().min(0).max(1).optional(),
});
export const RfidIdentificationInputSchema = z.object({
    sessionId: z.string().uuid().optional(),
    cardUid: RfidUidSchema,
    centerId: z.string().uuid('centerId must be a valid UUID'),
    deviceId: z.string().min(1, 'deviceId is required'),
});
export const SupervisorVerificationInputSchema = z.object({
    sessionId: z.string().uuid().optional(),
    targetCustomerUuid: z.string().uuid('targetCustomerUuid must be a valid UUID'),
    reasonCategory: z.nativeEnum(SupervisorReasonCategory),
    justificationNotes: z.string().min(5, 'Justification notes must be at least 5 characters'),
    authenticatedVia: z.nativeEnum(SupervisorAuthMethod).default(SupervisorAuthMethod.PIN),
    centerId: z.string().uuid('centerId must be a valid UUID'),
    deviceId: z.string().min(1, 'deviceId is required'),
    supervisorId: z.string().uuid().optional(),
    supervisorPin: z.string().optional(),
});
export const MilkCollectionInputSchema = z.object({
    customerUuid: z.string().uuid(),
    sessionType: z.nativeEnum(SessionType),
    milkCategory: z.nativeEnum(MilkCategory),
    weightKg: z.number().positive().max(250.0),
    fatPercentage: z.number().min(0.1).max(15.0),
    snfPercentage: z.number().min(5.0).max(13.0),
    identificationMethod: z.nativeEnum(IdentificationMethod),
    clientIntakeUuid: z.string().uuid(),
});
export const EncryptedBiometricTemplateSchema = z.object({
    ciphertextBase64: z.string().min(1, 'Ciphertext is required'),
    ivBase64: z.string().min(12, 'Base64 IV is required'),
    authTagBase64: z.string().min(16, 'Base64 16-byte Auth Tag is required'),
    keyReference: z.string().min(3).max(50).default('key-v1-2026'),
    algorithm: z.literal('AES-256-GCM').default('AES-256-GCM'),
});
export const FaceEnrollmentInputSchema = z.object({
    modelVersionId: z.string().uuid('Valid Model Version UUID is required'),
    encryptedTemplate: EncryptedBiometricTemplateSchema,
    qualityScore: z.number().min(0.0).max(1.0),
    livenessScore: z.number().min(0.0).max(1.0).optional().nullable(),
    livenessClassification: z.enum(['LIVE', 'SUSPECTED_SPOOF', 'RESTRICTED_PASS', 'FAILED']).default('RESTRICTED_PASS'),
    deviceId: z.string().min(1).max(100).default('REGISTRATION_APP'),
    samplesCount: z.number().int().min(1).max(10).default(3),
    officerConsentConfirmation: z.boolean().default(true),
});
export const FaceRevocationInputSchema = z.object({
    reason: z.string().min(3, 'Revocation reason required').max(500),
    permanentErasure: z.boolean().default(false),
});
export const CreateCollectionSessionSchema = z.object({
    centerId: z.string().uuid(),
    customerId: z.string().uuid(),
    operatorId: z.string().uuid(),
    deviceId: z.string().min(1).max(100),
    shiftType: z.nativeEnum(SessionType),
    selectedMilkCategory: z.nativeEnum(MilkCategory),
    identificationMethod: z.nativeEnum(IdentificationMethod),
    intakeSequenceUuid: z.string().uuid().optional(),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export const RecordQualityMeasurementSchema = z.object({
    sessionId: z.string().uuid(),
    fatPercentage: z.number().min(0.1).max(18.0),
    snfPercentage: z.number().min(4.0).max(15.0),
    densityClr: z.number().optional(),
    readingSource: z.enum(['MANUAL_ENTRY', 'SOFTWARE_SIMULATOR', 'HARDWARE_INTERFACE']).default('MANUAL_ENTRY'),
    deviceId: z.string().max(100).optional(),
});
export const RecordWeightMeasurementSchema = z.object({
    sessionId: z.string().uuid(),
    netWeight: z.number().positive().max(500.0),
    grossWeight: z.number().positive().optional(),
    tareWeight: z.number().min(0.0).optional().default(0.0),
    measurementUnit: z.enum(['KG', 'LITERS']).default('KG'),
    readingSource: z.enum(['MANUAL_ENTRY', 'SOFTWARE_SIMULATOR', 'HARDWARE_INTERFACE']).default('MANUAL_ENTRY'),
    deviceId: z.string().max(100).optional(),
});
export const ValidateSessionSchema = z.object({
    sessionId: z.string().uuid(),
    netWeight: z.number().positive().max(500.0),
    fatPercentage: z.number().min(0.1).max(18.0),
    snfPercentage: z.number().min(4.0).max(15.0),
    measurementUnit: z.enum(['KG', 'LITERS']).default('KG'),
});
export const CompleteCollectionSessionSchema = z.object({
    sessionId: z.string().uuid(),
    netWeight: z.number().positive().max(500.0),
    fatPercentage: z.number().min(0.1).max(18.0),
    snfPercentage: z.number().min(4.0).max(15.0),
    measurementUnit: z.enum(['KG', 'LITERS']).default('KG'),
    readingSource: z.enum(['MANUAL_ENTRY', 'SOFTWARE_SIMULATOR', 'HARDWARE_INTERFACE']).default('MANUAL_ENTRY'),
    clientIntakeUuid: z.string().uuid(),
    idempotencyKey: z.string().min(10).max(128),
});
export const CancelCollectionSessionSchema = z.object({
    reason: z.string().min(3).max(500),
    operatorId: z.string().uuid().optional(),
});
export const SupervisorAdjustmentSchema = z.object({
    supervisorId: z.string().uuid(),
    reason: z.string().min(5).max(500),
    adjustmentType: z.enum(['CORRECTION', 'FULL_REVERSAL']),
    adjustedNetWeight: z.number().positive().max(500.0).optional(),
    adjustedFatPercentage: z.number().min(0.1).max(18.0).optional(),
    adjustedSnfPercentage: z.number().min(4.0).max(15.0).optional(),
});
export const CenterValidationLimitsSchema = z.object({
    cowFatMin: z.number().default(2.8),
    cowFatMax: z.number().default(6.0),
    cowSnfMin: z.number().default(7.8),
    cowSnfMax: z.number().default(10.2),
    buffaloFatMin: z.number().default(5.0),
    buffaloFatMax: z.number().default(12.0),
    buffaloSnfMin: z.number().default(8.2),
    buffaloSnfMax: z.number().default(11.5),
    offlineSyncMaxDisconnectionHours: z.number().default(72),
});
export const SyncPushBatchSchema = z.object({
    deviceId: z.string().min(1).max(100),
    centerId: z.string().uuid(),
    events: z.array(z.object({
        id: z.string().uuid(),
        entityType: z.string(),
        entityId: z.string().uuid(),
        action: z.enum(['INSERT', 'UPDATE', 'DELETE', 'RESTORE']),
        payload: z.record(z.any()),
        idempotencyKey: z.string().optional(),
        createdAt: z.string().optional(),
    })).min(1),
});
export const DeviceRegisterSchema = z.object({
    deviceIdentifier: z.string().min(3).max(100),
    deviceType: z.enum(['REGISTRATION_TABLET', 'COUNTER_TERMINAL', 'MOBILE_COLLECTOR']),
    centerId: z.string().uuid(),
    organizationId: z.string().uuid().optional(),
    publicKey: z.string().optional(),
    appVersion: z.string().optional(),
});
export const DeviceRevokeSchema = z.object({
    deviceId: z.string().uuid().optional(),
    deviceIdentifier: z.string().min(3).max(100).optional(),
    reason: z.string().min(3).max(500),
});
export const SyncAcknowledgeSchema = z.object({
    deviceId: z.string().min(1).max(100).optional(),
    cursor: z.number().int().min(0).optional(),
    downstreamCursor: z.number().int().min(0).optional(),
    downstreamTombstoneCursor: z.number().int().min(0).optional(),
    clientAppVersion: z.string().optional(),
});
// ============================================================================
// PHASE 14: FEED INVENTORY, PROCUREMENT, SALES & STOCK ACCOUNTING SCHEMAS
// ============================================================================
export const CreateFeedCategorySchema = z.object({
    code: z.string().min(2).max(50).regex(/^[A-Z0-9_-]+$/i, 'Code must be alphanumeric with underscores or dashes'),
    name: z.string().min(2).max(150),
    description: z.string().max(500).optional().nullable(),
});
export const CreateFeedProductSchema = z.object({
    categoryId: z.string().uuid(),
    code: z.string().min(2).max(50).regex(/^[A-Z0-9_-]+$/i, 'Code must be alphanumeric with underscores or dashes'),
    name: z.string().min(2).max(150),
    description: z.string().max(500).optional().nullable(),
    baseUnit: z.enum(['KG', 'BAG', 'PIECE', 'LITRE']),
    packSize: z.number().positive().default(1),
    packUnit: z.string().min(1).max(20).default('KG'),
    defaultPurchasePrice: z.number().nonnegative().default(0),
    sellingPrice: z.number().positive(),
    taxRatePercent: z.number().min(0).max(100).default(0),
    hsnCode: z.string().max(20).optional().nullable(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'DISCONTINUED']).default('ACTIVE'),
    minimumStockLevel: z.number().nonnegative().default(0),
});
export const UpdateFeedProductSchema = CreateFeedProductSchema.partial().extend({
    categoryId: z.string().uuid().optional(),
});
export const CreateFeedSupplierSchema = z.object({
    supplierCode: z.string().min(2).max(50).regex(/^[A-Z0-9_-]+$/i, 'Code must be alphanumeric with underscores or dashes'),
    name: z.string().min(2).max(150),
    contactPerson: z.string().max(100).optional().nullable(),
    phoneNumber: z.string().min(10).max(20),
    email: z.string().email().optional().nullable(),
    address: z.string().max(500).optional().nullable(),
    gstNumber: z.string().max(30).optional().nullable(),
    panNumber: z.string().max(30).optional().nullable(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'BLOCKED']).default('ACTIVE'),
});
export const FeedPurchaseItemInputSchema = z.object({
    productId: z.string().uuid(),
    quantity: z.number().positive(),
    unit: z.string().min(1).max(20),
    unitCost: z.number().nonnegative(),
    taxRatePercent: z.number().min(0).max(100).default(0),
    batchNumber: z.string().max(100).optional().nullable(),
    expiryDate: z.string().optional().nullable(),
});
export const CreateFeedPurchaseSchema = z.object({
    centerId: z.string().uuid(),
    supplierId: z.string().uuid(),
    purchaseOrderNumber: z.string().max(100).optional().nullable(),
    supplierInvoiceNumber: z.string().min(1).max(100),
    purchaseDate: z.string().min(10).max(10),
    discountAmount: z.number().min(0).default(0),
    paidAmount: z.number().min(0).default(0),
    paymentMode: z.enum(['CASH', 'ONLINE', 'BANK_TRANSFER', 'UPI', 'CHEQUE']).optional().nullable(),
    paymentReference: z.string().max(120).optional().nullable(),
    items: z.array(FeedPurchaseItemInputSchema).min(1),
    notes: z.string().max(500).optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
    receiveImmediately: z.boolean().optional().default(true),
});
export const ReceiveFeedPurchaseSchema = z.object({
    idempotencyKey: z.string().min(8).max(128),
    notes: z.string().max(500).optional().nullable(),
});
export const FeedSaleItemInputSchema = z.object({
    productId: z.string().uuid(),
    quantity: z.number().positive(),
    unit: z.string().min(1).max(20),
    discountAmount: z.number().min(0).default(0),
});
export const CreateFeedSaleSchema = z.object({
    centerId: z.string().uuid(),
    customerId: z.string().uuid(),
    items: z.array(FeedSaleItemInputSchema).min(1),
    paymentMode: z.enum(['CREDIT', 'LEDGER_DEBIT', 'CASH', 'ONLINE']).default('CREDIT'),
    paymentReference: z.string().max(120).optional().nullable(),
    discountAmount: z.number().min(0).default(0),
    discountApprovedBy: z.string().uuid().optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
    clientSaleUuid: z.string().uuid().optional().nullable(),
});
export const CreateFeedReturnSchema = z.object({
    saleItemId: z.string().uuid(),
    returnQuantity: z.number().positive(),
    stockCondition: z.enum(['SALEABLE', 'DAMAGED']),
    refundMode: z.enum(['LEDGER_CREDIT', 'CASH_REFUND', 'ONLINE_REFUND']).optional(),
    reason: z.string().min(3).max(500),
    approvedBy: z.string().uuid().optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
});
export const CreateFeedSupplierPaymentSchema = z.object({
    supplierId: z.string().uuid(),
    purchaseId: z.string().uuid().optional().nullable(),
    centerId: z.string().uuid().optional().nullable(),
    amount: z.number().positive('Payment amount must be greater than zero'),
    paymentMode: z.enum(['CASH', 'ONLINE', 'BANK_TRANSFER', 'UPI', 'CHEQUE']),
    paymentReference: z.string().max(120).optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
});
export const CreateFeedCustomerRepaymentSchema = z.object({
    customerId: z.string().uuid(),
    saleId: z.string().uuid().optional().nullable(),
    centerId: z.string().uuid().optional().nullable(),
    amount: z.number().positive('Repayment amount must be greater than zero'),
    paymentChannel: z.enum(['CASH', 'ONLINE', 'BANK']),
    paymentReference: z.string().max(120).optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
});
export const CreateInventoryTransferSchema = z.object({
    sourceCenterId: z.string().uuid(),
    destinationCenterId: z.string().uuid(),
    productId: z.string().uuid(),
    quantity: z.number().positive(),
    unit: z.string().min(1).max(20),
    notes: z.string().max(500).optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
});
export const CreateInventoryAdjustmentSchema = z.object({
    centerId: z.string().uuid(),
    productId: z.string().uuid(),
    adjustmentType: z.enum(['DAMAGED_WRITE_OFF', 'STOCK_CORRECTION', 'PHYSICAL_AUDIT_SURPLUS', 'PHYSICAL_AUDIT_DEFICIT']),
    quantity: z.number().positive(),
    direction: z.enum(['IN', 'OUT']),
    reason: z.string().min(3).max(500),
    approvedBy: z.string().uuid(),
    idempotencyKey: z.string().min(8).max(128),
});
// ==========================================
// Phase 15: Customer Payments & Reconciliation
// ==========================================
export const PaymentDirectionSchema = z.nativeEnum(PaymentDirection);
export const PaymentMethodSchema = z.nativeEnum(PaymentMethod);
export const PaymentStatusSchema = z.nativeEnum(PaymentStatus);
export const PaymentBatchStatusSchema = z.nativeEnum(PaymentBatchStatus);
export const ReconciliationStatusSchema = z.nativeEnum(ReconciliationStatus);
export const CreatePayoutInputSchema = z.object({
    centerId: z.string().uuid(),
    customerId: z.string().uuid(),
    amount: z.number().positive('Payout amount must be greater than zero'),
    currency: z.string().default('INR'),
    paymentMethod: PaymentMethodSchema,
    referenceNumber: z.string().max(100).optional().nullable(),
    sourceTransactionType: z.string().max(50).default('MANUAL_PAYOUT'),
    sourceTransactionId: z.string().uuid().optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
    notes: z.string().max(500).optional().nullable(),
    allowOverpaymentAdvance: z.boolean().default(false),
});
export const ApprovePayoutInputSchema = z.object({
    comments: z.string().max(500).optional().nullable(),
});
export const SubmitPayoutInputSchema = z.object({
    paymentReference: z.string().max(100).optional().nullable(),
});
export const ConfirmPayoutInputSchema = z.object({
    paymentReference: z.string().min(1, 'Payment reference is mandatory for settlement').max(100),
    settledAt: z.string().datetime().optional(),
    notes: z.string().max(500).optional().nullable(),
});
export const FailPayoutInputSchema = z.object({
    failureReason: z.string().min(3, 'Failure reason must be at least 3 characters').max(500),
});
export const ReversePayoutInputSchema = z.object({
    reason: z.string().min(5, 'Reversal reason must be at least 5 characters').max(500),
    idempotencyKey: z.string().min(8).max(128),
});
export const CreateReceiptInputSchema = z.object({
    centerId: z.string().uuid(),
    customerId: z.string().uuid(),
    amount: z.number().positive('Receipt amount must be greater than zero'),
    currency: z.string().default('INR'),
    paymentMethod: PaymentMethodSchema,
    referenceNumber: z.string().min(1, 'Reference number is mandatory').max(100),
    sourceTransactionType: z.string().max(50).default('DEBT_REPAYMENT'),
    sourceTransactionId: z.string().uuid().optional().nullable(),
    idempotencyKey: z.string().min(8).max(128),
    notes: z.string().max(500).optional().nullable(),
});
export const ConfirmReceiptInputSchema = z.object({
    referenceNumber: z.string().min(1).max(100).optional(),
});
export const CreatePaymentBatchSchema = z.object({
    centerId: z.string().uuid().optional().nullable(),
    billingCycleId: z.string().uuid().optional().nullable(),
    billingPeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format YYYY-MM-DD required').optional().nullable(),
    billingPeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format YYYY-MM-DD required').optional().nullable(),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format YYYY-MM-DD required').optional().nullable(),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format YYYY-MM-DD required').optional().nullable(),
    paymentMethod: z.union([PaymentMethodSchema, z.string()]).default(PaymentMethod.BANK_TRANSFER),
    customerIds: z.array(z.string().uuid()).optional(),
    payoutIds: z.array(z.string().uuid()).optional(),
    idempotencyKey: z.string().min(8).max(128),
    excludeUnverifiedBankDetails: z.boolean().optional(),
    debitAccountNumber: z.string().max(30).optional(),
    initialStatus: z.enum(['DRAFT', 'CALCULATED']).optional(),
});
export const ReconcileBatchItemInputSchema = z.object({
    itemId: z.string().uuid(),
    status: z.enum(['SETTLED', 'FAILED']),
    beneficiaryReference: z.string().max(100).optional().nullable(),
    failureReason: z.string().max(500).optional().nullable(),
});
export const ReconcileBatchSchema = z.object({
    results: z.array(ReconcileBatchItemInputSchema).min(1, 'At least one beneficiary result required'),
});
export const BankStatementRowSchema = z.object({
    transactionDate: z.string(),
    referenceNumber: z.string().min(1),
    amount: z.number().positive(),
    direction: z.enum(['CREDIT', 'DEBIT']),
    description: z.string().optional().nullable(),
});
export const BankStatementImportSchema = z.object({
    fileName: z.string().min(1),
    rows: z.array(BankStatementRowSchema).min(1, 'Statement cannot be empty'),
});
export const ResolveReconciliationSchema = z.object({
    action: z.enum(['CONFIRMED_SETTLED', 'FLAGGED_MISMATCH', 'REJECTED_DUPLICATE', 'MANUALLY_MATCHED', 'DISMISSED']),
    matchedPayoutId: z.string().uuid().optional().nullable(),
    matchedReceiptId: z.string().uuid().optional().nullable(),
    notes: z.string().min(3, 'Notes must be at least 3 characters').max(500),
});
// ==============================================================================
// Billing & Customer Settlement Validation Schemas (Phase 13)
// ==============================================================================
export const BillStatusSchema = z.nativeEnum(BillStatus);
export const BillingCycleTypeSchema = z.nativeEnum(BillingCycleType);
export const BillingPeriodStatusSchema = z.nativeEnum(BillingPeriodStatus);
export const CreateBillingPeriodSchema = z.object({
    centerId: z.string().uuid('Valid Center UUID required'),
    periodName: z.string().min(2, 'Period name must be at least 2 characters').max(100),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid startDate format YYYY-MM-DD required'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid endDate format YYYY-MM-DD required'),
    cycleType: z.nativeEnum(BillingCycleType).default(BillingCycleType.CALENDAR_MONTH),
}).refine(data => data.startDate <= data.endDate, {
    message: 'startDate must be less than or equal to endDate',
    path: ['endDate'],
});
export const GenerateBillsSchema = z.object({
    customerId: z.string().uuid('Valid Customer UUID required').optional().nullable(),
    idempotencyKey: z.string().max(128).optional(),
});
export const AdjustBillSchema = z.object({
    adjustmentType: z.enum(['CREDIT', 'DEBIT']),
    amount: z.number().positive('Adjustment amount must be positive'),
    reason: z.string().min(3, 'Adjustment reason must be at least 3 characters').max(500),
});
export const SubmitReviewSchema = z.object({
    notes: z.string().max(500).optional().nullable(),
});
export const ApproveBillSchema = z.object({
    notes: z.string().max(500).optional().nullable(),
});
export const FinalizeBillSchema = z.object({
    notes: z.string().max(500).optional().nullable(),
});
export const ListBillingPeriodsQuerySchema = z.object({
    centerId: z.string().uuid().optional(),
    status: z.nativeEnum(BillingPeriodStatus).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const BillingSchedulerRunSchema = z.object({
    centerId: z.string().uuid().optional(),
    targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dryRun: z.boolean().default(false),
});
// ==============================================================================
// PHASE 11: MILK RATE MANAGEMENT VALIDATION SCHEMAS & MATRIX ENGINE
// ==============================================================================
export const CreateRateChartSchema = z.object({
    name: z.string().min(2, 'Name must be at least 2 characters').max(100),
    milkCategory: z.nativeEnum(MilkCategory),
    centerScope: z.enum(['ORGANIZATION_WIDE', 'CENTER_SPECIFIC']).optional(),
    centerId: z.string().uuid('Center ID must be a valid UUID').optional().nullable(),
    pricingType: z.enum(['GRID', 'TOTAL_SOLIDS_FORMULA', 'TWO_AXIS_FORMULA']).default('GRID'),
    axesMode: z.enum(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE']).optional(),
    description: z.string().max(500).optional().nullable(),
});
export const CreateRateVersionSchema = z.object({
    effectiveFrom: z.string().datetime({ message: 'effectiveFrom must be a valid ISO 8601 datetime' }),
    effectiveTo: z.string().datetime({ message: 'effectiveTo must be a valid ISO 8601 datetime' }).optional().nullable(),
    pricingUnit: z.enum(['PER_KG', 'PER_LITER']).default('PER_KG'),
    measurementUnit: z.enum(['KG', 'LITERS']).default('KG'),
    axesMode: z.enum(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE']).optional(),
    notes: z.string().max(500).optional().nullable(),
    fatMin: z.number().min(0.1).max(15.0).optional().nullable(),
    fatMax: z.number().min(0.1).max(15.0).optional().nullable(),
    snfMin: z.number().min(5.0).max(13.0).optional().nullable(),
    snfMax: z.number().min(5.0).max(13.0).optional().nullable(),
});
export const RateMatrixCellSchema = z.object({
    fatPercentage: z.number().refine(val => Math.round(val * 10) === Math.round(val * 100) / 10, {
        message: 'Fat percentage must have at most 1 decimal place (0.1 step)',
    }),
    snfPercentage: z.number().refine(val => Math.round(val * 10) === Math.round(val * 100) / 10, {
        message: 'SNF percentage must have at most 1 decimal place (0.1 step)',
    }).nullable().optional(),
    degreePercentage: z.number().refine(val => Math.round(val * 10) === Math.round(val * 100) / 10, {
        message: 'Degree (CLR) must have at most 1 decimal place (0.1 step)',
    }).nullable().optional(),
    ratePerUnit: z.number().positive('Rate per unit must be greater than 0').refine(val => Math.round(val * 100) === Math.round(val * 1000) / 10, { message: 'Rate per unit must have at most 2 decimal places' }),
});
export const RateMatrixSubmissionSchema = z.object({
    axesMode: z.enum(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE']).optional(),
    cells: z.array(RateMatrixCellSchema).min(1, 'Matrix must contain at least 1 rate cell'),
});
export const RateCalculationRequestSchema = z.object({
    centerId: z.string().uuid('Valid Center UUID required'),
    milkCategory: z.nativeEnum(MilkCategory),
    fat: z.number().min(0.1).max(15.0),
    snf: z.number().min(5.0).max(13.0).nullable().optional(),
    degree: z.number().min(15.0).max(45.0).nullable().optional(),
    netWeight: z.number().positive('Net weight must be positive').optional(),
    quantity: z.number().positive('Quantity must be positive').optional(),
    measurementUnit: z.enum(['KG', 'LITERS']).default('KG'),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    versionId: z.string().uuid().optional(),
}).refine(data => data.netWeight !== undefined || data.quantity !== undefined, {
    message: 'Either netWeight or quantity must be provided and positive',
    path: ['netWeight'],
}).transform(data => ({
    ...data,
    netWeight: (data.netWeight ?? data.quantity),
}));
export const RatePreviewCalculationSchema = z.object({
    fat: z.number().min(0.1).max(15.0),
    snf: z.number().min(5.0).max(13.0).nullable().optional(),
    degree: z.number().min(15.0).max(45.0).nullable().optional(),
    netWeight: z.number().positive('Net weight must be positive'),
    measurementUnit: z.enum(['KG', 'LITERS']).default('KG'),
});
/**
 * Validates a rate matrix for duplicates, decimal precision, valid step, and range integrity.
 * Supports FAT_ONLY, FAT_SNF, and FAT_SNF_DEGREE axes modes.
 */
export function validateRateMatrix(cells, category, axesMode = 'FAT_SNF', boundsOverride) {
    const errors = [];
    const seen = new Set();
    const duplicateCells = [];
    const isPos = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
    const fatBounds = {
        min: isPos(boundsOverride?.fatMin) ? boundsOverride.fatMin : 0.1,
        max: isPos(boundsOverride?.fatMax) ? boundsOverride.fatMax : 15.0,
    };
    const snfBounds = {
        min: isPos(boundsOverride?.snfMin) ? boundsOverride.snfMin : 5.0,
        max: isPos(boundsOverride?.snfMax) ? boundsOverride.snfMax : 13.0,
    };
    const degreeBounds = {
        min: isPos(boundsOverride?.degreeMin) ? boundsOverride.degreeMin : 15.0,
        max: isPos(boundsOverride?.degreeMax) ? boundsOverride.degreeMax : 45.0,
    };
    for (const cell of cells) {
        const roundedFat = Math.round(cell.fatPercentage * 10) / 10;
        const hasSnf = cell.snfPercentage !== null && cell.snfPercentage !== undefined;
        const roundedSnf = hasSnf ? Math.round(cell.snfPercentage * 10) / 10 : null;
        const hasDeg = cell.degreePercentage !== null && cell.degreePercentage !== undefined;
        const roundedDeg = hasDeg ? Math.round(cell.degreePercentage * 10) / 10 : null;
        if (!Number.isFinite(cell.fatPercentage) || roundedFat < fatBounds.min || roundedFat > fatBounds.max) {
            errors.push(`Fat ${roundedFat}% is out of bounds for ${category} (allowed: ${fatBounds.min}-${fatBounds.max}%)`);
        }
        if (axesMode === 'FAT_ONLY') {
            if (hasSnf) {
                errors.push(`FAT_ONLY rate matrix must not specify SNF values (found SNF=${roundedSnf} at Fat=${roundedFat}).`);
            }
            if (hasDeg) {
                errors.push(`FAT_ONLY rate matrix must not specify Degree values (found Degree=${roundedDeg} at Fat=${roundedFat}).`);
            }
        }
        else {
            if (!hasSnf || roundedSnf === null || !Number.isFinite(cell.snfPercentage)) {
                errors.push(`SNF % is required for ${axesMode} rate matrix at Fat=${roundedFat}%.`);
            }
            else if (roundedSnf < snfBounds.min || roundedSnf > snfBounds.max) {
                errors.push(`SNF ${roundedSnf}% is out of bounds for ${category} (allowed: ${snfBounds.min}-${snfBounds.max}%)`);
            }
            if (axesMode === 'FAT_SNF_DEGREE') {
                if (!hasDeg || roundedDeg === null || !Number.isFinite(cell.degreePercentage)) {
                    errors.push(`Degree (CLR) is required for FAT_SNF_DEGREE rate matrix at Fat=${roundedFat}%, SNF=${roundedSnf}%.`);
                }
                else if (roundedDeg < degreeBounds.min || roundedDeg > degreeBounds.max) {
                    errors.push(`Degree (CLR) ${roundedDeg} is out of bounds (allowed: ${degreeBounds.min}-${degreeBounds.max}).`);
                }
            }
            else if (hasDeg) {
                errors.push(`FAT_SNF rate matrix must not specify Degree values (found Degree=${roundedDeg} at Fat=${roundedFat}, SNF=${roundedSnf}).`);
            }
        }
        if (!Number.isFinite(cell.ratePerUnit) || cell.ratePerUnit <= 0) {
            errors.push(`Rate ${cell.ratePerUnit} at Fat: ${roundedFat}${roundedSnf !== null ? `, SNF: ${roundedSnf}` : ''} must be positive`);
        }
        const key = `${roundedFat.toFixed(1)}_${roundedSnf !== null ? roundedSnf.toFixed(1) : 'NA'}_${roundedDeg !== null ? roundedDeg.toFixed(1) : 'NA'}`;
        if (seen.has(key)) {
            duplicateCells.push({ fat: roundedFat, snf: roundedSnf, degree: roundedDeg });
            errors.push(`Duplicate cell detected at Fat: ${roundedFat}%${roundedSnf !== null ? `, SNF: ${roundedSnf}%` : ''}${roundedDeg !== null ? `, Degree: ${roundedDeg}` : ''}`);
        }
        else {
            seen.add(key);
        }
    }
    return {
        isValid: errors.length === 0,
        totalCells: cells.length,
        duplicateCells,
        errors,
    };
}
const DairyMeasurementConfigBaseObject = z.object({
    centerId: z.string().uuid().optional().nullable(),
    fatEnabled: z.boolean().default(true).refine((v) => v === true, 'Fat measurement must remain enabled.'),
    fatRequired: z.boolean().default(true).refine((v) => v === true, 'Fat measurement must remain required.'),
    fatUsedForRate: z.boolean().default(true).refine((v) => v === true, 'Fat measurement must remain used for rate calculation.'),
    snfEnabled: z.boolean().default(true),
    snfRequired: z.boolean().default(true),
    snfUsedForRate: z.boolean().default(true),
    degreeEnabled: z.boolean().default(false),
    degreeRequired: z.boolean().default(false),
    degreeUsedForRate: z.boolean().default(false),
    degreeFieldMeaning: z.literal('CLR_LACTOMETER_DEGREE').default('CLR_LACTOMETER_DEGREE'),
    degreeUnit: z.literal('CLR').default('CLR'),
    morningShiftStartHour: z.number().int().min(0).max(23).default(5),
    morningShiftEndHour: z.number().int().min(1).max(24).default(12),
    eveningShiftStartHour: z.number().int().min(0).max(23).default(16),
    eveningShiftEndHour: z.number().int().min(1).max(24).default(23),
    fatMin: z.number().min(0.1).max(15.0).nullable().optional(),
    fatMax: z.number().min(0.1).max(15.0).nullable().optional(),
    snfMin: z.number().min(4.0).max(15.0).nullable().optional(),
    snfMax: z.number().min(4.0).max(15.0).nullable().optional(),
    degreeMin: z.number().min(10.0).max(50.0).nullable().optional(),
    degreeMax: z.number().min(10.0).max(50.0).nullable().optional(),
});
export const DairyMeasurementConfigSchema = DairyMeasurementConfigBaseObject.superRefine((val, ctx) => {
    if (val.snfRequired && !val.snfEnabled) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'snfRequired cannot be true when snfEnabled is false.',
            path: ['snfRequired'],
        });
    }
    if (val.degreeRequired && !val.degreeEnabled) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'degreeRequired cannot be true when degreeEnabled is false.',
            path: ['degreeRequired'],
        });
    }
    if (val.morningShiftStartHour === val.morningShiftEndHour) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'morningShiftStartHour and morningShiftEndHour cannot be equal.',
            path: ['morningShiftEndHour'],
        });
    }
    if (val.eveningShiftStartHour === val.eveningShiftEndHour) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'eveningShiftStartHour and eveningShiftEndHour cannot be equal.',
            path: ['eveningShiftEndHour'],
        });
    }
});
/**
 * Partial/update schema for PUT /dairies/:id/measurement-config so omitted shift schedules
 * or measurement bounds preserve the active dairy configuration instead of reverting to defaults.
 */
export const DairyMeasurementConfigUpdateSchema = z
    .object({
    centerId: z.string().uuid().optional().nullable(),
    fatEnabled: z.boolean().optional().refine((v) => v === undefined || v === true, 'Fat measurement must remain enabled.'),
    fatRequired: z.boolean().optional().refine((v) => v === undefined || v === true, 'Fat measurement must remain required.'),
    fatUsedForRate: z.boolean().optional().refine((v) => v === undefined || v === true, 'Fat measurement must remain used for rate calculation.'),
    snfEnabled: z.boolean().optional(),
    snfRequired: z.boolean().optional(),
    snfUsedForRate: z.boolean().optional(),
    degreeEnabled: z.boolean().optional(),
    degreeRequired: z.boolean().optional(),
    degreeUsedForRate: z.boolean().optional(),
    degreeFieldMeaning: z.literal('CLR_LACTOMETER_DEGREE').optional(),
    degreeUnit: z.literal('CLR').optional(),
    morningShiftStartHour: z.number().int().min(0).max(23).optional(),
    morningShiftEndHour: z.number().int().min(1).max(24).optional(),
    eveningShiftStartHour: z.number().int().min(0).max(23).optional(),
    eveningShiftEndHour: z.number().int().min(1).max(24).optional(),
    fatMin: z.number().min(0.1).max(15.0).nullable().optional(),
    fatMax: z.number().min(0.1).max(15.0).nullable().optional(),
    snfMin: z.number().min(4.0).max(15.0).nullable().optional(),
    snfMax: z.number().min(4.0).max(15.0).nullable().optional(),
    degreeMin: z.number().min(10.0).max(50.0).nullable().optional(),
    degreeMax: z.number().min(10.0).max(50.0).nullable().optional(),
})
    .superRefine((val, ctx) => {
    if (val.snfEnabled === false && val.snfRequired === true) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'snfRequired cannot be true when snfEnabled is false.',
            path: ['snfRequired'],
        });
    }
    if (val.degreeEnabled === false && val.degreeRequired === true) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'degreeRequired cannot be true when degreeEnabled is false.',
            path: ['degreeRequired'],
        });
    }
    if (val.morningShiftStartHour !== undefined &&
        val.morningShiftEndHour !== undefined &&
        val.morningShiftStartHour === val.morningShiftEndHour) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'morningShiftStartHour and morningShiftEndHour cannot be equal.',
            path: ['morningShiftEndHour'],
        });
    }
    if (val.eveningShiftStartHour !== undefined &&
        val.eveningShiftEndHour !== undefined &&
        val.eveningShiftStartHour === val.eveningShiftEndHour) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'eveningShiftStartHour and eveningShiftEndHour cannot be equal.',
            path: ['eveningShiftEndHour'],
        });
    }
});
// ==============================================================================
// PHASE 16: EMPLOYEE MANAGEMENT, ATTENDANCE & PAYROLL SCHEMAS
// ==============================================================================
export const PayrollRunStatusSchema = z.nativeEnum(PayrollRunStatus);
export const PayslipPaymentStatusSchema = z.nativeEnum(PayslipPaymentStatus);
export const SalaryPaymentStatusSchema = z.nativeEnum(SalaryPaymentStatus);
export const CreateEmployeeSchema = z.object({
    employeeCode: z.string().min(2).max(50).optional(),
    firstName: z.string().min(1).max(100),
    lastName: z.string().min(1).max(100),
    mobileNumber: z.string().min(10).max(20),
    email: z.string().email().optional().nullable(),
    nationalIdMask: z.string().max(50).optional().nullable(),
    addressLine1: z.string().max(255).optional().nullable(),
    addressLine2: z.string().max(255).optional().nullable(),
    city: z.string().max(100).optional().nullable(),
    state: z.string().max(100).optional().nullable(),
    postalCode: z.string().max(20).optional().nullable(),
    joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
    employmentStatus: z.nativeEnum(EmploymentStatus).default(EmploymentStatus.ACTIVE),
    employmentType: z.nativeEnum(EmploymentType).default(EmploymentType.FULL_TIME),
    designation: z.string().min(1).max(100),
    department: z.string().min(1).max(100),
    primaryCenterId: z.string().uuid().optional().nullable(),
    emergencyContactName: z.string().max(150).optional().nullable(),
    emergencyContactPhone: z.string().max(20).optional().nullable(),
    emergencyContactRelation: z.string().max(50).optional().nullable(),
    emergencyContactApproved: z.boolean().default(false),
    bankName: z.string().max(100).optional().nullable(),
    bankAccountNumberMask: z.string().max(50).optional().nullable(),
    bankIfsc: z.string().max(20).optional().nullable(),
    role: z.nativeEnum(UserRole).optional(),
    createUserAccount: z.boolean().default(false),
    username: z.string().min(3).max(50).optional(),
});
export const UpdateEmployeeSchema = z.object({
    firstName: z.string().min(1).max(100).optional(),
    lastName: z.string().min(1).max(100).optional(),
    mobileNumber: z.string().min(10).max(20).optional(),
    email: z.string().email().optional().nullable(),
    nationalIdMask: z.string().max(50).optional().nullable(),
    addressLine1: z.string().max(255).optional().nullable(),
    addressLine2: z.string().max(255).optional().nullable(),
    city: z.string().max(100).optional().nullable(),
    state: z.string().max(100).optional().nullable(),
    postalCode: z.string().max(20).optional().nullable(),
    joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    terminationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    employmentStatus: z.nativeEnum(EmploymentStatus).optional(),
    employmentType: z.nativeEnum(EmploymentType).optional(),
    designation: z.string().min(1).max(100).optional(),
    department: z.string().min(1).max(100).optional(),
    primaryCenterId: z.string().uuid().optional().nullable(),
    emergencyContactName: z.string().max(150).optional().nullable(),
    emergencyContactPhone: z.string().max(20).optional().nullable(),
    emergencyContactRelation: z.string().max(50).optional().nullable(),
    emergencyContactApproved: z.boolean().optional(),
    bankName: z.string().max(100).optional().nullable(),
    bankAccountNumberMask: z.string().max(50).optional().nullable(),
    bankIfsc: z.string().max(20).optional().nullable(),
});
export const AssignEmployeeRoleSchema = z.object({
    role: z.nativeEnum(UserRole),
    centerIds: z.array(z.string().uuid()).optional(),
    primaryCenterId: z.string().uuid().optional(),
});
export const AssignEmployeeCenterSchema = z.object({
    centerId: z.string().uuid(),
    isPrimary: z.boolean().default(false),
});
export const CreateShiftSchema = z.object({
    code: z.string().min(2).max(50),
    name: z.string().min(2).max(100),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Must be HH:MM or HH:MM:SS'),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Must be HH:MM or HH:MM:SS'),
    gracePeriodMinutes: z.number().int().min(0).max(120).default(15),
    halfDayThresholdHours: z.number().min(1).max(12).default(4.0),
    fullDayThresholdHours: z.number().min(2).max(24).default(8.0),
});
export const RecordAttendanceSchema = z.object({
    employeeId: z.string().uuid(),
    centerId: z.string().uuid(),
    attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shiftType: z.nativeEnum(EmployeeShiftType).default(EmployeeShiftType.GENERAL),
    shiftId: z.string().uuid().optional().nullable(),
    checkInTime: z.string().datetime().optional().nullable(),
    checkOutTime: z.string().datetime().optional().nullable(),
    status: z.nativeEnum(AttendanceStatus).default(AttendanceStatus.PRESENT),
    overtimeHours: z.number().min(0).max(24).default(0),
    notes: z.string().max(500).optional().nullable(),
});
export const AttendanceCorrectionSchema = z.object({
    checkInTime: z.string().datetime().optional().nullable(),
    checkOutTime: z.string().datetime().optional().nullable(),
    status: z.nativeEnum(AttendanceStatus).optional(),
    overtimeHours: z.number().min(0).max(24).optional(),
    reason: z.string().min(5, 'Correction reason is mandatory and must be at least 5 characters'),
    notes: z.string().max(500).optional().nullable(),
});
export const CreateLeaveRequestSchema = z.object({
    employeeId: z.string().uuid(),
    leaveType: z.nativeEnum(LeaveType),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    daysCount: z.number().positive(),
    reason: z.string().min(3).max(500),
});
export const ApproveLeaveSchema = z.object({
    status: z.enum([LeaveStatus.APPROVED, LeaveStatus.REJECTED]),
    rejectionReason: z.string().max(500).optional().nullable(),
});
export const CreateSalaryStructureSchema = z.object({
    employeeId: z.string().uuid(),
    calculationBasis: z.nativeEnum(SalaryCalculationBasis).default(SalaryCalculationBasis.MONTHLY),
    baseSalary: z.number().nonnegative(),
    hra: z.number().nonnegative().default(0),
    travelAllowance: z.number().nonnegative().default(0),
    specialAllowance: z.number().nonnegative().default(0),
    medicalAllowance: z.number().nonnegative().default(0),
    providentFundEmployee: z.number().nonnegative().default(0),
    professionalTax: z.number().nonnegative().default(0),
    tdsTax: z.number().nonnegative().default(0),
    otherDeductions: z.number().nonnegative().default(0),
    overtimeHourlyRate: z.number().nonnegative().default(0),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});
export const CreateEmployeeAdvanceSchema = z.object({
    employeeId: z.string().uuid(),
    amount: z.number().positive(),
    monthlyInstallment: z.number().positive(),
    reason: z.string().min(5).max(500),
});
export const ApproveEmployeeAdvanceSchema = z.object({
    status: z.enum([EmployeeAdvanceStatus.APPROVED, EmployeeAdvanceStatus.REJECTED]),
    disbursedAmount: z.number().positive().optional(),
});
export const InitiatePayrollRunSchema = z.object({
    centerId: z.string().uuid().optional().nullable(),
    year: z.number().int().min(2020).max(2100),
    month: z.number().int().min(1).max(12),
    notes: z.string().max(500).optional().nullable(),
});
export const ApprovePayrollRunSchema = z.object({
    action: z.enum(['APPROVE', 'REJECT']),
    notes: z.string().max(500).optional().nullable(),
});
export const FinalizePayrollRunSchema = z.object({
    notes: z.string().max(500).optional().nullable(),
});
export const RecordSalaryPaymentSchema = z.object({
    payrollRunId: z.string().uuid(),
    payslipId: z.string().uuid(),
    employeeId: z.string().uuid(),
    amount: z.number().positive(),
    paymentMethod: z.nativeEnum(SalaryPaymentMethod).default(SalaryPaymentMethod.BANK_TRANSFER),
    transactionId: z.string().max(100).optional().nullable(),
    bankName: z.string().max(100).optional().nullable(),
    bankAccountMask: z.string().max(50).optional().nullable(),
    bankIfsc: z.string().max(20).optional().nullable(),
    notes: z.string().max(500).optional().nullable(),
});
// ==============================================================================
// PHASE 19: NOTIFICATION ENGINE, PUSH & WHATSAPP BUSINESS AUTOMATION
// ==============================================================================
export const NotificationChannelSchema = z.nativeEnum(NotificationChannel);
export const NotificationEventTypeSchema = z.nativeEnum(NotificationEventType);
export const NotificationStatusSchema = z.nativeEnum(NotificationStatus);
export const CommunicationConsentTypeSchema = z.nativeEnum(CommunicationConsentType);
export const DeviceTokenRegistrationSchema = z.object({
    deviceId: z.string().min(1, 'Device ID is required').max(128),
    devicePlatform: z.enum(['ANDROID', 'IOS', 'WEB']).default('ANDROID'),
    fcmToken: z.string().min(10, 'FCM token must be valid string').max(4096),
});
export const DeviceTokenRefreshSchema = z.object({
    deviceId: z.string().min(1, 'Device ID is required').max(128),
    fcmToken: z.string().min(10, 'FCM token must be valid string').max(4096),
});
export const CommunicationPreferenceSchema = z.object({
    whatsappOptIn: z.boolean().default(true),
    pushOptIn: z.boolean().default(true),
    smsOptIn: z.boolean().default(true),
    preferredLanguage: z.enum(['mr', 'en']).default('mr'),
    optOutReason: z.string().max(500).optional().nullable(),
});
export const ListCustomerNotificationsQuerySchema = z.object({
    isRead: z.coerce.boolean().optional(),
    channel: z.nativeEnum(NotificationChannel).optional(),
    eventType: z.nativeEnum(NotificationEventType).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const SendNotificationRequestSchema = z.object({
    customerId: z.string().uuid('Valid customer ID required'),
    eventType: z.nativeEnum(NotificationEventType),
    eventId: z.string().min(1).max(128),
    idempotencyKey: z.string().min(1).max(128),
    channels: z.array(z.nativeEnum(NotificationChannel)).optional(),
    customTitle: z.string().max(255).optional(),
    customBody: z.string().max(4000).optional(),
    metadata: z.record(z.unknown()).optional(),
    forceLanguage: z.enum(['mr', 'en']).optional(),
});
export const WhatsAppWebhookVerificationSchema = z.object({
    'hub.mode': z.string(),
    'hub.challenge': z.string(),
    'hub.verify_token': z.string(),
});
// ==============================================================================
// MASTER OFFLINE CUSTOMER RECONCILIATION, DAIRY DEBIT RFID, SNF, PERMISSIONS & AMC
// ==============================================================================
export const ProvisionalCustomerReconcileSchema = z.object({
    provisionalClientUuid: z.string().uuid('Valid provisional UUID is required'),
    idempotencyKey: z.string().min(4).max(128),
    organizationId: z.string().uuid().optional(),
    centerId: z.string().uuid('Valid centerId is required'),
    fullName: z.string().trim().min(2, 'Customer full name is required').max(150),
    mobileNumber: z.string().trim().min(10, 'Valid mobile number is required').max(20),
    village: z.string().trim().min(1).max(120).optional().default('Local Center'),
    permittedCategories: z.array(z.enum(['COW', 'BUFFALO'])).min(1).default(['COW']),
    preferredCategory: z.enum(['COW', 'BUFFALO']).optional(),
    rfidCardUid: RfidUidSchema.optional().nullable(),
    faceEmbedding: z.array(z.number().finite()).length(128).optional().nullable(),
    faceQualityScore: z.number().min(0).max(100).optional().nullable(),
    faceConsentAccepted: z.boolean().default(false),
    faceConsentCapturedAt: z.string().optional().nullable(),
    faceModelVersion: z.string().max(64).optional().nullable(),
    bankAccountHolderName: z.string().trim().max(150).optional().nullable(),
    bankName: z.string().trim().max(100).optional().nullable(),
    bankIfscCode: z.string().trim().max(20).optional().nullable(),
    bankAccountNumber: z.string().trim().max(256).optional().nullable(),
    bankAccountNumberEncrypted: z.string().trim().max(512).optional().nullable(),
    bankAccountMask: z.string().trim().max(30).optional().nullable(),
    bankConsentAccepted: z.boolean().optional().default(false),
    deviceId: z.string().max(120).optional(),
    createdAt: z.string().optional(),
});
export const DairyDebitCardCreateSchema = z.object({
    cardUid: RfidUidSchema,
    cardType: z.nativeEnum(RfidTechnology).default(RfidTechnology.MIFARE_CLASSIC_1K),
    assignedCenterId: z.string().uuid().optional().nullable(),
    issuedLabel: z.string().trim().min(2, 'Card label is required').max(120),
    holderName: z.string().trim().max(150).optional().nullable(),
    linkedCustomerId: z.string().uuid().optional().nullable(),
    maxDailyLiters: z.number().positive().max(10000).optional().nullable(),
});
export const DairySalesRateConfigSchema = z.object({
    centerId: z.string().uuid().optional().nullable(),
    milkCategory: z.enum(['COW', 'BUFFALO', 'MIXED']),
    ratePerLiter: z.number().positive('Sale rate per liter must be positive').max(500),
    pricingMode: z.enum(['FLAT_PER_LITER', 'QUALITY_FORMULA']).default('FLAT_PER_LITER'),
    fatFactor: z.number().min(0).max(50).optional().default(0),
    snfFactor: z.number().min(0).max(50).optional().default(0),
    effectiveFrom: z.string().optional(),
});
export const DairyMilkSaleCreateSchema = z.object({
    idempotencyKey: z.string().min(4).max(128),
    clientSaleUuid: z.string().uuid().optional(),
    centerId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional().nullable(),
    cardUid: RfidUidSchema,
    milkCategory: z.enum(['COW', 'BUFFALO']),
    quantityLiters: z.number().positive().max(5000),
    fatPercentage: z.number().min(0).max(18).optional().nullable(),
    snfPercentage: z.number().min(0).max(15).optional().nullable(),
    clrDensity: z.number().min(10).max(50).optional().nullable(),
    appliedRatePerLiter: z.number().positive().optional(),
    totalAmount: z.number().positive().optional(),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    shift: z.enum(['MORNING', 'EVENING']).optional(),
    deviceCapturedAt: z.string().optional(),
    deviceId: z.string().max(120).optional(),
    weightSource: z.enum(['MACHINE', 'MANUAL', 'DERIVED']).default('MANUAL'),
    fatSource: z.enum(['MACHINE', 'MANUAL', 'DERIVED']).optional().default('MANUAL'),
    snfSource: z.enum(['MACHINE', 'MANUAL', 'DERIVED']).optional().default('MANUAL'),
    clrSource: z.enum(['MACHINE', 'MANUAL', 'DERIVED']).optional().default('MANUAL'),
    rawScaleFrame: z.string().max(500).optional().nullable(),
    rawAnalyzerFrame: z.string().max(500).optional().nullable(),
});
export const SnfFormulaConfigSchema = z.object({
    centerId: z.string().uuid().optional().nullable(),
    formulaName: z.string().trim().min(2).max(120).default('Standard Richmond Modified (IS 10083)'),
    clrDivisor: z.number().positive().min(1).max(20).default(4.0),
    fatCoefficient: z.number().min(0).max(5).default(0.21),
    constantOffset: z.number().min(-5).max(5).default(0.36),
    referenceTempC: z.number().min(0).max(60).default(27.0),
    tempCorrectionPerC: z.number().min(0).max(2).default(0.2),
    enableTempCorrection: z.boolean().default(false),
    minValidClr: z.number().min(10).max(40).default(18.0),
    maxValidClr: z.number().min(15).max(50).default(38.0),
});
export const StaffPermissionGrantSchema = z.object({
    permissionKey: z.string().trim().min(2).max(100),
    grantType: z.enum(['GRANT', 'REVOKE']),
    reason: z.string().trim().min(3, 'Audit reason is required').max(500),
    expiresAt: z.string().datetime().optional().nullable(),
});
export const AmcPlanPolicySchema = z.object({
    gracePeriodDays: z.number().int().min(0).max(180).default(14),
    renewalWarningDays: z.number().int().min(0).max(180).default(30),
    collectionExpiryPolicy: z
        .enum(['ALLOW_WITH_WARNING', 'READ_ONLY', 'BLOCK'])
        .default('ALLOW_WITH_WARNING'),
    dairyAdminExpiryPolicy: z
        .enum(['ALLOW_WITH_WARNING', 'READ_ONLY', 'BLOCK'])
        .default('ALLOW_WITH_WARNING'),
});
// Unified Dairy Operations Schemas: Advances, Retail Sales, Bulk Dispatch, Annual Bonus, Support
export const AdvanceRequestSchema = z.object({
    customerId: z.string().uuid(),
    centerId: z.string().uuid().optional(),
    requestedAmount: z.number().positive('Requested amount must be greater than 0').max(1000000),
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
    recoveryType: z.enum(['MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS', 'MANUAL']).default('MONTHLY_BILL_DEDUCTION'),
    accountingMode: z.enum(['LEGACY_FULL_PRINCIPAL_DEBIT', 'INSTALLMENT_SCHEDULE']).optional(),
    installmentCount: z.number().int().min(1).max(60).optional().nullable(),
    firstDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    installmentFrequency: z.enum(['MONTHLY', 'FORTNIGHTLY', 'TEN_DAY', 'DAILY', 'ONE_TIME']).optional(),
    advanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
export const AdvanceApproveSchema = z.object({
    approvedAmount: z.number().positive().max(1000000).optional(),
    approvalNotes: z.string().trim().max(500).optional(),
    makerCheckerOverrideReason: z
        .string()
        .trim()
        .min(5, 'Maker-checker override reason must be at least 5 characters')
        .max(500)
        .optional()
        .nullable(),
    disburseImmediately: z.boolean().optional().default(false),
    disbursementChannel: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE']).optional().default('CASH'),
    disbursementReference: z.string().trim().max(120).optional().nullable(),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
export const AdvanceRejectSchema = z.object({
    rejectionReason: z.string().trim().min(3, 'Rejection reason is required').max(500),
});
export const AdvanceDisburseSchema = z.object({
    disbursementChannel: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE']).default('CASH'),
    disbursementReference: z.string().trim().max(120).optional().nullable(),
    advanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
export const AdvanceRecoverSchema = z.object({
    amount: z.number().positive('Recovery amount must be greater than 0').max(1000000),
    recoveryMode: z.enum(['BILL_DEDUCTION', 'MANUAL_CASH', 'MANUAL_ONLINE', 'LEDGER_OFFSET']).default('MANUAL_CASH'),
    referenceBillId: z.string().uuid().optional().nullable(),
    referenceNumber: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(4).max(128),
});
export const AdvanceRecoveryReverseSchema = z.object({
    reversalReason: z.string().trim().min(3, 'Reversal reason must be at least 3 characters').max(500),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
const isThreeDecimalQuantity = (val) => Number.isFinite(val) && Math.abs(val * 1000 - Math.round(val * 1000)) < 1e-4;
const isTwoDecimalMoney = (val) => Number.isFinite(val) && Math.abs(val * 100 - Math.round(val * 100)) < 1e-4;
export const RetailMilkSaleItemSchema = z.object({
    milkCategory: z.enum(['COW', 'BUFFALO', 'MIXED']),
    quantityLiters: z
        .number()
        .positive()
        .max(10000)
        .refine(isThreeDecimalQuantity, 'Quantity supports at most 3 decimal places'),
    fatPercentage: z.number().min(0).max(18).optional().nullable(),
    snfPercentage: z.number().min(0).max(15).optional().nullable(),
    clrDensity: z.number().min(10).max(50).optional().nullable(),
    ratePerLiter: z.number().positive().max(500).optional(),
    discountAmount: z
        .number()
        .min(0)
        .max(10000000)
        .refine(isTwoDecimalMoney, 'Discount amount supports at most 2 decimal places')
        .default(0),
    notes: z.string().trim().max(300).optional().nullable(),
});
export const RetailMilkPaymentAllocationSchema = z.object({
    paymentMode: z.enum(['CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE']),
    amount: z
        .number()
        .positive()
        .max(100000000)
        .refine(isTwoDecimalMoney, 'Payment amount supports at most 2 decimal places'),
    paymentReference: z.string().trim().max(120).optional().nullable(),
});
export const RetailMilkSaleCreateSchema = z
    .object({
    idempotencyKey: z.string().trim().min(4).max(128),
    centerId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional().nullable(),
    buyerName: z.string().trim().min(1).max(150).optional(),
    buyerPhone: z.string().trim().max(25).optional().nullable(),
    milkCategory: z.enum(['COW', 'BUFFALO', 'MIXED']).optional(),
    quantityLiters: z
        .number()
        .positive()
        .max(10000)
        .refine(isThreeDecimalQuantity, 'Quantity supports at most 3 decimal places')
        .optional(),
    fatPercentage: z.number().min(0).max(18).optional().nullable(),
    snfPercentage: z.number().min(0).max(15).optional().nullable(),
    clrDensity: z.number().min(10).max(50).optional().nullable(),
    ratePerLiter: z.number().positive().max(500).optional(),
    items: z.array(RetailMilkSaleItemSchema).min(1).max(25).optional(),
    discountAmount: z
        .number()
        .min(0)
        .max(10000000)
        .refine(isTwoDecimalMoney, 'Discount amount supports at most 2 decimal places')
        .default(0),
    paymentMode: z
        .enum(['CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CREDIT_LEDGER', 'MIXED'])
        .default('CASH'),
    paidAmount: z
        .number()
        .min(0)
        .max(100000000)
        .refine(isTwoDecimalMoney, 'Paid amount supports at most 2 decimal places')
        .optional(),
    paymentAllocations: z.array(RetailMilkPaymentAllocationSchema).min(1).max(10).optional(),
    paymentReference: z.string().trim().max(120).optional().nullable(),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    shift: z.enum(['MORNING', 'EVENING']).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
    sourceTankId: z.string().uuid().optional().nullable(),
    sourceBatchId: z.string().uuid().optional().nullable(),
    stockBypassReason: z.string().trim().min(5).max(300).optional().nullable(),
})
    .superRefine((val, ctx) => {
    const hasItems = Array.isArray(val.items) && val.items.length > 0;
    const hasLegacySingle = Boolean(val.milkCategory && val.quantityLiters !== undefined);
    if (!hasItems && !hasLegacySingle) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Provide either items or milkCategory and quantityLiters',
        });
    }
    if (val.paymentMode === 'MIXED' && (!val.paymentAllocations || val.paymentAllocations.length === 0)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'paymentAllocations are required when paymentMode is MIXED',
            path: ['paymentAllocations'],
        });
    }
    if (val.paymentMode === 'CREDIT_LEDGER' && !val.customerId) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Credit retail sales require a registered customerId',
            path: ['customerId'],
        });
    }
});
export const RetailMilkSalePaymentSchema = z.object({
    amount: z
        .number()
        .positive()
        .max(100000000)
        .refine(isTwoDecimalMoney, 'Payment amount supports at most 2 decimal places'),
    paymentMode: z.enum(['CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE']).default('CASH'),
    paymentReference: z.string().trim().max(120).optional().nullable(),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(4).max(128),
});
export const RetailMilkSaleReturnSchema = z.object({
    returnQuantityLiters: z
        .number()
        .positive()
        .max(10000)
        .refine(isThreeDecimalQuantity, 'Return quantity supports at most 3 decimal places'),
    saleItemId: z.string().uuid().optional().nullable(),
    reason: z.string().trim().min(3).max(500),
    refundMode: z.enum(['CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'LEDGER_CREDIT']).default('CASH'),
    idempotencyKey: z.string().trim().min(4).max(128),
});
export const RetailMilkSaleCancelSchema = z.object({
    reason: z.string().trim().min(3).max(500),
    refundMode: z.enum(['CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'LEDGER_CREDIT']).optional(),
    idempotencyKey: z.string().trim().min(4).max(128),
});
export const RetailMilkSaleCorrectSchema = z.object({
    reason: z.string().trim().min(3).max(500),
    refundMode: z.enum(['CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'LEDGER_CREDIT']).optional(),
    idempotencyKey: z.string().trim().min(4).max(128),
    replacementSale: RetailMilkSaleCreateSchema,
});
export const BulkMilkBuyerSchema = z.object({
    buyerCode: z.string().trim().min(2).max(40).optional(),
    name: z.string().trim().min(2).max(150),
    buyerType: z.enum(['MILK_PLANT', 'MILK_UNION', 'BULK_BUYER', 'INSTITUTIONAL']),
    contactPerson: z.string().trim().max(120).optional().nullable(),
    phoneNumber: z.string().trim().max(25).optional().nullable(),
    email: z.string().email().optional().nullable(),
    address: z.string().trim().max(500).optional().nullable(),
    gstNumber: z.string().trim().max(30).optional().nullable(),
    defaultCowRate: z.number().positive().max(500).optional().nullable(),
    defaultBuffaloRate: z.number().positive().max(500).optional().nullable(),
    defaultMixedRate: z.number().positive().max(500).optional().nullable(),
    creditLimitAmount: z.number().min(0).max(100000000).optional().nullable(),
    paymentTermsDays: z.number().int().min(0).max(365).optional().nullable(),
});
export const BulkMilkBuyerUpdateSchema = z
    .object({
    name: z.string().trim().min(2).max(150).optional(),
    buyerType: z.enum(['MILK_PLANT', 'MILK_UNION', 'BULK_BUYER', 'INSTITUTIONAL']).optional(),
    contactPerson: z.string().trim().max(120).optional().nullable(),
    phoneNumber: z.string().trim().max(25).optional().nullable(),
    email: z.string().email().optional().nullable(),
    address: z.string().trim().max(500).optional().nullable(),
    gstNumber: z.string().trim().max(30).optional().nullable(),
    defaultCowRate: z.number().positive().max(500).optional().nullable(),
    defaultBuffaloRate: z.number().positive().max(500).optional().nullable(),
    defaultMixedRate: z.number().positive().max(500).optional().nullable(),
    creditLimitAmount: z.number().min(0).max(100000000).optional().nullable(),
    paymentTermsDays: z.number().int().min(0).max(365).optional().nullable(),
})
    .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided for update');
export const BulkBuyerDeactivateSchema = z.object({
    isActive: z.boolean().default(false),
    reason: z.string().trim().min(3).max(500),
});
export const BulkBuyerRateAgreementSchema = z.object({
    milkCategory: z.enum(['COW', 'BUFFALO', 'MIXED']),
    agreedRatePerLiter: z.number().positive().max(500),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    agreementReference: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().default(true),
});
export const BulkDispatchCreateSchema = z.object({
    idempotencyKey: z.string().trim().min(4).max(128),
    centerId: z.string().uuid().optional(),
    buyerId: z.string().uuid(),
    dispatchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dispatchTime: z.string().trim().max(20).optional(),
    shift: z.enum(['MORNING', 'EVENING']).optional().nullable(),
    milkCategory: z.enum(['COW', 'BUFFALO', 'MIXED']).default('MIXED'),
    dispatchedQuantityLiters: z
        .number()
        .positive()
        .max(100000)
        .refine(isThreeDecimalQuantity, 'Dispatched quantity supports at most 3 decimal places'),
    fatPercentage: z.number().min(0).max(18).optional().nullable(),
    snfPercentage: z.number().min(0).max(15).optional().nullable(),
    clrDensity: z.number().min(10).max(50).optional().nullable(),
    ratePerLiter: z.number().positive().max(500).optional(),
    dispatchRateMode: z.enum(['BUYER_AGREEMENT', 'BUYER_DEFAULT', 'MANUAL']).optional(),
    agreementId: z.string().uuid().optional().nullable(),
    status: z.enum(['DRAFT', 'DISPATCHED']).optional(),
    tankerNumber: z.string().trim().max(60).optional().nullable(),
    driverName: z.string().trim().max(120).optional().nullable(),
    driverPhone: z.string().trim().max(25).optional().nullable(),
    sealNumber: z.string().trim().max(60).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    sourceTankId: z.string().uuid().optional().nullable(),
    sourceBatchId: z.string().uuid().optional().nullable(),
    stockBypassReason: z.string().trim().min(5).max(300).optional().nullable(),
});
export const BulkDispatchReceiveSchema = z.object({
    acceptedQuantityLiters: z
        .number()
        .min(0)
        .max(100000)
        .refine(isThreeDecimalQuantity, 'Accepted quantity supports at most 3 decimal places'),
    rejectedQuantityLiters: z
        .number()
        .min(0)
        .max(100000)
        .refine(isThreeDecimalQuantity, 'Rejected quantity supports at most 3 decimal places')
        .default(0),
    shortageLiters: z
        .number()
        .min(0)
        .max(100000)
        .refine(isThreeDecimalQuantity, 'Shortage quantity supports at most 3 decimal places')
        .optional(),
    deductionAdjustmentAmount: z
        .number()
        .min(0)
        .max(10000000)
        .refine(isTwoDecimalMoney, 'Deduction adjustment supports at most 2 decimal places')
        .default(0),
    acceptedFatPercentage: z.number().min(0).max(18).optional().nullable(),
    acceptedSnfPercentage: z.number().min(0).max(15).optional().nullable(),
    acceptedClrDensity: z.number().min(10).max(50).optional().nullable(),
    rejectionNotes: z.string().trim().max(500).optional().nullable(),
});
export const BulkDispatchSettlementSchema = z.object({
    amount: z
        .number()
        .positive()
        .max(100000000)
        .refine(isTwoDecimalMoney, 'Settlement amount supports at most 2 decimal places'),
    paymentChannel: z.enum(['CASH', 'ONLINE', 'BANK_TRANSFER', 'CHEQUE', 'UPI']).default('BANK_TRANSFER'),
    paymentReference: z.string().trim().min(2).max(120),
    settlementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(4).max(128),
});
export const BulkDispatchCancelSchema = z.object({
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
export const BulkDispatchSettlementReverseSchema = z.object({
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(4).max(128),
});
export const BonusPeriodCreateSchema = z
    .object({
    periodCode: z.string().trim().min(2).max(60).optional(),
    name: z.string().trim().min(3).max(150),
    periodType: z.enum(['ANNUAL', 'HALF_YEARLY', 'QUARTERLY', 'CUSTOM']).default('ANNUAL'),
    financialYear: z.string().trim().min(4).max(20),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
    .refine((v) => v.startDate <= v.endDate, {
    message: 'startDate must be on or before endDate',
    path: ['endDate'],
});
export const BonusPeriodCloseSchema = z.object({
    closureNotes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
export const BonusPeriodReopenSchema = z.object({
    reason: z.string().trim().min(5, 'Reopen reason (minimum 5 characters) is required').max(500),
});
export const BonusEligibilityRuleSchema = z.object({
    centerId: z.string().uuid().optional().nullable(),
    milkCategory: z.enum(['ALL', 'COW', 'BUFFALO']).default('ALL'),
    minCollectionLiters: z.number().min(0).max(1000000).default(0),
    minActiveDays: z.number().int().min(0).max(366).default(0),
    minCollectionCount: z.number().int().min(0).max(5000).default(0),
    minAvgFat: z.number().min(0).max(18).optional().nullable(),
    minAvgSnf: z.number().min(0).max(16).optional().nullable(),
    fixedAmount: z.number().min(0).max(1000000).default(0),
    ratePerLiter: z.number().min(0).max(500).default(0),
    qualityBonusPerLiter: z.number().min(0).max(500).default(0),
    bonusPercentage: z.number().min(0).max(500).default(0),
    isActive: z.boolean().default(true),
});
export const BonusSchemeCreateSchema = z
    .object({
    periodId: z.string().uuid().optional().nullable(),
    centerId: z.string().uuid().optional().nullable(),
    name: z.string().trim().min(3).max(150),
    schemeType: z.enum(['ANNUAL_BONUS', 'INCENTIVE', 'FESTIVAL_BONUS', 'QUALITY_INCENTIVE']).default('ANNUAL_BONUS'),
    periodType: z.enum(['ANNUAL', 'HALF_YEARLY', 'QUARTERLY', 'CUSTOM']).default('ANNUAL'),
    description: z.string().trim().max(1000).optional().nullable(),
    financialYear: z.string().trim().min(4).max(20),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    milkCategoryFilter: z.enum(['ALL', 'COW', 'BUFFALO']).default('ALL'),
    calculationModel: z.enum(['FIXED_AMOUNT', 'PER_LITER', 'QUALITY_BASED', 'HYBRID']),
    ledgerTransactionType: z.enum(['CUSTOMER_INCENTIVE_CREDIT', 'ANNUAL_BONUS_CREDIT']).default('CUSTOMER_INCENTIVE_CREDIT'),
    fixedAmountPerFarmer: z.number().min(0).max(1000000).default(0),
    ratePerLiter: z.number().min(0).max(500).default(0),
    minAvgFat: z.number().min(0).max(18).optional().nullable(),
    minAvgSnf: z.number().min(0).max(16).optional().nullable(),
    qualityBonusPerLiter: z.number().min(0).max(500).default(0),
    bonusPercentage: z.number().min(0).max(500).default(0),
    maxBonusPerFarmer: z.number().min(0).max(10000000).optional().nullable(),
    minCollectionLiters: z.number().min(0).max(1000000).default(0),
    minActiveDays: z.number().int().min(0).max(366).default(0),
    minCollectionCount: z.number().int().min(0).max(5000).default(0),
    qualityGateMode: z.enum(['COMPONENT_ONLY', 'FULL_SCHEME_GATE']).optional(),
    missingMeasurementPolicy: z.enum(['REJECT_IF_REQUIRED', 'REQUIRE_ALL_MEASUREMENTS']).default('REJECT_IF_REQUIRED'),
    cowRatePerLiter: z.number().min(0).max(500).optional().nullable(),
    buffaloRatePerLiter: z.number().min(0).max(500).optional().nullable(),
    cowQualityBonusPerLiter: z.number().min(0).max(500).optional().nullable(),
    buffaloQualityBonusPerLiter: z.number().min(0).max(500).optional().nullable(),
    cowMinAvgFat: z.number().min(0).max(18).optional().nullable(),
    buffaloMinAvgFat: z.number().min(0).max(18).optional().nullable(),
    cowMinAvgSnf: z.number().min(0).max(16).optional().nullable(),
    buffaloMinAvgSnf: z.number().min(0).max(16).optional().nullable(),
    eligibilityRules: z.array(BonusEligibilityRuleSchema).max(50).optional(),
    autoCalculate: z.boolean().default(true),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
})
    .refine((v) => v.startDate <= v.endDate, {
    message: 'startDate must be on or before endDate',
    path: ['endDate'],
});
export const BonusSchemeUpdateSchema = z
    .object({
    periodId: z.string().uuid().optional().nullable(),
    centerId: z.string().uuid().optional().nullable(),
    name: z.string().trim().min(3).max(150).optional(),
    schemeType: z.enum(['ANNUAL_BONUS', 'INCENTIVE', 'FESTIVAL_BONUS', 'QUALITY_INCENTIVE']).optional(),
    periodType: z.enum(['ANNUAL', 'HALF_YEARLY', 'QUARTERLY', 'CUSTOM']).optional(),
    description: z.string().trim().max(1000).optional().nullable(),
    financialYear: z.string().trim().min(4).max(20).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    milkCategoryFilter: z.enum(['ALL', 'COW', 'BUFFALO']).optional(),
    calculationModel: z.enum(['FIXED_AMOUNT', 'PER_LITER', 'QUALITY_BASED', 'HYBRID']).optional(),
    ledgerTransactionType: z.enum(['CUSTOMER_INCENTIVE_CREDIT', 'ANNUAL_BONUS_CREDIT']).optional(),
    fixedAmountPerFarmer: z.number().min(0).max(1000000).optional(),
    ratePerLiter: z.number().min(0).max(500).optional(),
    minAvgFat: z.number().min(0).max(18).optional().nullable(),
    minAvgSnf: z.number().min(0).max(16).optional().nullable(),
    qualityBonusPerLiter: z.number().min(0).max(500).optional(),
    bonusPercentage: z.number().min(0).max(500).optional(),
    maxBonusPerFarmer: z.number().min(0).max(10000000).optional().nullable(),
    minCollectionLiters: z.number().min(0).max(1000000).optional(),
    minActiveDays: z.number().int().min(0).max(366).optional(),
    minCollectionCount: z.number().int().min(0).max(5000).optional(),
    qualityGateMode: z.enum(['COMPONENT_ONLY', 'FULL_SCHEME_GATE']).optional(),
    missingMeasurementPolicy: z.enum(['REJECT_IF_REQUIRED', 'REQUIRE_ALL_MEASUREMENTS']).optional(),
    cowRatePerLiter: z.number().min(0).max(500).optional().nullable(),
    buffaloRatePerLiter: z.number().min(0).max(500).optional().nullable(),
    cowQualityBonusPerLiter: z.number().min(0).max(500).optional().nullable(),
    buffaloQualityBonusPerLiter: z.number().min(0).max(500).optional().nullable(),
    cowMinAvgFat: z.number().min(0).max(18).optional().nullable(),
    buffaloMinAvgFat: z.number().min(0).max(18).optional().nullable(),
    cowMinAvgSnf: z.number().min(0).max(16).optional().nullable(),
    buffaloMinAvgSnf: z.number().min(0).max(16).optional().nullable(),
    eligibilityRules: z.array(BonusEligibilityRuleSchema).max(50).optional(),
    recalculate: z.boolean().default(true),
})
    .refine((v) => Object.keys(v).length > 0, 'At least one field is required for update')
    .refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, { message: 'startDate must be on or before endDate', path: ['endDate'] });
export const BonusAllocationAdjustSchema = z.object({
    adjustedAmount: z.number().min(-1000000).max(1000000),
    reason: z.string().trim().min(5, 'Explicit override reason (minimum 5 characters) is mandatory').max(500),
});
export const BonusReviewSchema = z.object({
    reviewNotes: z.string().trim().max(500).optional().nullable(),
});
export const BonusApproveSchema = z.object({
    approvalNotes: z.string().trim().max(500).optional().nullable(),
    makerCheckerOverrideReason: z.string().trim().max(500).optional().nullable(),
});
export const BonusRejectSchema = z.object({
    reason: z.string().trim().min(3, 'Rejection reason (minimum 3 characters) is required').max(500),
});
export const BonusCancelSchema = z.object({
    reason: z.string().trim().min(3, 'Cancellation reason (minimum 3 characters) is required').max(500),
});
export const BonusPostSchema = z.object({
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
    retryFailedOnly: z.boolean().default(false),
});
export const BonusReverseSchema = z.object({
    reason: z.string().trim().min(3, 'Reversal reason (minimum 3 characters) is mandatory').max(500),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
});
export const SupportCategoryEnum = z.enum([
    'COLLECTION_HARDWARE',
    'BILLING_PAYMENTS',
    'ADVANCES_LEDGER',
    'FEED_INVENTORY',
    'ACCOUNT_ACCESS',
    'SYNC_OFFLINE',
    'QUALITY_TESTING',
    'BONUS_INCENTIVES',
    'MOBILE_APP',
    'GENERAL',
]);
export const SupportPriorityEnum = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const SupportStatusEnum = z.enum([
    'OPEN',
    'ASSIGNED',
    'IN_PROGRESS',
    'WAITING_FOR_CUSTOMER',
    'AWAITING_CUSTOMER',
    'ESCALATED',
    'RESOLVED',
    'REJECTED',
    'CLOSED',
]);
export const SupportTicketCreateSchema = z.object({
    centerId: z.string().uuid().optional().nullable(),
    category: SupportCategoryEnum,
    subcategory: z.string().trim().max(80).optional().nullable(),
    priority: SupportPriorityEnum.default('MEDIUM'),
    subject: z.string().trim().min(3).max(200),
    description: z.string().trim().min(5).max(3000),
    attachmentNames: z.array(z.string().trim().max(255)).max(10).optional().default([]),
});
export const SupportTicketReplySchema = z.object({
    message: z.string().trim().min(1, 'Reply message cannot be empty').max(4000),
    isInternalNote: z.boolean().optional(),
    isInternal: z.boolean().optional(),
    visibilityScope: z.enum(['PUBLIC', 'INTERNAL_DAIRY', 'PLATFORM_SHARED']).optional(),
    attachmentNames: z.array(z.string().trim().max(255)).max(10).optional().default([]),
});
export const SupportTicketWorkflowSchema = z.object({
    status: SupportStatusEnum.optional(),
    priority: SupportPriorityEnum.optional(),
    assignedToUserId: z.string().uuid().optional().nullable(),
    assignedToName: z.string().trim().max(150).optional().nullable(),
    escalate: z.boolean().optional(),
    escalationTarget: z.enum(['NONE', 'INTERNAL', 'PLATFORM']).optional(),
    escalationReason: z.string().trim().max(1000).optional(),
    resolutionSummary: z.string().trim().max(1000).optional(),
    reason: z.string().trim().max(1000).optional(),
    duplicateOfTicketId: z.string().uuid().optional().nullable(),
});
export const SupportTicketReopenSchema = z.object({
    reason: z.string().trim().min(3, 'Reopen reason (minimum 3 characters) is required').max(1000),
});
export const SupportTicketCloseSchema = z.object({
    reason: z.string().trim().max(1000).optional(),
});
export const SupportTicketAttachmentUploadSchema = z.object({
    commentId: z.string().uuid().optional().nullable(),
    filename: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(3).max(120),
    contentBase64: z.string().min(4).max(14500000),
    isInternalOnly: z.boolean().default(false),
});
export const SupportSlaUpdateSchema = z.object({
    priority: SupportPriorityEnum,
    firstResponseMinutes: z.number().int().min(1).max(43200),
    resolutionMinutes: z.number().int().min(5).max(86400),
    escalationMinutes: z.number().int().min(5).max(86400),
    autoEscalateEnabled: z.boolean().optional(),
    warningThresholdPercent: z.number().int().min(10).max(99).optional(),
    pauseOnWaitingCustomer: z.boolean().optional(),
});
export const SupportKbCreateSchema = z.object({
    category: z.string().trim().min(2).max(40).default('GENERAL'),
    subcategory: z.string().trim().max(80).optional().nullable(),
    title: z.string().trim().min(3).max(200),
    titleMr: z.string().trim().max(200).optional().nullable(),
    body: z.string().trim().min(5).max(10000),
    bodyMr: z.string().trim().max(10000).optional().nullable(),
    tags: z.array(z.string().trim().max(50)).max(20).optional().default([]),
});
export const PlatformSupportReplySchema = z.object({
    message: z.string().trim().min(1).max(4000),
    shareWithDairyOnly: z.boolean().default(false),
    requestAdditionalInfo: z.boolean().default(false),
});
export const PlatformSupportEscalateSchema = z.object({
    platformTeam: z.enum(['L1_SUPPORT', 'L2_HARDWARE', 'L2_BILLING_SYNC', 'L3_ENGINEERING']),
    reason: z.string().trim().min(5).max(1000),
});
export const PlatformSupportResolveSchema = z.object({
    resolutionNote: z.string().trim().min(5).max(2000),
});
//# sourceMappingURL=index.js.map
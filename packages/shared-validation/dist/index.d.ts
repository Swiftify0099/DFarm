import { z } from 'zod';
import { MilkCategory, CustomerStatus, IdentificationMethod, SessionType, RfidTechnology, RfidCardStatus, SupervisorReasonCategory, SupervisorAuthMethod, PaymentDirection, PaymentMethod, PaymentStatus, PaymentBatchStatus, ReconciliationStatus, BillingCycleType, BillingPeriodStatus, BillStatus, EmploymentStatus, EmploymentType, EmployeeShiftType, AttendanceStatus, LeaveType, LeaveStatus, SalaryCalculationBasis, EmployeeAdvanceStatus, PayrollRunStatus, PayslipPaymentStatus, SalaryPaymentMethod, SalaryPaymentStatus, UserRole, NotificationChannel, NotificationEventType, NotificationStatus, CommunicationConsentType } from '@dfarm/shared-types';
export declare const E164PhoneSchema: z.ZodString;
/**
 * Normalizes an RFID UID into canonical uppercase alphanumeric string.
 * Strips colons, hyphens, and whitespace.
 * e.g. "04:a1:b2:c3:d4" -> "04A1B2C3D4", "RFID-94A2B81C" -> "RFID94A2B81C"
 */
export declare function normalizeRfidUid(rawUid: string): string;
export declare const RfidUidSchema: z.ZodEffects<z.ZodString, string, string>;
export declare const CustomerAddressSchema: z.ZodObject<{
    village: z.ZodString;
    hamletArea: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    talukaSubdistrict: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    district: z.ZodString;
    state: z.ZodString;
    postalCode: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    village: string;
    district: string;
    state: string;
    hamletArea?: string | null | undefined;
    talukaSubdistrict?: string | null | undefined;
    postalCode?: string | null | undefined;
}, {
    village: string;
    district: string;
    state: string;
    hamletArea?: string | null | undefined;
    talukaSubdistrict?: string | null | undefined;
    postalCode?: string | null | undefined;
}>;
export declare const CustomerRegistrationSchema: z.ZodObject<{
    fullName: z.ZodString;
    mobileNumber: z.ZodString;
    permittedCategories: z.ZodArray<z.ZodNativeEnum<typeof MilkCategory>, "many">;
    biometricConsentGranted: z.ZodEffects<z.ZodBoolean, boolean, boolean>;
    status: z.ZodDefault<z.ZodNativeEnum<typeof CustomerStatus>>;
}, "strip", z.ZodTypeAny, {
    status: CustomerStatus;
    fullName: string;
    mobileNumber: string;
    permittedCategories: MilkCategory[];
    biometricConsentGranted: boolean;
}, {
    fullName: string;
    mobileNumber: string;
    permittedCategories: MilkCategory[];
    biometricConsentGranted: boolean;
    status?: CustomerStatus | undefined;
}>;
export declare const CreateCustomerInputSchema: z.ZodEffects<z.ZodEffects<z.ZodObject<{
    fullName: z.ZodString;
    mobileNumber: z.ZodOptional<z.ZodString>;
    normalizedMobileNumber: z.ZodOptional<z.ZodString>;
    permittedCategories: z.ZodOptional<z.ZodArray<z.ZodNativeEnum<typeof MilkCategory>, "many">>;
    milkCategories: z.ZodOptional<z.ZodArray<z.ZodNativeEnum<typeof MilkCategory>, "many">>;
    centerId: z.ZodOptional<z.ZodString>;
    primaryCenterId: z.ZodOptional<z.ZodString>;
    farmerCode: z.ZodOptional<z.ZodString>;
    address: z.ZodOptional<z.ZodObject<{
        village: z.ZodOptional<z.ZodString>;
        hamletArea: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
        talukaSubdistrict: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
        district: z.ZodOptional<z.ZodString>;
        state: z.ZodOptional<z.ZodString>;
        postalCode: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
    }, "strip", z.ZodTypeAny, {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    }, {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    }>>;
    bankName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    bankAccountNumber: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    bankIfscCode: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    bankAccountHolderName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    fullName: string;
    mobileNumber?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    normalizedMobileNumber?: string | undefined;
    milkCategories?: MilkCategory[] | undefined;
    centerId?: string | undefined;
    primaryCenterId?: string | undefined;
    farmerCode?: string | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}, {
    fullName: string;
    mobileNumber?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    normalizedMobileNumber?: string | undefined;
    milkCategories?: MilkCategory[] | undefined;
    centerId?: string | undefined;
    primaryCenterId?: string | undefined;
    farmerCode?: string | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}>, {
    fullName: string;
    mobileNumber?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    normalizedMobileNumber?: string | undefined;
    milkCategories?: MilkCategory[] | undefined;
    centerId?: string | undefined;
    primaryCenterId?: string | undefined;
    farmerCode?: string | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}, {
    fullName: string;
    mobileNumber?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    normalizedMobileNumber?: string | undefined;
    milkCategories?: MilkCategory[] | undefined;
    centerId?: string | undefined;
    primaryCenterId?: string | undefined;
    farmerCode?: string | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}>, {
    mobileNumber: string;
    permittedCategories: MilkCategory[];
    centerId: string | undefined;
    fullName: string;
    normalizedMobileNumber?: string | undefined;
    milkCategories?: MilkCategory[] | undefined;
    primaryCenterId?: string | undefined;
    farmerCode?: string | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}, {
    fullName: string;
    mobileNumber?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    normalizedMobileNumber?: string | undefined;
    milkCategories?: MilkCategory[] | undefined;
    centerId?: string | undefined;
    primaryCenterId?: string | undefined;
    farmerCode?: string | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}>;
export declare const UpdateCustomerInputSchema: z.ZodObject<{
    fullName: z.ZodOptional<z.ZodString>;
    permittedCategories: z.ZodOptional<z.ZodArray<z.ZodNativeEnum<typeof MilkCategory>, "many">>;
    bankName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    bankAccountNumber: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    bankIfscCode: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    bankAccountHolderName: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    address: z.ZodOptional<z.ZodObject<{
        village: z.ZodOptional<z.ZodString>;
        hamletArea: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
        talukaSubdistrict: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
        district: z.ZodOptional<z.ZodString>;
        state: z.ZodOptional<z.ZodString>;
        postalCode: z.ZodOptional<z.ZodOptional<z.ZodNullable<z.ZodString>>>;
    }, "strip", z.ZodTypeAny, {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    }, {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    }>>;
}, "strip", z.ZodTypeAny, {
    fullName?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}, {
    fullName?: string | undefined;
    permittedCategories?: MilkCategory[] | undefined;
    address?: {
        village?: string | undefined;
        hamletArea?: string | null | undefined;
        talukaSubdistrict?: string | null | undefined;
        district?: string | undefined;
        state?: string | undefined;
        postalCode?: string | null | undefined;
    } | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
}>;
export declare const CustomerQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    limit: z.ZodDefault<z.ZodNumber>;
    search: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodNativeEnum<typeof CustomerStatus>>;
    centerId: z.ZodOptional<z.ZodString>;
    sortBy: z.ZodDefault<z.ZodEnum<["full_name", "created_at", "farmer_code"]>>;
    sortOrder: z.ZodDefault<z.ZodEnum<["asc", "desc"]>>;
}, "strip", z.ZodTypeAny, {
    page: number;
    limit: number;
    sortBy: "full_name" | "created_at" | "farmer_code";
    sortOrder: "asc" | "desc";
    status?: CustomerStatus | undefined;
    centerId?: string | undefined;
    search?: string | undefined;
}, {
    status?: CustomerStatus | undefined;
    centerId?: string | undefined;
    page?: number | undefined;
    limit?: number | undefined;
    search?: string | undefined;
    sortBy?: "full_name" | "created_at" | "farmer_code" | undefined;
    sortOrder?: "asc" | "desc" | undefined;
}>;
export declare const CustomerDeleteSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const CustomerRestoreSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const RfidAssignInputSchema: z.ZodObject<{
    cardUid: z.ZodEffects<z.ZodString, string, string>;
    cardType: z.ZodDefault<z.ZodNativeEnum<typeof RfidTechnology>>;
    centerId: z.ZodOptional<z.ZodString>;
    deviceId: z.ZodDefault<z.ZodString>;
    note: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    cardUid: string;
    cardType: RfidTechnology;
    deviceId: string;
    centerId?: string | undefined;
    note?: string | undefined;
}, {
    cardUid: string;
    centerId?: string | undefined;
    cardType?: RfidTechnology | undefined;
    deviceId?: string | undefined;
    note?: string | undefined;
}>;
export declare const RfidReplaceInputSchema: z.ZodEffects<z.ZodObject<{
    newCardUid: z.ZodEffects<z.ZodString, string, string>;
    cardType: z.ZodDefault<z.ZodNativeEnum<typeof RfidTechnology>>;
    reasonCategory: z.ZodOptional<z.ZodString>;
    justificationNotes: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
    centerId: z.ZodOptional<z.ZodString>;
    deviceId: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    cardType: RfidTechnology;
    deviceId: string;
    newCardUid: string;
    centerId?: string | undefined;
    reason?: string | undefined;
    reasonCategory?: string | undefined;
    justificationNotes?: string | undefined;
}, {
    newCardUid: string;
    centerId?: string | undefined;
    reason?: string | undefined;
    cardType?: RfidTechnology | undefined;
    deviceId?: string | undefined;
    reasonCategory?: string | undefined;
    justificationNotes?: string | undefined;
}>, {
    cardType: RfidTechnology;
    deviceId: string;
    newCardUid: string;
    centerId?: string | undefined;
    reason?: string | undefined;
    reasonCategory?: string | undefined;
    justificationNotes?: string | undefined;
}, {
    newCardUid: string;
    centerId?: string | undefined;
    reason?: string | undefined;
    cardType?: RfidTechnology | undefined;
    deviceId?: string | undefined;
    reasonCategory?: string | undefined;
    justificationNotes?: string | undefined;
}>;
export declare const RfidRevokeInputSchema: z.ZodObject<{
    status: z.ZodDefault<z.ZodEnum<[RfidCardStatus.REVOKED, RfidCardStatus.LOST, RfidCardStatus.BLOCKED]>>;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    status: RfidCardStatus.BLOCKED | RfidCardStatus.REVOKED | RfidCardStatus.LOST;
    reason: string;
}, {
    reason: string;
    status?: RfidCardStatus.BLOCKED | RfidCardStatus.REVOKED | RfidCardStatus.LOST | undefined;
}>;
export declare const RfidBlockInputSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const StartIdentificationSessionSchema: z.ZodObject<{
    centerId: z.ZodString;
    deviceId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    deviceId: string;
}, {
    centerId: string;
    deviceId: string;
}>;
export declare const FaceIdentificationInputSchema: z.ZodObject<{
    sessionId: z.ZodOptional<z.ZodString>;
    centerId: z.ZodString;
    deviceId: z.ZodString;
    probeEmbedding: z.ZodNullable<z.ZodOptional<z.ZodArray<z.ZodNumber, "many">>>;
    qualityScore: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    deviceId: string;
    sessionId?: string | undefined;
    probeEmbedding?: number[] | null | undefined;
    qualityScore?: number | undefined;
}, {
    centerId: string;
    deviceId: string;
    sessionId?: string | undefined;
    probeEmbedding?: number[] | null | undefined;
    qualityScore?: number | undefined;
}>;
export declare const RfidIdentificationInputSchema: z.ZodObject<{
    sessionId: z.ZodOptional<z.ZodString>;
    cardUid: z.ZodEffects<z.ZodString, string, string>;
    centerId: z.ZodString;
    deviceId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    cardUid: string;
    deviceId: string;
    sessionId?: string | undefined;
}, {
    centerId: string;
    cardUid: string;
    deviceId: string;
    sessionId?: string | undefined;
}>;
export declare const SupervisorVerificationInputSchema: z.ZodObject<{
    sessionId: z.ZodOptional<z.ZodString>;
    targetCustomerUuid: z.ZodString;
    reasonCategory: z.ZodNativeEnum<typeof SupervisorReasonCategory>;
    justificationNotes: z.ZodString;
    authenticatedVia: z.ZodDefault<z.ZodNativeEnum<typeof SupervisorAuthMethod>>;
    centerId: z.ZodString;
    deviceId: z.ZodString;
    supervisorId: z.ZodOptional<z.ZodString>;
    supervisorPin: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    deviceId: string;
    reasonCategory: SupervisorReasonCategory;
    justificationNotes: string;
    targetCustomerUuid: string;
    authenticatedVia: SupervisorAuthMethod;
    sessionId?: string | undefined;
    supervisorId?: string | undefined;
    supervisorPin?: string | undefined;
}, {
    centerId: string;
    deviceId: string;
    reasonCategory: SupervisorReasonCategory;
    justificationNotes: string;
    targetCustomerUuid: string;
    sessionId?: string | undefined;
    authenticatedVia?: SupervisorAuthMethod | undefined;
    supervisorId?: string | undefined;
    supervisorPin?: string | undefined;
}>;
export declare const MilkCollectionInputSchema: z.ZodObject<{
    customerUuid: z.ZodString;
    sessionType: z.ZodNativeEnum<typeof SessionType>;
    milkCategory: z.ZodNativeEnum<typeof MilkCategory>;
    weightKg: z.ZodNumber;
    fatPercentage: z.ZodNumber;
    snfPercentage: z.ZodNumber;
    identificationMethod: z.ZodNativeEnum<typeof IdentificationMethod>;
    clientIntakeUuid: z.ZodString;
}, "strip", z.ZodTypeAny, {
    customerUuid: string;
    sessionType: SessionType;
    milkCategory: MilkCategory;
    weightKg: number;
    fatPercentage: number;
    snfPercentage: number;
    identificationMethod: IdentificationMethod;
    clientIntakeUuid: string;
}, {
    customerUuid: string;
    sessionType: SessionType;
    milkCategory: MilkCategory;
    weightKg: number;
    fatPercentage: number;
    snfPercentage: number;
    identificationMethod: IdentificationMethod;
    clientIntakeUuid: string;
}>;
export declare const EncryptedBiometricTemplateSchema: z.ZodObject<{
    ciphertextBase64: z.ZodString;
    ivBase64: z.ZodString;
    authTagBase64: z.ZodString;
    keyReference: z.ZodDefault<z.ZodString>;
    algorithm: z.ZodDefault<z.ZodLiteral<"AES-256-GCM">>;
}, "strip", z.ZodTypeAny, {
    ciphertextBase64: string;
    ivBase64: string;
    authTagBase64: string;
    keyReference: string;
    algorithm: "AES-256-GCM";
}, {
    ciphertextBase64: string;
    ivBase64: string;
    authTagBase64: string;
    keyReference?: string | undefined;
    algorithm?: "AES-256-GCM" | undefined;
}>;
export declare const FaceEnrollmentInputSchema: z.ZodObject<{
    modelVersionId: z.ZodString;
    encryptedTemplate: z.ZodObject<{
        ciphertextBase64: z.ZodString;
        ivBase64: z.ZodString;
        authTagBase64: z.ZodString;
        keyReference: z.ZodDefault<z.ZodString>;
        algorithm: z.ZodDefault<z.ZodLiteral<"AES-256-GCM">>;
    }, "strip", z.ZodTypeAny, {
        ciphertextBase64: string;
        ivBase64: string;
        authTagBase64: string;
        keyReference: string;
        algorithm: "AES-256-GCM";
    }, {
        ciphertextBase64: string;
        ivBase64: string;
        authTagBase64: string;
        keyReference?: string | undefined;
        algorithm?: "AES-256-GCM" | undefined;
    }>;
    qualityScore: z.ZodNumber;
    livenessScore: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    livenessClassification: z.ZodDefault<z.ZodEnum<["LIVE", "SUSPECTED_SPOOF", "RESTRICTED_PASS", "FAILED"]>>;
    deviceId: z.ZodDefault<z.ZodString>;
    samplesCount: z.ZodDefault<z.ZodNumber>;
    officerConsentConfirmation: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    deviceId: string;
    qualityScore: number;
    modelVersionId: string;
    encryptedTemplate: {
        ciphertextBase64: string;
        ivBase64: string;
        authTagBase64: string;
        keyReference: string;
        algorithm: "AES-256-GCM";
    };
    livenessClassification: "LIVE" | "SUSPECTED_SPOOF" | "RESTRICTED_PASS" | "FAILED";
    samplesCount: number;
    officerConsentConfirmation: boolean;
    livenessScore?: number | null | undefined;
}, {
    qualityScore: number;
    modelVersionId: string;
    encryptedTemplate: {
        ciphertextBase64: string;
        ivBase64: string;
        authTagBase64: string;
        keyReference?: string | undefined;
        algorithm?: "AES-256-GCM" | undefined;
    };
    deviceId?: string | undefined;
    livenessScore?: number | null | undefined;
    livenessClassification?: "LIVE" | "SUSPECTED_SPOOF" | "RESTRICTED_PASS" | "FAILED" | undefined;
    samplesCount?: number | undefined;
    officerConsentConfirmation?: boolean | undefined;
}>;
export declare const FaceRevocationInputSchema: z.ZodObject<{
    reason: z.ZodString;
    permanentErasure: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    permanentErasure: boolean;
}, {
    reason: string;
    permanentErasure?: boolean | undefined;
}>;
export declare const CreateCollectionSessionSchema: z.ZodObject<{
    centerId: z.ZodString;
    customerId: z.ZodString;
    operatorId: z.ZodString;
    deviceId: z.ZodString;
    shiftType: z.ZodNativeEnum<typeof SessionType>;
    selectedMilkCategory: z.ZodNativeEnum<typeof MilkCategory>;
    identificationMethod: z.ZodNativeEnum<typeof IdentificationMethod>;
    intakeSequenceUuid: z.ZodOptional<z.ZodString>;
    businessDate: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    deviceId: string;
    identificationMethod: IdentificationMethod;
    customerId: string;
    operatorId: string;
    shiftType: SessionType;
    selectedMilkCategory: MilkCategory;
    intakeSequenceUuid?: string | undefined;
    businessDate?: string | undefined;
}, {
    centerId: string;
    deviceId: string;
    identificationMethod: IdentificationMethod;
    customerId: string;
    operatorId: string;
    shiftType: SessionType;
    selectedMilkCategory: MilkCategory;
    intakeSequenceUuid?: string | undefined;
    businessDate?: string | undefined;
}>;
export declare const RecordQualityMeasurementSchema: z.ZodObject<{
    sessionId: z.ZodString;
    fatPercentage: z.ZodNumber;
    snfPercentage: z.ZodNumber;
    densityClr: z.ZodOptional<z.ZodNumber>;
    readingSource: z.ZodDefault<z.ZodEnum<["MANUAL_ENTRY", "SOFTWARE_SIMULATOR", "HARDWARE_INTERFACE"]>>;
    deviceId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    sessionId: string;
    fatPercentage: number;
    snfPercentage: number;
    readingSource: "MANUAL_ENTRY" | "SOFTWARE_SIMULATOR" | "HARDWARE_INTERFACE";
    deviceId?: string | undefined;
    densityClr?: number | undefined;
}, {
    sessionId: string;
    fatPercentage: number;
    snfPercentage: number;
    deviceId?: string | undefined;
    densityClr?: number | undefined;
    readingSource?: "MANUAL_ENTRY" | "SOFTWARE_SIMULATOR" | "HARDWARE_INTERFACE" | undefined;
}>;
export declare const RecordWeightMeasurementSchema: z.ZodObject<{
    sessionId: z.ZodString;
    netWeight: z.ZodNumber;
    grossWeight: z.ZodOptional<z.ZodNumber>;
    tareWeight: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
    measurementUnit: z.ZodDefault<z.ZodEnum<["KG", "LITERS"]>>;
    readingSource: z.ZodDefault<z.ZodEnum<["MANUAL_ENTRY", "SOFTWARE_SIMULATOR", "HARDWARE_INTERFACE"]>>;
    deviceId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    sessionId: string;
    readingSource: "MANUAL_ENTRY" | "SOFTWARE_SIMULATOR" | "HARDWARE_INTERFACE";
    netWeight: number;
    tareWeight: number;
    measurementUnit: "KG" | "LITERS";
    deviceId?: string | undefined;
    grossWeight?: number | undefined;
}, {
    sessionId: string;
    netWeight: number;
    deviceId?: string | undefined;
    readingSource?: "MANUAL_ENTRY" | "SOFTWARE_SIMULATOR" | "HARDWARE_INTERFACE" | undefined;
    grossWeight?: number | undefined;
    tareWeight?: number | undefined;
    measurementUnit?: "KG" | "LITERS" | undefined;
}>;
export declare const ValidateSessionSchema: z.ZodObject<{
    sessionId: z.ZodString;
    netWeight: z.ZodNumber;
    fatPercentage: z.ZodNumber;
    snfPercentage: z.ZodNumber;
    measurementUnit: z.ZodDefault<z.ZodEnum<["KG", "LITERS"]>>;
}, "strip", z.ZodTypeAny, {
    sessionId: string;
    fatPercentage: number;
    snfPercentage: number;
    netWeight: number;
    measurementUnit: "KG" | "LITERS";
}, {
    sessionId: string;
    fatPercentage: number;
    snfPercentage: number;
    netWeight: number;
    measurementUnit?: "KG" | "LITERS" | undefined;
}>;
export declare const CompleteCollectionSessionSchema: z.ZodObject<{
    sessionId: z.ZodString;
    netWeight: z.ZodNumber;
    fatPercentage: z.ZodNumber;
    snfPercentage: z.ZodNumber;
    measurementUnit: z.ZodDefault<z.ZodEnum<["KG", "LITERS"]>>;
    readingSource: z.ZodDefault<z.ZodEnum<["MANUAL_ENTRY", "SOFTWARE_SIMULATOR", "HARDWARE_INTERFACE"]>>;
    clientIntakeUuid: z.ZodString;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    sessionId: string;
    fatPercentage: number;
    snfPercentage: number;
    clientIntakeUuid: string;
    readingSource: "MANUAL_ENTRY" | "SOFTWARE_SIMULATOR" | "HARDWARE_INTERFACE";
    netWeight: number;
    measurementUnit: "KG" | "LITERS";
    idempotencyKey: string;
}, {
    sessionId: string;
    fatPercentage: number;
    snfPercentage: number;
    clientIntakeUuid: string;
    netWeight: number;
    idempotencyKey: string;
    readingSource?: "MANUAL_ENTRY" | "SOFTWARE_SIMULATOR" | "HARDWARE_INTERFACE" | undefined;
    measurementUnit?: "KG" | "LITERS" | undefined;
}>;
export declare const CancelCollectionSessionSchema: z.ZodObject<{
    reason: z.ZodString;
    operatorId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    operatorId?: string | undefined;
}, {
    reason: string;
    operatorId?: string | undefined;
}>;
export declare const SupervisorAdjustmentSchema: z.ZodObject<{
    supervisorId: z.ZodString;
    reason: z.ZodString;
    adjustmentType: z.ZodEnum<["CORRECTION", "FULL_REVERSAL"]>;
    adjustedNetWeight: z.ZodOptional<z.ZodNumber>;
    adjustedFatPercentage: z.ZodOptional<z.ZodNumber>;
    adjustedSnfPercentage: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    supervisorId: string;
    adjustmentType: "CORRECTION" | "FULL_REVERSAL";
    adjustedNetWeight?: number | undefined;
    adjustedFatPercentage?: number | undefined;
    adjustedSnfPercentage?: number | undefined;
}, {
    reason: string;
    supervisorId: string;
    adjustmentType: "CORRECTION" | "FULL_REVERSAL";
    adjustedNetWeight?: number | undefined;
    adjustedFatPercentage?: number | undefined;
    adjustedSnfPercentage?: number | undefined;
}>;
export declare const CenterValidationLimitsSchema: z.ZodObject<{
    cowFatMin: z.ZodDefault<z.ZodNumber>;
    cowFatMax: z.ZodDefault<z.ZodNumber>;
    cowSnfMin: z.ZodDefault<z.ZodNumber>;
    cowSnfMax: z.ZodDefault<z.ZodNumber>;
    buffaloFatMin: z.ZodDefault<z.ZodNumber>;
    buffaloFatMax: z.ZodDefault<z.ZodNumber>;
    buffaloSnfMin: z.ZodDefault<z.ZodNumber>;
    buffaloSnfMax: z.ZodDefault<z.ZodNumber>;
    offlineSyncMaxDisconnectionHours: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    cowFatMin: number;
    cowFatMax: number;
    cowSnfMin: number;
    cowSnfMax: number;
    buffaloFatMin: number;
    buffaloFatMax: number;
    buffaloSnfMin: number;
    buffaloSnfMax: number;
    offlineSyncMaxDisconnectionHours: number;
}, {
    cowFatMin?: number | undefined;
    cowFatMax?: number | undefined;
    cowSnfMin?: number | undefined;
    cowSnfMax?: number | undefined;
    buffaloFatMin?: number | undefined;
    buffaloFatMax?: number | undefined;
    buffaloSnfMin?: number | undefined;
    buffaloSnfMax?: number | undefined;
    offlineSyncMaxDisconnectionHours?: number | undefined;
}>;
export declare const SyncPushBatchSchema: z.ZodObject<{
    deviceId: z.ZodString;
    centerId: z.ZodString;
    events: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        entityType: z.ZodString;
        entityId: z.ZodString;
        action: z.ZodEnum<["INSERT", "UPDATE", "DELETE", "RESTORE"]>;
        payload: z.ZodRecord<z.ZodString, z.ZodAny>;
        idempotencyKey: z.ZodOptional<z.ZodString>;
        createdAt: z.ZodOptional<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        id: string;
        entityType: string;
        entityId: string;
        action: "INSERT" | "UPDATE" | "DELETE" | "RESTORE";
        payload: Record<string, any>;
        idempotencyKey?: string | undefined;
        createdAt?: string | undefined;
    }, {
        id: string;
        entityType: string;
        entityId: string;
        action: "INSERT" | "UPDATE" | "DELETE" | "RESTORE";
        payload: Record<string, any>;
        idempotencyKey?: string | undefined;
        createdAt?: string | undefined;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    deviceId: string;
    events: {
        id: string;
        entityType: string;
        entityId: string;
        action: "INSERT" | "UPDATE" | "DELETE" | "RESTORE";
        payload: Record<string, any>;
        idempotencyKey?: string | undefined;
        createdAt?: string | undefined;
    }[];
}, {
    centerId: string;
    deviceId: string;
    events: {
        id: string;
        entityType: string;
        entityId: string;
        action: "INSERT" | "UPDATE" | "DELETE" | "RESTORE";
        payload: Record<string, any>;
        idempotencyKey?: string | undefined;
        createdAt?: string | undefined;
    }[];
}>;
export declare const DeviceRegisterSchema: z.ZodObject<{
    deviceIdentifier: z.ZodString;
    deviceType: z.ZodEnum<["REGISTRATION_TABLET", "COUNTER_TERMINAL", "MOBILE_COLLECTOR"]>;
    centerId: z.ZodString;
    organizationId: z.ZodOptional<z.ZodString>;
    publicKey: z.ZodOptional<z.ZodString>;
    appVersion: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    deviceIdentifier: string;
    deviceType: "REGISTRATION_TABLET" | "COUNTER_TERMINAL" | "MOBILE_COLLECTOR";
    organizationId?: string | undefined;
    publicKey?: string | undefined;
    appVersion?: string | undefined;
}, {
    centerId: string;
    deviceIdentifier: string;
    deviceType: "REGISTRATION_TABLET" | "COUNTER_TERMINAL" | "MOBILE_COLLECTOR";
    organizationId?: string | undefined;
    publicKey?: string | undefined;
    appVersion?: string | undefined;
}>;
export declare const DeviceRevokeSchema: z.ZodObject<{
    deviceId: z.ZodOptional<z.ZodString>;
    deviceIdentifier: z.ZodOptional<z.ZodString>;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    deviceId?: string | undefined;
    deviceIdentifier?: string | undefined;
}, {
    reason: string;
    deviceId?: string | undefined;
    deviceIdentifier?: string | undefined;
}>;
export declare const SyncAcknowledgeSchema: z.ZodObject<{
    deviceId: z.ZodOptional<z.ZodString>;
    cursor: z.ZodOptional<z.ZodNumber>;
    downstreamCursor: z.ZodOptional<z.ZodNumber>;
    downstreamTombstoneCursor: z.ZodOptional<z.ZodNumber>;
    clientAppVersion: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    deviceId?: string | undefined;
    cursor?: number | undefined;
    downstreamCursor?: number | undefined;
    downstreamTombstoneCursor?: number | undefined;
    clientAppVersion?: string | undefined;
}, {
    deviceId?: string | undefined;
    cursor?: number | undefined;
    downstreamCursor?: number | undefined;
    downstreamTombstoneCursor?: number | undefined;
    clientAppVersion?: string | undefined;
}>;
export declare const CreateFeedCategorySchema: z.ZodObject<{
    code: z.ZodString;
    name: z.ZodString;
    description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    code: string;
    name: string;
    description?: string | null | undefined;
}, {
    code: string;
    name: string;
    description?: string | null | undefined;
}>;
export declare const CreateFeedProductSchema: z.ZodObject<{
    categoryId: z.ZodString;
    code: z.ZodString;
    name: z.ZodString;
    description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    baseUnit: z.ZodEnum<["KG", "BAG", "PIECE", "LITRE"]>;
    packSize: z.ZodDefault<z.ZodNumber>;
    packUnit: z.ZodDefault<z.ZodString>;
    defaultPurchasePrice: z.ZodDefault<z.ZodNumber>;
    sellingPrice: z.ZodNumber;
    taxRatePercent: z.ZodDefault<z.ZodNumber>;
    hsnCode: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    status: z.ZodDefault<z.ZodEnum<["ACTIVE", "INACTIVE", "DISCONTINUED"]>>;
    minimumStockLevel: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    code: string;
    status: "ACTIVE" | "INACTIVE" | "DISCONTINUED";
    name: string;
    categoryId: string;
    baseUnit: "KG" | "BAG" | "PIECE" | "LITRE";
    packSize: number;
    packUnit: string;
    defaultPurchasePrice: number;
    sellingPrice: number;
    taxRatePercent: number;
    minimumStockLevel: number;
    description?: string | null | undefined;
    hsnCode?: string | null | undefined;
}, {
    code: string;
    name: string;
    categoryId: string;
    baseUnit: "KG" | "BAG" | "PIECE" | "LITRE";
    sellingPrice: number;
    status?: "ACTIVE" | "INACTIVE" | "DISCONTINUED" | undefined;
    description?: string | null | undefined;
    packSize?: number | undefined;
    packUnit?: string | undefined;
    defaultPurchasePrice?: number | undefined;
    taxRatePercent?: number | undefined;
    hsnCode?: string | null | undefined;
    minimumStockLevel?: number | undefined;
}>;
export declare const UpdateFeedProductSchema: z.ZodObject<{
    code: z.ZodOptional<z.ZodString>;
    name: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodNullable<z.ZodOptional<z.ZodString>>>;
    baseUnit: z.ZodOptional<z.ZodEnum<["KG", "BAG", "PIECE", "LITRE"]>>;
    packSize: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    packUnit: z.ZodOptional<z.ZodDefault<z.ZodString>>;
    defaultPurchasePrice: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    sellingPrice: z.ZodOptional<z.ZodNumber>;
    taxRatePercent: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    hsnCode: z.ZodOptional<z.ZodNullable<z.ZodOptional<z.ZodString>>>;
    status: z.ZodOptional<z.ZodDefault<z.ZodEnum<["ACTIVE", "INACTIVE", "DISCONTINUED"]>>>;
    minimumStockLevel: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
} & {
    categoryId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    code?: string | undefined;
    status?: "ACTIVE" | "INACTIVE" | "DISCONTINUED" | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    categoryId?: string | undefined;
    baseUnit?: "KG" | "BAG" | "PIECE" | "LITRE" | undefined;
    packSize?: number | undefined;
    packUnit?: string | undefined;
    defaultPurchasePrice?: number | undefined;
    sellingPrice?: number | undefined;
    taxRatePercent?: number | undefined;
    hsnCode?: string | null | undefined;
    minimumStockLevel?: number | undefined;
}, {
    code?: string | undefined;
    status?: "ACTIVE" | "INACTIVE" | "DISCONTINUED" | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    categoryId?: string | undefined;
    baseUnit?: "KG" | "BAG" | "PIECE" | "LITRE" | undefined;
    packSize?: number | undefined;
    packUnit?: string | undefined;
    defaultPurchasePrice?: number | undefined;
    sellingPrice?: number | undefined;
    taxRatePercent?: number | undefined;
    hsnCode?: string | null | undefined;
    minimumStockLevel?: number | undefined;
}>;
export declare const CreateFeedSupplierSchema: z.ZodObject<{
    supplierCode: z.ZodString;
    name: z.ZodString;
    contactPerson: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    phoneNumber: z.ZodString;
    email: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    address: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    gstNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    panNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    status: z.ZodDefault<z.ZodEnum<["ACTIVE", "INACTIVE", "BLOCKED"]>>;
}, "strip", z.ZodTypeAny, {
    status: "ACTIVE" | "INACTIVE" | "BLOCKED";
    name: string;
    supplierCode: string;
    phoneNumber: string;
    address?: string | null | undefined;
    contactPerson?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    panNumber?: string | null | undefined;
}, {
    name: string;
    supplierCode: string;
    phoneNumber: string;
    status?: "ACTIVE" | "INACTIVE" | "BLOCKED" | undefined;
    address?: string | null | undefined;
    contactPerson?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    panNumber?: string | null | undefined;
}>;
export declare const FeedPurchaseItemInputSchema: z.ZodObject<{
    productId: z.ZodString;
    quantity: z.ZodNumber;
    unit: z.ZodString;
    unitCost: z.ZodNumber;
    taxRatePercent: z.ZodDefault<z.ZodNumber>;
    batchNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    expiryDate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    taxRatePercent: number;
    productId: string;
    quantity: number;
    unit: string;
    unitCost: number;
    batchNumber?: string | null | undefined;
    expiryDate?: string | null | undefined;
}, {
    productId: string;
    quantity: number;
    unit: string;
    unitCost: number;
    taxRatePercent?: number | undefined;
    batchNumber?: string | null | undefined;
    expiryDate?: string | null | undefined;
}>;
export declare const CreateFeedPurchaseSchema: z.ZodObject<{
    centerId: z.ZodString;
    supplierId: z.ZodString;
    purchaseOrderNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    supplierInvoiceNumber: z.ZodString;
    purchaseDate: z.ZodString;
    discountAmount: z.ZodDefault<z.ZodNumber>;
    paidAmount: z.ZodDefault<z.ZodNumber>;
    paymentMode: z.ZodNullable<z.ZodOptional<z.ZodEnum<["CASH", "ONLINE", "BANK_TRANSFER", "UPI", "CHEQUE"]>>>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    items: z.ZodArray<z.ZodObject<{
        productId: z.ZodString;
        quantity: z.ZodNumber;
        unit: z.ZodString;
        unitCost: z.ZodNumber;
        taxRatePercent: z.ZodDefault<z.ZodNumber>;
        batchNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        expiryDate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        taxRatePercent: number;
        productId: string;
        quantity: number;
        unit: string;
        unitCost: number;
        batchNumber?: string | null | undefined;
        expiryDate?: string | null | undefined;
    }, {
        productId: string;
        quantity: number;
        unit: string;
        unitCost: number;
        taxRatePercent?: number | undefined;
        batchNumber?: string | null | undefined;
        expiryDate?: string | null | undefined;
    }>, "many">;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
    receiveImmediately: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    idempotencyKey: string;
    supplierId: string;
    supplierInvoiceNumber: string;
    purchaseDate: string;
    discountAmount: number;
    paidAmount: number;
    items: {
        taxRatePercent: number;
        productId: string;
        quantity: number;
        unit: string;
        unitCost: number;
        batchNumber?: string | null | undefined;
        expiryDate?: string | null | undefined;
    }[];
    receiveImmediately: boolean;
    purchaseOrderNumber?: string | null | undefined;
    paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | null | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
}, {
    centerId: string;
    idempotencyKey: string;
    supplierId: string;
    supplierInvoiceNumber: string;
    purchaseDate: string;
    items: {
        productId: string;
        quantity: number;
        unit: string;
        unitCost: number;
        taxRatePercent?: number | undefined;
        batchNumber?: string | null | undefined;
        expiryDate?: string | null | undefined;
    }[];
    purchaseOrderNumber?: string | null | undefined;
    discountAmount?: number | undefined;
    paidAmount?: number | undefined;
    paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | null | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    receiveImmediately?: boolean | undefined;
}>;
export declare const ReceiveFeedPurchaseSchema: z.ZodObject<{
    idempotencyKey: z.ZodString;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    notes?: string | null | undefined;
}, {
    idempotencyKey: string;
    notes?: string | null | undefined;
}>;
export declare const FeedSaleItemInputSchema: z.ZodObject<{
    productId: z.ZodString;
    quantity: z.ZodNumber;
    unit: z.ZodString;
    discountAmount: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    productId: string;
    quantity: number;
    unit: string;
    discountAmount: number;
}, {
    productId: string;
    quantity: number;
    unit: string;
    discountAmount?: number | undefined;
}>;
export declare const CreateFeedSaleSchema: z.ZodObject<{
    centerId: z.ZodString;
    customerId: z.ZodString;
    items: z.ZodArray<z.ZodObject<{
        productId: z.ZodString;
        quantity: z.ZodNumber;
        unit: z.ZodString;
        discountAmount: z.ZodDefault<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        productId: string;
        quantity: number;
        unit: string;
        discountAmount: number;
    }, {
        productId: string;
        quantity: number;
        unit: string;
        discountAmount?: number | undefined;
    }>, "many">;
    paymentMode: z.ZodDefault<z.ZodEnum<["CREDIT", "LEDGER_DEBIT", "CASH", "ONLINE"]>>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    discountAmount: z.ZodDefault<z.ZodNumber>;
    discountApprovedBy: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
    clientSaleUuid: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    customerId: string;
    idempotencyKey: string;
    discountAmount: number;
    paymentMode: "CASH" | "ONLINE" | "CREDIT" | "LEDGER_DEBIT";
    items: {
        productId: string;
        quantity: number;
        unit: string;
        discountAmount: number;
    }[];
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    discountApprovedBy?: string | null | undefined;
    clientSaleUuid?: string | null | undefined;
}, {
    centerId: string;
    customerId: string;
    idempotencyKey: string;
    items: {
        productId: string;
        quantity: number;
        unit: string;
        discountAmount?: number | undefined;
    }[];
    discountAmount?: number | undefined;
    paymentMode?: "CASH" | "ONLINE" | "CREDIT" | "LEDGER_DEBIT" | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    discountApprovedBy?: string | null | undefined;
    clientSaleUuid?: string | null | undefined;
}>;
export declare const CreateFeedReturnSchema: z.ZodObject<{
    saleItemId: z.ZodString;
    returnQuantity: z.ZodNumber;
    stockCondition: z.ZodEnum<["SALEABLE", "DAMAGED"]>;
    refundMode: z.ZodOptional<z.ZodEnum<["LEDGER_CREDIT", "CASH_REFUND", "ONLINE_REFUND"]>>;
    reason: z.ZodString;
    approvedBy: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey: string;
    saleItemId: string;
    returnQuantity: number;
    stockCondition: "SALEABLE" | "DAMAGED";
    refundMode?: "LEDGER_CREDIT" | "CASH_REFUND" | "ONLINE_REFUND" | undefined;
    approvedBy?: string | null | undefined;
}, {
    reason: string;
    idempotencyKey: string;
    saleItemId: string;
    returnQuantity: number;
    stockCondition: "SALEABLE" | "DAMAGED";
    refundMode?: "LEDGER_CREDIT" | "CASH_REFUND" | "ONLINE_REFUND" | undefined;
    approvedBy?: string | null | undefined;
}>;
export declare const CreateFeedSupplierPaymentSchema: z.ZodObject<{
    supplierId: z.ZodString;
    purchaseId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    amount: z.ZodNumber;
    paymentMode: z.ZodEnum<["CASH", "ONLINE", "BANK_TRANSFER", "UPI", "CHEQUE"]>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    supplierId: string;
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    amount: number;
    centerId?: string | null | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    purchaseId?: string | null | undefined;
}, {
    idempotencyKey: string;
    supplierId: string;
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    amount: number;
    centerId?: string | null | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    purchaseId?: string | null | undefined;
}>;
export declare const CreateFeedCustomerRepaymentSchema: z.ZodObject<{
    customerId: z.ZodString;
    saleId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    amount: z.ZodNumber;
    paymentChannel: z.ZodEnum<["CASH", "ONLINE", "BANK"]>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    customerId: string;
    idempotencyKey: string;
    amount: number;
    paymentChannel: "CASH" | "ONLINE" | "BANK";
    centerId?: string | null | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    saleId?: string | null | undefined;
}, {
    customerId: string;
    idempotencyKey: string;
    amount: number;
    paymentChannel: "CASH" | "ONLINE" | "BANK";
    centerId?: string | null | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    saleId?: string | null | undefined;
}>;
export declare const CreateInventoryTransferSchema: z.ZodObject<{
    sourceCenterId: z.ZodString;
    destinationCenterId: z.ZodString;
    productId: z.ZodString;
    quantity: z.ZodNumber;
    unit: z.ZodString;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    productId: string;
    quantity: number;
    unit: string;
    sourceCenterId: string;
    destinationCenterId: string;
    notes?: string | null | undefined;
}, {
    idempotencyKey: string;
    productId: string;
    quantity: number;
    unit: string;
    sourceCenterId: string;
    destinationCenterId: string;
    notes?: string | null | undefined;
}>;
export declare const CreateInventoryAdjustmentSchema: z.ZodObject<{
    centerId: z.ZodString;
    productId: z.ZodString;
    adjustmentType: z.ZodEnum<["DAMAGED_WRITE_OFF", "STOCK_CORRECTION", "PHYSICAL_AUDIT_SURPLUS", "PHYSICAL_AUDIT_DEFICIT"]>;
    quantity: z.ZodNumber;
    direction: z.ZodEnum<["IN", "OUT"]>;
    reason: z.ZodString;
    approvedBy: z.ZodString;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    reason: string;
    idempotencyKey: string;
    adjustmentType: "DAMAGED_WRITE_OFF" | "STOCK_CORRECTION" | "PHYSICAL_AUDIT_SURPLUS" | "PHYSICAL_AUDIT_DEFICIT";
    productId: string;
    quantity: number;
    approvedBy: string;
    direction: "IN" | "OUT";
}, {
    centerId: string;
    reason: string;
    idempotencyKey: string;
    adjustmentType: "DAMAGED_WRITE_OFF" | "STOCK_CORRECTION" | "PHYSICAL_AUDIT_SURPLUS" | "PHYSICAL_AUDIT_DEFICIT";
    productId: string;
    quantity: number;
    approvedBy: string;
    direction: "IN" | "OUT";
}>;
export declare const PaymentDirectionSchema: z.ZodNativeEnum<typeof PaymentDirection>;
export declare const PaymentMethodSchema: z.ZodNativeEnum<typeof PaymentMethod>;
export declare const PaymentStatusSchema: z.ZodNativeEnum<typeof PaymentStatus>;
export declare const PaymentBatchStatusSchema: z.ZodNativeEnum<typeof PaymentBatchStatus>;
export declare const ReconciliationStatusSchema: z.ZodNativeEnum<typeof ReconciliationStatus>;
export declare const CreatePayoutInputSchema: z.ZodObject<{
    centerId: z.ZodString;
    customerId: z.ZodString;
    amount: z.ZodNumber;
    currency: z.ZodDefault<z.ZodString>;
    paymentMethod: z.ZodNativeEnum<typeof PaymentMethod>;
    referenceNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    sourceTransactionType: z.ZodDefault<z.ZodString>;
    sourceTransactionId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    allowOverpaymentAdvance: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    customerId: string;
    idempotencyKey: string;
    amount: number;
    currency: string;
    paymentMethod: PaymentMethod;
    sourceTransactionType: string;
    allowOverpaymentAdvance: boolean;
    notes?: string | null | undefined;
    referenceNumber?: string | null | undefined;
    sourceTransactionId?: string | null | undefined;
}, {
    centerId: string;
    customerId: string;
    idempotencyKey: string;
    amount: number;
    paymentMethod: PaymentMethod;
    notes?: string | null | undefined;
    currency?: string | undefined;
    referenceNumber?: string | null | undefined;
    sourceTransactionType?: string | undefined;
    sourceTransactionId?: string | null | undefined;
    allowOverpaymentAdvance?: boolean | undefined;
}>;
export declare const ApprovePayoutInputSchema: z.ZodObject<{
    comments: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    comments?: string | null | undefined;
}, {
    comments?: string | null | undefined;
}>;
export declare const SubmitPayoutInputSchema: z.ZodObject<{
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    paymentReference?: string | null | undefined;
}, {
    paymentReference?: string | null | undefined;
}>;
export declare const ConfirmPayoutInputSchema: z.ZodObject<{
    paymentReference: z.ZodString;
    settledAt: z.ZodOptional<z.ZodString>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    paymentReference: string;
    notes?: string | null | undefined;
    settledAt?: string | undefined;
}, {
    paymentReference: string;
    notes?: string | null | undefined;
    settledAt?: string | undefined;
}>;
export declare const FailPayoutInputSchema: z.ZodObject<{
    failureReason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    failureReason: string;
}, {
    failureReason: string;
}>;
export declare const ReversePayoutInputSchema: z.ZodObject<{
    reason: z.ZodString;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey: string;
}, {
    reason: string;
    idempotencyKey: string;
}>;
export declare const CreateReceiptInputSchema: z.ZodObject<{
    centerId: z.ZodString;
    customerId: z.ZodString;
    amount: z.ZodNumber;
    currency: z.ZodDefault<z.ZodString>;
    paymentMethod: z.ZodNativeEnum<typeof PaymentMethod>;
    referenceNumber: z.ZodString;
    sourceTransactionType: z.ZodDefault<z.ZodString>;
    sourceTransactionId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    customerId: string;
    idempotencyKey: string;
    amount: number;
    currency: string;
    paymentMethod: PaymentMethod;
    referenceNumber: string;
    sourceTransactionType: string;
    notes?: string | null | undefined;
    sourceTransactionId?: string | null | undefined;
}, {
    centerId: string;
    customerId: string;
    idempotencyKey: string;
    amount: number;
    paymentMethod: PaymentMethod;
    referenceNumber: string;
    notes?: string | null | undefined;
    currency?: string | undefined;
    sourceTransactionType?: string | undefined;
    sourceTransactionId?: string | null | undefined;
}>;
export declare const ConfirmReceiptInputSchema: z.ZodObject<{
    referenceNumber: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    referenceNumber?: string | undefined;
}, {
    referenceNumber?: string | undefined;
}>;
export declare const CreatePaymentBatchSchema: z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    billingCycleId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    billingPeriodStart: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    billingPeriodEnd: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    periodStart: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    periodEnd: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    paymentMethod: z.ZodDefault<z.ZodUnion<[z.ZodNativeEnum<typeof PaymentMethod>, z.ZodString]>>;
    customerIds: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    payoutIds: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    idempotencyKey: z.ZodString;
    excludeUnverifiedBankDetails: z.ZodOptional<z.ZodBoolean>;
    debitAccountNumber: z.ZodOptional<z.ZodString>;
    initialStatus: z.ZodOptional<z.ZodEnum<["DRAFT", "CALCULATED"]>>;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    paymentMethod: string;
    centerId?: string | null | undefined;
    billingCycleId?: string | null | undefined;
    billingPeriodStart?: string | null | undefined;
    billingPeriodEnd?: string | null | undefined;
    periodStart?: string | null | undefined;
    periodEnd?: string | null | undefined;
    customerIds?: string[] | undefined;
    payoutIds?: string[] | undefined;
    excludeUnverifiedBankDetails?: boolean | undefined;
    debitAccountNumber?: string | undefined;
    initialStatus?: "DRAFT" | "CALCULATED" | undefined;
}, {
    idempotencyKey: string;
    centerId?: string | null | undefined;
    paymentMethod?: string | undefined;
    billingCycleId?: string | null | undefined;
    billingPeriodStart?: string | null | undefined;
    billingPeriodEnd?: string | null | undefined;
    periodStart?: string | null | undefined;
    periodEnd?: string | null | undefined;
    customerIds?: string[] | undefined;
    payoutIds?: string[] | undefined;
    excludeUnverifiedBankDetails?: boolean | undefined;
    debitAccountNumber?: string | undefined;
    initialStatus?: "DRAFT" | "CALCULATED" | undefined;
}>;
export declare const ReconcileBatchItemInputSchema: z.ZodObject<{
    itemId: z.ZodString;
    status: z.ZodEnum<["SETTLED", "FAILED"]>;
    beneficiaryReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    failureReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    status: "FAILED" | "SETTLED";
    itemId: string;
    failureReason?: string | null | undefined;
    beneficiaryReference?: string | null | undefined;
}, {
    status: "FAILED" | "SETTLED";
    itemId: string;
    failureReason?: string | null | undefined;
    beneficiaryReference?: string | null | undefined;
}>;
export declare const ReconcileBatchSchema: z.ZodObject<{
    results: z.ZodArray<z.ZodObject<{
        itemId: z.ZodString;
        status: z.ZodEnum<["SETTLED", "FAILED"]>;
        beneficiaryReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        failureReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        status: "FAILED" | "SETTLED";
        itemId: string;
        failureReason?: string | null | undefined;
        beneficiaryReference?: string | null | undefined;
    }, {
        status: "FAILED" | "SETTLED";
        itemId: string;
        failureReason?: string | null | undefined;
        beneficiaryReference?: string | null | undefined;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    results: {
        status: "FAILED" | "SETTLED";
        itemId: string;
        failureReason?: string | null | undefined;
        beneficiaryReference?: string | null | undefined;
    }[];
}, {
    results: {
        status: "FAILED" | "SETTLED";
        itemId: string;
        failureReason?: string | null | undefined;
        beneficiaryReference?: string | null | undefined;
    }[];
}>;
export declare const BankStatementRowSchema: z.ZodObject<{
    transactionDate: z.ZodString;
    referenceNumber: z.ZodString;
    amount: z.ZodNumber;
    direction: z.ZodEnum<["CREDIT", "DEBIT"]>;
    description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    amount: number;
    direction: "CREDIT" | "DEBIT";
    referenceNumber: string;
    transactionDate: string;
    description?: string | null | undefined;
}, {
    amount: number;
    direction: "CREDIT" | "DEBIT";
    referenceNumber: string;
    transactionDate: string;
    description?: string | null | undefined;
}>;
export declare const BankStatementImportSchema: z.ZodObject<{
    fileName: z.ZodString;
    rows: z.ZodArray<z.ZodObject<{
        transactionDate: z.ZodString;
        referenceNumber: z.ZodString;
        amount: z.ZodNumber;
        direction: z.ZodEnum<["CREDIT", "DEBIT"]>;
        description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        amount: number;
        direction: "CREDIT" | "DEBIT";
        referenceNumber: string;
        transactionDate: string;
        description?: string | null | undefined;
    }, {
        amount: number;
        direction: "CREDIT" | "DEBIT";
        referenceNumber: string;
        transactionDate: string;
        description?: string | null | undefined;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    fileName: string;
    rows: {
        amount: number;
        direction: "CREDIT" | "DEBIT";
        referenceNumber: string;
        transactionDate: string;
        description?: string | null | undefined;
    }[];
}, {
    fileName: string;
    rows: {
        amount: number;
        direction: "CREDIT" | "DEBIT";
        referenceNumber: string;
        transactionDate: string;
        description?: string | null | undefined;
    }[];
}>;
export declare const ResolveReconciliationSchema: z.ZodObject<{
    action: z.ZodEnum<["CONFIRMED_SETTLED", "FLAGGED_MISMATCH", "REJECTED_DUPLICATE", "MANUALLY_MATCHED", "DISMISSED"]>;
    matchedPayoutId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    matchedReceiptId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodString;
}, "strip", z.ZodTypeAny, {
    action: "CONFIRMED_SETTLED" | "FLAGGED_MISMATCH" | "REJECTED_DUPLICATE" | "MANUALLY_MATCHED" | "DISMISSED";
    notes: string;
    matchedPayoutId?: string | null | undefined;
    matchedReceiptId?: string | null | undefined;
}, {
    action: "CONFIRMED_SETTLED" | "FLAGGED_MISMATCH" | "REJECTED_DUPLICATE" | "MANUALLY_MATCHED" | "DISMISSED";
    notes: string;
    matchedPayoutId?: string | null | undefined;
    matchedReceiptId?: string | null | undefined;
}>;
export declare const BillStatusSchema: z.ZodNativeEnum<typeof BillStatus>;
export declare const BillingCycleTypeSchema: z.ZodNativeEnum<typeof BillingCycleType>;
export declare const BillingPeriodStatusSchema: z.ZodNativeEnum<typeof BillingPeriodStatus>;
export declare const CreateBillingPeriodSchema: z.ZodEffects<z.ZodObject<{
    centerId: z.ZodString;
    periodName: z.ZodString;
    startDate: z.ZodString;
    endDate: z.ZodString;
    cycleType: z.ZodDefault<z.ZodNativeEnum<typeof BillingCycleType>>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    periodName: string;
    startDate: string;
    endDate: string;
    cycleType: BillingCycleType;
}, {
    centerId: string;
    periodName: string;
    startDate: string;
    endDate: string;
    cycleType?: BillingCycleType | undefined;
}>, {
    centerId: string;
    periodName: string;
    startDate: string;
    endDate: string;
    cycleType: BillingCycleType;
}, {
    centerId: string;
    periodName: string;
    startDate: string;
    endDate: string;
    cycleType?: BillingCycleType | undefined;
}>;
export declare const GenerateBillsSchema: z.ZodObject<{
    customerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    customerId?: string | null | undefined;
    idempotencyKey?: string | undefined;
}, {
    customerId?: string | null | undefined;
    idempotencyKey?: string | undefined;
}>;
export declare const AdjustBillSchema: z.ZodObject<{
    adjustmentType: z.ZodEnum<["CREDIT", "DEBIT"]>;
    amount: z.ZodNumber;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    adjustmentType: "CREDIT" | "DEBIT";
    amount: number;
}, {
    reason: string;
    adjustmentType: "CREDIT" | "DEBIT";
    amount: number;
}>;
export declare const SubmitReviewSchema: z.ZodObject<{
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    notes?: string | null | undefined;
}, {
    notes?: string | null | undefined;
}>;
export declare const ApproveBillSchema: z.ZodObject<{
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    notes?: string | null | undefined;
}, {
    notes?: string | null | undefined;
}>;
export declare const FinalizeBillSchema: z.ZodObject<{
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    notes?: string | null | undefined;
}, {
    notes?: string | null | undefined;
}>;
export declare const ListBillingPeriodsQuerySchema: z.ZodObject<{
    centerId: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodNativeEnum<typeof BillingPeriodStatus>>;
    page: z.ZodDefault<z.ZodNumber>;
    limit: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    limit: number;
    status?: BillingPeriodStatus | undefined;
    centerId?: string | undefined;
}, {
    status?: BillingPeriodStatus | undefined;
    centerId?: string | undefined;
    page?: number | undefined;
    limit?: number | undefined;
}>;
export declare const BillingSchedulerRunSchema: z.ZodObject<{
    centerId: z.ZodOptional<z.ZodString>;
    targetDate: z.ZodOptional<z.ZodString>;
    dryRun: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    dryRun: boolean;
    centerId?: string | undefined;
    targetDate?: string | undefined;
}, {
    centerId?: string | undefined;
    targetDate?: string | undefined;
    dryRun?: boolean | undefined;
}>;
export declare const CreateRateChartSchema: z.ZodObject<{
    name: z.ZodString;
    milkCategory: z.ZodNativeEnum<typeof MilkCategory>;
    centerScope: z.ZodOptional<z.ZodEnum<["ORGANIZATION_WIDE", "CENTER_SPECIFIC"]>>;
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    pricingType: z.ZodDefault<z.ZodEnum<["GRID", "TOTAL_SOLIDS_FORMULA", "TWO_AXIS_FORMULA"]>>;
    axesMode: z.ZodOptional<z.ZodEnum<["FAT_ONLY", "FAT_SNF", "FAT_SNF_DEGREE"]>>;
    description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    milkCategory: MilkCategory;
    name: string;
    pricingType: "GRID" | "TOTAL_SOLIDS_FORMULA" | "TWO_AXIS_FORMULA";
    centerId?: string | null | undefined;
    description?: string | null | undefined;
    centerScope?: "ORGANIZATION_WIDE" | "CENTER_SPECIFIC" | undefined;
    axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | undefined;
}, {
    milkCategory: MilkCategory;
    name: string;
    centerId?: string | null | undefined;
    description?: string | null | undefined;
    centerScope?: "ORGANIZATION_WIDE" | "CENTER_SPECIFIC" | undefined;
    pricingType?: "GRID" | "TOTAL_SOLIDS_FORMULA" | "TWO_AXIS_FORMULA" | undefined;
    axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | undefined;
}>;
export declare const CreateRateVersionSchema: z.ZodObject<{
    effectiveFrom: z.ZodString;
    effectiveTo: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    pricingUnit: z.ZodDefault<z.ZodEnum<["PER_KG", "PER_LITER"]>>;
    measurementUnit: z.ZodDefault<z.ZodEnum<["KG", "LITERS"]>>;
    axesMode: z.ZodOptional<z.ZodEnum<["FAT_ONLY", "FAT_SNF", "FAT_SNF_DEGREE"]>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    fatMin: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    fatMax: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    snfMin: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    snfMax: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    measurementUnit: "KG" | "LITERS";
    effectiveFrom: string;
    pricingUnit: "PER_KG" | "PER_LITER";
    notes?: string | null | undefined;
    axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | undefined;
    effectiveTo?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
}, {
    effectiveFrom: string;
    measurementUnit?: "KG" | "LITERS" | undefined;
    notes?: string | null | undefined;
    axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | undefined;
    effectiveTo?: string | null | undefined;
    pricingUnit?: "PER_KG" | "PER_LITER" | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
}>;
export declare const RateMatrixCellSchema: z.ZodObject<{
    fatPercentage: z.ZodEffects<z.ZodNumber, number, number>;
    snfPercentage: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
    degreePercentage: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
    ratePerUnit: z.ZodEffects<z.ZodNumber, number, number>;
}, "strip", z.ZodTypeAny, {
    fatPercentage: number;
    ratePerUnit: number;
    snfPercentage?: number | null | undefined;
    degreePercentage?: number | null | undefined;
}, {
    fatPercentage: number;
    ratePerUnit: number;
    snfPercentage?: number | null | undefined;
    degreePercentage?: number | null | undefined;
}>;
export declare const RateMatrixSubmissionSchema: z.ZodObject<{
    axesMode: z.ZodOptional<z.ZodEnum<["FAT_ONLY", "FAT_SNF", "FAT_SNF_DEGREE"]>>;
    cells: z.ZodArray<z.ZodObject<{
        fatPercentage: z.ZodEffects<z.ZodNumber, number, number>;
        snfPercentage: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
        degreePercentage: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
        ratePerUnit: z.ZodEffects<z.ZodNumber, number, number>;
    }, "strip", z.ZodTypeAny, {
        fatPercentage: number;
        ratePerUnit: number;
        snfPercentage?: number | null | undefined;
        degreePercentage?: number | null | undefined;
    }, {
        fatPercentage: number;
        ratePerUnit: number;
        snfPercentage?: number | null | undefined;
        degreePercentage?: number | null | undefined;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    cells: {
        fatPercentage: number;
        ratePerUnit: number;
        snfPercentage?: number | null | undefined;
        degreePercentage?: number | null | undefined;
    }[];
    axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | undefined;
}, {
    cells: {
        fatPercentage: number;
        ratePerUnit: number;
        snfPercentage?: number | null | undefined;
        degreePercentage?: number | null | undefined;
    }[];
    axesMode?: "FAT_ONLY" | "FAT_SNF" | "FAT_SNF_DEGREE" | undefined;
}>;
export declare const RateCalculationRequestSchema: z.ZodEffects<z.ZodEffects<z.ZodObject<{
    centerId: z.ZodString;
    milkCategory: z.ZodNativeEnum<typeof MilkCategory>;
    fat: z.ZodNumber;
    snf: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    degree: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    netWeight: z.ZodOptional<z.ZodNumber>;
    quantity: z.ZodOptional<z.ZodNumber>;
    measurementUnit: z.ZodDefault<z.ZodEnum<["KG", "LITERS"]>>;
    businessDate: z.ZodOptional<z.ZodString>;
    versionId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    milkCategory: MilkCategory;
    measurementUnit: "KG" | "LITERS";
    fat: number;
    businessDate?: string | undefined;
    netWeight?: number | undefined;
    quantity?: number | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
    versionId?: string | undefined;
}, {
    centerId: string;
    milkCategory: MilkCategory;
    fat: number;
    businessDate?: string | undefined;
    netWeight?: number | undefined;
    measurementUnit?: "KG" | "LITERS" | undefined;
    quantity?: number | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
    versionId?: string | undefined;
}>, {
    centerId: string;
    milkCategory: MilkCategory;
    measurementUnit: "KG" | "LITERS";
    fat: number;
    businessDate?: string | undefined;
    netWeight?: number | undefined;
    quantity?: number | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
    versionId?: string | undefined;
}, {
    centerId: string;
    milkCategory: MilkCategory;
    fat: number;
    businessDate?: string | undefined;
    netWeight?: number | undefined;
    measurementUnit?: "KG" | "LITERS" | undefined;
    quantity?: number | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
    versionId?: string | undefined;
}>, {
    netWeight: number;
    centerId: string;
    milkCategory: MilkCategory;
    measurementUnit: "KG" | "LITERS";
    fat: number;
    businessDate?: string | undefined;
    quantity?: number | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
    versionId?: string | undefined;
}, {
    centerId: string;
    milkCategory: MilkCategory;
    fat: number;
    businessDate?: string | undefined;
    netWeight?: number | undefined;
    measurementUnit?: "KG" | "LITERS" | undefined;
    quantity?: number | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
    versionId?: string | undefined;
}>;
export declare const RatePreviewCalculationSchema: z.ZodObject<{
    fat: z.ZodNumber;
    snf: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    degree: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    netWeight: z.ZodNumber;
    measurementUnit: z.ZodDefault<z.ZodEnum<["KG", "LITERS"]>>;
}, "strip", z.ZodTypeAny, {
    netWeight: number;
    measurementUnit: "KG" | "LITERS";
    fat: number;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
}, {
    netWeight: number;
    fat: number;
    measurementUnit?: "KG" | "LITERS" | undefined;
    snf?: number | null | undefined;
    degree?: number | null | undefined;
}>;
/**
 * Validates a rate matrix for duplicates, decimal precision, valid step, and range integrity.
 * Supports FAT_ONLY, FAT_SNF, and FAT_SNF_DEGREE axes modes.
 */
export declare function validateRateMatrix(cells: Array<{
    fatPercentage: number;
    snfPercentage?: number | null;
    degreePercentage?: number | null;
    ratePerUnit: number;
}>, category: MilkCategory, axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE', boundsOverride?: {
    fatMin?: number | null;
    fatMax?: number | null;
    snfMin?: number | null;
    snfMax?: number | null;
    degreeMin?: number | null;
    degreeMax?: number | null;
} | null): {
    isValid: boolean;
    totalCells: number;
    duplicateCells: Array<{
        fat: number;
        snf: number | null;
        degree: number | null;
    }>;
    errors: string[];
};
export declare const DairyMeasurementConfigSchema: z.ZodEffects<z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    fatEnabled: z.ZodEffects<z.ZodDefault<z.ZodBoolean>, boolean, boolean | undefined>;
    fatRequired: z.ZodEffects<z.ZodDefault<z.ZodBoolean>, boolean, boolean | undefined>;
    fatUsedForRate: z.ZodEffects<z.ZodDefault<z.ZodBoolean>, boolean, boolean | undefined>;
    snfEnabled: z.ZodDefault<z.ZodBoolean>;
    snfRequired: z.ZodDefault<z.ZodBoolean>;
    snfUsedForRate: z.ZodDefault<z.ZodBoolean>;
    degreeEnabled: z.ZodDefault<z.ZodBoolean>;
    degreeRequired: z.ZodDefault<z.ZodBoolean>;
    degreeUsedForRate: z.ZodDefault<z.ZodBoolean>;
    degreeFieldMeaning: z.ZodDefault<z.ZodLiteral<"CLR_LACTOMETER_DEGREE">>;
    degreeUnit: z.ZodDefault<z.ZodLiteral<"CLR">>;
    morningShiftStartHour: z.ZodDefault<z.ZodNumber>;
    morningShiftEndHour: z.ZodDefault<z.ZodNumber>;
    eveningShiftStartHour: z.ZodDefault<z.ZodNumber>;
    eveningShiftEndHour: z.ZodDefault<z.ZodNumber>;
    fatMin: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    fatMax: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    snfMin: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    snfMax: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    degreeMin: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    degreeMax: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    fatEnabled: boolean;
    fatRequired: boolean;
    fatUsedForRate: boolean;
    snfEnabled: boolean;
    snfRequired: boolean;
    snfUsedForRate: boolean;
    degreeEnabled: boolean;
    degreeRequired: boolean;
    degreeUsedForRate: boolean;
    degreeFieldMeaning: "CLR_LACTOMETER_DEGREE";
    degreeUnit: "CLR";
    morningShiftStartHour: number;
    morningShiftEndHour: number;
    eveningShiftStartHour: number;
    eveningShiftEndHour: number;
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
}, {
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
    fatEnabled?: boolean | undefined;
    fatRequired?: boolean | undefined;
    fatUsedForRate?: boolean | undefined;
    snfEnabled?: boolean | undefined;
    snfRequired?: boolean | undefined;
    snfUsedForRate?: boolean | undefined;
    degreeEnabled?: boolean | undefined;
    degreeRequired?: boolean | undefined;
    degreeUsedForRate?: boolean | undefined;
    degreeFieldMeaning?: "CLR_LACTOMETER_DEGREE" | undefined;
    degreeUnit?: "CLR" | undefined;
    morningShiftStartHour?: number | undefined;
    morningShiftEndHour?: number | undefined;
    eveningShiftStartHour?: number | undefined;
    eveningShiftEndHour?: number | undefined;
}>, {
    fatEnabled: boolean;
    fatRequired: boolean;
    fatUsedForRate: boolean;
    snfEnabled: boolean;
    snfRequired: boolean;
    snfUsedForRate: boolean;
    degreeEnabled: boolean;
    degreeRequired: boolean;
    degreeUsedForRate: boolean;
    degreeFieldMeaning: "CLR_LACTOMETER_DEGREE";
    degreeUnit: "CLR";
    morningShiftStartHour: number;
    morningShiftEndHour: number;
    eveningShiftStartHour: number;
    eveningShiftEndHour: number;
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
}, {
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
    fatEnabled?: boolean | undefined;
    fatRequired?: boolean | undefined;
    fatUsedForRate?: boolean | undefined;
    snfEnabled?: boolean | undefined;
    snfRequired?: boolean | undefined;
    snfUsedForRate?: boolean | undefined;
    degreeEnabled?: boolean | undefined;
    degreeRequired?: boolean | undefined;
    degreeUsedForRate?: boolean | undefined;
    degreeFieldMeaning?: "CLR_LACTOMETER_DEGREE" | undefined;
    degreeUnit?: "CLR" | undefined;
    morningShiftStartHour?: number | undefined;
    morningShiftEndHour?: number | undefined;
    eveningShiftStartHour?: number | undefined;
    eveningShiftEndHour?: number | undefined;
}>;
/**
 * Partial/update schema for PUT /dairies/:id/measurement-config so omitted shift schedules
 * or measurement bounds preserve the active dairy configuration instead of reverting to defaults.
 */
export declare const DairyMeasurementConfigUpdateSchema: z.ZodEffects<z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    fatEnabled: z.ZodEffects<z.ZodOptional<z.ZodBoolean>, true | undefined, boolean | undefined>;
    fatRequired: z.ZodEffects<z.ZodOptional<z.ZodBoolean>, true | undefined, boolean | undefined>;
    fatUsedForRate: z.ZodEffects<z.ZodOptional<z.ZodBoolean>, true | undefined, boolean | undefined>;
    snfEnabled: z.ZodOptional<z.ZodBoolean>;
    snfRequired: z.ZodOptional<z.ZodBoolean>;
    snfUsedForRate: z.ZodOptional<z.ZodBoolean>;
    degreeEnabled: z.ZodOptional<z.ZodBoolean>;
    degreeRequired: z.ZodOptional<z.ZodBoolean>;
    degreeUsedForRate: z.ZodOptional<z.ZodBoolean>;
    degreeFieldMeaning: z.ZodOptional<z.ZodLiteral<"CLR_LACTOMETER_DEGREE">>;
    degreeUnit: z.ZodOptional<z.ZodLiteral<"CLR">>;
    morningShiftStartHour: z.ZodOptional<z.ZodNumber>;
    morningShiftEndHour: z.ZodOptional<z.ZodNumber>;
    eveningShiftStartHour: z.ZodOptional<z.ZodNumber>;
    eveningShiftEndHour: z.ZodOptional<z.ZodNumber>;
    fatMin: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    fatMax: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    snfMin: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    snfMax: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    degreeMin: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    degreeMax: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
    fatEnabled?: true | undefined;
    fatRequired?: true | undefined;
    fatUsedForRate?: true | undefined;
    snfEnabled?: boolean | undefined;
    snfRequired?: boolean | undefined;
    snfUsedForRate?: boolean | undefined;
    degreeEnabled?: boolean | undefined;
    degreeRequired?: boolean | undefined;
    degreeUsedForRate?: boolean | undefined;
    degreeFieldMeaning?: "CLR_LACTOMETER_DEGREE" | undefined;
    degreeUnit?: "CLR" | undefined;
    morningShiftStartHour?: number | undefined;
    morningShiftEndHour?: number | undefined;
    eveningShiftStartHour?: number | undefined;
    eveningShiftEndHour?: number | undefined;
}, {
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
    fatEnabled?: boolean | undefined;
    fatRequired?: boolean | undefined;
    fatUsedForRate?: boolean | undefined;
    snfEnabled?: boolean | undefined;
    snfRequired?: boolean | undefined;
    snfUsedForRate?: boolean | undefined;
    degreeEnabled?: boolean | undefined;
    degreeRequired?: boolean | undefined;
    degreeUsedForRate?: boolean | undefined;
    degreeFieldMeaning?: "CLR_LACTOMETER_DEGREE" | undefined;
    degreeUnit?: "CLR" | undefined;
    morningShiftStartHour?: number | undefined;
    morningShiftEndHour?: number | undefined;
    eveningShiftStartHour?: number | undefined;
    eveningShiftEndHour?: number | undefined;
}>, {
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
    fatEnabled?: true | undefined;
    fatRequired?: true | undefined;
    fatUsedForRate?: true | undefined;
    snfEnabled?: boolean | undefined;
    snfRequired?: boolean | undefined;
    snfUsedForRate?: boolean | undefined;
    degreeEnabled?: boolean | undefined;
    degreeRequired?: boolean | undefined;
    degreeUsedForRate?: boolean | undefined;
    degreeFieldMeaning?: "CLR_LACTOMETER_DEGREE" | undefined;
    degreeUnit?: "CLR" | undefined;
    morningShiftStartHour?: number | undefined;
    morningShiftEndHour?: number | undefined;
    eveningShiftStartHour?: number | undefined;
    eveningShiftEndHour?: number | undefined;
}, {
    centerId?: string | null | undefined;
    fatMin?: number | null | undefined;
    fatMax?: number | null | undefined;
    snfMin?: number | null | undefined;
    snfMax?: number | null | undefined;
    degreeMin?: number | null | undefined;
    degreeMax?: number | null | undefined;
    fatEnabled?: boolean | undefined;
    fatRequired?: boolean | undefined;
    fatUsedForRate?: boolean | undefined;
    snfEnabled?: boolean | undefined;
    snfRequired?: boolean | undefined;
    snfUsedForRate?: boolean | undefined;
    degreeEnabled?: boolean | undefined;
    degreeRequired?: boolean | undefined;
    degreeUsedForRate?: boolean | undefined;
    degreeFieldMeaning?: "CLR_LACTOMETER_DEGREE" | undefined;
    degreeUnit?: "CLR" | undefined;
    morningShiftStartHour?: number | undefined;
    morningShiftEndHour?: number | undefined;
    eveningShiftStartHour?: number | undefined;
    eveningShiftEndHour?: number | undefined;
}>;
export declare const PayrollRunStatusSchema: z.ZodNativeEnum<typeof PayrollRunStatus>;
export declare const PayslipPaymentStatusSchema: z.ZodNativeEnum<typeof PayslipPaymentStatus>;
export declare const SalaryPaymentStatusSchema: z.ZodNativeEnum<typeof SalaryPaymentStatus>;
export declare const CreateEmployeeSchema: z.ZodObject<{
    employeeCode: z.ZodOptional<z.ZodString>;
    firstName: z.ZodString;
    lastName: z.ZodString;
    mobileNumber: z.ZodString;
    email: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    nationalIdMask: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    addressLine1: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    addressLine2: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    city: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    state: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    postalCode: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    joiningDate: z.ZodString;
    employmentStatus: z.ZodDefault<z.ZodNativeEnum<typeof EmploymentStatus>>;
    employmentType: z.ZodDefault<z.ZodNativeEnum<typeof EmploymentType>>;
    designation: z.ZodString;
    department: z.ZodString;
    primaryCenterId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactPhone: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactRelation: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactApproved: z.ZodDefault<z.ZodBoolean>;
    bankName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountNumberMask: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankIfsc: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    role: z.ZodOptional<z.ZodNativeEnum<typeof UserRole>>;
    createUserAccount: z.ZodDefault<z.ZodBoolean>;
    username: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    mobileNumber: string;
    firstName: string;
    lastName: string;
    joiningDate: string;
    employmentStatus: EmploymentStatus;
    employmentType: EmploymentType;
    designation: string;
    department: string;
    emergencyContactApproved: boolean;
    createUserAccount: boolean;
    state?: string | null | undefined;
    postalCode?: string | null | undefined;
    primaryCenterId?: string | null | undefined;
    bankName?: string | null | undefined;
    email?: string | null | undefined;
    employeeCode?: string | undefined;
    nationalIdMask?: string | null | undefined;
    addressLine1?: string | null | undefined;
    addressLine2?: string | null | undefined;
    city?: string | null | undefined;
    emergencyContactName?: string | null | undefined;
    emergencyContactPhone?: string | null | undefined;
    emergencyContactRelation?: string | null | undefined;
    bankAccountNumberMask?: string | null | undefined;
    bankIfsc?: string | null | undefined;
    role?: UserRole | undefined;
    username?: string | undefined;
}, {
    mobileNumber: string;
    firstName: string;
    lastName: string;
    joiningDate: string;
    designation: string;
    department: string;
    state?: string | null | undefined;
    postalCode?: string | null | undefined;
    primaryCenterId?: string | null | undefined;
    bankName?: string | null | undefined;
    email?: string | null | undefined;
    employeeCode?: string | undefined;
    nationalIdMask?: string | null | undefined;
    addressLine1?: string | null | undefined;
    addressLine2?: string | null | undefined;
    city?: string | null | undefined;
    employmentStatus?: EmploymentStatus | undefined;
    employmentType?: EmploymentType | undefined;
    emergencyContactName?: string | null | undefined;
    emergencyContactPhone?: string | null | undefined;
    emergencyContactRelation?: string | null | undefined;
    emergencyContactApproved?: boolean | undefined;
    bankAccountNumberMask?: string | null | undefined;
    bankIfsc?: string | null | undefined;
    role?: UserRole | undefined;
    createUserAccount?: boolean | undefined;
    username?: string | undefined;
}>;
export declare const UpdateEmployeeSchema: z.ZodObject<{
    firstName: z.ZodOptional<z.ZodString>;
    lastName: z.ZodOptional<z.ZodString>;
    mobileNumber: z.ZodOptional<z.ZodString>;
    email: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    nationalIdMask: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    addressLine1: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    addressLine2: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    city: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    state: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    postalCode: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    joiningDate: z.ZodOptional<z.ZodString>;
    terminationDate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    employmentStatus: z.ZodOptional<z.ZodNativeEnum<typeof EmploymentStatus>>;
    employmentType: z.ZodOptional<z.ZodNativeEnum<typeof EmploymentType>>;
    designation: z.ZodOptional<z.ZodString>;
    department: z.ZodOptional<z.ZodString>;
    primaryCenterId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactPhone: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactRelation: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    emergencyContactApproved: z.ZodOptional<z.ZodBoolean>;
    bankName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountNumberMask: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankIfsc: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    state?: string | null | undefined;
    postalCode?: string | null | undefined;
    mobileNumber?: string | undefined;
    primaryCenterId?: string | null | undefined;
    bankName?: string | null | undefined;
    email?: string | null | undefined;
    firstName?: string | undefined;
    lastName?: string | undefined;
    nationalIdMask?: string | null | undefined;
    addressLine1?: string | null | undefined;
    addressLine2?: string | null | undefined;
    city?: string | null | undefined;
    joiningDate?: string | undefined;
    employmentStatus?: EmploymentStatus | undefined;
    employmentType?: EmploymentType | undefined;
    designation?: string | undefined;
    department?: string | undefined;
    emergencyContactName?: string | null | undefined;
    emergencyContactPhone?: string | null | undefined;
    emergencyContactRelation?: string | null | undefined;
    emergencyContactApproved?: boolean | undefined;
    bankAccountNumberMask?: string | null | undefined;
    bankIfsc?: string | null | undefined;
    terminationDate?: string | null | undefined;
}, {
    state?: string | null | undefined;
    postalCode?: string | null | undefined;
    mobileNumber?: string | undefined;
    primaryCenterId?: string | null | undefined;
    bankName?: string | null | undefined;
    email?: string | null | undefined;
    firstName?: string | undefined;
    lastName?: string | undefined;
    nationalIdMask?: string | null | undefined;
    addressLine1?: string | null | undefined;
    addressLine2?: string | null | undefined;
    city?: string | null | undefined;
    joiningDate?: string | undefined;
    employmentStatus?: EmploymentStatus | undefined;
    employmentType?: EmploymentType | undefined;
    designation?: string | undefined;
    department?: string | undefined;
    emergencyContactName?: string | null | undefined;
    emergencyContactPhone?: string | null | undefined;
    emergencyContactRelation?: string | null | undefined;
    emergencyContactApproved?: boolean | undefined;
    bankAccountNumberMask?: string | null | undefined;
    bankIfsc?: string | null | undefined;
    terminationDate?: string | null | undefined;
}>;
export declare const AssignEmployeeRoleSchema: z.ZodObject<{
    role: z.ZodNativeEnum<typeof UserRole>;
    centerIds: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    primaryCenterId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    role: UserRole;
    primaryCenterId?: string | undefined;
    centerIds?: string[] | undefined;
}, {
    role: UserRole;
    primaryCenterId?: string | undefined;
    centerIds?: string[] | undefined;
}>;
export declare const AssignEmployeeCenterSchema: z.ZodObject<{
    centerId: z.ZodString;
    isPrimary: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    centerId: string;
    isPrimary: boolean;
}, {
    centerId: string;
    isPrimary?: boolean | undefined;
}>;
export declare const CreateShiftSchema: z.ZodObject<{
    code: z.ZodString;
    name: z.ZodString;
    startTime: z.ZodString;
    endTime: z.ZodString;
    gracePeriodMinutes: z.ZodDefault<z.ZodNumber>;
    halfDayThresholdHours: z.ZodDefault<z.ZodNumber>;
    fullDayThresholdHours: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    code: string;
    name: string;
    startTime: string;
    endTime: string;
    gracePeriodMinutes: number;
    halfDayThresholdHours: number;
    fullDayThresholdHours: number;
}, {
    code: string;
    name: string;
    startTime: string;
    endTime: string;
    gracePeriodMinutes?: number | undefined;
    halfDayThresholdHours?: number | undefined;
    fullDayThresholdHours?: number | undefined;
}>;
export declare const RecordAttendanceSchema: z.ZodObject<{
    employeeId: z.ZodString;
    centerId: z.ZodString;
    attendanceDate: z.ZodString;
    shiftType: z.ZodDefault<z.ZodNativeEnum<typeof EmployeeShiftType>>;
    shiftId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    checkInTime: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    checkOutTime: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    status: z.ZodDefault<z.ZodNativeEnum<typeof AttendanceStatus>>;
    overtimeHours: z.ZodDefault<z.ZodNumber>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    status: AttendanceStatus;
    centerId: string;
    shiftType: EmployeeShiftType;
    employeeId: string;
    attendanceDate: string;
    overtimeHours: number;
    notes?: string | null | undefined;
    shiftId?: string | null | undefined;
    checkInTime?: string | null | undefined;
    checkOutTime?: string | null | undefined;
}, {
    centerId: string;
    employeeId: string;
    attendanceDate: string;
    status?: AttendanceStatus | undefined;
    shiftType?: EmployeeShiftType | undefined;
    notes?: string | null | undefined;
    shiftId?: string | null | undefined;
    checkInTime?: string | null | undefined;
    checkOutTime?: string | null | undefined;
    overtimeHours?: number | undefined;
}>;
export declare const AttendanceCorrectionSchema: z.ZodObject<{
    checkInTime: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    checkOutTime: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    status: z.ZodOptional<z.ZodNativeEnum<typeof AttendanceStatus>>;
    overtimeHours: z.ZodOptional<z.ZodNumber>;
    reason: z.ZodString;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    status?: AttendanceStatus | undefined;
    notes?: string | null | undefined;
    checkInTime?: string | null | undefined;
    checkOutTime?: string | null | undefined;
    overtimeHours?: number | undefined;
}, {
    reason: string;
    status?: AttendanceStatus | undefined;
    notes?: string | null | undefined;
    checkInTime?: string | null | undefined;
    checkOutTime?: string | null | undefined;
    overtimeHours?: number | undefined;
}>;
export declare const CreateLeaveRequestSchema: z.ZodObject<{
    employeeId: z.ZodString;
    leaveType: z.ZodNativeEnum<typeof LeaveType>;
    startDate: z.ZodString;
    endDate: z.ZodString;
    daysCount: z.ZodNumber;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    startDate: string;
    endDate: string;
    employeeId: string;
    leaveType: LeaveType;
    daysCount: number;
}, {
    reason: string;
    startDate: string;
    endDate: string;
    employeeId: string;
    leaveType: LeaveType;
    daysCount: number;
}>;
export declare const ApproveLeaveSchema: z.ZodObject<{
    status: z.ZodEnum<[LeaveStatus.APPROVED, LeaveStatus.REJECTED]>;
    rejectionReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    status: LeaveStatus.APPROVED | LeaveStatus.REJECTED;
    rejectionReason?: string | null | undefined;
}, {
    status: LeaveStatus.APPROVED | LeaveStatus.REJECTED;
    rejectionReason?: string | null | undefined;
}>;
export declare const CreateSalaryStructureSchema: z.ZodObject<{
    employeeId: z.ZodString;
    calculationBasis: z.ZodDefault<z.ZodNativeEnum<typeof SalaryCalculationBasis>>;
    baseSalary: z.ZodNumber;
    hra: z.ZodDefault<z.ZodNumber>;
    travelAllowance: z.ZodDefault<z.ZodNumber>;
    specialAllowance: z.ZodDefault<z.ZodNumber>;
    medicalAllowance: z.ZodDefault<z.ZodNumber>;
    providentFundEmployee: z.ZodDefault<z.ZodNumber>;
    professionalTax: z.ZodDefault<z.ZodNumber>;
    tdsTax: z.ZodDefault<z.ZodNumber>;
    otherDeductions: z.ZodDefault<z.ZodNumber>;
    overtimeHourlyRate: z.ZodDefault<z.ZodNumber>;
    effectiveFrom: z.ZodString;
    effectiveTo: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    effectiveFrom: string;
    employeeId: string;
    calculationBasis: SalaryCalculationBasis;
    baseSalary: number;
    hra: number;
    travelAllowance: number;
    specialAllowance: number;
    medicalAllowance: number;
    providentFundEmployee: number;
    professionalTax: number;
    tdsTax: number;
    otherDeductions: number;
    overtimeHourlyRate: number;
    effectiveTo?: string | null | undefined;
}, {
    effectiveFrom: string;
    employeeId: string;
    baseSalary: number;
    effectiveTo?: string | null | undefined;
    calculationBasis?: SalaryCalculationBasis | undefined;
    hra?: number | undefined;
    travelAllowance?: number | undefined;
    specialAllowance?: number | undefined;
    medicalAllowance?: number | undefined;
    providentFundEmployee?: number | undefined;
    professionalTax?: number | undefined;
    tdsTax?: number | undefined;
    otherDeductions?: number | undefined;
    overtimeHourlyRate?: number | undefined;
}>;
export declare const CreateEmployeeAdvanceSchema: z.ZodObject<{
    employeeId: z.ZodString;
    amount: z.ZodNumber;
    monthlyInstallment: z.ZodNumber;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    amount: number;
    employeeId: string;
    monthlyInstallment: number;
}, {
    reason: string;
    amount: number;
    employeeId: string;
    monthlyInstallment: number;
}>;
export declare const ApproveEmployeeAdvanceSchema: z.ZodObject<{
    status: z.ZodEnum<[EmployeeAdvanceStatus.APPROVED, EmployeeAdvanceStatus.REJECTED]>;
    disbursedAmount: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    status: EmployeeAdvanceStatus.APPROVED | EmployeeAdvanceStatus.REJECTED;
    disbursedAmount?: number | undefined;
}, {
    status: EmployeeAdvanceStatus.APPROVED | EmployeeAdvanceStatus.REJECTED;
    disbursedAmount?: number | undefined;
}>;
export declare const InitiatePayrollRunSchema: z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    year: z.ZodNumber;
    month: z.ZodNumber;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    year: number;
    month: number;
    centerId?: string | null | undefined;
    notes?: string | null | undefined;
}, {
    year: number;
    month: number;
    centerId?: string | null | undefined;
    notes?: string | null | undefined;
}>;
export declare const ApprovePayrollRunSchema: z.ZodObject<{
    action: z.ZodEnum<["APPROVE", "REJECT"]>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    action: "APPROVE" | "REJECT";
    notes?: string | null | undefined;
}, {
    action: "APPROVE" | "REJECT";
    notes?: string | null | undefined;
}>;
export declare const FinalizePayrollRunSchema: z.ZodObject<{
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    notes?: string | null | undefined;
}, {
    notes?: string | null | undefined;
}>;
export declare const RecordSalaryPaymentSchema: z.ZodObject<{
    payrollRunId: z.ZodString;
    payslipId: z.ZodString;
    employeeId: z.ZodString;
    amount: z.ZodNumber;
    paymentMethod: z.ZodDefault<z.ZodNativeEnum<typeof SalaryPaymentMethod>>;
    transactionId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountMask: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankIfsc: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    amount: number;
    paymentMethod: SalaryPaymentMethod;
    employeeId: string;
    payrollRunId: string;
    payslipId: string;
    bankName?: string | null | undefined;
    notes?: string | null | undefined;
    bankIfsc?: string | null | undefined;
    transactionId?: string | null | undefined;
    bankAccountMask?: string | null | undefined;
}, {
    amount: number;
    employeeId: string;
    payrollRunId: string;
    payslipId: string;
    bankName?: string | null | undefined;
    notes?: string | null | undefined;
    paymentMethod?: SalaryPaymentMethod | undefined;
    bankIfsc?: string | null | undefined;
    transactionId?: string | null | undefined;
    bankAccountMask?: string | null | undefined;
}>;
export declare const NotificationChannelSchema: z.ZodNativeEnum<typeof NotificationChannel>;
export declare const NotificationEventTypeSchema: z.ZodNativeEnum<typeof NotificationEventType>;
export declare const NotificationStatusSchema: z.ZodNativeEnum<typeof NotificationStatus>;
export declare const CommunicationConsentTypeSchema: z.ZodNativeEnum<typeof CommunicationConsentType>;
export declare const DeviceTokenRegistrationSchema: z.ZodObject<{
    deviceId: z.ZodString;
    devicePlatform: z.ZodDefault<z.ZodEnum<["ANDROID", "IOS", "WEB"]>>;
    fcmToken: z.ZodString;
}, "strip", z.ZodTypeAny, {
    deviceId: string;
    devicePlatform: "ANDROID" | "IOS" | "WEB";
    fcmToken: string;
}, {
    deviceId: string;
    fcmToken: string;
    devicePlatform?: "ANDROID" | "IOS" | "WEB" | undefined;
}>;
export declare const DeviceTokenRefreshSchema: z.ZodObject<{
    deviceId: z.ZodString;
    fcmToken: z.ZodString;
}, "strip", z.ZodTypeAny, {
    deviceId: string;
    fcmToken: string;
}, {
    deviceId: string;
    fcmToken: string;
}>;
export declare const CommunicationPreferenceSchema: z.ZodObject<{
    whatsappOptIn: z.ZodDefault<z.ZodBoolean>;
    pushOptIn: z.ZodDefault<z.ZodBoolean>;
    smsOptIn: z.ZodDefault<z.ZodBoolean>;
    preferredLanguage: z.ZodDefault<z.ZodEnum<["mr", "en"]>>;
    optOutReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    whatsappOptIn: boolean;
    pushOptIn: boolean;
    smsOptIn: boolean;
    preferredLanguage: "mr" | "en";
    optOutReason?: string | null | undefined;
}, {
    whatsappOptIn?: boolean | undefined;
    pushOptIn?: boolean | undefined;
    smsOptIn?: boolean | undefined;
    preferredLanguage?: "mr" | "en" | undefined;
    optOutReason?: string | null | undefined;
}>;
export declare const ListCustomerNotificationsQuerySchema: z.ZodObject<{
    isRead: z.ZodOptional<z.ZodBoolean>;
    channel: z.ZodOptional<z.ZodNativeEnum<typeof NotificationChannel>>;
    eventType: z.ZodOptional<z.ZodNativeEnum<typeof NotificationEventType>>;
    page: z.ZodDefault<z.ZodNumber>;
    limit: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    limit: number;
    isRead?: boolean | undefined;
    channel?: NotificationChannel | undefined;
    eventType?: NotificationEventType | undefined;
}, {
    page?: number | undefined;
    limit?: number | undefined;
    isRead?: boolean | undefined;
    channel?: NotificationChannel | undefined;
    eventType?: NotificationEventType | undefined;
}>;
export declare const SendNotificationRequestSchema: z.ZodObject<{
    customerId: z.ZodString;
    eventType: z.ZodNativeEnum<typeof NotificationEventType>;
    eventId: z.ZodString;
    idempotencyKey: z.ZodString;
    channels: z.ZodOptional<z.ZodArray<z.ZodNativeEnum<typeof NotificationChannel>, "many">>;
    customTitle: z.ZodOptional<z.ZodString>;
    customBody: z.ZodOptional<z.ZodString>;
    metadata: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    forceLanguage: z.ZodOptional<z.ZodEnum<["mr", "en"]>>;
}, "strip", z.ZodTypeAny, {
    customerId: string;
    idempotencyKey: string;
    eventType: NotificationEventType;
    eventId: string;
    channels?: NotificationChannel[] | undefined;
    customTitle?: string | undefined;
    customBody?: string | undefined;
    metadata?: Record<string, unknown> | undefined;
    forceLanguage?: "mr" | "en" | undefined;
}, {
    customerId: string;
    idempotencyKey: string;
    eventType: NotificationEventType;
    eventId: string;
    channels?: NotificationChannel[] | undefined;
    customTitle?: string | undefined;
    customBody?: string | undefined;
    metadata?: Record<string, unknown> | undefined;
    forceLanguage?: "mr" | "en" | undefined;
}>;
export declare const WhatsAppWebhookVerificationSchema: z.ZodObject<{
    'hub.mode': z.ZodString;
    'hub.challenge': z.ZodString;
    'hub.verify_token': z.ZodString;
}, "strip", z.ZodTypeAny, {
    'hub.mode': string;
    'hub.challenge': string;
    'hub.verify_token': string;
}, {
    'hub.mode': string;
    'hub.challenge': string;
    'hub.verify_token': string;
}>;
export declare const ProvisionalCustomerReconcileSchema: z.ZodObject<{
    provisionalClientUuid: z.ZodString;
    idempotencyKey: z.ZodString;
    organizationId: z.ZodOptional<z.ZodString>;
    centerId: z.ZodString;
    fullName: z.ZodString;
    mobileNumber: z.ZodString;
    village: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    permittedCategories: z.ZodDefault<z.ZodArray<z.ZodEnum<["COW", "BUFFALO"]>, "many">>;
    preferredCategory: z.ZodOptional<z.ZodEnum<["COW", "BUFFALO"]>>;
    rfidCardUid: z.ZodNullable<z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>>;
    faceEmbedding: z.ZodNullable<z.ZodOptional<z.ZodArray<z.ZodNumber, "many">>>;
    faceQualityScore: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    faceConsentAccepted: z.ZodDefault<z.ZodBoolean>;
    faceConsentCapturedAt: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    faceModelVersion: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountHolderName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankIfscCode: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountNumberEncrypted: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankAccountMask: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    bankConsentAccepted: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    deviceId: z.ZodOptional<z.ZodString>;
    createdAt: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    village: string;
    fullName: string;
    mobileNumber: string;
    permittedCategories: ("COW" | "BUFFALO")[];
    centerId: string;
    idempotencyKey: string;
    provisionalClientUuid: string;
    faceConsentAccepted: boolean;
    bankConsentAccepted: boolean;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
    deviceId?: string | undefined;
    createdAt?: string | undefined;
    organizationId?: string | undefined;
    bankAccountMask?: string | null | undefined;
    preferredCategory?: "COW" | "BUFFALO" | undefined;
    rfidCardUid?: string | null | undefined;
    faceEmbedding?: number[] | null | undefined;
    faceQualityScore?: number | null | undefined;
    faceConsentCapturedAt?: string | null | undefined;
    faceModelVersion?: string | null | undefined;
    bankAccountNumberEncrypted?: string | null | undefined;
}, {
    fullName: string;
    mobileNumber: string;
    centerId: string;
    idempotencyKey: string;
    provisionalClientUuid: string;
    village?: string | undefined;
    permittedCategories?: ("COW" | "BUFFALO")[] | undefined;
    bankName?: string | null | undefined;
    bankAccountNumber?: string | null | undefined;
    bankIfscCode?: string | null | undefined;
    bankAccountHolderName?: string | null | undefined;
    deviceId?: string | undefined;
    createdAt?: string | undefined;
    organizationId?: string | undefined;
    bankAccountMask?: string | null | undefined;
    preferredCategory?: "COW" | "BUFFALO" | undefined;
    rfidCardUid?: string | null | undefined;
    faceEmbedding?: number[] | null | undefined;
    faceQualityScore?: number | null | undefined;
    faceConsentAccepted?: boolean | undefined;
    faceConsentCapturedAt?: string | null | undefined;
    faceModelVersion?: string | null | undefined;
    bankAccountNumberEncrypted?: string | null | undefined;
    bankConsentAccepted?: boolean | undefined;
}>;
export declare const DairyDebitCardCreateSchema: z.ZodObject<{
    cardUid: z.ZodEffects<z.ZodString, string, string>;
    cardType: z.ZodDefault<z.ZodNativeEnum<typeof RfidTechnology>>;
    assignedCenterId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    issuedLabel: z.ZodString;
    holderName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    linkedCustomerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    maxDailyLiters: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    cardUid: string;
    cardType: RfidTechnology;
    issuedLabel: string;
    assignedCenterId?: string | null | undefined;
    holderName?: string | null | undefined;
    linkedCustomerId?: string | null | undefined;
    maxDailyLiters?: number | null | undefined;
}, {
    cardUid: string;
    issuedLabel: string;
    cardType?: RfidTechnology | undefined;
    assignedCenterId?: string | null | undefined;
    holderName?: string | null | undefined;
    linkedCustomerId?: string | null | undefined;
    maxDailyLiters?: number | null | undefined;
}>;
export declare const DairySalesRateConfigSchema: z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    milkCategory: z.ZodEnum<["COW", "BUFFALO", "MIXED"]>;
    ratePerLiter: z.ZodNumber;
    pricingMode: z.ZodDefault<z.ZodEnum<["FLAT_PER_LITER", "QUALITY_FORMULA"]>>;
    fatFactor: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
    snfFactor: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
    effectiveFrom: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    ratePerLiter: number;
    pricingMode: "FLAT_PER_LITER" | "QUALITY_FORMULA";
    fatFactor: number;
    snfFactor: number;
    centerId?: string | null | undefined;
    effectiveFrom?: string | undefined;
}, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    ratePerLiter: number;
    centerId?: string | null | undefined;
    effectiveFrom?: string | undefined;
    pricingMode?: "FLAT_PER_LITER" | "QUALITY_FORMULA" | undefined;
    fatFactor?: number | undefined;
    snfFactor?: number | undefined;
}>;
export declare const DairyMilkSaleCreateSchema: z.ZodObject<{
    idempotencyKey: z.ZodString;
    clientSaleUuid: z.ZodOptional<z.ZodString>;
    centerId: z.ZodOptional<z.ZodString>;
    sessionId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    cardUid: z.ZodEffects<z.ZodString, string, string>;
    milkCategory: z.ZodEnum<["COW", "BUFFALO"]>;
    quantityLiters: z.ZodNumber;
    fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    appliedRatePerLiter: z.ZodOptional<z.ZodNumber>;
    totalAmount: z.ZodOptional<z.ZodNumber>;
    businessDate: z.ZodOptional<z.ZodString>;
    shift: z.ZodOptional<z.ZodEnum<["MORNING", "EVENING"]>>;
    deviceCapturedAt: z.ZodOptional<z.ZodString>;
    deviceId: z.ZodOptional<z.ZodString>;
    weightSource: z.ZodDefault<z.ZodEnum<["MACHINE", "MANUAL", "DERIVED"]>>;
    fatSource: z.ZodDefault<z.ZodOptional<z.ZodEnum<["MACHINE", "MANUAL", "DERIVED"]>>>;
    snfSource: z.ZodDefault<z.ZodOptional<z.ZodEnum<["MACHINE", "MANUAL", "DERIVED"]>>>;
    clrSource: z.ZodDefault<z.ZodOptional<z.ZodEnum<["MACHINE", "MANUAL", "DERIVED"]>>>;
    rawScaleFrame: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    rawAnalyzerFrame: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    cardUid: string;
    milkCategory: "COW" | "BUFFALO";
    idempotencyKey: string;
    quantityLiters: number;
    weightSource: "MACHINE" | "MANUAL" | "DERIVED";
    fatSource: "MACHINE" | "MANUAL" | "DERIVED";
    snfSource: "MACHINE" | "MANUAL" | "DERIVED";
    clrSource: "MACHINE" | "MANUAL" | "DERIVED";
    shift?: "MORNING" | "EVENING" | undefined;
    centerId?: string | undefined;
    deviceId?: string | undefined;
    sessionId?: string | null | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    businessDate?: string | undefined;
    clientSaleUuid?: string | undefined;
    clrDensity?: number | null | undefined;
    appliedRatePerLiter?: number | undefined;
    totalAmount?: number | undefined;
    deviceCapturedAt?: string | undefined;
    rawScaleFrame?: string | null | undefined;
    rawAnalyzerFrame?: string | null | undefined;
}, {
    cardUid: string;
    milkCategory: "COW" | "BUFFALO";
    idempotencyKey: string;
    quantityLiters: number;
    shift?: "MORNING" | "EVENING" | undefined;
    centerId?: string | undefined;
    deviceId?: string | undefined;
    sessionId?: string | null | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    businessDate?: string | undefined;
    clientSaleUuid?: string | undefined;
    clrDensity?: number | null | undefined;
    appliedRatePerLiter?: number | undefined;
    totalAmount?: number | undefined;
    deviceCapturedAt?: string | undefined;
    weightSource?: "MACHINE" | "MANUAL" | "DERIVED" | undefined;
    fatSource?: "MACHINE" | "MANUAL" | "DERIVED" | undefined;
    snfSource?: "MACHINE" | "MANUAL" | "DERIVED" | undefined;
    clrSource?: "MACHINE" | "MANUAL" | "DERIVED" | undefined;
    rawScaleFrame?: string | null | undefined;
    rawAnalyzerFrame?: string | null | undefined;
}>;
export declare const SnfFormulaConfigSchema: z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    formulaName: z.ZodDefault<z.ZodString>;
    clrDivisor: z.ZodDefault<z.ZodNumber>;
    fatCoefficient: z.ZodDefault<z.ZodNumber>;
    constantOffset: z.ZodDefault<z.ZodNumber>;
    referenceTempC: z.ZodDefault<z.ZodNumber>;
    tempCorrectionPerC: z.ZodDefault<z.ZodNumber>;
    enableTempCorrection: z.ZodDefault<z.ZodBoolean>;
    minValidClr: z.ZodDefault<z.ZodNumber>;
    maxValidClr: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    formulaName: string;
    clrDivisor: number;
    fatCoefficient: number;
    constantOffset: number;
    referenceTempC: number;
    tempCorrectionPerC: number;
    enableTempCorrection: boolean;
    minValidClr: number;
    maxValidClr: number;
    centerId?: string | null | undefined;
}, {
    centerId?: string | null | undefined;
    formulaName?: string | undefined;
    clrDivisor?: number | undefined;
    fatCoefficient?: number | undefined;
    constantOffset?: number | undefined;
    referenceTempC?: number | undefined;
    tempCorrectionPerC?: number | undefined;
    enableTempCorrection?: boolean | undefined;
    minValidClr?: number | undefined;
    maxValidClr?: number | undefined;
}>;
export declare const StaffPermissionGrantSchema: z.ZodObject<{
    permissionKey: z.ZodString;
    grantType: z.ZodEnum<["GRANT", "REVOKE"]>;
    reason: z.ZodString;
    expiresAt: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    permissionKey: string;
    grantType: "GRANT" | "REVOKE";
    expiresAt?: string | null | undefined;
}, {
    reason: string;
    permissionKey: string;
    grantType: "GRANT" | "REVOKE";
    expiresAt?: string | null | undefined;
}>;
export declare const AmcPlanPolicySchema: z.ZodObject<{
    gracePeriodDays: z.ZodDefault<z.ZodNumber>;
    renewalWarningDays: z.ZodDefault<z.ZodNumber>;
    collectionExpiryPolicy: z.ZodDefault<z.ZodEnum<["ALLOW_WITH_WARNING", "READ_ONLY", "BLOCK"]>>;
    dairyAdminExpiryPolicy: z.ZodDefault<z.ZodEnum<["ALLOW_WITH_WARNING", "READ_ONLY", "BLOCK"]>>;
}, "strip", z.ZodTypeAny, {
    gracePeriodDays: number;
    renewalWarningDays: number;
    collectionExpiryPolicy: "ALLOW_WITH_WARNING" | "READ_ONLY" | "BLOCK";
    dairyAdminExpiryPolicy: "ALLOW_WITH_WARNING" | "READ_ONLY" | "BLOCK";
}, {
    gracePeriodDays?: number | undefined;
    renewalWarningDays?: number | undefined;
    collectionExpiryPolicy?: "ALLOW_WITH_WARNING" | "READ_ONLY" | "BLOCK" | undefined;
    dairyAdminExpiryPolicy?: "ALLOW_WITH_WARNING" | "READ_ONLY" | "BLOCK" | undefined;
}>;
export declare const AdvanceRequestSchema: z.ZodObject<{
    customerId: z.ZodString;
    centerId: z.ZodOptional<z.ZodString>;
    requestedAmount: z.ZodNumber;
    reason: z.ZodString;
    recoveryType: z.ZodDefault<z.ZodEnum<["MONTHLY_BILL_DEDUCTION", "INSTALLMENTS", "MANUAL"]>>;
    accountingMode: z.ZodOptional<z.ZodEnum<["LEGACY_FULL_PRINCIPAL_DEBIT", "INSTALLMENT_SCHEDULE"]>>;
    installmentCount: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    firstDueDate: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    installmentFrequency: z.ZodOptional<z.ZodEnum<["MONTHLY", "FORTNIGHTLY", "TEN_DAY", "DAILY", "ONE_TIME"]>>;
    advanceDate: z.ZodOptional<z.ZodString>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    customerId: string;
    requestedAmount: number;
    recoveryType: "MANUAL" | "MONTHLY_BILL_DEDUCTION" | "INSTALLMENTS";
    centerId?: string | undefined;
    idempotencyKey?: string | undefined;
    accountingMode?: "LEGACY_FULL_PRINCIPAL_DEBIT" | "INSTALLMENT_SCHEDULE" | undefined;
    installmentCount?: number | null | undefined;
    firstDueDate?: string | null | undefined;
    installmentFrequency?: "DAILY" | "TEN_DAY" | "MONTHLY" | "FORTNIGHTLY" | "ONE_TIME" | undefined;
    advanceDate?: string | undefined;
}, {
    reason: string;
    customerId: string;
    requestedAmount: number;
    centerId?: string | undefined;
    idempotencyKey?: string | undefined;
    recoveryType?: "MANUAL" | "MONTHLY_BILL_DEDUCTION" | "INSTALLMENTS" | undefined;
    accountingMode?: "LEGACY_FULL_PRINCIPAL_DEBIT" | "INSTALLMENT_SCHEDULE" | undefined;
    installmentCount?: number | null | undefined;
    firstDueDate?: string | null | undefined;
    installmentFrequency?: "DAILY" | "TEN_DAY" | "MONTHLY" | "FORTNIGHTLY" | "ONE_TIME" | undefined;
    advanceDate?: string | undefined;
}>;
export declare const AdvanceApproveSchema: z.ZodObject<{
    approvedAmount: z.ZodOptional<z.ZodNumber>;
    approvalNotes: z.ZodOptional<z.ZodString>;
    makerCheckerOverrideReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    disburseImmediately: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    disbursementChannel: z.ZodDefault<z.ZodOptional<z.ZodEnum<["CASH", "BANK_TRANSFER", "UPI", "CHEQUE"]>>>;
    disbursementReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    disburseImmediately: boolean;
    disbursementChannel: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    idempotencyKey?: string | undefined;
    approvedAmount?: number | undefined;
    approvalNotes?: string | undefined;
    makerCheckerOverrideReason?: string | null | undefined;
    disbursementReference?: string | null | undefined;
}, {
    idempotencyKey?: string | undefined;
    approvedAmount?: number | undefined;
    approvalNotes?: string | undefined;
    makerCheckerOverrideReason?: string | null | undefined;
    disburseImmediately?: boolean | undefined;
    disbursementChannel?: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | undefined;
    disbursementReference?: string | null | undefined;
}>;
export declare const AdvanceRejectSchema: z.ZodObject<{
    rejectionReason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    rejectionReason: string;
}, {
    rejectionReason: string;
}>;
export declare const AdvanceDisburseSchema: z.ZodObject<{
    disbursementChannel: z.ZodDefault<z.ZodEnum<["CASH", "BANK_TRANSFER", "UPI", "CHEQUE"]>>;
    disbursementReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    advanceDate: z.ZodOptional<z.ZodString>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    disbursementChannel: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    idempotencyKey?: string | undefined;
    advanceDate?: string | undefined;
    disbursementReference?: string | null | undefined;
}, {
    idempotencyKey?: string | undefined;
    advanceDate?: string | undefined;
    disbursementChannel?: "CASH" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | undefined;
    disbursementReference?: string | null | undefined;
}>;
export declare const AdvanceRecoverSchema: z.ZodObject<{
    amount: z.ZodNumber;
    recoveryMode: z.ZodDefault<z.ZodEnum<["BILL_DEDUCTION", "MANUAL_CASH", "MANUAL_ONLINE", "LEDGER_OFFSET"]>>;
    referenceBillId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    referenceNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    amount: number;
    recoveryMode: "BILL_DEDUCTION" | "MANUAL_CASH" | "MANUAL_ONLINE" | "LEDGER_OFFSET";
    notes?: string | null | undefined;
    referenceNumber?: string | null | undefined;
    referenceBillId?: string | null | undefined;
}, {
    idempotencyKey: string;
    amount: number;
    notes?: string | null | undefined;
    referenceNumber?: string | null | undefined;
    recoveryMode?: "BILL_DEDUCTION" | "MANUAL_CASH" | "MANUAL_ONLINE" | "LEDGER_OFFSET" | undefined;
    referenceBillId?: string | null | undefined;
}>;
export declare const AdvanceRecoveryReverseSchema: z.ZodObject<{
    reversalReason: z.ZodString;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    reversalReason: string;
    idempotencyKey?: string | undefined;
}, {
    reversalReason: string;
    idempotencyKey?: string | undefined;
}>;
export declare const RetailMilkSaleItemSchema: z.ZodObject<{
    milkCategory: z.ZodEnum<["COW", "BUFFALO", "MIXED"]>;
    quantityLiters: z.ZodEffects<z.ZodNumber, number, number>;
    fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    ratePerLiter: z.ZodOptional<z.ZodNumber>;
    discountAmount: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    discountAmount: number;
    quantityLiters: number;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    clrDensity?: number | null | undefined;
}, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    quantityLiters: number;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    discountAmount?: number | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    clrDensity?: number | null | undefined;
}>;
export declare const RetailMilkPaymentAllocationSchema: z.ZodObject<{
    paymentMode: z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE"]>;
    amount: z.ZodEffects<z.ZodNumber, number, number>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    amount: number;
    paymentReference?: string | null | undefined;
}, {
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    amount: number;
    paymentReference?: string | null | undefined;
}>;
export declare const RetailMilkSaleCreateSchema: z.ZodEffects<z.ZodObject<{
    idempotencyKey: z.ZodString;
    centerId: z.ZodOptional<z.ZodString>;
    customerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    buyerName: z.ZodOptional<z.ZodString>;
    buyerPhone: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    milkCategory: z.ZodOptional<z.ZodEnum<["COW", "BUFFALO", "MIXED"]>>;
    quantityLiters: z.ZodOptional<z.ZodEffects<z.ZodNumber, number, number>>;
    fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    ratePerLiter: z.ZodOptional<z.ZodNumber>;
    items: z.ZodOptional<z.ZodArray<z.ZodObject<{
        milkCategory: z.ZodEnum<["COW", "BUFFALO", "MIXED"]>;
        quantityLiters: z.ZodEffects<z.ZodNumber, number, number>;
        fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        ratePerLiter: z.ZodOptional<z.ZodNumber>;
        discountAmount: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
        notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        milkCategory: "COW" | "BUFFALO" | "MIXED";
        discountAmount: number;
        quantityLiters: number;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        clrDensity?: number | null | undefined;
    }, {
        milkCategory: "COW" | "BUFFALO" | "MIXED";
        quantityLiters: number;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        discountAmount?: number | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        clrDensity?: number | null | undefined;
    }>, "many">>;
    discountAmount: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
    paymentMode: z.ZodDefault<z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT_LEDGER", "MIXED"]>>;
    paidAmount: z.ZodOptional<z.ZodEffects<z.ZodNumber, number, number>>;
    paymentAllocations: z.ZodOptional<z.ZodArray<z.ZodObject<{
        paymentMode: z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE"]>;
        amount: z.ZodEffects<z.ZodNumber, number, number>;
        paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
        amount: number;
        paymentReference?: string | null | undefined;
    }, {
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
        amount: number;
        paymentReference?: string | null | undefined;
    }>, "many">>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    businessDate: z.ZodOptional<z.ZodString>;
    shift: z.ZodOptional<z.ZodEnum<["MORNING", "EVENING"]>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    sourceTankId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    sourceBatchId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    stockBypassReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    discountAmount: number;
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER";
    shift?: "MORNING" | "EVENING" | undefined;
    centerId?: string | undefined;
    milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    customerId?: string | null | undefined;
    businessDate?: string | undefined;
    paidAmount?: number | undefined;
    paymentReference?: string | null | undefined;
    items?: {
        milkCategory: "COW" | "BUFFALO" | "MIXED";
        discountAmount: number;
        quantityLiters: number;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        clrDensity?: number | null | undefined;
    }[] | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    quantityLiters?: number | undefined;
    clrDensity?: number | null | undefined;
    buyerName?: string | undefined;
    buyerPhone?: string | null | undefined;
    paymentAllocations?: {
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
        amount: number;
        paymentReference?: string | null | undefined;
    }[] | undefined;
    sourceTankId?: string | null | undefined;
    sourceBatchId?: string | null | undefined;
    stockBypassReason?: string | null | undefined;
}, {
    idempotencyKey: string;
    shift?: "MORNING" | "EVENING" | undefined;
    centerId?: string | undefined;
    milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    customerId?: string | null | undefined;
    businessDate?: string | undefined;
    discountAmount?: number | undefined;
    paidAmount?: number | undefined;
    paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER" | undefined;
    paymentReference?: string | null | undefined;
    items?: {
        milkCategory: "COW" | "BUFFALO" | "MIXED";
        quantityLiters: number;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        discountAmount?: number | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        clrDensity?: number | null | undefined;
    }[] | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    quantityLiters?: number | undefined;
    clrDensity?: number | null | undefined;
    buyerName?: string | undefined;
    buyerPhone?: string | null | undefined;
    paymentAllocations?: {
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
        amount: number;
        paymentReference?: string | null | undefined;
    }[] | undefined;
    sourceTankId?: string | null | undefined;
    sourceBatchId?: string | null | undefined;
    stockBypassReason?: string | null | undefined;
}>, {
    idempotencyKey: string;
    discountAmount: number;
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER";
    shift?: "MORNING" | "EVENING" | undefined;
    centerId?: string | undefined;
    milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    customerId?: string | null | undefined;
    businessDate?: string | undefined;
    paidAmount?: number | undefined;
    paymentReference?: string | null | undefined;
    items?: {
        milkCategory: "COW" | "BUFFALO" | "MIXED";
        discountAmount: number;
        quantityLiters: number;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        clrDensity?: number | null | undefined;
    }[] | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    quantityLiters?: number | undefined;
    clrDensity?: number | null | undefined;
    buyerName?: string | undefined;
    buyerPhone?: string | null | undefined;
    paymentAllocations?: {
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
        amount: number;
        paymentReference?: string | null | undefined;
    }[] | undefined;
    sourceTankId?: string | null | undefined;
    sourceBatchId?: string | null | undefined;
    stockBypassReason?: string | null | undefined;
}, {
    idempotencyKey: string;
    shift?: "MORNING" | "EVENING" | undefined;
    centerId?: string | undefined;
    milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    customerId?: string | null | undefined;
    businessDate?: string | undefined;
    discountAmount?: number | undefined;
    paidAmount?: number | undefined;
    paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER" | undefined;
    paymentReference?: string | null | undefined;
    items?: {
        milkCategory: "COW" | "BUFFALO" | "MIXED";
        quantityLiters: number;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        discountAmount?: number | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        clrDensity?: number | null | undefined;
    }[] | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    quantityLiters?: number | undefined;
    clrDensity?: number | null | undefined;
    buyerName?: string | undefined;
    buyerPhone?: string | null | undefined;
    paymentAllocations?: {
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
        amount: number;
        paymentReference?: string | null | undefined;
    }[] | undefined;
    sourceTankId?: string | null | undefined;
    sourceBatchId?: string | null | undefined;
    stockBypassReason?: string | null | undefined;
}>;
export declare const RetailMilkSalePaymentSchema: z.ZodObject<{
    amount: z.ZodEffects<z.ZodNumber, number, number>;
    paymentMode: z.ZodDefault<z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE"]>>;
    paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    paymentDate: z.ZodOptional<z.ZodString>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    amount: number;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    paymentDate?: string | undefined;
}, {
    idempotencyKey: string;
    amount: number;
    paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | undefined;
    paymentReference?: string | null | undefined;
    notes?: string | null | undefined;
    paymentDate?: string | undefined;
}>;
export declare const RetailMilkSaleReturnSchema: z.ZodObject<{
    returnQuantityLiters: z.ZodEffects<z.ZodNumber, number, number>;
    saleItemId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    reason: z.ZodString;
    refundMode: z.ZodDefault<z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE", "LEDGER_CREDIT"]>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey: string;
    refundMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "LEDGER_CREDIT";
    returnQuantityLiters: number;
    saleItemId?: string | null | undefined;
}, {
    reason: string;
    idempotencyKey: string;
    returnQuantityLiters: number;
    saleItemId?: string | null | undefined;
    refundMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "LEDGER_CREDIT" | undefined;
}>;
export declare const RetailMilkSaleCancelSchema: z.ZodObject<{
    reason: z.ZodString;
    refundMode: z.ZodOptional<z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE", "LEDGER_CREDIT"]>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey: string;
    refundMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "LEDGER_CREDIT" | undefined;
}, {
    reason: string;
    idempotencyKey: string;
    refundMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "LEDGER_CREDIT" | undefined;
}>;
export declare const RetailMilkSaleCorrectSchema: z.ZodObject<{
    reason: z.ZodString;
    refundMode: z.ZodOptional<z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE", "LEDGER_CREDIT"]>>;
    idempotencyKey: z.ZodString;
    replacementSale: z.ZodEffects<z.ZodObject<{
        idempotencyKey: z.ZodString;
        centerId: z.ZodOptional<z.ZodString>;
        customerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        buyerName: z.ZodOptional<z.ZodString>;
        buyerPhone: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        milkCategory: z.ZodOptional<z.ZodEnum<["COW", "BUFFALO", "MIXED"]>>;
        quantityLiters: z.ZodOptional<z.ZodEffects<z.ZodNumber, number, number>>;
        fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        ratePerLiter: z.ZodOptional<z.ZodNumber>;
        items: z.ZodOptional<z.ZodArray<z.ZodObject<{
            milkCategory: z.ZodEnum<["COW", "BUFFALO", "MIXED"]>;
            quantityLiters: z.ZodEffects<z.ZodNumber, number, number>;
            fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
            snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
            clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
            ratePerLiter: z.ZodOptional<z.ZodNumber>;
            discountAmount: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
            notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            discountAmount: number;
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }, {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            discountAmount?: number | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }>, "many">>;
        discountAmount: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
        paymentMode: z.ZodDefault<z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE", "CREDIT_LEDGER", "MIXED"]>>;
        paidAmount: z.ZodOptional<z.ZodEffects<z.ZodNumber, number, number>>;
        paymentAllocations: z.ZodOptional<z.ZodArray<z.ZodObject<{
            paymentMode: z.ZodEnum<["CASH", "ONLINE", "UPI", "BANK_TRANSFER", "CHEQUE"]>;
            amount: z.ZodEffects<z.ZodNumber, number, number>;
            paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        }, "strip", z.ZodTypeAny, {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }, {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }>, "many">>;
        paymentReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        businessDate: z.ZodOptional<z.ZodString>;
        shift: z.ZodOptional<z.ZodEnum<["MORNING", "EVENING"]>>;
        notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        sourceTankId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        sourceBatchId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        stockBypassReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    }, "strip", z.ZodTypeAny, {
        idempotencyKey: string;
        discountAmount: number;
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER";
        shift?: "MORNING" | "EVENING" | undefined;
        centerId?: string | undefined;
        milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        customerId?: string | null | undefined;
        businessDate?: string | undefined;
        paidAmount?: number | undefined;
        paymentReference?: string | null | undefined;
        items?: {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            discountAmount: number;
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }[] | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        quantityLiters?: number | undefined;
        clrDensity?: number | null | undefined;
        buyerName?: string | undefined;
        buyerPhone?: string | null | undefined;
        paymentAllocations?: {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }[] | undefined;
        sourceTankId?: string | null | undefined;
        sourceBatchId?: string | null | undefined;
        stockBypassReason?: string | null | undefined;
    }, {
        idempotencyKey: string;
        shift?: "MORNING" | "EVENING" | undefined;
        centerId?: string | undefined;
        milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        customerId?: string | null | undefined;
        businessDate?: string | undefined;
        discountAmount?: number | undefined;
        paidAmount?: number | undefined;
        paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER" | undefined;
        paymentReference?: string | null | undefined;
        items?: {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            discountAmount?: number | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }[] | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        quantityLiters?: number | undefined;
        clrDensity?: number | null | undefined;
        buyerName?: string | undefined;
        buyerPhone?: string | null | undefined;
        paymentAllocations?: {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }[] | undefined;
        sourceTankId?: string | null | undefined;
        sourceBatchId?: string | null | undefined;
        stockBypassReason?: string | null | undefined;
    }>, {
        idempotencyKey: string;
        discountAmount: number;
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER";
        shift?: "MORNING" | "EVENING" | undefined;
        centerId?: string | undefined;
        milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        customerId?: string | null | undefined;
        businessDate?: string | undefined;
        paidAmount?: number | undefined;
        paymentReference?: string | null | undefined;
        items?: {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            discountAmount: number;
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }[] | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        quantityLiters?: number | undefined;
        clrDensity?: number | null | undefined;
        buyerName?: string | undefined;
        buyerPhone?: string | null | undefined;
        paymentAllocations?: {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }[] | undefined;
        sourceTankId?: string | null | undefined;
        sourceBatchId?: string | null | undefined;
        stockBypassReason?: string | null | undefined;
    }, {
        idempotencyKey: string;
        shift?: "MORNING" | "EVENING" | undefined;
        centerId?: string | undefined;
        milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        customerId?: string | null | undefined;
        businessDate?: string | undefined;
        discountAmount?: number | undefined;
        paidAmount?: number | undefined;
        paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER" | undefined;
        paymentReference?: string | null | undefined;
        items?: {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            discountAmount?: number | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }[] | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        quantityLiters?: number | undefined;
        clrDensity?: number | null | undefined;
        buyerName?: string | undefined;
        buyerPhone?: string | null | undefined;
        paymentAllocations?: {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }[] | undefined;
        sourceTankId?: string | null | undefined;
        sourceBatchId?: string | null | undefined;
        stockBypassReason?: string | null | undefined;
    }>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey: string;
    replacementSale: {
        idempotencyKey: string;
        discountAmount: number;
        paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER";
        shift?: "MORNING" | "EVENING" | undefined;
        centerId?: string | undefined;
        milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        customerId?: string | null | undefined;
        businessDate?: string | undefined;
        paidAmount?: number | undefined;
        paymentReference?: string | null | undefined;
        items?: {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            discountAmount: number;
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }[] | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        quantityLiters?: number | undefined;
        clrDensity?: number | null | undefined;
        buyerName?: string | undefined;
        buyerPhone?: string | null | undefined;
        paymentAllocations?: {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }[] | undefined;
        sourceTankId?: string | null | undefined;
        sourceBatchId?: string | null | undefined;
        stockBypassReason?: string | null | undefined;
    };
    refundMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "LEDGER_CREDIT" | undefined;
}, {
    reason: string;
    idempotencyKey: string;
    replacementSale: {
        idempotencyKey: string;
        shift?: "MORNING" | "EVENING" | undefined;
        centerId?: string | undefined;
        milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
        fatPercentage?: number | null | undefined;
        snfPercentage?: number | null | undefined;
        customerId?: string | null | undefined;
        businessDate?: string | undefined;
        discountAmount?: number | undefined;
        paidAmount?: number | undefined;
        paymentMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "MIXED" | "CREDIT_LEDGER" | undefined;
        paymentReference?: string | null | undefined;
        items?: {
            milkCategory: "COW" | "BUFFALO" | "MIXED";
            quantityLiters: number;
            fatPercentage?: number | null | undefined;
            snfPercentage?: number | null | undefined;
            discountAmount?: number | undefined;
            notes?: string | null | undefined;
            ratePerLiter?: number | undefined;
            clrDensity?: number | null | undefined;
        }[] | undefined;
        notes?: string | null | undefined;
        ratePerLiter?: number | undefined;
        quantityLiters?: number | undefined;
        clrDensity?: number | null | undefined;
        buyerName?: string | undefined;
        buyerPhone?: string | null | undefined;
        paymentAllocations?: {
            paymentMode: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
            amount: number;
            paymentReference?: string | null | undefined;
        }[] | undefined;
        sourceTankId?: string | null | undefined;
        sourceBatchId?: string | null | undefined;
        stockBypassReason?: string | null | undefined;
    };
    refundMode?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | "LEDGER_CREDIT" | undefined;
}>;
export declare const BulkMilkBuyerSchema: z.ZodObject<{
    buyerCode: z.ZodOptional<z.ZodString>;
    name: z.ZodString;
    buyerType: z.ZodEnum<["MILK_PLANT", "MILK_UNION", "BULK_BUYER", "INSTITUTIONAL"]>;
    contactPerson: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    phoneNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    email: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    address: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    gstNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    defaultCowRate: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    defaultBuffaloRate: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    defaultMixedRate: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    creditLimitAmount: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    paymentTermsDays: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    name: string;
    buyerType: "MILK_PLANT" | "MILK_UNION" | "BULK_BUYER" | "INSTITUTIONAL";
    address?: string | null | undefined;
    contactPerson?: string | null | undefined;
    phoneNumber?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    buyerCode?: string | undefined;
    defaultCowRate?: number | null | undefined;
    defaultBuffaloRate?: number | null | undefined;
    defaultMixedRate?: number | null | undefined;
    creditLimitAmount?: number | null | undefined;
    paymentTermsDays?: number | null | undefined;
}, {
    name: string;
    buyerType: "MILK_PLANT" | "MILK_UNION" | "BULK_BUYER" | "INSTITUTIONAL";
    address?: string | null | undefined;
    contactPerson?: string | null | undefined;
    phoneNumber?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    buyerCode?: string | undefined;
    defaultCowRate?: number | null | undefined;
    defaultBuffaloRate?: number | null | undefined;
    defaultMixedRate?: number | null | undefined;
    creditLimitAmount?: number | null | undefined;
    paymentTermsDays?: number | null | undefined;
}>;
export declare const BulkMilkBuyerUpdateSchema: z.ZodEffects<z.ZodObject<{
    name: z.ZodOptional<z.ZodString>;
    buyerType: z.ZodOptional<z.ZodEnum<["MILK_PLANT", "MILK_UNION", "BULK_BUYER", "INSTITUTIONAL"]>>;
    contactPerson: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    phoneNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    email: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    address: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    gstNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    defaultCowRate: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    defaultBuffaloRate: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    defaultMixedRate: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    creditLimitAmount: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    paymentTermsDays: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    address?: string | null | undefined;
    name?: string | undefined;
    contactPerson?: string | null | undefined;
    phoneNumber?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    buyerType?: "MILK_PLANT" | "MILK_UNION" | "BULK_BUYER" | "INSTITUTIONAL" | undefined;
    defaultCowRate?: number | null | undefined;
    defaultBuffaloRate?: number | null | undefined;
    defaultMixedRate?: number | null | undefined;
    creditLimitAmount?: number | null | undefined;
    paymentTermsDays?: number | null | undefined;
}, {
    address?: string | null | undefined;
    name?: string | undefined;
    contactPerson?: string | null | undefined;
    phoneNumber?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    buyerType?: "MILK_PLANT" | "MILK_UNION" | "BULK_BUYER" | "INSTITUTIONAL" | undefined;
    defaultCowRate?: number | null | undefined;
    defaultBuffaloRate?: number | null | undefined;
    defaultMixedRate?: number | null | undefined;
    creditLimitAmount?: number | null | undefined;
    paymentTermsDays?: number | null | undefined;
}>, {
    address?: string | null | undefined;
    name?: string | undefined;
    contactPerson?: string | null | undefined;
    phoneNumber?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    buyerType?: "MILK_PLANT" | "MILK_UNION" | "BULK_BUYER" | "INSTITUTIONAL" | undefined;
    defaultCowRate?: number | null | undefined;
    defaultBuffaloRate?: number | null | undefined;
    defaultMixedRate?: number | null | undefined;
    creditLimitAmount?: number | null | undefined;
    paymentTermsDays?: number | null | undefined;
}, {
    address?: string | null | undefined;
    name?: string | undefined;
    contactPerson?: string | null | undefined;
    phoneNumber?: string | null | undefined;
    email?: string | null | undefined;
    gstNumber?: string | null | undefined;
    buyerType?: "MILK_PLANT" | "MILK_UNION" | "BULK_BUYER" | "INSTITUTIONAL" | undefined;
    defaultCowRate?: number | null | undefined;
    defaultBuffaloRate?: number | null | undefined;
    defaultMixedRate?: number | null | undefined;
    creditLimitAmount?: number | null | undefined;
    paymentTermsDays?: number | null | undefined;
}>;
export declare const BulkBuyerDeactivateSchema: z.ZodObject<{
    isActive: z.ZodDefault<z.ZodBoolean>;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    isActive: boolean;
}, {
    reason: string;
    isActive?: boolean | undefined;
}>;
export declare const BulkBuyerRateAgreementSchema: z.ZodObject<{
    milkCategory: z.ZodEnum<["COW", "BUFFALO", "MIXED"]>;
    agreedRatePerLiter: z.ZodNumber;
    effectiveFrom: z.ZodString;
    effectiveTo: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    agreementReference: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    isActive: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    effectiveFrom: string;
    isActive: boolean;
    agreedRatePerLiter: number;
    notes?: string | null | undefined;
    effectiveTo?: string | null | undefined;
    agreementReference?: string | null | undefined;
}, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    effectiveFrom: string;
    agreedRatePerLiter: number;
    notes?: string | null | undefined;
    effectiveTo?: string | null | undefined;
    isActive?: boolean | undefined;
    agreementReference?: string | null | undefined;
}>;
export declare const BulkDispatchCreateSchema: z.ZodObject<{
    idempotencyKey: z.ZodString;
    centerId: z.ZodOptional<z.ZodString>;
    buyerId: z.ZodString;
    dispatchDate: z.ZodOptional<z.ZodString>;
    dispatchTime: z.ZodOptional<z.ZodString>;
    shift: z.ZodNullable<z.ZodOptional<z.ZodEnum<["MORNING", "EVENING"]>>>;
    milkCategory: z.ZodDefault<z.ZodEnum<["COW", "BUFFALO", "MIXED"]>>;
    dispatchedQuantityLiters: z.ZodEffects<z.ZodNumber, number, number>;
    fatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    snfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    clrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    ratePerLiter: z.ZodOptional<z.ZodNumber>;
    dispatchRateMode: z.ZodOptional<z.ZodEnum<["BUYER_AGREEMENT", "BUYER_DEFAULT", "MANUAL"]>>;
    agreementId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    status: z.ZodOptional<z.ZodEnum<["DRAFT", "DISPATCHED"]>>;
    tankerNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    driverName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    driverPhone: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    sealNumber: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    sourceTankId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    sourceBatchId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    stockBypassReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    milkCategory: "COW" | "BUFFALO" | "MIXED";
    idempotencyKey: string;
    buyerId: string;
    dispatchedQuantityLiters: number;
    shift?: "MORNING" | "EVENING" | null | undefined;
    status?: "DRAFT" | "DISPATCHED" | undefined;
    centerId?: string | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    clrDensity?: number | null | undefined;
    sourceTankId?: string | null | undefined;
    sourceBatchId?: string | null | undefined;
    stockBypassReason?: string | null | undefined;
    dispatchDate?: string | undefined;
    dispatchTime?: string | undefined;
    dispatchRateMode?: "MANUAL" | "BUYER_AGREEMENT" | "BUYER_DEFAULT" | undefined;
    agreementId?: string | null | undefined;
    tankerNumber?: string | null | undefined;
    driverName?: string | null | undefined;
    driverPhone?: string | null | undefined;
    sealNumber?: string | null | undefined;
}, {
    idempotencyKey: string;
    buyerId: string;
    dispatchedQuantityLiters: number;
    shift?: "MORNING" | "EVENING" | null | undefined;
    status?: "DRAFT" | "DISPATCHED" | undefined;
    centerId?: string | undefined;
    milkCategory?: "COW" | "BUFFALO" | "MIXED" | undefined;
    fatPercentage?: number | null | undefined;
    snfPercentage?: number | null | undefined;
    notes?: string | null | undefined;
    ratePerLiter?: number | undefined;
    clrDensity?: number | null | undefined;
    sourceTankId?: string | null | undefined;
    sourceBatchId?: string | null | undefined;
    stockBypassReason?: string | null | undefined;
    dispatchDate?: string | undefined;
    dispatchTime?: string | undefined;
    dispatchRateMode?: "MANUAL" | "BUYER_AGREEMENT" | "BUYER_DEFAULT" | undefined;
    agreementId?: string | null | undefined;
    tankerNumber?: string | null | undefined;
    driverName?: string | null | undefined;
    driverPhone?: string | null | undefined;
    sealNumber?: string | null | undefined;
}>;
export declare const BulkDispatchReceiveSchema: z.ZodObject<{
    acceptedQuantityLiters: z.ZodEffects<z.ZodNumber, number, number>;
    rejectedQuantityLiters: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
    shortageLiters: z.ZodOptional<z.ZodEffects<z.ZodNumber, number, number>>;
    deductionAdjustmentAmount: z.ZodDefault<z.ZodEffects<z.ZodNumber, number, number>>;
    acceptedFatPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    acceptedSnfPercentage: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    acceptedClrDensity: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    rejectionNotes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    acceptedQuantityLiters: number;
    rejectedQuantityLiters: number;
    deductionAdjustmentAmount: number;
    shortageLiters?: number | undefined;
    acceptedFatPercentage?: number | null | undefined;
    acceptedSnfPercentage?: number | null | undefined;
    acceptedClrDensity?: number | null | undefined;
    rejectionNotes?: string | null | undefined;
}, {
    acceptedQuantityLiters: number;
    rejectedQuantityLiters?: number | undefined;
    shortageLiters?: number | undefined;
    deductionAdjustmentAmount?: number | undefined;
    acceptedFatPercentage?: number | null | undefined;
    acceptedSnfPercentage?: number | null | undefined;
    acceptedClrDensity?: number | null | undefined;
    rejectionNotes?: string | null | undefined;
}>;
export declare const BulkDispatchSettlementSchema: z.ZodObject<{
    amount: z.ZodEffects<z.ZodNumber, number, number>;
    paymentChannel: z.ZodDefault<z.ZodEnum<["CASH", "ONLINE", "BANK_TRANSFER", "CHEQUE", "UPI"]>>;
    paymentReference: z.ZodString;
    settlementDate: z.ZodOptional<z.ZodString>;
    notes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    idempotencyKey: string;
    paymentReference: string;
    amount: number;
    paymentChannel: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE";
    notes?: string | null | undefined;
    settlementDate?: string | undefined;
}, {
    idempotencyKey: string;
    paymentReference: string;
    amount: number;
    notes?: string | null | undefined;
    paymentChannel?: "CASH" | "ONLINE" | "BANK_TRANSFER" | "UPI" | "CHEQUE" | undefined;
    settlementDate?: string | undefined;
}>;
export declare const BulkDispatchCancelSchema: z.ZodObject<{
    reason: z.ZodString;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey?: string | undefined;
}, {
    reason: string;
    idempotencyKey?: string | undefined;
}>;
export declare const BulkDispatchSettlementReverseSchema: z.ZodObject<{
    reason: z.ZodString;
    idempotencyKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey: string;
}, {
    reason: string;
    idempotencyKey: string;
}>;
export declare const BonusPeriodCreateSchema: z.ZodEffects<z.ZodObject<{
    periodCode: z.ZodOptional<z.ZodString>;
    name: z.ZodString;
    periodType: z.ZodDefault<z.ZodEnum<["ANNUAL", "HALF_YEARLY", "QUARTERLY", "CUSTOM"]>>;
    financialYear: z.ZodString;
    startDate: z.ZodString;
    endDate: z.ZodString;
}, "strip", z.ZodTypeAny, {
    name: string;
    startDate: string;
    endDate: string;
    periodType: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM";
    financialYear: string;
    periodCode?: string | undefined;
}, {
    name: string;
    startDate: string;
    endDate: string;
    financialYear: string;
    periodCode?: string | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
}>, {
    name: string;
    startDate: string;
    endDate: string;
    periodType: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM";
    financialYear: string;
    periodCode?: string | undefined;
}, {
    name: string;
    startDate: string;
    endDate: string;
    financialYear: string;
    periodCode?: string | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
}>;
export declare const BonusPeriodCloseSchema: z.ZodObject<{
    closureNotes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    idempotencyKey?: string | undefined;
    closureNotes?: string | null | undefined;
}, {
    idempotencyKey?: string | undefined;
    closureNotes?: string | null | undefined;
}>;
export declare const BonusPeriodReopenSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const BonusEligibilityRuleSchema: z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    milkCategory: z.ZodDefault<z.ZodEnum<["ALL", "COW", "BUFFALO"]>>;
    minCollectionLiters: z.ZodDefault<z.ZodNumber>;
    minActiveDays: z.ZodDefault<z.ZodNumber>;
    minCollectionCount: z.ZodDefault<z.ZodNumber>;
    minAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    minAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    fixedAmount: z.ZodDefault<z.ZodNumber>;
    ratePerLiter: z.ZodDefault<z.ZodNumber>;
    qualityBonusPerLiter: z.ZodDefault<z.ZodNumber>;
    bonusPercentage: z.ZodDefault<z.ZodNumber>;
    isActive: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    milkCategory: "COW" | "BUFFALO" | "ALL";
    ratePerLiter: number;
    isActive: boolean;
    minCollectionLiters: number;
    minActiveDays: number;
    minCollectionCount: number;
    fixedAmount: number;
    qualityBonusPerLiter: number;
    bonusPercentage: number;
    centerId?: string | null | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
}, {
    centerId?: string | null | undefined;
    milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
    ratePerLiter?: number | undefined;
    isActive?: boolean | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    fixedAmount?: number | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
}>;
export declare const BonusSchemeCreateSchema: z.ZodEffects<z.ZodObject<{
    periodId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    name: z.ZodString;
    schemeType: z.ZodDefault<z.ZodEnum<["ANNUAL_BONUS", "INCENTIVE", "FESTIVAL_BONUS", "QUALITY_INCENTIVE"]>>;
    periodType: z.ZodDefault<z.ZodEnum<["ANNUAL", "HALF_YEARLY", "QUARTERLY", "CUSTOM"]>>;
    description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    financialYear: z.ZodString;
    startDate: z.ZodString;
    endDate: z.ZodString;
    milkCategoryFilter: z.ZodDefault<z.ZodEnum<["ALL", "COW", "BUFFALO"]>>;
    calculationModel: z.ZodEnum<["FIXED_AMOUNT", "PER_LITER", "QUALITY_BASED", "HYBRID"]>;
    ledgerTransactionType: z.ZodDefault<z.ZodEnum<["CUSTOMER_INCENTIVE_CREDIT", "ANNUAL_BONUS_CREDIT"]>>;
    fixedAmountPerFarmer: z.ZodDefault<z.ZodNumber>;
    ratePerLiter: z.ZodDefault<z.ZodNumber>;
    minAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    minAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    qualityBonusPerLiter: z.ZodDefault<z.ZodNumber>;
    bonusPercentage: z.ZodDefault<z.ZodNumber>;
    maxBonusPerFarmer: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    minCollectionLiters: z.ZodDefault<z.ZodNumber>;
    minActiveDays: z.ZodDefault<z.ZodNumber>;
    minCollectionCount: z.ZodDefault<z.ZodNumber>;
    qualityGateMode: z.ZodOptional<z.ZodEnum<["COMPONENT_ONLY", "FULL_SCHEME_GATE"]>>;
    missingMeasurementPolicy: z.ZodDefault<z.ZodEnum<["REJECT_IF_REQUIRED", "REQUIRE_ALL_MEASUREMENTS"]>>;
    cowRatePerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloRatePerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    cowQualityBonusPerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloQualityBonusPerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    cowMinAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloMinAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    cowMinAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloMinAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    eligibilityRules: z.ZodOptional<z.ZodArray<z.ZodObject<{
        centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        milkCategory: z.ZodDefault<z.ZodEnum<["ALL", "COW", "BUFFALO"]>>;
        minCollectionLiters: z.ZodDefault<z.ZodNumber>;
        minActiveDays: z.ZodDefault<z.ZodNumber>;
        minCollectionCount: z.ZodDefault<z.ZodNumber>;
        minAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        minAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        fixedAmount: z.ZodDefault<z.ZodNumber>;
        ratePerLiter: z.ZodDefault<z.ZodNumber>;
        qualityBonusPerLiter: z.ZodDefault<z.ZodNumber>;
        bonusPercentage: z.ZodDefault<z.ZodNumber>;
        isActive: z.ZodDefault<z.ZodBoolean>;
    }, "strip", z.ZodTypeAny, {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }, {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }>, "many">>;
    autoCalculate: z.ZodDefault<z.ZodBoolean>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    name: string;
    startDate: string;
    endDate: string;
    ratePerLiter: number;
    periodType: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM";
    financialYear: string;
    minCollectionLiters: number;
    minActiveDays: number;
    minCollectionCount: number;
    qualityBonusPerLiter: number;
    bonusPercentage: number;
    schemeType: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE";
    milkCategoryFilter: "COW" | "BUFFALO" | "ALL";
    calculationModel: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID";
    ledgerTransactionType: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT";
    fixedAmountPerFarmer: number;
    missingMeasurementPolicy: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS";
    autoCalculate: boolean;
    centerId?: string | null | undefined;
    idempotencyKey?: string | undefined;
    description?: string | null | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    periodId?: string | null | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }[] | undefined;
}, {
    name: string;
    startDate: string;
    endDate: string;
    financialYear: string;
    calculationModel: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID";
    centerId?: string | null | undefined;
    idempotencyKey?: string | undefined;
    description?: string | null | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }[] | undefined;
    autoCalculate?: boolean | undefined;
}>, {
    name: string;
    startDate: string;
    endDate: string;
    ratePerLiter: number;
    periodType: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM";
    financialYear: string;
    minCollectionLiters: number;
    minActiveDays: number;
    minCollectionCount: number;
    qualityBonusPerLiter: number;
    bonusPercentage: number;
    schemeType: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE";
    milkCategoryFilter: "COW" | "BUFFALO" | "ALL";
    calculationModel: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID";
    ledgerTransactionType: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT";
    fixedAmountPerFarmer: number;
    missingMeasurementPolicy: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS";
    autoCalculate: boolean;
    centerId?: string | null | undefined;
    idempotencyKey?: string | undefined;
    description?: string | null | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    periodId?: string | null | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }[] | undefined;
}, {
    name: string;
    startDate: string;
    endDate: string;
    financialYear: string;
    calculationModel: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID";
    centerId?: string | null | undefined;
    idempotencyKey?: string | undefined;
    description?: string | null | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }[] | undefined;
    autoCalculate?: boolean | undefined;
}>;
export declare const BonusSchemeUpdateSchema: z.ZodEffects<z.ZodEffects<z.ZodObject<{
    periodId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    name: z.ZodOptional<z.ZodString>;
    schemeType: z.ZodOptional<z.ZodEnum<["ANNUAL_BONUS", "INCENTIVE", "FESTIVAL_BONUS", "QUALITY_INCENTIVE"]>>;
    periodType: z.ZodOptional<z.ZodEnum<["ANNUAL", "HALF_YEARLY", "QUARTERLY", "CUSTOM"]>>;
    description: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    financialYear: z.ZodOptional<z.ZodString>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    milkCategoryFilter: z.ZodOptional<z.ZodEnum<["ALL", "COW", "BUFFALO"]>>;
    calculationModel: z.ZodOptional<z.ZodEnum<["FIXED_AMOUNT", "PER_LITER", "QUALITY_BASED", "HYBRID"]>>;
    ledgerTransactionType: z.ZodOptional<z.ZodEnum<["CUSTOMER_INCENTIVE_CREDIT", "ANNUAL_BONUS_CREDIT"]>>;
    fixedAmountPerFarmer: z.ZodOptional<z.ZodNumber>;
    ratePerLiter: z.ZodOptional<z.ZodNumber>;
    minAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    minAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    qualityBonusPerLiter: z.ZodOptional<z.ZodNumber>;
    bonusPercentage: z.ZodOptional<z.ZodNumber>;
    maxBonusPerFarmer: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    minCollectionLiters: z.ZodOptional<z.ZodNumber>;
    minActiveDays: z.ZodOptional<z.ZodNumber>;
    minCollectionCount: z.ZodOptional<z.ZodNumber>;
    qualityGateMode: z.ZodOptional<z.ZodEnum<["COMPONENT_ONLY", "FULL_SCHEME_GATE"]>>;
    missingMeasurementPolicy: z.ZodOptional<z.ZodEnum<["REJECT_IF_REQUIRED", "REQUIRE_ALL_MEASUREMENTS"]>>;
    cowRatePerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloRatePerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    cowQualityBonusPerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloQualityBonusPerLiter: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    cowMinAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloMinAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    cowMinAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    buffaloMinAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
    eligibilityRules: z.ZodOptional<z.ZodArray<z.ZodObject<{
        centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        milkCategory: z.ZodDefault<z.ZodEnum<["ALL", "COW", "BUFFALO"]>>;
        minCollectionLiters: z.ZodDefault<z.ZodNumber>;
        minActiveDays: z.ZodDefault<z.ZodNumber>;
        minCollectionCount: z.ZodDefault<z.ZodNumber>;
        minAvgFat: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        minAvgSnf: z.ZodNullable<z.ZodOptional<z.ZodNumber>>;
        fixedAmount: z.ZodDefault<z.ZodNumber>;
        ratePerLiter: z.ZodDefault<z.ZodNumber>;
        qualityBonusPerLiter: z.ZodDefault<z.ZodNumber>;
        bonusPercentage: z.ZodDefault<z.ZodNumber>;
        isActive: z.ZodDefault<z.ZodBoolean>;
    }, "strip", z.ZodTypeAny, {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }, {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }>, "many">>;
    recalculate: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    recalculate: boolean;
    centerId?: string | null | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    financialYear?: string | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    calculationModel?: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }[] | undefined;
}, {
    centerId?: string | null | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    financialYear?: string | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    calculationModel?: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }[] | undefined;
    recalculate?: boolean | undefined;
}>, {
    recalculate: boolean;
    centerId?: string | null | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    financialYear?: string | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    calculationModel?: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }[] | undefined;
}, {
    centerId?: string | null | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    financialYear?: string | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    calculationModel?: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }[] | undefined;
    recalculate?: boolean | undefined;
}>, {
    recalculate: boolean;
    centerId?: string | null | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    financialYear?: string | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    calculationModel?: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        milkCategory: "COW" | "BUFFALO" | "ALL";
        ratePerLiter: number;
        isActive: boolean;
        minCollectionLiters: number;
        minActiveDays: number;
        minCollectionCount: number;
        fixedAmount: number;
        qualityBonusPerLiter: number;
        bonusPercentage: number;
        centerId?: string | null | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
    }[] | undefined;
}, {
    centerId?: string | null | undefined;
    name?: string | undefined;
    description?: string | null | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
    ratePerLiter?: number | undefined;
    periodType?: "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "CUSTOM" | undefined;
    financialYear?: string | undefined;
    minCollectionLiters?: number | undefined;
    minActiveDays?: number | undefined;
    minCollectionCount?: number | undefined;
    minAvgFat?: number | null | undefined;
    minAvgSnf?: number | null | undefined;
    qualityBonusPerLiter?: number | undefined;
    bonusPercentage?: number | undefined;
    periodId?: string | null | undefined;
    schemeType?: "ANNUAL_BONUS" | "INCENTIVE" | "FESTIVAL_BONUS" | "QUALITY_INCENTIVE" | undefined;
    milkCategoryFilter?: "COW" | "BUFFALO" | "ALL" | undefined;
    calculationModel?: "PER_LITER" | "FIXED_AMOUNT" | "QUALITY_BASED" | "HYBRID" | undefined;
    ledgerTransactionType?: "CUSTOMER_INCENTIVE_CREDIT" | "ANNUAL_BONUS_CREDIT" | undefined;
    fixedAmountPerFarmer?: number | undefined;
    maxBonusPerFarmer?: number | null | undefined;
    qualityGateMode?: "COMPONENT_ONLY" | "FULL_SCHEME_GATE" | undefined;
    missingMeasurementPolicy?: "REJECT_IF_REQUIRED" | "REQUIRE_ALL_MEASUREMENTS" | undefined;
    cowRatePerLiter?: number | null | undefined;
    buffaloRatePerLiter?: number | null | undefined;
    cowQualityBonusPerLiter?: number | null | undefined;
    buffaloQualityBonusPerLiter?: number | null | undefined;
    cowMinAvgFat?: number | null | undefined;
    buffaloMinAvgFat?: number | null | undefined;
    cowMinAvgSnf?: number | null | undefined;
    buffaloMinAvgSnf?: number | null | undefined;
    eligibilityRules?: {
        centerId?: string | null | undefined;
        milkCategory?: "COW" | "BUFFALO" | "ALL" | undefined;
        ratePerLiter?: number | undefined;
        isActive?: boolean | undefined;
        minCollectionLiters?: number | undefined;
        minActiveDays?: number | undefined;
        minCollectionCount?: number | undefined;
        minAvgFat?: number | null | undefined;
        minAvgSnf?: number | null | undefined;
        fixedAmount?: number | undefined;
        qualityBonusPerLiter?: number | undefined;
        bonusPercentage?: number | undefined;
    }[] | undefined;
    recalculate?: boolean | undefined;
}>;
export declare const BonusAllocationAdjustSchema: z.ZodObject<{
    adjustedAmount: z.ZodNumber;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    adjustedAmount: number;
}, {
    reason: string;
    adjustedAmount: number;
}>;
export declare const BonusReviewSchema: z.ZodObject<{
    reviewNotes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    reviewNotes?: string | null | undefined;
}, {
    reviewNotes?: string | null | undefined;
}>;
export declare const BonusApproveSchema: z.ZodObject<{
    approvalNotes: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    makerCheckerOverrideReason: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    approvalNotes?: string | null | undefined;
    makerCheckerOverrideReason?: string | null | undefined;
}, {
    approvalNotes?: string | null | undefined;
    makerCheckerOverrideReason?: string | null | undefined;
}>;
export declare const BonusRejectSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const BonusCancelSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const BonusPostSchema: z.ZodObject<{
    idempotencyKey: z.ZodOptional<z.ZodString>;
    retryFailedOnly: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    retryFailedOnly: boolean;
    idempotencyKey?: string | undefined;
}, {
    idempotencyKey?: string | undefined;
    retryFailedOnly?: boolean | undefined;
}>;
export declare const BonusReverseSchema: z.ZodObject<{
    reason: z.ZodString;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    reason: string;
    idempotencyKey?: string | undefined;
}, {
    reason: string;
    idempotencyKey?: string | undefined;
}>;
export declare const SupportCategoryEnum: z.ZodEnum<["COLLECTION_HARDWARE", "BILLING_PAYMENTS", "ADVANCES_LEDGER", "FEED_INVENTORY", "ACCOUNT_ACCESS", "SYNC_OFFLINE", "QUALITY_TESTING", "BONUS_INCENTIVES", "MOBILE_APP", "GENERAL"]>;
export declare const SupportPriorityEnum: z.ZodEnum<["LOW", "MEDIUM", "HIGH", "CRITICAL"]>;
export declare const SupportStatusEnum: z.ZodEnum<["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "AWAITING_CUSTOMER", "ESCALATED", "RESOLVED", "REJECTED", "CLOSED"]>;
export declare const SupportTicketCreateSchema: z.ZodObject<{
    centerId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    category: z.ZodEnum<["COLLECTION_HARDWARE", "BILLING_PAYMENTS", "ADVANCES_LEDGER", "FEED_INVENTORY", "ACCOUNT_ACCESS", "SYNC_OFFLINE", "QUALITY_TESTING", "BONUS_INCENTIVES", "MOBILE_APP", "GENERAL"]>;
    subcategory: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    priority: z.ZodDefault<z.ZodEnum<["LOW", "MEDIUM", "HIGH", "CRITICAL"]>>;
    subject: z.ZodString;
    description: z.ZodString;
    attachmentNames: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
}, "strip", z.ZodTypeAny, {
    description: string;
    category: "GENERAL" | "COLLECTION_HARDWARE" | "BILLING_PAYMENTS" | "ADVANCES_LEDGER" | "FEED_INVENTORY" | "ACCOUNT_ACCESS" | "SYNC_OFFLINE" | "QUALITY_TESTING" | "BONUS_INCENTIVES" | "MOBILE_APP";
    priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    subject: string;
    attachmentNames: string[];
    centerId?: string | null | undefined;
    subcategory?: string | null | undefined;
}, {
    description: string;
    category: "GENERAL" | "COLLECTION_HARDWARE" | "BILLING_PAYMENTS" | "ADVANCES_LEDGER" | "FEED_INVENTORY" | "ACCOUNT_ACCESS" | "SYNC_OFFLINE" | "QUALITY_TESTING" | "BONUS_INCENTIVES" | "MOBILE_APP";
    subject: string;
    centerId?: string | null | undefined;
    subcategory?: string | null | undefined;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | undefined;
    attachmentNames?: string[] | undefined;
}>;
export declare const SupportTicketReplySchema: z.ZodObject<{
    message: z.ZodString;
    isInternalNote: z.ZodOptional<z.ZodBoolean>;
    isInternal: z.ZodOptional<z.ZodBoolean>;
    visibilityScope: z.ZodOptional<z.ZodEnum<["PUBLIC", "INTERNAL_DAIRY", "PLATFORM_SHARED"]>>;
    attachmentNames: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
}, "strip", z.ZodTypeAny, {
    message: string;
    attachmentNames: string[];
    isInternalNote?: boolean | undefined;
    isInternal?: boolean | undefined;
    visibilityScope?: "PUBLIC" | "INTERNAL_DAIRY" | "PLATFORM_SHARED" | undefined;
}, {
    message: string;
    attachmentNames?: string[] | undefined;
    isInternalNote?: boolean | undefined;
    isInternal?: boolean | undefined;
    visibilityScope?: "PUBLIC" | "INTERNAL_DAIRY" | "PLATFORM_SHARED" | undefined;
}>;
export declare const SupportTicketWorkflowSchema: z.ZodObject<{
    status: z.ZodOptional<z.ZodEnum<["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "AWAITING_CUSTOMER", "ESCALATED", "RESOLVED", "REJECTED", "CLOSED"]>>;
    priority: z.ZodOptional<z.ZodEnum<["LOW", "MEDIUM", "HIGH", "CRITICAL"]>>;
    assignedToUserId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    assignedToName: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    escalate: z.ZodOptional<z.ZodBoolean>;
    escalationTarget: z.ZodOptional<z.ZodEnum<["NONE", "INTERNAL", "PLATFORM"]>>;
    escalationReason: z.ZodOptional<z.ZodString>;
    resolutionSummary: z.ZodOptional<z.ZodString>;
    reason: z.ZodOptional<z.ZodString>;
    duplicateOfTicketId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    status?: "REJECTED" | "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "WAITING_FOR_CUSTOMER" | "AWAITING_CUSTOMER" | "ESCALATED" | "RESOLVED" | "CLOSED" | undefined;
    reason?: string | undefined;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | undefined;
    assignedToUserId?: string | null | undefined;
    assignedToName?: string | null | undefined;
    escalate?: boolean | undefined;
    escalationTarget?: "NONE" | "INTERNAL" | "PLATFORM" | undefined;
    escalationReason?: string | undefined;
    resolutionSummary?: string | undefined;
    duplicateOfTicketId?: string | null | undefined;
}, {
    status?: "REJECTED" | "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "WAITING_FOR_CUSTOMER" | "AWAITING_CUSTOMER" | "ESCALATED" | "RESOLVED" | "CLOSED" | undefined;
    reason?: string | undefined;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | undefined;
    assignedToUserId?: string | null | undefined;
    assignedToName?: string | null | undefined;
    escalate?: boolean | undefined;
    escalationTarget?: "NONE" | "INTERNAL" | "PLATFORM" | undefined;
    escalationReason?: string | undefined;
    resolutionSummary?: string | undefined;
    duplicateOfTicketId?: string | null | undefined;
}>;
export declare const SupportTicketReopenSchema: z.ZodObject<{
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
}, {
    reason: string;
}>;
export declare const SupportTicketCloseSchema: z.ZodObject<{
    reason: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    reason?: string | undefined;
}, {
    reason?: string | undefined;
}>;
export declare const SupportTicketAttachmentUploadSchema: z.ZodObject<{
    commentId: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    filename: z.ZodString;
    mimeType: z.ZodString;
    contentBase64: z.ZodString;
    isInternalOnly: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    filename: string;
    mimeType: string;
    contentBase64: string;
    isInternalOnly: boolean;
    commentId?: string | null | undefined;
}, {
    filename: string;
    mimeType: string;
    contentBase64: string;
    commentId?: string | null | undefined;
    isInternalOnly?: boolean | undefined;
}>;
export declare const SupportSlaUpdateSchema: z.ZodObject<{
    priority: z.ZodEnum<["LOW", "MEDIUM", "HIGH", "CRITICAL"]>;
    firstResponseMinutes: z.ZodNumber;
    resolutionMinutes: z.ZodNumber;
    escalationMinutes: z.ZodNumber;
    autoEscalateEnabled: z.ZodOptional<z.ZodBoolean>;
    warningThresholdPercent: z.ZodOptional<z.ZodNumber>;
    pauseOnWaitingCustomer: z.ZodOptional<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    firstResponseMinutes: number;
    resolutionMinutes: number;
    escalationMinutes: number;
    autoEscalateEnabled?: boolean | undefined;
    warningThresholdPercent?: number | undefined;
    pauseOnWaitingCustomer?: boolean | undefined;
}, {
    priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    firstResponseMinutes: number;
    resolutionMinutes: number;
    escalationMinutes: number;
    autoEscalateEnabled?: boolean | undefined;
    warningThresholdPercent?: number | undefined;
    pauseOnWaitingCustomer?: boolean | undefined;
}>;
export declare const SupportKbCreateSchema: z.ZodObject<{
    category: z.ZodDefault<z.ZodString>;
    subcategory: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    title: z.ZodString;
    titleMr: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    body: z.ZodString;
    bodyMr: z.ZodNullable<z.ZodOptional<z.ZodString>>;
    tags: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
}, "strip", z.ZodTypeAny, {
    category: string;
    title: string;
    body: string;
    tags: string[];
    subcategory?: string | null | undefined;
    titleMr?: string | null | undefined;
    bodyMr?: string | null | undefined;
}, {
    title: string;
    body: string;
    category?: string | undefined;
    subcategory?: string | null | undefined;
    titleMr?: string | null | undefined;
    bodyMr?: string | null | undefined;
    tags?: string[] | undefined;
}>;
export declare const PlatformSupportReplySchema: z.ZodObject<{
    message: z.ZodString;
    shareWithDairyOnly: z.ZodDefault<z.ZodBoolean>;
    requestAdditionalInfo: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    message: string;
    shareWithDairyOnly: boolean;
    requestAdditionalInfo: boolean;
}, {
    message: string;
    shareWithDairyOnly?: boolean | undefined;
    requestAdditionalInfo?: boolean | undefined;
}>;
export declare const PlatformSupportEscalateSchema: z.ZodObject<{
    platformTeam: z.ZodEnum<["L1_SUPPORT", "L2_HARDWARE", "L2_BILLING_SYNC", "L3_ENGINEERING"]>;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    reason: string;
    platformTeam: "L1_SUPPORT" | "L2_HARDWARE" | "L2_BILLING_SYNC" | "L3_ENGINEERING";
}, {
    reason: string;
    platformTeam: "L1_SUPPORT" | "L2_HARDWARE" | "L2_BILLING_SYNC" | "L3_ENGINEERING";
}>;
export declare const PlatformSupportResolveSchema: z.ZodObject<{
    resolutionNote: z.ZodString;
}, "strip", z.ZodTypeAny, {
    resolutionNote: string;
}, {
    resolutionNote: string;
}>;
//# sourceMappingURL=index.d.ts.map
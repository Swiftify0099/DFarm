import { IBiometricEncryptor, ICustomerMembershipRepository, ICustomerRepository } from '../../ports/index.js';
import { MilkCategory } from '../../../domain/entities/Customer.js';
export interface ReconcileProvisionalCustomerCommand {
    provisionalClientUuid: string;
    idempotencyKey: string;
    organizationId: string;
    centerId: string;
    fullName: string;
    mobileNumber: string;
    village?: string;
    permittedCategories: MilkCategory[];
    preferredCategory?: MilkCategory;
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
    actorId?: string;
}
export type ReconciliationOutcomeStatus = 'RECONCILED_EXISTING' | 'CREATED_NEW' | 'PENDING_APPROVAL' | 'CONFLICT_REVIEW_REQUIRED';
export interface ReconcileProvisionalCustomerOutcome {
    id: string;
    provisionalClientUuid: string;
    idempotencyKey: string;
    reconciliationStatus: ReconciliationOutcomeStatus;
    approvalStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
    biometricEnrolled?: boolean;
    bankDetailsSaved?: boolean;
    resolvedCustomerId: string | null;
    conflictReason: string | null;
    idempotentReplay: boolean;
    customer: Record<string, unknown> | null;
    reconciledAt: string | null;
}
export declare class ReconcileProvisionalCustomerUseCase {
    private readonly customerRepo;
    private readonly encryptor;
    private readonly membershipRepo;
    constructor(customerRepo: ICustomerRepository, encryptor: IBiometricEncryptor, membershipRepo?: ICustomerMembershipRepository);
    execute(cmd: ReconcileProvisionalCustomerCommand): Promise<ReconcileProvisionalCustomerOutcome>;
}
//# sourceMappingURL=ReconcileProvisionalCustomerUseCase.d.ts.map
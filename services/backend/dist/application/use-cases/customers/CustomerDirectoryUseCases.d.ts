import { ICustomerRepository, ICustomerMembershipRepository } from '../../ports/index.js';
import { MilkCategory } from '../../../domain/entities/Customer.js';
export declare class GetCustomersUseCase {
    private readonly customerRepo;
    constructor(customerRepo: ICustomerRepository);
    execute(params: {
        organizationId: string;
        centerId?: string;
        search?: string;
        category?: MilkCategory;
        limit?: number;
        offset?: number;
        includeSoftDeleted?: boolean;
    }): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }[]>;
}
export declare class GetCustomerByIdUseCase {
    private readonly customerRepo;
    constructor(customerRepo: ICustomerRepository);
    execute(id: string, organizationId?: string, includeDeleted?: boolean): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
export declare class LookupRfidCustomerUseCase {
    private readonly customerRepo;
    constructor(customerRepo: ICustomerRepository);
    execute(rawCardUid: string, organizationId?: string): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
export interface RegisterCustomerDTO {
    fullName: string;
    mobileNumber: string;
    organizationId: string;
    centerId: string;
    village?: string;
    categories?: MilkCategory[];
    bankDetails?: {
        accountNumber: string;
        ifscCode: string;
        bankName: string;
        accountHolderName: string;
    };
    actorId?: string;
}
export declare class RegisterCustomerUseCase {
    private readonly customerRepo;
    private readonly membershipRepo;
    constructor(customerRepo: ICustomerRepository, membershipRepo?: ICustomerMembershipRepository);
    execute(dto: RegisterCustomerDTO): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
export declare class GetCustomerStatusUseCase {
    private readonly customerRepo;
    constructor(customerRepo: ICustomerRepository);
    execute(id: string, organizationId?: string): Promise<{
        id: string;
        organizationId: string;
        fullName: string;
        farmerCode: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        rejectionReason: string | undefined;
        bankDetails: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        } | undefined;
        permittedCategories: MilkCategory[];
    }>;
}
export declare class GetPendingCustomerRegistrationsUseCase {
    private readonly customerRepo;
    constructor(customerRepo: ICustomerRepository);
    execute(organizationId?: string, scopeOptions?: {
        centerId?: string;
        centerIds?: string[];
    }): Promise<{
        id: string;
        dairyId: string;
        organizationId: string;
        centerId: string;
        candidateName: string;
        fullName: string;
        mobileNumber: string;
        maskedMobile: string;
        submittedAt: any;
        createdAt: any;
        address: any;
        village: string | null;
        preferredCategory: MilkCategory;
        permittedCategories: MilkCategory[];
        bankDetails: {
            accountNumber: string;
            accountNumberMask: string | null;
            bankName: string | null;
            ifscCode: string | null;
            accountHolderName: string | null;
        } | undefined;
        faceCapture: {
            templateVersion: string | null;
            modelVersion: string | null;
            consentTimestamp: string | null;
            consentAgreed: boolean;
            enrollmentStatus: string;
            qualityScore: number | null;
            captureDevice: string | null;
        } | null;
        status: "PENDING";
        registrationStatus: "PENDING_APPROVAL";
        rejectionReason: string | undefined;
    }[]>;
}
export declare class ApproveCustomerRegistrationUseCase {
    private readonly customerRepo;
    private readonly membershipRepo;
    constructor(customerRepo: ICustomerRepository, membershipRepo?: ICustomerMembershipRepository);
    execute(customerId: string, operatorName: string, customCode?: string, organizationId?: string, actorId?: string): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
export declare class RejectCustomerRegistrationUseCase {
    private readonly customerRepo;
    private readonly membershipRepo;
    constructor(customerRepo: ICustomerRepository, membershipRepo?: ICustomerMembershipRepository);
    execute(customerId: string, reason: string, operatorName: string, organizationId?: string, actorId?: string): Promise<{
        id: string;
        fullName: string;
        status: string;
        registrationStatus: string;
        rejectionReason: string;
        reviewedBy: string;
        reviewedAt: string;
    }>;
}
export declare class SuspendCustomerUseCase {
    private readonly customerRepo;
    private readonly membershipRepo;
    constructor(customerRepo: ICustomerRepository, membershipRepo?: ICustomerMembershipRepository);
    execute(customerId: string, reason: string, operatorName: string, organizationId?: string, actorId?: string): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
export declare class ReactivateCustomerUseCase {
    private readonly customerRepo;
    private readonly membershipRepo;
    constructor(customerRepo: ICustomerRepository, membershipRepo?: ICustomerMembershipRepository);
    execute(customerId: string, operatorName: string, organizationId?: string, actorId?: string): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
export declare class UpdateCustomerProfileUseCase {
    private readonly customerRepo;
    constructor(customerRepo: ICustomerRepository);
    execute(customerId: string, updates: {
        fullName?: string;
        village?: string;
        permittedCategories?: MilkCategory[];
        mobileNumber?: string;
    }, organizationId?: string, actorId?: string): Promise<{
        customerCode: string;
        isSoftDeleted: boolean;
        faceEnrollmentStatus: string;
        id: string;
        organizationId: string;
        centerId: string;
        farmerCode: string;
        fullName: string;
        mobileNumber: string;
        status: import("../../../domain/entities/Customer.js").CustomerStatus;
        registrationStatus: import("../../../domain/entities/Customer.js").CustomerRegistrationStatus;
        permittedCategories: MilkCategory[];
        village?: string;
        rfidCardUid?: string | null;
        faceTemplateEnrolled?: boolean;
        globalCustomerId?: string;
        balanceDue?: number;
        lastDelivery?: {
            date: string;
            shift: "MORNING" | "EVENING";
            liters: number;
        } | null;
        bankDetails?: {
            bankName?: string;
            accountNumber?: string;
            accountNumberMask?: string;
            ifscCode?: string;
            accountHolderName?: string;
        };
        isDeleted?: boolean;
        deletionReason?: string;
        rejectionReason?: string;
        createdAt?: string;
        updatedAt?: string;
    }>;
}
//# sourceMappingURL=CustomerDirectoryUseCases.d.ts.map
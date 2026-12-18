import { ICustomerMembershipRepository, ITokenService, ICustomerRepository } from '../../ports/index.js';
import { type MobileDeviceSlot } from '../../services/PersonalDeviceService.js';
export interface SelectDairyMembershipParams {
    globalCustomerId?: string;
    dairyId: string;
    phone?: string;
    tenantCustomerId?: string;
    personId?: string;
    mobileDeviceId?: string;
    mobileDeviceSlot?: MobileDeviceSlot;
    mobileSessionVersion?: number;
}
export declare class SelectDairyMembershipUseCase {
    private readonly membershipRepo;
    private readonly tokenService;
    private readonly customerRepo?;
    constructor(membershipRepo: ICustomerMembershipRepository, tokenService: ITokenService, customerRepo?: ICustomerRepository | undefined);
    execute(params: SelectDairyMembershipParams): Promise<{
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
        selectedDairy: {
            dairyId: string;
            dairyName: string | null;
            dairyCode?: string | null;
            farmerCode?: string | null;
            tenantCustomerId: string;
            membershipStatus: string;
            centerId?: string | null;
            centerName?: string | null;
            permissions?: string[];
        };
        permissions?: string[];
        user: {
            id: string;
            globalCustomerId?: string;
            selectedDairyId: string;
            status: string;
            actorType?: 'CUSTOMER';
            role?: 'FARMER_CUSTOMER';
            permissions?: string[];
            farmerCode?: string | null;
            customerProfile: {
                name: string;
                dairyName: string | null;
                village?: string;
            };
        };
    }>;
}
//# sourceMappingURL=SelectDairyMembershipUseCase.d.ts.map
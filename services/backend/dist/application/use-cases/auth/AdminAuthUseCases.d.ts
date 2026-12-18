import { IOtpService, ITokenService } from '../../ports/index.js';
import { type AdminAuthScope } from '../../../infrastructure/otp/DoveOtpService.js';
export interface ResolvedAdminRecord {
    id: string;
    fullName: string;
    organizationId: string | null;
    centerId: string | null;
    centerName: string | null;
    centerCode: string | null;
    centerIds: string[];
    role: string;
    orgName: string | null;
    orgCode: string | null;
}
export declare function loadActiveStaffCenters(userId: string, organizationId?: string | null): Promise<{
    centerIds: string[];
    primaryCenterId: string | null;
    primaryCenterName: string | null;
    primaryCenterCode: string | null;
}>;
export declare function resolveActiveAdminByPhone(e164Phone: string, authScope?: AdminAuthScope): Promise<ResolvedAdminRecord>;
export declare class RequestAdminOtpUseCase {
    private readonly otpService;
    private readonly defaultAuthScope;
    constructor(otpService: IOtpService, defaultAuthScope?: AdminAuthScope);
    execute(rawPhone: string, ipAddress?: string, authScope?: AdminAuthScope): Promise<{
        success: boolean;
        message: string;
        previewOtp?: string;
    }>;
}
export declare class VerifyAdminOtpUseCase {
    private readonly otpService;
    private readonly tokenService;
    private readonly defaultAuthScope;
    constructor(otpService: IOtpService, tokenService: ITokenService, defaultAuthScope?: AdminAuthScope);
    execute(rawPhone: string, otp: string, authScope?: AdminAuthScope): Promise<{
        token: string;
        refreshToken: string;
        expiresIn: number;
        serverTime?: string;
        timezone?: string;
        businessDate?: string;
        shift?: string | null;
        isCollectionOpen?: boolean;
        nextWindowLabel?: string;
        amcEntitlement?: any;
        user: {
            id: string;
            phone: string;
            role: string;
            actorType: string;
            name?: string;
            fullName?: string;
            isPrimaryAdmin?: boolean;
            permissions?: string[];
            dairyId?: string;
            dairyName?: string;
            dairyCode?: string;
            centerId?: string;
            centerName?: string;
            centerCode?: string;
            centerIds?: string[];
        };
    }>;
}
//# sourceMappingURL=AdminAuthUseCases.d.ts.map
import { IOtpService, ITokenService } from '../../ports/index.js';
export declare const AUTHORIZED_OPERATOR_ROLES: Set<string>;
export declare class RequestOperatorOtpUseCase {
    private readonly otpService;
    constructor(otpService: IOtpService);
    execute(rawPhone: string): Promise<{
        success: boolean;
        message: string;
        previewOtp?: string;
    }>;
}
export declare class VerifyOperatorOtpUseCase {
    private readonly otpService;
    private readonly tokenService;
    constructor(otpService: IOtpService, tokenService: ITokenService);
    execute(rawPhone: string, otp: string, deviceIdentifier?: string, deviceProofParams?: {
        deviceToken?: string;
        challenge?: string;
        deviceProof?: string;
        requireDeviceAuth?: boolean;
    }): Promise<{
        token: string;
        refreshToken?: string;
        serverTime?: string;
        timezone?: string;
        businessDate?: string;
        shift?: string | null;
        isCollectionOpen?: boolean;
        nextWindowLabel?: string;
        amcEntitlement?: any;
        operator: {
            id: string;
            fullName: string;
            mobileNumber: string;
            role: string;
            permissions?: string[];
            dairyId: string;
            dairyName?: string | null;
            dairyCode?: string | null;
            centerId: string;
            centerName?: string;
            centerCode?: string;
            deviceId?: string;
        };
    }>;
}
//# sourceMappingURL=OperatorAuthUseCases.d.ts.map
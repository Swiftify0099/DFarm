import { IOtpService, type OtpPurpose } from '../../application/ports/index.js';
export declare class MemoryOrDevOtpService implements IOtpService {
    private readonly delegate;
    constructor();
    sendOtp(mobileNumber: string, purpose?: OtpPurpose, ipAddress?: string): Promise<{
        success: boolean;
        message: string;
        cooldownSeconds?: number;
        expiresAt?: string;
        previewOtp?: string;
    }>;
    verifyOtp(mobileNumber: string, otp: string, purpose?: OtpPurpose): Promise<boolean>;
}
//# sourceMappingURL=MemoryOrDevOtpService.d.ts.map
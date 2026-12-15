import { IOtpService, type OtpPurpose } from '../../application/ports/index.js';
import { doveOtpService, DoveOtpService } from './DoveOtpService.js';

export class MemoryOrDevOtpService implements IOtpService {
  private readonly delegate: DoveOtpService;

  constructor() {
    this.delegate = doveOtpService;
  }

  public async sendOtp(
    mobileNumber: string,
    purpose: OtpPurpose = 'CUSTOMER_AUTH',
    ipAddress?: string
  ): Promise<{ success: boolean; message: string; cooldownSeconds?: number; expiresAt?: string; previewOtp?: string }> {
    return this.delegate.sendOtp(mobileNumber, purpose, ipAddress);
  }

  public async verifyOtp(
    mobileNumber: string,
    otp: string,
    purpose: OtpPurpose = 'CUSTOMER_AUTH'
  ): Promise<boolean> {
    return this.delegate.verifyOtp(mobileNumber, otp, purpose);
  }
}

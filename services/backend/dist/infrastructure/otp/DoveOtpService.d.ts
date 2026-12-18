import { IOtpService, type OtpPurpose } from '../../application/ports/index.js';
import { DoveSmsService } from '../sms/DoveSmsService.js';
export type AdminAuthScope = 'DAIRY_ADMIN' | 'PLATFORM_ADMIN' | 'ANY_ADMIN';
export declare const DAIRY_ADMIN_STAFF_ROLES: Set<string>;
export declare const PLATFORM_ADMIN_ROLES: Set<string>;
export declare const ALLOWED_ADMIN_ROLES: Set<string>;
/**
 * Resolves the single authoritative role from (user_role, role) columns so a non-dairy
 * or forbidden primary `user_role` cannot fall back to a stale `role` column.
 */
export declare function resolveAuthoritativeRoleFromColumns(secondaryRole?: unknown, baseRole?: unknown): string | null;
export declare function isRoleAllowedForAdminScope(role: string | null | undefined, authScope?: AdminAuthScope): boolean;
export interface OtpChallengeRecord {
    id: string;
    phone: string;
    otpHash: string;
    expiresAt: number;
    attempts: number;
    isUsed: boolean;
    purpose: OtpPurpose;
    lastRequestedAt: number;
    ipAddress?: string;
}
export interface SendOtpOptions {
    verifiedInvitationId?: string;
    authScope?: AdminAuthScope;
}
export declare class DoveOtpService implements IOtpService {
    private readonly smsService;
    private static readonly OTP_TTL_MS;
    private static readonly RESEND_COOLDOWN_MS;
    private static readonly MAX_ATTEMPTS;
    private readonly pendingTestResets;
    private readonly capturedTestOtps;
    constructor(smsService?: Pick<DoveSmsService, 'sendLoginOtpSms'>);
    static isProductionRuntime(): boolean;
    static isStrictTestMode(): boolean;
    private normalizeCanonicalPhone;
    private maskPhone;
    registerAuthorizedAdminPhone(_phone: string): void;
    unregisterAuthorizedAdminPhone(phone: string): void;
    /**
     * Test-only helper to clear durable PostgreSQL cooldown state between automated test cases.
     */
    resetCooldown(phone: string): void;
    private resolveChallengeTable;
    private getHmacSecret;
    /**
     * Deprecated synchronous check: always returns false so callers must use DB-backed async verification.
     */
    isAdminPhoneWhitelisted(_phone: string): boolean;
    /**
     * Authoritatively verifies if a phone belongs to an active administrator in the persisted database.
     * Fails closed with 503 on database outage and returns false for unauthorized/inactive accounts.
     */
    ensureAdminWhitelisted(phone: string, authScope?: AdminAuthScope): Promise<boolean>;
    /**
     * Dispatches a real OTP via Dove SMS Gateway with cryptographic generation,
     * atomic durable PostgreSQL cooldown + challenge storage prior to dispatch,
     * and zero in-memory fallback.
     */
    sendOtp(mobileNumber: string, purpose: OtpPurpose, ipAddress?: string, options?: SendOtpOptions): Promise<{
        success: boolean;
        message: string;
        cooldownSeconds?: number;
        expiresAt?: string;
        previewOtp?: string;
    }>;
    /** Test-only accessor for verifying zero-leakage OTP endpoints without exposing OTPs in HTTP responses. */
    getTestCapturedOtp(mobileNumber: string, purpose: OtpPurpose): string | null;
    /**
     * Atomically verifies an OTP using timing-safe comparison of HMAC-SHA256 hashes
     * against durable PostgreSQL challenge records (safe against cross-instance replay and race conditions).
     */
    verifyOtp(mobileNumber: string, otp: string, purpose: OtpPurpose): Promise<boolean>;
}
export declare const doveOtpService: DoveOtpService;
//# sourceMappingURL=DoveOtpService.d.ts.map
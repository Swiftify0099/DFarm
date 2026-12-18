import crypto from 'node:crypto';
import { IOtpService, type OtpPurpose } from '../../application/ports/index.js';
import { DomainError, DomainValidationError, UnauthorizedError } from '../../domain/errors/index.js';
import { config } from '../../config/env.js';
import { logger } from '../../shared/logger/index.js';
import { doveSmsService, DoveSmsService } from '../sms/DoveSmsService.js';
import { generateCryptographicOtp, hashOtp, timingSafeOtpEqual } from '../../shared/utils/crypto.js';
import { normalizeRoleKey } from '@dfarm/shared-types';
import { db } from '../database/PostgresPool.js';

export type AdminAuthScope = 'DAIRY_ADMIN' | 'PLATFORM_ADMIN' | 'ANY_ADMIN';

export const DAIRY_ADMIN_STAFF_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'CENTER_MANAGER',
  'SUPERVISOR',
  'SHIFT_SUPERVISOR',
  'ACCOUNTANT',
  'INVENTORY_MANAGER',
  'COLLECTION_OPERATOR',
  'REGISTRATION_OFFICER',
]);

export const PLATFORM_ADMIN_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);

export const ALLOWED_ADMIN_ROLES = new Set([
  ...DAIRY_ADMIN_STAFF_ROLES,
  ...PLATFORM_ADMIN_ROLES,
]);

/**
 * Resolves the single authoritative role from (user_role, role) columns so a non-dairy
 * or forbidden primary `user_role` cannot fall back to a stale `role` column.
 */
export function resolveAuthoritativeRoleFromColumns(
  secondaryRole?: unknown,
  baseRole?: unknown
): string | null {
  const candidates = [secondaryRole, baseRole]
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    .map((r) => r.trim().toUpperCase());
  if (candidates.length === 0) return null;
  const primary = candidates[0]!;
  return normalizeRoleKey(primary) || primary;
}

export function isRoleAllowedForAdminScope(
  role: string | null | undefined,
  authScope: AdminAuthScope = 'ANY_ADMIN'
): boolean {
  if (!role) return false;
  const upper = role.trim().toUpperCase();
  if (authScope === 'DAIRY_ADMIN') {
    return DAIRY_ADMIN_STAFF_ROLES.has(upper) && !PLATFORM_ADMIN_ROLES.has(upper);
  }
  if (authScope === 'PLATFORM_ADMIN') {
    return PLATFORM_ADMIN_ROLES.has(upper);
  }
  return ALLOWED_ADMIN_ROLES.has(upper);
}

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

export class DoveOtpService implements IOtpService {
  private static readonly OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes validity
  private static readonly RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds cooldown
  private static readonly MAX_ATTEMPTS = 5; // Max 5 wrong attempts before invalidation

  // Tracks pending test-only async DB cleanup triggered by synchronous resetCooldown() calls
  private readonly pendingTestResets = new Map<string, Promise<void>>();
  // In-memory test-only OTP observer so zero-leakage public routes need never return previewOtp over HTTP
  private readonly capturedTestOtps = new Map<string, string>();

  constructor(
    private readonly smsService: Pick<DoveSmsService, 'sendLoginOtpSms'> = doveSmsService
  ) {}

  public static isProductionRuntime(): boolean {
    return config.NODE_ENV === 'production' || process.env['NODE_ENV'] === 'production';
  }

  public static isStrictTestMode(): boolean {
    return !DoveOtpService.isProductionRuntime() && process.env['NODE_ENV'] === 'test';
  }

  private normalizeCanonicalPhone(mobileNumber: string): string {
    const cleanDigits = (mobileNumber || '').replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      throw new DomainValidationError('Invalid mobile number format. Must contain at least 10 digits.');
    }
    if (cleanDigits.length === 10 || (cleanDigits.length === 12 && cleanDigits.startsWith('91'))) {
      return `+91${cleanDigits.slice(-10)}`;
    }
    return `+${cleanDigits}`;
  }

  private maskPhone(phone: string): string {
    const clean = String(phone || '');
    if (clean.length <= 4) return '******';
    return `${clean.slice(0, 3)}******${clean.slice(-4)}`;
  }

  public registerAuthorizedAdminPhone(_phone: string): void {
    // Deprecated no-op: Administrator authorization is strictly resolved via persisted database records.
  }

  public unregisterAuthorizedAdminPhone(phone: string): void {
    if (!DoveOtpService.isStrictTestMode()) return;
    this.resetCooldown(phone);
  }

  /**
   * Test-only helper to clear durable PostgreSQL cooldown state between automated test cases.
   */
  public resetCooldown(phone: string): void {
    if (!DoveOtpService.isStrictTestMode()) {
      return;
    }
    const cleanDigits = (phone || '').replace(/\D/g, '').slice(-10);
    if (cleanDigits.length < 10) return;
    const e164 = `+91${cleanDigits}`;
    for (const key of Array.from(this.capturedTestOtps.keys())) {
      if (key.startsWith(`${e164}:`)) {
        this.capturedTestOtps.delete(key);
      }
    }
    const p = Promise.all([
      db.query(`DELETE FROM otp_rate_limits WHERE phone IN ($1, $2, $3);`, [phone, e164, cleanDigits]).catch(() => {}),
      db.query(`DELETE FROM admin_otp_challenges WHERE phone IN ($1, $2, $3);`, [phone, e164, cleanDigits]).catch(() => {}),
      db.query(`DELETE FROM customer_otp_challenges WHERE phone IN ($1, $2, $3);`, [phone, e164, cleanDigits]).catch(() => {}),
      db.query(`DELETE FROM unified_otp_challenges WHERE phone IN ($1, $2, $3);`, [phone, e164, cleanDigits]).catch(() => {}),
    ]).then(() => {});
    this.pendingTestResets.set(e164, p);
  }

  private resolveChallengeTable(purpose: OtpPurpose): string {
    if (purpose === 'ADMIN_LOGIN') {
      return 'admin_otp_challenges';
    }
    if (purpose === 'UNIFIED_AUTH' || purpose === 'DEVICE_RECOVERY' || purpose === 'STAFF_INVITATION') {
      return 'unified_otp_challenges';
    }
    return 'customer_otp_challenges';
  }

  private getHmacSecret(purpose: OtpPurpose): string {
    const isProduction = DoveOtpService.isProductionRuntime();
    if (purpose === 'ADMIN_LOGIN') {
      const secret = process.env['ADMIN_OTP_SECRET'] || config.ADMIN_OTP_SECRET;
      if (isProduction && (!secret || secret === 'dfarm-super-secure-admin-otp-secret-key-32chars!')) {
        throw new Error('CRITICAL: Production ADMIN_OTP_SECRET is missing or insecure.');
      }
      if (!secret) {
        throw new Error('CRITICAL: ADMIN_OTP_SECRET is missing.');
      }
      return secret;
    }
    if (purpose === 'UNIFIED_AUTH' || purpose === 'DEVICE_RECOVERY' || purpose === 'STAFF_INVITATION') {
      const secret = process.env['UNIFIED_OTP_SECRET'] || process.env['JWT_SECRET'] || config.JWT_SECRET;
      if (isProduction && (!secret || secret === 'super-secret-jwt-token-with-at-least-32-characters-long')) {
        throw new Error('CRITICAL: Production UNIFIED_OTP_SECRET or JWT_SECRET is missing or insecure.');
      }
      return `${secret}:${purpose}`;
    }
    const secret = process.env['JWT_SECRET'] || config.JWT_SECRET;
    if (isProduction && (!secret || secret === 'super-secret-jwt-token-with-at-least-32-characters-long')) {
      throw new Error('CRITICAL: Production JWT_SECRET is missing or insecure.');
    }
    return secret;
  }

  /**
   * Deprecated synchronous check: always returns false so callers must use DB-backed async verification.
   */
  public isAdminPhoneWhitelisted(_phone: string): boolean {
    return false;
  }

  /**
   * Authoritatively verifies if a phone belongs to an active administrator in the persisted database.
   * Fails closed with 503 on database outage and returns false for unauthorized/inactive accounts.
   */
  public async ensureAdminWhitelisted(
    phone: string,
    authScope: AdminAuthScope = 'ANY_ADMIN'
  ): Promise<boolean> {
    const cleanDigits = (phone || '').replace(/\D/g, '').slice(-10);
    if (!cleanDigits || cleanDigits.length < 10) return false;
    const e164 = `+91${cleanDigits}`;

    let res: any;
    try {
      res = await db.query(
        `SELECT
           u.id,
           u.organization_id,
           u.role AS base_role,
           u.user_role AS secondary_role,
           u.status AS user_status,
           o.status AS org_status
         FROM users u
         LEFT JOIN organizations o ON o.id = u.organization_id
         WHERE (u.normalized_mobile_number = $1
             OR u.phone_number = $1
             OR u.mobile_number = $1
             OR u.normalized_mobile_number LIKE $2
             OR u.phone_number LIKE $2
             OR u.mobile_number LIKE $2)
         ORDER BY
           (CASE WHEN UPPER(COALESCE(u.status, '')) = 'ACTIVE' THEN 1 ELSE 2 END),
           (CASE
              WHEN UPPER(COALESCE(u.user_role, u.role, '')) = 'SUPER_ADMIN' THEN 1
              WHEN UPPER(COALESCE(u.user_role, u.role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN') THEN 2
              ELSE 3
            END)
         LIMIT 1;`,
        [e164, `%${cleanDigits}`]
      );
    } catch (err: any) {
      logger.error({ mobile: this.maskPhone(phone), error: err?.message }, 'Admin DB authorization lookup failed');
      throw new DomainError(
        'Authentication service is temporarily unavailable due to a database error.',
        'DATABASE_UNAVAILABLE',
        503
      );
    }

    if (res.rows.length === 0) {
      return false;
    }

    const row = res.rows[0];
    if (String(row.user_status || '').toUpperCase() !== 'ACTIVE') {
      return false;
    }

    const resolvedRole = resolveAuthoritativeRoleFromColumns(row.secondary_role, row.base_role);
    if (!isRoleAllowedForAdminScope(resolvedRole, authScope)) {
      return false;
    }

    if (!PLATFORM_ADMIN_ROLES.has(resolvedRole!)) {
      if (!row.organization_id || String(row.org_status || '').toUpperCase() !== 'ACTIVE') {
        return false;
      }
    }

    return true;
  }

  /**
   * Dispatches a real OTP via Dove SMS Gateway with cryptographic generation,
   * atomic durable PostgreSQL cooldown + challenge storage prior to dispatch,
   * and zero in-memory fallback.
   */
  public async sendOtp(
    mobileNumber: string,
    purpose: OtpPurpose,
    ipAddress?: string,
    options?: SendOtpOptions
  ): Promise<{ success: boolean; message: string; cooldownSeconds?: number; expiresAt?: string; previewOtp?: string }> {
    const canonicalPhone = this.normalizeCanonicalPhone(mobileNumber);
    const maskedPhone = this.maskPhone(canonicalPhone);

    if (DoveOtpService.isStrictTestMode()) {
      const pending = this.pendingTestResets.get(canonicalPhone);
      if (pending) {
        this.pendingTestResets.delete(canonicalPhone);
        await pending;
      }
    }

    // 1. Admin authorization check strictly against persisted records (ADMIN_LOGIN only; UNIFIED_AUTH never enumerates accounts pre-OTP)
    if (purpose === 'ADMIN_LOGIN' && !options?.verifiedInvitationId) {
      const isAllowed = await this.ensureAdminWhitelisted(
        canonicalPhone,
        options?.authScope ?? 'ANY_ADMIN'
      );
      if (!isAllowed) {
        logger.warn({ mobile: maskedPhone }, 'Unauthorized attempt to request Admin OTP');
        throw new UnauthorizedError('This mobile number is not authorized for Admin access.');
      }
    }

    // 2. Cryptographically secure 6-digit numeric OTP & HMAC digest
    const rawOtp = generateCryptographicOtp();
    const secret = this.getHmacSecret(purpose);
    const otpHash = hashOtp(rawOtp, secret);
    const expiresAt = new Date(Date.now() + DoveOtpService.OTP_TTL_MS).toISOString();
    const challengeId = crypto.randomUUID();
    const tableName = this.resolveChallengeTable(purpose);

    // 3. Atomic Distributed Cooldown Reservation & Durable Challenge Persistence BEFORE SMS Dispatch
    try {
      await db.withTransaction(async (client) => {
        const rateRes = await client.query(
          `SELECT last_requested_at
           FROM otp_rate_limits
           WHERE phone = $1 AND purpose = $2
           FOR UPDATE;`,
          [canonicalPhone, purpose]
        );

        if (rateRes.rows.length > 0) {
          const lastReqMs = new Date(rateRes.rows[0].last_requested_at).getTime();
          const elapsedMs = Date.now() - lastReqMs;
          if (elapsedMs < DoveOtpService.RESEND_COOLDOWN_MS) {
            const waitSeconds = Math.max(1, Math.ceil((DoveOtpService.RESEND_COOLDOWN_MS - elapsedMs) / 1000));
            throw new DomainValidationError(`Please wait ${waitSeconds} seconds before requesting a new OTP.`);
          }

          await client.query(
            `UPDATE otp_rate_limits
             SET last_requested_at = NOW(),
                 request_count = request_count + 1,
                 ip_address = $3
             WHERE phone = $1 AND purpose = $2;`,
            [canonicalPhone, purpose, ipAddress || null]
          );
        } else {
          await client.query(
            `INSERT INTO otp_rate_limits (phone, purpose, last_requested_at, request_count, ip_address)
             VALUES ($1, $2, NOW(), 1, $3);`,
            [canonicalPhone, purpose, ipAddress || null]
          );
        }

        // Invalidate older unconsumed challenges for this phone+purpose before issuing the fresh challenge
        await client.query(
          `UPDATE ${tableName}
           SET is_used = TRUE
           WHERE phone = $1 AND purpose = $2 AND is_used = FALSE;`,
          [canonicalPhone, purpose]
        );

        await client.query(
          `INSERT INTO ${tableName} (
             id, phone, purpose, otp_hash, expires_at, attempts, max_attempts,
             is_used, ip_address, verified_invitation_id, created_at
           ) VALUES ($1, $2, $3, $4, $5::timestamptz, 0, $6, FALSE, $7, $8, NOW());`,
          [
            challengeId,
            canonicalPhone,
            purpose,
            otpHash,
            expiresAt,
            DoveOtpService.MAX_ATTEMPTS,
            ipAddress || null,
            options?.verifiedInvitationId || null,
          ]
        );
      });
    } catch (err: any) {
      if (err instanceof DomainError) throw err;
      logger.error({ mobile: maskedPhone, purpose, error: err?.message }, 'Durable OTP persistence failed before SMS dispatch');
      throw new DomainError(
        'OTP service is temporarily unavailable due to a database error.',
        'DATABASE_UNAVAILABLE',
        503
      );
    }

    // 4. Real SMS Dispatch via Dove SMS Gateway (skipped only in isolated NODE_ENV === 'test' with default gateway)
    const isProduction = DoveOtpService.isProductionRuntime();
    const isStrictTest = DoveOtpService.isStrictTestMode();

    if (isProduction && config.ALLOW_TEST_PREVIEW_OTP) {
      logger.warn('ALLOW_TEST_PREVIEW_OTP flag ignored and overridden in production mode.');
    }

    const shouldDispatchSms = isProduction || !isStrictTest || this.smsService !== doveSmsService;
    if (shouldDispatchSms) {
      const smsResult = await this.smsService.sendLoginOtpSms(canonicalPhone, rawOtp);
      if (!smsResult.success) {
        // Roll back challenge and cooldown reservation when gateway delivery failed
        try {
          await db.withTransaction(async (client) => {
            await client.query(`DELETE FROM ${tableName} WHERE id = $1;`, [challengeId]);
            await client.query(
              `DELETE FROM otp_rate_limits WHERE phone = $1 AND purpose = $2;`,
              [canonicalPhone, purpose]
            );
          });
        } catch (cleanupErr: any) {
          logger.error({ mobile: maskedPhone, error: cleanupErr?.message }, 'Failed cleaning up challenge after SMS gateway error');
        }

        logger.error({ mobile: maskedPhone }, 'Dove SMS gateway returned failure during OTP dispatch');
        throw new DomainError(
          'Failed to deliver verification code via SMS gateway. Please try again later.',
          'SMS_DISPATCH_FAILED',
          502
        );
      }
    }

    // 5. Preview OTP: Strictly isolated to NODE_ENV === 'test' (never returned in production or development)
    const response: {
      success: boolean;
      message: string;
      cooldownSeconds?: number;
      expiresAt?: string;
      previewOtp?: string;
    } = {
      success: true,
      message: `Verification code sent successfully to ${maskedPhone}`,
      cooldownSeconds: 60,
      expiresAt,
    };

    if (isStrictTest) {
      this.capturedTestOtps.set(`${canonicalPhone}:${purpose}`, rawOtp);
      response.previewOtp = rawOtp;
    }

    return response;
  }

  /** Test-only accessor for verifying zero-leakage OTP endpoints without exposing OTPs in HTTP responses. */
  public getTestCapturedOtp(mobileNumber: string, purpose: OtpPurpose): string | null {
    if (!DoveOtpService.isStrictTestMode()) {
      return null;
    }
    const canonicalPhone = this.normalizeCanonicalPhone(mobileNumber);
    return this.capturedTestOtps.get(`${canonicalPhone}:${purpose}`) || null;
  }

  /**
   * Atomically verifies an OTP using timing-safe comparison of HMAC-SHA256 hashes
   * against durable PostgreSQL challenge records (safe against cross-instance replay and race conditions).
   */
  public async verifyOtp(
    mobileNumber: string,
    otp: string,
    purpose: OtpPurpose
  ): Promise<boolean> {
    if (!otp || typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
      return false;
    }

    const canonicalPhone = this.normalizeCanonicalPhone(mobileNumber);
    const tableName = this.resolveChallengeTable(purpose);
    const secret = this.getHmacSecret(purpose);

    try {
      return await db.withTransaction(async (client) => {
        const res = await client.query(
          `SELECT id, otp_hash, expires_at, attempts, max_attempts, is_used
           FROM ${tableName}
           WHERE phone = $1 AND purpose = $2 AND is_used = FALSE
           ORDER BY created_at DESC
           LIMIT 1
           FOR UPDATE;`,
          [canonicalPhone, purpose]
        );

        if (res.rows.length === 0) {
          return false;
        }

        const row = res.rows[0];
        const expiresAtMs = new Date(row.expires_at).getTime();
        if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) {
          await client.query(`UPDATE ${tableName} SET is_used = TRUE WHERE id = $1;`, [row.id]);
          return false;
        }

        const currentAttempts = Number(row.attempts || 0);
        const maxAttempts = Number(row.max_attempts || DoveOtpService.MAX_ATTEMPTS);
        if (currentAttempts >= maxAttempts) {
          await client.query(`UPDATE ${tableName} SET is_used = TRUE WHERE id = $1;`, [row.id]);
          throw new DomainValidationError('Maximum OTP verification attempts exceeded. Please request a new OTP.');
        }

        const isValid = timingSafeOtpEqual(otp.trim(), row.otp_hash, secret);

        if (isValid) {
          const consumeRes = await client.query(
            `UPDATE ${tableName}
             SET is_used = TRUE, used_at = NOW(), attempts = attempts + 1
             WHERE id = $1 AND is_used = FALSE AND attempts < $2 AND expires_at > NOW()
             RETURNING id;`,
            [row.id, maxAttempts]
          );
          return consumeRes.rows.length > 0;
        }

        await client.query(
          `UPDATE ${tableName}
           SET attempts = attempts + 1
           WHERE id = $1 AND is_used = FALSE;`,
          [row.id]
        );
        return false;
      });
    } catch (err: any) {
      if (err instanceof DomainError) throw err;
      logger.error({ mobile: this.maskPhone(canonicalPhone), purpose, error: err?.message }, 'OTP verification DB error');
      throw new DomainError(
        'OTP verification service is temporarily unavailable due to a database error.',
        'DATABASE_UNAVAILABLE',
        503
      );
    }
  }
}

export const doveOtpService = new DoveOtpService();

import crypto from 'node:crypto';
import { formatDateInTimeZone, DEFAULT_DAIRY_TIMEZONE } from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { doveOtpService } from '../../infrastructure/otp/DoveOtpService.js';
import { personalDeviceService, normalizeCanonicalPhone } from './PersonalDeviceService.js';
import { supportHelpdeskService } from './SupportHelpdeskService.js';
import { logger } from '../../shared/logger/index.js';
import { getServerNow } from '../../shared/time/serverClock.js';
import {
  DomainError,
  DomainValidationError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../domain/errors/index.js';

export type DeletionRequesterChannel = 'EXTERNAL_WEB' | 'CUSTOMER_APP' | 'STAFF_APP' | 'SUPPORT_ADMIN';
export type DeletionRequestScope = 'FULL_ACCOUNT' | 'BIOMETRIC_ONLY';
export type DeletionRequestStatus =
  | 'VERIFIED_PENDING_REVIEW'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'REJECTED'
  | 'FAILED';

export interface LinkedTenantDeletionTarget {
  organizationId: string;
  customerId: string;
  centerId: string | null;
  ticketId: string | null;
  ticketNumber: string | null;
  softDeleted: boolean;
  biometricsErased: boolean;
  devicesRevoked?: boolean;
  completedAt?: string | null;
}

export interface DeletionCompletionSummary {
  softDeletedCustomersCount: number;
  revokedBiometricsCount: number;
  revokedConsentsCount: number;
  revokedRfidAssignmentsCount: number;
  revokedDevicesCount: number;
  financialLedgerRetained: boolean;
  auditHistoryRetained: boolean;
}

export interface PublicDeletionStatusDTO {
  referenceCode: string;
  status: DeletionRequestStatus;
  scope: DeletionRequestScope;
  isDuplicate?: boolean;
  verificationMethod: 'OTP_VERIFIED' | 'AUTHENTICATED_SESSION';
  submittedAt: string;
  completedAt: string | null;
  slaTargetDays: number;
  slaDueAt: string;
  overdueEscalated: boolean;
  retryCount: number;
  googlePlayPolicyNote: string;
  slaTargetNote: string;
  processingExpectations: string;
  dataDeletedSummary: string[];
  dataRetainedSummary: string[];
  completionSummary: DeletionCompletionSummary | null;
}

export interface AdminDeletionRequestDTO {
  id: string;
  referenceCode: string;
  maskedMobileNumber: string;
  requesterChannel: DeletionRequesterChannel;
  scope: DeletionRequestScope;
  reason: string | null;
  dairyHint: string | null;
  verificationMethod: string;
  verifiedAt: string;
  status: DeletionRequestStatus;
  linkedTenants: LinkedTenantDeletionTarget[];
  slaTargetDays: number;
  slaDueAt: string;
  overdueEscalatedAt: string | null;
  escalationNotes: string | null;
  completedAt: string | null;
  completedBy: string | null;
  completionSummary: DeletionCompletionSummary | null;
  failureReason: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccountDeletionAuditEventDTO {
  id: string;
  deletionRequestId: string;
  organizationId: string | null;
  actorType: string;
  actorId: string | null;
  eventType: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export const INTERNAL_DELETION_SLA_DAYS = 30;

export const GOOGLE_PLAY_DELETION_POLICY_NOTE =
  'Google Play requires account deletion requests to be completed within a reasonably quick period (no fixed universal day limit mandated by Google Play).';

export const DDFARM_INTERNAL_SLA_NOTE =
  'DDFarm adopts an internal operational target of up to 30 calendar days from verified request submission for review, biometric purge, device revocation, and soft-deletion completion.';

const DATA_DELETED_SUMMARY = [
  'App sign-in access and verified mobile session bindings',
  'Active personal mobile device registrations and push/offline tokens',
  'Optional facial recognition vector templates and biometric consent grants',
  'Notification preferences and non-financial local cached drafts',
];

const DATA_RETAINED_SUMMARY = [
  'Historical milk collection weight/quality entries and receipts',
  'Customer ledger transactions, balances, advances, bonuses, and monthly bills',
  'Settled bank/cash payout records and GST/cooperative audit logs required by law',
];

const DELETION_TEXT_PATTERN =
  /account\s*(?:&|and)?\s*(?:biometric\s*)?(?:data\s*)?deletion|delete\s*(?:my\s*)?account|erasure|purge.*template|हटव|अळಿಸ/i;

function parseJsonField<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function toIso(val: unknown): string {
  if (!val) return getServerNow().toISOString();
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(String(val));
  return Number.isNaN(parsed.getTime()) ? getServerNow().toISOString() : parsed.toISOString();
}

function maskMobileForStaff(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export function isAccountDeletionSupportTicketPayload(input: {
  category?: string | null;
  subcategory?: string | null;
  subject?: string | null;
  description?: string | null;
}): boolean {
  if (String(input.category || '').toUpperCase() !== 'ACCOUNT_ACCESS') {
    return false;
  }
  const sub = String(input.subcategory || '').toUpperCase();
  if (sub === 'ACCOUNT_DELETION' || sub === 'ACCOUNT_DELETION_WEB' || sub === 'BIOMETRIC_ERASURE') {
    return true;
  }
  const combined = `${input.subject || ''} ${input.description || ''}`;
  return DELETION_TEXT_PATTERN.test(combined);
}

function isTargetCompletedForScope(
  target: LinkedTenantDeletionTarget,
  scope: DeletionRequestScope
): boolean {
  return scope === 'FULL_ACCOUNT' ? Boolean(target.softDeleted) : Boolean(target.biometricsErased);
}

// Keyed async mutex queue for deterministic concurrency serialization across
// single-node Promise.all bursts (and pg-mem test pools) alongside Postgres row locks.
const deletionLockQueues = new Map<string, Promise<void>>();

async function withDeletionLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = deletionLockQueues.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => {}).then(() => gate);
  deletionLockQueues.set(lockKey, chained);

  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (deletionLockQueues.get(lockKey) === chained) {
      deletionLockQueues.delete(lockKey);
    }
  }
}

export class AccountDeletionService {
  private normalizeScope(raw?: string | null): DeletionRequestScope {
    const upper = String(raw || 'FULL_ACCOUNT').trim().toUpperCase();
    if (upper === 'BIOMETRIC_ONLY') return 'BIOMETRIC_ONLY';
    if (upper === 'FULL_ACCOUNT') return 'FULL_ACCOUNT';
    throw new DomainValidationError(
      'Deletion scope must be FULL_ACCOUNT or BIOMETRIC_ONLY.',
      'INVALID_DELETION_SCOPE'
    );
  }

  private buildPublicStatusDto(row: any, isDuplicate: boolean): PublicDeletionStatusDTO {
    const completionSummary = parseJsonField<DeletionCompletionSummary | null>(
      row.completion_summary,
      null
    );
    return {
      referenceCode: String(row.reference_code),
      status: String(row.status) as DeletionRequestStatus,
      scope: String(row.scope || 'FULL_ACCOUNT') as DeletionRequestScope,
      isDuplicate,
      verificationMethod: String(row.verification_method || 'OTP_VERIFIED') as
        | 'OTP_VERIFIED'
        | 'AUTHENTICATED_SESSION',
      submittedAt: toIso(row.created_at),
      completedAt: row.completed_at ? toIso(row.completed_at) : null,
      slaTargetDays: Number(row.sla_target_days || INTERNAL_DELETION_SLA_DAYS),
      slaDueAt: toIso(row.sla_due_at),
      overdueEscalated: Boolean(row.overdue_escalated_at),
      retryCount: Number(row.retry_count || 0),
      googlePlayPolicyNote: GOOGLE_PLAY_DELETION_POLICY_NOTE,
      slaTargetNote: DDFARM_INTERNAL_SLA_NOTE,
      processingExpectations:
        'Requests are reviewed after OTP/session ownership verification. Once executed, biometric templates and mobile sessions are revoked while statutory financial ledgers remain preserved.',
      dataDeletedSummary: DATA_DELETED_SUMMARY,
      dataRetainedSummary: DATA_RETAINED_SUMMARY,
      completionSummary,
    };
  }

  private buildAdminRequestDto(
    row: any,
    options?: { restrictToOrganizationId?: string; allowedCenterIds?: string[]; isOrgWideActor?: boolean }
  ): AdminDeletionRequestDTO {
    const allTargets = parseJsonField<LinkedTenantDeletionTarget[]>(row.linked_tenants, []);
    const filteredTargets = options?.restrictToOrganizationId
      ? allTargets.filter((t) => {
          if (t.organizationId !== options.restrictToOrganizationId) return false;
          if (options.isOrgWideActor === false && Array.isArray(options.allowedCenterIds)) {
            return Boolean(t.centerId && options.allowedCenterIds.includes(t.centerId));
          }
          return true;
        })
      : allTargets;

    return {
      id: String(row.id),
      referenceCode: String(row.reference_code),
      maskedMobileNumber: maskMobileForStaff(String(row.normalized_mobile_number || '')),
      requesterChannel: String(row.requester_channel) as DeletionRequesterChannel,
      scope: String(row.scope) as DeletionRequestScope,
      reason: row.reason ? String(row.reason) : null,
      dairyHint: row.dairy_hint ? String(row.dairy_hint) : null,
      verificationMethod: String(row.verification_method),
      verifiedAt: toIso(row.verified_at),
      status: String(row.status) as DeletionRequestStatus,
      linkedTenants: filteredTargets,
      slaTargetDays: Number(row.sla_target_days || INTERNAL_DELETION_SLA_DAYS),
      slaDueAt: toIso(row.sla_due_at),
      overdueEscalatedAt: row.overdue_escalated_at ? toIso(row.overdue_escalated_at) : null,
      escalationNotes: row.escalation_notes ? String(row.escalation_notes) : null,
      completedAt: row.completed_at ? toIso(row.completed_at) : null,
      completedBy: row.completed_by ? String(row.completed_by) : null,
      completionSummary: parseJsonField<DeletionCompletionSummary | null>(row.completion_summary, null),
      failureReason: row.failure_reason ? String(row.failure_reason) : null,
      retryCount: Number(row.retry_count || 0),
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    };
  }

  private async appendAuditEvent(
    params: {
      deletionRequestId: string;
      organizationId?: string | null;
      actorType: 'REQUESTER_OTP' | 'CUSTOMER_SESSION' | 'STAFF_SESSION' | 'DAIRY_ADMIN' | 'PLATFORM_ADMIN' | 'SYSTEM_ESCALATOR';
      actorId?: string | null;
      eventType: string;
      details?: Record<string, unknown>;
    },
    queryExec: { query: (sql: string, values?: any[]) => Promise<{ rows: any[] }> } = db
  ): Promise<void> {
    await queryExec.query(
      `INSERT INTO account_deletion_audit_events (
         id, deletion_request_id, organization_id, actor_type, actor_id, event_type, details, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz);`,
      [
        crypto.randomUUID(),
        params.deletionRequestId,
        params.organizationId || null,
        params.actorType,
        params.actorId || null,
        params.eventType,
        JSON.stringify(params.details || {}),
        getServerNow().toISOString(),
      ]
    );
  }

  private async resolveTenantUserActorId(
    tenantClient: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> },
    actorUserId?: string | null
  ): Promise<string | null> {
    if (!actorUserId) return null;
    const res = await tenantClient.query(
      `SELECT id FROM users WHERE id = $1 LIMIT 1;`,
      [actorUserId]
    );
    return res.rows.length > 0 ? String(res.rows[0].id) : null;
  }

  private async discoverLinkedCustomersByPhone(
    e164: string,
    clean10: string,
    filterOrganizationId?: string | null
  ): Promise<{
    globalCustomerId: string | null;
    targets: Array<{ organizationId: string; customerId: string; centerId: string | null; fullName: string }>;
  }> {
    const identRes = await db.query(
      `SELECT id FROM global_customer_identities
       WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
       LIMIT 1;`,
      [e164, clean10]
    );
    const globalCustomerId = identRes.rows[0]?.id ? String(identRes.rows[0].id) : null;

    const seenCustomerKeys = new Set<string>();
    const discovered: Array<{
      organizationId: string;
      customerId: string;
      centerId: string | null;
      fullName: string;
    }> = [];

    const candidatePairs: Array<{ organizationId: string; customerId: string; centerId: string | null }> = [];

    if (globalCustomerId) {
      const memRes = await db.query(
        `SELECT organization_id, tenant_customer_id, center_id, membership_status
         FROM customer_dairy_memberships
         WHERE global_customer_id = $1
           AND membership_status <> 'UNREGISTERED';`,
        [globalCustomerId]
      );
      for (const row of memRes.rows as any[]) {
        if (filterOrganizationId && String(row.organization_id) !== filterOrganizationId) {
          continue;
        }
        candidatePairs.push({
          organizationId: String(row.organization_id),
          customerId: String(row.tenant_customer_id),
          centerId: row.center_id ? String(row.center_id) : null,
        });
      }
    }

    const lookupRes = await db.query(
      `SELECT customer_id, organization_id
       FROM customer_tenant_lookup
       WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2;`,
      [e164, clean10]
    );
    for (const row of lookupRes.rows as any[]) {
      if (filterOrganizationId && String(row.organization_id) !== filterOrganizationId) {
        continue;
      }
      candidatePairs.push({
        organizationId: String(row.organization_id),
        customerId: String(row.customer_id),
        centerId: null,
      });
    }

    for (const cand of candidatePairs) {
      const key = `${cand.organizationId}:${cand.customerId}`;
      if (seenCustomerKeys.has(key)) continue;
      seenCustomerKeys.add(key);

      const mapping = tenantDbManager.getTenantMapping(cand.organizationId);
      if (!mapping || mapping.provisioningStatus !== 'ACTIVE') {
        continue;
      }
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(cand.organizationId);
        const custRes = await tenantDb.query(
          `SELECT id, organization_id, primary_center_id, full_name, is_deleted
           FROM customers
           WHERE id = $1 AND organization_id = $2
           LIMIT 1;`,
          [cand.customerId, cand.organizationId]
        );
        if (custRes.rows.length > 0 && !custRes.rows[0].is_deleted) {
          discovered.push({
            organizationId: String(custRes.rows[0].organization_id),
            customerId: String(custRes.rows[0].id),
            centerId: custRes.rows[0].primary_center_id
              ? String(custRes.rows[0].primary_center_id)
              : cand.centerId,
            fullName: String(custRes.rows[0].full_name || 'DDFarm User'),
          });
        }
      } catch {
        // Ignore unavailable tenant during discovery; never leak internal state publicly
      }
    }

    return { globalCustomerId, targets: discovered };
  }

  /**
   * Anti-enumeration public OTP request for external web account deletion or status lookup.
   * Never reveals whether a mobile number has an account and never returns OTP codes over HTTP.
   */
  public async requestPublicDeletionOtp(params: {
    mobileNumber: string;
    action?: 'SUBMIT' | 'STATUS';
    ipAddress?: string;
  }): Promise<{ success: boolean; message: string; cooldownSeconds: number; expiresInSeconds: number }> {
    const { e164 } = normalizeCanonicalPhone(params.mobileNumber);
    const purpose = params.action === 'STATUS' ? 'ACCOUNT_DELETION_STATUS' : 'ACCOUNT_DELETION';
    const otpRes = await doveOtpService.sendOtp(e164, purpose, params.ipAddress);

    return {
      success: true,
      message:
        'If an eligible mobile record is associated with this number, a 6-digit verification code has been issued.',
      cooldownSeconds: Number(otpRes.cooldownSeconds || 60),
      expiresInSeconds: 300,
    };
  }

  /**
   * External unauthenticated (OTP-verified) deletion request submission for users who uninstalled the app
   * or cannot sign in. Enforces duplicate idempotency and routes tenant-scoped ACCOUNT_ACCESS tickets cleanly.
   */
  public async submitPublicVerifiedDeletionRequest(params: {
    mobileNumber: string;
    otp: string;
    scope?: string;
    dairyHint?: string;
    reason?: string;
    ipAddress?: string;
  }): Promise<PublicDeletionStatusDTO> {
    const { e164, clean10 } = normalizeCanonicalPhone(params.mobileNumber);
    const scope = this.normalizeScope(params.scope);
    const otpOk = await doveOtpService.verifyOtp(e164, params.otp, 'ACCOUNT_DELETION');
    if (!otpOk) {
      throw new UnauthorizedError(
        'Invalid or expired verification code.',
        'INVALID_OR_EXPIRED_OTP'
      );
    }

    const { requestRow, isDuplicate } = await this.createOrReplayVerifiedRequest({
      e164,
      clean10,
      scope,
      dairyHint: params.dairyHint,
      reason: params.reason,
      requesterChannel: 'EXTERNAL_WEB',
      verificationMethod: 'OTP_VERIFIED',
      actorType: 'REQUESTER_OTP',
      ipAddress: params.ipAddress,
    });

    return this.buildPublicStatusDto(requestRow, isDuplicate);
  }

  /**
   * Verified status lookup without returning phone numbers, tokens, biometric templates, or internal UUIDs.
   */
  public async lookupPublicDeletionStatus(params: {
    referenceCode: string;
    mobileNumber: string;
    otp: string;
  }): Promise<PublicDeletionStatusDTO> {
    const refCode = String(params.referenceCode || '').trim().toUpperCase();
    if (!/^DEL-\d{8}-[A-F0-9]{6}$/.test(refCode)) {
      throw new DomainValidationError(
        'Valid deletion request reference code (DEL-YYYYMMDD-XXXXXX) is required.',
        'INVALID_REFERENCE_CODE'
      );
    }
    const { e164, clean10 } = normalizeCanonicalPhone(params.mobileNumber);
    const otpOk = await doveOtpService.verifyOtp(e164, params.otp, 'ACCOUNT_DELETION_STATUS');
    if (!otpOk) {
      throw new UnauthorizedError(
        'Invalid or expired verification code.',
        'INVALID_OR_EXPIRED_OTP'
      );
    }

    const res = await db.query(
      `SELECT *
       FROM account_deletion_requests
       WHERE reference_code = $1
         AND (normalized_mobile_number = $2 OR normalized_mobile_number = $3)
       LIMIT 1;`,
      [refCode, e164, clean10]
    );

    if (res.rows.length === 0) {
      throw new NotFoundError(
        'No matching account deletion request was found for this reference code and verified mobile number.',
        'DELETION_REQUEST_NOT_FOUND'
      );
    }

    return this.buildPublicStatusDto(res.rows[0], false);
  }

  /**
   * Registers an authenticated self-service deletion request (or links an in-app ACCOUNT_ACCESS ticket).
   */
  public async submitAuthenticatedDeletionRequest(params: {
    userId: string;
    actorType: 'CUSTOMER' | 'STAFF';
    organizationId?: string | null;
    phoneNumber?: string | null;
    scope?: string;
    reason?: string;
    ipAddress?: string;
  }): Promise<{ publicSummary: PublicDeletionStatusDTO; referenceCode: string; linkedTenantsCount: number }> {
    let resolvedPhone = params.phoneNumber ? String(params.phoneNumber).trim() : '';

    if (!resolvedPhone && params.organizationId) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
        if (params.actorType === 'CUSTOMER') {
          const cRes = await tenantDb.query(
            `SELECT normalized_mobile_number FROM customers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
            [params.userId, params.organizationId]
          );
          resolvedPhone = String(cRes.rows[0]?.normalized_mobile_number || '');
        } else {
          const uRes = await tenantDb.query(
            `SELECT COALESCE(normalized_mobile_number, phone_number) AS mobile FROM users WHERE id = $1 LIMIT 1;`,
            [params.userId]
          );
          resolvedPhone = String(uRes.rows[0]?.mobile || '');
        }
      } catch {
        // Fallback below
      }
    }

    if (!resolvedPhone) {
      const ctrlUser = await db.query(
        `SELECT COALESCE(normalized_mobile_number, phone_number) AS mobile FROM users WHERE id = $1 LIMIT 1;`,
        [params.userId]
      );
      resolvedPhone = String(ctrlUser.rows[0]?.mobile || '');
    }

    if (!resolvedPhone) {
      throw new DomainValidationError(
        'Verified mobile number could not be resolved for authenticated account deletion.',
        'VERIFIED_MOBILE_REQUIRED'
      );
    }

    const { e164, clean10 } = normalizeCanonicalPhone(resolvedPhone);
    const scope = this.normalizeScope(params.scope);

    const { requestRow, isDuplicate } = await this.createOrReplayVerifiedRequest({
      e164,
      clean10,
      scope,
      reason: params.reason,
      requesterChannel: params.actorType === 'CUSTOMER' ? 'CUSTOMER_APP' : 'STAFF_APP',
      verificationMethod: 'AUTHENTICATED_SESSION',
      actorType: params.actorType === 'CUSTOMER' ? 'CUSTOMER_SESSION' : 'STAFF_SESSION',
      actorId: params.userId,
      scopedOrganizationId: params.organizationId || undefined,
      ipAddress: params.ipAddress,
    });

    const targets = parseJsonField<LinkedTenantDeletionTarget[]>(requestRow.linked_tenants, []);
    return {
      publicSummary: this.buildPublicStatusDto(requestRow, isDuplicate),
      referenceCode: String(requestRow.reference_code),
      linkedTenantsCount: targets.length,
    };
  }

  /**
   * Synchronizes an in-app ACCOUNT_ACCESS deletion ticket created via /api/v1/support/tickets
   * into the durable compliance deletion queue without altering existing ticket payload contracts.
   */
  public async syncFromInAppSupportTicket(params: {
    organizationId: string;
    ticket: {
      id: string;
      ticketNumber: string;
      centerId?: string | null;
      requesterCustomerId?: string | null;
      subject?: string | null;
      description?: string | null;
    };
    actorUserId: string;
    actorType: 'CUSTOMER' | 'STAFF';
    centerId?: string | null;
  }): Promise<string | null> {
    try {
      let mobile = '';
      if (params.actorType === 'CUSTOMER' && params.ticket.requesterCustomerId) {
        const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
        const custRes = await tenantDb.query(
          `SELECT normalized_mobile_number FROM customers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.ticket.requesterCustomerId, params.organizationId]
        );
        mobile = String(custRes.rows[0]?.normalized_mobile_number || '');
      } else {
        const uRes = await db.query(
          `SELECT COALESCE(normalized_mobile_number, phone_number) AS mobile FROM users WHERE id = $1 LIMIT 1;`,
          [params.actorUserId]
        );
        mobile = String(uRes.rows[0]?.mobile || '');
      }

      if (!mobile || mobile.replace(/\D/g, '').length < 10) {
        return null;
      }

      const { e164, clean10 } = normalizeCanonicalPhone(mobile);
      const { requestRow } = await this.createOrReplayVerifiedRequest({
        e164,
        clean10,
        scope: 'FULL_ACCOUNT',
        reason: (params.ticket.description || params.ticket.subject) ?? undefined,
        requesterChannel: params.actorType === 'CUSTOMER' ? 'CUSTOMER_APP' : 'STAFF_APP',
        verificationMethod: 'AUTHENTICATED_SESSION',
        actorType: params.actorType === 'CUSTOMER' ? 'CUSTOMER_SESSION' : 'STAFF_SESSION',
        actorId: params.actorUserId,
        scopedOrganizationId: params.organizationId,
        preCreatedTicket: {
          organizationId: params.organizationId,
          customerId: params.ticket.requesterCustomerId || '',
          centerId: params.centerId || params.ticket.centerId || null,
          ticketId: params.ticket.id,
          ticketNumber: params.ticket.ticketNumber,
        },
      });

      return String(requestRow.reference_code);
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : 'unknown', ticketId: params.ticket.id },
        '[AccountDeletionService] Failed optional in-app deletion ticket sync'
      );
      return null;
    }
  }

  private async createOrReplayVerifiedRequest(params: {
    e164: string;
    clean10: string;
    scope: DeletionRequestScope;
    dairyHint?: string;
    reason?: string;
    requesterChannel: DeletionRequesterChannel;
    verificationMethod: 'OTP_VERIFIED' | 'AUTHENTICATED_SESSION';
    actorType: 'REQUESTER_OTP' | 'CUSTOMER_SESSION' | 'STAFF_SESSION';
    actorId?: string;
    scopedOrganizationId?: string;
    preCreatedTicket?: {
      organizationId: string;
      customerId: string;
      centerId: string | null;
      ticketId: string;
      ticketNumber: string;
    };
    ipAddress?: string;
  }): Promise<{ requestRow: any; isDuplicate: boolean }> {
    return withDeletionLock(`create:${params.e164}:${params.scope}`, async () => {
      const replayExistingRow = async (initialRow: any): Promise<{ requestRow: any; isDuplicate: boolean }> => {
        let finalRow = initialRow;
        if (params.preCreatedTicket?.ticketId && params.preCreatedTicket.customerId) {
          finalRow = await db.withTransaction(async (tx) => {
            const lockedRes = await tx.query(
              `SELECT * FROM account_deletion_requests WHERE id = $1 FOR UPDATE;`,
              [initialRow.id]
            );
            const currentRow = lockedRes.rows[0] || initialRow;
            const targets = parseJsonField<LinkedTenantDeletionTarget[]>(currentRow.linked_tenants, []);
            const alreadyHasOrg = targets.some(
              (t) =>
                t.organizationId === params.preCreatedTicket!.organizationId &&
                t.customerId === params.preCreatedTicket!.customerId
            );
            if (!alreadyHasOrg) {
              targets.push({
                organizationId: params.preCreatedTicket!.organizationId,
                customerId: params.preCreatedTicket!.customerId,
                centerId: params.preCreatedTicket!.centerId,
                ticketId: params.preCreatedTicket!.ticketId,
                ticketNumber: params.preCreatedTicket!.ticketNumber,
                softDeleted: false,
                biometricsErased: false,
              });
              const updRes = await tx.query(
                `UPDATE account_deletion_requests
                 SET linked_tenants = $1::jsonb, updated_at = $2::timestamptz
                 WHERE id = $3
                 RETURNING *;`,
                [JSON.stringify(targets), getServerNow().toISOString(), currentRow.id]
              );
              return updRes.rows[0] || { ...currentRow, linked_tenants: targets };
            }
            return currentRow;
          });
        }

        await this.appendAuditEvent({
          deletionRequestId: String(finalRow.id),
          organizationId: params.scopedOrganizationId || null,
          actorType: params.actorType,
          actorId: params.actorId || null,
          eventType: 'DUPLICATE_REPLAYED',
          details: {
            channel: params.requesterChannel,
            scope: params.scope,
            ipAddress: params.ipAddress || null,
          },
        });
        return { requestRow: finalRow, isDuplicate: true };
      };

      const findActiveRow = async () => {
        const res = await db.query(
          `SELECT *
           FROM account_deletion_requests
           WHERE (normalized_mobile_number = $1 OR normalized_mobile_number = $2)
             AND scope = $3
             AND status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'FAILED')
           ORDER BY created_at DESC
           LIMIT 1;`,
          [params.e164, params.clean10, params.scope]
        );
        return res.rows[0] || null;
      };

      const existingRow = await findActiveRow();
      if (existingRow) {
        return replayExistingRow(existingRow);
      }

      const now = getServerNow();
      const ymd = formatDateInTimeZone(now, DEFAULT_DAIRY_TIMEZONE).replace(/-/g, '');
      const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
      const referenceCode = `DEL-${ymd}-${suffix}`;
      const slaDueAt = new Date(now.getTime() + INTERNAL_DELETION_SLA_DAYS * 86_400_000).toISOString();

      const discovery = await this.discoverLinkedCustomersByPhone(
        params.e164,
        params.clean10,
        params.scopedOrganizationId
      );

      const linkedTargets: LinkedTenantDeletionTarget[] = [];

      if (params.preCreatedTicket?.ticketId && params.preCreatedTicket.customerId) {
        linkedTargets.push({
          organizationId: params.preCreatedTicket.organizationId,
          customerId: params.preCreatedTicket.customerId,
          centerId: params.preCreatedTicket.centerId,
          ticketId: params.preCreatedTicket.ticketId,
          ticketNumber: params.preCreatedTicket.ticketNumber,
          softDeleted: false,
          biometricsErased: false,
        });
      } else {
        for (const cust of discovery.targets) {
          let ticketId: string | null = null;
          let ticketNumber: string | null = null;
          try {
            const ticket = await supportHelpdeskService.createTicket(
              cust.organizationId,
              {
                userId: cust.customerId,
                customerId: cust.customerId,
                centerId: cust.centerId || undefined,
                role: 'FARMER_CUSTOMER',
                actorType: 'CUSTOMER',
                fullName: cust.fullName,
              },
              {
                centerId: cust.centerId,
                category: 'ACCOUNT_ACCESS',
                subcategory: 'ACCOUNT_DELETION_WEB',
                priority: 'HIGH',
                subject:
                  params.scope === 'BIOMETRIC_ONLY'
                    ? `External Biometric Erasure Request (${referenceCode})`
                    : `External Account & Data Deletion Request (${referenceCode})`,
                description: [
                  `Reference: ${referenceCode}`,
                  `Channel: ${params.requesterChannel} (${params.verificationMethod})`,
                  params.dairyHint ? `Submitted Dairy Hint: ${params.dairyHint.trim()}` : null,
                  params.reason ? `Reason: ${params.reason.trim()}` : null,
                ]
                  .filter(Boolean)
                  .join(' | '),
              }
            );
            ticketId = ticket.id;
            ticketNumber = ticket.ticketNumber;
          } catch (ticketErr) {
            logger.warn(
              {
                err: ticketErr instanceof Error ? ticketErr.message : 'unknown',
                organizationId: cust.organizationId,
              },
              '[AccountDeletionService] Could not create tenant helpdesk ticket for verified deletion request'
            );
          }
          linkedTargets.push({
            organizationId: cust.organizationId,
            customerId: cust.customerId,
            centerId: cust.centerId,
            ticketId,
            ticketNumber,
            softDeleted: false,
            biometricsErased: false,
          });
        }
      }

      const reqId = crypto.randomUUID();
      let createdRow: any;
      try {
        const ins = await db.query(
          `INSERT INTO account_deletion_requests (
             id, reference_code, normalized_mobile_number, requester_channel, scope, reason, dairy_hint,
             verification_method, verified_at, status, global_customer_id, linked_tenants,
             sla_target_days, sla_due_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9::timestamptz, 'VERIFIED_PENDING_REVIEW', $10, $11::jsonb,
             $12, $13::timestamptz, $9::timestamptz, $9::timestamptz
           )
           RETURNING *;`,
          [
            reqId,
            referenceCode,
            params.e164,
            params.requesterChannel,
            params.scope,
            params.reason?.trim() || null,
            params.dairyHint?.trim() || null,
            params.verificationMethod,
            now.toISOString(),
            discovery.globalCustomerId,
            JSON.stringify(linkedTargets),
            INTERNAL_DELETION_SLA_DAYS,
            slaDueAt,
          ]
        );
        createdRow = ins.rows[0];
      } catch (insertErr: any) {
        if (insertErr?.code === '23505') {
          const raceRow = await findActiveRow();
          if (raceRow) {
            return replayExistingRow(raceRow);
          }
        }
        throw insertErr;
      }

      await this.appendAuditEvent({
        deletionRequestId: reqId,
        organizationId: params.scopedOrganizationId || null,
        actorType: params.actorType,
        actorId: params.actorId || null,
        eventType: 'REQUEST_CREATED',
        details: {
          referenceCode,
          channel: params.requesterChannel,
          verificationMethod: params.verificationMethod,
          scope: params.scope,
          linkedTenantsCount: linkedTargets.length,
          slaDueAt,
        },
      });

      for (const t of linkedTargets) {
        if (t.ticketId) {
          await this.appendAuditEvent({
            deletionRequestId: reqId,
            organizationId: t.organizationId,
            actorType: params.actorType,
            actorId: params.actorId || null,
            eventType: 'TICKET_DISPATCHED',
            details: { ticketId: t.ticketId, ticketNumber: t.ticketNumber, centerId: t.centerId },
          });
        }
      }

      return { requestRow: createdRow, isDuplicate: false };
    });
  }

  /**
   * Hardened biometric face revocation: enforces center isolation, wipes encrypted template buffers,
   * updates consent/retention records, and writes an immutable audit log entry.
   */
  public async revokeFaceEnrollmentHardened(params: {
    enrollmentId: string;
    organizationId: string;
    actorUserId: string;
    actorRole: string;
    actorCenterIds: string[];
    isOrgWideActor: boolean;
    reason?: string;
    ipAddress?: string;
  }): Promise<{ id: string; customerId: string; centerId: string | null }> {
    const client = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const cleanReason = (params.reason || 'Revoked by authorized Dairy Admin').trim();

    return client.withTransaction(async (tx) => {
      const lookupRes = await tx.query(
        `SELECT fe.id, fe.customer_id, c.primary_center_id, c.organization_id
         FROM face_enrollments fe
         JOIN customers c ON c.id = fe.customer_id
         WHERE fe.id = $1
           AND c.organization_id = $2
         LIMIT 1;`,
        [params.enrollmentId, params.organizationId]
      );

      if (lookupRes.rows.length === 0) {
        throw new NotFoundError('Face enrollment not found in authorized dairy', 'ENROLLMENT_NOT_FOUND');
      }

      const row = lookupRes.rows[0];
      const centerId = row.primary_center_id ? String(row.primary_center_id) : null;
      if (!params.isOrgWideActor && (!centerId || !params.actorCenterIds.includes(centerId))) {
        throw new ForbiddenError(
          'Cross-center biometric modification blocked: customer does not belong to your assigned center(s).',
          'CROSS_CENTER_FORBIDDEN'
        );
      }

      const tenantActorId = await this.resolveTenantUserActorId(tx, params.actorUserId);
      const emptyBytes = Buffer.alloc(0);

      await tx.query(
        `UPDATE face_enrollments
         SET status = 'REVOKED',
             embedding_encrypted = $1,
             embedding_iv = $1,
             embedding_auth_tag = $1,
             erased_at = NOW(),
             erased_by = $2,
             erasure_reason = $3
         WHERE id = $4;`,
        [emptyBytes, tenantActorId, cleanReason, params.enrollmentId]
      );

      await tx.query(
        `UPDATE customer_consent_records
         SET consent_granted = FALSE,
             revoked_at = COALESCE(revoked_at, NOW()),
             revocation_reason = COALESCE(revocation_reason, $2)
         WHERE customer_id = $1
           AND consent_type LIKE 'BIOMETRIC%'
           AND consent_granted = TRUE;`,
        [row.customer_id, cleanReason]
      );

      await tx.query(
        `UPDATE biometric_retention_records
         SET retention_status = 'ERASED'
         WHERE face_enrollment_id = $1
           AND retention_status <> 'ERASED';`,
        [params.enrollmentId]
      );

      await tx.query(
        `INSERT INTO audit_logs (
           id, organization_id, center_id, user_id, action, entity_type, entity_id, new_values, ip_address, created_at
         ) VALUES ($1, $2, $3, $4, 'FACE_ENROLLMENT_REVOKED', 'FACE_ENROLLMENT', $5, $6::jsonb, $7, NOW());`,
        [
          crypto.randomUUID(),
          params.organizationId,
          centerId,
          tenantActorId,
          params.enrollmentId,
          JSON.stringify({
            customerId: String(row.customer_id),
            reason: cleanReason,
            actorUserId: params.actorUserId,
            actorRole: params.actorRole,
            templateBytesPurged: true,
          }),
          params.ipAddress || null,
        ]
      );

      return {
        id: String(row.id),
        customerId: String(row.customer_id),
        centerId,
      };
    });
  }

  /**
   * Executes tenant-isolated customer soft-deletion + permanent biometric template erasure + consent/RFID
   * revocation + immutable audit log + control-plane membership suspension and device/token revocation,
   * while strictly preserving financial and statutory ledger records.
   */
  public async executeCustomerSoftDeletionInTenant(params: {
    customerId: string;
    organizationId: string;
    actorUserId: string;
    actorRole: string;
    actorCenterIds: string[];
    isOrgWideActor: boolean;
    reason?: string;
    scope?: DeletionRequestScope;
    forceDeviceRevocationIfNoRemainingActiveContexts?: boolean;
    ipAddress?: string;
  }): Promise<{
    organizationId: string;
    customerId: string;
    centerId: string | null;
    mobileNumber: string | null;
    softDeleted: boolean;
    performedSoftDeleteNow: boolean;
    revokedBiometricsCount: number;
    revokedConsentsCount: number;
    revokedRfidAssignmentsCount: number;
    revokedDevicesCount: number;
  }> {
    return withDeletionLock(`target:${params.organizationId}:${params.customerId}`, () =>
      this.executeCustomerSoftDeletionInTenantLocked(params)
    );
  }

  private async executeCustomerSoftDeletionInTenantLocked(params: {
    customerId: string;
    organizationId: string;
    actorUserId: string;
    actorRole: string;
    actorCenterIds: string[];
    isOrgWideActor: boolean;
    reason?: string;
    scope?: DeletionRequestScope;
    forceDeviceRevocationIfNoRemainingActiveContexts?: boolean;
    ipAddress?: string;
  }): Promise<{
    organizationId: string;
    customerId: string;
    centerId: string | null;
    mobileNumber: string | null;
    softDeleted: boolean;
    performedSoftDeleteNow: boolean;
    revokedBiometricsCount: number;
    revokedConsentsCount: number;
    revokedRfidAssignmentsCount: number;
    revokedDevicesCount: number;
  }> {
    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const cleanReason = (params.reason || 'Account deletion executed by authorized administrator').trim();
    const scope = params.scope || 'FULL_ACCOUNT';

    const tenantResult = await tenantDb.withTransaction(async (tx) => {
      const custRes = await tx.query(
        `SELECT id, organization_id, primary_center_id, normalized_mobile_number, status, is_deleted
         FROM customers
         WHERE id = $1
         FOR UPDATE;`,
        [params.customerId]
      );

      if (custRes.rows.length === 0) {
        throw new NotFoundError('Customer not found', 'CUSTOMER_NOT_FOUND');
      }

      const cust = custRes.rows[0];
      if (
        String(cust.organization_id) !== params.organizationId &&
        String(params.actorRole || '').toUpperCase() !== 'SUPER_ADMIN'
      ) {
        throw new ForbiddenError('Cross-dairy modification blocked', 'CROSS_DAIRY_FORBIDDEN');
      }

      const custOrgId = String(cust.organization_id);
      const centerId = cust.primary_center_id ? String(cust.primary_center_id) : null;

      if (!params.isOrgWideActor && (!centerId || !params.actorCenterIds.includes(centerId))) {
        throw new ForbiddenError(
          'Cross-center customer deletion blocked: customer does not belong to your assigned center(s).',
          'CROSS_CENTER_FORBIDDEN'
        );
      }

      const alreadySoftDeleted =
        Boolean(cust.is_deleted) || String(cust.status || '').toUpperCase() === 'SOFT_DELETED';
      const tenantActorId = await this.resolveTenantUserActorId(tx, params.actorUserId);
      const emptyBytes = Buffer.alloc(0);

      // 1. Wipe all non-erased face templates and mark PERMANENTLY_ERASED
      const erasedBioRes = await tx.query(
        `UPDATE face_enrollments
         SET status = 'PERMANENTLY_ERASED',
             embedding_encrypted = $1,
             embedding_iv = $1,
             embedding_auth_tag = $1,
             erased_at = COALESCE(erased_at, NOW()),
             erased_by = COALESCE(erased_by, $2),
             erasure_reason = COALESCE(erasure_reason, $3)
         WHERE customer_id = $4
           AND status <> 'PERMANENTLY_ERASED'
         RETURNING id;`,
        [emptyBytes, tenantActorId, cleanReason, params.customerId]
      );

      // 2. Revoke active biometric/operational consents
      const revConsentRes = await tx.query(
        `UPDATE customer_consent_records
         SET consent_granted = FALSE,
             revoked_at = COALESCE(revoked_at, NOW()),
             revocation_reason = COALESCE(revocation_reason, $2)
         WHERE customer_id = $1
           AND consent_granted = TRUE
         RETURNING id;`,
        [params.customerId, cleanReason]
      );

      // 3. Mark biometric retention records erased
      const retRes = await tx.query(
        `UPDATE biometric_retention_records
         SET retention_status = 'ERASED'
         WHERE customer_id = $1
           AND retention_status <> 'ERASED'
         RETURNING id;`,
        [params.customerId]
      );

      let revokedRfidCount = 0;
      let performedSoftDeleteNow = false;

      if (scope === 'FULL_ACCOUNT') {
        const rfidRes = await tx.query(
          `UPDATE rfid_card_assignments
           SET is_active = FALSE,
               revoked_at = COALESCE(revoked_at, NOW()),
               revoked_by = COALESCE(revoked_by, $2),
               revocation_reason = COALESCE(revocation_reason, $3)
           WHERE customer_id = $1
             AND is_active = TRUE
           RETURNING id;`,
          [params.customerId, tenantActorId, cleanReason]
        );
        revokedRfidCount = rfidRes.rows.length;

        if (!alreadySoftDeleted) {
          const custUpd = await tx.query(
            `UPDATE customers
             SET is_deleted = TRUE,
                 status = 'SOFT_DELETED',
                 deleted_at = COALESCE(deleted_at, NOW()),
                 deleted_by = COALESCE(deleted_by, $2),
                 deletion_reason = $3,
                 updated_at = NOW()
             WHERE id = $1
               AND organization_id = $4
               AND (is_deleted = FALSE OR COALESCE(status, '') <> 'SOFT_DELETED')
             RETURNING id;`,
            [params.customerId, tenantActorId, cleanReason, custOrgId]
          );
          performedSoftDeleteNow = custUpd.rows.length > 0;
        }
      }

      const didMutate =
        performedSoftDeleteNow ||
        erasedBioRes.rows.length > 0 ||
        revConsentRes.rows.length > 0 ||
        retRes.rows.length > 0 ||
        revokedRfidCount > 0;

      // 4. Immutable compliance audit log (written only when state actually changed; ledgers preserved untouched)
      if (didMutate) {
        await tx.query(
          `INSERT INTO audit_logs (
             id, organization_id, center_id, user_id, action, entity_type, entity_id, old_values, new_values, ip_address, created_at
           ) VALUES ($1, $2, $3, $4, $5, 'CUSTOMER', $6, $7::jsonb, $8::jsonb, $9, NOW());`,
          [
            crypto.randomUUID(),
            custOrgId,
            centerId,
            tenantActorId,
            scope === 'BIOMETRIC_ONLY' ? 'CUSTOMER_BIOMETRICS_PURGED' : 'CUSTOMER_SOFT_DELETED',
            params.customerId,
            JSON.stringify({ previousStatus: cust.status, wasDeleted: Boolean(cust.is_deleted) }),
            JSON.stringify({
              scope,
              reason: cleanReason,
              actorUserId: params.actorUserId,
              actorRole: params.actorRole,
              revokedBiometricsCount: erasedBioRes.rows.length,
              revokedConsentsCount: revConsentRes.rows.length,
              revokedRfidAssignmentsCount: revokedRfidCount,
              financialLedgerRetained: true,
            }),
            params.ipAddress || null,
          ]
        );
      }

      if (scope === 'FULL_ACCOUNT' && performedSoftDeleteNow) {
        try {
          await tx.query(
            `INSERT INTO customer_notifications (
               id, organization_id, customer_id, title, message, notification_type, metadata
             ) VALUES ($1, $2, $3, $4, $5, 'GENERAL_ANNOUNCEMENT', $6::jsonb);`,
            [
              crypto.randomUUID(),
              custOrgId,
              params.customerId,
              'Account Deletion Completed',
              'Your DDFarm account access and biometric templates have been revoked. Statutory cooperative ledger archives remain preserved as required by law.',
              JSON.stringify({ event: 'ACCOUNT_DELETION_COMPLETED', scope }),
            ]
          );
        } catch {
          // Notification table is best-effort in stripped schemas
        }
      }

      return {
        organizationId: custOrgId,
        customerId: String(cust.id),
        centerId,
        mobileNumber: cust.normalized_mobile_number ? String(cust.normalized_mobile_number) : null,
        softDeleted: scope === 'FULL_ACCOUNT' ? performedSoftDeleteNow || alreadySoftDeleted : false,
        performedSoftDeleteNow,
        revokedBiometricsCount: erasedBioRes.rows.length,
        revokedConsentsCount: revConsentRes.rows.length,
        revokedRfidAssignmentsCount: revokedRfidCount,
      };
    });

    let revokedDevicesCount = 0;
    if (scope === 'FULL_ACCOUNT') {
      await db.query(
        `UPDATE customer_dairy_memberships
         SET membership_status = 'SUSPENDED',
             updated_at = NOW()
         WHERE organization_id = $1
           AND tenant_customer_id = $2
           AND membership_status <> 'SUSPENDED';`,
        [tenantResult.organizationId, tenantResult.customerId]
      );

      const shouldCheckDevices = params.forceDeviceRevocationIfNoRemainingActiveContexts !== false;
      if (shouldCheckDevices && tenantResult.mobileNumber) {
        revokedDevicesCount = await this.revokeDevicesIfNoRemainingActiveContexts({
          mobileNumber: tenantResult.mobileNumber,
          reason: cleanReason,
          ipAddress: params.ipAddress,
        });
      }
    }

    return {
      ...tenantResult,
      revokedDevicesCount,
    };
  }

  private async revokeDevicesIfNoRemainingActiveContexts(params: {
    mobileNumber: string;
    reason: string;
    ipAddress?: string;
  }): Promise<number> {
    const { e164, clean10 } = normalizeCanonicalPhone(params.mobileNumber);
    return withDeletionLock(`device:${e164}`, async () => {
      const remMem = await db.query(
        `SELECT m.id
         FROM customer_dairy_memberships m
         JOIN global_customer_identities g ON g.id = m.global_customer_id
         WHERE (g.normalized_mobile_number = $1 OR g.normalized_mobile_number = $2)
           AND m.membership_status IN ('APPROVED', 'PENDING_APPROVAL');`,
        [e164, clean10]
      );
      const remBuyer = await db.query(
        `SELECT bm.id
         FROM customer_buyer_memberships bm
         JOIN global_customer_identities g ON g.id = bm.global_customer_id
         WHERE (g.normalized_mobile_number = $1 OR g.normalized_mobile_number = $2)
           AND bm.membership_status IN ('ACTIVE', 'PENDING_APPROVAL')
           AND bm.revoked_at IS NULL;`,
        [e164, clean10]
      );
      const remStaff = await db.query(
        `SELECT id
         FROM users
         WHERE (normalized_mobile_number = $1 OR normalized_mobile_number = $2 OR phone_number = $1 OR phone_number = $2)
           AND status = 'ACTIVE';`,
        [e164, clean10]
      );

      if (remMem.rows.length === 0 && remBuyer.rows.length === 0 && remStaff.rows.length === 0) {
        const devRev = await personalDeviceService.revokeAllDevicesForAccountDeletion({
          phone: e164,
          reason: params.reason,
          ipAddress: params.ipAddress,
        });
        return devRev.revokedCount;
      }
      return 0;
    });
  }

  public async listDeletionRequestsForActor(params: {
    actorRole: string;
    actorOrganizationId?: string | null;
    actorCenterIds: string[];
    isOrgWideActor: boolean;
    statusFilter?: string;
  }): Promise<AdminDeletionRequestDTO[]> {
    const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(
      String(params.actorRole || '').toUpperCase()
    );
    if (!isPlatform && !params.actorOrganizationId) {
      throw new ForbiddenError('Organization context required for deletion request review.');
    }

    const res = await db.query(
      `SELECT * FROM account_deletion_requests ORDER BY created_at DESC LIMIT 200;`
    );

    const statusUpper = params.statusFilter ? params.statusFilter.trim().toUpperCase() : null;
    const output: AdminDeletionRequestDTO[] = [];

    for (const row of res.rows as any[]) {
      if (statusUpper && String(row.status).toUpperCase() !== statusUpper) {
        continue;
      }
      if (isPlatform) {
        output.push(this.buildAdminRequestDto(row));
        continue;
      }
      const targets = parseJsonField<LinkedTenantDeletionTarget[]>(row.linked_tenants, []);
      const hasOrgMatch = targets.some((t) => {
        if (t.organizationId !== params.actorOrganizationId) return false;
        if (!params.isOrgWideActor) {
          return Boolean(t.centerId && params.actorCenterIds.includes(t.centerId));
        }
        return true;
      });
      if (!hasOrgMatch) continue;
      output.push(
        this.buildAdminRequestDto(row, {
          restrictToOrganizationId: params.actorOrganizationId!,
          allowedCenterIds: params.actorCenterIds,
          isOrgWideActor: params.isOrgWideActor,
        })
      );
    }

    return output;
  }

  public async getDeletionRequestDetailForActor(params: {
    requestId: string;
    actorRole: string;
    actorOrganizationId?: string | null;
    actorCenterIds: string[];
    isOrgWideActor: boolean;
  }): Promise<{ request: AdminDeletionRequestDTO; auditEvents: AccountDeletionAuditEventDTO[] }> {
    const res = await db.query(
      `SELECT * FROM account_deletion_requests WHERE id = $1 LIMIT 1;`,
      [params.requestId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Account deletion request not found.', 'DELETION_REQUEST_NOT_FOUND');
    }
    const row = res.rows[0];
    const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(
      String(params.actorRole || '').toUpperCase()
    );
    const targets = parseJsonField<LinkedTenantDeletionTarget[]>(row.linked_tenants, []);

    if (!isPlatform) {
      const orgMatch = targets.some((t) => t.organizationId === params.actorOrganizationId);
      if (!orgMatch) {
        throw new ForbiddenError(
          'Cross-dairy deletion request access blocked.',
          'CROSS_DAIRY_FORBIDDEN'
        );
      }
      if (!params.isOrgWideActor) {
        const centerMatch = targets.some(
          (t) =>
            t.organizationId === params.actorOrganizationId &&
            Boolean(t.centerId && params.actorCenterIds.includes(t.centerId))
        );
        if (!centerMatch) {
          throw new ForbiddenError(
            'Cross-center deletion request access blocked.',
            'CROSS_CENTER_FORBIDDEN'
          );
        }
      }
    }

    const eventsRes = await db.query(
      `SELECT *
       FROM account_deletion_audit_events
       WHERE deletion_request_id = $1
       ORDER BY created_at ASC;`,
      [params.requestId]
    );
    const auditEvents: AccountDeletionAuditEventDTO[] = (eventsRes.rows as any[])
      .filter(
        (ev) =>
          isPlatform ||
          !ev.organization_id ||
          String(ev.organization_id) === params.actorOrganizationId
      )
      .map((ev) => ({
        id: String(ev.id),
        deletionRequestId: String(ev.deletion_request_id),
        organizationId: ev.organization_id ? String(ev.organization_id) : null,
        actorType: String(ev.actor_type),
        actorId: ev.actor_id ? String(ev.actor_id) : null,
        eventType: String(ev.event_type),
        details: parseJsonField<Record<string, unknown> | null>(ev.details, null),
        createdAt: toIso(ev.created_at),
      }));

    return {
      request: isPlatform
        ? this.buildAdminRequestDto(row)
        : this.buildAdminRequestDto(row, {
            restrictToOrganizationId: params.actorOrganizationId!,
            allowedCenterIds: params.actorCenterIds,
            isOrgWideActor: params.isOrgWideActor,
          }),
      auditEvents,
    };
  }

  /**
   * Executes authorized deletion completion across scoped tenant(s), revoking biometrics and devices,
   * soft-deleting customer identity, resolving linked helpdesk tickets, preserving statutory financial ledgers,
   * and recording failure/retry telemetry on transient failure.
   */
  public async completeDeletionRequest(params: {
    requestId: string;
    actorUserId: string;
    actorRole: string;
    actorOrganizationId?: string | null;
    actorCenterIds: string[];
    isOrgWideActor: boolean;
    completionNotes?: string;
    ipAddress?: string;
    simulateTransientFailure?: boolean;
  }): Promise<{
    request: AdminDeletionRequestDTO;
    summary: DeletionCompletionSummary;
    alreadyCompleted: boolean;
  }> {
    const upperRole = String(params.actorRole || '').toUpperCase();
    const isPlatform = upperRole === 'SUPER_ADMIN' || upperRole === 'PLATFORM_OPERATOR';
    const auditActorType = isPlatform ? 'PLATFORM_ADMIN' : 'DAIRY_ADMIN';
    const emptySummary = (): DeletionCompletionSummary => ({
      softDeletedCustomersCount: 0,
      revokedBiometricsCount: 0,
      revokedConsentsCount: 0,
      revokedRfidAssignmentsCount: 0,
      revokedDevicesCount: 0,
      financialLedgerRetained: true,
      auditHistoryRetained: true,
    });
    const toActorDto = (row: any) =>
      isPlatform
        ? this.buildAdminRequestDto(row)
        : this.buildAdminRequestDto(row, {
            restrictToOrganizationId: params.actorOrganizationId || undefined,
            allowedCenterIds: params.actorCenterIds,
            isOrgWideActor: params.isOrgWideActor,
          });

    // Phase 1: Short row-locked claim on control-plane request (never holds TX open across tenant DBs)
    const claim = await withDeletionLock(`req:${params.requestId}`, async () =>
      db.withTransaction(async (tx) => {
        const reqRes = await tx.query(
          `SELECT * FROM account_deletion_requests WHERE id = $1 FOR UPDATE;`,
          [params.requestId]
        );
        if (reqRes.rows.length === 0) {
          throw new NotFoundError('Account deletion request not found.', 'DELETION_REQUEST_NOT_FOUND');
        }
        const row = reqRes.rows[0];
        const scope = String(row.scope || 'FULL_ACCOUNT') as DeletionRequestScope;
        const targets = parseJsonField<LinkedTenantDeletionTarget[]>(row.linked_tenants, []);

        if (String(row.status) === 'COMPLETED') {
          return {
            alreadyCompleted: true as const,
            row,
            scope,
            authorizedTargets: [] as LinkedTenantDeletionTarget[],
            pendingTargets: [] as LinkedTenantDeletionTarget[],
          };
        }

        const authorizedTargets = isPlatform
          ? targets
          : targets.filter((t) => t.organizationId === params.actorOrganizationId);

        if (!isPlatform && authorizedTargets.length === 0) {
          throw new ForbiddenError(
            'Cross-dairy deletion execution blocked: request has no linked customer in your dairy.',
            'CROSS_DAIRY_FORBIDDEN'
          );
        }

        if (!isPlatform && !params.isOrgWideActor) {
          const centerMatch = authorizedTargets.some(
            (t) => t.centerId && params.actorCenterIds.includes(t.centerId)
          );
          if (!centerMatch) {
            throw new ForbiddenError(
              'Cross-center deletion execution blocked: customer belongs outside your assigned center(s).',
              'CROSS_CENTER_FORBIDDEN'
            );
          }
        }

        if (process.env['NODE_ENV'] === 'test' && params.simulateTransientFailure) {
          const failMessage = 'Simulated transient failure during deletion completion.';
          await tx.query(
            `UPDATE account_deletion_requests
             SET status = 'FAILED',
                 failure_reason = $1,
                 retry_count = retry_count + 1,
                 updated_at = $2::timestamptz
             WHERE id = $3 AND status <> 'COMPLETED';`,
            [failMessage, getServerNow().toISOString(), params.requestId]
          );
          await this.appendAuditEvent(
            {
              deletionRequestId: params.requestId,
              organizationId: params.actorOrganizationId || null,
              actorType: auditActorType,
              actorId: params.actorUserId,
              eventType: 'REQUEST_FAILED',
              details: { error: failMessage },
            },
            tx
          );
          throw new DomainError(failMessage, 'DELETION_TRANSIENT_FAILURE', 503);
        }

        const pendingTargets = authorizedTargets.filter((t) => !isTargetCompletedForScope(t, scope));
        if (pendingTargets.length > 0 && String(row.status) !== 'IN_PROGRESS') {
          await tx.query(
            `UPDATE account_deletion_requests
             SET status = 'IN_PROGRESS',
                 updated_at = $1::timestamptz
             WHERE id = $2 AND status <> 'COMPLETED';`,
            [getServerNow().toISOString(), params.requestId]
          );
        }

        return {
          alreadyCompleted: false as const,
          row,
          scope,
          authorizedTargets,
          pendingTargets,
        };
      })
    );

    if (claim.alreadyCompleted) {
      return {
        request: toActorDto(claim.row),
        summary: parseJsonField<DeletionCompletionSummary>(claim.row.completion_summary, emptySummary()),
        alreadyCompleted: true,
      };
    }

    const { scope, pendingTargets } = claim;
    const referenceCode = String(claim.row.reference_code);
    const mobileNumber = String(claim.row.normalized_mobile_number);
    const reasonText =
      params.completionNotes?.trim() || `Compliance deletion request ${referenceCode} fulfilled`;

    interface ExecutedTargetResult {
      organizationId: string;
      customerId: string;
      performedSoftDeleteNow: boolean;
      softDeleted: boolean;
      revokedBiometricsCount: number;
      revokedConsentsCount: number;
      revokedRfidAssignmentsCount: number;
    }

    const executedResults = new Map<string, ExecutedTargetResult>();

    try {
      // Phase 2: Per-target serialized execution across linked tenants (never blocks sibling dairies)
      for (const target of pendingTargets) {
        const targetKey = `${target.organizationId}:${target.customerId}`;
        const execOutcome = await withDeletionLock(`target:${targetKey}`, async () => {
          // Re-verify fresh control-plane state under target lock so concurrent same-org calls short-circuit
          const freshCheck = await db.query(
            `SELECT status, linked_tenants FROM account_deletion_requests WHERE id = $1 LIMIT 1;`,
            [params.requestId]
          );
          if (freshCheck.rows.length > 0) {
            const freshRow = freshCheck.rows[0];
            if (String(freshRow.status) === 'COMPLETED') {
              return null;
            }
            const freshTargets = parseJsonField<LinkedTenantDeletionTarget[]>(freshRow.linked_tenants, []);
            const freshTarget = freshTargets.find(
              (ft) => ft.organizationId === target.organizationId && ft.customerId === target.customerId
            );
            if (freshTarget && isTargetCompletedForScope(freshTarget, scope)) {
              return null;
            }
          }

          const execRes = await this.executeCustomerSoftDeletionInTenantLocked({
            customerId: target.customerId,
            organizationId: target.organizationId,
            actorUserId: params.actorUserId,
            actorRole: params.actorRole,
            actorCenterIds: isPlatform ? [] : params.actorCenterIds,
            isOrgWideActor: isPlatform || params.isOrgWideActor,
            reason: reasonText,
            scope,
            forceDeviceRevocationIfNoRemainingActiveContexts: false,
            ipAddress: params.ipAddress,
          });

          if (target.ticketId) {
            try {
              const tenantDb = await tenantDbManager.getStrictTenantDb(target.organizationId);
              await tenantDb.query(
                `UPDATE dairy_support_tickets
                 SET status = 'RESOLVED',
                     resolved_at = COALESCE(resolved_at, NOW()),
                     resolution_summary = $1,
                     updated_at = NOW()
                 WHERE id = $2
                   AND organization_id = $3
                   AND status NOT IN ('RESOLVED', 'CLOSED');`,
                [
                  `Compliance request ${referenceCode} executed: biometric templates wiped, sessions revoked, ledger preserved.`,
                  target.ticketId,
                  target.organizationId,
                ]
              );
            } catch {
              // Non-fatal if tenant ticket was closed manually
            }
          }

          return {
            organizationId: execRes.organizationId,
            customerId: execRes.customerId,
            performedSoftDeleteNow: execRes.performedSoftDeleteNow,
            softDeleted: execRes.softDeleted,
            revokedBiometricsCount: execRes.revokedBiometricsCount,
            revokedConsentsCount: execRes.revokedConsentsCount,
            revokedRfidAssignmentsCount: execRes.revokedRfidAssignmentsCount,
          };
        });

        if (execOutcome) {
          executedResults.set(targetKey, execOutcome);
        }
      }

      // Phase 3: Atomic target merge + conditional global device revocation after final linked dairy completes
      const phase3Result = await withDeletionLock(`req:${params.requestId}`, async () => {
        const now = getServerNow();
        const nowIso = now.toISOString();

        // 3A. Merge executed targets onto authoritative DB row inside short row-locked transaction
        const mergeState = await db.withTransaction(async (tx) => {
          const freshRes = await tx.query(
            `SELECT * FROM account_deletion_requests WHERE id = $1 FOR UPDATE;`,
            [params.requestId]
          );
          const freshRow = freshRes.rows[0];
          if (String(freshRow.status) === 'COMPLETED') {
            return {
              alreadyCompleted: true as const,
              updatedRow: freshRow,
              summary: parseJsonField<DeletionCompletionSummary>(freshRow.completion_summary, emptySummary()),
              allTargetsDone: true,
              mergedAnyTarget: false,
            };
          }

          const currentTargets = parseJsonField<LinkedTenantDeletionTarget[]>(freshRow.linked_tenants, []);
          const currentSummary = parseJsonField<DeletionCompletionSummary>(
            freshRow.completion_summary,
            emptySummary()
          );
          let mergedAnyTarget = false;

          for (const currTarget of currentTargets) {
            const key = `${currTarget.organizationId}:${currTarget.customerId}`;
            const execRes = executedResults.get(key);
            if (!execRes) continue;
            if (isTargetCompletedForScope(currTarget, scope)) {
              continue;
            }

            currTarget.softDeleted =
              scope === 'FULL_ACCOUNT' ? execRes.softDeleted : currTarget.softDeleted;
            currTarget.biometricsErased = true;
            currTarget.completedAt = currTarget.completedAt || nowIso;
            mergedAnyTarget = true;

            currentSummary.softDeletedCustomersCount += execRes.performedSoftDeleteNow ? 1 : 0;
            currentSummary.revokedBiometricsCount += execRes.revokedBiometricsCount;
            currentSummary.revokedConsentsCount += execRes.revokedConsentsCount;
            currentSummary.revokedRfidAssignmentsCount += execRes.revokedRfidAssignmentsCount;

            if (execRes.revokedBiometricsCount > 0) {
              await this.appendAuditEvent(
                {
                  deletionRequestId: params.requestId,
                  organizationId: currTarget.organizationId,
                  actorType: auditActorType,
                  actorId: params.actorUserId,
                  eventType: 'BIOMETRICS_REVOKED',
                  details: {
                    customerId: currTarget.customerId,
                    revokedBiometricsCount: execRes.revokedBiometricsCount,
                    revokedConsentsCount: execRes.revokedConsentsCount,
                  },
                },
                tx
              );
            }
            if (execRes.performedSoftDeleteNow) {
              await this.appendAuditEvent(
                {
                  deletionRequestId: params.requestId,
                  organizationId: currTarget.organizationId,
                  actorType: auditActorType,
                  actorId: params.actorUserId,
                  eventType: 'CUSTOMER_SOFT_DELETED',
                  details: {
                    customerId: currTarget.customerId,
                    revokedRfidAssignmentsCount: execRes.revokedRfidAssignmentsCount,
                    financialLedgerRetained: true,
                  },
                },
                tx
              );
            }
          }

          const allTargetsDone =
            currentTargets.length === 0 ||
            currentTargets.every((t) => isTargetCompletedForScope(t, scope));

          const updMid = await tx.query(
            `UPDATE account_deletion_requests
             SET status = CASE WHEN status = 'COMPLETED' THEN status ELSE 'IN_PROGRESS' END,
                 linked_tenants = $1::jsonb,
                 completion_summary = $2::jsonb,
                 updated_at = $3::timestamptz
             WHERE id = $4
             RETURNING *;`,
            [JSON.stringify(currentTargets), JSON.stringify(currentSummary), nowIso, params.requestId]
          );

          return {
            alreadyCompleted: false as const,
            updatedRow: updMid.rows[0],
            summary: currentSummary,
            allTargetsDone,
            mergedAnyTarget,
          };
        });

        if (mergeState.alreadyCompleted) {
          return {
            row: mergeState.updatedRow,
            summary: mergeState.summary,
            alreadyCompleted: true,
          };
        }

        if (!mergeState.allTargetsDone) {
          return {
            row: mergeState.updatedRow,
            summary: mergeState.summary,
            alreadyCompleted: pendingTargets.length > 0 && !mergeState.mergedAnyTarget,
          };
        }

        // 3B. Finalize global device revocation ONCE outside the final DB commit transaction
        let finalDevicesRevokedCount = 0;
        if (scope === 'FULL_ACCOUNT') {
          finalDevicesRevokedCount = await this.revokeDevicesIfNoRemainingActiveContexts({
            mobileNumber,
            reason: reasonText,
            ipAddress: params.ipAddress,
          });
        }

        // 3C. Atomically transition to COMPLETED exactly once under FOR UPDATE lock
        return db.withTransaction(async (tx) => {
          const finalRes = await tx.query(
            `SELECT * FROM account_deletion_requests WHERE id = $1 FOR UPDATE;`,
            [params.requestId]
          );
          const finalRow = finalRes.rows[0];
          if (String(finalRow.status) === 'COMPLETED') {
            return {
              row: finalRow,
              summary: parseJsonField<DeletionCompletionSummary>(
                finalRow.completion_summary,
                emptySummary()
              ),
              alreadyCompleted: true,
            };
          }

          const finalTargets = parseJsonField<LinkedTenantDeletionTarget[]>(finalRow.linked_tenants, []);
          const finalSummary = parseJsonField<DeletionCompletionSummary>(
            finalRow.completion_summary,
            emptySummary()
          );

          if (finalDevicesRevokedCount > 0) {
            finalSummary.revokedDevicesCount += finalDevicesRevokedCount;
            for (const ft of finalTargets) {
              ft.devicesRevoked = true;
            }
            const deviceAuditOrgId =
              finalTargets.length === 1
                ? finalTargets[0]!.organizationId
                : params.actorOrganizationId || null;
            await this.appendAuditEvent(
              {
                deletionRequestId: params.requestId,
                organizationId: deviceAuditOrgId,
                actorType: auditActorType,
                actorId: params.actorUserId,
                eventType: 'DEVICES_REVOKED',
                details: { revokedDevicesCount: finalDevicesRevokedCount },
              },
              tx
            );
          }

          const ctrlActorRes = await tx.query(
            `SELECT id FROM users WHERE id = $1 LIMIT 1;`,
            [params.actorUserId]
          );
          const completedByVal = ctrlActorRes.rows.length > 0 ? params.actorUserId : null;

          const doneUpd = await tx.query(
            `UPDATE account_deletion_requests
             SET status = 'COMPLETED',
                 linked_tenants = $1::jsonb,
                 completion_summary = $2::jsonb,
                 completed_at = COALESCE(completed_at, $3::timestamptz),
                 completed_by = COALESCE(completed_by, $4),
                 failure_reason = NULL,
                 updated_at = $3::timestamptz
             WHERE id = $5
               AND status <> 'COMPLETED'
             RETURNING *;`,
            [
              JSON.stringify(finalTargets),
              JSON.stringify(finalSummary),
              nowIso,
              completedByVal,
              params.requestId,
            ]
          );

          if (doneUpd.rows.length === 0) {
            const latest = await tx.query(
              `SELECT * FROM account_deletion_requests WHERE id = $1 LIMIT 1;`,
              [params.requestId]
            );
            return {
              row: latest.rows[0],
              summary: finalSummary,
              alreadyCompleted: true,
            };
          }

          await this.appendAuditEvent(
            {
              deletionRequestId: params.requestId,
              actorType: auditActorType,
              actorId: params.actorUserId,
              eventType: 'REQUEST_COMPLETED',
              details: { ...finalSummary },
            },
            tx
          );

          return {
            row: doneUpd.rows[0],
            summary: finalSummary,
            alreadyCompleted: pendingTargets.length > 0 && !mergeState.mergedAnyTarget,
          };
        });
      });

      return {
        request: toActorDto(phase3Result.row),
        summary: phase3Result.summary,
        alreadyCompleted: phase3Result.alreadyCompleted,
      };
    } catch (err: any) {
      const failMessage = err instanceof Error ? err.message : 'Unknown deletion execution error';
      await withDeletionLock(`req:${params.requestId}`, async () =>
        db.withTransaction(async (tx) => {
          const upd = await tx.query(
            `UPDATE account_deletion_requests
             SET status = 'FAILED',
                 failure_reason = $1,
                 retry_count = retry_count + 1,
                 updated_at = $2::timestamptz
             WHERE id = $3
               AND status <> 'COMPLETED'
             RETURNING id;`,
            [failMessage.slice(0, 500), getServerNow().toISOString(), params.requestId]
          );
          if (upd.rows.length > 0) {
            await this.appendAuditEvent(
              {
                deletionRequestId: params.requestId,
                organizationId: params.actorOrganizationId || null,
                actorType: auditActorType,
                actorId: params.actorUserId,
                eventType: 'REQUEST_FAILED',
                details: { error: failMessage },
              },
              tx
            );
          }
        })
      ).catch(() => {});

      throw err;
    }
  }

  /**
   * Flags and escalates overdue open account deletion requests whose internal target SLA (`sla_due_at`) has elapsed.
   */
  /**
   * Flags and escalates overdue open account deletion requests whose internal target SLA (`sla_due_at`) has elapsed.
   * Note: Currently invoked explicitly via authenticated POST /api/v1/customers/deletion-requests/evaluate-overdue;
   * automated periodic execution requires wiring an external scheduler or leader-locked background worker.
   */
  public async evaluateOverdueDeletionRequests(params: {
    actorRole: string;
    actorUserId: string;
    actorOrganizationId?: string | null;
    now?: Date;
  }): Promise<{ escalatedCount: number; escalatedReferenceCodes: string[] }> {
    return withDeletionLock('overdue-escalation-sweep', async () => {
      const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(
        String(params.actorRole || '').toUpperCase()
      );
      const evalNow = getServerNow(params.now);

      const openRes = await db.query(
        `SELECT *
         FROM account_deletion_requests
         WHERE status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'FAILED')
           AND overdue_escalated_at IS NULL
           AND sla_due_at < $1::timestamptz;`,
        [evalNow.toISOString()]
      );

      const escalatedReferenceCodes: string[] = [];

      for (const row of openRes.rows as any[]) {
        const targets = parseJsonField<LinkedTenantDeletionTarget[]>(row.linked_tenants, []);
        if (
          !isPlatform &&
          params.actorOrganizationId &&
          !targets.some((t) => t.organizationId === params.actorOrganizationId)
        ) {
          continue;
        }

        const escalationNote = `Escalated after exceeding internal ${row.sla_target_days || INTERNAL_DELETION_SLA_DAYS}-day SLA target (${toIso(row.sla_due_at)}).`;
        const claimRes = await db.query(
          `UPDATE account_deletion_requests
           SET overdue_escalated_at = $1::timestamptz,
               escalation_notes = $2,
               updated_at = $1::timestamptz
           WHERE id = $3
             AND overdue_escalated_at IS NULL
             AND status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'FAILED')
           RETURNING id;`,
          [evalNow.toISOString(), escalationNote, row.id]
        );
        if (claimRes.rows.length === 0) {
          continue;
        }

        for (const target of targets) {
          if (!target.ticketId) continue;
          try {
            const tenantDb = await tenantDbManager.getStrictTenantDb(target.organizationId);
            await tenantDb.query(
              `UPDATE dairy_support_tickets
               SET escalation_target = 'PLATFORM',
                   escalation_level = CASE WHEN escalation_level < 1 THEN 1 ELSE escalation_level END,
                   escalated_to_platform_at = COALESCE(escalated_to_platform_at, $1::timestamptz),
                   escalation_reason = COALESCE(escalation_reason, $2),
                   sla_breached_flag = TRUE,
                   updated_at = $1::timestamptz
               WHERE id = $3 AND organization_id = $4;`,
              [evalNow.toISOString(), escalationNote, target.ticketId, target.organizationId]
            );
          } catch {
            // Non-fatal
          }
        }

        await this.appendAuditEvent({
          deletionRequestId: String(row.id),
          organizationId: isPlatform ? null : params.actorOrganizationId || null,
          actorType: 'SYSTEM_ESCALATOR',
          actorId: params.actorUserId,
          eventType: 'OVERDUE_ESCALATED',
          details: {
            referenceCode: String(row.reference_code),
            slaDueAt: toIso(row.sla_due_at),
            evaluatedAt: evalNow.toISOString(),
          },
        });

        escalatedReferenceCodes.push(String(row.reference_code));
      }

      return {
        escalatedCount: escalatedReferenceCodes.length,
        escalatedReferenceCodes,
      };
    });
  }
}

export const accountDeletionService = new AccountDeletionService();

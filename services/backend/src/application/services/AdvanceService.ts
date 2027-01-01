import crypto from 'node:crypto';
import type pg from 'pg';
import {
  AdvanceRecoveryType,
  AdvanceStatus,
  CustomerAdvanceDetailDTO,
  AdvanceRecoveryRecordDTO,
  AdvanceInstallmentDTO,
  DEFAULT_DAIRY_TIMEZONE,
  formatDateInTimeZone,
  fromPaise,
  roundHalfUp,
  toPaiseHalfUp,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/app-error.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';

const PLATFORM_PROHIBITED_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);
const ADVANCE_OWNER_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER']);
const ADVANCE_APPROVE_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'CENTER_MANAGER',
  'SUPERVISOR',
]);
const ADVANCE_DISBURSE_RECOVER_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'CENTER_MANAGER',
  'ACCOUNTANT',
]);
const ADVANCE_STAFF_REQUEST_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'CENTER_MANAGER',
  'SUPERVISOR',
  'COLLECTION_OPERATOR',
]);
const DAIRY_WIDE_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'ACCOUNTANT',
]);

function toDateOnly(v: unknown): string {
  if (!v) return new Date().toISOString().slice(0, 10);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function toIso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function addMonthsIso(isoDate: string, monthsToAdd: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr || 2027);
  const m = Number(mStr || 1) - 1;
  const d = Number(dStr || 1);
  const totalMonths = y * 12 + m + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const daysInTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTarget);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function addDaysIso(isoDate: string, daysToAdd: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00.000Z`);
  return new Date(ms + daysToAdd * 86400000).toISOString().slice(0, 10);
}

export function buildInstallmentSchedulePaise(params: {
  principalPaise: number;
  installmentCount: number;
  firstDueDate: string;
  frequency?: 'MONTHLY' | 'FORTNIGHTLY' | 'TEN_DAY' | 'DAILY' | 'ONE_TIME';
}): Array<{ installmentNumber: number; dueDate: string; principalPaise: number; principalAmount: number }> {
  const count = Math.max(1, Math.trunc(params.installmentCount));
  const totalPaise = Math.trunc(params.principalPaise);
  if (totalPaise <= 0) {
    throw new BadRequestError('Advance principal must be strictly positive to build installment schedule.');
  }
  const frequency = params.frequency || 'MONTHLY';
  const basePaise = Math.floor(totalPaise / count);
  const remainderPaise = totalPaise - basePaise * count;
  const schedule: Array<{ installmentNumber: number; dueDate: string; principalPaise: number; principalAmount: number }> = [];

  for (let i = 0; i < count; i++) {
    // Deterministic remainder: assign extra 1 paisa each to the final `remainderPaise` installments
    // so earlier installments are equal and total equals EXACTLY principalPaise (e.g. 1000/3 -> 333.33, 333.33, 333.34).
    const extra = i >= count - remainderPaise ? 1 : 0;
    const instPaise = basePaise + extra;
    let dueDate = params.firstDueDate;
    if (i > 0) {
      if (frequency === 'MONTHLY') dueDate = addMonthsIso(params.firstDueDate, i);
      else if (frequency === 'FORTNIGHTLY') dueDate = addDaysIso(params.firstDueDate, i * 15);
      else if (frequency === 'TEN_DAY') dueDate = addDaysIso(params.firstDueDate, i * 10);
      else if (frequency === 'DAILY') dueDate = addDaysIso(params.firstDueDate, i);
      else dueDate = addMonthsIso(params.firstDueDate, i);
    }
    schedule.push({
      installmentNumber: i + 1,
      dueDate,
      principalPaise: instPaise,
      principalAmount: fromPaise(instPaise),
    });
  }
  return schedule;
}

function mapInstallmentRow(r: any): AdvanceInstallmentDTO {
  return {
    id: r.id,
    advanceId: r.advance_id,
    organizationId: r.organization_id,
    customerId: r.customer_id,
    centerId: r.center_id,
    installmentNumber: Number(r.installment_number),
    dueDate: toDateOnly(r.due_date),
    principalAmount: Number(r.principal_amount),
    recoveredAmount: Number(r.recovered_amount ?? 0),
    status: (r.status || 'DUE') as AdvanceInstallmentDTO['status'],
    billId: r.bill_id ?? null,
    recoveryId: r.recovery_id ?? null,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    reversalLedgerTransactionId: r.reversal_ledger_transaction_id ?? null,
    recoveredAt: r.recovered_at ? toIso(r.recovered_at) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapAdvanceRow(r: any): CustomerAdvanceDetailDTO {
  const status = (r.status || 'PENDING_APPROVAL') as AdvanceStatus;
  return {
    id: r.id,
    organizationId: r.organization_id,
    centerId: r.center_id,
    centerName: r.center_name ?? null,
    customerId: r.customer_id,
    customerName: r.customer_name ?? r.full_name ?? null,
    farmerCode: r.farmer_code ?? null,
    advanceNumber: r.advance_number || `ADV-${String(r.id).slice(0, 8).toUpperCase()}`,
    advanceDate: toDateOnly(r.advance_date),
    requestedAmount: Number(r.requested_amount ?? r.principal_amount ?? 0),
    approvedAmount:
      r.approved_amount != null
        ? Number(r.approved_amount)
        : status === 'PENDING_APPROVAL' || status === 'REJECTED'
          ? 0
          : Number(r.principal_amount ?? 0),
    principalAmount: Number(r.principal_amount ?? 0),
    totalRecoveredAmount: Number(r.total_recovered_amount ?? 0),
    outstandingAmount: Number(r.outstanding_amount ?? 0),
    recoveryType: (r.recovery_type || 'MONTHLY_BILL_DEDUCTION') as AdvanceRecoveryType,
    accountingMode: (r.accounting_mode || 'LEGACY_FULL_PRINCIPAL_DEBIT') as 'LEGACY_FULL_PRINCIPAL_DEBIT' | 'INSTALLMENT_SCHEDULE',
    installmentCount: r.installment_count != null ? Number(r.installment_count) : null,
    firstDueDate: r.first_due_date ? toDateOnly(r.first_due_date) : null,
    installmentFrequency: (r.installment_frequency || 'MONTHLY') as CustomerAdvanceDetailDTO['installmentFrequency'],
    reason: r.reason || '',
    status,
    requestedBy: r.requested_by ?? null,
    requestedCustomerId: r.requested_customer_id ?? null,
    requestedAt: r.requested_at ? toIso(r.requested_at) : null,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ? toIso(r.approved_at) : null,
    makerCheckerOverrideReason: r.maker_checker_override_reason ?? null,
    rejectedBy: r.rejected_by ?? null,
    rejectedAt: r.rejected_at ? toIso(r.rejected_at) : null,
    rejectionReason: r.rejection_reason ?? null,
    disbursedBy: r.disbursed_by ?? null,
    disbursedAt: r.disbursed_at ? toIso(r.disbursed_at) : null,
    disbursementChannel: r.disbursement_channel ?? null,
    disbursementReference: r.disbursement_reference ?? null,
    disbursementReceiptNumber: r.disbursement_receipt_number ?? null,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    currentLedgerBalance: r.current_balance != null ? Number(r.current_balance) : undefined,
    idempotencyKey: r.idempotency_key ?? null,
    writtenOffBy: r.written_off_by ?? null,
    writtenOffAt: r.written_off_at ? toIso(r.written_off_at) : null,
    writeOffReason: r.write_off_reason ?? null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapRecoveryRow(r: any): AdvanceRecoveryRecordDTO {
  return {
    id: r.id,
    advanceId: r.advance_id,
    organizationId: r.organization_id,
    centerId: r.center_id,
    customerId: r.customer_id,
    amount: Number(r.amount),
    recoveryMode: r.recovery_mode,
    referenceBillId: r.reference_bill_id ?? null,
    referenceNumber: r.reference_number ?? null,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    recoveredBy: r.recovered_by ?? null,
    recoveredAt: toIso(r.recovered_at),
    notes: r.notes ?? null,
    status: (r.status || 'POSTED') as 'POSTED' | 'REVERSED',
    reversedAt: r.reversed_at ? toIso(r.reversed_at) : null,
    reversedBy: r.reversed_by ?? null,
    reversalReason: r.reversal_reason ?? null,
    reversalIdempotencyKey: r.reversal_idempotency_key ?? null,
    reversalLedgerTransactionId: r.reversal_ledger_transaction_id ?? null,
    reversalCashLedgerEntryId: r.reversal_cash_ledger_entry_id ?? null,
  };
}

export interface AdvanceActorContext {
  userId: string;
  role: string;
  actorType?: string;
  fullName?: string;
  centerId?: string | null;
  centerIds?: string[];
}

export class AdvanceService {
  private normalizeRole(role?: string | null): string {
    return String(role || '').trim().toUpperCase();
  }

  private assertStaffActor(
    actor: AdvanceActorContext,
    allowedRoles: Set<string>,
    actionLabel: string,
    targetCenterId?: string | null
  ): string {
    if (!actor?.userId) {
      throw new ForbiddenError(`Authenticated actor is required to ${actionLabel}.`);
    }
    const role = this.normalizeRole(actor.role);
    if (PLATFORM_PROHIBITED_ROLES.has(role)) {
      throw new ForbiddenError(
        `Platform role ${role} is strictly prohibited from dairy operational ${actionLabel}.`
      );
    }
    if (actor.actorType === 'CUSTOMER' || role === 'FARMER_CUSTOMER') {
      throw new ForbiddenError(`Farmer accounts cannot execute staff ${actionLabel}.`);
    }
    if (!allowedRoles.has(role)) {
      throw new ForbiddenError(`Role ${role} is not authorized to ${actionLabel}.`);
    }
    if (targetCenterId && !DAIRY_WIDE_ROLES.has(role)) {
      const allowedCenters = new Set<string>(actor.centerIds || []);
      if (actor.centerId) allowedCenters.add(actor.centerId);
      if (allowedCenters.size > 0 && !allowedCenters.has(targetCenterId)) {
        throw new ForbiddenError(`Cross-center advance operation blocked for center ${targetCenterId}.`);
      }
    }
    return role;
  }

  private async assertStaffActorInTx(
    tx: pg.PoolClient,
    organizationId: string,
    actor: AdvanceActorContext,
    allowedRoles: Set<string>,
    actionLabel: string,
    targetCenterId?: string | null
  ): Promise<string> {
    let effectiveRole = this.assertStaffActor(actor, allowedRoles, actionLabel, targetCenterId);

    const userRes = await tx.query(
      `SELECT id, organization_id, role, user_role, status
       FROM users
       WHERE id = $1
       LIMIT 1;`,
      [actor.userId]
    );
    if (userRes.rows.length > 0) {
      const u = userRes.rows[0];
      if (u.organization_id !== organizationId) {
        throw new ForbiddenError('Cross-dairy staff actor rejected.');
      }
      if (String(u.status || '').trim().toUpperCase() !== 'ACTIVE') {
        throw new ForbiddenError(`Inactive or suspended user ${actor.userId} cannot ${actionLabel}.`);
      }
      const dbRole =
        String(u.user_role || '').trim().toUpperCase() ||
        String(u.role || '').trim().toUpperCase();
      if (PLATFORM_PROHIBITED_ROLES.has(dbRole)) {
        throw new ForbiddenError(`Platform role ${dbRole} cannot ${actionLabel}.`);
      }
      if (!allowedRoles.has(dbRole)) {
        throw new ForbiddenError(`Role ${dbRole} is not authorized to ${actionLabel}.`);
      }
      effectiveRole = dbRole;
    }

    if (targetCenterId && !DAIRY_WIDE_ROLES.has(effectiveRole)) {
      const ucaRes = await tx.query(
        `SELECT uca.center_id
         FROM user_center_assignments uca
         JOIN dairy_centers dc ON dc.id = uca.center_id
         WHERE uca.user_id = $1
           AND dc.organization_id = $2
           AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE';`,
        [actor.userId, organizationId]
      );
      const assignedIds = ucaRes.rows.map((r: any) => String(r.center_id));
      if (userRes.rows.length > 0 && !assignedIds.includes(targetCenterId)) {
        throw new ForbiddenError(
          `Center-scoped role ${effectiveRole} lacks an active assignment for center ${targetCenterId}.`
        );
      }
      if (assignedIds.length > 0 && !assignedIds.includes(targetCenterId)) {
        throw new ForbiddenError(`Cross-center advance ${actionLabel} blocked by center assignment.`);
      }
    }

    return effectiveRole;
  }

  private async resolveCustomerInTenant(
    tx: pg.PoolClient,
    organizationId: string,
    customerIdOrGlobal: string
  ) {
    const res = await tx.query(
      `SELECT id, organization_id, primary_center_id, global_customer_id, full_name, farmer_code, status, is_deleted
       FROM customers
       WHERE (id = $1 OR global_customer_id = $1)
         AND organization_id = $2
       LIMIT 1
       FOR UPDATE;`,
      [customerIdOrGlobal, organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Farmer customer not found in authorized dairy.', 'CUSTOMER_NOT_FOUND');
    }
    const row = res.rows[0];
    if (row.is_deleted || row.status !== 'ACTIVE') {
      throw new BadRequestError('Customer must be ACTIVE to request or hold advances.');
    }
    return row;
  }

  private async countOtherApprovers(organizationId: string, actorUserId: string): Promise<number> {
    try {
      const controlDb = tenantDbManager.getControlPlaneDb();
      const res = await controlDb.query<{ id: string }>(
        `SELECT id FROM users
         WHERE organization_id = $1
           AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
           AND UPPER(COALESCE(user_role, role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR')
           AND id::text <> $2;`,
        [organizationId, actorUserId]
      );
      return res.rows.length;
    } catch {
      return 0;
    }
  }

  public async listAdvances(
    organizationId: string,
    filters: {
      customerId?: string;
      centerId?: string;
      allowedCenterIds?: string[];
      status?: string;
      search?: string;
      limit?: number;
    }
  ): Promise<CustomerAdvanceDetailDTO[]> {
    if (
      filters.centerId &&
      filters.allowedCenterIds &&
      filters.allowedCenterIds.length > 0 &&
      !filters.allowedCenterIds.includes(filters.centerId)
    ) {
      throw new ForbiddenError('Cross-center advance query blocked.');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['ca.organization_id = $1'];

    if (filters.customerId) {
      params.push(filters.customerId);
      where.push(`(ca.customer_id = $${params.length} OR c.global_customer_id = $${params.length})`);
    }
    if (filters.centerId) {
      params.push(filters.centerId);
      where.push(`ca.center_id = $${params.length}`);
    } else if (filters.allowedCenterIds && filters.allowedCenterIds.length > 0) {
      params.push(filters.allowedCenterIds);
      where.push(`ca.center_id = ANY($${params.length}::uuid[])`);
    }
    if (filters.status) {
      params.push(filters.status.toUpperCase());
      where.push(`ca.status = $${params.length}`);
    }
    if (filters.search && filters.search.trim()) {
      params.push(`%${filters.search.trim().toLowerCase()}%`);
      where.push(
        `(LOWER(c.full_name) LIKE $${params.length} OR LOWER(COALESCE(c.farmer_code, '')) LIKE $${params.length} OR LOWER(COALESCE(ca.advance_number, '')) LIKE $${params.length})`
      );
    }

    const limit = Math.min(Math.max(Number(filters.limit || 100), 1), 500);
    const res = await db.query(
      `SELECT ca.*, c.full_name AS customer_name, c.farmer_code, dc.name AS center_name,
              cla.current_balance
       FROM customer_advances ca
       JOIN customers c ON c.id = ca.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = ca.center_id
       LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = ca.customer_id
       WHERE ${where.join(' AND ')}
       ORDER BY ca.created_at DESC
       LIMIT ${limit};`,
      params
    );
    return res.rows.map(mapAdvanceRow);
  }

  public async getAdvanceDetail(
    organizationId: string,
    advanceId: string,
    restrictToCustomerId?: string,
    allowedCenterIds?: string[]
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `SELECT ca.*, c.full_name AS customer_name, c.farmer_code, c.global_customer_id, dc.name AS center_name,
              cla.current_balance
       FROM customer_advances ca
       JOIN customers c ON c.id = ca.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = ca.center_id
       LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = ca.customer_id
       WHERE ca.id = $1 AND ca.organization_id = $2
       LIMIT 1;`,
      [advanceId, organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Advance record not found in dairy.', 'ADVANCE_NOT_FOUND');
    }
    const row = res.rows[0];
    if (
      restrictToCustomerId &&
      row.customer_id !== restrictToCustomerId &&
      row.global_customer_id !== restrictToCustomerId
    ) {
      throw new ForbiddenError('Farmers can only inspect their own advance records.');
    }
    if (
      allowedCenterIds &&
      allowedCenterIds.length > 0 &&
      row.center_id &&
      !allowedCenterIds.includes(row.center_id)
    ) {
      throw new ForbiddenError('Cross-center advance detail access blocked.');
    }

    const recRes = await db.query(
      `SELECT * FROM customer_advance_recoveries
       WHERE advance_id = $1 AND organization_id = $2
       ORDER BY recovered_at DESC;`,
      [advanceId, organizationId]
    );

    let installments: AdvanceInstallmentDTO[] = [];
    try {
      const instRes = await db.query(
        `SELECT * FROM customer_advance_installments
         WHERE advance_id = $1 AND organization_id = $2
         ORDER BY installment_number ASC;`,
        [advanceId, organizationId]
      );
      installments = instRes.rows.map(mapInstallmentRow);
    } catch (err: any) {
      if (err?.code !== '42P01') throw err;
    }

    const advanceDto = mapAdvanceRow(row);
    advanceDto.installments = installments;

    return {
      advance: advanceDto,
      recoveries: recRes.rows.map(mapRecoveryRow),
      installments,
    };
  }

  public async getOutstandingReport(
    organizationId: string,
    centerId?: string | null,
    allowedCenterIds?: string[]
  ) {
    if (
      centerId &&
      allowedCenterIds &&
      allowedCenterIds.length > 0 &&
      !allowedCenterIds.includes(centerId)
    ) {
      throw new ForbiddenError('Cross-center advance report access blocked.');
    }
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    let centerSql = '';
    if (centerId) {
      params.push(centerId);
      centerSql = `AND ca.center_id = $${params.length}`;
    } else if (allowedCenterIds && allowedCenterIds.length > 0) {
      params.push(allowedCenterIds);
      centerSql = `AND ca.center_id = ANY($${params.length}::uuid[])`;
    }

    const res = await db.query(
      `SELECT ca.status,
              COUNT(*)::int AS count,
              COALESCE(SUM(ca.principal_amount), 0) AS total_principal,
              COALESCE(SUM(ca.total_recovered_amount), 0) AS total_recovered,
              COALESCE(SUM(ca.outstanding_amount), 0) AS total_outstanding
       FROM customer_advances ca
       WHERE ca.organization_id = $1 ${centerSql}
       GROUP BY ca.status;`,
      params
    );

    const activeRows = await db.query(
      `SELECT ca.*, c.full_name AS customer_name, c.farmer_code, dc.name AS center_name,
              cla.current_balance
       FROM customer_advances ca
       JOIN customers c ON c.id = ca.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = ca.center_id
       LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = ca.customer_id
       WHERE ca.organization_id = $1
         AND ca.status IN ('ACTIVE', 'APPROVED', 'PENDING_APPROVAL')
         ${centerSql}
       ORDER BY ca.outstanding_amount DESC, ca.advance_date ASC;`,
      params
    );

    let totalActiveOutstanding = 0;
    let totalDisbursedPrincipal = 0;
    let totalRecovered = 0;
    let pendingApprovalCount = 0;
    let activeCount = 0;

    for (const r of res.rows) {
      if (r.status === 'PENDING_APPROVAL') pendingApprovalCount += Number(r.count || 0);
      if (r.status === 'ACTIVE') {
        activeCount += Number(r.count || 0);
        totalActiveOutstanding = roundHalfUp(totalActiveOutstanding + Number(r.total_outstanding || 0), 2);
      }
      if (r.status === 'ACTIVE' || r.status === 'FULLY_RECOVERED' || r.status === 'WRITTEN_OFF') {
        totalDisbursedPrincipal = roundHalfUp(totalDisbursedPrincipal + Number(r.total_principal || 0), 2);
        totalRecovered = roundHalfUp(totalRecovered + Number(r.total_recovered || 0), 2);
      }
    }

    return {
      summary: {
        pendingApprovalCount,
        activeCount,
        totalDisbursedPrincipal,
        totalRecovered,
        totalActiveOutstanding,
      },
      statusBreakdown: res.rows,
      activeAdvances: activeRows.rows.map(mapAdvanceRow),
    };
  }

  public async requestAdvance(
    organizationId: string,
    actor: AdvanceActorContext,
    input: {
      customerId: string;
      centerId?: string;
      requestedAmount: number;
      reason: string;
      recoveryType: 'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS' | 'MANUAL';
      accountingMode?: 'LEGACY_FULL_PRINCIPAL_DEBIT' | 'INSTALLMENT_SCHEDULE';
      installmentCount?: number | null;
      firstDueDate?: string | null;
      installmentFrequency?: 'MONTHLY' | 'FORTNIGHTLY' | 'TEN_DAY' | 'DAILY' | 'ONE_TIME';
      advanceDate?: string;
      idempotencyKey?: string;
    }
  ): Promise<CustomerAdvanceDetailDTO> {
    const role = this.normalizeRole(actor.role);
    if (PLATFORM_PROHIBITED_ROLES.has(role)) {
      throw new ForbiddenError(`Platform role ${role} is prohibited from dairy advance requests.`);
    }
    const isCustomer = actor.actorType === 'CUSTOMER' || role === 'FARMER_CUSTOMER';
    if (!isCustomer) {
      this.assertStaffActor(actor, ADVANCE_STAFF_REQUEST_ROLES, 'request advance', input.centerId);
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `ADV-REQ-${organizationId}-${input.customerId}-${crypto.randomUUID()}`;

    const advance = await db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT ca.*, c.full_name AS customer_name, c.farmer_code, c.global_customer_id
         FROM customer_advances ca
         JOIN customers c ON c.id = ca.customer_id
         WHERE ca.organization_id = $1 AND ca.idempotency_key = $2
         LIMIT 1;`,
        [organizationId, idempotencyKey]
      );
      if (existing.rows.length > 0) {
        const prev = existing.rows[0];
        if (isCustomer && prev.customer_id !== actor.userId && prev.global_customer_id !== actor.userId) {
          throw new ForbiddenError('Farmers cannot replay another farmer advance idempotency key.');
        }
        return mapAdvanceRow(prev);
      }

      const customer = await this.resolveCustomerInTenant(tx, organizationId, input.customerId);
      if (isCustomer && customer.id !== actor.userId && customer.global_customer_id !== actor.userId) {
        throw new ForbiddenError('Farmers can only request advances for their own account.');
      }
      const centerId = input.centerId || customer.primary_center_id || actor.centerId;
      if (!centerId) {
        throw new BadRequestError('Center ID could not be resolved for advance request.');
      }

      if (!isCustomer) {
        await this.assertStaffActorInTx(
          tx,
          organizationId,
          actor,
          ADVANCE_STAFF_REQUEST_ROLES,
          'request advance',
          centerId
        );
      }

      const centerCheck = await tx.query(
        `SELECT id, name FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [centerId, organizationId]
      );
      if (centerCheck.rows.length === 0) {
        throw new BadRequestError('Invalid center ID for this dairy organization.');
      }

      const requestedAmount = roundHalfUp(Number(input.requestedAmount), 2);
      if (requestedAmount <= 0) {
        throw new BadRequestError('Requested advance amount must be positive.');
      }

      const advanceNumber = `ADV-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;
      const advanceDate = input.advanceDate || new Date().toISOString().slice(0, 10);
      const effectiveRecoveryType = input.recoveryType || 'MONTHLY_BILL_DEDUCTION';
      const effectiveAccountingMode: 'LEGACY_FULL_PRINCIPAL_DEBIT' | 'INSTALLMENT_SCHEDULE' =
        input.accountingMode ||
        (effectiveRecoveryType === 'INSTALLMENTS' ? 'INSTALLMENT_SCHEDULE' : 'LEGACY_FULL_PRINCIPAL_DEBIT');
      const effectiveInstallmentCount =
        effectiveAccountingMode === 'INSTALLMENT_SCHEDULE'
          ? Math.max(1, Math.trunc(Number(input.installmentCount || 1)))
          : (input.installmentCount ?? null);
      const effectiveFirstDueDate =
        effectiveAccountingMode === 'INSTALLMENT_SCHEDULE'
          ? (input.firstDueDate || addMonthsIso(advanceDate, 1))
          : (input.firstDueDate ?? null);
      const effectiveFrequency = input.installmentFrequency || 'MONTHLY';

      // Note: Farmer tokens may only exist in global_customer_identities / customers, not tenant users.id FK
      const requesterUserId = isCustomer ? null : actor.userId;
      const requestedCustomerId = isCustomer ? customer.id : null;

      const ins = await tx.query(
        `INSERT INTO customer_advances (
          organization_id, customer_id, center_id, advance_number, advance_date,
          principal_amount, requested_amount, approved_amount, reason,
          recovery_type, accounting_mode, installment_count, first_due_date, installment_frequency,
          total_recovered_amount, outstanding_amount,
          status, requested_by, requested_customer_id, requested_at, idempotency_key, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $6, NULL, $7,
          $8, $9, $10, $11, $12,
          0.00, 0.00,
          'PENDING_APPROVAL', $13, $14, NOW(), $15, NOW(), NOW()
        ) RETURNING *;`,
        [
          organizationId,
          customer.id,
          centerId,
          advanceNumber,
          advanceDate,
          requestedAmount,
          input.reason.trim(),
          effectiveRecoveryType,
          effectiveAccountingMode,
          effectiveInstallmentCount,
          effectiveFirstDueDate,
          effectiveFrequency,
          requesterUserId,
          requestedCustomerId,
          idempotencyKey,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'ADVANCE_REQUESTED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
        [
          organizationId,
          centerId,
          requesterUserId,
          ins.rows[0].id,
          JSON.stringify({
            advanceNumber,
            requestedAmount,
            reason: input.reason.trim(),
            actorType: isCustomer ? 'CUSTOMER' : 'STAFF',
            requestedCustomerId,
          }),
        ]
      );

      const row = ins.rows[0];
      row.customer_name = customer.full_name;
      row.farmer_code = customer.farmer_code;
      row.center_name = centerCheck.rows[0].name;
      return mapAdvanceRow(row);
    });

    return advance;
  }

  public async approveAdvance(
    organizationId: string,
    advanceId: string,
    actor: AdvanceActorContext,
    input: {
      approvedAmount?: number;
      approvalNotes?: string;
      makerCheckerOverrideReason?: string | null;
      disburseImmediately?: boolean;
      disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
      disbursementReference?: string | null;
      idempotencyKey?: string;
    }
  ): Promise<CustomerAdvanceDetailDTO> {
    const actorRole = this.assertStaffActor(actor, ADVANCE_APPROVE_ROLES, 'approve advance');
    if (input.disburseImmediately) {
      this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'disburse advance immediately');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const otherApprovers = await this.countOtherApprovers(organizationId, actor.userId);
    const overrideReason = input.makerCheckerOverrideReason?.trim() || null;

    await db.withTransaction(async (tx) => {
      const advRes = await tx.query(
        `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [advanceId, organizationId]
      );
      if (advRes.rows.length === 0) {
        throw new NotFoundError('Advance request not found.', 'ADVANCE_NOT_FOUND');
      }
      const adv = advRes.rows[0];
      if (adv.status !== 'PENDING_APPROVAL') {
        throw new BadRequestError(`Only PENDING_APPROVAL advances can be approved (current: ${adv.status}).`);
      }

      const effectiveRole = await this.assertStaffActorInTx(
        tx,
        organizationId,
        actor,
        ADVANCE_APPROVE_ROLES,
        'approve advance',
        adv.center_id
      );
      if (input.disburseImmediately && !ADVANCE_DISBURSE_RECOVER_ROLES.has(effectiveRole)) {
        throw new ForbiddenError(`Role ${effectiveRole} is not authorized to disburse advance immediately.`);
      }

      await this.resolveCustomerInTenant(tx, organizationId, adv.customer_id);

      const isOwner = ADVANCE_OWNER_ROLES.has(effectiveRole || actorRole);
      if (adv.requested_by && adv.requested_by === actor.userId) {
        if (!isOwner && otherApprovers > 0) {
          throw new ForbiddenError(
            'Maker-checker rule: requester cannot self-approve this advance when another approver exists.',
            'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED'
          );
        }
        if (!overrideReason || overrideReason.length < 5) {
          throw new BadRequestError(
            'Explicit makerCheckerOverrideReason (minimum 5 characters) is required for self-approval exception.',
            'MAKER_CHECKER_OVERRIDE_REASON_REQUIRED'
          );
        }
      }

      const approvedAmount = roundHalfUp(
        Number(input.approvedAmount ?? adv.requested_amount ?? adv.principal_amount),
        2
      );
      const baseRequested = Number(adv.requested_amount ?? adv.principal_amount);
      if (approvedAmount <= 0 || approvedAmount > baseRequested * 1.05) {
        throw new BadRequestError('Approved amount must be positive and within requested bounds.');
      }

      await tx.query(
        `UPDATE customer_advances
         SET status = 'APPROVED',
             principal_amount = $1,
             approved_amount = $1,
             outstanding_amount = 0.00,
             approved_by = $2,
             approved_at = NOW(),
             maker_checker_override_reason = $3,
             updated_at = NOW()
         WHERE id = $4;`,
        [approvedAmount, actor.userId, overrideReason, advanceId]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'ADVANCE_APPROVED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
        [
          organizationId,
          adv.center_id,
          actor.userId,
          advanceId,
          JSON.stringify({
            approvedAmount,
            approvalNotes: input.approvalNotes?.trim() || null,
            makerCheckerOverrideReason: overrideReason,
          }),
        ]
      );
    });

    if (input.disburseImmediately) {
      return this.disburseAdvance(organizationId, advanceId, actor, {
        disbursementChannel: input.disbursementChannel || 'CASH',
        disbursementReference: input.disbursementReference || null,
        idempotencyKey: input.idempotencyKey || `ADV-DISB-${advanceId}`,
      });
    }

    const detail = await this.getAdvanceDetail(organizationId, advanceId);
    return detail.advance;
  }

  public async rejectAdvance(
    organizationId: string,
    advanceId: string,
    actor: AdvanceActorContext,
    rejectionReason: string
  ): Promise<CustomerAdvanceDetailDTO> {
    this.assertStaffActor(actor, ADVANCE_APPROVE_ROLES, 'reject advance');
    const cleanReason = String(rejectionReason || '').trim();
    if (cleanReason.length < 3) {
      throw new BadRequestError('Rejection reason (minimum 3 characters) is required.');
    }
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    await db.withTransaction(async (tx) => {
      const advRes = await tx.query(
        `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [advanceId, organizationId]
      );
      if (advRes.rows.length === 0) {
        throw new NotFoundError('Advance request not found.', 'ADVANCE_NOT_FOUND');
      }
      const adv = advRes.rows[0];
      await this.assertStaffActorInTx(
        tx,
        organizationId,
        actor,
        ADVANCE_APPROVE_ROLES,
        'reject advance',
        adv.center_id
      );
      if (!['PENDING_APPROVAL', 'APPROVED'].includes(adv.status)) {
        throw new BadRequestError(`Cannot reject advance in status ${adv.status}.`);
      }

      await tx.query(
        `UPDATE customer_advances
         SET status = 'REJECTED',
             rejected_by = $1,
             rejected_at = NOW(),
             rejection_reason = $2,
             outstanding_amount = 0.00,
             updated_at = NOW()
         WHERE id = $3;`,
        [actor.userId, cleanReason, advanceId]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'ADVANCE_REJECTED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
        [
          organizationId,
          adv.center_id,
          actor.userId,
          advanceId,
          JSON.stringify({ rejectionReason: cleanReason }),
        ]
      );
    });

    const detail = await this.getAdvanceDetail(organizationId, advanceId);
    return detail.advance;
  }

  public async disburseAdvance(
    organizationId: string,
    advanceId: string,
    actor: AdvanceActorContext,
    input: {
      disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
      disbursementReference?: string | null;
      advanceDate?: string;
      idempotencyKey?: string;
    }
  ): Promise<CustomerAdvanceDetailDTO> {
    this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'disburse advance');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempotencyKey = input.idempotencyKey?.trim() || `ADV-DISB-${advanceId}`;

    const result = await db.withTransaction(async (tx) => {
      const advRes = await tx.query(
        `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [advanceId, organizationId]
      );
      if (advRes.rows.length === 0) {
        throw new NotFoundError('Advance record not found.', 'ADVANCE_NOT_FOUND');
      }
      const adv = advRes.rows[0];
      await this.assertStaffActorInTx(
        tx,
        organizationId,
        actor,
        ADVANCE_DISBURSE_RECOVER_ROLES,
        'disburse advance',
        adv.center_id
      );

      const isInstallmentSchedule = adv.accounting_mode === 'INSTALLMENT_SCHEDULE';

      const existingCashOut = await tx.query(
        `SELECT id, reference_entity, reference_id
         FROM dairy_cash_bank_entries
         WHERE idempotency_key = $1 AND organization_id = $2
         LIMIT 1;`,
        [`CASH-OUT-ADV-${idempotencyKey}`, organizationId]
      );
      if (existingCashOut.rows.length > 0) {
        if (
          existingCashOut.rows[0].reference_entity !== 'CUSTOMER_ADVANCE' ||
          existingCashOut.rows[0].reference_id !== advanceId
        ) {
          throw new ConflictError(
            'Idempotency key is already bound to a different advance or cashbook transaction.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return { replay: true };
      }

      const existingTxn = await tx.query(
        `SELECT id, idempotency_key, reference_entity, reference_id
         FROM ledger_transactions
         WHERE idempotency_key = $1 AND organization_id = $2
         LIMIT 1;`,
        [idempotencyKey, organizationId]
      );
      if (existingTxn.rows.length > 0) {
        if (
          existingTxn.rows[0].reference_entity !== 'CUSTOMER_ADVANCE' ||
          existingTxn.rows[0].reference_id !== advanceId
        ) {
          throw new ConflictError(
            'Idempotency key is already bound to a different advance or transaction.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return { replay: true };
      }

      // Idempotent replay if already disbursed under compatible key
      if ((adv.status === 'ACTIVE' || adv.status === 'FULLY_RECOVERED') && (adv.ledger_transaction_id || isInstallmentSchedule)) {
        if (input.idempotencyKey?.trim()) {
          if (adv.ledger_transaction_id) {
            const origTxnRes = await tx.query(
              `SELECT idempotency_key FROM ledger_transactions WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
              [adv.ledger_transaction_id, organizationId]
            );
            if (
              origTxnRes.rows.length > 0 &&
              origTxnRes.rows[0].idempotency_key &&
              origTxnRes.rows[0].idempotency_key !== idempotencyKey
            ) {
              throw new ConflictError(
                'Advance was already disbursed under a different idempotency key.',
                'IDEMPOTENCY_CONFLICT'
              );
            }
          } else {
            const origCashRes = await tx.query(
              `SELECT idempotency_key FROM dairy_cash_bank_entries
               WHERE reference_entity = 'CUSTOMER_ADVANCE' AND reference_id = $1 AND organization_id = $2
               LIMIT 1;`,
              [advanceId, organizationId]
            );
            if (
              origCashRes.rows.length > 0 &&
              origCashRes.rows[0].idempotency_key !== `CASH-OUT-ADV-${idempotencyKey}`
            ) {
              throw new ConflictError(
                'Advance was already disbursed under a different idempotency key.',
                'IDEMPOTENCY_CONFLICT'
              );
            }
          }
        }
        return { replay: true };
      }
      if (adv.status !== 'APPROVED') {
        throw new BadRequestError(`Only APPROVED advances can be disbursed (current: ${adv.status}).`);
      }

      await this.resolveCustomerInTenant(tx, organizationId, adv.customer_id);

      const amountPaise = toPaiseHalfUp(Number(adv.approved_amount ?? adv.principal_amount));
      const amount = fromPaise(amountPaise);
      const channel = input.disbursementChannel || 'CASH';
      const advanceDate = input.advanceDate || toDateOnly(adv.advance_date);

      let prevBalance = 0;
      let newBalance = 0;
      let txnId: string | null = null;

      if (isInstallmentSchedule) {
        // TARGET MODEL (Phase 7A): Disbursement records real cash/bank outflow + ADVANCE_RECEIVABLE asset.
        // It does NOT debit CUSTOMER_PAYABLE; each scheduled installment debits CUSTOMER_PAYABLE on its due date.
        const acctRes = await tx.query(
          `SELECT id, current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1;`,
          [adv.customer_id, organizationId]
        );
        prevBalance = acctRes.rows.length > 0 ? Number(acctRes.rows[0].current_balance ?? 0) : 0;
        newBalance = prevBalance;

        const journalGroupId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO advance_receivable_entries (
             organization_id, center_id, advance_id, customer_id, journal_group_id,
             event_type, account_type, entry_type, amount, reference_entity, reference_id,
             idempotency_key, description, created_by
           ) VALUES
             ($1, $2, $3, $4, $5, 'DISBURSEMENT', 'ADVANCE_RECEIVABLE', 'DEBIT', $6, 'CUSTOMER_ADVANCE', $3, $7, $9, $10),
             ($1, $2, $3, $4, $5, 'DISBURSEMENT', 'CASH_BANK', 'CREDIT', $6, 'CUSTOMER_ADVANCE', $3, $8, $9, $10);`,
          [
            organizationId,
            adv.center_id,
            advanceId,
            adv.customer_id,
            journalGroupId,
            amount,
            `ADV-AR-DR-${idempotencyKey}`.slice(0, 128),
            `ADV-CB-CR-${idempotencyKey}`.slice(0, 128),
            `Advance receivable created on disbursement (${adv.advance_number || advanceId.slice(0, 8)})`,
            actor.userId,
          ]
        );

        const instCount = Math.max(1, Math.trunc(Number(adv.installment_count || 1)));
        const firstDue = adv.first_due_date ? toDateOnly(adv.first_due_date) : addMonthsIso(advanceDate, 1);
        const frequency = (adv.installment_frequency || 'MONTHLY') as 'MONTHLY' | 'FORTNIGHTLY' | 'TEN_DAY' | 'DAILY' | 'ONE_TIME';
        const schedule = buildInstallmentSchedulePaise({
          principalPaise: amountPaise,
          installmentCount: instCount,
          firstDueDate: firstDue,
          frequency,
        });

        for (const inst of schedule) {
          await tx.query(
            `INSERT INTO customer_advance_installments (
               organization_id, advance_id, customer_id, center_id,
               installment_number, due_date, principal_amount, recovered_amount, status
             ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, 0.00, 'DUE');`,
            [
              organizationId,
              advanceId,
              adv.customer_id,
              adv.center_id,
              inst.installmentNumber,
              inst.dueDate,
              inst.principalAmount,
            ]
          );
        }
      } else {
        // LEGACY_FULL_PRINCIPAL_DEBIT: Preserves historical full-principal CUSTOMER_PAYABLE posting model.
        const acctRes = await tx.query(
          `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
          [adv.customer_id, organizationId]
        );

        let ledgerAccountId: string;
        if (acctRes.rows.length === 0) {
          newBalance = fromPaise(0 - amountPaise);
          const insAcct = await tx.query(
            `INSERT INTO customer_ledger_accounts (
              customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW())
            RETURNING id;`,
            [adv.customer_id, organizationId, newBalance]
          );
          ledgerAccountId = insAcct.rows[0].id;
        } else {
          ledgerAccountId = acctRes.rows[0].id;
          const prevPaise = toPaiseHalfUp(Number(acctRes.rows[0].current_balance ?? 0));
          prevBalance = fromPaise(prevPaise);
          newBalance = fromPaise(prevPaise - amountPaise);
          await tx.query(
            `UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2;`,
            [newBalance, ledgerAccountId]
          );
        }

        txnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'CUSTOMER_ADVANCE_DEBIT',
            'DEBIT', $5, $6, 'CUSTOMER_ADVANCE', $7,
            $8, $9, $10, NOW()
          );`,
          [
            txnId,
            organizationId,
            adv.center_id,
            adv.customer_id,
            amount,
            newBalance,
            advanceId,
            `Advance Disbursement (${adv.advance_number || advanceId.slice(0, 8)}): ${adv.reason || ''}`.trim(),
            idempotencyKey,
            actor.userId,
          ]
        );

        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                  ($1, $4, 'CASH_BANK', 'CREDIT', $3);`,
          [txnId, ledgerAccountId, amount, adv.center_id]
        );
      }

      await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, payment_reference, counterparty_name,
          description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3, 'ADVANCE_DISBURSEMENT', $4, 'OUTFLOW',
          $5, 'CUSTOMER_ADVANCE', $6, $7, $8,
          $9, $10, $11, NOW()
        );`,
        [
          organizationId,
          adv.center_id,
          advanceDate,
          channel,
          amount,
          advanceId,
          input.disbursementReference || null,
          null,
          `Advance Disbursed (${adv.advance_number || advanceId.slice(0, 8)})`,
          `CASH-OUT-ADV-${idempotencyKey}`,
          actor.userId,
        ]
      );

      const receiptNumber =
        adv.disbursement_receipt_number ||
        `ADV-RCPT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;

      await tx.query(
        `UPDATE customer_advances
         SET status = 'ACTIVE',
             advance_date = $1,
             principal_amount = $2,
             outstanding_amount = $2,
             disbursed_by = $3,
             disbursed_at = NOW(),
             disbursement_channel = $4,
             disbursement_reference = $5,
             disbursement_receipt_number = $6,
             ledger_transaction_id = $7,
             updated_at = NOW()
         WHERE id = $8;`,
        [
          advanceDate,
          amount,
          actor.userId,
          channel,
          input.disbursementReference || null,
          receiptNumber,
          txnId,
          advanceId,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'CUSTOMER_ADVANCE_DISBURSED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
        [
          organizationId,
          adv.center_id,
          actor.userId,
          advanceId,
          JSON.stringify({ amount, prevBalance, newBalance, channel, receiptNumber, ledgerTransactionId: txnId }),
        ]
      );

      return { replay: false, customerId: adv.customer_id, txnId, amount, newBalance };
    });

    if (!result.replay && result.txnId) {
      try {
        realtimePublisher.broadcast({
          eventId: `EVT-ADV-${advanceId}`,
          eventType: 'LEDGER_UPDATED',
          schemaVersion: 1,
          organizationId,
          entityId: result.txnId!,
          aggregateVersion: 1,
          occurredAt: new Date().toISOString(),
          publishedAt: new Date().toISOString(),
          payload: {
            customerId: result.customerId,
            advanceId,
            transactionType: 'CUSTOMER_ADVANCE_DEBIT',
            amount: result.amount,
            balanceAfter: result.newBalance,
          },
        });
      } catch {}
    }

    const detail = await this.getAdvanceDetail(organizationId, advanceId);
    return detail.advance;
  }

  /**
   * Recovers a single scheduled INSTALLMENT_SCHEDULE installment during bill generation.
   * Atomically debits CUSTOMER_PAYABLE, credits ADVANCE_RECEIVABLE, records
   * customer_advance_recoveries, updates customer_advance_installments -> RECOVERED,
   * and allows customer_ledger_accounts.current_balance to go negative if milk earnings
   * are insufficient (carry-forward policy).
   */
  public async recoverInstallmentForBillInTransaction(
    tx: pg.PoolClient,
    organizationId: string,
    installmentId: string,
    actor: AdvanceActorContext,
    input: {
      billId: string;
      billNumber: string;
      businessDate: string;
      idempotencyKey: string;
    }
  ): Promise<{
    installmentId: string;
    advanceId: string;
    amount: number;
    amountPaise: number;
    ledgerTransactionId: string;
    recoveryId: string;
    balanceAfter: number;
    isReplay: boolean;
  }> {
    this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'recover scheduled advance installment');

    const instRes = await tx.query(
      `SELECT * FROM customer_advance_installments
       WHERE id = $1 AND organization_id = $2
       LIMIT 1 FOR UPDATE;`,
      [installmentId, organizationId]
    );
    if (instRes.rows.length === 0) {
      throw new NotFoundError(`Advance installment '${installmentId}' not found.`, 'INSTALLMENT_NOT_FOUND');
    }
    const inst = instRes.rows[0];

    const advRes = await tx.query(
      `SELECT * FROM customer_advances
       WHERE id = $1 AND organization_id = $2
       LIMIT 1 FOR UPDATE;`,
      [inst.advance_id, organizationId]
    );
    if (advRes.rows.length === 0) {
      throw new NotFoundError('Parent advance not found.', 'ADVANCE_NOT_FOUND');
    }
    const adv = advRes.rows[0];

    if (adv.accounting_mode !== 'INSTALLMENT_SCHEDULE') {
      throw new BadRequestError(
        `Advance ${adv.id} uses accounting mode '${adv.accounting_mode}' and must NOT be recovered via scheduled installment debit.`
      );
    }

    await this.assertStaffActorInTx(
      tx,
      organizationId,
      actor,
      ADVANCE_DISBURSE_RECOVER_ROLES,
      'recover scheduled advance installment',
      adv.center_id
    );

    if (inst.status === 'RECOVERED' && inst.bill_id === input.billId) {
      const balRes = await tx.query(
        `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1;`,
        [adv.customer_id, organizationId]
      );
      return {
        installmentId: inst.id,
        advanceId: adv.id,
        amount: Number(inst.recovered_amount),
        amountPaise: toPaiseHalfUp(Number(inst.recovered_amount)),
        ledgerTransactionId: String(inst.ledger_transaction_id),
        recoveryId: String(inst.recovery_id),
        balanceAfter: Number(balRes.rows[0]?.current_balance ?? 0),
        isReplay: true,
      };
    }

    if (inst.status !== 'DUE') {
      throw new ConflictError(
        `Installment #${inst.installment_number} on advance ${adv.advance_number} is already ${inst.status}.`,
        'INSTALLMENT_NOT_DUE'
      );
    }
    if (adv.status !== 'ACTIVE') {
      throw new BadRequestError(`Only ACTIVE advances can recover installments (current: ${adv.status}).`);
    }

    const instDuePaise = Math.max(
      0,
      toPaiseHalfUp(Number(inst.principal_amount)) - toPaiseHalfUp(Number(inst.recovered_amount || 0))
    );
    const advOutstandingPaise = toPaiseHalfUp(Number(adv.outstanding_amount || 0));
    if (instDuePaise <= 0 || instDuePaise > advOutstandingPaise) {
      throw new ConflictError(
        `Installment recovery ₹${fromPaise(instDuePaise).toFixed(2)} exceeds advance outstanding ₹${fromPaise(advOutstandingPaise).toFixed(2)}.`,
        'OVER_RECOVERY_BLOCKED'
      );
    }
    const instDueAmt = fromPaise(instDuePaise);

    // Lock customer ledger account (ALLOW negative balance per Phase 7E)
    const acctRes = await tx.query(
      `SELECT id, current_balance FROM customer_ledger_accounts
       WHERE customer_id = $1 AND organization_id = $2
       LIMIT 1 FOR UPDATE;`,
      [adv.customer_id, organizationId]
    );
    let ledgerAccountId: string;
    let prevBalPaise = 0;
    if (acctRes.rows.length === 0) {
      const insAcct = await tx.query(
        `INSERT INTO customer_ledger_accounts (
          customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
        ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW()) RETURNING id;`,
        [adv.customer_id, organizationId, fromPaise(-instDuePaise)]
      );
      ledgerAccountId = insAcct.rows[0].id;
    } else {
      ledgerAccountId = acctRes.rows[0].id;
      prevBalPaise = toPaiseHalfUp(Number(acctRes.rows[0].current_balance ?? 0));
      await tx.query(
        `UPDATE customer_ledger_accounts
         SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
         WHERE id = $2;`,
        [fromPaise(prevBalPaise - instDuePaise), ledgerAccountId]
      );
    }

    const newBalPaise = prevBalPaise - instDuePaise;
    const newBal = fromPaise(newBalPaise);
    const txnId = crypto.randomUUID();
    const txTimestamp = `${input.businessDate}T12:00:00.000Z`;
    const ledgerIdempKey = `LEDGER-ADV-INST-${input.idempotencyKey}`.slice(0, 128);

    await tx.query(
      `INSERT INTO ledger_transactions (
         id, organization_id, center_id, customer_id, transaction_type,
         direction, amount, balance_after, reference_entity, reference_id,
         description, idempotency_key, created_by, created_at
       ) VALUES (
         $1, $2, $3, $4, 'ADVANCE_INSTALLMENT_DEBIT',
         'DEBIT', $5, $6, 'ADVANCE_INSTALLMENT', $7,
         $8, $9, $10, $11::timestamptz
       );`,
      [
        txnId,
        organizationId,
        adv.center_id,
        adv.customer_id,
        instDueAmt,
        newBal,
        installmentId,
        `Advance installment #${inst.installment_number}/${adv.installment_count || 1} (${adv.advance_number}) on Bill ${input.billNumber}`,
        ledgerIdempKey,
        actor.userId,
        txTimestamp,
      ]
    );

    await tx.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
       VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
              ($1, $4, 'ADVANCE_RECEIVABLE', 'CREDIT', $3);`,
      [txnId, ledgerAccountId, instDueAmt, adv.id]
    );

    const recIns = await tx.query(
      `INSERT INTO customer_advance_recoveries (
         advance_id, organization_id, center_id, customer_id, amount,
         recovery_mode, reference_bill_id, reference_number,
         ledger_transaction_id, cash_ledger_entry_id, idempotency_key,
         recovered_by, recovered_at, notes
       ) VALUES (
         $1, $2, $3, $4, $5,
         'BILL_DEDUCTION', $6, $7,
         $8, NULL, $9,
         $10, NOW(), $11
       ) RETURNING id;`,
      [
        adv.id,
        organizationId,
        adv.center_id,
        adv.customer_id,
        instDueAmt,
        input.billId,
        input.billNumber,
        txnId,
        input.idempotencyKey.slice(0, 128),
        actor.userId,
        `Scheduled installment #${inst.installment_number} due ${toDateOnly(inst.due_date)} deducted on bill ${input.billNumber}`,
      ]
    );
    const recoveryId = recIns.rows[0].id as string;

    await tx.query(
      `UPDATE customer_advance_installments
       SET recovered_amount = principal_amount,
           status = 'RECOVERED',
           bill_id = $1,
           recovery_id = $2,
           ledger_transaction_id = $3,
           recovered_at = NOW(),
           updated_at = NOW()
       WHERE id = $4;`,
      [input.billId, recoveryId, txnId, installmentId]
    );

    const newRecoveredPaise = toPaiseHalfUp(Number(adv.total_recovered_amount || 0)) + instDuePaise;
    const newOutstandingPaise = advOutstandingPaise - instDuePaise;
    const newStatus = newOutstandingPaise <= 0 ? 'FULLY_RECOVERED' : 'ACTIVE';

    await tx.query(
      `UPDATE customer_advances
       SET total_recovered_amount = $1,
           outstanding_amount = $2,
           status = $3,
           updated_at = NOW()
       WHERE id = $4;`,
      [fromPaise(newRecoveredPaise), fromPaise(newOutstandingPaise), newStatus, adv.id]
    );

    await tx.query(
      `INSERT INTO advance_receivable_entries (
         organization_id, center_id, advance_id, customer_id, journal_group_id,
         event_type, account_type, entry_type, amount, reference_entity, reference_id,
         idempotency_key, description, created_by
       ) VALUES
         ($1, $2, $3, $4, $5, 'INSTALLMENT_RECOVERY', 'CUSTOMER_PAYABLE', 'DEBIT', $6, 'MONTHLY_BILL', $7, $8, $10, $11),
         ($1, $2, $3, $4, $5, 'INSTALLMENT_RECOVERY', 'ADVANCE_RECEIVABLE', 'CREDIT', $6, 'MONTHLY_BILL', $7, $9, $10, $11);`,
      [
        organizationId,
        adv.center_id,
        adv.id,
        adv.customer_id,
        txnId,
        instDueAmt,
        input.billId,
        `ADV-INST-CP-DR-${input.idempotencyKey}`.slice(0, 128),
        `ADV-INST-AR-CR-${input.idempotencyKey}`.slice(0, 128),
        `Installment #${inst.installment_number} billed on ${input.billNumber}`,
        actor.userId,
      ]
    );

    await tx.query(
      `INSERT INTO audit_logs (
         organization_id, center_id, user_id, action, entity_type, entity_id, new_values
       ) VALUES ($1, $2, $3, 'ADVANCE_INSTALLMENT_RECOVERED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
      [
        organizationId,
        adv.center_id,
        actor.userId,
        adv.id,
        JSON.stringify({
          installmentId,
          installmentNumber: inst.installment_number,
          dueDate: toDateOnly(inst.due_date),
          amount: instDueAmt,
          billId: input.billId,
          billNumber: input.billNumber,
          ledgerTransactionId: txnId,
          balanceAfter: newBal,
          newOutstanding: fromPaise(newOutstandingPaise),
          newStatus,
        }),
      ]
    );

    return {
      installmentId,
      advanceId: adv.id,
      amount: instDueAmt,
      amountPaise: instDuePaise,
      ledgerTransactionId: txnId,
      recoveryId,
      balanceAfter: newBal,
      isReplay: false,
    };
  }

  public async recoverAdvanceInTransaction(
    tx: pg.PoolClient,
    organizationId: string,
    advanceId: string,
    actor: AdvanceActorContext,
    input: {
      amount: number;
      recoveryMode: 'BILL_DEDUCTION' | 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET';
      referenceBillId?: string | null;
      referenceNumber?: string | null;
      notes?: string | null;
      idempotencyKey: string;
    }
  ): Promise<{ recovery: AdvanceRecoveryRecordDTO; advance: CustomerAdvanceDetailDTO; isReplay: boolean }> {
    this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'recover advance');

    const advRes = await tx.query(
      `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
      [advanceId, organizationId]
    );
    if (advRes.rows.length === 0) {
      throw new NotFoundError('Advance not found.', 'ADVANCE_NOT_FOUND');
    }
    const adv = advRes.rows[0];

    await this.assertStaffActorInTx(
      tx,
      organizationId,
      actor,
      ADVANCE_DISBURSE_RECOVER_ROLES,
      'recover advance',
      adv.center_id
    );

    const existingRec = await tx.query(
      `SELECT * FROM customer_advance_recoveries WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
      [organizationId, input.idempotencyKey]
    );
    const recoverAmount = roundHalfUp(Number(input.amount), 2);
    if (existingRec.rows.length > 0) {
      const prev = existingRec.rows[0];
      if (
        prev.advance_id !== advanceId ||
        roundHalfUp(Number(prev.amount), 2) !== recoverAmount ||
        prev.recovery_mode !== input.recoveryMode ||
        (prev.reference_bill_id || null) !== (input.referenceBillId || null)
      ) {
        throw new ConflictError(
          'Idempotency key is already bound to a different advance or mismatched recovery payload.',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return {
        recovery: mapRecoveryRow(prev),
        advance: mapAdvanceRow(adv),
        isReplay: true,
      };
    }

    if (adv.status !== 'ACTIVE') {
      throw new BadRequestError(`Only ACTIVE advances can be recovered (current status: ${adv.status}).`);
    }

    if (input.recoveryMode === 'BILL_DEDUCTION') {
      if (!input.referenceBillId) {
        throw new BadRequestError('referenceBillId is required for BILL_DEDUCTION recovery.');
      }
      const billRes = await tx.query(
        `SELECT id, bill_status FROM monthly_bills WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [input.referenceBillId, organizationId]
      );
      if (billRes.rows.length === 0) {
        throw new NotFoundError('Referenced monthly bill not found in dairy organization.', 'BILL_NOT_FOUND');
      }
      if (billRes.rows[0].bill_status === 'CANCELLED') {
        throw new BadRequestError('Cannot recover advance against a CANCELLED monthly bill.');
      }
    }

    const outstanding = roundHalfUp(Number(adv.outstanding_amount || 0), 2);
    if (recoverAmount <= 0) {
      throw new BadRequestError('Recovery amount must be strictly positive.');
    }
    if (recoverAmount > outstanding) {
      throw new ConflictError(
        `Over-recovery blocked: attempted ₹${recoverAmount.toFixed(2)} exceeds remaining advance balance ₹${outstanding.toFixed(2)}.`,
        'OVER_RECOVERY_BLOCKED'
      );
    }

    const newRecoveredPaise = toPaiseHalfUp(Number(adv.total_recovered_amount || 0)) + toPaiseHalfUp(recoverAmount);
    const newOutstandingPaise = toPaiseHalfUp(outstanding) - toPaiseHalfUp(recoverAmount);
    const newRecoveredTotal = fromPaise(newRecoveredPaise);
    const newOutstanding = fromPaise(newOutstandingPaise);
    const newStatus = newOutstandingPaise <= 0 ? 'FULLY_RECOVERED' : 'ACTIVE';
    const isInstallmentSchedule = adv.accounting_mode === 'INSTALLMENT_SCHEDULE';

    let ledgerTxnId: string | null = null;
    let cashLedgerEntryId: string | null = null;

    if (input.recoveryMode === 'MANUAL_CASH' || input.recoveryMode === 'MANUAL_ONLINE') {
      const channel = input.recoveryMode === 'MANUAL_CASH' ? 'CASH' : 'ONLINE';
      const tzRes = await tx
        .query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId])
        .catch(() => ({ rows: [] as any[] }));
      const dairyTz = String(tzRes.rows[0]?.timezone || '').trim() || DEFAULT_DAIRY_TIMEZONE;
      const recoveryEntryDate = formatDateInTimeZone(new Date(), dairyTz);

      if (isInstallmentSchedule) {
        // TARGET MODEL: Direct repayment reduces ADVANCE_RECEIVABLE and records CASH/BANK inflow.
        // It does NOT credit CUSTOMER_PAYABLE (since disbursement did not debit CUSTOMER_PAYABLE).
        const jgId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO advance_receivable_entries (
             organization_id, center_id, advance_id, customer_id, journal_group_id,
             event_type, account_type, entry_type, amount, reference_entity, reference_id,
             idempotency_key, description, created_by
           ) VALUES
             ($1, $2, $3, $4, $5, 'MANUAL_REPAYMENT', 'CASH_BANK', 'DEBIT', $6, 'ADVANCE_RECOVERY', $3, $7, $9, $10),
             ($1, $2, $3, $4, $5, 'MANUAL_REPAYMENT', 'ADVANCE_RECEIVABLE', 'CREDIT', $6, 'ADVANCE_RECOVERY', $3, $8, $9, $10);`,
          [
            organizationId,
            adv.center_id,
            advanceId,
            adv.customer_id,
            jgId,
            recoverAmount,
            `ADV-MAN-CB-DR-${input.idempotencyKey}`.slice(0, 128),
            `ADV-MAN-AR-CR-${input.idempotencyKey}`.slice(0, 128),
            `Direct repayment (${input.recoveryMode}) on installment advance ${adv.advance_number}`,
            actor.userId,
          ]
        );

        // Settle oldest DUE installments first (in integer paise)
        let remPaise = toPaiseHalfUp(recoverAmount);
        const dueInsts = await tx.query(
          `SELECT id, principal_amount, recovered_amount
           FROM customer_advance_installments
           WHERE advance_id = $1 AND organization_id = $2 AND status = 'DUE'
           ORDER BY due_date ASC, installment_number ASC
           FOR UPDATE;`,
          [advanceId, organizationId]
        );
        for (const di of dueInsts.rows) {
          if (remPaise <= 0) break;
          const pPaise = toPaiseHalfUp(Number(di.principal_amount));
          const rPaise = toPaiseHalfUp(Number(di.recovered_amount || 0));
          const openPaise = pPaise - rPaise;
          if (openPaise <= 0) continue;
          const payPaise = Math.min(remPaise, openPaise);
          const nextRecPaise = rPaise + payPaise;
          const nextInstStatus = nextRecPaise >= pPaise ? 'RECOVERED' : 'DUE';
          await tx.query(
            `UPDATE customer_advance_installments
             SET recovered_amount = $1,
                 status = $2,
                 recovered_at = CASE WHEN $2 = 'RECOVERED' THEN NOW() ELSE recovered_at END,
                 updated_at = NOW()
             WHERE id = $3;`,
            [fromPaise(nextRecPaise), nextInstStatus, di.id]
          );
          remPaise -= payPaise;
        }
      } else {
        // LEGACY_FULL_PRINCIPAL_DEBIT: Direct cash/online repayments credit the farmer ledger
        // (restoring balance previously debited at disbursement) AND record cash/bank inflow.
        const acctRes = await tx.query(
          `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
          [adv.customer_id, organizationId]
        );
        let accountId: string;
        let nextBal = recoverAmount;
        if (acctRes.rows.length === 0) {
          const insAcct = await tx.query(
            `INSERT INTO customer_ledger_accounts (
              customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW()) RETURNING id;`,
            [adv.customer_id, organizationId, nextBal]
          );
          accountId = insAcct.rows[0].id;
        } else {
          accountId = acctRes.rows[0].id;
          const prevBalPaise = toPaiseHalfUp(Number(acctRes.rows[0].current_balance || 0));
          nextBal = fromPaise(prevBalPaise + toPaiseHalfUp(recoverAmount));
          await tx.query(
            `UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2;`,
            [nextBal, accountId]
          );
        }

        ledgerTxnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'ADVANCE_RECOVERY_CREDIT',
            'CREDIT', $5, $6, 'ADVANCE_RECOVERY', $7,
            $8, $9, $10, NOW()
          );`,
          [
            ledgerTxnId,
            organizationId,
            adv.center_id,
            adv.customer_id,
            recoverAmount,
            nextBal,
            advanceId,
            `Advance Repayment (${input.recoveryMode}) for ${adv.advance_number || advanceId.slice(0, 8)}`,
            `LEDGER-ADV-REC-${input.idempotencyKey}`,
            actor.userId,
          ]
        );

        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CASH_BANK', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`,
          [ledgerTxnId, adv.center_id, recoverAmount, accountId]
        );
      }

      const cashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, payment_reference,
          description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3::date, 'ADVANCE_RECOVERY_RECEIPT', $4, 'INFLOW',
          $5, 'ADVANCE_RECOVERY', $6, $7,
          $8, $9, $10, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          adv.center_id,
          recoveryEntryDate,
          channel,
          recoverAmount,
          advanceId,
          input.referenceNumber || null,
          `Advance recovery receipt (${adv.advance_number || advanceId.slice(0, 8)})`,
          `CASH-IN-ADV-REC-${input.idempotencyKey}`,
          actor.userId,
        ]
      );
      cashLedgerEntryId = cashRes.rows[0].id;
    }

    const recIns = await tx.query(
      `INSERT INTO customer_advance_recoveries (
        advance_id, organization_id, center_id, customer_id, amount,
        recovery_mode, reference_bill_id, reference_number,
        ledger_transaction_id, cash_ledger_entry_id, idempotency_key,
        recovered_by, recovered_at, notes
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8,
        $9, $10, $11,
        $12, NOW(), $13
      ) RETURNING *;`,
      [
        advanceId,
        organizationId,
        adv.center_id,
        adv.customer_id,
        recoverAmount,
        input.recoveryMode,
        input.referenceBillId || null,
        input.referenceNumber || null,
        ledgerTxnId,
        cashLedgerEntryId,
        input.idempotencyKey,
        actor.userId,
        input.notes || null,
      ]
    );

    const updAdv = await tx.query(
      `UPDATE customer_advances
       SET total_recovered_amount = $1,
           outstanding_amount = $2,
           status = $3,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *;`,
      [newRecoveredTotal, newOutstanding, newStatus, advanceId]
    );

    await tx.query(
      `INSERT INTO audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
      ) VALUES ($1, $2, $3, 'ADVANCE_RECOVERED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
      [
        organizationId,
        adv.center_id,
        actor.userId,
        advanceId,
        JSON.stringify({
          recoverAmount,
          recoveryMode: input.recoveryMode,
          newOutstanding,
          newStatus,
          referenceBillId: input.referenceBillId || null,
        }),
      ]
    );

    return {
      recovery: mapRecoveryRow(recIns.rows[0]),
      advance: mapAdvanceRow(updAdv.rows[0]),
      isReplay: false,
    };
  }

  public async recoverAdvance(
    organizationId: string,
    advanceId: string,
    actor: AdvanceActorContext,
    input: {
      amount: number;
      recoveryMode: 'BILL_DEDUCTION' | 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET';
      referenceBillId?: string | null;
      referenceNumber?: string | null;
      notes?: string | null;
      idempotencyKey: string;
    }
  ) {
    this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'recover advance');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction((tx) =>
      this.recoverAdvanceInTransaction(tx, organizationId, advanceId, actor, input)
    );
  }

  public async reverseBillAdvanceRecoveriesInTransaction(
    tx: pg.PoolClient,
    organizationId: string,
    billId: string,
    actor: AdvanceActorContext,
    reason: string,
    idempotencyKey?: string
  ): Promise<{ billId: string; reversedCount: number; restoredAmount: number; isIdempotentReplay: boolean }> {
    this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'reverse bill-linked advance recoveries');
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 3) {
      throw new BadRequestError('Reversal reason (minimum 3 characters) is mandatory.');
    }

    const billRes = await tx.query(
      `SELECT id, organization_id, center_id, bill_status FROM monthly_bills WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
      [billId, organizationId]
    );
    if (billRes.rows.length === 0) {
      throw new NotFoundError('Monthly bill not found in dairy organization.', 'BILL_NOT_FOUND');
    }
    const bill = billRes.rows[0];

    await this.assertStaffActorInTx(
      tx,
      organizationId,
      actor,
      ADVANCE_DISBURSE_RECOVER_ROLES,
      'reverse bill-linked advance recoveries',
      bill.center_id
    );

    if (bill.bill_status !== 'CANCELLED') {
      throw new BadRequestError(
        `Bill ${billId} must have status CANCELLED before reversing bill deductions (current: ${bill.bill_status}).`
      );
    }

    const baseIdem = (idempotencyKey?.trim() || `BILL-CANCEL-REV-${billId}`).slice(0, 90);
    const conflictRes = await tx.query(
      `SELECT id, reference_bill_id
       FROM customer_advance_recoveries
       WHERE organization_id = $1
         AND (reversal_idempotency_key = $2 OR reversal_idempotency_key LIKE $3)
         AND (reference_bill_id IS NULL OR reference_bill_id <> $4)
       LIMIT 1;`,
      [organizationId, baseIdem, `${baseIdem}:%`, billId]
    );
    if (conflictRes.rows.length > 0) {
      throw new ConflictError('Reversal idempotency key is already bound to another bill.', 'IDEMPOTENCY_CONFLICT');
    }

    const recRes = await tx.query(
      `SELECT *
       FROM customer_advance_recoveries
       WHERE reference_bill_id = $1
         AND organization_id = $2
         AND recovery_mode = 'BILL_DEDUCTION'
         AND status = 'POSTED'
       ORDER BY id ASC
       FOR UPDATE;`,
      [billId, organizationId]
    );

    if (recRes.rows.length === 0) {
      return {
        billId,
        reversedCount: 0,
        restoredAmount: 0,
        isIdempotentReplay: true,
      };
    }

    const advanceIds = Array.from(new Set(recRes.rows.map((r: any) => String(r.advance_id)))).sort();
    const advMap = new Map<string, any>();
    for (const aid of advanceIds) {
      const aRes = await tx.query(
        `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [aid, organizationId]
      );
      if (aRes.rows.length > 0) {
        advMap.set(aid, aRes.rows[0]);
      }
    }

    let reversedCount = 0;
    let restoredAmount = 0;

    for (const rec of recRes.rows) {
      const adv = advMap.get(String(rec.advance_id));
      if (!adv) {
        throw new NotFoundError(`Advance ${rec.advance_id} referenced by bill recovery not found.`, 'ADVANCE_NOT_FOUND');
      }

      const recAmountPaise = toPaiseHalfUp(Number(rec.amount || 0));
      const recAmount = fromPaise(recAmountPaise);
      const newRecoveredPaise = toPaiseHalfUp(Number(adv.total_recovered_amount || 0)) - recAmountPaise;
      const newOutstandingPaise = toPaiseHalfUp(Number(adv.outstanding_amount || 0)) + recAmountPaise;
      const newRecovered = fromPaise(newRecoveredPaise);
      const newOutstanding = fromPaise(newOutstandingPaise);
      if (newRecoveredPaise < 0 || newOutstandingPaise > toPaiseHalfUp(Number(adv.principal_amount || 0))) {
        throw new BadRequestError(`Bill recovery reversal bounds error on advance ${adv.id}.`);
      }

      const newStatus =
        adv.status === 'FULLY_RECOVERED' && newOutstandingPaise > 0 ? 'ACTIVE' : adv.status;
      const rowIdem = `${baseIdem}:${rec.id}`.slice(0, 128);
      let revLedgerTxnId: string | null = null;

      if (adv.accounting_mode === 'INSTALLMENT_SCHEDULE') {
        // Restore CUSTOMER_PAYABLE via compensating ADVANCE_RECOVERY_CREDIT (Debit ADVANCE_RECEIVABLE / Credit CUSTOMER_PAYABLE)
        // and restore scheduled installment(s) back to DUE — NO bogus cash/bank entries!
        const acctRes = await tx.query(
          `SELECT id, current_balance FROM customer_ledger_accounts
           WHERE customer_id = $1 AND organization_id = $2
           LIMIT 1 FOR UPDATE;`,
          [adv.customer_id, organizationId]
        );
        let ledgerAccountId: string;
        let nextBalPaise = recAmountPaise;
        if (acctRes.rows.length === 0) {
          const insAcct = await tx.query(
            `INSERT INTO customer_ledger_accounts (
              customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW()) RETURNING id;`,
            [adv.customer_id, organizationId, fromPaise(nextBalPaise)]
          );
          ledgerAccountId = insAcct.rows[0].id;
        } else {
          ledgerAccountId = acctRes.rows[0].id;
          nextBalPaise = toPaiseHalfUp(Number(acctRes.rows[0].current_balance ?? 0)) + recAmountPaise;
          await tx.query(
            `UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2;`,
            [fromPaise(nextBalPaise), ledgerAccountId]
          );
        }

        revLedgerTxnId = crypto.randomUUID();
        const linkedInstRes = await tx.query(
          `SELECT id, installment_number FROM customer_advance_installments
           WHERE recovery_id = $1 AND organization_id = $2
           LIMIT 1 FOR UPDATE;`,
          [rec.id, organizationId]
        );
        const linkedInstId = linkedInstRes.rows[0]?.id || null;

        await tx.query(
          `INSERT INTO ledger_transactions (
             id, organization_id, center_id, customer_id, transaction_type,
             direction, amount, balance_after, reference_entity, reference_id,
             description, idempotency_key, created_by, created_at
           ) VALUES (
             $1, $2, $3, $4, 'ADVANCE_RECOVERY_CREDIT',
             'CREDIT', $5, $6, $7, $8,
             $9, $10, $11, NOW()
           );`,
          [
            revLedgerTxnId,
            organizationId,
            adv.center_id,
            adv.customer_id,
            recAmount,
            fromPaise(nextBalPaise),
            linkedInstId ? 'ADVANCE_INSTALLMENT' : 'ADVANCE_RECOVERY',
            linkedInstId || rec.id,
            `Bill cancellation reversal for advance installment (${adv.advance_number}): ${cleanReason}`,
            `LEDGER-BILL-ADV-REV-${rowIdem}`.slice(0, 128),
            actor.userId,
          ]
        );

        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'ADVANCE_RECEIVABLE', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`,
          [revLedgerTxnId, adv.id, recAmount, ledgerAccountId]
        );

        await tx.query(
          `INSERT INTO advance_receivable_entries (
             organization_id, center_id, advance_id, customer_id, journal_group_id,
             event_type, account_type, entry_type, amount, reference_entity, reference_id,
             idempotency_key, description, created_by
           ) VALUES
             ($1, $2, $3, $4, $5, 'INSTALLMENT_REVERSAL', 'ADVANCE_RECEIVABLE', 'DEBIT', $6, 'MONTHLY_BILL', $7, $8, $10, $11),
             ($1, $2, $3, $4, $5, 'INSTALLMENT_REVERSAL', 'CUSTOMER_PAYABLE', 'CREDIT', $6, 'MONTHLY_BILL', $7, $9, $10, $11);`,
          [
            organizationId,
            adv.center_id,
            adv.id,
            adv.customer_id,
            revLedgerTxnId,
            recAmount,
            billId,
            `ADV-INST-REV-AR-DR-${rowIdem}`.slice(0, 128),
            `ADV-INST-REV-CP-CR-${rowIdem}`.slice(0, 128),
            `Bill cancelled: installment restored as DUE (${cleanReason})`,
            actor.userId,
          ]
        );

        if (linkedInstId) {
          await tx.query(
            `UPDATE customer_advance_installments
             SET status = 'DUE',
                 recovered_amount = 0.00,
                 bill_id = NULL,
                 recovery_id = NULL,
                 reversal_ledger_transaction_id = $1,
                 recovered_at = NULL,
                 updated_at = NOW()
             WHERE id = $2;`,
            [revLedgerTxnId, linkedInstId]
          );
        }
      }

      await tx.query(
        `UPDATE customer_advance_recoveries
         SET status = 'REVERSED',
             reversed_at = NOW(),
             reversed_by = $1,
             reversal_reason = $2,
             reversal_idempotency_key = $3,
             reversal_ledger_transaction_id = $4
         WHERE id = $5;`,
        [actor.userId, cleanReason, rowIdem, revLedgerTxnId, rec.id]
      );

      const updAdvRes = await tx.query(
        `UPDATE customer_advances
         SET total_recovered_amount = $1,
             outstanding_amount = $2,
             status = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *;`,
        [newRecovered, newOutstanding, newStatus, adv.id]
      );
      advMap.set(String(adv.id), updAdvRes.rows[0]);

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'ADVANCE_BILL_RECOVERY_REVERSED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
        [
          organizationId,
          adv.center_id,
          actor.userId,
          adv.id,
          JSON.stringify({
            recoveryId: rec.id,
            billId,
            restoredAmount: recAmount,
            newOutstanding,
            newStatus,
            reason: cleanReason,
          }),
        ]
      );

      reversedCount += 1;
      restoredAmount = roundHalfUp(restoredAmount + recAmount, 2);
    }

    return {
      billId,
      reversedCount,
      restoredAmount,
      isIdempotentReplay: false,
    };
  }

  public async reverseManualAdvanceRecovery(
    organizationId: string,
    recoveryId: string,
    actor: AdvanceActorContext,
    input: { reversalReason: string; idempotencyKey?: string }
  ): Promise<{
    recovery: AdvanceRecoveryRecordDTO;
    advance: CustomerAdvanceDetailDTO;
    reversalLedgerTransactionId: string | null;
    reversalCashLedgerEntryId: string | null;
    isIdempotentReplay: boolean;
  }> {
    this.assertStaffActor(actor, ADVANCE_DISBURSE_RECOVER_ROLES, 'reverse manual advance recovery');
    const cleanReason = String(input.reversalReason || '').trim();
    if (cleanReason.length < 3) {
      throw new BadRequestError('Reversal reason (minimum 3 characters) is mandatory.');
    }
    const idem = input.idempotencyKey?.trim() || `ADV-REC-REV-${recoveryId}`;

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const outcome = await db.withTransaction(async (tx) => {
      const recRes = await tx.query(
        `SELECT * FROM customer_advance_recoveries WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [recoveryId, organizationId]
      );
      if (recRes.rows.length === 0) {
        throw new NotFoundError('Advance recovery record not found.', 'RECOVERY_NOT_FOUND');
      }
      const rec = recRes.rows[0];

      await this.assertStaffActorInTx(
        tx,
        organizationId,
        actor,
        ADVANCE_DISBURSE_RECOVER_ROLES,
        'reverse manual advance recovery',
        rec.center_id
      );

      const existingIdem = await tx.query(
        `SELECT * FROM customer_advance_recoveries WHERE organization_id = $1 AND reversal_idempotency_key = $2 LIMIT 1;`,
        [organizationId, idem]
      );
      if (existingIdem.rows.length > 0) {
        if (existingIdem.rows[0].id !== recoveryId) {
          throw new ConflictError(
            'Reversal idempotency key is already bound to another recovery record.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        const replayAdvRes = await tx.query(
          `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [rec.advance_id, organizationId]
        );
        return {
          recovery: mapRecoveryRow(rec),
          advance: mapAdvanceRow(replayAdvRes.rows[0]),
          reversalLedgerTransactionId: rec.reversal_ledger_transaction_id ?? null,
          reversalCashLedgerEntryId: rec.reversal_cash_ledger_entry_id ?? null,
          isIdempotentReplay: true,
        };
      }

      if (!['MANUAL_CASH', 'MANUAL_ONLINE'].includes(rec.recovery_mode)) {
        throw new BadRequestError(
          `Recovery mode ${rec.recovery_mode} cannot be reversed directly; cancel the linked bill to reverse BILL_DEDUCTION recoveries.`
        );
      }

      if (rec.status === 'REVERSED') {
        throw new ConflictError('Recovery record has already been reversed.', 'ALREADY_REVERSED');
      }

      const advRes = await tx.query(
        `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [rec.advance_id, organizationId]
      );
      if (advRes.rows.length === 0) {
        throw new NotFoundError('Linked advance record not found.', 'ADVANCE_NOT_FOUND');
      }
      const adv = advRes.rows[0];

      const recAmountPaise = toPaiseHalfUp(Number(rec.amount));
      const recAmount = fromPaise(recAmountPaise);
      const newRecoveredPaise = toPaiseHalfUp(Number(adv.total_recovered_amount || 0)) - recAmountPaise;
      const newOutstandingPaise = toPaiseHalfUp(Number(adv.outstanding_amount || 0)) + recAmountPaise;
      const newRecovered = fromPaise(newRecoveredPaise);
      const newOutstanding = fromPaise(newOutstandingPaise);
      if (newRecoveredPaise < 0 || newOutstandingPaise > toPaiseHalfUp(Number(adv.principal_amount || 0))) {
        throw new BadRequestError(`Manual recovery reversal bounds error on advance ${adv.id}.`);
      }

      const newStatus =
        adv.status === 'FULLY_RECOVERED' && newOutstandingPaise > 0 ? 'ACTIVE' : adv.status;

      let revLedgerTxnId: string | null = null;
      let prevBal = 0;
      let nextBal = 0;

      if (adv.accounting_mode === 'INSTALLMENT_SCHEDULE') {
        const jgId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO advance_receivable_entries (
             organization_id, center_id, advance_id, customer_id, journal_group_id,
             event_type, account_type, entry_type, amount, reference_entity, reference_id,
             idempotency_key, description, created_by
           ) VALUES
             ($1, $2, $3, $4, $5, 'MANUAL_REPAYMENT_REVERSAL', 'ADVANCE_RECEIVABLE', 'DEBIT', $6, 'ADVANCE_RECOVERY', $7, $8, $10, $11),
             ($1, $2, $3, $4, $5, 'MANUAL_REPAYMENT_REVERSAL', 'CASH_BANK', 'CREDIT', $6, 'ADVANCE_RECOVERY', $7, $9, $10, $11);`,
          [
            organizationId,
            rec.center_id,
            adv.id,
            rec.customer_id,
            jgId,
            recAmount,
            rec.id,
            `ADV-MAN-REV-AR-DR-${idem}`.slice(0, 128),
            `ADV-MAN-REV-CB-CR-${idem}`.slice(0, 128),
            `Manual repayment reversal (${rec.recovery_mode}): ${cleanReason}`,
            actor.userId,
          ]
        );
        // Reopen newest recovered installments (without bill_id) up to recAmountPaise
        let remPaise = recAmountPaise;
        const recInsts = await tx.query(
          `SELECT id, recovered_amount
           FROM customer_advance_installments
           WHERE advance_id = $1 AND organization_id = $2
             AND recovered_amount > 0 AND bill_id IS NULL
           ORDER BY installment_number DESC
           FOR UPDATE;`,
          [adv.id, organizationId]
        );
        for (const ri of recInsts.rows) {
          if (remPaise <= 0) break;
          const rPaise = toPaiseHalfUp(Number(ri.recovered_amount));
          const revPaise = Math.min(remPaise, rPaise);
          await tx.query(
            `UPDATE customer_advance_installments
             SET recovered_amount = $1, status = 'DUE', recovered_at = NULL, updated_at = NOW()
             WHERE id = $2;`,
            [fromPaise(rPaise - revPaise), ri.id]
          );
          remPaise -= revPaise;
        }
      } else {
        const acctRes = await tx.query(
          `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
          [rec.customer_id, organizationId]
        );
        let accountId: string;
        nextBal = fromPaise(0 - recAmountPaise);
        if (acctRes.rows.length === 0) {
          const insAcct = await tx.query(
            `INSERT INTO customer_ledger_accounts (
              customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW()) RETURNING id;`,
            [rec.customer_id, organizationId, nextBal]
          );
          accountId = insAcct.rows[0].id;
        } else {
          accountId = acctRes.rows[0].id;
          const prevBalPaise = toPaiseHalfUp(Number(acctRes.rows[0].current_balance || 0));
          prevBal = fromPaise(prevBalPaise);
          nextBal = fromPaise(prevBalPaise - recAmountPaise);
          await tx.query(
            `UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2;`,
            [nextBal, accountId]
          );
        }

        revLedgerTxnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'ADVANCE_RECOVERY_REVERSAL_DEBIT',
            'DEBIT', $5, $6, 'ADVANCE_RECOVERY', $7,
            $8, $9, $10, NOW()
          );`,
          [
            revLedgerTxnId,
            organizationId,
            rec.center_id,
            rec.customer_id,
            recAmount,
            nextBal,
            rec.id,
            `Advance Recovery Reversal (${rec.recovery_mode}): ${cleanReason}`,
            `LEDGER-ADV-REV-${idem}`,
            actor.userId,
          ]
        );

        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                  ($1, $4, 'CASH_BANK', 'CREDIT', $3);`,
          [revLedgerTxnId, accountId, recAmount, rec.center_id]
        );
      }

      const channel = rec.recovery_mode === 'MANUAL_CASH' ? 'CASH' : 'ONLINE';
      const tzRes = await tx
        .query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId])
        .catch(() => ({ rows: [] as any[] }));
      const dairyTz = String(tzRes.rows[0]?.timezone || '').trim() || DEFAULT_DAIRY_TIMEZONE;
      const reversalEntryDate = formatDateInTimeZone(new Date(), dairyTz);
      const revCashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, payment_reference,
          description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3::date, 'ADVANCE_RECOVERY_REVERSAL', $4, 'OUTFLOW',
          $5, 'ADVANCE_RECOVERY', $6, $7,
          $8, $9, $10, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          rec.center_id,
          reversalEntryDate,
          channel,
          recAmount,
          rec.id,
          rec.reference_number || null,
          `Advance recovery reversal (${adv.advance_number || adv.id.slice(0, 8)}): ${cleanReason}`,
          `CASH-OUT-ADV-REV-${idem}`,
          actor.userId,
        ]
      );
      const revCashEntryId = revCashRes.rows[0].id as string;

      const updRecRes = await tx.query(
        `UPDATE customer_advance_recoveries
         SET status = 'REVERSED',
             reversed_at = NOW(),
             reversed_by = $1,
             reversal_reason = $2,
             reversal_idempotency_key = $3,
             reversal_ledger_transaction_id = $4,
             reversal_cash_ledger_entry_id = $5
         WHERE id = $6
         RETURNING *;`,
        [actor.userId, cleanReason, idem, revLedgerTxnId, revCashEntryId, rec.id]
      );

      const updAdvRes = await tx.query(
        `UPDATE customer_advances
         SET total_recovered_amount = $1,
             outstanding_amount = $2,
             status = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *;`,
        [newRecovered, newOutstanding, newStatus, adv.id]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'ADVANCE_MANUAL_RECOVERY_REVERSED', 'CUSTOMER_ADVANCE', $4, $5::jsonb);`,
        [
          organizationId,
          rec.center_id,
          actor.userId,
          adv.id,
          JSON.stringify({
            recoveryId: rec.id,
            restoredAmount: recAmount,
            newOutstanding,
            newStatus,
            prevBalance: prevBal,
            balanceAfter: nextBal,
            reversalLedgerTransactionId: revLedgerTxnId,
            reversalCashLedgerEntryId: revCashEntryId,
            reason: cleanReason,
          }),
        ]
      );

      return {
        recovery: mapRecoveryRow(updRecRes.rows[0]),
        advance: mapAdvanceRow(updAdvRes.rows[0]),
        reversalLedgerTransactionId: revLedgerTxnId,
        reversalCashLedgerEntryId: revCashEntryId,
        isIdempotentReplay: false,
      };
    });

    if (!outcome.isIdempotentReplay && outcome.reversalLedgerTransactionId) {
      try {
        realtimePublisher.broadcast({
          eventId: `EVT-ADV-REV-${outcome.recovery.id}`,
          eventType: 'LEDGER_UPDATED',
          schemaVersion: 1,
          organizationId,
          entityId: outcome.reversalLedgerTransactionId,
          aggregateVersion: 1,
          occurredAt: new Date().toISOString(),
          publishedAt: new Date().toISOString(),
          payload: {
            customerId: outcome.advance.customerId,
            advanceId: outcome.advance.id,
            recoveryId: outcome.recovery.id,
            transactionType: 'ADVANCE_RECOVERY_REVERSAL_DEBIT',
            amount: outcome.recovery.amount,
          },
        });
      } catch {}
    }

    return outcome;
  }
}

export const advanceService = new AdvanceService();

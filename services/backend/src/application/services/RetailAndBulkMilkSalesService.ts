import crypto from 'node:crypto';
import type pg from 'pg';
import {
  BulkBuyerLedgerDTO,
  BulkBuyerType,
  BulkDispatchSettlementDTO,
  BulkDispatchStatus,
  BulkDispatchStatusHistoryDTO,
  BulkMilkBuyerDTO,
  BulkMilkBuyerRateAgreementDTO,
  BulkMilkDispatchDTO,
  DEFAULT_DAIRY_TIMEZONE,
  MilkCategory,
  RetailCustomerOutstandingDTO,
  RetailMilkPaymentMode,
  RetailMilkSaleDTO,
  RetailMilkSaleItemDTO,
  RetailMilkSalePaymentDTO,
  RetailMilkSaleReturnDTO,
  SessionType,
  formatDateInTimeZone,
  multiplyDecimalHalfUp,
  roundHalfUp,
  toScaledInt,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/app-error.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { milkInventoryService } from './MilkInventoryService.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PLATFORM_PROHIBITED_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);
const DAIRY_WIDE_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT']);

export interface SalesActorContext {
  userId: string;
  role?: string | null;
  userRole?: string | null;
  actorType?: string | null;
  centerId?: string | null;
  centerIds?: string[];
}

function normalizeActor(actorInput: string | SalesActorContext): SalesActorContext {
  if (typeof actorInput === 'string') {
    return { userId: actorInput };
  }
  return actorInput;
}

function assertValidUuid(value: string, label: string, errorCode = 'INVALID_SALE'): string {
  if (!value || !UUID_RE.test(value)) {
    throw new BadRequestError(`Invalid UUID for ${label}.`, errorCode);
  }
  return value;
}

async function resolveDairyTimezoneInTx(
  tx: Pick<pg.PoolClient, 'query'>,
  organizationId: string
): Promise<string> {
  try {
    const res = await tx.query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId]);
    const tz = String(res.rows[0]?.timezone || '').trim();
    return tz || DEFAULT_DAIRY_TIMEZONE;
  } catch {
    return DEFAULT_DAIRY_TIMEZONE;
  }
}

function appendCenterScopeFilter(
  columnExpr: string,
  centerId: string | undefined,
  centerIds: string[] | undefined,
  params: any[],
  where: string[],
  errorCode: string
): void {
  if (centerId) {
    assertValidUuid(centerId, 'centerId', errorCode);
    params.push(centerId);
    where.push(`${columnExpr} = $${params.length}`);
  } else if (centerIds !== undefined) {
    if (centerIds.length === 0) {
      where.push('1 = 0');
    } else {
      const centerPlaceholders = centerIds.map((cid) => {
        assertValidUuid(cid, 'centerId', errorCode);
        params.push(cid);
        return `$${params.length}`;
      });
      where.push(`${columnExpr}::text IN (${centerPlaceholders.join(', ')})`);
    }
  }
}

function toPaise(value: number | string | null | undefined): bigint {
  return toScaledInt(Number(value ?? 0), 2);
}

function fromPaiseBigInt(paise: bigint): number {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  const num = Number(abs) / 100;
  return neg ? (num === 0 ? 0 : -num) : num;
}

function toMilliLiters(value: number | string | null | undefined): bigint {
  return toScaledInt(Number(value ?? 0), 3);
}

function fromMilliLiters(ml: bigint): number {
  return roundHalfUp(Number(ml) / 1000, 3);
}

function toDateOnly(v: unknown): string {
  if (!v) return formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function toIso(v: unknown): string {
  if (!v) return new Date().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function toOptionalIso(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function mapRetailSaleItemRow(r: any): RetailMilkSaleItemDTO {
  return {
    id: r.id,
    saleId: r.sale_id,
    lineNumber: Number(r.line_number),
    milkCategory: r.milk_category as MilkCategory | 'MIXED',
    quantityLiters: Number(r.quantity_liters),
    returnedQuantityLiters: Number(r.returned_quantity_liters ?? 0),
    fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
    snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
    clrDensity: r.clr_density != null ? Number(r.clr_density) : null,
    ratePerLiter: Number(r.rate_per_liter),
    lineGrossAmount: Number(r.line_gross_amount),
    lineDiscountAmount: Number(r.line_discount_amount ?? 0),
    lineNetAmount: Number(r.line_net_amount),
    notes: r.notes ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapRetailPaymentRow(r: any): RetailMilkSalePaymentDTO {
  return {
    id: r.id,
    saleId: r.sale_id,
    receiptNumber: r.receipt_number ?? null,
    paymentMode: r.payment_mode,
    amount: Number(r.amount),
    paymentReference: r.payment_reference ?? null,
    paymentDate: toDateOnly(r.payment_date),
    status: (r.status || 'POSTED') as 'POSTED' | 'REVERSED',
    reversedPaymentId: r.reversed_payment_id ?? null,
    cashLedgerEntryId: r.cash_ledger_entry_id ?? null,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    reversalReason: r.reversal_reason ?? null,
    idempotencyKey: r.idempotency_key ?? null,
    createdBy: r.created_by ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapRetailReturnRow(r: any): RetailMilkSaleReturnDTO {
  return {
    id: r.id,
    saleId: r.sale_id,
    returnNumber: r.return_number ?? null,
    returnedQuantityLiters: Number(r.return_quantity_liters),
    refundAmount: Number(r.refund_amount),
    refundMode: r.refund_mode,
    reason: r.reason,
    status: (r.status || 'POSTED') as 'POSTED' | 'REVERSED',
    cashLedgerEntryId: r.cash_ledger_entry_id ?? null,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    idempotencyKey: r.idempotency_key ?? null,
    createdBy: r.created_by ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapRetailSaleRow(
  r: any,
  extras?: {
    items?: RetailMilkSaleItemDTO[];
    payments?: RetailMilkSalePaymentDTO[];
    returns?: RetailMilkSaleReturnDTO[];
  }
): RetailMilkSaleDTO {
  const netPaise = toPaise(r.net_amount);
  const paidPaise = toPaise(r.paid_amount ?? 0);
  const status = (r.status || 'COMPLETED') as RetailMilkSaleDTO['status'];
  const outstandingPaise = status === 'CANCELLED' ? 0n : netPaise > paidPaise ? netPaise - paidPaise : 0n;

  return {
    id: r.id,
    saleCode: r.sale_code,
    invoiceNumber: r.invoice_number ?? r.sale_code,
    receiptNumber: r.receipt_number ?? null,
    organizationId: r.organization_id,
    centerId: r.center_id,
    centerName: r.center_name ?? null,
    saleMode: 'RETAIL_POS',
    customerId: r.customer_id ?? null,
    buyerName: r.buyer_name || 'Walk-in Customer',
    buyerPhone: r.buyer_phone ?? null,
    milkCategory: r.milk_category as MilkCategory | 'MIXED',
    quantityLiters: Number(r.quantity_liters),
    returnedQuantityLiters: Number(r.returned_quantity_liters ?? 0),
    fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
    snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
    clrDensity: r.clr_density != null ? Number(r.clr_density) : null,
    ratePerLiter: Number(r.rate_per_liter),
    grossAmount: Number(r.gross_amount),
    discountAmount: Number(r.discount_amount ?? 0),
    returnedAmount: Number(r.returned_amount ?? 0),
    netAmount: fromPaiseBigInt(netPaise),
    paidAmount: fromPaiseBigInt(paidPaise),
    outstandingAmount: fromPaiseBigInt(outstandingPaise),
    paymentMode: r.payment_mode as RetailMilkPaymentMode,
    paymentStatus: r.payment_status,
    paymentReference: r.payment_reference ?? null,
    businessDate: toDateOnly(r.business_date),
    shiftType: (r.shift_type || 'MORNING') as SessionType,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    cashLedgerEntryId: r.cash_ledger_entry_id ?? null,
    status,
    cancelledAt: toOptionalIso(r.cancelled_at),
    cancellationReason: r.cancellation_reason ?? null,
    correctedFromSaleId: r.corrected_from_sale_id ?? null,
    notes: r.notes ?? null,
    ...(extras?.items ? { items: extras.items } : {}),
    ...(extras?.payments ? { payments: extras.payments } : {}),
    ...(extras?.returns ? { returns: extras.returns } : {}),
    createdBy: r.created_by ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapBuyerRateAgreementRow(r: any): BulkMilkBuyerRateAgreementDTO {
  return {
    id: r.id,
    organizationId: r.organization_id,
    buyerId: r.buyer_id,
    milkCategory: r.milk_category as MilkCategory | 'MIXED',
    agreedRatePerLiter: Number(r.agreed_rate_per_liter),
    effectiveFrom: toDateOnly(r.effective_from),
    effectiveTo: r.effective_to ? toDateOnly(r.effective_to) : null,
    agreementReference: r.agreement_reference ?? null,
    notes: r.notes ?? null,
    isActive: Boolean(r.is_active),
    createdBy: r.created_by ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapBuyerRow(r: any): BulkMilkBuyerDTO {
  return {
    id: r.id,
    organizationId: r.organization_id,
    buyerCode: r.buyer_code,
    name: r.name,
    buyerType: r.buyer_type as BulkBuyerType,
    contactPerson: r.contact_person ?? null,
    phoneNumber: r.phone_number ?? null,
    email: r.email ?? null,
    address: r.address ?? null,
    gstNumber: r.gst_number ?? null,
    defaultCowRate: r.default_cow_rate != null ? Number(r.default_cow_rate) : null,
    defaultBuffaloRate: r.default_buffalo_rate != null ? Number(r.default_buffalo_rate) : null,
    defaultMixedRate: r.default_mixed_rate != null ? Number(r.default_mixed_rate) : null,
    creditLimitAmount: r.credit_limit_amount != null ? Number(r.credit_limit_amount) : null,
    paymentTermsDays: r.payment_terms_days != null ? Number(r.payment_terms_days) : null,
    isActive: Boolean(r.is_active),
    deactivatedAt: toOptionalIso(r.deactivated_at),
    deactivationReason: r.deactivation_reason ?? null,
    ...(r.outstanding_receivable_amount !== undefined
      ? { outstandingReceivableAmount: fromPaiseBigInt(toPaise(r.outstanding_receivable_amount)) }
      : {}),
    ...(r.total_dispatches_count !== undefined
      ? { totalDispatchesCount: Number(r.total_dispatches_count ?? 0) }
      : {}),
    ...(r.total_dispatched_liters !== undefined
      ? { totalDispatchedLiters: roundHalfUp(Number(r.total_dispatched_liters ?? 0), 3) }
      : {}),
    ...(r.total_accepted_liters !== undefined
      ? { totalAcceptedLiters: roundHalfUp(Number(r.total_accepted_liters ?? 0), 3) }
      : {}),
    ...(r.total_net_receivable_amount !== undefined
      ? { totalNetReceivableAmount: fromPaiseBigInt(toPaise(r.total_net_receivable_amount)) }
      : {}),
    ...(r.total_settled_amount !== undefined
      ? { totalSettledAmount: fromPaiseBigInt(toPaise(r.total_settled_amount)) }
      : {}),
    createdAt: toIso(r.created_at),
    updatedAt: toOptionalIso(r.updated_at) ?? undefined,
  };
}

function mapDispatchSettlementRow(r: any): BulkDispatchSettlementDTO {
  return {
    id: r.id,
    dispatchId: r.dispatch_id,
    receiptNumber: r.receipt_number ?? null,
    paymentDate: toDateOnly(r.settlement_date),
    amount: fromPaiseBigInt(toPaise(r.amount)),
    paymentMode: r.payment_channel,
    paymentReference: r.payment_reference,
    notes: r.notes ?? null,
    status: (r.status || 'POSTED') as 'POSTED' | 'REVERSED',
    reversedSettlementId: r.reversed_settlement_id ?? null,
    reversalReason: r.reversal_reason ?? null,
    reversedAt: toOptionalIso(r.reversed_at),
    reversedBy: r.reversed_by ?? null,
    cashLedgerEntryId: r.cash_ledger_entry_id ?? null,
    idempotencyKey: r.idempotency_key ?? null,
    createdBy: r.recorded_by ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapDispatchStatusHistoryRow(r: any): BulkDispatchStatusHistoryDTO {
  return {
    id: r.id,
    dispatchId: r.dispatch_id,
    fromStatus: (r.from_status || null) as BulkDispatchStatus | null,
    toStatus: r.to_status as BulkDispatchStatus,
    reason: r.reason ?? null,
    changedBy: r.changed_by ?? null,
    createdAt: toIso(r.created_at),
  };
}

function mapDispatchRow(r: any, settlements?: BulkDispatchSettlementDTO[]): BulkMilkDispatchDTO {
  const netReceivablePaise = toPaise(r.net_receivable_amount ?? 0);
  const settledPaise = toPaise(r.settled_amount ?? 0);
  const outstandingPaise = netReceivablePaise > settledPaise ? netReceivablePaise - settledPaise : 0n;

  return {
    id: r.id,
    challanNumber: r.challan_number,
    organizationId: r.organization_id,
    centerId: r.center_id,
    centerName: r.center_name ?? null,
    buyerId: r.buyer_id,
    buyerName: r.buyer_name ?? null,
    buyerType: r.buyer_type as BulkBuyerType | undefined,
    dispatchDate: toDateOnly(r.dispatch_date),
    dispatchTime: r.dispatch_time || '08:00',
    shiftType: (r.shift_type || null) as SessionType | null,
    milkCategory: r.milk_category as MilkCategory | 'MIXED',
    dispatchedQuantityLiters: Number(r.dispatched_quantity_liters),
    acceptedQuantityLiters: r.accepted_quantity_liters != null ? Number(r.accepted_quantity_liters) : null,
    rejectedQuantityLiters: r.rejected_quantity_liters != null ? Number(r.rejected_quantity_liters) : 0,
    shortageLiters: r.shortage_liters != null ? Number(r.shortage_liters) : 0,
    fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
    snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
    clrDensity: r.clr_density != null ? Number(r.clr_density) : null,
    acceptedFatPercentage: r.accepted_fat_percentage != null ? Number(r.accepted_fat_percentage) : null,
    acceptedSnfPercentage: r.accepted_snf_percentage != null ? Number(r.accepted_snf_percentage) : null,
    acceptedClrDensity: r.accepted_clr_density != null ? Number(r.accepted_clr_density) : null,
    ratePerLiter: Number(r.rate_per_liter),
    dispatchRateMode: (r.dispatch_rate_mode || 'MANUAL') as BulkMilkDispatchDTO['dispatchRateMode'],
    agreementId: r.agreement_id ?? null,
    grossDispatchValue: fromPaiseBigInt(toPaise(r.gross_dispatch_value)),
    acceptedValue: fromPaiseBigInt(toPaise(r.accepted_value ?? 0)),
    deductionAdjustmentAmount: fromPaiseBigInt(toPaise(r.deduction_adjustment_amount ?? 0)),
    netReceivableAmount: fromPaiseBigInt(netReceivablePaise),
    settledAmount: fromPaiseBigInt(settledPaise),
    outstandingReceivableAmount: fromPaiseBigInt(outstandingPaise),
    tankerNumber: r.tanker_number ?? null,
    driverName: r.driver_name ?? null,
    driverPhone: r.driver_phone ?? null,
    sealNumber: r.seal_number ?? null,
    sourceProcurementLiters: r.source_procurement_liters != null ? Number(r.source_procurement_liters) : null,
    status: (r.status || 'DISPATCHED') as BulkDispatchStatus,
    paymentStatus: r.payment_status || 'UNPAID',
    invoiceNumber: r.invoice_number ?? null,
    dispatchedAt: toOptionalIso(r.dispatched_at),
    acceptedAt: toOptionalIso(r.accepted_at),
    rejectedAt: toOptionalIso(r.rejected_at),
    cancelledAt: toOptionalIso(r.cancelled_at),
    cancellationReason: r.cancellation_reason ?? null,
    notes: r.notes ?? null,
    ...(settlements ? { settlements } : {}),
    createdAt: toIso(r.created_at),
  };
}

export class RetailAndBulkMilkSalesService {
  private async assertSalesActorInTx(
    tx: pg.PoolClient,
    organizationId: string,
    actorInput: string | SalesActorContext,
    targetCenterId?: string | null,
    actionLabel = 'perform dairy sales operation'
  ): Promise<{ userId: string; role: string }> {
    const actor = normalizeActor(actorInput);
    if (!actor?.userId || !UUID_RE.test(actor.userId)) {
      throw new ForbiddenError(`Authenticated user is required to ${actionLabel}.`, 'CROSS_TENANT_ACCESS_DENIED');
    }
    const tokenRole = String(actor.userRole || actor.role || '').trim().toUpperCase();
    const baseTokenRole = String(actor.role || '').trim().toUpperCase();
    if (
      PLATFORM_PROHIBITED_ROLES.has(tokenRole) ||
      PLATFORM_PROHIBITED_ROLES.has(baseTokenRole) ||
      actor.actorType === 'CUSTOMER' ||
      tokenRole === 'FARMER_CUSTOMER' ||
      baseTokenRole === 'FARMER_CUSTOMER'
    ) {
      throw new ForbiddenError(
        `Role ${tokenRole || baseTokenRole || 'UNKNOWN'} is not permitted to ${actionLabel}.`,
        'CROSS_TENANT_ACCESS_DENIED'
      );
    }

    let effectiveRole = tokenRole || 'DAIRY_ADMIN';
    const userRes = await tx.query(
      `SELECT id, organization_id, role, user_role, status FROM users WHERE id = $1 LIMIT 1;`,
      [actor.userId]
    );
    if (userRes.rows.length > 0) {
      const u = userRes.rows[0];
      if (u.organization_id !== organizationId) {
        throw new ForbiddenError('Cross-tenant staff actor rejected.', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (String(u.status || '').trim().toUpperCase() !== 'ACTIVE') {
        throw new ForbiddenError('Inactive user cannot perform dairy sales operations.', 'CROSS_TENANT_ACCESS_DENIED');
      }
      const dbRole = String(u.role || '').trim().toUpperCase();
      const dbUserRole = String(u.user_role || '').trim().toUpperCase();
      if (
        PLATFORM_PROHIBITED_ROLES.has(dbRole) ||
        PLATFORM_PROHIBITED_ROLES.has(dbUserRole) ||
        dbRole === 'FARMER_CUSTOMER' ||
        dbUserRole === 'FARMER_CUSTOMER'
      ) {
        throw new ForbiddenError('Platform/customer role cannot execute staff sales operations.', 'CROSS_TENANT_ACCESS_DENIED');
      }
      effectiveRole = dbUserRole && dbUserRole !== 'DAIRY_STAFF' ? dbUserRole : dbRole || effectiveRole;
    }

    if (targetCenterId) {
      assertValidUuid(targetCenterId, 'centerId', 'INVALID_SALE');
      const centerRes = await tx.query(
        `SELECT id, organization_id, status FROM dairy_centers WHERE id = $1 LIMIT 1;`,
        [targetCenterId]
      );
      if (centerRes.rows.length === 0) {
        throw new NotFoundError('Dairy center not found.', 'INVALID_SALE');
      }
      const center = centerRes.rows[0];
      if (center.organization_id !== organizationId) {
        throw new ForbiddenError('Cross-tenant center reference blocked.', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (String(center.status || '').trim().toUpperCase() !== 'ACTIVE') {
        throw new BadRequestError('Selected collection center is not ACTIVE.', 'INVALID_SALE');
      }

      if (!DAIRY_WIDE_ROLES.has(effectiveRole)) {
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
            `Center-scoped role ${effectiveRole} lacks an active assignment for center ${targetCenterId}.`,
            'CROSS_TENANT_ACCESS_DENIED'
          );
        }
        const tokenCenters = new Set(actor.centerIds || []);
        if (actor.centerId) tokenCenters.add(actor.centerId);
        if (tokenCenters.size > 0 && !tokenCenters.has(targetCenterId)) {
          throw new ForbiddenError('Cross-center operation blocked.', 'CROSS_TENANT_ACCESS_DENIED');
        }
      }
    }

    return { userId: actor.userId, role: effectiveRole };
  }

  private async resolveDefaultCenterIdInTx(
    tx: pg.PoolClient,
    organizationId: string,
    provided?: string | null
  ): Promise<string> {
    if (provided) {
      assertValidUuid(provided, 'centerId', 'INVALID_SALE');
      const res = await tx.query(
        `SELECT id, organization_id, status FROM dairy_centers WHERE id = $1 LIMIT 1;`,
        [provided]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Collection center not found.', 'INVALID_SALE');
      }
      if (res.rows[0].organization_id !== organizationId) {
        throw new ForbiddenError('Cross-tenant center reference blocked.', 'CROSS_TENANT_ACCESS_DENIED');
      }
      if (String(res.rows[0].status || '').toUpperCase() !== 'ACTIVE') {
        throw new BadRequestError('Selected collection center is not ACTIVE.', 'INVALID_SALE');
      }
      return provided;
    }

    const res = await tx.query(
      `SELECT id FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
      [organizationId]
    );
    if (res.rows.length === 0) {
      throw new BadRequestError('No active collection center found for dairy.', 'INVALID_SALE');
    }
    return res.rows[0].id;
  }

  private async lockOrCreateCustomerLedgerAccount(
    tx: pg.PoolClient,
    organizationId: string,
    customerId: string
  ): Promise<{ id: string; balancePaise: bigint }> {
    const acctRes = await tx.query(
      `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
      [customerId, organizationId]
    );
    if (acctRes.rows.length > 0) {
      return {
        id: acctRes.rows[0].id,
        balancePaise: toPaise(acctRes.rows[0].current_balance ?? 0),
      };
    }
    const insAcct = await tx.query(
      `INSERT INTO customer_ledger_accounts (
        customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
      ) VALUES ($1, $2, 'INR', 0.00, 'ACTIVE', NOW(), NOW()) RETURNING id, current_balance;`,
      [customerId, organizationId]
    );
    return {
      id: insAcct.rows[0].id,
      balancePaise: toPaise(insAcct.rows[0].current_balance ?? 0),
    };
  }

  private async appendDispatchHistory(
    tx: pg.PoolClient,
    organizationId: string,
    dispatchId: string,
    fromStatus: string | null,
    toStatus: string,
    reason: string | null,
    changedBy: string
  ) {
    await tx.query(
      `INSERT INTO bulk_dispatch_status_history (
        organization_id, dispatch_id, from_status, to_status, reason, changed_by
      ) VALUES ($1, $2, $3, $4, $5, $6);`,
      [organizationId, dispatchId, fromStatus, toStatus, reason, changedBy]
    );
  }

  public async listRetailSales(
    organizationId: string,
    filters: {
      centerId?: string;
      centerIds?: string[];
      businessDate?: string;
      fromDate?: string;
      toDate?: string;
      paymentMode?: string;
      paymentStatus?: string;
      status?: string;
      customerId?: string;
      walkInOnly?: boolean;
      limit?: number;
    }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['rms.organization_id = $1'];
    appendCenterScopeFilter(
      'rms.center_id',
      filters.centerId,
      filters.centerIds,
      params,
      where,
      'INVALID_SALE'
    );
    if (filters.businessDate) {
      params.push(filters.businessDate.slice(0, 10));
      where.push(`rms.business_date = $${params.length}::date`);
    }
    if (filters.fromDate) {
      params.push(filters.fromDate.slice(0, 10));
      where.push(`rms.business_date >= $${params.length}::date`);
    }
    if (filters.toDate) {
      params.push(filters.toDate.slice(0, 10));
      where.push(`rms.business_date <= $${params.length}::date`);
    }
    if (filters.paymentMode) {
      params.push(filters.paymentMode.toUpperCase());
      where.push(`rms.payment_mode = $${params.length}`);
    }
    if (filters.paymentStatus) {
      params.push(filters.paymentStatus.toUpperCase());
      where.push(`rms.payment_status = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status.toUpperCase());
      where.push(`rms.status = $${params.length}`);
    }
    if (filters.customerId) {
      assertValidUuid(filters.customerId, 'customerId', 'INVALID_SALE');
      params.push(filters.customerId);
      where.push(`rms.customer_id = $${params.length}`);
    }
    if (filters.walkInOnly) {
      where.push(`rms.customer_id IS NULL`);
    }

    const limit = Math.min(Math.max(Number(filters.limit || 100), 1), 500);
    const res = await db.query(
      `SELECT rms.*, dc.name AS center_name
       FROM retail_milk_sales rms
       LEFT JOIN dairy_centers dc ON dc.id = rms.center_id
       WHERE ${where.join(' AND ')}
       ORDER BY rms.business_date DESC, rms.created_at DESC
       LIMIT ${limit};`,
      params
    );
    return res.rows.map((r) => mapRetailSaleRow(r));
  }

  public async getRetailSaleDetail(
    organizationId: string,
    saleId: string,
    actorInput?: string | SalesActorContext
  ): Promise<RetailMilkSaleDTO> {
    assertValidUuid(saleId, 'saleId', 'INVALID_SALE');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `SELECT rms.*, dc.name AS center_name
       FROM retail_milk_sales rms
       LEFT JOIN dairy_centers dc ON dc.id = rms.center_id
       WHERE rms.id = $1 AND rms.organization_id = $2
       LIMIT 1;`,
      [saleId, organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Retail milk sale not found.', 'RETAIL_SALE_NOT_FOUND');
    }
    if (actorInput) {
      await this.assertSalesActorInTx(db as any, organizationId, actorInput, res.rows[0].center_id, 'view retail milk sale');
    }
    const [itemsRes, payRes, retRes] = await Promise.all([
      db.query(
        `SELECT * FROM retail_milk_sale_items WHERE sale_id = $1 AND organization_id = $2 ORDER BY line_number ASC;`,
        [saleId, organizationId]
      ),
      db.query(
        `SELECT * FROM retail_milk_sale_payments WHERE sale_id = $1 AND organization_id = $2 ORDER BY created_at ASC;`,
        [saleId, organizationId]
      ),
      db.query(
        `SELECT * FROM retail_milk_sale_returns WHERE sale_id = $1 AND organization_id = $2 ORDER BY created_at ASC;`,
        [saleId, organizationId]
      ),
    ]);

    return mapRetailSaleRow(res.rows[0], {
      items: itemsRes.rows.map(mapRetailSaleItemRow),
      payments: payRes.rows.map(mapRetailPaymentRow),
      returns: retRes.rows.map(mapRetailReturnRow),
    });
  }

  public async getCustomerRetailOutstanding(
    organizationId: string,
    customerId: string
  ): Promise<{ summary: RetailCustomerOutstandingDTO; openSales: RetailMilkSaleDTO[] }> {
    assertValidUuid(customerId, 'customerId', 'INVALID_SALE');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const custRes = await db.query(
      `SELECT id, organization_id, full_name, farmer_code, normalized_mobile_number AS phone_number
       FROM customers
       WHERE (id = $1 OR global_customer_id = $1) AND organization_id = $2
       LIMIT 1;`,
      [customerId, organizationId]
    );
    if (custRes.rows.length === 0) {
      throw new NotFoundError('Customer not found in this dairy.', 'CUSTOMER_NOT_FOUND');
    }
    const cust = custRes.rows[0];
    const salesRes = await db.query(
      `SELECT rms.*, dc.name AS center_name
       FROM retail_milk_sales rms
       LEFT JOIN dairy_centers dc ON dc.id = rms.center_id
       WHERE rms.organization_id = $1
         AND rms.customer_id = $2
       ORDER BY rms.business_date DESC, rms.created_at DESC;`,
      [organizationId, cust.id]
    );

    let totalCreditPaise = 0n;
    let totalPaidPaise = 0n;
    let totalReturnedCreditPaise = 0n;
    let totalCancelledPaise = 0n;
    let totalOutstandingPaise = 0n;
    const openSales: RetailMilkSaleDTO[] = [];

    for (const row of salesRes.rows) {
      const dto = mapRetailSaleRow(row);
      if (dto.status === 'CANCELLED') {
        totalCancelledPaise += toPaise(dto.grossAmount - (dto.discountAmount ?? 0));
        continue;
      }
      if (dto.ledgerTransactionId) {
        totalCreditPaise += toPaise(dto.grossAmount - (dto.discountAmount ?? 0));
      }
      totalPaidPaise += toPaise(dto.paidAmount ?? 0);
      totalReturnedCreditPaise += toPaise(dto.returnedAmount ?? 0);
      const outP = toPaise(dto.outstandingAmount ?? 0);
      totalOutstandingPaise += outP;
      if (outP > 0n) {
        openSales.push(dto);
      }
    }

    return {
      summary: {
        customerId: cust.id,
        customerName: cust.full_name,
        farmerCode: cust.farmer_code ?? null,
        phoneNumber: cust.phone_number ?? null,
        totalCreditSalesAmount: fromPaiseBigInt(totalCreditPaise),
        totalPaidAmount: fromPaiseBigInt(totalPaidPaise),
        totalReturnedCreditAmount: fromPaiseBigInt(totalReturnedCreditPaise),
        totalCancelledAmount: fromPaiseBigInt(totalCancelledPaise),
        outstandingReceivableAmount: fromPaiseBigInt(totalOutstandingPaise),
        openCreditSalesCount: openSales.length,
      },
      openSales,
    };
  }

  public async getRetailDailySummary(
    organizationId: string,
    filters: { businessDate?: string; fromDate?: string; toDate?: string; centerId?: string }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['organization_id = $1'];
    if (filters.centerId) {
      assertValidUuid(filters.centerId, 'centerId', 'INVALID_SALE');
      params.push(filters.centerId);
      where.push(`center_id = $${params.length}`);
    }
    if (filters.businessDate) {
      params.push(filters.businessDate.slice(0, 10));
      where.push(`business_date = $${params.length}::date`);
    } else {
      if (filters.fromDate) {
        params.push(filters.fromDate.slice(0, 10));
        where.push(`business_date >= $${params.length}::date`);
      }
      if (filters.toDate) {
        params.push(filters.toDate.slice(0, 10));
        where.push(`business_date <= $${params.length}::date`);
      }
    }

    const salesRes = await db.query(
      `SELECT
         COUNT(*) AS total_sales_count,
         SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_sales_count,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN quantity_liters ELSE 0 END), 0) AS total_sold_liters,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN returned_quantity_liters ELSE 0 END), 0) AS total_returned_liters,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN gross_amount ELSE 0 END), 0) AS gross_amount,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(discount_amount, 0) ELSE 0 END), 0) AS discount_amount,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN returned_amount ELSE 0 END), 0) AS returned_amount,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN net_amount ELSE 0 END), 0) AS net_amount,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(paid_amount, 0) ELSE 0 END), 0) AS collected_amount,
         COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN (net_amount - COALESCE(paid_amount, 0)) ELSE 0 END), 0) AS credit_outstanding_amount
       FROM retail_milk_sales
       WHERE ${where.join(' AND ')};`,
      params
    );

    const payWhere = [...where].map((w) =>
      w.replace('business_date', 'p.payment_date').replace('center_id', 'p.center_id').replace('organization_id', 'p.organization_id')
    );
    const payRes = await db.query(
      `SELECT p.payment_mode, COUNT(*) AS payment_count, COALESCE(SUM(p.amount), 0) AS total_amount
       FROM retail_milk_sale_payments p
       WHERE ${payWhere.join(' AND ')}
         AND p.status = 'POSTED'
       GROUP BY p.payment_mode
       ORDER BY p.payment_mode ASC;`,
      params
    );

    const row = salesRes.rows[0] || {};
    return {
      totalSalesCount: Number(row.total_sales_count ?? 0),
      cancelledSalesCount: Number(row.cancelled_sales_count ?? 0),
      totalSoldLiters: roundHalfUp(Number(row.total_sold_liters ?? 0), 3),
      totalReturnedLiters: roundHalfUp(Number(row.total_returned_liters ?? 0), 3),
      grossAmount: fromPaiseBigInt(toPaise(row.gross_amount)),
      discountAmount: fromPaiseBigInt(toPaise(row.discount_amount)),
      returnedAmount: fromPaiseBigInt(toPaise(row.returned_amount)),
      netAmount: fromPaiseBigInt(toPaise(row.net_amount)),
      collectedAmount: fromPaiseBigInt(toPaise(row.collected_amount)),
      creditOutstandingAmount: fromPaiseBigInt(toPaise(row.credit_outstanding_amount)),
      paymentModeTotals: payRes.rows.map((p: any) => ({
        paymentMode: p.payment_mode,
        paymentCount: Number(p.payment_count ?? 0),
        totalAmount: fromPaiseBigInt(toPaise(p.total_amount)),
      })),
    };
  }

  public async createRetailSaleInTx(
    tx: pg.PoolClient,
    organizationId: string,
    actorInput: string | SalesActorContext,
    input: {
      idempotencyKey: string;
      centerId?: string;
      customerId?: string | null;
      buyerName?: string;
      buyerPhone?: string | null;
      milkCategory?: 'COW' | 'BUFFALO' | 'MIXED';
      quantityLiters?: number;
      fatPercentage?: number | null;
      snfPercentage?: number | null;
      clrDensity?: number | null;
      ratePerLiter?: number;
      items?: Array<{
        milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
        quantityLiters: number;
        fatPercentage?: number | null;
        snfPercentage?: number | null;
        clrDensity?: number | null;
        ratePerLiter?: number;
        discountAmount?: number;
        notes?: string | null;
      }>;
      discountAmount?: number;
      paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CREDIT_LEDGER' | 'MIXED';
      paidAmount?: number;
      paymentAllocations?: Array<{
        paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
        amount: number;
        paymentReference?: string | null;
      }>;
      paymentReference?: string | null;
      businessDate?: string;
      shift?: 'MORNING' | 'EVENING';
      notes?: string | null;
      correctedFromSaleId?: string | null;
      sourceTankId?: string | null;
      sourceBatchId?: string | null;
      stockBypassReason?: string | null;
    }
  ): Promise<{ sale: RetailMilkSaleDTO; isReplay: boolean }> {
    const actorCtx = normalizeActor(actorInput);
    const centerId = await this.resolveDefaultCenterIdInTx(
      tx,
      organizationId,
      input.centerId || actorCtx.centerId
    );
    const verifiedActor = await this.assertSalesActorInTx(
      tx,
      organizationId,
      actorCtx,
      centerId,
      'record retail milk sale'
    );

    const rawItems =
      Array.isArray(input.items) && input.items.length > 0
        ? input.items
        : input.milkCategory && input.quantityLiters !== undefined
          ? [
              {
                milkCategory: input.milkCategory,
                quantityLiters: input.quantityLiters,
                fatPercentage: input.fatPercentage ?? null,
                snfPercentage: input.snfPercentage ?? null,
                clrDensity: input.clrDensity ?? null,
                ratePerLiter: input.ratePerLiter,
                discountAmount: 0,
                notes: null,
              },
            ]
          : [];

    if (rawItems.length === 0) {
      throw new BadRequestError('At least one retail milk item is required.', 'INVALID_SALE');
    }

    // Load active rate configs inside transaction if any item lacks explicit ratePerLiter
    const activeRates: Array<{ milkCategory: string; ratePerLiter: number }> = [];
    const needsRateLookup = rawItems.some((item) => !item.ratePerLiter || item.ratePerLiter <= 0);
    if (needsRateLookup) {
      for (const cat of ['COW', 'BUFFALO', 'MIXED'] as const) {
        const cRes = await tx.query(
          `SELECT rate_per_liter FROM dairy_sales_rate_configs
           WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 AND is_active = TRUE
             AND (effective_to IS NULL OR effective_to >= NOW())
           ORDER BY version_number DESC, effective_from DESC
           LIMIT 1;`,
          [organizationId, cat, centerId]
        );
        if (cRes.rows.length > 0) {
          activeRates.push({ milkCategory: cat, ratePerLiter: Number(cRes.rows[0].rate_per_liter) });
          continue;
        }
        const oRes = await tx.query(
          `SELECT rate_per_liter FROM dairy_sales_rate_configs
           WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL AND is_active = TRUE
             AND (effective_to IS NULL OR effective_to >= NOW())
           ORDER BY version_number DESC, effective_from DESC
           LIMIT 1;`,
          [organizationId, cat]
        );
        if (oRes.rows.length > 0) {
          activeRates.push({ milkCategory: cat, ratePerLiter: Number(oRes.rows[0].rate_per_liter) });
        }
      }
    }

    const resolvedItems: Array<{
      lineNumber: number;
      milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
      quantityLiters: number;
      qtyMl: bigint;
      ratePerLiter: number;
      lineGrossPaise: bigint;
      lineDiscountPaise: bigint;
      lineNetPaise: bigint;
      fatPercentage: number | null;
      snfPercentage: number | null;
      clrDensity: number | null;
      notes: string | null;
    }> = [];

    let totalQtyMl = 0n;
    let totalGrossPaise = 0n;
    let itemDiscountSumPaise = 0n;

    for (let idx = 0; idx < rawItems.length; idx++) {
      const item = rawItems[idx];
      if (!item) continue;
      const qty = roundHalfUp(Number(item.quantityLiters), 3);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new BadRequestError(`Item ${idx + 1} quantity must be positive.`, 'INVALID_SALE');
      }
      const qtyMl = toMilliLiters(qty);
      let rate = item.ratePerLiter ? roundHalfUp(Number(item.ratePerLiter), 2) : 0;
      if (!rate) {
        const match = activeRates.find((r) => r.milkCategory === item.milkCategory);
        if (!match) {
          throw new BadRequestError(
            `No active sales rate configured for ${item.milkCategory} milk and no ratePerLiter supplied.`,
            'INVALID_SALE'
          );
        }
        rate = match.ratePerLiter;
      }
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new BadRequestError(`Item ${idx + 1} ratePerLiter must be positive.`, 'INVALID_SALE');
      }

      const lineGross = multiplyDecimalHalfUp(qty, rate, 2);
      const lineGrossPaise = toPaise(lineGross);
      const lineDiscountPaise = toPaise(item.discountAmount ?? 0);
      if (lineDiscountPaise < 0n || lineDiscountPaise > lineGrossPaise) {
        throw new BadRequestError(`Item ${idx + 1} discount cannot exceed line gross amount.`, 'INVALID_SALE');
      }
      const lineNetPaise = lineGrossPaise - lineDiscountPaise;

      totalQtyMl += qtyMl;
      totalGrossPaise += lineGrossPaise;
      itemDiscountSumPaise += lineDiscountPaise;

      resolvedItems.push({
        lineNumber: idx + 1,
        milkCategory: item.milkCategory,
        quantityLiters: qty,
        qtyMl,
        ratePerLiter: rate,
        lineGrossPaise,
        lineDiscountPaise,
        lineNetPaise,
        fatPercentage: item.fatPercentage ?? null,
        snfPercentage: item.snfPercentage ?? null,
        clrDensity: item.clrDensity ?? null,
        notes: item.notes ?? null,
      });
    }

    const headerDiscountPaise = toPaise(input.discountAmount ?? 0);
    if (headerDiscountPaise < 0n) {
      throw new BadRequestError('Discount amount cannot be negative.', 'INVALID_SALE');
    }
    const totalDiscountPaise = itemDiscountSumPaise + headerDiscountPaise;
    if (totalDiscountPaise > totalGrossPaise) {
      throw new BadRequestError('Total discount cannot exceed gross sale amount.', 'INVALID_SALE');
    }
    // If caller sent header-level discount on single item with 0 item discount, reflect it cleanly on line 1 too
    const onlyItem = resolvedItems[0]!;
    if (resolvedItems.length === 1 && headerDiscountPaise > 0n && onlyItem.lineDiscountPaise === 0n) {
      onlyItem.lineDiscountPaise = headerDiscountPaise;
      onlyItem.lineNetPaise = onlyItem.lineGrossPaise - headerDiscountPaise;
    }

    const netPaise = totalGrossPaise - totalDiscountPaise;
    const totalQty = fromMilliLiters(totalQtyMl);
    const grossAmount = fromPaiseBigInt(totalGrossPaise);
    const discountAmount = fromPaiseBigInt(totalDiscountPaise);
    const netAmount = fromPaiseBigInt(netPaise);

    // Check idempotency key & detect conflicting payloads
    const existingRes = await tx.query(
      `SELECT * FROM retail_milk_sales WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
      [organizationId, input.idempotencyKey]
    );
    if (existingRes.rows.length > 0) {
      const ex = existingRes.rows[0];
      const samePayload =
        ex.center_id === centerId &&
        (ex.customer_id ?? null) === (input.customerId ?? null) &&
        ex.payment_mode === input.paymentMode &&
        toMilliLiters(ex.quantity_liters) === totalQtyMl &&
        toPaise(ex.gross_amount) === totalGrossPaise &&
        toPaise(ex.discount_amount ?? 0) === totalDiscountPaise;
      if (!samePayload) {
        throw new ConflictError(
          'Idempotency key already used with different retail sale parameters.',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      const [itemsRes, payRes] = await Promise.all([
        tx.query(`SELECT * FROM retail_milk_sale_items WHERE sale_id = $1 ORDER BY line_number ASC;`, [ex.id]),
        tx.query(`SELECT * FROM retail_milk_sale_payments WHERE sale_id = $1 ORDER BY created_at ASC;`, [ex.id]),
      ]);
      return {
        sale: mapRetailSaleRow(ex, {
          items: itemsRes.rows.map(mapRetailSaleItemRow),
          payments: payRes.rows.map(mapRetailPaymentRow),
        }),
        isReplay: true,
      };
    }

    // Validate registered customer in same organization if supplied
    let customerRow: any = null;
    if (input.customerId) {
      assertValidUuid(input.customerId, 'customerId', 'INVALID_SALE');
      const custRes = await tx.query(
        `SELECT id, organization_id, full_name, normalized_mobile_number AS phone_number, status, is_deleted
         FROM customers
         WHERE (id = $1 OR global_customer_id = $1) AND organization_id = $2
         LIMIT 1;`,
        [input.customerId, organizationId]
      );
      if (custRes.rows.length === 0) {
        const crossCheck = await tx.query(`SELECT id, organization_id FROM customers WHERE id = $1 LIMIT 1;`, [
          input.customerId,
        ]);
        if (crossCheck.rows.length > 0 && crossCheck.rows[0].organization_id !== organizationId) {
          throw new ForbiddenError('Cross-tenant customer reference blocked.', 'CROSS_TENANT_ACCESS_DENIED');
        }
        throw new NotFoundError('Selected customer not found in this dairy.', 'CUSTOMER_NOT_FOUND');
      }
      customerRow = custRes.rows[0];
      if (customerRow.is_deleted || String(customerRow.status || '').toUpperCase() !== 'ACTIVE') {
        throw new BadRequestError('Customer must be ACTIVE for retail milk sales.', 'INVALID_SALE');
      }
    }

    // Normalize upfront payment allocations
    let allocations: Array<{
      paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
      amountPaise: bigint;
      paymentReference: string | null;
    }> = [];

    if (input.paymentMode === 'MIXED') {
      if (!input.paymentAllocations || input.paymentAllocations.length === 0) {
        throw new BadRequestError('paymentAllocations are required for MIXED payment mode.', 'INVALID_SALE');
      }
      allocations = input.paymentAllocations.map((a) => ({
        paymentMode: a.paymentMode,
        amountPaise: toPaise(a.amount),
        paymentReference: a.paymentReference || null,
      }));
    } else if (input.paymentMode === 'CREDIT_LEDGER') {
      if (!customerRow) {
        throw new BadRequestError('CREDIT_LEDGER retail sales require a registered active customerId.', 'INVALID_SALE');
      }
      if (input.paymentAllocations && input.paymentAllocations.length > 0) {
        allocations = input.paymentAllocations.map((a) => ({
          paymentMode: a.paymentMode,
          amountPaise: toPaise(a.amount),
          paymentReference: a.paymentReference || null,
        }));
      } else if (input.paidAmount !== undefined && toPaise(input.paidAmount) > 0n) {
        allocations = [
          {
            paymentMode: 'CASH',
            amountPaise: toPaise(input.paidAmount),
            paymentReference: input.paymentReference || null,
          },
        ];
      }
    } else {
      // Single non-credit upfront mode ('CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE')
      if (input.paymentAllocations && input.paymentAllocations.length > 0) {
        allocations = input.paymentAllocations.map((a) => ({
          paymentMode: a.paymentMode,
          amountPaise: toPaise(a.amount),
          paymentReference: a.paymentReference || null,
        }));
      } else {
        const upfrontPaise = input.paidAmount !== undefined ? toPaise(input.paidAmount) : netPaise;
        if (upfrontPaise > 0n) {
          allocations = [
            {
              paymentMode: input.paymentMode,
              amountPaise: upfrontPaise,
              paymentReference: input.paymentReference || null,
            },
          ];
        }
      }
    }

    let paidPaise = 0n;
    for (const alloc of allocations) {
      if (alloc.amountPaise <= 0n) {
        throw new BadRequestError('Payment allocation amount must be positive.', 'INVALID_SALE');
      }
      paidPaise += alloc.amountPaise;
    }
    if (paidPaise > netPaise) {
      throw new BadRequestError('Total paid amount cannot exceed net sale amount.', 'INVALID_SALE');
    }

    const creditDuePaise = netPaise - paidPaise;
    if (creditDuePaise > 0n && !customerRow) {
      throw new BadRequestError(
        'Walk-in retail sales must be paid in full; credit balance requires a registered customerId.',
        'INVALID_SALE'
      );
    }
    if (paidPaise === 0n && netPaise === 0n) {
      throw new BadRequestError('Net retail sale amount must be positive when no payment is collected.', 'INVALID_SALE');
    }

    const distinctCats = new Set(resolvedItems.map((i) => i.milkCategory));
    const headerMilkCategory: 'COW' | 'BUFFALO' | 'MIXED' =
      distinctCats.size === 1 ? onlyItem.milkCategory : 'MIXED';
    const effectiveBlendedRate =
      resolvedItems.length === 1
        ? onlyItem.ratePerLiter
        : roundHalfUp(grossAmount / totalQty, 2);

    const dairyTz = await resolveDairyTimezoneInTx(tx, organizationId);
    const businessDate = input.businessDate || formatDateInTimeZone(new Date(), dairyTz);
    const resolvedShift: 'MORNING' | 'EVENING' =
      input.shift ||
      (new Intl.DateTimeFormat('en-US', {
        timeZone: dairyTz,
        hour: '2-digit',
        hour12: false,
      }).format(new Date()) < '14'
        ? 'MORNING'
        : 'EVENING');

    const buyerName = input.buyerName?.trim() || customerRow?.full_name || 'Walk-in Customer';
    const buyerPhone = input.buyerPhone?.trim() || customerRow?.phone_number || null;
    const saleId = crypto.randomUUID();
    const codeSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const saleCode = `RMS-${businessDate.replace(/-/g, '')}-${codeSuffix}`;
    const invoiceNumber = `RINV-${businessDate.replace(/-/g, '')}-${codeSuffix}`;
    const headerReceiptNumber = paidPaise > 0n ? `RCP-${businessDate.replace(/-/g, '')}-${codeSuffix}` : null;

    let primaryLedgerTransactionId: string | null = null;
    let primaryCashLedgerEntryId: string | null = null;
    const paymentStatus: 'PAID' | 'CREDIT_DUE' | 'PARTIALLY_PAID' =
      paidPaise >= netPaise ? 'PAID' : paidPaise > 0n ? 'PARTIALLY_PAID' : 'CREDIT_DUE';

    // Post cash/bank inflows for upfront payment allocations
    const postedPayments: Array<{
      receiptNumber: string;
      paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
      amount: number;
      amountPaise: bigint;
      paymentReference: string | null;
      cashLedgerEntryId: string;
      ledgerTransactionId: string | null;
      idempotencyKey: string;
    }> = [];

    for (let idx = 0; idx < allocations.length; idx++) {
      const alloc = allocations[idx]!;
      const allocAmt = fromPaiseBigInt(alloc.amountPaise);
      const rcptNum =
        allocations.length === 1 && headerReceiptNumber
          ? headerReceiptNumber
          : `RCP-${businessDate.replace(/-/g, '')}-${codeSuffix}-${idx + 1}`;
      const cashIdem =
        allocations.length === 1
          ? `CASH-RMS-${input.idempotencyKey}`
          : `CASH-RMS-${input.idempotencyKey}-${idx + 1}`;

      const cashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, receipt_number, payment_reference,
          counterparty_name, description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3::date, 'RETAIL_MILK_SALE_RECEIPT', $4, 'INFLOW',
          $5, 'RETAIL_MILK_SALE', $6, $7, $8,
          $9, $10, $11, $12, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          centerId,
          businessDate,
          alloc.paymentMode,
          allocAmt,
          saleId,
          rcptNum,
          alloc.paymentReference || null,
          buyerName,
          `Retail ${headerMilkCategory} milk (${saleCode}): ${totalQty} L`,
          cashIdem,
          verifiedActor.userId,
        ]
      );
      const cashId = cashRes.rows[0].id;
      if (!primaryCashLedgerEntryId) {
        primaryCashLedgerEntryId = cashId;
      }
      postedPayments.push({
        receiptNumber: rcptNum,
        paymentMode: alloc.paymentMode,
        amount: allocAmt,
        amountPaise: alloc.amountPaise,
        paymentReference: alloc.paymentReference,
        cashLedgerEntryId: cashId,
        ledgerTransactionId: null,
        idempotencyKey: `PAY-RMS-${input.idempotencyKey}-${idx + 1}`,
      });
    }

    // Post customer ledger DEBIT (+ any upfront partial payment CREDIT) when any credit exposure exists
    if (creditDuePaise > 0n && customerRow) {
      const acct = await this.lockOrCreateCustomerLedgerAccount(tx, organizationId, customerRow.id);
      let runningBalPaise = acct.balancePaise - netPaise;

      primaryLedgerTransactionId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO ledger_transactions (
          id, organization_id, center_id, customer_id, transaction_type,
          direction, amount, balance_after, reference_entity, reference_id,
          description, idempotency_key, created_by, created_at
        ) VALUES (
          $1, $2, $3, $4, 'RETAIL_MILK_SALE_DEBIT',
          'DEBIT', $5, $6, 'RETAIL_MILK_SALE', $7,
          $8, $9, $10, NOW()
        );`,
        [
          primaryLedgerTransactionId,
          organizationId,
          centerId,
          customerRow.id,
          netAmount,
          fromPaiseBigInt(runningBalPaise),
          saleId,
          `Retail ${headerMilkCategory} milk sale ${saleCode} (${totalQty} L)`,
          `LEDGER-RMS-${input.idempotencyKey}`,
          verifiedActor.userId,
        ]
      );
      await tx.query(
        `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
         VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                ($1, $4, 'MILK_SALES_REVENUE', 'CREDIT', $3);`,
        [primaryLedgerTransactionId, acct.id, netAmount, centerId]
      );

      for (let idx = 0; idx < postedPayments.length; idx++) {
        const p = postedPayments[idx]!;
        runningBalPaise += p.amountPaise;
        const payTxnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'RETAIL_MILK_PAYMENT_CREDIT',
            'CREDIT', $5, $6, 'RETAIL_MILK_PAYMENT', $7,
            $8, $9, $10, NOW()
          );`,
          [
            payTxnId,
            organizationId,
            centerId,
            customerRow.id,
            p.amount,
            fromPaiseBigInt(runningBalPaise),
            saleId,
            `Upfront payment (${p.paymentMode}) for retail sale ${saleCode}`,
            `LEDGER-RMS-PAY-${input.idempotencyKey}-${idx + 1}`,
            verifiedActor.userId,
          ]
        );
        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CASH_BANK', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`,
          [payTxnId, centerId, p.amount, acct.id]
        );
        p.ledgerTransactionId = payTxnId;
      }

      await tx.query(
        `UPDATE customer_ledger_accounts
         SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
         WHERE id = $2;`,
        [fromPaiseBigInt(runningBalPaise), acct.id]
      );
    }

    let consumedTankLink: { tankId: string; batchId: string | null; movementId: string } | null = null;
    if (input.sourceTankId) {
      const invOutcome = await milkInventoryService.consumeMilkStockInTx(tx, {
        organizationId,
        centerId,
        tankId: input.sourceTankId,
        batchId: input.sourceBatchId ?? null,
        quantity: totalQty,
        expectedUnit: 'LITERS',
        movementType: 'RETAIL_SALE_OUT',
        sourceEntityType: 'RETAIL_SALE',
        sourceEntityId: saleId,
        idempotencyKey: `MOV-RMS-${input.idempotencyKey}`,
        actorId: verifiedActor.userId,
        reason: `Retail milk sale ${saleCode} (${totalQty} L)`,
      });
      consumedTankLink = {
        tankId: invOutcome.tankId,
        batchId: invOutcome.batchId,
        movementId: invOutcome.movement.id,
      };
    } else {
      const activeTankRes = await tx.query(
        `SELECT COUNT(*) AS cnt FROM milk_tanks WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE AND measurement_unit = 'LITERS';`,
        [organizationId, centerId]
      );
      const activeTankCount = Number(activeTankRes.rows[0]?.cnt ?? 0);
      if (activeTankCount > 0) {
        const bypassReason = input.stockBypassReason?.trim() || '';
        if (bypassReason.length < 5) {
          throw new BadRequestError(
            'Active milk tanks are configured at this center. Select a sourceTankId or provide stockBypassReason (min 5 chars) for direct counter sale.',
            'SOURCE_TANK_REQUIRED'
          );
        }
        await tx.query(
          `INSERT INTO audit_logs (
            organization_id, center_id, user_id, action, entity_type, entity_id, new_values
          ) VALUES ($1, $2, $3, 'RETAIL_SALE_STOCK_BYPASS', 'RETAIL_MILK_SALE', $4, $5::jsonb);`,
          [organizationId, centerId, verifiedActor.userId, saleId, JSON.stringify({ saleCode, qty: totalQty, stockBypassReason: bypassReason })]
        );
      }
    }

    const saleRes = await tx.query(
      `INSERT INTO retail_milk_sales (
        id, sale_code, invoice_number, receipt_number,
        organization_id, center_id, customer_id, buyer_name, buyer_phone,
        milk_category, quantity_liters, returned_quantity_liters,
        fat_percentage, snf_percentage, clr_density,
        rate_per_liter, gross_amount, discount_amount, returned_amount, net_amount, paid_amount,
        payment_mode, payment_status, payment_reference,
        business_date, shift_type, ledger_transaction_id, cash_ledger_entry_id,
        status, corrected_from_sale_id, idempotency_key, notes,
        source_tank_id, source_batch_id, source_movement_id, created_by
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, $8, $9,
        $10, $11, 0.000,
        $12, $13, $14,
        $15, $16, $17, 0.00, $18, $19,
        $20, $21, $22,
        $23::date, $24, $25, $26,
        'COMPLETED', $27, $28, $29,
        $30, $31, $32, $33
      ) RETURNING *;`,
      [
        saleId,
        saleCode,
        invoiceNumber,
        headerReceiptNumber,
        organizationId,
        centerId,
        customerRow?.id || null,
        buyerName,
        buyerPhone,
        headerMilkCategory,
        totalQty,
        onlyItem.fatPercentage,
        onlyItem.snfPercentage,
        onlyItem.clrDensity,
        effectiveBlendedRate,
        grossAmount,
        discountAmount,
        netAmount,
        fromPaiseBigInt(paidPaise),
        input.paymentMode,
        paymentStatus,
        input.paymentReference || null,
        businessDate,
        resolvedShift,
        primaryLedgerTransactionId,
        primaryCashLedgerEntryId,
        input.correctedFromSaleId || null,
        input.idempotencyKey,
        input.notes || null,
        consumedTankLink?.tankId ?? null,
        consumedTankLink?.batchId ?? null,
        consumedTankLink?.movementId ?? null,
        verifiedActor.userId,
      ]
    );

    const insertedItems: RetailMilkSaleItemDTO[] = [];
    for (const item of resolvedItems) {
      const iRes = await tx.query(
        `INSERT INTO retail_milk_sale_items (
          organization_id, sale_id, line_number, milk_category, quantity_liters,
          returned_quantity_liters, fat_percentage, snf_percentage, clr_density,
          rate_per_liter, line_gross_amount, line_discount_amount, line_net_amount, notes
        ) VALUES ($1, $2, $3, $4, $5, 0.000, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *;`,
        [
          organizationId,
          saleId,
          item.lineNumber,
          item.milkCategory,
          item.quantityLiters,
          item.fatPercentage,
          item.snfPercentage,
          item.clrDensity,
          item.ratePerLiter,
          fromPaiseBigInt(item.lineGrossPaise),
          fromPaiseBigInt(item.lineDiscountPaise),
          fromPaiseBigInt(item.lineNetPaise),
          item.notes,
        ]
      );
      insertedItems.push(mapRetailSaleItemRow(iRes.rows[0]));
    }

    const insertedPayments: RetailMilkSalePaymentDTO[] = [];
    for (const p of postedPayments) {
      const pRes = await tx.query(
        `INSERT INTO retail_milk_sale_payments (
          organization_id, center_id, sale_id, customer_id, receipt_number,
          payment_date, payment_mode, amount, payment_reference, status,
          cash_ledger_entry_id, ledger_transaction_id, idempotency_key, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, 'POSTED', $10, $11, $12, $13)
        RETURNING *;`,
        [
          organizationId,
          centerId,
          saleId,
          customerRow?.id || null,
          p.receiptNumber,
          businessDate,
          p.paymentMode,
          p.amount,
          p.paymentReference,
          p.cashLedgerEntryId,
          p.ledgerTransactionId,
          p.idempotencyKey,
          verifiedActor.userId,
        ]
      );
      insertedPayments.push(mapRetailPaymentRow(pRes.rows[0]));
    }

    await tx.query(
      `INSERT INTO audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
      ) VALUES ($1, $2, $3, 'RETAIL_MILK_SALE_RECORDED', 'RETAIL_MILK_SALE', $4, $5::jsonb);`,
      [
        organizationId,
        centerId,
        verifiedActor.userId,
        saleId,
        JSON.stringify({
          saleCode,
          invoiceNumber,
          milkCategory: headerMilkCategory,
          totalQty,
          grossAmount,
          discountAmount,
          netAmount,
          paidAmount: fromPaiseBigInt(paidPaise),
          paymentMode: input.paymentMode,
          paymentStatus,
          itemCount: insertedItems.length,
        }),
      ]
    );

    return {
      sale: mapRetailSaleRow(saleRes.rows[0], {
        items: insertedItems,
        payments: insertedPayments,
      }),
      isReplay: false,
    };
  }

  public async createRetailSale(
    organizationId: string,
    actor: string | SalesActorContext,
    input: Parameters<RetailAndBulkMilkSalesService['createRetailSaleInTx']>[3]
  ): Promise<{ sale: RetailMilkSaleDTO; isReplay: boolean }> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const outcome = await db.withTransaction((tx) => this.createRetailSaleInTx(tx, organizationId, actor, input));

    if (!outcome.isReplay) {
      try {
        realtimePublisher.broadcast({
          eventId: `EVT-RMS-${outcome.sale.id}`,
          eventType: 'RETAIL_MILK_SALE_RECORDED',
          schemaVersion: 1,
          organizationId,
          centerId: outcome.sale.centerId,
          entityId: outcome.sale.id,
          aggregateVersion: 1,
          occurredAt: new Date().toISOString(),
          publishedAt: new Date().toISOString(),
          payload: outcome.sale as unknown as Record<string, unknown>,
        });
      } catch {}
    }

    return outcome;
  }

  public async recordRetailSalePayment(
    organizationId: string,
    saleId: string,
    actorInput: string | SalesActorContext,
    input: {
      amount: number;
      paymentMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
      paymentReference?: string | null;
      paymentDate?: string;
      notes?: string | null;
      idempotencyKey: string;
    }
  ): Promise<{ sale: RetailMilkSaleDTO; payment: RetailMilkSalePaymentDTO; isReplay: boolean }> {
    assertValidUuid(saleId, 'saleId', 'INVALID_SALE');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const payPaise = toPaise(input.amount);
    if (payPaise <= 0n) {
      throw new BadRequestError('Payment amount must be positive.', 'INVALID_SALE');
    }

    return db.withTransaction(async (tx) => {
      const existingPay = await tx.query(
        `SELECT * FROM retail_milk_sale_payments WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existingPay.rows.length > 0) {
        const ep = existingPay.rows[0];
        const same =
          ep.sale_id === saleId &&
          toPaise(ep.amount) === payPaise &&
          ep.payment_mode === input.paymentMode;
        if (!same) {
          throw new ConflictError(
            'Idempotency key already used for a different retail payment.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        const sRow = await tx.query(`SELECT * FROM retail_milk_sales WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [
          saleId,
          organizationId,
        ]);
        return {
          sale: mapRetailSaleRow(sRow.rows[0]),
          payment: mapRetailPaymentRow(ep),
          isReplay: true,
        };
      }

      const saleRes = await tx.query(
        `SELECT * FROM retail_milk_sales WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [saleId, organizationId]
      );
      if (saleRes.rows.length === 0) {
        throw new NotFoundError('Retail milk sale not found.', 'RETAIL_SALE_NOT_FOUND');
      }
      const sale = saleRes.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        sale.center_id,
        'record retail milk sale payment'
      );

      if (sale.status === 'CANCELLED' || sale.status === 'RETURNED' || sale.payment_status === 'VOIDED') {
        throw new ConflictError(`Cannot record payment for sale in status ${sale.status}.`, 'INVALID_SALE');
      }

      const netPaise = toPaise(sale.net_amount);
      const alreadyPaidPaise = toPaise(sale.paid_amount ?? 0);
      const remainingPaise = netPaise - alreadyPaidPaise;
      if (remainingPaise <= 0n) {
        throw new ConflictError('Retail sale is already fully paid.', 'INVALID_SALE');
      }
      if (payPaise > remainingPaise) {
        throw new ConflictError(
          `Payment ₹${fromPaiseBigInt(payPaise).toFixed(2)} exceeds remaining balance ₹${fromPaiseBigInt(remainingPaise).toFixed(2)}.`,
          'INVALID_SALE'
        );
      }

      const payTz = await resolveDairyTimezoneInTx(tx, organizationId);
      const paymentDate = input.paymentDate || formatDateInTimeZone(new Date(), payTz);
      const receiptNumber = `RCP-${paymentDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const payAmt = fromPaiseBigInt(payPaise);

      const cashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, receipt_number, payment_reference,
          counterparty_name, description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3::date, 'RETAIL_MILK_SALE_PAYMENT', $4, 'INFLOW',
          $5, 'RETAIL_MILK_SALE', $6, $7, $8,
          $9, $10, $11, $12, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          sale.center_id,
          paymentDate,
          input.paymentMode,
          payAmt,
          saleId,
          receiptNumber,
          input.paymentReference || null,
          sale.buyer_name,
          `Payment for retail sale ${sale.sale_code} (${receiptNumber})`,
          `CASH-RMS-PAY-${input.idempotencyKey}`,
          verifiedActor.userId,
        ]
      );
      const cashEntryId = cashRes.rows[0].id;

      let ledgerTxnId: string | null = null;
      if (sale.customer_id && sale.ledger_transaction_id) {
        const acct = await this.lockOrCreateCustomerLedgerAccount(tx, organizationId, sale.customer_id);
        const nextBalPaise = acct.balancePaise + payPaise;
        await tx.query(
          `UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`,
          [fromPaiseBigInt(nextBalPaise), acct.id]
        );

        ledgerTxnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'RETAIL_MILK_PAYMENT_CREDIT',
            'CREDIT', $5, $6, 'RETAIL_MILK_PAYMENT', $7,
            $8, $9, $10, NOW()
          );`,
          [
            ledgerTxnId,
            organizationId,
            sale.center_id,
            sale.customer_id,
            payAmt,
            fromPaiseBigInt(nextBalPaise),
            saleId,
            `Credit recovery for retail milk sale ${sale.sale_code} (${receiptNumber})`,
            `LEDGER-RMS-COL-${input.idempotencyKey}`,
            verifiedActor.userId,
          ]
        );
        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CASH_BANK', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`,
          [ledgerTxnId, sale.center_id, payAmt, acct.id]
        );
      }

      const pRes = await tx.query(
        `INSERT INTO retail_milk_sale_payments (
          organization_id, center_id, sale_id, customer_id, receipt_number,
          payment_date, payment_mode, amount, payment_reference, status,
          cash_ledger_entry_id, ledger_transaction_id, notes, idempotency_key, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6::date, $7, $8, $9, 'POSTED',
          $10, $11, $12, $13, $14
        ) RETURNING *;`,
        [
          organizationId,
          sale.center_id,
          saleId,
          sale.customer_id || null,
          receiptNumber,
          paymentDate,
          input.paymentMode,
          payAmt,
          input.paymentReference || null,
          cashEntryId,
          ledgerTxnId,
          input.notes || null,
          input.idempotencyKey,
          verifiedActor.userId,
        ]
      );

      const nextPaidPaise = alreadyPaidPaise + payPaise;
      const nextPayStatus = nextPaidPaise >= netPaise ? 'PAID' : 'PARTIALLY_PAID';
      const sUpd = await tx.query(
        `UPDATE retail_milk_sales
         SET paid_amount = $1,
             payment_status = $2,
             receipt_number = COALESCE(receipt_number, $3),
             updated_at = NOW()
         WHERE id = $4
         RETURNING *;`,
        [fromPaiseBigInt(nextPaidPaise), nextPayStatus, receiptNumber, saleId]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'RETAIL_MILK_SALE_PAYMENT_RECORDED', 'RETAIL_MILK_SALE', $4, $5::jsonb);`,
        [
          organizationId,
          sale.center_id,
          verifiedActor.userId,
          saleId,
          JSON.stringify({ receiptNumber, amount: payAmt, paymentMode: input.paymentMode, paymentStatus: nextPayStatus }),
        ]
      );

      return {
        sale: mapRetailSaleRow(sUpd.rows[0]),
        payment: mapRetailPaymentRow(pRes.rows[0]),
        isReplay: false,
      };
    });
  }

  public async returnRetailSale(
    organizationId: string,
    saleId: string,
    actorInput: string | SalesActorContext,
    input: {
      returnQuantityLiters: number;
      saleItemId?: string | null;
      reason: string;
      refundMode: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
      idempotencyKey: string;
    }
  ) {
    assertValidUuid(saleId, 'saleId', 'INVALID_SALE');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const returnQty = roundHalfUp(Number(input.returnQuantityLiters), 3);
      const returnQtyMl = toMilliLiters(returnQty);

      const existingRet = await tx.query(
        `SELECT * FROM retail_milk_sale_returns WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existingRet.rows.length > 0) {
        const er = existingRet.rows[0];
        const same =
          er.sale_id === saleId &&
          toMilliLiters(er.return_quantity_liters) === returnQtyMl &&
          er.refund_mode === input.refundMode;
        if (!same) {
          throw new ConflictError(
            'Idempotency key already used for a different retail return.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        const sRow = await tx.query(`SELECT * FROM retail_milk_sales WHERE id = $1 LIMIT 1;`, [saleId]);
        return { sale: mapRetailSaleRow(sRow.rows[0]), returnRecord: er, isReplay: true };
      }

      const saleRes = await tx.query(
        `SELECT * FROM retail_milk_sales WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [saleId, organizationId]
      );
      if (saleRes.rows.length === 0) {
        throw new NotFoundError('Retail milk sale not found.', 'RETAIL_SALE_NOT_FOUND');
      }
      const sale = saleRes.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        sale.center_id,
        'record retail milk return'
      );

      if (sale.status === 'CANCELLED' || sale.status === 'RETURNED') {
        throw new ConflictError(`Cannot record return for sale in status ${sale.status}.`, 'INVALID_SALE');
      }

      const saleQtyMl = toMilliLiters(sale.quantity_liters);
      const alreadyRetMl = toMilliLiters(sale.returned_quantity_liters ?? 0);
      const remainingMl = saleQtyMl - alreadyRetMl;
      if (returnQtyMl <= 0n || returnQtyMl > remainingMl) {
        throw new BadRequestError(
          `Return quantity (${returnQty} L) exceeds returnable quantity (${fromMilliLiters(remainingMl)} L).`,
          'INVALID_SALE'
        );
      }

      // Resolve line item for accurate multi-item / discounted refund computation
      const itemsRes = await tx.query(
        `SELECT * FROM retail_milk_sale_items WHERE sale_id = $1 AND organization_id = $2 ORDER BY line_number ASC FOR UPDATE;`,
        [saleId, organizationId]
      );

      let targetItem: any = null;
      if (input.saleItemId) {
        assertValidUuid(input.saleItemId, 'saleItemId', 'INVALID_SALE');
        targetItem = itemsRes.rows.find((i: any) => i.id === input.saleItemId);
        if (!targetItem) {
          throw new NotFoundError('Sale line item not found on this retail sale.', 'INVALID_SALE');
        }
      } else if (itemsRes.rows.length === 1) {
        targetItem = itemsRes.rows[0];
      } else if (itemsRes.rows.length > 1) {
        throw new BadRequestError(
          'Multi-item retail sales require saleItemId to return against a specific line item.',
          'INVALID_SALE'
        );
      }

      let refundPaise: bigint;
      const netPaiseBefore = toPaise(sale.net_amount);
      if (targetItem) {
        const itemQtyMl = toMilliLiters(targetItem.quantity_liters);
        const itemRetMl = toMilliLiters(targetItem.returned_quantity_liters ?? 0);
        const itemRemMl = itemQtyMl - itemRetMl;
        if (returnQtyMl > itemRemMl) {
          throw new BadRequestError(
            `Return quantity (${returnQty} L) exceeds line item returnable quantity (${fromMilliLiters(itemRemMl)} L).`,
            'INVALID_SALE'
          );
        }
        const totalRetAfterMl = alreadyRetMl + returnQtyMl;
        if (totalRetAfterMl === saleQtyMl) {
          refundPaise = netPaiseBefore;
        } else {
          const itemLineNetPaise = toPaise(targetItem.line_net_amount);
          const itemGrossPaise = toPaise(targetItem.line_gross_amount);
          if (itemLineNetPaise === itemGrossPaise && toPaise(sale.discount_amount ?? 0) === 0n) {
            refundPaise = toPaise(multiplyDecimalHalfUp(returnQty, Number(targetItem.rate_per_liter), 2));
          } else {
            refundPaise = (itemLineNetPaise * returnQtyMl + itemQtyMl / 2n) / itemQtyMl;
          }
          if (refundPaise > netPaiseBefore) {
            refundPaise = netPaiseBefore;
          }
        }
      } else {
        const totalRetAfterMl = alreadyRetMl + returnQtyMl;
        refundPaise =
          totalRetAfterMl === saleQtyMl
            ? netPaiseBefore
            : toPaise(multiplyDecimalHalfUp(returnQty, Number(sale.rate_per_liter), 2));
        if (refundPaise > netPaiseBefore) {
          refundPaise = netPaiseBefore;
        }
      }

      if (refundPaise <= 0n) {
        throw new BadRequestError('Calculated refund amount must be positive.', 'INVALID_SALE');
      }

      const refundAmount = fromPaiseBigInt(refundPaise);
      const totalReturnedMl = alreadyRetMl + returnQtyMl;
      const totalReturnedQty = fromMilliLiters(totalReturnedMl);
      const totalReturnedPaise = toPaise(sale.returned_amount ?? 0) + refundPaise;
      const netPaiseAfter = netPaiseBefore - refundPaise;
      const newStatus = totalReturnedMl >= saleQtyMl ? 'RETURNED' : 'PARTIALLY_RETURNED';

      const paidPaiseBefore = toPaise(sale.paid_amount ?? 0);
      let paidPaiseAfter = paidPaiseBefore;
      let ledgerTxnId: string | null = null;
      let cashEntryId: string | null = null;
      const retTz = await resolveDairyTimezoneInTx(tx, organizationId);
      const returnNumber = `RET-${formatDateInTimeZone(new Date(), retTz).replace(/-/g, '')}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      if (input.refundMode === 'LEDGER_CREDIT') {
        if (!sale.customer_id) {
          throw new BadRequestError('LEDGER_CREDIT refund requires a registered customer on the sale.', 'INVALID_SALE');
        }
        const acct = await this.lockOrCreateCustomerLedgerAccount(tx, organizationId, sale.customer_id);
        const nextBalPaise = acct.balancePaise + refundPaise;
        await tx.query(
          `UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`,
          [fromPaiseBigInt(nextBalPaise), acct.id]
        );
        ledgerTxnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'RETAIL_MILK_RETURN_CREDIT',
            'CREDIT', $5, $6, 'RETAIL_MILK_RETURN', $7,
            $8, $9, $10, NOW()
          );`,
          [
            ledgerTxnId,
            organizationId,
            sale.center_id,
            sale.customer_id,
            refundAmount,
            fromPaiseBigInt(nextBalPaise),
            saleId,
            `Milk return ${sale.sale_code} (${returnNumber}): ${returnQty} L (${input.reason})`,
            `LEDGER-RET-${input.idempotencyKey}`,
            verifiedActor.userId,
          ]
        );
        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'MILK_SALES_REVENUE', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`,
          [ledgerTxnId, sale.center_id, refundAmount, acct.id]
        );
        if (paidPaiseAfter > netPaiseAfter) {
          paidPaiseAfter = netPaiseAfter;
        }
      } else {
        if (refundPaise > paidPaiseBefore) {
          throw new BadRequestError(
            `Cash/bank refund ₹${refundAmount.toFixed(2)} exceeds paid amount ₹${fromPaiseBigInt(paidPaiseBefore).toFixed(2)}. Use LEDGER_CREDIT for unpaid credit balance.`,
            'INVALID_SALE'
          );
        }
        paidPaiseAfter = paidPaiseBefore - refundPaise;
        const tzRes = await tx
          .query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId])
          .catch(() => ({ rows: [] as any[] }));
        const refundTz = String(tzRes.rows[0]?.timezone || '').trim() || DEFAULT_DAIRY_TIMEZONE;
        const refundEntryDate = formatDateInTimeZone(new Date(), refundTz);
        const cashRes = await tx.query(
          `INSERT INTO dairy_cash_bank_entries (
            organization_id, center_id, entry_date, entry_type, payment_channel, direction,
            amount, reference_entity, reference_id, receipt_number, counterparty_name,
            description, idempotency_key, actor_id, occurred_at
          ) VALUES (
            $1, $2, $3::date, 'RETAIL_MILK_REFUND', $4, 'OUTFLOW',
            $5, 'RETAIL_MILK_SALE', $6, $7, $8,
            $9, $10, $11, NOW()
          ) RETURNING id;`,
          [
            organizationId,
            sale.center_id,
            refundEntryDate,
            input.refundMode,
            refundAmount,
            saleId,
            returnNumber,
            sale.buyer_name,
            `Milk return refund ${sale.sale_code}: ${input.reason}`,
            `CASH-RET-${input.idempotencyKey}`,
            verifiedActor.userId,
          ]
        );
        cashEntryId = cashRes.rows[0].id;
      }

      if (targetItem) {
        const nextItemRet = fromMilliLiters(toMilliLiters(targetItem.returned_quantity_liters ?? 0) + returnQtyMl);
        await tx.query(
          `UPDATE retail_milk_sale_items SET returned_quantity_liters = $1 WHERE id = $2;`,
          [nextItemRet, targetItem.id]
        );
      }

      const retRes = await tx.query(
        `INSERT INTO retail_milk_sale_returns (
          sale_id, organization_id, center_id, return_number, sale_item_id,
          return_quantity_liters, refund_amount, refund_mode, reason, status,
          ledger_transaction_id, cash_ledger_entry_id, idempotency_key, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'POSTED', $10, $11, $12, $13) RETURNING *;`,
        [
          saleId,
          organizationId,
          sale.center_id,
          returnNumber,
          targetItem?.id || null,
          returnQty,
          refundAmount,
          input.refundMode,
          input.reason,
          ledgerTxnId,
          cashEntryId,
          input.idempotencyKey,
          verifiedActor.userId,
        ]
      );

      const nextPaymentStatus =
        newStatus === 'RETURNED'
          ? 'RETURNED'
          : paidPaiseAfter >= netPaiseAfter
            ? 'PAID'
            : paidPaiseAfter > 0n
              ? 'PARTIALLY_PAID'
              : 'CREDIT_DUE';

      const upd = await tx.query(
        `UPDATE retail_milk_sales
         SET returned_quantity_liters = $1,
             returned_amount = $2,
             net_amount = $3,
             paid_amount = $4,
             status = $5,
             payment_status = $6,
             updated_at = NOW()
         WHERE id = $7 RETURNING *;`,
        [
          totalReturnedQty,
          fromPaiseBigInt(totalReturnedPaise),
          fromPaiseBigInt(netPaiseAfter),
          fromPaiseBigInt(paidPaiseAfter),
          newStatus,
          nextPaymentStatus,
          saleId,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'RETAIL_MILK_SALE_RETURNED', 'RETAIL_MILK_SALE', $4, $5::jsonb);`,
        [
          organizationId,
          sale.center_id,
          verifiedActor.userId,
          saleId,
          JSON.stringify({ returnNumber, returnQty, refundAmount, refundMode: input.refundMode, status: newStatus }),
        ]
      );

      return { sale: mapRetailSaleRow(upd.rows[0]), returnRecord: retRes.rows[0], isReplay: false };
    });
  }

  private async cancelRetailSaleInTx(
    tx: pg.PoolClient,
    organizationId: string,
    saleId: string,
    actorInput: string | SalesActorContext,
    input: {
      reason: string;
      refundMode?: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
      idempotencyKey: string;
    }
  ): Promise<{ sale: RetailMilkSaleDTO; isReplay: boolean }> {
    assertValidUuid(saleId, 'saleId', 'INVALID_SALE');

    const saleRes = await tx.query(
      `SELECT * FROM retail_milk_sales WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
      [saleId, organizationId]
    );
    if (saleRes.rows.length === 0) {
      throw new NotFoundError('Retail milk sale not found.', 'RETAIL_SALE_NOT_FOUND');
    }
    const sale = saleRes.rows[0];
    const verifiedActor = await this.assertSalesActorInTx(
      tx,
      organizationId,
      actorInput,
      sale.center_id,
      'cancel retail milk sale'
    );

    const cancelCashKey = `CASH-RMS-CANCEL-${input.idempotencyKey}`;
    const cancelLedgerKey = `LEDGER-RMS-CANCEL-${input.idempotencyKey}`;
    const [priorCash, priorLedger] = await Promise.all([
      tx.query(
        `SELECT id, reference_id FROM dairy_cash_bank_entries WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, cancelCashKey]
      ),
      tx.query(
        `SELECT id, reference_id FROM ledger_transactions WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, cancelLedgerKey]
      ),
    ]);
    const priorRefId = priorCash.rows[0]?.reference_id || priorLedger.rows[0]?.reference_id;
    if (priorRefId) {
      if (priorRefId !== saleId) {
        throw new ConflictError(
          'Idempotency key already used to cancel a different retail sale.',
          'IDEMPOTENCY_CONFLICT'
        );
      }
      return { sale: mapRetailSaleRow(sale), isReplay: true };
    }

    if (sale.status === 'CANCELLED') {
      throw new ConflictError('Retail sale is already cancelled.', 'INVALID_SALE');
    }

    const netPaise = toPaise(sale.net_amount);
    const paidPaise = toPaise(sale.paid_amount ?? 0);
    const unpaidCreditPaise = netPaise > paidPaise ? netPaise - paidPaise : 0n;

    if (input.refundMode === 'LEDGER_CREDIT' && paidPaise > 0n && !sale.customer_id) {
      throw new BadRequestError('LEDGER_CREDIT cancellation refund requires a registered customerId.', 'INVALID_SALE');
    }

    // Reverse posted payment rows and compensate cash inflows unless refunded as LEDGER_CREDIT
    const postedPaymentsRes = await tx.query(
      `SELECT * FROM retail_milk_sale_payments
       WHERE sale_id = $1 AND organization_id = $2 AND status = 'POSTED'
       ORDER BY created_at ASC FOR UPDATE;`,
      [saleId, organizationId]
    );

    let ledgerCreditTotalPaise = sale.ledger_transaction_id ? unpaidCreditPaise : 0n;

    if (paidPaise > 0n) {
      if (input.refundMode === 'LEDGER_CREDIT') {
        ledgerCreditTotalPaise += paidPaise;
        for (const p of postedPaymentsRes.rows) {
          await tx.query(
            `UPDATE retail_milk_sale_payments
             SET status = 'REVERSED', reversal_reason = $1, reversed_by = $2, reversed_at = NOW()
             WHERE id = $3;`,
            [`Sale cancelled (credited to ledger): ${input.reason}`, verifiedActor.userId, p.id]
          );
        }
      } else {
        const refundChannel =
          input.refundMode ||
          (postedPaymentsRes.rows[0]?.payment_mode as 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE') ||
          'CASH';
        const refundAmt = fromPaiseBigInt(paidPaise);
        const tzRes = await tx
          .query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId])
          .catch(() => ({ rows: [] as any[] }));
        const cancelTz = String(tzRes.rows[0]?.timezone || '').trim() || DEFAULT_DAIRY_TIMEZONE;
        const cancelEntryDate = formatDateInTimeZone(new Date(), cancelTz);
        await tx.query(
          `INSERT INTO dairy_cash_bank_entries (
            organization_id, center_id, entry_date, entry_type, payment_channel, direction,
            amount, reference_entity, reference_id, reversed_entry_id, reversal_reason,
            counterparty_name, description, idempotency_key, actor_id, occurred_at
          ) VALUES (
            $1, $2, $3::date, 'RETAIL_MILK_SALE_CANCELLATION_REFUND', $4, 'OUTFLOW',
            $5, 'RETAIL_MILK_SALE', $6, $7, $8,
            $9, $10, $11, $12, NOW()
          );`,
          [
            organizationId,
            sale.center_id,
            cancelEntryDate,
            refundChannel,
            refundAmt,
            saleId,
            postedPaymentsRes.rows.length === 1 ? postedPaymentsRes.rows[0].cash_ledger_entry_id : null,
            input.reason,
            sale.buyer_name,
            `Compensating cancellation refund for retail sale ${sale.sale_code}: ${input.reason}`,
            cancelCashKey,
            verifiedActor.userId,
          ]
        );

        for (const p of postedPaymentsRes.rows) {
          if (p.cash_ledger_entry_id) {
            await tx.query(
              `UPDATE dairy_cash_bank_entries
               SET status = 'REVERSED', reversal_reason = $1, reversed_by = $2, reversed_at = NOW()
               WHERE id = $3 AND status = 'POSTED';`,
              [input.reason, verifiedActor.userId, p.cash_ledger_entry_id]
            );
          }
          await tx.query(
            `UPDATE retail_milk_sale_payments
             SET status = 'REVERSED', reversal_reason = $1, reversed_by = $2, reversed_at = NOW()
             WHERE id = $3;`,
            [input.reason, verifiedActor.userId, p.id]
          );
        }
      }
    }

    if (ledgerCreditTotalPaise > 0n && sale.customer_id) {
      const acct = await this.lockOrCreateCustomerLedgerAccount(tx, organizationId, sale.customer_id);
      const nextBalPaise = acct.balancePaise + ledgerCreditTotalPaise;
      const revAmt = fromPaiseBigInt(ledgerCreditTotalPaise);

      await tx.query(
        `UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`,
        [fromPaiseBigInt(nextBalPaise), acct.id]
      );

      const revTxnId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO ledger_transactions (
          id, organization_id, center_id, customer_id, transaction_type,
          direction, amount, balance_after, reference_entity, reference_id,
          description, idempotency_key, created_by, created_at
        ) VALUES (
          $1, $2, $3, $4, 'RETAIL_MILK_SALE_REVERSAL_CREDIT',
          'CREDIT', $5, $6, 'RETAIL_MILK_SALE', $7,
          $8, $9, $10, NOW()
        );`,
        [
          revTxnId,
          organizationId,
          sale.center_id,
          sale.customer_id,
          revAmt,
          fromPaiseBigInt(nextBalPaise),
          saleId,
          `Reversal credit for cancelled retail sale ${sale.sale_code}: ${input.reason}`,
          cancelLedgerKey,
          verifiedActor.userId,
        ]
      );
      await tx.query(
        `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
         VALUES ($1, $2, 'MILK_SALES_REVENUE', 'DEBIT', $3),
                ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`,
        [revTxnId, sale.center_id, revAmt, acct.id]
      );
    }

    // Restore tank/batch stock if this retail sale deducted milk inventory
    if (sale.source_movement_id) {
      const movCheck = await tx.query(
        `SELECT is_reversed FROM milk_inventory_movements WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [sale.source_movement_id, organizationId]
      );
      if (movCheck.rows.length > 0 && !movCheck.rows[0].is_reversed) {
        await milkInventoryService.reverseMovementInTx(tx, organizationId, verifiedActor, {
          movementId: sale.source_movement_id,
          reason: `Retail sale cancelled (${sale.sale_code}): ${input.reason}`,
          idempotencyKey: `REV-RMS-${saleId}`,
        });
      }
    }

    const upd = await tx.query(
      `UPDATE retail_milk_sales
       SET net_amount = 0.00,
           paid_amount = 0.00,
           payment_status = 'VOIDED',
           status = 'CANCELLED',
           cancelled_at = NOW(),
           cancelled_by = $1,
           cancellation_reason = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *;`,
      [verifiedActor.userId, input.reason, saleId]
    );

    await tx.query(
      `INSERT INTO audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
      ) VALUES ($1, $2, $3, 'RETAIL_MILK_SALE_CANCELLED', 'RETAIL_MILK_SALE', $4, $5::jsonb);`,
      [
        organizationId,
        sale.center_id,
        verifiedActor.userId,
        saleId,
        JSON.stringify({ saleCode: sale.sale_code, reason: input.reason, reversedPaid: fromPaiseBigInt(paidPaise) }),
      ]
    );

    return { sale: mapRetailSaleRow(upd.rows[0]), isReplay: false };
  }

  public async cancelRetailSale(
    organizationId: string,
    saleId: string,
    actorInput: string | SalesActorContext,
    input: {
      reason: string;
      refundMode?: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
      idempotencyKey: string;
    }
  ): Promise<{ sale: RetailMilkSaleDTO; isReplay: boolean }> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction((tx) => this.cancelRetailSaleInTx(tx, organizationId, saleId, actorInput, input));
  }

  public async correctRetailSale(
    organizationId: string,
    saleId: string,
    actorInput: string | SalesActorContext,
    input: {
      reason: string;
      refundMode?: 'CASH' | 'ONLINE' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'LEDGER_CREDIT';
      idempotencyKey: string;
      replacementSale: Parameters<RetailAndBulkMilkSalesService['createRetailSaleInTx']>[3];
    }
  ): Promise<{ cancelledSale: RetailMilkSaleDTO; replacementSale: RetailMilkSaleDTO; isReplay: boolean }> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const cancelOutcome = await this.cancelRetailSaleInTx(tx, organizationId, saleId, actorInput, {
        reason: `Correction: ${input.reason}`,
        refundMode: input.refundMode,
        idempotencyKey: `${input.idempotencyKey}-CANCEL`,
      });
      const createOutcome = await this.createRetailSaleInTx(tx, organizationId, actorInput, {
        ...input.replacementSale,
        idempotencyKey: input.replacementSale.idempotencyKey || `${input.idempotencyKey}-REPLACE`,
        correctedFromSaleId: saleId,
      });
      return {
        cancelledSale: cancelOutcome.sale,
        replacementSale: createOutcome.sale,
        isReplay: cancelOutcome.isReplay && createOutcome.isReplay,
      };
    });
  }

  private aggregateBuyerStats(dispatches: any[]): Map<
    string,
    {
      count: number;
      dispatchedMl: bigint;
      acceptedMl: bigint;
      netRecPaise: bigint;
      settledPaise: bigint;
    }
  > {
    const byBuyer = new Map<
      string,
      { count: number; dispatchedMl: bigint; acceptedMl: bigint; netRecPaise: bigint; settledPaise: bigint }
    >();
    for (const d of dispatches) {
      if (d.status === 'CANCELLED') continue;
      const cur = byBuyer.get(d.buyer_id) || {
        count: 0,
        dispatchedMl: 0n,
        acceptedMl: 0n,
        netRecPaise: 0n,
        settledPaise: 0n,
      };
      cur.count += 1;
      cur.dispatchedMl += toMilliLiters(d.dispatched_quantity_liters ?? 0);
      cur.acceptedMl += toMilliLiters(d.accepted_quantity_liters ?? 0);
      cur.netRecPaise += toPaise(d.net_receivable_amount ?? 0);
      cur.settledPaise += toPaise(d.settled_amount ?? 0);
      byBuyer.set(d.buyer_id, cur);
    }
    return byBuyer;
  }

  public async listBulkBuyers(
    organizationId: string,
    filters: { includeInactive?: boolean } = { includeInactive: true }
  ): Promise<BulkMilkBuyerDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const activeClause = filters.includeInactive === false ? 'AND is_active = TRUE' : '';
    const [buyersRes, dispRes] = await Promise.all([
      db.query(
        `SELECT * FROM bulk_milk_buyers
         WHERE organization_id = $1 ${activeClause}
         ORDER BY name ASC;`,
        [organizationId]
      ),
      db.query(
        `SELECT buyer_id, status, dispatched_quantity_liters, accepted_quantity_liters,
                net_receivable_amount, settled_amount
         FROM bulk_milk_dispatches
         WHERE organization_id = $1;`,
        [organizationId]
      ),
    ]);
    const statsMap = this.aggregateBuyerStats(dispRes.rows);
    return buyersRes.rows.map((b: any) => {
      const st = statsMap.get(b.id);
      const netRec = st ? st.netRecPaise : 0n;
      const settled = st ? st.settledPaise : 0n;
      const outstanding = netRec > settled ? netRec - settled : 0n;
      return mapBuyerRow({
        ...b,
        total_dispatches_count: st ? st.count : 0,
        total_dispatched_liters: st ? fromMilliLiters(st.dispatchedMl) : 0,
        total_accepted_liters: st ? fromMilliLiters(st.acceptedMl) : 0,
        total_net_receivable_amount: fromPaiseBigInt(netRec),
        total_settled_amount: fromPaiseBigInt(settled),
        outstanding_receivable_amount: fromPaiseBigInt(outstanding),
      });
    });
  }

  public async getBulkBuyerDetail(organizationId: string, buyerId: string): Promise<BulkMilkBuyerDTO> {
    assertValidUuid(buyerId, 'buyerId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const [buyerRes, dispRes, ratesRes] = await Promise.all([
      db.query(
        `SELECT * FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [buyerId, organizationId]
      ),
      db.query(
        `SELECT buyer_id, status, dispatched_quantity_liters, accepted_quantity_liters,
                net_receivable_amount, settled_amount
         FROM bulk_milk_dispatches
         WHERE organization_id = $1 AND buyer_id = $2;`,
        [organizationId, buyerId]
      ),
      db.query(
        `SELECT * FROM bulk_milk_buyer_rate_agreements
         WHERE organization_id = $1 AND buyer_id = $2
         ORDER BY effective_from DESC, created_at DESC;`,
        [organizationId, buyerId]
      ),
    ]);
    if (buyerRes.rows.length === 0) {
      throw new NotFoundError('Bulk milk buyer not found in this dairy.', 'BULK_BUYER_NOT_FOUND');
    }
    const st = this.aggregateBuyerStats(dispRes.rows).get(buyerId);
    const netRec = st ? st.netRecPaise : 0n;
    const settled = st ? st.settledPaise : 0n;
    const outstanding = netRec > settled ? netRec - settled : 0n;
    return {
      ...mapBuyerRow({
        ...buyerRes.rows[0],
        total_dispatches_count: st ? st.count : 0,
        total_dispatched_liters: st ? fromMilliLiters(st.dispatchedMl) : 0,
        total_accepted_liters: st ? fromMilliLiters(st.acceptedMl) : 0,
        total_net_receivable_amount: fromPaiseBigInt(netRec),
        total_settled_amount: fromPaiseBigInt(settled),
        outstanding_receivable_amount: fromPaiseBigInt(outstanding),
      }),
      rateAgreements: ratesRes.rows.map(mapBuyerRateAgreementRow),
    };
  }

  public async getBulkBuyerLedger(organizationId: string, buyerId: string): Promise<BulkBuyerLedgerDTO> {
    const buyer = await this.getBulkBuyerDetail(organizationId, buyerId);
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const [dispRes, settleRes] = await Promise.all([
      db.query(
        `SELECT bmd.*, bb.name AS buyer_name, bb.buyer_type, dc.name AS center_name
         FROM bulk_milk_dispatches bmd
         JOIN bulk_milk_buyers bb ON bb.id = bmd.buyer_id
         LEFT JOIN dairy_centers dc ON dc.id = bmd.center_id
         WHERE bmd.organization_id = $1 AND bmd.buyer_id = $2
         ORDER BY bmd.dispatch_date DESC, bmd.created_at DESC;`,
        [organizationId, buyerId]
      ),
      db.query(
        `SELECT * FROM bulk_dispatch_settlements
         WHERE organization_id = $1 AND buyer_id = $2
         ORDER BY settlement_date DESC, created_at DESC;`,
        [organizationId, buyerId]
      ),
    ]);

    let totalDispatchedMl = 0n;
    let totalAcceptedMl = 0n;
    let totalRejectedMl = 0n;
    let totalShortageMl = 0n;
    let totalNetRecPaise = 0n;
    let totalSettledPaise = 0n;

    for (const d of dispRes.rows) {
      if (d.status === 'CANCELLED') continue;
      totalDispatchedMl += toMilliLiters(d.dispatched_quantity_liters);
      totalAcceptedMl += toMilliLiters(d.accepted_quantity_liters ?? 0);
      totalRejectedMl += toMilliLiters(d.rejected_quantity_liters ?? 0);
      totalShortageMl += toMilliLiters(d.shortage_liters ?? 0);
      totalNetRecPaise += toPaise(d.net_receivable_amount ?? 0);
      totalSettledPaise += toPaise(d.settled_amount ?? 0);
    }

    const outstandingPaise = totalNetRecPaise > totalSettledPaise ? totalNetRecPaise - totalSettledPaise : 0n;

    return {
      buyer,
      summary: {
        totalDispatches: dispRes.rows.filter((r: any) => r.status !== 'CANCELLED').length,
        totalDispatchedLiters: fromMilliLiters(totalDispatchedMl),
        totalAcceptedLiters: fromMilliLiters(totalAcceptedMl),
        totalRejectedLiters: fromMilliLiters(totalRejectedMl),
        totalShortageLiters: fromMilliLiters(totalShortageMl),
        totalNetReceivableAmount: fromPaiseBigInt(totalNetRecPaise),
        totalSettledAmount: fromPaiseBigInt(totalSettledPaise),
        outstandingReceivableAmount: fromPaiseBigInt(outstandingPaise),
      },
      dispatches: dispRes.rows.map((r: any) => mapDispatchRow(r)),
      settlements: settleRes.rows.map(mapDispatchSettlementRow),
    };
  }

  public async createBulkBuyer(
    organizationId: string,
    actorInput: string | SalesActorContext,
    input: {
      buyerCode?: string;
      name: string;
      buyerType: BulkBuyerType;
      contactPerson?: string | null;
      phoneNumber?: string | null;
      email?: string | null;
      address?: string | null;
      gstNumber?: string | null;
      defaultCowRate?: number | null;
      defaultBuffaloRate?: number | null;
      defaultMixedRate?: number | null;
      creditLimitAmount?: number | null;
      paymentTermsDays?: number | null;
    }
  ): Promise<BulkMilkBuyerDTO> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        null,
        'create bulk milk buyer'
      );
      const trimmedName = input.name.trim();
      const explicitCode = input.buyerCode?.trim().toUpperCase() || null;
      const trimmedPhone = input.phoneNumber?.trim() || null;

      if (explicitCode) {
        const dupCode = await tx.query(
          `SELECT * FROM bulk_milk_buyers WHERE organization_id = $1 AND UPPER(buyer_code) = $2 LIMIT 1;`,
          [organizationId, explicitCode]
        );
        if (dupCode.rows.length > 0) {
          throw new ConflictError(`Bulk buyer code '${explicitCode}' already exists in this dairy.`, 'DUPLICATE_BULK_BUYER');
        }
      }
      const dupMatch = await tx.query(
        `SELECT * FROM bulk_milk_buyers
         WHERE organization_id = $1
           AND LOWER(name) = LOWER($2)
           AND buyer_type = $3
           AND COALESCE(phone_number, '') = COALESCE($4, '')
         LIMIT 1;`,
        [organizationId, trimmedName, input.buyerType, trimmedPhone]
      );
      if (dupMatch.rows.length > 0) {
        throw new ConflictError(`Bulk buyer '${trimmedName}' with matching type and phone already exists.`, 'DUPLICATE_BULK_BUYER');
      }

      const code = explicitCode || `BUY-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const res = await tx.query(
        `INSERT INTO bulk_milk_buyers (
          organization_id, buyer_code, name, buyer_type, contact_person,
          phone_number, email, address, gst_number,
          default_cow_rate, default_buffalo_rate, default_mixed_rate,
          credit_limit_amount, payment_terms_days, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        RETURNING *;`,
        [
          organizationId,
          code,
          input.name.trim(),
          input.buyerType,
          input.contactPerson || null,
          input.phoneNumber || null,
          input.email || null,
          input.address || null,
          input.gstNumber || null,
          input.defaultCowRate ?? null,
          input.defaultBuffaloRate ?? null,
          input.defaultMixedRate ?? null,
          input.creditLimitAmount ?? null,
          input.paymentTermsDays ?? null,
          verifiedActor.userId,
        ]
      );
      return mapBuyerRow(res.rows[0]);
    });
  }

  public async updateBulkBuyer(
    organizationId: string,
    buyerId: string,
    actorInput: string | SalesActorContext,
    input: {
      name?: string;
      buyerType?: BulkBuyerType;
      contactPerson?: string | null;
      phoneNumber?: string | null;
      email?: string | null;
      address?: string | null;
      gstNumber?: string | null;
      defaultCowRate?: number | null;
      defaultBuffaloRate?: number | null;
      defaultMixedRate?: number | null;
      creditLimitAmount?: number | null;
      paymentTermsDays?: number | null;
    }
  ): Promise<BulkMilkBuyerDTO> {
    assertValidUuid(buyerId, 'buyerId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        null,
        'update bulk milk buyer'
      );
      const curRes = await tx.query(
        `SELECT * FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [buyerId, organizationId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk buyer not found.', 'BULK_BUYER_NOT_FOUND');
      }
      const cur = curRes.rows[0];
      const upd = await tx.query(
        `UPDATE bulk_milk_buyers
         SET name = $1,
             buyer_type = $2,
             contact_person = $3,
             phone_number = $4,
             email = $5,
             address = $6,
             gst_number = $7,
             default_cow_rate = $8,
             default_buffalo_rate = $9,
             default_mixed_rate = $10,
             credit_limit_amount = $11,
             payment_terms_days = $12,
             updated_at = NOW()
         WHERE id = $13 AND organization_id = $14
         RETURNING *;`,
        [
          input.name !== undefined ? input.name.trim() : cur.name,
          input.buyerType ?? cur.buyer_type,
          input.contactPerson !== undefined ? input.contactPerson : cur.contact_person,
          input.phoneNumber !== undefined ? input.phoneNumber : cur.phone_number,
          input.email !== undefined ? input.email : cur.email,
          input.address !== undefined ? input.address : cur.address,
          input.gstNumber !== undefined ? input.gstNumber : cur.gst_number,
          input.defaultCowRate !== undefined ? input.defaultCowRate : cur.default_cow_rate,
          input.defaultBuffaloRate !== undefined ? input.defaultBuffaloRate : cur.default_buffalo_rate,
          input.defaultMixedRate !== undefined ? input.defaultMixedRate : cur.default_mixed_rate,
          input.creditLimitAmount !== undefined ? input.creditLimitAmount : cur.credit_limit_amount,
          input.paymentTermsDays !== undefined ? input.paymentTermsDays : cur.payment_terms_days,
          buyerId,
          organizationId,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, 'BULK_BUYER_UPDATED', 'BULK_MILK_BUYER', $3, $4::jsonb);`,
        [organizationId, verifiedActor.userId, buyerId, JSON.stringify(input)]
      );

      return mapBuyerRow(upd.rows[0]);
    });
  }

  public async deactivateBulkBuyer(
    organizationId: string,
    buyerId: string,
    actorInput: string | SalesActorContext,
    input: { isActive?: boolean; reason: string }
  ): Promise<BulkMilkBuyerDTO> {
    assertValidUuid(buyerId, 'buyerId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const targetActive = Boolean(input.isActive);
    return db.withTransaction(async (tx) => {
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        null,
        'deactivate bulk milk buyer'
      );
      const curRes = await tx.query(
        `SELECT * FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [buyerId, organizationId]
      );
      if (curRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk buyer not found.', 'BULK_BUYER_NOT_FOUND');
      }
      const upd = await tx.query(
        `UPDATE bulk_milk_buyers
         SET is_active = $1,
             deactivated_at = CASE WHEN $1 = FALSE THEN NOW() ELSE NULL END,
             deactivated_by = CASE WHEN $1 = FALSE THEN $2 ELSE NULL END,
             deactivation_reason = CASE WHEN $1 = FALSE THEN $3 ELSE NULL END,
             updated_at = NOW()
         WHERE id = $4 AND organization_id = $5
         RETURNING *;`,
        [targetActive, verifiedActor.userId, input.reason, buyerId, organizationId]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_MILK_BUYER', $4, $5::jsonb);`,
        [
          organizationId,
          verifiedActor.userId,
          targetActive ? 'BULK_BUYER_REACTIVATED' : 'BULK_BUYER_DEACTIVATED',
          buyerId,
          JSON.stringify({ isActive: targetActive, reason: input.reason }),
        ]
      );
      return mapBuyerRow(upd.rows[0]);
    });
  }

  public async listBulkBuyerRateAgreements(
    organizationId: string,
    buyerId: string
  ): Promise<BulkMilkBuyerRateAgreementDTO[]> {
    assertValidUuid(buyerId, 'buyerId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const buyerRes = await db.query(
      `SELECT id FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
      [buyerId, organizationId]
    );
    if (buyerRes.rows.length === 0) {
      throw new NotFoundError('Bulk milk buyer not found.', 'BULK_BUYER_NOT_FOUND');
    }
    const res = await db.query(
      `SELECT * FROM bulk_milk_buyer_rate_agreements
       WHERE organization_id = $1 AND buyer_id = $2
       ORDER BY effective_from DESC, created_at DESC;`,
      [organizationId, buyerId]
    );
    return res.rows.map(mapBuyerRateAgreementRow);
  }

  public async addBulkBuyerRateAgreement(
    organizationId: string,
    buyerId: string,
    actorInput: string | SalesActorContext,
    input: {
      milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
      agreedRatePerLiter: number;
      effectiveFrom: string;
      effectiveTo?: string | null;
      agreementReference?: string | null;
      notes?: string | null;
      isActive?: boolean;
    }
  ): Promise<BulkMilkBuyerRateAgreementDTO> {
    assertValidUuid(buyerId, 'buyerId', 'INVALID_DISPATCH');
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw new BadRequestError('effectiveTo cannot precede effectiveFrom.', 'INVALID_DISPATCH');
    }
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        null,
        'manage bulk buyer rate agreement'
      );
      const buyerRes = await tx.query(
        `SELECT id FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [buyerId, organizationId]
      );
      if (buyerRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk buyer not found.', 'BULK_BUYER_NOT_FOUND');
      }
      const res = await tx.query(
        `INSERT INTO bulk_milk_buyer_rate_agreements (
          organization_id, buyer_id, milk_category, agreed_rate_per_liter,
          effective_from, effective_to, agreement_reference, notes, is_active, created_by
        ) VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, $10)
        RETURNING *;`,
        [
          organizationId,
          buyerId,
          input.milkCategory,
          roundHalfUp(Number(input.agreedRatePerLiter), 2),
          input.effectiveFrom,
          input.effectiveTo || null,
          input.agreementReference || null,
          input.notes || null,
          input.isActive !== false,
          verifiedActor.userId,
        ]
      );
      return mapBuyerRateAgreementRow(res.rows[0]);
    });
  }

  public async listBulkDispatches(
    organizationId: string,
    filters: { buyerId?: string; centerId?: string; centerIds?: string[]; status?: string; fromDate?: string; toDate?: string; limit?: number }
  ): Promise<BulkMilkDispatchDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['bmd.organization_id = $1'];
    if (filters.buyerId) {
      assertValidUuid(filters.buyerId, 'buyerId', 'INVALID_DISPATCH');
      params.push(filters.buyerId);
      where.push(`bmd.buyer_id = $${params.length}`);
    }
    appendCenterScopeFilter(
      'bmd.center_id',
      filters.centerId,
      filters.centerIds,
      params,
      where,
      'INVALID_DISPATCH'
    );
    if (filters.status) {
      params.push(filters.status.toUpperCase());
      where.push(`bmd.status = $${params.length}`);
    }
    if (filters.fromDate) {
      params.push(filters.fromDate.slice(0, 10));
      where.push(`bmd.dispatch_date >= $${params.length}::date`);
    }
    if (filters.toDate) {
      params.push(filters.toDate.slice(0, 10));
      where.push(`bmd.dispatch_date <= $${params.length}::date`);
    }
    const limit = Math.min(Math.max(Number(filters.limit || 100), 1), 500);
    const res = await db.query(
      `SELECT bmd.*, bb.name AS buyer_name, bb.buyer_type, dc.name AS center_name
       FROM bulk_milk_dispatches bmd
       JOIN bulk_milk_buyers bb ON bb.id = bmd.buyer_id
       LEFT JOIN dairy_centers dc ON dc.id = bmd.center_id
       WHERE ${where.join(' AND ')}
       ORDER BY bmd.dispatch_date DESC, bmd.created_at DESC
       LIMIT ${limit};`,
      params
    );
    return res.rows.map((r) => mapDispatchRow(r));
  }

  public async getBulkDispatchSummary(
    organizationId: string,
    filters: { buyerId?: string; centerId?: string; centerIds?: string[]; fromDate?: string; toDate?: string }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['bmd.organization_id = $1'];
    if (filters.buyerId) {
      assertValidUuid(filters.buyerId, 'buyerId', 'INVALID_DISPATCH');
      params.push(filters.buyerId);
      where.push(`bmd.buyer_id = $${params.length}`);
    }
    appendCenterScopeFilter(
      'bmd.center_id',
      filters.centerId,
      filters.centerIds,
      params,
      where,
      'INVALID_DISPATCH'
    );
    if (filters.fromDate) {
      params.push(filters.fromDate.slice(0, 10));
      where.push(`bmd.dispatch_date >= $${params.length}::date`);
    }
    if (filters.toDate) {
      params.push(filters.toDate.slice(0, 10));
      where.push(`bmd.dispatch_date <= $${params.length}::date`);
    }

    const res = await db.query(
      `SELECT
         COUNT(*) AS total_dispatches,
         SUM(CASE WHEN bmd.status = 'DRAFT' THEN 1 ELSE 0 END) AS draft_count,
         SUM(CASE WHEN bmd.status = 'DISPATCHED' THEN 1 ELSE 0 END) AS dispatched_pending_receipt_count,
         SUM(CASE WHEN bmd.status IN ('PARTIALLY_ACCEPTED', 'ACCEPTED') THEN 1 ELSE 0 END) AS accepted_pending_settlement_count,
         SUM(CASE WHEN bmd.status = 'SETTLED' THEN 1 ELSE 0 END) AS settled_count,
         SUM(CASE WHEN bmd.status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
         SUM(CASE WHEN bmd.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_count,
         COALESCE(SUM(CASE WHEN bmd.status <> 'CANCELLED' THEN bmd.dispatched_quantity_liters ELSE 0 END), 0) AS total_dispatched_liters,
         COALESCE(SUM(CASE WHEN bmd.status <> 'CANCELLED' THEN COALESCE(bmd.accepted_quantity_liters, 0) ELSE 0 END), 0) AS total_accepted_liters,
         COALESCE(SUM(CASE WHEN bmd.status <> 'CANCELLED' THEN bmd.rejected_quantity_liters ELSE 0 END), 0) AS total_rejected_liters,
         COALESCE(SUM(CASE WHEN bmd.status <> 'CANCELLED' THEN bmd.shortage_liters ELSE 0 END), 0) AS total_shortage_liters,
         COALESCE(SUM(CASE WHEN bmd.status <> 'CANCELLED' THEN bmd.net_receivable_amount ELSE 0 END), 0) AS total_net_receivable_amount,
         COALESCE(SUM(CASE WHEN bmd.status <> 'CANCELLED' THEN bmd.settled_amount ELSE 0 END), 0) AS total_settled_amount
       FROM bulk_milk_dispatches bmd
       WHERE ${where.join(' AND ')};`,
      params
    );

    const r = res.rows[0] || {};
    const totalRecPaise = toPaise(r.total_net_receivable_amount);
    const totalSettledPaise = toPaise(r.total_settled_amount);
    const outstandingPaise = totalRecPaise > totalSettledPaise ? totalRecPaise - totalSettledPaise : 0n;

    return {
      totalDispatches: Number(r.total_dispatches ?? 0),
      draftCount: Number(r.draft_count ?? 0),
      dispatchedPendingReceiptCount: Number(r.dispatched_pending_receipt_count ?? 0),
      acceptedPendingSettlementCount: Number(r.accepted_pending_settlement_count ?? 0),
      settledCount: Number(r.settled_count ?? 0),
      rejectedCount: Number(r.rejected_count ?? 0),
      cancelledCount: Number(r.cancelled_count ?? 0),
      totalDispatchedLiters: roundHalfUp(Number(r.total_dispatched_liters ?? 0), 3),
      totalAcceptedLiters: roundHalfUp(Number(r.total_accepted_liters ?? 0), 3),
      totalRejectedLiters: roundHalfUp(Number(r.total_rejected_liters ?? 0), 3),
      totalShortageLiters: roundHalfUp(Number(r.total_shortage_liters ?? 0), 3),
      totalNetReceivableAmount: fromPaiseBigInt(totalRecPaise),
      totalSettledAmount: fromPaiseBigInt(totalSettledPaise),
      outstandingReceivableAmount: fromPaiseBigInt(outstandingPaise),
    };
  }

  public async getBulkDispatchDetail(
    organizationId: string,
    dispatchId: string,
    actorInput?: string | SalesActorContext
  ) {
    assertValidUuid(dispatchId, 'dispatchId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `SELECT bmd.*, bb.name AS buyer_name, bb.buyer_type, bb.buyer_code, bb.address AS buyer_address,
              bb.gst_number AS buyer_gst, dc.name AS center_name
       FROM bulk_milk_dispatches bmd
       JOIN bulk_milk_buyers bb ON bb.id = bmd.buyer_id
       LEFT JOIN dairy_centers dc ON dc.id = bmd.center_id
       WHERE bmd.id = $1 AND bmd.organization_id = $2
       LIMIT 1;`,
      [dispatchId, organizationId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Bulk milk dispatch challan not found.', 'BULK_DISPATCH_NOT_FOUND');
    }
    if (actorInput) {
      await this.assertSalesActorInTx(db as any, organizationId, actorInput, res.rows[0].center_id, 'view bulk milk dispatch');
    }
    const [settlements, history] = await Promise.all([
      db.query(
        `SELECT * FROM bulk_dispatch_settlements
         WHERE dispatch_id = $1 AND organization_id = $2
         ORDER BY settlement_date DESC, created_at DESC;`,
        [dispatchId, organizationId]
      ),
      db.query(
        `SELECT * FROM bulk_dispatch_status_history
         WHERE dispatch_id = $1 AND organization_id = $2
         ORDER BY created_at ASC;`,
        [dispatchId, organizationId]
      ),
    ]);

    const mappedSettlements = settlements.rows.map(mapDispatchSettlementRow);
    return {
      dispatch: mapDispatchRow(res.rows[0], mappedSettlements),
      buyer: {
        id: res.rows[0].buyer_id,
        name: res.rows[0].buyer_name,
        buyerCode: res.rows[0].buyer_code,
        buyerType: res.rows[0].buyer_type,
        address: res.rows[0].buyer_address,
        gstNumber: res.rows[0].buyer_gst,
      },
      settlements: mappedSettlements,
      statusHistory: history.rows.map(mapDispatchStatusHistoryRow),
    };
  }

  public async createBulkDispatch(
    organizationId: string,
    actorInput: string | SalesActorContext,
    input: {
      idempotencyKey: string;
      centerId?: string;
      buyerId: string;
      dispatchDate?: string;
      dispatchTime?: string;
      shift?: 'MORNING' | 'EVENING' | null;
      milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
      dispatchedQuantityLiters: number;
      fatPercentage?: number | null;
      snfPercentage?: number | null;
      clrDensity?: number | null;
      ratePerLiter?: number;
      dispatchRateMode?: 'BUYER_AGREEMENT' | 'BUYER_DEFAULT' | 'MANUAL';
      agreementId?: string | null;
      status?: 'DRAFT' | 'DISPATCHED';
      tankerNumber?: string | null;
      driverName?: string | null;
      driverPhone?: string | null;
      sealNumber?: string | null;
      notes?: string | null;
      sourceTankId?: string | null;
      sourceBatchId?: string | null;
      stockBypassReason?: string | null;
    }
  ): Promise<{ dispatch: BulkMilkDispatchDTO; isReplay: boolean }> {
    assertValidUuid(input.buyerId, 'buyerId', 'INVALID_DISPATCH');
    const actorCtx = normalizeActor(actorInput);
    const db = await tenantDbManager.getStrictTenantDb(organizationId);

    return db.withTransaction(async (tx) => {
      const centerId = await this.resolveDefaultCenterIdInTx(
        tx,
        organizationId,
        input.centerId || actorCtx.centerId
      );
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorCtx,
        centerId,
        'create bulk milk dispatch'
      );

      const qty = roundHalfUp(Number(input.dispatchedQuantityLiters), 3);
      const qtyMl = toMilliLiters(qty);
      if (qtyMl <= 0n) {
        throw new BadRequestError('Dispatched quantity must be positive.', 'INVALID_DISPATCH');
      }

      const existing = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        const ex = existing.rows[0];
        const same =
          ex.buyer_id === input.buyerId &&
          ex.center_id === centerId &&
          ex.milk_category === input.milkCategory &&
          toMilliLiters(ex.dispatched_quantity_liters) === qtyMl &&
          (!input.ratePerLiter || toPaise(ex.rate_per_liter) === toPaise(input.ratePerLiter));
        if (!same) {
          throw new ConflictError(
            'Idempotency key already used with different dispatch payload.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return { dispatch: mapDispatchRow(ex), isReplay: true };
      }

      const buyerRes = await tx.query(
        `SELECT * FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [input.buyerId, organizationId]
      );
      if (buyerRes.rows.length === 0) {
        const crossBuyer = await tx.query(`SELECT id, organization_id FROM bulk_milk_buyers WHERE id = $1 LIMIT 1;`, [
          input.buyerId,
        ]);
        if (crossBuyer.rows.length > 0 && crossBuyer.rows[0].organization_id !== organizationId) {
          throw new ForbiddenError('Cross-tenant bulk buyer access blocked.', 'CROSS_TENANT_ACCESS_DENIED');
        }
        throw new NotFoundError('Bulk milk buyer not found in this dairy.', 'BULK_BUYER_NOT_FOUND');
      }
      const buyer = buyerRes.rows[0];
      if (!buyer.is_active) {
        throw new BadRequestError('Cannot dispatch milk to a deactivated bulk buyer.', 'INVALID_DISPATCH');
      }

      const dispTz = await resolveDairyTimezoneInTx(tx, organizationId);
      const dispatchDate = input.dispatchDate || formatDateInTimeZone(new Date(), dispTz);
      let resolvedRate = input.ratePerLiter ? roundHalfUp(Number(input.ratePerLiter), 2) : 0;
      let rateMode: 'BUYER_AGREEMENT' | 'BUYER_DEFAULT' | 'MANUAL' = input.dispatchRateMode || 'MANUAL';
      let agreementId: string | null = input.agreementId || null;

      if (agreementId) {
        assertValidUuid(agreementId, 'agreementId', 'INVALID_DISPATCH');
        const agrRes = await tx.query(
          `SELECT * FROM bulk_milk_buyer_rate_agreements
           WHERE id = $1 AND organization_id = $2 AND buyer_id = $3 AND is_active = TRUE
           LIMIT 1;`,
          [agreementId, organizationId, input.buyerId]
        );
        if (agrRes.rows.length === 0) {
          throw new NotFoundError('Bulk buyer rate agreement not found.', 'INVALID_DISPATCH');
        }
        if (!resolvedRate) {
          resolvedRate = roundHalfUp(Number(agrRes.rows[0].agreed_rate_per_liter), 2);
          rateMode = 'BUYER_AGREEMENT';
        }
      } else if (!resolvedRate) {
        const agrRes = await tx.query(
          `SELECT * FROM bulk_milk_buyer_rate_agreements
           WHERE organization_id = $1
             AND buyer_id = $2
             AND milk_category = $3
             AND is_active = TRUE
             AND effective_from <= $4::date
             AND (effective_to IS NULL OR effective_to >= $4::date)
           ORDER BY effective_from DESC
           LIMIT 1;`,
          [organizationId, input.buyerId, input.milkCategory, dispatchDate]
        );
        if (agrRes.rows.length > 0) {
          resolvedRate = roundHalfUp(Number(agrRes.rows[0].agreed_rate_per_liter), 2);
          agreementId = agrRes.rows[0].id;
          rateMode = 'BUYER_AGREEMENT';
        } else {
          const defRate =
            input.milkCategory === 'COW'
              ? buyer.default_cow_rate
              : input.milkCategory === 'BUFFALO'
                ? buyer.default_buffalo_rate
                : buyer.default_mixed_rate ?? buyer.default_cow_rate;
          if (defRate != null && Number(defRate) > 0) {
            resolvedRate = roundHalfUp(Number(defRate), 2);
            rateMode = 'BUYER_DEFAULT';
          }
        }
      }

      if (!Number.isFinite(resolvedRate) || resolvedRate <= 0) {
        throw new BadRequestError(
          `No valid ratePerLiter, agreement rate, or default buyer rate found for ${input.milkCategory} milk.`,
          'INVALID_DISPATCH'
        );
      }

      const grossValue = multiplyDecimalHalfUp(qty, resolvedRate, 2);

      // Reconcile source procurement volume collected on dispatchDate at this center (no fabricated inventory table)
      const srcRes = await tx.query(
        `SELECT COALESCE(SUM(net_weight), 0) AS procured_liters
         FROM milk_collections
         WHERE organization_id = $1
           AND center_id = $2
           AND business_date = $3::date
           AND COALESCE(transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED');`,
        [organizationId, centerId, dispatchDate]
      );
      const sourceProcurementLiters = roundHalfUp(Number(srcRes.rows[0]?.procured_liters || 0), 3);

      const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
      const challanNumber = `CHLN-${dispatchDate.replace(/-/g, '')}-${suffix}`;
      const invoiceNumber = `BINV-${dispatchDate.replace(/-/g, '')}-${suffix}`;
      const initialStatus: 'DRAFT' | 'DISPATCHED' = input.status === 'DRAFT' ? 'DRAFT' : 'DISPATCHED';

      const dispatchId = crypto.randomUUID();
      let dispatchTankLink: { tankId: string; batchId: string | null; movementId: string } | null = null;
      if (initialStatus === 'DISPATCHED' && input.sourceTankId) {
        const invOutcome = await milkInventoryService.consumeMilkStockInTx(tx, {
          organizationId,
          centerId,
          tankId: input.sourceTankId,
          batchId: input.sourceBatchId ?? null,
          quantity: qty,
          expectedUnit: 'LITERS',
          movementType: 'BULK_DISPATCH_OUT',
          sourceEntityType: 'BULK_DISPATCH',
          sourceEntityId: dispatchId,
          idempotencyKey: `MOV-BMD-${input.idempotencyKey}`,
          actorId: verifiedActor.userId,
          reason: `Bulk tanker dispatch ${challanNumber} (${qty} L)`,
        });
        dispatchTankLink = {
          tankId: invOutcome.tankId,
          batchId: invOutcome.batchId,
          movementId: invOutcome.movement.id,
        };
      } else if (initialStatus === 'DISPATCHED') {
        const activeTankRes = await tx.query(
          `SELECT COUNT(*) AS cnt FROM milk_tanks WHERE organization_id = $1 AND center_id = $2 AND is_active = TRUE AND measurement_unit = 'LITERS';`,
          [organizationId, centerId]
        );
        const activeTankCount = Number(activeTankRes.rows[0]?.cnt ?? 0);
        if (activeTankCount > 0) {
          const bypassReason = input.stockBypassReason?.trim() || '';
          if (bypassReason.length < 5) {
            throw new BadRequestError(
              'Active milk tanks are configured at this center. Select a sourceTankId or provide stockBypassReason (min 5 chars) for direct tanker dispatch.',
              'SOURCE_TANK_REQUIRED'
            );
          }
          await tx.query(
            `INSERT INTO audit_logs (
              organization_id, center_id, user_id, action, entity_type, entity_id, new_values
            ) VALUES ($1, $2, $3, 'BULK_DISPATCH_STOCK_BYPASS', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
            [organizationId, centerId, verifiedActor.userId, dispatchId, JSON.stringify({ challanNumber, qty, stockBypassReason: bypassReason })]
          );
        }
      }

      // Strict Phase 2A Rule: Pre-acceptance accepted_value and net_receivable_amount are ALWAYS 0.00!
      const ins = await tx.query(
        `INSERT INTO bulk_milk_dispatches (
          id, challan_number, invoice_number, organization_id, center_id, buyer_id,
          dispatch_date, dispatch_time, shift_type, milk_category,
          dispatched_quantity_liters, accepted_quantity_liters, rejected_quantity_liters, shortage_liters,
          fat_percentage, snf_percentage, clr_density, rate_per_liter,
          dispatch_rate_mode, agreement_id,
          gross_dispatch_value, accepted_value, deduction_adjustment_amount, net_receivable_amount,
          settled_amount, source_procurement_liters, tanker_number, driver_name, driver_phone,
          seal_number, status, payment_status, dispatched_at, notes,
          source_tank_id, source_batch_id, source_movement_id, idempotency_key, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7::date, $8, $9, $10,
          $11, NULL, 0.000, 0.000,
          $12, $13, $14, $15,
          $16, $17,
          $18, 0.00, 0.00, 0.00,
          0.00, $19, $20, $21, $22,
          $23, $24, 'UNPAID', $25, $26,
          $27, $28, $29, $30, $31
        ) RETURNING *;`,
        [
          dispatchId,
          challanNumber,
          invoiceNumber,
          organizationId,
          centerId,
          input.buyerId,
          dispatchDate,
          input.dispatchTime || '08:00',
          input.shift || null,
          input.milkCategory,
          qty,
          input.fatPercentage ?? null,
          input.snfPercentage ?? null,
          input.clrDensity ?? null,
          resolvedRate,
          rateMode,
          agreementId,
          grossValue,
          sourceProcurementLiters,
          input.tankerNumber || null,
          input.driverName || null,
          input.driverPhone || null,
          input.sealNumber || null,
          initialStatus,
          initialStatus === 'DISPATCHED' ? new Date().toISOString() : null,
          input.notes || null,
          dispatchTankLink?.tankId ?? (input.sourceTankId || null),
          dispatchTankLink?.batchId ?? (input.sourceBatchId || null),
          dispatchTankLink?.movementId ?? null,
          input.idempotencyKey,
          verifiedActor.userId,
        ]
      );

      await this.appendDispatchHistory(
        tx,
        organizationId,
        ins.rows[0].id,
        null,
        initialStatus,
        initialStatus === 'DRAFT' ? 'Bulk dispatch draft created' : 'Bulk tanker dispatched',
        verifiedActor.userId
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_MILK_DISPATCH_CREATED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          centerId,
          verifiedActor.userId,
          ins.rows[0].id,
          JSON.stringify({ challanNumber, buyerName: buyer.name, qty, rate: resolvedRate, grossValue, status: initialStatus }),
        ]
      );

      const row = ins.rows[0];
      row.buyer_name = buyer.name;
      row.buyer_type = buyer.buyer_type;
      return { dispatch: mapDispatchRow(row), isReplay: false };
    });
  }

  public async issueBulkDispatch(
    organizationId: string,
    dispatchId: string,
    actorInput: string | SalesActorContext
  ): Promise<BulkMilkDispatchDTO> {
    assertValidUuid(dispatchId, 'dispatchId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const res = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [dispatchId, organizationId]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Bulk dispatch not found.', 'BULK_DISPATCH_NOT_FOUND');
      }
      const d = res.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        d.center_id,
        'issue bulk milk dispatch'
      );
      if (d.status !== 'DRAFT') {
        throw new ConflictError(`Only DRAFT dispatches can be issued (current status: ${d.status}).`, 'INVALID_DISPATCH');
      }
      let movementId: string | null = d.source_movement_id || null;
      if (d.source_tank_id && !movementId) {
        const invOutcome = await milkInventoryService.consumeMilkStockInTx(tx, {
          organizationId,
          centerId: d.center_id,
          tankId: d.source_tank_id,
          batchId: d.source_batch_id ?? null,
          quantity: Number(d.dispatched_quantity_liters),
          expectedUnit: 'LITERS',
          movementType: 'BULK_DISPATCH_OUT',
          sourceEntityType: 'BULK_DISPATCH',
          sourceEntityId: dispatchId,
          idempotencyKey: `MOV-BMD-ISSUE-${dispatchId}`,
          actorId: verifiedActor.userId,
          reason: `Issued bulk tanker dispatch ${d.challan_number}`,
        });
        movementId = invOutcome.movement.id;
      }
      const upd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET status = 'DISPATCHED',
             dispatched_at = NOW(),
             source_movement_id = COALESCE($2, source_movement_id),
             updated_at = NOW()
         WHERE id = $1 RETURNING *;`,
        [dispatchId, movementId]
      );
      await this.appendDispatchHistory(
        tx,
        organizationId,
        dispatchId,
        'DRAFT',
        'DISPATCHED',
        'Issued from draft to dispatched',
        verifiedActor.userId
      );
      return mapDispatchRow(upd.rows[0]);
    });
  }

  public async recordBulkDispatchAcceptance(
    organizationId: string,
    dispatchId: string,
    actorInput: string | SalesActorContext,
    input: {
      acceptedQuantityLiters: number;
      rejectedQuantityLiters?: number;
      shortageLiters?: number;
      deductionAdjustmentAmount?: number;
      acceptedFatPercentage?: number | null;
      acceptedSnfPercentage?: number | null;
      acceptedClrDensity?: number | null;
      rejectionNotes?: string | null;
    }
  ): Promise<BulkMilkDispatchDTO> {
    assertValidUuid(dispatchId, 'dispatchId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const res = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [dispatchId, organizationId]
      );
      if (res.rows.length === 0) {
        const cross = await tx.query(`SELECT id, organization_id FROM bulk_milk_dispatches WHERE id = $1 LIMIT 1;`, [
          dispatchId,
        ]);
        if (cross.rows.length > 0 && cross.rows[0].organization_id !== organizationId) {
          throw new ForbiddenError('Cross-tenant dispatch access denied.', 'CROSS_TENANT_ACCESS_DENIED');
        }
        throw new NotFoundError('Bulk dispatch not found.', 'BULK_DISPATCH_NOT_FOUND');
      }
      const d = res.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        d.center_id,
        'record bulk dispatch receipt'
      );

      if (['DRAFT', 'CANCELLED', 'SETTLED'].includes(d.status)) {
        throw new ConflictError(`Cannot record acceptance when dispatch status is ${d.status}.`, 'INVALID_DISPATCH');
      }
      if (toPaise(d.settled_amount ?? 0) > 0n) {
        throw new ConflictError(
          'Cannot modify acceptance quantities while settlements exist; reverse settlements first.',
          'INVALID_DISPATCH'
        );
      }

      const dispatched = Number(d.dispatched_quantity_liters);
      const accepted = roundHalfUp(Number(input.acceptedQuantityLiters), 3);
      const rejected = roundHalfUp(Number(input.rejectedQuantityLiters ?? 0), 3);
      if (!Number.isFinite(accepted) || accepted < 0 || !Number.isFinite(rejected) || rejected < 0) {
        throw new BadRequestError('Accepted and rejected quantities must be non-negative.', 'INVALID_DISPATCH');
      }

      let shortage: number;
      const dispatchedMlCheck = toMilliLiters(dispatched);
      const acceptedMlCheck = toMilliLiters(accepted);
      const rejectedMlCheck = toMilliLiters(rejected);
      if (input.shortageLiters !== undefined) {
        shortage = roundHalfUp(Number(input.shortageLiters), 3);
        if (!Number.isFinite(shortage) || shortage < 0) {
          throw new BadRequestError('Shortage quantity must be non-negative.', 'INVALID_DISPATCH');
        }
        const shortageMlCheck = toMilliLiters(shortage);
        if (dispatchedMlCheck !== acceptedMlCheck + rejectedMlCheck + shortageMlCheck) {
          throw new BadRequestError(
            `Quantity conservation violated: dispatched (${dispatched}) != accepted (${accepted}) + rejected (${rejected}) + shortage (${shortage}).`,
            'INVALID_DISPATCH'
          );
        }
      } else {
        const rawShortageMl = dispatchedMlCheck - acceptedMlCheck - rejectedMlCheck;
        if (rawShortageMl < 0n) {
          throw new BadRequestError(
            `Accepted (${accepted} L) + Rejected (${rejected} L) cannot exceed dispatched quantity (${dispatched} L).`,
            'INVALID_DISPATCH'
          );
        }
        shortage = fromMilliLiters(rawShortageMl);
      }

      const rate = Number(d.rate_per_liter);
      const acceptedValue = multiplyDecimalHalfUp(accepted, rate, 2);
      const acceptedValuePaise = toPaise(acceptedValue);
      const deduction = roundHalfUp(Number(input.deductionAdjustmentAmount ?? 0), 2);
      const deductionPaise = toPaise(deduction);
      if (deductionPaise < 0n) {
        throw new BadRequestError('Deduction adjustment cannot be negative.', 'INVALID_DISPATCH');
      }
      if (deductionPaise > acceptedValuePaise) {
        throw new BadRequestError(
          `Deduction ₹${deduction.toFixed(2)} cannot exceed accepted milk value ₹${acceptedValue.toFixed(2)}.`,
          'INVALID_DISPATCH'
        );
      }
      const netReceivablePaise = acceptedValuePaise - deductionPaise;
      const netReceivable = fromPaiseBigInt(netReceivablePaise);

      const acceptedMl = toMilliLiters(accepted);
      const rejectedMl = toMilliLiters(rejected);
      const shortageMl = toMilliLiters(shortage);
      const dispatchedMl = toMilliLiters(dispatched);

      let nextStatus: BulkDispatchStatus = BulkDispatchStatus.ACCEPTED;
      if (acceptedMl === 0n) {
        nextStatus = BulkDispatchStatus.REJECTED;
      } else if (rejectedMl > 0n || shortageMl > 1n || acceptedMl < dispatchedMl) {
        nextStatus = BulkDispatchStatus.PARTIALLY_ACCEPTED;
      }

      const upd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET accepted_quantity_liters = $1,
             rejected_quantity_liters = $2,
             shortage_liters = $3,
             accepted_fat_percentage = $4,
             accepted_snf_percentage = $5,
             accepted_clr_density = $6,
             accepted_value = $7,
             deduction_adjustment_amount = $8,
             net_receivable_amount = $9,
             status = $10,
             payment_status = 'UNPAID',
             rejection_notes = $11,
             received_by = $12,
             received_at = NOW(),
             accepted_at = CASE WHEN $14 THEN NOW() ELSE NULL END,
             rejected_at = CASE WHEN $15 THEN NOW() ELSE NULL END,
             updated_at = NOW()
         WHERE id = $13
         RETURNING *;`,
        [
          accepted,
          rejected,
          shortage,
          input.acceptedFatPercentage ?? null,
          input.acceptedSnfPercentage ?? null,
          input.acceptedClrDensity ?? null,
          acceptedValue,
          deduction,
          netReceivable,
          nextStatus,
          input.rejectionNotes || null,
          verifiedActor.userId,
          dispatchId,
          nextStatus === BulkDispatchStatus.ACCEPTED || nextStatus === BulkDispatchStatus.PARTIALLY_ACCEPTED,
          nextStatus === BulkDispatchStatus.REJECTED,
        ]
      );

      await this.appendDispatchHistory(
        tx,
        organizationId,
        dispatchId,
        d.status,
        nextStatus,
        `Receipt recorded: accepted ${accepted}L, rejected ${rejected}L, shortage ${shortage}L`,
        verifiedActor.userId
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_MILK_DISPATCH_ACCEPTED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          d.center_id,
          verifiedActor.userId,
          dispatchId,
          JSON.stringify({ accepted, rejected, shortage, acceptedValue, deduction, netReceivable, status: nextStatus }),
        ]
      );

      return mapDispatchRow(upd.rows[0]);
    });
  }

  public async settleBulkDispatch(
    organizationId: string,
    dispatchId: string,
    actorInput: string | SalesActorContext,
    input: {
      amount: number;
      paymentChannel: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CHEQUE' | 'UPI';
      paymentReference: string;
      settlementDate?: string;
      notes?: string | null;
      idempotencyKey: string;
    }
  ) {
    assertValidUuid(dispatchId, 'dispatchId', 'INVALID_DISPATCH');
    const amountPaise = toPaise(input.amount);
    if (amountPaise <= 0n) {
      throw new BadRequestError('Settlement amount must be positive.', 'INVALID_DISPATCH');
    }

    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      // Lock dispatch row FIRST to prevent concurrent over-settlement races
      const dRes = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [dispatchId, organizationId]
      );
      if (dRes.rows.length === 0) {
        const cross = await tx.query(`SELECT id, organization_id FROM bulk_milk_dispatches WHERE id = $1 LIMIT 1;`, [
          dispatchId,
        ]);
        if (cross.rows.length > 0 && cross.rows[0].organization_id !== organizationId) {
          throw new ForbiddenError('Cross-tenant dispatch settlement blocked.', 'CROSS_TENANT_ACCESS_DENIED');
        }
        throw new NotFoundError('Bulk milk dispatch not found.', 'BULK_DISPATCH_NOT_FOUND');
      }
      const d = dRes.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        d.center_id,
        'settle bulk milk dispatch'
      );

      const existing = await tx.query(
        `SELECT * FROM bulk_dispatch_settlements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        const ex = existing.rows[0];
        const same =
          ex.dispatch_id === dispatchId &&
          toPaise(ex.amount) === amountPaise &&
          ex.payment_channel === input.paymentChannel;
        if (!same) {
          throw new ConflictError(
            'Idempotency key already used for a different bulk dispatch settlement.',
            'IDEMPOTENCY_CONFLICT'
          );
        }
        return {
          dispatch: mapDispatchRow(d),
          settlement: mapDispatchSettlementRow(ex),
          isReplay: true,
        };
      }

      // Strict Phase 2A Rule: Settlement strictly prohibited unless receipt/acceptance saved
      if (['DRAFT', 'DISPATCHED', 'REJECTED', 'CANCELLED'].includes(d.status)) {
        throw new ConflictError(
          `Settlement prohibited while dispatch status is ${d.status}; buyer receipt/acceptance is required first.`,
          'DISPATCH_NOT_ACCEPTED'
        );
      }
      if (d.status === 'SETTLED') {
        throw new ConflictError('Dispatch is already fully settled.', 'DISPATCH_ALREADY_SETTLED');
      }

      const netReceivablePaise = toPaise(d.net_receivable_amount ?? 0);
      const alreadySettledPaise = toPaise(d.settled_amount ?? 0);
      const remainingPaise = netReceivablePaise - alreadySettledPaise;
      if (remainingPaise <= 0n) {
        throw new ConflictError('Dispatch has zero remaining receivable to settle.', 'DISPATCH_ALREADY_SETTLED');
      }
      // Strict ZERO-tolerance inequality (NO +0.01 rounding slack)
      if (amountPaise > remainingPaise) {
        throw new ConflictError(
          `Settlement ₹${fromPaiseBigInt(amountPaise).toFixed(2)} exceeds remaining receivable ₹${fromPaiseBigInt(remainingPaise).toFixed(2)}.`,
          'SETTLEMENT_EXCEEDS_RECEIVABLE'
        );
      }

      const setTz = await resolveDairyTimezoneInTx(tx, organizationId);
      const settlementDate = input.settlementDate || formatDateInTimeZone(new Date(), setTz);
      const receiptNumber = `BSR-${settlementDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const amount = fromPaiseBigInt(amountPaise);

      const cashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, receipt_number, payment_reference,
          description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3::date, 'BULK_DISPATCH_SETTLEMENT', $4, 'INFLOW',
          $5, 'BULK_MILK_DISPATCH', $6, $7, $8,
          $9, $10, $11, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          d.center_id,
          settlementDate,
          input.paymentChannel,
          amount,
          dispatchId,
          receiptNumber,
          input.paymentReference,
          `Bulk dispatch settlement (${d.challan_number}) [${receiptNumber}]`,
          `CASH-BDS-${input.idempotencyKey}`,
          verifiedActor.userId,
        ]
      );

      const sIns = await tx.query(
        `INSERT INTO bulk_dispatch_settlements (
          dispatch_id, organization_id, buyer_id, receipt_number, amount, payment_channel,
          payment_reference, settlement_date, status, cash_ledger_entry_id,
          idempotency_key, notes, recorded_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, 'POSTED', $9, $10, $11, $12)
        RETURNING *;`,
        [
          dispatchId,
          organizationId,
          d.buyer_id,
          receiptNumber,
          amount,
          input.paymentChannel,
          input.paymentReference,
          settlementDate,
          cashRes.rows[0].id,
          input.idempotencyKey,
          input.notes || null,
          verifiedActor.userId,
        ]
      );

      const newSettledPaise = alreadySettledPaise + amountPaise;
      const payStatus = newSettledPaise >= netReceivablePaise ? 'SETTLED' : 'PARTIALLY_PAID';
      const nextStatus = newSettledPaise >= netReceivablePaise ? BulkDispatchStatus.SETTLED : d.status;

      const dUpd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET settled_amount = $1, payment_status = $2, status = $3, updated_at = NOW()
         WHERE id = $4 RETURNING *;`,
        [fromPaiseBigInt(newSettledPaise), payStatus, nextStatus, dispatchId]
      );

      if (nextStatus !== d.status) {
        await this.appendDispatchHistory(
          tx,
          organizationId,
          dispatchId,
          d.status,
          nextStatus,
          `Full settlement recorded (${receiptNumber})`,
          verifiedActor.userId
        );
      }

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_DISPATCH_SETTLED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          d.center_id,
          verifiedActor.userId,
          dispatchId,
          JSON.stringify({
            receiptNumber,
            amount,
            newSettled: fromPaiseBigInt(newSettledPaise),
            paymentChannel: input.paymentChannel,
            paymentReference: input.paymentReference,
          }),
        ]
      );

      return {
        dispatch: mapDispatchRow(dUpd.rows[0]),
        settlement: mapDispatchSettlementRow(sIns.rows[0]),
        isReplay: false,
      };
    });
  }

  public async cancelBulkDispatch(
    organizationId: string,
    dispatchId: string,
    actorInput: string | SalesActorContext,
    input: { reason: string; idempotencyKey?: string }
  ): Promise<{ dispatch: BulkMilkDispatchDTO; isReplay: boolean }> {
    assertValidUuid(dispatchId, 'dispatchId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const dRes = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [dispatchId, organizationId]
      );
      if (dRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk dispatch not found.', 'BULK_DISPATCH_NOT_FOUND');
      }
      const d = dRes.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        d.center_id,
        'cancel bulk milk dispatch'
      );

      if (d.status === 'CANCELLED') {
        if (input.idempotencyKey && d.cancellation_reason === input.reason) {
          return { dispatch: mapDispatchRow(d), isReplay: true };
        }
        throw new ConflictError('Bulk dispatch is already cancelled.', 'INVALID_DISPATCH');
      }

      if (toPaise(d.settled_amount ?? 0) > 0n) {
        throw new ConflictError(
          'Cannot cancel a dispatch with active settlements; reverse settlements first.',
          'INVALID_DISPATCH'
        );
      }

      const activeSettles = await tx.query(
        `SELECT id FROM bulk_dispatch_settlements WHERE dispatch_id = $1 AND organization_id = $2 AND status = 'POSTED' LIMIT 1;`,
        [dispatchId, organizationId]
      );
      if (activeSettles.rows.length > 0) {
        throw new ConflictError(
          'Cannot cancel dispatch while posted settlement entries remain active.',
          'INVALID_DISPATCH'
        );
      }

      // Restore tank/batch stock if this dispatch deducted milk inventory
      if (d.source_movement_id) {
        const movCheck = await tx.query(
          `SELECT is_reversed FROM milk_inventory_movements WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [d.source_movement_id, organizationId]
        );
        if (movCheck.rows.length > 0 && !movCheck.rows[0].is_reversed) {
          await milkInventoryService.reverseMovementInTx(tx, organizationId, verifiedActor, {
            movementId: d.source_movement_id,
            reason: `Bulk dispatch cancelled (${d.challan_number}): ${input.reason}`,
            idempotencyKey: `REV-BMD-${dispatchId}`,
          });
        }
      }

      const upd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET status = 'CANCELLED',
             accepted_value = 0.00,
             deduction_adjustment_amount = 0.00,
             net_receivable_amount = 0.00,
             payment_status = 'UNPAID',
             cancelled_at = NOW(),
             cancelled_by = $1,
             cancellation_reason = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *;`,
        [verifiedActor.userId, input.reason, dispatchId]
      );

      await this.appendDispatchHistory(
        tx,
        organizationId,
        dispatchId,
        d.status,
        'CANCELLED',
        input.reason,
        verifiedActor.userId
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_MILK_DISPATCH_CANCELLED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          d.center_id,
          verifiedActor.userId,
          dispatchId,
          JSON.stringify({ challanNumber: d.challan_number, fromStatus: d.status, reason: input.reason }),
        ]
      );

      return { dispatch: mapDispatchRow(upd.rows[0]), isReplay: false };
    });
  }

  public async reverseBulkDispatchSettlement(
    organizationId: string,
    dispatchId: string,
    settlementId: string,
    actorInput: string | SalesActorContext,
    input: { reason: string; idempotencyKey: string }
  ): Promise<{ dispatch: BulkMilkDispatchDTO; settlement: BulkDispatchSettlementDTO; isReplay: boolean }> {
    assertValidUuid(dispatchId, 'dispatchId', 'INVALID_DISPATCH');
    assertValidUuid(settlementId, 'settlementId', 'INVALID_DISPATCH');
    const db = await tenantDbManager.getStrictTenantDb(organizationId);

    return db.withTransaction(async (tx) => {
      const dRes = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [dispatchId, organizationId]
      );
      if (dRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk dispatch not found.', 'BULK_DISPATCH_NOT_FOUND');
      }
      const d = dRes.rows[0];
      const verifiedActor = await this.assertSalesActorInTx(
        tx,
        organizationId,
        actorInput,
        d.center_id,
        'reverse bulk dispatch settlement'
      );

      const revCashKey = `CASH-BDS-REV-${input.idempotencyKey}`;
      const priorCash = await tx.query(
        `SELECT id, reference_id, reversed_entry_id FROM dairy_cash_bank_entries WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, revCashKey]
      );
      if (priorCash.rows.length > 0) {
        const sCheck = await tx.query(
          `SELECT * FROM bulk_dispatch_settlements WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [settlementId, organizationId]
        );
        if (
          sCheck.rows.length > 0 &&
          priorCash.rows[0].reference_id === dispatchId &&
          sCheck.rows[0].reversal_cash_ledger_entry_id === priorCash.rows[0].id
        ) {
          return {
            dispatch: mapDispatchRow(d),
            settlement: mapDispatchSettlementRow(sCheck.rows[0]),
            isReplay: true,
          };
        }
        throw new ConflictError(
          'Idempotency key already used for a different settlement reversal.',
          'IDEMPOTENCY_CONFLICT'
        );
      }

      const sRes = await tx.query(
        `SELECT * FROM bulk_dispatch_settlements
         WHERE id = $1 AND dispatch_id = $2 AND organization_id = $3
         LIMIT 1 FOR UPDATE;`,
        [settlementId, dispatchId, organizationId]
      );
      if (sRes.rows.length === 0) {
        throw new NotFoundError('Bulk dispatch settlement record not found.', 'INVALID_DISPATCH');
      }
      const s = sRes.rows[0];
      if (s.status === 'REVERSED') {
        throw new ConflictError('Settlement is already reversed.', 'INVALID_DISPATCH');
      }
      if (d.status === 'CANCELLED') {
        throw new ConflictError('Cannot reverse settlement of a cancelled dispatch.', 'INVALID_DISPATCH');
      }

      const revAmountPaise = toPaise(s.amount);
      const revAmount = fromPaiseBigInt(revAmountPaise);

      // Post compensating OUTFLOW entry in cash/bank register preserving original row history
      const tzRes = await tx
        .query(`SELECT timezone FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId])
        .catch(() => ({ rows: [] as any[] }));
      const revTz = String(tzRes.rows[0]?.timezone || '').trim() || DEFAULT_DAIRY_TIMEZONE;
      const revEntryDate = formatDateInTimeZone(new Date(), revTz);
      const compCashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, reversed_entry_id, reversal_reason,
          payment_reference, description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3::date, 'BULK_DISPATCH_SETTLEMENT_REVERSAL', $4, 'OUTFLOW',
          $5, 'BULK_MILK_DISPATCH', $6, $7, $8,
          $9, $10, $11, $12, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          d.center_id,
          revEntryDate,
          s.payment_channel,
          revAmount,
          dispatchId,
          s.cash_ledger_entry_id || null,
          input.reason,
          s.payment_reference,
          `Reversal of bulk settlement ${s.receipt_number || s.id} (${d.challan_number}): ${input.reason}`,
          revCashKey,
          verifiedActor.userId,
        ]
      );
      const compCashId = compCashRes.rows[0].id;

      if (s.cash_ledger_entry_id) {
        await tx.query(
          `UPDATE dairy_cash_bank_entries
           SET status = 'REVERSED', reversal_reason = $1, reversed_by = $2, reversed_at = NOW()
           WHERE id = $3 AND status = 'POSTED';`,
          [input.reason, verifiedActor.userId, s.cash_ledger_entry_id]
        );
      }

      const sUpd = await tx.query(
        `UPDATE bulk_dispatch_settlements
         SET status = 'REVERSED',
             reversal_reason = $1,
             reversed_by = $2,
             reversed_at = NOW(),
             reversal_cash_ledger_entry_id = $3
         WHERE id = $4
         RETURNING *;`,
        [input.reason, verifiedActor.userId, compCashId, settlementId]
      );

      const oldSettledPaise = toPaise(d.settled_amount ?? 0);
      const newSettledPaise = oldSettledPaise > revAmountPaise ? oldSettledPaise - revAmountPaise : 0n;
      const newPayStatus = newSettledPaise > 0n ? 'PARTIALLY_PAID' : 'UNPAID';

      const acceptedMl = toMilliLiters(d.accepted_quantity_liters ?? 0);
      const dispatchedMl = toMilliLiters(d.dispatched_quantity_liters);
      const rejectedMl = toMilliLiters(d.rejected_quantity_liters ?? 0);
      const shortageMl = toMilliLiters(d.shortage_liters ?? 0);

      let restoredStatus = d.status;
      if (d.status === 'SETTLED') {
        restoredStatus =
          acceptedMl === 0n
            ? BulkDispatchStatus.REJECTED
            : rejectedMl > 0n || shortageMl > 1n || acceptedMl < dispatchedMl
              ? BulkDispatchStatus.PARTIALLY_ACCEPTED
              : BulkDispatchStatus.ACCEPTED;
      }

      const dUpd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET settled_amount = $1,
             payment_status = $2,
             status = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *;`,
        [fromPaiseBigInt(newSettledPaise), newPayStatus, restoredStatus, dispatchId]
      );

      if (restoredStatus !== d.status) {
        await this.appendDispatchHistory(
          tx,
          organizationId,
          dispatchId,
          d.status,
          restoredStatus,
          `Settlement reversed: ${input.reason}`,
          verifiedActor.userId
        );
      }

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_DISPATCH_SETTLEMENT_REVERSED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          d.center_id,
          verifiedActor.userId,
          dispatchId,
          JSON.stringify({ settlementId, revAmount, newSettled: fromPaiseBigInt(newSettledPaise), reason: input.reason }),
        ]
      );

      return {
        dispatch: mapDispatchRow(dUpd.rows[0]),
        settlement: mapDispatchSettlementRow(sUpd.rows[0]),
        isReplay: false,
      };
    });
  }
}

export const retailAndBulkMilkSalesService = new RetailAndBulkMilkSalesService();

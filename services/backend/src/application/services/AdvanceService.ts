import crypto from 'node:crypto';
import type pg from 'pg';
import {
  AdvanceRecoveryType,
  AdvanceStatus,
  CustomerAdvanceDetailDTO,
  AdvanceRecoveryRecordDTO,
  roundHalfUp,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/app-error.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';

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

function mapAdvanceRow(r: any): CustomerAdvanceDetailDTO {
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
    approvedAmount: Number(r.approved_amount ?? r.principal_amount ?? 0),
    principalAmount: Number(r.principal_amount ?? 0),
    totalRecoveredAmount: Number(r.total_recovered_amount ?? 0),
    outstandingAmount: Number(r.outstanding_amount ?? 0),
    recoveryType: (r.recovery_type || 'MONTHLY_BILL_DEDUCTION') as AdvanceRecoveryType,
    installmentCount: r.installment_count != null ? Number(r.installment_count) : null,
    reason: r.reason || '',
    status: (r.status || 'PENDING_APPROVAL') as AdvanceStatus,
    requestedBy: r.requested_by ?? null,
    requestedAt: r.requested_at ? toIso(r.requested_at) : null,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ? toIso(r.approved_at) : null,
    rejectedBy: r.rejected_by ?? null,
    rejectedAt: r.rejected_at ? toIso(r.rejected_at) : null,
    rejectionReason: r.rejection_reason ?? null,
    disbursedBy: r.disbursed_by ?? null,
    disbursedAt: r.disbursed_at ? toIso(r.disbursed_at) : null,
    disbursementChannel: r.disbursement_channel ?? null,
    disbursementReference: r.disbursement_reference ?? null,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    currentLedgerBalance: r.current_balance != null ? Number(r.current_balance) : undefined,
    idempotencyKey: r.idempotency_key ?? null,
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
  };
}

export interface AdvanceActorContext {
  userId: string;
  role: string;
  actorType?: string;
  fullName?: string;
  centerId?: string | null;
}

export class AdvanceService {
  private async resolveCustomerInTenant(
    tx: pg.PoolClient,
    organizationId: string,
    customerIdOrGlobal: string
  ) {
    const res = await tx.query(
      `SELECT id, organization_id, primary_center_id, full_name, farmer_code, status, is_deleted
       FROM customers
       WHERE (id = $1 OR global_customer_id = $1)
         AND organization_id = $2
       LIMIT 1;`,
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
    filters: { customerId?: string; centerId?: string; status?: string; search?: string; limit?: number }
  ): Promise<CustomerAdvanceDetailDTO[]> {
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

  public async getAdvanceDetail(organizationId: string, advanceId: string, restrictToCustomerId?: string) {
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

    const recRes = await db.query(
      `SELECT * FROM customer_advance_recoveries
       WHERE advance_id = $1 AND organization_id = $2
       ORDER BY recovered_at DESC;`,
      [advanceId, organizationId]
    );

    return {
      advance: mapAdvanceRow(row),
      recoveries: recRes.rows.map(mapRecoveryRow),
    };
  }

  public async getOutstandingReport(organizationId: string, centerId?: string | null) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const centerSql = centerId ? (params.push(centerId), `AND ca.center_id = $${params.length}`) : '';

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
      installmentCount?: number | null;
      advanceDate?: string;
      idempotencyKey?: string;
    }
  ): Promise<CustomerAdvanceDetailDTO> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `ADV-REQ-${organizationId}-${input.customerId}-${crypto.randomUUID()}`;

    const advance = await db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT ca.*, c.full_name AS customer_name, c.farmer_code
         FROM customer_advances ca
         JOIN customers c ON c.id = ca.customer_id
         WHERE ca.organization_id = $1 AND ca.idempotency_key = $2
         LIMIT 1;`,
        [organizationId, idempotencyKey]
      );
      if (existing.rows.length > 0) {
        return mapAdvanceRow(existing.rows[0]);
      }

      const customer = await this.resolveCustomerInTenant(tx, organizationId, input.customerId);
      const centerId = input.centerId || customer.primary_center_id || actor.centerId;
      if (!centerId) {
        throw new BadRequestError('Center ID could not be resolved for advance request.');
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

      // Note: Farmer tokens may only exist in global_customer_identities / customers, not tenant users.id FK
      const requesterUserId = actor.actorType === 'CUSTOMER' ? null : actor.userId;

      const ins = await tx.query(
        `INSERT INTO customer_advances (
          organization_id, customer_id, center_id, advance_number, advance_date,
          principal_amount, requested_amount, approved_amount, reason,
          recovery_type, installment_count, total_recovered_amount, outstanding_amount,
          status, requested_by, requested_at, idempotency_key, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $6, NULL, $7,
          $8, $9, 0.00, $6,
          'PENDING_APPROVAL', $10, NOW(), $11, NOW(), NOW()
        ) RETURNING *;`,
        [
          organizationId,
          customer.id,
          centerId,
          advanceNumber,
          advanceDate,
          requestedAmount,
          input.reason.trim(),
          input.recoveryType || 'MONTHLY_BILL_DEDUCTION',
          input.installmentCount ?? null,
          requesterUserId,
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
            actorType: actor.actorType || 'STAFF',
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
      disburseImmediately?: boolean;
      disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
      disbursementReference?: string | null;
      idempotencyKey?: string;
    }
  ): Promise<CustomerAdvanceDetailDTO> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const otherApprovers = await this.countOtherApprovers(organizationId, actor.userId);
    const isOwner = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'SUPER_ADMIN'].includes(
      String(actor.role || '').toUpperCase()
    );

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
      if (adv.requested_by && adv.requested_by === actor.userId && !isOwner && otherApprovers > 0) {
        throw new ForbiddenError(
          'Maker-checker rule: requester cannot self-approve this advance when another approver exists.'
        );
      }

      const approvedAmount = roundHalfUp(
        Number(input.approvedAmount ?? adv.requested_amount ?? adv.principal_amount),
        2
      );
      if (approvedAmount <= 0 || approvedAmount > Number(adv.requested_amount ?? adv.principal_amount) * 1.05) {
        throw new BadRequestError('Approved amount must be positive and within requested bounds.');
      }

      await tx.query(
        `UPDATE customer_advances
         SET status = 'APPROVED',
             principal_amount = $1,
             approved_amount = $1,
             outstanding_amount = $1,
             approved_by = $2,
             approved_at = NOW(),
             updated_at = NOW()
         WHERE id = $3;`,
        [approvedAmount, actor.userId, advanceId]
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
          JSON.stringify({ approvedAmount }),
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
        [actor.userId, rejectionReason.trim(), advanceId]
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
          JSON.stringify({ rejectionReason: rejectionReason.trim() }),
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

      // Idempotent replay if already disbursed with same transaction
      if (adv.status === 'ACTIVE' && adv.ledger_transaction_id) {
        return { replay: true };
      }
      if (adv.status !== 'APPROVED') {
        throw new BadRequestError(`Only APPROVED advances can be disbursed (current: ${adv.status}).`);
      }

      const existingTxn = await tx.query(
        `SELECT id FROM ledger_transactions WHERE idempotency_key = $1 AND organization_id = $2 LIMIT 1;`,
        [idempotencyKey, organizationId]
      );
      if (existingTxn.rows.length > 0) {
        return { replay: true };
      }

      const amount = roundHalfUp(Number(adv.approved_amount ?? adv.principal_amount), 2);
      const channel = input.disbursementChannel || 'CASH';
      const advanceDate = input.advanceDate || toDateOnly(adv.advance_date);

      // Lock customer ledger account
      const acctRes = await tx.query(
        `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [adv.customer_id, organizationId]
      );

      let ledgerAccountId: string;
      let prevBalance = 0;
      let newBalance = 0;

      if (acctRes.rows.length === 0) {
        newBalance = roundHalfUp(0 - amount, 2);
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
        prevBalance = Number(acctRes.rows[0].current_balance ?? 0);
        newBalance = roundHalfUp(prevBalance - amount, 2);
        await tx.query(
          `UPDATE customer_ledger_accounts
           SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
           WHERE id = $2;`,
          [newBalance, ledgerAccountId]
        );
      }

      const txnId = crypto.randomUUID();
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
             ledger_transaction_id = $6,
             updated_at = NOW()
         WHERE id = $7;`,
        [
          advanceDate,
          amount,
          actor.userId,
          channel,
          input.disbursementReference || null,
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
          JSON.stringify({ amount, prevBalance, newBalance, channel, ledgerTransactionId: txnId }),
        ]
      );

      return { replay: false, customerId: adv.customer_id, txnId, amount, newBalance };
    });

    if (!result.replay) {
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
    const existingRec = await tx.query(
      `SELECT * FROM customer_advance_recoveries WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
      [organizationId, input.idempotencyKey]
    );
    if (existingRec.rows.length > 0) {
      const advRow = await tx.query(`SELECT * FROM customer_advances WHERE id = $1 LIMIT 1;`, [advanceId]);
      return {
        recovery: mapRecoveryRow(existingRec.rows[0]),
        advance: mapAdvanceRow(advRow.rows[0]),
        isReplay: true,
      };
    }

    const advRes = await tx.query(
      `SELECT * FROM customer_advances WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
      [advanceId, organizationId]
    );
    if (advRes.rows.length === 0) {
      throw new NotFoundError('Advance not found.', 'ADVANCE_NOT_FOUND');
    }
    const adv = advRes.rows[0];
    if (adv.status !== 'ACTIVE') {
      throw new BadRequestError(`Only ACTIVE advances can be recovered (current status: ${adv.status}).`);
    }

    const outstanding = roundHalfUp(Number(adv.outstanding_amount || 0), 2);
    const recoverAmount = roundHalfUp(Number(input.amount), 2);
    if (recoverAmount <= 0) {
      throw new BadRequestError('Recovery amount must be strictly positive.');
    }
    if (recoverAmount > outstanding) {
      throw new ConflictError(
        `Over-recovery blocked: attempted ₹${recoverAmount.toFixed(2)} exceeds remaining advance balance ₹${outstanding.toFixed(2)}.`,
        'OVER_RECOVERY_BLOCKED'
      );
    }

    const newRecoveredTotal = roundHalfUp(Number(adv.total_recovered_amount || 0) + recoverAmount, 2);
    const newOutstanding = roundHalfUp(outstanding - recoverAmount, 2);
    const newStatus = newOutstanding <= 0 ? 'FULLY_RECOVERED' : 'ACTIVE';

    let ledgerTxnId: string | null = null;
    let cashLedgerEntryId: string | null = null;

    // Direct cash/online repayments credit the farmer ledger (restoring balance previously debited at disbursement)
    // AND record cash/bank inflow. Bill deduction / ledger offset only amortizes advance tracker without double-debiting ledger.
    if (input.recoveryMode === 'MANUAL_CASH' || input.recoveryMode === 'MANUAL_ONLINE') {
      const acctRes = await tx.query(
        `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [adv.customer_id, organizationId]
      );
      let accountId: string;
      let prevBal = 0;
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
        prevBal = Number(acctRes.rows[0].current_balance || 0);
        nextBal = roundHalfUp(prevBal + recoverAmount, 2);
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

      const channel = input.recoveryMode === 'MANUAL_CASH' ? 'CASH' : 'ONLINE';
      const cashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, payment_reference,
          description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, CURRENT_DATE, 'ADVANCE_RECOVERY_RECEIPT', $3, 'INFLOW',
          $4, 'ADVANCE_RECOVERY', $5, $6,
          $7, $8, $9, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          adv.center_id,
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
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction((tx) =>
      this.recoverAdvanceInTransaction(tx, organizationId, advanceId, actor, input)
    );
  }
}

export const advanceService = new AdvanceService();

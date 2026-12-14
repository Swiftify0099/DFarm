import crypto from 'node:crypto';
import {
  BulkBuyerType,
  BulkDispatchStatus,
  BulkMilkBuyerDTO,
  BulkMilkDispatchDTO,
  MilkCategory,
  RetailMilkPaymentMode,
  RetailMilkSaleDTO,
  SessionType,
} from '@dfarm/shared-types';
import { roundHalfUp } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { dairyMilkSaleService } from './DairyMilkSaleService.js';
import {
  BadRequestError,
  ConflictError,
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

function mapRetailSaleRow(r: any): RetailMilkSaleDTO {
  return {
    id: r.id,
    saleCode: r.sale_code,
    organizationId: r.organization_id,
    centerId: r.center_id,
    centerName: r.center_name ?? null,
    saleMode: 'RETAIL_POS',
    customerId: r.customer_id ?? null,
    buyerName: r.buyer_name || 'Walk-in Customer',
    buyerPhone: r.buyer_phone ?? null,
    milkCategory: r.milk_category as MilkCategory,
    quantityLiters: Number(r.quantity_liters),
    returnedQuantityLiters: Number(r.returned_quantity_liters ?? 0),
    fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
    snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
    clrDensity: r.clr_density != null ? Number(r.clr_density) : null,
    ratePerLiter: Number(r.rate_per_liter),
    grossAmount: Number(r.gross_amount),
    returnedAmount: Number(r.returned_amount ?? 0),
    netAmount: Number(r.net_amount),
    paymentMode: r.payment_mode as RetailMilkPaymentMode,
    paymentStatus: r.payment_status,
    paymentReference: r.payment_reference ?? null,
    businessDate: toDateOnly(r.business_date),
    shiftType: (r.shift_type || 'MORNING') as SessionType,
    ledgerTransactionId: r.ledger_transaction_id ?? null,
    cashLedgerEntryId: r.cash_ledger_entry_id ?? null,
    status: r.status || 'COMPLETED',
    notes: r.notes ?? null,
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
    isActive: Boolean(r.is_active),
    createdAt: toIso(r.created_at),
  };
}

function mapDispatchRow(r: any): BulkMilkDispatchDTO {
  const netReceivable = Number(r.net_receivable_amount ?? 0);
  const settled = Number(r.settled_amount ?? 0);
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
    ratePerLiter: Number(r.rate_per_liter),
    grossDispatchValue: Number(r.gross_dispatch_value),
    acceptedValue: Number(r.accepted_value ?? 0),
    deductionAdjustmentAmount: Number(r.deduction_adjustment_amount ?? 0),
    netReceivableAmount: netReceivable,
    settledAmount: settled,
    outstandingReceivableAmount: roundHalfUp(Math.max(0, netReceivable - settled), 2),
    tankerNumber: r.tanker_number ?? null,
    driverName: r.driver_name ?? null,
    driverPhone: r.driver_phone ?? null,
    sealNumber: r.seal_number ?? null,
    sourceProcurementLiters: r.source_procurement_liters != null ? Number(r.source_procurement_liters) : null,
    status: (r.status || 'DISPATCHED') as BulkDispatchStatus,
    paymentStatus: r.payment_status || 'UNPAID',
    invoiceNumber: r.invoice_number ?? null,
    notes: r.notes ?? null,
    createdAt: toIso(r.created_at),
  };
}

export class RetailAndBulkMilkSalesService {
  private async resolveDefaultCenterId(organizationId: string, provided?: string | null): Promise<string> {
    if (provided) return provided;
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `SELECT id FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
      [organizationId]
    );
    if (res.rows.length === 0) {
      throw new BadRequestError('No active collection center found for dairy.');
    }
    return res.rows[0].id;
  }

  public async listRetailSales(
    organizationId: string,
    filters: { centerId?: string; businessDate?: string; paymentMode?: string; customerId?: string; limit?: number }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['rms.organization_id = $1'];
    if (filters.centerId) {
      params.push(filters.centerId);
      where.push(`rms.center_id = $${params.length}`);
    }
    if (filters.businessDate) {
      params.push(filters.businessDate.slice(0, 10));
      where.push(`rms.business_date = $${params.length}`);
    }
    if (filters.paymentMode) {
      params.push(filters.paymentMode.toUpperCase());
      where.push(`rms.payment_mode = $${params.length}`);
    }
    if (filters.customerId) {
      params.push(filters.customerId);
      where.push(`rms.customer_id = $${params.length}`);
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
    return res.rows.map(mapRetailSaleRow);
  }

  public async createRetailSale(
    organizationId: string,
    actor: { userId: string; centerId?: string | null },
    input: {
      idempotencyKey: string;
      centerId?: string;
      customerId?: string | null;
      buyerName?: string;
      buyerPhone?: string | null;
      milkCategory: 'COW' | 'BUFFALO';
      quantityLiters: number;
      fatPercentage?: number | null;
      snfPercentage?: number | null;
      clrDensity?: number | null;
      ratePerLiter?: number;
      paymentMode: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CREDIT_LEDGER';
      paymentReference?: string | null;
      businessDate?: string;
      shift?: 'MORNING' | 'EVENING';
      notes?: string | null;
    }
  ): Promise<{ sale: RetailMilkSaleDTO; isReplay: boolean }> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const centerId = await this.resolveDefaultCenterId(organizationId, input.centerId || actor.centerId);

    // Resolve rate dynamically from active rate configs if not passed
    let effectiveRate = input.ratePerLiter ? roundHalfUp(Number(input.ratePerLiter), 2) : 0;
    if (!effectiveRate) {
      const rates = await dairyMilkSaleService.getActiveSalesRates(organizationId, centerId);
      const match = rates.find((r) => r.milkCategory === input.milkCategory);
      if (!match) {
        throw new BadRequestError(
          `No active sales rate configured for ${input.milkCategory} milk and no ratePerLiter supplied.`
        );
      }
      effectiveRate = match.ratePerLiter;
    }

    const outcome = await db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT * FROM retail_milk_sales WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        return { sale: mapRetailSaleRow(existing.rows[0]), isReplay: true };
      }

      let customerRow: any = null;
      if (input.customerId) {
        const custRes = await tx.query(
          `SELECT id, full_name, normalized_mobile_number AS phone_number, status, is_deleted
           FROM customers
           WHERE (id = $1 OR global_customer_id = $1) AND organization_id = $2 LIMIT 1;`,
          [input.customerId, organizationId]
        );
        if (custRes.rows.length === 0) {
          throw new NotFoundError('Selected customer not found in this dairy.', 'CUSTOMER_NOT_FOUND');
        }
        customerRow = custRes.rows[0];
        if (customerRow.is_deleted || customerRow.status !== 'ACTIVE') {
          throw new BadRequestError('Customer must be ACTIVE for milk sales.');
        }
      }

      if (input.paymentMode === 'CREDIT_LEDGER' && !customerRow) {
        throw new BadRequestError('CREDIT_LEDGER retail sales require a registered active farmer/customerId.');
      }

      const qty = roundHalfUp(Number(input.quantityLiters), 3);
      const grossAmount = roundHalfUp(qty * effectiveRate, 2);
      const businessDate = input.businessDate || new Date().toISOString().slice(0, 10);
      const shiftType = input.shift || (new Date().getHours() < 13 ? 'MORNING' : 'EVENING');
      const buyerName = input.buyerName?.trim() || customerRow?.full_name || 'Walk-in Customer';
      const buyerPhone = input.buyerPhone?.trim() || customerRow?.phone_number || null;
      const saleCode = `RMS-${businessDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      let ledgerTransactionId: string | null = null;
      let cashLedgerEntryId: string | null = null;
      let paymentStatus: 'PAID' | 'CREDIT_DUE' = 'PAID';

      if (input.paymentMode === 'CREDIT_LEDGER') {
        paymentStatus = 'CREDIT_DUE';
        const acctRes = await tx.query(
          `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
          [customerRow.id, organizationId]
        );
        let acctId: string;
        let nextBal: number;
        if (acctRes.rows.length === 0) {
          nextBal = roundHalfUp(0 - grossAmount, 2);
          const insAcct = await tx.query(
            `INSERT INTO customer_ledger_accounts (
              customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW()) RETURNING id;`,
            [customerRow.id, organizationId, nextBal]
          );
          acctId = insAcct.rows[0].id;
        } else {
          acctId = acctRes.rows[0].id;
          nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) - grossAmount, 2);
          await tx.query(
            `UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2;`,
            [nextBal, acctId]
          );
        }

        ledgerTransactionId = crypto.randomUUID();
        const saleUuidPlaceholder = crypto.randomUUID();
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
            ledgerTransactionId,
            organizationId,
            centerId,
            customerRow.id,
            grossAmount,
            nextBal,
            saleUuidPlaceholder,
            `Retail ${input.milkCategory} milk sale ${saleCode} (${qty} L @ ₹${effectiveRate}/L)`,
            `LEDGER-RMS-${input.idempotencyKey}`,
            actor.userId,
          ]
        );
        await tx.query(
          `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                  ($1, $4, 'CASH_BANK', 'CREDIT', $3);`,
          [ledgerTransactionId, acctId, grossAmount, centerId]
        );
      } else {
        // CASH, ONLINE, BANK_TRANSFER -> Cash/Bank inflow (never simultaneously debits customer ledger)
        const cashRes = await tx.query(
          `INSERT INTO dairy_cash_bank_entries (
            organization_id, center_id, entry_date, entry_type, payment_channel, direction,
            amount, reference_entity, payment_reference, counterparty_name,
            description, idempotency_key, actor_id, occurred_at
          ) VALUES (
            $1, $2, $3, 'RETAIL_MILK_SALE_RECEIPT', $4, 'INFLOW',
            $5, 'RETAIL_MILK_SALE', $6, $7,
            $8, $9, $10, NOW()
          ) RETURNING id;`,
          [
            organizationId,
            centerId,
            businessDate,
            input.paymentMode,
            grossAmount,
            input.paymentReference || null,
            buyerName,
            `Retail ${input.milkCategory} milk (${saleCode}): ${qty} L @ ₹${effectiveRate}/L`,
            `CASH-RMS-${input.idempotencyKey}`,
            actor.userId,
          ]
        );
        cashLedgerEntryId = cashRes.rows[0].id;
      }

      const saleRes = await tx.query(
        `INSERT INTO retail_milk_sales (
          sale_code, organization_id, center_id, customer_id, buyer_name, buyer_phone,
          milk_category, quantity_liters, returned_quantity_liters,
          fat_percentage, snf_percentage, clr_density,
          rate_per_liter, gross_amount, returned_amount, net_amount,
          payment_mode, payment_status, payment_reference,
          business_date, shift_type, ledger_transaction_id, cash_ledger_entry_id,
          status, idempotency_key, notes, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, 0.000,
          $9, $10, $11,
          $12, $13, 0.00, $13,
          $14, $15, $16,
          $17, $18, $19, $20,
          'COMPLETED', $21, $22, $23
        ) RETURNING *;`,
        [
          saleCode,
          organizationId,
          centerId,
          customerRow?.id || null,
          buyerName,
          buyerPhone,
          input.milkCategory,
          qty,
          input.fatPercentage ?? null,
          input.snfPercentage ?? null,
          input.clrDensity ?? null,
          effectiveRate,
          grossAmount,
          input.paymentMode,
          paymentStatus,
          input.paymentReference || null,
          businessDate,
          shiftType,
          ledgerTransactionId,
          cashLedgerEntryId,
          input.idempotencyKey,
          input.notes || null,
          actor.userId,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'RETAIL_MILK_SALE_RECORDED', 'RETAIL_MILK_SALE', $4, $5::jsonb);`,
        [
          organizationId,
          centerId,
          actor.userId,
          saleRes.rows[0].id,
          JSON.stringify({
            saleCode,
            milkCategory: input.milkCategory,
            qty,
            ratePerLiter: effectiveRate,
            grossAmount,
            paymentMode: input.paymentMode,
          }),
        ]
      );

      return { sale: mapRetailSaleRow(saleRes.rows[0]), isReplay: false };
    });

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

  public async returnRetailSale(
    organizationId: string,
    saleId: string,
    actor: { userId: string },
    input: {
      returnQuantityLiters: number;
      reason: string;
      refundMode: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'LEDGER_CREDIT';
      idempotencyKey: string;
    }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const existingRet = await tx.query(
        `SELECT * FROM retail_milk_sale_returns WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existingRet.rows.length > 0) {
        const sRow = await tx.query(`SELECT * FROM retail_milk_sales WHERE id = $1 LIMIT 1;`, [saleId]);
        return { sale: mapRetailSaleRow(sRow.rows[0]), returnRecord: existingRet.rows[0], isReplay: true };
      }

      const saleRes = await tx.query(
        `SELECT * FROM retail_milk_sales WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [saleId, organizationId]
      );
      if (saleRes.rows.length === 0) {
        throw new NotFoundError('Retail milk sale not found.', 'RETAIL_SALE_NOT_FOUND');
      }
      const sale = saleRes.rows[0];
      const remainingQty = roundHalfUp(Number(sale.quantity_liters) - Number(sale.returned_quantity_liters || 0), 3);
      const returnQty = roundHalfUp(Number(input.returnQuantityLiters), 3);
      if (returnQty <= 0 || returnQty > remainingQty) {
        throw new BadRequestError(`Return quantity (${returnQty}) exceeds returnable quantity (${remainingQty} L).`);
      }

      const refundAmount = roundHalfUp(returnQty * Number(sale.rate_per_liter), 2);
      const totalReturnedQty = roundHalfUp(Number(sale.returned_quantity_liters || 0) + returnQty, 3);
      const totalReturnedAmt = roundHalfUp(Number(sale.returned_amount || 0) + refundAmount, 2);
      const netAmount = roundHalfUp(Math.max(0, Number(sale.gross_amount) - totalReturnedAmt), 2);
      const newStatus = totalReturnedQty >= Number(sale.quantity_liters) ? 'RETURNED' : 'PARTIALLY_RETURNED';

      let ledgerTxnId: string | null = null;
      let cashEntryId: string | null = null;

      if (input.refundMode === 'LEDGER_CREDIT') {
        if (!sale.customer_id) {
          throw new BadRequestError('LEDGER_CREDIT refund requires a linked customer on the sale.');
        }
        const acctRes = await tx.query(
          `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
          [sale.customer_id, organizationId]
        );
        const acctId = acctRes.rows[0]?.id;
        if (!acctId) {
          throw new ConflictError('Customer ledger account not found for refund credit.');
        }
        const nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) + refundAmount, 2);
        await tx.query(
          `UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`,
          [nextBal, acctId]
        );
        ledgerTxnId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'RETAIL_MILK_RETURN_CREDIT',
            'CREDIT', $5, $6, 'RETAIL_MILK_SALE', $7,
            $8, $9, $10, NOW()
          );`,
          [
            ledgerTxnId,
            organizationId,
            sale.center_id,
            sale.customer_id,
            refundAmount,
            nextBal,
            saleId,
            `Milk return ${sale.sale_code}: ${returnQty} L (${input.reason})`,
            `LEDGER-RET-${input.idempotencyKey}`,
            actor.userId,
          ]
        );
      } else {
        const cashRes = await tx.query(
          `INSERT INTO dairy_cash_bank_entries (
            organization_id, center_id, entry_date, entry_type, payment_channel, direction,
            amount, reference_entity, reference_id, counterparty_name,
            description, idempotency_key, actor_id, occurred_at
          ) VALUES (
            $1, $2, CURRENT_DATE, 'RETAIL_MILK_REFUND', $3, 'OUTFLOW',
            $4, 'RETAIL_MILK_SALE', $5, $6,
            $7, $8, $9, NOW()
          ) RETURNING id;`,
          [
            organizationId,
            sale.center_id,
            input.refundMode,
            refundAmount,
            saleId,
            sale.buyer_name,
            `Milk return refund ${sale.sale_code}: ${input.reason}`,
            `CASH-RET-${input.idempotencyKey}`,
            actor.userId,
          ]
        );
        cashEntryId = cashRes.rows[0].id;
      }

      const retRes = await tx.query(
        `INSERT INTO retail_milk_sale_returns (
          sale_id, organization_id, center_id, return_quantity_liters,
          refund_amount, refund_mode, reason, ledger_transaction_id,
          cash_ledger_entry_id, idempotency_key, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *;`,
        [
          saleId,
          organizationId,
          sale.center_id,
          returnQty,
          refundAmount,
          input.refundMode,
          input.reason,
          ledgerTxnId,
          cashEntryId,
          input.idempotencyKey,
          actor.userId,
        ]
      );

      const upd = await tx.query(
        `UPDATE retail_milk_sales
         SET returned_quantity_liters = $1,
             returned_amount = $2,
             net_amount = $3,
             status = $4,
             payment_status = CASE WHEN $4 = 'RETURNED' THEN 'RETURNED' ELSE payment_status END,
             updated_at = NOW()
         WHERE id = $5 RETURNING *;`,
        [totalReturnedQty, totalReturnedAmt, netAmount, newStatus, saleId]
      );

      return { sale: mapRetailSaleRow(upd.rows[0]), returnRecord: retRes.rows[0], isReplay: false };
    });
  }

  public async listBulkBuyers(organizationId: string): Promise<BulkMilkBuyerDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await db.query(
      `SELECT * FROM bulk_milk_buyers WHERE organization_id = $1 ORDER BY name ASC;`,
      [organizationId]
    );
    return res.rows.map(mapBuyerRow);
  }

  public async createBulkBuyer(
    organizationId: string,
    actorId: string,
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
    }
  ): Promise<BulkMilkBuyerDTO> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const code =
      input.buyerCode?.trim().toUpperCase() ||
      `BUY-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const res = await db.query(
      `INSERT INTO bulk_milk_buyers (
        organization_id, buyer_code, name, buyer_type, contact_person,
        phone_number, email, address, gst_number, default_cow_rate, default_buffalo_rate, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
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
        actorId,
      ]
    );
    return mapBuyerRow(res.rows[0]);
  }

  public async listBulkDispatches(
    organizationId: string,
    filters: { buyerId?: string; status?: string; fromDate?: string; toDate?: string; limit?: number }
  ): Promise<BulkMilkDispatchDTO[]> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const params: any[] = [organizationId];
    const where: string[] = ['bmd.organization_id = $1'];
    if (filters.buyerId) {
      params.push(filters.buyerId);
      where.push(`bmd.buyer_id = $${params.length}`);
    }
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
    return res.rows.map(mapDispatchRow);
  }

  public async getBulkDispatchDetail(organizationId: string, dispatchId: string) {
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
    const settlements = await db.query(
      `SELECT * FROM bulk_dispatch_settlements
       WHERE dispatch_id = $1 AND organization_id = $2
       ORDER BY settlement_date DESC, created_at DESC;`,
      [dispatchId, organizationId]
    );
    return {
      dispatch: mapDispatchRow(res.rows[0]),
      buyer: {
        id: res.rows[0].buyer_id,
        name: res.rows[0].buyer_name,
        buyerCode: res.rows[0].buyer_code,
        buyerType: res.rows[0].buyer_type,
        address: res.rows[0].buyer_address,
        gstNumber: res.rows[0].buyer_gst,
      },
      settlements: settlements.rows,
    };
  }

  public async createBulkDispatch(
    organizationId: string,
    actor: { userId: string; centerId?: string | null },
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
      ratePerLiter: number;
      tankerNumber?: string | null;
      driverName?: string | null;
      driverPhone?: string | null;
      sealNumber?: string | null;
      notes?: string | null;
    }
  ): Promise<{ dispatch: BulkMilkDispatchDTO; isReplay: boolean }> {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const centerId = await this.resolveDefaultCenterId(organizationId, input.centerId || actor.centerId);

    return db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        return { dispatch: mapDispatchRow(existing.rows[0]), isReplay: true };
      }

      const buyerRes = await tx.query(
        `SELECT * FROM bulk_milk_buyers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [input.buyerId, organizationId]
      );
      if (buyerRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk buyer not found in this dairy.', 'BULK_BUYER_NOT_FOUND');
      }
      const buyer = buyerRes.rows[0];

      const dispatchDate = input.dispatchDate || new Date().toISOString().slice(0, 10);
      const qty = roundHalfUp(Number(input.dispatchedQuantityLiters), 3);
      const rate = roundHalfUp(Number(input.ratePerLiter), 2);
      const grossValue = roundHalfUp(qty * rate, 2);

      // Reconcile source procurement volume collected on dispatchDate at this center
      const srcRes = await tx.query(
        `SELECT COALESCE(SUM(net_weight), 0) AS procured_liters
         FROM milk_collections
         WHERE center_id = $1
           AND business_date = $2::date
           AND COALESCE(transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED');`,
        [centerId, dispatchDate]
      );
      const sourceProcurementLiters = roundHalfUp(Number(srcRes.rows[0]?.procured_liters || 0), 3);

      const challanNumber = `CHLN-${dispatchDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const invoiceNumber = `BINV-${dispatchDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const ins = await tx.query(
        `INSERT INTO bulk_milk_dispatches (
          challan_number, invoice_number, organization_id, center_id, buyer_id,
          dispatch_date, dispatch_time, shift_type, milk_category,
          dispatched_quantity_liters, accepted_quantity_liters, rejected_quantity_liters, shortage_liters,
          fat_percentage, snf_percentage, clr_density, rate_per_liter,
          gross_dispatch_value, accepted_value, deduction_adjustment_amount, net_receivable_amount,
          settled_amount, source_procurement_liters, tanker_number, driver_name, driver_phone,
          seal_number, status, payment_status, notes, idempotency_key, created_by
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10, NULL, 0.000, 0.000,
          $11, $12, $13, $14,
          $15, $15, 0.00, $15,
          0.00, $16, $17, $18, $19,
          $20, 'DISPATCHED', 'UNPAID', $21, $22, $23
        ) RETURNING *;`,
        [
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
          rate,
          grossValue,
          sourceProcurementLiters,
          input.tankerNumber || null,
          input.driverName || null,
          input.driverPhone || null,
          input.sealNumber || null,
          input.notes || null,
          input.idempotencyKey,
          actor.userId,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_MILK_DISPATCH_CREATED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          centerId,
          actor.userId,
          ins.rows[0].id,
          JSON.stringify({ challanNumber, buyerName: buyer.name, qty, rate, grossValue }),
        ]
      );

      const row = ins.rows[0];
      row.buyer_name = buyer.name;
      row.buyer_type = buyer.buyer_type;
      return { dispatch: mapDispatchRow(row), isReplay: false };
    });
  }

  public async recordBulkDispatchAcceptance(
    organizationId: string,
    dispatchId: string,
    actorId: string,
    input: {
      acceptedQuantityLiters: number;
      rejectedQuantityLiters: number;
      deductionAdjustmentAmount: number;
      acceptedFatPercentage?: number | null;
      acceptedSnfPercentage?: number | null;
      rejectionNotes?: string | null;
    }
  ): Promise<BulkMilkDispatchDTO> {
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
      if (['CANCELLED', 'SETTLED'].includes(d.status)) {
        throw new BadRequestError(`Cannot record acceptance when dispatch status is ${d.status}.`);
      }

      const dispatched = Number(d.dispatched_quantity_liters);
      const accepted = roundHalfUp(Number(input.acceptedQuantityLiters), 3);
      const rejected = roundHalfUp(Number(input.rejectedQuantityLiters || 0), 3);
      if (accepted + rejected > dispatched + 0.001) {
        throw new BadRequestError(
          `Accepted (${accepted} L) + Rejected (${rejected} L) cannot exceed dispatched quantity (${dispatched} L).`
        );
      }
      const shortage = roundHalfUp(Math.max(0, dispatched - accepted - rejected), 3);
      const rate = Number(d.rate_per_liter);
      const acceptedValue = roundHalfUp(accepted * rate, 2);
      const deduction = roundHalfUp(Number(input.deductionAdjustmentAmount || 0), 2);
      const netReceivable = roundHalfUp(Math.max(0, acceptedValue - deduction), 2);
      const settled = Number(d.settled_amount || 0);

      let nextStatus: BulkDispatchStatus = BulkDispatchStatus.ACCEPTED;
      if (accepted <= 0) {
        nextStatus = BulkDispatchStatus.REJECTED;
      } else if (rejected > 0 || shortage > 0.001 || accepted < dispatched) {
        nextStatus = BulkDispatchStatus.PARTIALLY_ACCEPTED;
      }
      if (netReceivable > 0 && settled >= netReceivable) {
        nextStatus = BulkDispatchStatus.SETTLED;
      }
      const payStatus =
        settled >= netReceivable && netReceivable > 0 ? 'SETTLED' : settled > 0 ? 'PARTIALLY_PAID' : 'UNPAID';

      const upd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET accepted_quantity_liters = $1,
             rejected_quantity_liters = $2,
             shortage_liters = $3,
             accepted_fat_percentage = $4,
             accepted_snf_percentage = $5,
             accepted_value = $6,
             deduction_adjustment_amount = $7,
             net_receivable_amount = $8,
             status = $9,
             payment_status = $10,
             rejection_notes = $11,
             received_by = $12,
             received_at = NOW(),
             updated_at = NOW()
         WHERE id = $13
         RETURNING *;`,
        [
          accepted,
          rejected,
          shortage,
          input.acceptedFatPercentage ?? null,
          input.acceptedSnfPercentage ?? null,
          acceptedValue,
          deduction,
          netReceivable,
          nextStatus,
          payStatus,
          input.rejectionNotes || null,
          actorId,
          dispatchId,
        ]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_MILK_DISPATCH_ACCEPTED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          d.center_id,
          actorId,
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
    actorId: string,
    input: {
      amount: number;
      paymentChannel: 'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CHEQUE' | 'UPI';
      paymentReference: string;
      settlementDate?: string;
      notes?: string | null;
      idempotencyKey: string;
    }
  ) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    return db.withTransaction(async (tx) => {
      const existing = await tx.query(
        `SELECT * FROM bulk_dispatch_settlements WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [organizationId, input.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        const dRes = await tx.query(`SELECT * FROM bulk_milk_dispatches WHERE id = $1 LIMIT 1;`, [dispatchId]);
        return { dispatch: mapDispatchRow(dRes.rows[0]), settlement: existing.rows[0], isReplay: true };
      }

      const dRes = await tx.query(
        `SELECT * FROM bulk_milk_dispatches WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`,
        [dispatchId, organizationId]
      );
      if (dRes.rows.length === 0) {
        throw new NotFoundError('Bulk milk dispatch not found.', 'BULK_DISPATCH_NOT_FOUND');
      }
      const d = dRes.rows[0];
      if (['CANCELLED', 'REJECTED'].includes(d.status)) {
        throw new BadRequestError(`Cannot settle dispatch with status ${d.status}.`);
      }

      const netReceivable = Number(d.net_receivable_amount || 0);
      const alreadySettled = Number(d.settled_amount || 0);
      const remaining = roundHalfUp(Math.max(0, netReceivable - alreadySettled), 2);
      const amount = roundHalfUp(Number(input.amount), 2);
      if (amount <= 0) {
        throw new BadRequestError('Settlement amount must be positive.');
      }
      if (amount > remaining + 0.01) {
        throw new ConflictError(
          `Over-settlement blocked: ₹${amount.toFixed(2)} exceeds remaining receivable ₹${remaining.toFixed(2)}.`,
          'OVER_SETTLEMENT_BLOCKED'
        );
      }

      const settlementDate = input.settlementDate || new Date().toISOString().slice(0, 10);
      const cashRes = await tx.query(
        `INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, reference_entity, reference_id, payment_reference,
          description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3, 'BULK_DISPATCH_SETTLEMENT', $4, 'INFLOW',
          $5, 'BULK_MILK_DISPATCH', $6, $7,
          $8, $9, $10, NOW()
        ) RETURNING id;`,
        [
          organizationId,
          d.center_id,
          settlementDate,
          input.paymentChannel,
          amount,
          dispatchId,
          input.paymentReference,
          `Bulk dispatch settlement (${d.challan_number})`,
          `CASH-BDS-${input.idempotencyKey}`,
          actorId,
        ]
      );

      const sIns = await tx.query(
        `INSERT INTO bulk_dispatch_settlements (
          dispatch_id, organization_id, buyer_id, amount, payment_channel,
          payment_reference, settlement_date, cash_ledger_entry_id,
          idempotency_key, notes, recorded_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *;`,
        [
          dispatchId,
          organizationId,
          d.buyer_id,
          amount,
          input.paymentChannel,
          input.paymentReference,
          settlementDate,
          cashRes.rows[0].id,
          input.idempotencyKey,
          input.notes || null,
          actorId,
        ]
      );

      const newSettled = roundHalfUp(alreadySettled + amount, 2);
      const payStatus = newSettled >= netReceivable ? 'SETTLED' : 'PARTIALLY_PAID';
      const nextStatus = newSettled >= netReceivable && d.status !== 'DISPATCHED' ? 'SETTLED' : d.status;

      const dUpd = await tx.query(
        `UPDATE bulk_milk_dispatches
         SET settled_amount = $1, payment_status = $2, status = $3, updated_at = NOW()
         WHERE id = $4 RETURNING *;`,
        [newSettled, payStatus, nextStatus, dispatchId]
      );

      await tx.query(
        `INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'BULK_DISPATCH_SETTLED', 'BULK_MILK_DISPATCH', $4, $5::jsonb);`,
        [
          organizationId,
          d.center_id,
          actorId,
          dispatchId,
          JSON.stringify({ amount, newSettled, paymentChannel: input.paymentChannel, paymentReference: input.paymentReference }),
        ]
      );

      return { dispatch: mapDispatchRow(dUpd.rows[0]), settlement: sIns.rows[0], isReplay: false };
    });
  }
}

export const retailAndBulkMilkSalesService = new RetailAndBulkMilkSalesService();

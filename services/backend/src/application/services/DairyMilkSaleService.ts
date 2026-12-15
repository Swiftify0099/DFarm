import crypto from 'node:crypto';
import {
  DairyMilkSaleDTO,
  DairySalesRateConfigDTO,
  roundHalfUp,
} from '@dfarm/shared-types';
import { normalizeRfidUid } from '@dfarm/shared-validation';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { DomainError, DomainValidationError, ForbiddenError } from '../../domain/errors/index.js';
import { resolveDairyTimezone, getAuthoritativeServerTimeContext } from './DairyTimeService.js';

function mapSalesRateRow(row: any, orgId: string): DairySalesRateConfigDTO {
  return {
    id: row.id,
    organizationId: row.organization_id || orgId,
    centerId: row.center_id || null,
    milkCategory: row.milk_category as 'COW' | 'BUFFALO' | 'MIXED',
    ratePerLiter: Number(row.rate_per_liter),
    pricingMode: row.pricing_mode || 'FLAT_PER_LITER',
    fatFactor: Number(row.fat_factor || 0),
    snfFactor: Number(row.snf_factor || 0),
    effectiveFrom: row.effective_from?.toISOString?.() || String(row.effective_from || ''),
    effectiveTo: row.effective_to?.toISOString?.() || null,
    versionNumber: Number(row.version_number || 1),
    isActive: Boolean(row.is_active),
  };
}

function mapDairySaleRow(row: any, orgId: string): DairyMilkSaleDTO {
  return {
    id: row.id,
    saleCode: row.sale_code,
    organizationId: row.organization_id || orgId,
    centerId: row.center_id,
    sessionId: row.session_id || null,
    rfidCardId: row.rfid_card_id,
    cardUid: row.card_uid,
    holderName: row.holder_name || null,
    issuedLabel: row.issued_label || null,
    linkedCustomerId: row.linked_customer_id || null,
    milkCategory: row.milk_category as 'COW' | 'BUFFALO',
    quantityLiters: Number(row.quantity_liters),
    fatPercentage: row.fat_percentage !== null && row.fat_percentage !== undefined ? Number(row.fat_percentage) : null,
    snfPercentage: row.snf_percentage !== null && row.snf_percentage !== undefined ? Number(row.snf_percentage) : null,
    clrDensity: row.clr_density !== null && row.clr_density !== undefined ? Number(row.clr_density) : null,
    appliedRatePerLiter: Number(row.applied_rate_per_liter),
    totalAmount: Number(row.total_amount),
    salesRateConfigId: row.sales_rate_config_id || null,
    businessDate: row.business_date instanceof Date ? row.business_date.toISOString().slice(0, 10) : String(row.business_date).slice(0, 10),
    shift: row.shift_type,
    weightSource: row.weight_source || 'MANUAL',
    fatSource: row.fat_source || 'MANUAL',
    snfSource: row.snf_source || 'MANUAL',
    clrSource: row.clr_source || 'MANUAL',
    deviceId: row.device_id || 'KIOSK_MAIN',
    operatorName: row.operator_name || 'Operator',
    deviceCapturedAt: row.device_captured_at?.toISOString?.() || String(row.device_captured_at || ''),
    serverReceivedAt: row.server_received_at?.toISOString?.() || String(row.server_received_at || ''),
    syncedAt: row.synced_at?.toISOString?.() || String(row.synced_at || ''),
    clientSaleUuid: row.client_sale_uuid || undefined,
    idempotencyKey: row.idempotency_key,
    transactionStatus: row.transaction_status || 'COMPLETED',
  };
}

export class DairyMilkSaleService {
  public async getActiveSalesRates(
    organizationId: string,
    centerId?: string | null
  ): Promise<DairySalesRateConfigDTO[]> {
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const categories: ('COW' | 'BUFFALO' | 'MIXED')[] = ['COW', 'BUFFALO', 'MIXED'];
    const resolved: DairySalesRateConfigDTO[] = [];

    for (const cat of categories) {
      if (centerId) {
        const cRes = await tenantDb.query(
          `SELECT * FROM dairy_sales_rate_configs
           WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 AND is_active = TRUE
             AND (effective_to IS NULL OR effective_to >= NOW())
           ORDER BY version_number DESC, effective_from DESC
           LIMIT 1;`,
          [organizationId, cat, centerId]
        );
        if (cRes.rows.length > 0) {
          resolved.push(mapSalesRateRow(cRes.rows[0], organizationId));
          continue;
        }
      }

      const oRes = await tenantDb.query(
        `SELECT * FROM dairy_sales_rate_configs
         WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL AND is_active = TRUE
           AND (effective_to IS NULL OR effective_to >= NOW())
         ORDER BY version_number DESC, effective_from DESC
         LIMIT 1;`,
        [organizationId, cat]
      );
      if (oRes.rows.length > 0) {
        resolved.push(mapSalesRateRow(oRes.rows[0], organizationId));
      }
    }

    return resolved;
  }

  public async listAllSalesRates(organizationId: string): Promise<DairySalesRateConfigDTO[]> {
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const res = await tenantDb.query(
      `SELECT * FROM dairy_sales_rate_configs
       WHERE organization_id = $1
       ORDER BY is_active DESC, milk_category ASC, version_number DESC, created_at DESC
       LIMIT 100;`,
      [organizationId]
    );
    return res.rows.map((r: any) => mapSalesRateRow(r, organizationId));
  }

  public async upsertSalesRate(params: {
    organizationId: string;
    centerId?: string | null;
    milkCategory: 'COW' | 'BUFFALO' | 'MIXED';
    ratePerLiter: number;
    pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA';
    fatFactor?: number;
    snfFactor?: number;
    effectiveFrom?: string;
    actorId?: string;
  }): Promise<DairySalesRateConfigDTO> {
    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const saved = await tenantDb.withTransaction(async (tx) => {
      if (params.centerId) {
        const cCheck = await tx.query(
          `SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.centerId, params.organizationId]
        );
        if (cCheck.rows.length === 0) {
          throw new DomainValidationError('Selected center does not belong to this dairy.');
        }
      }

      let validCreatedBy: string | null = null;
      if (params.actorId) {
        const uRes = await tx.query(
          `SELECT id FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.actorId, params.organizationId]
        );
        if (uRes.rows.length > 0) validCreatedBy = uRes.rows[0].id;
      }

      const centerFilter = params.centerId ? 'center_id = $3' : 'center_id IS NULL';
      const scopeParams = params.centerId
        ? [params.organizationId, params.milkCategory, params.centerId]
        : [params.organizationId, params.milkCategory];

      const verRes = await tx.query(
        `SELECT COALESCE(MAX(version_number), 0)::int AS max_ver
         FROM dairy_sales_rate_configs
         WHERE organization_id = $1 AND milk_category = $2 AND ${centerFilter};`,
        scopeParams
      );
      const nextVer = Number(verRes.rows[0]?.max_ver || 0) + 1;

      await tx.query(
        `UPDATE dairy_sales_rate_configs
         SET is_active = FALSE, effective_to = NOW()
         WHERE organization_id = $1 AND milk_category = $2 AND ${centerFilter} AND is_active = TRUE;`,
        scopeParams
      );

      const ins = await tx.query(
        `INSERT INTO dairy_sales_rate_configs (
           organization_id, center_id, milk_category, rate_per_liter, pricing_mode,
           fat_factor, snf_factor, effective_from, version_number, is_active, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()), $9, TRUE, $10
         ) RETURNING *;`,
        [
          params.organizationId,
          params.centerId || null,
          params.milkCategory,
          roundHalfUp(params.ratePerLiter, 2),
          params.pricingMode,
          params.fatFactor || 0,
          params.snfFactor || 0,
          params.effectiveFrom || null,
          nextVer,
          validCreatedBy,
        ]
      );
      return ins.rows[0];
    });

    return mapSalesRateRow(saved, params.organizationId);
  }

  public computeSaleRateAndTotal(params: {
    config: DairySalesRateConfigDTO;
    quantityLiters: number;
    fatPercentage?: number | null;
    snfPercentage?: number | null;
  }): { appliedRatePerLiter: number; totalAmount: number } {
    let rate = params.config.ratePerLiter;
    if (params.config.pricingMode === 'QUALITY_FORMULA') {
      const fatPart = (params.fatPercentage || 0) * (params.config.fatFactor || 0);
      const snfPart = (params.snfPercentage || 0) * (params.config.snfFactor || 0);
      rate = roundHalfUp(Math.max(1, params.config.ratePerLiter + fatPart + snfPart), 2);
    } else {
      rate = roundHalfUp(rate, 2);
    }
    const totalAmount = roundHalfUp(params.quantityLiters * rate, 2);
    return { appliedRatePerLiter: rate, totalAmount };
  }

  public async recordSale(params: {
    organizationId: string;
    centerId?: string;
    sessionId?: string | null;
    cardUid: string;
    milkCategory: 'COW' | 'BUFFALO';
    quantityLiters: number;
    fatPercentage?: number | null;
    snfPercentage?: number | null;
    clrDensity?: number | null;
    appliedRatePerLiter?: number;
    totalAmount?: number;
    businessDate?: string;
    shift?: 'MORNING' | 'EVENING';
    deviceCapturedAt?: string;
    deviceId?: string;
    weightSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
    fatSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
    snfSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
    clrSource?: 'MACHINE' | 'MANUAL' | 'DERIVED';
    rawScaleFrame?: string | null;
    rawAnalyzerFrame?: string | null;
    clientSaleUuid?: string;
    idempotencyKey: string;
    actorId?: string;
    actorName?: string;
  }): Promise<{ sale: DairyMilkSaleDTO; isIdempotentReplay: boolean }> {
    const orgId = params.organizationId;
    if (!orgId) {
      throw new DomainValidationError('organizationId is required for dairy milk sale.');
    }
    const normalizedUid = normalizeRfidUid(params.cardUid);
    const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);

    // 1. Fast idempotent replay check
    const existingRes = await tenantDb.query(
      `SELECT * FROM dairy_milk_sales WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
      [orgId, params.idempotencyKey]
    );
    if (existingRes.rows.length > 0) {
      return {
        sale: mapDairySaleRow(existingRes.rows[0], orgId),
        isIdempotentReplay: true,
      };
    }

    const tz = await resolveDairyTimezone(orgId);
    const serverClock = await getAuthoritativeServerTimeContext({ organizationId: orgId, centerId: params.centerId });
    const effectiveBusinessDate = params.businessDate || serverClock.businessDate;
    const effectiveShift = params.shift || serverClock.shift;
    if (!effectiveShift) {
      throw new DomainError(
        `Dairy milk sales are closed outside scheduled shift hours. ${serverClock.nextWindowLabel}.`,
        'SHIFT_CLOSED',
        409,
        {
          serverBusinessDate: serverClock.businessDate,
          nextShift: serverClock.nextShift,
          nextWindowLabel: serverClock.nextWindowLabel,
          nextWindowStartIso: serverClock.nextWindowStartIso,
        }
      );
    }
    const effectiveCenterId = params.centerId || (await (async () => {
      const cr = await tenantDb.query(
        `SELECT id FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
        [orgId]
      );
      return cr.rows[0]?.id as string | undefined;
    })());

    if (!effectiveCenterId) {
      throw new DomainValidationError('Valid active collection center is required to record dairy milk sale.');
    }

    // 2. Resolve Active Sales Rate strictly from dairy_sales_rate_configs (NEVER buy rate, NEVER hardcoded UI price)
    const activeRates = await this.getActiveSalesRates(orgId, effectiveCenterId);
    const matchingRateConfig = activeRates.find((r) => r.milkCategory === params.milkCategory);
    if (!matchingRateConfig) {
      throw new DomainError(
        `Dairy Milk Sales Rate is not configured for ${params.milkCategory}. Configure a Dairy Sales Rate before selling/debiting milk.`,
        'DAIRY_SALES_RATE_NOT_CONFIGURED',
        422
      );
    }

    const { appliedRatePerLiter, totalAmount } = this.computeSaleRateAndTotal({
      config: matchingRateConfig,
      quantityLiters: params.quantityLiters,
      fatPercentage: params.fatPercentage,
      snfPercentage: params.snfPercentage,
    });

    const saved = await tenantDb.withTransaction(async (tx) => {
      // Double-check replay inside lock scope
      const insideReplay = await tx.query(
        `SELECT * FROM dairy_milk_sales WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [orgId, params.idempotencyKey]
      );
      if (insideReplay.rows.length > 0) {
        return { row: insideReplay.rows[0], replay: true };
      }

      // Verify DAIRY_MILK_DEBIT card strictly
      const cardRes = await tx.query(
        `SELECT id, card_uid, status, COALESCE(card_purpose, 'FARMER_MILK_INTAKE') AS card_purpose,
                assigned_center_id, issued_label, holder_name, linked_customer_id, max_daily_liters
         FROM rfid_cards
         WHERE organization_id = $1
           AND REPLACE(REPLACE(REPLACE(UPPER(card_uid), ':', ''), '-', ''), ' ', '') = $2
         LIMIT 1;`,
        [orgId, normalizedUid]
      );
      if (cardRes.rows.length === 0) {
        throw new DomainValidationError(`RFID card ${normalizedUid} is not registered in this dairy.`, 'RFID_NOT_FOUND');
      }
      const card = cardRes.rows[0];
      if (card.card_purpose !== 'DAIRY_MILK_DEBIT') {
        throw new ForbiddenError(
          `RFID card ${normalizedUid} is a FARMER_MILK_INTAKE card and cannot be used for dairy sales debit.`,
          'WRONG_RFID_CARD_PURPOSE'
        );
      }
      if (card.status !== 'ACTIVE') {
        throw new ForbiddenError(`Dairy debit card ${normalizedUid} is ${card.status}.`, 'RFID_CARD_NOT_ACTIVE');
      }
      if (card.assigned_center_id && card.assigned_center_id !== effectiveCenterId) {
        throw new ForbiddenError(
          `Dairy debit card ${normalizedUid} is restricted to a different collection center.`,
          'RFID_CENTER_MISMATCH'
        );
      }

      if (card.max_daily_liters !== null && card.max_daily_liters !== undefined) {
        const capRes = await tx.query(
          `SELECT COALESCE(SUM(quantity_liters), 0)::numeric AS used_today
           FROM dairy_milk_sales
           WHERE organization_id = $1 AND rfid_card_id = $2 AND business_date = $3 AND transaction_status = 'COMPLETED';`,
          [orgId, card.id, effectiveBusinessDate]
        );
        const usedToday = Number(capRes.rows[0]?.used_today || 0);
        if (usedToday + params.quantityLiters > Number(card.max_daily_liters) + 0.001) {
          throw new DomainValidationError(
            `Daily quota exceeded on debit card ${normalizedUid}: used ${usedToday}L of ${card.max_daily_liters}L cap.`,
            'DAIRY_DEBIT_DAILY_LIMIT_EXCEEDED'
          );
        }
      }

      let validOpId: string | null = null;
      let resolvedOpName = params.actorName || 'Operator';
      if (params.actorId) {
        const uRes = await tx.query(
          `SELECT id, full_name FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.actorId, orgId]
        );
        if (uRes.rows.length > 0) {
          validOpId = uRes.rows[0].id;
          resolvedOpName = params.actorName || uRes.rows[0].full_name || resolvedOpName;
        }
      }

      let validSessionId: string | null = null;
      if (params.sessionId) {
        const sRes = await tx.query(
          `SELECT id FROM kiosk_shift_sessions WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
          [params.sessionId, orgId]
        );
        if (sRes.rows.length > 0) validSessionId = sRes.rows[0].id;
      }

      const saleId = params.clientSaleUuid || crypto.randomUUID();
      const saleCode = `SL-${saleId.slice(0, 8).toUpperCase()}`;

      const insSale = await tx.query(
        `INSERT INTO dairy_milk_sales (
           id, sale_code, organization_id, center_id, session_id, rfid_card_id, card_uid,
           holder_name, issued_label, linked_customer_id, milk_category, quantity_liters,
           fat_percentage, snf_percentage, clr_density, applied_rate_per_liter, total_amount,
           sales_rate_config_id, business_date, shift_type, weight_source, fat_source,
           snf_source, clr_source, raw_scale_frame, raw_analyzer_frame, device_id,
           operator_id, operator_name, device_captured_at, server_received_at, synced_at,
           client_sale_uuid, idempotency_key, transaction_status
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12,
           $13, $14, $15, $16, $17,
           $18, $19::date, $20, $21, $22,
           $23, $24, $25, $26, $27,
           $28, $29, COALESCE($30::timestamptz, NOW()), NOW(), NOW(),
           $31, $32, 'COMPLETED'
         ) RETURNING *;`,
        [
          saleId,
          saleCode,
          orgId,
          effectiveCenterId,
          validSessionId,
          card.id,
          card.card_uid,
          card.holder_name || null,
          card.issued_label || 'Dairy Milk Debit Card',
          card.linked_customer_id || null,
          params.milkCategory,
          roundHalfUp(params.quantityLiters, 3),
          params.fatPercentage ?? null,
          params.snfPercentage ?? null,
          params.clrDensity ?? null,
          appliedRatePerLiter,
          totalAmount,
          matchingRateConfig.id || null,
          effectiveBusinessDate,
          effectiveShift,
          params.weightSource || 'MANUAL',
          params.fatSource || 'MANUAL',
          params.snfSource || 'MANUAL',
          params.clrSource || 'MANUAL',
          params.rawScaleFrame || null,
          params.rawAnalyzerFrame || null,
          params.deviceId || 'KIOSK_MAIN',
          validOpId,
          resolvedOpName,
          params.deviceCapturedAt || null,
          params.clientSaleUuid || saleId,
          params.idempotencyKey,
        ]
      );
      const saleRow = insSale.rows[0];

      // Balanced Double-Entry Sales Accounting Journal
      const journalId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO dairy_sales_ledger_journals (
           id, organization_id, center_id, dairy_milk_sale_id, rfid_card_id, card_uid,
           linked_customer_id, direction, amount, idempotency_key, description, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'DEBIT', $8, $9, $10, $11);`,
        [
          journalId,
          orgId,
          effectiveCenterId,
          saleRow.id,
          card.id,
          card.card_uid,
          card.linked_customer_id || null,
          totalAmount,
          `JRN-${params.idempotencyKey}`,
          `Dairy Milk Sale Debit (${params.milkCategory} ${params.quantityLiters}L @ ₹${appliedRatePerLiter}/L) [${card.issued_label || card.card_uid}]`,
          validOpId,
        ]
      );

      // Balanced DEBIT + CREDIT lines in dairy_sales_ledger_entries
      const debitAccountType = card.linked_customer_id ? 'CUSTOMER_PAYABLE' : 'DAIRY_DEBIT_RECEIVABLE';
      const debitAccountId = card.linked_customer_id || card.id;
      await tx.query(
        `INSERT INTO dairy_sales_ledger_entries (organization_id, journal_id, account_id, account_type, entry_type, amount)
         VALUES ($1, $2, $3, $4, 'DEBIT', $5), ($1, $2, $6, 'MILK_SALES_REVENUE', 'CREDIT', $5);`,
        [orgId, journalId, debitAccountId, debitAccountType, totalAmount, effectiveCenterId]
      );

      // If card is explicitly linked to a registered customer account, post DEBIT entry on their customer ledger
      if (card.linked_customer_id) {
        let ledgerActorId = validOpId;
        if (!ledgerActorId) {
          const fallbackStaffRes = await tx.query(
            `SELECT id FROM users WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
            [orgId]
          );
          ledgerActorId = fallbackStaffRes.rows[0]?.id || null;
        }
        await tx.query(
          `INSERT INTO customer_ledger_accounts (customer_id, organization_id, currency, current_balance)
           VALUES ($1, $2, 'INR', 0.00)
           ON CONFLICT (customer_id) DO NOTHING;`,
          [card.linked_customer_id, orgId]
        );
        const acctRes = await tx.query(
          `SELECT id, current_balance FROM customer_ledger_accounts
           WHERE customer_id = $1 AND organization_id = $2
           FOR UPDATE;`,
          [card.linked_customer_id, orgId]
        );
        if (acctRes.rows.length > 0) {
          const acctId = acctRes.rows[0].id;
          const prevBal = Number(acctRes.rows[0].current_balance || 0);
          const newBal = roundHalfUp(prevBal - totalAmount, 2);
          const custLedgerTxnId = crypto.randomUUID();
          await tx.query(
            `INSERT INTO ledger_transactions (
               id, organization_id, center_id, customer_id, transaction_type,
               direction, amount, balance_after, reference_entity, reference_id,
               description, idempotency_key, created_by, created_at
             ) VALUES (
               $1, $2, $3, $4, 'DAIRY_MILK_SALE_DEBIT',
               'DEBIT', $5, $6, 'DAIRY_MILK_SALE', $7,
               $8, $9, $10, COALESCE($11::timestamptz, NOW())
             ) ON CONFLICT (idempotency_key) DO NOTHING;`,
            [
              custLedgerTxnId,
              orgId,
              effectiveCenterId,
              card.linked_customer_id,
              totalAmount,
              newBal,
              saleRow.id,
              `Dairy Milk Purchase Debit (${params.milkCategory} ${params.quantityLiters}L @ ₹${appliedRatePerLiter}/L via ${card.card_uid})`,
              `SALE-DEBIT-${params.idempotencyKey}`,
              ledgerActorId,
              params.deviceCapturedAt || null,
            ]
          );
          await tx.query(
            `INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
             VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                    ($1, $4, 'MILK_SALES_REVENUE', 'CREDIT', $3);`,
            [custLedgerTxnId, acctId, totalAmount, effectiveCenterId]
          );
          await tx.query(
            `UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2 AND organization_id = $3;`,
            [newBal, acctId, orgId]
          );
        }
      }

      // Preserve tz awareness in response
      void tz;
      return { row: saleRow, replay: false };
    });

    return {
      sale: mapDairySaleRow(saved.row, orgId),
      isIdempotentReplay: saved.replay,
    };
  }

  public async listSales(params: {
    organizationId: string;
    centerId?: string;
    date?: string;
    cardUid?: string;
    limit?: number;
  }): Promise<DairyMilkSaleDTO[]> {
    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const conditions = ['organization_id = $1'];
    const args: any[] = [params.organizationId];
    if (params.centerId) {
      args.push(params.centerId);
      conditions.push(`center_id = $${args.length}`);
    }
    if (params.date) {
      args.push(params.date);
      conditions.push(`business_date = $${args.length}::date`);
    }
    if (params.cardUid) {
      args.push(normalizeRfidUid(params.cardUid));
      conditions.push(`REPLACE(REPLACE(REPLACE(UPPER(card_uid), ':', ''), '-', ''), ' ', '') = $${args.length}`);
    }
    const limit = Math.min(500, Math.max(1, params.limit || 100));
    args.push(limit);

    const res = await tenantDb.query(
      `SELECT * FROM dairy_milk_sales
       WHERE ${conditions.join(' AND ')}
       ORDER BY device_captured_at DESC, created_at DESC
       LIMIT $${args.length};`,
      args
    );
    return res.rows.map((r: any) => mapDairySaleRow(r, params.organizationId));
  }

  public async getSalesSummary(params: {
    organizationId: string;
    centerId?: string;
    date?: string;
  }) {
    const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId);
    const clock = await getAuthoritativeServerTimeContext({ organizationId: params.organizationId });
    const businessDate = params.date || clock.businessDate;
    const args: any[] = [params.organizationId, businessDate];
    let centerCond = '';
    if (params.centerId) {
      args.push(params.centerId);
      centerCond = ` AND center_id = $${args.length}`;
    }

    const res = await tenantDb.query(
      `SELECT
         COUNT(*)::int AS sale_count,
         COALESCE(SUM(quantity_liters), 0)::numeric AS total_liters,
         COALESCE(SUM(total_amount), 0)::numeric AS total_amount,
         COALESCE(SUM(CASE WHEN milk_category = 'COW' THEN quantity_liters ELSE 0 END), 0)::numeric AS cow_liters,
         COALESCE(SUM(CASE WHEN milk_category = 'BUFFALO' THEN quantity_liters ELSE 0 END), 0)::numeric AS buffalo_liters
       FROM dairy_milk_sales
       WHERE organization_id = $1 AND business_date = $2::date AND transaction_status = 'COMPLETED' ${centerCond};`,
      args
    );
    const row = res.rows[0] || {};
    return {
      businessDate,
      saleCount: Number(row.sale_count || 0),
      totalLiters: Number(row.total_liters || 0),
      totalAmount: Number(row.total_amount || 0),
      cowLiters: Number(row.cow_liters || 0),
      buffaloLiters: Number(row.buffalo_liters || 0),
    };
  }
}

export const dairyMilkSaleService = new DairyMilkSaleService();

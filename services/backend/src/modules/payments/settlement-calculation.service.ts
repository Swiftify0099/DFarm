// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// FARMER MILK SETTLEMENT & PAYABLE CALCULATION SERVICE (PROMPT 7)
// ==============================================================================

import crypto from 'node:crypto';
import type pg from 'pg';
import { BadRequestError, ForbiddenError } from '../../shared/errors/app-error.js';
import type { AuthContext } from '../../middleware/authenticate.js';
import { getStrictPaymentTenantDb } from './tenant-payment-context.js';
import { fromPaise, toPaiseHalfUp } from '@dfarm/shared-types';
import {
  CanonicalFarmerAccountingService,
  resolveDairyTimezone,
  validateStrictBillingPeriodDates,
  type CanonicalAccountingWarning,
} from '../billing/canonical-accounting.service.js';
import {
  createLegacyPlaintextTracker,
  validateBeneficiaryBankAccountForSettlement,
} from './beneficiary-bank-account.js';

export interface CalculationPeriodParams {
  organizationId: string;
  centerId?: string | null;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string;   // YYYY-MM-DD
  customerIds?: string[];
  excludeUnverifiedBankDetails?: boolean;
}

export interface FarmerPayableItem {
  customerId: string;
  farmerCode: string;
  fullName: string;
  centerId: string;
  centerName?: string;
  bankName: string | null;
  bankAccountNumberMask: string | null;
  bankIfsc: string | null;
  bankVerificationStatus: string;
  beneficiaryStatus: string;
  isBankValid: boolean;
  hasBankValidationWarning: boolean;
  hasMalformedCiphertext?: boolean;
  bankValidationErrors: string[];
  
  // Financial breakdown (exact integer paise converted to 2-decimal rupees)
  openingBalance: number;
  grossMilkAmount: number;
  milkQuantityLiters: number;
  collectionCount: number;
  feedPurchaseDebits: number;
  feedRepaymentCredits: number;
  feedReturnCredits: number;
  feedNetDebit: number;
  advanceInstallmentDebits: number;
  legacyAdvanceDebits: number;
  deductionsAmount: number;
  adjustmentsCredit: number;
  adjustmentsDebit: number;
  alreadyPaidAmount: number;
  pendingReservedAmount: number;
  closingBalance: number;
  grossNetPayableAmount: number;
  amountDueToDairy: number;
  isNegativeBalance: boolean;
  netPayableAmount: number;
  remainingBalance: number;

  // Source Traceability IDs & audit warnings
  sourceLedgerTransactionIds: string[];
  sourceCollectionIds: string[];
  sourceInstallmentIds: string[];
  warnings: CanonicalAccountingWarning[];
  reconciliationErrors: CanonicalAccountingWarning[];
}

export interface CentreTotalSummary {
  centerId: string;
  centerName: string;
  centerCode: string;
  farmerCount: number;
  eligibleCount: number;
  totalMilkQuantity: number;
  totalGrossPayable: number;
  totalDeductions: number;
  totalNetPayable: number;
  totalAlreadyPaid: number;
  totalRemainingBalance: number;
}

export interface SettlementCalculationResult {
  organizationId: string;
  centerId: string | null;
  periodStart: string;
  periodEnd: string;
  calculatedAt: string;
  calculationSnapshotHash: string;
  
  // High-level aggregates
  totalFarmers: number;
  totalEligibleFarmers: number;
  totalMilkQuantityLiters: number;
  totalGrossPayable: number;
  totalDeductions: number;
  totalNetPayable: number;
  totalAlreadyPaid: number;
  totalRemainingBalance: number;
  
  // Validation Warnings
  warningsCount: number;
  farmersWithInvalidBankCount: number;

  // Granular breakdowns
  centerBreakdowns: CentreTotalSummary[];
  farmers: FarmerPayableItem[];
}

export class SettlementCalculationService {
  /**
   * Calculates farmer milk settlement payables using authoritative posted PostgreSQL ledger entries.
   * Enforces exact DECIMAL/NUMERIC arithmetic and multi-center / multi-tenant isolation.
   */
  public static async calculateSettlement(
    params: CalculationPeriodParams,
    _auth?: AuthContext,
    existingClient?: pg.PoolClient
  ): Promise<SettlementCalculationResult> {
    if (existingClient) {
      return this.calculateSettlementWithClient(existingClient, params);
    }
    const tenantDb = await getStrictPaymentTenantDb(params.organizationId);
    return tenantDb.withTransaction(async (client) =>
      this.calculateSettlementWithClient(client, params)
    );
  }

  private static async calculateSettlementWithClient(
    client: pg.PoolClient,
    params: CalculationPeriodParams
  ): Promise<SettlementCalculationResult> {
    const { organizationId, centerId, customerIds } = params;
    const { periodStart, periodEnd } = validateStrictBillingPeriodDates(
      params.periodStart,
      params.periodEnd
    );

    if (centerId) {
      const centerCheck = await client.query(
        'SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2;',
        [centerId, organizationId]
      );
      if (centerCheck.rows.length === 0) {
        throw new ForbiddenError(
          `Center '${centerId}' does not belong to organization '${organizationId}'`,
          'CROSS_CENTER_ACCESS_DENIED'
        );
      }
    }

    // Strict validation when explicit customerIds are passed: reject cross-dairy / cross-center / unknown IDs
    if (customerIds && customerIds.length > 0) {
      const uniqueIds = Array.from(new Set(customerIds.map((id) => String(id).trim()).filter(Boolean)));
      const verifyRes = await client.query(
        `SELECT id, organization_id, primary_center_id, farmer_code, is_deleted
         FROM customers
         WHERE id = ANY($1::uuid[]);`,
        [uniqueIds]
      );
      const foundById = new Map<string, any>(verifyRes.rows.map((r: any) => [String(r.id), r]));
      for (const reqId of uniqueIds) {
        const found = foundById.get(reqId);
        if (!found || found.is_deleted) {
          throw new BadRequestError(
            `Requested customer '${reqId}' was not found or is deleted.`,
            'CUSTOMER_NOT_FOUND'
          );
        }
        if (found.organization_id !== organizationId) {
          throw new ForbiddenError(
            `Requested customer '${reqId}' belongs to another dairy organization.`,
            'CROSS_TENANT_ACCESS_DENIED'
          );
        }
        if (centerId && found.primary_center_id !== centerId) {
          throw new ForbiddenError(
            `Requested customer '${found.farmer_code || reqId}' belongs to center '${found.primary_center_id}', not '${centerId}'.`,
            'CROSS_CENTER_ACCESS_DENIED'
          );
        }
      }
    }

    // 1. Fetch eligible customers matching org and optional center/customerIds
    let custSql = `
      SELECT 
        c.id, c.farmer_code, c.full_name, c.primary_center_id, c.bank_name,
        c.bank_account_number, c.bank_account_mask, c.bank_ifsc_code, c.bank_account_holder_name,
        COALESCE(c.bank_verification_status, 'UNVERIFIED') as bank_verification_status,
        COALESCE(c.beneficiary_status, 'ACTIVE') as beneficiary_status,
        dc.name as center_name, dc.code as center_code
      FROM customers c
      JOIN dairy_centers dc ON dc.id = c.primary_center_id
      WHERE c.organization_id = $1 AND c.is_deleted = FALSE AND c.status = 'ACTIVE'
    `;
    const custArgs: any[] = [organizationId];

    if (centerId) {
      custArgs.push(centerId);
      custSql += ` AND c.primary_center_id = $${custArgs.length}`;
    }

    if (params.excludeUnverifiedBankDetails) {
      custSql += ` AND COALESCE(c.bank_verification_status, 'UNVERIFIED') = 'VERIFIED'`;
    }

    if (customerIds && customerIds.length > 0) {
      const placeholders = customerIds.map(id => {
        custArgs.push(id);
        return `$${custArgs.length}`;
      }).join(', ');
      custSql += ` AND c.id IN (${placeholders})`;
    }

    custSql += ` ORDER BY dc.name ASC, c.farmer_code ASC;`;

    const customersRes = await client.query(custSql, custArgs);
    const customers = customersRes.rows;

    if (customers.length === 0) {
      return {
        organizationId,
        centerId: centerId || null,
        periodStart,
        periodEnd,
        calculatedAt: new Date().toISOString(),
        calculationSnapshotHash: crypto.createHash('sha256').update(JSON.stringify({ empty: true })).digest('hex'),
        totalFarmers: 0,
        totalEligibleFarmers: 0,
        totalMilkQuantityLiters: 0,
        totalGrossPayable: 0,
        totalDeductions: 0,
        totalNetPayable: 0,
        totalAlreadyPaid: 0,
        totalRemainingBalance: 0,
        warningsCount: 0,
        farmersWithInvalidBankCount: 0,
        centerBreakdowns: [],
        farmers: [],
      };
    }

    // 2. Run the SINGLE CanonicalFarmerAccountingService per customer in exact integer paise
    const dairyTimezone = await resolveDairyTimezone(client, organizationId);
    const farmerItems: FarmerPayableItem[] = [];
    const centerMap = new Map<string, CentreTotalSummary>();
    let totalGrossPaise = 0;
    let totalDeductionsPaise = 0;
    let totalNetPaise = 0;
    let totalPaidPaise = 0;
    let totalRemainingPaise = 0;
    let totalLiters = 0;
    let warningsCount = 0;
    let invalidBankCount = 0;
    let eligibleCount = 0;
    const legacyTracker = createLegacyPlaintextTracker('SettlementCalculationService.calculateSettlement');

    for (const cust of customers) {
      const canonical = await CanonicalFarmerAccountingService.calculateForFarmer(client, {
        organizationId,
        customerId: cust.id,
        centerId: cust.primary_center_id,
        periodStart,
        periodEnd,
        dairyTimezone,
        includePendingInstallments: true,
      });

      const openingBalance = canonical.openingBalance;
      const grossMilkAmount = canonical.milkCollectionCredits;
      const milkLiters = canonical.milkQuantityLiters;
      const collectionCount = canonical.collectionCount;
      // Net effective deductions (feed net after repayments & returns + due advance installments + legacy advances + other authorized debits)
      const effectiveDeductionsPaise =
        Math.max(0, canonical.feedNetDebitPaise) +
        canonical.advanceInstallmentDebitsPaise +
        canonical.legacyAdvanceDebitsPaise +
        canonical.otherAuthorizedDebitsPaise;
      const deductionsAmount = fromPaise(effectiveDeductionsPaise);
      const adjustmentsCreditPaise = canonical.otherCreditsPaise + canonical.payoutReversalsPaise + Math.max(0, -canonical.feedNetDebitPaise);
      const adjustmentsCredit = fromPaise(adjustmentsCreditPaise);
      const adjustmentsDebit = fromPaise(canonical.otherDebitsPaise);
      const alreadyPaidAmount = canonical.settledPayouts;
      const pendingReservedAmount = canonical.pendingPayoutReservations;
      // Available for new payout batch (prevents double-reserving pending payouts and prevents negative payout)
      const netPayablePaise = canonical.availableForNewBatchPaise;
      const netPayable = fromPaise(netPayablePaise);
      const remainingBalancePaise = canonical.closingBalancePaise - netPayablePaise;
      const remainingBalance = fromPaise(remainingBalancePaise);

      // Validate Bank Details (decrypting AES-256-GCM ciphertext or accepting strict legacy numeric plaintext)
      const bankErrors: string[] = [];
      const accountCheck = validateBeneficiaryBankAccountForSettlement(cust.bank_account_number, {
        storedMask: cust.bank_account_mask,
        contextName: cust.full_name,
        tracker: legacyTracker,
      });
      bankErrors.push(...accountCheck.errors);

      const cleanIfsc = (cust.bank_ifsc_code || '').trim().toUpperCase();

      if (!cleanIfsc) {
        bankErrors.push('Missing IFSC code');
      } else if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        bankErrors.push(`Invalid IFSC format '${cleanIfsc}' (expected 4 letters, '0', 6 alphanumeric characters)`);
      }

      if (cust.beneficiary_status !== 'ACTIVE') {
        bankErrors.push(`Beneficiary status is ${cust.beneficiary_status}`);
      }

      const isBankValid = bankErrors.length === 0;
      if (!isBankValid) {
        invalidBankCount++;
        warningsCount += bankErrors.length;
      }
      warningsCount += canonical.warnings.length + canonical.reconciliationErrors.length;

      const mask = accountCheck.mask;

      if (netPayablePaise > 0 && isBankValid) {
        eligibleCount++;
      }

      const item: FarmerPayableItem = {
        customerId: cust.id,
        farmerCode: cust.farmer_code,
        fullName: cust.full_name,
        centerId: cust.primary_center_id,
        centerName: cust.center_name,
        bankName: cust.bank_name || null,
        bankAccountNumberMask: mask,
        bankIfsc: cleanIfsc || null,
        bankVerificationStatus: cust.bank_verification_status || 'UNVERIFIED',
        beneficiaryStatus: cust.beneficiary_status || 'ACTIVE',
        isBankValid,
        hasBankValidationWarning: !isBankValid || cust.bank_verification_status !== 'VERIFIED',
        hasMalformedCiphertext: accountCheck.hasMalformedCiphertext,
        bankValidationErrors: bankErrors,
        openingBalance,
        grossMilkAmount,
        milkQuantityLiters: milkLiters,
        collectionCount,
        feedPurchaseDebits: canonical.feedPurchaseDebits,
        feedRepaymentCredits: canonical.feedRepaymentCredits,
        feedReturnCredits: canonical.feedReturnCredits,
        feedNetDebit: canonical.feedNetDebit,
        advanceInstallmentDebits: canonical.advanceInstallmentDebits,
        legacyAdvanceDebits: canonical.legacyAdvanceDebits,
        deductionsAmount,
        adjustmentsCredit,
        adjustmentsDebit,
        alreadyPaidAmount,
        pendingReservedAmount,
        closingBalance: canonical.closingBalance,
        grossNetPayableAmount: canonical.netPayable,
        amountDueToDairy: canonical.amountDueToDairy,
        isNegativeBalance: canonical.isNegativeBalance,
        netPayableAmount: netPayable,
        remainingBalance,
        sourceLedgerTransactionIds: canonical.sourceLedgerTransactionIds,
        sourceCollectionIds: canonical.sourceCollectionIds,
        sourceInstallmentIds: canonical.sourceInstallmentIds,
        warnings: canonical.warnings,
        reconciliationErrors: canonical.reconciliationErrors,
      };

      farmerItems.push(item);

      // Integer-paise totals (zero floating-point drift)
      totalGrossPaise += canonical.milkCollectionCreditsPaise;
      totalDeductionsPaise += effectiveDeductionsPaise;
      totalNetPaise += netPayablePaise;
      totalPaidPaise += canonical.settledPayoutsPaise;
      totalRemainingPaise += remainingBalancePaise;
      totalLiters += milkLiters;

      // Group by center
      const cId = cust.primary_center_id;
      if (!centerMap.has(cId)) {
        centerMap.set(cId, {
          centerId: cId,
          centerName: cust.center_name,
          centerCode: cust.center_code,
          farmerCount: 0,
          eligibleCount: 0,
          totalMilkQuantity: 0,
          totalGrossPayable: 0,
          totalDeductions: 0,
          totalNetPayable: 0,
          totalAlreadyPaid: 0,
          totalRemainingBalance: 0,
        });
      }
      const cEntry = centerMap.get(cId)!;
      cEntry.farmerCount++;
      if (netPayablePaise > 0 && isBankValid) cEntry.eligibleCount++;
      cEntry.totalMilkQuantity = Math.round((cEntry.totalMilkQuantity + milkLiters) * 100) / 100;
      cEntry.totalGrossPayable = fromPaise(toPaiseHalfUp(cEntry.totalGrossPayable) + canonical.milkCollectionCreditsPaise);
      cEntry.totalDeductions = fromPaise(toPaiseHalfUp(cEntry.totalDeductions) + effectiveDeductionsPaise);
      cEntry.totalNetPayable = fromPaise(toPaiseHalfUp(cEntry.totalNetPayable) + netPayablePaise);
      cEntry.totalAlreadyPaid = fromPaise(toPaiseHalfUp(cEntry.totalAlreadyPaid) + canonical.settledPayoutsPaise);
      cEntry.totalRemainingBalance = fromPaise(toPaiseHalfUp(cEntry.totalRemainingBalance) + remainingBalancePaise);
    }

    legacyTracker.flushSummary(organizationId);

    const totalNet = fromPaise(totalNetPaise);
    const calculatedAt = new Date().toISOString();
    const snapshotData = {
      organizationId,
      centerId: centerId || null,
      periodStart,
      periodEnd,
      totalFarmers: farmerItems.length,
      totalNetPayable: totalNet,
      farmers: farmerItems.map(f => ({
        id: f.customerId,
        code: f.farmerCode,
        closing: f.closingBalance,
        net: f.netPayableAmount,
        feedNet: f.feedNetDebit,
        advInst: f.advanceInstallmentDebits,
        mask: f.bankAccountNumberMask,
        ifsc: f.bankIfsc,
      })),
    };
    const calculationSnapshotHash = crypto.createHash('sha256').update(JSON.stringify(snapshotData)).digest('hex');

    return {
      organizationId,
      centerId: centerId || null,
      periodStart,
      periodEnd,
      calculatedAt,
      calculationSnapshotHash,
      totalFarmers: farmerItems.length,
      totalEligibleFarmers: eligibleCount,
      totalMilkQuantityLiters: Math.round(totalLiters * 100) / 100,
      totalGrossPayable: fromPaise(totalGrossPaise),
      totalDeductions: fromPaise(totalDeductionsPaise),
      totalNetPayable: totalNet,
      totalAlreadyPaid: fromPaise(totalPaidPaise),
      totalRemainingBalance: fromPaise(totalRemainingPaise),
      warningsCount,
      farmersWithInvalidBankCount: invalidBankCount,
      centerBreakdowns: Array.from(centerMap.values()),
      farmers: farmerItems,
    };
  }

  /**
   * Persists an immutable calculation snapshot for an approved payment batch.
   */
  public static async persistSettlementSnapshot(
    client: any,
    batchId: string,
    organizationId: string,
    periodStart: string,
    periodEnd: string,
    farmerItems: Array<{
      batchItemId: string;
      item: FarmerPayableItem;
    }>
  ): Promise<void> {
    for (const { batchItemId, item } of farmerItems) {
      await client.query(
        `INSERT INTO payment_settlement_snapshots (
          organization_id, batch_id, batch_item_id, customer_id, period_start, period_end,
          opening_balance, milk_collection_credit, milk_quantity_liters, collection_count,
          deductions_total, advances_recovered, adjustments_total, previous_payments,
          net_payable, paid_amount, remaining_balance,
          source_ledger_transaction_ids, source_collection_ids, created_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, $13, $14,
          $15, 0.00, $16,
          $17::jsonb, $18::jsonb, NOW()
        );`,
        [
          organizationId,
          batchId,
          batchItemId,
          item.customerId,
          periodStart,
          periodEnd,
          item.openingBalance,
          item.grossMilkAmount,
          item.milkQuantityLiters,
          item.collectionCount,
          item.deductionsAmount,
          item.advanceInstallmentDebits || 0,
          fromPaise(toPaiseHalfUp(item.adjustmentsCredit) - toPaiseHalfUp(item.adjustmentsDebit)),
          item.alreadyPaidAmount,
          item.netPayableAmount,
          item.remainingBalance,
          JSON.stringify(item.sourceLedgerTransactionIds),
          JSON.stringify(item.sourceCollectionIds),
        ]
      );
    }
  }
}

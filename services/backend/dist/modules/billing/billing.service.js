import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { BillingCycleType, BillStatus, BillItemType, UserRole, NotificationEventType, } from '@dfarm/shared-types';
import { NotificationService } from '../notifications/services/notification.service.js';
import { logger } from '../../shared/logger/index.js';
import { NotFoundError, ForbiddenError, ConflictError, BadRequestError, } from '../../shared/errors/app-error.js';
import { CanonicalFarmerAccountingService, resolveDairyTimezone, validateStrictBillingPeriodDates, } from './canonical-accounting.service.js';
import { advanceService } from '../../application/services/AdvanceService.js';
import { PdfStatementGenerator } from './pdf-statement.generator.js';
import { DurableStatementStorage } from './durable-statement-storage.js';
const toPaise = (value) => {
    const num = Number(value ?? 0);
    if (!Number.isFinite(num)) {
        return 0;
    }
    return Math.round((num + Math.sign(num) * Number.EPSILON) * 100);
};
const fromPaise = (paise) => Math.trunc(paise) / 100;
export class BillingService {
    static periodOrganizationCache = new Map();
    static billOrganizationCache = new Map();
    static rememberPeriodOrganization(periodId, organizationId) {
        if (!periodId || !organizationId)
            return;
        if (this.periodOrganizationCache.size > 5000)
            this.periodOrganizationCache.clear();
        this.periodOrganizationCache.set(periodId, organizationId);
    }
    static rememberBillOrganization(billId, organizationId) {
        if (!billId || !organizationId)
            return;
        if (this.billOrganizationCache.size > 5000)
            this.billOrganizationCache.clear();
        this.billOrganizationCache.set(billId, organizationId);
    }
    /**
     * Resolves the authoritative database client for a dairy billing operation.
     * Always routes isolated tenants (and production / REQUIRE_REAL_POSTGRES=1) via
     * `tenantDbManager.getStrictTenantDb(organizationId)` — never central control-plane pool.
     */
    static async getBillingDb(organizationId) {
        const cleanOrg = organizationId?.trim();
        if (!cleanOrg) {
            throw new BadRequestError('Operational dairy organizationId is required for isolated tenant billing', 'TENANT_ORGANIZATION_REQUIRED');
        }
        if (tenantDbManager.isPlatformFederationDairy(cleanOrg)) {
            throw new ForbiddenError('Billing operations are strictly isolated to individual dairy tenant databases', 'CONTROL_PLANE_TARGET_FORBIDDEN');
        }
        return tenantDbManager.getStrictTenantDb(cleanOrg, {
            bypassCache: true,
            strictOperational: true,
        });
    }
    static assertTenantAndCenterAccess(auth, organizationId, centerId, enforceCenterList = true) {
        if (auth.role !== UserRole.SUPER_ADMIN && auth.organizationId !== organizationId) {
            throw new ForbiddenError('Cross-organization access is strictly prohibited', 'CROSS_TENANT_ACCESS_DENIED');
        }
        if (enforceCenterList &&
            centerId &&
            auth.actorType !== 'CUSTOMER' &&
            auth.role !== UserRole.SUPER_ADMIN &&
            auth.role !== UserRole.DAIRY_OWNER &&
            !auth.centerIds.includes(centerId)) {
            throw new ForbiddenError(`Actor does not have access to center '${centerId}'`, 'CENTER_ACCESS_DENIED');
        }
    }
    /**
     * 1. Create a new billing period for a center.
     */
    static async createPeriod(data, auth) {
        const cycleType = data.cycleType || BillingCycleType.CALENDAR_MONTH;
        // Rule: Alternatives (TEN_DAY, FIFTEEN_DAY, CUSTOM_PERIOD) require owner/super admin approval
        if (cycleType !== BillingCycleType.CALENDAR_MONTH) {
            if (auth.role !== UserRole.DAIRY_OWNER && auth.role !== UserRole.SUPER_ADMIN) {
                throw new ForbiddenError(`Activating non-standard billing cycle '${cycleType}' requires explicit DAIRY_OWNER approval`, 'CYCLE_TYPE_APPROVAL_REQUIRED');
            }
        }
        const dbConn = await this.getBillingDb(auth.organizationId);
        // Verify center
        const centerRes = await dbConn.query(`SELECT dc.id, dc.organization_id, dc.status, cs.billing_cycle_type 
       FROM dairy_centers dc
       LEFT JOIN center_settings cs ON cs.center_id = dc.id
       WHERE dc.id = $1`, [data.centerId]);
        if (centerRes.rows.length === 0) {
            throw new NotFoundError(`Dairy Center '${data.centerId}' does not exist`);
        }
        const center = centerRes.rows[0];
        if (center.status !== 'ACTIVE') {
            throw new BadRequestError(`Dairy Center '${data.centerId}' is not ACTIVE (status: ${center.status})`);
        }
        // Check organization scoping
        if (auth.role !== UserRole.SUPER_ADMIN && auth.organizationId !== center.organization_id) {
            throw new ForbiddenError('Cross-organization billing period creation is strictly prohibited');
        }
        // Validate strict YYYY-MM-DD dates (reject missing or inverted dates; allow single-day DAILY)
        const validatedDates = validateStrictBillingPeriodDates(data.startDate, data.endDate);
        // Insert period
        try {
            const res = await dbConn.query(`INSERT INTO billing_periods (
          organization_id, center_id, period_name, start_date, end_date, cycle_type, status, generated_by
        ) VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7)
        RETURNING *;`, [center.organization_id, data.centerId, data.periodName, validatedDates.periodStart, validatedDates.periodEnd, cycleType, auth.userId]);
            this.rememberPeriodOrganization(res.rows[0]?.id, center.organization_id);
            return this.mapBillingPeriod(res.rows[0]);
        }
        catch (err) {
            if (err.code === '23505') {
                throw new ConflictError(`A billing period for center '${data.centerId}' with overlapping dates already exists`, 'OVERLAPPING_BILLING_PERIOD');
            }
            throw err;
        }
    }
    /**
     * 2. List billing periods with center/org filters and pagination.
     */
    static async listPeriods(filter, auth) {
        const page = filter.page || 1;
        const limit = filter.limit || 50;
        const offset = (page - 1) * limit;
        const conditions = [];
        const params = [];
        let idx = 1;
        // Org scoping
        if (auth.role !== UserRole.SUPER_ADMIN) {
            conditions.push(`bp.organization_id = $${idx++}`);
            params.push(auth.organizationId);
        }
        // Center scoping for staff
        if (auth.role !== UserRole.SUPER_ADMIN && auth.role !== UserRole.DAIRY_OWNER) {
            conditions.push(`bp.center_id = ANY($${idx++})`);
            params.push(auth.centerIds);
        }
        if (filter.centerId) {
            conditions.push(`bp.center_id = $${idx++}`);
            params.push(filter.centerId);
        }
        if (filter.status) {
            conditions.push(`bp.status = $${idx++}`);
            params.push(filter.status);
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const dbConn = await this.getBillingDb(auth.organizationId);
        const countRes = await dbConn.query(`SELECT COUNT(*) FROM billing_periods bp ${whereClause};`, params);
        const total = parseInt(countRes.rows[0].count, 10);
        const queryStr = `
      SELECT bp.*
      FROM billing_periods bp
      ${whereClause}
      ORDER BY bp.start_date DESC, bp.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++};
    `;
        params.push(limit, offset);
        const res = await dbConn.query(queryStr, params);
        const periods = res.rows.map(r => {
            this.rememberPeriodOrganization(r.id, r.organization_id);
            return this.mapBillingPeriod(r);
        });
        return { periods, total, page, limit };
    }
    /**
     * 3. Get single billing period by ID.
     */
    static async getPeriod(periodId, auth) {
        const dbConn = await this.getBillingDb(auth.organizationId || this.periodOrganizationCache.get(periodId));
        const res = await dbConn.query(`SELECT bp.*, dc.name as center_name, o.name as org_name
       FROM billing_periods bp
       JOIN dairy_centers dc ON dc.id = bp.center_id
       JOIN organizations o ON o.id = bp.organization_id
       WHERE bp.id = $1;`, [periodId]);
        if (res.rows.length === 0) {
            throw new NotFoundError(`Billing period '${periodId}' was not found`);
        }
        const period = res.rows[0];
        this.rememberPeriodOrganization(period.id, period.organization_id);
        // Auth verification
        this.assertTenantAndCenterAccess(auth, period.organization_id, period.center_id, true);
        // Bills count and status summary
        const summaryRes = await dbConn.query(`SELECT 
         COUNT(*) as total_bills,
         COUNT(*) FILTER (WHERE bill_status = 'DRAFT') as draft_count,
         COUNT(*) FILTER (WHERE bill_status = 'GENERATED') as generated_count,
         COUNT(*) FILTER (WHERE bill_status = 'UNDER_REVIEW') as under_review_count,
         COUNT(*) FILTER (WHERE bill_status = 'APPROVED') as approved_count,
         COUNT(*) FILTER (WHERE bill_status = 'FINALIZED') as finalized_count,
         COUNT(*) FILTER (WHERE is_negative_balance = TRUE) as negative_balance_count,
         COALESCE(SUM(total_milk_weight), 0.00) as total_weight,
         COALESCE(SUM(gross_milk_amount), 0.00) as total_gross,
         COALESCE(SUM(net_payable_amount), 0.00) as total_net_payable
       FROM monthly_bills
       WHERE billing_period_id = $1
         AND bill_status <> 'CANCELLED';`, [periodId]);
        return {
            ...this.mapBillingPeriod(period),
            billsSummary: summaryRes.rows[0],
        };
    }
    /**
     * 4. Get period generation progress.
     */
    static async getPeriodProgress(periodId, auth) {
        const period = await this.getPeriod(periodId, auth);
        return {
            periodId: period.id,
            status: period.status,
            periodName: period.periodName,
            startDate: period.startDate,
            endDate: period.endDate,
            totalFarmersBilled: period.totalFarmersBilled,
            totalMilkWeight: period.totalMilkWeight,
            totalGrossMilkAmount: period.totalGrossMilkAmount,
            totalNetPayableAmount: period.totalNetPayableAmount,
            billsSummary: period.billsSummary,
        };
    }
    /**
     * 5. Generate Bills for a Billing Period (All customers or single customer).
     * Follows strict financial model:
     * Closing Balance = Opening Balance + Credits - Debits - Settled Payouts.
     */
    static async generateBills(periodId, options, auth) {
        const startTime = Date.now();
        const billingDb = await this.getBillingDb(auth.organizationId || this.periodOrganizationCache.get(periodId));
        // 1. Fetch Period
        const periodRes = await billingDb.query(`SELECT * FROM billing_periods WHERE id = $1 FOR UPDATE;`, [periodId]);
        if (periodRes.rows.length === 0) {
            throw new NotFoundError(`Billing period '${periodId}' was not found`);
        }
        const period = periodRes.rows[0];
        this.rememberPeriodOrganization(period.id, period.organization_id);
        this.assertTenantAndCenterAccess(auth, period.organization_id, period.center_id, true);
        // Cannot generate bills if period is already FINALIZED
        if (period.status === 'FINALIZED') {
            throw new ConflictError(`Billing period '${periodId}' is already FINALIZED. Finalized bills cannot be overwritten.`, 'PERIOD_ALREADY_FINALIZED');
        }
        if (period.status === 'CANCELLED') {
            throw new BadRequestError(`Billing period '${periodId}' is CANCELLED`, 'PERIOD_CANCELLED');
        }
        // Role authorization: Accountant, Center Manager, Dairy Owner, Super Admin
        const allowedRoles = [
            UserRole.SUPER_ADMIN,
            UserRole.DAIRY_OWNER,
            UserRole.CENTER_MANAGER,
            UserRole.ACCOUNTANT,
        ];
        if (!allowedRoles.includes(auth.role)) {
            throw new ForbiddenError(`Role '${auth.role}' is not authorized to generate settlement statements`, 'FORBIDDEN');
        }
        // Update status to GENERATING
        await billingDb.query(`UPDATE billing_periods SET status = 'GENERATING', updated_at = NOW() WHERE id = $1;`, [periodId]);
        // 2. Identify customers to bill
        let targetCustomers = [];
        if (options.customerId) {
            const custRes = await billingDb.query(`SELECT id, farmer_code, full_name 
         FROM customers 
         WHERE id = $1 AND primary_center_id = $2 AND is_deleted = FALSE;`, [options.customerId, period.center_id]);
            if (custRes.rows.length === 0) {
                throw new NotFoundError(`Customer '${options.customerId}' not found or does not belong to center '${period.center_id}'`);
            }
            targetCustomers = custRes.rows;
        }
        else {
            // All active customers belonging to this center who either delivered milk, have ledger activity, or have non-zero balance
            const custRes = await billingDb.query(`SELECT DISTINCT c.id, c.farmer_code, c.full_name
         FROM customers c
         WHERE c.primary_center_id = $1 
           AND c.is_deleted = FALSE
           AND (
             c.status = 'ACTIVE'
             OR c.id IN (
               SELECT mc.customer_id FROM milk_collections mc 
               WHERE mc.business_date >= $2 
                 AND mc.business_date <= $3
             )
             OR c.id IN (
               SELECT cla.customer_id FROM customer_ledger_accounts cla
               WHERE cla.current_balance <> 0.00
             )
           )
         ORDER BY c.farmer_code ASC;`, [period.center_id, period.start_date, period.end_date]);
            targetCustomers = custRes.rows;
        }
        let billsGenerated = 0;
        let failedCount = 0;
        let periodGrossMilkPaise = 0;
        let periodNetPayablePaise = 0;
        let periodTotalWeight = 0;
        const notificationPromises = [];
        const periodStartValidated = validateStrictBillingPeriodDates(period.start_date instanceof Date ? period.start_date.toISOString().slice(0, 10) : String(period.start_date).slice(0, 10), period.end_date instanceof Date ? period.end_date.toISOString().slice(0, 10) : String(period.end_date).slice(0, 10));
        const dairyTimezone = await resolveDairyTimezone(billingDb, period.organization_id);
        // 3. Process each customer using the SINGLE CanonicalFarmerAccountingService
        for (const cust of targetCustomers) {
            let postCommitPayload = null;
            try {
                const txOutcome = await billingDb.withTransaction(async (client) => {
                    // Check if a non-cancelled bill already exists for this customer in this period
                    const existingBillRes = await client.query(`SELECT id, bill_status, bill_number FROM monthly_bills 
             WHERE customer_id = $1 AND billing_period_id = $2 AND bill_status <> 'CANCELLED'
             LIMIT 1;`, [cust.id, periodId]);
                    if (existingBillRes.rows.length > 0 && existingBillRes.rows[0].bill_status === 'FINALIZED') {
                        return { skipped: true };
                    }
                    const existingBillId = existingBillRes.rows.length > 0 ? existingBillRes.rows[0].id : null;
                    const periodStartDate = periodStartValidated.periodStart;
                    const periodEndDate = periodStartValidated.periodEnd;
                    const canonical = await CanonicalFarmerAccountingService.calculateForFarmer(client, {
                        organizationId: period.organization_id,
                        customerId: cust.id,
                        centerId: period.center_id,
                        periodStart: periodStartDate,
                        periodEnd: periodEndDate,
                        dairyTimezone,
                        existingBillId,
                        includePendingInstallments: true,
                    });
                    const openingBalance = canonical.openingBalance;
                    const totalCowWeight = canonical.cowWeight;
                    const totalCowAmount = canonical.cowAmount;
                    const cowCount = canonical.cowCount;
                    const totalBufWeight = canonical.buffaloWeight;
                    const totalBufAmount = canonical.buffaloAmount;
                    const bufCount = canonical.buffaloCount;
                    const totalMilkWeight = canonical.milkQuantity;
                    const grossMilkPaise = canonical.milkCollectionCreditsPaise;
                    const grossMilkAmount = canonical.milkCollectionCredits;
                    const totalMilkCount = canonical.collectionCount;
                    const otherCredits = canonical.otherCredits;
                    const totalCredits = canonical.totalCredits;
                    const feedDebit = canonical.feedPurchaseDebits;
                    const feedRepaymentCredits = canonical.feedRepaymentCredits;
                    const feedReturnCredits = canonical.feedReturnCredits;
                    const advancesDebit = canonical.legacyAdvanceDebits;
                    const advanceInstallmentDebit = canonical.advanceInstallmentDebits;
                    const deductionsDebit = canonical.otherAuthorizedDebits;
                    const otherDebits = canonical.otherDebits;
                    const totalDebits = canonical.totalDebits;
                    const settledPayouts = canonical.settledPayouts;
                    const pendingPayoutReservations = canonical.pendingPayoutReservations;
                    const closingBalance = canonical.closingBalance;
                    const isNegativeBalance = canonical.isNegativeBalance;
                    const netPayablePaise = canonical.netPayablePaise;
                    const netPayableAmount = canonical.netPayable;
                    const amountDueToDairy = canonical.amountDueToDairy;
                    // Bill Number formatting: BILL-YYYYMMDD-FARMERCODE (daily-safe) or BILL-YYYYMM-FARMERCODE
                    const cleanFarmerCode = cust.farmer_code.replace(/[^A-Za-z0-9]/g, '');
                    const dateTag = periodStartDate === periodEndDate
                        ? periodStartDate.replace(/-/g, '')
                        : periodStartDate.slice(0, 7).replace('-', '');
                    const billNumber = existingBillRes.rows.length > 0 && existingBillRes.rows[0].bill_number
                        ? String(existingBillRes.rows[0].bill_number)
                        : `BILL-${dateTag}-${cleanFarmerCode}`;
                    // I. Upsert monthly_bills record
                    let billId;
                    if (existingBillRes.rows.length > 0) {
                        billId = existingBillRes.rows[0].id;
                        await client.query(`UPDATE monthly_bills SET
                 opening_balance = $1,
                 total_cow_milk_weight = $2,
                 total_cow_milk_amount = $3,
                 cow_collections_count = $4,
                 total_buffalo_milk_weight = $5,
                 total_buffalo_milk_amount = $6,
                 buffalo_collections_count = $7,
                 total_milk_collections_count = $8,
                 total_milk_weight = $9,
                 gross_milk_amount = $10,
                 bonus_credits_amount = $11,
                 other_credits_amount = $12,
                 total_credits = $13,
                 feed_purchases_debit = $14,
                 feed_repayment_credits = $15,
                 feed_return_credits = $16,
                 advances_debit = $17,
                 advance_installment_debit = $18,
                 deductions_debit = $19,
                 other_debits_amount = $20,
                 total_debits = $21,
                 settled_payouts_amount = $22,
                 pending_payout_reservations = $23,
                 closing_balance = $24,
                 net_payable_amount = $25,
                 amount_due_to_dairy = $26,
                 remaining_payable = GREATEST(0.00, $25::numeric - COALESCE(amount_paid, 0.00)),
                 payment_status = CASE
                   WHEN GREATEST(0.00, $25::numeric - COALESCE(amount_paid, 0.00)) <= 0.00 THEN 'PAID'
                   WHEN COALESCE(amount_paid, 0.00) > 0.00 THEN 'PARTIALLY_PAID'
                   ELSE 'UNPAID'
                 END,
                 is_negative_balance = $27,
                 bill_status = 'GENERATED',
                 generated_at = NOW(),
                 generated_by = $28,
                 updated_at = NOW()
               WHERE id = $29;`, [
                            openingBalance,
                            totalCowWeight,
                            totalCowAmount,
                            cowCount,
                            totalBufWeight,
                            totalBufAmount,
                            bufCount,
                            totalMilkCount,
                            totalMilkWeight,
                            grossMilkAmount,
                            canonical.bonusCredits,
                            otherCredits,
                            totalCredits,
                            feedDebit,
                            feedRepaymentCredits,
                            feedReturnCredits,
                            advancesDebit,
                            advanceInstallmentDebit,
                            deductionsDebit,
                            otherDebits,
                            totalDebits,
                            settledPayouts,
                            pendingPayoutReservations,
                            closingBalance,
                            netPayableAmount,
                            amountDueToDairy,
                            isNegativeBalance,
                            auth.userId,
                            billId,
                        ]);
                        // Delete existing line items for clean recalculation
                        await client.query(`DELETE FROM monthly_bill_items WHERE bill_id = $1;`, [billId]);
                    }
                    else {
                        const initialPaymentStatus = netPayablePaise <= 0 ? 'PAID' : 'UNPAID';
                        const insertBillRes = await client.query(`INSERT INTO monthly_bills (
                 billing_period_id, customer_id, center_id, organization_id, bill_number, bill_status,
                 payment_status, amount_paid, remaining_payable,
                 opening_balance, total_cow_milk_weight, total_cow_milk_amount, cow_collections_count,
                 total_buffalo_milk_weight, total_buffalo_milk_amount, buffalo_collections_count,
                 total_milk_collections_count, total_milk_weight, gross_milk_amount,
                 bonus_credits_amount, other_credits_amount, total_credits,
                 feed_purchases_debit, feed_repayment_credits, feed_return_credits,
                 advances_debit, advance_installment_debit, deductions_debit, other_debits_amount, total_debits,
                 settled_payouts_amount, pending_payout_reservations,
                 closing_balance, net_payable_amount, amount_due_to_dairy, is_negative_balance,
                 generated_at, generated_by
               ) VALUES (
                 $1, $2, $3, $4, $5, 'GENERATED',
                 $6, 0.00, $7,
                 $8, $9, $10, $11,
                 $12, $13, $14,
                 $15, $16, $17,
                 $18, $19, $20,
                 $21, $22, $23,
                 $24, $25, $26, $27, $28,
                 $29, $30,
                 $31, $32, $33, $34,
                 NOW(), $35
               ) RETURNING id;`, [
                            periodId,
                            cust.id,
                            period.center_id,
                            period.organization_id,
                            billNumber,
                            initialPaymentStatus,
                            netPayableAmount,
                            openingBalance,
                            totalCowWeight,
                            totalCowAmount,
                            cowCount,
                            totalBufWeight,
                            totalBufAmount,
                            bufCount,
                            totalMilkCount,
                            totalMilkWeight,
                            grossMilkAmount,
                            canonical.bonusCredits,
                            otherCredits,
                            totalCredits,
                            feedDebit,
                            feedRepaymentCredits,
                            feedReturnCredits,
                            advancesDebit,
                            advanceInstallmentDebit,
                            deductionsDebit,
                            otherDebits,
                            totalDebits,
                            settledPayouts,
                            pendingPayoutReservations,
                            closingBalance,
                            netPayableAmount,
                            amountDueToDairy,
                            isNegativeBalance,
                            auth.userId,
                        ]);
                        billId = insertBillRes.rows[0].id;
                    }
                    // Mark unbilled customer_deductions rows applied to this bill
                    for (const dedId of canonical.unbilledDeductionIds) {
                        await client.query(`UPDATE customer_deductions SET is_applied_to_bill = TRUE, applied_bill_id = $1 WHERE id = $2;`, [billId, dedId]);
                    }
                    // Recover scheduled due INSTALLMENT_SCHEDULE advance installments atomically (already included in canonical totals!)
                    const actorCtx = {
                        userId: auth.userId,
                        role: auth.role,
                        actorType: auth.actorType,
                        centerId: auth.centerId,
                        centerIds: auth.centerIds,
                    };
                    const postedInstallmentItems = [];
                    for (const inst of canonical.pendingDueInstallments) {
                        const recOut = await advanceService.recoverInstallmentForBillInTransaction(client, period.organization_id, inst.id, actorCtx, {
                            billId,
                            billNumber,
                            businessDate: inst.dueDate,
                            idempotencyKey: `BILL-INST-REC-${billId}-${inst.id}`,
                        });
                        postedInstallmentItems.push({
                            refId: recOut.ledgerTransactionId,
                            date: inst.dueDate,
                            amount: recOut.amount,
                            desc: `Advance installment #${inst.installmentNumber} (${inst.advanceNumber || inst.advanceId.slice(0, 8)})`,
                        });
                    }
                    // J. Insert monthly_bill_items for detailed milk collections
                    for (const col of canonical.milkCollections) {
                        await client.query(`INSERT INTO monthly_bill_items (
                 bill_id, item_type, reference_id, item_date, shift_type, milk_category,
                 quantity, measurement_unit, fat_percentage, snf_percentage, rate_per_unit,
                 amount, direction, description
               ) VALUES ($1, 'MILK_COLLECTION', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'CREDIT', $12);`, [
                            billId,
                            col.id,
                            col.businessDate,
                            col.shiftType,
                            col.milkCategory,
                            col.netWeight,
                            col.measurementUnit,
                            col.fatPercentage,
                            col.snfPercentage,
                            col.appliedRatePerUnit,
                            col.amount,
                            `${col.milkCategory} Milk Collection (${col.shiftType || col.businessDate})`,
                        ]);
                    }
                    // Insert canonical non-milk ledger items (FEED_PURCHASE, FEED_REPAYMENT, FEED_RETURN, ADVANCE_RECOVERY, etc.)
                    for (const lt of canonical.ledgerLineItems) {
                        await client.query(`INSERT INTO monthly_bill_items (
                 bill_id, item_type, reference_id, item_date, quantity, measurement_unit,
                 amount, direction, description
               ) VALUES ($1, $2, $3, $4, 1, 'COUNT', $5, $6, $7);`, [billId, lt.billItemType, lt.id, lt.businessDate, lt.amount, lt.direction, lt.description]);
                    }
                    // Insert newly recovered scheduled advance installment items
                    for (const instItem of postedInstallmentItems) {
                        await client.query(`INSERT INTO monthly_bill_items (
                 bill_id, item_type, reference_id, item_date, quantity, measurement_unit,
                 amount, direction, description
               ) VALUES ($1, 'ADVANCE_RECOVERY', $2, $3, 1, 'COUNT', $4, 'DEBIT', $5);`, [billId, instItem.refId, instItem.date, instItem.amount, instItem.desc]);
                    }
                    this.rememberBillOrganization(billId, period.organization_id);
                    return {
                        skipped: false,
                        grossMilkPaise,
                        netPayablePaise,
                        totalMilkWeight,
                        notification: {
                            organizationId: period.organization_id,
                            centerId: period.center_id,
                            customerId: cust.id,
                            eventType: NotificationEventType.MONTHLY_BILL_GENERATED,
                            eventId: `evt_bill_${billId}`,
                            idempotencyKey: `notif_bill_${billId}`,
                            metadata: {
                                billId,
                                billNumber,
                                periodName: period.period_name,
                                totalMilkWeight,
                                grossMilkAmount,
                                totalDebits,
                                netPayableAmount,
                            },
                        },
                    };
                });
                if (!txOutcome.skipped) {
                    postCommitPayload = txOutcome.notification;
                    billsGenerated++;
                    periodGrossMilkPaise += txOutcome.grossMilkPaise;
                    periodNetPayablePaise += txOutcome.netPayablePaise;
                    periodTotalWeight += txOutcome.totalMilkWeight;
                }
            }
            catch (custErr) {
                logger.error({ error: custErr?.message || String(custErr), customerId: cust.id, periodId }, 'Failed to generate bill for customer');
                failedCount++;
            }
            if (postCommitPayload) {
                notificationPromises.push(NotificationService.enqueueNotification(postCommitPayload).catch((e) => logger.error({ error: e.message }, 'Failed to enqueue bill notification')));
            }
        }
        if (notificationPromises.length > 0) {
            await Promise.allSettled(notificationPromises);
        }
        // 4. Update Billing Period Totals & Status (excluding CANCELLED bills)
        await billingDb.query(`UPDATE billing_periods SET
         total_farmers_billed = (SELECT COUNT(*) FROM monthly_bills WHERE billing_period_id = $1 AND bill_status <> 'CANCELLED'),
         total_milk_weight = (SELECT COALESCE(SUM(total_milk_weight), 0.00) FROM monthly_bills WHERE billing_period_id = $1 AND bill_status <> 'CANCELLED'),
         total_gross_milk_amount = (SELECT COALESCE(SUM(gross_milk_amount), 0.00) FROM monthly_bills WHERE billing_period_id = $1 AND bill_status <> 'CANCELLED'),
         total_net_payable_amount = (SELECT COALESCE(SUM(net_payable_amount), 0.00) FROM monthly_bills WHERE billing_period_id = $1 AND bill_status <> 'CANCELLED'),
         status = 'GENERATED',
         generated_at = NOW(),
         generated_by = $2,
         updated_at = NOW()
       WHERE id = $1;`, [periodId, auth.userId]);
        const durationMs = Date.now() - startTime;
        return {
            periodId,
            billsGenerated,
            failedCount,
            totalGrossMilkAmount: fromPaise(periodGrossMilkPaise),
            totalNetPayableAmount: fromPaise(periodNetPayablePaise),
            durationMs,
        };
    }
    /**
     * 6. Submit Bill for Review.
     */
    static async submitForReview(billId, _notes, auth) {
        const dbConn = await this.getBillingDb(auth.organizationId || this.billOrganizationCache.get(billId));
        const billRes = await dbConn.query(`SELECT * FROM monthly_bills WHERE id = $1;`, [billId]);
        if (billRes.rows.length === 0) {
            throw new NotFoundError(`Bill '${billId}' not found`);
        }
        const bill = billRes.rows[0];
        this.rememberBillOrganization(bill.id, bill.organization_id);
        this.rememberPeriodOrganization(bill.billing_period_id, bill.organization_id);
        this.assertTenantAndCenterAccess(auth, bill.organization_id, bill.center_id, false);
        if (bill.bill_status === 'FINALIZED') {
            throw new ConflictError(`Cannot submit a FINALIZED bill for review`);
        }
        const res = await dbConn.query(`UPDATE monthly_bills SET bill_status = 'UNDER_REVIEW', updated_at = NOW() WHERE id = $1 RETURNING *;`, [billId]);
        // Update period status to UNDER_REVIEW if appropriate
        await dbConn.query(`UPDATE billing_periods SET status = 'UNDER_REVIEW', updated_at = NOW() WHERE id = $1 AND status = 'GENERATED';`, [bill.billing_period_id]);
        return this.mapMonthlyBill(res.rows[0]);
    }
    /**
     * 7. Approve Bill.
     * Allowed roles: Center Manager, Dairy Owner, Super Admin.
     */
    static async approveBill(billId, _notes, auth) {
        const allowedRoles = [UserRole.SUPER_ADMIN, UserRole.DAIRY_OWNER, UserRole.CENTER_MANAGER];
        if (!allowedRoles.includes(auth.role)) {
            throw new ForbiddenError(`Actor with role '${auth.role}' is not authorized to approve bills. Required: [${allowedRoles.join(', ')}]`, 'FORBIDDEN');
        }
        const dbConn = await this.getBillingDb(auth.organizationId || this.billOrganizationCache.get(billId));
        const billRes = await dbConn.query(`SELECT * FROM monthly_bills WHERE id = $1;`, [billId]);
        if (billRes.rows.length === 0) {
            throw new NotFoundError(`Bill '${billId}' not found`);
        }
        const bill = billRes.rows[0];
        this.rememberBillOrganization(bill.id, bill.organization_id);
        this.rememberPeriodOrganization(bill.billing_period_id, bill.organization_id);
        this.assertTenantAndCenterAccess(auth, bill.organization_id, bill.center_id, false);
        if (bill.bill_status === 'FINALIZED') {
            throw new ConflictError(`Bill '${billId}' is already FINALIZED`);
        }
        const res = await dbConn.query(`UPDATE monthly_bills SET 
         bill_status = 'APPROVED', 
         approved_at = NOW(), 
         approved_by = $1, 
         updated_at = NOW() 
       WHERE id = $2 
       RETURNING *;`, [auth.userId, billId]);
        return this.mapMonthlyBill(res.rows[0]);
    }
    /**
     * 8. Finalize Bill.
     * Allowed roles: Dairy Owner, Super Admin.
     * Generates PDF, computes cryptographic hash, locks statement immutability.
     */
    static async finalizeBill(billId, _notes, auth) {
        const allowedRoles = [UserRole.SUPER_ADMIN, UserRole.DAIRY_OWNER];
        if (!allowedRoles.includes(auth.role)) {
            throw new ForbiddenError(`Actor with role '${auth.role}' is not authorized to finalize bills. Only Dairy Owner or Super Admin may finalize.`, 'FORBIDDEN');
        }
        const dbConn = await this.getBillingDb(auth.organizationId || this.billOrganizationCache.get(billId));
        const billRes = await dbConn.query(`SELECT * FROM monthly_bills WHERE id = $1;`, [billId]);
        if (billRes.rows.length === 0) {
            throw new NotFoundError(`Bill '${billId}' not found`);
        }
        const bill = billRes.rows[0];
        this.rememberBillOrganization(bill.id, bill.organization_id);
        this.rememberPeriodOrganization(bill.billing_period_id, bill.organization_id);
        this.assertTenantAndCenterAccess(auth, bill.organization_id, bill.center_id, false);
        if (bill.bill_status === 'FINALIZED') {
            throw new ConflictError(`Bill '${billId}' has already been finalized.`);
        }
        // Build statement summary for PDF generation
        const statement = await this.getCustomerStatementSummary(bill.customer_id, bill.billing_period_id, bill.organization_id);
        // Generate real PDF statement & SHA256 hash
        const pdfResult = await PdfStatementGenerator.generate({
            ...statement,
            bill: {
                ...statement.bill,
                billStatus: BillStatus.FINALIZED,
            },
        });
        // Update bill to FINALIZED
        const updateRes = await dbConn.query(`UPDATE monthly_bills SET
         bill_status = 'FINALIZED',
         pdf_storage_path = $1,
         pdf_sha256_hash = $2,
         finalized_at = NOW(),
         finalized_by = $3,
         updated_at = NOW()
       WHERE id = $4
       RETURNING *;`, [pdfResult.storagePath, pdfResult.sha256Hash, auth.userId, billId]);
        // Check if all bills in this period are finalized
        const unfinalizedRes = await dbConn.query(`SELECT COUNT(*) FROM monthly_bills 
       WHERE billing_period_id = $1 AND bill_status <> 'FINALIZED';`, [bill.billing_period_id]);
        if (parseInt(unfinalizedRes.rows[0].count, 10) === 0) {
            // Finalize period & create bill_finalization_records
            await this.finalizePeriod(bill.billing_period_id, auth.userId, bill.organization_id);
        }
        return this.mapMonthlyBill(updateRes.rows[0]);
    }
    /**
     * Finalize all remaining unfinalized bills in a billing period and then lock the period.
     */
    static async finalizePeriodWithBills(periodId, notes, auth) {
        const period = await this.getPeriod(periodId, auth);
        const dbConn = await this.getBillingDb(period.organizationId);
        const billsRes = await dbConn.query(`SELECT id FROM monthly_bills WHERE billing_period_id = $1 AND bill_status <> 'FINALIZED';`, [periodId]);
        for (const row of billsRes.rows) {
            await this.finalizeBill(row.id, notes, auth);
        }
        await this.finalizePeriod(periodId, auth.userId, period.organizationId);
        return this.getPeriod(periodId, auth);
    }
    /**
     * Finalize the entire billing period and create cryptographic audit record.
     */
    static async finalizePeriod(periodId, finalizedByUserId, organizationId) {
        const dbConn = await this.getBillingDb(organizationId || this.periodOrganizationCache.get(periodId));
        const periodRes = await dbConn.query(`SELECT * FROM billing_periods WHERE id = $1 FOR UPDATE;`, [periodId]);
        if (periodRes.rows.length === 0)
            return;
        this.rememberPeriodOrganization(periodId, periodRes.rows[0].organization_id);
        // Compute period snapshot checksum across all bill hashes and bill numbers
        const billsRes = await dbConn.query(`SELECT bill_number, pdf_sha256_hash, closing_balance, net_payable_amount
       FROM monthly_bills
       WHERE billing_period_id = $1
       ORDER BY bill_number ASC;`, [periodId]);
        const snapshotPayload = billsRes.rows
            .map(b => `${b.bill_number}:${b.pdf_sha256_hash}:${b.closing_balance}:${b.net_payable_amount}`)
            .join('|');
        const snapshotChecksum = crypto.createHash('sha256').update(snapshotPayload).digest('hex');
        // Insert into bill_finalization_records
        await dbConn.query(`INSERT INTO bill_finalization_records (
         billing_period_id, total_farmers_billed, total_gross_milk_amount, total_net_payout_amount,
         total_feed_deductions, total_advances_deductions, total_other_deductions, total_settled_payouts,
         snapshot_checksum, finalized_by, finalized_at
       ) VALUES (
         $1, 
         (SELECT COUNT(*) FROM monthly_bills WHERE billing_period_id = $1),
         (SELECT COALESCE(SUM(gross_milk_amount), 0.00) FROM monthly_bills WHERE billing_period_id = $1),
         (SELECT COALESCE(SUM(net_payable_amount), 0.00) FROM monthly_bills WHERE billing_period_id = $1),
         (SELECT COALESCE(SUM(feed_purchases_debit), 0.00) FROM monthly_bills WHERE billing_period_id = $1),
         (SELECT COALESCE(SUM(advances_debit), 0.00) FROM monthly_bills WHERE billing_period_id = $1),
         (SELECT COALESCE(SUM(deductions_debit + other_debits_amount), 0.00) FROM monthly_bills WHERE billing_period_id = $1),
         (SELECT COALESCE(SUM(settled_payouts_amount), 0.00) FROM monthly_bills WHERE billing_period_id = $1),
         $2, $3, NOW()
       ) ON CONFLICT (billing_period_id) DO UPDATE SET
         snapshot_checksum = EXCLUDED.snapshot_checksum,
         finalized_at = NOW();`, [periodId, snapshotChecksum, finalizedByUserId]);
        // Update billing period status
        await dbConn.query(`UPDATE billing_periods SET
         status = 'FINALIZED',
         finalized_at = NOW(),
         finalized_by = $1,
         updated_at = NOW()
       WHERE id = $2;`, [finalizedByUserId, periodId]);
    }
    /**
     * 9. Adjust Bill (Controlled Audited Adjustment).
     * Authorized roles: Accountant, Center Manager, Dairy Owner, Super Admin.
     */
    static async adjustBill(billId, data, auth) {
        const allowedRoles = [
            UserRole.SUPER_ADMIN,
            UserRole.DAIRY_OWNER,
            UserRole.CENTER_MANAGER,
            UserRole.ACCOUNTANT,
        ];
        if (!allowedRoles.includes(auth.role)) {
            throw new ForbiddenError(`Actor with role '${auth.role}' is not authorized to adjust bills. Required: [${allowedRoles.join(', ')}]`, 'FORBIDDEN');
        }
        const dbConn = await this.getBillingDb(auth.organizationId || this.billOrganizationCache.get(billId));
        const billRes = await dbConn.query(`SELECT * FROM monthly_bills WHERE id = $1 FOR UPDATE;`, [billId]);
        if (billRes.rows.length === 0) {
            throw new NotFoundError(`Bill '${billId}' not found`);
        }
        const bill = billRes.rows[0];
        this.rememberBillOrganization(bill.id, bill.organization_id);
        this.rememberPeriodOrganization(bill.billing_period_id, bill.organization_id);
        this.assertTenantAndCenterAccess(auth, bill.organization_id, bill.center_id, false);
        const adjAmountPaise = toPaise(data.amount);
        const adjAmount = fromPaise(adjAmountPaise);
        return dbConn.withTransaction(async (client) => {
            // 1. Insert into monthly_bill_adjustments
            await client.query(`INSERT INTO monthly_bill_adjustments (
           bill_id, adjustment_type, amount, reason, authorized_by, created_at
         ) VALUES ($1, $2, $3, $4, $5, NOW());`, [billId, data.adjustmentType, adjAmount, data.reason, auth.userId]);
            // 2. Insert item into monthly_bill_items
            await client.query(`INSERT INTO monthly_bill_items (
           bill_id, item_type, item_date, amount, direction, description
         ) VALUES ($1, 'LEDGER_ADJUSTMENT', CURRENT_DATE, $2, $3, $4);`, [billId, adjAmount, data.adjustmentType, `Bill Adjustment: ${data.reason}`]);
            // 3. Recalculate bill balance in integer paise
            let newCreditsPaise = toPaise(bill.total_credits);
            let newDebitsPaise = toPaise(bill.total_debits);
            let otherCreditsPaise = toPaise(bill.other_credits_amount);
            let otherDebitsPaise = toPaise(bill.other_debits_amount);
            if (data.adjustmentType === 'CREDIT') {
                otherCreditsPaise += adjAmountPaise;
                newCreditsPaise += adjAmountPaise;
            }
            else {
                otherDebitsPaise += adjAmountPaise;
                newDebitsPaise += adjAmountPaise;
            }
            const opBalPaise = toPaise(bill.opening_balance);
            const settledPaise = toPaise(bill.settled_payouts_amount);
            const newClosingPaise = opBalPaise + newCreditsPaise - newDebitsPaise - settledPaise;
            const isNeg = newClosingPaise < 0;
            const netPayablePaise = Math.max(0, newClosingPaise);
            const amountDueToDairyPaise = Math.max(0, -newClosingPaise);
            const prevPaidPaise = toPaise(bill.amount_paid);
            const remainingPayablePaise = Math.max(0, netPayablePaise - prevPaidPaise);
            const nextPaymentStatus = remainingPayablePaise === 0 ? 'PAID' : prevPaidPaise > 0 ? 'PARTIALLY_PAID' : 'UNPAID';
            const otherCredits = fromPaise(otherCreditsPaise);
            const newCredits = fromPaise(newCreditsPaise);
            const otherDebits = fromPaise(otherDebitsPaise);
            const newDebits = fromPaise(newDebitsPaise);
            const newClosing = fromPaise(newClosingPaise);
            const netPayable = fromPaise(netPayablePaise);
            const amountDueToDairy = fromPaise(amountDueToDairyPaise);
            const remainingPayable = fromPaise(remainingPayablePaise);
            const newVersion = bill.version + 1;
            const updateRes = await client.query(`UPDATE monthly_bills SET
           other_credits_amount = $1,
           total_credits = $2,
           other_debits_amount = $3,
           total_debits = $4,
           closing_balance = $5,
           net_payable_amount = $6,
           amount_due_to_dairy = $7,
           remaining_payable = $8,
           payment_status = $9,
           is_negative_balance = $10,
           bill_status = 'CORRECTION_REQUIRED',
           version = $11,
           updated_at = NOW()
         WHERE id = $12
         RETURNING *;`, [
                otherCredits,
                newCredits,
                otherDebits,
                newDebits,
                newClosing,
                netPayable,
                amountDueToDairy,
                remainingPayable,
                nextPaymentStatus,
                isNeg,
                newVersion,
                billId,
            ]);
            return this.mapMonthlyBill(updateRes.rows[0]);
        });
    }
    /**
     * 10. Get Customer Statement Summary.
     * Enforces customer ownership: Customer A cannot access Customer B's statement.
     */
    static async getCustomerStatement(customerId, periodId, auth) {
        // Customer isolation check
        if (auth.actorType === 'CUSTOMER') {
            const allowedCustId = auth.customerProfile?.customerId || auth.userId;
            if (allowedCustId !== customerId) {
                throw new ForbiddenError('Customer accounts may only access their own profile and records', 'CUSTOMER_ISOLATION_VIOLATION');
            }
        }
        const dbConn = await this.getBillingDb(auth.organizationId || (periodId ? this.periodOrganizationCache.get(periodId) : undefined));
        // Resolve periodId if omitted (default to latest period for customer's center)
        let resolvedPeriodId = periodId;
        if (!resolvedPeriodId) {
            const custCenterRes = await dbConn.query(`SELECT primary_center_id, organization_id FROM customers WHERE id = $1;`, [customerId]);
            if (custCenterRes.rows.length === 0) {
                throw new NotFoundError(`Customer '${customerId}' was not found`);
            }
            this.assertTenantAndCenterAccess(auth, custCenterRes.rows[0].organization_id, undefined, false);
            const centerId = custCenterRes.rows[0].primary_center_id;
            const latestPeriodRes = await dbConn.query(`SELECT id, organization_id FROM billing_periods 
         WHERE center_id = $1 
         ORDER BY start_date DESC LIMIT 1;`, [centerId]);
            if (latestPeriodRes.rows.length === 0) {
                throw new NotFoundError(`No billing periods found for center '${centerId}'`);
            }
            resolvedPeriodId = latestPeriodRes.rows[0].id;
            this.rememberPeriodOrganization(resolvedPeriodId, latestPeriodRes.rows[0].organization_id);
        }
        const summary = await this.getCustomerStatementSummary(customerId, resolvedPeriodId, auth.organizationId);
        this.assertTenantAndCenterAccess(auth, summary.bill.organizationId, undefined, false);
        return summary;
    }
    /**
     * Internal helper to build CustomerStatementSummary data structure.
     */
    static async getCustomerStatementSummary(customerId, periodId, organizationId) {
        const dbConn = await this.getBillingDb(organizationId || this.periodOrganizationCache.get(periodId));
        // 1. Fetch Period
        const periodRes = await dbConn.query(`SELECT * FROM billing_periods WHERE id = $1;`, [periodId]);
        if (periodRes.rows.length === 0) {
            throw new NotFoundError(`Billing period '${periodId}' was not found`);
        }
        const period = periodRes.rows[0];
        this.rememberPeriodOrganization(period.id, period.organization_id);
        // 2. Fetch Customer & Center & Org
        const custRes = await dbConn.query(`SELECT c.*, dc.name as center_name, dc.code as center_code, o.name as org_name
       FROM customers c
       JOIN dairy_centers dc ON dc.id = c.primary_center_id
       JOIN organizations o ON o.id = c.organization_id
       WHERE c.id = $1;`, [customerId]);
        if (custRes.rows.length === 0) {
            throw new NotFoundError(`Customer '${customerId}' was not found`);
        }
        const cust = custRes.rows[0];
        // Mask mobile number: e.g. +91 98*** **234
        const rawMobile = cust.normalized_mobile_number || '';
        const maskedMobile = rawMobile.length > 7
            ? `${rawMobile.slice(0, 5)}****${rawMobile.slice(-3)}`
            : '****';
        // 3. Fetch or construct Bill
        let bill;
        let items = [];
        let adjustments = [];
        const billRes = await dbConn.query(`SELECT * FROM monthly_bills WHERE customer_id = $1 AND billing_period_id = $2;`, [customerId, periodId]);
        if (billRes.rows.length > 0) {
            bill = this.mapMonthlyBill(billRes.rows[0]);
            this.rememberBillOrganization(bill.id, bill.organizationId);
            // Items
            const itemsRes = await dbConn.query(`SELECT * FROM monthly_bill_items WHERE bill_id = $1 ORDER BY item_date ASC, created_at ASC;`, [bill.id]);
            items = itemsRes.rows.map(r => this.mapMonthlyBillItem(r));
            // Adjustments
            const adjRes = await dbConn.query(`SELECT * FROM monthly_bill_adjustments WHERE bill_id = $1 ORDER BY created_at ASC;`, [bill.id]);
            adjustments = adjRes.rows.map(r => ({
                id: r.id,
                billId: r.bill_id,
                adjustmentType: r.adjustment_type,
                amount: Number(r.amount),
                reason: r.reason,
                authorizedBy: r.authorized_by,
                createdAt: r.created_at,
            }));
        }
        else {
            // Real-time preview calculation if not yet persisted in monthly_bills
            const preview = await this.calculateCustomerStatementPreview(customerId, period, dbConn);
            bill = preview.bill;
            items = preview.items;
        }
        return {
            bill,
            customer: {
                id: cust.id,
                farmerCode: cust.farmer_code,
                fullName: cust.full_name,
                mobileNumber: cust.normalized_mobile_number,
                maskedMobileNumber: maskedMobile,
                bankName: cust.bank_name,
                bankAccountNumber: cust.bank_account_number,
                bankIfscCode: cust.bank_ifsc_code,
            },
            period: this.mapBillingPeriod(period),
            dairy: {
                organizationName: cust.org_name,
                centerName: cust.center_name,
                centerCode: cust.center_code,
            },
            milkBreakdown: {
                cow: {
                    totalQuantityKg: bill.totalCowMilkWeight,
                    collectionsCount: bill.cowCollectionsCount,
                    totalAmount: bill.totalCowMilkAmount,
                },
                buffalo: {
                    totalQuantityKg: bill.totalBuffaloMilkWeight,
                    collectionsCount: bill.buffaloCollectionsCount,
                    totalAmount: bill.totalBuffaloMilkAmount,
                },
                totalQuantityKg: bill.totalMilkWeight,
                totalCollectionsCount: bill.totalMilkCollectionsCount,
                totalAmount: bill.grossMilkAmount,
            },
            items,
            adjustments,
        };
    }
    /**
     * Helper to calculate a customer statement preview without saving to database.
     * Backed strictly by CanonicalFarmerAccountingService for 100% parity.
     */
    static async calculateCustomerStatementPreview(customerId, period, dbConn) {
        const conn = dbConn || (await this.getBillingDb(period?.organization_id || this.periodOrganizationCache.get(period?.id)));
        const rawStart = period.start_date instanceof Date ? period.start_date.toISOString().slice(0, 10) : String(period.start_date).slice(0, 10);
        const rawEnd = period.end_date instanceof Date ? period.end_date.toISOString().slice(0, 10) : String(period.end_date).slice(0, 10);
        const { periodStart, periodEnd } = validateStrictBillingPeriodDates(rawStart, rawEnd);
        const dairyTimezone = await resolveDairyTimezone(conn, period.organization_id);
        const canonical = await CanonicalFarmerAccountingService.calculateForFarmer(conn, {
            organizationId: period.organization_id,
            customerId,
            centerId: period.center_id,
            periodStart,
            periodEnd,
            dairyTimezone,
            includePendingInstallments: true,
        });
        const items = [];
        for (const m of canonical.milkCollections) {
            items.push({
                id: m.id,
                billId: 'preview',
                itemType: BillItemType.MILK_COLLECTION,
                referenceId: m.id,
                itemDate: m.businessDate,
                shiftType: m.shiftType,
                milkCategory: m.milkCategory,
                quantity: m.netWeight,
                measurementUnit: m.measurementUnit,
                fatPercentage: m.fatPercentage,
                snfPercentage: m.snfPercentage,
                ratePerUnit: m.appliedRatePerUnit,
                amount: m.amount,
                direction: 'CREDIT',
                description: `${m.milkCategory} Milk Collection (${m.shiftType || m.businessDate})`,
                createdAt: m.businessDate,
            });
        }
        for (const lt of canonical.ledgerLineItems) {
            items.push({
                id: lt.id,
                billId: 'preview',
                itemType: lt.billItemType,
                referenceId: lt.id,
                itemDate: lt.businessDate,
                quantity: 1,
                measurementUnit: 'UNIT',
                amount: lt.amount,
                direction: lt.direction,
                description: lt.description,
                createdAt: lt.businessDate,
            });
        }
        for (const inst of canonical.pendingDueInstallments) {
            items.push({
                id: inst.id,
                billId: 'preview',
                itemType: BillItemType.ADVANCE_RECOVERY,
                referenceId: inst.id,
                itemDate: inst.dueDate,
                quantity: 1,
                measurementUnit: 'UNIT',
                amount: inst.amount,
                direction: 'DEBIT',
                description: `Due advance installment #${inst.installmentNumber} (${inst.advanceNumber || inst.advanceId.slice(0, 8)})`,
                createdAt: inst.dueDate,
            });
        }
        const bill = {
            id: 'preview',
            billingPeriodId: period.id,
            customerId,
            centerId: period.center_id,
            organizationId: period.organization_id,
            billNumber: `PREVIEW-${customerId.slice(0, 8)}`,
            billStatus: BillStatus.DRAFT,
            paymentStatus: canonical.netPayablePaise <= 0 ? 'PAID' : 'UNPAID',
            amountPaid: 0,
            remainingPayable: canonical.netPayable,
            openingBalance: canonical.openingBalance,
            totalCowMilkWeight: canonical.cowWeight,
            totalCowMilkAmount: canonical.cowAmount,
            cowCollectionsCount: canonical.cowCount,
            totalBuffaloMilkWeight: canonical.buffaloWeight,
            totalBuffaloMilkAmount: canonical.buffaloAmount,
            buffaloCollectionsCount: canonical.buffaloCount,
            totalMilkCollectionsCount: canonical.collectionCount,
            totalMilkWeight: canonical.milkQuantity,
            grossMilkAmount: canonical.milkCollectionCredits,
            otherCreditsAmount: canonical.otherCredits,
            totalCredits: canonical.totalCredits,
            feedPurchasesDebit: canonical.feedPurchaseDebits,
            feedRepaymentCredits: canonical.feedRepaymentCredits,
            feedReturnCredits: canonical.feedReturnCredits,
            feedNetDebit: canonical.feedNetDebit,
            advancesDebit: canonical.legacyAdvanceDebits,
            advanceInstallmentDebit: canonical.advanceInstallmentDebits,
            deductionsDebit: canonical.otherAuthorizedDebits,
            otherDebitsAmount: canonical.otherDebits,
            totalDebits: canonical.totalDebits,
            settledPayoutsAmount: canonical.settledPayouts,
            pendingPayoutReservations: canonical.pendingPayoutReservations,
            closingBalance: canonical.closingBalance,
            netPayableAmount: canonical.netPayable,
            amountDueToDairy: canonical.amountDueToDairy,
            isNegativeBalance: canonical.isNegativeBalance,
            version: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        };
        return { bill, items };
    }
    /**
     * 11. Fetch or generate PDF statement for a bill.
     */
    static async getPdfStatement(billId, auth) {
        const dbConn = await this.getBillingDb(auth.organizationId || this.billOrganizationCache.get(billId));
        const billRes = await dbConn.query(`SELECT * FROM monthly_bills WHERE id = $1;`, [billId]);
        if (billRes.rows.length === 0) {
            throw new NotFoundError(`Bill '${billId}' not found`);
        }
        const bill = billRes.rows[0];
        this.rememberBillOrganization(bill.id, bill.organization_id);
        this.rememberPeriodOrganization(bill.billing_period_id, bill.organization_id);
        this.assertTenantAndCenterAccess(auth, bill.organization_id, bill.center_id, true);
        // Customer isolation check
        if (auth.actorType === 'CUSTOMER') {
            const allowedCustId = auth.customerProfile?.customerId || auth.userId;
            if (allowedCustId !== bill.customer_id) {
                throw new ForbiddenError('Customer accounts may only access their own statement PDFs', 'CUSTOMER_ISOLATION_VIOLATION');
            }
        }
        // If PDF already in durable or local storage, read it
        if (bill.pdf_storage_path) {
            const buffer = await DurableStatementStorage.getStatementBuffer(bill.pdf_storage_path);
            if (buffer) {
                const hash = bill.pdf_sha256_hash || crypto.createHash('sha256').update(buffer).digest('hex');
                return {
                    buffer,
                    filename: `${bill.bill_number}.pdf`,
                    sha256Hash: hash,
                };
            }
        }
        // Generate on the fly
        const statement = await this.getCustomerStatementSummary(bill.customer_id, bill.billing_period_id, bill.organization_id);
        const genResult = await PdfStatementGenerator.generate(statement);
        // Save hash and path
        await dbConn.query(`UPDATE monthly_bills SET pdf_storage_path = $1, pdf_sha256_hash = $2 WHERE id = $3;`, [genResult.storagePath, genResult.sha256Hash, billId]);
        return {
            buffer: genResult.buffer,
            filename: `${bill.bill_number}.pdf`,
            sha256Hash: genResult.sha256Hash,
        };
    }
    /**
     * Generates a short-lived authorized download link for a finalized statement.
     */
    static async getSignedStatementDownloadUrl(billId, auth, expiresInSeconds = 900) {
        const dbConn = await this.getBillingDb(auth.organizationId || this.billOrganizationCache.get(billId));
        const billRes = await dbConn.query('SELECT * FROM monthly_bills WHERE id = $1;', [billId]);
        if (billRes.rows.length === 0) {
            throw new NotFoundError(`Bill '${billId}' not found`);
        }
        const bill = billRes.rows[0];
        this.rememberBillOrganization(bill.id, bill.organization_id);
        this.rememberPeriodOrganization(bill.billing_period_id, bill.organization_id);
        this.assertTenantAndCenterAccess(auth, bill.organization_id, bill.center_id, true);
        // Access check
        if (auth.actorType === 'CUSTOMER') {
            const allowedCustId = auth.customerProfile?.customerId || auth.userId;
            if (bill.customer_id !== allowedCustId) {
                throw new ForbiddenError('Customer cannot access statements of other customers');
            }
        }
        if (!bill.pdf_storage_path) {
            // Generate statement first if missing
            await this.getPdfStatement(billId, auth);
            const reloaded = await dbConn.query('SELECT pdf_storage_path FROM monthly_bills WHERE id = $1;', [billId]);
            bill.pdf_storage_path = reloaded.rows[0]?.pdf_storage_path;
        }
        if (bill.pdf_storage_path) {
            return DurableStatementStorage.getSignedDownloadUrl(bill.pdf_storage_path, expiresInSeconds);
        }
        return null;
    }
    /**
     * Mapper helper for BillingPeriod.
     */
    static mapBillingPeriod(r) {
        return {
            id: r.id,
            organizationId: r.organization_id,
            centerId: r.center_id,
            periodName: r.period_name,
            startDate: r.start_date instanceof Date ? r.start_date.toISOString().slice(0, 10) : String(r.start_date),
            endDate: r.end_date instanceof Date ? r.end_date.toISOString().slice(0, 10) : String(r.end_date),
            cycleType: r.cycle_type,
            status: r.status,
            totalFarmersBilled: parseInt(r.total_farmers_billed || '0', 10),
            totalMilkWeight: Number(r.total_milk_weight || 0),
            totalGrossMilkAmount: Number(r.total_gross_milk_amount || 0),
            totalNetPayableAmount: Number(r.total_net_payable_amount || 0),
            generatedAt: r.generated_at,
            generatedBy: r.generated_by,
            approvedAt: r.approved_at,
            approvedBy: r.approved_by,
            finalizedAt: r.finalized_at,
            finalizedBy: r.finalized_by,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
        };
    }
    /**
     * Mapper helper for MonthlyBill.
     */
    static mapMonthlyBill(r) {
        const feedPurchasesPaise = toPaise(r.feed_purchases_debit);
        const feedRepaymentPaise = toPaise(r.feed_repayment_credits);
        const feedReturnPaise = toPaise(r.feed_return_credits);
        const netPayablePaise = toPaise(r.net_payable_amount);
        const closingPaise = toPaise(r.closing_balance);
        const amountPaidPaise = toPaise(r.amount_paid);
        const remainingPaise = r.remaining_payable != null ? toPaise(r.remaining_payable) : Math.max(0, netPayablePaise - amountPaidPaise);
        const rawPayStatus = String(r.payment_status ?? (netPayablePaise <= 0 ? 'PAID' : remainingPaise === 0 ? 'PAID' : amountPaidPaise > 0 ? 'PARTIALLY_PAID' : 'UNPAID')).toUpperCase();
        const paymentStatus = rawPayStatus === 'PAID'
            ? 'PAID'
            : rawPayStatus === 'PARTIALLY_PAID'
                ? 'PARTIALLY_PAID'
                : 'UNPAID';
        return {
            id: r.id,
            billingPeriodId: r.billing_period_id,
            customerId: r.customer_id,
            centerId: r.center_id,
            organizationId: r.organization_id,
            billNumber: r.bill_number,
            billStatus: r.bill_status,
            paymentStatus,
            amountPaid: fromPaise(amountPaidPaise),
            remainingPayable: fromPaise(remainingPaise),
            openingBalance: fromPaise(toPaise(r.opening_balance)),
            totalCowMilkWeight: Number(r.total_cow_milk_weight),
            totalCowMilkAmount: Number(r.total_cow_milk_amount),
            cowCollectionsCount: parseInt(r.cow_collections_count || '0', 10),
            totalBuffaloMilkWeight: Number(r.total_buffalo_milk_weight),
            totalBuffaloMilkAmount: Number(r.total_buffalo_milk_amount),
            buffaloCollectionsCount: parseInt(r.buffalo_collections_count || '0', 10),
            totalMilkCollectionsCount: parseInt(r.total_milk_collections_count || '0', 10),
            totalMilkWeight: Number(r.total_milk_weight),
            grossMilkAmount: Number(r.gross_milk_amount),
            otherCreditsAmount: Number(r.other_credits_amount),
            totalCredits: Number(r.total_credits),
            feedPurchasesDebit: fromPaise(feedPurchasesPaise),
            feedRepaymentCredits: fromPaise(feedRepaymentPaise),
            feedReturnCredits: fromPaise(feedReturnPaise),
            feedNetDebit: fromPaise(feedPurchasesPaise - feedRepaymentPaise - feedReturnPaise),
            advancesDebit: Number(r.advances_debit),
            advanceInstallmentDebit: fromPaise(toPaise(r.advance_installment_debit)),
            deductionsDebit: Number(r.deductions_debit),
            otherDebitsAmount: Number(r.other_debits_amount),
            totalDebits: Number(r.total_debits),
            settledPayoutsAmount: Number(r.settled_payouts_amount),
            pendingPayoutReservations: fromPaise(toPaise(r.pending_payout_reservations)),
            closingBalance: fromPaise(closingPaise),
            netPayableAmount: fromPaise(netPayablePaise),
            amountDueToDairy: r.amount_due_to_dairy != null ? fromPaise(toPaise(r.amount_due_to_dairy)) : fromPaise(Math.max(0, -closingPaise)),
            isNegativeBalance: Boolean(r.is_negative_balance ?? closingPaise < 0),
            pdfStoragePath: r.pdf_storage_path,
            pdfSha256Hash: r.pdf_sha256_hash,
            generatedAt: r.generated_at,
            generatedBy: r.generated_by,
            approvedAt: r.approved_at,
            approvedBy: r.approved_by,
            finalizedAt: r.finalized_at,
            finalizedBy: r.finalized_by,
            version: parseInt(r.version || '1', 10),
            createdAt: r.created_at,
            updatedAt: r.updated_at,
        };
    }
    /**
     * Mapper helper for MonthlyBillItem.
     */
    static mapMonthlyBillItem(r) {
        return {
            id: r.id,
            billId: r.bill_id,
            itemType: r.item_type,
            referenceId: r.reference_id,
            itemDate: r.item_date instanceof Date ? r.item_date.toISOString().slice(0, 10) : String(r.item_date),
            shiftType: r.shift_type,
            milkCategory: r.milk_category,
            quantity: Number(r.quantity),
            measurementUnit: r.measurement_unit || 'KG',
            fatPercentage: r.fat_percentage ? Number(r.fat_percentage) : null,
            snfPercentage: r.snf_percentage ? Number(r.snf_percentage) : null,
            ratePerUnit: r.rate_per_unit ? Number(r.rate_per_unit) : null,
            amount: Number(r.amount),
            direction: r.direction,
            description: r.description,
            createdAt: r.created_at,
        };
    }
}
//# sourceMappingURL=billing.service.js.map
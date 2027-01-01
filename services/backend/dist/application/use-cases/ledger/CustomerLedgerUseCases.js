import { CustomerNotFoundError, DomainValidationError } from '../../../domain/errors/index.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
export class GetCustomerKhataSummaryUseCase {
    ledgerRepo;
    constructor(ledgerRepo) {
        this.ledgerRepo = ledgerRepo;
    }
    async execute(customerId, organizationId) {
        if (!organizationId || !organizationId.trim()) {
            throw new DomainValidationError('Authenticated organization ID is required for customer ledger summary.', 'MISSING_ORGANIZATION_ID');
        }
        const account = await this.ledgerRepo.findByCustomer(customerId, organizationId);
        if (!account) {
            throw new CustomerNotFoundError(customerId);
        }
        return account.toKhataSummary();
    }
}
export class GetCustomerLedgerEntriesUseCase {
    ledgerRepo;
    constructor(ledgerRepo) {
        this.ledgerRepo = ledgerRepo;
    }
    async execute(customerId, limit = 50, offset = 0, organizationId) {
        if (!organizationId || !organizationId.trim()) {
            throw new DomainValidationError('Authenticated organization ID is required for customer ledger entries.', 'MISSING_ORGANIZATION_ID');
        }
        const entries = await this.ledgerRepo.listEntries(customerId, limit, offset, organizationId);
        return entries;
    }
}
export class GetCustomerBillsUseCase {
    async execute(customerId, limit = 12, organizationId) {
        if (!organizationId || !organizationId.trim()) {
            throw new DomainValidationError('Authenticated organization ID is required for customer bills lookup.', 'MISSING_ORGANIZATION_ID');
        }
        const cleanOrgId = organizationId.trim();
        const sql = `
      SELECT 
        mb.id,
        mb.bill_number,
        COALESCE(bp.start_date, mb.created_at) as billing_period_start,
        COALESCE(bp.end_date, mb.created_at) as billing_period_end,
        mb.opening_balance,
        mb.total_milk_weight as total_liters,
        mb.gross_milk_amount as gross_amount,
        COALESCE(mb.feed_purchases_debit, 0.00) as feed_purchases_debit,
        COALESCE(mb.feed_repayment_credits, 0.00) as feed_repayment_credits,
        COALESCE(mb.feed_return_credits, 0.00) as feed_return_credits,
        COALESCE(mb.advances_debit, 0.00) as advances_debit,
        COALESCE(mb.advance_installment_debit, 0.00) as advance_installment_debit,
        COALESCE(mb.deductions_debit, 0.00) as deductions_debit,
        COALESCE(mb.bonus_credits_amount, 0.00) as bonus_credits_amount,
        COALESCE(mb.other_credits_amount, 0.00) as other_credits_amount,
        COALESCE(mb.other_debits_amount, 0.00) as other_debits_amount,
        COALESCE(mb.settled_payouts_amount, 0.00) as settled_payouts_amount,
        COALESCE(mb.pending_payout_reservations, 0.00) as pending_payout_reservations,
        COALESCE(mb.total_credits, mb.gross_milk_amount) as total_credits,
        mb.total_debits as deductions_amount,
        mb.closing_balance,
        mb.net_payable_amount,
        COALESCE(mb.amount_due_to_dairy, GREATEST(0.00, -mb.closing_balance)) as amount_due_to_dairy,
        COALESCE(mb.is_negative_balance, mb.closing_balance < 0.00) as is_negative_balance,
        mb.bill_status,
        COALESCE(mb.payment_status, CASE WHEN mb.bill_status = 'PAID' THEN 'PAID' ELSE 'UNPAID' END) as payment_status,
        COALESCE(mb.amount_paid, 0.00) as amount_paid,
        COALESCE(mb.remaining_payable, mb.net_payable_amount) as remaining_payable,
        mb.paid_at,
        mb.last_payment_reference
      FROM monthly_bills mb
      LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
      JOIN customers c ON c.id = mb.customer_id
      WHERE (mb.customer_id = $1 OR c.global_customer_id = $1)
        AND mb.organization_id = $3
        AND c.organization_id = $3
      ORDER BY mb.created_at DESC
      LIMIT $2;
    `;
        const client = await tenantDbManager.getStrictTenantDb(cleanOrgId);
        const result = await client.query(sql, [customerId, limit, cleanOrgId]);
        const billIds = result.rows.map((r) => String(r.id)).filter(Boolean);
        const itemsByBillId = new Map();
        if (billIds.length > 0) {
            const ph = billIds.map((_, i) => `$${i + 1}`).join(', ');
            try {
                const itemsRes = await client.query(`SELECT mbi.id, mbi.bill_id, mbi.item_type, mbi.reference_id, mbi.item_date,
                  mbi.shift_type, mbi.milk_category, mbi.quantity, mbi.measurement_unit,
                  mbi.fat_percentage, mbi.snf_percentage, mbi.rate_per_unit,
                  mbi.amount, mbi.direction, mbi.description, mbi.created_at
           FROM monthly_bill_items mbi
           WHERE mbi.bill_id IN (${ph})
           ORDER BY mbi.item_date ASC, mbi.created_at ASC;`, billIds);
                for (const it of itemsRes.rows) {
                    const bid = String(it.bill_id);
                    if (!itemsByBillId.has(bid))
                        itemsByBillId.set(bid, []);
                    const itemDate = it.item_date instanceof Date
                        ? it.item_date.toISOString().split('T')[0]
                        : String(it.item_date || '').slice(0, 10);
                    itemsByBillId.get(bid).push({
                        id: it.id,
                        billId: it.bill_id,
                        itemType: it.item_type,
                        referenceId: it.reference_id ?? null,
                        itemDate,
                        date: itemDate,
                        shiftType: it.shift_type || null,
                        shift: it.shift_type || null,
                        milkCategory: it.milk_category || null,
                        quantity: it.quantity !== null && it.quantity !== undefined ? Number(it.quantity) : 0,
                        measurementUnit: it.measurement_unit || 'KG',
                        fatPercentage: it.fat_percentage != null ? Number(it.fat_percentage) : null,
                        snfPercentage: it.snf_percentage != null ? Number(it.snf_percentage) : null,
                        ratePerUnit: it.rate_per_unit != null ? Number(it.rate_per_unit) : null,
                        unitRate: it.rate_per_unit != null ? Number(it.rate_per_unit) : null,
                        amount: Number(it.amount || 0),
                        direction: it.direction,
                        description: it.description,
                    });
                }
            }
            catch { }
        }
        return result.rows.map((row) => {
            const feedPurchasesGross = Number(row.feed_purchases_debit ?? 0);
            const feedRepaymentCredits = Number(row.feed_repayment_credits ?? 0);
            const feedReturnCredits = Number(row.feed_return_credits ?? 0);
            const feedNetDebit = Number((feedPurchasesGross - feedRepaymentCredits - feedReturnCredits).toFixed(2));
            const advanceInstallmentDebit = Number(row.advance_installment_debit ?? 0);
            const advancesDebit = Number(row.advances_debit ?? 0);
            const itemizedOther = advancesDebit +
                advanceInstallmentDebit +
                Number(row.deductions_debit ?? 0) +
                Number(row.other_debits_amount ?? 0);
            const totalDeductions = Number(row.deductions_amount ?? 0);
            const otherDeductions = itemizedOther > 0
                ? Number(itemizedOther.toFixed(2))
                : Math.max(0, Number((totalDeductions - feedPurchasesGross).toFixed(2)));
            const billStatus = String(row.bill_status || 'GENERATED').toUpperCase();
            const paymentStatus = String(row.payment_status || 'UNPAID').toUpperCase();
            const paidAtIso = row.paid_at ? (row.paid_at instanceof Date ? row.paid_at.toISOString() : String(row.paid_at)) : null;
            return {
                id: row.id,
                billId: row.id,
                billNumber: row.bill_number,
                cycleStartDate: row.billing_period_start instanceof Date
                    ? row.billing_period_start.toISOString().split('T')[0]
                    : String(row.billing_period_start).slice(0, 10),
                cycleEndDate: row.billing_period_end instanceof Date
                    ? row.billing_period_end.toISOString().split('T')[0]
                    : String(row.billing_period_end).slice(0, 10),
                periodStart: row.billing_period_start instanceof Date
                    ? row.billing_period_start.toISOString().split('T')[0]
                    : String(row.billing_period_start).slice(0, 10),
                periodEnd: row.billing_period_end instanceof Date
                    ? row.billing_period_end.toISOString().split('T')[0]
                    : String(row.billing_period_end).slice(0, 10),
                cycleLabel: `Billing Period (${row.bill_number})`,
                openingBalance: Number(row.opening_balance ?? 0),
                totalLiters: Number(row.total_liters),
                grossAmount: Number(row.gross_amount),
                grossMilkAmount: Number(row.gross_amount),
                totalCredits: Number(row.total_credits ?? row.gross_amount),
                deductionsAmount: totalDeductions,
                feedPurchasesDebit: feedPurchasesGross,
                feedRepaymentCredits,
                feedReturnCredits,
                feedNetDebit,
                feedDeductions: feedNetDebit,
                otherDeductions,
                advancesDeduction: advancesDebit,
                advanceInstallmentDebit,
                bonusCreditsAmount: Number(row.bonus_credits_amount ?? 0),
                otherCreditsAmount: Number(row.other_credits_amount ?? 0),
                otherDebitsAmount: Number(row.other_debits_amount ?? 0),
                settledPayoutsAmount: Number(row.settled_payouts_amount ?? 0),
                pendingPayoutReservations: Number(row.pending_payout_reservations ?? 0),
                closingBalance: Number(row.closing_balance ?? row.net_payable_amount ?? 0),
                netPayableAmount: Number(row.net_payable_amount),
                amountDueToDairy: Number(row.amount_due_to_dairy ?? 0),
                isNegativeBalance: Boolean(row.is_negative_balance ?? Number(row.closing_balance ?? 0) < 0),
                amountPaid: Number(row.amount_paid ?? 0),
                remainingPayable: Number(row.remaining_payable ?? row.net_payable_amount ?? 0),
                billStatus,
                paymentStatus,
                // Keep status explicitly clear: PAID only if paymentStatus === 'PAID', else bill lifecycle status
                status: paymentStatus === 'PAID' ? 'PAID' : billStatus,
                paidAt: paidAtIso,
                lastPaymentReference: row.last_payment_reference || null,
                disbursedDate: paidAtIso ? new Date(paidAtIso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : undefined,
                items: itemsByBillId.get(String(row.id)) || [],
            };
        });
    }
}
//# sourceMappingURL=CustomerLedgerUseCases.js.map
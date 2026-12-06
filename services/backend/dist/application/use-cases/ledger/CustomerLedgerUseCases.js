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
        mb.total_milk_weight as total_liters,
        mb.gross_milk_amount as gross_amount,
        COALESCE(mb.feed_purchases_debit, 0.00) as feed_purchases_debit,
        COALESCE(mb.advances_debit, 0.00) as advances_debit,
        COALESCE(mb.deductions_debit, 0.00) as deductions_debit,
        COALESCE(mb.other_debits_amount, 0.00) as other_debits_amount,
        COALESCE(mb.settled_payouts_amount, 0.00) as settled_payouts_amount,
        mb.total_debits as deductions_amount,
        mb.net_payable_amount,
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
                const itemsRes = await client.query(`SELECT mbi.*,
                  mc.shift_type,
                  mc.milk_category,
                  mc.net_weight,
                  mc.fat_percentage,
                  mc.snf_percentage,
                  mc.clr_density,
                  mc.applied_rate_per_unit
           FROM monthly_bill_items mbi
           LEFT JOIN milk_collections mc ON mbi.source_type = 'MILK_COLLECTION' AND mc.id = mbi.source_id
           WHERE mbi.bill_id IN (${ph})
           ORDER BY mbi.item_date ASC, mbi.created_at ASC;`, billIds);
                for (const it of itemsRes.rows) {
                    const bid = String(it.bill_id);
                    if (!itemsByBillId.has(bid))
                        itemsByBillId.set(bid, []);
                    itemsByBillId.get(bid).push({
                        id: it.id,
                        date: it.item_date instanceof Date ? it.item_date.toISOString().split('T')[0] : String(it.item_date || ''),
                        sourceType: it.source_type,
                        sourceId: it.source_id,
                        description: it.description,
                        quantity: it.quantity !== null && it.quantity !== undefined ? Number(it.quantity) : (it.net_weight != null ? Number(it.net_weight) : null),
                        unitRate: it.unit_rate !== null && it.unit_rate !== undefined ? Number(it.unit_rate) : (it.applied_rate_per_unit != null ? Number(it.applied_rate_per_unit) : null),
                        amount: Number(it.amount || 0),
                        direction: it.direction,
                        shift: it.shift_type || null,
                        milkCategory: it.milk_category || null,
                        fat: it.fat_percentage != null ? Number(it.fat_percentage) : null,
                        snf: it.snf_percentage != null ? Number(it.snf_percentage) : null,
                        degree: it.clr_density != null ? Number(it.clr_density) : null,
                    });
                }
            }
            catch { }
        }
        return result.rows.map((row) => {
            const feedDeductions = Number(row.feed_purchases_debit ?? 0);
            const itemizedOther = Number(row.advances_debit ?? 0) +
                Number(row.deductions_debit ?? 0) +
                Number(row.other_debits_amount ?? 0);
            const totalDeductions = Number(row.deductions_amount ?? 0);
            const otherDeductions = itemizedOther > 0
                ? Number(itemizedOther.toFixed(2))
                : Math.max(0, Number((totalDeductions - feedDeductions).toFixed(2)));
            const billStatus = String(row.bill_status || 'GENERATED').toUpperCase();
            const paymentStatus = String(row.payment_status || 'UNPAID').toUpperCase();
            const paidAtIso = row.paid_at ? (row.paid_at instanceof Date ? row.paid_at.toISOString() : String(row.paid_at)) : null;
            return {
                id: row.id,
                billId: row.id,
                billNumber: row.bill_number,
                cycleStartDate: row.billing_period_start instanceof Date
                    ? row.billing_period_start.toISOString().split('T')[0]
                    : String(row.billing_period_start),
                cycleEndDate: row.billing_period_end instanceof Date
                    ? row.billing_period_end.toISOString().split('T')[0]
                    : String(row.billing_period_end),
                periodStart: row.billing_period_start instanceof Date
                    ? row.billing_period_start.toISOString().split('T')[0]
                    : String(row.billing_period_start),
                periodEnd: row.billing_period_end instanceof Date
                    ? row.billing_period_end.toISOString().split('T')[0]
                    : String(row.billing_period_end),
                cycleLabel: `Billing Period (${row.bill_number})`,
                totalLiters: Number(row.total_liters),
                grossAmount: Number(row.gross_amount),
                grossMilkAmount: Number(row.gross_amount),
                deductionsAmount: totalDeductions,
                feedDeductions,
                otherDeductions,
                advancesDeduction: Number(row.advances_debit ?? 0),
                settledPayoutsAmount: Number(row.settled_payouts_amount ?? 0),
                netPayableAmount: Number(row.net_payable_amount),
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
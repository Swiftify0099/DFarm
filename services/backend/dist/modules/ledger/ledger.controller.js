import { UserRole } from '@dfarm/shared-types';
import { LedgerService } from './ledger.service.js';
import { ApiResponse } from '../../shared/response/api-response.js';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError, } from '../../shared/errors/app-error.js';
import { assertNoClientTenantOverride, assertValidStrictTenantContext, withModuleTenantTransaction, } from '../shared/strict-tenant-context.js';
export class LedgerController {
    /**
     * GET /api/v1/ledger/entries (Farmer Passbook Stream - Strict Tenant Scoped)
     */
    static async getFarmerPassbookEntries(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const authoritativeOrgId = await assertValidStrictTenantContext(req.auth, {
                rejectPlatformRoles: true,
            });
            assertNoClientTenantOverride(req, authoritativeOrgId);
            const isFarmer = req.auth.actorType === 'CUSTOMER' || req.auth.role === UserRole.FARMER_CUSTOMER;
            const requestedCustomerId = (typeof req.query['customerId'] === 'string' && req.query['customerId'].trim()) ||
                (typeof req.params['customerId'] === 'string' && req.params['customerId'].trim()) ||
                undefined;
            const selfCustomerId = req.auth.customerProfile?.customerId || req.auth.userId;
            if (isFarmer) {
                if (requestedCustomerId && requestedCustomerId !== selfCustomerId) {
                    throw new ForbiddenError('Customers may only access their own passbook entries', 'CUSTOMER_ISOLATION_VIOLATION');
                }
            }
            const targetCustomerId = isFarmer ? selfCustomerId : requestedCustomerId;
            if (!targetCustomerId) {
                throw new BadRequestError('Customer identifier is required', 'CUSTOMER_ID_REQUIRED');
            }
            const mapped = await withModuleTenantTransaction(req.auth, async (client, organizationId) => {
                const custRes = await client.query(`SELECT id, primary_center_id, is_deleted
             FROM customers
             WHERE (id = $1 OR global_customer_id = $1)
               AND organization_id = $2
               AND is_deleted = FALSE
             LIMIT 1;`, [targetCustomerId, organizationId]);
                if (custRes.rows.length === 0) {
                    throw new NotFoundError(`Customer '${targetCustomerId}' was not found in authorized organization`, 'CUSTOMER_NOT_FOUND');
                }
                const customer = custRes.rows[0];
                const isDairyWideStaff = req.auth.role === UserRole.DAIRY_OWNER ||
                    req.auth.role === UserRole.DAIRY_ADMIN ||
                    req.auth.role === UserRole.ACCOUNTANT;
                if (!isFarmer && !isDairyWideStaff) {
                    if (customer.primary_center_id &&
                        Array.isArray(req.auth.centerIds) &&
                        req.auth.centerIds.length > 0 &&
                        !req.auth.centerIds.includes(customer.primary_center_id)) {
                        throw new ForbiddenError('Access denied for customer belonging to another collection center', 'CENTER_ACCESS_DENIED');
                    }
                }
                const txns = await client.query(`SELECT *
             FROM ledger_transactions
             WHERE customer_id = $1
               AND organization_id = $2
             ORDER BY created_at DESC;`, [customer.id, organizationId]);
                return txns.rows.map((tx) => {
                    const isCredit = tx.direction === 'CREDIT' ||
                        tx.transaction_type === 'MILK_COLLECTION' ||
                        tx.transaction_type === 'MILK_COLLECTION_CREDIT';
                    const amt = parseFloat(tx.amount) || 0;
                    const balance = parseFloat(tx.balance_after) || 0;
                    return {
                        id: tx.id,
                        organizationId: tx.organization_id,
                        customerId: tx.customer_id,
                        transactionType: tx.transaction_type,
                        type: isCredit
                            ? 'MILK_CREDIT'
                            : tx.transaction_type === 'FEED_PURCHASE' ||
                                tx.transaction_type === 'FEED_PURCHASE_DEBIT'
                                ? 'FEED_DEBIT'
                                : tx.transaction_type === 'CASH_ADVANCE' ||
                                    tx.transaction_type === 'CUSTOMER_ADVANCE_DEBIT' ||
                                    tx.transaction_type === 'ADVANCE_DEBIT'
                                    ? 'CASH_ADVANCE_DEBIT'
                                    : tx.transaction_type === 'PAYOUT' ||
                                        tx.transaction_type === 'BANK_TRANSFER' ||
                                        tx.transaction_type === 'PAYOUT_SETTLEMENT_DEBIT' ||
                                        tx.transaction_type === 'PAYMENT_PAYOUT_DEBIT'
                                        ? 'BANK_PAYOUT'
                                        : tx.transaction_type?.includes('REVERS')
                                            ? 'REVERSAL'
                                            : 'ADJUSTMENT',
                        transactionDate: tx.created_at
                            ? new Date(tx.created_at).toISOString()
                            : new Date().toISOString(),
                        direction: tx.direction,
                        amount: amt,
                        creditAmount: isCredit ? amt : 0,
                        debitAmount: !isCredit ? amt : 0,
                        balanceAfter: balance,
                        runningBalance: balance,
                        isReversed: Boolean(tx.is_reversed),
                        referenceEntity: tx.reference_entity,
                        referenceId: tx.reference_id,
                        description: tx.description || (isCredit ? 'Milk Collection Credit' : 'Deduction'),
                        createdAt: tx.created_at,
                    };
                });
            }, { rejectPlatformRoles: true });
            return ApiResponse.success(res, mapped, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * GET /api/v1/ledger/summary (Farmer Khata Summary - Strict Tenant Scoped)
     */
    static async getMySummary(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const authoritativeOrgId = await assertValidStrictTenantContext(req.auth, {
                rejectPlatformRoles: true,
            });
            assertNoClientTenantOverride(req, authoritativeOrgId);
            const customerId = req.auth.customerProfile?.customerId || req.auth.userId;
            const result = await LedgerService.getCustomerSummary(customerId, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 1. GET /api/v1/ledger/accounts
     */
    static async getAccounts(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.getAccounts(req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 2. GET /api/v1/customers/:customerId/ledger/summary OR /api/v1/ledger/:customerId/summary
     */
    static async getSummary(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.getCustomerSummary(customerId, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 3. GET /api/v1/customers/:customerId/ledger/transactions OR /api/v1/ledger/:customerId/transactions
     */
    static async getTransactions(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.getCustomerTransactions(customerId, req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 4. GET /api/v1/customers/:customerId/ledger/statement
     */
    static async getStatement(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.getCustomerStatement(customerId, req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 5. GET /api/v1/customers/:customerId/ledger (Combined overview with summary and recent transactions)
     */
    static async getCustomerLedger(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const summary = await LedgerService.getCustomerSummary(customerId, req.auth);
            const txns = await LedgerService.getCustomerTransactions(customerId, req.query, req.auth);
            return ApiResponse.success(res, { summary, ...txns }, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 6. POST /api/v1/ledger/:customerId/advances
     */
    static async createAdvance(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.createAdvance(customerId, req.body, req.auth);
            return ApiResponse.success(res, result, 201);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 7. POST /api/v1/ledger/advances/:advanceId/approve
     */
    static async approveAdvance(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { advanceId } = req.params;
            const result = await LedgerService.approveAdvance(advanceId, req.body.approvedAmount, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 8. POST /api/v1/ledger/advances/:advanceId/reject
     */
    static async rejectAdvance(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { advanceId } = req.params;
            const result = await LedgerService.rejectAdvance(advanceId, req.body.reason, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 9. POST /api/v1/ledger/advances/:advanceId/recover
     */
    static async recoverAdvance(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { advanceId } = req.params;
            const result = await LedgerService.recoverAdvance(advanceId, req.body, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 10. POST /api/v1/ledger/:customerId/deductions
     */
    static async createDeduction(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.createDeduction(customerId, req.body, req.auth);
            return ApiResponse.success(res, result, 201);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 11. POST /api/v1/ledger/:customerId/opening-balance
     */
    static async createOpeningBalance(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.createOpeningBalance(customerId, req.body, req.auth);
            return ApiResponse.success(res, result, 201);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 12. POST /api/v1/ledger/:customerId/adjustments
     */
    static async createAdjustment(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const { customerId } = req.params;
            const result = await LedgerService.createAdjustment(customerId, req.body, req.auth);
            return ApiResponse.success(res, result, 201);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 13. POST /api/v1/ledger/reconcile
     */
    static async reconcile(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const customerId = req.body.customerId || req.query.customerId;
            const centerId = req.body.centerId || req.query.centerId;
            const result = await LedgerService.reconcile(customerId, centerId, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 14. Reports
     */
    static async getBalancesReport(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.getCustomerBalancesReport(req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    static async getDailySummaryReport(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.getDailySummaryReport(req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    static async getCenterLiabilitiesReport(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.getCenterLiabilitiesReport(req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    static async getOutstandingAdvancesReport(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.getOutstandingAdvancesReport(req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    static async getTransactionRegisterReport(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.getTransactionRegisterReport(req.query, req.auth);
            return ApiResponse.success(res, result, 200);
        }
        catch (err) {
            next(err);
        }
    }
    /**
     * 15. Feed Debit Integration Contract Endpoint (For module handoff)
     */
    static async processFeedPurchase(req, res, next) {
        try {
            if (!req.auth)
                throw new UnauthorizedError('Authentication required');
            const result = await LedgerService.processFeedPurchaseDebit(req.body, req.auth);
            return ApiResponse.success(res, result, 201);
        }
        catch (err) {
            next(err);
        }
    }
}
//# sourceMappingURL=ledger.controller.js.map
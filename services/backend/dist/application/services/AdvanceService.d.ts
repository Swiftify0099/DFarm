import type pg from 'pg';
import { CustomerAdvanceDetailDTO, AdvanceRecoveryRecordDTO } from '@dfarm/shared-types';
export interface AdvanceActorContext {
    userId: string;
    role: string;
    actorType?: string;
    fullName?: string;
    centerId?: string | null;
    centerIds?: string[];
}
export declare class AdvanceService {
    private normalizeRole;
    private assertStaffActor;
    private assertStaffActorInTx;
    private resolveCustomerInTenant;
    private countOtherApprovers;
    listAdvances(organizationId: string, filters: {
        customerId?: string;
        centerId?: string;
        allowedCenterIds?: string[];
        status?: string;
        search?: string;
        limit?: number;
    }): Promise<CustomerAdvanceDetailDTO[]>;
    getAdvanceDetail(organizationId: string, advanceId: string, restrictToCustomerId?: string, allowedCenterIds?: string[]): Promise<{
        advance: CustomerAdvanceDetailDTO;
        recoveries: AdvanceRecoveryRecordDTO[];
    }>;
    getOutstandingReport(organizationId: string, centerId?: string | null, allowedCenterIds?: string[]): Promise<{
        summary: {
            pendingApprovalCount: number;
            activeCount: number;
            totalDisbursedPrincipal: number;
            totalRecovered: number;
            totalActiveOutstanding: number;
        };
        statusBreakdown: any[];
        activeAdvances: CustomerAdvanceDetailDTO[];
    }>;
    requestAdvance(organizationId: string, actor: AdvanceActorContext, input: {
        customerId: string;
        centerId?: string;
        requestedAmount: number;
        reason: string;
        recoveryType: 'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS' | 'MANUAL';
        installmentCount?: number | null;
        advanceDate?: string;
        idempotencyKey?: string;
    }): Promise<CustomerAdvanceDetailDTO>;
    approveAdvance(organizationId: string, advanceId: string, actor: AdvanceActorContext, input: {
        approvedAmount?: number;
        approvalNotes?: string;
        makerCheckerOverrideReason?: string | null;
        disburseImmediately?: boolean;
        disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
        disbursementReference?: string | null;
        idempotencyKey?: string;
    }): Promise<CustomerAdvanceDetailDTO>;
    rejectAdvance(organizationId: string, advanceId: string, actor: AdvanceActorContext, rejectionReason: string): Promise<CustomerAdvanceDetailDTO>;
    disburseAdvance(organizationId: string, advanceId: string, actor: AdvanceActorContext, input: {
        disbursementChannel?: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE';
        disbursementReference?: string | null;
        advanceDate?: string;
        idempotencyKey?: string;
    }): Promise<CustomerAdvanceDetailDTO>;
    recoverAdvanceInTransaction(tx: pg.PoolClient, organizationId: string, advanceId: string, actor: AdvanceActorContext, input: {
        amount: number;
        recoveryMode: 'BILL_DEDUCTION' | 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET';
        referenceBillId?: string | null;
        referenceNumber?: string | null;
        notes?: string | null;
        idempotencyKey: string;
    }): Promise<{
        recovery: AdvanceRecoveryRecordDTO;
        advance: CustomerAdvanceDetailDTO;
        isReplay: boolean;
    }>;
    recoverAdvance(organizationId: string, advanceId: string, actor: AdvanceActorContext, input: {
        amount: number;
        recoveryMode: 'BILL_DEDUCTION' | 'MANUAL_CASH' | 'MANUAL_ONLINE' | 'LEDGER_OFFSET';
        referenceBillId?: string | null;
        referenceNumber?: string | null;
        notes?: string | null;
        idempotencyKey: string;
    }): Promise<{
        recovery: AdvanceRecoveryRecordDTO;
        advance: CustomerAdvanceDetailDTO;
        isReplay: boolean;
    }>;
    reverseBillAdvanceRecoveriesInTransaction(tx: pg.PoolClient, organizationId: string, billId: string, actor: AdvanceActorContext, reason: string, idempotencyKey?: string): Promise<{
        billId: string;
        reversedCount: number;
        restoredAmount: number;
        isIdempotentReplay: boolean;
    }>;
    reverseManualAdvanceRecovery(organizationId: string, recoveryId: string, actor: AdvanceActorContext, input: {
        reversalReason: string;
        idempotencyKey?: string;
    }): Promise<{
        recovery: AdvanceRecoveryRecordDTO;
        advance: CustomerAdvanceDetailDTO;
        reversalLedgerTransactionId: string | null;
        reversalCashLedgerEntryId: string | null;
        isIdempotentReplay: boolean;
    }>;
}
export declare const advanceService: AdvanceService;
//# sourceMappingURL=AdvanceService.d.ts.map
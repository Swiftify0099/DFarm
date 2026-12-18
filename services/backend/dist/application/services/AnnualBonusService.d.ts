import { AnnualBonusAllocationDTO, AnnualBonusApprovalRecordDTO, AnnualBonusEligibilityRuleDTO, AnnualBonusPeriodDTO, AnnualBonusPostingFailureDTO, AnnualBonusReportSummaryDTO, AnnualBonusSchemeDTO, AnnualBonusSnapshotDTO, BonusMissingMeasurementPolicy, BonusPeriodType, BonusQualityGateMode, BonusSchemeType, FarmerBonusStatementDetailDTO } from '@dfarm/shared-types';
import { BonusEligibilityRuleConfig } from './BonusCalculationEngine.js';
export interface BonusActorContext {
    userId: string;
    role?: string;
    fullName?: string;
    centerId?: string | null;
    centerIds?: string[] | null;
}
export declare class AnnualBonusService {
    private resolveStaffActorInTx;
    private countOtherApprovers;
    private checkOrClaimIdempotency;
    private recordIdempotencyResult;
    private writeAuditAndApprovalInTx;
    listPeriods(organizationId: string, financialYear?: string): Promise<AnnualBonusPeriodDTO[]>;
    createPeriod(organizationId: string, actorOrId: string | BonusActorContext, input: {
        periodCode?: string;
        name: string;
        periodType?: BonusPeriodType | 'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM';
        financialYear: string;
        startDate: string;
        endDate: string;
    }): Promise<AnnualBonusPeriodDTO>;
    closePeriod(organizationId: string, periodId: string, actorOrId: string | BonusActorContext, input?: {
        closureNotes?: string | null;
        idempotencyKey?: string;
    }): Promise<AnnualBonusPeriodDTO>;
    reopenPeriod(organizationId: string, periodId: string, actorOrId: string | BonusActorContext, reason: string): Promise<AnnualBonusPeriodDTO>;
    listSchemes(organizationId: string, financialYear?: string): Promise<AnnualBonusSchemeDTO[]>;
    getSchemeDetail(organizationId: string, schemeId: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    listFarmerBonusStatements(organizationId: string, customerIdOrGlobal: string): Promise<FarmerBonusStatementDetailDTO[]>;
    getFarmerBonusStatementById(organizationId: string, allocationId: string, customerIdOrGlobal: string): Promise<FarmerBonusStatementDetailDTO>;
    generateFarmerBonusStatementPdf(organizationId: string, allocationId: string, customerIdOrGlobal: string, localeRaw?: unknown): Promise<{
        buffer: Buffer;
        filename: string;
    }>;
    private assertCenterScopeInTx;
    private upsertEligibilityRulesInTx;
    private computeAllocationsInTx;
    createScheme(organizationId: string, actorOrId: string | BonusActorContext, input: {
        periodId?: string | null;
        centerId?: string | null;
        name: string;
        schemeType?: BonusSchemeType | 'ANNUAL_BONUS' | 'INCENTIVE' | 'FESTIVAL_BONUS' | 'QUALITY_INCENTIVE';
        periodType?: BonusPeriodType | 'ANNUAL' | 'HALF_YEARLY' | 'QUARTERLY' | 'CUSTOM';
        description?: string | null;
        financialYear: string;
        startDate: string;
        endDate: string;
        milkCategoryFilter?: 'ALL' | 'COW' | 'BUFFALO';
        calculationModel: 'FIXED_AMOUNT' | 'PER_LITER' | 'QUALITY_BASED' | 'HYBRID';
        ledgerTransactionType?: 'CUSTOMER_INCENTIVE_CREDIT' | 'ANNUAL_BONUS_CREDIT';
        fixedAmountPerFarmer?: number;
        ratePerLiter?: number;
        minAvgFat?: number | null;
        minAvgSnf?: number | null;
        qualityBonusPerLiter?: number;
        bonusPercentage?: number;
        maxBonusPerFarmer?: number | null;
        minCollectionLiters?: number;
        minActiveDays?: number;
        minCollectionCount?: number;
        qualityGateMode?: BonusQualityGateMode | 'COMPONENT_ONLY' | 'FULL_SCHEME_GATE';
        missingMeasurementPolicy?: BonusMissingMeasurementPolicy | 'REJECT_IF_REQUIRED' | 'REQUIRE_ALL_MEASUREMENTS';
        cowRatePerLiter?: number | null;
        buffaloRatePerLiter?: number | null;
        cowQualityBonusPerLiter?: number | null;
        buffaloQualityBonusPerLiter?: number | null;
        cowMinAvgFat?: number | null;
        buffaloMinAvgFat?: number | null;
        cowMinAvgSnf?: number | null;
        buffaloMinAvgSnf?: number | null;
        eligibilityRules?: BonusEligibilityRuleConfig[];
        autoCalculate?: boolean;
        idempotencyKey?: string;
    }): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    updateScheme(organizationId: string, schemeId: string, actorOrId: string | BonusActorContext, input: Record<string, any>): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    recalculatePreview(organizationId: string, schemeId: string, actorOrId: string | BonusActorContext, idempotencyKey?: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    adjustAllocationAmount(organizationId: string, schemeId: string, allocationId: string, actorOrId: string | BonusActorContext, adjustedAmount: number, reason?: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    submitScheme(organizationId: string, schemeId: string, actorOrId: string | BonusActorContext, reviewNotes?: string | null): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    approveScheme(organizationId: string, schemeId: string, actor: BonusActorContext, input?: {
        approvalNotes?: string | null;
        makerCheckerOverrideReason?: string | null;
    }): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    rejectScheme(organizationId: string, schemeId: string, actor: BonusActorContext, reason: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    cancelScheme(organizationId: string, schemeId: string, actor: BonusActorContext, reason: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    postSchemeToLedger(organizationId: string, schemeId: string, actorOrId: string | BonusActorContext, options?: {
        idempotencyKey?: string;
        retryFailedOnly?: boolean;
    }): Promise<{
        postResult: {
            isReplay: boolean;
            totalPosted: number;
            postedCount: number;
            failedCount: number;
        };
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    reverseScheme(organizationId: string, schemeId: string, actorOrId: string | BonusActorContext, reason: string, idempotencyKey?: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    listPostingFailures(organizationId: string, schemeId: string): Promise<AnnualBonusPostingFailureDTO[]>;
    createNewSchemeVersion(organizationId: string, schemeId: string, actorOrId: string | BonusActorContext): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    reverseAllocation(organizationId: string, schemeId: string, allocationId: string, actorOrId: string | BonusActorContext, reason: string, idempotencyKey?: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        eligibilityRules: AnnualBonusEligibilityRuleDTO[];
        allocations: AnnualBonusAllocationDTO[];
        snapshots: AnnualBonusSnapshotDTO[];
        approvals: AnnualBonusApprovalRecordDTO[];
        postingFailures: AnnualBonusPostingFailureDTO[];
        auditTrail: any[];
    }>;
    verifyAllocationSnapshot(organizationId: string, schemeId: string, allocationId: string): Promise<{
        snapshot: AnnualBonusSnapshotDTO;
        verification: {
            matchesStoredAmount: boolean;
            matchesStoredEligibility: boolean;
            matchesSnapshotHash: boolean;
            reproducedAmount: number;
            reproducedFormulaSummary: string;
        };
        matchesStoredAmount: boolean;
        matchesStoredEligibility: boolean;
        matchesSnapshotHash: boolean;
        reproducedAmount: number;
        reproducedFormulaSummary: string;
    }>;
    getBonusAnalyticsReport(organizationId: string, filters?: {
        financialYear?: string;
        periodId?: string;
        centerId?: string;
    }): Promise<AnnualBonusReportSummaryDTO>;
    getBonusReportSummary(organizationId: string, financialYear?: string): Promise<AnnualBonusReportSummaryDTO>;
}
export declare const annualBonusService: AnnualBonusService;
//# sourceMappingURL=AnnualBonusService.d.ts.map
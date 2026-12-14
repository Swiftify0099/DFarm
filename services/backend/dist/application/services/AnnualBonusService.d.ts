import { AnnualBonusAllocationDTO, AnnualBonusSchemeDTO } from '@dfarm/shared-types';
export declare class AnnualBonusService {
    private countOtherApprovers;
    listSchemes(organizationId: string, financialYear?: string): Promise<AnnualBonusSchemeDTO[]>;
    getSchemeDetail(organizationId: string, schemeId: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    listFarmerBonusStatements(organizationId: string, customerIdOrGlobal: string): Promise<{
        schemeCode: any;
        schemeName: any;
        financialYear: any;
        startDate: string;
        endDate: string;
        calculationModel: any;
        schemeStatus: any;
        postedAt: string | null;
        id: string;
        schemeId: string;
        customerId: string;
        farmerCode?: string | null;
        customerName?: string | null;
        totalLiters: number;
        activeDays: number;
        avgFat?: number | null;
        avgSnf?: number | null;
        fixedComponent: number;
        volumeComponent: number;
        qualityComponent: number;
        calculatedAmount: number;
        adjustedAmount: number;
        finalBonusAmount: number;
        isEligible: boolean;
        ineligibilityReason?: string | null;
        ledgerTransactionId?: string | null;
        payoutStatus: "PREVIEW" | "APPROVED" | "POSTED" | "REVERSED";
    }[]>;
    private computeAllocationsInTx;
    createScheme(organizationId: string, actorId: string, input: {
        centerId?: string | null;
        name: string;
        financialYear: string;
        startDate: string;
        endDate: string;
        milkCategoryFilter: 'ALL' | 'COW' | 'BUFFALO';
        calculationModel: 'FIXED_AMOUNT' | 'PER_LITER' | 'QUALITY_BASED' | 'HYBRID';
        fixedAmountPerFarmer: number;
        ratePerLiter: number;
        minAvgFat?: number | null;
        minAvgSnf?: number | null;
        qualityBonusPerLiter: number;
        minCollectionLiters: number;
        minActiveDays: number;
    }): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    recalculatePreview(organizationId: string, schemeId: string, actorId: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    adjustAllocationAmount(organizationId: string, schemeId: string, allocationId: string, actorId: string, adjustedAmount: number, reason?: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    submitScheme(organizationId: string, schemeId: string, actorId: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    approveScheme(organizationId: string, schemeId: string, actor: {
        userId: string;
        role: string;
    }): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    postSchemeToLedger(organizationId: string, schemeId: string, actorId: string): Promise<{
        postResult: {
            isReplay: boolean;
            totalPosted: number;
            postedCount: number;
        };
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
    reverseScheme(organizationId: string, schemeId: string, actorId: string, reason: string): Promise<{
        scheme: AnnualBonusSchemeDTO;
        allocations: AnnualBonusAllocationDTO[];
        auditTrail: any[];
    }>;
}
export declare const annualBonusService: AnnualBonusService;
//# sourceMappingURL=AnnualBonusService.d.ts.map
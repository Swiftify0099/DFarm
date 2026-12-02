import { SnfFormulaConfigDTO } from '@dfarm/shared-types';
export declare class SnfFormulaService {
    /**
     * Returns active SNF derivation config for center (falling back to org-wide config, then IS 10083 standard).
     */
    getActiveFormula(organizationId: string, centerId?: string | null): Promise<SnfFormulaConfigDTO>;
    listFormulaHistory(organizationId: string, centerId?: string | null): Promise<SnfFormulaConfigDTO[]>;
    upsertFormula(params: {
        organizationId: string;
        centerId?: string | null;
        formulaName: string;
        clrDivisor: number;
        fatCoefficient: number;
        constantOffset: number;
        referenceTempC: number;
        tempCorrectionPerC: number;
        enableTempCorrection: boolean;
        minValidClr: number;
        maxValidClr: number;
        updatedBy?: string | null;
    }): Promise<SnfFormulaConfigDTO>;
}
export declare const snfFormulaService: SnfFormulaService;
//# sourceMappingURL=SnfFormulaService.d.ts.map
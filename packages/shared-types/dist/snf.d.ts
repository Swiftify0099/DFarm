export interface SnfFormulaConfigDTO {
    id?: string;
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
    versionNumber: number;
    isActive: boolean;
    updatedAt?: string;
}
export declare const DEFAULT_SNF_FORMULA_CONFIG: Omit<SnfFormulaConfigDTO, 'organizationId'>;
export interface DeriveSnfResult {
    snfPercentage: number;
    correctedClr: number;
    formulaExpression: string;
    formulaVersion: number;
}
/**
 * Computes SNF % from measured CLR and Fat % using the dairy's configured formula:
 * correctedClr = enableTempCorrection && tempC != null
 *   ? clr + (tempC - referenceTempC) * tempCorrectionPerC
 *   : clr
 * SNF = correctedClr / clrDivisor + fatCoefficient * fat + constantOffset
 */
export declare function deriveSnfFromClrAndFat(params: {
    clr: number;
    fat: number;
    temperatureC?: number | null;
    config?: Partial<SnfFormulaConfigDTO>;
}): DeriveSnfResult;
/**
 * Optionally derives implied CLR from SNF & FAT using the inverse formula only
 * when explicitly requested as a DERIVED value (never labelled MACHINE).
 */
export declare function deriveClrFromSnfAndFat(params: {
    snf: number;
    fat: number;
    config?: Partial<SnfFormulaConfigDTO>;
}): number;
//# sourceMappingURL=snf.d.ts.map
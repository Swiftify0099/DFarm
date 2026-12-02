// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// CONFIGURABLE SNF FORMULA & TEMPERATURE CORRECTION EVALUATION ENGINE
// ==============================================================================
import { roundHalfUp } from './rounding.js';
export const DEFAULT_SNF_FORMULA_CONFIG = {
    formulaName: 'Standard Richmond Modified (IS 10083)',
    clrDivisor: 4.0,
    fatCoefficient: 0.21,
    constantOffset: 0.36,
    referenceTempC: 27.0,
    tempCorrectionPerC: 0.2,
    enableTempCorrection: false,
    minValidClr: 18.0,
    maxValidClr: 38.0,
    versionNumber: 1,
    isActive: true,
};
/**
 * Computes SNF % from measured CLR and Fat % using the dairy's configured formula:
 * correctedClr = enableTempCorrection && tempC != null
 *   ? clr + (tempC - referenceTempC) * tempCorrectionPerC
 *   : clr
 * SNF = correctedClr / clrDivisor + fatCoefficient * fat + constantOffset
 */
export function deriveSnfFromClrAndFat(params) {
    const cfg = {
        ...DEFAULT_SNF_FORMULA_CONFIG,
        ...(params.config || {}),
    };
    if (!Number.isFinite(params.clr) || params.clr <= 0) {
        throw new RangeError('CLR value must be a finite positive number to derive SNF.');
    }
    if (!Number.isFinite(params.fat) || params.fat <= 0) {
        throw new RangeError('FAT % must be a finite positive number to derive SNF.');
    }
    if (!Number.isFinite(cfg.clrDivisor) || cfg.clrDivisor <= 0) {
        throw new RangeError('SNF formula CLR divisor must be positive.');
    }
    let correctedClr = params.clr;
    if (cfg.enableTempCorrection &&
        params.temperatureC !== undefined &&
        params.temperatureC !== null &&
        Number.isFinite(params.temperatureC)) {
        correctedClr = params.clr + (params.temperatureC - cfg.referenceTempC) * cfg.tempCorrectionPerC;
    }
    const rawSnf = correctedClr / cfg.clrDivisor + cfg.fatCoefficient * params.fat + cfg.constantOffset;
    const snfPercentage = roundHalfUp(rawSnf, 2);
    return {
        snfPercentage,
        correctedClr: roundHalfUp(correctedClr, 2),
        formulaExpression: `SNF = CLR/${cfg.clrDivisor} + ${cfg.fatCoefficient}*FAT + ${cfg.constantOffset}`,
        formulaVersion: cfg.versionNumber || 1,
    };
}
/**
 * Optionally derives implied CLR from SNF & FAT using the inverse formula only
 * when explicitly requested as a DERIVED value (never labelled MACHINE).
 */
export function deriveClrFromSnfAndFat(params) {
    const cfg = {
        ...DEFAULT_SNF_FORMULA_CONFIG,
        ...(params.config || {}),
    };
    const clr = (params.snf - cfg.fatCoefficient * params.fat - cfg.constantOffset) * cfg.clrDivisor;
    return roundHalfUp(clr, 1);
}
//# sourceMappingURL=snf.js.map
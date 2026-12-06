/**
 * DFarm Authoritative Commercial Round-Half-Up (ROUND_HALF_UP).
 * Eliminates IEEE 754 binary floating-point drift and guarantees exact decimal rounding.
 *
 * Uses BigInt decimal scaling for financial multiplication/rounding so binary products
 * like 10.55 * 40.10 (= 423.05499999999995 in IEEE 754) always evaluate to exact 423.06.
 */
/**
 * Converts a finite decimal number into exact integer scaled by 10^scale (ROUND_HALF_UP).
 */
export declare function toScaledInt(value: number, scale?: number): bigint;
/**
 * Commercial ROUND_HALF_UP to `decimals` decimal places.
 */
export declare function roundHalfUp(value: number, decimals?: number): number;
/**
 * Multiplies two finite numbers (e.g. quantity * rate) using exact BigInt decimal arithmetic
 * and rounds the product with ROUND_HALF_UP to `decimals` decimal places (default 2 = paise).
 * Guarantees zero IEEE 754 binary multiplication drift (e.g. 10.55 * 40.10 === 423.06).
 */
export declare function multiplyDecimalHalfUp(a: number, b: number, decimals?: number): number;
export declare function toPaiseHalfUp(value: number): number;
export declare function fromPaise(paise: number): number;
//# sourceMappingURL=rounding.d.ts.map
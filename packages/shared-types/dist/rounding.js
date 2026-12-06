/**
 * DFarm Authoritative Commercial Round-Half-Up (ROUND_HALF_UP).
 * Eliminates IEEE 754 binary floating-point drift and guarantees exact decimal rounding.
 *
 * Uses BigInt decimal scaling for financial multiplication/rounding so binary products
 * like 10.55 * 40.10 (= 423.05499999999995 in IEEE 754) always evaluate to exact 423.06.
 */
function parseDecimalToBigInt(value, targetScale) {
    const num = typeof value === 'string' ? Number(value) : value;
    if (typeof num !== 'number' || !Number.isFinite(num)) {
        throw new TypeError(`Invalid financial value: expected finite number, received ${value}`);
    }
    const str = typeof value === 'string' ? value.trim() : num.toFixed(Math.max(targetScale + 6, 10));
    const negative = str.startsWith('-');
    const unsigned = negative || str.startsWith('+') ? str.slice(1) : str;
    // Handle scientific notation safely
    const normalized = unsigned.includes('e') || unsigned.includes('E')
        ? Math.abs(num).toFixed(Math.max(targetScale + 6, 10))
        : unsigned;
    const [intPartRaw = '0', fracPartRaw = ''] = normalized.split('.');
    const intDigits = intPartRaw.replace(/\D/g, '') || '0';
    const fracDigits = fracPartRaw.replace(/\D/g, '');
    const padded = fracDigits.padEnd(targetScale + 1, '0');
    const mainFrac = padded.slice(0, targetScale);
    const nextDigit = Number(padded.charAt(targetScale) || '0');
    const remainingDigits = padded.slice(targetScale + 1);
    let scaled = BigInt(intDigits + mainFrac);
    // Half-up: round away from zero if nextDigit >= 5
    if (nextDigit > 5 || (nextDigit === 5 && (remainingDigits.length === 0 || /[0-9]/.test(remainingDigits)))) {
        scaled += 1n;
    }
    return negative ? -scaled : scaled;
}
/**
 * Converts a finite decimal number into exact integer scaled by 10^scale (ROUND_HALF_UP).
 */
export function toScaledInt(value, scale = 2) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`Invalid financial value: expected finite number, received ${value}`);
    }
    if (!Number.isInteger(scale) || scale < 0) {
        throw new RangeError(`Invalid scale parameter: expected non-negative integer, received ${scale}`);
    }
    // Use toPrecision(15) first to strip IEEE-754 representation noise like .05499999999995
    const cleanStr = Number(value.toPrecision(15)).toString();
    const strNorm = cleanStr.includes('e') || cleanStr.includes('E')
        ? value.toFixed(Math.min(20, scale + 8))
        : cleanStr;
    return parseDecimalToBigInt(strNorm, scale);
}
/**
 * Commercial ROUND_HALF_UP to `decimals` decimal places.
 */
export function roundHalfUp(value, decimals = 2) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`Invalid financial value: expected finite number, received ${value}`);
    }
    if (!Number.isInteger(decimals) || decimals < 0) {
        throw new RangeError(`Invalid decimals parameter: expected non-negative integer, received ${decimals}`);
    }
    const scaled = toScaledInt(value, decimals);
    const factor = 10 ** decimals;
    const result = Number(scaled) / factor;
    return Object.is(result, -0) ? 0 : result;
}
/**
 * Multiplies two finite numbers (e.g. quantity * rate) using exact BigInt decimal arithmetic
 * and rounds the product with ROUND_HALF_UP to `decimals` decimal places (default 2 = paise).
 * Guarantees zero IEEE 754 binary multiplication drift (e.g. 10.55 * 40.10 === 423.06).
 */
export function multiplyDecimalHalfUp(a, b, decimals = 2) {
    if (typeof a !== 'number' || !Number.isFinite(a) || typeof b !== 'number' || !Number.isFinite(b)) {
        throw new TypeError(`Invalid financial operands: received ${a} * ${b}`);
    }
    if (!Number.isInteger(decimals) || decimals < 0) {
        throw new RangeError(`Invalid decimals parameter: expected non-negative integer, received ${decimals}`);
    }
    const scaleA = 4;
    const scaleB = 4;
    const intA = toScaledInt(a, scaleA);
    const intB = toScaledInt(b, scaleB);
    const rawProduct = intA * intB; // scale = 8
    const negative = rawProduct < 0n;
    const absProduct = negative ? -rawProduct : rawProduct;
    const totalScale = scaleA + scaleB;
    if (decimals >= totalScale) {
        const up = absProduct * 10n ** BigInt(decimals - totalScale);
        const num = Number(negative ? -up : up) / 10 ** decimals;
        return Object.is(num, -0) ? 0 : num;
    }
    const dropScale = BigInt(totalScale - decimals);
    const divisor = 10n ** dropScale;
    const half = divisor / 2n;
    const roundedAbs = (absProduct + half) / divisor;
    const signed = negative ? -roundedAbs : roundedAbs;
    const result = Number(signed) / 10 ** decimals;
    return Object.is(result, -0) ? 0 : result;
}
export function toPaiseHalfUp(value) {
    return Number(toScaledInt(value, 2));
}
export function fromPaise(paise) {
    return Math.round(paise) / 100;
}
//# sourceMappingURL=rounding.js.map
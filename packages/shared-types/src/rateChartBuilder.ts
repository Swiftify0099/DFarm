// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// SHARED RATE CHART BUILDER & MATRIX VALIDATION UTILITIES
// Used across Dairy Admin, Collection PWA, and Expo Staff Mobile without duplicating rules.
// ==============================================================================

import type { PricingAxesMode } from './measurement.js';
import { roundHalfUp } from './rounding.js';

export type RateChartMilkCategory = 'COW' | 'BUFFALO';

export interface RateAxisBounds {
  fat: { min: number; max: number };
  snf: { min: number; max: number };
  degree: { min: number; max: number };
}

export interface RateChartBuilderCell {
  fatPercentage: number;
  snfPercentage: number | null;
  degreePercentage: number | null;
  ratePerUnit: number;
}

export interface EditableRateMatrixCell {
  id: string;
  fatPercentage: string;
  snfPercentage: string;
  degreePercentage: string;
  ratePerUnit: string;
  confidence?: number | null;
  status: 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID';
  reasons: string[];
}

export interface MeasurementBoundsOverride {
  fatMin?: number | null;
  fatMax?: number | null;
  snfMin?: number | null;
  snfMax?: number | null;
  degreeMin?: number | null;
  degreeMax?: number | null;
}

export function getRateMatrixAxisBounds(
  category: RateChartMilkCategory,
  override?: MeasurementBoundsOverride | null
): RateAxisBounds {
  const defaultFat = category === 'COW' ? { min: 1.5, max: 15.0 } : { min: 3.5, max: 15.0 };
  const defaultSnf = category === 'COW' ? { min: 5.0, max: 13.0 } : { min: 5.0, max: 13.0 };
  const defaultDegree = { min: 15.0, max: 45.0 };
  const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  return {
    fat: {
      min: isPos(override?.fatMin) ? override.fatMin : defaultFat.min,
      max: isPos(override?.fatMax) ? override.fatMax : defaultFat.max,
    },
    snf: {
      min: isPos(override?.snfMin) ? override.snfMin : defaultSnf.min,
      max: isPos(override?.snfMax) ? override.snfMax : defaultSnf.max,
    },
    degree: {
      min: isPos(override?.degreeMin) ? override.degreeMin : defaultDegree.min,
      max: isPos(override?.degreeMax) ? override.degreeMax : defaultDegree.max,
    },
  };
}

export function buildRateAxisSeries(
  minVal: number,
  maxVal: number,
  stepVal: number,
  maxCount = 70
): number[] {
  if (
    !Number.isFinite(minVal) ||
    !Number.isFinite(maxVal) ||
    !Number.isFinite(stepVal) ||
    stepVal <= 0 ||
    maxVal < minVal
  ) {
    return [];
  }
  const out: number[] = [];
  for (let v = minVal; v <= maxVal + 0.0001 && out.length < maxCount; v += stepVal) {
    out.push(roundHalfUp(v, 2));
  }
  return out;
}

export function makeRateCellKey(
  fat: number,
  snf: number | null,
  degree: number | null
): string {
  return `${fat.toFixed(2)}|${snf === null ? 'NONE' : snf.toFixed(2)}|${
    degree === null ? 'NONE' : degree.toFixed(2)
  }`;
}

export interface AutoFormulaCellParams {
  axesMode: PricingAxesMode;
  baseRate: number;
  baseFat: number;
  baseSnf?: number | null;
  baseDegree?: number | null;
  fatFactor: number;
  snfFactor?: number | null;
  degreeFactor?: number | null;
  minFloorRate?: number | null;
  fat: number;
  snf?: number | null;
  degree?: number | null;
}

export function computeAutoBuilderCellRate(params: AutoFormulaCellParams): number {
  let rate = params.baseRate + (params.fat - params.baseFat) * params.fatFactor;
  if (params.axesMode !== 'FAT_ONLY' && params.snf !== null && params.snf !== undefined) {
    rate += (params.snf - (params.baseSnf ?? 0)) * (params.snfFactor ?? 0);
  }
  if (
    params.axesMode === 'FAT_SNF_DEGREE' &&
    params.degree !== null &&
    params.degree !== undefined
  ) {
    rate += (params.degree - (params.baseDegree ?? 0)) * (params.degreeFactor ?? 0);
  }
  const floor =
    params.minFloorRate !== undefined &&
    params.minFloorRate !== null &&
    Number.isFinite(params.minFloorRate) &&
    params.minFloorRate > 0
      ? params.minFloorRate
      : 0.01;
  return roundHalfUp(Math.max(floor, rate), 2);
}

export interface GenerateAutoMatrixParams {
  milkCategory: RateChartMilkCategory;
  axesMode: PricingAxesMode;
  baseRate: number;
  baseFat: number;
  baseSnf?: number | null;
  baseDegree?: number | null;
  fatFactor: number;
  snfFactor?: number | null;
  degreeFactor?: number | null;
  minFloorRate?: number | null;
  minFat: number;
  maxFat: number;
  fatStep: number;
  minSnf?: number | null;
  maxSnf?: number | null;
  snfStep?: number | null;
  minDegree?: number | null;
  maxDegree?: number | null;
  degreeStep?: number | null;
  maxCells?: number;
}

export interface GeneratedAutoMatrixResult {
  fatValues: number[];
  snfValues: number[];
  degreeValues: number[];
  cells: RateChartBuilderCell[];
  errors: string[];
}

export function generateAutoRateMatrix(
  params: GenerateAutoMatrixParams
): GeneratedAutoMatrixResult {
  const maxCells = params.maxCells ?? 5000;
  const errors: string[] = [];

  if (!Number.isFinite(params.baseRate) || params.baseRate <= 0) {
    errors.push('Base rate must be a positive number.');
  }
  if (!Number.isFinite(params.baseFat)) {
    errors.push('Base Fat % must be a valid number.');
  }
  if (!Number.isFinite(params.fatFactor) || params.fatFactor <= 0) {
    errors.push('Fat factor must be greater than zero.');
  }
  if (params.axesMode !== 'FAT_ONLY') {
    if (
      params.snfFactor === null ||
      params.snfFactor === undefined ||
      !Number.isFinite(params.snfFactor) ||
      params.snfFactor < 0
    ) {
      errors.push('SNF factor must be zero or positive.');
    }
    if (params.baseSnf === null || params.baseSnf === undefined || !Number.isFinite(params.baseSnf)) {
      errors.push('Base SNF % is required for this pricing axes mode.');
    }
  }
  if (params.axesMode === 'FAT_SNF_DEGREE') {
    if (
      params.degreeFactor === null ||
      params.degreeFactor === undefined ||
      !Number.isFinite(params.degreeFactor) ||
      params.degreeFactor <= 0
    ) {
      errors.push('Degree (CLR) factor must be greater than zero for FAT_SNF_DEGREE mode.');
    }
    if (
      params.baseDegree === null ||
      params.baseDegree === undefined ||
      !Number.isFinite(params.baseDegree)
    ) {
      errors.push('Base Degree (CLR) is required for FAT_SNF_DEGREE mode.');
    }
  }

  const fatValues = buildRateAxisSeries(params.minFat, params.maxFat, params.fatStep);
  const snfValues =
    params.axesMode === 'FAT_ONLY'
      ? []
      : buildRateAxisSeries(params.minSnf ?? 0, params.maxSnf ?? 0, params.snfStep ?? 0);
  const degreeValues =
    params.axesMode === 'FAT_SNF_DEGREE'
      ? buildRateAxisSeries(params.minDegree ?? 0, params.maxDegree ?? 0, params.degreeStep ?? 0, 20)
      : [];

  if (fatValues.length === 0) errors.push('Fat axis range/step produced zero values.');
  if (params.axesMode !== 'FAT_ONLY' && snfValues.length === 0) {
    errors.push('SNF axis range/step produced zero values.');
  }
  if (params.axesMode === 'FAT_SNF_DEGREE' && degreeValues.length === 0) {
    errors.push('Degree (CLR) axis range/step produced zero values.');
  }

  const expectedCount =
    fatValues.length *
    (params.axesMode === 'FAT_ONLY' ? 1 : snfValues.length) *
    (params.axesMode === 'FAT_SNF_DEGREE' ? degreeValues.length : 1);

  if (expectedCount > maxCells) {
    errors.push(
      `Generated matrix has ${expectedCount} cells, exceeding the limit of ${maxCells}. Increase step size or narrow ranges.`
    );
    return { fatValues, snfValues, degreeValues, cells: [], errors };
  }

  if (errors.length > 0) {
    return { fatValues, snfValues, degreeValues, cells: [], errors };
  }

  const cells: RateChartBuilderCell[] = [];
  const dList = params.axesMode === 'FAT_SNF_DEGREE' ? degreeValues : [null];
  const sList = params.axesMode === 'FAT_ONLY' ? [null] : snfValues;

  for (const d of dList) {
    for (const f of fatValues) {
      for (const s of sList) {
        const ratePerUnit = computeAutoBuilderCellRate({
          axesMode: params.axesMode,
          baseRate: params.baseRate,
          baseFat: params.baseFat,
          baseSnf: params.baseSnf,
          baseDegree: params.baseDegree,
          fatFactor: params.fatFactor,
          snfFactor: params.snfFactor,
          degreeFactor: params.degreeFactor,
          minFloorRate: params.minFloorRate,
          fat: f,
          snf: s,
          degree: d,
        });
        cells.push({
          fatPercentage: f,
          snfPercentage: s,
          degreePercentage: d,
          ratePerUnit,
        });
      }
    }
  }

  return { fatValues, snfValues, degreeValues, cells, errors };
}

export function revalidateEditableRateRows(
  rows: EditableRateMatrixCell[],
  milkCategory: RateChartMilkCategory,
  axesMode: PricingAxesMode,
  boundsOverride?: MeasurementBoundsOverride | null
): {
  rows: EditableRateMatrixCell[];
  summary: {
    totalCells: number;
    validCount: number;
    uncertainCount: number;
    missingCount: number;
    invalidCount: number;
    duplicateCount: number;
  };
} {
  const bounds = getRateMatrixAxisBounds(milkCategory, boundsOverride);
  const coordCounts = new Map<string, number>();

  for (const row of rows) {
    const fStr = row.fatPercentage.trim();
    const sStr = row.snfPercentage.trim();
    const dStr = row.degreePercentage.trim();
    const f = fStr ? Math.round(Number(fStr) * 10) / 10 : NaN;
    const s = axesMode === 'FAT_ONLY' ? null : sStr ? Math.round(Number(sStr) * 10) / 10 : NaN;
    const d =
      axesMode === 'FAT_SNF_DEGREE' ? (dStr ? Math.round(Number(dStr) * 10) / 10 : NaN) : null;
    if (
      Number.isFinite(f) &&
      (s === null || Number.isFinite(s)) &&
      (d === null || Number.isFinite(d))
    ) {
      const k = `${f.toFixed(1)}_${s !== null ? s.toFixed(1) : 'NA'}_${d !== null ? d.toFixed(1) : 'NA'}`;
      coordCounts.set(k, (coordCounts.get(k) || 0) + 1);
    }
  }

  let validCount = 0;
  let uncertainCount = 0;
  let missingCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;

  const updated = rows.map((row) => {
    const reasons: string[] = [];
    let status: EditableRateMatrixCell['status'] = 'VALID';
    const fStr = row.fatPercentage.trim();
    const sStr = row.snfPercentage.trim();
    const dStr = row.degreePercentage.trim();
    const rStr = row.ratePerUnit.trim();

    const f = fStr ? Number(fStr) : NaN;
    const s = axesMode === 'FAT_ONLY' ? null : sStr ? Number(sStr) : NaN;
    const d = axesMode === 'FAT_SNF_DEGREE' ? (dStr ? Number(dStr) : NaN) : null;
    const r = rStr ? Number(rStr) : NaN;

    if (!fStr || !Number.isFinite(f)) {
      status = 'INVALID';
      reasons.push('Missing Fat %');
    } else if (Math.round(f * 10) / 10 < bounds.fat.min || Math.round(f * 10) / 10 > bounds.fat.max) {
      status = 'INVALID';
      reasons.push(`Fat ${f}% out of bounds (${bounds.fat.min}-${bounds.fat.max}%)`);
    }

    if (axesMode !== 'FAT_ONLY') {
      if (!sStr || s === null || !Number.isFinite(s)) {
        status = 'INVALID';
        reasons.push('Missing SNF %');
      } else if (
        Math.round(s * 10) / 10 < bounds.snf.min ||
        Math.round(s * 10) / 10 > bounds.snf.max
      ) {
        status = 'INVALID';
        reasons.push(`SNF ${s}% out of bounds (${bounds.snf.min}-${bounds.snf.max}%)`);
      }
    }

    if (axesMode === 'FAT_SNF_DEGREE') {
      if (!dStr || d === null || !Number.isFinite(d)) {
        status = 'INVALID';
        reasons.push('Missing Degree (CLR)');
      } else if (
        Math.round(d * 10) / 10 < bounds.degree.min ||
        Math.round(d * 10) / 10 > bounds.degree.max
      ) {
        status = 'INVALID';
        reasons.push(`Degree ${d} CLR out of bounds (${bounds.degree.min}-${bounds.degree.max})`);
      }
    }

    if (!rStr) {
      if (status === 'VALID') status = 'MISSING';
      reasons.push('Rate value missing');
    } else if (!Number.isFinite(r) || r <= 0 || r > 500) {
      status = 'INVALID';
      reasons.push('Rate must be > 0 and <= 500');
    }

    if (
      Number.isFinite(f) &&
      (s === null || Number.isFinite(s)) &&
      (d === null || Number.isFinite(d))
    ) {
      const rf = Math.round(f * 10) / 10;
      const rs = s !== null ? Math.round(s * 10) / 10 : null;
      const rd = d !== null ? Math.round(d * 10) / 10 : null;
      const k = `${rf.toFixed(1)}_${rs !== null ? rs.toFixed(1) : 'NA'}_${rd !== null ? rd.toFixed(1) : 'NA'}`;
      if ((coordCounts.get(k) || 0) > 1) {
        duplicateCount += 1;
        if (status === 'VALID') status = 'UNCERTAIN';
        reasons.push('Duplicate axis coordinate');
      }
    }

    if (status === 'VALID') validCount += 1;
    else if (status === 'UNCERTAIN') uncertainCount += 1;
    else if (status === 'MISSING') missingCount += 1;
    else invalidCount += 1;

    return { ...row, status, reasons };
  });

  return {
    rows: updated,
    summary: {
      totalCells: updated.length,
      validCount,
      uncertainCount,
      missingCount,
      invalidCount,
      duplicateCount,
    },
  };
}

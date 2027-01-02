import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateAuthoritativeMilkPrice,
  generateAutoRateMatrix,
  getShiftScheduleContext,
  revalidateEditableRateRows,
  validateMeasurementInputsAgainstConfig,
} from '@dfarm/shared-types';
import {
  COLLECTION_ELIGIBLE_DEVICE_TYPES,
  SHIFT_SCHEDULER_ADVISORY_LOCK_KEY,
  ShiftSessionScheduler,
} from '../dist/application/services/ShiftSessionScheduler.js';

test('D1 — Shift scheduler eligibility constants and lock key match contract', () => {
  assert.deepEqual(
    [...COLLECTION_ELIGIBLE_DEVICE_TYPES],
    ['COUNTER_TERMINAL', 'MOBILE_COLLECTOR']
  );
  assert.equal(SHIFT_SCHEDULER_ADVISORY_LOCK_KEY, 770107);
  assert.notEqual(SHIFT_SCHEDULER_ADVISORY_LOCK_KEY, 770104);
  const scheduler = new ShiftSessionScheduler();
  assert.equal(typeof scheduler.reconcileAllTenantsOnce, 'function');
  assert.equal(typeof scheduler.start, 'function');
  assert.equal(typeof scheduler.stop, 'function');
});

test('D1 — Shift boundaries: morning/evening open & close, closed intervals, midnight rollover, custom TZ & windows', () => {
  const ist = 'Asia/Kolkata';

  // 04:59 IST (23:29 UTC previous day) -> CLOSED, next MORNING at 05:00
  const beforeMorning = getShiftScheduleContext(new Date('2026-12-13T23:29:00.000Z'), ist);
  assert.equal(beforeMorning.isCollectionOpen, false);
  assert.equal(beforeMorning.shift, null);
  assert.equal(beforeMorning.businessDate, '2026-12-14');
  assert.equal(beforeMorning.nextShift, 'MORNING');

  // 05:00 IST (23:30 UTC previous day) -> MORNING open, business date rollover to 2026-12-14
  const morningStart = getShiftScheduleContext(new Date('2026-12-13T23:30:00.000Z'), ist);
  assert.equal(morningStart.isCollectionOpen, true);
  assert.equal(morningStart.shift, 'MORNING');
  assert.equal(morningStart.businessDate, '2026-12-14');

  // 12:00 IST (06:30 UTC) -> CLOSED gap
  const morningClose = getShiftScheduleContext(new Date('2026-12-14T06:30:00.000Z'), ist);
  assert.equal(morningClose.isCollectionOpen, false);
  assert.equal(morningClose.shift, null);
  assert.equal(morningClose.nextShift, 'EVENING');

  // 16:00 IST (10:30 UTC) -> EVENING open
  const eveningStart = getShiftScheduleContext(new Date('2026-12-14T10:30:00.000Z'), ist);
  assert.equal(eveningStart.isCollectionOpen, true);
  assert.equal(eveningStart.shift, 'EVENING');

  // 23:00 IST (17:30 UTC) -> CLOSED
  const eveningClose = getShiftScheduleContext(new Date('2026-12-14T17:30:00.000Z'), ist);
  assert.equal(eveningClose.isCollectionOpen, false);
  assert.equal(eveningClose.shift, null);
  assert.equal(eveningClose.nextShift, 'MORNING');

  // Custom shift windows: Morning 06:00..10:00, Evening 17:00..21:00
  const customClosed = getShiftScheduleContext(new Date('2026-12-14T05:00:00.000Z'), ist, {
    morningStartHour: 6,
    morningEndHour: 10,
    eveningStartHour: 17,
    eveningEndHour: 21,
  }); // 10:30 IST -> closed under custom window
  assert.equal(customClosed.isCollectionOpen, false);

  // Custom timezone: UTC vs Asia/Kolkata differ at 04:00 UTC (09:30 IST)
  const utcCtx = getShiftScheduleContext(new Date('2026-12-14T04:00:00.000Z'), 'UTC');
  const istCtx = getShiftScheduleContext(new Date('2026-12-14T04:00:00.000Z'), 'Asia/Kolkata');
  assert.equal(utcCtx.isCollectionOpen, false);
  assert.equal(istCtx.isCollectionOpen, true);
  assert.equal(istCtx.shift, 'MORNING');
});

test('D5 — Golden Pricing Parity: FAT_ONLY, FAT_SNF, FAT_SNF_DEGREE, COW, BUFFALO, rounding, bounds, errors', () => {
  // 1. Exact decimal rounding edge case (10.55 * 40.10 = 423.06, never 423.05)
  const roundRes = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'rc-round',
      versionId: 'v-round',
      versionNumber: 1,
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_ONLY',
      cells: [{ fat: 4.0, snf: null, degree: null, ratePerLiter: 40.1 }],
    },
    milkCategory: 'COW',
    weightLiters: 10.55,
    fatPercentage: 4.0,
  });
  assert.equal(roundRes.isValid, true);
  assert.equal(roundRes.ratePerLiter, 40.1);
  assert.equal(roundRes.totalAmount, 423.06);
  assert.equal(roundRes.calculationRule, 'EXACT_FAT_ONLY_CELL');

  // 2. FAT_SNF Buffalo Matrix exact cell
  const bufRes = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'rc-buf',
      versionId: 'v-buf',
      versionNumber: 2,
      milkCategory: 'BUFFALO',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      cells: [
        { fat: 6.0, snf: 8.5, degree: null, ratePerLiter: 49.3 },
        { fat: 7.0, snf: 9.0, degree: null, ratePerLiter: 60.5 },
      ],
    },
    milkCategory: 'BUFFALO',
    weightLiters: 12.5,
    fatPercentage: 7.0,
    snfPercentage: 9.0,
  });
  assert.equal(bufRes.isValid, true);
  assert.equal(bufRes.ratePerLiter, 60.5);
  assert.equal(bufRes.totalAmount, 756.25);

  // 3. Shared Auto Builder == Authoritative Two-Axis Formula across FAT_SNF_DEGREE
  const auto = generateAutoRateMatrix({
    milkCategory: 'COW',
    axesMode: 'FAT_SNF_DEGREE',
    baseRate: 36,
    baseFat: 3.5,
    baseSnf: 8.5,
    baseDegree: 28.0,
    fatFactor: 4.2,
    snfFactor: 1.8,
    degreeFactor: 0.5,
    minFloorRate: 1.0,
    minFat: 3.0,
    maxFat: 4.0,
    fatStep: 0.5,
    minSnf: 8.0,
    maxSnf: 9.0,
    snfStep: 0.5,
    minDegree: 26.0,
    maxDegree: 28.0,
    degreeStep: 2.0,
  });
  assert.equal(auto.errors.length, 0);
  assert.equal(auto.cells.length, 3 * 3 * 2);

  const probe = auto.cells.find(
    (c) => c.fatPercentage === 4.0 && c.snfPercentage === 9.0 && c.degreePercentage === 28.0
  );
  assert.ok(probe);
  const formulaRes = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'rc-deg',
      versionId: 'v-deg',
      versionNumber: 1,
      milkCategory: 'COW',
      pricingType: 'TWO_AXIS_FORMULA',
      axesMode: 'FAT_SNF_DEGREE',
      baseRate: 36,
      baseFat: 3.5,
      baseSnf: 8.5,
      baseDegree: 28.0,
      fatFactor: 4.2,
      snfFactor: 1.8,
      degreeFactor: 0.5,
    },
    milkCategory: 'COW',
    weightLiters: 5,
    fatPercentage: 4.0,
    snfPercentage: 9.0,
    degreeValue: 28.0,
  });
  assert.equal(formulaRes.isValid, true);
  assert.equal(formulaRes.ratePerLiter, probe.ratePerUnit);
  assert.equal(formulaRes.totalAmount, Number((probe.ratePerUnit * 5).toFixed(2)));

  // 4. Category mismatch rejected
  const mismatch = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'rc-cow',
      versionId: 'v-cow',
      versionNumber: 1,
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_ONLY',
      cells: [{ fat: 4.0, ratePerLiter: 40 }],
    },
    milkCategory: 'BUFFALO',
    weightLiters: 5,
    fatPercentage: 4.0,
  });
  assert.equal(mismatch.isValid, false);
  assert.equal(mismatch.errorCode, 'MILK_CATEGORY_MISMATCH');

  // 5. Missing cell rejected (never interpolates)
  const missing = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'rc-grid',
      versionId: 'v-grid',
      versionNumber: 1,
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      cells: [{ fat: 4.0, snf: 8.5, ratePerLiter: 40 }],
    },
    milkCategory: 'COW',
    weightLiters: 5,
    fatPercentage: 4.1,
    snfPercentage: 8.5,
  });
  assert.equal(missing.isValid, false);
  assert.equal(missing.errorCode, 'RATE_CELL_NOT_FOUND');

  // 6. Editable matrix validator catches missing, duplicate, invalid, out-of-bounds
  const validated = revalidateEditableRateRows(
    [
      { id: '1', fatPercentage: '4.0', snfPercentage: '8.5', degreePercentage: '', ratePerUnit: '42', status: 'VALID', reasons: [] },
      { id: '2', fatPercentage: '4.0', snfPercentage: '8.5', degreePercentage: '', ratePerUnit: '43', status: 'VALID', reasons: [] },
      { id: '3', fatPercentage: '4.5', snfPercentage: '8.5', degreePercentage: '', ratePerUnit: '', status: 'VALID', reasons: [] },
      { id: '4', fatPercentage: '15.0', snfPercentage: '8.5', degreePercentage: '', ratePerUnit: '-5', status: 'VALID', reasons: [] },
    ],
    'COW',
    'FAT_SNF'
  );
  assert.equal(validated.summary.duplicateCount, 2);
  assert.equal(validated.summary.missingCount, 1);
  assert.equal(validated.summary.invalidCount, 1);

  // 7. Measurement validation enforces FAT_ONLY (rejects SNF when disabled)
  const mv = validateMeasurementInputsAgainstConfig({
    config: {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: false,
      snfRequired: false,
      snfUsedForRate: false,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
    },
    milkCategory: 'COW',
    weightLiters: 10,
    fatPercentage: 4.0,
    snfPercentage: 8.5,
  });
  assert.equal(mv.isValid, false);
  assert.equal(mv.errorCode, 'DISALLOWED_MEASUREMENT_FIELD');

  // 8. FAT_SNF_DEGREE diagnostics for missing intermediate SNF (7.9% between 7.5% & 8.0%) and missing Degree axis cells
  const sparseDegRes = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'c-deg',
      versionId: 'v3',
      versionNumber: 3,
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF_DEGREE',
      cells: [
        { fat: 5.0, snf: 7.5, degree: 26.0, ratePerLiter: 39.5 },
        { fat: 5.0, snf: 8.0, degree: 26.0, ratePerLiter: 40.4 },
      ],
    },
    milkCategory: 'COW',
    weightLiters: 10,
    fatPercentage: 5.0,
    snfPercentage: 7.9,
    degreeValue: 26.0,
  });
  assert.equal(sparseDegRes.isValid, false);
  assert.equal(sparseDegRes.errorCode, 'RATE_CELL_NOT_FOUND');
  assert.match(sparseDegRes.errorMessage, /No approved rate cell found for COW at Fat=5%, SNF=7\.9%, Degree=26 in rate chart v3\./);
  assert.match(sparseDegRes.errorMessage, /Nearest configured SNF values at Fat=5%, Degree=26: 7\.5%, 8%/);

  const noDegAxisRes = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'c-nodeg',
      versionId: 'v3',
      versionNumber: 3,
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF_DEGREE',
      cells: [{ fat: 5.0, snf: 7.9, degree: null, ratePerLiter: 40.22 }],
    },
    milkCategory: 'COW',
    weightLiters: 10,
    fatPercentage: 5.0,
    snfPercentage: 7.9,
    degreeValue: 26.0,
  });
  assert.equal(noDegAxisRes.isValid, false);
  assert.equal(noDegAxisRes.errorCode, 'RATE_CELL_NOT_FOUND');
  assert.match(noDegAxisRes.errorMessage, /no Degree \(CLR\) axis values/);

  // 9. Continuous FAT_SNF_DEGREE formula resolves Fat=5.0, SNF=7.9, Degree=26 cleanly without missing-cell gaps
  const degFormulaRes = calculateAuthoritativeMilkPrice({
    chart: {
      chartId: 'c-deg-formula',
      versionId: 'v3',
      versionNumber: 3,
      milkCategory: 'COW',
      pricingType: 'TWO_AXIS_FORMULA',
      axesMode: 'FAT_SNF_DEGREE',
      baseRate: 36,
      baseFat: 3.5,
      baseSnf: 8.5,
      baseDegree: 28,
      fatFactor: 4.2,
      snfFactor: 1.8,
      degreeFactor: 0.5,
      cells: [],
    },
    milkCategory: 'COW',
    weightLiters: 10,
    fatPercentage: 5.0,
    snfPercentage: 7.9,
    degreeValue: 26.0,
  });
  assert.equal(degFormulaRes.isValid, true);
  assert.equal(degFormulaRes.ratePerLiter, 40.22);
  assert.equal(degFormulaRes.totalAmount, 402.2);
});

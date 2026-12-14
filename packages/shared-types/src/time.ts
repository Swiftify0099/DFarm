// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// AUTHORITATIVE DAIRY TIMEZONE, BUSINESS DATE & SHIFT RESOLUTION HELPERS
// ==============================================================================

export const DEFAULT_DAIRY_TIMEZONE = 'Asia/Kolkata';

export const DEFAULT_MORNING_SHIFT_START_HOUR = 5;
export const DEFAULT_MORNING_SHIFT_END_HOUR = 12;
export const DEFAULT_EVENING_SHIFT_START_HOUR = 16;
export const DEFAULT_EVENING_SHIFT_END_HOUR = 23;

export type ActiveShiftWindow = 'MORNING' | 'EVENING';

export interface ShiftScheduleBoundaries {
  morningStartHour?: number;
  morningEndHour?: number;
  eveningStartHour?: number;
  eveningEndHour?: number;
}

export interface NormalizedShiftScheduleBoundaries {
  morningStartHour: number;
  morningEndHour: number;
  eveningStartHour: number;
  eveningEndHour: number;
}

export interface ShiftScheduleContext {
  timezone: string;
  businessDate: string;
  hour: number;
  minute: number;
  second: number;
  shift: ActiveShiftWindow | null;
  isCollectionOpen: boolean;
  morningStartHour: number;
  morningEndHour: number;
  eveningStartHour: number;
  eveningEndHour: number;
  nextShift: ActiveShiftWindow;
  nextShiftStartHour: number;
  nextWindowLabel: string;
  nextWindowStartIso: string;
}

export function normalizeShiftBoundaries(
  boundaries?: ShiftScheduleBoundaries
): NormalizedShiftScheduleBoundaries {
  const mStart =
    boundaries?.morningStartHour !== undefined &&
    Number.isInteger(boundaries.morningStartHour) &&
    boundaries.morningStartHour >= 0 &&
    boundaries.morningStartHour <= 23
      ? boundaries.morningStartHour
      : DEFAULT_MORNING_SHIFT_START_HOUR;

  const mEnd =
    boundaries?.morningEndHour !== undefined &&
    Number.isInteger(boundaries.morningEndHour) &&
    boundaries.morningEndHour >= 1 &&
    boundaries.morningEndHour <= 24 &&
    boundaries.morningEndHour !== mStart
      ? boundaries.morningEndHour
      : DEFAULT_MORNING_SHIFT_END_HOUR;

  const eStart =
    boundaries?.eveningStartHour !== undefined &&
    Number.isInteger(boundaries.eveningStartHour) &&
    boundaries.eveningStartHour >= 0 &&
    boundaries.eveningStartHour <= 23
      ? boundaries.eveningStartHour
      : DEFAULT_EVENING_SHIFT_START_HOUR;

  const eEnd =
    boundaries?.eveningEndHour !== undefined &&
    Number.isInteger(boundaries.eveningEndHour) &&
    boundaries.eveningEndHour >= 1 &&
    boundaries.eveningEndHour <= 24 &&
    boundaries.eveningEndHour !== eStart
      ? boundaries.eveningEndHour
      : DEFAULT_EVENING_SHIFT_END_HOUR;

  return {
    morningStartHour: mStart,
    morningEndHour: mEnd,
    eveningStartHour: eStart,
    eveningEndHour: eEnd,
  };
}

function isHourInRange(hour: number, start: number, end: number): boolean {
  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatHourRangeLabel(hour24: number): string {
  return `${pad2(hour24 % 24)}:00`;
}

/**
 * Resolves a calendar YYYY-MM-DD business date inside the target dairy timezone
 * (defaults to Asia/Kolkata). Prevents UTC midnight drift between 00:00 and 05:30 IST.
 */
export function formatDateInTimeZone(
  dateOrIso: Date | string = new Date(),
  timeZone: string = DEFAULT_DAIRY_TIMEZONE
): string {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) {
    return formatDateInTimeZone(new Date(), timeZone);
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_DAIRY_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  }
}

/**
 * Extracts local date + 24h clock parts in the configured dairy timezone.
 */
export function getTimePartsInTimeZone(
  dateOrIso: Date | string = new Date(),
  timeZone: string = DEFAULT_DAIRY_TIMEZONE
): { businessDate: string; hour: number; minute: number; second: number; timezone: string } {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) {
    return getTimePartsInTimeZone(new Date(), timeZone);
  }
  let resolvedTz = timeZone || DEFAULT_DAIRY_TIMEZONE;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(d);
  } catch {
    resolvedTz = DEFAULT_DAIRY_TIMEZONE;
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(d);
  }
  const getPart = (type: string, fallback: string) =>
    parts.find((p) => p.type === type)?.value ?? fallback;
  const rawHour = Number(getPart('hour', '0'));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(getPart('minute', '0'));
  const second = Number(getPart('second', '0'));
  const businessDate = `${getPart('year', '1970')}-${getPart('month', '01')}-${getPart('day', '01')}`;
  return { businessDate, hour, minute, second, timezone: resolvedTz };
}

/**
 * Extracts 0-23 hour of day in the configured dairy timezone.
 */
export function getHourInTimeZone(
  dateOrIso: Date | string = new Date(),
  timeZone: string = DEFAULT_DAIRY_TIMEZONE
): number {
  return getTimePartsInTimeZone(dateOrIso, timeZone).hour;
}

/**
 * Determines canonical dairy shift ('MORNING' | 'EVENING' | null) in the dairy timezone.
 * Standard scheduled dairy windows (Asia/Kolkata default):
 * - Morning: [05:00..11:59:59] (opens at 05:00, closes at 12:00)
 * - Evening: [16:00..22:59:59] (opens at 16:00, closes at 23:00)
 * Outside these active windows (12:00..15:59:59 and 23:00..04:59:59), returns null.
 */
export function resolveShiftInTimeZone(
  dateOrIso: Date | string = new Date(),
  timeZone: string = DEFAULT_DAIRY_TIMEZONE,
  boundaries?: ShiftScheduleBoundaries
): ActiveShiftWindow | null {
  const hour = getHourInTimeZone(dateOrIso, timeZone);
  const { morningStartHour, morningEndHour, eveningStartHour, eveningEndHour } =
    normalizeShiftBoundaries(boundaries);

  if (isHourInRange(hour, morningStartHour, morningEndHour)) {
    return 'MORNING';
  }
  if (isHourInRange(hour, eveningStartHour, eveningEndHour)) {
    return 'EVENING';
  }
  return null;
}

function computeNextShiftStartIso(
  baseDate: Date,
  timeZone: string,
  targetHour: number,
  addDays: number
): string {
  const parts = getTimePartsInTimeZone(baseDate, timeZone);
  const secondsIntoDay = parts.hour * 3600 + parts.minute * 60 + parts.second;
  const msPastZeroSeconds = baseDate.getTime() % 1000;
  const localMidnightMs = baseDate.getTime() - msPastZeroSeconds - secondsIntoDay * 1000;
  let candidateMs = localMidnightMs + addDays * 86400 * 1000 + targetHour * 3600 * 1000;
  // Correct if DST offset shifted between midnight and targetHour
  const check = getTimePartsInTimeZone(new Date(candidateMs), timeZone);
  let hourDiff = targetHour - check.hour;
  if (hourDiff > 12) hourDiff -= 24;
  if (hourDiff < -12) hourDiff += 24;
  if (hourDiff !== 0 || check.minute !== 0) {
    candidateMs += hourDiff * 3600 * 1000 - check.minute * 60 * 1000 - check.second * 1000;
  }
  return new Date(candidateMs).toISOString();
}

/**
 * Computes full authoritative shift schedule context including closed-hours detection
 * and exact next collection window start information.
 */
export function getShiftScheduleContext(
  dateOrIso: Date | string = new Date(),
  timeZone: string = DEFAULT_DAIRY_TIMEZONE,
  boundaries?: ShiftScheduleBoundaries
): ShiftScheduleContext {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = getTimePartsInTimeZone(safeDate, timeZone);
  const norm = normalizeShiftBoundaries(boundaries);
  const shift = resolveShiftInTimeZone(safeDate, parts.timezone, norm);

  let nextShift: ActiveShiftWindow;
  let nextShiftStartHour: number;
  let addDays = 0;

  if (shift === 'MORNING') {
    nextShift = 'EVENING';
    nextShiftStartHour = norm.eveningStartHour;
    addDays = norm.eveningStartHour > parts.hour ? 0 : 1;
  } else if (shift === 'EVENING') {
    nextShift = 'MORNING';
    nextShiftStartHour = norm.morningStartHour;
    addDays = 1;
  } else {
    // Closed period: distinguish midday gap (after morning end & before evening start) vs night/early morning
    if (parts.hour >= norm.morningEndHour && parts.hour < norm.eveningStartHour) {
      nextShift = 'EVENING';
      nextShiftStartHour = norm.eveningStartHour;
      addDays = 0;
    } else if (parts.hour < norm.morningStartHour) {
      nextShift = 'MORNING';
      nextShiftStartHour = norm.morningStartHour;
      addDays = 0;
    } else {
      nextShift = 'MORNING';
      nextShiftStartHour = norm.morningStartHour;
      addDays = 1;
    }
  }

  const nextWindowStartIso = computeNextShiftStartIso(
    safeDate,
    parts.timezone,
    nextShiftStartHour,
    addDays
  );
  const nextShiftDisplay = nextShift === 'MORNING' ? 'Morning' : 'Evening';
  const nextWindowLabel = `${nextShiftDisplay} shift opens at ${formatHourRangeLabel(nextShiftStartHour)}`;

  return {
    timezone: parts.timezone,
    businessDate: parts.businessDate,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
    shift,
    isCollectionOpen: shift !== null,
    morningStartHour: norm.morningStartHour,
    morningEndHour: norm.morningEndHour,
    eveningStartHour: norm.eveningStartHour,
    eveningEndHour: norm.eveningEndHour,
    nextShift,
    nextShiftStartHour,
    nextWindowLabel,
    nextWindowStartIso,
  };
}

/**
 * Formats an ISO timestamp for display inside the dairy timezone.
 */
export function formatDateTimeInTimeZone(
  dateOrIso: Date | string,
  timeZone: string = DEFAULT_DAIRY_TIMEZONE
): string {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return String(dateOrIso || '');
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

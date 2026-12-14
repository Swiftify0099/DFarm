export declare const DEFAULT_DAIRY_TIMEZONE = "Asia/Kolkata";
export declare const DEFAULT_MORNING_SHIFT_START_HOUR = 5;
export declare const DEFAULT_MORNING_SHIFT_END_HOUR = 12;
export declare const DEFAULT_EVENING_SHIFT_START_HOUR = 16;
export declare const DEFAULT_EVENING_SHIFT_END_HOUR = 23;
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
export declare function normalizeShiftBoundaries(boundaries?: ShiftScheduleBoundaries): NormalizedShiftScheduleBoundaries;
/**
 * Resolves a calendar YYYY-MM-DD business date inside the target dairy timezone
 * (defaults to Asia/Kolkata). Prevents UTC midnight drift between 00:00 and 05:30 IST.
 */
export declare function formatDateInTimeZone(dateOrIso?: Date | string, timeZone?: string): string;
/**
 * Extracts local date + 24h clock parts in the configured dairy timezone.
 */
export declare function getTimePartsInTimeZone(dateOrIso?: Date | string, timeZone?: string): {
    businessDate: string;
    hour: number;
    minute: number;
    second: number;
    timezone: string;
};
/**
 * Extracts 0-23 hour of day in the configured dairy timezone.
 */
export declare function getHourInTimeZone(dateOrIso?: Date | string, timeZone?: string): number;
/**
 * Determines canonical dairy shift ('MORNING' | 'EVENING' | null) in the dairy timezone.
 * Standard scheduled dairy windows (Asia/Kolkata default):
 * - Morning: [05:00..11:59:59] (opens at 05:00, closes at 12:00)
 * - Evening: [16:00..22:59:59] (opens at 16:00, closes at 23:00)
 * Outside these active windows (12:00..15:59:59 and 23:00..04:59:59), returns null.
 */
export declare function resolveShiftInTimeZone(dateOrIso?: Date | string, timeZone?: string, boundaries?: ShiftScheduleBoundaries): ActiveShiftWindow | null;
/**
 * Computes full authoritative shift schedule context including closed-hours detection
 * and exact next collection window start information.
 */
export declare function getShiftScheduleContext(dateOrIso?: Date | string, timeZone?: string, boundaries?: ShiftScheduleBoundaries): ShiftScheduleContext;
/**
 * Formats an ISO timestamp for display inside the dairy timezone.
 */
export declare function formatDateTimeInTimeZone(dateOrIso: Date | string, timeZone?: string): string;
//# sourceMappingURL=time.d.ts.map
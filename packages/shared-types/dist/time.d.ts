export declare const DEFAULT_DAIRY_TIMEZONE = "Asia/Kolkata";
/**
 * Resolves a calendar YYYY-MM-DD business date inside the target dairy timezone
 * (defaults to Asia/Kolkata). Prevents UTC midnight drift between 00:00 and 05:30 IST.
 */
export declare function formatDateInTimeZone(dateOrIso?: Date | string, timeZone?: string): string;
/**
 * Extracts 0-23 hour of day in the configured dairy timezone.
 */
export declare function getHourInTimeZone(dateOrIso?: Date | string, timeZone?: string): number;
/**
 * Determines canonical dairy shift ('MORNING' | 'EVENING') in the dairy timezone.
 * Standard Indian dairy windows: Morning [04:00..14:59], Evening [15:00..03:59].
 * Supports configurable dairy shift boundaries (morningStartHour, morningEndHour).
 */
export declare function resolveShiftInTimeZone(dateOrIso?: Date | string, timeZone?: string, boundaries?: {
    morningStartHour?: number;
    morningEndHour?: number;
}): 'MORNING' | 'EVENING';
/**
 * Formats an ISO timestamp for display inside the dairy timezone.
 */
export declare function formatDateTimeInTimeZone(dateOrIso: Date | string, timeZone?: string): string;
//# sourceMappingURL=time.d.ts.map
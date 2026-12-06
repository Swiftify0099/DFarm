import { Request } from 'express';
/**
 * Validates and resolves the activation endpoint URL for Dairy Admin activation emails.
 * Priority:
 *  1. PUBLIC_ACTIVATION_URL (authoritative activation URL, e.g. https://superadmin.pankajye5656.workers.dev/activate)
 *  2. PUBLIC_WEB_URL (portal base URL fallback if PUBLIC_ACTIVATION_URL is unset)
 *  3. Verified non-loopback request Origin or CORS-allowlisted portal origin in production
 *  4. Localhost dev default in non-production
 */
export declare function resolveInvitationActivationBaseUrl(req?: Request): string;
export interface DairyDirectorySelectOptions {
    includeTimezone?: boolean;
    includeShiftHours?: boolean;
}
export declare function buildDairyDirectorySelect(options?: DairyDirectorySelectOptions | boolean): string;
export declare function isMissingTimezoneColumnError(err: unknown): boolean;
export declare function queryDairyDirectory(whereAndOrderClause: string, params: unknown[], queryable?: {
    query: (text: string, values?: unknown[]) => Promise<any>;
}): Promise<any>;
export declare const dairiesRoutes: import("express-serve-static-core").Router;
//# sourceMappingURL=dairies.routes.d.ts.map
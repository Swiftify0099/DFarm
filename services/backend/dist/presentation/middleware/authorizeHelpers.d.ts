import { checkEffectivePermission, getCombinedRoleDefaults } from '../../application/services/PermissionService.js';
export { checkEffectivePermission, getCombinedRoleDefaults };
/**
 * Backward-compatible read view backed directly by PermissionService single source of truth.
 */
export declare const LEGACY_DEFAULT_ROLE_MAP_PROXY: Record<string, string[]>;
export declare function isMilkBuyerActor(user?: {
    role?: string | null;
} | null): boolean;
//# sourceMappingURL=authorizeHelpers.d.ts.map
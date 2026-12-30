import {
  checkEffectivePermission,
  getCombinedRoleDefaults,
} from '../../application/services/PermissionService.js';

export { checkEffectivePermission, getCombinedRoleDefaults };

/**
 * Backward-compatible read view backed directly by PermissionService single source of truth.
 */
export const LEGACY_DEFAULT_ROLE_MAP_PROXY: Record<string, string[]> = {
  SUPER_ADMIN: getCombinedRoleDefaults('SUPER_ADMIN'),
  PLATFORM_OPERATOR: getCombinedRoleDefaults('PLATFORM_OPERATOR'),
  PRIMARY_DAIRY_ADMIN: getCombinedRoleDefaults('PRIMARY_DAIRY_ADMIN'),
  DAIRY_OWNER: getCombinedRoleDefaults('DAIRY_OWNER'),
  DAIRY_ADMIN: getCombinedRoleDefaults('DAIRY_ADMIN'),
  CENTER_MANAGER: getCombinedRoleDefaults('CENTER_MANAGER'),
  ACCOUNTANT: getCombinedRoleDefaults('ACCOUNTANT'),
  REGISTRATION_OFFICER: getCombinedRoleDefaults('REGISTRATION_OFFICER'),
  COLLECTION_OPERATOR: getCombinedRoleDefaults('COLLECTION_OPERATOR'),
  SUPERVISOR: getCombinedRoleDefaults('SUPERVISOR'),
  INVENTORY_MANAGER: getCombinedRoleDefaults('INVENTORY_MANAGER'),
  FARMER_CUSTOMER: getCombinedRoleDefaults('FARMER_CUSTOMER'),
  GUEST_FARMER: getCombinedRoleDefaults('GUEST_FARMER'),
  MILK_BUYER: getCombinedRoleDefaults('MILK_BUYER'),
};

export function isMilkBuyerActor(user?: { role?: string | null } | null): boolean {
  return String(user?.role || '').trim().toUpperCase() === 'MILK_BUYER';
}

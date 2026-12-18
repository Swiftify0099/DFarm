import {
  DAIRY_STAFF_PERMISSION_CATALOG,
  hasEffectivePermission,
  normalizeRoleKey,
  resolveEffectivePermissions,
} from '@dfarm/shared-types'
import type { DairyAdminUser } from '@/types'

export {
  DAIRY_STAFF_PERMISSION_CATALOG,
  hasEffectivePermission,
  normalizeRoleKey,
  resolveEffectivePermissions,
}

export const FARMER_ROLES = new Set(['FARMER_CUSTOMER', 'GUEST_FARMER'])

export const PRIMARY_OWNER_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'])

export const DAIRY_WIDE_ADMIN_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
])

export const CENTER_BOUND_STAFF_ROLES = new Set([
  'CENTER_MANAGER',
  'BRANCH_MANAGER',
  'SUPERVISOR',
  'SHIFT_SUPERVISOR',
  'COLLECTION_OPERATOR',
  'REGISTRATION_OFFICER',
  'INVENTORY_MANAGER',
])

export const DAIRY_WIDE_CAPABLE_STAFF_ROLES = new Set(['ACCOUNTANT'])

export const ORG_SCOPE_EVIDENCE_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'VIEW_REPORTS',
  'billing:manage',
  'payouts:maker',
  'payouts:approve',
  'dairy:manage_staff',
  'dairy:manage_config',
  'audit:read',
  'MANAGE_STAFF',
  'RECONCILE_PAYMENTS',
  'VIEW_AUDIT_LOGS',
]

export interface StaffDataScopeResolution {
  isOrganizationWide: boolean
  isCenterRestricted: boolean
  assignedCenterIds: string[]
  effectiveCenterId: string | null
  canSwitchCenters: boolean
  scopeStatus: 'ORG_WIDE' | 'CENTER_SCOPED' | 'MULTI_CENTER_SCOPED' | 'CENTER_UNASSIGNED'
  reason: string
}

/**
 * Authoritative permission check strictly from server-issued `permissions`.
 * NEVER falls back to role labels.
 */
export function hasSessionPermission(
  permissions: readonly string[] | undefined | null,
  required: string | readonly string[]
): boolean {
  if (!Array.isArray(permissions) || permissions.length === 0) {
    return false
  }
  return hasEffectivePermission(permissions, required)
}

/**
 * Resolves organization-wide vs center-bound scope using server-issued permissions and center assignments.
 * Mirrors apps/dfarm-customer-app/src/features/auth/unified/dataScope.ts.
 */
export function resolveWebStaffDataScope(
  user: Pick<DairyAdminUser, 'actorType' | 'role' | 'permissions' | 'centerId' | 'centerIds'> | null | undefined,
  requestedCenterId?: string | null
): StaffDataScopeResolution {
  if (!user || user.actorType === 'CUSTOMER' || FARMER_ROLES.has(normalizeRoleKey(user.role))) {
    return {
      isOrganizationWide: false,
      isCenterRestricted: true,
      assignedCenterIds: [],
      effectiveCenterId: user?.centerId ? String(user.centerId) : null,
      canSwitchCenters: false,
      scopeStatus: 'CENTER_SCOPED',
      reason: 'Customer portal session is strictly isolated to self.',
    }
  }

  const normalizedRole = normalizeRoleKey(user.role)
  const permissions = Array.isArray(user.permissions) ? user.permissions : []
  const assignedSet = new Set<string>()

  if (Array.isArray(user.centerIds)) {
    for (const id of user.centerIds) {
      if (id && String(id).trim()) assignedSet.add(String(id).trim())
    }
  }
  if (user.centerId && String(user.centerId).trim()) {
    assignedSet.add(String(user.centerId).trim())
  }
  const assignedCenterIds = Array.from(assignedSet)

  const hasValidCenterFilter = (cid?: string | null) =>
    Boolean(
      cid &&
        cid !== 'ALL' &&
        (assignedCenterIds.length === 0 || assignedCenterIds.includes(cid))
    )

  const hasGlobalOrgPermissions = hasEffectivePermission(permissions, ORG_SCOPE_EVIDENCE_PERMISSIONS)

  if (PRIMARY_OWNER_ROLES.has(normalizedRole)) {
    if (hasGlobalOrgPermissions) {
      return {
        isOrganizationWide: true,
        isCenterRestricted: false,
        assignedCenterIds,
        effectiveCenterId:
          requestedCenterId && requestedCenterId !== 'ALL' ? requestedCenterId : null,
        canSwitchCenters: true,
        scopeStatus: 'ORG_WIDE',
        reason: 'Verified owner with organization-wide permissions.',
      }
    }
    if (assignedCenterIds.length > 0) {
      const effective =
        requestedCenterId && assignedCenterIds.includes(requestedCenterId)
          ? requestedCenterId
          : assignedCenterIds[0]!
      return {
        isOrganizationWide: false,
        isCenterRestricted: true,
        assignedCenterIds,
        effectiveCenterId: effective,
        canSwitchCenters: assignedCenterIds.length > 1,
        scopeStatus: assignedCenterIds.length > 1 ? 'MULTI_CENTER_SCOPED' : 'CENTER_SCOPED',
        reason: 'Missing organization-wide permissions; constrained to verified centers.',
      }
    }
    return {
      isOrganizationWide: false,
      isCenterRestricted: true,
      assignedCenterIds: [],
      effectiveCenterId: null,
      canSwitchCenters: false,
      scopeStatus: 'CENTER_UNASSIGNED',
      reason: 'Missing organization-wide permissions and center assignment.',
    }
  }

  if (DAIRY_WIDE_ADMIN_ROLES.has(normalizedRole) && hasGlobalOrgPermissions) {
    return {
      isOrganizationWide: true,
      isCenterRestricted: false,
      assignedCenterIds,
      effectiveCenterId:
        requestedCenterId && requestedCenterId !== 'ALL' ? requestedCenterId : null,
      canSwitchCenters: true,
      scopeStatus: 'ORG_WIDE',
      reason: 'Dairy administrator with server-granted organization-wide permissions.',
    }
  }

  if (
    DAIRY_WIDE_CAPABLE_STAFF_ROLES.has(normalizedRole) &&
    assignedCenterIds.length === 0 &&
    hasGlobalOrgPermissions
  ) {
    return {
      isOrganizationWide: true,
      isCenterRestricted: false,
      assignedCenterIds: [],
      effectiveCenterId:
        requestedCenterId && requestedCenterId !== 'ALL' ? requestedCenterId : null,
      canSwitchCenters: true,
      scopeStatus: 'ORG_WIDE',
      reason: 'Dairy-wide finance specialist with server-granted global permissions.',
    }
  }

  if (assignedCenterIds.length === 0) {
    return {
      isOrganizationWide: false,
      isCenterRestricted: true,
      assignedCenterIds: [],
      effectiveCenterId: null,
      canSwitchCenters: false,
      scopeStatus: 'CENTER_UNASSIGNED',
      reason: 'No active center assignment found for this staff account.',
    }
  }

  if (assignedCenterIds.length > 1) {
    const picked =
      requestedCenterId && requestedCenterId !== 'ALL' && assignedCenterIds.includes(requestedCenterId)
        ? requestedCenterId
        : requestedCenterId === 'ALL'
          ? null
          : assignedCenterIds[0]!
    return {
      isOrganizationWide: false,
      isCenterRestricted: true,
      assignedCenterIds,
      effectiveCenterId: picked,
      canSwitchCenters: true,
      scopeStatus: 'MULTI_CENTER_SCOPED',
      reason: 'Multi-center staff scoped strictly to assigned centers.',
    }
  }

  const singleCenter = assignedCenterIds[0]!
  return {
    isOrganizationWide: false,
    isCenterRestricted: true,
    assignedCenterIds: [singleCenter],
    effectiveCenterId: hasValidCenterFilter(singleCenter) ? singleCenter : singleCenter,
    canSwitchCenters: false,
    scopeStatus: 'CENTER_SCOPED',
    reason: 'Center-bound staff restricted strictly to assigned collection center.',
  }
}

export function createStableIdempotencyKey(prefix: string, parts: Array<string | number | undefined | null>): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 24)
  const payload = parts
    .filter((p) => p !== undefined && p !== null)
    .map((p) => String(p).trim())
    .join(':')

  let hash = 2166136261
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const suffix = (hash >>> 0).toString(36)
  const rand =
    typeof globalThis !== 'undefined' && (globalThis as any).crypto?.randomUUID
      ? (globalThis as any).crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 10)
  return `${cleanPrefix}-${suffix}-${rand}`.slice(0, 120)
}

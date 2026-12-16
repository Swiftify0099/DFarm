import { hasEffectivePermission, normalizeRoleKey } from './permissions';
import { decodeJwtIdentityClaimsUnsafe, isValidStaffIdentity } from './routeGuard';

export interface StaffScopeSessionInput {
  token?: string | null;
  actorType?: string | null;
  role?: string | null;
  dairyId?: string | null;
  centerId?: string | null;
  centerIds?: readonly string[] | null;
  permissions?: readonly string[] | null;
}

export type StaffDataScopeMode =
  | 'ORGANIZATION_WIDE'
  | 'CENTER_SCOPED'
  | 'MISSING_CENTER'
  | 'INCONSISTENT'
  | 'DENIED';

export interface StaffDataScope {
  mode: StaffDataScopeMode;
  isOrganizationWide: boolean;
  isCenterScoped: boolean;
  verifiedCenterId: string | null;
  verifiedCenterIds: string[];
  isValid: boolean;
  reason: string;
}

/**
 * Organization-wide endpoints must NEVER be authorized by role label alone;
 * an explicit organization-level permission issued by the server is also required.
 */
export const ORG_SCOPE_EVIDENCE_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'dairy:read_staff',
  'collections:view_all',
  'dairy:manage_config',
  'settings:manage',
  'billing:manage',
  'accounts:cashbook_read',
  'feed:manage',
];

const ALWAYS_OWNER_ORG_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER']);
const CONDITIONAL_ORG_SPECIALIST_ROLES = new Set(['DAIRY_ADMIN', 'ACCOUNTANT', 'INVENTORY_MANAGER']);

function cleanId(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanIdList(raw?: readonly string[] | null): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = cleanId(item);
    if (cleaned && !seen.has(cleaned.toLowerCase())) {
      seen.add(cleaned.toLowerCase());
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * Authoritatively resolves whether the current staff session holds verified organization-wide scope
 * vs. center-scoped access, or must fail closed (`MISSING_CENTER` / `INCONSISTENT` / `DENIED`).
 *
 * Security invariants:
 * - Never grants permissions by role label; role & center context can only add restrictions.
 * - Never trusts client `centerId` when conflicting with signed JWT or assigned `centerIds`.
 * - Center-scoped staff and unverified custom roles never query unscoped organization endpoints.
 * - Missing center context on center-scoped staff fails closed instead of falling back unscoped.
 */
export function resolveStaffDataScope(
  session: StaffScopeSessionInput | null | undefined
): StaffDataScope {
  if (!session || !isValidStaffIdentity(session)) {
    return {
      mode: 'DENIED',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: [],
      isValid: false,
      reason: 'Missing or invalid authenticated staff session.',
    };
  }

  const jwtClaims = decodeJwtIdentityClaimsUnsafe(session.token);
  const storedDairyId = cleanId(session.dairyId);
  if (
    jwtClaims?.organizationId &&
    storedDairyId &&
    jwtClaims.organizationId.toLowerCase() !== storedDairyId.toLowerCase()
  ) {
    return {
      mode: 'INCONSISTENT',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: [],
      isValid: false,
      reason: 'Session dairy context conflicts with token claims.',
    };
  }

  const storedCenterId = cleanId(session.centerId);
  const jwtCenterId = cleanId(jwtClaims?.centerId);
  const assignedCenterIds = cleanIdList(session.centerIds);

  // Reject tampered or conflicting center selection relative to token claim
  if (
    jwtCenterId &&
    storedCenterId &&
    jwtCenterId.toLowerCase() !== storedCenterId.toLowerCase()
  ) {
    return {
      mode: 'INCONSISTENT',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: [],
      isValid: false,
      reason: 'Selected centerId conflicts with server-issued token center claim.',
    };
  }

  const verifiedCenterId =
    jwtCenterId ||
    storedCenterId ||
    (assignedCenterIds.length === 1 ? assignedCenterIds[0] : null);

  // Reject center ID that is outside server-issued center assignments
  if (
    assignedCenterIds.length > 0 &&
    verifiedCenterId &&
    !assignedCenterIds.some((id) => id.toLowerCase() === verifiedCenterId.toLowerCase())
  ) {
    return {
      mode: 'INCONSISTENT',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: [],
      isValid: false,
      reason: 'Selected centerId is outside server-assigned centerIds.',
    };
  }

  const normRole = normalizeRoleKey(session.role);
  const permissions = session.permissions || [];
  const hasOrgWidePermissionEvidence = hasEffectivePermission(
    permissions,
    ORG_SCOPE_EVIDENCE_PERMISSIONS
  );
  const hasAssignedCenterLock = Boolean(verifiedCenterId || assignedCenterIds.length > 0);

  // 1. Primary Owner roles retain organization-wide access ONLY when server-issued org permissions exist
  if (ALWAYS_OWNER_ORG_ROLES.has(normRole)) {
    if (hasOrgWidePermissionEvidence) {
      return {
        mode: 'ORGANIZATION_WIDE',
        isOrganizationWide: true,
        isCenterScoped: false,
        verifiedCenterId,
        verifiedCenterIds: assignedCenterIds,
        isValid: true,
        reason: 'Verified organization owner with server-issued global permissions.',
      };
    }
    if (verifiedCenterId) {
      return {
        mode: 'CENTER_SCOPED',
        isOrganizationWide: false,
        isCenterScoped: true,
        verifiedCenterId,
        verifiedCenterIds: assignedCenterIds,
        isValid: true,
        reason: 'Owner role lacks global permissions; constrained to verified center.',
      };
    }
    return {
      mode: 'DENIED',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: assignedCenterIds,
      isValid: false,
      reason: 'Missing organization-wide permissions and center assignment.',
    };
  }

  // 2. Conditional org specialists (DAIRY_ADMIN, ACCOUNTANT, INVENTORY_MANAGER):
  // Follow server-issued context strictly — center assignments restrict them to center scope.
  if (CONDITIONAL_ORG_SPECIALIST_ROLES.has(normRole)) {
    if (!hasAssignedCenterLock && hasOrgWidePermissionEvidence) {
      return {
        mode: 'ORGANIZATION_WIDE',
        isOrganizationWide: true,
        isCenterScoped: false,
        verifiedCenterId: null,
        verifiedCenterIds: [],
        isValid: true,
        reason: 'Dairy-wide specialist with no single-center restriction and valid permissions.',
      };
    }
    if (verifiedCenterId) {
      return {
        mode: 'CENTER_SCOPED',
        isOrganizationWide: false,
        isCenterScoped: true,
        verifiedCenterId,
        verifiedCenterIds: assignedCenterIds,
        isValid: true,
        reason: 'Server context binds this staff session to a specific collection center.',
      };
    }
    return {
      mode: hasAssignedCenterLock ? 'MISSING_CENTER' : 'DENIED',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: assignedCenterIds,
      isValid: false,
      reason: hasAssignedCenterLock
        ? 'Center selection is required within assigned centers.'
        : 'Missing verified organization-wide permission or center assignment.',
    };
  }

  // 3. Center-scoped operational roles (CENTER_MANAGER, SUPERVISOR, COLLECTION_OPERATOR,
  // REGISTRATION_OFFICER, BRANCH_MANAGER, custom roles): NEVER infer organization-wide access.
  if (!verifiedCenterId) {
    return {
      mode: 'MISSING_CENTER',
      isOrganizationWide: false,
      isCenterScoped: false,
      verifiedCenterId: null,
      verifiedCenterIds: assignedCenterIds,
      isValid: false,
      reason: 'Assigned center context is missing for center-scoped staff.',
    };
  }

  return {
    mode: 'CENTER_SCOPED',
    isOrganizationWide: false,
    isCenterScoped: true,
    verifiedCenterId,
    verifiedCenterIds: assignedCenterIds,
    isValid: true,
    reason: 'Center-scoped staff session bound to verified center.',
  };
}

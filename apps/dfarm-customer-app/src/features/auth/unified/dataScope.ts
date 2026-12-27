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

export type OperationalCenterSource =
  | 'ACTIVE_SESSION'
  | 'VERIFIED_SCOPE'
  | 'SELECTED_CENTER'
  | 'ACTIVE_CONFIG'
  | 'ORGANIZATION_WIDE'
  | 'NONE';

export interface OperationalCollectionCenterResult {
  centerId: string | null;
  scopeKey: string;
  source: OperationalCenterSource;
  isValid: boolean;
  isOrganizationWide: boolean;
  reason: string;
}

function isCenterInAllowedList(centerId: string, allowedIds: readonly string[]): boolean {
  const needle = centerId.toLowerCase();
  return allowedIds.some((id) => id.toLowerCase() === needle);
}

/**
 * Resolves the single authoritative operational center for Mobile Milk Collection so
 * measurement config, active rate chart selection, farmer validation, rate preview,
 * intake commit, and receipt metadata always operate on the exact same verified center.
 *
 * Precedence:
 *   1. Active collection session centerId (when returned and verified against caller scope)
 *   2. Verified session / signed JWT centerId (`dataScope.verifiedCenterId`)
 *   3. Authorized selected-center context (only when verified against caller scope)
 *   4. Active configuration centerId (when non-null and verified against caller scope)
 *   5. Organization-wide fallback (`centerId: null`, `scopeKey: 'ORG_WIDE'`) only when genuinely org-wide
 *
 * Fails closed (`isValid: false`, `scopeKey: 'INVALID'`) on cross-dairy or conflicting center contexts.
 */
export function resolveOperationalCollectionCenter(params: {
  dataScope: StaffDataScope;
  sessionDairyId?: string | null;
  activeSessionOrganizationId?: string | null;
  activeSessionCenterId?: string | null;
  authorizedSelectedCenterId?: string | null;
  activeConfigCenterId?: string | null;
}): OperationalCollectionCenterResult {
  const { dataScope } = params;
  if (!dataScope?.isValid) {
    return {
      centerId: null,
      scopeKey: 'INVALID',
      source: 'NONE',
      isValid: false,
      isOrganizationWide: false,
      reason: dataScope?.reason || 'Staff center scope is invalid or missing.',
    };
  }

  const sessionDairy = cleanId(params.sessionDairyId);
  const activeSessionOrg = cleanId(params.activeSessionOrganizationId);
  if (
    sessionDairy &&
    activeSessionOrg &&
    sessionDairy.toLowerCase() !== activeSessionOrg.toLowerCase()
  ) {
    return {
      centerId: null,
      scopeKey: 'INVALID',
      source: 'NONE',
      isValid: false,
      isOrganizationWide: false,
      reason: 'Active collection session belongs to a different dairy organization.',
    };
  }

  const activeSessionCenter = cleanId(params.activeSessionCenterId);
  const verifiedCenter = cleanId(dataScope.verifiedCenterId);
  const selectedCenter = cleanId(params.authorizedSelectedCenterId);
  const configCenter = cleanId(params.activeConfigCenterId);
  const allowedCenters = cleanIdList(dataScope.verifiedCenterIds);

  if (!dataScope.isOrganizationWide) {
    if (!verifiedCenter) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Assigned center context is missing for center-scoped staff.',
      };
    }
    if (activeSessionCenter && activeSessionCenter.toLowerCase() !== verifiedCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Active session center conflicts with assigned collection center.',
      };
    }
    if (selectedCenter && selectedCenter.toLowerCase() !== verifiedCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Selected center conflicts with assigned collection center.',
      };
    }
    if (configCenter && configCenter.toLowerCase() !== verifiedCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Active measurement configuration center conflicts with assigned collection center.',
      };
    }
    return {
      centerId: verifiedCenter,
      scopeKey: verifiedCenter,
      source: activeSessionCenter ? 'ACTIVE_SESSION' : 'VERIFIED_SCOPE',
      isValid: true,
      isOrganizationWide: false,
      reason: activeSessionCenter
        ? 'Verified active session matches assigned collection center.'
        : 'Using verified assigned collection center.',
    };
  }

  // Organization-wide roles (DAIRY_OWNER / PRIMARY_DAIRY_ADMIN / org-wide DAIRY_ADMIN)
  if (
    allowedCenters.length > 0 &&
    activeSessionCenter &&
    !isCenterInAllowedList(activeSessionCenter, allowedCenters)
  ) {
    return {
      centerId: null,
      scopeKey: 'INVALID',
      source: 'NONE',
      isValid: false,
      isOrganizationWide: false,
      reason: 'Active session center is outside server-assigned centerIds.',
    };
  }
  if (
    allowedCenters.length > 0 &&
    selectedCenter &&
    !isCenterInAllowedList(selectedCenter, allowedCenters)
  ) {
    return {
      centerId: null,
      scopeKey: 'INVALID',
      source: 'NONE',
      isValid: false,
      isOrganizationWide: false,
      reason: 'Selected center is outside server-assigned centerIds.',
    };
  }
  if (
    allowedCenters.length > 0 &&
    configCenter &&
    !isCenterInAllowedList(configCenter, allowedCenters)
  ) {
    return {
      centerId: null,
      scopeKey: 'INVALID',
      source: 'NONE',
      isValid: false,
      isOrganizationWide: false,
      reason: 'Active measurement configuration center is outside server-assigned centerIds.',
    };
  }

  if (
    activeSessionCenter &&
    verifiedCenter &&
    activeSessionCenter.toLowerCase() !== verifiedCenter.toLowerCase()
  ) {
    return {
      centerId: null,
      scopeKey: 'INVALID',
      source: 'NONE',
      isValid: false,
      isOrganizationWide: false,
      reason: 'Active session center conflicts with verified Owner center context.',
    };
  }

  if (activeSessionCenter) {
    if (selectedCenter && selectedCenter.toLowerCase() !== activeSessionCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Selected center conflicts with the active collection session center.',
      };
    }
    if (configCenter && configCenter.toLowerCase() !== activeSessionCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Active measurement configuration center conflicts with active session center.',
      };
    }
    return {
      centerId: activeSessionCenter,
      scopeKey: activeSessionCenter,
      source: 'ACTIVE_SESSION',
      isValid: true,
      isOrganizationWide: false,
      reason: 'Using verified active collection session center.',
    };
  }

  if (verifiedCenter) {
    if (selectedCenter && selectedCenter.toLowerCase() !== verifiedCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Selected center conflicts with verified session center.',
      };
    }
    if (configCenter && configCenter.toLowerCase() !== verifiedCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Active measurement configuration center conflicts with verified session center.',
      };
    }
    return {
      centerId: verifiedCenter,
      scopeKey: verifiedCenter,
      source: 'VERIFIED_SCOPE',
      isValid: true,
      isOrganizationWide: false,
      reason: 'Using verified session center.',
    };
  }

  if (selectedCenter) {
    if (configCenter && configCenter.toLowerCase() !== selectedCenter.toLowerCase()) {
      return {
        centerId: null,
        scopeKey: 'INVALID',
        source: 'NONE',
        isValid: false,
        isOrganizationWide: false,
        reason: 'Active measurement configuration center conflicts with selected center.',
      };
    }
    return {
      centerId: selectedCenter,
      scopeKey: selectedCenter,
      source: 'SELECTED_CENTER',
      isValid: true,
      isOrganizationWide: false,
      reason: 'Using authorized selected center.',
    };
  }

  if (configCenter) {
    return {
      centerId: configCenter,
      scopeKey: configCenter,
      source: 'ACTIVE_CONFIG',
      isValid: true,
      isOrganizationWide: false,
      reason: 'Using active measurement configuration center.',
    };
  }

  return {
    centerId: null,
    scopeKey: 'ORG_WIDE',
    source: 'ORGANIZATION_WIDE',
    isValid: true,
    isOrganizationWide: true,
    reason: 'Operating organization-wide with no single-center override.',
  };
}

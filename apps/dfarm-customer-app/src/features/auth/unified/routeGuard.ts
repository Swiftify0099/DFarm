import type { UnifiedRoutingDecision } from '../../../types/unifiedAuth';
import {
  canAccessStaffModule,
  canAccessStaffTab,
  hasEffectivePermission,
  isBuyerRole,
  isFarmerRole,
  isForbiddenMobileRole,
  normalizeRoleKey,
  ANALYTICS_TAB_PERMISSIONS,
  SCAN_ACTION_TAB_PERMISSIONS,
  getStaffModuleSpec,
} from './permissions';

export interface SessionRoutingSnapshot {
  token?: string | null;
  status?: string | null;
  actorType?: 'CUSTOMER' | 'STAFF' | string | null;
  role?: string | null;
  permissions?: readonly string[] | null;
}

export type CanonicalActorType = 'CUSTOMER' | 'STAFF';

const CUSTOM_OR_KNOWN_STAFF_ROLE_PATTERN = /^[A-Z][A-Z0-9_]{1,48}$/;

export function normalizeActorType(
  actorType?: string | null
): CanonicalActorType | 'INVALID' | null {
  if (actorType === undefined || actorType === null) return null;
  const upper = String(actorType).trim().toUpperCase();
  if (!upper) return null;
  if (upper === 'CUSTOMER' || upper === 'STAFF') return upper;
  return 'INVALID';
}

export function isApprovedFarmerIdentity(
  session: SessionRoutingSnapshot | null | undefined
): boolean {
  if (!session?.token) return false;
  const actor = normalizeActorType(session.actorType);
  const role = normalizeRoleKey(session.role);
  return actor === 'CUSTOMER' && role === 'FARMER_CUSTOMER';
}

export function isGuestFarmerIdentity(
  session: SessionRoutingSnapshot | null | undefined
): boolean {
  if (!session?.token) return false;
  const actor = normalizeActorType(session.actorType);
  const role = normalizeRoleKey(session.role);
  return actor === 'CUSTOMER' && role === 'GUEST_FARMER';
}

export function isMilkBuyerIdentity(
  session: SessionRoutingSnapshot | null | undefined
): boolean {
  if (!session?.token) return false;
  const actor = normalizeActorType(session.actorType);
  const role = normalizeRoleKey(session.role);
  return actor === 'CUSTOMER' && isBuyerRole(role);
}

export function isValidStaffIdentity(
  session: SessionRoutingSnapshot | null | undefined
): boolean {
  if (!session?.token) return false;
  const actor = normalizeActorType(session.actorType);
  if (actor !== 'STAFF') return false;
  const role = normalizeRoleKey(session.role);
  if (!role) return false;
  if (isForbiddenMobileRole(role) || isFarmerRole(role) || isBuyerRole(role)) return false;
  return CUSTOM_OR_KNOWN_STAFF_ROLE_PATTERN.test(role);
}

export function hasConsistentActorAndRole(
  actorType?: string | null,
  role?: string | null
): boolean {
  const actor = normalizeActorType(actorType);
  const normRole = normalizeRoleKey(role);
  if (!actor || actor === 'INVALID' || !normRole) return false;
  if (isForbiddenMobileRole(normRole)) return false;

  if (actor === 'CUSTOMER') {
    return (
      normRole === 'FARMER_CUSTOMER' ||
      normRole === 'GUEST_FARMER' ||
      normRole === 'MILK_BUYER'
    );
  }
  // STAFF cannot carry farmer or buyer roles and must have a well-formed staff role key
  return (
    !isFarmerRole(normRole) &&
    !isBuyerRole(normRole) &&
    CUSTOM_OR_KNOWN_STAFF_ROLE_PATTERN.test(normRole)
  );
}

/**
 * Safely decodes base64url JWT claims without trusting signature or coercing invalid tokens.
 */
export function decodeJwtIdentityClaimsUnsafe(
  token: string | null | undefined
): {
  actorType: CanonicalActorType | 'INVALID' | null;
  role: string | null;
  centerId: string | null;
  organizationId: string | null;
} | null {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.trim().split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    let jsonStr = '';
    if (typeof atob === 'function') {
      jsonStr = atob(padded);
    } else if (typeof Buffer !== 'undefined') {
      jsonStr = Buffer.from(padded, 'base64').toString('utf8');
    } else {
      return null;
    }
    const payload = JSON.parse(jsonStr);
    if (!payload || typeof payload !== 'object') return null;
    const rawCenter = typeof payload.centerId === 'string' && payload.centerId.trim()
      ? payload.centerId.trim()
      : null;
    const rawOrg = typeof payload.organizationId === 'string' && payload.organizationId.trim()
      ? payload.organizationId.trim()
      : null;
    return {
      actorType: normalizeActorType(payload.actorType),
      role: normalizeRoleKey(payload.role) || null,
      centerId: rawCenter,
      organizationId: rawOrg,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves stored session identity during hydration without ever coercing missing/unknown actor types
 * to CUSTOMER. Legacy Farmer tokens (without stored `actorType`/`role` keys) are preserved ONLY when
 * both fields are absent in storage AND the persisted backend JWT explicitly verifies `CUSTOMER` + Farmer role.
 */
export function resolveHydratedSessionIdentity(params: {
  token: string | null | undefined;
  storedActorType?: string | null;
  storedRole?: string | null;
}): {
  actorType: CanonicalActorType | 'INVALID' | null;
  role: string | null;
  identityEstablished: boolean;
} {
  if (!params.token) {
    return { actorType: null, role: null, identityEstablished: false };
  }

  const storedActor = normalizeActorType(params.storedActorType);
  const storedRole = normalizeRoleKey(params.storedRole) || null;
  const jwtClaims = decodeJwtIdentityClaimsUnsafe(params.token);

  // Explicit unknown/corrupted actorType must NEVER be coerced to CUSTOMER
  if (storedActor === 'INVALID') {
    return { actorType: 'INVALID', role: storedRole, identityEstablished: false };
  }

  // Explicit stored actorType ('CUSTOMER' | 'STAFF')
  if (storedActor === 'CUSTOMER' || storedActor === 'STAFF') {
    // Reject if token carries a conflicting explicit actorType
    if (jwtClaims?.actorType && jwtClaims.actorType !== storedActor) {
      return { actorType: null, role: null, identityEstablished: false };
    }
    const resolvedRole =
      storedRole ||
      (jwtClaims?.actorType === storedActor ? jwtClaims.role : null);
    if (
      storedRole &&
      jwtClaims?.role &&
      storedRole !== jwtClaims.role
    ) {
      return { actorType: null, role: null, identityEstablished: false };
    }
    return {
      actorType: storedActor,
      role: resolvedRole,
      identityEstablished: hasConsistentActorAndRole(storedActor, resolvedRole),
    };
  }

  // Missing storedActorType: if any explicit storedRole is present (e.g. missing actorType + ACCOUNTANT),
  // NEVER infer an actorType — preserve null actorType so guards deny safely.
  if (storedRole) {
    // Only recover exact legacy customer session if signed JWT explicitly asserts CUSTOMER + matching Farmer role
    if (
      isFarmerRole(storedRole) &&
      jwtClaims?.actorType === 'CUSTOMER' &&
      jwtClaims.role === storedRole
    ) {
      return {
        actorType: 'CUSTOMER',
        role: storedRole,
        identityEstablished: true,
      };
    }
    return { actorType: null, role: storedRole, identityEstablished: false };
  }

  // Both storedActorType & storedRole missing: recover legitimate legacy Farmer session ONLY if JWT explicitly proves CUSTOMER + Farmer role
  if (jwtClaims?.actorType === 'CUSTOMER' && isFarmerRole(jwtClaims.role)) {
    return {
      actorType: 'CUSTOMER',
      role: jwtClaims.role,
      identityEstablished: true,
    };
  }

  return { actorType: null, role: null, identityEstablished: false };
}

export type RouteGroupKind =
  | '(auth)'
  | '(main)'
  | '(staff)'
  | '(buyer)'
  | '(onboarding)'
  | '(legal)'
  | 'root'
  | 'unknown';

export interface ParsedRouteTarget {
  raw: string;
  group: RouteGroupKind;
  subpath: string;
  moduleId?: string;
}

export type RouteAccessStatus =
  | 'ALLOW'
  | 'LOADING'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN_ROLE'
  | 'WRONG_ACTOR_GROUP'
  | 'PERMISSION_DENIED'
  | 'UNKNOWN_ROUTE';

export interface RouteAccessDecision {
  allowed: boolean;
  status: RouteAccessStatus;
  redirectTo: string | null;
  reason: string;
  target: ParsedRouteTarget;
  requiredPermissions?: readonly string[];
}

const AUTH_ROUTES = new Set([
  'unified-login',
  'unified-verify-otp',
  'account-context',
  'staff-dairy-select',
  'device-recovery',
  'staff-invite-activate',
  'login',
  'verify-otp',
  'select-dairy',
]);

const ONBOARDING_ROUTES = new Set([
  'dairy-discovery',
  'register',
  'face-enroll',
  'pending-approval',
]);

const PUBLIC_LEGAL_ROUTES = new Set([
  'privacy',
  'privacy-policy',
  'account-deletion',
  'delete-account',
]);

const FARMER_EXPLICIT_SUBPATHS = new Set([
  'collection',
  'ledger',
  'bills',
  'profile',
  'profile/index',
  'profile/diagnostics',
  'profile/update-face',
  'security/devices',
]);

const STAFF_EXPLICIT_SUBPATHS = new Set([
  'analytics',
  'scan',
  'notifications',
  'more',
  'security',
]);

export function resolveInitialAuthDestination(
  session: SessionRoutingSnapshot | null | undefined
): string {
  if (!session?.token) {
    return '/(auth)/unified-login';
  }
  const actor = normalizeActorType(session.actorType);
  const role = normalizeRoleKey(session.role);
  if (!actor || actor === 'INVALID' || !role) {
    return '/(auth)/unified-login';
  }
  if (isForbiddenMobileRole(role) || !hasConsistentActorAndRole(actor, role)) {
    return '/(auth)/unified-login';
  }

  const upperStatus = String(session.status || '').trim().toUpperCase();

  if (actor === 'STAFF') {
    if (upperStatus === 'REJECTED' || upperStatus === 'SUSPENDED' || upperStatus === 'INACTIVE') {
      return '/(auth)/unified-login';
    }
    return '/(staff)';
  }

  // CUSTOMER role routing
  if (role === 'MILK_BUYER') {
    if (
      upperStatus === 'PENDING_APPROVAL' ||
      upperStatus === 'REJECTED' ||
      upperStatus === 'SUSPENDED' ||
      upperStatus === 'REVOKED' ||
      upperStatus === 'INACTIVE'
    ) {
      return '/(auth)/unified-login';
    }
    return '/(buyer)';
  }

  if (role === 'GUEST_FARMER') {
    if (upperStatus === 'PENDING_APPROVAL') {
      return '/(onboarding)/pending-approval';
    }
    if (!upperStatus || upperStatus === 'UNREGISTERED') {
      return '/(onboarding)/dairy-discovery';
    }
    return '/(auth)/unified-login';
  }

  // role === 'FARMER_CUSTOMER'
  if (upperStatus === 'PENDING_APPROVAL') {
    return '/(onboarding)/pending-approval';
  }
  if (upperStatus === 'UNREGISTERED') {
    return '/(onboarding)/dairy-discovery';
  }
  if (upperStatus === 'REJECTED' || upperStatus === 'SUSPENDED' || upperStatus === 'INACTIVE') {
    return '/(auth)/unified-login';
  }
  return '/(main)';
}

export function resolvePostOtpRoute(routingDecision: UnifiedRoutingDecision): string {
  switch (routingDecision) {
    case 'DIRECT_FARMER_DASHBOARD':
      return '/(main)';
    case 'DIRECT_BUYER_DASHBOARD':
      return '/(buyer)';
    case 'DIRECT_STAFF_DASHBOARD':
      return '/(staff)';
    case 'STAFF_DAIRY_SELECT':
      return '/(auth)/staff-dairy-select';
    case 'CONTEXT_CHOOSER':
    case 'CUSTOMER_SELECT_DAIRY':
      return '/(auth)/account-context';
    case 'CUSTOMER_PENDING_APPROVAL':
      return '/(onboarding)/pending-approval';
    case 'CUSTOMER_DAIRY_DISCOVERY':
      return '/(onboarding)/dairy-discovery';
    case 'CUSTOMER_MEMBERSHIP_BLOCKED':
    default:
      return '/(auth)/unified-verify-otp';
  }
}

export function canAccessRouteGroup(
  session: SessionRoutingSnapshot | null | undefined,
  group: '(main)' | '(staff)' | '(buyer)'
): boolean {
  if (!session?.token) return false;
  const actor = normalizeActorType(session.actorType);
  const role = normalizeRoleKey(session.role);
  if (!actor || actor === 'INVALID' || !role) return false;
  if (isForbiddenMobileRole(role) || !hasConsistentActorAndRole(actor, role)) return false;

  const upperStatus = String(session.status || '').trim().toUpperCase();

  if (group === '(staff)') {
    if (upperStatus === 'REJECTED' || upperStatus === 'SUSPENDED' || upperStatus === 'INACTIVE') {
      return false;
    }
    return isValidStaffIdentity(session);
  }

  if (group === '(buyer)') {
    if (!isMilkBuyerIdentity(session)) {
      return false;
    }
    if (
      upperStatus === 'PENDING_APPROVAL' ||
      upperStatus === 'UNREGISTERED' ||
      upperStatus === 'REJECTED' ||
      upperStatus === 'SUSPENDED' ||
      upperStatus === 'REVOKED' ||
      upperStatus === 'INACTIVE'
    ) {
      return false;
    }
    return hasEffectivePermission(session.permissions, 'buyer:profile:read');
  }

  // `(main)` Farmer Portal strictly requires authenticated CUSTOMER + approved FARMER_CUSTOMER role
  if (!isApprovedFarmerIdentity(session)) {
    return false;
  }

  if (
    upperStatus === 'PENDING_APPROVAL' ||
    upperStatus === 'UNREGISTERED' ||
    upperStatus === 'REJECTED' ||
    upperStatus === 'SUSPENDED' ||
    upperStatus === 'INACTIVE'
  ) {
    return false;
  }

  return true;
}

/**
 * Normalizes Expo Router paths, segment arrays, or external deep links (`dfarm://...`,
 * `https://.../`) into an unambiguous `{ group, subpath, moduleId }` structure.
 */
export function parseDdfarmRouteTarget(
  input: string | readonly string[] | null | undefined,
  options?: {
    params?: Record<string, string | string[] | undefined>;
    actorHint?: 'CUSTOMER' | 'STAFF' | string | null;
  }
): ParsedRouteTarget {
  const paramModule = Array.isArray(options?.params?.moduleId)
    ? options?.params?.moduleId[0]
    : options?.params?.moduleId;

  if (Array.isArray(input)) {
    const cleanSegs = input.map((s) => String(s || '').trim()).filter(Boolean);
    if (cleanSegs.length === 0) {
      return { raw: '/', group: 'root', subpath: '' };
    }
    const first = cleanSegs[0]!;
    if (
      first === '(auth)' ||
      first === '(main)' ||
      first === '(staff)' ||
      first === '(buyer)' ||
      first === '(onboarding)'
    ) {
      const rest = cleanSegs.slice(1);
      const joined = rest.join('/');
      if (first === '(staff)' && rest[0] === 'module') {
        const segmentMod = rest[1] && rest[1] !== '[moduleId]' ? rest[1] : '';
        const modId = paramModule || segmentMod || '';
        return {
          raw: `/${cleanSegs.join('/')}`,
          group: '(staff)',
          subpath: modId ? `module/${modId}` : 'module',
          moduleId: modId || undefined,
        };
      }
      return {
        raw: `/${cleanSegs.join('/')}`,
        group: first,
        subpath: joined === 'index' ? '' : joined,
      };
    }
    if (first === 'index') {
      return { raw: '/', group: 'root', subpath: '' };
    }
    if (PUBLIC_LEGAL_ROUTES.has(cleanSegs.join('/'))) {
      return { raw: `/${cleanSegs.join('/')}`, group: '(legal)', subpath: cleanSegs.join('/') };
    }
  }

  const rawStr = Array.isArray(input) ? `/${input.join('/')}` : String(input || '/').trim();
  if (!rawStr || rawStr === '/') {
    return { raw: rawStr || '/', group: 'root', subpath: '' };
  }

  // Extract query string moduleId if present (e.g. dfarm://(staff)/module?moduleId=billing-payments)
  let queryModuleId = paramModule;
  const [withoutHash] = rawStr.split('#');
  const [pathBeforeQuery, queryPart] = (withoutHash || '').split('?');
  if (queryPart && !queryModuleId) {
    const pairs = queryPart.split('&');
    for (const pair of pairs) {
      const [k, v] = pair.split('=');
      if (k === 'moduleId' && v) {
        try {
          queryModuleId = decodeURIComponent(v);
        } catch {
          queryModuleId = v;
        }
      }
    }
  }

  // Strip custom scheme (dfarm://) or web origin (https://...) while preserving first host segment for dfarm://analytics
  let normalizedPath = pathBeforeQuery || '';
  const schemeMatch = normalizedPath.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(.*)$/);
  if (schemeMatch) {
    const afterScheme = schemeMatch[1] || '';
    if (normalizedPath.toLowerCase().startsWith('http://') || normalizedPath.toLowerCase().startsWith('https://')) {
      const slashIdx = afterScheme.indexOf('/');
      normalizedPath = slashIdx >= 0 ? afterScheme.slice(slashIdx) : '/';
    } else {
      normalizedPath = `/${afterScheme.replace(/^\/+/, '')}`;
    }
  }

  const parts = normalizedPath
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return { raw: rawStr, group: 'root', subpath: '' };
  }

  const head = parts[0]!;
  if (
    head === '(auth)' ||
    head === '(main)' ||
    head === '(staff)' ||
    head === '(buyer)' ||
    head === '(onboarding)'
  ) {
    const rest = parts.slice(1);
    const joined = rest.join('/');
    if (head === '(staff)' && rest[0] === 'module') {
      const modId = (rest[1] && rest[1] !== '[moduleId]' ? rest[1] : queryModuleId) || '';
      return {
        raw: rawStr,
        group: '(staff)',
        subpath: modId ? `module/${modId}` : 'module',
        moduleId: modId || undefined,
      };
    }
    return {
      raw: rawStr,
      group: head,
      subpath: joined === 'index' ? '' : joined,
    };
  }

  // Accept friendly deep link aliases like dfarm://staff/analytics or dfarm://main/bills
  if (head === 'staff') {
    const rest = parts.slice(1);
    const modId = rest[0] === 'module' ? (rest[1] || queryModuleId || '') : undefined;
    return {
      raw: rawStr,
      group: '(staff)',
      subpath: rest.length === 0 ? '' : rest[0] === 'module' && modId ? `module/${modId}` : rest.join('/'),
      moduleId: modId || undefined,
    };
  }
  if (head === 'main') {
    const rest = parts.slice(1);
    return {
      raw: rawStr,
      group: '(main)',
      subpath: rest.join('/'),
    };
  }
  if (head === 'buyer') {
    const rest = parts.slice(1);
    return {
      raw: rawStr,
      group: '(buyer)',
      subpath: rest.join('/'),
    };
  }

  const fullSub = parts.join('/');
  if (PUBLIC_LEGAL_ROUTES.has(fullSub)) {
    return { raw: rawStr, group: '(legal)', subpath: fullSub };
  }
  if (AUTH_ROUTES.has(head) || AUTH_ROUTES.has(fullSub)) {
    return { raw: rawStr, group: '(auth)', subpath: fullSub };
  }
  if (ONBOARDING_ROUTES.has(head) || ONBOARDING_ROUTES.has(fullSub)) {
    return { raw: rawStr, group: '(onboarding)', subpath: fullSub };
  }
  if (head === 'module') {
    const modId = (parts[1] && parts[1] !== '[moduleId]' ? parts[1] : queryModuleId) || '';
    return {
      raw: rawStr,
      group: '(staff)',
      subpath: modId ? `module/${modId}` : 'module',
      moduleId: modId || undefined,
    };
  }
  if (STAFF_EXPLICIT_SUBPATHS.has(head) || STAFF_EXPLICIT_SUBPATHS.has(fullSub)) {
    return { raw: rawStr, group: '(staff)', subpath: fullSub };
  }
  if (FARMER_EXPLICIT_SUBPATHS.has(head) || FARMER_EXPLICIT_SUBPATHS.has(fullSub)) {
    return { raw: rawStr, group: '(main)', subpath: fullSub };
  }
  if (fullSub === 'support') {
    return {
      raw: rawStr,
      group: options?.actorHint === 'STAFF' ? '(staff)' : '(main)',
      subpath: 'support',
    };
  }
  if (fullSub === 'index') {
    return { raw: rawStr, group: 'root', subpath: '' };
  }

  return { raw: rawStr, group: 'unknown', subpath: fullSub };
}

/**
 * Authoritative unified route + deep-link guard used by root layout, `(staff)` tabs/screens,
 * and deep-link tests. Evaluates auth hydration, authentication, actor-group isolation,
 * Super Admin / Platform Operator denial, and server-issued permissions.
 */
export function evaluateRouteAccess(
  session: SessionRoutingSnapshot | null | undefined,
  targetInput: string | readonly string[] | null | undefined,
  options?: {
    isLoadingSession?: boolean;
    params?: Record<string, string | string[] | undefined>;
  }
): RouteAccessDecision {
  const target = parseDdfarmRouteTarget(targetInput, {
    params: options?.params,
    actorHint: session?.actorType,
  });

  // Always block forbidden platform roles from every protected or onboarding destination
  if (session?.token && isForbiddenMobileRole(session.role)) {
    if (target.group !== '(auth)') {
      return {
        allowed: false,
        status: 'FORBIDDEN_ROLE',
        redirectTo: '/(auth)/unified-login',
        reason: 'Platform Super Admin and Platform Operator accounts cannot use the dairy mobile app.',
        target,
      };
    }
  }

  // Public auth and legal policy screens are always accessible without authentication
  if (target.group === '(auth)' || target.group === '(legal)' || target.group === 'root') {
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason:
        target.group === '(legal)'
          ? 'Public privacy and account deletion policy route.'
          : 'Public authentication or launch route.',
      target,
    };
  }

  // Onboarding flows: preserved for unauthenticated guests and valid CUSTOMER actors; denied to STAFF & invalid/inconsistent sessions
  if (target.group === '(onboarding)') {
    if (options?.isLoadingSession) {
      return {
        allowed: false,
        status: 'LOADING',
        redirectTo: null,
        reason: 'Session hydration in progress before rendering onboarding route.',
        target,
      };
    }
    if (session?.token) {
      const actor = normalizeActorType(session.actorType);
      const role = normalizeRoleKey(session.role);
      if (actor === 'STAFF' && isValidStaffIdentity(session)) {
        return {
          allowed: false,
          status: 'WRONG_ACTOR_GROUP',
          redirectTo: '/(staff)',
          reason: 'Staff accounts cannot enter customer onboarding routes.',
          target,
        };
      }
      if (!hasConsistentActorAndRole(actor, role) || actor !== 'CUSTOMER') {
        return {
          allowed: false,
          status: 'WRONG_ACTOR_GROUP',
          redirectTo: '/(auth)/unified-login',
          reason: 'Missing, unknown, or inconsistent actor/role combination denied on onboarding route.',
          target,
        };
      }
      if (isBuyerRole(role)) {
        return {
          allowed: false,
          status: 'WRONG_ACTOR_GROUP',
          redirectTo: canAccessRouteGroup(session, '(buyer)')
            ? '/(buyer)'
            : '/(auth)/unified-login',
          reason: 'Milk Buyer accounts cannot enter Farmer onboarding routes.',
          target,
        };
      }
      const upperStatus = String(session.status || '').trim().toUpperCase();
      if (role === 'GUEST_FARMER' && upperStatus && upperStatus !== 'UNREGISTERED' && upperStatus !== 'PENDING_APPROVAL') {
        return {
          allowed: false,
          status: 'WRONG_ACTOR_GROUP',
          redirectTo: '/(auth)/unified-login',
          reason: 'Guest farmer account status does not authorize onboarding access.',
          target,
        };
      }
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Onboarding route permitted.',
      target,
    };
  }

  // Hold rendering on protected routes (`(main)` / `(staff)`) while SecureStore hydrates
  if (options?.isLoadingSession) {
    return {
      allowed: false,
      status: 'LOADING',
      redirectTo: null,
      reason: 'Auth hydration in progress; delaying protected screen render.',
      target,
    };
  }

  if (!session?.token) {
    return {
      allowed: false,
      status: 'UNAUTHENTICATED',
      redirectTo: '/(auth)/unified-login',
      reason: 'Authentication required to open protected route.',
      target,
    };
  }

  if (target.group === 'unknown') {
    return {
      allowed: false,
      status: 'UNKNOWN_ROUTE',
      redirectTo: resolveInitialAuthDestination(session),
      reason: 'Unrecognized route defaults to DENY.',
      target,
    };
  }

  if (target.group === '(main)') {
    if (!canAccessRouteGroup(session, '(main)')) {
      const dest = resolveInitialAuthDestination(session);
      return {
        allowed: false,
        status: 'WRONG_ACTOR_GROUP',
        redirectTo: dest === '/(main)' ? '/(auth)/unified-login' : dest,
        reason: 'Farmer Portal requires a valid CUSTOMER actor and approved FARMER_CUSTOMER role.',
        target,
      };
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Authorized Farmer Portal access.',
      target,
    };
  }

  if (target.group === '(buyer)') {
    if (!isMilkBuyerIdentity(session)) {
      const dest = resolveInitialAuthDestination(session);
      return {
        allowed: false,
        status: 'WRONG_ACTOR_GROUP',
        redirectTo: dest === '/(buyer)' ? '/(auth)/unified-login' : dest,
        reason: 'Buyer routes strictly require a CUSTOMER actor with MILK_BUYER role.',
        target,
      };
    }
    if (!canAccessRouteGroup(session, '(buyer)')) {
      const upperStatus = String(session.status || '').trim().toUpperCase();
      const isBlockedStatus =
        upperStatus === 'PENDING_APPROVAL' ||
        upperStatus === 'UNREGISTERED' ||
        upperStatus === 'REJECTED' ||
        upperStatus === 'SUSPENDED' ||
        upperStatus === 'REVOKED' ||
        upperStatus === 'INACTIVE';
      return {
        allowed: false,
        status: isBlockedStatus ? 'WRONG_ACTOR_GROUP' : 'PERMISSION_DENIED',
        redirectTo: '/(auth)/unified-login',
        reason: isBlockedStatus
          ? 'Milk Buyer membership status is not active.'
          : 'Server-issued permissions do not include buyer:profile:read.',
        target,
        requiredPermissions: isBlockedStatus ? undefined : ['buyer:profile:read'],
      };
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Authorized Milk Buyer route access.',
      target,
    };
  }

  // `(staff)` group and permission-gated destinations
  if (!canAccessRouteGroup(session, '(staff)')) {
    const dest = resolveInitialAuthDestination(session);
    return {
      allowed: false,
      status: 'WRONG_ACTOR_GROUP',
      redirectTo: dest === '/(staff)' ? '/(auth)/unified-login' : dest,
      reason: 'Valid STAFF actor context and authorized staff role required for Staff routes.',
      target,
    };
  }

  const sub = target.subpath.toLowerCase();
  const perms = session.permissions;

  if (sub === '' || sub === 'index' || sub === 'notifications' || sub === 'more' || sub === 'security') {
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Authenticated Staff shell route permitted.',
      target,
    };
  }

  if (sub === 'analytics') {
    if (!canAccessStaffTab(perms, 'analytics')) {
      return {
        allowed: false,
        status: 'PERMISSION_DENIED',
        redirectTo: '/(staff)',
        reason: 'Server-issued permissions do not include Analytics/Reports access.',
        target,
        requiredPermissions: ANALYTICS_TAB_PERMISSIONS,
      };
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Authorized Analytics route.',
      target,
    };
  }

  if (sub === 'scan') {
    if (!canAccessStaffTab(perms, 'scan')) {
      return {
        allowed: false,
        status: 'PERMISSION_DENIED',
        redirectTo: '/(staff)',
        reason: 'Server-issued permissions do not include Scan/Collection or Identification access.',
        target,
        requiredPermissions: SCAN_ACTION_TAB_PERMISSIONS,
      };
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Authorized Scan/Collection route.',
      target,
    };
  }

  if (sub === 'support') {
    const spec = getStaffModuleSpec('support');
    if (!canAccessStaffModule(perms, 'support')) {
      return {
        allowed: false,
        status: 'PERMISSION_DENIED',
        redirectTo: '/(staff)',
        reason: 'Server-issued permissions do not include Helpdesk Support Inbox access.',
        target,
        requiredPermissions: spec?.requiredAnyPermissions,
      };
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Authorized Staff Support route.',
      target,
    };
  }

  if (sub === 'module' || sub.startsWith('module/')) {
    const modId = target.moduleId || sub.replace(/^module\/?/, '');
    const spec = getStaffModuleSpec(modId);
    if (!spec) {
      return {
        allowed: false,
        status: 'UNKNOWN_ROUTE',
        redirectTo: '/(staff)',
        reason: 'Unknown staff module defaults to DENY.',
        target,
      };
    }
    if (!canAccessStaffModule(perms, spec.id)) {
      return {
        allowed: false,
        status: 'PERMISSION_DENIED',
        redirectTo: '/(staff)',
        reason: `Missing server-issued permission for module '${spec.id}'.`,
        target,
        requiredPermissions: spec.requiredAnyPermissions,
      };
    }
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: `Authorized module '${spec.id}'.`,
      target,
    };
  }

  // Unknown `(staff)/*` destination defaults to DENY
  return {
    allowed: false,
    status: 'UNKNOWN_ROUTE',
    redirectTo: '/(staff)',
    reason: 'Unknown staff route defaults to DENY.',
    target,
  };
}

import type { UnifiedRoutingDecision } from '../../../types/unifiedAuth';
import {
  canAccessStaffModule,
  canAccessStaffTab,
  isFarmerRole,
  isForbiddenMobileRole,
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

export type RouteGroupKind = '(auth)' | '(main)' | '(staff)' | '(onboarding)' | 'root' | 'unknown';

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
  if (isForbiddenMobileRole(session.role)) {
    return '/(auth)/unified-login';
  }
  if (session.actorType === 'STAFF') {
    if (isFarmerRole(session.role)) {
      return '/(auth)/unified-login';
    }
    return '/(staff)';
  }
  if (session.status === 'PENDING_APPROVAL') {
    return '/(onboarding)/pending-approval';
  }
  if (session.status === 'UNREGISTERED') {
    return '/(onboarding)/dairy-discovery';
  }
  return '/(main)';
}

export function resolvePostOtpRoute(routingDecision: UnifiedRoutingDecision): string {
  switch (routingDecision) {
    case 'DIRECT_FARMER_DASHBOARD':
      return '/(main)';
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
  group: '(main)' | '(staff)'
): boolean {
  if (!session?.token) return false;
  if (isForbiddenMobileRole(session.role)) return false;

  if (group === '(staff)') {
    return session.actorType === 'STAFF' && !isFarmerRole(session.role);
  }

  if (session.actorType === 'STAFF') {
    return false;
  }

  const upperStatus = String(session.status || '').trim().toUpperCase();
  if (
    upperStatus === 'PENDING_APPROVAL' ||
    upperStatus === 'UNREGISTERED' ||
    upperStatus === 'REJECTED' ||
    upperStatus === 'SUSPENDED'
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
    if (first === '(auth)' || first === '(main)' || first === '(staff)' || first === '(onboarding)') {
      const rest = cleanSegs.slice(1);
      const joined = rest.join('/');
      if (first === '(staff)' && rest[0] === 'module') {
        const modId = paramModule || rest[1] || '';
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
  if (head === '(auth)' || head === '(main)' || head === '(staff)' || head === '(onboarding)') {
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

  const fullSub = parts.join('/');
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

  // Public auth screens are always accessible when not hydrating away from them
  if (target.group === '(auth)' || target.group === 'root') {
    return {
      allowed: true,
      status: 'ALLOW',
      redirectTo: null,
      reason: 'Public authentication or launch route.',
      target,
    };
  }

  // Onboarding flows: preserved for guests/farmers, denied to authenticated staff & forbidden roles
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
    if (session?.token && session.actorType === 'STAFF') {
      return {
        allowed: false,
        status: 'WRONG_ACTOR_GROUP',
        redirectTo: '/(staff)',
        reason: 'Staff accounts cannot enter customer onboarding routes.',
        target,
      };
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
    if (session.actorType === 'STAFF') {
      return {
        allowed: false,
        status: 'WRONG_ACTOR_GROUP',
        redirectTo: '/(staff)',
        reason: 'Staff session cannot enter the Farmer Portal route group.',
        target,
      };
    }
    if (!canAccessRouteGroup(session, '(main)')) {
      return {
        allowed: false,
        status: 'WRONG_ACTOR_GROUP',
        redirectTo: resolveInitialAuthDestination(session),
        reason: 'Farmer account status is not yet approved for Farmer Portal routes.',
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

  // `(staff)` group and permission-gated destinations
  if (!canAccessRouteGroup(session, '(staff)')) {
    return {
      allowed: false,
      status: 'WRONG_ACTOR_GROUP',
      redirectTo: resolveInitialAuthDestination(session),
      reason: 'Farmer or non-staff accounts cannot enter Staff routes.',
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

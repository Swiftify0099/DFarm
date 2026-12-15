import type { UnifiedRoutingDecision } from '../../../types/unifiedAuth';

export interface SessionRoutingSnapshot {
  token?: string | null;
  status?: string | null;
  actorType?: 'CUSTOMER' | 'STAFF' | string | null;
  role?: string | null;
}

const FORBIDDEN_MOBILE_STAFF_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);

export function resolveInitialAuthDestination(
  session: SessionRoutingSnapshot | null | undefined
): string {
  if (!session?.token) {
    return '/(auth)/unified-login';
  }
  if (session.actorType === 'STAFF') {
    if (session.role && FORBIDDEN_MOBILE_STAFF_ROLES.has(String(session.role).toUpperCase())) {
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
  const roleUpper = String(session.role || '').toUpperCase();
  if (FORBIDDEN_MOBILE_STAFF_ROLES.has(roleUpper)) return false;

  if (group === '(staff)') {
    return session.actorType === 'STAFF' && roleUpper !== 'FARMER_CUSTOMER' && roleUpper !== 'GUEST_FARMER';
  }
  return session.actorType !== 'STAFF';
}

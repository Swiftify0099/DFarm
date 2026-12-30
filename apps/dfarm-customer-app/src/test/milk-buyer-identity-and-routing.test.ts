import {
  BUYER_PERMISSION_KEYS,
  FARMER_ROLES,
  getRoleDisplayTranslationKey,
  isBuyerRole,
  isFarmerRole,
} from '../features/auth/unified/permissions';
import {
  canAccessRouteGroup,
  evaluateRouteAccess,
  hasConsistentActorAndRole,
  isApprovedFarmerIdentity,
  isGuestFarmerIdentity,
  isMilkBuyerIdentity,
  resolveHydratedSessionIdentity,
  resolveInitialAuthDestination,
  resolvePostOtpRoute,
} from '../features/auth/unified/routeGuard';
import { getTranslationDictionaries, type TranslationKey } from '../features/i18n/useCustomerLanguage';

function fakeJwt(payload: Record<string, unknown>): string {
  const b64 = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.sig`;
}

describe('Prompt 1 — MILK_BUYER Mobile Route Guard, Permissions & Localization', () => {
  it('keeps MILK_BUYER strictly outside FARMER_ROLES and validates actor/role combinations', () => {
    expect(FARMER_ROLES.has('MILK_BUYER')).toBe(false);
    expect(isFarmerRole('MILK_BUYER')).toBe(false);
    expect(isBuyerRole('MILK_BUYER')).toBe(true);
    expect(isBuyerRole('FARMER_CUSTOMER')).toBe(false);

    expect(hasConsistentActorAndRole('CUSTOMER', 'MILK_BUYER')).toBe(true);
    expect(hasConsistentActorAndRole('CUSTOMER', 'FARMER_CUSTOMER')).toBe(true);
    expect(hasConsistentActorAndRole('CUSTOMER', 'GUEST_FARMER')).toBe(true);
    expect(hasConsistentActorAndRole('STAFF', 'MILK_BUYER')).toBe(false);
    expect(hasConsistentActorAndRole('CUSTOMER', 'SUPER_ADMIN')).toBe(false);
    expect(hasConsistentActorAndRole('CUSTOMER', 'PLATFORM_OPERATOR')).toBe(false);
    expect(hasConsistentActorAndRole('INVALID' as any, 'MILK_BUYER')).toBe(false);

    const buyerSession = {
      token: fakeJwt({ actorType: 'CUSTOMER', role: 'MILK_BUYER' }),
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };
    expect(isMilkBuyerIdentity(buyerSession)).toBe(true);
    expect(isApprovedFarmerIdentity(buyerSession)).toBe(false);
    expect(isGuestFarmerIdentity(buyerSession)).toBe(false);
  });

  it('routes single-context MILK_BUYER directly to /(buyer) and fails closed for blocked states', () => {
    expect(resolvePostOtpRoute('DIRECT_BUYER_DASHBOARD')).toBe('/(buyer)');
    expect(resolvePostOtpRoute('DIRECT_FARMER_DASHBOARD')).toBe('/(main)');
    expect(resolvePostOtpRoute('DIRECT_STAFF_DASHBOARD')).toBe('/(staff)');
    expect(resolvePostOtpRoute('CONTEXT_CHOOSER')).toBe('/(auth)/account-context');

    const activeBuyer = {
      token: 'tok-b',
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };
    expect(resolveInitialAuthDestination(activeBuyer)).toBe('/(buyer)');

    for (const blocked of ['SUSPENDED', 'REVOKED', 'REJECTED', 'INACTIVE', 'PENDING_APPROVAL']) {
      expect(resolveInitialAuthDestination({ ...activeBuyer, status: blocked })).toBe(
        '/(auth)/unified-login'
      );
    }
  });

  it('enforces strict group isolation and server-issued Buyer permissions (zero role-name fallback)', () => {
    const activeBuyer = {
      token: 'tok-buyer',
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };
    const buyerWithoutPerms = {
      ...activeBuyer,
      permissions: [],
    };
    const farmer = {
      token: 'tok-farmer',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      status: 'APPROVED',
      permissions: ['collections:read', 'ledger:read'],
    };
    const staff = {
      token: 'tok-staff',
      actorType: 'STAFF',
      role: 'COLLECTION_OPERATOR',
      status: 'APPROVED',
      permissions: ['collections:intake'],
    };
    const superAdmin = {
      token: 'tok-sa',
      actorType: 'STAFF',
      role: 'SUPER_ADMIN',
      status: 'APPROVED',
      permissions: ['platform:admin'],
    };

    expect(canAccessRouteGroup(activeBuyer, '(buyer)')).toBe(true);
    expect(canAccessRouteGroup(activeBuyer, '(main)')).toBe(false);
    expect(canAccessRouteGroup(activeBuyer, '(staff)')).toBe(false);
    expect(evaluateRouteAccess(activeBuyer, '/(onboarding)/register').allowed).toBe(false);

    // Zero implicit grants when server permissions are missing/empty
    expect(canAccessRouteGroup(buyerWithoutPerms, '(buyer)')).toBe(false);
    expect(evaluateRouteAccess(buyerWithoutPerms, '/(buyer)').status).toBe('PERMISSION_DENIED');

    // Cross-actor isolation
    expect(canAccessRouteGroup(farmer, '(buyer)')).toBe(false);
    expect(evaluateRouteAccess(farmer, '/(buyer)').status).toBe('WRONG_ACTOR_GROUP');
    expect(canAccessRouteGroup(farmer, '(main)')).toBe(true);
    expect(canAccessRouteGroup(staff, '(buyer)')).toBe(false);
    expect(canAccessRouteGroup(staff, '(staff)')).toBe(true);
    expect(evaluateRouteAccess(superAdmin, '/(buyer)').status).toBe('FORBIDDEN_ROLE');
  });

  it('hydrates stored MILK_BUYER only with explicit matching actorType & JWT, failing closed otherwise', () => {
    const validBuyerJwt = fakeJwt({ actorType: 'CUSTOMER', role: 'MILK_BUYER' });
    expect(
      resolveHydratedSessionIdentity({
        token: validBuyerJwt,
        storedActorType: 'CUSTOMER',
        storedRole: 'MILK_BUYER',
      })
    ).toEqual({
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      identityEstablished: true,
    });

    // Missing storedActorType must NOT silently infer CUSTOMER for MILK_BUYER
    expect(
      resolveHydratedSessionIdentity({
        token: validBuyerJwt,
        storedActorType: null,
        storedRole: 'MILK_BUYER',
      }).identityEstablished
    ).toBe(false);

    // Mismatched role vs JWT fails closed
    expect(
      resolveHydratedSessionIdentity({
        token: fakeJwt({ actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER' }),
        storedActorType: 'CUSTOMER',
        storedRole: 'MILK_BUYER',
      }).identityEstablished
    ).toBe(false);
  });

  it('provides trilingual EN/MR/KN labels for MILK_BUYER context badge and placeholder', () => {
    expect(getRoleDisplayTranslationKey('MILK_BUYER')).toBe('roleMilkBuyerLabel');
    const dicts = getTranslationDictionaries();
    const keys: TranslationKey[] = [
      'buyerContextBadge',
      'roleMilkBuyerLabel',
      'buyerPlaceholderTitle',
      'buyerPlaceholderSubtitle',
      'buyerPlaceholderStatusLabel',
      'buyerPlaceholderDairyLabel',
      'buyerPlaceholderSignOutBtn',
    ];
    for (const k of keys) {
      expect(dicts[k].en.trim().length).toBeGreaterThan(0);
      expect(dicts[k].mr.trim().length).toBeGreaterThan(0);
      expect(dicts[k].kn.trim().length).toBeGreaterThan(0);
    }
  });
});

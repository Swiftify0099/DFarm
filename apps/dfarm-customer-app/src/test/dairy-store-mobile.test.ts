import {
  canAccessStaffModule,
  getStaffModuleSpec,
  OWNER_COMMAND_TILES,
} from '../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import { getTranslationDictionaries } from '../features/i18n/useCustomerLanguage';

describe('Prompt 3: Mobile Staff Dairy Store authorization & parity', () => {
  it('registers dairy-store module with strict server-issued permissions', () => {
    const spec = getStaffModuleSpec('dairy-store');
    expect(spec).not.toBeNull();
    expect(spec?.requiredAnyPermissions).toEqual(['dairy_store:read', 'dairy_store:manage']);
    // Preserve existing 12 static Owner Command Tiles (dairy-store is appended dynamically when hasOwnShop=true)
    expect(OWNER_COMMAND_TILES.length).toBe(12);
  });

  it('allows authorized staff/admin and denies unauthorized staff, farmer, buyer, and platform roles', () => {
    expect(canAccessStaffModule(['dairy_store:manage'], 'dairy-store')).toBe(true);
    expect(canAccessStaffModule(['dairy_store:read'], 'dairy-store')).toBe(true);
    expect(canAccessStaffModule(['feed:manage', 'collections:intake'], 'dairy-store')).toBe(false);

    const allowedAdmin = evaluateRouteAccess(
      {
        token: 'tok',
        actorType: 'STAFF',
        role: 'DAIRY_ADMIN',
        status: 'ACTIVE',
        permissions: ['dairy_store:read', 'dairy_store:manage'],
      },
      '/(staff)/module/dairy-store'
    );
    expect(allowedAdmin.allowed).toBe(true);

    const deniedOperator = evaluateRouteAccess(
      {
        token: 'tok',
        actorType: 'STAFF',
        role: 'COLLECTION_OPERATOR',
        status: 'ACTIVE',
        permissions: ['collections:intake'],
      },
      '/(staff)/module/dairy-store'
    );
    expect(deniedOperator.allowed).toBe(false);

    for (const blocked of [
      { actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER', permissions: ['dairy_store:manage'] },
      { actorType: 'CUSTOMER', role: 'GUEST_FARMER', permissions: ['dairy_store:manage'] },
      { actorType: 'CUSTOMER', role: 'MILK_BUYER', permissions: ['buyer:profile:read'] },
      { actorType: 'STAFF', role: 'SUPER_ADMIN', permissions: ['dairy_store:manage'] },
      { actorType: 'STAFF', role: 'PLATFORM_OPERATOR', permissions: ['central_store:read'] },
    ]) {
      const dec = evaluateRouteAccess(
        { token: 'tok', status: 'ACTIVE', ...blocked },
        '/(staff)/module/dairy-store'
      );
      expect(dec.allowed).toBe(false);
    }
  });

  it('provides EN/MR/KN localization keys for Dairy Store', () => {
    const dicts = getTranslationDictionaries();
    for (const key of ['modDairyStoreTitle', 'modDairyStoreDesc'] as const) {
      expect(dicts[key].en.trim().length).toBeGreaterThan(0);
      expect(dicts[key].mr.trim().length).toBeGreaterThan(0);
      expect(dicts[key].kn.trim().length).toBeGreaterThan(0);
    }
  });
});

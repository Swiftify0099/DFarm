const store: Record<string, string> = {};

jest.mock('react-native', () => ({
  Platform: {
    OS: 'android',
    Version: '14',
    constants: { Model: 'Pixel 8', Brand: 'Google' },
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    isDevice: true,
    deviceName: 'Pixel 8 Test',
    expoConfig: { version: '1.0.0' },
  },
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k: string, v: string) => {
    store[k] = v;
  }),
  getItemAsync: jest.fn(async (k: string) => store[k] ?? null),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete store[k];
  }),
}));

import fs from 'node:fs';
import path from 'node:path';
import { apiClient, subscribeCustomerAuthExpired } from '../services/api-client';
import { secureStorage } from '../services/secure-storage';
import {
  buildDeviceInstallationPayload,
  getOrCreatePersistentInstallationCredentials,
} from '../features/devices/deviceIdentity';
import {
  useCustomerLanguageStore,
  getTranslationDictionaries,
  type CustomerLocale,
} from '../features/i18n/useCustomerLanguage';
import {
  canAccessRouteGroup,
  evaluateRouteAccess,
  resolveInitialAuthDestination,
  resolvePostOtpRoute,
} from '../features/auth/unified/routeGuard';

describe('DDFarm Expo App — Unified Auth, Trilingual EN/MR/KN & Personal Device Persistence', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    jest.restoreAllMocks();
    useCustomerLanguageStore.getState().setLocale('en');
  });

  it('cycles EN -> MR -> KN -> EN cleanly without breaking existing toggleLocale parity', () => {
    const langStore = useCustomerLanguageStore.getState();
    expect(useCustomerLanguageStore.getState().locale).toBe('en');
    langStore.toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('mr');
    langStore.toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('kn');
    langStore.toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('en');

    const locales: CustomerLocale[] = ['en', 'mr', 'kn'];
    const dicts = getTranslationDictionaries();
    for (const [key, entry] of Object.entries(dicts)) {
      for (const loc of locales) {
        expect(typeof entry[loc]).toBe('string');
        expect(entry[loc].trim().length).toBeGreaterThan(0);
      }
      expect(key.length).toBeGreaterThan(0);
    }
    for (const loc of locales) {
      useCustomerLanguageStore.getState().setLocale(loc);
      expect(useCustomerLanguageStore.getState().locale).toBe(loc);
    }
  });

  it('persists cryptographic installationId and deviceCredential across logout and simulated restarts', async () => {
    // Concurrent initialization should produce identical credentials once
    const [firstA, firstB] = await Promise.all([
      getOrCreatePersistentInstallationCredentials(),
      getOrCreatePersistentInstallationCredentials(),
    ]);
    expect(firstA.installationId).toBe(firstB.installationId);
    expect(firstA.deviceCredential).toBe(firstB.deviceCredential);
    expect(firstA.installationId.startsWith('inst_')).toBe(true);
    expect(firstA.deviceCredential.startsWith('cred_')).toBe(true);

    // Save unified session then clearSession (simulating logout)
    await secureStorage.saveSession({
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
      customerId: 'user-1',
      globalCustomerId: 'glob-1',
      dairyId: 'dairy-1',
      dairyName: 'Sahyadri Dairy',
      status: 'APPROVED',
      actorType: 'STAFF',
      role: 'COLLECTION_OPERATOR',
      personId: 'person-1',
      mobileDeviceId: 'dev-uuid-1',
      mobileDeviceSlot: 'PRIMARY',
      permissions: ['collections:view_session'],
    });
    expect(await secureStorage.getActorType()).toBe('STAFF');
    expect(await secureStorage.getMobileDeviceSlot()).toBe('PRIMARY');
    expect(await secureStorage.getPermissions()).toEqual(['collections:view_session']);

    await secureStorage.clearSession();
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await secureStorage.getDairyId()).toBeNull();

    // Critical invariant: logout never wipes persistent installation identity
    const afterLogoutPayload = await buildDeviceInstallationPayload();
    expect(afterLogoutPayload.installationId).toBe(firstA.installationId);
    expect(afterLogoutPayload.deviceCredential).toBe(firstA.deviceCredential);
    expect(afterLogoutPayload.platform).toBe('ANDROID');
    expect(afterLogoutPayload.deviceModel).toContain('Pixel 8');
  });

  it('clears stale X-Dairy-Id when saving session without a dairyId', async () => {
    await secureStorage.saveSession({
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
      dairyId: 'dairy-old',
      dairyName: 'Old Dairy',
      status: 'APPROVED',
    });
    expect(await secureStorage.getDairyId()).toBe('dairy-old');

    await secureStorage.saveSession({
      accessToken: 'acc-guest',
      refreshToken: 'acc-guest',
      dairyId: null,
      dairyName: null,
      status: 'UNREGISTERED',
    });
    expect(await secureStorage.getDairyId()).toBeNull();
    expect(await secureStorage.getDairyName()).toBeNull();
  });

  it('enforces strict Farmer vs Staff route-group isolation and blocks Super Admin roles', () => {
    expect(resolveInitialAuthDestination(null)).toBe('/(auth)/unified-login');
    expect(
      resolveInitialAuthDestination({
        token: 't',
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        status: 'APPROVED',
      })
    ).toBe('/(main)');
    expect(
      resolveInitialAuthDestination({
        token: 't',
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        status: 'PENDING_APPROVAL',
      })
    ).toBe('/(onboarding)/pending-approval');
    // Missing role on CUSTOMER must fail-closed to unified login rather than failing open to /(main)
    expect(resolveInitialAuthDestination({ token: 't', actorType: 'CUSTOMER', status: 'APPROVED' })).toBe(
      '/(auth)/unified-login'
    );
    expect(
      resolveInitialAuthDestination({ token: 't', actorType: 'STAFF', role: 'CENTER_MANAGER' })
    ).toBe('/(staff)');
    expect(
      resolveInitialAuthDestination({ token: 't', actorType: 'STAFF', role: 'SUPER_ADMIN' })
    ).toBe('/(auth)/unified-login');

    expect(canAccessRouteGroup({ token: 't', actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER' }, '(main)')).toBe(true);
    expect(canAccessRouteGroup({ token: 't', actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER' }, '(staff)')).toBe(false);
    expect(canAccessRouteGroup({ token: 't', actorType: 'STAFF', role: 'COLLECTION_OPERATOR' }, '(staff)')).toBe(true);
    expect(canAccessRouteGroup({ token: 't', actorType: 'STAFF', role: 'COLLECTION_OPERATOR' }, '(main)')).toBe(false);
    expect(canAccessRouteGroup({ token: 't', actorType: 'STAFF', role: 'SUPER_ADMIN' }, '(staff)')).toBe(false);

    expect(resolvePostOtpRoute('DIRECT_FARMER_DASHBOARD')).toBe('/(main)');
    expect(resolvePostOtpRoute('DIRECT_STAFF_DASHBOARD')).toBe('/(staff)');
    expect(resolvePostOtpRoute('STAFF_DAIRY_SELECT')).toBe('/(auth)/staff-dairy-select');
    expect(resolvePostOtpRoute('CONTEXT_CHOOSER')).toBe('/(auth)/account-context');
    expect(resolvePostOtpRoute('CUSTOMER_SELECT_DAIRY')).toBe('/(auth)/account-context');
    expect(resolvePostOtpRoute('CUSTOMER_PENDING_APPROVAL')).toBe('/(onboarding)/pending-approval');
    expect(resolvePostOtpRoute('CUSTOMER_DAIRY_DISCOVERY')).toBe('/(onboarding)/dairy-discovery');

    // Public legal routes must work without authentication while unknown routes stay denied
    for (const legalPath of ['/privacy', '/privacy-policy', '/account-deletion', '/delete-account']) {
      expect(evaluateRouteAccess(null, legalPath)).toMatchObject({ allowed: true, status: 'ALLOW' });
    }
    expect(evaluateRouteAccess(null, '/unknown-secret-route')).toMatchObject({
      allowed: false,
      status: 'UNAUTHENTICATED',
    });
  });

  it('immediately clears session and notifies auth expiry when API returns 401 MOBILE_DEVICE_REVOKED', async () => {
    await secureStorage.saveSession({
      accessToken: 'revoked-access-tok',
      refreshToken: 'revoked-refresh-tok',
      customerId: 'user-1',
      status: 'APPROVED',
      actorType: 'STAFF',
      role: 'DAIRY_ADMIN',
    });

    let expiredEvents = 0;
    const unsub = subscribeCustomerAuthExpired(() => {
      expiredEvents += 1;
    });

    apiClient.defaults.adapter = async (config) => {
      const err: any = new Error('Device revoked');
      err.config = config;
      err.response = {
        status: 401,
        headers: {},
        data: {
          success: false,
          error: {
            code: 'MOBILE_DEVICE_REVOKED',
            message: 'This mobile device has been revoked.',
          },
        },
      };
      throw err;
    };

    await expect(apiClient.get('/auth/unified/devices')).rejects.toBeDefined();
    expect(expiredEvents).toBe(1);
    expect(await secureStorage.getAccessToken()).toBeNull();
    unsub();
  });

  it('prohibits debug signing fallback in release Gradle config and ignores local signing credentials', () => {
    const appDir = path.resolve(__dirname, '../..');
    const buildGradle = fs.readFileSync(path.join(appDir, 'android/app/build.gradle'), 'utf8');
    const releaseMatch = buildGradle.match(/buildTypes\s*\{[\s\S]*?\brelease\s*\{([\s\S]*?)\n\s{8}\}/);
    expect(releaseMatch).not.toBeNull();
    const releaseBlockNoComments = releaseMatch![1]!.replace(/\/\/[^\n]*/g, '');
    expect(releaseBlockNoComments).toContain('signingConfig signingConfigs.release');
    expect(releaseBlockNoComments).not.toContain('signingConfigs.debug');
    expect(buildGradle).toContain("tasks.register('validateReleaseSigning')");
    expect(buildGradle).toContain('BLOCKED — OPERATOR UPLOAD KEY REQUIRED');
    expect(buildGradle).toContain('BLOCKED — DEBUG KEYSTORE PROHIBITED FOR RELEASE');
    expect(buildGradle).toContain('Release(Bundle|Apk|UniversalApk)?$');

    const rootGitignore = fs.readFileSync(path.resolve(appDir, '../../.gitignore'), 'utf8');
    const androidGitignore = fs.readFileSync(path.join(appDir, 'android/.gitignore'), 'utf8');
    expect(rootGitignore).toContain('signing.properties');
    expect(rootGitignore).toContain('*.keystore');
    expect(androidGitignore).toContain('signing.properties');
    expect(fs.existsSync(path.join(appDir, 'android/signing.properties.example'))).toBe(true);
  });
});

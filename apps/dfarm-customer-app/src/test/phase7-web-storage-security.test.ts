const nativeStore: Record<string, string> = {};

jest.mock('react-native', () => ({
  Platform: { OS: 'web', Version: 'browser', constants: {} },
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async () => {
    throw new Error('SecureStore unavailable on web');
  }),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(async () => {}),
}));

import { secureStorage } from '../services/secure-storage';

function makeMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

describe('Phase 7 Expo Web Secure Storage Isolation', () => {
  const origWindow = (globalThis as any).window;
  let ls: ReturnType<typeof makeMockStorage>;
  let ss: ReturnType<typeof makeMockStorage>;

  beforeEach(async () => {
    for (const k of Object.keys(nativeStore)) delete nativeStore[k];
    ls = makeMockStorage();
    ss = makeMockStorage();
    (globalThis as any).window = {
      localStorage: ls,
      sessionStorage: ss,
    };
    await secureStorage.clearSession();
  });

  afterAll(() => {
    (globalThis as any).window = origWindow;
  });

  it('never writes access/refresh tokens or user identity to localStorage on Web', async () => {
    ls.setItem('dfarm_access_token', 'legacy-plaintext-token');
    ls.setItem('dfarm_refresh_token', 'legacy-plaintext-refresh');

    await secureStorage.saveSession({
      accessToken: 'jwt-web-access-123',
      refreshToken: 'jwt-web-refresh-456',
      customerId: 'cust-1',
      dairyId: 'dairy-1',
      dairyName: 'Sahyadri Dairy',
      status: 'APPROVED',
      actorType: 'STAFF',
      role: 'DAIRY_OWNER',
      permissions: ['dairy:manage_staff'],
      centerIds: ['cen-1'],
    });

    const localDump = JSON.stringify(ls.dump());
    expect(localDump).not.toContain('jwt-web-access-123');
    expect(localDump).not.toContain('jwt-web-refresh-456');
    expect(localDump).not.toContain('legacy-plaintext-token');
    expect(ls.getItem('dfarm_access_token')).toBeNull();
    expect(ls.getItem('dfarm_refresh_token')).toBeNull();

    const sessDump = JSON.stringify(ss.dump());
    expect(sessDump).not.toContain('jwt-web-access-123');
    expect(sessDump).not.toContain('jwt-web-refresh-456');

    expect(await secureStorage.getAccessToken()).toBe('jwt-web-access-123');
    expect(await secureStorage.getRefreshToken()).toBe('jwt-web-refresh-456');

    await secureStorage.setPersonalInstallationId('inst-web-1');
    await secureStorage.setPersonalDeviceCredential('cred-web-1');
    expect(JSON.stringify(ls.dump())).not.toContain('cred-web-1');

    await secureStorage.setPreferredLocale('kn');
    expect(ls.getItem('ddfarm_preferred_locale')).toBe('kn');

    await secureStorage.clearSession();
    expect(await secureStorage.getAccessToken()).toBeNull();
    expect(await secureStorage.getPersonalInstallationId()).toBe('inst-web-1');
    expect(await secureStorage.getPersonalDeviceCredential()).toBe('cred-web-1');
  });
});

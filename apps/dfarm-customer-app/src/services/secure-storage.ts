import * as SecureStore from 'expo-secure-store';

const KEYS = {
  ACCESS_TOKEN: 'dfarm_access_token',
  REFRESH_TOKEN: 'dfarm_refresh_token',
  CUSTOMER_ID: 'dfarm_customer_id',
  GLOBAL_CUSTOMER_ID: 'dfarm_global_customer_id',
  DAIRY_ID: 'dfarm_dairy_id',
  DAIRY_NAME: 'dfarm_dairy_name',
  DAIRY_CODE: 'dfarm_dairy_code',
  AUTH_STATUS: 'dfarm_auth_status',
  PHONE_NUMBER: 'dfarm_phone_number',
  ACTOR_TYPE: 'dfarm_actor_type',
  USER_ROLE: 'dfarm_user_role',
  PERSON_ID: 'dfarm_person_id',
  CENTER_ID: 'dfarm_center_id',
  CENTER_NAME: 'dfarm_center_name',
  FULL_NAME: 'dfarm_full_name',
  PERMISSIONS_JSON: 'dfarm_permissions_json',
  CENTER_IDS_JSON: 'dfarm_center_ids_json',
  MOBILE_DEVICE_ID: 'dfarm_mobile_device_id',
  MOBILE_DEVICE_SLOT: 'dfarm_mobile_device_slot',
  // Persistent installation credentials: NEVER wiped on ordinary logout/clearSession
  PERSONAL_INSTALLATION_ID: 'ddfarm_personal_device_installation_id',
  PERSONAL_DEVICE_CREDENTIAL: 'ddfarm_personal_device_credential',
  PREFERRED_LOCALE: 'ddfarm_preferred_locale',
} as const;

const isWeb = typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

async function safeSetItem(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    if (isWeb) {
      window.localStorage.setItem(key, value);
    }
  }
}

async function safeGetItem(key: string): Promise<string | null> {
  try {
    const val = await SecureStore.getItemAsync(key);
    if (val !== null && val !== undefined) return val;
  } catch {
    // continue to web fallback
  }
  if (isWeb) {
    return window.localStorage.getItem(key);
  }
  return null;
}

async function safeDeleteItem(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // continue
  }
  if (isWeb) {
    window.localStorage.removeItem(key);
  }
}

export class SecureStorageService {
  async saveSession(params: {
    accessToken: string;
    refreshToken: string;
    customerId?: string;
    globalCustomerId?: string | null;
    dairyId?: string | null;
    dairyName?: string | null;
    dairyCode?: string | null;
    status: string;
    actorType?: 'CUSTOMER' | 'STAFF';
    role?: string;
    personId?: string;
    centerId?: string | null;
    centerName?: string | null;
    fullName?: string | null;
    permissions?: string[];
    centerIds?: string[];
    mobileDeviceId?: string;
    mobileDeviceSlot?: 'PRIMARY' | 'SECONDARY';
  }): Promise<void> {
    await safeSetItem(KEYS.ACCESS_TOKEN, params.accessToken);
    await safeSetItem(KEYS.REFRESH_TOKEN, params.refreshToken);
    await safeSetItem(KEYS.AUTH_STATUS, params.status);

    if (params.customerId) {
      await safeSetItem(KEYS.CUSTOMER_ID, params.customerId);
    }
    if (params.globalCustomerId !== undefined) {
      if (params.globalCustomerId) {
        await safeSetItem(KEYS.GLOBAL_CUSTOMER_ID, params.globalCustomerId);
      } else {
        await safeDeleteItem(KEYS.GLOBAL_CUSTOMER_ID);
      }
    }
    if (params.dairyId !== undefined) {
      if (params.dairyId) {
        await safeSetItem(KEYS.DAIRY_ID, params.dairyId);
      } else {
        await safeDeleteItem(KEYS.DAIRY_ID);
      }
    }
    if (params.dairyName !== undefined) {
      if (params.dairyName) {
        await safeSetItem(KEYS.DAIRY_NAME, params.dairyName);
      } else {
        await safeDeleteItem(KEYS.DAIRY_NAME);
      }
    }
    if (params.dairyCode !== undefined) {
      if (params.dairyCode) {
        await safeSetItem(KEYS.DAIRY_CODE, params.dairyCode);
      } else {
        await safeDeleteItem(KEYS.DAIRY_CODE);
      }
    }
    if (params.actorType) {
      await safeSetItem(KEYS.ACTOR_TYPE, params.actorType);
    }
    if (params.role) {
      await safeSetItem(KEYS.USER_ROLE, params.role);
    }
    if (params.personId) {
      await safeSetItem(KEYS.PERSON_ID, params.personId);
    }
    if (params.centerId !== undefined) {
      if (params.centerId) {
        await safeSetItem(KEYS.CENTER_ID, params.centerId);
      } else {
        await safeDeleteItem(KEYS.CENTER_ID);
      }
    }
    if (params.centerName !== undefined) {
      if (params.centerName) {
        await safeSetItem(KEYS.CENTER_NAME, params.centerName);
      } else {
        await safeDeleteItem(KEYS.CENTER_NAME);
      }
    }
    if (params.fullName !== undefined) {
      if (params.fullName) {
        await safeSetItem(KEYS.FULL_NAME, params.fullName);
      } else {
        await safeDeleteItem(KEYS.FULL_NAME);
      }
    }
    if (params.permissions !== undefined) {
      await safeSetItem(KEYS.PERMISSIONS_JSON, JSON.stringify(params.permissions || []));
    }
    if (params.centerIds !== undefined) {
      await safeSetItem(KEYS.CENTER_IDS_JSON, JSON.stringify(params.centerIds || []));
    }
    if (params.mobileDeviceId) {
      await safeSetItem(KEYS.MOBILE_DEVICE_ID, params.mobileDeviceId);
    }
    if (params.mobileDeviceSlot) {
      await safeSetItem(KEYS.MOBILE_DEVICE_SLOT, params.mobileDeviceSlot);
    }
  }

  async getAccessToken(): Promise<string | null> {
    return await safeGetItem(KEYS.ACCESS_TOKEN);
  }

  async getRefreshToken(): Promise<string | null> {
    return await safeGetItem(KEYS.REFRESH_TOKEN);
  }

  async getDairyId(): Promise<string | null> {
    return await safeGetItem(KEYS.DAIRY_ID);
  }

  async getDairyName(): Promise<string | null> {
    return await safeGetItem(KEYS.DAIRY_NAME);
  }

  async getDairyCode(): Promise<string | null> {
    return await safeGetItem(KEYS.DAIRY_CODE);
  }

  async getCustomerId(): Promise<string | null> {
    return await safeGetItem(KEYS.CUSTOMER_ID);
  }

  async getGlobalCustomerId(): Promise<string | null> {
    return await safeGetItem(KEYS.GLOBAL_CUSTOMER_ID);
  }

  async saveGlobalCustomerId(id: string): Promise<void> {
    await safeSetItem(KEYS.GLOBAL_CUSTOMER_ID, id);
  }

  async getAuthStatus(): Promise<string | null> {
    return await safeGetItem(KEYS.AUTH_STATUS);
  }

  async savePhoneNumber(phone: string): Promise<void> {
    await safeSetItem(KEYS.PHONE_NUMBER, phone);
  }

  async getPhoneNumber(): Promise<string | null> {
    return await safeGetItem(KEYS.PHONE_NUMBER);
  }

  async getActorType(): Promise<'CUSTOMER' | 'STAFF' | null> {
    const val = await safeGetItem(KEYS.ACTOR_TYPE);
    if (val === 'STAFF' || val === 'CUSTOMER') return val;
    return null;
  }

  async getRawActorType(): Promise<string | null> {
    return await safeGetItem(KEYS.ACTOR_TYPE);
  }

  async getUserRole(): Promise<string | null> {
    return await safeGetItem(KEYS.USER_ROLE);
  }

  async getPersonId(): Promise<string | null> {
    return await safeGetItem(KEYS.PERSON_ID);
  }

  async getCenterId(): Promise<string | null> {
    return await safeGetItem(KEYS.CENTER_ID);
  }

  async getCenterName(): Promise<string | null> {
    return await safeGetItem(KEYS.CENTER_NAME);
  }

  async getFullName(): Promise<string | null> {
    return await safeGetItem(KEYS.FULL_NAME);
  }

  async getPermissions(): Promise<string[]> {
    const raw = await safeGetItem(KEYS.PERMISSIONS_JSON);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async getCenterIds(): Promise<string[]> {
    const raw = await safeGetItem(KEYS.CENTER_IDS_JSON);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async getMobileDeviceId(): Promise<string | null> {
    return await safeGetItem(KEYS.MOBILE_DEVICE_ID);
  }

  async getMobileDeviceSlot(): Promise<'PRIMARY' | 'SECONDARY' | null> {
    const val = await safeGetItem(KEYS.MOBILE_DEVICE_SLOT);
    if (val === 'PRIMARY' || val === 'SECONDARY') return val;
    return null;
  }

  async getPersonalInstallationId(): Promise<string | null> {
    return await safeGetItem(KEYS.PERSONAL_INSTALLATION_ID);
  }

  async setPersonalInstallationId(installationId: string): Promise<void> {
    await safeSetItem(KEYS.PERSONAL_INSTALLATION_ID, installationId);
  }

  async getPersonalDeviceCredential(): Promise<string | null> {
    return await safeGetItem(KEYS.PERSONAL_DEVICE_CREDENTIAL);
  }

  async setPersonalDeviceCredential(credential: string): Promise<void> {
    await safeSetItem(KEYS.PERSONAL_DEVICE_CREDENTIAL, credential);
  }

  async getPreferredLocale(): Promise<'en' | 'mr' | 'kn' | null> {
    const val = await safeGetItem(KEYS.PREFERRED_LOCALE);
    if (val === 'en' || val === 'mr' || val === 'kn') return val;
    return null;
  }

  async setPreferredLocale(locale: 'en' | 'mr' | 'kn'): Promise<void> {
    await safeSetItem(KEYS.PREFERRED_LOCALE, locale);
  }

  async clearSession(): Promise<void> {
    await safeDeleteItem(KEYS.ACCESS_TOKEN);
    await safeDeleteItem(KEYS.REFRESH_TOKEN);
    await safeDeleteItem(KEYS.CUSTOMER_ID);
    await safeDeleteItem(KEYS.GLOBAL_CUSTOMER_ID);
    await safeDeleteItem(KEYS.DAIRY_ID);
    await safeDeleteItem(KEYS.DAIRY_NAME);
    await safeDeleteItem(KEYS.DAIRY_CODE);
    await safeDeleteItem(KEYS.AUTH_STATUS);
    await safeDeleteItem(KEYS.PHONE_NUMBER);
    await safeDeleteItem(KEYS.ACTOR_TYPE);
    await safeDeleteItem(KEYS.USER_ROLE);
    await safeDeleteItem(KEYS.PERSON_ID);
    await safeDeleteItem(KEYS.CENTER_ID);
    await safeDeleteItem(KEYS.CENTER_NAME);
    await safeDeleteItem(KEYS.FULL_NAME);
    await safeDeleteItem(KEYS.PERMISSIONS_JSON);
    await safeDeleteItem(KEYS.CENTER_IDS_JSON);
    await safeDeleteItem(KEYS.MOBILE_DEVICE_ID);
    await safeDeleteItem(KEYS.MOBILE_DEVICE_SLOT);
    // Intentionally preserve PERSONAL_INSTALLATION_ID & PERSONAL_DEVICE_CREDENTIAL across logout & restarts
  }
}

export const secureStorage = new SecureStorageService();


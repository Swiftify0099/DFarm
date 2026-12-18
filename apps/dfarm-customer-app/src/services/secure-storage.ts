import { Platform } from 'react-native';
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

const PERSISTENT_CREDENTIAL_KEYS = new Set<string>([
  KEYS.PERSONAL_INSTALLATION_ID,
  KEYS.PERSONAL_DEVICE_CREDENTIAL,
]);

const WEB_KEYSTORE_DB = 'ddfarm_web_keystore_v1';
const WEB_KEYSTORE_VERSION = 1;
const WEB_SESSION_STORAGE_PREFIX = 'ddfarm_sec_sess_v1:';

const webSessionMemory = new Map<string, string>();
const webCredentialMemory = new Map<string, string>();
const cachedCryptoKeys = new Map<string, CryptoKey>();
let cachedKeystoreDbPromise: Promise<IDBDatabase | null> | null = null;

function isWebPlatform(): boolean {
  return Platform.OS === 'web';
}

function getSafeCrypto(): Crypto | null {
  if (typeof globalThis === 'undefined') return null;
  const c = (globalThis as any).crypto as Crypto | undefined;
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') return null;
  return c;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function decodeBase64(encoded: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(encoded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(encoded, 'base64'));
}

function scrubLegacyLocalStorageKey(key: string): void {
  if (key === KEYS.PREFERRED_LOCALE) return;
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
}

function openWebKeystoreDb(): Promise<IDBDatabase | null> {
  if (cachedKeystoreDbPromise) return cachedKeystoreDbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  cachedKeystoreDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(WEB_KEYSTORE_DB, WEB_KEYSTORE_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('keys')) {
          db.createObjectStore('keys');
        }
        if (!db.objectStoreNames.contains('credentials')) {
          db.createObjectStore('credentials');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          cachedKeystoreDbPromise = null;
          cachedCryptoKeys.clear();
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedKeystoreDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedKeystoreDbPromise = null;
      resolve(null);
    }
  });
  return cachedKeystoreDbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openWebKeystoreDb();
  if (!db) return null;
  return await new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(storeName: string, key: string, value: unknown): Promise<boolean> {
  const db = await openWebKeystoreDb();
  if (!db) return false;
  return await new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openWebKeystoreDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getOrCreateWebAesKey(purpose: 'session_aes_key' | 'device_aes_key'): Promise<CryptoKey | null> {
  const cached = cachedCryptoKeys.get(purpose);
  if (cached) return cached;

  const webCrypto = getSafeCrypto();
  if (!webCrypto) return null;

  const stored = await idbGet<CryptoKey>('keys', purpose);
  if (stored) {
    cachedCryptoKeys.set(purpose, stored);
    return stored;
  }

  try {
    // Non-extractable AES-GCM-256 key isolated in ddfarm_web_keystore_v1 (never extractable into JS/localStorage)
    const generated = await webCrypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    cachedCryptoKeys.set(purpose, generated);
    await idbSet('keys', purpose, generated);
    return generated;
  } catch {
    return null;
  }
}

interface EncryptedEnvelope {
  v: 1;
  iv: string;
  ct: string;
}

async function encryptWebValue(
  plaintext: string,
  purpose: 'session_aes_key' | 'device_aes_key'
): Promise<EncryptedEnvelope | null> {
  const webCrypto = getSafeCrypto();
  if (!webCrypto) return null;
  const key = await getOrCreateWebAesKey(purpose);
  if (!key) return null;
  try {
    const iv = webCrypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuffer = await webCrypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return {
      v: 1,
      iv: encodeBase64(iv),
      ct: encodeBase64(new Uint8Array(cipherBuffer)),
    };
  } catch {
    return null;
  }
}

async function decryptWebValue(
  envelope: EncryptedEnvelope | null,
  purpose: 'session_aes_key' | 'device_aes_key'
): Promise<string | null> {
  if (!envelope || envelope.v !== 1 || typeof envelope.iv !== 'string' || typeof envelope.ct !== 'string') {
    return null;
  }
  const webCrypto = getSafeCrypto();
  if (!webCrypto) return null;
  const key = await getOrCreateWebAesKey(purpose);
  if (!key) return null;
  try {
    const ivBytes = decodeBase64(envelope.iv);
    const ctBytes = decodeBase64(envelope.ct);
    const ivBuf = new Uint8Array(ivBytes.byteLength);
    ivBuf.set(ivBytes);
    const ctBuf = new Uint8Array(ctBytes.byteLength);
    ctBuf.set(ctBytes);
    const plainBuffer = await webCrypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuf },
      key,
      ctBuf
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    return null;
  }
}

async function safeSetWebItem(key: string, value: string): Promise<void> {
  if (key === KEYS.PREFERRED_LOCALE) {
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
        window.localStorage.setItem(key, value);
      }
    } catch {
      // ignore
    }
    return;
  }

  scrubLegacyLocalStorageKey(key);

  if (PERSISTENT_CREDENTIAL_KEYS.has(key)) {
    webCredentialMemory.set(key, value);
    const envelope = await encryptWebValue(value, 'device_aes_key');
    if (envelope) {
      await idbSet('credentials', key, envelope);
    }
    return;
  }

  // Session auth tokens and sensitive actor metadata reside in memory + AES-GCM encrypted sessionStorage only.
  webSessionMemory.set(key, value);
  try {
    if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
      const envelope = await encryptWebValue(value, 'session_aes_key');
      if (envelope) {
        window.sessionStorage.setItem(`${WEB_SESSION_STORAGE_PREFIX}${key}`, JSON.stringify(envelope));
      } else {
        window.sessionStorage.removeItem(`${WEB_SESSION_STORAGE_PREFIX}${key}`);
      }
    }
  } catch {
    // Fail closed back to JS memory only; never write plaintext tokens to persistent web storage
  }
}

async function safeGetWebItem(key: string): Promise<string | null> {
  if (key === KEYS.PREFERRED_LOCALE) {
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
        return window.localStorage.getItem(key);
      }
    } catch {
      return null;
    }
    return null;
  }

  scrubLegacyLocalStorageKey(key);

  if (PERSISTENT_CREDENTIAL_KEYS.has(key)) {
    const inMem = webCredentialMemory.get(key);
    if (inMem !== undefined) return inMem;
    const envelope = await idbGet<EncryptedEnvelope>('credentials', key);
    if (!envelope) return null;
    const decrypted = await decryptWebValue(envelope, 'device_aes_key');
    if (decrypted !== null) {
      webCredentialMemory.set(key, decrypted);
      return decrypted;
    }
    await idbDelete('credentials', key);
    return null;
  }

  const inMem = webSessionMemory.get(key);
  if (inMem !== undefined) return inMem;

  try {
    if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
      const raw = window.sessionStorage.getItem(`${WEB_SESSION_STORAGE_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as EncryptedEnvelope;
      const decrypted = await decryptWebValue(parsed, 'session_aes_key');
      if (decrypted !== null) {
        webSessionMemory.set(key, decrypted);
        return decrypted;
      }
      window.sessionStorage.removeItem(`${WEB_SESSION_STORAGE_PREFIX}${key}`);
    }
  } catch {
    // Corrupt ciphertext fails closed
  }
  return null;
}

async function safeDeleteWebItem(key: string): Promise<void> {
  scrubLegacyLocalStorageKey(key);
  if (key === KEYS.PREFERRED_LOCALE) return;

  if (PERSISTENT_CREDENTIAL_KEYS.has(key)) {
    webCredentialMemory.delete(key);
    await idbDelete('credentials', key);
    return;
  }

  webSessionMemory.delete(key);
  try {
    if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
      window.sessionStorage.removeItem(`${WEB_SESSION_STORAGE_PREFIX}${key}`);
    }
  } catch {
    // ignore
  }
}

async function safeSetItem(key: string, value: string): Promise<void> {
  if (isWebPlatform()) {
    await safeSetWebItem(key, value);
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch (err) {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      await safeSetWebItem(key, value);
      return;
    }
    throw err;
  }
}

async function safeGetItem(key: string): Promise<string | null> {
  if (isWebPlatform()) {
    return await safeGetWebItem(key);
  }
  try {
    const val = await SecureStore.getItemAsync(key);
    if (val !== null && val !== undefined) return val;
    return null;
  } catch {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      return await safeGetWebItem(key);
    }
    return null;
  }
}

async function safeDeleteItem(key: string): Promise<void> {
  if (isWebPlatform()) {
    await safeDeleteWebItem(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // ignore native delete failure
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    await safeDeleteWebItem(key);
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


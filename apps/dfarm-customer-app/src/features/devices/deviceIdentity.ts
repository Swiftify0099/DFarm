import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { secureStorage } from '../../services/secure-storage';
import type { DeviceInstallationPayload } from '../../types/unifiedAuth';

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function generateSecureUuid(): string {
  const g = globalThis as any;
  if (typeof g?.expo?.uuidv4 === 'function') {
    return String(g.expo.uuidv4());
  }
  if (typeof g?.crypto?.randomUUID === 'function') {
    return String(g.crypto.randomUUID());
  }
  if (typeof g?.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    g.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = bytesToHex(bytes);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Cryptographic random generator is unavailable on this device.');
}

function generateSecureSecretHex(byteLength = 32): string {
  const g = globalThis as any;
  if (typeof g?.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(byteLength);
    g.crypto.getRandomValues(bytes);
    return bytesToHex(bytes);
  }
  // Fallback combining two native Expo CSPRNG UUIDv4 values (256 bits of entropy without Math.random)
  const a = generateSecureUuid().replace(/-/g, '');
  const b = generateSecureUuid().replace(/-/g, '');
  return `${a}${b}`;
}

function resolvePlatformEnum(): 'ANDROID' | 'IOS' | 'WEB' {
  if (Platform.OS === 'ios') return 'IOS';
  if (Platform.OS === 'web') return 'WEB';
  return 'ANDROID';
}

function resolveDeviceMetadata(): Pick<
  DeviceInstallationPayload,
  'deviceName' | 'deviceModel' | 'platform' | 'osVersion' | 'appVersion'
> {
  const platform = resolvePlatformEnum();
  const constantsAny = Constants as any;
  const rawDeviceName =
    constantsAny?.deviceName ||
    (Platform.constants as any)?.Model ||
    (Platform.constants as any)?.Brand ||
    (platform === 'IOS' ? 'iPhone' : platform === 'WEB' ? 'Web Browser' : 'Android Device');
  const rawModel =
    (Platform.constants as any)?.Model ||
    constantsAny?.platform?.ios?.model ||
    rawDeviceName;

  const brand = (Platform.constants as any)?.Brand || (Platform.constants as any)?.Manufacturer || '';
  const deviceModel =
    brand && !String(rawModel).toLowerCase().includes(String(brand).toLowerCase())
      ? `${brand} ${rawModel}`.trim()
      : String(rawModel).trim();

  return {
    platform,
    deviceName: String(rawDeviceName).trim().slice(0, 150) || 'DDFarm Mobile Device',
    deviceModel: deviceModel.slice(0, 120) || 'Unknown Model',
    osVersion: Platform.Version !== undefined ? String(Platform.Version).slice(0, 60) : undefined,
    appVersion: Constants.expoConfig?.version ? String(Constants.expoConfig.version).slice(0, 40) : '1.0.0',
  };
}

let inFlightIdentityPromise: Promise<{ installationId: string; deviceCredential: string }> | null = null;

/**
 * Ensures each app installation possesses a persistent cryptographic installationId + credential
 * stored in hardware-backed Expo SecureStore. Survives app restarts and user logout/relogin.
 * Never uses IMEI, hardware serial numbers, or advertising IDs.
 */
export async function getOrCreatePersistentInstallationCredentials(): Promise<{
  installationId: string;
  deviceCredential: string;
}> {
  if (inFlightIdentityPromise) {
    return inFlightIdentityPromise;
  }

  inFlightIdentityPromise = (async () => {
    let installationId = await secureStorage.getPersonalInstallationId();
    let deviceCredential = await secureStorage.getPersonalDeviceCredential();

    if (!installationId || installationId.trim().length < 8) {
      installationId = `inst_${generateSecureUuid()}`;
      await secureStorage.setPersonalInstallationId(installationId);
    }

    if (!deviceCredential || deviceCredential.trim().length < 16) {
      deviceCredential = `cred_${generateSecureSecretHex(32)}`;
      await secureStorage.setPersonalDeviceCredential(deviceCredential);
    }

    return { installationId, deviceCredential };
  })();

  try {
    return await inFlightIdentityPromise;
  } finally {
    inFlightIdentityPromise = null;
  }
}

export async function buildDeviceInstallationPayload(): Promise<DeviceInstallationPayload> {
  const creds = await getOrCreatePersistentInstallationCredentials();
  const meta = resolveDeviceMetadata();
  return {
    installationId: creds.installationId,
    deviceCredential: creds.deviceCredential,
    ...meta,
  };
}

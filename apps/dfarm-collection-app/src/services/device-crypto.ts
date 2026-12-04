// DFarm Collection App — Browser W3C WebCrypto Device Proof Service
// Compliant with standard W3C Web Cryptography API (crypto.subtle)
// Zero-bearer proof-of-possession for registered kiosk collection terminals

const STORAGE_KEYS = {
  STATION_ID: 'dfarm_station_identifier',
  STATION_TOKEN: 'dfarm_station_token',
} as const;

/**
 * Converts an ArrayBuffer to a 64-character lowercase hexadecimal string.
 */
export function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Derives the symmetric HMAC proof key from a raw device token using W3C Web Crypto.
 * K_proof = SHA-256(deviceToken)
 * Returns a 64-character lowercase hexadecimal string matching server's devices.device_token_hash.
 */
export async function deriveProofKeyWebCrypto(deviceToken: string): Promise<string> {
  const cleanToken = deviceToken.trim();
  const enc = new TextEncoder();
  const data = enc.encode(cleanToken);

  const subtle = window.crypto?.subtle || (globalThis as any).crypto?.subtle;
  if (!subtle) {
    throw new Error('W3C Web Crypto API (crypto.subtle) is not available in this environment');
  }

  const digestBuffer = await subtle.digest('SHA-256', data);
  return bufferToHex(digestBuffer);
}

/**
 * Computes the HMAC-SHA256 challenge-response proof using W3C Web Crypto.
 * Proof = HMAC-SHA256(K_proof, deviceIdentifier + ":" + challenge)
 *
 * Exact byte & encoding parity with server:
 * - HMAC key: 64 UTF-8 bytes of the hexadecimal proofKey string.
 * - Message: UTF-8 bytes of `${deviceIdentifier.trim()}:${challenge.trim()}`.
 * - Output: 64-character lowercase hexadecimal string.
 */
export async function computeProofWebCrypto(
  challenge: string,
  proofKey: string,
  deviceIdentifier: string
): Promise<string> {
  const cleanChallenge = challenge.trim();
  const cleanKey = proofKey.trim();
  const cleanDevice = deviceIdentifier.trim();

  const enc = new TextEncoder();
  const keyBytes = enc.encode(cleanKey);
  const messageBytes = enc.encode(`${cleanDevice}:${cleanChallenge}`);

  const subtle = window.crypto?.subtle || (globalThis as any).crypto?.subtle;
  if (!subtle) {
    throw new Error('W3C Web Crypto API (crypto.subtle) is not available in this environment');
  }

  const cryptoKey = await subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await subtle.sign('HMAC', cryptoKey, messageBytes);
  return bufferToHex(signatureBuffer);
}

/**
 * Station Credential Store in Kiosk Browser Storage
 */
export const stationCredentialStore = {
  getCredentials(): { stationId: string | null; stationToken: string | null } {
    try {
      return {
        stationId: localStorage.getItem(STORAGE_KEYS.STATION_ID),
        stationToken: localStorage.getItem(STORAGE_KEYS.STATION_TOKEN),
      };
    } catch {
      return { stationId: null, stationToken: null };
    }
  },

  setCredentials(stationId: string, stationToken: string): void {
    localStorage.setItem(STORAGE_KEYS.STATION_ID, stationId.trim());
    localStorage.setItem(STORAGE_KEYS.STATION_TOKEN, stationToken.trim());
  },

  clearCredentials(): void {
    localStorage.removeItem(STORAGE_KEYS.STATION_ID);
    localStorage.removeItem(STORAGE_KEYS.STATION_TOKEN);
  },

  hasCredentials(): boolean {
    const { stationId, stationToken } = this.getCredentials();
    return Boolean(stationId && stationId.trim() && stationToken && stationToken.trim());
  },
};

/**
 * Non-authoritative client-side inspection of JWT device token metadata
 * (used strictly for UI display and tenant routing hints, never as authentication).
 */
export function decodeDeviceTokenMetadata(
  stationToken: string
): { deviceIdentifier?: string; organizationId?: string; centerId?: string; exp?: number } | null {
  try {
    const parts = stationToken.trim().split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      deviceIdentifier: typeof parsed.deviceIdentifier === 'string' ? parsed.deviceIdentifier : undefined,
      organizationId: typeof parsed.organizationId === 'string' ? parsed.organizationId : undefined,
      centerId: typeof parsed.centerId === 'string' ? parsed.centerId : undefined,
      exp: typeof parsed.exp === 'number' ? parsed.exp : undefined,
    };
  } catch {
    return null;
  }
}

function extractChallengeErrorMessage(rawText: string, status: number): string {
  try {
    const parsed = JSON.parse(rawText);
    const msg =
      parsed?.error?.message ||
      (typeof parsed?.error === 'string' ? parsed.error : null) ||
      parsed?.message;
    if (msg) return String(msg);
  } catch {}
  return rawText || `HTTP ${status} requesting station challenge`;
}

/**
 * Validates station commissioning inputs against WebCrypto and the backend station registry
 * before storing credentials locally. Never logs or transmits the raw token.
 */
export async function probeStationChallenge(
  apiBaseUrl: string,
  stationId: string,
  stationToken: string
): Promise<{ stationId: string; organizationId: string | null; centerId: string | null }> {
  const cleanId = stationId.trim();
  const cleanToken = stationToken.trim();
  if (!cleanId) {
    throw new Error('Station Device Identifier is required.');
  }
  if (!cleanToken) {
    throw new Error('One-time Station Provisioning Token is required.');
  }

  const meta = decodeDeviceTokenMetadata(cleanToken);
  if (meta?.deviceIdentifier && meta.deviceIdentifier.trim() !== cleanId) {
    throw new Error(
      `Provisioning token belongs to station '${meta.deviceIdentifier}', not '${cleanId}'. Verify the Station Identifier.`
    );
  }
  if (typeof meta?.exp === 'number' && Number.isFinite(meta.exp) && meta.exp * 1000 <= Date.now()) {
    throw new Error('Station provisioning token has expired. Re-authorize this station in Dairy Admin to issue a new token.');
  }

  // Ensure WebCrypto SHA-256 derivation works in this browser context
  await deriveProofKeyWebCrypto(cleanToken);

  const challengeRes = await fetch(`${apiBaseUrl}/auth/device/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceIdentifier: cleanId,
      ...(meta?.organizationId ? { organizationId: meta.organizationId } : {}),
    }),
  });

  const rawText = await challengeRes.text();
  if (!challengeRes.ok) {
    throw new Error(extractChallengeErrorMessage(rawText, challengeRes.status));
  }

  let challengeData: any = {};
  try {
    challengeData = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid challenge response from backend.');
  }
  if (!challengeData?.success || !challengeData?.challenge) {
    throw new Error(challengeData?.error || 'Backend did not issue a valid station challenge.');
  }

  return {
    stationId: cleanId,
    organizationId: meta?.organizationId || null,
    centerId: meta?.centerId || null,
  };
}

/**
 * Generates single-use device proof parameters for operator login:
 * 1. Retrieves provisioned stationId & stationToken from browser storage.
 * 2. Fetches single-use nonce challenge from /auth/device/challenge.
 * 3. Derives proof key using crypto.subtle.digest.
 * 4. Signs challenge using crypto.subtle.sign.
 * 5. Returns { deviceIdentifier, challenge, deviceProof }.
 *
 * GUARANTEE: Raw stationToken is NEVER transmitted over the network!
 */
export async function generateStationLoginProof(
  apiBaseUrl: string,
  options?: { mobileNumber?: string; organizationId?: string }
): Promise<{ deviceIdentifier: string; challenge: string; deviceProof: string } | null> {
  const { stationId, stationToken } = stationCredentialStore.getCredentials();
  if (!stationId || !stationToken) {
    return null; // Unprovisioned station
  }

  const cleanStationId = stationId.trim();
  const meta = decodeDeviceTokenMetadata(stationToken);
  const orgHint = options?.organizationId || meta?.organizationId;

  // 1. Request single-use challenge from backend
  const challengeRes = await fetch(`${apiBaseUrl}/auth/device/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceIdentifier: cleanStationId,
      ...(orgHint ? { organizationId: orgHint } : {}),
      ...(options?.mobileNumber ? { mobileNumber: options.mobileNumber } : {}),
    }),
  });

  if (!challengeRes.ok) {
    const errText = await challengeRes.text();
    throw new Error(extractChallengeErrorMessage(errText, challengeRes.status));
  }

  const challengeData = await challengeRes.json();
  if (!challengeData.success || !challengeData.challenge) {
    throw new Error(challengeData.error || 'Server did not return a valid challenge token');
  }

  // 2. Derive proof key in browser via WebCrypto
  const proofKey = await deriveProofKeyWebCrypto(stationToken);

  // 3. Compute HMAC proof of possession
  const deviceProof = await computeProofWebCrypto(challengeData.challenge, proofKey, cleanStationId);

  return {
    deviceIdentifier: cleanStationId,
    challenge: challengeData.challenge,
    deviceProof,
  };
}

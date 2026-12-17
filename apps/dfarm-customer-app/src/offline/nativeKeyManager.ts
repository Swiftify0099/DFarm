export interface SecureKeyStoreBackend {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync?(key: string): Promise<void>;
}

export type KeyRotationLifecycleState = 'ACTIVE' | 'MIGRATING_PLAINTEXT' | 'ROTATING';

export interface NativeKeyMetadata {
  activeVersion: number;
  pendingVersion: number | null;
  state: KeyRotationLifecycleState;
  updatedAt: string;
}

const HEX_256_REGEX = /^[0-9a-f]{64}$/i;

export function assertValidHex256Key(hexKey: string): string {
  const normalized = String(hexKey || '').trim().toLowerCase();
  if (!HEX_256_REGEX.test(normalized)) {
    throw new Error('INVALID_ENCRYPTION_KEY_FORMAT: Expected 256-bit (64-char hex) key');
  }
  return normalized;
}

export function formatSqlcipherRawHexKeyLiteral(hexKey: string): string {
  const normalized = assertValidHex256Key(hexKey);
  return `"x'${normalized}'"`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const normalized = assertValidHex256Key(hex);
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function xorHex256(aHex: string, bHex: string): string {
  const a = hexToBytes(aHex);
  const b = hexToBytes(bHex);
  const mixed = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    mixed[i] = a[i]! ^ b[i]!;
  }
  return bytesToHex(mixed);
}

/**
 * Generates a cryptographically strong 256-bit key without ever using Math.random()
 * or deriving from user/tenant identifiers.
 */
export function generateCryptographicHex256Key(extraEntropyHex?: string): string {
  const sources: string[] = [];

  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint8Array(32);
    cryptoObj.getRandomValues(buf);
    sources.push(bytesToHex(buf));
  }

  const expoRuntime = (globalThis as { expo?: { uuidv4?: () => string } }).expo;
  if (expoRuntime && typeof expoRuntime.uuidv4 === 'function') {
    // Each RFC 4122 v4 UUID uses OS SecureRandom on Android/iOS with 30 uniform random hex nibbles
    // (12 before version nibble + 3 after version nibble + 15 after variant nibble = 120 unbiased bits).
    // 3 independent UUIDv4 values provide 360 unbiased CSPRNG bits; take first 64 nibbles = 256 bits.
    let nibbles = '';
    for (let i = 0; i < 3; i += 1) {
      const compact = expoRuntime.uuidv4().replace(/-/g, '').toLowerCase();
      if (compact.length !== 32) {
        throw new Error('CSPRNG_UUID_INVALID: Unexpected native UUID format');
      }
      nibbles += compact.slice(0, 12) + compact.slice(13, 16) + compact.slice(17, 32);
    }
    sources.push(assertValidHex256Key(nibbles.slice(0, 64)));
  }

  if (extraEntropyHex && HEX_256_REGEX.test(extraEntropyHex.trim())) {
    sources.push(assertValidHex256Key(extraEntropyHex));
  }

  if (sources.length === 0) {
    throw new Error(
      'CSPRNG_UNAVAILABLE: Cryptographic random generator is required for SQLCipher key generation'
    );
  }

  let result = sources[0]!;
  for (let i = 1; i < sources.length; i += 1) {
    result = xorHex256(result, sources[i]!);
  }
  return assertValidHex256Key(result);
}

function sanitizeScopeTag(storageName: string): string {
  const cleaned = storageName.replace(/[^A-Za-z0-9._-]/g, '_');
  return cleaned || 'ddfarm_offline_db';
}

export class NativeSqlcipherKeyManager {
  private readonly metaKey: string;
  private readonly keyPrefix: string;

  constructor(
    private readonly store: SecureKeyStoreBackend,
    scopeName = 'ddfarm.offline.sqlite'
  ) {
    const tag = sanitizeScopeTag(scopeName);
    this.metaKey = `ddfarm.offline.keymeta.${tag}.v1`;
    this.keyPrefix = `ddfarm.offline.key.${tag}.v`;
  }

  private slotKey(version: number): string {
    if (!Number.isInteger(version) || version < 1) {
      throw new Error(`INVALID_KEY_VERSION: Expected positive integer, got ${version}`);
    }
    return `${this.keyPrefix}${version}`;
  }

  async readMetadata(): Promise<NativeKeyMetadata | null> {
    let raw: string | null;
    try {
      raw = await this.store.getItemAsync(this.metaKey);
    } catch (err) {
      throw new Error(
        `OFFLINE_DB_KEYSTORE_ERROR: Failed reading key metadata from secure storage (${err instanceof Error ? err.message : 'unknown error'})`
      );
    }
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<NativeKeyMetadata>;
      if (
        typeof parsed.activeVersion !== 'number' ||
        parsed.activeVersion < 0 ||
        (parsed.state !== 'ACTIVE' &&
          parsed.state !== 'MIGRATING_PLAINTEXT' &&
          parsed.state !== 'ROTATING')
      ) {
        throw new Error('Malformed metadata fields');
      }
      return {
        activeVersion: parsed.activeVersion,
        pendingVersion:
          typeof parsed.pendingVersion === 'number' ? parsed.pendingVersion : null,
        state: parsed.state,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    } catch (err) {
      throw new Error(
        `OFFLINE_DB_KEY_METADATA_CORRUPTED: Invalid encryption metadata in secure storage (${err instanceof Error ? err.message : 'parse error'})`
      );
    }
  }

  private async writeMetadata(meta: NativeKeyMetadata): Promise<void> {
    try {
      await this.store.setItemAsync(this.metaKey, JSON.stringify(meta));
    } catch (err) {
      throw new Error(
        `OFFLINE_DB_KEYSTORE_ERROR: Failed persisting key metadata (${err instanceof Error ? err.message : 'unknown error'})`
      );
    }
  }

  async getKeyForVersion(version: number): Promise<string | null> {
    const slot = this.slotKey(version);
    let raw: string | null;
    try {
      raw = await this.store.getItemAsync(slot);
    } catch (err) {
      throw new Error(
        `OFFLINE_DB_KEYSTORE_ERROR: Failed reading key v${version} from secure storage (${err instanceof Error ? err.message : 'unknown error'})`
      );
    }
    if (!raw) {
      return null;
    }
    try {
      return assertValidHex256Key(raw);
    } catch {
      throw new Error(`OFFLINE_DB_KEY_CORRUPTED: Key v${version} failed format verification`);
    }
  }

  private async writeKeyForVersion(version: number, hexKey: string): Promise<void> {
    const normalized = assertValidHex256Key(hexKey);
    const slot = this.slotKey(version);
    try {
      await this.store.setItemAsync(slot, normalized);
      const verify = await this.store.getItemAsync(slot);
      if (!verify || verify.trim().toLowerCase() !== normalized) {
        throw new Error('Secure storage readback verification mismatch');
      }
    } catch (err) {
      throw new Error(
        `OFFLINE_DB_KEYSTORE_ERROR: Failed storing key v${version} (${err instanceof Error ? err.message : 'unknown error'})`
      );
    }
  }

  /**
   * Resolves an existing v1/active key without ever overwriting an existing slot,
   * or creates v1 atomically ONLY when neither metadata nor v1 slot exists.
   */
  async ensureInitialKey(extraEntropyHex?: string): Promise<{ version: number; hexKey: string }> {
    const meta = await this.readMetadata();
    if (meta && meta.activeVersion >= 1) {
      const existing = await this.getKeyForVersion(meta.activeVersion);
      if (!existing) {
        throw new Error(
          `OFFLINE_DB_KEY_MISSING: Secure storage metadata expects key v${meta.activeVersion} but key material is missing`
        );
      }
      return { version: meta.activeVersion, hexKey: existing };
    }

    const existingV1 = await this.getKeyForVersion(1);
    if (existingV1) {
      await this.writeMetadata({
        activeVersion: 1,
        pendingVersion: null,
        state: 'ACTIVE',
        updatedAt: new Date().toISOString(),
      });
      return { version: 1, hexKey: existingV1 };
    }

    const freshKey = generateCryptographicHex256Key(extraEntropyHex);
    await this.writeKeyForVersion(1, freshKey);
    await this.writeMetadata({
      activeVersion: 1,
      pendingVersion: null,
      state: 'ACTIVE',
      updatedAt: new Date().toISOString(),
    });
    return { version: 1, hexKey: freshKey };
  }

  /**
   * Prepares or resumes a target key version for plaintext-to-encrypted migration or key rotation
   * without overwriting already-staged key material from an interrupted run.
   */
  async prepareTargetKeyVersion(
    targetVersion: number,
    state: 'MIGRATING_PLAINTEXT' | 'ROTATING',
    activeVersion: number,
    extraEntropyHex?: string
  ): Promise<{ version: number; hexKey: string }> {
    const meta = await this.readMetadata();
    if (
      meta &&
      meta.state === state &&
      meta.pendingVersion === targetVersion
    ) {
      const existingPending = await this.getKeyForVersion(targetVersion);
      if (existingPending) {
        return { version: targetVersion, hexKey: existingPending };
      }
    }

    const newKey = generateCryptographicHex256Key(extraEntropyHex);
    await this.writeKeyForVersion(targetVersion, newKey);
    await this.writeMetadata({
      activeVersion,
      pendingVersion: targetVersion,
      state,
      updatedAt: new Date().toISOString(),
    });
    return { version: targetVersion, hexKey: newKey };
  }

  async commitActiveKeyVersion(version: number): Promise<void> {
    const key = await this.getKeyForVersion(version);
    if (!key) {
      throw new Error(
        `OFFLINE_DB_KEY_MISSING: Cannot commit version v${version}; key is not stored`
      );
    }
    await this.writeMetadata({
      activeVersion: version,
      pendingVersion: null,
      state: 'ACTIVE',
      updatedAt: new Date().toISOString(),
    });
  }

  async rollbackPendingTransition(previousActiveVersion: number): Promise<void> {
    await this.writeMetadata({
      activeVersion: previousActiveVersion,
      pendingVersion: null,
      state: 'ACTIVE',
      updatedAt: new Date().toISOString(),
    });
  }
}

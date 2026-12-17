export interface WebEncryptedEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  keyVersion: number;
  ivB64: string;
  ctB64: string;
  aad: string;
}

export interface WebKeyStoreEntry {
  id: string;
  kind: 'META' | 'KEY';
  version?: number;
  activeVersion?: number;
  key?: CryptoKey;
  createdAt: string;
}

export interface WebCryptoKeyStoreBackend {
  getEntry(id: string): Promise<WebKeyStoreEntry | null>;
  putEntriesAndDeleteOldKeys?(
    puts: WebKeyStoreEntry[],
    deleteIds: string[]
  ): Promise<void>;
  putEntry(entry: WebKeyStoreEntry): Promise<void>;
}

const AES_GCM_IV_BYTES = 12;

function toBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]!);
    }
    return globalThis.btoa(binary);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  throw new Error('WEB_CRYPTO_BASE64_UNAVAILABLE');
}

function fromBase64(b64: string): Uint8Array {
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  throw new Error('WEB_CRYPTO_BASE64_UNAVAILABLE');
}

function toArrayBufferView(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(str, 'utf8'));
  }
  throw new Error('WEB_CRYPTO_UTF8_UNAVAILABLE');
}

export function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('utf8');
  }
  throw new Error('WEB_CRYPTO_UTF8_UNAVAILABLE');
}

export function buildWebEncryptionAad(params: {
  organizationId: string;
  actorType: string;
  actorId: string;
  storeName: string;
  recordId: string;
  keyVersion: number;
}): string {
  return [
    'ddfarm',
    'idb',
    'v1',
    params.organizationId,
    params.actorType,
    params.actorId,
    params.storeName,
    params.recordId,
    String(params.keyVersion),
  ].join('|');
}

export function isWebEncryptedEnvelope(value: unknown): value is WebEncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<WebEncryptedEnvelope>;
  return (
    candidate.v === 1 &&
    candidate.alg === 'AES-256-GCM' &&
    typeof candidate.keyVersion === 'number' &&
    typeof candidate.ivB64 === 'string' &&
    typeof candidate.ctB64 === 'string' &&
    typeof candidate.aad === 'string'
  );
}

export class WebCryptoAesGcmManager {
  private readonly subtle: SubtleCrypto;
  private readonly randomSource: Pick<Crypto, 'getRandomValues'>;
  private readonly seenNonces = new Set<string>();
  private readonly keyCache = new Map<number, CryptoKey>();
  private activeVer: number | null = null;

  constructor(private readonly keyStore: WebCryptoKeyStoreBackend) {
    const c = globalThis.crypto;
    if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
      throw new Error(
        'WEB_CRYPTO_UNAVAILABLE: Browser WebCrypto SubtleCrypto/CSPRNG is required for IndexedDB payload encryption'
      );
    }
    this.subtle = c.subtle;
    this.randomSource = c;
  }

  get activeKeyVersion(): number | null {
    return this.activeVer;
  }

  async generateNonExtractableAes256Key(): Promise<CryptoKey> {
    return (await this.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    )) as CryptoKey;
  }

  async loadActiveVersionOrFailIfEncrypted(hasEncryptedRows: boolean): Promise<number> {
    const meta = await this.keyStore.getEntry('__meta__');
    if (meta && meta.kind === 'META' && typeof meta.activeVersion === 'number' && meta.activeVersion >= 1) {
      const keyEntry = await this.keyStore.getEntry(`key_v${meta.activeVersion}`);
      if (!keyEntry || keyEntry.kind !== 'KEY' || !keyEntry.key) {
        throw new Error(
          `WEB_CRYPTO_KEY_MISSING: Key v${meta.activeVersion} missing from IndexedDB keystore`
        );
      }
      this.keyCache.set(meta.activeVersion, keyEntry.key);
      this.activeVer = meta.activeVersion;
      return meta.activeVersion;
    }

    const legacyV1 = await this.keyStore.getEntry('key_v1');
    if (legacyV1 && legacyV1.kind === 'KEY' && legacyV1.key) {
      this.keyCache.set(1, legacyV1.key);
      this.activeVer = 1;
      await this.keyStore.putEntry({
        id: '__meta__',
        kind: 'META',
        activeVersion: 1,
        createdAt: new Date().toISOString(),
      });
      return 1;
    }

    if (hasEncryptedRows) {
      throw new Error(
        'WEB_CRYPTO_KEY_MISSING: Encrypted IndexedDB data exists but encryption key is absent; refusing empty key regeneration'
      );
    }

    const key = await this.generateNonExtractableAes256Key();
    const now = new Date().toISOString();
    if (this.keyStore.putEntriesAndDeleteOldKeys) {
      await this.keyStore.putEntriesAndDeleteOldKeys(
        [
          { id: 'key_v1', kind: 'KEY', version: 1, key, createdAt: now },
          { id: '__meta__', kind: 'META', activeVersion: 1, createdAt: now },
        ],
        []
      );
    } else {
      await this.keyStore.putEntry({ id: 'key_v1', kind: 'KEY', version: 1, key, createdAt: now });
      await this.keyStore.putEntry({
        id: '__meta__',
        kind: 'META',
        activeVersion: 1,
        createdAt: now,
      });
    }
    this.keyCache.set(1, key);
    this.activeVer = 1;
    return 1;
  }

  private async resolveKeyForVersion(version: number): Promise<CryptoKey> {
    const cached = this.keyCache.get(version);
    if (cached) return cached;
    const entry = await this.keyStore.getEntry(`key_v${version}`);
    if (!entry || entry.kind !== 'KEY' || !entry.key) {
      throw new Error(
        `WEB_CRYPTO_KEY_MISSING: Required key v${version} is missing from IndexedDB keystore`
      );
    }
    this.keyCache.set(version, entry.key);
    return entry.key;
  }

  generateUniqueIv(): Uint8Array {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const iv = new Uint8Array(AES_GCM_IV_BYTES);
      this.randomSource.getRandomValues(iv);
      const b64 = toBase64(iv);
      if (!this.seenNonces.has(b64)) {
        // Bound in-memory tracking set safely for long-lived tabs while catching immediate repeats
        if (this.seenNonces.size > 10_000) {
          this.seenNonces.clear();
        }
        this.seenNonces.add(b64);
        return iv;
      }
    }
    throw new Error('WEB_CRYPTO_NONCE_COLLISION: CSPRNG failed to produce unique 96-bit nonce');
  }

  async encryptJsonWithKey(
    payloadObj: unknown,
    aadContext: {
      organizationId: string;
      actorType: string;
      actorId: string;
      storeName: string;
      recordId: string;
    },
    overrideKey?: { version: number; key: CryptoKey }
  ): Promise<WebEncryptedEnvelope> {
    const keyVersion = overrideKey?.version ?? this.activeVer;
    if (!keyVersion) {
      throw new Error('WEB_CRYPTO_NOT_INITIALIZED: Active Web encryption key is not loaded');
    }
    const cryptoKey = overrideKey?.key ?? (await this.resolveKeyForVersion(keyVersion));
    const aad = buildWebEncryptionAad({ ...aadContext, keyVersion });
    const iv = this.generateUniqueIv();
    const plaintextBytes = utf8ToBytes(JSON.stringify(payloadObj));

    const ciphertextBuf = await this.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBufferView(iv),
        additionalData: toArrayBufferView(utf8ToBytes(aad)),
      },
      cryptoKey,
      toArrayBufferView(plaintextBytes)
    );

    return {
      v: 1,
      alg: 'AES-256-GCM',
      keyVersion,
      ivB64: toBase64(iv),
      ctB64: toBase64(new Uint8Array(ciphertextBuf)),
      aad,
    };
  }

  async decryptJson<T = unknown>(
    envelope: WebEncryptedEnvelope,
    expectedAadContext: {
      organizationId: string;
      actorType: string;
      actorId: string;
      storeName: string;
      recordId: string;
    }
  ): Promise<T> {
    if (!isWebEncryptedEnvelope(envelope)) {
      throw new Error('WEB_CRYPTO_MALFORMED_ENVELOPE: Invalid AES-GCM payload envelope');
    }
    const expectedAad = buildWebEncryptionAad({
      ...expectedAadContext,
      keyVersion: envelope.keyVersion,
    });
    if (envelope.aad !== expectedAad) {
      throw new Error(
        'WEB_CRYPTO_CONTEXT_MISMATCH: Encrypted record AAD does not match tenant/actor/record context'
      );
    }

    const cryptoKey = await this.resolveKeyForVersion(envelope.keyVersion);
    let decryptedBuf: ArrayBuffer;
    try {
      decryptedBuf = await this.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBufferView(fromBase64(envelope.ivB64)),
          additionalData: toArrayBufferView(utf8ToBytes(expectedAad)),
        },
        cryptoKey,
        toArrayBufferView(fromBase64(envelope.ctB64))
      );
    } catch {
      throw new Error(
        'WEB_CRYPTO_TAMPERED_OR_INVALID_KEY: AES-GCM authentication tag verification failed'
      );
    }

    const jsonStr = bytesToUtf8(new Uint8Array(decryptedBuf));
    return JSON.parse(jsonStr) as T;
  }

  activateRotatedKey(version: number, key: CryptoKey): void {
    this.keyCache.clear();
    this.keyCache.set(version, key);
    this.activeVer = version;
  }
}

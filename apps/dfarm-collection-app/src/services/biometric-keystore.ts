// DFarm Collection App — Device-Bound Non-Extractable Biometric Keystore
// Persists an unexportable WebCrypto AES-GCM-256 key in IndexedDB for at-rest template encryption.
// NEVER hardcodes keys, NEVER stores keys in localStorage, and NEVER falls back to plaintext storage.

import { DFARM_KEYSTORE_DB_NAME, DFARM_KEYSTORE_SCHEMA_VERSION } from '@/config/pwa-constants'
import { pwaService } from './pwa-service'

const KEYSTORE_DB_NAME = DFARM_KEYSTORE_DB_NAME
const KEYSTORE_DB_VERSION = DFARM_KEYSTORE_SCHEMA_VERSION
const KEY_RECORD_ID = 'active_biometric_aes_gcm_key_v1'

export interface EncryptedEmbeddingRecord {
  id: string
  templateId: string
  customerId: string
  dairyId: string
  centerId?: string | null
  farmerCode: string
  fullName: string
  modelName: string
  modelVersion: string
  dimension: number
  metric: 'COSINE' | string
  threshold: number
  enrollmentStatus: 'ACTIVE' | 'REVOKED' | 'SUPERSEDED'
  revocationVersion: number
  keyVersion: number
  algorithm: 'AES-GCM-256'
  ivBase64: string
  ciphertextBase64: string
  updatedAt: string
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!)
  }
  return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

function buildAadBytes(params: {
  dairyId: string
  centerId?: string | null
  customerId: string
  revocationVersion: number
}): Uint8Array<ArrayBuffer> {
  const scope = `${params.dairyId.toLowerCase()}|${(params.centerId || 'ORG').toLowerCase()}|${params.customerId.toLowerCase()}|${params.revocationVersion}`
  const encoded = new TextEncoder().encode(scope)
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength))
  copy.set(encoded)
  return copy
}

class BiometricKeystore {
  private keyDbPromise: Promise<IDBDatabase> | null = null
  private cachedKey: CryptoKey | null = null

  private getSubtle(): SubtleCrypto {
    const subtle =
      (typeof window !== 'undefined' ? window.crypto?.subtle : undefined) ||
      globalThis.crypto?.subtle
    if (!subtle) {
      throw new Error(
        'BIOMETRIC_CRYPTO_UNAVAILABLE: W3C WebCrypto SubtleCrypto is required for encrypted offline biometric storage.'
      )
    }
    return subtle
  }

  private openKeyDb(): Promise<IDBDatabase> {
    if (this.keyDbPromise) return this.keyDbPromise
    this.keyDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(KEYSTORE_DB_NAME, KEYSTORE_DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('device_keys')) {
          db.createObjectStore('device_keys', { keyPath: 'id' })
        }
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          this.keyDbPromise = null
        }
        resolve(db)
      }
      req.onblocked = () => {
        this.keyDbPromise = null
        reject(new Error('Biometric keystore IndexedDB upgrade blocked by another open tab'))
      }
      req.onerror = () => {
        this.keyDbPromise = null
        reject(req.error || new Error('Failed to open biometric keystore IndexedDB'))
      }
    })
    return this.keyDbPromise
  }

  /**
   * Retrieves or creates the device-bound, non-extractable AES-GCM-256 CryptoKey.
   */
  public async getOrCreateDeviceKey(): Promise<{ key: CryptoKey; keyVersion: number }> {
    const subtle = this.getSubtle()
    if (this.cachedKey) {
      return { key: this.cachedKey, keyVersion: 1 }
    }

    const db = await this.openKeyDb()
    const existing = await new Promise<{ id: string; key: CryptoKey; keyVersion: number } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction('device_keys', 'readonly')
        const req = tx.objectStore('device_keys').get(KEY_RECORD_ID)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error || new Error('Failed reading biometric key'))
      }
    )

    if (existing?.key) {
      this.cachedKey = existing.key
      return { key: existing.key, keyVersion: existing.keyVersion || 1 }
    }

    // Generate non-extractable device key (cannot be exported by scripts or devtools)
    const generated = await subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    )

    const txOpKey = `idb-keystore-write-${Date.now()}`
    pwaService.beginCriticalOperation(txOpKey, 'Saving device biometric keystore key')
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('device_keys', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Failed storing non-extractable biometric key'))
        tx.onabort = () => reject(tx.error || new Error('Biometric key write aborted'))
        tx.objectStore('device_keys').put({
          id: KEY_RECORD_ID,
          key: generated,
          keyVersion: 1,
          createdAt: new Date().toISOString(),
        })
      })
    } finally {
      pwaService.endCriticalOperation(txOpKey)
    }

    this.cachedKey = generated
    return { key: generated, keyVersion: 1 }
  }

  public async encryptEmbedding(params: {
    embedding: number[]
    dairyId: string
    centerId?: string | null
    customerId: string
    revocationVersion: number
  }): Promise<{ ivBase64: string; ciphertextBase64: string; keyVersion: number; algorithm: 'AES-GCM-256' }> {
    if (!Array.isArray(params.embedding) || params.embedding.length !== 128) {
      throw new Error('BIOMETRIC_ENCRYPT_INVALID_SHAPE: Expected 128-D numeric embedding vector.')
    }
    const subtle = this.getSubtle()
    const { key, keyVersion } = await this.getOrCreateDeviceKey()

    const floatVec = new Float32Array(params.embedding)
    const iv = new Uint8Array(new ArrayBuffer(12))
    crypto.getRandomValues(iv)
    const aad = buildAadBytes(params)

    const ciphertextBuf = await subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      floatVec.buffer
    )

    return {
      ivBase64: bytesToBase64(iv),
      ciphertextBase64: bytesToBase64(new Uint8Array(ciphertextBuf)),
      keyVersion,
      algorithm: 'AES-GCM-256',
    }
  }

  public async decryptEmbedding(record: EncryptedEmbeddingRecord): Promise<number[]> {
    const subtle = this.getSubtle()
    const { key } = await this.getOrCreateDeviceKey()

    const rawIv = base64ToBytes(record.ivBase64)
    const iv = new Uint8Array(new ArrayBuffer(rawIv.byteLength))
    iv.set(rawIv)

    const rawCipher = base64ToBytes(record.ciphertextBase64)
    const ciphertext = new Uint8Array(new ArrayBuffer(rawCipher.byteLength))
    ciphertext.set(rawCipher)

    const aad = buildAadBytes({
      dairyId: record.dairyId,
      centerId: record.centerId,
      customerId: record.customerId,
      revocationVersion: record.revocationVersion,
    })

    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      ciphertext.buffer
    )

    const vec = Array.from(new Float32Array(plainBuf))
    if (vec.length !== record.dimension || vec.some((v) => !Number.isFinite(v))) {
      throw new Error('BIOMETRIC_DECRYPT_CORRUPT_VECTOR')
    }
    return vec
  }

  /**
   * Encrypts sensitive UTF-8 text (e.g., offline beneficiary bank account number)
   * using the non-extractable device AES-256-GCM key bound to tenant AAD.
   */
  public async encryptSensitiveText(params: {
    text: string
    dairyId: string
    centerId?: string | null
    customerId: string
  }): Promise<string> {
    const clean = params.text.trim()
    if (!clean) {
      throw new Error('SENSITIVE_TEXT_EMPTY')
    }
    const subtle = this.getSubtle()
    const { key } = await this.getOrCreateDeviceKey()
    const iv = new Uint8Array(new ArrayBuffer(12))
    crypto.getRandomValues(iv)
    const aad = new TextEncoder().encode(
      `DFARM_BANK_V1|${params.dairyId}|${params.centerId || 'NONE'}|${params.customerId}`
    )
    const plainBytes = new TextEncoder().encode(clean)
    const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plainBytes)
    return `LOCALGCM:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`
  }

  public async decryptSensitiveText(params: {
    envelope: string
    dairyId: string
    centerId?: string | null
    customerId: string
  }): Promise<string> {
    if (!params.envelope.startsWith('LOCALGCM:')) {
      throw new Error('SENSITIVE_TEXT_INVALID_ENVELOPE')
    }
    const parts = params.envelope.split(':')
    if (parts.length !== 3) {
      throw new Error('SENSITIVE_TEXT_MALFORMED_ENVELOPE')
    }
    const subtle = this.getSubtle()
    const { key } = await this.getOrCreateDeviceKey()
    const rawIv = base64ToBytes(parts[1])
    const iv = new Uint8Array(new ArrayBuffer(rawIv.byteLength))
    iv.set(rawIv)
    const rawCipher = base64ToBytes(parts[2])
    const cipher = new Uint8Array(new ArrayBuffer(rawCipher.byteLength))
    cipher.set(rawCipher)
    const aad = new TextEncoder().encode(
      `DFARM_BANK_V1|${params.dairyId}|${params.centerId || 'NONE'}|${params.customerId}`
    )
    const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, cipher.buffer)
    return new TextDecoder().decode(plainBuf)
  }
}

export const biometricKeystore = new BiometricKeystore()

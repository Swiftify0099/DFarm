// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { biometricKeystore } from '@/services/biometric-keystore'

function installInMemoryIdb() {
  const stores = new Map<string, Map<string, any>>()
  ;(globalThis as any).indexedDB = {
    open() {
      const req: any = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null }
      const fakeDb: any = {
        objectStoreNames: { contains: (s: string) => stores.has(s) },
        createObjectStore: (s: string) => {
          stores.set(s, new Map())
        },
        transaction: (storeName: string) => {
          if (!stores.has(storeName)) stores.set(storeName, new Map())
          const store = stores.get(storeName)!
          const tx: any = {
            oncomplete: null,
            onerror: null,
            objectStore: () => ({
              get: (k: string) => {
                const r: any = { result: undefined, onsuccess: null, onerror: null }
                queueMicrotask(() => {
                  r.result = store.get(k)
                  r.onsuccess?.()
                })
                return r
              },
              put: (val: any) => {
                store.set(val.id, val)
                queueMicrotask(() => tx.oncomplete?.())
              },
            }),
          }
          return tx
        },
      }
      queueMicrotask(() => {
        req.result = fakeDb
        req.onupgradeneeded?.()
        req.onsuccess?.()
      })
      return req
    },
  }
}

describe('Collection App 11.4: Device-Bound AES-GCM-256 Biometric & Bank Keystore', () => {
  beforeEach(() => {
    installInMemoryIdb()
  })

  it('encrypts 128-D face embedding and sensitive bank account text without plaintext exposure, and rejects cross-tenant AAD tampering', async () => {
    const vector = Array.from({ length: 128 }, (_, i) => Number((Math.sin(i + 1) * 0.25).toFixed(5)))
    const sealed = await biometricKeystore.encryptEmbedding({
      embedding: vector,
      dairyId: 'dairy-A',
      centerId: 'ctr-1',
      customerId: 'cust-1',
      revocationVersion: 1,
    })

    expect(sealed.algorithm).toBe('AES-GCM-256')
    expect(sealed.ivBase64).toBeTruthy()
    expect(sealed.ciphertextBase64).toBeTruthy()

    const decrypted = await biometricKeystore.decryptEmbedding({
      id: 'rec-1',
      templateId: 'tpl-1',
      customerId: 'cust-1',
      dairyId: 'dairy-A',
      centerId: 'ctr-1',
      farmerCode: 'F-100',
      fullName: 'Test Farmer',
      modelName: 'SFace',
      modelVersion: 'sface_int8_2021dec',
      dimension: 128,
      metric: 'COSINE',
      threshold: 0.363,
      enrollmentStatus: 'ACTIVE',
      revocationVersion: 1,
      keyVersion: sealed.keyVersion,
      algorithm: sealed.algorithm,
      ivBase64: sealed.ivBase64,
      ciphertextBase64: sealed.ciphertextBase64,
      updatedAt: new Date().toISOString(),
    })
    expect(decrypted.length).toBe(128)
    expect(Math.abs(decrypted[0]! - vector[0]!)).toBeLessThan(1e-4)

    // Cross-tenant AAD mismatch MUST throw
    await expect(
      biometricKeystore.decryptEmbedding({
        id: 'rec-1',
        templateId: 'tpl-1',
        customerId: 'cust-1',
        dairyId: 'dairy-B',
        centerId: 'ctr-1',
        farmerCode: 'F-100',
        fullName: 'Test Farmer',
        modelName: 'SFace',
        modelVersion: 'sface_int8_2021dec',
        dimension: 128,
        metric: 'COSINE',
        threshold: 0.363,
        enrollmentStatus: 'ACTIVE',
        revocationVersion: 1,
        keyVersion: sealed.keyVersion,
        algorithm: sealed.algorithm,
        ivBase64: sealed.ivBase64,
        ciphertextBase64: sealed.ciphertextBase64,
        updatedAt: new Date().toISOString(),
      })
    ).rejects.toThrow()

    // Sensitive beneficiary bank account encryption (LOCALGCM envelope, never raw account number)
    const acctEnvelope = await biometricKeystore.encryptSensitiveText({
      text: '987654321099',
      dairyId: 'dairy-A',
      centerId: 'ctr-1',
      customerId: 'cust-1',
    })
    expect(acctEnvelope.startsWith('LOCALGCM:')).toBe(true)
    expect(acctEnvelope.includes('987654321099')).toBe(false)

    const decryptedAcct = await biometricKeystore.decryptSensitiveText({
      envelope: acctEnvelope,
      dairyId: 'dairy-A',
      centerId: 'ctr-1',
      customerId: 'cust-1',
    })
    expect(decryptedAcct).toBe('987654321099')
  })
})

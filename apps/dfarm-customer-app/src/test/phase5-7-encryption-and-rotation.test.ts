import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  OfflineDatabase,
  OfflineEntityRepository,
  OutboxRepository,
  PHASE6_DISABLED_BUSINESS_ENTITIES,
  SyncStatusService,
  SyncMetadataRepository,
  assertPlaintextSafeStorage,
  generateCryptographicHex256Key,
  NativeSqlcipherKeyManager,
  prepareAndVerifySqlcipherDatabase,
  rotateSqlcipherDatabaseKey,
  SQLITE_PLAINTEXT_HEADER_HEX,
  WebCryptoAesGcmManager,
  type NativeOfflineFileSystemOps,
  type NativeRawSqliteOpener,
  type OfflineActorContext,
  type RawSqlcipherConnection,
  type SecureKeyStoreBackend,
  type WebCryptoKeyStoreBackend,
  type WebKeyStoreEntry,
} from '../offline';
import { IndexedDBStorageAdapter } from '../offline/adapters/IndexedDBStorageAdapter.web';
import { BaseSqliteStorageAdapter } from '../offline/adapters/BaseSqliteStorageAdapter';
import { NodeSqliteDriver } from './helpers/nodeSqliteTestDriver';

const STAFF_CONTEXT: OfflineActorContext = {
  actorType: 'STAFF',
  actorId: 'staff-p57-11111111-1111-4111-8111-111111111111',
  organizationId: 'org-p57-11111111-1111-4111-8111-111111111111',
  dairyId: 'org-p57-11111111-1111-4111-8111-111111111111',
  centerId: 'ctr-p57-11111111-1111-4111-8111-111111111111',
  allowedCenterIds: ['ctr-p57-11111111-1111-4111-8111-111111111111'],
  deviceId: 'dev-p57-android-1',
  role: 'COLLECTION_OPERATOR',
};

function makeMemoryKeyStore(options?: { failReads?: boolean }): {
  store: SecureKeyStoreBackend;
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    store: {
      async getItemAsync(key: string): Promise<string | null> {
        if (options?.failReads) {
          throw new Error('Mock Android Keystore read failure');
        }
        return data.has(key) ? data.get(key)! : null;
      },
      async setItemAsync(key: string, value: string): Promise<void> {
        data.set(key, value);
      },
      async deleteItemAsync(key: string): Promise<void> {
        data.delete(key);
      },
    },
  };
}

/**
 * Simulated SQLCipher file & runtime harness over real `node:sqlite` + disk envelope,
 * modeling SQLCipher ciphertext headers (`SQLCIPHER_ENC:<key>:`) when `sqlcipherEnabled = true`,
 * and vanilla unencrypted SQLite when `sqlcipherEnabled = false`.
 */
function createSqlcipherSimulationHarness(options: {
  dir: string;
  sqlcipherEnabled: boolean;
  failOnCommitMove?: boolean;
}) {
  const cipherPrefix = Buffer.from('SQLCIPHER_SIM_V4:');
  const keyBindings = new Map<string, string>(); // filename -> bound hexKey

  const resolvePath = (dbName: string) =>
    dbName === ':memory:' ? ':memory:' : path.join(options.dir, dbName);

  const encodeCipherFile = (targetPath: string, keyHex: string, plainSqliteBytes: Buffer) => {
    const header = Buffer.from(`SQLCIPHER_SIM_V4:${keyHex}:`, 'utf8');
    // XOR payload bytes with repeating key byte pattern so raw SQLite strings/header do not leak
    const keyBuf = Buffer.from(keyHex, 'hex');
    const masked = Buffer.alloc(plainSqliteBytes.length);
    for (let i = 0; i < plainSqliteBytes.length; i += 1) {
      masked[i] = plainSqliteBytes[i]! ^ keyBuf[i % keyBuf.length]!;
    }
    fs.writeFileSync(targetPath, Buffer.concat([header, masked]));
  };

  const decodeCipherFileIfMatched = (filePath: string, suppliedKey: string | null): Buffer => {
    const raw = fs.readFileSync(filePath);
    if (raw.subarray(0, 16).toString('hex') === SQLITE_PLAINTEXT_HEADER_HEX) {
      return raw;
    }
    if (!raw.subarray(0, cipherPrefix.length).equals(cipherPrefix)) {
      throw new Error('SQLiteException: file is not a database');
    }
    const secondColon = raw.indexOf(':', cipherPrefix.length);
    if (secondColon < 0) {
      throw new Error('SQLiteException: file is not a database');
    }
    const expectedKey = raw.subarray(cipherPrefix.length, secondColon).toString('utf8');
    if (!suppliedKey || suppliedKey !== expectedKey) {
      throw new Error('SQLiteException: file is not a database (wrong encryption key or HMAC failed)');
    }
    const keyBuf = Buffer.from(expectedKey, 'hex');
    const cipherBody = raw.subarray(secondColon + 1);
    const plain = Buffer.alloc(cipherBody.length);
    for (let i = 0; i < cipherBody.length; i += 1) {
      plain[i] = cipherBody[i]! ^ keyBuf[i % keyBuf.length]!;
    }
    return plain;
  };

  const fsOps: NativeOfflineFileSystemOps = {
    async dbExists(dbName: string): Promise<boolean> {
      return dbName !== ':memory:' && fs.existsSync(resolvePath(dbName));
    },
    async readHeaderHex(dbName: string, byteCount: number): Promise<string> {
      const p = resolvePath(dbName);
      if (!fs.existsSync(p)) return '';
      const fd = fs.openSync(p, 'r');
      try {
        const buf = Buffer.alloc(byteCount);
        const bytesRead = fs.readSync(fd, buf, 0, byteCount, 0);
        return buf.subarray(0, bytesRead).toString('hex');
      } finally {
        fs.closeSync(fd);
      }
    },
    getDbFilePath(dbName: string): string {
      return resolvePath(dbName);
    },
    async copyDbFile(src: string, dest: string): Promise<void> {
      fs.copyFileSync(resolvePath(src), resolvePath(dest));
    },
    async moveDbFile(src: string, dest: string): Promise<void> {
      if (options.failOnCommitMove && dest === 'ddfarm_customer_offline.db') {
        throw new Error('SIMULATED_CRASH_BEFORE_SWAP');
      }
      fs.copyFileSync(resolvePath(src), resolvePath(dest));
      fs.unlinkSync(resolvePath(src));
    },
    async deleteDbAndSidecars(dbName: string): Promise<void> {
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        const p = resolvePath(`${dbName}${suffix}`);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    },
    async deleteSidecarsOnly(dbName: string): Promise<void> {
      for (const suffix of ['-wal', '-shm', '-journal']) {
        const p = resolvePath(`${dbName}${suffix}`);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    },
  };

  const opener: NativeRawSqliteOpener = {
    async openRawDatabase(dbName: string): Promise<RawSqlcipherConnection> {
      const filePath = resolvePath(dbName);
      let appliedKey: string | null = null;
      let attachedTarget: { path: string; alias: string; keyHex: string } | null = null;
      let nativeDb: DatabaseSync | null =
        dbName === ':memory:' ? new DatabaseSync(':memory:') : null;
      let workingTempPath: string | null = null;

      const ensureOpen = () => {
        if (nativeDb) return nativeDb;
        if (!fs.existsSync(filePath)) {
          nativeDb = new DatabaseSync(filePath);
          return nativeDb;
        }
        const raw = fs.readFileSync(filePath);
        if (raw.subarray(0, 16).toString('hex') === SQLITE_PLAINTEXT_HEADER_HEX) {
          nativeDb = new DatabaseSync(filePath);
          return nativeDb;
        }
        // Encrypted on disk
        const plainBytes = decodeCipherFileIfMatched(filePath, appliedKey);
        workingTempPath = path.join(
          options.dir,
          `__tmp_open_${Date.now()}_${Math.random().toString(16).slice(2)}.sqlite`
        );
        fs.writeFileSync(workingTempPath, plainBytes);
        nativeDb = new DatabaseSync(workingTempPath);
        return nativeDb;
      };

      return {
        async exec(sql: string): Promise<void> {
          const keyMatch = sql.match(/PRAGMA\s+key\s*=\s*"x'([0-9a-f]{64})'"/i);
          if (keyMatch) {
            appliedKey = keyMatch[1]!.toLowerCase();
            if (dbName !== ':memory:' && fs.existsSync(filePath)) {
              const raw = fs.readFileSync(filePath);
              if (raw.subarray(0, 16).toString('hex') !== SQLITE_PLAINTEXT_HEADER_HEX) {
                decodeCipherFileIfMatched(filePath, appliedKey);
              }
            }
            return;
          }
          const attachMatch = sql.match(
            /ATTACH\s+DATABASE\s+'([^']+)'\s+AS\s+(\w+)\s+KEY\s+"x'([0-9a-f]{64})'"/i
          );
          if (attachMatch) {
            attachedTarget = {
              path: attachMatch[1]!,
              alias: attachMatch[2]!,
              keyHex: attachMatch[3]!.toLowerCase(),
            };
            const db = ensureOpen();
            const safePlainDest = `${attachedTarget.path}.rawtmp`;
            db.exec(`ATTACH DATABASE '${safePlainDest.replace(/'/g, "''")}' AS ${attachedTarget.alias};`);
            keyBindings.set(attachedTarget.path, attachedTarget.keyHex);
            return;
          }
          if (/DETACH\s+DATABASE/i.test(sql) && attachedTarget) {
            const db = ensureOpen();
            const { path: targetPath, alias, keyHex } = attachedTarget;
            db.exec(`DETACH DATABASE ${alias};`);
            const rawPlain = `${targetPath}.rawtmp`;
            const bytes = fs.readFileSync(rawPlain);
            encodeCipherFile(targetPath, keyHex, bytes);
            fs.unlinkSync(rawPlain);
            attachedTarget = null;
            return;
          }
          if (/PRAGMA\s+\w+\.user_version/i.test(sql)) {
            const db = ensureOpen();
            db.exec(sql);
            return;
          }
          const db = ensureOpen();
          db.exec(sql);
        },

        async getFirst<T extends Record<string, unknown>>(
          sql: string,
          params: Array<string | number | null> = []
        ): Promise<T | null> {
          if (/PRAGMA\s+cipher_version/i.test(sql)) {
            return options.sqlcipherEnabled
              ? ({ cipher_version: '4.6.1 community (simulated)' } as unknown as T)
              : null;
          }
          const db = ensureOpen();
          const row = db.prepare(sql).get(...params) as T | undefined;
          return row ?? null;
        },

        async getAll<T extends Record<string, unknown>>(
          sql: string,
          params: Array<string | number | null> = []
        ): Promise<T[]> {
          if (/sqlcipher_export/i.test(sql) && attachedTarget) {
            const db = ensureOpen();
            // Replicate SQLite tables first, then data (respecting FK dependency order), then indexes
            const schemaObjs = db
              .prepare(
                "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid ASC;"
              )
              .all() as Array<{ type: string; name: string; sql: string }>;
            for (const obj of schemaObjs) {
              if (obj.type === 'table') {
                const createSql = obj.sql.replace(
                  /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("?[\w]+"?)/i,
                  `CREATE TABLE ${attachedTarget.alias}.$1`
                );
                db.exec(createSql);
              }
            }
            for (const obj of schemaObjs) {
              if (obj.type === 'table') {
                db.exec(
                  `INSERT INTO ${attachedTarget.alias}."${obj.name}" SELECT * FROM main."${obj.name}";`
                );
              }
            }
            for (const obj of schemaObjs) {
              if (obj.type === 'index') {
                const idxSql = obj.sql.replace(
                  /CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?("?[\w]+"?)/i,
                  `CREATE $1INDEX ${attachedTarget.alias}.$2`
                );
                db.exec(idxSql);
              }
            }
            return [] as T[];
          }
          const db = ensureOpen();
          return db.prepare(sql).all(...params) as T[];
        },

        async close(): Promise<void> {
          if (nativeDb) {
            nativeDb.close();
            nativeDb = null;
          }
          if (workingTempPath && fs.existsSync(workingTempPath)) {
            if (appliedKey) {
              const bytes = fs.readFileSync(workingTempPath);
              encodeCipherFile(filePath, appliedKey, bytes);
            }
            fs.unlinkSync(workingTempPath);
            workingTempPath = null;
          } else if (dbName !== ':memory:' && appliedKey && fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath);
            if (raw.subarray(0, 16).toString('hex') === SQLITE_PLAINTEXT_HEADER_HEX) {
              encodeCipherFile(filePath, appliedKey, raw);
            }
          }
        },
      };
    },
  };

  return { fsOps, opener };
}

describe('Phase 5.7 Security: SQLCipher Migration, Key Rotation, Fail-Closed Guards & Web AES-GCM', () => {
  it('keeps all 14 Phase 6 sensitive business entities blocked when strictNonSensitiveAllowlistEnforced=true', async () => {
    expect(PHASE6_DISABLED_BUSINESS_ENTITIES.size).toBe(14);
    for (const entityType of PHASE6_DISABLED_BUSINESS_ENTITIES) {
      expect(() =>
        assertPlaintextSafeStorage(
          entityType,
          { id: '1' },
          {
            isEncryptedAtRest: true,
            strictNonSensitiveAllowlistEnforced: true,
          }
        )
      ).toThrow(/SECURITY_PHASE6_ENTITY_DISABLED_IN_PHASE5|SECURITY_PLAINTEXT_ENTITY_DISALLOWED/);
    }

    // Verified non-sensitive operational notes still work under strict Phase 5.7 policy
    expect(() =>
      assertPlaintextSafeStorage(
        'STAFF_SHIFT_CHECKLIST_DRAFT',
        { shiftCode: 'MORNING', chillerTempC: 4.1, checked: true },
        { isEncryptedAtRest: true, strictNonSensitiveAllowlistEnforced: true }
      )
    ).not.toThrow();
  });

  it('generates 256-bit CSPRNG keys via WebCrypto or unbiased native expo.uuidv4 without Math.random()', async () => {
    const mathRandomSpy = jest.spyOn(Math, 'random');
    const keys = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      const key = generateCryptographicHex256Key();
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      keys.add(key);
    }
    expect(keys.size).toBe(8);
    expect(mathRandomSpy).not.toHaveBeenCalled();

    // Test unbiased native expo.uuidv4 path cleanly by temporarily stubbing crypto off on globalThis
    const origCrypto = globalThis.crypto;
    const origExpo = (globalThis as { expo?: unknown }).expo;
    try {
      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
      Object.defineProperty(globalThis, 'expo', {
        value: {
          uuidv4: () => '12345678-9abc-4def-a012-3456789abcde',
        },
        configurable: true,
      });
      const expoKey = generateCryptographicHex256Key('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
      expect(expoKey).toMatch(/^[0-9a-f]{64}$/);

      Object.defineProperty(globalThis, 'expo', { value: undefined, configurable: true });
      expect(() => generateCryptographicHex256Key()).toThrow('CSPRNG_UNAVAILABLE');
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: origCrypto, configurable: true });
      Object.defineProperty(globalThis, 'expo', { value: origExpo, configurable: true });
      mathRandomSpy.mockRestore();
    }
  });

  it('fails closed when SQLCipher binary is absent (empty PRAGMA cipher_version)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddfarm-p57-nosqlcipher-'));
    try {
      const { store } = makeMemoryKeyStore();
      const km = new NativeSqlcipherKeyManager(store, 'ddfarm_customer_offline.db');
      const sim = createSqlcipherSimulationHarness({ dir: tmpDir, sqlcipherEnabled: false });

      await expect(
        prepareAndVerifySqlcipherDatabase('ddfarm_customer_offline.db', km, sim.fsOps, sim.opener)
      ).rejects.toThrow('SQLCIPHER_UNAVAILABLE');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('migrates existing plaintext v1 DB with pending outbox events to encrypted DB, handles crash recovery, rejects wrong/missing keys, and rotates v1 -> v2 safely', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddfarm-p57-mig-'));
    const dbName = 'ddfarm_customer_offline.db';
    const dbFile = path.join(tmpDir, dbName);

    try {
      // 1. Seed a real Phase 5 plaintext v1 SQLite DB containing entities & pending outbox event
      const plainAdapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(dbFile), {
        kind: 'sqlite',
        storageName: dbName,
      });
      const plainDb = new OfflineDatabase(plainAdapter);
      await plainDb.initialize();
      const outbox = new OutboxRepository(plainDb);
      const syncMeta = new SyncMetadataRepository(plainDb);
      const saved = await outbox.saveLocalAndEnqueue(STAFF_CONTEXT, {
        aggregateType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
        aggregateId: 'shift-chk-1',
        operationType: 'CREATE',
        idempotencyKey: 'idem-p57-migrate-1',
        entityData: { shiftCode: 'EVENING', checked: true, chillerTempC: 3.9 },
      });
      await syncMeta.upsert(STAFF_CONTEXT, {
        cursor: 'cur-p57',
        deviceSyncStatus: 'OFFLINE',
      });
      await plainDb.close();

      expect(fs.readFileSync(dbFile).subarray(0, 16).toString('hex')).toBe(
        SQLITE_PLAINTEXT_HEADER_HEX
      );

      // 2. Migrate plaintext v1 -> encrypted SQLCipher DB
      const memKs = makeMemoryKeyStore();
      const km = new NativeSqlcipherKeyManager(memKs.store, dbName);
      const sim = createSqlcipherSimulationHarness({ dir: tmpDir, sqlcipherEnabled: true });

      const prep1 = await prepareAndVerifySqlcipherDatabase(dbName, km, sim.fsOps, sim.opener);
      expect(prep1.migratedFromPlaintext).toBe(true);
      expect(prep1.activeKeyVersion).toBe(1);
      expect(prep1.migratedSnapshot?.tableCounts.outbox_events).toBe(1);
      expect(prep1.migratedSnapshot?.tableCounts.local_entities).toBe(1);
      expect(prep1.migratedSnapshot?.tableCounts.sync_metadata).toBe(1);
      expect(prep1.migratedSnapshot?.outboxSignatures[0]).toContain(saved.event.id);
      expect(prep1.migratedSnapshot?.outboxSignatures[0]).toContain('idem-p57-migrate-1');

      // Ciphertext on disk MUST NOT expose plaintext SQLite header or plaintext strings
      const diskBytes = fs.readFileSync(dbFile);
      expect(diskBytes.subarray(0, 16).toString('hex')).not.toBe(SQLITE_PLAINTEXT_HEADER_HEX);
      expect(diskBytes.toString('utf8')).not.toContain('idem-p57-migrate-1');
      // Plain backup must have been cleaned after verification
      expect(fs.existsSync(path.join(tmpDir, `${dbName}.plain_bak`))).toBe(false);

      // 3. Simulated app restart reuses exact same v1 key (no regeneration) & reads intact data
      const prepRestart = await prepareAndVerifySqlcipherDatabase(dbName, km, sim.fsOps, sim.opener);
      expect(prepRestart.migratedFromPlaintext).toBe(false);
      expect(prepRestart.activeKeyVersion).toBe(1);
      expect(prepRestart.hexKey).toBe(prep1.hexKey);

      // 4. Wrong key cannot open encrypted database & MUST fail closed without resetting
      const wrongKs = makeMemoryKeyStore();
      const wrongKm = new NativeSqlcipherKeyManager(wrongKs.store, dbName);
      const activeWrongKey = 'f'.repeat(64);
      await wrongKs.store.setItemAsync(
        `ddfarm.offline.keymeta.${dbName}.v1`,
        JSON.stringify({
          activeVersion: 1,
          pendingVersion: null,
          state: 'ACTIVE',
          updatedAt: new Date().toISOString(),
        })
      );
      await wrongKs.store.setItemAsync(`ddfarm.offline.key.${dbName}.v1`, activeWrongKey);
      await expect(
        prepareAndVerifySqlcipherDatabase(dbName, wrongKm, sim.fsOps, sim.opener)
      ).rejects.toThrow('OFFLINE_DB_AUTH_OR_CORRUPTION_FAILED');
      expect(fs.existsSync(dbFile)).toBe(true);

      // 5. Missing key MUST fail closed & NEVER recreate empty DB
      const emptyKs = makeMemoryKeyStore();
      const missingKm = new NativeSqlcipherKeyManager(emptyKs.store, dbName);
      await expect(
        prepareAndVerifySqlcipherDatabase(dbName, missingKm, sim.fsOps, sim.opener)
      ).rejects.toThrow('OFFLINE_DB_KEY_MISSING');
      expect(fs.readFileSync(dbFile).subarray(0, 16).toString('hex')).not.toBe(
        SQLITE_PLAINTEXT_HEADER_HEX
      );

      // 6. SecureStore read failure propagates loudly & never auto-generates key
      const failingKs = makeMemoryKeyStore({ failReads: true });
      const failingKm = new NativeSqlcipherKeyManager(failingKs.store, dbName);
      await expect(
        prepareAndVerifySqlcipherDatabase(dbName, failingKm, sim.fsOps, sim.opener)
      ).rejects.toThrow('OFFLINE_DB_KEYSTORE_ERROR');
      expect(failingKs.data.size).toBe(0);

      // 7. Rotate encryption key v1 -> v2 & verify old v1 key no longer decrypts
      const rotated = await rotateSqlcipherDatabaseKey(
        dbName,
        km,
        sim.fsOps,
        sim.opener,
        1,
        prep1.hexKey
      );
      expect(rotated.previousKeyVersion).toBe(1);
      expect(rotated.activeKeyVersion).toBe(2);
      expect(rotated.newHexKey).not.toBe(prep1.hexKey);
      expect(rotated.snapshot.tableCounts.outbox_events).toBe(1);
      expect(rotated.snapshot.outboxSignatures[0]).toContain('idem-p57-migrate-1');

      const connOldKey = await sim.opener.openRawDatabase(dbName);
      await expect(
        (async () => {
          await connOldKey.exec(`PRAGMA key = "x'${prep1.hexKey}'";`);
          await connOldKey.getFirst('SELECT count(*) FROM sqlite_master;');
        })()
      ).rejects.toThrow();
      await connOldKey.close();

      // Reopen via prepareAndVerifySqlcipherDatabase now resolves v2
      const prepAfterRot = await prepareAndVerifySqlcipherDatabase(
        dbName,
        km,
        sim.fsOps,
        sim.opener
      );
      expect(prepAfterRot.activeKeyVersion).toBe(2);
      expect(prepAfterRot.hexKey).toBe(rotated.newHexKey);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('recovers safely when plaintext migration is interrupted after plain backup creation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddfarm-p57-crash-'));
    const dbName = 'ddfarm_customer_offline.db';
    const dbFile = path.join(tmpDir, dbName);

    try {
      const plainAdapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(dbFile), {
        kind: 'sqlite',
        storageName: dbName,
      });
      const plainDb = new OfflineDatabase(plainAdapter);
      await plainDb.initialize();
      const outbox = new OutboxRepository(plainDb);
      await outbox.saveLocalAndEnqueue(STAFF_CONTEXT, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'crash-note-1',
        operationType: 'CREATE',
        idempotencyKey: 'idem-crash-recover-1',
        entityData: { title: 'Keep intact across crash', status: 'PENDING' },
      });
      await plainDb.close();

      const ks = makeMemoryKeyStore();
      const km = new NativeSqlcipherKeyManager(ks.store, dbName);
      const crashingSim = createSqlcipherSimulationHarness({
        dir: tmpDir,
        sqlcipherEnabled: true,
        failOnCommitMove: true,
      });

      await expect(
        prepareAndVerifySqlcipherDatabase(dbName, km, crashingSim.fsOps, crashingSim.opener)
      ).rejects.toThrow('SIMULATED_CRASH_BEFORE_SWAP');

      // Plain backup MUST still exist & original DB remains recoverable
      expect(fs.existsSync(path.join(tmpDir, `${dbName}.plain_bak`))).toBe(true);

      // Next startup recovers cleanly and completes migration without data loss
      const healthySim = createSqlcipherSimulationHarness({
        dir: tmpDir,
        sqlcipherEnabled: true,
        failOnCommitMove: false,
      });
      const recovered = await prepareAndVerifySqlcipherDatabase(
        dbName,
        km,
        healthySim.fsOps,
        healthySim.opener
      );
      expect(recovered.migratedFromPlaintext).toBe(true);
      expect(recovered.migratedSnapshot?.tableCounts.outbox_events).toBe(1);
      expect(recovered.migratedSnapshot?.outboxSignatures[0]).toContain('idem-crash-recover-1');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('encrypts/decrypts with non-extractable WebCrypto AES-256-GCM, unique nonces, and rejects tampered ciphertext or swapped AAD', async () => {
    const entries = new Map<string, WebKeyStoreEntry>();
    const webKeyStore: WebCryptoKeyStoreBackend = {
      async getEntry(id) {
        return entries.get(id) ?? null;
      },
      async putEntry(entry) {
        entries.set(entry.id, entry);
      },
    };

    const manager = new WebCryptoAesGcmManager(webKeyStore);
    const activeVer = await manager.loadActiveVersionOrFailIfEncrypted(false);
    expect(activeVer).toBe(1);

    const keyEntry = entries.get('key_v1');
    expect(keyEntry?.key).toBeDefined();
    expect(keyEntry?.key?.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey('raw', keyEntry!.key!)).rejects.toThrow();

    const ctx = {
      organizationId: STAFF_CONTEXT.organizationId,
      actorType: STAFF_CONTEXT.actorType,
      actorId: STAFF_CONTEXT.actorId,
      storeName: 'outbox_events',
      recordId: 'evt-web-1',
    };

    const env1 = await manager.encryptJsonWithKey({ note: 'Chiller 4.0C' }, ctx);
    const env2 = await manager.encryptJsonWithKey({ note: 'Chiller 4.0C' }, ctx);
    expect(env1.ivB64).not.toBe(env2.ivB64);
    expect(env1.ctB64).not.toBe(env2.ctB64);

    const dec1 = await manager.decryptJson<{ note: string }>(env1, ctx);
    expect(dec1.note).toBe('Chiller 4.0C');

    // Tampered ciphertext fails GCM tag verification
    const rawCt = Buffer.from(env1.ctB64, 'base64');
    rawCt[0] = rawCt[0]! ^ 0xff;
    await expect(
      manager.decryptJson({ ...env1, ctB64: rawCt.toString('base64') }, ctx)
    ).rejects.toThrow('WEB_CRYPTO_TAMPERED_OR_INVALID_KEY');

    // Swapped actor/tenant context fails AAD verification
    await expect(
      manager.decryptJson(env1, { ...ctx, actorId: 'other-actor' })
    ).rejects.toThrow('WEB_CRYPTO_CONTEXT_MISMATCH');

    // Missing key when encrypted data exists fails closed without generating blank replacement
    const missingEntries = new Map<string, WebKeyStoreEntry>();
    const missingMgr = new WebCryptoAesGcmManager({
      async getEntry(id) {
        return missingEntries.get(id) ?? null;
      },
      async putEntry(entry) {
        missingEntries.set(entry.id, entry);
      },
    });
    await expect(missingMgr.loadActiveVersionOrFailIfEncrypted(true)).rejects.toThrow(
      'WEB_CRYPTO_KEY_MISSING'
    );
    expect(missingEntries.size).toBe(0);
  });

  it('reports honest security metadata on IndexedDBStorageAdapter & SyncStatusService without claiming Android Keystore protection on Web', () => {
    const webAdapter = new IndexedDBStorageAdapter();
    const db = new OfflineDatabase(webAdapter);
    const outboxRepo = new OutboxRepository(db);
    const syncMetaRepo = new SyncMetadataRepository(db);
    const statusService = new SyncStatusService(outboxRepo, syncMetaRepo);
    statusService.setEncryptionStatusProvider(() => db.getEncryptionStatus());

    const cap = statusService.getEncryptionStatus();
    expect(cap.isEncryptedAtRest).toBe(false);
    expect(cap.isHardwareBackedEncryption).toBe(false);
    expect(cap.strictNonSensitiveAllowlistEnforced).toBe(true);
    expect(cap.encryptionAlgorithm).toBeNull();
  });

  it('prevents server secrets or EXPO_PUBLIC SMS keys from entering client source or mobile .env', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const forbidden = [
      'EXPO_PUBLIC_DOVE_SMS_KEY',
      'DOVE_SMS_AUTHKEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'DATA_ENCRYPTION_KEY_HEX',
      'TENANT_DB_ENCRYPTION_KEY',
    ];
    const walk = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'test' && entry.name !== '__tests__') files.push(...walk(full));
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          files.push(full);
        }
      }
      return files;
    };
    for (const file of walk(srcRoot)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const token of forbidden) {
        expect(text.includes(token)).toBe(false);
      }
    }
    const mobileEnvPath = path.resolve(__dirname, '../../.env');
    if (fs.existsSync(mobileEnvPath)) {
      const envLines = fs
        .readFileSync(mobileEnvPath, 'utf8')
        .split(/\r?\n/)
        .filter((l) => /^\s*[A-Za-z0-9_]+\s*=/.test(l))
        .map((l) => l.split('=', 1)[0]!.trim());
      for (const key of envLines) {
        expect(key).not.toMatch(/EXPO_PUBLIC_.*(SMS|SECRET|TOKEN|PASSWORD|SERVICE_ROLE|PRIVATE)/i);
      }
    }
  });

  it('restores encrypted SQLCipher backup into isolated DB and preserves pending Outbox + idempotency keys', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddfarm-p10-backup-'));
    const srcName = 'ddfarm_src.db';
    const restoreName = 'ddfarm_restore.db';
    const srcPath = path.join(tmpDir, srcName);
    const restorePath = path.join(tmpDir, restoreName);

    try {
      const plainAdapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(srcPath), {
        kind: 'sqlite',
        storageName: srcName,
      });
      const srcDb = new OfflineDatabase(plainAdapter);
      await srcDb.initialize();
      const outbox = new OutboxRepository(srcDb);
      await outbox.saveLocalAndEnqueue(STAFF_CONTEXT, {
        aggregateType: 'CLIENT_NOTE',
        aggregateId: 'backup-note-1',
        operationType: 'CREATE',
        idempotencyKey: 'idem-backup-restore-1',
        entityData: { title: 'Preserve across backup/restore', status: 'PENDING' },
      });
      await srcDb.close();

      const ks = makeMemoryKeyStore();
      const km = new NativeSqlcipherKeyManager(ks.store, srcName);
      const sim = createSqlcipherSimulationHarness({ dir: tmpDir, sqlcipherEnabled: true });
      const prep = await prepareAndVerifySqlcipherDatabase(srcName, km, sim.fsOps, sim.opener);

      // Copy encrypted ciphertext byte-for-byte into an isolated recovery DB
      fs.copyFileSync(srcPath, restorePath);
      const restoreKm = new NativeSqlcipherKeyManager(ks.store, restoreName);
      await ks.store.setItemAsync(
        `ddfarm.offline.keymeta.${restoreName}.v1`,
        JSON.stringify({
          activeVersion: prep.activeKeyVersion,
          pendingVersion: null,
          state: 'ACTIVE',
          updatedAt: new Date().toISOString(),
        })
      );
      await ks.store.setItemAsync(`ddfarm.offline.key.${restoreName}.v1`, prep.hexKey);

      const restored = await prepareAndVerifySqlcipherDatabase(
        restoreName,
        restoreKm,
        sim.fsOps,
        sim.opener
      );
      expect(restored.hexKey).toBe(prep.hexKey);

      const conn = await sim.opener.openRawDatabase(restoreName);
      await conn.exec(`PRAGMA key = "x'${restored.hexKey}'";`);
      const row = await conn.getFirst<{ idempotency_key: string; status: string }>(
        `SELECT idempotency_key, status FROM outbox_events LIMIT 1;`
      );
      expect(row?.idempotency_key).toBe('idem-backup-restore-1');
      expect(row?.status).toBe('PENDING');
      await conn.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

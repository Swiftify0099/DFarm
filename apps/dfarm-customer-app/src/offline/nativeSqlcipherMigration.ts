import {
  assertValidHex256Key,
  formatSqlcipherRawHexKeyLiteral,
  type NativeSqlcipherKeyManager,
} from './nativeKeyManager';

/** Exact 16-byte plaintext SQLite 3 file magic header ('SQLite format 3\0'). */
export const SQLITE_PLAINTEXT_HEADER_HEX = '53514c69746520666f726d6174203300';

export const OFFLINE_TABLES_FOR_MIGRATION_CHECK = [
  'schema_migrations',
  'local_entities',
  'outbox_events',
  'sync_metadata',
  'offline_conflicts',
] as const;

export interface RawSqlcipherConnection {
  exec(sql: string): Promise<void>;
  getFirst<T extends Record<string, unknown>>(
    sql: string,
    params?: Array<string | number | null>
  ): Promise<T | null>;
  getAll<T extends Record<string, unknown>>(
    sql: string,
    params?: Array<string | number | null>
  ): Promise<T[]>;
  close(): Promise<void>;
}

export interface NativeRawSqliteOpener {
  openRawDatabase(dbName: string): Promise<RawSqlcipherConnection>;
}

export interface NativeOfflineFileSystemOps {
  dbExists(dbName: string): Promise<boolean>;
  readHeaderHex(dbName: string, byteCount: number): Promise<string>;
  getDbFilePath(dbName: string): string;
  copyDbFile(srcDbName: string, destDbName: string): Promise<void>;
  moveDbFile(srcDbName: string, destDbName: string): Promise<void>;
  deleteDbAndSidecars(dbName: string): Promise<void>;
  deleteSidecarsOnly(dbName: string): Promise<void>;
}

export interface MigrationVerificationSnapshot {
  userVersion: number;
  tableCounts: Record<string, number>;
  outboxSignatures: string[];
}

export interface PreparedSqlcipherDatabaseResult {
  activeKeyVersion: number;
  hexKey: string;
  sqlcipherVersion: string;
  verifiedAt: string;
  migratedFromPlaintext: boolean;
  migratedSnapshot?: MigrationVerificationSnapshot;
}

export interface RotatedSqlcipherKeyResult {
  previousKeyVersion: number;
  activeKeyVersion: number;
  newHexKey: string;
  sqlcipherVersion: string;
  verifiedAt: string;
  snapshot: MigrationVerificationSnapshot;
}

function escapeSqlStringPath(path: string): string {
  return path.replace(/'/g, "''");
}

function plainBakName(dbName: string): string {
  return `${dbName}.plain_bak`;
}

function encTmpName(dbName: string): string {
  return `${dbName}.enc_tmp`;
}

function rotBakName(dbName: string): string {
  return `${dbName}.rot_bak`;
}

function rotTmpName(dbName: string): string {
  return `${dbName}.rot_tmp`;
}

export async function probeSqlcipherEngine(opener: NativeRawSqliteOpener): Promise<{
  sqlcipherVersion: string;
  entropyHex?: string;
}> {
  const probe = await opener.openRawDatabase(':memory:');
  try {
    const versionRow = await probe.getFirst<{ cipher_version?: string }>(
      'PRAGMA cipher_version;'
    );
    const sqlcipherVersion =
      versionRow && typeof versionRow.cipher_version === 'string'
        ? versionRow.cipher_version.trim()
        : '';
    if (!sqlcipherVersion) {
      throw new Error(
        'SQLCIPHER_UNAVAILABLE: Active native SQLite binary does not report PRAGMA cipher_version; refusing unencrypted storage'
      );
    }

    let entropyHex: string | undefined;
    try {
      const randRow = await probe.getFirst<{ hexKey?: string }>(
        'SELECT lower(hex(randomblob(32))) AS hexKey;'
      );
      if (randRow?.hexKey && /^[0-9a-f]{64}$/i.test(randRow.hexKey)) {
        entropyHex = randRow.hexKey.toLowerCase();
      }
    } catch {
      entropyHex = undefined;
    }

    return { sqlcipherVersion, entropyHex };
  } finally {
    await probe.close();
  }
}

export async function captureDbSnapshot(
  conn: RawSqlcipherConnection
): Promise<MigrationVerificationSnapshot> {
  const uvRow = await conn.getFirst<{ user_version?: number }>('PRAGMA user_version;');
  const userVersion = Number(uvRow?.user_version ?? 0);

  const existingTables = new Set<string>();
  const masterRows = await conn.getAll<{ name?: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table';"
  );
  for (const r of masterRows) {
    if (r.name) existingTables.add(r.name);
  }

  const tableCounts: Record<string, number> = {};
  for (const tbl of OFFLINE_TABLES_FOR_MIGRATION_CHECK) {
    if (!existingTables.has(tbl)) {
      tableCounts[tbl] = 0;
      continue;
    }
    const cntRow = await conn.getFirst<{ cnt?: number }>(`SELECT count(*) AS cnt FROM ${tbl};`);
    tableCounts[tbl] = Number(cntRow?.cnt ?? 0);
  }

  let outboxSignatures: string[] = [];
  if (existingTables.has('outbox_events')) {
    const outboxRows = await conn.getAll<{
      id: string;
      idempotency_key: string;
      sequence_number: number;
      status: string;
    }>(
      'SELECT id, idempotency_key, sequence_number, status FROM outbox_events ORDER BY id ASC;'
    );
    outboxSignatures = outboxRows.map(
      (r) => `${r.id}|${r.idempotency_key}|${r.sequence_number}|${r.status}`
    );
  }

  return {
    userVersion,
    tableCounts,
    outboxSignatures,
  };
}

export function assertSnapshotsMatch(
  expected: MigrationVerificationSnapshot,
  actual: MigrationVerificationSnapshot,
  contextLabel: string
): void {
  if (expected.userVersion !== actual.userVersion) {
    throw new Error(
      `MIGRATION_INTEGRITY_MISMATCH (${contextLabel}): user_version expected ${expected.userVersion}, got ${actual.userVersion}`
    );
  }
  for (const tbl of OFFLINE_TABLES_FOR_MIGRATION_CHECK) {
    const exp = expected.tableCounts[tbl] ?? 0;
    const act = actual.tableCounts[tbl] ?? 0;
    if (exp !== act) {
      throw new Error(
        `MIGRATION_INTEGRITY_MISMATCH (${contextLabel}): table "${tbl}" row count expected ${exp}, got ${act}`
      );
    }
  }
  if (expected.outboxSignatures.length !== actual.outboxSignatures.length) {
    throw new Error(
      `MIGRATION_INTEGRITY_MISMATCH (${contextLabel}): outbox signature count mismatch`
    );
  }
  for (let i = 0; i < expected.outboxSignatures.length; i += 1) {
    if (expected.outboxSignatures[i] !== actual.outboxSignatures[i]) {
      throw new Error(
        `MIGRATION_INTEGRITY_MISMATCH (${contextLabel}): outbox record signature mismatch at index ${i}`
      );
    }
  }
}

export async function verifyEncryptedConnection(
  conn: RawSqlcipherConnection,
  hexKey: string
): Promise<MigrationVerificationSnapshot> {
  const keyLiteral = formatSqlcipherRawHexKeyLiteral(hexKey);
  await conn.exec(`PRAGMA key = ${keyLiteral};`);
  // Touch sqlite_master first, then run SQLite structural/index integrity verification.
  await conn.getFirst<{ cnt?: number }>('SELECT count(*) AS cnt FROM sqlite_master;');
  const integrity = await conn.getFirst<{ integrity_check?: string }>('PRAGMA integrity_check;');
  if (!integrity || String(integrity.integrity_check).toLowerCase() !== 'ok') {
    throw new Error(
      `OFFLINE_DB_INTEGRITY_FAILED: Expected integrity_check=ok, got ${String(integrity?.integrity_check)}`
    );
  }
  return captureDbSnapshot(conn);
}

async function assertPlaintextHeader(
  fsOps: NativeOfflineFileSystemOps,
  dbName: string
): Promise<boolean> {
  if (!(await fsOps.dbExists(dbName))) return false;
  const header = await fsOps.readHeaderHex(dbName, 16);
  return header.toLowerCase() === SQLITE_PLAINTEXT_HEADER_HEX;
}

async function tryVerifyEncryptedFileWithKey(
  opener: NativeRawSqliteOpener,
  fsOps: NativeOfflineFileSystemOps,
  dbName: string,
  hexKey: string
): Promise<{ valid: boolean; snapshot?: MigrationVerificationSnapshot }> {
  if (!(await fsOps.dbExists(dbName))) {
    return { valid: false };
  }
  if (await assertPlaintextHeader(fsOps, dbName)) {
    return { valid: false };
  }
  const conn = await opener.openRawDatabase(dbName);
  try {
    const snapshot = await verifyEncryptedConnection(conn, hexKey);
    return { valid: true, snapshot };
  } catch {
    return { valid: false };
  } finally {
    await conn.close();
  }
}

async function recoverInterruptedStateIfPresent(
  dbName: string,
  keyManager: NativeSqlcipherKeyManager,
  fsOps: NativeOfflineFileSystemOps,
  opener: NativeRawSqliteOpener
): Promise<void> {
  const plainBak = plainBakName(dbName);
  const encTmp = encTmpName(dbName);
  const rotBak = rotBakName(dbName);
  const rotTmp = rotTmpName(dbName);

  const meta = await keyManager.readMetadata();

  if (await fsOps.dbExists(plainBak)) {
    const mainExists = await fsOps.dbExists(dbName);
    if (!mainExists) {
      // Crash occurred after creating backup before placing new DB; restore plaintext backup safely.
      await fsOps.deleteSidecarsOnly(dbName);
      await fsOps.copyDbFile(plainBak, dbName);
      await fsOps.deleteDbAndSidecars(plainBak);
      await fsOps.deleteDbAndSidecars(encTmp);
    } else if (await assertPlaintextHeader(fsOps, dbName)) {
      // Main DB is still plaintext; clean incomplete temp files and allow migration to rerun cleanly.
      await fsOps.deleteDbAndSidecars(encTmp);
      await fsOps.deleteDbAndSidecars(plainBak);
    } else {
      const targetVer = meta?.pendingVersion ?? 1;
      const targetKey = targetVer >= 1 ? await keyManager.getKeyForVersion(targetVer) : null;
      const mainValid = targetKey
        ? await tryVerifyEncryptedFileWithKey(opener, fsOps, dbName, targetKey)
        : { valid: false };

      let backupMatches = false;
      if (mainValid.valid && mainValid.snapshot && (await assertPlaintextHeader(fsOps, plainBak))) {
        const bakConn = await opener.openRawDatabase(plainBak);
        try {
          const bakSnapshot = await captureDbSnapshot(bakConn);
          assertSnapshotsMatch(bakSnapshot, mainValid.snapshot, 'plain_bak_recovery');
          backupMatches = true;
        } catch {
          backupMatches = false;
        } finally {
          await bakConn.close();
        }
      }

      if (mainValid.valid && backupMatches) {
        await keyManager.commitActiveKeyVersion(targetVer);
        await fsOps.deleteDbAndSidecars(encTmp);
        await fsOps.deleteDbAndSidecars(plainBak);
      } else {
        // Restore verified plaintext backup cleanly so migration restarts without losing records.
        await fsOps.deleteDbAndSidecars(dbName);
        await fsOps.copyDbFile(plainBak, dbName);
        await fsOps.deleteDbAndSidecars(plainBak);
        await fsOps.deleteDbAndSidecars(encTmp);
        if (meta && meta.state === 'MIGRATING_PLAINTEXT') {
          await keyManager.rollbackPendingTransition(0);
        }
      }
    }
  }

  if (await fsOps.dbExists(rotBak)) {
    const activeVer = meta?.activeVersion ?? 0;
    const pendingVer = meta?.pendingVersion ?? null;
    const activeKey = activeVer >= 1 ? await keyManager.getKeyForVersion(activeVer) : null;
    const pendingKey = pendingVer && pendingVer >= 1 ? await keyManager.getKeyForVersion(pendingVer) : null;

    const mainExists = await fsOps.dbExists(dbName);
    if (!mainExists) {
      await fsOps.deleteSidecarsOnly(dbName);
      await fsOps.copyDbFile(rotBak, dbName);
      await fsOps.deleteDbAndSidecars(rotBak);
      await fsOps.deleteDbAndSidecars(rotTmp);
      if (activeVer >= 1) {
        await keyManager.rollbackPendingTransition(activeVer);
      }
    } else if (pendingKey) {
      const mainPendingCheck = await tryVerifyEncryptedFileWithKey(opener, fsOps, dbName, pendingKey);
      const bakActiveCheck = activeKey
        ? await tryVerifyEncryptedFileWithKey(opener, fsOps, rotBak, activeKey)
        : { valid: false };

      if (
        mainPendingCheck.valid &&
        mainPendingCheck.snapshot &&
        bakActiveCheck.valid &&
        bakActiveCheck.snapshot
      ) {
        assertSnapshotsMatch(bakActiveCheck.snapshot, mainPendingCheck.snapshot, 'rot_bak_recovery');
        await keyManager.commitActiveKeyVersion(pendingVer!);
        await fsOps.deleteDbAndSidecars(rotTmp);
        await fsOps.deleteDbAndSidecars(rotBak);
      } else {
        await fsOps.deleteDbAndSidecars(dbName);
        await fsOps.copyDbFile(rotBak, dbName);
        await fsOps.deleteDbAndSidecars(rotBak);
        await fsOps.deleteDbAndSidecars(rotTmp);
        if (activeVer >= 1) {
          await keyManager.rollbackPendingTransition(activeVer);
        }
      }
    } else if (activeKey) {
      const mainActiveCheck = await tryVerifyEncryptedFileWithKey(opener, fsOps, dbName, activeKey);
      if (!mainActiveCheck.valid) {
        await fsOps.deleteDbAndSidecars(dbName);
        await fsOps.copyDbFile(rotBak, dbName);
      }
      await fsOps.deleteDbAndSidecars(rotBak);
      await fsOps.deleteDbAndSidecars(rotTmp);
      await keyManager.rollbackPendingTransition(activeVer);
    }
  }

  if (await fsOps.dbExists(encTmp)) {
    await fsOps.deleteDbAndSidecars(encTmp);
  }
  if (await fsOps.dbExists(rotTmp)) {
    await fsOps.deleteDbAndSidecars(rotTmp);
  }
}

async function migratePlaintextDatabaseToSqlcipher(
  dbName: string,
  keyManager: NativeSqlcipherKeyManager,
  fsOps: NativeOfflineFileSystemOps,
  opener: NativeRawSqliteOpener,
  entropyHex?: string
): Promise<{
  activeKeyVersion: number;
  hexKey: string;
  migratedSnapshot: MigrationVerificationSnapshot;
}> {
  const plainBak = plainBakName(dbName);
  const encTmp = encTmpName(dbName);

  // 1. Flush plaintext WAL & capture exact pre-migration inventory
  let snapshot: MigrationVerificationSnapshot;
  const plainConn = await opener.openRawDatabase(dbName);
  try {
    const plainCheck = await plainConn.getFirst<{ integrity_check?: string }>(
      'PRAGMA integrity_check;'
    );
    if (!plainCheck || String(plainCheck.integrity_check).toLowerCase() !== 'ok') {
      throw new Error('PLAINTEXT_SOURCE_DB_CORRUPTED: Integrity check failed before migration');
    }
    try {
      await plainConn.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Journal mode might already be DELETE
    }
    snapshot = await captureDbSnapshot(plainConn);
  } finally {
    await plainConn.close();
  }

  await fsOps.deleteSidecarsOnly(dbName);
  await fsOps.deleteDbAndSidecars(encTmp);

  // 2. Preserve original plaintext backup BEFORE generating encrypted target
  await fsOps.copyDbFile(dbName, plainBak);

  // 3. Stage key v1 safely in SecureStore
  const staged = await keyManager.prepareTargetKeyVersion(
    1,
    'MIGRATING_PLAINTEXT',
    0,
    entropyHex
  );
  const keyLiteral = formatSqlcipherRawHexKeyLiteral(staged.hexKey);
  const tmpFilePath = escapeSqlStringPath(fsOps.getDbFilePath(encTmp));

  // 4. Export plaintext -> temporary encrypted SQLCipher database
  const exportConn = await opener.openRawDatabase(dbName);
  try {
    await exportConn.exec(`ATTACH DATABASE '${tmpFilePath}' AS encrypted KEY ${keyLiteral};`);
    await exportConn.getAll("SELECT sqlcipher_export('encrypted');");
    if (snapshot.userVersion > 0) {
      await exportConn.exec(`PRAGMA encrypted.user_version = ${Math.floor(snapshot.userVersion)};`);
    }
    await exportConn.exec('DETACH DATABASE encrypted;');
  } finally {
    await exportConn.close();
  }

  // 5. Verify temporary encrypted database thoroughly BEFORE swapping over original
  if (!(await fsOps.dbExists(encTmp))) {
    throw new Error('MIGRATION_TEMP_DB_MISSING: Encrypted export file was not created');
  }
  const tmpHeader = await fsOps.readHeaderHex(encTmp, 16);
  if (tmpHeader.toLowerCase() === SQLITE_PLAINTEXT_HEADER_HEX) {
    await fsOps.deleteDbAndSidecars(encTmp);
    throw new Error(
      'MIGRATION_CIPHERTEXT_CHECK_FAILED: Exported database still exposes plaintext SQLite header'
    );
  }

  const tmpVerifyConn = await opener.openRawDatabase(encTmp);
  let encSnapshot: MigrationVerificationSnapshot;
  try {
    encSnapshot = await verifyEncryptedConnection(tmpVerifyConn, staged.hexKey);
  } finally {
    await tmpVerifyConn.close();
  }
  assertSnapshotsMatch(snapshot, encSnapshot, 'enc_tmp_verify');

  // 6. Atomically replace original plaintext DB with verified encrypted DB
  await fsOps.deleteSidecarsOnly(dbName);
  await fsOps.moveDbFile(encTmp, dbName);

  // 7. Reopen final database path and confirm key, integrity, and records BEFORE deleting backup
  const finalConn = await opener.openRawDatabase(dbName);
  let finalSnapshot: MigrationVerificationSnapshot;
  try {
    finalSnapshot = await verifyEncryptedConnection(finalConn, staged.hexKey);
  } catch (err) {
    await finalConn.close();
    // Rollback to recoverable backup on swap failure
    await fsOps.deleteDbAndSidecars(dbName);
    await fsOps.copyDbFile(plainBak, dbName);
    await keyManager.rollbackPendingTransition(0);
    throw err;
  }
  await finalConn.close();
  assertSnapshotsMatch(snapshot, finalSnapshot, 'final_encrypted_verify');

  await keyManager.commitActiveKeyVersion(staged.version);
  await fsOps.deleteDbAndSidecars(plainBak);

  return {
    activeKeyVersion: staged.version,
    hexKey: staged.hexKey,
    migratedSnapshot: finalSnapshot,
  };
}

export async function prepareAndVerifySqlcipherDatabase(
  dbName: string,
  keyManager: NativeSqlcipherKeyManager,
  fsOps: NativeOfflineFileSystemOps,
  opener: NativeRawSqliteOpener
): Promise<PreparedSqlcipherDatabaseResult> {
  const probe = await probeSqlcipherEngine(opener);
  await recoverInterruptedStateIfPresent(dbName, keyManager, fsOps, opener);

  const meta = await keyManager.readMetadata();
  const exists = await fsOps.dbExists(dbName);

  if (!exists) {
    const initial = await keyManager.ensureInitialKey(probe.entropyHex);
    const conn = await opener.openRawDatabase(dbName);
    try {
      await conn.exec(`PRAGMA key = ${formatSqlcipherRawHexKeyLiteral(initial.hexKey)};`);
      await conn.exec('PRAGMA foreign_keys = ON;');
      const integrity = await conn.getFirst<{ integrity_check?: string }>('PRAGMA integrity_check;');
      if (!integrity || String(integrity.integrity_check).toLowerCase() !== 'ok') {
        throw new Error('OFFLINE_DB_INITIAL_INTEGRITY_FAILED');
      }
    } finally {
      await conn.close();
    }
    return {
      activeKeyVersion: initial.version,
      hexKey: initial.hexKey,
      sqlcipherVersion: probe.sqlcipherVersion,
      verifiedAt: new Date().toISOString(),
      migratedFromPlaintext: false,
    };
  }

  const headerHex = await fsOps.readHeaderHex(dbName, 16);
  const isPlaintext = headerHex.toLowerCase() === SQLITE_PLAINTEXT_HEADER_HEX;

  if (isPlaintext) {
    if (meta && meta.activeVersion >= 1) {
      throw new Error(
        'OFFLINE_DB_UNEXPECTED_PLAINTEXT: Found unencrypted database header while active SQLCipher key metadata already exists'
      );
    }
    const migrated = await migratePlaintextDatabaseToSqlcipher(
      dbName,
      keyManager,
      fsOps,
      opener,
      probe.entropyHex
    );
    return {
      activeKeyVersion: migrated.activeKeyVersion,
      hexKey: migrated.hexKey,
      sqlcipherVersion: probe.sqlcipherVersion,
      verifiedAt: new Date().toISOString(),
      migratedFromPlaintext: true,
      migratedSnapshot: migrated.migratedSnapshot,
    };
  }

  // Non-plaintext file on disk -> fail closed if key is missing or fails SQLCipher HMAC verification.
  if (!meta || meta.activeVersion < 1) {
    throw new Error(
      'OFFLINE_DB_KEY_MISSING: Database exists without plaintext SQLite header and encryption key metadata is absent'
    );
  }
  const activeHexKey = await keyManager.getKeyForVersion(meta.activeVersion);
  if (!activeHexKey) {
    throw new Error(
      `OFFLINE_DB_KEY_MISSING: Encryption key v${meta.activeVersion} is missing from secure storage`
    );
  }

  const conn = await opener.openRawDatabase(dbName);
  try {
    await verifyEncryptedConnection(conn, activeHexKey);
  } catch (err) {
    throw new Error(
      `OFFLINE_DB_AUTH_OR_CORRUPTION_FAILED: Unable to decrypt or verify database integrity (${err instanceof Error ? err.message : 'verification failed'})`
    );
  } finally {
    await conn.close();
  }

  return {
    activeKeyVersion: meta.activeVersion,
    hexKey: activeHexKey,
    sqlcipherVersion: probe.sqlcipherVersion,
    verifiedAt: new Date().toISOString(),
    migratedFromPlaintext: false,
  };
}

export async function rotateSqlcipherDatabaseKey(
  dbName: string,
  keyManager: NativeSqlcipherKeyManager,
  fsOps: NativeOfflineFileSystemOps,
  opener: NativeRawSqliteOpener,
  currentVersion: number,
  currentHexKey: string
): Promise<RotatedSqlcipherKeyResult> {
  const validatedCurrentKey = assertValidHex256Key(currentHexKey);
  const probe = await probeSqlcipherEngine(opener);
  const rotBak = rotBakName(dbName);
  const rotTmp = rotTmpName(dbName);

  const nextVersion = currentVersion + 1;
  const staged = await keyManager.prepareTargetKeyVersion(
    nextVersion,
    'ROTATING',
    currentVersion,
    probe.entropyHex
  );

  // 1. Open active database with current verified key, checkpoint WAL, capture full inventory
  let beforeSnapshot: MigrationVerificationSnapshot;
  const srcConn = await opener.openRawDatabase(dbName);
  try {
    beforeSnapshot = await verifyEncryptedConnection(srcConn, validatedCurrentKey);
    try {
      await srcConn.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore if journal mode is not WAL
    }
  } finally {
    await srcConn.close();
  }

  await fsOps.deleteSidecarsOnly(dbName);
  await fsOps.deleteDbAndSidecars(rotTmp);
  await fsOps.deleteDbAndSidecars(rotBak);
  await fsOps.copyDbFile(dbName, rotBak);

  const nextLiteral = formatSqlcipherRawHexKeyLiteral(staged.hexKey);
  const tmpPath = escapeSqlStringPath(fsOps.getDbFilePath(rotTmp));

  // 2. Re-encrypt to temporary database with new key
  const exportConn = await opener.openRawDatabase(dbName);
  try {
    await exportConn.exec(`PRAGMA key = ${formatSqlcipherRawHexKeyLiteral(validatedCurrentKey)};`);
    await exportConn.exec(`ATTACH DATABASE '${tmpPath}' AS rotated KEY ${nextLiteral};`);
    await exportConn.getAll("SELECT sqlcipher_export('rotated');");
    if (beforeSnapshot.userVersion > 0) {
      await exportConn.exec(
        `PRAGMA rotated.user_version = ${Math.floor(beforeSnapshot.userVersion)};`
      );
    }
    await exportConn.exec('DETACH DATABASE rotated;');
  } finally {
    await exportConn.close();
  }

  // 3. Verify rotated temp DB independently BEFORE replacing active DB
  const tmpHeader = await fsOps.readHeaderHex(rotTmp, 16);
  if (tmpHeader.toLowerCase() === SQLITE_PLAINTEXT_HEADER_HEX) {
    await fsOps.deleteDbAndSidecars(rotTmp);
    await fsOps.deleteDbAndSidecars(rotBak);
    await keyManager.rollbackPendingTransition(currentVersion);
    throw new Error('ROTATION_CIPHERTEXT_CHECK_FAILED: Rotated database exposed plaintext header');
  }

  const tmpVerify = await opener.openRawDatabase(rotTmp);
  let tmpSnapshot: MigrationVerificationSnapshot;
  try {
    tmpSnapshot = await verifyEncryptedConnection(tmpVerify, staged.hexKey);
  } catch (err) {
    await tmpVerify.close();
    await fsOps.deleteDbAndSidecars(rotTmp);
    await fsOps.deleteDbAndSidecars(rotBak);
    await keyManager.rollbackPendingTransition(currentVersion);
    throw err;
  }
  await tmpVerify.close();
  assertSnapshotsMatch(beforeSnapshot, tmpSnapshot, 'rot_tmp_verify');

  // Confirm old key cannot read the new rotated DB
  const oldKeyRejectCheck = await tryVerifyEncryptedFileWithKey(
    opener,
    fsOps,
    rotTmp,
    validatedCurrentKey
  );
  if (oldKeyRejectCheck.valid) {
    await fsOps.deleteDbAndSidecars(rotTmp);
    await fsOps.deleteDbAndSidecars(rotBak);
    await keyManager.rollbackPendingTransition(currentVersion);
    throw new Error('ROTATION_KEY_ISOLATION_FAILED: Old key still decrypts rotated database');
  }

  // 4. Swap rotated DB into active location
  await fsOps.deleteSidecarsOnly(dbName);
  await fsOps.moveDbFile(rotTmp, dbName);

  const finalVerify = await opener.openRawDatabase(dbName);
  let finalSnapshot: MigrationVerificationSnapshot;
  try {
    finalSnapshot = await verifyEncryptedConnection(finalVerify, staged.hexKey);
  } catch (err) {
    await finalVerify.close();
    await fsOps.deleteDbAndSidecars(dbName);
    await fsOps.copyDbFile(rotBak, dbName);
    await keyManager.rollbackPendingTransition(currentVersion);
    throw err;
  }
  await finalVerify.close();
  assertSnapshotsMatch(beforeSnapshot, finalSnapshot, 'rot_final_verify');

  await keyManager.commitActiveKeyVersion(staged.version);
  await fsOps.deleteDbAndSidecars(rotBak);

  return {
    previousKeyVersion: currentVersion,
    activeKeyVersion: staged.version,
    newHexKey: staged.hexKey,
    sqlcipherVersion: probe.sqlcipherVersion,
    verifiedAt: new Date().toISOString(),
    snapshot: finalSnapshot,
  };
}

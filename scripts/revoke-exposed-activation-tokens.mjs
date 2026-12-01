#!/usr/bin/env node
/**
 * DFarm Security Remediation Tool (DF-003):
 * Masked Dry-Run & Transactional Revocation for Exposed Historical Dairy Activation Token(s)
 *
 * Security Invariants:
 *   - NEVER accepts, logs, stores, or transmits raw activation tokens.
 *   - Operates strictly on SHA-256 hex fingerprints matching `dairy_admin_invitations.token_hash`.
 *   - Defaults to `--dry-run` (read-only masked inventory).
 *   - `--execute` runs inside a single PostgreSQL transaction (`BEGIN` ... `COMMIT`),
 *     updating ONLY matching active (`PENDING`, `DELIVERED`) rows for the targeted hashes,
 *     preserving full audit columns (`revoked_at`, `revoked_reason`, `consumed_at`),
 *     and never mutating unrelated dairies or tokens.
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." node scripts/revoke-exposed-activation-tokens.mjs --dry-run
 *   DATABASE_URL="postgresql://..." node scripts/revoke-exposed-activation-tokens.mjs --execute
 */

import pg from 'pg';

const { Client } = pg;

// Target SHA-256 hex fingerprint(s) computed in-memory from historical DF-SAN-2813 exposure (commit 74f2596c).
// Raw token is intentionally NEVER stored here.
export const TARGET_TOKEN_SHA256_HASHES = [
  'c1fef8d79442d5b18d9398e364eb700cc999a6610ffe6932c6aa45ec361c8a16',
];

const REVOCATION_REASON =
  'DF-003 security remediation: revoked historical DF-SAN-2813 activation token exposed in Git history';

function maskFingerprint(hash) {
  if (!hash || hash.length < 16) return '***';
  return `${hash.slice(0, 12)}...${hash.slice(-8)}`;
}

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return '***@***.***';
  const [name, domain] = email.split('@');
  if (!name || !domain) return '***@***.***';
  const masked = name.length <= 2 ? `${name[0]}*` : `${name[0]}***${name[name.length - 1]}`;
  return `${masked}@${domain}`;
}

function classifyInvitationState(row, nowMs = Date.now()) {
  if (row.status === 'REVOKED') return 'ALREADY_REVOKED';
  if (row.status === 'CONSUMED') return 'ALREADY_CONSUMED';
  const expMs = row.expires_at ? new Date(row.expires_at).getTime() : NaN;
  if (row.status === 'EXPIRED' || (Number.isFinite(expMs) && nowMs > expMs)) {
    return 'EXPIRED';
  }
  if (row.status === 'PENDING' || row.status === 'DELIVERED') {
    return 'ACTIVE';
  }
  return `OTHER_${row.status}`;
}

export async function inspectAndRevokeExposedTokens({
  connectionString,
  execute = false,
  targetHashes = TARGET_TOKEN_SHA256_HASHES,
  sslMode,
}) {
  if (!connectionString) {
    throw new Error('DATABASE_URL or DIRECT_URL must be set in environment to inspect/revoke tokens.');
  }
  for (const h of targetHashes) {
    if (!/^[0-9a-f]{64}$/i.test(h)) {
      throw new Error(`Invalid SHA-256 fingerprint format: ${maskFingerprint(h)}`);
    }
  }
  const normalizedHashes = targetHashes.map((h) => h.toLowerCase());

  const useSsl =
    sslMode === 'require' ||
    connectionString.includes('sslmode=require') ||
    connectionString.includes('supabase.co');

  const client = new Client({
    connectionString,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  await client.connect();
  try {
    const schemaCheck = await client.query(`
      SELECT to_regclass('public.dairy_admin_invitations') AS tbl;
    `);
    if (!schemaCheck.rows[0]?.tbl) {
      throw new Error('Table public.dairy_admin_invitations does not exist on target database.');
    }

    const totalRes = await client.query(`SELECT COUNT(*)::int AS total FROM dairy_admin_invitations;`);
    const totalInvitations = Number(totalRes.rows[0]?.total || 0);

    const matchQuery = `
      SELECT
        i.id,
        i.dairy_id,
        o.code AS dairy_code,
        o.name AS dairy_name,
        i.admin_id,
        i.email,
        i.token_hash,
        i.status,
        i.delivery_status,
        i.created_at,
        i.expires_at,
        i.consumed_at,
        i.revoked_at,
        i.revoked_reason
      FROM dairy_admin_invitations i
      LEFT JOIN organizations o ON o.id = i.dairy_id
      WHERE LOWER(i.token_hash) = ANY($1::text[])
      ORDER BY i.created_at DESC;
    `;

    const beforeRes = await client.query(matchQuery, [normalizedHashes]);
    const nowMs = Date.now();
    const dryRunInventory = beforeRes.rows.map((r) => ({
      invitationId: r.id,
      dairyId: r.dairy_id,
      dairyCode: r.dairy_code || 'UNKNOWN',
      adminId: r.admin_id,
      maskedEmail: maskEmail(r.email),
      tokenFingerprint: maskFingerprint(r.token_hash),
      dbStatus: r.status,
      effectiveState: classifyInvitationState(r, nowMs),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
      consumedAt: r.consumed_at ? new Date(r.consumed_at).toISOString() : null,
      revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
      revokedReason: r.revoked_reason || null,
    }));

    const activeIds = dryRunInventory
      .filter((r) => r.dbStatus === 'PENDING' || r.dbStatus === 'DELIVERED')
      .map((r) => r.invitationId);

    if (!execute) {
      return {
        mode: 'DRY_RUN',
        totalInvitationsInDb: totalInvitations,
        targetedFingerprints: normalizedHashes.map(maskFingerprint),
        matchedCount: dryRunInventory.length,
        activeCount: activeIds.length,
        inventory: dryRunInventory,
        revokedCount: 0,
      };
    }

    let revokedIds = [];
    await client.query('BEGIN');
    try {
      if (activeIds.length > 0) {
        const updRes = await client.query(
          `UPDATE dairy_admin_invitations
           SET
             status = 'REVOKED',
             revoked_at = COALESCE(revoked_at, NOW()),
             revoked_reason = COALESCE(NULLIF(revoked_reason, ''), $2)
           WHERE id = ANY($1::uuid[])
             AND LOWER(token_hash) = ANY($3::text[])
             AND status IN ('PENDING', 'DELIVERED')
           RETURNING id, dairy_id, token_hash, status, revoked_at;`,
          [activeIds, REVOCATION_REASON, normalizedHashes]
        );
        revokedIds = updRes.rows.map((r) => r.id);
      }

      // Verify zero active matching records remain inside the transaction
      const postCheck = await client.query(
        `SELECT COUNT(*)::int AS remaining_active
         FROM dairy_admin_invitations
         WHERE LOWER(token_hash) = ANY($1::text[])
           AND status IN ('PENDING', 'DELIVERED');`,
        [normalizedHashes]
      );
      if (Number(postCheck.rows[0]?.remaining_active || 0) !== 0) {
        throw new Error('Post-update invariant failed: matching active invitation records remain.');
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    }

    const afterRes = await client.query(matchQuery, [normalizedHashes]);
    const postInventory = afterRes.rows.map((r) => ({
      invitationId: r.id,
      dairyId: r.dairy_id,
      dairyCode: r.dairy_code || 'UNKNOWN',
      maskedEmail: maskEmail(r.email),
      tokenFingerprint: maskFingerprint(r.token_hash),
      dbStatus: r.status,
      effectiveState: classifyInvitationState(r, Date.now()),
      revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
      revokedReason: r.revoked_reason || null,
    }));

    return {
      mode: 'EXECUTE',
      totalInvitationsInDb: totalInvitations,
      targetedFingerprints: normalizedHashes.map(maskFingerprint),
      matchedCount: dryRunInventory.length,
      activeBeforeCount: activeIds.length,
      revokedCount: revokedIds.length,
      revokedInvitationIds: revokedIds,
      postInventory,
    };
  } finally {
    await client.end().catch(() => {});
  }
}

async function cli() {
  const args = new Set(process.argv.slice(2));
  const execute = args.has('--execute');
  const dryRun = args.has('--dry-run') || !execute;
  const connectionString = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();

  if (!connectionString) {
    console.error(
      JSON.stringify(
        {
          success: false,
          error: 'MISSING_DATABASE_CONNECTION',
          message:
            'No DIRECT_URL or DATABASE_URL environment variable is set. Export a valid PostgreSQL connection string in your secure operator shell before running.',
          mode: execute ? 'EXECUTE' : 'DRY_RUN',
        },
        null,
        2
      )
    );
    process.exit(2);
  }

  const result = await inspectAndRevokeExposedTokens({
    connectionString,
    execute: !dryRun && execute,
    sslMode: process.env.DATABASE_TLS_MODE,
  });
  console.log(JSON.stringify({ success: true, ...result }, null, 2));
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('revoke-exposed-activation-tokens.mjs')) {
  cli().catch((err) => {
    console.error(JSON.stringify({ success: false, error: err.message }, null, 2));
    process.exit(1);
  });
}

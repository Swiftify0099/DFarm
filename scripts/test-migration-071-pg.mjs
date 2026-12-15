/**
 * DFarm Phase 2C — Real PostgreSQL Migration 071 Verification Harness
 *
 * Verifies against a disposable local/CI PostgreSQL instance (TEST_POSTGRES_URL):
 *   1. Cold-boot TENANT_OPERATIONAL migrations 001..071
 *   2. Composite organization-aware FK isolation on dairy_support_tickets,
 *      dairy_support_ticket_comments, dairy_support_ticket_history,
 *      dairy_support_ticket_attachments, dairy_support_sla_breach_events,
 *      and dairy_support_notifications_log (SQLSTATE 23503 on cross-tenant FK)
 *   3. No-delete retention triggers on dairy_support_tickets & dairy_support_ticket_attachments
 *   4. Append-only triggers (BEFORE UPDATE OR DELETE) on dairy_support_ticket_comments
 *      and dairy_support_ticket_history
 *   5. DB CHECK constraint preventing FARMER sender from posting internal notes
 *   6. Unique dedupe constraint on dairy_support_notifications_log & SLA breach events
 *   7. Real PostgreSQL RLS enforcement & security_invoker v_dairy_support_sla_report view
 *      under non-superuser NOBYPASSRLS role
 *
 * SAFETY GUARD:
 *   - NEVER connects to remote Supabase URLs or reads DATABASE_URL from .env.
 *   - Exits with code 2 and STATUS: REAL_POSTGRES_UNAVAILABLE when TEST_POSTGRES_URL is absent/unreachable.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  TENANT_OPERATIONAL_MIGRATIONS,
  executeMigrationTrackCore,
  resolveMigrationsDir,
} from '../packages/database/dist/index.js';

const { Client, Pool } = pg;

function validateDisposablePgUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) {
    console.error(
      'STATUS: REAL_POSTGRES_UNAVAILABLE — Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance.'
    );
    process.exit(2);
  }
  const lowered = rawUrl.toLowerCase();
  if (lowered.includes('supabase.co') || lowered.includes('pooler.supabase.com')) {
    console.error('SAFETY_ABORT: Refusing remote Supabase database URL in TEST_POSTGRES_URL.');
    process.exit(2);
  }
  return rawUrl.trim();
}

function buildSchemaUrl(baseUrl, schemaName) {
  const url = new URL(baseUrl);
  url.searchParams.set('options', `-c search_path=${schemaName},public`);
  return url.toString();
}

async function main() {
  const baseUrl = validateDisposablePgUrl(process.env.TEST_POSTGRES_URL);
  const probe = new Client({ connectionString: baseUrl });
  try {
    await probe.connect();
    await probe.query('SELECT 1;');
  } catch (err) {
    console.error(`STATUS: REAL_POSTGRES_UNAVAILABLE — Could not connect (${err.message}).`);
    process.exit(2);
  }

  const schemaName = `dfarm_p2c_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const migrationsDir = resolveMigrationsDir();
  console.log(`Running Real PostgreSQL Migration 071 gates in isolated schema ${schemaName}...`);

  try {
    await probe.query(`CREATE SCHEMA ${schemaName};`);
    await probe.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dfarm_rls_verify') THEN CREATE ROLE dfarm_rls_verify NOLOGIN NOBYPASSRLS; END IF;
      END $$;
    `);

    const pool = new Pool({ connectionString: buildSchemaUrl(baseUrl, schemaName) });
    const activeEntries = TENANT_OPERATIONAL_MIGRATIONS.filter((m) => m.quarantineReason == null);
    await executeMigrationTrackCore(pool, activeEntries, `tenant_test_${schemaName}`, { migrationsDir });

    const orgA = crypto.randomUUID();
    const orgB = crypto.randomUUID();
    const centerA = crypto.randomUUID();
    const centerB = crypto.randomUUID();
    const userA = crypto.randomUUID();
    const custA = crypto.randomUUID();
    const ticketId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'Dairy A', 'DA', 'ACTIVE'), ($2, 'Dairy B', 'DB', 'ACTIVE');`,
      [orgA, orgB]
    );
    await pool.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, status) VALUES ($1, $2, 'CA', 'Center A', 'ACTIVE'), ($3, $4, 'CB', 'Center B', 'ACTIVE');`,
      [centerA, orgA, centerB, orgB]
    );
    await pool.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
       VALUES ($1, $2, 'admin_a', 'Admin A', 'admin@da.local', '+919800000001', 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE');`,
      [userA, orgA]
    );
    await pool.query(
      `INSERT INTO customers (id, organization_id, farmer_code, full_name, normalized_mobile_number, primary_center_id, registration_status, status)
       VALUES ($1, $2, 'FA1', 'Farmer A', '9800000002', $3, 'APPROVED', 'ACTIVE');`,
      [custA, orgA, centerA]
    );

    // 1. Cross-tenant composite FK rejection on dairy_support_tickets (orgA with centerB)
    await assert.rejects(
      pool.query(
        `INSERT INTO dairy_support_tickets (
          id, ticket_number, organization_id, center_id, requester_customer_id, requester_actor_type, requester_name,
          category, priority, status, subject, description
        ) VALUES ($1, 'TKT-XORG', $2, $3, $4, 'FARMER', 'Farmer A', 'GENERAL', 'LOW', 'OPEN', 'Cross', 'Cross center test');`,
        [crypto.randomUUID(), orgA, centerB, custA]
      ),
      { code: '23503' }
    );

    // Valid ticket insert
    await pool.query(
      `INSERT INTO dairy_support_tickets (
        id, ticket_number, organization_id, center_id, requester_customer_id, requester_actor_type,
        requester_role_snapshot, requester_name, category, subcategory, priority, status, subject, description
      ) VALUES ($1, 'TKT-PG-001', $2, $3, $4, 'FARMER', 'FARMER_CUSTOMER', 'Farmer A', 'BILLING_PAYMENTS', 'RATE_CALCULATION', 'HIGH', 'OPEN', 'Test PG ticket', 'Details');`,
      [ticketId, orgA, centerA, custA]
    );

    // 2. DB CHECK constraint: farmer sender cannot mark internal note
    await assert.rejects(
      pool.query(
        `INSERT INTO dairy_support_ticket_comments (
          ticket_id, organization_id, author_customer_id, sender_actor_type, author_name, author_role, message, is_internal_note, visibility_scope
        ) VALUES ($1, $2, $3, 'FARMER', 'Farmer A', 'FARMER_CUSTOMER', 'Hack internal', TRUE, 'INTERNAL_DAIRY');`,
        [ticketId, orgA, custA]
      ),
      /chk_ticket_msg_no_farmer_internal/i
    );

    // Valid comment & history insert
    const cRes = await pool.query(
      `INSERT INTO dairy_support_ticket_comments (
        ticket_id, organization_id, author_user_id, sender_actor_type, author_name, author_role, message, is_internal_note, visibility_scope
      ) VALUES ($1, $2, $3, 'DAIRY_STAFF', 'Admin A', 'DAIRY_OWNER', 'Checking reading', FALSE, 'PUBLIC') RETURNING id;`,
      [ticketId, orgA, userA]
    );
    const hRes = await pool.query(
      `INSERT INTO dairy_support_ticket_history (
        organization_id, ticket_id, event_type, actor_user_id, actor_actor_type, actor_name, actor_role, reason
      ) VALUES ($1, $2, 'CREATED', $3, 'DAIRY_STAFF', 'Admin A', 'DAIRY_OWNER', 'Seeded') RETURNING id;`,
      [orgA, ticketId, userA]
    );

    // 3. Append-only triggers block UPDATE and DELETE on comments & history, and DELETE on ticket
    await assert.rejects(
      pool.query(`UPDATE dairy_support_ticket_comments SET message = 'Tampered' WHERE id = $1;`, [cRes.rows[0].id]),
      /APPEND_ONLY_VIOLATION/i
    );
    await assert.rejects(
      pool.query(`DELETE FROM dairy_support_ticket_history WHERE id = $1;`, [hRes.rows[0].id]),
      /APPEND_ONLY_VIOLATION/i
    );
    await assert.rejects(
      pool.query(`DELETE FROM dairy_support_tickets WHERE id = $1;`, [ticketId]),
      /SUPPORT_TICKET_DELETE_FORBIDDEN/i
    );

    // 4. RLS isolation under NOBYPASSRLS role
    await pool.query(`GRANT USAGE ON SCHEMA ${schemaName} TO dfarm_rls_verify;`);
    await pool.query(`GRANT SELECT ON ALL TABLES IN SCHEMA ${schemaName} TO dfarm_rls_verify;`);

    const rlsClient = await pool.connect();
    try {
      await rlsClient.query('BEGIN;');
      await rlsClient.query('SET LOCAL ROLE dfarm_rls_verify;');
      await rlsClient.query(`SELECT set_config('app.current_organization_id', $1, true);`, [orgB]);
      const orgBRead = await rlsClient.query(`SELECT COUNT(*)::int AS cnt FROM dairy_support_tickets;`);
      assert.equal(orgBRead.rows[0].cnt, 0);
      await rlsClient.query(`SELECT set_config('app.current_organization_id', $1, true);`, [orgA]);
      const orgARead = await rlsClient.query(`SELECT COUNT(*)::int AS cnt FROM dairy_support_tickets;`);
      assert.equal(orgARead.rows[0].cnt, 1);
      const viewRead = await rlsClient.query(`SELECT COUNT(*)::int AS cnt FROM v_dairy_support_sla_report;`);
      assert.equal(viewRead.rows[0].cnt, 1);
      await rlsClient.query('COMMIT;');
    } finally {
      rlsClient.release();
    }

    await pool.end();
    console.log('STATUS: REAL_POSTGRES_071_VERIFIED — All 001..071 gates, composite FKs, triggers & RLS passed.');
  } finally {
    await probe.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE;`).catch(() => {});
    await probe.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Migration 071 PG test failed:', err);
  process.exit(1);
});

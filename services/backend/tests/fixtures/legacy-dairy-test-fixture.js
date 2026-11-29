import { db } from '../../dist/infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../dist/infrastructure/database/TenantDatabaseManager.js';

export const FIXTURE_DAIRY_ID = '38918630-4fee-4cec-96ea-a3a899aae7bc';
export const FIXTURE_CENTER_ID = '38918630-4fee-4cec-96ea-a3a899aae701';
export const FIXTURE_ADMIN_ID = '37b8de06-0023-4935-b1bb-3d7152065e6e';
export const FIXTURE_ADMIN_PHONE = '+919834388787';

/**
 * Isolated test-only fixture seeder for tests verifying legacy test IDs.
 * Strictly forbidden in production code.
 */
export async function seedLegacyDairyTestFixture() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test fixtures cannot be seeded in production');
  }

  await db.query(
    `INSERT INTO organizations (id, name, code, status, business_phone, business_email, address_line1, district, state, postal_code)
     VALUES ($1, 'Test Dairy Fixture', 'DF-SAN-2395', 'ACTIVE', '9834388787', 'fixture.admin@example.test', 'Test Road', 'Sangli', 'Maharashtra', '416417')
     ON CONFLICT (id) DO NOTHING;`,
    [FIXTURE_DAIRY_ID]
  );

  await db.query(
    `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
     VALUES ($1, $2, 'C-01', 'Fixture Main Center', 'Main Road', 'Fixture Village', 'Sangli', 'Maharashtra', '416417', $3, 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [FIXTURE_CENTER_ID, FIXTURE_DAIRY_ID, FIXTURE_ADMIN_PHONE]
  );

  await db.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, activated_at)
     VALUES ($1, $2, 'fixture_admin_9834388787', 'Fixture Admin', 'fixture.admin@example.test', $3, $3, $3, 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE', NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [FIXTURE_ADMIN_ID, FIXTURE_DAIRY_ID, FIXTURE_ADMIN_PHONE]
  );

  await db.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
     VALUES ('38918630-4fee-4cec-96ea-a3a899aae702', $1, $2, TRUE)
     ON CONFLICT DO NOTHING;`,
    [FIXTURE_ADMIN_ID, FIXTURE_CENTER_ID]
  );

  const tenantDb = await tenantDbManager.getStrictTenantDb(FIXTURE_DAIRY_ID);
  await tenantDb.query(
    `INSERT INTO organizations (id, name, code, status)
     VALUES ($1, 'Test Dairy Fixture', 'DF-SAN-2395', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [FIXTURE_DAIRY_ID]
  );
  await tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status)
     VALUES ($1, $2, 'fixture_admin_9834388787', 'Fixture Admin', 'fixture.admin@example.test', $3, 'DAIRY_ADMIN', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [FIXTURE_ADMIN_ID, FIXTURE_DAIRY_ID, FIXTURE_ADMIN_PHONE]
  );
}

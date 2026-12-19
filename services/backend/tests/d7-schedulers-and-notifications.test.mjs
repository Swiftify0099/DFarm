import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NotificationChannel, NotificationEventType, NotificationStatus } from '@dfarm/shared-types';
import { seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';

const { db: controlPool } = await import('../dist/infrastructure/database/PostgresPool.js');
const { accountDeletionService } = await import(
  '../dist/application/services/AccountDeletionService.js'
);
const { platformSchedulerCoordinator } = await import(
  '../dist/application/services/PlatformSchedulerCoordinator.js'
);
const { NotificationService } = await import(
  '../dist/modules/notifications/services/notification.service.js'
);
const { NotificationProviderFactory } = await import(
  '../dist/modules/notifications/providers/provider.factory.js'
);

describe('D7 — Automated Overdue Account Deletion, Notification Delivery & Dairy Operations Schedulers', () => {
  let tenant;
  let farmer;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ dairyCode: 'D7_OPS', dairyName: 'D7 Scheduler Dairy' });
    farmer = await seedApprovedFarmer(tenant, {
      fullName: 'Scheduler Farmer',
      farmerCode: 'D7F-01',
      mobileNumber: '+919823000111',
    });
  });

  it('D7.1: escalates overdue account deletion requests idempotently under concurrent scheduler runs without touching future or completed requests', async () => {
    const overdueId = crypto.randomUUID();
    const futureId = crypto.randomUUID();
    const completedId = crypto.randomUUID();

    const pastIso = new Date(Date.now() - 48 * 3600_000).toISOString();
    const futureIso = new Date(Date.now() + 72 * 3600_000).toISOString();

    await controlPool.query(
      `INSERT INTO account_deletion_requests (
         id, reference_code, normalized_mobile_number, requester_channel, scope,
         verification_method, verified_at, status, linked_tenants, sla_target_days, sla_due_at
       ) VALUES
         ($1, 'DEL-OVERDUE-1', '+919823000111', 'CUSTOMER_APP', 'FULL_ACCOUNT', 'OTP_VERIFIED', NOW(), 'VERIFIED_PENDING_REVIEW', '[]'::jsonb, 7, $4::timestamptz),
         ($2, 'DEL-FUTURE-1', '+919823000222', 'CUSTOMER_APP', 'FULL_ACCOUNT', 'OTP_VERIFIED', NOW(), 'VERIFIED_PENDING_REVIEW', '[]'::jsonb, 7, $5::timestamptz),
         ($3, 'DEL-DONE-1', '+919823000333', 'CUSTOMER_APP', 'FULL_ACCOUNT', 'OTP_VERIFIED', NOW(), 'COMPLETED', '[]'::jsonb, 7, $4::timestamptz);`,
      [overdueId, futureId, completedId, pastIso, futureIso]
    );

    const [sweep1, sweep2] = await Promise.all([
      platformSchedulerCoordinator.runAccountDeletionSweepOnce(),
      platformSchedulerCoordinator.runAccountDeletionSweepOnce(),
    ]);

    assert.equal(sweep1.escalatedCount, 1);
    assert.deepEqual(sweep1.escalatedReferenceCodes, ['DEL-OVERDUE-1']);
    assert.equal(sweep2.escalatedCount, 1); // single-flight shared result

    // Subsequent sequential run is idempotent -> 0 new escalations
    const sweep3 = await platformSchedulerCoordinator.runAccountDeletionSweepOnce();
    assert.equal(sweep3.escalatedCount, 0);

    const checkRes = await controlPool.query(
      `SELECT reference_code, overdue_escalated_at, status FROM account_deletion_requests WHERE id IN ($1, $2, $3);`,
      [overdueId, futureId, completedId]
    );
    const byCode = Object.fromEntries(checkRes.rows.map((r) => [r.reference_code, r]));
    assert.ok(byCode['DEL-OVERDUE-1'].overdue_escalated_at);
    assert.equal(byCode['DEL-FUTURE-1'].overdue_escalated_at, null);
    assert.equal(byCode['DEL-DONE-1'].overdue_escalated_at, null);
  });

  it('D7.2: blocks unconfigured SMS/WhatsApp cleanly without claiming delivery, delivers IN_APP, and retries transient SMS failure', async () => {
    const eventId = `evt-${crypto.randomUUID()}`;
    const blockedRes = await NotificationService.enqueueNotification({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      customerId: farmer.customerId,
      eventType: NotificationEventType.MILK_COLLECTION_COMPLETED,
      eventId,
      idempotencyKey: `idem-${eventId}`,
      channels: [NotificationChannel.SMS, NotificationChannel.WHATSAPP, NotificationChannel.IN_APP],
      customTitle: 'Milk Recorded',
      customBody: '10 KG BUFFALO FAT 6.5',
    });

    const byChannel = Object.fromEntries(blockedRes.map((r) => [r.channel, r]));
    assert.equal(byChannel.SMS.status, NotificationStatus.BLOCKED);
    assert.equal(byChannel.WHATSAPP.status, NotificationStatus.BLOCKED);
    assert.equal(byChannel.IN_APP.status, NotificationStatus.DELIVERED);

    // Idempotent duplicate call returns existing records without creating duplicates
    const dupRes = await NotificationService.enqueueNotification({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      customerId: farmer.customerId,
      eventType: NotificationEventType.MILK_COLLECTION_COMPLETED,
      eventId,
      idempotencyKey: `idem-${eventId}`,
      channels: [NotificationChannel.IN_APP],
      customTitle: 'Milk Recorded',
      customBody: '10 KG BUFFALO FAT 6.5',
    });
    assert.equal(dupRes[0].id, byChannel.IN_APP.id);

    // Mocked SMS provider tests retry backoff scheduling -> retry success -> SENT
    const origSms = NotificationProviderFactory.getProvider(NotificationChannel.SMS);
    let smsCallCount = 0;
    try {
      NotificationProviderFactory.registerProvider(NotificationChannel.SMS, {
        channel: NotificationChannel.SMS,
        name: 'MOCK_SMS_PROVIDER',
        async send() {
          smsCallCount += 1;
          if (smsCallCount === 1) {
            return {
              success: false,
              provider: 'MOCK_SMS_PROVIDER',
              status: 'FAILED',
              errorCode: 'ETIMEDOUT',
              errorMessage: 'Gateway timeout',
              latencyMs: 12,
            };
          }
          return {
            success: true,
            provider: 'MOCK_SMS_PROVIDER',
            providerMessageId: 'mock-msg-99',
            status: 'SENT',
            responseCode: 200,
            latencyMs: 8,
          };
        },
      });

      const retryEvtId = `evt-retry-${crypto.randomUUID()}`;
      const [firstTry] = await NotificationService.enqueueNotification({
        organizationId: tenant.orgId,
        centerId: tenant.centerAId,
        customerId: farmer.customerId,
        eventType: NotificationEventType.CUSTOMER_BALANCE_UPDATED,
        eventId: retryEvtId,
        idempotencyKey: `idem-${retryEvtId}`,
        channels: [NotificationChannel.SMS],
        customTitle: 'Balance Update',
        customBody: 'Credit Rs 450',
      });
      assert.equal(firstTry.status, NotificationStatus.PENDING);
      assert.equal(firstTry.retryCount, 1);

      await tenant.tenantDb.query(
        `UPDATE notification_records SET next_retry_at = NOW() - INTERVAL '1 minute' WHERE id = $1;`,
        [firstTry.id]
      );

      const retrySweep = await platformSchedulerCoordinator.runNotificationRetrySweepOnce(10);
      assert.equal(retrySweep.succeeded, 1);
      assert.equal(smsCallCount, 2);
    } finally {
      NotificationProviderFactory.registerProvider(NotificationChannel.SMS, origSms);
    }
  });

  it('D7.3: runs timezone-aware dairy operations sweep detecting low stock and publishing health telemetry', async () => {
    await tenant.tenantDb.query(
      `INSERT INTO center_settings (center_id, business_timezone)
       VALUES ($1, 'Asia/Kolkata')
       ON CONFLICT (center_id) DO UPDATE SET business_timezone = 'Asia/Kolkata';`,
      [tenant.centerAId]
    );

    const catId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO feed_categories (id, organization_id, code, name)
       VALUES ($1, $2, 'CAT-D7', 'D7 Feed Category');`,
      [catId, tenant.orgId]
    );
    const prodId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO feed_products (id, organization_id, category_id, code, name, selling_price, status)
       VALUES ($1, $2, $3, 'FEED-LOW-01', 'Low Stock Pellets', 1200, 'ACTIVE');`,
      [prodId, tenant.orgId, catId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO center_product_inventory (organization_id, center_id, product_id, current_stock, reorder_threshold)
       VALUES ($1, $2, $3, 2, 10);`,
      [tenant.orgId, tenant.centerAId, prodId]
    );

    const sweep = await platformSchedulerCoordinator.runDairyOperationsSweepOnce();
    assert.ok(sweep.dairiesScanned >= 1);
    assert.ok(sweep.lowStockAlertsDetected >= 1);
    assert.ok(sweep.sampleCenterLocalDates.some((s) => s.timezone === 'Asia/Kolkata'));

    const health = platformSchedulerCoordinator.getHealthSnapshot();
    assert.ok(health.dairyOperationsSweep.lastSuccessAt);
    assert.equal(health.dairyOperationsSweep.failureCount, 0);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';

const { accountDeletionService } = await import(
  '../dist/application/services/AccountDeletionService.js'
);
const { buyerMembershipRepository } = await import(
  '../dist/infrastructure/repositories/PostgresBuyerMembershipRepository.js'
);
const { personalDeviceService } = await import(
  '../dist/application/services/PersonalDeviceService.js'
);
const { db } = await import('../dist/infrastructure/database/PostgresPool.js');

describe('Prompt 5 SEC-002 / BUG-P2-020: AccountDeletionService preserves devices when Buyer membership remains active', () => {
  it('keeps registered devices ACTIVE while an ACTIVE Buyer membership exists, and revokes once Buyer is revoked', async () => {
    const dairy = await seedIsolatedDairyTenant({
      dairyName: 'Prompt5 Buyer Keep Device Dairy',
      dairyCode: 'P5BD',
    });
    const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
    const clean10 = phone.replace(/\D/g, '').slice(-10);

    // 1. Seed Farmer + register 1 personal device
    await seedApprovedFarmer(dairy, {
      fullName: 'Dual Role Farmer Buyer',
      phone,
    });
    await personalDeviceService.registerOrVerifyPersonalDevice({
      phone,
      installation: {
        installationId: `p5-inst-${crypto.randomBytes(6).toString('hex')}`,
        deviceCredential: crypto.randomBytes(24).toString('hex'),
        deviceName: 'Pixel QA P5',
        deviceModel: 'Pixel 8',
        platform: 'ANDROID',
      },
    });

    // 2. Attach ACTIVE Buyer membership on same phone/global identity
    const buyer = await buyerMembershipRepository.createOrEnsureBuyerMembership({
      phone,
      organizationId: dairy.orgId,
      displayName: 'Dual Role Buyer',
      createdBy: dairy.adminId,
      actorRole: 'DAIRY_ADMIN',
    });

    // 3. Soft-delete Farmer membership so ONLY Buyer membership remains active
    await db.query(
      `UPDATE customer_dairy_memberships
       SET membership_status = 'DELETED'
       WHERE global_customer_id IN (
         SELECT id FROM global_customer_identities
         WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
       );`,
      [phone, clean10]
    );

    const revokedWhileBuyerActive =
      await accountDeletionService.revokeDevicesIfNoRemainingActiveContexts({
        mobileNumber: phone,
        reason: 'Prompt 5 SEC-002 test: farmer deleted while buyer remains active',
      });
    assert.equal(
      revokedWhileBuyerActive,
      0,
      'Devices must NOT be revoked while an ACTIVE customer_buyer_memberships row exists'
    );

    // 4. Now revoke the Buyer membership — zero remaining contexts
    await buyerMembershipRepository.updateStatus({
      buyerMembershipId: buyer.membership.id,
      organizationId: dairy.orgId,
      status: 'REVOKED',
      reason: 'Prompt 5 SEC-002 test cleanup',
    });

    const revokedAfterAllGone =
      await accountDeletionService.revokeDevicesIfNoRemainingActiveContexts({
        mobileNumber: phone,
        reason: 'Prompt 5 SEC-002 test: all contexts removed',
      });
    assert.equal(
      revokedAfterAllGone,
      1,
      'Device must be revoked once farmer, buyer, and staff contexts are all inactive/revoked'
    );
  });
});

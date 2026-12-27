import { BaseSqliteStorageAdapter } from '../offline/adapters/BaseSqliteStorageAdapter';
import { ConflictRepository } from '../offline/ConflictRepository';
import { OfflineBusinessOperations } from '../offline/OfflineBusinessOperations';
import { OfflineDatabase } from '../offline/OfflineDatabase';
import { OfflineEntityRepository } from '../offline/OfflineEntityRepository';
import { OutboxRepository } from '../offline/OutboxRepository';
import type { OfflineActorContext } from '../offline/types';
import { NodeSqliteDriver } from './helpers/nodeSqliteTestDriver';

const STAFF_CTX: OfflineActorContext = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  dairyId: '11111111-1111-4111-8111-111111111111',
  centerId: '22222222-2222-4222-8222-222222222222',
  actorType: 'STAFF',
  actorId: '33333333-3333-4333-8333-333333333333',
  deviceId: 'expo-parity-device-01',
  role: 'COLLECTION_OPERATOR',
  sessionEpoch: 1,
};

async function createOfflineOps() {
  const adapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(':memory:'), {
    kind: 'node-sqlite',
    storageName: ':memory:',
  });
  Object.defineProperty(adapter, 'isEncryptedAtRest', { value: true });
  Object.defineProperty(adapter, 'strictNonSensitiveAllowlistEnforced', { value: false });
  const db = new OfflineDatabase(adapter);
  await db.initialize();
  const ops = new OfflineBusinessOperations(
    db,
    new OfflineEntityRepository(db),
    new OutboxRepository(db),
    new ConflictRepository(db)
  );
  return { db, ops };
}

describe('Phase 11 Customer Expo Offline Pricing Parity & Legacy Chart Fail-Closed Guard', () => {
  it('enforces independent COW FAT_SNF_DEGREE vs BUFFALO FAT_SNF charts, ignores Degree on BUFFALO/FAT_ONLY, and blocks disabled or legacy-unconfigured charts', async () => {
    const { ops } = await createOfflineOps();

    await ops.cacheRateChartSnapshot(STAFF_CTX, {
      chartId: 'rc-cow-3ax',
      versionId: 'ver-cow-3ax',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      versionNumber: 3,
      pricingType: 'GRID',
      axesMode: 'FAT_SNF_DEGREE',
      baseRate: 46.5,
      effectiveFrom: '2026-12-01',
      cells: [
        { fat: 5.5, snf: 8.5, degree: 28.0, ratePerLiter: 46.5 },
        { fat: 5.5, snf: 8.5, degree: 30.0, ratePerLiter: 48.0 },
      ],
    });

    await ops.cacheRateChartSnapshot(STAFF_CTX, {
      chartId: 'rc-buf-2ax',
      versionId: 'ver-buf-2ax',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'BUFFALO',
      measurementUnit: 'LITERS',
      versionNumber: 2,
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      baseRate: 52.0,
      effectiveFrom: '2026-12-01',
      cells: [{ fat: 6.0, snf: 8.5, degree: null, ratePerLiter: 52.0 }],
    });

    const globalAllOnConfig = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true,
      fatMin: 1,
      fatMax: 15,
      snfMin: 4,
      snfMax: 15,
      degreeMin: 15,
      degreeMax: 45,
    };

    // Scenario A: COW FAT_SNF_DEGREE uses all 3 axes and rejects missing Degree slice 27.9
    const cowPrice = await ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
      config: globalAllOnConfig,
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      netWeight: 10,
      fatPercentage: 5.5,
      snfPercentage: 8.5,
      degreeValue: 28.0,
      businessDate: '2026-12-20',
    });
    expect(cowPrice.axesMode).toBe('FAT_SNF_DEGREE');
    expect(cowPrice.ratePerLiter).toBe(46.5);

    await expect(
      ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
        config: globalAllOnConfig,
        centerId: STAFF_CTX.centerId!,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10,
        fatPercentage: 5.5,
        snfPercentage: 8.5,
        degreeValue: 27.9,
        businessDate: '2026-12-20',
      })
    ).rejects.toThrow(/No approved rate cell found.*Degree=27\.9/i);

    // Scenario B: BUFFALO FAT_SNF prices cleanly using Fat+SNF while captured Degree 29.4 is ignored for pricing
    const bufPrice = await ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
      config: globalAllOnConfig,
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'BUFFALO',
      measurementUnit: 'LITERS',
      netWeight: 10,
      fatPercentage: 6.0,
      snfPercentage: 8.5,
      degreeValue: 29.4,
      businessDate: '2026-12-20',
    });
    expect(bufPrice.axesMode).toBe('FAT_SNF');
    expect(bufPrice.ratePerLiter).toBe(52.0);
    expect(bufPrice.totalAmount).toBe(520.0);

    // Scenario C: Disabling global Degree blocks COW FAT_SNF_DEGREE while BUFFALO continues working
    await expect(
      ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
        config: { ...globalAllOnConfig, degreeEnabled: false, degreeUsedForRate: false },
        centerId: STAFF_CTX.centerId!,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10,
        fatPercentage: 5.5,
        snfPercentage: 8.5,
        businessDate: '2026-12-20',
      })
    ).rejects.toThrow(/RATE_CHART_REQUIRES_DISABLED_MEASUREMENT/);

    // Legacy chart without explicit axes or inferable metadata fails with LEGACY_RATE_CHART_AXES_UNCONFIGURED
    await ops.cacheRateChartSnapshot(STAFF_CTX, {
      chartId: 'rc-legacy-broken',
      versionId: 'ver-legacy-broken',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      versionNumber: 9,
      pricingType: 'GRID',
      axesMode: undefined,
      baseRate: 40.0,
      effectiveFrom: '2026-12-01',
      cells: [],
    });

    await expect(
      ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
        config: globalAllOnConfig,
        centerId: STAFF_CTX.centerId!,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10,
        fatPercentage: 5.5,
        snfPercentage: 8.5,
        degreeValue: 28.0,
        businessDate: '2026-12-20',
        pinnedVersionId: 'ver-legacy-broken',
      })
    ).rejects.toThrow(/LEGACY_RATE_CHART_AXES_UNCONFIGURED/);
  });
});

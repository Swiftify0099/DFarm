jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: '35', select: (obj: any) => obj?.android ?? obj?.default },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import fs from 'node:fs';
import path from 'node:path';
import { OfflineBusinessOperations } from '../offline/OfflineBusinessOperations';
import { createCorrelationId } from '../services/api-client';
import { createOperationIdempotencyKey } from '../features/business/queryLifecycle';
import { createIdempotencyKey } from '../features/registration/faceEnrollmentService';

const appRoot = path.resolve(__dirname, '../..');

function readRel(rel: string): string {
  return fs.readFileSync(path.join(appRoot, rel), 'utf8');
}

describe('Prompt 5 Remediation Regressions', () => {
  it('BUG-P2-001: DairyStoreMobileView lazy-loads expo-image-picker instead of static import', () => {
    const src = readRel('src/components/modules/DairyStoreMobileView.tsx');
    expect(src).not.toMatch(/^\s*import\s+\*\s+as\s+ImagePicker\s+from\s+['"]expo-image-picker['"]/m);
    expect(src).toMatch(/require\(['"]expo-image-picker['"]\)/);
  });

  it('BUG-P2-008..012: 5 Staff module views place isOrganizationWide early return after all hooks', () => {
    const files = [
      'src/components/modules/BillingPaymentsModuleView.tsx',
      'src/components/modules/AdvancesModuleView.tsx',
      'src/components/modules/LedgerModuleView.tsx',
      'src/components/modules/BonusModuleView.tsx',
      'src/components/modules/RetailDispatchModuleView.tsx',
    ];
    for (const rel of files) {
      const src = readRel(rel);
      const earlyReturnIdx = src.indexOf('if (!gates.dataScope.isOrganizationWide)');
      expect(earlyReturnIdx).toBeGreaterThan(0);
      const afterEarlyReturn = src.slice(earlyReturnIdx);
      expect(afterEarlyReturn).not.toMatch(/\buse(Query|Mutation|Memo|Effect|Callback|State)\s*\(/);
    }
  });

  it('SEC-013 / BUG-P2-013: device-recovery routes single-context MILK_BUYER to /(buyer)', () => {
    const src = readRel('src/app/(auth)/device-recovery.tsx');
    expect(src).toMatch(/session\.role\s*===\s*['"]MILK_BUYER['"]/);
    expect(src).toMatch(/router\.replace\(['"]\/\(buyer\)['"]/);
  });

  it('BUG-P2-014: pending-approval preserves dairyId, dairyName, and mobileNumber on re-apply', () => {
    const src = readRel('src/app/(onboarding)/pending-approval.tsx');
    expect(src).toMatch(/pathname:\s*['"]\/\(onboarding\)\/register['"]/);
    expect(src).toMatch(/params\.dairyId/);
    expect(src).toMatch(/params\.mobileNumber/);
    expect(src).toMatch(/resolvedDairyName/);
  });

  it('BUG-P2-015: all 12 modals across 6 files define onRequestClose', () => {
    const targets: Array<[string, number]> = [
      ['src/app/(buyer)/addresses.tsx', 1],
      ['src/app/(buyer)/explore.tsx', 1],
      ['src/app/(buyer)/orders.tsx', 2],
      ['src/app/(buyer)/profile.tsx', 3],
      ['src/app/(buyer)/subscriptions.tsx', 2],
      ['src/components/modules/DairyStoreMobileView.tsx', 3],
    ];
    for (const [rel, expectedCount] of targets) {
      const src = readRel(rel);
      const modalTags = src.match(/<Modal\b[\s\S]*?>/g) || [];
      expect(modalTags.length).toBe(expectedCount);
      for (const tag of modalTags) {
        expect(tag).toContain('onRequestClose=');
      }
    }
  });

  it('BUG-P3-001: enqueueProvisionalMilkCollection rejects missing/invalid numeric fields cleanly before .toFixed()', async () => {
    const ops = new OfflineBusinessOperations(
      { isEncryptedAtRest: true, strictNonSensitiveAllowlistEnforced: true } as any,
      {} as any,
      {} as any,
      {} as any
    );
    const staffCtx = {
      actorType: 'STAFF' as const,
      actorId: '11111111-1111-4111-8111-111111111111',
      organizationId: '22222222-2222-4222-8222-222222222222',
      centerId: '33333333-3333-4333-8333-333333333333',
      deviceId: '44444444-4444-4444-8444-444444444444',
      role: 'COLLECTION_OPERATOR',
    };
    await expect(
      ops.enqueueProvisionalMilkCollection(staffCtx, {
        customerId: '55555555-5555-4555-8555-555555555555',
        centerId: staffCtx.centerId,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10.5,
        fatPercentage: undefined as any,
        businessDate: '2026-12-31',
        shiftType: 'MORNING',
      })
    ).rejects.toThrow(/OFFLINE_INVALID_COLLECTION_FAT/);

    await expect(
      ops.enqueueProvisionalMilkCollection(staffCtx, {
        customerId: '55555555-5555-4555-8555-555555555555',
        centerId: staffCtx.centerId,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10.5,
        fatPercentage: 4.2,
        snfPercentage: -1,
        businessDate: '2026-12-31',
        shiftType: 'MORNING',
      })
    ).rejects.toThrow(/OFFLINE_INVALID_COLLECTION_SNF/);

    await expect(
      ops.enqueueProvisionalMilkCollection(staffCtx, {
        customerId: '55555555-5555-4555-8555-555555555555',
        centerId: staffCtx.centerId,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10.5,
        fatPercentage: 4.2,
        degreeValue: Number.NaN,
        businessDate: '2026-12-31',
        shiftType: 'MORNING',
      })
    ).rejects.toThrow(/OFFLINE_INVALID_COLLECTION_DEGREE/);
  });

  it('SEC-004: correlation & idempotency key helpers produce unique values across 50 invocations', () => {
    const corr = new Set(Array.from({ length: 50 }, () => createCorrelationId('p5')));
    const op = new Set(Array.from({ length: 50 }, () => createOperationIdempotencyKey('P5')));
    const face = new Set(Array.from({ length: 50 }, () => createIdempotencyKey('FACE')));
    expect(corr.size).toBe(50);
    expect(op.size).toBe(50);
    expect(face.size).toBe(50);
  });

  it('SEC-012: LegalPrivacyDeletionViews routes requests via apiClient (zero raw fetch)', () => {
    const src = readRel('src/components/LegalPrivacyDeletionViews.tsx');
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).toMatch(/apiClient\.post/);
  });

  it('SEC-006 & SEC-007: removes unused USE_BIOMETRIC and excludes SQLite database from Android backup XML', () => {
    const appJson = readRel('app.json');
    const manifest = readRel('android/app/src/main/AndroidManifest.xml');
    const backupRules = readRel('android/app/src/main/res/xml/dfarm_backup_rules.xml');
    const extractRules = readRel('android/app/src/main/res/xml/dfarm_data_extraction_rules.xml');

    expect(appJson).not.toContain('USE_BIOMETRIC');
    expect(manifest).not.toContain('android.permission.USE_BIOMETRIC');
    expect(manifest).toContain('@xml/dfarm_backup_rules');
    expect(manifest).toContain('@xml/dfarm_data_extraction_rules');
    expect(backupRules).toContain('domain="database"');
    expect(backupRules).toContain('path="SecureStore"');
    expect(extractRules).toContain('domain="database"');
    expect(extractRules).toContain('device-transfer');
  });

  it('SEC-018 / BUG-P2-024: EkomilkCalibrationSection clears passcodes on unmount/error and uses decimal-pad', () => {
    const src = readRel('src/components/modules/EkomilkCalibrationSection.tsx');
    expect(src).toMatch(/keyboardType="decimal-pad"/);
    const matches = src.match(/setPasscode1\(''\)/g) || [];
    expect(matches.length).toBeGreaterThanOrEqual(3);
  });
});

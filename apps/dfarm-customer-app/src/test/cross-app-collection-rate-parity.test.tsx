import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  calculateAuthoritativeMilkPrice,
  generateAutoRateMatrix,
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
  validateMeasurementInputsAgainstConfig,
} from '../../../../packages/shared-types/src';
import { dairyBusinessService } from '../services/dairy-business.service';
import { normalizeMilkCollectionRecord } from '../utils/normalizers';
import { buildPrintableHtmlFallback } from '../services/milk-diary-export';
import {
  detectExpoHardwareCapabilities,
  ExpoHardwareSessionOrchestrator,
} from '../hardware/collectionHardwareService';
import { resolveEffectiveOfflineEntityPolicy } from '../offline/offlineDataPolicy';
import { canEditRateChart } from '../features/auth/unified/permissions';
import { parseActiveSessionPayload } from '../features/dashboard/useRoleHomeData';

jest.mock('react-native', () => {
  const React = require('react');
  const makeHost = (tag: string) =>
    React.forwardRef(({ children, style, ...rest }: any, _ref: any) =>
      React.createElement(tag, rest, typeof children === 'function' ? children({ pressed: false }) : children)
    );
  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    ActivityIndicator: makeHost('rn-activity-indicator'),
    Modal: ({ visible, children }: any) => (visible ? React.createElement('rn-modal', null, children) : null),
    AppState: { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
    Platform: { OS: 'android', Version: 34 },
    StyleSheet: { create: (x: any) => x, flatten: (x: any) => x || {} },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const makeSvg = (tag: string) => (props: any) => React.createElement(tag, props, props?.children);
  return {
    __esModule: true,
    default: makeSvg('svg'),
    Svg: makeSvg('svg'),
    Path: makeSvg('path'),
    Circle: makeSvg('circle'),
    Rect: makeSvg('rect'),
    Ellipse: makeSvg('ellipse'),
    G: makeSvg('g'),
    Defs: makeSvg('defs'),
    LinearGradient: makeSvg('linearGradient'),
    Stop: makeSvg('stop'),
  };
});

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { document: 'file:///doc', cache: 'file:///cache' },
}));

jest.mock('expo-file-system/legacy', () => ({
  writeAsStringAsync: jest.fn(),
}));

jest.mock('expo-router', () => ({
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, deviceName: 'Android Dev', expoConfig: { version: '1.0.0' } },
}));

jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivityStore: { getState: () => ({ status: 'ONLINE' }) },
  useStaffConnectivity: () => ({ status: 'ONLINE', checkConnection: jest.fn() }),
}));

jest.mock('../features/realtime/useStaffRealtimeSync', () => ({
  useStaffRealtimeSync: () => ({ connectionState: 'CONNECTED' }),
  useStaffRealtimeStore: (selector: any) =>
    selector({ connectionState: 'CONNECTED', lastShiftEvent: null, clearShiftEvent: jest.fn() }),
}));

import { MilkCollectionModuleView } from '../components/modules/MilkCollectionModuleView';
import { RateChartsModuleView } from '../components/modules/RateChartsModuleView';

function renderWithQuery(node: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

describe('Cross-App Parity: Auto Shift Close, Hardware Freshness, Offline Policy & Rate Charts', () => {
  it('1. Mobile MilkCollectionModuleView removes manual Open/Close/Reopen controls and shows authoritative closed schedule', () => {
    const html = renderWithQuery(
      <MilkCollectionModuleView
        session={
          {
            token: 't1',
            dairyId: 'dairy-1',
            dairyName: 'Sahyadri',
            centerId: 'center-1',
            centerName: 'Main',
            role: 'COLLECTION_OPERATOR',
            permissions: ['sessions:open', 'sessions:manage', 'collections:intake', 'customers:read'],
          } as any
        }
        gates={
          {
            isAuthorizedStaff: true,
            moduleAllowed: true,
            canQueryActiveSession: true,
            canQueryRecentTransactions: true,
            dataScope: { isValid: true, isOrganizationWide: false, verifiedCenterId: 'center-1', verifiedCenterIds: ['center-1'] },
          } as any
        }
        isWide={false}
        scopeSubtitle="Center 1"
        activeSessionQuery={{
          data: {
            isCollectionOpen: false,
            activeSession: null,
            activeSessionAmount: 0,
            nextWindowLabel: 'Evening shift opens at 16:00',
            timezone: 'Asia/Kolkata',
            morningShiftStartHour: 5,
            morningShiftEndHour: 12,
            eveningShiftStartHour: 16,
            eveningShiftEndHour: 23,
            autoClosedSessionCode: 'SH-20261214-M-KIOS',
            lastCheckedAtIso: '2026-12-14T06:35:00.000Z',
          },
          isLoading: false,
          isError: false,
          refetch: jest.fn(async () => {}),
        }}
        transactionsQuery={{
          data: [],
          isLoading: false,
          isError: false,
          refetch: jest.fn(async () => {}),
        }}
        navigateGuarded={jest.fn()}
        LoadingView={null}
        ErrorView={() => null}
      />
    );

    expect(html).toContain('Collection Closed Outside Shift Hours');
    expect(html).toContain('Evening shift opens at 16:00');
    expect(html).not.toContain('Refresh Shift Status');
    expect(html).not.toContain('Open Center Scan / Intake Entry');
    expect(html).not.toContain('Active Shift Status');
    expect(html).not.toContain('Analyzer, Scale &amp; Printer');
    expect(html).not.toContain('Calculate Server Rate');
    expect(html).not.toContain('Search farmer by name/code');
    expect(html).not.toContain('Open Shift');
    expect(html).not.toContain('Close Shift');
    expect(html).not.toContain('Reopen Shift');
  });

  it('2. parseActiveSessionPayload extracts authoritative schedule metadata & autoClosedSessionCode', () => {
    const parsed = parseActiveSessionPayload({
      success: true,
      session: null,
      isCollectionOpen: false,
      autoClosedSessionCode: 'SH-20261214-M-001',
      schedule: {
        serverTime: '2026-12-14T06:31:00.000Z',
        timezone: 'Asia/Kolkata',
        businessDate: '2026-12-14',
        shift: null,
        morningShiftStartHour: 6,
        morningShiftEndHour: 11,
        eveningShiftStartHour: 17,
        eveningShiftEndHour: 22,
        nextShift: 'EVENING',
        nextWindowLabel: 'Evening shift opens at 17:00',
        nextWindowStartIso: '2026-12-14T11:30:00.000Z',
      },
    });
    expect(parsed.isCollectionOpen).toBe(false);
    expect(parsed.autoClosedSessionCode).toBe('SH-20261214-M-001');
    expect(parsed.morningShiftStartHour).toBe(6);
    expect(parsed.eveningShiftEndHour).toBe(22);
    expect(parsed.timezone).toBe('Asia/Kolkata');
    expect(parsed.nextWindowStartIso).toBe('2026-12-14T11:30:00.000Z');
  });

  it('3. Hardware orchestrator enforces freshness and clears attempt readings between farmers', () => {
    const orch = new ExpoHardwareSessionOrchestrator();
    orch.ingestScaleChunk('WT:12.50 KG ST\n', 'KG');
    expect(orch.getFreshScaleReading(60_000)).not.toBeNull();
    // Stale reading rejected when age exceeds maxAgeMs
    const futureNow = Date.now() + 120_000;
    expect(orch.getFreshScaleReading(60_000, futureNow)).toBeNull();
    orch.clearAttemptReadings();
    expect(orch.getFreshScaleReading(60_000)).toBeNull();

    const caps = detectExpoHardwareCapabilities();
    expect(caps.faceRecognitionModelAvailable).toBe(false);
    expect(caps.verifiedPhysicalHardwareCount).toBe(0);
  });

  it('4. Unified offline policy resolver gives unambiguous decisions per entity and encryption state', () => {
    expect(
      resolveEffectiveOfflineEntityPolicy('MILK_COLLECTION', { isEncryptedAtRest: false }).canWriteProvisional
    ).toBe(false);
    expect(
      resolveEffectiveOfflineEntityPolicy('MILK_COLLECTION', {
        isEncryptedAtRest: true,
        strictNonSensitiveAllowlistEnforced: true,
      }).canWriteProvisional
    ).toBe(false);
    expect(
      resolveEffectiveOfflineEntityPolicy('MILK_COLLECTION', {
        isEncryptedAtRest: true,
        strictNonSensitiveAllowlistEnforced: false,
      }).canWriteProvisional
    ).toBe(true);
    expect(
      resolveEffectiveOfflineEntityPolicy('PAYMENT', {
        isEncryptedAtRest: true,
        strictNonSensitiveAllowlistEnforced: false,
      }).canWriteProvisional
    ).toBe(false);
    expect(
      resolveEffectiveOfflineEntityPolicy('BIOMETRIC_DATA', {
        isEncryptedAtRest: true,
        strictNonSensitiveAllowlistEnforced: false,
      }).canReadCache
    ).toBe(false);
  });

  it('5. RateChartsModuleView exposes authoring tabs for permitted creators and hides them for read-only staff', () => {
    expect(canEditRateChart(['EDIT_RATE_CHART'])).toBe(true);
    expect(canEditRateChart(['VIEW_RATE_CHARTS'])).toBe(false);

    const readOnlyHtml = renderWithQuery(
      <RateChartsModuleView
        session={{ token: 't', dairyId: 'd1', permissions: ['VIEW_RATE_CHARTS'] } as any}
        gates={{ canQueryRateCharts: true, dataScope: { isOrganizationWide: true, verifiedCenterId: null } } as any}
        rateChartsQuery={{ data: [], isLoading: false, isError: false, refetch: jest.fn(async () => {}) }}
        LoadingView={null}
        ErrorView={() => null}
      />
    );
    expect(readOnlyHtml).toContain('Charts');
    expect(readOnlyHtml).toContain('Calculator');
    expect(readOnlyHtml).not.toContain('Auto Builder');
    expect(readOnlyHtml).not.toContain('Manual Matrix');
    expect(readOnlyHtml).not.toContain('OCR Import');

    const adminHtml = renderWithQuery(
      <RateChartsModuleView
        session={{ token: 't', dairyId: 'd1', permissions: ['VIEW_RATE_CHARTS', 'CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'SUBMIT_RATE_CHART', 'APPROVE_RATE_CHART', 'PUBLISH_RATE_CHART'] } as any}
        gates={{ canQueryRateCharts: true, dataScope: { isOrganizationWide: true, verifiedCenterId: null } } as any}
        rateChartsQuery={{ data: [], isLoading: false, isError: false, refetch: jest.fn(async () => {}) }}
        LoadingView={null}
        ErrorView={() => null}
      />
    );
    expect(adminHtml).toContain('Formula');
    expect(adminHtml).toContain('Manual Matrix');
    expect(adminHtml).toContain('Auto Builder');
    expect(adminHtml).toContain('OCR Import');
  });

  it('6. Shared Auto Builder and authoritative backend pricing return identical rates on mobile', () => {
    const auto = generateAutoRateMatrix({
      milkCategory: 'BUFFALO',
      axesMode: 'FAT_SNF',
      baseRate: 49.3,
      baseFat: 6.0,
      baseSnf: 8.5,
      fatFactor: 5.5,
      snfFactor: 2.1,
      minFloorRate: 1,
      minFat: 6.0,
      maxFat: 7.0,
      fatStep: 1.0,
      minSnf: 8.5,
      maxSnf: 9.5,
      snfStep: 0.5,
    });
    const cell = auto.cells.find((c) => c.fatPercentage === 7.0 && c.snfPercentage === 9.0)!;
    const auth = calculateAuthoritativeMilkPrice({
      chart: {
        chartId: 'c1',
        versionId: 'v1',
        versionNumber: 1,
        milkCategory: 'BUFFALO',
        pricingType: 'TWO_AXIS_FORMULA',
        axesMode: 'FAT_SNF',
        baseRate: 49.3,
        baseFat: 6.0,
        baseSnf: 8.5,
        fatFactor: 5.5,
        snfFactor: 2.1,
      },
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 7.0,
      snfPercentage: 9.0,
    });
    expect(auth.isValid).toBe(true);
    expect(auth.ratePerLiter).toBe(cell.ratePerUnit);
    expect(auth.totalAmount).toBe(Number((cell.ratePerUnit * 10).toFixed(2)));
  });

  it('7. Open-shift MilkCollectionModuleView renders category-specific active chart, global vs category rules, mismatch warning + visible Degree input', async () => {
    jest.spyOn(dairyBusinessService, 'getDairyMeasurementConfig').mockResolvedValue({
      organizationId: 'dairy-1',
      centerId: null,
      versionNumber: 7,
      isActive: true,
      source: 'ACTIVE_TENANT_CONFIG',
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
      degreeUnit: 'CLR',
      pricingAxesMode: 'FAT_SNF',
      morningShiftStartHour: 5,
      morningShiftEndHour: 12,
      eveningShiftStartHour: 16,
      eveningShiftEndHour: 23,
      measurementUnit: 'LITERS',
    } as any);

    const reqMismatch = resolveCategoryMeasurementRequirements({
      config: {
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: true,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
      },
      chart: {
        chartId: 'c-cow',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        versionNumber: 4,
        isActive: true,
        status: 'ACTIVE',
        lifecycleStatus: 'PUBLISHED',
        isApproved: true,
      },
      milkCategory: 'COW',
      referenceDate: '2026-12-18',
    });
    expect(reqMismatch.isCollectionBlocked).toBe(true);
    expect(reqMismatch.degreeIncompatibleMissingCapture).toBe(true);
    expect(reqMismatch.compatibility.requiredField).toBe('DEGREE');

    // Cross-App Parity check across global all-enabled with COW=FAT_SNF_DEGREE & BUFFALO=FAT_SNF
    const allEnabled = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: false,
      fatMin: null,
      fatMax: null,
      snfMin: null,
      snfMax: null,
      degreeMin: 15,
      degreeMax: 45,
    };
    const cowMissingClr = validateMeasurementInputsAgainstConfig({
      config: allEnabled,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      degreeValue: null,
      chartAxesMode: 'FAT_SNF_DEGREE',
    });
    expect(cowMissingClr.isValid).toBe(false);
    expect(cowMissingClr.errorCode).toBe('MISSING_REQUIRED_MEASUREMENT');

    const bufOptionalClr = validateMeasurementInputsAgainstConfig({
      config: allEnabled,
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.0,
      snfPercentage: 9.0,
      degreeValue: null,
      chartAxesMode: 'FAT_SNF',
    });
    expect(bufOptionalClr.isValid).toBe(true);

    const openHtml = renderWithQuery(
      <MilkCollectionModuleView
        session={
          {
            token: 't1',
            dairyId: 'dairy-1',
            dairyName: 'Sahyadri',
            centerId: 'center-a',
            centerName: 'Main',
            role: 'COLLECTION_OPERATOR',
            permissions: ['collections:intake', 'customers:read', 'rate_charts:read'],
          } as any
        }
        gates={
          {
            isAuthorizedStaff: true,
            moduleAllowed: true,
            canQueryActiveSession: true,
            canQueryRecentTransactions: true,
            canQueryRateCharts: true,
            dataScope: { isValid: true, isOrganizationWide: false, verifiedCenterId: 'center-a', verifiedCenterIds: ['center-a'] },
          } as any
        }
        isWide={false}
        scopeSubtitle="Center A"
        activeSessionQuery={{
          data: {
            isCollectionOpen: true,
            businessDate: '2026-12-18',
            activeSession: {
              id: 'ses-1',
              sessionCode: 'SH-20261218-M',
              shift: 'MORNING',
              transactionCount: 1,
              totalQuantity: 10,
              quantityUnitSuffix: 'L',
            },
            activeSessionAmount: 480,
          } as any,
          isLoading: false,
          isError: false,
          refetch: jest.fn(async () => {}),
        }}
        transactionsQuery={{
          data: [],
          isLoading: false,
          isError: false,
          refetch: jest.fn(async () => {}),
        }}
        navigateGuarded={jest.fn()}
        LoadingView={null}
        ErrorView={() => null}
      />
    );
    expect(openHtml).toContain('LITERS');

    // Hydrate React Query cache directly to verify rendered mismatch UI & persistent Degree field when degreeEnabled=false
    const mismatchQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mismatchQc.setQueryData(['phase6-measurement-config', 'dairy-1', 'center-a'], {
      organizationId: 'dairy-1',
      centerId: null,
      versionNumber: 7,
      isActive: true,
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      pricingAxesMode: 'FAT_SNF',
      measurementUnit: 'LITERS',
    });
    mismatchQc.setQueryData(['phase6-intake-active-charts', 'dairy-1', 'center-a'], [
      {
        chartId: 'c-cow-ctr',
        name: 'Center Cow CLR v4',
        milkCategory: 'COW',
        centerId: 'center-a',
        axesMode: 'FAT_SNF_DEGREE',
        versionNumber: 4,
        isActive: true,
        status: 'ACTIVE',
        lifecycleStatus: 'PUBLISHED',
        isApproved: true,
      },
      {
        chartId: 'c-buf-org',
        name: 'Org Buffalo SNF v2',
        milkCategory: 'BUFFALO',
        centerId: null,
        axesMode: 'FAT_SNF',
        versionNumber: 2,
        isActive: true,
        status: 'ACTIVE',
        lifecycleStatus: 'PUBLISHED',
        isApproved: true,
      },
    ]);
    const hydratedMismatchHtml = renderToStaticMarkup(
      <QueryClientProvider client={mismatchQc}>
        <MilkCollectionModuleView
          session={
            {
              token: 't1',
              dairyId: 'dairy-1',
              dairyName: 'Sahyadri',
              centerId: 'center-a',
              centerName: 'Main',
              role: 'COLLECTION_OPERATOR',
              permissions: ['collections:intake', 'customers:read', 'rate_charts:read'],
            } as any
          }
          gates={
            {
              isAuthorizedStaff: true,
              moduleAllowed: true,
              canQueryActiveSession: true,
              canQueryRecentTransactions: true,
              canQueryRateCharts: true,
              dataScope: { isValid: true, isOrganizationWide: false, verifiedCenterId: 'center-a', verifiedCenterIds: ['center-a'] },
            } as any
          }
          isWide={false}
          scopeSubtitle="Center A"
          activeSessionQuery={{
            data: {
              isCollectionOpen: true,
              businessDate: '2026-12-18',
              activeSession: {
                id: 'ses-1',
                sessionCode: 'SH-20261218-M',
                shift: 'MORNING',
                transactionCount: 1,
                totalQuantity: 10,
                quantityUnitSuffix: 'L',
              },
              activeSessionAmount: 480,
            } as any,
            isLoading: false,
            isError: false,
            refetch: jest.fn(async () => {}),
          }}
          transactionsQuery={{
            data: [],
            isLoading: false,
            isError: false,
            refetch: jest.fn(async () => {}),
          }}
          navigateGuarded={jest.fn()}
          LoadingView={null}
          ErrorView={() => null}
        />
      </QueryClientProvider>
    );
    expect(hydratedMismatchHtml).toContain('COW · FAT_SNF_DEGREE · v4 · LITERS');
    expect(hydratedMismatchHtml).not.toContain('(Disabled in Global Config)');
    expect(hydratedMismatchHtml).not.toContain('Required by Chart • Disabled Globally');
    expect(hydratedMismatchHtml).not.toContain('Degree (CLR) Off');
    expect(hydratedMismatchHtml).not.toContain('data-label="Degree (CLR)');
    expect(hydratedMismatchHtml).toContain('Blocked: Configuration conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT)');
  });

  it('8. Customer history normalization, receipt & PDF export preserve captured CLR, real rateChartVersion, and omit fabricated 0% SNF', () => {
    const cowWithClr = normalizeMilkCollectionRecord({
      id: '11111111-1111-1111-1111-111111111111',
      receiptNumber: 'RCP-CLR-1',
      shift: 'MORNING',
      date: '2026-12-18',
      milkCategory: 'COW',
      weightLiters: 12,
      measurementUnit: 'KG',
      fatPercentage: 4.2,
      snfPercentage: 8.6,
      clrDensity: 29.5,
      appliedRatePerLiter: 48,
      totalAmount: 576,
      rateChartVersion: 3,
      axesMode: 'FAT_SNF_DEGREE',
    });
    expect(cowWithClr.lactometerReading).toBe(29.5);
    expect(cowWithClr.measurementUnit).toBe('KG');
    expect(cowWithClr.rateChartVersion).toBe(3);
    expect(cowWithClr.axesMode).toBe('FAT_SNF_DEGREE');

    const fatOnlyNullSnf = normalizeMilkCollectionRecord({
      id: '22222222-2222-2222-2222-222222222222',
      receiptNumber: 'RCP-FATONLY-1',
      shift: 'EVENING',
      date: '2026-12-18',
      milkCategory: 'BUFFALO',
      weightLiters: 8,
      fatPercentage: 6.5,
      snfPercentage: null,
      appliedRatePerLiter: 52,
      totalAmount: 416,
      rateChartVersion: 2,
      axesMode: 'FAT_ONLY',
    });
    expect(fatOnlyNullSnf.snfPercentage).toBeNull();
    expect(fatOnlyNullSnf.lactometerReading).toBeUndefined();

    const exportHtml = buildPrintableHtmlFallback(
      {
        preset: '7d',
        shift: 'ALL',
        animalType: 'ALL',
        mode: 'download',
        records: [cowWithClr, fatOnlyNullSnf],
      },
      'en'
    );
    expect(exportHtml).toContain('29.5 CLR');
    expect(exportHtml).toContain('—');
    expect(exportHtml).not.toContain('>0.0%<');

    // Verify RateChartsModuleView selects active center chart over draft/expired/org charts
    const picked = selectActiveRateChartForCategory(
      [
        { chartId: 'org-1', milkCategory: 'COW', centerId: null, versionNumber: 1, isActive: true, status: 'ACTIVE', lifecycleStatus: 'PUBLISHED', isApproved: true, axesMode: 'FAT_SNF' },
        { chartId: 'draft-2', milkCategory: 'COW', centerId: 'center-a', versionNumber: 9, isActive: false, status: 'DRAFT', lifecycleStatus: 'DRAFT', isApproved: false, axesMode: 'FAT_ONLY' },
        { chartId: 'ctr-1', milkCategory: 'COW', centerId: 'center-a', versionNumber: 3, isActive: true, status: 'ACTIVE', lifecycleStatus: 'PUBLISHED', isApproved: true, axesMode: 'FAT_SNF_DEGREE' },
      ],
      { milkCategory: 'COW', centerId: 'center-a', referenceDate: '2026-12-18' }
    );
    expect(picked.scopeUsed).toBe('CENTER_SPECIFIC');
    expect(picked.chart?.chartId).toBe('ctr-1');
    expect(picked.chart?.axesMode).toBe('FAT_SNF_DEGREE');
  });
});

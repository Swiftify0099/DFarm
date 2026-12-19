import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  calculateAuthoritativeMilkPrice,
  generateAutoRateMatrix,
} from '../../../../packages/shared-types/src';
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
});

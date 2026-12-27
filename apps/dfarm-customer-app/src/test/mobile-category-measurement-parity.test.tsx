import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  calculateAuthoritativeMilkPrice,
  resolveCategoryMeasurementRequirements,
  selectActiveRateChartForCategory,
  validateMeasurementInputsAgainstConfig,
} from '../../../../packages/shared-types/src';
import {
  apiClient,
  clearApiDiagnostics,
  getRecentApiDiagnostics,
  isRequestCanceledError,
  normalizeApiClientError,
} from '../services/api-client';
import {
  dairyBusinessService,
  MeasurementConfigLoadError,
} from '../services/dairy-business.service';
import {
  resolveOperationalCollectionCenter,
  resolveStaffDataScope,
} from '../features/auth/unified/dataScope';
import { parseActiveSessionPayload } from '../features/dashboard/useRoleHomeData';
import { resolveStaffModuleQueryGates } from '../features/dashboard/useStaffModuleData';
import { sharedCollectionHardwareOrchestrator } from '../hardware/collectionHardwareService';
import { BaseSqliteStorageAdapter } from '../offline/adapters/BaseSqliteStorageAdapter';
import { ConflictRepository } from '../offline/ConflictRepository';
import { OfflineBusinessOperations } from '../offline/OfflineBusinessOperations';
import { OfflineDatabase } from '../offline/OfflineDatabase';
import { OfflineEntityRepository } from '../offline/OfflineEntityRepository';
import { OutboxRepository } from '../offline/OutboxRepository';
import type { OfflineActorContext } from '../offline/types';
import { NodeSqliteDriver } from './helpers/nodeSqliteTestDriver';

jest.mock('react-native', () => {
  const React = require('react');
  const makeHost = (tag: string) =>
    React.forwardRef(({ children, style, label, placeholder, editable, value, ...rest }: any, _ref: any) =>
      React.createElement(
        tag,
        {
          ...rest,
          ...(label !== undefined ? { 'data-label': label } : {}),
          ...(placeholder !== undefined ? { 'data-placeholder': placeholder } : {}),
          ...(editable !== undefined ? { 'data-editable': String(editable) } : {}),
          ...(value !== undefined ? { 'data-value': String(value) } : {}),
        },
        label ? React.createElement('rn-input-label', null, label) : null,
        typeof children === 'function' ? children({ pressed: false }) : children
      )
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

const STAFF_CTX: OfflineActorContext = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  dairyId: '11111111-1111-4111-8111-111111111111',
  centerId: '22222222-2222-4222-8222-222222222222',
  actorType: 'STAFF',
  actorId: '33333333-3333-4333-8333-333333333333',
  deviceId: 'android-dev-01',
  role: 'COLLECTION_OPERATOR',
  sessionEpoch: 1,
};

function makeCollectionSession() {
  return {
    token: 't1',
    dairyId: 'dairy-1',
    dairyName: 'Sahyadri Dairy',
    centerId: 'center-a',
    centerName: 'Center A',
    role: 'COLLECTION_OPERATOR',
    permissions: ['collections:intake', 'customers:read', 'rate_charts:read'],
  } as any;
}

function makeOpenSessionQuery() {
  return {
    data: {
      isCollectionOpen: true,
      businessDate: '2026-12-27',
      activeSession: {
        id: 'ses-1',
        sessionCode: 'SH-20261227-M',
        shift: 'MORNING',
        transactionCount: 0,
        totalQuantity: 0,
        quantityUnitSuffix: 'L',
      },
      activeSessionAmount: 0,
    } as any,
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => {}),
  };
}

function makeHydratedCollectionHtml(params: {
  cfg: Record<string, unknown>;
  charts: Array<Record<string, unknown>>;
  session?: any;
  gates?: any;
}) {
  const session = params.session || makeCollectionSession();
  const gates =
    params.gates ||
    resolveStaffModuleQueryGates({
      moduleId: 'milk-collection',
      session: {
        ...session,
        actorType: 'STAFF',
        status: 'APPROVED',
        hasGlobalScope: false,
        centerIds: ['center-a'],
      },
    });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['phase6-measurement-config', 'dairy-1', 'center-a'], params.cfg);
  qc.setQueryData(['phase6-intake-active-charts', 'dairy-1', 'center-a'], params.charts);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MilkCollectionModuleView
        session={session}
        gates={gates}
        isWide={false}
        scopeSubtitle="Center A"
        activeSessionQuery={makeOpenSessionQuery()}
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
}

function makeHydratedRateChartsHtml(params: {
  cfg: Record<string, unknown>;
  charts: Array<any>;
  perms?: string[];
  activeTab?: string;
}) {
  const session = {
    token: 't1',
    dairyId: 'dairy-1',
    dairyName: 'Sahyadri Dairy',
    centerId: 'center-a',
    role: 'DAIRY_OWNER',
    permissions: params.perms || [
      'VIEW_RATE_CHARTS',
      'CREATE_RATE_CHART',
      'EDIT_RATE_CHART',
      'SUBMIT_RATE_CHART',
      'APPROVE_RATE_CHART',
      'PUBLISH_RATE_CHART',
    ],
    hasGlobalScope: true,
    centerIds: ['center-a'],
  } as any;
  const gates = {
    isAuthorizedStaff: true,
    moduleAllowed: true,
    canQueryRateCharts: true,
    dataScope: {
      isValid: true,
      isOrganizationWide: true,
      verifiedCenterId: null,
      verifiedCenterIds: ['center-a'],
    },
  } as any;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['staff-mod-measurement-config', 'dairy-1', 'ORG_WIDE'], params.cfg);
  qc.setQueryData(['staff-mod-rate-checker-meta', 'dairy-1'], {
    charts: params.charts,
    meta: { canSelfApprove: true, otherCheckersCount: 0 },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <RateChartsModuleView
        session={session}
        gates={gates}
        rateChartsQuery={{
          data: params.charts,
          isLoading: false,
          isError: false,
          refetch: jest.fn(async () => {}),
        }}
        LoadingView={null}
        ErrorView={() => null}
      />
    </QueryClientProvider>
  );
}

function createEncryptedOfflineDb() {
  const adapter = new BaseSqliteStorageAdapter(new NodeSqliteDriver(':memory:'), {
    kind: 'node-sqlite',
    storageName: ':memory:',
  });
  Object.defineProperty(adapter, 'isEncryptedAtRest', { value: true });
  Object.defineProperty(adapter, 'strictNonSensitiveAllowlistEnforced', { value: false });
  return new OfflineDatabase(adapter);
}

describe('Expo Mobile Category-Aware Milk Measurement & Rate Matching Parity', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    clearApiDiagnostics();
  });

  it('1. resolveStaffModuleQueryGates enables rate chart lookup on milk-collection for intake operators', () => {
    const intakeOnlySession = {
      token: 'tok-intake',
      actorType: 'STAFF' as const,
      role: 'COLLECTION_OPERATOR',
      status: 'APPROVED',
      dairyId: 'dairy-1',
      centerId: 'center-a',
      hasGlobalScope: false,
      centerIds: ['center-a'],
      permissions: ['collections:intake'],
    } as any;
    const gates = resolveStaffModuleQueryGates({
      moduleId: 'milk-collection',
      session: intakeOnlySession,
    });
    expect(gates.canQueryRateCharts).toBe(true);
  });

  it('2. Same global config supports COW FAT_SNF_DEGREE and BUFFALO FAT_SNF simultaneously without false global-axis mismatch', () => {
    const sharedCfg = {
      organizationId: 'dairy-1',
      centerId: null,
      versionNumber: 9,
      pricingAxesMode: 'FAT_SNF', // Global policy fallback must NOT dictate COW or BUFFALO charts
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true, // Must NOT force Degree on BUFFALO FAT_SNF
      degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
      degreeUnit: 'CLR',
      measurementUnit: 'LITERS',
    };
    const charts = [
      {
        chartId: 'c-cow-clr',
        versionId: 'v-cow-4',
        name: 'Cow CLR Chart',
        milkCategory: 'COW',
        pricingType: 'TWO_AXIS_FORMULA',
        axesMode: 'FAT_SNF_DEGREE',
        centerId: 'center-a',
        centerScope: 'CENTER_SPECIFIC',
        versionNumber: 4,
        versionStatus: 'PUBLISHED',
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
        isApproved: true,
        isActive: true,
      },
      {
        chartId: 'c-buf-snf',
        versionId: 'v-buf-2',
        name: 'Buffalo SNF Chart',
        milkCategory: 'BUFFALO',
        pricingType: 'TWO_AXIS_FORMULA',
        axesMode: 'FAT_SNF',
        centerId: null,
        centerScope: 'ORGANIZATION_WIDE',
        versionNumber: 2,
        versionStatus: 'PUBLISHED',
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
        isApproved: true,
        isActive: true,
      },
    ];

    const collectionHtml = makeHydratedCollectionHtml({ cfg: sharedCfg, charts });
    expect(collectionHtml).toContain('COW · FAT_SNF_DEGREE · v4 · LITERS');
    expect(collectionHtml).toContain('SNF % * (Required for Rate)');
    expect(collectionHtml).toContain('Degree (CLR) * (Required for Rate)');
    expect(collectionHtml).not.toContain('Blocked:');
    expect(collectionHtml).not.toContain('mismatches dairy configuration');

    const orgCharts = [
      {
        ...charts[0],
        centerId: null,
        centerScope: 'ORGANIZATION_WIDE',
      },
      charts[1],
    ];
    // RateChartsModuleView must NOT report false mismatch when COW & BUFFALO axes differ
    const rateChartsHtml = makeHydratedRateChartsHtml({ cfg: sharedCfg, charts: orgCharts });
    expect(rateChartsHtml).not.toContain('Config Mismatch:');
    expect(rateChartsHtml).not.toContain('mismatches dairy configuration');
    expect(rateChartsHtml).not.toContain('Config Axes:');
    expect(rateChartsHtml).toContain('Capture: FAT On · SNF On · CLR On');
    expect(rateChartsHtml).toContain('COW: FAT_SNF_DEGREE v4');
    expect(rateChartsHtml).toContain('BUFFALO: FAT_SNF v2');

    // Also verify org-wide header does not falsely claim a center-a-only override is org-wide active
    const mixedScopeHtml = makeHydratedRateChartsHtml({ cfg: sharedCfg, charts });
    expect(mixedScopeHtml).not.toContain('Config Mismatch:');
    expect(mixedScopeHtml).toContain('COW: MISSING');
    expect(mixedScopeHtml).toContain('BUFFALO: FAT_SNF v2');
  });

  it('3. Degree ON globally with degreeUsedForRate=true is NOT required for BUFFALO FAT_SNF chart', () => {
    const captureOnlyCfg = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: false,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: false,
    };
    const bufReqs = resolveCategoryMeasurementRequirements({
      config: captureOnlyCfg,
      chart: {
        chartId: 'c-buf-2',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        versionNumber: 2,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
      },
      milkCategory: 'BUFFALO',
      referenceDate: '2026-12-27',
    });
    expect(bufReqs.isCollectionBlocked).toBe(false);
    expect(bufReqs.degreeEnabled).toBe(true);
    expect(bufReqs.degreeUsedForRate).toBe(false);
    expect(bufReqs.degreeRequired).toBe(false);

    // Even when raw config carries degreeUsedForRate=true, passing chartAxesMode='FAT_SNF' keeps Buffalo valid without CLR
    const check = validateMeasurementInputsAgainstConfig({
      config: { ...captureOnlyCfg, degreeUsedForRate: true, snfUsedForRate: true },
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.5,
      snfPercentage: 9.0,
      degreeValue: null,
      chartAxesMode: 'FAT_SNF',
    });
    expect(check.isValid).toBe(true);
    expect(check.normalized.degreeValue).toBeNull();
  });

  it('4. Degree OFF globally while COW chart requires Degree hides disabled CLR input and blocks collection visibly', () => {
    const html = makeHydratedCollectionHtml({
      cfg: {
        organizationId: 'dairy-1',
        centerId: null,
        versionNumber: 3,
        pricingAxesMode: 'FAT_SNF',
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: true,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
        measurementUnit: 'LITERS',
      },
      charts: [
        {
          chartId: 'c-cow-clr',
          name: 'Cow CLR',
          milkCategory: 'COW',
          axesMode: 'FAT_SNF_DEGREE',
          centerId: 'center-a',
          versionNumber: 5,
          isActive: true,
          isApproved: true,
          lifecycleStatus: 'PUBLISHED',
          status: 'ACTIVE',
        },
      ],
    });
    expect(html).not.toContain('(Disabled in Global Config)');
    expect(html).not.toContain('Required by Chart • Disabled Globally');
    expect(html).not.toContain('Degree (CLR) Off');
    expect(html).not.toContain('SNF Off');
    expect(html).toContain('FAT On (Always Required) · SNF On');
    expect(html).toContain('Blocked: Configuration conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT)');
    expect(html).toContain('disabled');

    const rateHtml = makeHydratedRateChartsHtml({
      cfg: {
        organizationId: 'dairy-1',
        fatEnabled: true,
        snfEnabled: true,
        degreeEnabled: false,
        pricingAxesMode: 'FAT_SNF',
      },
      charts: [
        {
          chartId: 'c-cow-clr',
          name: 'Cow CLR',
          milkCategory: 'COW',
          pricingType: 'TWO_AXIS_FORMULA',
          axesMode: 'FAT_SNF_DEGREE',
          centerId: null,
          centerScope: 'ORGANIZATION_WIDE',
          versionNumber: 5,
          versionStatus: 'PUBLISHED',
          lifecycleStatus: 'PUBLISHED',
          status: 'ACTIVE',
          isApproved: true,
          isActive: true,
        },
      ],
    });
    expect(rateHtml).toContain('Conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT):');
    expect(rateHtml).toContain('requires Degree (CLR), but Degree capture is disabled');
    expect(rateHtml).not.toContain('mismatches dairy configuration');
  });

  it('5. SNF OFF globally while selected chart requires SNF hides disabled SNF input and blocks collection cleanly', () => {
    const html = makeHydratedCollectionHtml({
      cfg: {
        organizationId: 'dairy-1',
        centerId: null,
        versionNumber: 4,
        pricingAxesMode: 'FAT_ONLY',
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: false,
        snfRequired: false,
        snfUsedForRate: false,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
        measurementUnit: 'LITERS',
      },
      charts: [
        {
          chartId: 'c-cow-snf',
          name: 'Cow SNF Chart',
          milkCategory: 'COW',
          axesMode: 'FAT_SNF',
          centerId: 'center-a',
          versionNumber: 2,
          isActive: true,
          isApproved: true,
          lifecycleStatus: 'PUBLISHED',
          status: 'ACTIVE',
        },
      ],
    });
    expect(html).not.toContain('(Disabled in Global Config)');
    expect(html).not.toContain('Required by Chart • Disabled Globally');
    expect(html).not.toContain('Degree (CLR) Off');
    expect(html).not.toContain('SNF Off');
    expect(html).not.toContain('data-label="SNF %');
    expect(html).not.toContain('data-label="Degree (CLR)');
    expect(html).toContain('FAT On (Always Required)');
    expect(html).toContain('Blocked: Configuration conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT)');
  });

  it('6. Fat cannot be disabled even if a malformed config payload reports fatEnabled=false', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: {
          activeConfig: {
            organizationId: 'dairy-1',
            fatEnabled: false,
            fatRequired: false,
            fatUsedForRate: false,
            snfEnabled: false,
            snfRequired: false,
            snfUsedForRate: false,
            degreeEnabled: false,
            degreeRequired: false,
            degreeUsedForRate: false,
            measurementUnit: 'LITERS',
          },
        },
      },
    } as any);

    const cfg = await dairyBusinessService.getDairyMeasurementConfig('dairy-1');
    expect(cfg.fatEnabled).toBe(true);
    expect(cfg.fatRequired).toBe(true);
    expect(cfg.fatUsedForRate).toBe(true);

    const html = makeHydratedCollectionHtml({
      cfg: {
        ...cfg,
        fatEnabled: false,
        fatRequired: false,
        fatUsedForRate: false,
      },
      charts: [
        {
          chartId: 'c-fat-only',
          name: 'Cow Fat Only',
          milkCategory: 'COW',
          axesMode: 'FAT_ONLY',
          centerId: 'center-a',
          versionNumber: 1,
          isActive: true,
          isApproved: true,
          lifecycleStatus: 'PUBLISHED',
          status: 'ACTIVE',
        },
      ],
    });
    expect(html).toContain('FAT On (Always Required)');
    expect(html).toContain('FAT % *');
  });

  it('7. Switching COW -> BUFFALO updates requirements and ensures mobile preview & intake send no fabricated fields and preserve provenance', async () => {
    const controller = new AbortController();
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        data: {
          milkCategory: 'BUFFALO',
          rateChartId: 'c-buf-2',
          rateChartVersionId: 'v-buf-2',
          rateChartVersion: 2,
          axesMode: 'FAT_SNF',
          fatPercentage: 6.5,
          snfPercentage: 9.0,
          degreeValue: null,
          weightLiters: 10,
          ratePerLiter: 52.35,
          totalAmount: 523.5,
          calculationRule: 'FORMULA',
        },
      },
    } as any);

    const preview = await dairyBusinessService.previewMilkRate(
      {
        milkCategory: 'BUFFALO',
        fatPercentage: 6.5,
        snfPercentage: 9.0,
        degreeValue: null,
        weightLiters: 10,
        centerId: 'center-a',
      },
      { signal: controller.signal }
    );
    expect(preview.axesMode).toBe('FAT_SNF');
    expect(preview.rateChartVersion).toBe(2);
    expect(postSpy).toHaveBeenCalledWith(
      '/rate-charts/preview',
      {
        milkCategory: 'BUFFALO',
        fatPercentage: 6.5,
        snfPercentage: 9.0,
        weightLiters: 10,
        centerId: 'center-a',
      },
      { signal: controller.signal }
    );

    postSpy.mockResolvedValueOnce({
      data: {
        success: true,
        receiptNumber: 'RCP-COW-CLR-1',
        customerId: 'cust-1',
        farmerCode: 'F10',
        farmerName: 'Anil',
        data: {
          id: 'txn-1',
          totalAmount: 472.0,
          appliedRatePerLiter: 47.2,
          rateChartVersion: 4,
          rateChartVersionId: 'v-cow-4',
          axesMode: 'FAT_SNF_DEGREE',
          measurementUnit: 'LITERS',
          fatPercentage: 4.2,
          snfPercentage: 8.5,
          clrDensity: 29.0,
        },
      },
    } as any);

    const intake = await dairyBusinessService.createMilkIntake({
      customerId: 'cust-1',
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.2,
      snfPercentage: 8.5,
      degreeValue: 29.0,
      measurementUnit: 'LITERS',
      measurementSource: 'MACHINE',
      provenance: {
        weightSource: 'SCALE',
        fatSource: 'ANALYZER',
        snfSource: 'ANALYZER',
        clrSource: 'ANALYZER',
        manualOverride: false,
        rawAnalyzerFrame: '(04200850290000000000000000000)',
        analyzerDeviceId: 'DFARM-ESP32-01',
      },
    });
    expect(intake.axesMode).toBe('FAT_SNF_DEGREE');
    expect(intake.rateChartVersion).toBe(4);
    expect(intake.clrDensity).toBe(29.0);
    expect(postSpy.mock.calls[1][1]).toEqual(
      expect.objectContaining({
        milkCategory: 'COW',
        degreeValue: 29.0,
        provenance: expect.objectContaining({
          fatSource: 'ANALYZER',
          snfSource: 'ANALYZER',
          clrSource: 'ANALYZER',
          rawAnalyzerFrame: '(04200850290000000000000000000)',
          analyzerDeviceId: 'DFARM-ESP32-01',
        }),
      })
    );
  });

  it('8. Aborted preview requests are classified as cancellations, never false network errors', () => {
    const canceledErr = { name: 'CanceledError', code: 'ERR_CANCELED', message: 'canceled' };
    expect(isRequestCanceledError(canceledErr)).toBe(true);
    const normalized = normalizeApiClientError(canceledErr);
    expect(normalized.code).toBe('REQUEST_CANCELED');
    expect(normalized.isCanceled).toBe(true);
    expect(normalized.isNetworkError).toBe(false);
    expect(getRecentApiDiagnostics()).toHaveLength(0);
  });

  it('9. OCR extraction does not force global targetAxesMode and preserves detected source category & axes', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        data: {
          provider: 'QWEN_VL',
          modelId: 'qwen-vl-max',
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          detectedMilkCategory: 'BUFFALO',
          detectedAxesMode: 'FAT_SNF',
          categoryMismatch: false,
          axesMismatch: false,
          sourceDocumentTitle: 'म्हैस दूध दरपत्रक',
          printedEffectiveDate: '2026-12-20',
          warnings: [],
          cells: [
            {
              fatPercentage: 6.5,
              snfPercentage: 9.0,
              degreePercentage: null,
              ratePerUnit: 52.0,
              confidence: 0.99,
              status: 'VALID',
              reasons: [],
            },
          ],
        },
      },
    } as any);

    const ocrRes = await dairyBusinessService.extractRateChartOcr({
      fileBase64: 'AAA=',
      mimeType: 'image/png',
      fileName: 'buffalo-chart.png',
      centerId: 'center-a',
    });

    const sentBody = postSpy.mock.calls[0][1] as Record<string, unknown>;
    expect(sentBody.targetAxesMode).toBeUndefined();
    expect(sentBody.milkCategory).toBeUndefined();
    expect(ocrRes.detectedMilkCategory).toBe('BUFFALO');
    expect(ocrRes.detectedAxesMode).toBe('FAT_SNF');
    expect(ocrRes.sourceDocumentTitle).toBe('म्हैस दूध दरपत्रक');
    expect(ocrRes.printedEffectiveDate).toBe('2026-12-20');
  });

  it('10. Offline SQLite keeps versioned COW/BUFFALO charts separate, matches authoritative pricing, and never reprices historical records', async () => {
    const db = createEncryptedOfflineDb();
    await db.initialize();
    const ops = new OfflineBusinessOperations(
      db,
      new OfflineEntityRepository(db),
      new OutboxRepository(db),
      new ConflictRepository(db)
    );

    // Cache COW v1 (historical), COW v2 (active FAT_SNF_DEGREE), and BUFFALO v1 (active FAT_SNF)
    await ops.cacheRateChartSnapshot(STAFF_CTX, {
      chartId: 'c-cow',
      versionId: 'v-cow-1',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      versionNumber: 1,
      pricingType: 'TWO_AXIS_FORMULA',
      axesMode: 'FAT_SNF',
      lifecycleStatus: 'PUBLISHED',
      isApproved: true,
      isActive: true,
      baseRate: 35.0,
      baseFat: 3.5,
      baseSnf: 8.5,
      fatFactor: 4.0,
      snfFactor: 1.5,
      effectiveFrom: '2026-01-01',
    });
    await ops.cacheRateChartSnapshot(STAFF_CTX, {
      chartId: 'c-cow',
      versionId: 'v-cow-2',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      versionNumber: 2,
      pricingType: 'TWO_AXIS_FORMULA',
      axesMode: 'FAT_SNF_DEGREE',
      lifecycleStatus: 'PUBLISHED',
      isApproved: true,
      isActive: true,
      baseRate: 38.0,
      baseFat: 3.5,
      baseSnf: 8.5,
      baseDegree: 28.0,
      fatFactor: 4.2,
      snfFactor: 1.8,
      degreeFactor: 0.5,
      effectiveFrom: '2026-12-01',
    });
    await ops.cacheRateChartSnapshot(STAFF_CTX, {
      chartId: 'c-buf',
      versionId: 'v-buf-1',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'BUFFALO',
      measurementUnit: 'LITERS',
      versionNumber: 1,
      pricingType: 'TWO_AXIS_FORMULA',
      axesMode: 'FAT_SNF',
      lifecycleStatus: 'PUBLISHED',
      isApproved: true,
      isActive: true,
      baseRate: 49.3,
      baseFat: 6.0,
      baseSnf: 8.5,
      fatFactor: 5.5,
      snfFactor: 2.1,
      effectiveFrom: '2026-12-01',
    });

    const captureCfg = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: false,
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

    // Active COW v2 requires CLR and matches shared authoritative engine identically
    await expect(
      ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
        config: captureCfg,
        centerId: STAFF_CTX.centerId!,
        milkCategory: 'COW',
        measurementUnit: 'LITERS',
        netWeight: 10,
        fatPercentage: 4.0,
        snfPercentage: 8.5,
        degreeValue: null,
        businessDate: '2026-12-27',
      })
    ).rejects.toThrow('MISSING_REQUIRED_MEASUREMENT');

    const cowPriced = await ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
      config: captureCfg,
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      netWeight: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      degreeValue: 30.0,
      businessDate: '2026-12-27',
    });
    const cowExpected = calculateAuthoritativeMilkPrice({
      chart: {
        chartId: 'c-cow',
        versionId: 'v-cow-2',
        versionNumber: 2,
        milkCategory: 'COW',
        pricingType: 'TWO_AXIS_FORMULA',
        axesMode: 'FAT_SNF_DEGREE',
        baseRate: 38.0,
        baseFat: 3.5,
        baseSnf: 8.5,
        baseDegree: 28.0,
        fatFactor: 4.2,
        snfFactor: 1.8,
        degreeFactor: 0.5,
      },
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      degreeValue: 30.0,
    });
    expect(cowPriced.rateChartVersion).toBe(2);
    expect(cowPriced.axesMode).toBe('FAT_SNF_DEGREE');
    expect(cowPriced.ratePerLiter).toBe(cowExpected.ratePerLiter);
    expect(cowPriced.totalAmount).toBe(cowExpected.totalAmount);

    // Active BUFFALO v1 does NOT require CLR
    const bufPriced = await ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
      config: captureCfg,
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'BUFFALO',
      measurementUnit: 'LITERS',
      netWeight: 10,
      fatPercentage: 6.5,
      snfPercentage: 9.0,
      degreeValue: null,
      businessDate: '2026-12-27',
    });
    expect(bufPriced.rateChartVersion).toBe(1);
    expect(bufPriced.axesMode).toBe('FAT_SNF');

    // Exact historical lookup resolves COW v1 — NEVER repriced with v2
    const histCowV1 = await ops.calculateProvisionalOfflineMilkPrice(STAFF_CTX, {
      config: captureCfg,
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      netWeight: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      degreeValue: null,
      businessDate: '2026-12-27',
      pinnedVersionId: 'v-cow-1',
    });
    expect(histCowV1.rateChartVersion).toBe(1);
    expect(histCowV1.axesMode).toBe('FAT_SNF');

    const queued = await ops.enqueueProvisionalMilkCollection(STAFF_CTX, {
      customerId: 'cust-1',
      centerId: STAFF_CTX.centerId!,
      milkCategory: 'COW',
      measurementUnit: 'LITERS',
      netWeight: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      degreeValue: 30.0,
      rateChartVersion: cowPriced.rateChartVersion,
      rateChartVersionId: cowPriced.rateChartVersionId,
      axesMode: cowPriced.axesMode,
      appliedRatePerUnit: cowPriced.ratePerLiter,
      businessDate: '2026-12-27',
      shiftType: 'MORNING',
    });
    const payload = JSON.parse(queued.event.payloadJson);
    expect(payload.degreeValue).toBe(30);
    expect(payload.rateChartVersionId).toBe('v-cow-2');
    expect(payload.axesMode).toBe('FAT_SNF_DEGREE');

    await db.close();
  });

  it('11. MilkCollectionModuleView prevents stale COW preview from displaying after switching to BUFFALO', () => {
    const sharedCfg = {
      organizationId: 'dairy-1',
      centerId: null,
      versionNumber: 9,
      pricingAxesMode: 'FAT_SNF_DEGREE',
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true,
      measurementUnit: 'LITERS',
    };
    const charts = [
      {
        chartId: 'c-cow-clr',
        name: 'Cow CLR',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        centerId: 'center-a',
        versionNumber: 4,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
      },
      {
        chartId: 'c-buf-snf',
        name: 'Buffalo SNF',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        centerId: 'center-a',
        versionNumber: 2,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
      },
    ];

    // Mock initial category state to BUFFALO while a stale COW preview object is present
    const origUseState = React.useState;
    const useStateSpy = jest.spyOn(React, 'useState').mockImplementation((init: any) => {
      if (init === 'COW') {
        return origUseState('BUFFALO');
      }
      if (init === null && useStateSpy.mock.calls.filter((c) => c[0] === null).length === 2) {
        // Inject stale COW preview result into previewResult state slot
        return origUseState({
          milkCategory: 'COW',
          rateChartId: 'c-cow-clr',
          rateChartVersionId: 'v-cow-4',
          rateChartVersion: 4,
          axesMode: 'FAT_SNF_DEGREE',
          fatPercentage: 4.2,
          snfPercentage: 8.5,
          degreeValue: 29.0,
          weightLiters: 10,
          ratePerLiter: 44.44,
          totalAmount: 444.4,
        });
      }
      return origUseState(init);
    });

    try {
      const html = makeHydratedCollectionHtml({ cfg: sharedCfg, charts });
      // Must show BUFFALO FAT_SNF v2 requirements — NEVER stale COW FAT_SNF_DEGREE v4 or ₹444.40!
      expect(html).toContain('BUFFALO · FAT_SNF · v2 · LITERS');
      expect(html).toContain('Degree (CLR) (Optional / Info Only)');
      expect(html).not.toContain('COW · FAT_SNF_DEGREE');
      expect(html).not.toContain('444.40');
      expect(html).not.toContain('44.44');
    } finally {
      useStateSpy.mockRestore();
    }
  });

  it('12. RateChartsModuleView OCR tab does not claim axes follow global config and supports independent reviewed axes', () => {
    const origUseState = React.useState;
    const useStateSpy = jest.spyOn(React, 'useState').mockImplementation((init: any) => {
      if (init === 'OVERVIEW') {
        return origUseState('OCR');
      }
      return origUseState(init);
    });
    try {
      const html = makeHydratedRateChartsHtml({
        cfg: {
          organizationId: 'dairy-1',
          versionNumber: 5,
          pricingAxesMode: 'FAT_SNF_DEGREE',
          fatEnabled: true,
          snfEnabled: true,
          degreeEnabled: true,
        },
        charts: [
          {
            chartId: 'c-buf',
            name: 'Buffalo SNF',
            milkCategory: 'BUFFALO',
            pricingType: 'GRID',
            axesMode: 'FAT_SNF',
            centerId: null,
            centerScope: 'ORGANIZATION_WIDE',
            versionNumber: 2,
            versionStatus: 'PUBLISHED',
            lifecycleStatus: 'PUBLISHED',
            status: 'ACTIVE',
            isApproved: true,
            isActive: true,
          },
        ],
      });
      expect(html).toContain('detected independently of global target configuration');
      expect(html).toContain('Reviewed Draft Category');
      expect(html).toContain('Reviewed Draft Pricing Axes');
      expect(html).not.toContain('Axes follow your active Measurement');
      expect(html).not.toContain('Config Axes:');
    } finally {
      useStateSpy.mockRestore();
    }
  });
});

function makeUnsignedJwt(payload: Record<string, unknown>): string {
  const b64url = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/=+$/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.sig`;
}

function makeOwnerSession(params: {
  role: 'DAIRY_OWNER' | 'PRIMARY_DAIRY_ADMIN';
  centerId?: string | null;
  centerIds?: string[];
  jwtCenterId?: string | null;
  dairyId?: string;
}) {
  const dairyId = params.dairyId || 'dairy-1';
  const token = makeUnsignedJwt({
    actorType: 'STAFF',
    role: params.role,
    organizationId: dairyId,
    ...(params.jwtCenterId ? { centerId: params.jwtCenterId } : {}),
  });
  return {
    token,
    actorType: 'STAFF' as const,
    role: params.role,
    status: 'APPROVED',
    dairyId,
    dairyName: 'Sahyadri Dairy',
    centerId: params.centerId ?? null,
    centerName: params.centerId ? `Center ${params.centerId}` : null,
    centerIds: params.centerIds ?? [],
    hasGlobalScope: true,
    permissions: [
      'collections:intake',
      'collections:read',
      'collections:view_all',
      'sessions:active',
      'sessions:open',
      'sessions:manage',
      'customers:read',
      'rate_charts:read',
      'dairy:manage_config',
      'reports:dairy_read',
    ],
  } as any;
}

function renderOwnerCollection(params: {
  session: any;
  activeSessionData?: any;
  activeSessionLoading?: boolean;
  activeSessionError?: boolean;
  queryClient?: QueryClient;
  cacheScopeKey?: string;
  cfg?: Record<string, unknown> | null;
  charts?: Array<Record<string, unknown>> | null;
}) {
  const gates = resolveStaffModuleQueryGates({
    moduleId: 'milk-collection',
    session: params.session,
  });
  const qc =
    params.queryClient ||
    new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (params.cacheScopeKey && params.cfg) {
    qc.setQueryData(
      ['phase6-measurement-config', params.session.dairyId, params.cacheScopeKey],
      params.cfg
    );
  }
  if (params.cacheScopeKey && params.charts) {
    qc.setQueryData(
      ['phase6-intake-active-charts', params.session.dairyId, params.cacheScopeKey],
      params.charts
    );
  }
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MilkCollectionModuleView
        session={params.session}
        gates={gates}
        isWide={false}
        scopeSubtitle={params.session.centerName || 'Organization-Wide'}
        activeSessionQuery={{
          data: params.activeSessionData,
          isLoading: Boolean(params.activeSessionLoading),
          isError: Boolean(params.activeSessionError),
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
  return { html, qc, gates };
}

describe('Owner Collection Dynamic Measurement & Center-Scope Parity (Mobile <-> Web)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    clearApiDiagnostics();
    sharedCollectionHardwareOrchestrator.clearAttemptReadings();
  });

  afterEach(() => {
    sharedCollectionHardwareOrchestrator.clearAttemptReadings();
  });

  it('13. Exact backend API payload mapping keeps SNF & Degree OFF when explicitly false, accepts explicit ON, and preserves org-wide scope', async () => {
    const getSpy = jest.spyOn(apiClient, 'get');

    // Exact envelope from spec: SNF=false, Degree=false
    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          activeConfig: {
            versionNumber: 12,
            centerId: 'center-a',
            fatEnabled: true,
            fatRequired: true,
            fatUsedForRate: true,
            snfEnabled: false,
            snfRequired: false,
            snfUsedForRate: false,
            degreeEnabled: false,
            degreeRequired: false,
            degreeUsedForRate: false,
            degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
            degreeUnit: 'CLR',
            measurementUnit: 'LITERS',
          },
          source: 'ACTIVE_TENANT_CONFIG',
        },
      },
    } as any);

    const disabledCfg = await dairyBusinessService.getDairyMeasurementConfig('dairy-1', 'center-a');
    expect(disabledCfg.versionNumber).toBe(12);
    expect(disabledCfg.centerId).toBe('center-a');
    expect(disabledCfg.configScope).toBe('CENTER_SPECIFIC');
    expect(disabledCfg.fatEnabled).toBe(true);
    expect(disabledCfg.fatRequired).toBe(true);
    expect(disabledCfg.snfEnabled).toBe(false);
    expect(disabledCfg.snfRequired).toBe(false);
    expect(disabledCfg.snfUsedForRate).toBe(false);
    expect(disabledCfg.degreeEnabled).toBe(false);
    expect(disabledCfg.degreeRequired).toBe(false);
    expect(disabledCfg.degreeUsedForRate).toBe(false);
    expect(disabledCfg.degreeFieldMeaning).toBe('CLR_LACTOMETER_DEGREE');
    expect(disabledCfg.degreeUnit).toBe('CLR');
    expect(disabledCfg.pricingAxesMode).toBeNull();
    expect(disabledCfg.source).toBe('ACTIVE_TENANT_CONFIG');

    // Explicitly enabled SNF & Degree envelope with org-wide fallback (centerId: null must NOT be stamped as 'center-a')
    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          activeConfig: {
            organizationId: 'dairy-1',
            versionNumber: 13,
            centerId: null,
            fatEnabled: true,
            fatRequired: true,
            fatUsedForRate: true,
            snfEnabled: true,
            snfRequired: false,
            snfUsedForRate: false,
            degreeEnabled: true,
            degreeRequired: false,
            degreeUsedForRate: false,
            degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
            degreeUnit: 'CLR',
            measurementUnit: 'KG',
          },
          source: 'ACTIVE_TENANT_CONFIG',
        },
      },
    } as any);

    const enabledOrgCfg = await dairyBusinessService.getDairyMeasurementConfig('dairy-1', 'center-a');
    expect(enabledOrgCfg.versionNumber).toBe(13);
    expect(enabledOrgCfg.centerId).toBeNull();
    expect(enabledOrgCfg.configScope).toBe('ORGANIZATION_WIDE');
    expect(enabledOrgCfg.snfEnabled).toBe(true);
    expect(enabledOrgCfg.snfRequired).toBe(false);
    expect(enabledOrgCfg.degreeEnabled).toBe(true);
    expect(enabledOrgCfg.degreeRequired).toBe(false);
    expect(enabledOrgCfg.measurementUnit).toBe('KG');
  });

  it('14. Missing config fields, missing activeConfig, and conflicting booleans fail closed instead of enabling SNF', async () => {
    const getSpy = jest.spyOn(apiClient, 'get');

    // Missing snfEnabled & degreeEnabled (must NEVER silently turn SNF ON)
    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          activeConfig: {
            versionNumber: 12,
            fatEnabled: true,
            pricingAxesMode: 'FAT_SNF_DEGREE',
          },
          source: 'ACTIVE_TENANT_CONFIG',
        },
      },
    } as any);
    await expect(dairyBusinessService.getDairyMeasurementConfig('dairy-1')).rejects.toThrow(
      MeasurementConfigLoadError
    );

    // snfEnabled=true without explicit snfRequired
    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          activeConfig: {
            versionNumber: 12,
            fatEnabled: true,
            snfEnabled: true,
            degreeEnabled: false,
          },
        },
      },
    } as any);
    await expect(dairyBusinessService.getDairyMeasurementConfig('dairy-1')).rejects.toMatchObject({
      code: 'SCHEMA_ERROR',
    });

    // Missing activeConfig
    getSpy.mockResolvedValueOnce({
      data: { success: true, data: {} },
    } as any);
    await expect(dairyBusinessService.getDairyMeasurementConfig('dairy-1')).rejects.toMatchObject({
      code: 'MISSING_CONFIG',
    });

    // snfRequired=true while snfEnabled=false
    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          activeConfig: {
            versionNumber: 12,
            fatEnabled: true,
            snfEnabled: false,
            snfRequired: true,
            degreeEnabled: false,
            degreeRequired: false,
          },
        },
      },
    } as any);
    await expect(dairyBusinessService.getDairyMeasurementConfig('dairy-1')).rejects.toMatchObject({
      code: 'SCHEMA_ERROR',
    });

    // Server SCHEMA_NOT_READY diagnostic
    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          source: 'SCHEMA_NOT_READY',
          activeConfig: null,
        },
      },
    } as any);
    await expect(dairyBusinessService.getDairyMeasurementConfig('dairy-1')).rejects.toMatchObject({
      code: 'SCHEMA_NOT_READY',
    });
  });

  it('15. Owner operational center resolution handles org-wide, Center A, switching to Center B, no active center, and inconsistent fail-closed cases', () => {
    const ownerOrgWide = makeOwnerSession({ role: 'DAIRY_OWNER', centerId: null, centerIds: [] });
    const ownerScope = resolveStaffDataScope(ownerOrgWide);
    expect(ownerScope.isOrganizationWide).toBe(true);
    expect(ownerScope.verifiedCenterId).toBeNull();

    // Active session Center A overrides null verifiedCenterId for DAIRY_OWNER
    const parsedSessionA = parseActiveSessionPayload({
      success: true,
      isCollectionOpen: true,
      data: {
        id: 'ses-a',
        sessionCode: 'SH-A',
        organizationId: 'dairy-1',
        centerId: 'center-a',
        businessDate: '2026-12-27',
        shift: 'MORNING',
        status: 'OPEN',
        totals: { transactionCount: 1, totalLiters: 10, totalAmount: 450 },
      },
    });
    expect(parsedSessionA.centerId).toBe('center-a');
    expect(parsedSessionA.activeSession?.centerId).toBe('center-a');
    expect(parsedSessionA.activeSession?.organizationId).toBe('dairy-1');

    const centerARes = resolveOperationalCollectionCenter({
      dataScope: ownerScope,
      sessionDairyId: 'dairy-1',
      activeSessionOrganizationId: parsedSessionA.activeSession?.organizationId,
      activeSessionCenterId: parsedSessionA.activeSession?.centerId,
    });
    expect(centerARes.isValid).toBe(true);
    expect(centerARes.centerId).toBe('center-a');
    expect(centerARes.scopeKey).toBe('center-a');
    expect(centerARes.source).toBe('ACTIVE_SESSION');

    // Switching to Center B resolves Center B strictly
    const centerBRes = resolveOperationalCollectionCenter({
      dataScope: ownerScope,
      sessionDairyId: 'dairy-1',
      activeSessionOrganizationId: 'dairy-1',
      activeSessionCenterId: 'center-b',
    });
    expect(centerBRes.isValid).toBe(true);
    expect(centerBRes.centerId).toBe('center-b');
    expect(centerBRes.scopeKey).toBe('center-b');

    // No active center -> organization-wide fallback
    const orgRes = resolveOperationalCollectionCenter({
      dataScope: ownerScope,
      sessionDairyId: 'dairy-1',
    });
    expect(orgRes.isValid).toBe(true);
    expect(orgRes.centerId).toBeNull();
    expect(orgRes.scopeKey).toBe('ORG_WIDE');
    expect(orgRes.isOrganizationWide).toBe(true);

    // Closed window top-level centerId preserved
    const closedCenterA = parseActiveSessionPayload({
      success: true,
      data: null,
      session: null,
      centerId: 'center-a',
      isCollectionOpen: false,
      schedule: { businessDate: '2026-12-27', nextWindowLabel: 'Evening shift opens at 16:00' },
    });
    expect(closedCenterA.isCollectionOpen).toBe(false);
    expect(closedCenterA.centerId).toBe('center-a');

    // Inconsistent Owner center context (session center-a vs active session center-b) -> fail closed
    const primaryAdminCenterA = makeOwnerSession({
      role: 'PRIMARY_DAIRY_ADMIN',
      centerId: 'center-a',
      centerIds: ['center-a', 'center-b'],
    });
    const conflictRes = resolveOperationalCollectionCenter({
      dataScope: resolveStaffDataScope(primaryAdminCenterA),
      sessionDairyId: 'dairy-1',
      activeSessionOrganizationId: 'dairy-1',
      activeSessionCenterId: 'center-b',
    });
    expect(conflictRes.isValid).toBe(false);
    expect(conflictRes.scopeKey).toBe('INVALID');

    // Cross-dairy active session -> fail closed
    const crossDairyRes = resolveOperationalCollectionCenter({
      dataScope: ownerScope,
      sessionDairyId: 'dairy-1',
      activeSessionOrganizationId: 'dairy-999',
      activeSessionCenterId: 'center-a',
    });
    expect(crossDairyRes.isValid).toBe(false);

    // Unassigned centerId for Owner with explicit centerIds -> fail closed
    const restrictedOwner = makeOwnerSession({
      role: 'DAIRY_OWNER',
      centerId: null,
      centerIds: ['center-a', 'center-b'],
    });
    const unassignedRes = resolveOperationalCollectionCenter({
      dataScope: resolveStaffDataScope(restrictedOwner),
      sessionDairyId: 'dairy-1',
      activeSessionOrganizationId: 'dairy-1',
      activeSessionCenterId: 'center-z',
    });
    expect(unassignedRes.isValid).toBe(false);
  });

  it('16. Owner Collection keeps Center A cached config completely isolated from Center B and Org-Wide caches', () => {
    const owner = makeOwnerSession({ role: 'DAIRY_OWNER', centerId: null, centerIds: [] });
    const sharedQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const cfgOrg = {
      organizationId: 'dairy-1',
      centerId: null,
      configScope: 'ORGANIZATION_WIDE',
      versionNumber: 1,
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: false,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      measurementUnit: 'LITERS',
      source: 'ACTIVE_TENANT_CONFIG',
    };
    const cfgCenterA = {
      ...cfgOrg,
      centerId: 'center-a',
      configScope: 'CENTER_SPECIFIC',
      versionNumber: 10,
      snfEnabled: false,
      snfRequired: false,
      degreeEnabled: false,
      degreeRequired: false,
    };
    const cfgCenterB = {
      ...cfgOrg,
      centerId: 'center-b',
      configScope: 'CENTER_SPECIFIC',
      versionNumber: 11,
      snfEnabled: true,
      snfRequired: false,
      degreeEnabled: true,
      degreeRequired: false,
    };
    const charts = [
      {
        chartId: 'c-org-cow',
        name: 'Org Cow SNF',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        centerId: null,
        versionNumber: 1,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
      },
      {
        chartId: 'c-a-cow',
        name: 'Center A Cow Fat Only',
        milkCategory: 'COW',
        axesMode: 'FAT_ONLY',
        centerId: 'center-a',
        versionNumber: 7,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
      },
      {
        chartId: 'c-b-cow',
        name: 'Center B Cow CLR',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        centerId: 'center-b',
        versionNumber: 9,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
      },
    ];

    sharedQc.setQueryData(['phase6-measurement-config', 'dairy-1', 'ORG_WIDE'], cfgOrg);
    sharedQc.setQueryData(['phase6-intake-active-charts', 'dairy-1', 'ORG_WIDE'], charts);
    sharedQc.setQueryData(['phase6-measurement-config', 'dairy-1', 'center-a'], cfgCenterA);
    sharedQc.setQueryData(['phase6-intake-active-charts', 'dairy-1', 'center-a'], charts);
    sharedQc.setQueryData(['phase6-measurement-config', 'dairy-1', 'center-b'], cfgCenterB);
    sharedQc.setQueryData(['phase6-intake-active-charts', 'dairy-1', 'center-b'], charts);

    // 1) Owner with no active center -> ORG_WIDE (FAT + SNF, no CLR, chart v1)
    const orgRender = renderOwnerCollection({
      session: owner,
      queryClient: sharedQc,
      activeSessionData: { isCollectionOpen: true, businessDate: '2026-12-27', activeSession: null, activeSessionAmount: 0 },
    });
    expect(orgRender.html).toContain('COW · FAT_SNF · v1 · LITERS');
    expect(orgRender.html).toContain('Global Capture (v1 · Org)');
    expect(orgRender.html).toContain('<rn-text>SNF % * (Required for Rate)</rn-text>');
    expect(orgRender.html).not.toContain('Degree (CLR)');

    // 2) Owner operating Center A -> Center A FAT_ONLY v7 (no SNF, no CLR)
    const centerARender = renderOwnerCollection({
      session: owner,
      queryClient: sharedQc,
      activeSessionData: {
        isCollectionOpen: true,
        businessDate: '2026-12-27',
        centerId: 'center-a',
        activeSession: {
          id: 's-a',
          sessionCode: 'SH-A',
          organizationId: 'dairy-1',
          centerId: 'center-a',
          date: '2026-12-27',
          shift: 'MORNING',
          status: 'OPEN',
          transactionCount: 0,
          totalQuantity: 0,
          quantityUnitSuffix: 'L',
        },
        activeSessionAmount: 0,
      },
    });
    expect(centerARender.html).toContain('COW · FAT_ONLY · v7 · LITERS');
    expect(centerARender.html).toContain('Operational Center: center-a');
    expect(centerARender.html).toContain('Global Capture (v10 · Center)');
    expect(centerARender.html).not.toContain('<rn-text>SNF %');
    expect(centerARender.html).not.toContain('Degree (CLR)');

    // 3) Owner switching to Center B -> Center B FAT_SNF_DEGREE v9 (Fat + SNF + CLR all shown; never reuses Center A cache!)
    const centerBRender = renderOwnerCollection({
      session: owner,
      queryClient: sharedQc,
      activeSessionData: {
        isCollectionOpen: true,
        businessDate: '2026-12-27',
        centerId: 'center-b',
        activeSession: {
          id: 's-b',
          sessionCode: 'SH-B',
          organizationId: 'dairy-1',
          centerId: 'center-b',
          date: '2026-12-27',
          shift: 'MORNING',
          status: 'OPEN',
          transactionCount: 0,
          totalQuantity: 0,
          quantityUnitSuffix: 'L',
        },
        activeSessionAmount: 0,
      },
    });
    expect(centerBRender.html).toContain('COW · FAT_SNF_DEGREE · v9 · LITERS');
    expect(centerBRender.html).toContain('Operational Center: center-b');
    expect(centerBRender.html).toContain('Global Capture (v11 · Center)');
    expect(centerBRender.html).toContain('<rn-text>SNF % * (Required for Rate)</rn-text>');
    expect(centerBRender.html).toContain('<rn-text>Degree (CLR) * (Required for Rate)</rn-text>');
    expect(centerBRender.html).toContain('Unit: CLR · Lactometer Degrees');

    // 4) Owner with inconsistent center context -> fail closed, no inputs rendered
    const inconsistentOwner = makeOwnerSession({
      role: 'PRIMARY_DAIRY_ADMIN',
      centerId: 'center-a',
      centerIds: ['center-a', 'center-b'],
    });
    const invalidRender = renderOwnerCollection({
      session: inconsistentOwner,
      queryClient: sharedQc,
      activeSessionData: {
        isCollectionOpen: true,
        businessDate: '2026-12-27',
        centerId: 'center-b',
        activeSession: {
          id: 's-b',
          sessionCode: 'SH-B',
          organizationId: 'dairy-1',
          centerId: 'center-b',
          date: '2026-12-27',
          shift: 'MORNING',
          status: 'OPEN',
          transactionCount: 0,
          totalQuantity: 0,
          quantityUnitSuffix: 'L',
        },
        activeSessionAmount: 0,
      },
    });
    expect(invalidRender.html).toContain('Center Context Conflict');
    expect(invalidRender.html).not.toContain('<rn-text>FAT %');
    expect(invalidRender.html).not.toContain('<rn-text>SNF %');
  });

  it('17. Loading state and config API failure render zero guessed measurement inputs and block submission', () => {
    const owner = makeOwnerSession({ role: 'PRIMARY_DAIRY_ADMIN', centerId: null, centerIds: [] });

    // Loading state: activeSessionQuery still resolving -> no guessed inputs
    const loadingRender = renderOwnerCollection({
      session: owner,
      activeSessionLoading: true,
    });
    expect(loadingRender.html).toContain('Loading dairy measurement settings');
    expect(loadingRender.html).not.toContain('<rn-text>FAT %');
    expect(loadingRender.html).not.toContain('<rn-text>SNF %');
    expect(loadingRender.html).not.toContain('Degree (CLR)');

    // Config error state: API error stored in QueryCache -> shows error immediately and hides guessed inputs
    const errQc = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false } },
    });
    errQc.getQueryCache().build(errQc, {
      queryKey: ['phase6-measurement-config', 'dairy-1', 'ORG_WIDE'],
    }).setState({
      status: 'error',
      error: new MeasurementConfigLoadError(
        'SCHEMA_ERROR',
        'Measurement configuration is missing explicit boolean field "snfEnabled".'
      ),
      errorUpdatedAt: Date.now(),
      fetchStatus: 'idle',
    });
    const errorRender = renderOwnerCollection({
      session: owner,
      queryClient: errQc,
      activeSessionData: {
        isCollectionOpen: true,
        businessDate: '2026-12-27',
        activeSession: null,
        activeSessionAmount: 0,
      },
    });
    expect(errorRender.html).toContain('Unable to Load Measurement Config or Rate Charts');
    expect(errorRender.html).toContain('missing explicit boolean field');
    expect(errorRender.html).not.toContain('<rn-text>FAT %');
    expect(errorRender.html).not.toContain('<rn-text>SNF %');
    expect(errorRender.html).not.toContain('Degree (CLR)');
  });

  it('18. App foreground resume triggers measurement config & active rate chart revalidation after Dairy Admin change', () => {
    const { AppState } = require('react-native');
    const listeners: Array<(state: string) => void> = [];
    const origAdd = AppState.addEventListener;
    AppState.addEventListener = jest.fn((evt: string, cb: (s: string) => void) => {
      if (evt === 'change') listeners.push(cb);
      return { remove: jest.fn() };
    });

    const origUseEffect = React.useEffect;
    const effectFns: Array<() => unknown> = [];
    const effectSpy = jest.spyOn(React, 'useEffect').mockImplementation((fn: any) => {
      effectFns.push(fn);
    });

    const owner = makeOwnerSession({ role: 'DAIRY_OWNER', centerId: 'center-a', centerIds: ['center-a'] });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const refetchSpy = jest.spyOn(qc, 'refetchQueries').mockResolvedValue(undefined);
    const getCfgSpy = jest.spyOn(dairyBusinessService, 'getDairyMeasurementConfig').mockResolvedValue({
      organizationId: 'dairy-1',
      centerId: 'center-a',
      configScope: 'CENTER_SPECIFIC',
      isSavedConfig: true,
      versionNumber: 15,
      pricingAxesMode: null,
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: false,
      snfRequired: false,
      snfUsedForRate: false,
      degreeEnabled: false,
      degreeRequired: false,
      degreeUsedForRate: false,
      degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
      degreeUnit: 'CLR',
      measurementUnit: 'LITERS',
      fatMin: null,
      fatMax: null,
      snfMin: null,
      snfMax: null,
      degreeMin: 15,
      degreeMax: 45,
      morningShiftStartHour: 5,
      morningShiftEndHour: 12,
      eveningShiftStartHour: 16,
      eveningShiftEndHour: 23,
      source: 'ACTIVE_TENANT_CONFIG',
    });
    const listChartsSpy = jest.spyOn(dairyBusinessService, 'listRateChartsWithMeta').mockResolvedValue({
      charts: [],
      meta: { canSelfApprove: true, otherCheckersCount: 0 },
    });

    try {
      const cfgQuery = qc.getQueryCache().build(qc, {
        queryKey: ['phase6-measurement-config', 'dairy-1', 'center-a'],
      });
      const chartQuery = qc.getQueryCache().build(qc, {
        queryKey: ['phase6-intake-active-charts', 'dairy-1', 'center-a'],
      });
      cfgQuery.setData({
        organizationId: 'dairy-1',
        centerId: 'center-a',
        configScope: 'CENTER_SPECIFIC',
        isSavedConfig: true,
        versionNumber: 14,
        pricingAxesMode: null,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: false,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
        degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
        degreeUnit: 'CLR',
        measurementUnit: 'LITERS',
        source: 'ACTIVE_TENANT_CONFIG',
      });
      chartQuery.setData([]);

      const activeRefetch = jest.fn(async () => {});
      renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <MilkCollectionModuleView
            session={owner}
            gates={resolveStaffModuleQueryGates({ moduleId: 'milk-collection', session: owner })}
            isWide={false}
            scopeSubtitle="Center A"
            activeSessionQuery={{
              data: { isCollectionOpen: true, centerId: 'center-a', businessDate: '2026-12-27', activeSession: null, activeSessionAmount: 0 },
              isLoading: false,
              isError: false,
              refetch: activeRefetch,
            }}
            transactionsQuery={{ data: [], isLoading: false, isError: false, refetch: jest.fn(async () => {}) }}
            navigateGuarded={jest.fn()}
            LoadingView={null}
            ErrorView={() => null}
          />
        </QueryClientProvider>
      );

      // Run captured effects to attach AppState listener, then fire foreground resume
      const cleanups: Array<() => void> = [];
      for (const fn of effectFns) {
        const ret = fn();
        if (typeof ret === 'function') cleanups.push(ret as () => void);
      }
      expect(listeners.length).toBeGreaterThan(0);
      for (const cb of listeners) {
        cb('active');
      }

      expect(activeRefetch).toHaveBeenCalled();
      expect(getCfgSpy).toHaveBeenCalledWith('dairy-1', 'center-a');
      expect(listChartsSpy).toHaveBeenCalledWith('center-a');
      for (const cleanup of cleanups) {
        cleanup();
      }
      qc.clear();
    } finally {
      AppState.addEventListener = origAdd;
      effectSpy.mockRestore();
      refetchSpy.mockRestore();
      React.useEffect = origUseEffect;
    }
  });

  it('19. Disabled global SNF & Degree hide analyzer SNF/CLR preview fields and omit disabled measurements from intake & override provenance', async () => {
    sharedCollectionHardwareOrchestrator.ingestAnalyzerSerialChunk(
      'FAT:04.2 SNF:08.6 CLR:29.5 ST\n'
    );
    sharedCollectionHardwareOrchestrator.ingestAnalyzerSerialChunk(
      'FAT:04.2 SNF:08.6 CLR:29.5 ST\n'
    );
    const owner = makeOwnerSession({ role: 'DAIRY_OWNER', centerId: 'center-a', centerIds: ['center-a'] });

    const { html } = renderOwnerCollection({
      session: owner,
      cacheScopeKey: 'center-a',
      activeSessionData: {
        isCollectionOpen: true,
        businessDate: '2026-12-27',
        centerId: 'center-a',
        activeSession: {
          id: 'ses-a',
          sessionCode: 'SH-A',
          organizationId: 'dairy-1',
          centerId: 'center-a',
          date: '2026-12-27',
          shift: 'MORNING',
          status: 'OPEN',
          transactionCount: 0,
          totalQuantity: 0,
          quantityUnitSuffix: 'L',
        },
        activeSessionAmount: 0,
      },
      cfg: {
        organizationId: 'dairy-1',
        centerId: 'center-a',
        configScope: 'CENTER_SPECIFIC',
        isSavedConfig: true,
        versionNumber: 12,
        pricingAxesMode: null,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: false,
        snfRequired: false,
        snfUsedForRate: false,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
        measurementUnit: 'LITERS',
        source: 'ACTIVE_TENANT_CONFIG',
      },
      charts: [
        {
          chartId: 'c-fat-only',
          name: 'Cow Fat Only',
          milkCategory: 'COW',
          axesMode: 'FAT_ONLY',
          centerId: 'center-a',
          versionNumber: 3,
          isActive: true,
          isApproved: true,
          lifecycleStatus: 'PUBLISHED',
          status: 'ACTIVE',
        },
      ],
    });

    // Live analyzer frame rendered FAT only — SNF & CLR hidden when globally OFF
    expect(html).toContain('FAT: 04.2%');
    expect(html).not.toContain('SNF: 08.6%');
    expect(html).not.toContain('CLR: 29.5');

    // Verify intake omits disabled SNF & Degree and keeps MANUAL_OVERRIDE provenance + raw frame intact
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        receiptNumber: 'RCP-OVR-1',
        customerId: 'cust-1',
        farmerCode: 'F01',
        farmerName: 'Suresh',
        data: {
          id: 'txn-ovr-1',
          totalAmount: 420,
          appliedRatePerLiter: 42,
          rateChartVersion: 3,
          axesMode: 'FAT_ONLY',
          measurementUnit: 'LITERS',
          fatPercentage: 4.2,
          snfPercentage: null,
          clrDensity: null,
        },
      },
    } as any);

    await dairyBusinessService.createMilkIntake({
      customerId: 'cust-1',
      centerId: 'center-a',
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.2,
      snfPercentage: null,
      degreeValue: null,
      measurementSource: 'MANUAL_OVERRIDE',
      overrideReason: 'Verified Fat reading manually',
      provenance: {
        weightSource: 'MANUAL',
        fatSource: 'MANUAL',
        snfSource: 'MANUAL',
        clrSource: 'MANUAL',
        manualOverride: true,
        overrideReason: 'Verified Fat reading manually',
        rawAnalyzerFrame: 'FAT:04.2 SNF:08.6 CLR:29.5 ST',
      },
    });

    const sent = postSpy.mock.calls[0][1] as Record<string, any>;
    expect(sent.centerId).toBe('center-a');
    expect(sent.snfPercentage).toBeUndefined();
    expect(sent.degreeValue).toBeUndefined();
    expect(sent.readingSource).toBe('MANUAL_ENTRY');
    expect(sent.overrideReason).toBe('Verified Fat reading manually');
    expect(sent.provenance.manualOverride).toBe(true);
    expect(sent.provenance.rawAnalyzerFrame).toBe('FAT:04.2 SNF:08.6 CLR:29.5 ST');
  });

  it('20. Full Mobile <-> Web parity check produces identical requirements, chart version, pricing axes, and price across FAT_ONLY, FAT_SNF, and FAT_SNF_DEGREE', () => {
    const cfg = {
      organizationId: 'dairy-1',
      centerId: 'center-a',
      versionNumber: 20,
      isActive: true,
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true,
    };
    const charts = [
      {
        chartId: 'c-cow',
        versionId: 'v-cow-4',
        name: 'Cow CLR',
        milkCategory: 'COW' as const,
        pricingType: 'TWO_AXIS_FORMULA' as const,
        axesMode: 'FAT_SNF_DEGREE' as const,
        centerId: 'center-a',
        versionNumber: 4,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
        baseRate: 38,
        baseFat: 3.5,
        baseSnf: 8.5,
        baseDegree: 28,
        fatFactor: 4.2,
        snfFactor: 1.8,
        degreeFactor: 0.5,
      },
      {
        chartId: 'c-buf',
        versionId: 'v-buf-2',
        name: 'Buffalo SNF',
        milkCategory: 'BUFFALO' as const,
        pricingType: 'TWO_AXIS_FORMULA' as const,
        axesMode: 'FAT_SNF' as const,
        centerId: null,
        versionNumber: 2,
        isActive: true,
        isApproved: true,
        lifecycleStatus: 'PUBLISHED',
        status: 'ACTIVE',
        baseRate: 49.3,
        baseFat: 6.0,
        baseSnf: 8.5,
        fatFactor: 5.5,
        snfFactor: 2.1,
      },
    ];

    // COW: global capture ON + FAT_SNF_DEGREE -> Fat, SNF, CLR all REQUIRED_FOR_RATE
    const cowPick = selectActiveRateChartForCategory(charts, {
      milkCategory: 'COW',
      centerId: 'center-a',
      referenceDate: '2026-12-27',
    });
    const cowReqs = resolveCategoryMeasurementRequirements({
      config: cfg,
      chart: cowPick.chart,
      milkCategory: 'COW',
      referenceDate: '2026-12-27',
    });
    expect(cowReqs.fatMode).toBe('REQUIRED_FOR_RATE');
    expect(cowReqs.snfMode).toBe('REQUIRED_FOR_RATE');
    expect(cowReqs.degreeMode).toBe('REQUIRED_FOR_RATE');
    const cowPrice = calculateAuthoritativeMilkPrice({
      chart: cowPick.chart!,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
      degreeValue: 30.0,
    });
    expect(cowPrice.isValid).toBe(true);
    expect(cowPrice.rateChartVersion).toBe(4);
    expect(cowPrice.degreeValue).toBe(30.0);

    // BUFFALO: global capture ON + FAT_SNF -> CLR is OPTIONAL and excluded from pricing
    const bufPick = selectActiveRateChartForCategory(charts, {
      milkCategory: 'BUFFALO',
      centerId: 'center-a',
      referenceDate: '2026-12-27',
    });
    const bufReqs = resolveCategoryMeasurementRequirements({
      config: cfg,
      chart: bufPick.chart,
      milkCategory: 'BUFFALO',
      referenceDate: '2026-12-27',
    });
    expect(bufReqs.fatMode).toBe('REQUIRED_FOR_RATE');
    expect(bufReqs.snfMode).toBe('REQUIRED_FOR_RATE');
    expect(bufReqs.degreeMode).toBe('OPTIONAL');
    const bufPriceWithClr = calculateAuthoritativeMilkPrice({
      chart: bufPick.chart!,
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.5,
      snfPercentage: 9.0,
      degreeValue: 32.0,
    });
    const bufPriceWithoutClr = calculateAuthoritativeMilkPrice({
      chart: bufPick.chart!,
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.5,
      snfPercentage: 9.0,
      degreeValue: null,
    });
    expect(bufPriceWithClr.isValid).toBe(true);
    expect(bufPriceWithClr.degreeValue).toBeNull();
    expect(bufPriceWithClr.totalAmount).toBe(bufPriceWithoutClr.totalAmount);

    // FAT_ONLY: global SNF & CLR ON -> both OPTIONAL, excluded from pricing
    const fatOnlyChart = {
      chartId: 'c-fat',
      versionId: 'v-fat-1',
      name: 'Cow Fat Only',
      milkCategory: 'COW' as const,
      pricingType: 'TWO_AXIS_FORMULA' as const,
      axesMode: 'FAT_ONLY' as const,
      centerId: 'center-a',
      versionNumber: 1,
      isActive: true,
      isApproved: true,
      lifecycleStatus: 'PUBLISHED',
      status: 'ACTIVE',
      baseRate: 34,
      baseFat: 3.5,
      fatFactor: 4.0,
    };
    const fatOnlyReqs = resolveCategoryMeasurementRequirements({
      config: cfg,
      chart: fatOnlyChart,
      milkCategory: 'COW',
      referenceDate: '2026-12-27',
    });
    expect(fatOnlyReqs.fatMode).toBe('REQUIRED_FOR_RATE');
    expect(fatOnlyReqs.snfMode).toBe('OPTIONAL');
    expect(fatOnlyReqs.degreeMode).toBe('OPTIONAL');
    const fatOnlyPrice = calculateAuthoritativeMilkPrice({
      chart: fatOnlyChart,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.5,
      snfPercentage: 8.8,
      degreeValue: 30.0,
    });
    expect(fatOnlyPrice.isValid).toBe(true);
    expect(fatOnlyPrice.snfPercentage).toBeNull();
    expect(fatOnlyPrice.degreeValue).toBeNull();
  });
});

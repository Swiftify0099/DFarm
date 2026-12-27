import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  calculateAuthoritativeMilkPrice,
  resolveCategoryMeasurementRequirements,
  validateMeasurementInputsAgainstConfig,
} from '../../../../packages/shared-types/src';
import {
  apiClient,
  clearApiDiagnostics,
  getRecentApiDiagnostics,
  isRequestCanceledError,
  normalizeApiClientError,
} from '../services/api-client';
import { dairyBusinessService } from '../services/dairy-business.service';
import { resolveStaffModuleQueryGates } from '../features/dashboard/useStaffModuleData';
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

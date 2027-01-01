import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockStore: Record<string, string> = {};

jest.mock('react-native', () => {
  const React = require('react');
  const makeHost = (tag: string) =>
    React.forwardRef(({ children, style, testID, ...rest }: any, _ref: any) =>
      React.createElement(tag, { ...rest, 'data-testid': testID }, typeof children === 'function' ? children({ pressed: false }) : children)
    );
  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    Image: makeHost('rn-image'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    FlatList: makeHost('rn-flat-list'),
    RefreshControl: () => null,
    ActivityIndicator: makeHost('rn-activity-indicator'),
    Modal: ({ visible, children }: any) => (visible ? React.createElement('rn-modal', null, children) : null),
    SafeAreaView: makeHost('rn-safe-area-view'),
    Alert: { alert: jest.fn() },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
    Platform: { OS: 'android', Version: '14' },
    StyleSheet: {
      create: <T extends Record<string, any>>(s: T): T => s,
      flatten: (x: any) => x || {},
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const make = (t: string) => (p: any) => React.createElement(t, p, p?.children);
  return {
    __esModule: true,
    default: make('svg'),
    Svg: make('svg'),
    Path: make('path'),
    Circle: make('circle'),
    Rect: make('rect'),
    Defs: make('defs'),
    LinearGradient: make('linearGradient'),
    Stop: make('stop'),
  };
});

jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, deviceName: 'Pixel 8', expoConfig: { version: '1.0.0' } },
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore[k] ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => { mockStore[k] = v; }),
  deleteItemAsync: jest.fn(async (k: string) => { delete mockStore[k]; }),
}));
jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({ status: 'ONLINE', checkConnection: jest.fn() }),
}));
jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useRealtimeStatusStore: (s: any) => s({ connectionState: 'CONNECTED' }),
}));
jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({ unreadAlertsCount: 0, activeDevices: [], alerts: [] }),
}));
jest.mock('../features/auth/useAuth', () => ({
  useAuth: () => ({
    session: {
      token: 'tok-p22',
      dairyId: '11111111-1111-4111-8111-111111111111',
      dairyName: 'Phase22 Test Dairy',
      customerId: '22222222-2222-4222-8222-222222222222',
      role: 'FARMER_CUSTOMER',
    },
    memberships: [],
  }),
}));
jest.mock('../features/collection/useCollection', () => ({
  useCollection: () => ({
    collections: [],
    monthlySummary: null,
    isLoadingCollections: false,
    isRefetchingCollections: false,
    isErrorCollections: false,
    refetchAll: jest.fn(async () => {}),
  }),
}));
jest.mock('../features/ledger/useLedger', () => ({
  useLedger: () => ({
    entries: [],
    summary: {
      customerId: '22222222-2222-4222-8222-222222222222',
      currentBalance: 500,
      totalMilkEarnings: 500,
      totalDeductions: 0,
      totalFeedDebits: 0,
      totalOtherDeductions: 0,
      totalAdvances: 0,
      totalPayouts: 0,
      totalDairyMilkDebits: 0,
      lastUpdated: new Date().toISOString(),
    },
    isErrorSummary: false,
    refetch: jest.fn(async () => {}),
  }),
}));
jest.mock('../features/bills/useBills', () => ({
  useBills: () => ({
    bills: [
      {
        billId: 'bill-p22-1',
        billNumber: 'BILL-P22-001',
        cycleLabel: '2027-01-01',
        cycleStartDate: '2027-01-01',
        cycleEndDate: '2027-01-01',
        billStatus: 'APPROVED',
        paymentStatus: 'UNPAID',
        netPayableAmount: 500,
        remainingPayable: 500,
      },
    ],
    isLoadingBills: false,
    isRefetching: false,
    isError: false,
    error: null,
    refetch: jest.fn(async () => {}),
  }),
}));
jest.mock('../features/profile/useProfile', () => ({
  useProfile: () => ({
    profile: {
      id: '22222222-2222-4222-8222-222222222222',
      fullName: 'Asha Kale',
      dairyName: 'Phase22 Test Dairy',
      biometricStatus: { isEnrolled: false, version: 'sface_int8_2021dec' },
    },
  }),
}));

import { apiClient } from '../services/api-client';
import { useRegistration } from '../features/registration/useRegistration';
import { getTranslationDictionaries, useCustomerLanguageStore } from '../features/i18n/useCustomerLanguage';
import MemberHomeScreen from '../app/(main)/index';

describe('Phase 22 — Optional Face Skip Registration, Dashboard Cleanup & EN/MR/KN Parity', () => {
  beforeEach(() => {
    for (const k of Object.keys(mockStore)) delete mockStore[k];
    jest.restoreAllMocks();
    useCustomerLanguageStore.setState({ locale: 'en' });
  });

  it('allows customer registration with skipFaceEnrollment=true and no faceTemplate', async () => {
    const dairyId = '11111111-1111-4111-8111-111111111111';
    const custId = '22222222-2222-4222-8222-222222222222';
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        partialSuccess: false,
        customerCreated: true,
        biometricEnrolled: false,
        customerUuid: custId,
        status: 'PENDING_APPROVAL',
        submissionTimestamp: '2027-01-01T08:00:00.000Z',
        data: { id: custId, organizationId: dairyId, fullName: 'Asha Kale', registrationStatus: 'PENDING_APPROVAL' },
      },
    } as any);

    const qc = new QueryClient();
    let regHook!: ReturnType<typeof useRegistration>;
    function Harness() {
      regHook = useRegistration();
      return null;
    }
    renderToStaticMarkup(<QueryClientProvider client={qc}><Harness /></QueryClientProvider>);

    const result = await regHook.register({
      selectedDairyId: dairyId,
      fullName: 'Asha Kale',
      village: 'Baramati',
      milkSupplyType: 'COW',
      biometricConsent: false,
      skipFaceEnrollment: true,
      idempotencyKey: 'REG-SKIP-TEST-1',
    });

    expect(result.customerUuid).toBe(custId);
    expect(result.biometricEnrolled).toBe(false);
    expect(postSpy).toHaveBeenCalledWith(
      '/customers/register',
      expect.not.objectContaining({ faceTemplate: expect.anything() }),
      expect.objectContaining({ headers: { 'X-Idempotency-Key': 'REG-SKIP-TEST-1' } })
    );
  });

  it('still rejects biometricEnrolled=false when faceTemplate was submitted (skipFaceEnrollment false)', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        partialSuccess: false,
        biometricEnrolled: false,
        customerUuid: '22222222-2222-4222-8222-222222222222',
        status: 'PENDING_APPROVAL',
      },
    } as any);

    const qc = new QueryClient();
    let regHook!: ReturnType<typeof useRegistration>;
    function Harness() {
      regHook = useRegistration();
      return null;
    }
    renderToStaticMarkup(<QueryClientProvider client={qc}><Harness /></QueryClientProvider>);

    await expect(
      regHook.register({
        selectedDairyId: '11111111-1111-4111-8111-111111111111',
        fullName: 'Asha Kale',
        village: 'Baramati',
        milkSupplyType: 'COW',
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: Array.from({ length: 128 }, () => 0.05),
          confidence: 0.9,
          sampleCount: 5,
        },
      })
    ).rejects.toThrow();
  });

  it('removes Test Face debug chip, redundant Face Sensor action, and duplicate enrollment banner while showing Latest Bill Status', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemberHomeScreen />
      </QueryClientProvider>
    );
    expect(html).not.toContain('Test Face');
    expect(html).not.toContain('Face Sensor');
    expect(html).not.toContain('Face Biometrics Not Enrolled');
    expect(html).toContain('Latest Bill Status');
    expect(html).toContain('UNPAID');
    expect(html).toContain('500.00');
  });

  it('provides non-empty EN/MR/KN translations for all new Phase 22 keys', () => {
    const dicts = getTranslationDictionaries();
    const keys = [
      'onbFaceSkipBtn',
      'onbFaceSkipHint',
      'onbFaceSkipSubmittingBtn',
      'onbPendingBioSkippedVal',
      'farmerHomeLatestBillTitle',
      'farmerHomeNoBillsShort',
      'commonLoadingText',
      'commonLoadErrorMsg',
      'farmerBillsOpeningBal',
      'farmerBillsClosingBal',
      'farmerBillsFeedRepayCredit',
      'farmerBillsFeedReturnCredit',
      'farmerBillsAdvanceInstallment',
      'farmerBillsPriorPayouts',
    ];
    for (const k of keys) {
      const entry = dicts[k];
      expect(entry).toBeDefined();
      expect(entry.en.trim().length).toBeGreaterThan(0);
      expect(entry.mr.trim().length).toBeGreaterThan(0);
      expect(entry.kn.trim().length).toBeGreaterThan(0);
    }
  });
});

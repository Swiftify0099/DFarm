import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  aggregateMilkRecords,
  filterRecordsByDate,
  format12HourShiftTime,
  formatIsoDateBadgeParts,
  getIndiaBusinessDateIso,
  shiftIsoDate,
} from '../features/collection/memberCollectionAggregation';
import type { MilkCollectionRecord } from '../types/collection';

jest.mock('react-native', () => {
  const React = require('react');
  const makeHost = (tag: string) =>
    React.forwardRef(({ children, style, testID, ListHeaderComponent, ListEmptyComponent, data, renderItem, ...rest }: any, _ref: any) => {
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      let renderedList: any = null;
      if (tag === 'rn-flat-list' && Array.isArray(data) && typeof renderItem === 'function') {
        renderedList = data.map((item: any, idx: number) =>
          React.createElement(React.Fragment, { key: item?.id || idx }, renderItem({ item, index: idx }))
        );
      }
      const header =
        typeof ListHeaderComponent === 'function'
          ? React.createElement(ListHeaderComponent)
          : ListHeaderComponent;
      const empty =
        !data || data.length === 0
          ? typeof ListEmptyComponent === 'function'
            ? React.createElement(ListEmptyComponent)
            : ListEmptyComponent
          : null;
      return React.createElement(
        tag,
        { ...rest, 'data-testid': testID, 'data-style': resolvedStyle ? 'ok' : '' },
        header,
        renderedList,
        empty,
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });
  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    Image: makeHost('rn-image'),
    TextInput: makeHost('rn-text-input'),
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
  useFocusEffect: () => {},
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, deviceName: 'Pixel 8', expoConfig: { version: '1.0.0' } },
}));
jest.mock('expo-file-system', () => ({ File: jest.fn(), Paths: { cache: 'file://cache/' } }));
jest.mock('expo-file-system/legacy', () => ({ writeAsStringAsync: jest.fn(), EncodingType: { UTF8: 'utf8' } }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({ status: 'ONLINE', checkConnection: jest.fn() }),
}));
jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useRealtimeStatusStore: (s: any) => s({ connectionState: 'CONNECTED' }),
}));
jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({ unreadAlertsCount: 1, activeDevices: [], alerts: [] }),
}));

const TODAY_IST = getIndiaBusinessDateIso();
const MOCK_COLLECTIONS: MilkCollectionRecord[] = [
  {
    id: 'r-1',
    receiptNumber: 'REC-101',
    shift: 'MORNING',
    collectionDate: TODAY_IST,
    collectionTime: '08:00',
    animalType: 'COW',
    quantityLiters: 8.5,
    measurementUnit: 'LITERS',
    fatPercentage: 5.5,
    snfPercentage: 8.7,
    ratePerLiter: 42.5,
    totalAmount: 361.25,
    operatorName: 'Ramesh',
    operatorId: 'OP-1',
    verifiedBiometrically: true,
  },
  {
    id: 'r-2',
    receiptNumber: 'REC-102',
    shift: 'EVENING',
    collectionDate: TODAY_IST,
    collectionTime: '17:30',
    animalType: 'BUFFALO',
    quantityLiters: 4.0,
    measurementUnit: 'LITERS',
    fatPercentage: 6.0,
    snfPercentage: 8.5,
    ratePerLiter: 45.0,
    totalAmount: 180.0,
    operatorName: 'Ramesh',
    operatorId: 'OP-1',
    verifiedBiometrically: true,
  },
  {
    id: 'r-3',
    receiptNumber: 'REC-100',
    shift: 'MORNING',
    collectionDate: shiftIsoDate(TODAY_IST, -1),
    collectionTime: '07:50',
    animalType: 'COW',
    quantityLiters: 7.0,
    measurementUnit: 'LITERS',
    fatPercentage: 5.2,
    snfPercentage: 8.6,
    ratePerLiter: 42.5,
    totalAmount: 297.5,
    operatorName: 'Ramesh',
    operatorId: 'OP-1',
    verifiedBiometrically: true,
  },
];

jest.mock('../features/auth/useAuth', () => ({
  useAuth: () => ({
    session: {
      token: 'tok',
      dairyId: 'dairy-1',
      dairyName: 'Shivshakti Milk Dairy',
      customerId: 'cust-1',
      role: 'FARMER_CUSTOMER',
    },
    memberships: [],
  }),
}));
jest.mock('../features/collection/useCollection', () => ({
  useCollection: () => ({
    collections: MOCK_COLLECTIONS,
    monthlySummary: {
      monthYear: 'December 2026',
      totalLiters: 19.5,
      cowLiters: 15.5,
      buffaloLiters: 4.0,
      avgFat: 5.5,
      avgSnf: 8.6,
      totalAmount: 838.75,
      transactionCount: 3,
    },
    isLoadingCollections: false,
    isRefetchingCollections: false,
    refetchAll: jest.fn(async () => {}),
  }),
}));
jest.mock('../features/ledger/useLedger', () => ({
  useLedger: () => ({
    entries: [],
    summary: {
      customerId: 'cust-1',
      currentBalance: 1062.5,
      totalMilkEarnings: 1200.0,
      totalDeductions: 137.5,
      totalFeedDebits: 137.5,
      totalOtherDeductions: 0,
      totalAdvances: 0,
      totalPayouts: 0,
      totalDairyMilkDebits: 0,
      lastUpdated: new Date().toISOString(),
    },
    refetch: jest.fn(async () => {}),
  }),
}));
jest.mock('../features/profile/useProfile', () => ({
  useProfile: () => ({
    profile: {
      id: 'cust-1',
      fullName: 'Suresh',
      dairyName: 'Shivshakti Milk Dairy',
      farmerCode: 'F-101',
      biometricStatus: { isEnrolled: true, version: 'sface_int8_2021dec' },
    },
  }),
}));
jest.mock('../features/bills/useBills', () => ({
  useBills: () => ({
    bills: [],
    isLoadingBills: false,
    isRefetching: false,
    isError: false,
    error: null,
    refetch: jest.fn(async () => {}),
  }),
}));

import MemberHomeScreen from '../app/(main)/index';
import MemberCollectionScreen from '../app/(main)/collection';
import { MemberSponsoredAdSlot } from '../components/member/MemberSponsoredAdSlot';
import * as CustomerLanguageModule from '../features/i18n/useCustomerLanguage';

describe('Member Home & Collection Redesign — Aggregation, Ad Boundary & Multi-Locale Integrity', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    CustomerLanguageModule.useCustomerLanguageStore.setState({ locale: 'en' });
    jest.spyOn(CustomerLanguageModule, 'useCustomerTranslation').mockImplementation(() => {
      const state = CustomerLanguageModule.useCustomerLanguageStore.getState();
      return {
        locale: state.locale,
        setLocale: state.setLocale,
        toggleLocale: state.toggleLocale,
        t: (key, params) => CustomerLanguageModule.translateMessage(key, state.locale, params),
      };
    });
  });

  it('uses authoritative Asia/Kolkata business date at UTC midnight rollover', () => {
    expect(getIndiaBusinessDateIso(new Date('2026-12-26T18:29:59.000Z'))).toBe('2026-12-26');
    expect(getIndiaBusinessDateIso(new Date('2026-12-26T18:30:00.000Z'))).toBe('2026-12-27');
    expect(getIndiaBusinessDateIso(new Date('2026-12-26T22:15:00.000Z'))).toBe('2026-12-27');
  });

  it('performs DST-safe calendar arithmetic and non-shifting date badge formatting', () => {
    expect(shiftIsoDate('2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftIsoDate('2027-01-01', -1)).toBe('2026-12-31');
    const parts = formatIsoDateBadgeParts('2026-12-24', 'en');
    expect(parts.day).toBe('24');
    expect(parts.year).toBe('2026');
    expect(parts.fullShort).toContain('24');
    expect(parts.fullShort).toContain('2026');
  });

  it('formats 24h times into 12-hour shift labels accurately', () => {
    expect(format12HourShiftTime('08:00')).toBe('08:00 AM');
    expect(format12HourShiftTime('17:30')).toBe('05:30 PM');
    expect(format12HourShiftTime('00:15')).toBe('12:15 AM');
    expect(format12HourShiftTime('12:00')).toBe('12:00 PM');
    expect(format12HourShiftTime('07:50 AM')).toBe('07:50 AM');
  });

  it('aggregates multiple Cow/Buffalo & Morning/Evening records independently and preserves missing SNF/CLR', () => {
    const todayRecs = filterRecordsByDate(MOCK_COLLECTIONS, TODAY_IST);
    expect(todayRecs).toHaveLength(2);
    const agg = aggregateMilkRecords(todayRecs);
    expect(agg.count).toBe(2);
    expect(agg.cow.quantity).toBe(8.5);
    expect(agg.buffalo.quantity).toBe(4.0);
    expect(agg.totalQuantity).toBe(12.5);
    expect(agg.totalUnit).toBe('LITERS');
    expect(agg.hasMixedUnits).toBe(false);
    expect(agg.totalAmount).toBe(541.25);
    expect(agg.morning.quantity).toBe(8.5);
    expect(agg.evening.quantity).toBe(4.0);
    expect(agg.avgFat).toBeCloseTo((8.5 * 5.5 + 4.0 * 6.0) / 12.5, 4);
    expect(agg.avgSnf).toBeCloseTo((8.5 * 8.7 + 4.0 * 8.5) / 12.5, 4);
    expect(agg.avgClr).toBeNull();
    expect(agg.avgRate).toBeCloseTo(541.25 / 12.5, 2);

    // Missing SNF on one record must not dilute the weighted SNF average of the other
    const partialSnf = aggregateMilkRecords([
      { ...MOCK_COLLECTIONS[0], snfPercentage: 8.8 },
      { ...MOCK_COLLECTIONS[1], snfPercentage: null },
    ]);
    expect(partialSnf.avgSnf).toBeCloseTo(8.8, 4);
  });

  it('blocks incompatible unit summation when KG and LITERS appear together', () => {
    const mixed = aggregateMilkRecords([
      { ...MOCK_COLLECTIONS[0], measurementUnit: 'KG' },
      { ...MOCK_COLLECTIONS[1], measurementUnit: 'LITERS' },
    ]);
    expect(mixed.hasMixedUnits).toBe(true);
    expect(mixed.totalUnit).toBe('MIXED');
    expect(mixed.totalQuantity).toBeNull();
    expect(mixed.cow.unit).toBe('KG');
    expect(mixed.buffalo.unit).toBe('LITERS');
  });

  it('returns honest empty aggregates when there are zero records', () => {
    const empty = aggregateMilkRecords([]);
    expect(empty.count).toBe(0);
    expect(empty.totalQuantity).toBeNull();
    expect(empty.avgFat).toBeNull();
    expect(empty.avgSnf).toBeNull();
    expect(empty.avgRate).toBeNull();
  });

  it('MemberSponsoredAdSlot hides completely with no eligible real campaigns and renders only one slot at a time', () => {
    const noneHtml = renderToStaticMarkup(
      <MemberSponsoredAdSlot
        dairyId="dairy-1"
        sponsoredLabel="Sponsored"
        defaultCtaLabel="Learn More"
      />
    );
    expect(noneHtml).toBe('');

    const ineligibleHtml = renderToStaticMarkup(
      <MemberSponsoredAdSlot
        dairyId="dairy-1"
        sponsoredLabel="Sponsored"
        defaultCtaLabel="Learn More"
        campaigns={[
          { id: 'c1', title: 'Expired', active: true, endsAt: '2020-01-01T00:00:00Z' },
          { id: 'c2', title: 'Wrong Dairy', active: true, targetDairyIds: ['other-dairy'] },
          { id: 'c3', title: 'Inactive', active: false },
        ]}
      />
    );
    expect(ineligibleHtml).toBe('');

    const activeHtml = renderToStaticMarkup(
      <MemberSponsoredAdSlot
        dairyId="dairy-1"
        sponsoredLabel="Sponsored"
        defaultCtaLabel="Learn More"
        campaigns={[
          { id: 'a1', title: 'First Active Campaign', active: true, audience: 'MEMBER' },
          { id: 'a2', title: 'Second Active Campaign', active: true, audience: 'MEMBER' },
        ]}
      />
    );
    expect(activeHtml).toContain('Sponsored');
    expect(activeHtml).toContain('First Active Campaign');
    expect(activeHtml).not.toContain('Second Active Campaign');
  });

  it('renders Home and Collection in EN, MR, KN with real aggregated totals and zero fake ads or fake Paid badges', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    for (const locale of ['en', 'mr', 'kn'] as const) {
      CustomerLanguageModule.useCustomerLanguageStore.getState().setLocale(locale);
      const homeHtml = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <MemberHomeScreen />
        </QueryClientProvider>
      );
      expect(homeHtml).toContain('8.5');
      expect(homeHtml).toContain('4.0');
      expect(homeHtml).toContain('12.5');
      expect(homeHtml).toContain('1,062.50');
      expect(homeHtml).not.toContain('member-sponsored-ad-slot');
      expect(homeHtml).not.toContain('Cattle Feed');
      expect(homeHtml).not.toContain('>Paid<');

      const colHtml = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <MemberCollectionScreen />
        </QueryClientProvider>
      );
      expect(colHtml).toContain('15.5');
      expect(colHtml).toContain('4.0');
      expect(colHtml).toContain('19.5');
      expect(colHtml).toContain('361.25');
      expect(colHtml).toContain('180.00');
      expect(colHtml).toContain('297.50');
    }
  });
});

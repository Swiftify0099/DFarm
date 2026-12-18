import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';

const mockGet = jest.fn<any>();
const mockPost = jest.fn<any>();

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

jest.mock('expo-file-system', () => ({
  File: class MockFile {
    constructor(public dir: any, public name: string) {}
    static downloadFileAsync = jest.fn(async () => ({
      uri: 'file:///cache/mock.pdf',
      canPreview: async () => false,
      preview: async () => {},
    }));
  },
  Paths: { cache: '/tmp/dfarm-cache' },
}));

jest.mock('../services/api-client', () => ({
  apiClient: {
    get: (...args: any[]) => mockGet(...args),
    post: (...args: any[]) => mockPost(...args),
  },
  API_BASE_URL: 'https://api.dfarm.test/api/v1',
}));

jest.mock('../services/secure-storage', () => ({
  secureStorage: {
    getAccessToken: jest.fn(async () => 'tok-test'),
    getDairyId: jest.fn(async () => 'dairy-test-1'),
  },
}));

import {
  parseCollectionsReportPayload,
  parseProfitLossPayload,
} from '../features/dashboard/useStaffModuleData';
import {
  downloadAuthenticatedReportFile,
  exportFarmerStatementFile,
} from '../services/report-export.service';
import {
  useStaffConnectivityStore,
} from '../features/realtime/useStaffConnectivity';
import {
  getTranslationDictionaries,
  translateMessage,
} from '../features/i18n/useCustomerLanguage';

describe('Phase 8 Mobile Reporting, Unit Isolation, Offline Fail-Closed & Translation Parity', () => {
  const originalStatus = useStaffConnectivityStore.getState().status;

  beforeEach(() => {
    jest.clearAllMocks();
    useStaffConnectivityStore.getState().setStatus({ status: 'ONLINE' });
  });

  afterEach(() => {
    useStaffConnectivityStore.getState().setStatus({ status: originalStatus });
  });

  it('parses Profit & Loss and Collection reports while keeping KG and LITERS strictly separate', () => {
    const parsedPnl = parseProfitLossPayload({
      data: {
        revenue: { totalOperatingRevenue: 45200 },
        directCosts: { totalDirectCosts: 28500 },
        operatingExpenses: { totalOperatingExpenses: 3300 },
        netProfitLoss: 13400,
      },
    });

    expect(parsedPnl.totalIncome).toBe(45200);
    expect(parsedPnl.totalExpenses).toBe(31800);
    expect(parsedPnl.netSurplus).toBe(13400);

    const parsedCollections = parseCollectionsReportPayload({
      summary: {
        totalKg: 120.5,
        totalLiters: 310.25,
        totalAmount: 19450,
        entryCount: 18,
        unknownUnitCount: 1,
        mixedUnitsDetected: true,
      },
    });

    expect(parsedCollections.totalKg).toBe(120.5);
    expect(parsedCollections.totalLiters).toBe(310.25);
    expect(parsedCollections.totalAmount).toBe(19450);
    expect(parsedCollections.entryCount).toBe(18);
    expect(parsedCollections.unknownUnitCount).toBe(1);
    expect(parsedCollections.isQuantityAggregateSafe).toBe(false);
    expect(parsedCollections.totalQuantity).toBeNull();
    expect(parsedCollections.unitConsistency).toBe('MIXED');
  });

  it('blocks authenticated PDF/Excel/CSV report exports fail-closed when offline', async () => {
    useStaffConnectivityStore.getState().setStatus({ status: 'OFFLINE' });

    await expect(
      downloadAuthenticatedReportFile('/reports/shift-summary', {
        format: 'pdf',
        filenameBase: 'shift-summary',
        locale: 'mr',
      })
    ).rejects.toThrow();

    await expect(
      exportFarmerStatementFile('ACCOUNT_STATEMENT', 'xlsx', {
        customerId: 'cust-1',
        locale: 'kn',
      })
    ).rejects.toThrow();

    expect(mockGet).not.toHaveBeenCalled();
  });

  it('ships complete EN/MR/KN translation keys for all 8 farmer statements and staff exports', () => {
    const dict = getTranslationDictionaries();
    const requiredPhase8Keys = [
      'repExportPdfBtn',
      'repExportExcelBtn',
      'repExportCsvBtn',
      'repPrintBtn',
      'repStatementsTitle',
      'repStaffReportsTitle',
      'repDocAccount',
      'repDocCollections',
      'repDocBills',
      'repDocReceipts',
      'repDocAdvances',
      'repDocAdvRecovery',
      'repDocBonus',
      'repDocOutstanding',
      'repShiftSummaryName',
      'repPeriodSummaryName',
      'repCenterPerfName',
      'repFarmerCollName',
      'repRateChartsName',
      'repPendingApprName',
      'repRegDirName',
      'repExportSuccessFmt',
      'repPrintDoneMsg',
    ] as const;

    for (const k of requiredPhase8Keys) {
      expect(dict[k].en.trim().length).toBeGreaterThan(0);
      expect(dict[k].mr.trim().length).toBeGreaterThan(0);
      expect(dict[k].kn.trim().length).toBeGreaterThan(0);
      expect(translateMessage(k, 'mr', { filename: 'x.pdf' })).not.toBe('—');
      expect(translateMessage(k, 'kn', { filename: 'x.pdf' })).not.toBe('—');
    }

    // Ensure Phase 6.8/8 UI screens reference export helpers without offline sensitive caching
    const ledgerSrc = fs.readFileSync(
      path.resolve(__dirname, '../app/(main)/ledger.tsx'),
      'utf8'
    );
    expect(ledgerSrc).toContain('exportFarmerStatementFile');
    expect(ledgerSrc).not.toContain('localStorage.setItem');
  });
});

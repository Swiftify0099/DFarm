import { apiClient } from '../services/api-client';
import { customerOperationsService } from '../services/operations.service';
import {
  useCustomerLanguageStore,
  getTranslationDictionaries,
} from '../features/i18n/useCustomerLanguage';

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: 'file://cache/' },
}));

jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: null,
}));

jest.mock('../services/secure-storage', () => ({
  secureStorage: {
    getAccessToken: jest.fn().mockResolvedValue('tok-test'),
    getDairyId: jest.fn().mockResolvedValue('dairy-1'),
  },
}));

jest.mock('../services/api-client', () => ({
  API_BASE_URL: 'http://localhost:3000/api/v1',
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

describe('Customer App Parity: Bilingual EN/MR/KN Store & Operations Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useCustomerLanguageStore.getState().setLocale('en');
  });

  it('toggles cleanly between English, Marathi, and Kannada language locales including bonus keys', () => {
    expect(useCustomerLanguageStore.getState().locale).toBe('en');
    useCustomerLanguageStore.getState().toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('mr');
    useCustomerLanguageStore.getState().toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('kn');
    useCustomerLanguageStore.getState().setLocale('en');
    expect(useCustomerLanguageStore.getState().locale).toBe('en');

    const dict = getTranslationDictionaries();
    expect(dict.bonusSummaryTitle.en).toBe('Annual Bonus Summary');
    expect(dict.downloadBonusPdf.mr).toBeTruthy();
    expect(dict.quantityQualityBasis.kn).toBeTruthy();
  });

  it('requests advances with idempotency header and canonical recoveryType enum', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 'adv-1', status: 'PENDING_APPROVAL' } },
    });

    const created = await customerOperationsService.requestAdvance({
      customerId: 'cust-uuid-1',
      requestedAmount: 2500,
      recoveryType: 'MONTHLY_BILL_DEDUCTION',
      installmentCount: 1,
      reason: 'Silage feed purchase',
    });

    expect(created.id).toBe('adv-1');
    expect(apiClient.post).toHaveBeenCalledWith(
      '/ledger/advances/request',
      expect.objectContaining({
        customerId: 'cust-uuid-1',
        requestedAmount: 2500,
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        idempotencyKey: expect.stringMatching(/^CUST-ADV-/),
      }),
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Idempotency-Key': expect.stringMatching(/^CUST-ADV-/),
        }),
      })
    );
  });

  it('fetches farmer bonus statements, detail, and exports bonus PDF statement', async () => {
    const sampleItem = {
      id: 'alloc-1',
      schemeId: 'sch-1',
      schemeCode: 'BON-2026-01',
      schemeName: 'FY26 Bonus',
      financialYear: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      totalLiters: 250,
      activeDays: 20,
      fixedComponent: 200,
      volumeComponent: 500,
      qualityComponent: 1150,
      finalBonusAmount: 1850,
      isEligible: true,
      payoutStatus: 'POSTED',
      ledgerTransactionId: 'txn-901',
      explanationText: 'Credited ₹1850.00 across 250.00 L',
    };

    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: { data: [sampleItem] },
    });
    const bonuses = await customerOperationsService.listMyBonuses();
    expect(bonuses).toHaveLength(1);
    expect(apiClient.get).toHaveBeenCalledWith('/bonus/my');

    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: { data: sampleItem },
    });
    const detail = await customerOperationsService.getMyBonusDetail('alloc-1');
    expect(detail.finalBonusAmount).toBe(1850);
    expect(apiClient.get).toHaveBeenCalledWith('/bonus/my/alloc-1');

    (global as any).URL = {
      createObjectURL: jest.fn(() => 'blob:mock-bonus-url'),
      revokeObjectURL: jest.fn(),
    };
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: new Uint8Array([37, 80, 68, 70]),
    });
    const pdfRes = await customerOperationsService.exportBonusStatementPdf({
      item: sampleItem,
      mode: 'download',
      dairyName: 'Sahyadri Dairy',
    });
    expect(pdfRes.success).toBe(true);
    expect(pdfRes.message).toContain('DFarm-Bonus-BON-2026-01.pdf');
    expect(apiClient.get).toHaveBeenCalledWith('/bonus/my/alloc-1/pdf', { responseType: 'blob' });
  });

  it('submits canonical support helpdesk tickets', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 'tkt-1', ticketNumber: 'TKT-001', category: 'BILLING_PAYMENTS' } },
    });
    const ticket = await customerOperationsService.createSupportTicket({
      category: 'BILLING_PAYMENTS',
      priority: 'HIGH',
      subject: 'Bill Cycle Check',
      description: 'Verify deduction on recent fortnightly bill.',
    });
    expect(ticket.ticketNumber).toBe('TKT-001');
    expect(apiClient.post).toHaveBeenCalledWith('/support/tickets', {
      category: 'BILLING_PAYMENTS',
      priority: 'HIGH',
      subject: 'Bill Cycle Check',
      description: 'Verify deduction on recent fortnightly bill.',
    });
  });
});

import { apiClient } from '../services/api-client';
import { customerOperationsService } from '../services/operations.service';
import { useCustomerLanguageStore } from '../features/i18n/useCustomerLanguage';

jest.mock('../services/api-client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

describe('Customer App Parity: Bilingual EN/MR Store & Operations Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useCustomerLanguageStore.getState().setLocale('en');
  });

  it('toggles cleanly between English and Marathi language locales', () => {
    expect(useCustomerLanguageStore.getState().locale).toBe('en');
    useCustomerLanguageStore.getState().toggleLocale();
    expect(useCustomerLanguageStore.getState().locale).toBe('mr');
    useCustomerLanguageStore.getState().setLocale('en');
    expect(useCustomerLanguageStore.getState().locale).toBe('en');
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

  it('fetches farmer bonus statements and submits canonical support helpdesk tickets', async () => {
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: { data: [{ id: 'alloc-1', schemeName: 'FY26 Bonus', finalBonusAmount: 1850 }] },
    });
    const bonuses = await customerOperationsService.listMyBonuses();
    expect(bonuses).toHaveLength(1);
    expect(apiClient.get).toHaveBeenCalledWith('/bonus/my');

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

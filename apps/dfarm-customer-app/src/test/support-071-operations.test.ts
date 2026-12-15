import { apiClient } from '../services/api-client';
import { customerOperationsService } from '../services/operations.service';

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: 'file://cache/' },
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
    patch: jest.fn(),
  },
}));

describe('Phase 2C Mobile Support Helpdesk Operations Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates ticket with subcategory/attachments, replies, reopens & closes', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 't1', ticketNumber: 'TKT-01', status: 'OPEN' } },
    });
    const created = await customerOperationsService.createSupportTicket({
      category: 'BILLING_PAYMENTS',
      subcategory: 'RATE_CALCULATION',
      priority: 'HIGH',
      subject: 'Rate mismatch',
      description: 'Check FAT 4.4 reading on morning shift',
      attachmentNames: ['slip.txt'],
    });
    expect(created.ticketNumber).toBe('TKT-01');
    expect(apiClient.post).toHaveBeenCalledWith(
      '/support/tickets',
      expect.objectContaining({ category: 'BILLING_PAYMENTS', subcategory: 'RATE_CALCULATION' })
    );

    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 'msg-1', message: 'Public check' } },
    });
    await customerOperationsService.replySupportTicket('t1', 'Public check', { isInternalNote: false });
    expect(apiClient.post).toHaveBeenCalledWith(
      '/support/tickets/t1/messages',
      expect.objectContaining({ message: 'Public check', isInternalNote: false, visibilityScope: 'PUBLIC' })
    );

    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 't1', status: 'IN_PROGRESS', reopenCount: 1 } },
    });
    await customerOperationsService.reopenSupportTicket('t1', 'Still unresolved');
    expect(apiClient.post).toHaveBeenCalledWith('/support/tickets/t1/reopen', { reason: 'Still unresolved' });

    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 't1', status: 'CLOSED' } },
    });
    await customerOperationsService.closeSupportTicket('t1', 'Confirmed');
    expect(apiClient.post).toHaveBeenCalledWith('/support/tickets/t1/close', { reason: 'Confirmed' });
  });

  it('supports staff workflow updates & SLA analytics report query', async () => {
    (apiClient.patch as jest.Mock).mockResolvedValueOnce({
      data: { data: { id: 't1', status: 'WAITING_FOR_CUSTOMER' } },
    });
    await customerOperationsService.updateSupportWorkflow('t1', { status: 'WAITING_FOR_CUSTOMER' });
    expect(apiClient.patch).toHaveBeenCalledWith('/support/tickets/t1', { status: 'WAITING_FOR_CUSTOMER' });

    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: { data: { totalTickets: 3, slaBreachedCount: 1 } },
    });
    const report = await customerOperationsService.getSupportAnalytics();
    expect(report.totalTickets).toBe(3);
    expect(apiClient.get).toHaveBeenCalledWith('/support/reports/sla');
  });
});

import { apiClient } from './api-client';

export interface CustomerAdvanceItem {
  id: string;
  advanceNumber: string;
  advanceDate: string;
  requestedAmount: number;
  approvedAmount: number;
  principalAmount: number;
  totalRecoveredAmount: number;
  outstandingAmount: number;
  recoveryType: string;
  reason: string;
  status: string;
  disbursementChannel?: string | null;
  disbursedAt?: string | null;
}

export interface FarmerBonusStatementItem {
  id: string;
  schemeId: string;
  schemeCode: string;
  schemeName: string;
  financialYear: string;
  startDate: string;
  endDate: string;
  totalLiters: number;
  activeDays: number;
  avgFat?: number | null;
  avgSnf?: number | null;
  fixedComponent: number;
  volumeComponent: number;
  qualityComponent: number;
  finalBonusAmount: number;
  isEligible: boolean;
  payoutStatus: string;
  schemeStatus?: string;
  ledgerTransactionId?: string | null;
}

export interface CustomerSupportTicket {
  id: string;
  ticketNumber: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  slaResolutionDueAt?: string | null;
}

export interface CustomerKbArticle {
  id: string;
  category: string;
  title: string;
  content: string;
}

function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const customerOperationsService = {
  async listMyAdvances(customerId?: string): Promise<CustomerAdvanceItem[]> {
    const res = await apiClient.get<any>('/ledger/advances', {
      params: customerId ? { customerId } : undefined,
    });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((r: any) => ({
      id: String(r.id),
      advanceNumber: String(r.advanceNumber || `ADV-${String(r.id).slice(0, 8)}`),
      advanceDate: String(r.advanceDate || ''),
      requestedAmount: Number(r.requestedAmount ?? r.principalAmount ?? 0),
      approvedAmount: Number(r.approvedAmount ?? r.principalAmount ?? 0),
      principalAmount: Number(r.principalAmount ?? 0),
      totalRecoveredAmount: Number(r.totalRecoveredAmount ?? 0),
      outstandingAmount: Number(r.outstandingAmount ?? 0),
      recoveryType: String(r.recoveryType || 'MONTHLY_BILL_DEDUCTION'),
      reason: String(r.reason || ''),
      status: String(r.status || 'PENDING_APPROVAL'),
      disbursementChannel: r.disbursementChannel ?? null,
      disbursedAt: r.disbursedAt ?? null,
    }));
  },

  async requestAdvance(payload: {
    customerId: string;
    requestedAmount: number;
    recoveryType: 'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS' | 'MANUAL';
    installmentCount?: number;
    reason: string;
  }): Promise<CustomerAdvanceItem> {
    const key = makeIdempotencyKey('CUST-ADV');
    const res = await apiClient.post<any>(
      '/ledger/advances/request',
      {
        customerId: payload.customerId,
        requestedAmount: payload.requestedAmount,
        recoveryType: payload.recoveryType,
        installmentCount: payload.installmentCount,
        reason: payload.reason.trim(),
        idempotencyKey: key,
      },
      { headers: { 'X-Idempotency-Key': key } }
    );
    return res.data?.data || res.data;
  },

  async listMyBonuses(): Promise<FarmerBonusStatementItem[]> {
    const res = await apiClient.get<any>('/bonus/my');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async listSupportTickets(): Promise<CustomerSupportTicket[]> {
    const res = await apiClient.get<any>('/support/tickets');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async getSupportTicketDetail(ticketId: string): Promise<{
    ticket: CustomerSupportTicket;
    messages: Array<{ id: string; senderName?: string | null; message: string; createdAt: string }>;
  }> {
    const res = await apiClient.get<any>(`/support/tickets/${ticketId}`);
    return res.data?.data || { ticket: {}, messages: [] };
  },

  async createSupportTicket(payload: {
    category:
      | 'COLLECTION_HARDWARE'
      | 'BILLING_PAYMENTS'
      | 'ADVANCES_LEDGER'
      | 'FEED_INVENTORY'
      | 'ACCOUNT_ACCESS'
      | 'SYNC_OFFLINE'
      | 'GENERAL';
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    subject: string;
    description: string;
  }): Promise<CustomerSupportTicket> {
    const res = await apiClient.post<any>('/support/tickets', payload);
    return res.data?.data || res.data;
  },

  async replySupportTicket(ticketId: string, message: string): Promise<any> {
    const res = await apiClient.post<any>(`/support/tickets/${ticketId}/messages`, {
      message,
      isInternal: false,
    });
    return res.data?.data || res.data;
  },

  async listKbArticles(): Promise<CustomerKbArticle[]> {
    const res = await apiClient.get<any>('/support/kb');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },
};

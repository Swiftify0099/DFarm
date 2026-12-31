import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { apiClient, API_BASE_URL } from './api-client';
import { createOperationIdempotencyKey } from '../features/business/queryLifecycle';
import { secureStorage } from './secure-storage';
import {
  translateMessage,
  useCustomerLanguageStore,
} from '../features/i18n/useCustomerLanguage';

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
  calculationModel?: string;
  totalLiters: number;
  cowLiters?: number;
  buffaloLiters?: number;
  activeDays: number;
  avgFat?: number | null;
  avgSnf?: number | null;
  qualityBasis?: string | null;
  fixedComponent: number;
  volumeComponent: number;
  qualityComponent: number;
  percentageComponent?: number;
  adjustedAmount?: number;
  finalBonusAmount: number;
  isEligible: boolean;
  payoutStatus: string;
  schemeStatus?: string;
  ledgerTransactionId?: string | null;
  explanationText?: string;
  formulaSummary?: string;
}

export interface CustomerSupportTicket {
  id: string;
  ticketNumber: string;
  centerId?: string | null;
  centerName?: string | null;
  requesterName?: string;
  category: string;
  subcategory?: string | null;
  priority: string;
  status: string;
  subject: string;
  description: string;
  attachmentNames?: string[];
  assignedToUserId?: string | null;
  assignedToName?: string | null;
  escalationLevel?: number;
  escalationTarget?: string;
  resolutionSummary?: string | null;
  rejectionReason?: string | null;
  reopenCount?: number;
  slaResponseDueAt?: string | null;
  slaResolutionDueAt?: string | null;
  slaPausedAt?: string | null;
  slaBreachedFlag?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessageItem {
  id: string;
  senderName?: string | null;
  authorName?: string | null;
  authorRole?: string | null;
  senderActorType?: string | null;
  isInternalNote?: boolean;
  visibilityScope?: string;
  message: string;
  createdAt: string;
}

export interface SupportHistoryItem {
  id: string;
  eventType: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorName: string;
  actorRole: string;
  reason?: string | null;
  createdAt: string;
}

export interface SupportAttachmentItem {
  id: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  validationState: string;
  isInternalOnly?: boolean;
  downloadUrl?: string;
  createdAt: string;
}

export interface CustomerKbArticle {
  id: string;
  category: string;
  subcategory?: string | null;
  title: string;
  titleMr?: string;
  body?: string;
  bodyMr?: string;
  content: string;
}

function makeIdempotencyKey(prefix: string): string {
  return createOperationIdempotencyKey(prefix);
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

  async getMyBonusDetail(allocationId: string): Promise<FarmerBonusStatementItem> {
    const res = await apiClient.get<any>(`/bonus/my/${allocationId}`);
    return res.data?.data || res.data;
  },

  async exportBonusStatementPdf(options: {
    item: FarmerBonusStatementItem;
    mode?: 'download' | 'print';
    dairyName?: string;
    customerName?: string;
    farmerCode?: string;
  }): Promise<{ success: boolean; message: string; fileUri?: string }> {
    const filename = `DFarm-Bonus-${options.item.schemeCode || options.item.id.slice(0, 8)}.pdf`;
    if (Platform.OS === 'web') {
      const res = await apiClient.get<any>(`/bonus/my/${options.item.id}/pdf`, {
        responseType: 'blob',
      });
      const blob =
        typeof Blob !== 'undefined' && res.data instanceof Blob
          ? res.data
          : typeof Blob !== 'undefined'
          ? new Blob([res.data], { type: 'application/pdf' })
          : res.data;
      const blobUrl = URL.createObjectURL(blob);
      if (options.mode === 'print' && typeof window !== 'undefined') {
        try {
          const printWin = window.open(blobUrl, '_blank');
          printWin?.addEventListener?.('load', () => {
            try {
              printWin.print();
            } catch {}
          });
        } catch {}
      } else if (typeof document !== 'undefined') {
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      const activeLocale = useCustomerLanguageStore.getState().locale;
      return {
        success: true,
        message: translateMessage('milkExportDownloadedMsg', activeLocale, { filename }),
      };
    }

    const activeLocale = useCustomerLanguageStore.getState().locale;
    const token = await secureStorage.getAccessToken();
    const dairyId = await secureStorage.getDairyId();
    if (!token) {
      throw new Error(translateMessage('milkExportSessionExpiredErr', activeLocale));
    }
    const url = `${API_BASE_URL}/bonus/my/${encodeURIComponent(options.item.id)}/pdf`;
    const targetFile = new File(Paths.cache, filename);
    const downloaded = await File.downloadFileAsync(url, targetFile, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/pdf',
        ...(dairyId ? { 'X-Dairy-Tenant-Id': dairyId } : {}),
      },
      idempotent: true,
    });
    return {
      success: true,
      message: translateMessage('milkExportDownloadedMsg', activeLocale, { filename }),
      fileUri: (downloaded as any)?.uri,
    };
  },

  async listSupportTickets(filters?: {
    status?: string;
    priority?: string;
    category?: string;
    assignedToMe?: boolean;
    unassigned?: boolean;
    escalated?: boolean;
  }): Promise<CustomerSupportTicket[]> {
    const params: Record<string, string> = {};
    if (filters?.status && filters.status !== 'ALL') params.status = filters.status;
    if (filters?.priority && filters.priority !== 'ALL') params.priority = filters.priority;
    if (filters?.category && filters.category !== 'ALL') params.category = filters.category;
    if (filters?.assignedToMe) params.assignedToMe = 'true';
    if (filters?.unassigned) params.unassigned = 'true';
    if (filters?.escalated) params.escalated = 'true';
    const res = await apiClient.get<any>('/support/tickets', { params });
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  async getSupportTicketDetail(ticketId: string): Promise<{
    ticket: CustomerSupportTicket;
    messages: SupportMessageItem[];
    attachments: SupportAttachmentItem[];
    history: SupportHistoryItem[];
  }> {
    const res = await apiClient.get<any>(`/support/tickets/${ticketId}`);
    const d = res.data?.data || {};
    return {
      ticket: d.ticket || {},
      messages: Array.isArray(d.messages) ? d.messages : Array.isArray(d.comments) ? d.comments : [],
      attachments: Array.isArray(d.attachments) ? d.attachments : [],
      history: Array.isArray(d.history) ? d.history : [],
    };
  },

  async createSupportTicket(payload: {
    category:
      | 'COLLECTION_HARDWARE'
      | 'BILLING_PAYMENTS'
      | 'ADVANCES_LEDGER'
      | 'FEED_INVENTORY'
      | 'ACCOUNT_ACCESS'
      | 'SYNC_OFFLINE'
      | 'QUALITY_TESTING'
      | 'BONUS_INCENTIVES'
      | 'MOBILE_APP'
      | 'GENERAL';
    subcategory?: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    subject: string;
    description: string;
    attachmentNames?: string[];
  }): Promise<CustomerSupportTicket> {
    const res = await apiClient.post<any>('/support/tickets', payload);
    return res.data?.data || res.data;
  },

  async replySupportTicket(
    ticketId: string,
    message: string,
    options?: { isInternalNote?: boolean; visibilityScope?: 'PUBLIC' | 'INTERNAL_DAIRY' | 'PLATFORM_SHARED' }
  ): Promise<any> {
    const res = await apiClient.post<any>(`/support/tickets/${ticketId}/messages`, {
      message,
      isInternal: Boolean(options?.isInternalNote),
      isInternalNote: Boolean(options?.isInternalNote),
      visibilityScope: options?.visibilityScope || (options?.isInternalNote ? 'INTERNAL_DAIRY' : 'PUBLIC'),
    });
    return res.data?.data || res.data;
  },

  async uploadSupportAttachment(
    ticketId: string,
    payload: { filename: string; mimeType: string; contentBase64: string; isInternalOnly?: boolean }
  ): Promise<SupportAttachmentItem> {
    const res = await apiClient.post<any>(`/support/tickets/${ticketId}/attachments`, payload);
    return res.data?.data || res.data;
  },

  async closeSupportTicket(ticketId: string, reason?: string): Promise<CustomerSupportTicket> {
    const res = await apiClient.post<any>(`/support/tickets/${ticketId}/close`, { reason });
    return res.data?.data || res.data;
  },

  async reopenSupportTicket(ticketId: string, reason: string): Promise<CustomerSupportTicket> {
    const res = await apiClient.post<any>(`/support/tickets/${ticketId}/reopen`, { reason });
    return res.data?.data || res.data;
  },

  async updateSupportWorkflow(
    ticketId: string,
    payload: {
      status?: string;
      priority?: string;
      assignedToUserId?: string | null;
      assignedToName?: string | null;
      escalate?: boolean;
      escalationTarget?: 'INTERNAL' | 'PLATFORM';
      escalationReason?: string;
      resolutionSummary?: string;
      reason?: string;
    }
  ): Promise<CustomerSupportTicket> {
    const res = await apiClient.patch<any>(`/support/tickets/${ticketId}`, payload);
    return res.data?.data || res.data;
  },

  async getSupportAnalytics(): Promise<any> {
    const res = await apiClient.get<any>('/support/reports/sla');
    return res.data?.data || {};
  },

  async listKbArticles(category?: string, search?: string): Promise<CustomerKbArticle[]> {
    const params: Record<string, string> = {};
    if (category && category !== 'ALL') params.category = category;
    if (search) params.search = search;
    const res = await apiClient.get<any>('/support/kb', { params });
    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    return rows.map((a: any) => ({
      ...a,
      content: a.content || a.body || '',
    }));
  },
};
